// Garante que o painel e o firmware falam dos mesmos ajustes, com os mesmos limites e padrões.
// Lê Firmwares/UGV_AMR/UGV_AMR.ino e config.h direto do disco.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {GRUPOS} from '../src/campos.js';
import {AJUSTES_PADRAO, FW} from '../src/kin.js';
import {CAMPOS} from '../src/robo-falso.js';

const FIRMWARE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../Firmwares/UGV_AMR');
const ino = fs.readFileSync(path.join(FIRMWARE, 'UGV_AMR.ino'), 'utf8');
const config = fs.readFileSync(path.join(FIRMWARE, 'config.h'), 'utf8');
const controle = fs.readFileSync(path.join(FIRMWARE, 'controle.h'), 'utf8');

// {"nome", &Ajustes::nome, min, max}
const noFirmware = new Map([...ino.matchAll(/\{"(\w+)",\s*&Ajustes::\w+,\s*(-?\d+),\s*(-?\d+)\}/g)].map((m) => [m[1], [Number(m[2]), Number(m[3])]]));
// int32_t nome = valor;  dentro de struct Ajustes
const corpo = ino.slice(ino.indexOf('struct Ajustes {'), ino.indexOf('struct Campo {'));
const padroes = new Map([...corpo.matchAll(/int32_t\s+(\w+)\s*=\s*(-?\d+);/g)].map((m) => [m[1], Number(m[2])]));
const constante = (fonte, nome) => { const m = fonte.match(new RegExp(nome + String.raw`\s*=\s*(\d+)`)); assert.ok(m, `constante ${nome} não encontrada`); return Number(m[1]); };

test('o firmware tem os 23 ajustes que o painel conhece', () => {
  assert.equal(noFirmware.size, 23, 'CAMPOS[] do firmware mudou de tamanho: revise Painel_Web/src/campos.js');
  const noPainel = GRUPOS.flatMap(([, campos]) => campos);
  assert.deepEqual(noPainel.map((c) => c[0]).sort(), [...noFirmware.keys()].sort());
});

test('limites de cada ajuste no painel iguais aos do firmware', () => {
  for (const [, campos] of GRUPOS) for (const [chave, , , min, max] of campos) assert.deepEqual([min, max], noFirmware.get(chave), chave);
});

test('robô de mentira usa os mesmos limites e padrões do firmware', () => {
  for (const [nome, min, max] of CAMPOS) assert.deepEqual([min, max], noFirmware.get(nome), nome);
  assert.equal(CAMPOS.length, noFirmware.size);
  for (const [nome, valor] of padroes) assert.equal(AJUSTES_PADRAO[nome], valor, `padrão de ${nome}`);
  assert.equal(Object.keys(AJUSTES_PADRAO).length, padroes.size);
});

test('constantes de segurança do painel iguais às do firmware', () => {
  assert.equal(FW.tempoMortoManualMs, constante(config, 'TEMPO_MORTO_MANUAL_MS'));
  assert.equal(FW.pisoFim, constante(controle, 'FATOR_PISO_FIM_MV'));
  assert.equal(FW.pisoInicio, constante(controle, 'FATOR_PISO_INICIO_MV'));
  assert.equal(FW.setores, constante(fs.readFileSync(path.join(FIRMWARE, 'ld14p.h'), 'utf8'), 'NUM_SETORES'));
  assert.match(controle, /tensao_mv > 8700/, 'sobretensão segura os motores');
  assert.match(ino, /bateria\.cortada\) parado = true;/, 'bateria cortada desarma');
  assert.equal(FW.vbatMin, 6000); assert.equal(FW.vbatMax, 8700);
});

test('campos do estado que o painel lê existem em enviarEstado()', () => {
  const formato = ino.slice(ino.indexOf('void enviarEstado()'), ino.indexOf('void rotaComando()'));
  for (const campo of ['modo', 'parado', 'aviso', 'esq', 'dir', 'vbat', 'lidar', 'dps', 'ok', 'ruins', 'pwm', 'erro', 'livre', 'perto', 'bme', 'ip', 'rssi', 'mqtt', 'versao', 'uptime', 'heap', 'reset'])
    assert.ok(formato.includes(`\\"${campo}\\"`), `campo ${campo}`);
  for (const aviso of ['Bateria abaixo', 'Falha de PWM', 'Alimentacao fora', 'LiDAR sem dados', 'LiDAR reporta falha', 'Autonomo preso', 'OTA desligado'])
    assert.ok(formato.includes(aviso), `aviso "${aviso}"`);
  for (const motivo of ['energia', 'software', 'falha', 'watchdog', 'queda de tensao', 'outro']) assert.ok(ino.includes(`return "${motivo}"`), `motivo de reinício ${motivo}`);
});

test('rotas que o painel usa existem no firmware', () => {
  for (const rota of ['/api/comando', '/api/modo', '/api/parar', '/api/armar', '/api/varredura', '/api/ajustes', '/api/wifi', '/update'])
    assert.ok(ino.includes(`g_web.on("${rota}"`), rota);
});

test('página principal usa gzip, sem rota antiga, e estado fornece código estável', () => {
  assert.match(ino, /sendHeader\("Content-Encoding", "gzip"\)/);
  assert.match(ino, /send_P\(200, "text\/html; charset=utf-8", \(PGM_P\)PAGINA, PAGINA_TAM\)/);
  assert.doesNotMatch(ino, /g_web\.on\("\/operacao"/);
  assert.match(ino, /\\"cod\\":%u/);
});
