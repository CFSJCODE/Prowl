// Confere as medidas e as leis de kin.js contra contas feitas à mão e contra controle.h.
import test from 'node:test';
import assert from 'node:assert/strict';
import {M, AJUSTES_PADRAO as AJ, tensaoMotor, lados, movimento, integra, caminhoEsteira, lidarAFrente, orientacaoFrente} from '../src/kin.js';

const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} esperado ${b} +- ${tol}, veio ${a}`);

test('medidas derivadas do desenho', () => {
  perto(M.eixoA.x - M.eixoB.x, 116.0, 0.01, 'entre-eixos');
  perto(M.eixoA.z - M.eixoB.z, 5.25, 0.03, 'desnível dos eixos');
  perto(M.eixoB.x - M.rDiscoB - 4.0, 0, 0.01, 'ponta B da esteira fica em xf = 0');
  perto(M.eixoA.x + M.rDiscoA + 4.0, 175.25, 0.06, 'comprimento total');
  perto(M.bitola, 127.3, 0.01, 'bitola');
  perto(M.lidar.zTopo, 155.8, 0.01, 'topo do LiDAR');
  perto(M.lidar.zVarredura, 148.2, 0.01, 'plano de varredura');
});

test('engrenagens 18:27 módulo 1 fecham a distância entre centros do desenho', () => {
  const nominal = ((M.engrenagens.motor + M.engrenagens.coroa) / 2) * M.engrenagens.modulo;   // 22,5
  const medido = Math.hypot(M.eixoA.x - M.engrenagens.eixoMotor.x, M.eixoA.z - M.engrenagens.eixoMotor.z);
  perto(medido, nominal, 0.15, 'distância entre centros');
});

test('velocidade teórica: 6 V dão 120 RPM no motor, 80 RPM na coroa, 0,240 m/s', () => {
  perto(M.mmPorSegPorMv * 6000, 240.0, 0.1);
  perto(M.mmPorSegPorMv * 8400, 336.0, 0.2);
});

test('tensão do motor igual a duty_motor() do firmware', () => {
  assert.equal(tensaoMotor(0, 7400, AJ), 0, 'comando zero para');
  perto(tensaoMotor(1, 7400, AJ), 6000, 0.01, '100 % = vmax');
  perto(tensaoMotor(0.01, 7400, AJ), 3030, 0.01, '1 % já aplica vmin');
  perto(tensaoMotor(0.5, 7400, AJ), 4500, 0.01, '50 %');
  perto(tensaoMotor(-0.5, 7400, AJ), 4500, 0.01, 'ré usa o módulo');
  assert.equal(tensaoMotor(1, 5999, AJ), 0, 'abaixo de 6,0 V bloqueia');
  assert.equal(tensaoMotor(1, 8701, AJ), 0, 'acima de 8,7 V bloqueia');
  perto(tensaoMotor(1, 6500, AJ), 4500, 0.01, 'a 6,5 V só o excedente sobre vmin cai à metade');
  perto(tensaoMotor(0.01, 6200, AJ), 3006, 0.01, 'vmin não encolhe com a bateria baixa');
  assert.equal(tensaoMotor(1, 6000, AJ), 0, 'em 6,0 V bloqueia');
  perto(tensaoMotor(1, 7000, AJ), 6000, 0.01, 'a 7,0 V o fator do piso é 100 %');
  perto(tensaoMotor(1, 8000, {...AJ, modo_sport: 1}), 8000, 0.01, 'sport: limitado pela bateria');
  perto(tensaoMotor(1, 8600, {...AJ, modo_sport: 1}), 8400, 0.01, 'sport: teto de 8,4 V');
  perto(tensaoMotor(1, 7400, {...AJ, vmin_mv: 6000, vmax_mv: 4800}), 4800, 0.01, 'vmin maior que vmax vira vmax');
});

test('lados: equilíbrio reduz um lado e parado zera', () => {
  const e = {esq: 100, dir: 100, vbat: 7400, parado: false};
  const l = lados(e, {...AJ, equilibrio: 20});
  perto(l.esq.mv, 0.8 * 6000, 0.01, 'esquerdo com 80 % da tensão do lado mais rápido');
  perto(l.dir.mv, 6000, 0.01, 'direito inteiro');
  assert.equal(lados({...e, parado: true}, AJ).esq.mv, 0);
  assert.ok(lados({...e, esq: -40, dir: -40}, AJ).esq.vel < 0, 'ré tem velocidade negativa');
});

test('movimento e integração da pose', () => {
  const reto = movimento(240, 240);
  perto(reto.v, 240, 1e-9); perto(reto.w, 0, 1e-9);
  const giro = movimento(100, -100);
  perto(giro.v, 0, 1e-9); perto(giro.w, 200 / 127.3, 1e-9, 'esquerda mais rápida gira para a direita');
  let p = {x: 0, y: 0, rumo: 0};
  p = integra(p, 240, 0, 2);
  perto(p.x, 480, 1e-6); perto(p.y, 0, 1e-6);
  // um quarto de volta para a direita com raio de 500 mm termina em (500, 500)
  p = integra({x: 0, y: 0, rumo: 0}, 500, 1, Math.PI / 2);
  perto(p.x, 500, 1e-6); perto(p.y, 500, 1e-6); perto(p.rumo, Math.PI / 2, 1e-9);
});

test('caminho da esteira fecha, passa pelo chão e pelo topo', () => {
  const c = caminhoEsteira(0);
  perto(c.L, 393.5, 0.1, 'comprimento da face interna');
  perto(caminhoEsteira(M.esteira.corpo).L / M.esteira.travasExternas, 6.40, 0.01, 'passo das 64 travas externas');
  const fora = caminhoEsteira(M.esteira.corpo + M.esteira.trava);
  let zMin = Infinity, zMax = -Infinity, xMin = Infinity, xMax = -Infinity;
  for (let i = 0; i < 2000; i++) { const q = fora.em((i / 2000) * fora.L); zMin = Math.min(zMin, q.z); zMax = Math.max(zMax, q.z); xMin = Math.min(xMin, q.x); xMax = Math.max(xMax, q.x); }
  perto(zMin, 0, 0.03, 'encosta no chão'); perto(xMin, 0, 0.01, 'ponta B'); perto(xMax, 175.25, 0.06, 'ponta A'); perto(zMax, 64.48, 0.06, 'topo sobre a coroa');
  const a = c.em(0), b = c.em(c.L);
  perto(a.x, b.x, 1e-6, 'fecha em x'); perto(a.z, b.z, 1e-6, 'fecha em z');
  // contínuo: nenhum salto maior que o passo de amostragem
  let antes = c.em(0);
  for (let i = 1; i <= 4000; i++) { const q = c.em((i / 4000) * c.L); assert.ok(Math.hypot(q.x - antes.x, q.z - antes.z) < 0.2, `salto em s=${i}`); antes = q; }
  // 33 guias internas na linha primitiva casam com a coroa de 15 cavas
  const passoGuia = caminhoEsteira(M.linhaPrimitiva).L / M.esteira.guiasInternas, passoCoroa = (2 * Math.PI * M.rPrimitivoA) / M.coroa.cavas;
  perto(passoGuia, passoCoroa, 0.01, 'passo das guias = passo da coroa');
});

test('LiDAR fica a cerca de 4 cm do centro, para a ponta A', () => {
  perto(lidarAFrente('A'), 39.85, 0.01);
  perto(lidarAFrente('B'), -39.85, 0.01);
});

test('só orientação calibrada na placa acende a seta de frente', () => {
  assert.equal(orientacaoFrente(90), 'A');
  assert.equal(orientacaoFrente(-90), 'B');
  assert.equal(orientacaoFrente(-105), 'B', 'medido neste robô');
  assert.equal(orientacaoFrente(105), 'A');
  assert.equal(orientacaoFrente(-120), null);
  for (const offset of [0, 45, 180, null]) assert.equal(orientacaoFrente(offset), null);
});
