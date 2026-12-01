#!/usr/bin/env node
// Servidor de teste: entrega o painel montado e responde pelas rotas do firmware com o robô de mentira.
// Serve para conferir o painel no navegador sem tocar na placa. Não é parte do produto.
//
//   node teste/api-de-teste.mjs [--porta 8137] [--sem-estado]
//
// --sem-estado imita o firmware gravado hoje, que ainda não tem GET /api/estado.
// Rotas só de teste: POST /teste/forcar (JSON com campos de RoboFalso.forcado e ajustes em "aj"),
// POST /teste/reiniciar, GET /teste/robo.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {RoboFalso} from '../src/robo-falso.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const porta = Number(args[args.indexOf('--porta') + 1]) || 8137;
const semEstado = args.includes('--sem-estado');

let robo = new RoboFalso();
let antes = Date.now();
setInterval(() => { const agora = Date.now(); robo.passo(Math.min(agora - antes, 100)); antes = agora; }, 20);
const pedidos = {comando: 0, estado: 0, parar: 0, armar: 0, semCabecalho: 0};

const corpo = (req) => new Promise((ok) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => ok(s)); });
const manda = (res, codigo, tipo, texto) => { res.writeHead(codigo, {'Content-Type': tipo, 'Cache-Control': 'no-store'}); res.end(texto); };
const json = (res, obj) => manda(res, 200, 'application/json', JSON.stringify(obj));

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), rota = url.pathname, f = robo.forcado;
  if (rota.startsWith('/api/') || rota === '/update') {
    if (f.fora) return req.socket.destroy();                 // robô fora do ar
    if (f.atrasoMs) await new Promise((ok) => setTimeout(ok, f.atrasoMs));
    // POST exige o cabeçalho X-UGV-AMR, como no firmware
    if (req.method === 'POST' && !req.headers['x-ugv-amr']) { pedidos.semCabecalho++; return manda(res, 403, 'text/plain', 'cabecalho ausente'); }
  }
  const dados = req.method === 'POST' ? new URLSearchParams(await corpo(req)) : null;
  try {
    if (rota === '/' && req.method === 'GET') return manda(res, 200, 'text/html; charset=utf-8', fs.readFileSync(path.join(AQUI, '../dist/painel.html')));
    if (rota === '/previa') return manda(res, 200, 'text/html; charset=utf-8', fs.readFileSync(path.join(AQUI, '../dist/previa.html')));
    if (rota === '/api/comando' && req.method === 'POST') { pedidos.comando++; return json(res, robo.comando(Number(dados.get('v')), Number(dados.get('w')))); }
    if (rota === '/api/estado' && req.method === 'GET') { if (semEstado) return manda(res, 404, 'text/plain', 'Not found'); pedidos.estado++; return json(res, robo.estado()); }
    if (rota === '/api/varredura') return json(res, robo.varredura());
    if (rota === '/api/ajustes' && req.method === 'GET') return json(res, robo.lerAjustes());
    if (rota === '/api/ajustes') { robo.gravarAjustes(Object.fromEntries(dados)); return manda(res, 200, 'text/plain', 'ok'); }
    if (rota === '/api/modo') return robo.trocarModo(dados.get('m')) ? manda(res, 200, 'text/plain', 'ok') : manda(res, 400, 'text/plain', 'modo invalido');
    if (rota === '/api/armar') { pedidos.armar++; robo.armar(); return manda(res, 200, 'text/plain', 'armado'); }
    if (rota === '/api/parar') { pedidos.parar++; robo.parar(); return manda(res, 200, 'text/plain', 'parado'); }
    if (rota === '/api/wifi') return manda(res, 200, 'text/plain', 'Salvo. Reconectando; a rede do robo continua disponivel.');
    if (rota === '/update') return manda(res, 200, 'text/plain', 'Atualizado. Reiniciando...');
    if (rota === '/teste/forcar') {
      const novo = JSON.parse(await corpoJson(req, dados));
      if (novo.aj) { Object.assign(robo.aj, novo.aj); delete novo.aj; }
      if (novo.pose) { Object.assign(robo.pose, novo.pose); delete novo.pose; }
      for (const k in novo) { if (novo[k] === 'apaga') delete robo.forcado[k]; else robo.forcado[k] = novo[k]; }
      return json(res, robo.forcado);
    }
    if (rota === '/teste/reiniciar') { robo = new RoboFalso(); for (const k in pedidos) pedidos[k] = 0; return json(res, {ok: true}); }
    if (rota === '/teste/robo') return json(res, {pose: robo.pose, modo: robo.modo, parado: robo.parado, aj: robo.aj, pedido: robo.pedido, pedidos, forcado: robo.forcado});
    manda(res, 404, 'text/plain', 'Not found');
  } catch (e) { manda(res, 500, 'text/plain', String(e && e.stack || e)); }
}).listen(porta, '127.0.0.1', () => console.log(`painel de teste em http://127.0.0.1:${porta}/  (prévia em /previa)${semEstado ? '  [sem /api/estado]' : ''}`));

// /teste/forcar aceita o JSON no campo "j" do formulário (o corpo já foi lido como formulário)
function corpoJson(req, dados) { return dados ? dados.get('j') || '{}' : '{}'; }
