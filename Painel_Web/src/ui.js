// Peças de tela: selo de estado, escala com as faixas, tendência, gráfico e mapa local.
import {M, lidarAFrente} from './kin.js';
import {nivelDe} from './faixas.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const COR = {ok: '#22c55e', at: '#eab308', cr: '#ef4444', nd: '#64748b'};
export const PALAVRA = {ok: 'Normal', at: 'Atenção', cr: 'Crítico', nd: 'Sem dado'};

export function el(tag, props, ...filhos) {
  const no = document.createElement(tag);
  for (const k in props || {}) {
    if (k === 'class') no.className = props[k];
    else if (k.startsWith('on')) no.addEventListener(k.slice(2), props[k]);
    else if (props[k] != null) no.setAttribute(k, props[k]);
  }
  for (const f of filhos.flat()) if (f != null) no.append(f);
  return no;
}
export const texto = (no, t) => { if (no.textContent !== t) no.textContent = t; };
export const nivel = (no, n) => { if (no.dataset.n !== n) no.dataset.n = n; };
export function selo(no, n, palavra) { nivel(no, n); texto(no, palavra ?? PALAVRA[n]); }

/** Barra com as faixas da escala e um ponteiro no valor atual. */
export function criaEscala(escala) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'escala'); svg.setAttribute('viewBox', '0 0 100 14'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  const faixas = document.createElementNS(NS, 'g'), ponteiro = document.createElementNS(NS, 'line');
  for (const [k, v] of [['y1', 0], ['y2', 14], ['stroke', '#fff'], ['stroke-width', 3], ['vector-effect', 'non-scaling-stroke'], ['stroke-linecap', 'round']]) ponteiro.setAttribute(k, v);
  svg.append(faixas, ponteiro);
  let atual = escala;
  const pos = (v) => ((Math.min(Math.max(v, atual.min), atual.max) - atual.min) / (atual.max - atual.min)) * 100;
  const refaz = (nova) => {
    atual = nova;
    let inicio = atual.min, h = '';
    for (const [limite, n] of atual.faixas) {
      const fim = Math.min(Math.max(limite, atual.min), atual.max);
      if (fim > inicio) { h += `<rect x="${pos(inicio)}" y="5" width="${pos(fim) - pos(inicio)}" height="4" fill="${COR[n]}"/>`; inicio = fim; }
    }
    faixas.innerHTML = h;
  };
  refaz(escala);
  const poe = (v) => {
    const some = v == null || Number.isNaN(v);
    ponteiro.setAttribute('visibility', some ? 'hidden' : 'visible');
    if (!some) { const x = pos(v).toFixed(2); ponteiro.setAttribute('x1', x); ponteiro.setAttribute('x2', x); }
  };
  poe(null);
  return {svg, poe, refaz};
}

/** Ajusta o tamanho real do canvas ao tamanho na tela. Devolve null se estiver escondido. */
export function tela(c) {
  const r = c.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(r.width), h = Math.round(r.height);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return {g, w, h};
}

/** Tendência: linha fina com o último ponto na cor do estado. */
export function desenhaMini(c, dados, n) {
  const t = tela(c);
  if (!t) return;
  const {g, w, h} = t;
  let lo = Infinity, hi = -Infinity, vistos = 0;
  for (const v of dados) if (!Number.isNaN(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); vistos++; }
  if (vistos < 2) return;
  const vao = Math.max(hi - lo, Math.abs(hi) * 0.02, 1e-6), meio = (hi + lo) / 2;
  lo = meio - vao * 0.6; hi = meio + vao * 0.6;
  const x = (i) => w - 3 - (dados.length - 1 - i) * ((w - 6) / 599), y = (v) => h - 3 - ((v - lo) / (hi - lo)) * (h - 6);
  g.strokeStyle = '#94a3b8'; g.lineWidth = 1.25; g.beginPath();
  let aberto = false, ux = 0, uy = 0;
  dados.forEach((v, i) => {
    if (Number.isNaN(v)) { aberto = false; return; }
    ux = x(i); uy = y(v);
    if (aberto) g.lineTo(ux, uy); else g.moveTo(ux, uy);
    aberto = true;
  });
  g.stroke();
  g.fillStyle = COR[n] || COR.nd; g.beginPath(); g.arc(ux, uy, 2.5, 0, 7); g.fill();
}

const CORES_LINHA = ['#60a5fa', '#c084fc'];

/** Gráfico de linha com as faixas da escala ao fundo. series: [{nome, dados}] */
export function desenhaGrafico(c, {series, escala, faixa, vao = 0, cheio, f}) {
  const t = tela(c);
  if (!t) return;
  const {g, w, h} = t, me = 44, md = 8, mt = 8, mb = 18;
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s.dados) if (!Number.isNaN(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const vazio = lo === Infinity;
  if (faixa) [lo, hi] = faixa;
  else if (cheio && escala) { lo = Math.min(escala.min, vazio ? escala.min : lo); hi = Math.max(escala.max, vazio ? escala.max : hi); }
  else if (vazio) { lo = escala ? escala.min : 0; hi = escala ? escala.max : 1; }
  else {
    const meio = (lo + hi) / 2, largura = Math.max((hi - lo) * 1.3, vao, Math.abs(meio) * 0.01, 1e-3);
    lo = meio - largura / 2; hi = meio + largura / 2;
    // a janela não sai da faixa do medidor (nada de tempo negativo, por exemplo), a menos que o dado saia
    if (escala && largura <= escala.max - escala.min) {
      if (lo < escala.min) { hi += escala.min - lo; lo = escala.min; }
      if (hi > escala.max) { lo -= hi - escala.max; hi = escala.max; }
    }
  }
  const X = (i, n) => w - md - (n - 1 - i) * ((w - me - md) / 599), Y = (v) => mt + (1 - (v - lo) / (hi - lo)) * (h - mt - mb);
  if (escala) {     // faixas ao fundo, recortadas na janela visível
    let inicio = -Infinity;
    for (const [limite, n] of escala.faixas) {
      const a = Math.max(inicio, lo), b = Math.min(limite, hi);
      if (b > a) { g.fillStyle = COR[n]; g.globalAlpha = 0.13; g.fillRect(me, Y(b), w - me - md, Y(a) - Y(b)); g.globalAlpha = 1; }
      inicio = limite;
    }
  }
  g.strokeStyle = '#273142'; g.fillStyle = '#94a3b8'; g.font = '11px system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'right'; g.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3, y = Math.round(Y(v)) + 0.5;
    g.beginPath(); g.moveTo(me, y); g.lineTo(w - md, y); g.stroke();
    g.fillText(f(v), me - 6, y);
  }
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText('-5 min', me, h - 4); g.textAlign = 'right'; g.fillText('agora', w - md, h - 4);
  series.forEach((s, k) => {
    g.strokeStyle = CORES_LINHA[k % 2]; g.lineWidth = 1.75; g.lineJoin = 'round'; g.beginPath();
    let aberto = false;
    s.dados.forEach((v, i) => {
      if (Number.isNaN(v)) { aberto = false; return; }
      const x = X(i, s.dados.length), y = Math.min(Math.max(Y(v), mt), h - mb);
      if (aberto) g.lineTo(x, y); else g.moveTo(x, y);
      aberto = true;
    });
    g.stroke();
  });
  if (series.length > 1) {
    g.textAlign = 'left'; let x = me + 4;
    series.forEach((s, k) => { g.fillStyle = CORES_LINHA[k % 2]; g.fillRect(x, mt + 2, 10, 3); g.fillStyle = '#dbe4ee'; g.fillText(s.nome, x + 14, mt + 8); x += g.measureText(s.nome).width + 30; });
  }
}

/**
 * Mapa local visto de cima, com o LiDAR na origem e a frente para cima.
 * o: {varredura, aj, escalaDist, livre, lidarVivo, alcance, frente ('A'|'B'), trilha [{x, y}], pose {x, y, rumo}, armado}
 */
export function desenhaMapa(c, o) {
  const t = tela(c);
  if (!t) return;
  const {g, w, h} = t, cx = w / 2, cy = h * 0.6, k = Math.min(w / 2 - 12, cy - 12) / o.alcance;
  const P = (frente, direita) => [cx + direita * k, cy - frente * k];
  // anéis de distância
  g.lineWidth = 1; g.font = '11px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom';
  const passo = o.alcance / 3;
  for (let i = 1; i <= 5; i++) {
    g.strokeStyle = '#273142'; g.beginPath(); g.arc(cx, cy, i * passo * k, 0, 7); g.stroke();
    if (i <= 3) { g.fillStyle = '#64748b'; g.fillText(`${((i * passo) / 1000).toLocaleString('pt-BR')} m`, cx + 4, cy - i * passo * k - 2); }
  }
  g.strokeStyle = '#1b2433'; g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, h); g.moveTo(0, cy); g.lineTo(w, cy); g.stroke();

  // corredor que o robô precisa à frente, pintado até a distância livre
  const meia = o.aj.meia_largura_mm, parar = o.aj.parar_mm, frear = Math.max(o.aj.frear_mm, parar + 50);
  if (o.lidarVivo) {
    const ate = Math.min(o.livre || 0, o.alcance * 1.2), n = o.livre ? nivelDe(o.escalaDist, o.livre) : 'cr';
    g.fillStyle = COR[n]; g.globalAlpha = 0.16;
    g.fillRect(cx - meia * k, cy - ate * k, 2 * meia * k, ate * k);
    g.globalAlpha = 1;
  }
  g.setLineDash([4, 4]); g.strokeStyle = '#38465c';
  g.beginPath(); g.moveTo(cx - meia * k, cy); g.lineTo(cx - meia * k, 0); g.moveTo(cx + meia * k, cy); g.lineTo(cx + meia * k, 0); g.stroke();
  g.setLineDash([]); g.lineWidth = 2;
  for (const [mm, n] of [[frear, 'at'], [parar, 'cr']]) { g.strokeStyle = COR[n]; g.beginPath(); g.moveTo(cx - meia * k, cy - mm * k); g.lineTo(cx + meia * k, cy - mm * k); g.stroke(); }

  // trajeto estimado, visto do robô
  const lf = o.frente ? lidarAFrente(o.frente) : 0;
  if (o.frente && o.trilha.length > 1) {
    const co = Math.cos(o.pose.rumo), se = Math.sin(o.pose.rumo);
    g.strokeStyle = '#60a5fa'; g.globalAlpha = 0.7; g.lineWidth = 1.5; g.setLineDash([2, 3]); g.beginPath();
    [...o.trilha, o.pose].forEach((p, i) => {
      const dx = p.x - o.pose.x, dy = p.y - o.pose.y, [x, y] = P(dx * co + dy * se - lf, -dx * se + dy * co);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    });
    g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  }

  // varredura: área vista e pontos na cor da zona
  const v = o.varredura;
  if (v && o.lidarVivo) {
    const pts = v.d.map((mm, i) => (mm ? P(mm * Math.cos((i * v.passo * Math.PI) / 180), mm * Math.sin((i * v.passo * Math.PI) / 180)) : null));
    g.fillStyle = 'rgba(96,165,250,.07)'; g.beginPath(); g.moveTo(cx, cy);
    pts.forEach((p) => { if (p) g.lineTo(p[0], p[1]); else g.lineTo(cx, cy); });
    g.closePath(); g.fill();
    v.d.forEach((mm, i) => {
      if (!mm) return;
      g.fillStyle = COR[nivelDe(o.escalaDist, mm)]; g.beginPath(); g.arc(pts[i][0], pts[i][1], 3.5, 0, 7); g.fill();
    });
  } else {
    g.fillStyle = COR.cr; g.font = '600 14px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('LiDAR sem dados', cx, cy - o.alcance * k * 0.5);
  }

  // o robô em escala: chassi, esteiras, torre do LiDAR e seta da frente
  if (!o.frente) {
    g.fillStyle = '#facc15'; g.font = '600 12px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('Frente física não confirmada', cx, h - 14);
    return;
  }
  const cl = M.comprimento / 2, ll = M.largura / 2, e0 = M.esteira.larguraDe, e1 = M.esteira.larguraAte;
  const ret = (f0, f1, d0, d1) => { const [x0, y0] = P(f1, d0), [x1, y1] = P(f0, d1); g.fillRect(x0, y0, x1 - x0, y1 - y0); };
  g.fillStyle = '#334155'; ret(-cl - lf, cl - lf, -M.placaInterna.ate, M.placaInterna.ate);
  g.fillStyle = '#0f172a'; ret(-cl - lf, cl - lf, -e1, -e0); ret(-cl - lf, cl - lf, e0, e1);
  g.strokeStyle = o.armado ? COR.ok : '#94a3b8'; g.lineWidth = 1.5;
  { const [x0, y0] = P(cl - lf, -ll), [x1, y1] = P(-cl - lf, ll); g.strokeRect(x0, y0, x1 - x0, y1 - y0); }
  g.fillStyle = '#b08d57'; g.beginPath(); g.arc(cx, cy, Math.max(3, (M.lidar.dCabeca / 2) * k), 0, 7); g.fill();
  g.fillStyle = '#e2e8f0'; g.beginPath();
  { const [ax, ay] = P(cl - lf + 26 / k, 0), [bx, by] = P(cl - lf + 12 / k, -7 / k), [dx, dy] = P(cl - lf + 12 / k, 7 / k); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(dx, dy); g.closePath(); g.fill(); }
}
