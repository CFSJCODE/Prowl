import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {abrirModelo} from '../src/gemeo3d.js';

test('página gzip do firmware contém exatamente o painel atual com o modelo', () => {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const header = fs.readFileSync(path.join(raiz, 'Firmwares/UGV_AMR/pagina.h'), 'utf8');
  const html = fs.readFileSync(path.join(raiz, 'Painel_Web/dist/painel.html'));
  const corpo = header.match(/const uint8_t PAGINA\[\] PROGMEM = \{([\s\S]*?)\};/);
  assert.ok(corpo, 'pagina.h não está compactado');
  const compactado = Buffer.from(corpo[1].match(/\d+/g).map(Number));
  assert.equal(Number(header.match(/PAGINA_TAM = (\d+)/)?.[1]), compactado.length);
  assert.deepEqual(zlib.gunzipSync(compactado), html);
  assert.ok(html.includes(Buffer.from('id="modeloDados"')));
  assert.ok(!html.includes(Buffer.from('DEMONSTRAÇÃO')));
});

test('o modelo embutido no painel abre idêntico ao GLB exportado', async () => {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const html = fs.readFileSync(path.join(raiz, 'Painel_Web/dist/painel.html'), 'utf8');
  const embutido = html.match(/<script id="modeloDados"[^>]*>([^<]*)<\/script>/)?.[1].trim();
  assert.ok(embutido, 'painel sem modelo');
  const glb = fs.readFileSync(path.join(raiz, 'Painel_Web/modelo/Chassi_RocketTank.glb'));
  assert.deepEqual(Buffer.from(await abrirModelo(embutido)), glb);
  assert.deepEqual(Buffer.from(await abrirModelo(glb.toString('base64'))), glb);  // sem gzip também vale
});
