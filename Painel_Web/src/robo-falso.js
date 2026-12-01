// Robô de mentira para testar o painel sem a placa e para a prévia offline.
// Reproduz as rotas, os campos e as regras de segurança do firmware 5.0.0 (UGV_AMR.ino, controle.h).
// NÃO vai para o firmware: o painel gravado na placa só fala com o robô de verdade.
import {M, FW, AJUSTES_PADRAO, limita, lados, movimento, integra, lidarAFrente} from './kin.js';

// [nome, mínimo, máximo] como em CAMPOS[] do firmware
export const CAMPOS = [
  ['inv_esq', 0, 1], ['inv_dir', 0, 1], ['vmax_mv', 1500, 6000], ['vmin_mv', 0, 6000], ['modo_sport', 0, 1],
  ['vmax_sport_mv', 6000, 8700], ['equilibrio', -30, 30], ['curva_pct', 10, 100], ['partida_ms', 0, 300], ['acel_ms', 200, 3000], ['freio_pwm', 0, 1], ['corte_mv', 6000, 10000], ['lidar_offset', -180, 180],
  ['lidar_invertido', 0, 1], ['lidar_int_min', 0, 255], ['lidar_hz', 2, 8], ['meia_largura_mm', 88, 500],
  ['parar_mm', 12, 1500], ['frear_mm', 62, 3000], ['desviar_mm', 150, 3000], ['vel_auto_pct', 10, 100], ['vel_giro_pct', 10, 100], ['mqtt', 0, 1],
];

const RAD = Math.PI / 180;
const N = FW.setores;
const rumoDe = (i) => { const g = i * FW.grausPorSetor; return g >= 180 ? g - 360 : g; };

// ---- navegação: tradução direta de controle.h
function cobertura(d, rumo, abertura) {
  let total = 0, com = 0;
  for (let i = 0; i < N; i++) {
    let a = rumoDe(i) - rumo;
    while (a > 180) a -= 360;
    while (a < -180) a += 360;
    if (Math.abs(a) > abertura) continue;
    total++;
    if (d[i]) com++;
  }
  return total ? com / total : 0;
}
export function distanciaLivre(d, rumo, meiaLargura) {
  const centro = Math.round(rumo / FW.grausPorSetor);
  for (let k = -5, vazios = 0; k <= 5; k++) {
    const i = (((centro + k) % N) + N) % N;
    vazios = d[i] ? 0 : vazios + 1;
    if (vazios >= 3) return 0;
  }
  let livre = 3000;
  const c0 = Math.cos(rumo * RAD), borda = (c0 >= 0 ? 129 * c0 : -51 * c0) + 76 * Math.abs(Math.sin(rumo * RAD));
  for (let i = 0; i < N; i++) {
    if (!d[i]) continue;
    const a = (rumoDe(i) - rumo) * RAD, frente = d[i] * Math.cos(a), lado = d[i] * Math.sin(a);
    if (frente <= 0 || Math.abs(lado) >= meiaLargura || (frente < borda && Math.abs(lado) > 88)) continue;
    // no limite de medição do LiDAR (100 + 12 mm): sem folga
    livre = Math.min(livre, d[i] <= 112 ? 0 : Math.max(frente - borda, 0));
  }
  const c = cobertura(d, rumo, 30);
  if (c < 0.25) return 0;
  if (c < 0.6) livre = Math.min(livre, 500);
  return livre;
}
const fatorVel = (livre, p) => (livre <= p.parar ? 0 : p.frear <= p.parar ? 1 : limita((livre - p.parar) / (p.frear - p.parar), 0, 1));
function giroBloqueado(d, sentido) {
  for (let i = 0, vazios = 0; i < N + 2; i++) { vazios = d[i % N] ? 0 : vazios + 1; if (vazios >= 3) return true; }
  const lx = 90 + 12, ly = 76 + 12, alcance2 = lx * lx + ly * ly;
  for (let i = 0; i < N; i++) {
    if (!d[i]) continue;
    const x = d[i] * Math.cos(rumoDe(i) * RAD) - 39, y = d[i] * Math.sin(rumoDe(i) * RAD);
    if (x * x + y * y > alcance2) continue;
    let inicial = 0;
    for (let giro = 0; giro <= 50; giro += 5) {
      const c = Math.cos(sentido * giro * RAD), s = Math.sin(sentido * giro * RAD);
      const dentro = Math.min(lx - Math.abs(x * c + y * s), ly - Math.abs(y * c - x * s));
      if (giro === 0) inicial = Math.max(dentro, 0);
      else if (dentro > inicial + 1) return true;
    }
  }
  return false;
}
function assistir(d, p, c) {
  const rotacao = c.v < 0 ? -c.w : c.w;
  if (c.w !== 0 && giroBloqueado(d, rotacao > 0 ? 1 : -1)) c.w = 0;
  if (c.v === 0) return c;
  const base = c.v > 0 ? 0 : 180, desvio = (c.v > 0 ? 30 : -30) * c.w;
  const f = fatorVel(Math.min(distanciaLivre(d, base, p.meia), distanciaLivre(d, base + desvio, p.meia)), p);
  c.v *= f;
  c.w *= f;
  return c;
}
function navegar(d, p, e, agora, vMax) {
  if (e.preso) {
    if (agora - e.presoDesde < 3000) return {v: 0, w: 0};
    Object.assign(e, {sentido: 0, desde: 0, preso: false});  // encurralado: tenta de novo
  }
  let nota = -1e9, rumo = 0, livreMelhor = 0;
  for (let h = -90; h <= 90; h += 15) {
    const livre = distanciaLivre(d, h, p.meia), n = Math.min(livre, 2000) - 6 * Math.abs(h);
    if (n > nota) { nota = n; rumo = h; livreMelhor = livre; }
  }
  const frente = distanciaLivre(d, 0, p.meia);
  if (frente > p.parar && Math.abs(rumo) <= 30 && livreMelhor > p.parar) {
    e.sentido = 0;
    let w = limita(rumo / 90, -1, 1) * p.giro * vMax;
    if (w !== 0 && giroBloqueado(d, w > 0 ? 1 : -1)) w = 0;
    return {v: limita(vMax * (0.4 + 0.6 * fatorVel(frente, p)), 0, vMax), w};
  }
  if (e.sentido === 0) {
    e.desde = agora;
    if (livreMelhor > p.parar && rumo !== 0) e.sentido = rumo > 0 ? 1 : -1;
    else {
      let dir = 0, esq = 0;
      for (let h = 45; h <= 135; h += 15) { dir += distanciaLivre(d, h, p.meia); esq += distanciaLivre(d, -h, p.meia); }
      e.sentido = dir >= esq ? 1 : -1;
    }
  }
  if (agora - e.desde > 6000) { e.preso = true; e.presoDesde = agora; return {v: 0, w: 0}; }
  if (!giroBloqueado(d, e.sentido)) return {v: 0, w: e.sentido * p.giro * vMax};
  if (!giroBloqueado(d, -e.sentido)) { e.sentido = -e.sentido; return {v: 0, w: e.sentido * p.giro * vMax}; }
  if (distanciaLivre(d, 180, p.meia) > p.parar) return {v: -0.4 * vMax, w: 0};
  e.preso = true; e.presoDesde = agora;
  return {v: 0, w: 0};
}
const rampa = (atual, alvo, dt, acel, freio) => {
  if (atual * alvo < 0) alvo = 0;
  const passo = (Math.abs(alvo) > Math.abs(atual) ? acel : freio) * dt;
  return atual + limita(alvo - atual, -passo, passo);
};

// ---- mundo: sala com dois obstáculos (mm). Cada parede é um segmento [x1, y1, x2, y2].
const caixa = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
export const MUNDO = [...caixa(-900, -1100, 2300, 1100), ...caixa(1150, 250, 1500, 700), ...caixa(350, -1100, 800, -600)];
function raio(ox, oy, ang) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let menor = Infinity;
  for (const [x1, y1, x2, y2] of MUNDO) {
    const sx = x2 - x1, sy = y2 - y1, den = dx * sy - dy * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((x1 - ox) * sy - (y1 - oy) * sx) / den, u = ((x1 - ox) * dy - (y1 - oy) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1 && t < menor) menor = t;
  }
  return menor;
}

export class RoboFalso {
  constructor({ponta = 'B', carga = 0.85, deslize = 0.7} = {}) {
    this.aj = {...AJUSTES_PADRAO, lidar_offset: ponta === 'A' ? 90 : -90};
    this.ponta = ponta; this.carga = carga; this.deslize = deslize;
    this.t = 0; this.modo = 'manual'; this.parado = true; this.esq = 0; this.dir = 0;
    this.pedido = {v: 0, w: 0, t: -1e9, modo: 'manual', parar: false, armar: false};
    this.nav = {sentido: 0, desde: 0, preso: false};
    this.pose = {x: 0, y: 0, rumo: 0};
    this.vbat = 7950; this.cortada = false; this.baixaDesde = 0;
    this.lidarOk = 0; this.lidarRuins = 0; this.d = new Array(N).fill(0); this.dps = 0; this.duty = 50;
    this.bme = {t: 23.4, u: 48, p: 915.2, g: 128, iq: 92};
    this.forcado = {};   // usado pelos testes: {vbat, bme, lidarParado, lidarErro, rssi, heap, reset, uptime, aviso}
    this.reinicio = 0;
    this.varre();
  }
  get lidarVivo() { return !this.forcado.lidarParado; }
  varre() {
    if (!this.lidarVivo) { this.d.fill(0); this.dps = 0; return; }
    const {x, y, rumo} = this.pose, lf = lidarAFrente(this.ponta);
    const ox = x + lf * Math.cos(rumo), oy = y + lf * Math.sin(rumo);
    // a montagem real põe o 0 grau do sensor de lado; lidar_offset desfaz isso (ou não, se estiver errado)
    const erroMontagem = (this.aj.lidar_offset - (this.ponta === 'A' ? 90 : -90)) * RAD;
    for (let i = 0; i < N; i++) {
      let menor = Infinity;
      for (const k of [-2, 0, 2]) menor = Math.min(menor, raio(ox, oy, rumo + (i * FW.grausPorSetor + k) * RAD - erroMontagem));
      this.d[i] = menor > 8000 ? 0 : Math.round(Math.max(100, menor));
    }
    const alvo = (this.aj.lidar_hz || 6) * 360;
    this.dps = Math.round(alvo + 14 * Math.sin(this.t / 700));
    this.duty = Math.round(50 + (alvo - 2160) / 72);
  }
  passo(dtMs) {
    const dt = Math.min(dtMs, 100) / 1000;
    this.t += dtMs;
    const agora = this.t, a = this.aj, f = this.forcado, pe = this.pedido;
    if (pe.modo !== this.modo) { this.modo = pe.modo; this.parado = true; }
    if (pe.armar) { this.parado = false; this.nav = {sentido: 0, desde: 0, preso: false}; }
    if (pe.parar) this.parado = true;
    pe.parar = pe.armar = false;

    // bateria: descarrega devagar e cede sob carga
    const esforco = (Math.abs(this.esq) + Math.abs(this.dir)) / 2;
    if (f.vbat == null) this.vbat = Math.max(5600, this.vbat - dt * (0.4 + 6 * esforco));
    const vbat = f.vbat != null ? f.vbat : Math.round(this.vbat - 180 * esforco);
    this.vbatLida = vbat;
    if (a.corte_mv === 0 || vbat < 3000) { this.cortada = false; this.baixaDesde = 0; }
    else if (this.cortada) { if (vbat > a.corte_mv + 400) this.cortada = false; }
    else if (vbat < a.corte_mv) { if (!this.baixaDesde) this.baixaDesde = agora; else if (agora - this.baixaDesde > 3000) this.cortada = true; }
    else this.baixaDesde = 0;

    if (this.lidarVivo) { this.lidarOk += Math.round(dtMs * 0.33); if (f.ruido) this.lidarRuins += Math.round(dtMs * 0.33 * f.ruido); }
    this.varre();
    const fresca = this.lidarVivo && !f.lidarErro;
    const p = {meia: a.meia_largura_mm, parar: a.parar_mm, frear: Math.max(a.frear_mm, a.parar_mm + 50), giro: a.vel_giro_pct / 100};
    this.livre = fresca ? Math.round(distanciaLivre(this.d, 0, p.meia)) : 0;
    // como no firmware: só bateria cortada desarma; o resto segura os motores e volta sozinho
    if (this.cortada) this.parado = true;
    const semRede = !!f.semRede, velho = agora - pe.t >= FW.tempoMortoManualMs;
    const pausa = vbat > FW.vbatMax || (this.modo !== 'manual' && !fresca) || (this.modo === 'autonomo' ? semRede : velho);
    if (pausa) this.nav = {sentido: 0, desde: 0, preso: false};

    if (!this.parado && !pausa) {
      let c = {v: pe.v, w: pe.w};
      if (this.modo === 'autonomo') c = navegar(this.d, p, this.nav, agora, pe.teto == null ? a.vel_auto_pct / 100 : pe.teto);
      else if (this.modo === 'assistido') c = assistir(this.d, p, c);
      let ae = c.v + c.w, ad = c.v - c.w;
      const m = Math.max(Math.abs(ae), Math.abs(ad));
      if (m > 1) { ae /= m; ad /= m; }
      if (this.modo !== 'autonomo' && Math.abs(c.v) >= FW.comandoZero) {   // misturar_manual(): curva
        const dentro = c.v * (1 - (a.curva_pct / 100) * Math.min(Math.abs(c.w) / Math.abs(c.v), 1));
        ae = c.w < 0 ? dentro : c.v; ad = c.w > 0 ? dentro : c.v;
      }
      this.esq = rampa(this.esq, ae, dt, 1000 / a.acel_ms, 8);
      this.dir = rampa(this.dir, ad, dt, 1000 / a.acel_ms, 8);
      if (this.modo !== 'manual' && c.v === 0 && c.w === 0) this.esq = this.dir = 0;
    } else this.esq = this.dir = 0;

    // movimento "de verdade": mais lento que o teórico (carga) e gira menos (deslize das esteiras)
    const l = lados({esq: this.esq * 100, dir: this.dir * 100, vbat, parado: this.parado}, a);
    const mv = movimento(l.esq.vel, l.dir.vel, this.carga, this.carga * this.deslize);
    const nova = integra(this.pose, mv.v, mv.w, dt);
    // não atravessa paredes: se o centro ficar a menos de 110 mm de algo, fica onde está
    if (mv.v === 0 || raio(nova.x, nova.y, nova.rumo + (mv.v < 0 ? Math.PI : 0)) > 110) this.pose = nova; else this.pose.rumo = nova.rumo;

    // ambiente: variação lenta
    this.bme.t = 23.4 + 0.6 * Math.sin(agora / 47000);
    this.bme.u = 48 + 3 * Math.sin(agora / 61000 + 1);
    this.bme.p = 915.2 + 0.4 * Math.sin(agora / 90000);
    this.bme.g = 128 + 6 * Math.sin(agora / 23000);
  }
  // ---- rotas do firmware
  comando(v, w) {
    Object.assign(this.pedido, {v: limita(Math.trunc(v) || 0, -100, 100) / 100, w: limita(Math.trunc(w) || 0, -100, 100) / 100, t: this.t});
    if (this.pedido.modo === 'autonomo') this.pedido.teto = Math.abs(this.pedido.v);
    return this.estado();
  }
  trocarModo(m) { if (!['manual', 'assistido', 'autonomo'].includes(m)) return false; Object.assign(this.pedido, {modo: m, v: 0, w: 0, t: this.t, teto: null}); return true; }
  armar() { Object.assign(this.pedido, {armar: true, v: 0, w: 0, t: this.t}); }
  parar() { Object.assign(this.pedido, {parar: true, armar: false, v: 0, w: 0}); }
  lerAjustes() { return {...this.aj}; }
  gravarAjustes(novos) {
    this.parar();
    for (const [nome, min, max] of CAMPOS) {
      if (novos[nome] == null || novos[nome] === '') continue;
      this.aj[nome] = limita(Math.trunc(Number(novos[nome])) || 0, min, max);
    }
  }
  varredura() { return {passo: FW.grausPorSetor, d: [...this.d]}; }
  estado() {
    const f = this.forcado, vbat = this.vbatLida ?? Math.round(this.vbat), fresca = this.lidarVivo;
    let aviso = '';
    if (this.cortada) aviso = 'Bateria abaixo de corte_mv: motores bloqueados.';
    else if (vbat > FW.vbatMax) aviso = 'Alimentacao fora de 6 a 8,7 V: motores em pausa.';
    else if (vbat < FW.vbatMin) aviso = 'Alimentacao fora de 6 a 8,7 V: desarma se continuar abaixo do corte.';
    else if (!fresca) aviso = 'LiDAR sem dados.';
    else if (f.lidarErro) aviso = 'LiDAR reporta falha: assistido/autonomo bloqueados.';
    else if (this.nav.preso) aviso = 'Autonomo preso: sem saida; tenta de novo em instantes.';
    if (f.aviso != null) aviso = f.aviso;
    let perto = 0;
    for (const mm of this.d) if (mm && (!perto || mm < perto)) perto = mm;
    const bme = f.bme === null ? null : {...this.bme, ...(f.bme || {})};
    return {
      modo: this.modo, parado: this.parado, aviso, esq: Math.trunc(this.esq * 100), dir: Math.trunc(this.dir * 100), vbat,
      lidar: {dps: fresca ? this.dps : 0, ok: this.lidarOk, ruins: this.lidarRuins, pwm: this.duty, erro: f.lidarErro || 0},
      livre: this.livre || 0, perto: fresca ? perto : 0,
      bme: bme && {t: +bme.t.toFixed(1), u: +bme.u.toFixed(1), p: +bme.p.toFixed(1), g: +bme.g.toFixed(1), iq: bme.iq},
      ip: f.ip || '192.168.0.213', rssi: f.rssi ?? -58, mqtt: !!(this.aj.mqtt && !f.mqttFora), versao: '5.0.0',
      uptime: f.uptime ?? Math.floor((this.t - this.reinicio) / 1000) + 184, heap: f.heap ?? 182430 - Math.round(900 * Math.sin(this.t / 5000)), reset: f.reset || 'energia',
    };
  }
}
