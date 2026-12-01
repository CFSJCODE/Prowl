// Voltímetro ao vivo do modelo 3D: texto mostrado, lugar no modelo e desenho dos dígitos (sem navegador).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {lerModeloGLB, leituraVisor, malhaVisor, janelaVisor} from '../src/gemeo3d.js';

const pasta = path.dirname(fileURLToPath(import.meta.url));
const modelo = lerModeloGLB(fs.readFileSync(path.join(pasta, '../modelo/Chassi_RocketTank.glb')).toString('base64'));
const v = modelo.visor;
const MM = 0.001;

// vértices de uma malha em coordenadas do mostrador: x no sentido da leitura, y para cima, a partir do canto inferior esquerdo
function naJanela(malha) {
  const pontos = [];
  for (let i = 0; i < malha.length; i += 6) pontos.push({x: (malha[i + v.lado] - v.origem[0]) * v.sentido, y: malha[i + 1] - v.origem[1], fundo: malha[i + v.eixo], normal: [...malha.subarray(i + 3, i + 6)]});
  return pontos;
}
const media = (pontos, k) => pontos.reduce((s, p) => s + p[k], 0) / pontos.length;

test('a leitura do mostrador é o mesmo número do cartão Bateria, em 3 dígitos', () => {
  assert.equal(leituraVisor(7870), '7.87');
  assert.equal(leituraVisor(8400), '8.40');
  assert.equal(leituraVisor(810), '0.81');      // só USB: mostra o que a placa mede
  assert.equal(leituraVisor(9994), '9.99');
  assert.equal(leituraVisor(9995), '10.0');     // 3 dígitos: uma casa a partir de 10 V
  assert.equal(leituraVisor(12340), '12.3');
  assert.equal(leituraVisor(-5), '0.00');
  for (const sem of [null, undefined, NaN, Infinity, '7870', 99950]) assert.equal(leituraVisor(sem), '---');
  // abaixo de 10 V é a mesma conta de F.v2 em main.js (lá com vírgula)
  for (let mv = 0; mv < 9995; mv++) assert.equal(leituraVisor(mv), (mv / 1000).toFixed(2));
  for (let mv = 0; mv < 120000; mv += 7) assert.equal(leituraVisor(mv).replace('.', '').length, 3, `${mv} mV não cabe em 3 dígitos`);
});

test('o modelo tem o voltímetro onde o painel desenha a leitura', () => {
  assert.ok(v, 'o GLB precisa da leitura (material "Digitos vermelhos") dentro de uma janela ("Visor fume")');
  assert.equal(v.parte, 'eletronica');
  assert.deepEqual([v.eixo, v.lado, v.fora, v.sentido], [0, 2, -1, 1], 'voltímetro em -X, lido de -Z para +Z');
  assert.ok(Math.abs(v.largura - 38 * MM) < 0.2 * MM && Math.abs(v.altura - 18.5 * MM) < 0.2 * MM, 'janela de 38 x 18,5 mm');
  assert.ok(v.aceso[0] > 0.5 && v.aceso[1] < 0.1 && v.aceso[2] < 0.1, 'dígitos vermelhos');
  assert.ok(Math.max(...v.vidro) < 0.1, 'janela escura');
  // nada do modelo fica à frente do plano da leitura dentro da janela (a moldura exportada cobre parte dela)
  for (const p of modelo.pecas) for (const q of naJanela(p.vertices)) {
    if (q.x <= 0 || q.x >= v.largura || q.y <= 0 || q.y >= v.altura) continue;
    assert.ok((q.fundo - v.plano) * v.fora <= 0, `peça ${p.parte} na frente do mostrador`);
  }
  assert.ok((modelo.limites.min[0] - v.plano) < 0.5 * MM, 'o mostrador não pode flutuar longe da moldura');
});

test('a janela do mostrador cobre a abertura inteira, no plano da leitura', () => {
  const pontos = naJanela(janelaVisor(v));
  assert.equal(pontos.length, 6);
  assert.ok(Math.abs(Math.min(...pontos.map((p) => p.x))) < 1e-6 && Math.abs(Math.max(...pontos.map((p) => p.x)) - v.largura) < 1e-6);
  assert.ok(Math.abs(Math.min(...pontos.map((p) => p.y))) < 1e-6 && Math.abs(Math.max(...pontos.map((p) => p.y)) - v.altura) < 1e-6);
  for (const p of pontos) { assert.ok(Math.abs(p.fundo - v.plano) < 1e-7); assert.deepEqual(p.normal, [-1, 0, 0]); }
});

test('os dígitos acesos cabem na janela e não saem do plano', () => {
  const contagem = {'8.88': 3 * 7 * 12 + 18, '7.87': 13 * 12 + 18, '10.4': (2 + 6 + 4) * 12 + 18, '---': 3 * 12, '': 0};
  for (const [texto, vertices] of Object.entries(contagem)) assert.equal(malhaVisor(v, texto).length / 6, vertices, texto);
  const pontos = naJanela(malhaVisor(v, '8.88'));
  for (const p of pontos) {
    assert.ok(p.x > 1.5 * MM && p.x < v.largura - 1.5 * MM, 'dígito encostado na lateral da janela');
    assert.ok(p.y > 1.5 * MM && p.y < v.altura - 1.5 * MM, 'dígito encostado em cima ou embaixo');
    assert.ok(Math.abs(p.fundo - v.plano) < 1e-7, 'dígito fora do plano');
    assert.deepEqual(p.normal, [-1, 0, 0]);
  }
  const alto = Math.max(...pontos.map((p) => p.y)) - Math.min(...pontos.map((p) => p.y));
  assert.ok(alto > 0.7 * v.altura, 'dígitos pequenos demais para a janela');
  // margens iguais dos dois lados
  const esq = Math.min(...pontos.map((p) => p.x)), dir = v.largura - Math.max(...pontos.map((p) => p.x));
  assert.ok(Math.abs(esq - dir) < 0.3 * MM, `leitura fora do centro: ${esq} e ${dir}`);
});

test('a leitura não sai espelhada, de cabeça para baixo nem fora de ordem', () => {
  const um = naJanela(malhaVisor(v, '1  ')), oito = naJanela(malhaVisor(v, '8  ')), sete = naJanela(malhaVisor(v, '7  '));
  assert.ok(media(um, 'x') > media(oito, 'x') + 0.5 * MM, 'o 1 fica na direita do dígito');
  assert.ok(media(sete, 'y') > media(oito, 'y') + 0.5 * MM, 'o traço do 7 fica em cima');
  // casas da esquerda para a direita
  const casas = ['1  ', ' 1 ', '  1'].map((t) => media(naJanela(malhaVisor(v, t)), 'x'));
  assert.ok(casas[1] - casas[0] > 8 * MM && casas[2] - casas[1] > 8 * MM, `casas fora de ordem: ${casas}`);
  assert.ok(Math.abs((casas[1] - casas[0]) - (casas[2] - casas[1])) < 1e-6, 'casas com passo desigual');
  // inclinado como o aparelho: o topo do dígito vai para a direita
  const cima = um.filter((p) => p.y > v.altura / 2), baixo = um.filter((p) => p.y < v.altura / 2);
  assert.ok(media(cima, 'x') > media(baixo, 'x') + 0.3 * MM, 'dígito sem inclinação para a direita');
  // ponto decimal: embaixo, à direita do dígito a que pertence e antes do seguinte
  const ponto = naJanela(malhaVisor(v, '8.  ')).slice(7 * 12);
  assert.equal(ponto.length, 18);
  assert.ok(media(ponto, 'y') < 0.25 * v.altura, 'ponto decimal fora da base');
  assert.ok(Math.min(...ponto.map((p) => p.x)) > media(oito, 'x') && Math.max(...ponto.map((p) => p.x)) < casas[1] - 3 * MM, 'ponto decimal fora do lugar');
  // texto longo demais não invade além da terceira casa
  assert.equal(malhaVisor(v, '8888').length, malhaVisor(v, '888').length);
});
