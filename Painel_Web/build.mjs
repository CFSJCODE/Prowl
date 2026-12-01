#!/usr/bin/env node
// Monta o painel num único arquivo HTML, sem dependências externas.
//
//   node build.mjs              -> dist/painel.html (para a placa) e dist/previa.html (com o robô de mentira)
//   node build.mjs --previa     -> copia a prévia para docs/ui/painel_navegador.html
//   node build.mjs --firmware   -> pagina.h compactado para a rota "/"
//
// esbuild: use `npm install` nesta pasta, ou aponte ESBUILD_DEPS para uma pasta node_modules que o tenha.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const arg = (nome) => process.argv.includes(nome);
// O modelo vai com gzip dentro da página (o painel descompacta): base64 de um GLB cru quase não
// encolhe na compactação final e o firmware passava da partição OTA.
const modelo = zlib.gzipSync(fs.readFileSync(path.join(RAIZ, 'Painel_Web/modelo/Chassi_RocketTank.glb')), {level: 9}).toString('base64');

function achaEsbuild() {
  const lugares = [path.join(AQUI, 'node_modules'), process.env.ESBUILD_DEPS, path.join(process.env.USERPROFILE || process.env.HOME || '', '.claude/skills/teardown/node_modules')];
  for (const pasta of lugares) {
    if (!pasta) continue;
    try { return createRequire(path.join(pasta, 'x.js'))('esbuild'); } catch (e) { /* tenta o próximo */ }
  }
  throw new Error('esbuild não encontrado: rode `npm install` em Painel_Web ou defina ESBUILD_DEPS.');
}
const esbuild = achaEsbuild();

async function monta(demo) {
  const js = (await esbuild.build({
    entryPoints: [path.join(AQUI, 'src/main.js')], bundle: true, format: 'iife', minify: true, write: false,
    target: 'es2020', legalComments: 'none', define: {DEMO: String(demo)}, charset: 'utf8',
  })).outputFiles[0].text.replace(/<\/script/g, '<\\/script');
  const css = (await esbuild.transform(fs.readFileSync(path.join(AQUI, 'src/estilo.css'), 'utf8'), {loader: 'css', minify: true, charset: 'utf8'})).code;
  let html = fs.readFileSync(path.join(AQUI, 'src/index.html'), 'utf8');
  html = html.replace(/>\s+</g, '><').replace(/\n\s*/g, ' ');
  html = html.replace('<!--DEMO-->', demo ? '<div class="demo" role="note">DEMONSTRAÇÃO · dados de um robô de mentira, sem ligação com a placa</div>' : '');
  // funções no lugar de strings: o código pode conter "$&" e outros padrões de substituição
  html = html.replace('/*CSS*/', () => css.trim()).replace('/*MODEL*/', () => modelo).replace('/*JS*/', () => js.trim());
  if (demo) html = html.replace('<title>', '<title>Prévia · ');
  return html;
}

const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
fs.mkdirSync(path.join(AQUI, 'dist'), {recursive: true});
const painel = await monta(false), previa = await monta(true);
fs.writeFileSync(path.join(AQUI, 'dist/painel.html'), painel);
fs.writeFileSync(path.join(AQUI, 'dist/previa.html'), previa);
const gz = zlib.gzipSync(Buffer.from(painel, 'utf8'), {level: 9});
console.log(`dist/painel.html  ${kb(Buffer.byteLength(painel))}  (gzip ${kb(gz.length)})`);
console.log(`dist/previa.html  ${kb(Buffer.byteLength(previa))}`);
// frases que só existem no robô de mentira e na demonstração: não podem ir para a placa
if (/corte_mv: motores bloqueados|Demonstração: nada|DEMONSTRAÇÃO/.test(painel)) throw new Error('o painel da placa não pode conter o robô de mentira');

if (arg('--previa')) {
  const destino = path.join(RAIZ, 'docs/ui/painel_navegador.html');
  fs.writeFileSync(destino, previa);
  console.log(`prévia -> ${destino}`);
}

if (arg('--firmware')) {
  const destino = path.join(RAIZ, 'Firmwares/UGV_AMR/pagina.h');
  const cabeca = `// Interface web embutida. Sem CDN: funciona na rede do próprio robô, sem internet.
// ARQUIVO GERADO: não edite à mão. Fonte em Painel_Web/src; gere com \`node Painel_Web/build.mjs --firmware\`.
#pragma once
#include <pgmspace.h>
`;
  const bytes = [...gz].map((b) => b.toString());
  const linhas = [];
  for (let i = 0; i < bytes.length; i += 24) linhas.push('  ' + bytes.slice(i, i + 24).join(','));
  const h = `${cabeca}
// Página compactada com gzip: a rota "/" precisa enviar o cabeçalho "Content-Encoding: gzip".
#define PAGINA_GZIP 1
const size_t PAGINA_TAM = ${gz.length};
const uint8_t PAGINA[] PROGMEM = {
${linhas.join(',\n')}
};
`;
  fs.writeFileSync(destino, h);
  console.log(`firmware -> ${destino}  ${kb(Buffer.byteLength(h))}`);
}
