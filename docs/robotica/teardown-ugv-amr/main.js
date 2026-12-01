// UGV-AMR (RoboCore Rocket Tank) — peça viva construída com a skill teardown.
// Convenção de eixos desta cena (diferente do .scad/.blend, que usam Z para cima):
// X = comprimento, Y = altura (para cima), Z = largura. Raio de roda e ângulo das
// esteiras vêm das MESMAS cotas reais de Chassi_RocketTank.scad (fonte única:
// desenho técnico oficial RoboCore, docs/robotica/referencia-fotos-2026-11-29.md),
// não de uma segunda medição.
//
// Build: node "<skill>/sims/build.mjs" "docs/robotica/teardown-ugv-amr" (rodar com
// TEARDOWN_OUT apontando para docs/robotica/teardown-out, a partir desta pasta).
import * as THREE from 'three';
import {runSim} from 'teardown-kit/runtime.js';
import {keyed, prog, smooth} from 'teardown-kit/util.js';

// ---------------------------------------------------------------------------
// Cotas (metros) — mesma fonte que Chassi_RocketTank.scad / blender_build.py
// ---------------------------------------------------------------------------
const COMPR = 0.175;
const LARG_TOTAL = 0.152;
const ALT = 0.0795;           // chassi nu (esteira + convés), medido
const VAO = 0.100;            // livre entre esteiras, medido
const ESTEIRA_LARG = (LARG_TOTAL - VAO) / 2; // 26 mm, cálculo direto
const ENTRE_EIXOS = 0.116;    // medido
const LIDAR_DX = 0.040;       // ponta A (estimado, +/- 10 mm, igual aos outros modelos)
const DECK_ESP = 0.005;       // ajustado na foto, não é cota
const R = (ALT - DECK_ESP) / 2; // raio do roliço
const TOWER_H = 0.050;        // torre já cotada em Suporte_LiDAR_LD14P

const COL = {
  bg: 0xeeece4,
  esteira: 0x121212,
  cubo: 0xb89a1f,
  deck: 0x0d0d10,
  torre: 0x8a622b,
  pilha: 0x5a2d6e,
  display: 0xd41c10,
  pcb: 0x1c5c2a,
  lidar: 0x0c0c0c,
  tampa: 0xa0381c,
  motorBranco: 0xd8d6cc,
};

function box(w, h, d, color) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({color, roughness: 0.6, metalness: 0.05}),
  );
  return m;
}
function cyl(r, h, color, opts = {}) {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, h, opts.segs || 28),
    new THREE.MeshStandardMaterial({color, roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0.05, emissive: opts.emissive, emissiveIntensity: opts.emissiveIntensity || 0}),
  );
  return m;
}
// Cabeça de parafuso: detalhe visto nas fotos (torre, roda, caixa de pilhas),
// não inventado — só não tinha cota própria, então o tamanho é por proporção.
function parafuso() {
  return cyl(0.0015, 0.0018, 0x1a1a1a, {segs: 10, rough: 0.35, metal: 0.6});
}

/**
 * Monta o robô como uma árvore de montagens REAIS e nomeadas (não uma lista
 * só visual): robo.group.children são os grupos de alto nível (Chassi,
 * Esteira Esquerda, Esteira Direita, Bateria, Eletrônica, Motor, Torre do
 * LiDAR, Sensor LD14P), cada um com seu próprio nome (Object3D.name) e suas
 * peças dentro. A lista "Montagem" do HUD lê esses nomes direto da cena —
 * não é um texto solto que possa desalinhar da peça.
 */
function buildRobot() {
  const g = new THREE.Group();
  g.name = 'UGV-AMR';
  const opacos = []; // tudo que o "isolar" deve esmaecer (tudo menos torre+LiDAR)
  const montagens = []; // {nome, grupo, isolavel}
  const novoGrupo = (nome, isolavel = false) => {
    const grp = new THREE.Group();
    grp.name = nome;
    g.add(grp);
    montagens.push({nome, grupo: grp, isolavel});
    return grp;
  };
  const add = (parent, mesh, x, y, z, opaco = true) => {
    mesh.position.set(x, y, z);
    parent.add(mesh);
    if (opaco) opacos.push(mesh);
    return mesh;
  };

  const rodas = {esq: [], dir: []};
  const gChassi = novoGrupo('Chassi (convés)');
  add(gChassi, box(COMPR, DECK_ESP, VAO, COL.deck), 0, ALT - DECK_ESP / 2, 0);

  for (const [lado, nomeLado, z] of [
    ['esq', 'Esteira esquerda', VAO / 2 + ESTEIRA_LARG / 2],
    ['dir', 'Esteira direita', -(VAO / 2 + ESTEIRA_LARG / 2)],
  ]) {
    const gEsteira = novoGrupo(nomeLado);
    const correia = box(ENTRE_EIXOS, 2 * R, ESTEIRA_LARG, COL.esteira);
    add(gEsteira, correia, 0, R, z);
    for (const x of [-ENTRE_EIXOS / 2, ENTRE_EIXOS / 2]) {
      // hub = eixo fixo da roda (uma vez só); a roda gira dentro dele a cada quadro.
      const hub = new THREE.Group();
      hub.name = nomeLado + ' — roda';
      hub.position.set(x, R, z);
      hub.rotation.x = Math.PI / 2;
      gEsteira.add(hub);
      const roda = cyl(R, ESTEIRA_LARG, COL.esteira, {segs: 32});
      const cubo = cyl(R * 0.4, ESTEIRA_LARG * 1.08, COL.cubo, {segs: 20});
      // marcador fora do eixo: sem ele um cilindro liso giraria sem se notar.
      const marca = box(R * 0.75, 0.003, ESTEIRA_LARG * 1.1, 0x4a3a08);
      marca.position.set(R * 0.42, 0, 0);
      hub.add(roda, cubo, marca);
      opacos.push(roda, cubo, marca);
      for (let a = 0; a < 4; a++) {
        // eixo Y do parafuso = eixo Y do hub (direção da largura da roda, para
        // fora da face); X/Z são o plano radial da roda.
        const p = parafuso();
        p.position.set(Math.cos(a * Math.PI / 2) * R * 0.62, ESTEIRA_LARG * 0.56, Math.sin(a * Math.PI / 2) * R * 0.62);
        hub.add(p);
        opacos.push(p);
      }
      rodas[lado].push(hub);
    }
    // ressaltos de banda de rodagem (só visual, como nas fotos)
    for (let i = 0; i <= 12; i++) {
      const x = -ENTRE_EIXOS / 2 + i * (ENTRE_EIXOS / 12);
      for (const y of [0.0015, 2 * R - 0.0015]) add(gEsteira, box(0.004, 0.003, ESTEIRA_LARG * 1.02, COL.esteira), x, y, z);
    }
  }

  const gBateria = novoGrupo('Bateria');
  const batX = -0.055;
  add(gBateria, box(0.075, 0.028, 0.062, 0x090909), batX, ALT + 0.014, 0);
  for (const z of [-0.011, 0.011]) {
    const p = cyl(0.009, 0.065, COL.pilha, {segs: 16});
    p.rotation.z = Math.PI / 2;
    add(gBateria, p, batX, ALT + 0.028, z);
  }
  for (const [dx, dz] of [[-0.033, -0.025], [-0.033, 0.025], [0.033, -0.025], [0.033, 0.025]]) {
    const p = parafuso();
    p.rotation.x = Math.PI / 2;
    add(gBateria, p, batX + dx, ALT + 0.0286, dz);
  }
  const display = add(gBateria, box(0.004, 0.020, 0.040, COL.display), batX - 0.0395, ALT + 0.010, 0);
  display.material.emissive = new THREE.Color(COL.display);
  display.material.emissiveIntensity = 1.4;

  const gEletronica = novoGrupo('Placa ESP32 / driver');
  add(gEletronica, box(0.050, 0.0016, 0.040, COL.pcb), 0.004, ALT + 0.0028, 0);
  add(gEletronica, box(0.008, 0.004, 0.008, 0x0a0a0a), -0.008, ALT + 0.0055, 0.008);
  add(gEletronica, box(0.008, 0.004, 0.008, 0x0a0a0a), 0.014, ALT + 0.0055, -0.006);

  // Torre do LiDAR: cone truncado (aprox. da peça real já cotada em
  // Suporte_LiDAR_LD14P) — base 63x100 mm, topo redondo, altura 50 mm.
  const gTorre = novoGrupo('Torre do LiDAR', true);
  const torre = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.028, TOWER_H, 24),
    new THREE.MeshStandardMaterial({color: COL.torre, roughness: 0.5}),
  );
  add(gTorre, torre, LIDAR_DX, ALT + TOWER_H / 2, 0, false);
  const plataforma = box(0.10, 0.004, 0.072, COL.torre);
  add(gTorre, plataforma, LIDAR_DX, ALT + 0.002, 0, false);
  for (const dx of [-0.040, 0.040]) {
    const p = parafuso();
    p.rotation.x = Math.PI / 2;
    add(gTorre, p, LIDAR_DX + dx, ALT + 0.0046, 0, false);
  }

  const gSensor = novoGrupo('Sensor LD14P', true);
  const lidarZ = ALT + TOWER_H;
  const corpoLidar = cyl(0.035, 0.028, COL.lidar, {segs: 40});
  add(gSensor, corpoLidar, LIDAR_DX, lidarZ + 0.014, 0, false);
  const tampa = cyl(0.011, 0.004, COL.tampa, {segs: 24});
  add(gSensor, tampa, LIDAR_DX, lidarZ + 0.030, 0, false);
  const lóbulo = box(0.012, 0.014, 0.014, COL.lidar);
  add(gSensor, lóbulo, LIDAR_DX, lidarZ + 0.014, 0.040, false);

  // Motor visível junto à base da torre (fotos 647094/647080). Os dois
  // motores que de fato giram as esteiras ficam fechados dentro do chassi —
  // não aparecem em nenhuma foto, então não modelei peças que não vi.
  const gMotor = novoGrupo('Motor (visível junto à torre)');
  const motorBranco = cyl(0.009, 0.022, COL.motorBranco, {segs: 16});
  motorBranco.rotation.x = Math.PI / 2;
  add(gMotor, motorBranco, LIDAR_DX - 0.028, ALT + 0.011, 0.018);
  add(gMotor, box(0.018, 0.016, 0.014, 0x0a0a0a), LIDAR_DX - 0.010, ALT + 0.008, 0.018);

  return {group: g, rodas, opacos, montagens};
}

// ---------------------------------------------------------------------------
// Cinemática: uma entrada (t) decide tudo. Velocidade por trecho (m/s), ângulo
// das rodas em forma fechada (tabulado na montagem, nunca integrado quadro a
// quadro) — segue a regra da skill de não carregar estado entre quadros.
// ---------------------------------------------------------------------------
const T = [0, 5, 8, 10, 13];
const V_ESQ = [0.15, 0.15, -0.10, 0];
const V_DIR = [0.15, 0.15, 0.10, 0];
function angulosAcumulados(V) {
  let a = 0;
  const keys = [[0, 0]];
  for (let i = 0; i < T.length - 1; i++) {
    a += (V[i] * (T[i + 1] - T[i])) / R;
    keys.push([T[i + 1], a]);
  }
  return keys;
}
const KEYS_ESQ = angulosAcumulados(V_ESQ);
const KEYS_DIR = angulosAcumulados(V_DIR);
const linear = (x) => x;

const NOMES_TRECHO = ['Reta', 'Reta', 'Giro no lugar (esq. inverte)', 'Parado — isolar torre'];
function trechoAtual(t) {
  let i = T.findIndex((tt, idx) => idx < T.length - 1 && t < T[idx + 1]);
  if (i === -1) i = T.length - 2;
  return {nome: NOMES_TRECHO[i] || NOMES_TRECHO[NOMES_TRECHO.length - 1], esq: V_ESQ[i] ?? 0, dir: V_DIR[i] ?? 0};
}
const VMAX_DEMO = 0.25; // m/s, só para converter em % de barra nesta peça

function montaHud(app, montagens) {
  const hud = document.createElement('div');
  hud.id = 'ugv-hud';
  hud.innerHTML = `
    <div class="uh-top">
      <div class="uh-title">UGV-AMR <span>/</span></div>
      <div class="uh-sub">Unmanned Ground Vehicle · Autonomous Mobile Robot — esteiras (Rocket Tank)</div>
      <div class="uh-tag">peça 3D de referência — ilustrativo, não é telemetria ao vivo</div>
    </div>
    <div class="uh-col uh-left">
      <div class="uh-card"><h3>Motores</h3>
        <div class="uh-row"><span>Esquerda</span><b id="uh-esq">0%</b></div>
        <div class="uh-bar"><i id="uh-esq-bar"></i></div>
        <div class="uh-row"><span>Direita</span><b id="uh-dir">0%</b></div>
        <div class="uh-bar"><i id="uh-dir-bar"></i></div>
      </div>
      <div class="uh-card"><h3>Trecho</h3><div id="uh-trecho" class="uh-trecho">—</div></div>
      <div class="uh-card"><h3>Cotas (fonte única)</h3>
        <div class="uh-row"><span>Chassi</span><b>175×152×79,5 mm</b></div>
        <div class="uh-row"><span>Entre-eixos</span><b>116 mm</b></div>
        <div class="uh-row"><span>Esteira</span><b>26 mm cada</b></div>
      </div>
    </div>
    <div class="uh-col uh-right">
      <div class="uh-card"><h3>Montagem</h3><div id="uh-montagem"></div></div>
    </div>
    <div class="uh-bottom">
      <div class="uh-timeline"><div id="uh-play"></div>
        <div class="uh-seg" style="left:0%;width:${(5/13)*100}%">reta</div>
        <div class="uh-seg" style="left:${(5/13)*100}%;width:${(3/13)*100}%">giro</div>
        <div class="uh-seg" style="left:${(8/13)*100}%;width:${(2/13)*100}%">isolar torre</div>
        <div class="uh-seg" style="left:${(10/13)*100}%;width:${(3/13)*100}%">reta</div>
      </div>
    </div>`;
  app.appendChild(hud);
  const montEl = hud.querySelector('#uh-montagem');
  // A lista vem direto de robo.group.children (nome real de cada THREE.Group
  // da montagem) — se a peça 3D mudar de estrutura, a lista muda junto.
  const itens = montagens.map(({nome}) => {
    const d = document.createElement('div');
    d.className = 'uh-row uh-montitem';
    d.innerHTML = `<span>${nome}</span>`;
    montEl.appendChild(d);
    return d;
  });
  return {
    esq: hud.querySelector('#uh-esq'), esqBar: hud.querySelector('#uh-esq-bar'),
    dir: hud.querySelector('#uh-dir'), dirBar: hud.querySelector('#uh-dir-bar'),
    trecho: hud.querySelector('#uh-trecho'), play: hud.querySelector('#uh-play'), itens,
  };
}

const DEFAULTS = {
  duration: 13,
  fps: 30,
  hud: {enabled: false},
  director: {enabled: false},
  accent: '#d41c10',
};

runSim(DEFAULTS, async ({canvas}) => {
  const robo = buildRobot();
  const ui = montaHud(canvas.parentElement, robo.montagens);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COL.bg);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 10);
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true});
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(scene.background, 1);

  scene.add(new THREE.HemisphereLight(0xfaf6ec, 0xcbb98a, 0.9));
  const sol = new THREE.DirectionalLight(0xfff4e0, 1.8);
  sol.position.set(0.5, 0.9, 0.6);
  scene.add(sol);
  const chao = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 48),
    new THREE.MeshStandardMaterial({color: 0xe3e0d6, roughness: 1}),
  );
  chao.rotation.x = -Math.PI / 2;
  chao.position.y = -0.0002;
  scene.add(chao);

  scene.add(robo.group);

  const resize = () => {
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };

  const CENTRO = new THREE.Vector3(0, ALT + TOWER_H * 0.5, 0);
  const FOCO_TORRE = new THREE.Vector3(LIDAR_DX, ALT + TOWER_H + 0.03, 0);

  function render(t) {
    const ang = (t / DEFAULTS.duration) * Math.PI * 0.9 + 0.35;
    const angEsq = keyed(KEYS_ESQ, t, linear);
    const angDir = keyed(KEYS_DIR, t, linear);
    // ângulo aplicado ao eixo Y do hub, que corresponde ao eixo Z do mundo
    // (o hub tem rotation.x = 90° fixo, aplicado uma vez na montagem).
    for (const h of robo.rodas.esq) h.rotation.y = angEsq;
    for (const h of robo.rodas.dir) h.rotation.y = angDir;

    // "a peça que trabalha se abre": entre 7s e 11s esmaece tudo menos a
    // torre + o LiDAR, e a câmera aproxima para esse ponto.
    const isolaIn = smooth(prog(t, 7, 8, linear));
    const isolaOut = 1 - smooth(prog(t, 10, 11, linear));
    const isola = Math.min(isolaIn, isolaOut);
    for (const m of robo.opacos) {
      m.material.transparent = true;
      m.material.opacity = 1 - 0.85 * isola;
    }

    const raio = 0.40 - 0.18 * isola;
    const alvo = CENTRO.clone().lerp(FOCO_TORRE, isola);
    camera.position.set(alvo.x + Math.cos(ang) * raio, alvo.y + 0.22 - 0.10 * isola, alvo.z + Math.sin(ang) * raio);
    camera.lookAt(alvo);

    renderer.render(scene, camera);

    // HUD: os mesmos números que já posam a cena, não um segundo conjunto.
    const trecho = trechoAtual(t);
    const pctEsq = Math.round((trecho.esq / VMAX_DEMO) * 100);
    const pctDir = Math.round((trecho.dir / VMAX_DEMO) * 100);
    ui.esq.textContent = pctEsq + '%';
    ui.dir.textContent = pctDir + '%';
    ui.esqBar.style.width = Math.min(100, Math.abs(pctEsq)) + '%';
    ui.esqBar.classList.toggle('neg', pctEsq < 0);
    ui.dirBar.style.width = Math.min(100, Math.abs(pctDir)) + '%';
    ui.dirBar.classList.toggle('neg', pctDir < 0);
    ui.trecho.textContent = trecho.nome;
    ui.play.style.left = (t / DEFAULTS.duration) * 100 + '%';
    ui.itens.forEach((el, i) => el.classList.toggle('on', robo.montagens[i].isolavel && isola > 0.5));

    return {};
  }

  return {render, resize};
});
