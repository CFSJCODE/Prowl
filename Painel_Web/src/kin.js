// Medidas reais e leis de movimento do Unmanned Ground Vehicle - Autonomous Mobile Robot.
// Fonte única: o modelo 3D, os medidores e a estimativa de movimento leem daqui. Sem DOM.
// Unidades: mm, mV, segundos, radianos.
//
// Referencial do desenho RoboCore: xf = mm a partir da ponta B (roda livre, lado da bateria),
// z = altura a partir do chão, yl = lateral a partir do centro. Ponta A = coroa tracionadora = LiDAR.
// Origem das medidas: docs/ui/referencias-do-modelo.md.

export const limita = (x, a, b) => (x < a ? a : x > b ? b : x);

export const M = {
  // Desenho técnico vetorial Rocket Tank v1.0 (escala 5:9)
  comprimento: 175.3, largura: 152.2, altura: 79.5,
  eixoB: {x: 27.0, z: 27.0},       // roda livre
  eixoA: {x: 143.0, z: 32.23},     // coroa tracionadora (5,23 mm mais alta)
  rDiscoB: 23.0, rDiscoA: 28.25,   // a esteira apoia nos discos
  rJanelaB: 16.0, rJanelaA: 20.9, rCuboB: 9.02, rCuboA: 10.0,
  rParafusosB: 15.0, rParafusosA: 20.0,
  esteira: {corpo: 2.54, trava: 1.46, larguraDe: 54.6, larguraAte: 72.7, travasExternas: 64, guiasInternas: 33, rGuia: 3.0},
  linhaPrimitiva: 0.4,             // mm dentro do corpo, a partir da face interna
  coroa: {cavas: 15},
  engrenagens: {modulo: 1, motor: 18, coroa: 27, eixoMotor: {x: 120.45, z: 30.85}, espessura: 6},
  placaExterna: {de: 73.1, ate: 76.1},
  placaInterna: {de: 47.1, ate: 50.0},
  topo: {z0: 43.5, z1: 46.5, frente: 17.0},
  fundo: {z0: 15.5, z1: 18.5},
  aerofolio: {z0: 76.5, z1: 79.5, frente: 116.0, fim: 171.9, meiaLargura: 65.0},
  // Planilha do projeto (Limites Operacionais da Vespa.xlsx): 120 RPM a 6 V, em vazio
  motor: {rpmPorVolt: 20, nominalMv: 6000, travadoMaA6V: 1000},
  // Torre (STL v2) e LD14 (datasheet, p. 4 a 6); posição ao longo do chassi estimada pelas fotos
  torre: {x: 127.5, altura: 50, rBase: 19.5, rTopo: 21.8},
  lidar: {dCabeca: 59.8, alturaAcimaDoApoio: 26.3, janelaAbaixoDoTopo: 7.6, motorA: 44.0, dMotor: 24.4, hMotor: 22, orelha: 35.3, orelhas: 36.0},
  vespa: {comp: 76.9, larg: 53.7},
};

M.centroX = M.comprimento / 2;                                             // 87,65
M.bitola = M.esteira.larguraDe + M.esteira.larguraAte;                      // 127,3 mm entre centros das esteiras
M.rPrimitivoA = M.rDiscoA + M.linhaPrimitiva;                               // 28,65
M.rPrimitivoB = M.rDiscoB + M.linhaPrimitiva;                               // 23,40
M.lidar.zApoio = M.aerofolio.z1 + M.torre.altura;                           // 129,5
M.lidar.zTopo = M.lidar.zApoio + M.lidar.alturaAcimaDoApoio;                // 155,8
M.lidar.zVarredura = M.lidar.zTopo - M.lidar.janelaAbaixoDoTopo;            // 148,2
// mm/s da esteira por mV aplicado ao motor, em vazio: rpm/V x 18/27 x 2 pi r / 60
M.mmPorSegPorMv = (M.motor.rpmPorVolt / 1000) * (M.engrenagens.motor / M.engrenagens.coroa) * (2 * Math.PI * M.rPrimitivoA) / 60;

// Mesmos limites de config.h / controle.h / UGV_AMR.ino (firmware 5.0.0)
export const FW = {
  vbatMin: 6000, vbatMax: 8700,      // fora disso os motores ficam bloqueados
  pisoFim: 6000, pisoInicio: 7000,   // redução gradual de potência perto do piso
  comandoZero: 1e-4,
  tempoMortoManualMs: 500,
  setores: 72, grausPorSetor: 5,
};

export const AJUSTES_PADRAO = {
  inv_esq: 1, inv_dir: 0, vmax_mv: 6000, vmin_mv: 3000, modo_sport: 0, vmax_sport_mv: 8400, equilibrio: 0, curva_pct: 50, partida_ms: 0, acel_ms: 800, freio_pwm: 1,
  corte_mv: 6000, lidar_offset: -105, lidar_invertido: 0, lidar_int_min: 10, lidar_hz: 6, meia_largura_mm: 88,
  parar_mm: 12, frear_mm: 150, desviar_mm: 450, vel_auto_pct: 100, vel_giro_pct: 100, mqtt: 0,
};

/** Teto contínuo de tensão em vigor (mV). */
export const tetoMv = (aj) => (aj.modo_sport ? aj.vmax_sport_mv : aj.vmax_mv);

/**
 * Tensão média aplicada a um motor (mV), igual a duty_motor() de controle.h.
 * cmd: -1..1. O impulso de partida, se ligado, não aparece na telemetria e fica de fora.
 */
export function tensaoMotor(cmd, vbat, aj) {
  const a = Math.min(Math.abs(cmd), 1);
  if (a < FW.comandoZero) return 0;
  if (vbat <= FW.pisoFim || vbat > FW.vbatMax) return 0;
  const vmax = tetoMv(aj);
  const vmin = Math.min(aj.vmin_mv, vmax);
  const fatorPiso = limita((vbat - FW.pisoFim) / (FW.pisoInicio - FW.pisoFim), 0, 1);
  const tensao = vmin + a * (vmax - vmin) * fatorPiso;   // o piso de partida não encolhe
  return limita(tensao / vbat, 0, 1) * vbat;
}

/**
 * Do estado da telemetria aos números de cada lado.
 * e: {esq, dir} em %, vbat em mV. Devolve mV aplicados e velocidade teórica das esteiras em mm/s (com sinal).
 */
export function lados(e, aj) {
  const ke = 1 - Math.max(0, aj.equilibrio) / 100;
  const kd = 1 - Math.max(0, -aj.equilibrio) / 100;
  const ce = (e.esq / 100) * ke, cd = (e.dir / 100) * kd;
  const maior = Math.max(Math.abs(ce), Math.abs(cd));
  const um = (cmd) => {   // como duty_lado(): o lado mais lento recebe a mesma proporção da tensão
    const mv = e.parado || Math.abs(cmd) < FW.comandoZero ? 0 : tensaoMotor(maior, e.vbat, aj) * (Math.abs(cmd) / maior);
    return {cmd, mv, vel: Math.sign(cmd) * mv * M.mmPorSegPorMv};
  };
  return {esq: um(ce), dir: um(cd)};
}

/** Tração diferencial: avanço (mm/s) e giro (rad/s, positivo = para a direita), como no firmware. */
export function movimento(velEsq, velDir, kVel = 1, kGiro = 1) {
  return {v: ((velEsq + velDir) / 2) * kVel, w: ((velEsq - velDir) / M.bitola) * kGiro};
}

/** Integra a pose {x, y, rumo} (mm, mm, rad; x para a frente no início, y para a direita) por dt segundos. */
export function integra(p, v, w, dt) {
  if (Math.abs(w) < 1e-6) return {x: p.x + v * dt * Math.cos(p.rumo), y: p.y + v * dt * Math.sin(p.rumo), rumo: p.rumo};
  const r = v / w, novo = p.rumo + w * dt;
  return {x: p.x + r * (Math.sin(novo) - Math.sin(p.rumo)), y: p.y - r * (Math.cos(novo) - Math.cos(p.rumo)), rumo: novo};
}

/**
 * Caminho fechado da esteira no plano lateral (xf, z), a `t` mm para fora da face interna.
 * s cresce no sentido: trecho de baixo de B para A, sobe pela coroa, volta por cima, desce pela roda livre.
 * em(s) devolve posição, tangente e normal para fora.
 */
export function caminhoEsteira(t = 0) {
  const c1 = M.eixoB, c2 = M.eixoA, r1 = M.rDiscoB + t, r2 = M.rDiscoA + t;
  const dx = c2.x - c1.x, dz = c2.z - c1.z, D = Math.hypot(dx, dz);
  const ux = dx / D, uz = dz / D, alfa = Math.asin((r2 - r1) / D);
  const reta = Math.sqrt(D * D - (r2 - r1) ** 2);
  // normais das tangentes externas (apontam para fora da esteira): de baixo e de cima
  const nb = {x: -Math.sin(alfa) * ux + Math.cos(alfa) * uz, z: -Math.sin(alfa) * uz - Math.cos(alfa) * ux};
  const nc = {x: -Math.sin(alfa) * ux - Math.cos(alfa) * uz, z: -Math.sin(alfa) * uz + Math.cos(alfa) * ux};
  const angB = Math.atan2(nb.z, nb.x), angC = Math.atan2(nc.z, nc.x);
  const voltaA = ((angC - angB) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);   // pi + 2 alfa
  const voltaB = 2 * Math.PI - voltaA;                                              // pi - 2 alfa
  const trechos = [reta, r2 * voltaA, reta, r1 * voltaB];
  const L = trechos[0] + trechos[1] + trechos[2] + trechos[3];
  const em = (s) => {
    s = ((s % L) + L) % L;
    if (s < trechos[0]) {            // de baixo, de B para A
      const k = s / reta;
      return {x: c1.x + r1 * nb.x + (c2.x + r2 * nb.x - c1.x - r1 * nb.x) * k, z: c1.z + r1 * nb.z + (c2.z + r2 * nb.z - c1.z - r1 * nb.z) * k, nx: nb.x, nz: nb.z};
    }
    s -= trechos[0];
    if (s < trechos[1]) { const a = angB + s / r2; return {x: c2.x + r2 * Math.cos(a), z: c2.z + r2 * Math.sin(a), nx: Math.cos(a), nz: Math.sin(a)}; }
    s -= trechos[1];
    if (s < trechos[2]) {            // de cima, de A para B
      const k = s / reta;
      return {x: c2.x + r2 * nc.x + (c1.x + r1 * nc.x - c2.x - r2 * nc.x) * k, z: c2.z + r2 * nc.z + (c1.z + r1 * nc.z - c2.z - r2 * nc.z) * k, nx: nc.x, nz: nc.z};
    }
    s -= trechos[2];
    const a = angC + s / r1;
    return {x: c1.x + r1 * Math.cos(a), z: c1.z + r1 * Math.sin(a), nx: Math.cos(a), nz: Math.sin(a)};
  };
  return {L, trechos, em, alfa};
}

/** Posição de um ponto do LiDAR no referencial do robô (frente, direita), em mm, a partir do setor. */
export function pontoLidar(setor, mm, passoGraus = FW.grausPorSetor) {
  const a = (setor * passoGraus * Math.PI) / 180;
  return {frente: mm * Math.cos(a), direita: mm * Math.sin(a)};
}

/** Deslocamento do eixo do LiDAR em relação ao centro do chassi, para a frente (mm). ponta: 'A' ou 'B'. */
export const lidarAFrente = (ponta) => (ponta === 'A' ? 1 : -1) * (M.torre.x - M.centroX);

/** Direção física confirmada pelo ajuste da montagem; outros valores permanecem desconhecidos. */
// a montagem raramente fica exata em 90 graus (a medida deste robô é -105): vale uma folga de 25 graus
export const orientacaoFrente = (offset) =>
  offset == null ? null : Math.abs(offset - 90) <= 25 ? 'A' : Math.abs(Number(offset) + 90) <= 25 ? 'B' : null;
