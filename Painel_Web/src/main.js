// Plataforma de operação do Unmanned Ground Vehicle - Autonomous Mobile Robot.
// Uma página só, sem dependências externas: funciona na rede do próprio robô, sem internet.
import {AJUSTES_PADRAO, lados, movimento, integra, tetoMv, orientacaoFrente} from './kin.js';
import {avaliar, escalas, intervalos, novaBaseGas, pior} from './faixas.js';
import {GRUPOS} from './campos.js';
import {apiDoRobo} from './api.js';
import {apiDeDemonstracao} from './demo.js';
import {$, $$, el, texto, nivel, selo, PALAVRA, criaEscala, desenhaMini, desenhaGrafico, desenhaMapa} from './ui.js';
import {criarGemeo} from './gemeo3d.js';

const api = DEMO ? apiDeDemonstracao() : apiDoRobo();

// ---------------------------------------------------------------------------------------------
// Estado do painel
// ---------------------------------------------------------------------------------------------
const PREF = {papel: 'comando', kVel: 1, kGiro: 1, alcance: 3000, tema: 'sistema'};
try { Object.assign(PREF, JSON.parse(localStorage.getItem('ugv_amr_painel') || '{}')); } catch (e) { /* sem armazenamento */ }
delete PREF.frente; // a orientação vem do ajuste salvo na placa, nunca de uma preferência do navegador
const gravaPrefs = () => { try { localStorage.setItem('ugv_amr_painel', JSON.stringify(PREF)); } catch (e) { /* idem */ } };
if (!['sistema', 'claro', 'escuro'].includes(PREF.tema)) PREF.tema = 'sistema';
const temaSistema = window.matchMedia?.('(prefers-color-scheme: light)');
const aplicaTema = () => { document.documentElement.dataset.tema = PREF.tema === 'sistema' ? (temaSistema?.matches ? 'claro' : 'escuro') : PREF.tema; };
aplicaTema();
temaSistema?.addEventListener?.('change', () => { if (PREF.tema === 'sistema') aplicaTema(); });
const frenteDaPlaca = () => S.temAjustes ? orientacaoFrente(S.aj.lidar_offset) : null;

const S = {
  e: null,                       // último estado recebido do robô
  aj: {...AJUSTES_PADRAO}, temAjustes: false,
  esc: escalas(AJUSTES_PADRAO),
  av: null,                      // avaliação verde/amarelo/vermelho de cada dado
  varredura: null,
  x: {respostaMs: null, falhas: 0, ruinsPct: null, gasRazao: null, semRobo: false},
  l: null, mov: {v: 0, w: 0},
  esteiras: {esq: 0, dir: 0}, // passagem estimada da borracha, em mm, da mesma conta dos motores
  pose: {x: 0, y: 0, rumo: 0}, trilha: [],
  temEstado: true,               // o firmware tem GET /api/estado?
  sujo: false,
};
let gemeo = null;
const MODOS = {manual: 'Manual', assistido: 'Assistido', autonomo: 'Autônomo'};
const NOTA_MODO = {
  manual: 'Você dirige. O LiDAR não interfere. Sem comando por 0,5 s, os motores param; voltam quando o comando chega.',
  assistido: 'Você dirige; o LiDAR freia e bloqueia o avanço e os giros. Sem comando ou sem LiDAR, os motores esperam.',
  autonomo: 'O robô segue o vão mais livre e desvia dos obstáculos. A potência vira o teto de velocidade. Continua sem esta página; para se perder o Wi-Fi.',
};
const AVISOS = [
  [/^Bateria abaixo/, () => 'Bateria abaixo do corte: motores bloqueados. Recarregue ou troque as células.'],
  [/^Falha de PWM/, () => 'Falha no acionamento dos motores: motores bloqueados. Reinicie o robô.'],
  [/^Alimentacao fora/, (e) => (e.vbat < 3000 ? 'Sem bateria: a placa está só no USB e os motores não têm alimentação.' : e.vbat > 8700 ? 'Tensão acima de 8,7 V: motores em pausa.' : 'Bateria abaixo de 6,0 V: se continuar, o robô desarma. Recarregue ou troque as células.')],
  [/^LiDAR sem dados/, () => 'LiDAR sem dados: assistido e autônomo não armam. Confira o cabo e a rotação.'],
  [/^LiDAR reporta falha/, () => 'O LiDAR reporta falha: assistido e autônomo bloqueados.'],
  [/^Autonomo preso/, () => 'Autônomo sem saída: o robô espera e tenta de novo.'],
  [/^OTA desligado/, () => 'Atualização pela rede desligada: defina ADMIN_SENHA em segredos.h e regrave.'],
];
const textoAviso = (e) => {
  if (Number.isInteger(e.cod) && e.cod >= 1 && e.cod <= AVISOS.length) return AVISOS[e.cod - 1][1](e);
  for (const [re, f] of AVISOS) if (re.test(e.aviso)) return f(e);
  return e.aviso;
};

const virg = (s) => s.replace('.', ',');
const F = {
  v2: (mv) => virg((mv / 1000).toFixed(2)), v1: (mv) => virg((mv / 1000).toFixed(1)),
  n0: (x) => String(Math.round(x)), n1: (x) => virg(x.toFixed(1)), n2: (x) => virg(x.toFixed(2)),
  pct: (x) => `${Math.round(x * 100)} %`,
};
const duracao = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`; };

// ---------------------------------------------------------------------------------------------
// Histórico (5 minutos a 2 amostras por segundo) e registro de eventos
// ---------------------------------------------------------------------------------------------
const NH = 600, CANAIS = ['vbat', 'esq', 'dir', 'vel', 'livre', 'perto', 'hz', 't', 'u', 'p', 'g', 'gas_rel', 'rssi', 'lat'];
const H = {i: 0, n: 0, t: new Float64Array(NH), c: Object.fromEntries(CANAIS.map((k) => [k, new Float32Array(NH).fill(NaN)]))};
function amostra(v) {
  H.t[H.i] = Date.now();
  for (const k of CANAIS) H.c[k][H.i] = v[k] == null ? NaN : v[k];
  H.i = (H.i + 1) % NH; H.n = Math.min(H.n + 1, NH);
}
const serie = (k) => { const r = new Float32Array(H.n); for (let j = 0; j < H.n; j++) r[j] = H.c[k][(H.i - H.n + j + NH) % NH]; return r; };

const eventos = [];
function registra(n, msg) {
  const ev = {t: new Date(), n, msg};
  eventos.unshift(ev);
  if (eventos.length > 200) eventos.pop();
  const lista = $('#registro');
  lista.prepend(el('li', {}, el('span', {class: 'num suave'}, ev.t.toLocaleTimeString('pt-BR')), el('span', {class: 'selo', 'data-n': n}, n === 'nd' ? 'Registro' : PALAVRA[n]), el('span', {}, msg)));
  while (lista.children.length > 200) lista.lastChild.remove();
}

// ---------------------------------------------------------------------------------------------
// Dados mostrados em cartões: nome, unidade, escala, valor e histórico
// ---------------------------------------------------------------------------------------------
// mesma fórmula do firmware (publicada por MQTT); só faz sentido com a pressão na faixa normal
const altitude = (e) => (e.bme && S.av.pressao.n === 'ok' ? `Altitude pela pressão: ${Math.round(44330 * (1 - (e.bme.p / 1013.25) ** 0.1903))} m` : '');
const DADOS = [
  {id: 'bateria', onde: 'dEnergia', nome: 'Bateria', un: 'V', esc: 'bateria', grande: 1, v: (e) => e.vbat, f: F.v2, h: 'vbat', extra: (e) => (e.vbat >= 3000 ? `${F.v2(e.vbat / 2)} V por célula (2 em série)` : '')},
  {id: 'velocidade', onde: 'dEnergia', nome: 'Velocidade estimada', un: 'm/s', grande: 1, v: () => Math.abs(S.mov.v) / 1000, f: F.n2, h: 'vel', extra: () => `Giro estimado: ${F.n0((S.mov.w * 180) / Math.PI)} °/s`},
  {id: 'livre', onde: 'dLidar', nome: 'Livre à frente', un: 'mm', esc: 'distancia', v: (e) => (e.lidar.dps ? e.livre : null), f: F.n0, h: 'livre'},
  {id: 'perto', onde: 'dLidar', nome: 'Mais próximo', un: 'mm', esc: 'distancia', v: (e) => (e.lidar.dps && e.perto ? e.perto : null), f: F.n0, h: 'perto'},
  {id: 'lidarHz', onde: 'dLidar', nome: 'Rotação', un: 'Hz', esc: 'lidarHz', v: (e) => (e.lidar.dps ? e.lidar.dps / 360 : null), f: F.n1, h: 'hz', extra: (e) => `Controle do motor: ${e.lidar.pwm} %`},
  {id: 'lidarRuins', onde: 'dLidar', nome: 'Pacotes com erro', un: '%', esc: 'lidarRuins', v: () => S.x.ruinsPct, f: F.n1, extra: (e) => `${e.lidar.ok} bons, ${e.lidar.ruins} com erro`},
  {id: 'temperatura', onde: 'dAmbiente', nome: 'Temperatura', un: '°C', esc: 'temperatura', v: (e) => e.bme && e.bme.t, f: F.n1, h: 't'},
  {id: 'umidade', onde: 'dAmbiente', nome: 'Umidade', un: '%', esc: 'umidade', v: (e) => e.bme && e.bme.u, f: F.n1, h: 'u'},
  {id: 'pressao', onde: 'dAmbiente', nome: 'Pressão', un: 'hPa', esc: 'pressao', v: (e) => e.bme && e.bme.p, f: F.n1, h: 'p', extra: altitude},
  {id: 'gas', onde: 'dAmbiente', nome: 'Gás (resistência)', un: 'kΩ', esc: 'gas', pEsc: () => S.x.gasRazao, v: (e) => e.bme && e.bme.g, f: F.n1, h: 'g', extra: () => (S.x.gasRazao == null ? '' : `${F.pct(S.x.gasRazao)} do melhor ar da sessão`)},
  {id: 'sinal', onde: 'dRede', nome: 'Sinal do Wi-Fi', un: 'dBm', esc: 'sinal', v: (e) => (e.rssi && e.ip !== '192.168.4.1' ? e.rssi : null), f: F.n0, h: 'rssi'},
  {id: 'ar', onde: 'dAmbiente', nome: 'Índice do ar (relativo)', un: 'de 100', esc: 'ar', v: (e) => (e.bme && e.bme.iq >= 0 ? e.bme.iq : null), f: F.n0},
  {id: 'resposta', onde: 'dRede', nome: 'Tempo de resposta', un: 'ms', esc: 'resposta', v: () => (S.x.semRobo ? null : S.x.respostaMs), f: F.n0, h: 'lat'},
  {id: 'memoria', onde: 'dRede', nome: 'Memória livre', un: 'kB', esc: 'memoria', pEsc: (e) => e.heap, v: (e) => e.heap / 1024, f: F.n0},
];

function montaDados() {
  for (const d of DADOS) {
    d.valor = el('b', {}, '—');
    d.selo = el('span', {class: 'selo', 'data-n': 'nd'}, PALAVRA.nd);
    d.msg = el('div', {class: 'dado-msg'});
    d.no = el('div', {class: 'dado' + (d.grande ? ' grande' : ''), 'data-n': 'nd'},
      el('span', {class: 'dado-nome'}, d.nome), el('div', {class: 'dado-valor'}, d.valor, el('i', {}, d.un), d.selo));
    if (d.esc) { d.escala = criaEscala(S.esc[d.esc]); d.no.append(d.escala.svg); }
    d.no.append(d.msg);
    if (d.extra) { d.extraNo = el('div', {class: 'nota'}); d.no.append(d.extraNo); }
    if (d.h) { d.mini = el('canvas', {class: 'mini', 'aria-hidden': 'true'}); d.no.append(d.mini); }
    $('#' + d.onde).append(d.no);
  }
}

const motor = (lado) => {
  const barra = el('div', {class: 'barra'}), leitura = el('span', {class: 'num'});
  const no = el('div', {class: 'motor', 'data-n': 'nd'}, el('span', {'aria-hidden': 'true'}, lado[0]), el('div', {class: 'trilho'}, barra), leitura);
  no.setAttribute('role', 'img');
  return {no, barra, leitura, lado};
};
const MOT = {esq: motor('Esquerdo'), dir: motor('Direito')};
const LINHAS = {};
const linha = (onde, id, nome) => {
  const v = el('b', {}), s = el('span', {class: 'selo', 'data-n': 'nd'});
  $('#' + onde).append(el('div', {class: 'linha'}, el('span', {class: 'suave'}, nome), el('span', {}, v, ' ', s)));
  LINHAS[id] = {v, s};
};
function poeLinha(id, valor, n, palavra) {
  const l = LINHAS[id];
  texto(l.v, valor);
  l.s.hidden = !n;
  if (n) selo(l.s, n, palavra);
}

// ---------------------------------------------------------------------------------------------
// Chegada de um estado: mede, avalia, registra e marca para pintar
// ---------------------------------------------------------------------------------------------
const baseGas = novaBaseGas();
const janelaLidar = [];
let tEstado = 0, tAmostra = 0, antesAv = null, antesE = null;

function recebe(e, respostaMs) {
  const agora = performance.now();
  S.x.respostaMs = S.x.respostaMs == null ? respostaMs : S.x.respostaMs + 0.2 * (respostaMs - S.x.respostaMs);
  if (S.x.semRobo) registra('ok', 'O robô voltou a responder.');
  S.x.falhas = 0; S.x.semRobo = false;

  // pacotes do LiDAR com erro nos últimos 10 s
  if (janelaLidar.length && e.lidar.ok < janelaLidar[janelaLidar.length - 1].ok) janelaLidar.length = 0;   // o robô reiniciou
  if (!janelaLidar.length || agora - janelaLidar[janelaLidar.length - 1].t >= 1000) janelaLidar.push({t: agora, ok: e.lidar.ok, ruins: e.lidar.ruins});
  while (janelaLidar.length > 11) janelaLidar.shift();
  const a = janelaLidar[0], total = e.lidar.ok - a.ok + e.lidar.ruins - a.ruins;
  S.x.ruinsPct = janelaLidar.length > 1 && total > 0 ? ((e.lidar.ruins - a.ruins) / total) * 100 : null;
  S.x.gasRazao = e.bme ? baseGas(e.bme.g, agora / 1000, e.uptime) : null;

  // movimento estimado pela tensão aplicada (sem encoder nem IMU)
  S.l = lados(e, S.aj);
  S.mov = movimento(S.l.esq.vel, S.l.dir.vel, PREF.kVel, PREF.kGiro);
  const dt = tEstado ? Math.min((agora - tEstado) / 1000, 0.5) : 0;
  tEstado = agora;
  if (dt && (S.mov.v || S.mov.w)) {
    S.pose = integra(S.pose, S.mov.v, S.mov.w, dt);
    S.esteiras.esq += S.l.esq.vel * dt;
    S.esteiras.dir += S.l.dir.vel * dt;
    const u = S.trilha[S.trilha.length - 1];
    if (!u || Math.hypot(S.pose.x - u.x, S.pose.y - u.y) > 20) { S.trilha.push({x: S.pose.x, y: S.pose.y}); if (S.trilha.length > 1500) S.trilha.shift(); }
  }

  S.e = e;
  avalia();
  eventosDe(e);

  if (agora - tAmostra >= 500) {
    tAmostra = agora;
    amostra({vbat: e.vbat, esq: e.esq, dir: e.dir, vel: Math.abs(S.mov.v) / 1000, livre: e.lidar.dps ? e.livre : null, perto: e.lidar.dps && e.perto ? e.perto : null,
      hz: e.lidar.dps ? e.lidar.dps / 360 : null, t: e.bme && e.bme.t, u: e.bme && e.bme.u, p: e.bme && e.bme.p, g: e.bme && e.bme.g, gas_rel: S.x.gasRazao,
      rssi: e.rssi && e.ip !== '192.168.4.1' ? e.rssi : null, lat: S.x.respostaMs});
    S.sujoLento = true;
  }
  S.sujo = true;
}

function avalia() {
  S.av = avaliar(S.e, S.aj, S.x);
  const nMot = pior(S.av.motorEsq.n, S.av.motorDir.n);
  S.av.velocidade = {n: nMot, msg: nMot === 'nd' ? '' : 'Teto teórico, sem carga', rot: 'Parado'};
}

const VIGIADOS = {bateria: 'Bateria', lidar: 'LiDAR', temperatura: 'Temperatura', umidade: 'Umidade', pressao: 'Pressão', gas: 'Gás', sinal: 'Sinal do Wi-Fi', memoria: 'Memória'};
function eventosDe(e) {
  if (antesE) {
    if (e.parado !== antesE.parado) registra(e.parado ? 'nd' : 'ok', e.parado ? 'Parado.' : `Armado em modo ${MODOS[e.modo].toLowerCase()}.`);
    if (e.modo !== antesE.modo) registra('nd', `Modo ${MODOS[e.modo].toLowerCase()}.`);
    if (e.aviso !== antesE.aviso) registra(e.aviso ? S.av.aviso.n : 'ok', e.aviso ? textoAviso(e) : 'Aviso encerrado.');
    if (e.uptime < antesE.uptime) registra('at', `O robô reiniciou (${S.av.reset.msg.toLowerCase()}).`);
    for (const k in VIGIADOS) {
      const n = S.av[k].n, antes = antesAv[k].n;
      if (n === antes || n === 'nd' || (antes === 'nd' && n === 'ok')) continue;
      registra(n, n === 'ok' ? `${VIGIADOS[k]} voltou ao normal.` : `${VIGIADOS[k]} — ${S.av[k].msg}.`);
    }
  } else registra('ok', `Ligado ao robô (firmware ${e.versao}).`);
  antesE = e; antesAv = S.av;
}

// ---------------------------------------------------------------------------------------------
// Pintura (no máximo uma vez por quadro)
// ---------------------------------------------------------------------------------------------
const SEM_ROBO = 'Sem resposta do robô. Ele para sozinho em 0,5 s no manual e no assistido, e em 2 s no autônomo.';
function pinta() {
  requestAnimationFrame(pinta);
  if (!S.sujo) return;
  S.sujo = false;
  const e = S.e, av = S.av, x = S.x;
  document.body.classList.toggle('sem-robo', x.semRobo);
  if (!e) {      // ainda sem nenhum estado: só o topo
    if (x.semRobo) { selo($('#pEstado'), 'cr', 'SEM RESPOSTA'); nivel($('#aviso'), 'cr'); texto($('#aviso'), SEM_ROBO); $('#aviso').hidden = false; }
    return;
  }

  // topo
  selo($('#pEstado'), x.semRobo ? 'cr' : av.estado.n, x.semRobo ? 'SEM RESPOSTA' : `${av.estado.n === 'cr' ? 'BLOQUEADO' : e.parado ? 'PARADO' : 'ARMADO'} · ${MODOS[e.modo]}`);
  nivel($('#pBateria'), av.bateria.n); texto($('#pBateria b'), `${F.v2(e.vbat)} V`);
  nivel($('#pLigacao'), av.resposta.n); texto($('#pLigacao .lg'), PREF.papel === 'comando' ? 'Comando' : 'Observador'); texto($('#pLigacao b'), x.semRobo ? 'sem resposta' : `${F.n0(x.respostaMs)} ms`);
  const faixa = $('#aviso');
  const msgAviso = x.semRobo ? SEM_ROBO : e.aviso ? textoAviso(e) : '';
  faixa.hidden = !msgAviso;
  if (msgAviso) { nivel(faixa, x.semRobo ? 'cr' : av.aviso.n); texto(faixa, msgAviso); }

  // comando
  for (const b of $$('[data-m]')) { const on = b.dataset.m === e.modo; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  texto($('#notaModo'), NOTA_MODO[e.modo]);
  const armar = $('#armar');
  nivel(armar, e.parado ? 'nd' : 'ok');
  texto(armar, e.parado ? 'Armar' : 'Armado: tocar para parar');
  if (!e.parado) texto($('#notaArmar'), '');
  texto($('#rotPot'), e.modo === 'autonomo' ? 'Teto de velocidade' : 'Potência');
  const sub = $('#sport'), ligada = !!S.aj.modo_sport;
  sub.classList.toggle('on', ligada); sub.setAttribute('aria-pressed', ligada);
  texto(sub, ligada ? `Modo sport: ligado (até ${F.v1(tetoMv(S.aj))} V)` : 'Modo sport: desligado');

  // cartões de dados
  for (const d of DADOS) {
    const bruto = d.v(e), a = av[d.id];
    texto(d.valor, bruto == null || Number.isNaN(bruto) ? '—' : d.f(bruto));
    nivel(d.no, a.n); selo(d.selo, a.n, a.n === 'nd' ? a.rot : undefined); texto(d.msg, a.msg);
    if (d.escala) d.escala.poe(d.pEsc ? d.pEsc(e) : bruto);
    if (d.extraNo) texto(d.extraNo, d.extra(e));
  }
  // motores
  for (const k of ['esq', 'dir']) {
    const m = MOT[k], pct = e[k], a = av[k === 'esq' ? 'motorEsq' : 'motorDir'], larg = Math.min(Math.abs(pct), 100) / 2;
    nivel(m.no, a.n);
    m.barra.style.width = `${larg}%`; m.barra.style.left = `${pct >= 0 ? 50 : 50 - larg}%`;
    const leitura = `${pct} % · ${F.v1(a.mv)} V`;
    texto(m.leitura, leitura);
    m.no.setAttribute('aria-label', `Motor ${m.lado.toLowerCase()}: ${leitura}. ${a.msg}`);
  }
  poeLinha('teto', `${F.v1(tetoMv(S.aj))} V`, av.sport.n, S.aj.modo_sport ? 'Modo sport' : 'Contínuo');
  poeLinha('partida', `${F.v1(Math.min(S.aj.vmin_mv, tetoMv(S.aj)))} V`);
  poeLinha('corte', `${F.v1(S.esc.bateria.faixas[0][0])} V`);
  poeLinha('ip', e.ip);
  poeLinha('mqtt', av.mqtt.msg, av.mqtt.n === 'nd' ? null : av.mqtt.n);
  poeLinha('reset', av.reset.msg, av.reset.n);
  poeLinha('ligado', duracao(e.uptime));
  poeLinha('firmware', e.versao);

  // selos dos grupos
  selo($('#sEnergia'), pior(av.bateria.n, av.motorEsq.n === 'at' || av.motorDir.n === 'at' ? 'at' : 'ok'));
  selo($('#sLidar'), pior(av.lidar.n, av.livre.n === 'nd' ? 'ok' : av.livre.n), av.lidar.n === 'cr' || av.lidar.n === 'at' ? undefined : av.livre.n === 'cr' ? 'Parar' : av.livre.n === 'at' ? 'Frear' : 'Caminho livre');
  selo($('#sAmbiente'), av.ambiente.n === 'nd' ? 'ok' : av.ambiente.n);
  selo($('#sRede'), pior(av.resposta.n, av.sinal.n === 'nd' ? 'ok' : av.sinal.n, av.memoria.n, av.reset.n === 'cr' ? 'at' : 'ok'));
  selo($('#sMapa'), av.livre.n, av.livre.n === 'nd' ? 'Sem LiDAR' : av.livre.msg);
  for (const [id, a, nome] of [['hudEsq', av.motorEsq, 'Esteira esq.'], ['hudDir', av.motorDir, 'Esteira dir.'], ['hudLidar', av.lidar, 'LiDAR']]) selo($('#' + id), a.n, nome + ': ' + (a.rot || PALAVRA[a.n]));
  selo($('#hudBateria'), av.bateria.n, `Bateria: ${Number.isFinite(e.vbat) ? F.v2(e.vbat) + ' V' : '—'} · ${av.bateria.rot || PALAVRA[av.bateria.n]}`);
  texto($('#notaAmbiente'), e.bme ? 'Temperatura e umidade são do ar junto ao sensor, não da bateria. O sensor não identifica quais gases há no ar. O índice compara gás e umidade com o ar mais limpo medido desde que a placa ligou; não é o IAQ da Bosch.' : 'Sem leitura do BME688 há mais de 10 s: confira os fios SDA (21) e SCL (22).');

  const frente = frenteDaPlaca();
  texto($('#frenteVis'), frente === 'A' ? 'Frente: ponta do LiDAR' : frente === 'B' ? 'Frente: ponta do voltímetro' : 'Frente não confirmada: confira lidar_offset');
  texto($('#frenteLida'), frente === 'A' ? `Ponta do LiDAR (giro ${S.aj.lidar_offset}°)` : frente === 'B' ? `Ponta do voltímetro (giro ${S.aj.lidar_offset}°)` : `Não confirmada (${S.temAjustes ? S.aj.lidar_offset + '°' : 'sem leitura'})`);
  nivel($('#frenteVis'), frente ? 'ok' : 'at');
  if (!$('#palcoMapa').hidden) desenhaMapa($('#mapa'), {varredura: S.varredura, aj: S.aj, escalaDist: S.esc.distancia, livre: e.livre, lidarVivo: !!e.lidar.dps, alcance: PREF.alcance, frente, trilha: S.trilha, pose: S.pose, armado: !e.parado});
  $('#mapa').setAttribute('aria-label', e.lidar.dps ? `Mapa local do LiDAR. Livre à frente: ${e.livre} mm. Mais próximo: ${e.perto} mm.` : 'Mapa local: LiDAR sem dados.');
  $('#gemeo').setAttribute('aria-label', `Modelo 3D do robô; movimento estimado pela telemetria. Voltímetro: ${F.v2(e.vbat)} V.`);
  gemeo?.atualizar({pose: S.pose, esteiras: S.esteiras, frente, semRobo: x.semRobo, vbat: e.vbat});

  if (S.sujoLento) {
    S.sujoLento = false;
    for (const d of DADOS) if (d.mini) desenhaMini(d.mini, serie(d.h), av[d.id].n);
    if (!$('#telemetria').hidden) pintaGraficos();
  }
}

// ---------------------------------------------------------------------------------------------
// Telemetria: gráficos e CSV
// ---------------------------------------------------------------------------------------------
const GRAFICOS = [
  {t: 'Bateria', un: 'V', c: [['vbat', 'Tensão']], esc: 'bateria', cheio: 1, f: F.v1},
  {t: 'Motores', un: '%', c: [['esq', 'Esquerdo'], ['dir', 'Direito']], faixa: [-100, 100], f: F.n0},
  {t: 'Distâncias', un: 'mm', c: [['livre', 'Livre à frente'], ['perto', 'Mais próximo']], esc: 'distancia', cheio: 1, f: F.n0},
  {t: 'Velocidade estimada', un: 'm/s', c: [['vel', 'Velocidade']], faixa: [0, 0.4], f: F.n2},
  {t: 'Rotação do LiDAR', un: 'Hz', c: [['hz', 'Rotação']], esc: 'lidarHz', vao: 2, f: F.n1},
  {t: 'Temperatura', un: '°C', c: [['t', 'Temperatura']], esc: 'temperatura', vao: 6, f: F.n1},
  {t: 'Umidade', un: '%', c: [['u', 'Umidade']], esc: 'umidade', vao: 20, f: F.n0},
  {t: 'Pressão', un: 'hPa', c: [['p', 'Pressão']], esc: 'pressao', vao: 4, f: F.n1},
  {t: 'Gás relativo', un: '% do melhor ar da sessão', c: [['gas_rel', 'Referência']], esc: 'gas', cheio: 1, f: F.pct},
  {t: 'Sinal do Wi-Fi', un: 'dBm', c: [['rssi', 'Sinal']], esc: 'sinal', cheio: 1, f: F.n0},
  {t: 'Tempo de resposta', un: 'ms', c: [['lat', 'Resposta']], esc: 'resposta', vao: 200, f: F.n0},
];
function montaGraficos() {
  for (const gr of GRAFICOS) {
    gr.canvas = el('canvas', {role: 'img', 'aria-label': `Gráfico de ${gr.t.toLowerCase()} nos últimos 5 minutos`});
    $('#graficos').append(el('div', {class: 'grafico'}, el('div', {class: 'linha'}, el('b', {}, gr.t), el('span', {class: 'suave'}, gr.un)), gr.canvas));
  }
}
function pintaGraficos() {
  for (const gr of GRAFICOS) desenhaGrafico(gr.canvas, {series: gr.c.map(([k, nome]) => ({nome, dados: serie(k)})), escala: gr.esc && S.esc[gr.esc], faixa: gr.faixa, vao: gr.vao, cheio: gr.cheio, f: gr.f});
}
function baixaCsv() {
  const linhas = ['hora;' + CANAIS.join(';')];
  for (let j = 0; j < H.n; j++) {
    const i = (H.i - H.n + j + NH) % NH;
    linhas.push(new Date(H.t[i]).toISOString() + ';' + CANAIS.map((k) => (Number.isNaN(H.c[k][i]) ? '' : virg(String(+H.c[k][i].toFixed(3))))).join(';'));
  }
  const a = el('a', {href: URL.createObjectURL(new Blob(['﻿' + linhas.join('\r\n')], {type: 'text/csv'})), download: `ugv-amr-telemetria-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------------------------------------------------------------------------------------
// Comando: mesmo contrato do painel anterior (cada envio é também o "estou vivo")
// ---------------------------------------------------------------------------------------------
const teclas = new Set(), botoes = new Set();
function eixo() {
  let v = 0, w = 0;
  for (const b of botoes) { v += +b.dataset.v; w += +b.dataset.w; }
  if (teclas.has('w')) v++;
  if (teclas.has('s')) v--;
  if (teclas.has('d')) w++;
  if (teclas.has('a')) w--;
  const k = +$('#pot').value;
  // No autônomo o robô decide o rumo; v leva só o teto de potência.
  if (S.e && S.e.modo === 'autonomo') return {v: k, w: 0};
  return {v: Math.sign(v) * k, w: Math.sign(w) * k};
}
let ocupado = false, tObservador = 0;
async function ciclo() {
  if (ocupado || document.hidden) return;
  const comanda = $('#operacao').hidden === false && (PREF.papel === 'comando' || !S.temEstado);
  if (!comanda && !S.temEstado) return;
  if (!comanda && performance.now() - tObservador < 250) return;
  tObservador = performance.now();
  ocupado = true;
  const t0 = performance.now();
  try {
    const {v, w} = eixo();
    const e = comanda ? await api.comando(v, w) : await api.estado();
    recebe(e, performance.now() - t0);
  } catch (erro) {
    if (!comanda && erro.status === 404) { S.temEstado = false; avisaPapel(); }
    else if (++S.x.falhas >= 3 && !S.x.semRobo) { S.x.semRobo = true; S.sujo = true; if (S.e) avalia(); registra('cr', S.e ? 'O robô parou de responder.' : 'Sem resposta do robô.'); }
  }
  ocupado = false;
}
// Acende o botão que corresponde à combinação de teclas (W+A acende a diagonal).
function marcaTeclas() {
  let v = 0, w = 0;
  if (teclas.has('w')) v++;
  if (teclas.has('s')) v--;
  if (teclas.has('d')) w++;
  if (teclas.has('a')) w--;
  for (const b of $$('.dir button')) b.classList.toggle('ativo', botoes.has(b) || ((v !== 0 || w !== 0) && +b.dataset.v === v && +b.dataset.w === w));
}
const solta = () => { teclas.clear(); botoes.clear(); for (const b of $$('.dir button')) b.classList.remove('ativo'); };

// A parada é repetida até o robô confirmar.
let parando = false, tParou = -1e9;
function parar() {
  solta();
  tParou = performance.now();
  if (parando) return;
  parando = true;
  const tenta = () => api.parar().then(() => { parando = false; }, () => setTimeout(tenta, 200));
  tenta();
}

let tArmar = 0;
async function armar() {
  // Um toque de parada nunca pode virar um pedido de armar (por exemplo, espaço com o foco neste botão).
  if (!S.e || performance.now() - tParou < 600) return;
  if (!S.e.parado) return parar();
  texto($('#notaArmar'), '');
  try { await api.armar(); } catch (e) { return texto($('#notaArmar'), 'O pedido de armar não chegou ao robô.'); }
  clearTimeout(tArmar);
  tArmar = setTimeout(() => { if (S.e && S.e.parado) texto($('#notaArmar'), `O robô não armou. ${S.e.aviso ? textoAviso(S.e) : 'Confira se o painel está no papel de comando.'}`); }, 900);
}

async function alternaSport() {
  const liga = !S.aj.modo_sport;
  if (liga && !confirm(`Ligar o modo sport?\n\nOs motores passam a receber até ${F.v1(S.aj.vmax_sport_mv)} V, acima dos 6 V nominais, e aquecem mais.\nUse só em rampa íngreme ou para sair do lugar. O robô será desarmado.`)) return;
  try { await api.gravarAjustes({modo_sport: liga ? 1 : 0}); registra(liga ? 'at' : 'ok', `Modo sport ${liga ? 'ligado' : 'desligado'}.`); } catch (e) { registra('cr', 'Não foi possível mudar o modo sport.'); }
  leAjustes();
}

function ligaComando() {
  for (const b of $$('.dir button')) {
    b.addEventListener('pointerdown', (ev) => { b.setPointerCapture(ev.pointerId); botoes.add(b); b.classList.add('ativo'); ciclo(); });
    for (const tipo of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(tipo, () => { botoes.delete(b); b.classList.remove('ativo'); ciclo(); });
    b.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  addEventListener('keydown', (ev) => {
    const digitando = ev.target.matches && ev.target.matches('input:not([type=range]), select, textarea');
    if (ev.code === 'Space') { if (!digitando) ev.preventDefault(); parar(); return; }
    if (digitando || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const k = ev.key.toLowerCase();
    if ('wasd'.includes(k) && k.length === 1 && PREF.papel === 'comando') { teclas.add(k); marcaTeclas(); }
  });
  addEventListener('keyup', (ev) => {
    if (ev.code === 'Space') { ev.preventDefault(); return; }     // espaço só para: não aciona o botão em foco
    const k = ev.key.toLowerCase();
    if (teclas.delete(k)) marcaTeclas();
  });
  addEventListener('blur', solta);
  document.addEventListener('visibilitychange', solta);
  $('#parar').addEventListener('click', parar);
  $('#armar').addEventListener('click', armar);
  for (const b of $$('[data-m]')) b.addEventListener('click', () => api.modo(b.dataset.m).catch(() => registra('cr', 'A troca de modo não chegou ao robô.')));
  $('#sport').addEventListener('click', alternaSport);
  $('#pot').addEventListener('input', () => texto($('#potVal'), $('#pot').value));
  for (const b of $$('[data-alc]')) b.addEventListener('click', () => { PREF.alcance = +b.dataset.alc; gravaPrefs(); marcaAlcance(); S.sujo = true; });
  $('#zerar').addEventListener('click', () => { S.pose = {x: 0, y: 0, rumo: 0}; S.trilha = []; S.sujo = true; });
}
const marcaAlcance = () => { for (const b of $$('[data-alc]')) { const on = +b.dataset.alc === PREF.alcance; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } };

// ---------------------------------------------------------------------------------------------
// Varredura e ajustes
// ---------------------------------------------------------------------------------------------
async function leVarredura() {
  if (!document.hidden) { try { S.varredura = await api.varredura(); S.sujo = true; } catch (e) { /* o ciclo de estado já acusa a falta de resposta */ } }
  setTimeout(leVarredura, 250);
}

const CAMPO = {};   // chave -> {entrada, no, ajuda, textoAjuda, min, max}

function montaAjustes(aj) {
  const raiz = $('#gruposAjustes');
  raiz.textContent = '';
  for (const k in CAMPO) delete CAMPO[k];
  const conhecidas = new Set(GRUPOS.flatMap(([, campos]) => campos.map((c) => c[0])));
  const outros = Object.keys(aj).filter((k) => !conhecidas.has(k)).map((k) => [k, k, '', -2147483648, 2147483647, 'Ajuste que este painel ainda não conhece.']);
  for (const [titulo, campos] of [...GRUPOS, ...(outros.length ? [['Outros', outros]] : [])]) {
    const grade = el('div', {class: 'campos'});
    for (const [chave, nome, un, min, max, ajuda] of campos) {
      if (!(chave in aj)) continue;
      const id = 'aj-' + chave;
      const entrada = un === 'sn'
        ? el('select', {id, name: chave}, el('option', {value: 0}, 'Não'), el('option', {value: 1}, 'Sim'))
        : el('input', {id, name: chave, type: 'number', min, max, step: 1, inputmode: 'numeric', 'aria-describedby': id + '-ajuda'});
      const textoAjuda = `${ajuda}${un !== 'sn' ? ` De ${min} a ${max}.` : ''}`.trim();
      const pAjuda = el('small', {id: id + '-ajuda'}, textoAjuda);
      const no = el('div', {class: 'campo'}, el('label', {for: id}, nome),
        un && un !== 'sn' ? el('div', {class: 'unid'}, entrada, el('span', {class: 'suave'}, un)) : entrada, pAjuda, el('small', {}, 'Nome na placa: ', el('code', {}, chave)));
      entrada.addEventListener('input', confereAjustes);
      CAMPO[chave] = {entrada, no, ajuda: pAjuda, textoAjuda, min, max, un};
      if (chave === 'lidar_hz') {
        const nominal = el('button', {type: 'button', class: 'botao'}, 'Usar 6 Hz · padrão do fabricante');
        nominal.addEventListener('click', () => { entrada.value = 6; confereAjustes(); });
        no.append(nominal);
      }
      grade.append(no);
    }
    if (grade.children.length) raiz.append(el('h3', {style: 'margin:12px 0 8px;font-size:14px'}, titulo), grade);
  }
  poeAjustesNaTela(aj);
}
function poeAjustesNaTela(aj) {
  for (const k in CAMPO) CAMPO[k].entrada.value = aj[k];
  confereAjustes();
}
/** Devolve {mudancas, erros}. Marca os campos alterados e os inválidos. */
function confereAjustes() {
  const mudancas = {};
  let erros = 0;
  for (const k in CAMPO) {
    const c = CAMPO[k], bruto = c.entrada.value.trim(), v = Number(bruto);
    let erro = '';
    if (bruto === '' || !Number.isInteger(v)) erro = 'Digite um número inteiro.';
    else if (v < c.min || v > c.max) erro = `Fora da faixa: de ${c.min} a ${c.max}.`;
    else if (k === 'frear_mm' && CAMPO.parar_mm && v <= Number(CAMPO.parar_mm.entrada.value)) erro = 'Precisa ser maior que a distância de parada.';
    const mudou = !erro && v !== S.aj[k];
    c.no.classList.toggle('erro', !!erro); c.no.classList.toggle('mudou', mudou);
    c.entrada.setAttribute('aria-invalid', !!erro);
    texto(c.ajuda, erro || c.textoAjuda);
    if (erro) erros++; else if (mudou) mudancas[k] = v;
  }
  const n = Object.keys(mudancas).length;
  $('#salvar').disabled = !n || !!erros;
  $('#descartar').disabled = !n && !erros;
  texto($('#estadoAjustes'), erros ? `${erros} campo${erros > 1 ? 's' : ''} com erro.` : n ? `${n} alteraç${n > 1 ? 'ões' : 'ão'} por salvar.` : 'Tudo salvo.');
  selo($('#sAjustes'), erros ? 'cr' : n ? 'at' : 'ok', erros ? 'Com erro' : n ? 'Por salvar' : 'Igual à placa');
  return {mudancas, erros};
}
async function leAjustes() {
  try {
    const aj = await api.ajustes();
    const editando = S.temAjustes && Object.keys(confereAjustes().mudancas).length > 0;
    S.aj = {...AJUSTES_PADRAO, ...aj};
    S.esc = escalas(S.aj);
    for (const d of DADOS) if (d.escala) d.escala.refaz(S.esc[d.esc]);
    if (!S.temAjustes || Object.keys(aj).some((k) => !(k in CAMPO))) montaAjustes(aj); else if (!editando) poeAjustesNaTela(aj); else confereAjustes();
    S.temAjustes = true;
    montaLegenda();
    S.sujo = true;
  } catch (e) { if (!S.temAjustes) texto($('#estadoAjustes'), 'Não foi possível ler os ajustes da placa.'); }
}
async function salvaAjustes(ev) {
  ev.preventDefault();
  const {mudancas, erros} = confereAjustes(), nomes = Object.keys(mudancas);
  if (erros || !nomes.length) return;
  const riscos = [];
  if (mudancas.modo_sport === 1) riscos.push('liga o modo sport (motores acima de 6 V)');
  if ('inv_esq' in mudancas || 'inv_dir' in mudancas) riscos.push('inverte o sentido de um motor');
  if ('lidar_offset' in mudancas || 'lidar_invertido' in mudancas) riscos.push('muda para onde o robô acha que é a frente do LiDAR');
  if (!confirm(`Salvar ${nomes.length} ajuste${nomes.length > 1 ? 's' : ''} na placa?\n\n${nomes.map((k) => `${k}: ${S.aj[k]} → ${mudancas[k]}`).join('\n')}\n\nO robô será desarmado.${riscos.length ? `\nAtenção: isto ${riscos.join('; ')}. Teste com o robô suspenso.` : ''}`)) return;
  try {
    await api.gravarAjustes(mudancas);
    registra('ok', `Ajustes salvos: ${nomes.join(', ')}.`);
    S.temAjustes = false;     // força reler e repor os campos
    await leAjustes();
  } catch (e) { texto($('#estadoAjustes'), 'Os ajustes não foram salvos: o robô não respondeu.'); registra('cr', 'Falha ao salvar ajustes.'); }
}

// ---------------------------------------------------------------------------------------------
// Sistema: papel do painel, Wi-Fi, firmware e legenda das cores
// ---------------------------------------------------------------------------------------------
function avisaPapel() {
  const sel = $('#modoPainel');
  if (!S.temEstado) { PREF.papel = 'comando'; sel.value = 'comando'; sel.querySelector('[value=observador]').disabled = true; texto($('#notaPapel'), 'Este firmware não tem a rota de leitura (/api/estado): o painel só funciona no papel de comando.'); }
  const obs = PREF.papel === 'observador';
  for (const b of [...$$('[data-m]'), $('#armar'), $('#sport'), ...$$('.dir button')]) b.disabled = obs;
  $('#pot').disabled = obs;
}
function ligaSistema() {
  const sel = $('#modoPainel');
  sel.value = PREF.papel;
  sel.addEventListener('change', () => { PREF.papel = sel.value; gravaPrefs(); solta(); avisaPapel(); registra('nd', PREF.papel === 'comando' ? 'Painel no papel de comando.' : 'Painel no papel de observador.'); });
  const tema = $('#temaPainel');
  tema.value = PREF.tema;
  tema.addEventListener('change', () => { PREF.tema = tema.value; gravaPrefs(); aplicaTema(); S.sujo = S.sujoLento = true; });
  for (const [id, chave] of [['kVel', 'kVel'], ['kGiro', 'kGiro']]) {
    const no = $('#' + id);
    no.value = PREF[chave];
    no.addEventListener('change', () => { const v = Math.min(Math.max(Number(no.value) || 1, +no.min), +no.max); PREF[chave] = v; no.value = v; gravaPrefs(); S.sujo = true; });
  }
  $('#formWifi').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const ssid = $('#ssid').value.trim();
    if (!ssid) return texto($('#estadoWifi'), 'Digite o nome da rede.');
    if (!confirm(`Gravar a rede "${ssid}" e reconectar?\n\nO robô será desarmado e pode mudar de endereço.`)) return;
    texto($('#estadoWifi'), 'Enviando...');
    try { texto($('#estadoWifi'), await api.wifi(ssid, $('#senha').value)); registra('at', `Rede Wi-Fi trocada para "${ssid}".`); } catch (e) { texto($('#estadoWifi'), 'A rede não foi gravada: o robô não respondeu.'); }
    $('#senha').value = '';
  });
  $('#formOta').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const arq = $('#bin').files[0];
    if (!arq) return texto($('#estadoOta'), 'Escolha o arquivo .bin.');
    if (!confirm(`Gravar ${arq.name} (${Math.round(arq.size / 1024)} kB) na placa?\n\nOs motores serão parados e o robô reinicia ao final.`)) return;
    try { texto($('#estadoOta'), await api.atualizar(arq, (p) => texto($('#estadoOta'), `Enviando: ${Math.round(p * 100)} %`))); registra('at', `Firmware enviado: ${arq.name}.`); } catch (e) { texto($('#estadoOta'), `Não gravou: ${e.message}.`); registra('cr', 'Falha ao enviar o firmware.'); }
  });
  $('#csv').addEventListener('click', baixaCsv);
  $('#formAjustes').addEventListener('submit', salvaAjustes);
  $('#descartar').addEventListener('click', () => poeAjustesNaTela(S.aj));
}

// Legenda gerada das mesmas escalas dos medidores: [nome, escala, formato, unidade, origem]
const LEGENDA = [
  ['Bateria', 'bateria', F.v1, 'V', 'Cortes do firmware e ajuste corte_mv'],
  ['Tensão nos motores', 'motor', F.v1, 'V', 'Nominal do motor da Vespa (3 a 6 V)'],
  ['Livre à frente e mais próximo', 'distancia', F.n0, 'mm', 'Ajustes parar_mm e frear_mm'],
  ['Rotação do LiDAR', 'lidarHz', F.n1, 'Hz', 'Ajuste lidar_hz, com folga de 0,5 Hz'],
  ['Pacotes do LiDAR com erro', 'lidarRuins', F.n0, '%', 'Padrão deste painel'],
  ['Temperatura', 'temperatura', F.n0, '°C', 'Padrão visual provisório para o ar junto ao sensor; não mede a bateria'],
  ['Umidade', 'umidade', F.n0, '%', 'Padrão deste painel (estática e condensação)'],
  ['Pressão', 'pressao', F.n0, 'hPa', 'Faixa de medição do BME688'],
  ['Gás', 'gas', F.pct, 'do melhor ar da sessão', 'Padrão deste painel, relativo'],
  ['Sinal do Wi-Fi', 'sinal', F.n0, 'dBm', 'Padrão deste painel'],
  ['Tempo de resposta', 'resposta', F.n0, 'ms', 'Padrão deste painel (no manual, os motores param após 500 ms sem comando)'],
  ['Memória livre', 'memoria', (b) => F.n0(b / 1024), 'kB', 'Padrão deste painel'],
];
function montaLegenda() {
  const tb = $('#tabelaCores');
  tb.textContent = '';
  const ROT = ['Verde', 'Amarelo', 'Vermelho', 'Origem'];
  const celulas = (textos) => textos.map((t, i) => el('td', {'data-r': ROT[i], class: i === 3 ? 'suave' : null}, t));
  tb.append(el('tr', {}, el('th', {scope: 'col'}, 'Dado'), ...[['ok', 'Verde'], ['at', 'Amarelo'], ['cr', 'Vermelho']].map(([n, t]) => el('th', {scope: 'col'}, el('span', {class: 'selo', 'data-n': n}, t))), el('th', {scope: 'col'}, 'De onde vem o limite')));
  for (const [nome, esc, f, un, origem] of LEGENDA) {
    const it = intervalos(S.esc[esc]);
    const frase = (lista) => lista.map(([de, ate]) => (de === -Infinity ? `abaixo de ${f(ate)}` : ate === Infinity ? `${f(de)} ou mais` : `de ${f(de)} a ${f(ate)}`)).join(' e ') || '—';
    tb.append(el('tr', {}, el('th', {scope: 'row'}, `${nome} (${un})`), ...celulas([frase(it.ok), frase(it.at), frase(it.cr), origem])));
  }
  for (const linhaFixa of [
    ['LiDAR (estado)', 'girando no alvo', 'rotação, pacotes ou controle fora', 'sem dados ou falha do sensor', 'Estado informado pelo firmware'],
    ['Último reinício', 'energia ou comando', 'motivo desconhecido', 'travamento, vigia ou queda de tensão', 'Motivo informado pela placa'],
    ['Avisos do firmware', 'sem aviso', 'aviso que não bloqueia', 'aviso com motores bloqueados', 'Texto do aviso'],
  ]) tb.append(el('tr', {}, el('th', {scope: 'row'}, linhaFixa[0]), ...celulas(linhaFixa.slice(1))));
}

// ---------------------------------------------------------------------------------------------
// Abas (setas mudam de aba, como pede o padrão de abas da WAI-ARIA)
// ---------------------------------------------------------------------------------------------
function ligaAbas() {
  const abas = $$('[role=tab]');
  const abre = (aba, foca) => {
    if (aba.id !== 'aba-operacao' && !$('#operacao').hidden) solta();  // trocar de aba não desarma
    for (const a of abas) { const on = a === aba; a.setAttribute('aria-selected', on); a.tabIndex = on ? 0 : -1; $('#' + a.getAttribute('aria-controls')).hidden = !on; }
    if (foca) aba.focus();
    S.sujo = S.sujoLento = true;
    if (aba.id === 'aba-telemetria') requestAnimationFrame(pintaGraficos);
  };
  abas.forEach((a, i) => {
    a.addEventListener('click', () => abre(a));
    a.addEventListener('keydown', (ev) => {
      const d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
      if (d) { ev.preventDefault(); abre(abas[(i + d + abas.length) % abas.length], true); }
      else if (ev.key === 'Home') { ev.preventDefault(); abre(abas[0], true); }
      else if (ev.key === 'End') { ev.preventDefault(); abre(abas[abas.length - 1], true); }
    });
  });
}

function ligaVisualizacao() {
  const mostra = (tipo) => {
    const tres = tipo === '3d' && !!gemeo;
    $('#palco3d').hidden = !tres; $('#controles3d').hidden = !tres;
    $('#palcoMapa').hidden = tres; $('#controlesMapa').hidden = tres;
    for (const b of $$('[data-vis]')) { const on = b.dataset.vis === (tres ? '3d' : 'mapa'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    texto($('#notaVis'), tres ? 'Modelo das fotos e cotas do Rocket Tank. Translação, giro e esteiras estimados dos comandos e da tensão; não há encoder nem IMU. Arraste para girar a câmera.' : 'Cima = zero grau do LiDAR; só representa a frente física quando a orientação estiver confirmada. Anéis medidos pelo LiDAR. Trajeto estimado, sem odometria.');
    if (tres) gemeo.redesenhar(); else S.sujo = true;
  };
  // o modelo é descompactado antes de abrir; os botões já valem enquanto isso
  criarGemeo($('#gemeo'))
    .catch((e) => { console.warn('Modelo 3D indisponível:', e); return null; })
    .then((criado) => {
      gemeo = criado;
      if (gemeo) { S.sujo = true; return; }
      $('[data-vis="3d"]').disabled = true; mostra('mapa');
      texto($('#notaVis'), 'Modelo 3D indisponível neste navegador; o mapa LiDAR continua disponível.');
    });
  for (const b of $$('[data-vis]')) b.addEventListener('click', () => mostra(b.dataset.vis));
  for (const b of $$('[data-vista]')) b.addEventListener('click', () => { gemeo?.vista(b.dataset.vista); for (const q of $$('[data-vista]')) { const on = q === b; q.classList.toggle('on', on); q.setAttribute('aria-pressed', on); } });
  for (const b of $$('[data-peca]')) b.addEventListener('click', () => { gemeo?.parte(b.dataset.peca); for (const q of $$('[data-peca]')) { const on = q === b; q.classList.toggle('on', on); q.setAttribute('aria-pressed', on); } });
}

// ---------------------------------------------------------------------------------------------
// Partida
// ---------------------------------------------------------------------------------------------
montaDados();
$('#motores').append(MOT.esq.no, MOT.dir.no);
linha('tetos', 'teto', 'Teto dos motores');
linha('tetos', 'partida', 'Tensão de partida');
linha('tetos', 'corte', 'Corte da bateria');
linha('linhasSistema', 'ip', 'Endereço');
linha('linhasSistema', 'mqtt', 'MQTT');
linha('linhasSistema', 'reset', 'Último reinício');
linha('linhasSistema', 'ligado', 'Ligado há');
linha('linhasSistema', 'firmware', 'Firmware');
montaGraficos();
montaLegenda();
ligaAbas();
ligaVisualizacao();
ligaComando();
ligaSistema();
marcaAlcance();
avisaPapel();
addEventListener('resize', () => { S.sujo = S.sujoLento = true; });
setInterval(ciclo, 100);
setInterval(() => { if (!document.hidden) leAjustes(); }, 15000);
leAjustes();
leVarredura();
requestAnimationFrame(pinta);
