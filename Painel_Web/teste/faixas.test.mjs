// Confere as faixas verde / amarelo / vermelho de cada dado, uma borda por vez.
import test from 'node:test';
import assert from 'node:assert/strict';
import {AJUSTES_PADRAO as AJ} from '../src/kin.js';
import {avaliar, escalas, nivelDe, nivelAviso, novaBaseGas, pior} from '../src/faixas.js';
import {RoboFalso} from '../src/robo-falso.js';

const base = () => {
  const r = new RoboFalso();
  r.armar(); r.passo(20); r.comando(0, 0);
  return r.estado();
};
const com = (mudancas) => ({...base(), ...mudancas});
const X = {respostaMs: 40, falhas: 0, ruinsPct: 0, gasRazao: 1};
const n = (e, chave, aj = AJ, x = X) => avaliar(e, aj, x)[chave].n;

test('pior() escolhe o nível mais grave', () => {
  assert.equal(pior('ok', 'at', 'nd'), 'at');
  assert.equal(pior('ok', 'cr', 'at'), 'cr');
  assert.equal(pior('nd', 'nd'), 'nd');
});

test('bateria segue os cortes do firmware', () => {
  const casos = [[2000, 'at'], [5999, 'cr'], [6000, 'at'], [6999, 'at'], [7000, 'ok'], [7870, 'ok'], [8499, 'ok'], [8500, 'at'], [8700, 'at'], [8701, 'cr']];
  for (const [mv, esperado] of casos) assert.equal(n(com({vbat: mv}), 'bateria'), esperado, `${mv} mV`);
  assert.equal(n(com({vbat: 7200}), 'bateria', {...AJ, corte_mv: 7500}), 'cr', 'corte_mv maior que 7,0 V vale');
  assert.match(avaliar(com({vbat: 6500}), AJ, X).bateria.msg, /potência reduzida/);
});

test('motores: verde até 6 V, amarelo no modo sport, cinza parado', () => {
  assert.equal(n(com({esq: 0, dir: 0}), 'motorEsq'), 'nd');
  assert.equal(n(com({esq: 100, dir: 100, vbat: 7800, parado: false}), 'motorEsq'), 'ok');
  assert.equal(n(com({esq: 100, dir: 100, vbat: 7800, parado: false}), 'motorDir', {...AJ, modo_sport: 1}), 'at');
  assert.equal(n(base(), 'sport', {...AJ, modo_sport: 1}), 'at');
  assert.equal(n(base(), 'sport'), 'ok');
});

test('distâncias seguem parar_mm e frear_mm dos ajustes', () => {
  const casos = [[12, 'cr'], [13, 'at'], [150, 'at'], [151, 'ok'], [2999, 'ok']];
  for (const [mm, esperado] of casos) assert.equal(n(com({livre: mm}), 'livre'), esperado, `${mm} mm`);
  assert.equal(n(com({livre: 500}), 'livre', {...AJ, parar_mm: 600, frear_mm: 900}), 'cr', 'ajuste novo vale');
  assert.equal(n(com({livre: 0}), 'livre'), 'cr', 'zero com LiDAR vivo = bloqueado');
  assert.equal(n(com({perto: 0}), 'perto'), 'at', 'nenhum retorno em volta');
});

test('LiDAR: rotação, erro e falta de dados', () => {
  const l = (mud) => com({lidar: {...base().lidar, ...mud}});
  assert.equal(n(l({dps: 2160}), 'lidar'), 'ok');
  assert.equal(n(l({dps: 1900}), 'lidar'), 'at', '5,3 Hz com alvo 6');
  assert.equal(n(l({dps: 2880}), 'lidar', {...AJ, lidar_hz: 8}), 'ok', 'alvo de 8 Hz');
  assert.equal(n(l({dps: 2160}), 'lidar', {...AJ, lidar_hz: 0}), 'ok', 'ajuste legado usa alvo nominal como referência');
  assert.equal(n(l({dps: 0}), 'lidar'), 'cr');
  assert.equal(n(l({dps: 0}), 'livre'), 'nd', 'sem LiDAR a distância fica sem dado');
  assert.equal(n(l({erro: 3}), 'lidar'), 'cr');
  assert.equal(n(l({dps: 2160}), 'lidar', AJ, {...X, ruinsPct: 2.5}), 'at');
  assert.equal(n(l({pwm: 10}), 'lidarPwm'), 'at');
  assert.equal(n(l({pwm: 90}), 'lidarPwm'), 'at');
  assert.equal(n(l({pwm: 50}), 'lidarPwm'), 'ok');
});

test('BME688: temperatura', () => {
  const casos = [[0, 'cr'], [15.9, 'cr'], [16, 'at'], [17.9, 'at'], [18, 'ok'], [25.9, 'ok'], [26, 'at'], [31.9, 'at'], [32, 'cr']];
  for (const [t, esperado] of casos) assert.equal(n(com({bme: {t, u: 50, p: 915, g: 120}}), 'temperatura'), esperado, `${t} graus`);
});

test('BME688: umidade', () => {
  const casos = [[19.9, 'cr'], [20, 'at'], [29.9, 'at'], [30, 'ok'], [59.9, 'ok'], [60, 'at'], [69.9, 'at'], [70, 'cr']];
  for (const [u, esperado] of casos) assert.equal(n(com({bme: {t: 25, u, p: 915, g: 120}}), 'umidade'), esperado, `${u} %`);
});

test('BME688: pressão', () => {
  const casos = [[250, 'cr'], [300, 'at'], [799, 'at'], [800, 'ok'], [915.2, 'ok'], [1013, 'ok'], [1079, 'ok'], [1080, 'at'], [1100, 'cr']];
  for (const [p, esperado] of casos) assert.equal(n(com({bme: {t: 25, u: 50, p, g: 120}}), 'pressao'), esperado, `${p} hPa`);
});

test('BME688: gás relativo ao melhor ar da sessão', () => {
  const e = base();
  assert.equal(n(e, 'gas', AJ, {...X, gasRazao: null}), 'nd', 'estabilizando');
  assert.equal(n(e, 'gas', AJ, {...X, gasRazao: 1}), 'ok');
  assert.equal(n(e, 'gas', AJ, {...X, gasRazao: 0.7}), 'ok');
  assert.equal(n(e, 'gas', AJ, {...X, gasRazao: 0.69}), 'at');
  assert.equal(n(e, 'gas', AJ, {...X, gasRazao: 0.39}), 'cr');
  assert.match(avaliar(e, AJ, {...X, gasRazao: 0.55}).gas.msg, /Queda de 45 %/);
});

test('BME688 sem leitura: grupo em atenção, medidas sem dado', () => {
  const r = avaliar(com({bme: null}), AJ, X);
  assert.equal(r.ambiente.n, 'at');
  for (const c of ['temperatura', 'umidade', 'pressao', 'gas']) assert.equal(r[c].n, 'nd', c);
});

test('linha de base do gás: aquece, aprende e mede a queda', () => {
  const f = novaBaseGas();
  assert.equal(f(120, 0, 10), null, 'robô ligado há 10 s: aquecendo');
  let r = null;
  for (let t = 2; t <= 400; t += 2) r = f(120, t, 10 + t);
  assert.ok(Math.abs(r - 1) < 0.01, `ar estável dá razão 1 (veio ${r})`);
  for (let t = 402; t <= 520; t += 2) r = f(48, t, 10 + t);
  assert.ok(r < 0.45 && r > 0.38, `queda para 40 % aparece (veio ${r})`);
  const g = novaBaseGas();
  assert.equal(g(120, 0, 5000), null, 'primeiro minuto de leituras do painel');
  assert.ok(g(120, 61, 5061) > 0.99, 'robô já quente: base pronta depois de 1 min');
  assert.equal(novaBaseGas()(0, 0, 5000), null, 'leitura zero não conta');
});

test('rede e sistema', () => {
  assert.equal(n(com({rssi: -58}), 'sinal'), 'ok');
  assert.equal(n(com({rssi: -70}), 'sinal'), 'ok');
  assert.equal(n(com({rssi: -71}), 'sinal'), 'at');
  assert.equal(n(com({rssi: -86}), 'sinal'), 'cr');
  assert.equal(n(com({rssi: 0, ip: '192.168.4.1'}), 'sinal'), 'nd', 'pela rede do próprio robô não há sinal a medir');
  assert.equal(n(base(), 'resposta', AJ, {...X, respostaMs: 149}), 'ok');
  assert.equal(n(base(), 'resposta', AJ, {...X, respostaMs: 150}), 'at');
  assert.equal(n(base(), 'resposta', AJ, {...X, respostaMs: 400}), 'cr');
  assert.equal(n(base(), 'resposta', AJ, {...X, falhas: 1}), 'at');
  assert.equal(n(base(), 'resposta', AJ, {...X, semRobo: true}), 'cr');
  assert.equal(n(base(), 'mqtt'), 'nd');
  assert.equal(n(com({mqtt: true}), 'mqtt', {...AJ, mqtt: 1}), 'ok');
  assert.equal(n(com({mqtt: false}), 'mqtt', {...AJ, mqtt: 1}), 'at');
  assert.equal(n(com({heap: 182430}), 'memoria'), 'ok');
  assert.equal(n(com({heap: 81920}), 'memoria'), 'ok');
  assert.equal(n(com({heap: 81919}), 'memoria'), 'at');
  assert.equal(n(com({heap: 40959}), 'memoria'), 'cr');
  for (const [motivo, esperado] of [['energia', 'ok'], ['software', 'ok'], ['falha', 'cr'], ['watchdog', 'cr'], ['queda de tensao', 'cr'], ['outro', 'at'], ['novo-motivo', 'at']])
    assert.equal(n(com({reset: motivo}), 'reset'), esperado, motivo);
});

test('avisos do firmware e resumo geral', () => {
  assert.equal(nivelAviso('', 7400), 'ok');
  assert.equal(nivelAviso('Bateria abaixo de corte_mv: motores bloqueados.', 5900), 'cr');
  assert.equal(nivelAviso('Falha de PWM: motores bloqueados.', 7400), 'cr');
  assert.equal(nivelAviso('Alimentacao fora de 6 a 8,7 V: motores bloqueados.', 8800), 'cr');
  assert.equal(nivelAviso('Alimentacao fora de 6 a 8,7 V: motores bloqueados.', 0), 'at', 'só USB na bancada');
  assert.equal(nivelAviso('LiDAR sem dados.', 7400), 'at');
  assert.equal(nivelAviso('LiDAR reporta falha: assistido/autonomo bloqueados.', 7400), 'cr');
  assert.equal(nivelAviso('Autonomo preso: pare, reposicione e arme de novo.', 7400), 'at');
  assert.equal(nivelAviso('OTA desligado: defina ADMIN_SENHA em segredos.h.', 7400), 'at');
  assert.equal(n(base(), 'geral'), 'ok');
  assert.equal(n(com({reset: 'watchdog'}), 'geral'), 'at', 'reinício antigo não deixa o resumo vermelho');
  assert.equal(n(com({vbat: 5900}), 'geral'), 'cr');
  const semLidar = com({lidar: {...base().lidar, dps: 0}});
  assert.equal(n({...semLidar, modo: 'manual'}, 'geral'), 'at', 'no manual o LiDAR não bloqueia');
  assert.equal(n({...semLidar, modo: 'autonomo'}, 'geral'), 'cr');
  assert.equal(n(com({parado: true}), 'estado'), 'nd');
  assert.equal(n(com({parado: false}), 'estado'), 'ok');
});

test('as escalas têm limites crescentes dentro da janela do medidor', () => {
  const s = escalas(AJ);
  for (const [nome, e] of Object.entries(s)) {
    let antes = -Infinity;
    for (const [limite] of e.faixas) { assert.ok(limite > antes, `${nome}: limites fora de ordem`); antes = limite; }
    assert.ok(e.max > e.min, nome);
    assert.equal(nivelDe(e, null), 'nd');
  }
});
