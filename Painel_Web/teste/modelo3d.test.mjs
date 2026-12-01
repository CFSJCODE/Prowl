import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {lerModeloGLB} from '../src/gemeo3d.js';

test('o modelo exportado mantém montagens reais separadas e dimensões plausíveis', () => {
  const pasta = path.dirname(fileURLToPath(import.meta.url));
  const glb = fs.readFileSync(path.join(pasta, '../modelo/Chassi_RocketTank.glb'));
  const m = lerModeloGLB(glb.toString('base64'));
  const grupos = new Set(m.pecas.map((p) => p.parte));
  for (const nome of ['chassi', 'esq', 'dir', 'bateria', 'eletronica', 'lidar']) assert.ok(grupos.has(nome), nome);
  assert.ok(m.triangulos > 5000, 'a exportação perdeu detalhes do modelo');
  assert.ok(m.limites.max[0] - m.limites.min[0] > 0.17, 'chassi ficou curto');
  assert.ok(m.limites.max[1] > 0.15, 'torre e sensor sumiram');
  assert.ok(m.limites.max[2] - m.limites.min[2] > 0.15, 'esteiras ficaram estreitas');
  for (let i=0;i<3;i++) assert.ok(m.limites.max[i]-m.limites.min[i]<.25, 'piso ou cenário exportado junto do robô');
  for (const p of m.pecas) for (let i=0;i<p.vertices.length;i+=6) {
    const norma=Math.hypot(...p.vertices.slice(i+3,i+6));
    assert.ok(Math.abs(norma-1)<.002, 'normal quantizada inválida');
  }
  const doc=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)).toString());
  const blend=fs.readFileSync(path.join(pasta,'../../Modelo_3D_Chassi/UGV_AMR_RocketTank.blend'));
  assert.equal(doc.asset.extras.source_sha256,crypto.createHash('sha256').update(blend).digest('hex'));
  assert.equal(doc.asset.extras.objects,280);
  assert.equal(doc.asset.extras.front,'voltmeter at -X; viewer turns it forward');
  // O painel gira o modelo 180 graus quando a frente é a ponta B: o voltímetro tem de estar em -X,
  // o LiDAR deslocado para +X e a esteira esquerda (física) em +Z antes do giro.
  const centro = (parte) => {
    const s=[0,0,0]; let n=0;
    for (const p of m.pecas.filter((q) => q.parte===parte)) for (let i=0;i<p.vertices.length;i+=6,n++) for (let k=0;k<3;k++) s[k]+=p.vertices[i+k];
    return s.map((v) => v/n);
  };
  assert.ok(centro('bateria')[0] < -0.02, 'porta-pilhas e voltímetro devem ficar em -X');
  assert.ok(centro('lidar')[0] > 0.02, 'LiDAR deve ficar em +X');
  assert.ok(centro('esq')[2] > 0.04 && centro('dir')[2] < -0.04, 'lados das esteiras trocados');
});
