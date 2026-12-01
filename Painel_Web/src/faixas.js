// Faixas verde / amarelo / vermelho de cada dado do painel. Fonte única: os medidores desenham
// estas mesmas escalas e os textos de estado saem daqui. Sem DOM.
//
// Níveis: 'ok' (verde), 'at' (amarelo, atenção), 'cr' (vermelho, crítico), 'nd' (sem dado, cinza).
// Uma escala é {min, max, faixas: [[limiteSuperior, nivel], ...]} com limites crescentes; o valor
// cai na primeira faixa cujo limite é maior que ele. `min` e `max` são só a janela do medidor.
//
// De onde vêm os limites:
// - Bateria, distâncias, LiDAR e motores: do próprio firmware 5.0.0 e dos ajustes lidos da placa.
// - Temperatura, umidade, pressão, gás, sinal, resposta e memória: padrões deste painel, a validar em uso.
import {FW, tetoMv, tensaoMotor} from './kin.js';

export const ORDEM = {nd: 0, ok: 1, at: 2, cr: 3};
export const pior = (...niveis) => niveis.reduce((a, b) => (ORDEM[b] > ORDEM[a] ? b : a), 'nd');

export function nivelDe(escala, valor) {
  if (valor == null || Number.isNaN(valor)) return 'nd';
  for (const [limite, nivel] of escala.faixas) if (valor < limite) return nivel;
  return escala.faixas[escala.faixas.length - 1][1];
}

const INF = Infinity;

/** Intervalos de cada nível de uma escala: {ok: [[de, ate], ...], at: [...], cr: [...]}. Usado na legenda. */
export function intervalos(escala) {
  const r = {ok: [], at: [], cr: []};
  let de = -INF;
  for (const [ate, n] of escala.faixas) { if (ate > de) r[n].push([de, ate]); de = ate; }
  return r;
}

/** Escalas que dependem dos ajustes gravados na placa. */
export function escalas(aj) {
  const corte = Math.max(FW.vbatMin, aj.corte_mv || 0);
  const alvoHz = aj.lidar_hz >= 2 && aj.lidar_hz <= 8 ? aj.lidar_hz : 6;
  return {
    // firmware: bloqueia abaixo de 6,0 V e acima de 8,7 V; reduz potência entre 6,0 e 7,0 V
    bateria: {min: 5500, max: 9000, faixas: [[corte, 'cr'], [FW.pisoInicio, 'at'], [8500, 'ok'], [FW.vbatMax + 0.01, 'at'], [INF, 'cr']]},
    // motor da Vespa: nominal de 3 a 6 V; acima disso só com o modo sport
    motor: {min: 0, max: 8700, faixas: [[6000.01, 'ok'], [INF, 'at']]},
    // firmware: para em parar_mm e freia a partir de frear_mm
    distancia: {min: 0, max: 3000, faixas: [[aj.parar_mm + 0.01, 'cr'], [Math.max(aj.frear_mm, aj.parar_mm + 50) + 0.01, 'at'], [INF, 'ok']]},
    lidarHz: {min: 0, max: 10, faixas: [[alvoHz - 0.5, 'at'], [alvoHz + 0.5, 'ok'], [INF, 'at']]},
    lidarRuins: {min: 0, max: 10, faixas: [[1, 'ok'], [INF, 'at']]},          // % de pacotes com erro na janela recente
    lidarPwm: {min: 0, max: 100, faixas: [[11, 'at'], [90, 'ok'], [INF, 'at']]},  // limites de controle do projeto: 10 % e 90 %
    // saúde e conforto de pessoas. 18 °C: mínimo da OMS (habitação, 2018); 26 °C: topo do conforto da
    // Anvisa RE 9/2003; 32 °C: limite diurno de folheto da OMS sobre calor; umidade 30 a 60 %: EPA.
    // 16 °C e os limites vermelhos de umidade (20 e 70 %) são escolhas do painel.
    temperatura: {min: 0, max: 45, faixas: [[16, 'cr'], [18, 'at'], [26, 'ok'], [32, 'at'], [INF, 'cr']]},
    umidade: {min: 0, max: 100, faixas: [[20, 'cr'], [30, 'at'], [60, 'ok'], [70, 'at'], [INF, 'cr']]},
    pressao: {min: 780, max: 1100, faixas: [[300, 'cr'], [800, 'at'], [1080, 'ok'], [1100, 'at'], [INF, 'cr']]},
    gas: {min: 0, max: 1.2, faixas: [[0.4, 'cr'], [0.7, 'at'], [INF, 'ok']]},  // razão sobre o melhor ar da sessão
    ar: {min: 0, max: 100, faixas: [[60, 'cr'], [80, 'at'], [INF, 'ok']]},     // índice relativo da placa
    sinal: {min: -95, max: -30, faixas: [[-85, 'cr'], [-70, 'at'], [INF, 'ok']]},
    resposta: {min: 0, max: 600, faixas: [[150, 'ok'], [400, 'at'], [INF, 'cr']]},
    memoria: {min: 0, max: 307200, faixas: [[40960, 'cr'], [81920, 'at'], [INF, 'ok']]},   // 40 e 80 kB
  };
}

const v1 = (mv) => (mv / 1000).toFixed(1).replace('.', ',');

/** Classifica o texto de aviso do firmware. Tudo que bloqueia os motores é crítico. */
export function nivelAviso(aviso, vbat) {
  if (!aviso) return 'ok';
  if (vbat < 3000 && /Alimentacao/i.test(aviso)) return 'at';   // só USB na bancada: esperado
  return /bloquead|em pausa|desarma se/i.test(aviso) ? 'cr' : 'at';
}

const RESET = {
  energia: ['ok', 'Ligado normalmente'],
  software: ['ok', 'Reinício pedido (atualização ou comando)'],
  falha: ['cr', 'O programa travou e reiniciou'],
  watchdog: ['cr', 'O vigia reiniciou a placa'],
  'queda de tensao': ['cr', 'A alimentação caiu: confira a bateria'],
  outro: ['at', 'Motivo não identificado'],
};

/**
 * Avalia todos os dados. e = estado do robô; aj = ajustes; x = medidas do próprio painel:
 * {respostaMs, falhas (seguidas), ruinsPct, gasRazao (null enquanto estabiliza), semRobo (bool)}.
 * Devolve {chave: {n, msg}}.
 */
export function avaliar(e, aj, x = {}) {
  const s = escalas(aj);
  const r = {};
  // rot: palavra do selo quando 'nd' não quer dizer falta de dado (parado, desligado, medindo)
  const p = (chave, n, msg, rot) => { r[chave] = rot ? {n, msg, rot} : {n, msg}; };

  // ---- bateria
  if (e.vbat < 3000) p('bateria', 'at', 'Sem bateria (só USB): motores sem alimentação');
  else {
    const n = nivelDe(s.bateria, e.vbat);
    const corte = s.bateria.faixas[0][0];
    p('bateria', n, e.vbat < corte ? `Abaixo de ${v1(corte)} V: motores bloqueados`
      : e.vbat < FW.pisoInicio ? 'Abaixo de 7,0 V: potência reduzida'
      : e.vbat > FW.vbatMax ? 'Acima de 8,7 V: motores em pausa'
      : e.vbat >= 8500 ? 'Perto do limite de 8,7 V' : 'Na faixa de trabalho');
  }

  // ---- motores (tensão média aplicada, pela mesma lei do firmware)
  for (const [chave, pct, k] of [['motorEsq', e.esq, 1 - Math.max(0, aj.equilibrio) / 100], ['motorDir', e.dir, 1 - Math.max(0, -aj.equilibrio) / 100]]) {
    const mv = e.parado ? 0 : tensaoMotor((pct / 100) * k, e.vbat, aj);
    if (mv === 0) p(chave, 'nd', 'Sem tensão aplicada', 'Parado');
    else p(chave, nivelDe(s.motor, mv), mv > 6000.01 ? 'Acima dos 6 V nominais (modo sport)' : 'Dentro do nominal');
    r[chave].mv = mv;
  }
  p('sport', aj.modo_sport ? 'at' : 'ok', aj.modo_sport ? `Ligado: até ${v1(tetoMv(aj))} V nos motores` : 'Desligado');

  // ---- LiDAR e distâncias
  const hz = e.lidar.dps / 360;
  const semVolta = e.lidar.dps === 0;
  if (semVolta) p('lidar', 'cr', 'Sem dados: assistido e autônomo bloqueados');
  else if (e.lidar.erro) p('lidar', 'cr', `O sensor reporta falha (código ${e.lidar.erro})`);
  else {
    const nHz = nivelDe(s.lidarHz, hz), nRu = x.ruinsPct == null ? 'ok' : nivelDe(s.lidarRuins, x.ruinsPct), nPw = nivelDe(s.lidarPwm, e.lidar.pwm);
    p('lidar', pior(nHz, nRu, nPw), nHz !== 'ok' ? 'Rotação fora do alvo' : nRu !== 'ok' ? 'Pacotes com erro acima de 1 %' : nPw !== 'ok' ? 'Controle de rotação no limite' : 'Girando no alvo');
  }
  { const alvo = aj.lidar_hz > 0 ? aj.lidar_hz : 6, n = semVolta ? 'nd' : nivelDe(s.lidarHz, hz); p('lidarHz', n, n === 'nd' ? 'Sem leitura' : n === 'ok' ? `No alvo de ${alvo} Hz` : `Fora do alvo de ${alvo} Hz`); }
  { const n = x.ruinsPct == null ? 'nd' : nivelDe(s.lidarRuins, x.ruinsPct); p('lidarRuins', n, n === 'nd' ? 'Juntando 10 s de leituras' : n === 'ok' ? 'Leitura limpa' : 'Acima de 1 %: confira o cabo', n === 'nd' ? 'Medindo' : undefined); }
  p('lidarPwm', nivelDe(s.lidarPwm, e.lidar.pwm), '');
  const dist = (chave, mm, vazio) => {
    if (semVolta) return p(chave, 'nd', 'Sem leitura');
    if (!mm) return p(chave, vazio[0], vazio[1]);
    const n = nivelDe(s.distancia, mm);
    p(chave, n, n === 'cr' ? `Até ${aj.parar_mm} mm: parar` : n === 'at' ? `Até ${Math.max(aj.frear_mm, aj.parar_mm + 50)} mm: frear` : 'Caminho livre');
  };
  dist('livre', e.livre, ['cr', 'Caminho à frente bloqueado ou sem leitura']);
  dist('perto', e.perto, ['at', 'Nenhum retorno em volta: área aberta ou sensor coberto']);

  // ---- ambiente (BME688)
  if (!e.bme) for (const c of ['temperatura', 'umidade', 'pressao', 'gas', 'ar', 'ambiente']) p(c, c === 'ambiente' ? 'at' : 'nd', 'BME688 sem leitura');
  else {
    const t = e.bme.t, u = e.bme.u, pr = e.bme.p;
    const nT = nivelDe(s.temperatura, t), nU = nivelDe(s.umidade, u), nP = nivelDe(s.pressao, pr);
    p('temperatura', nT, nT === 'ok' ? 'Confortável (18 a 26 °C)' : t >= 26 ? (nT === 'cr' ? 'Calor de risco: 32 °C ou mais' : 'Acima do conforto: 26 °C ou mais') : nT === 'cr' ? 'Muito frio: abaixo de 16 °C' : 'Abaixo de 18 °C, mínimo da OMS');
    p('umidade', nU, nU === 'ok' ? 'Faixa saudável (30 a 60 %)' : u >= 60 ? (nU === 'cr' ? '70 % ou mais: favorece mofo' : 'Acima de 60 %: reduza a umidade') : nU === 'cr' ? 'Muito seco: abaixo de 20 %' : 'Ar seco: abaixo de 30 %');
    p('pressao', nP, nP === 'ok' ? 'Faixa atmosférica normal' : nP === 'cr' ? 'Fora da faixa do sensor (300 a 1100 hPa)' : 'Incomum: confira o sensor');
    if (x.gasRazao == null) p('gas', 'nd', 'Aprendendo o ar de referência', 'Aguarde');
    else {
      const nG = nivelDe(s.gas, x.gasRazao), queda = Math.round((1 - x.gasRazao) * 100);
      p('gas', nG, nG === 'ok' ? 'Estável em relação ao melhor ar da sessão' : `Queda de ${queda} %: possível gás ou vapor`);
    }
    const iq = e.bme.iq;
    if (iq == null || iq < 0) p('ar', 'nd', 'Aquecendo: leva 5 min após ligar', 'Aguarde');
    else {
      const nA = nivelDe(s.ar, iq);
      p('ar', nA, nA === 'ok' ? 'Perto do ar mais limpo já medido' : nA === 'at' ? 'Piorou em relação à referência' : 'Muito pior que a referência: gás, vapor ou umidade');
    }
    p('ambiente', pior(nT, nU, nP, r.gas.n), '');
  }

  // ---- rede
  const emAp = e.ip === '192.168.4.1' || e.rssi === 0;
  if (emAp) p('sinal', 'nd', 'Ligado pela rede do próprio robô', 'Rede do robô');
  else { const n = nivelDe(s.sinal, e.rssi); p('sinal', n, n === 'ok' ? 'Sinal bom' : n === 'at' ? 'Sinal fraco: abaixo de -70 dBm' : 'Sinal muito fraco: abaixo de -85 dBm'); }
  if (x.semRobo) p('resposta', 'cr', 'Sem resposta do robô');
  else if (x.respostaMs == null) p('resposta', 'nd', '', 'Medindo');
  else { const n = pior(nivelDe(s.resposta, x.respostaMs), x.falhas ? 'at' : 'ok'); p('resposta', n, n === 'ok' ? 'Resposta rápida' : x.falhas ? 'Pedidos sem resposta' : n === 'at' ? 'Resposta lenta: acima de 150 ms' : 'Lenta demais para dirigir: acima de 400 ms'); }
  p('mqtt', !aj.mqtt ? 'nd' : e.mqtt ? 'ok' : 'at', !aj.mqtt ? 'Desligado nos ajustes' : e.mqtt ? 'Conectado' : 'Ligado nos ajustes, sem conexão', 'Desligado');

  // ---- sistema
  { const n = nivelDe(s.memoria, e.heap); p('memoria', n, n === 'ok' ? 'Memória livre suficiente' : n === 'at' ? 'Memória livre baixa' : 'Memória livre crítica'); }
  { const [n, msg] = RESET[e.reset] || RESET.outro; p('reset', n, msg); }

  // ---- estado e resumo
  const nAviso = nivelAviso(e.aviso, e.vbat);
  p('aviso', nAviso, e.aviso || 'Sem avisos');
  p('estado', nAviso === 'cr' ? 'cr' : e.parado ? 'nd' : 'ok', e.parado ? 'Parado' : 'Armado', 'Parado');
  p('geral', pior(nAviso, r.bateria.n, r.lidar.n === 'cr' && e.modo === 'manual' ? 'at' : r.lidar.n, r.resposta.n, r.memoria.n, r.reset.n === 'cr' ? 'at' : r.reset.n), '');
  return r;
}

/**
 * Linha de base do gás: a resistência do BME688 sobe com ar limpo e cai com gases e vapores.
 * Sem BSEC não há escala absoluta, então comparamos com o melhor ar visto na sessão.
 * Devolve uma função (kohm, agoraS, ligadoHaS) -> razão (0..1) ou null enquanto não há base:
 * nos primeiros 5 min do robô ligado (aquecimento do sensor) e no primeiro minuto de leituras do painel.
 */
export function novaBaseGas({aquecimentoS = 300, aprendizadoS = 60, rapidaS = 4, lentaS = 30, esquecimentoS = 3600} = {}) {
  let base = 0, lenta = 0, rapida = 0, inicio = null, antes = null;
  return (kohm, agoraS, ligadoHaS = Infinity) => {
    if (!(kohm > 0)) return null;
    if (inicio == null) { inicio = antes = agoraS; lenta = rapida = kohm; }
    const dt = Math.max(0, agoraS - antes);
    antes = agoraS;
    rapida += (1 - Math.exp(-dt / rapidaS)) * (kohm - rapida);     // leitura atual, sem o ruído de cada amostra
    lenta += (1 - Math.exp(-dt / lentaS)) * (kohm - lenta);        // a referência só sobe com ar limpo sustentado
    base = Math.max(lenta, base * Math.exp(-dt / esquecimentoS));
    if (ligadoHaS < aquecimentoS || agoraS - inicio < aprendizadoS) return null;
    return rapida / base;
  };
}
