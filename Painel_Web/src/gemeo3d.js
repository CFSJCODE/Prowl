// Visualização WebGL da peça GLB feita a partir das fotos e do desenho do Rocket Tank.
// O movimento vem somente da telemetria/estimativa do painel; não há odometria nem IMU.
const VS = `
attribute vec3 aPos, aNormal;
uniform vec3 uEye, uAlvo;
uniform float uFoco, uAspecto, uRumo, uGrid;
uniform vec2 uGradeOffset;
varying vec3 vNormal, vPos;
void main() {
  vec3 p = aPos;
  float c = cos(uRumo), s = sin(uRumo);
  if (uGrid < 0.5) p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  else p.xz += uGradeOffset;
  vec3 n = aNormal;
  if (uGrid < 0.5) n.xz = vec2(c * n.x - s * n.z, s * n.x + c * n.z);
  vec3 frente = normalize(uAlvo - uEye);
  vec3 direita = normalize(cross(frente, vec3(0.0, 1.0, 0.0)));
  vec3 cima = cross(direita, frente);
  vec3 v = p - uEye;
  float z = max(dot(v, frente), 0.001);
  float perto = 0.01, longe = 8.0;
  gl_Position = vec4(dot(v, direita) * uFoco / uAspecto,
                     dot(v, cima) * uFoco,
                     (longe + perto) / (longe - perto) * z - 2.0 * longe * perto / (longe - perto), z);
  vNormal = n;
  vPos = aPos;
}`;
const FS = `
precision mediump float;
uniform vec3 uCor;
uniform float uFator, uEsteira, uFase, uEmissor;
varying vec3 vNormal, vPos;
void main() {
  // uEmissor = 1: o que emite luz (dígito aceso) não escurece com o ângulo da iluminação
  float luz = max(uEmissor, 0.48 + 0.52 * max(dot(normalize(vNormal), normalize(vec3(0.3, 0.8, 0.5))), 0.0));
  vec3 cor = uCor * luz;
  if (uEsteira > 0.5) {
    float marca = step(fract((vPos.x + uFase) / 0.008), 0.20);
    cor *= 0.82 + marca * 0.24;
  }
  gl_FragColor = vec4(pow(max(cor * uFator, vec3(0.0)), vec3(0.4545)), 1.0);
}`;

const identidade = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function multiplica(a, b) {
  const r = new Array(16);
  for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) {
    r[c * 4 + l] = 0;
    for (let k = 0; k < 4; k++) r[c * 4 + l] += a[k * 4 + l] * b[c * 4 + k];
  }
  return r;
}
function matriz(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1];
  const [tx, ty, tz] = n.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const ponto = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
];
function normal(m, v) {
  const x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2];
  const y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2];
  const z = m[2] * v[0] + m[6] * v[1] + m[10] * v[2];
  const t = Math.hypot(x, y, z) || 1;
  return [x / t, y / t, z / t];
}
function nomeParte(nome, herdada) {
  if (/^Esteira (esquerda|direita)/i.test(nome)) return /esquerda/i.test(nome) ? 'esq' : 'dir';
  if (/^Chassi/i.test(nome)) return 'chassi';
  if (/^Bateria/i.test(nome)) return 'bateria';
  if (/^Placa ESP32/i.test(nome)) return 'eletronica';
  if (/^(Torre do LiDAR|Sensor LD14P|Motor \(visível)/i.test(nome)) return 'lidar';
  return herdada;
}

const deBase64 = (texto) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

// ---------------------------------------------------------------------------------------------
// Voltímetro ao vivo: o mostrador de 3 dígitos do modelo passa a mostrar a tensão da telemetria
// ---------------------------------------------------------------------------------------------
// Proporções de um dígito de 7 segmentos, em frações da altura dele (medidas na foto do aparelho).
// O ponto fica mais afastado do dígito do que no aparelho: com o mostrador pequeno, colado ao pé do 7 ele parecia um 2.
const DIGITO = {larg: 0.46, traco: 0.13, folga: 0.012, inclina: 0.14, ponto: 0.055, vaoPonto: 0.125, passoMin: 0.75, margem: 0.105};
// Cada segmento liga dois nós [coluna, linha] do dígito: a em cima, b e c à direita, d embaixo, e e f à esquerda, g no meio.
const SEGMENTOS = {a: [0, 2, 1, 2], b: [1, 2, 1, 1], c: [1, 1, 1, 0], d: [0, 0, 1, 0], e: [0, 1, 0, 0], f: [0, 2, 0, 1], g: [0, 1, 1, 1]};
const ACESOS = {0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g'};

/** O que o voltímetro de 3 dígitos mostra para uma tensão em mV: 7.87, 10.4; traços quando não há leitura. */
export function leituraVisor(mv) {
  if (!Number.isFinite(mv)) return '---';
  const v = Math.max(mv, 0) / 1000;
  return v < 9.995 ? v.toFixed(2) : v < 99.95 ? v.toFixed(1) : '---';
}

function caixa(vertices) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i += 6) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], vertices[i + a]); max[a] = Math.max(max[a], vertices[i + a]); }
  return {min, max};
}

// Onde fica o mostrador no modelo. A leitura fixa da foto (material "Digitos vermelhos") marca o
// lugar e o lado de fora; a janela ("Visor fume") que a contém dá o tamanho; o plano é o da peça
// mais saliente ali (a moldura), para a leitura ao vivo nunca ficar atrás de outra peça.
// Devolve null se o modelo não tiver a leitura dentro de uma janela de pé.
function achaVisor(pecas) {
  const leitura = pecas.find((p) => p.leitura);
  if (!leitura) return null;
  const c = caixa(leitura.vertices), meio = [0, 1, 2].map((a) => (c.min[a] + c.max[a]) / 2);
  const vidro = pecas.filter((p) => p.vidro).map((p) => ({...caixa(p.vertices), cor: p.cor}))
    .find((j) => [0, 1, 2].every((a) => meio[a] > j.min[a] - 0.002 && meio[a] < j.max[a] + 0.002));
  if (!vidro) return null;
  const n = vidro.max[0] - vidro.min[0] <= vidro.max[2] - vidro.min[2] ? 0 : 2, r = 2 - n;   // a face olha para X ou para Z
  const fora = Math.sign(meio[n] - (vidro.min[n] + vidro.max[n]) / 2);
  const altura = vidro.max[1] - vidro.min[1], borda = 0.35 * altura;
  if (!fora || altura < vidro.max[n] - vidro.min[n]) return null;   // janela deitada: não é um mostrador de pé
  const face = fora < 0 ? vidro.min[n] : vidro.max[n];
  let saliencia = (meio[n] - face) * fora;
  for (const p of pecas) for (let i = 0; i < p.vertices.length; i += 6) {
    const v = p.vertices.subarray(i, i + 3), d = (v[n] - face) * fora;
    if (d > saliencia && d < 0.01 && v[1] > vidro.min[1] - borda && v[1] < vidro.max[1] + borda && v[r] > vidro.min[r] - borda && v[r] < vidro.max[r] + borda) saliencia = d;
  }
  const sentido = n === 0 ? -fora : fora;   // de quem olha o mostrador de frente, a leitura cresce para a direita
  return {
    parte: leitura.parte, aceso: leitura.cor, vidro: vidro.cor, eixo: n, lado: r, fora, sentido,
    plano: face + fora * (saliencia + 0.0002),
    origem: [sentido > 0 ? vidro.min[r] : vidro.max[r], vidro.min[1]],   // canto inferior esquerdo da janela
    largura: vidro.max[r] - vidro.min[r], altura,
  };
}

// Ponto (x, y) da janela, em metros a partir do canto inferior esquerdo, levado ao modelo, com a normal.
function noVisor(visor, x, y) {
  const p = [0, 0, 0, 0, 0, 0];
  p[visor.eixo] = visor.plano; p[visor.lado] = visor.origem[0] + visor.sentido * x; p[1] = visor.origem[1] + y;
  p[3 + visor.eixo] = visor.fora;
  return p;
}

/** Retângulo da janela do mostrador (o fundo dos dígitos). */
export function janelaVisor(visor) {
  const {largura: w, altura: h} = visor;
  return new Float32Array([[0, 0], [w, 0], [w, h], [0, 0], [w, h], [0, h]].flatMap(([x, y]) => noVisor(visor, x, y)));
}

/** Triângulos dos segmentos acesos para um texto de até 3 dígitos, com ponto decimal ("7.87", "10.4", "---"). */
export function malhaVisor(visor, texto) {
  const {larg, traco, folga, inclina, ponto, vaoPonto, passoMin, margem} = DIGITO, t = traco / 2;
  const m = margem * visor.altura, util = visor.largura - 2 * m, passo = util / 3;
  const h = Math.min(visor.altura - 2 * m, passo / passoMin);       // altura do dígito
  // os três dígitos ficam centrados na janela: a inclinação leva o pé um pouco e o topo bastante para a direita
  const pe = inclina * (traco + folga) + larg + inclina * (1 - traco - folga);
  const x0 = (visor.largura - 2 * passo - pe * h) / 2, y0 = (visor.altura - h) / 2;
  const saida = [];
  let casa = -1;
  // (u, v) em frações da altura, a partir do canto inferior esquerdo do dígito; a inclinação empurra o topo para a direita
  const poe = (...pontos) => { for (const [u, v] of pontos) saida.push(...noVisor(visor, x0 + casa * passo + (u + v * inclina) * h, y0 + v * h)); };
  const leque = (p) => { for (let k = 1; k + 1 < p.length; k++) poe(p[0], p[k], p[k + 1]); };
  for (const letra of String(texto)) {
    if (letra === '.') {
      if (casa < 0) continue;
      const cx = larg + vaoPonto, cy = t;
      leque(Array.from({length: 8}, (_, k) => { const a = (k + 0.5) * Math.PI / 4; return [cx + ponto * Math.cos(a), cy + ponto * Math.sin(a)]; }));
      continue;
    }
    if (++casa > 2) break;
    for (const s of ACESOS[letra] || '') {
      const [c0, l0, c1, l1] = SEGMENTOS[s], no = (col, lin) => [col ? larg - t : t, lin === 0 ? t : lin === 1 ? 0.5 : 1 - t];
      const [px, py] = no(c0, l0), [qx, qy] = no(c1, l1), tam = Math.hypot(qx - px, qy - py);
      const dx = (qx - px) / tam, dy = (qy - py) / tam, a = folga, b = folga + t;
      // hexágono: duas pontas nos nós e quatro ombros, como os segmentos do aparelho
      leque([[px + dx * a, py + dy * a], [px + dx * b - dy * t, py + dy * b + dx * t], [qx - dx * b - dy * t, qy - dy * b + dx * t],
        [qx - dx * a, qy - dy * a], [qx - dx * b + dy * t, qy - dy * b - dx * t], [px + dx * b + dy * t, py + dy * b - dx * t]]);
    }
  }
  return new Float32Array(saida);
}

/** Bytes do GLB embutido na página, que vem compactado com gzip. */
export async function abrirModelo(base64) {
  const bytes = deBase64(base64);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  if (typeof DecompressionStream === 'undefined') throw new Error('Navegador sem suporte para descompactar o modelo 3D');
  const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** Lê o GLB (base64 ou bytes) do modelo 3D sem depender de biblioteca/CDN. */
export function lerModeloGLB(fonte) {
  const bytes = typeof fonte === 'string' ? deBase64(fonte) : fonte;
  const cab = new DataView(bytes.buffer);
  if (cab.getUint32(0, true) !== 0x46546c67 || cab.getUint32(4, true) !== 2) throw new Error('Modelo 3D inválido');
  const tamJson = cab.getUint32(12, true), binInicio = 20 + tamJson + 8;
  const doc = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + tamJson)));
  if (cab.getUint32(16, true) !== 0x4e4f534a || cab.getUint32(binInicio - 4, true) !== 0x004e4942)
    throw new Error('Modelo 3D sem geometria');
  const dados = new DataView(bytes.buffer, binInicio);
  const tipos = {5120: [1, 'getInt8'], 5121: [1, 'getUint8'], 5122: [2, 'getInt16'], 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32']};
  const tamanhos = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4};
  const cache = new Map();
  const acessa = (id) => {
    if (cache.has(id)) return cache.get(id);
    const a = doc.accessors[id], b = doc.bufferViews[a.bufferView];
    if (a.sparse || !tipos[a.componentType]) throw new Error('Formato de malha não suportado');
    const [tam, metodo] = tipos[a.componentType], n = tamanhos[a.type], r = new Float32Array(a.count * n);
    const passo = b.byteStride || n * tam, inicio = (b.byteOffset || 0) + (a.byteOffset || 0);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
      let valor = dados[metodo](inicio + i * passo + k * tam, true);
      if (a.normalized) {
        const divisor = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}[a.componentType];
        if (!divisor) throw new Error('Normalização de malha não suportada');
        valor = Math.max(-1, valor / divisor);
      }
      r[i * n + k] = valor;
    }
    cache.set(id, r);
    return r;
  };
  const conjuntos = new Map(), limites = {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]};
  function visita(id, pai, parte) {
    const no = doc.nodes[id], m = multiplica(pai, matriz(no)), grupo = nomeParte(no.name || '', parte);
    if (no.mesh != null) for (const prim of doc.meshes[no.mesh].primitives) {
      if (prim.mode != null && prim.mode !== 4) continue;
      const pos = acessa(prim.attributes.POSITION), nor = acessa(prim.attributes.NORMAL), ind = prim.indices == null ? null : acessa(prim.indices);
      const mat = doc.materials[prim.material || 0], cor = mat.pbrMetallicRoughness?.baseColorFactor || [0.5, 0.5, 0.5, 1];
      const chave = `${grupo}|${prim.material || 0}`;
      if (!conjuntos.has(chave)) conjuntos.set(chave, {parte: grupo, cor: cor.slice(0, 3), esteira: /Esteira_Borracha/i.test(mat.name || ''),
        leitura: /Digitos vermelhos/i.test(mat.name || ''), vidro: /Visor fume/i.test(mat.name || ''), vertices: []});
      const dest = conjuntos.get(chave).vertices;
      for (let i = 0, fim = ind ? ind.length : pos.length / 3; i < fim; i++) {
        const ix = ind ? ind[i] : i, v = ponto(m, pos.subarray(ix * 3, ix * 3 + 3)), n = normal(m, nor.subarray(ix * 3, ix * 3 + 3));
        dest.push(...v, ...n);
        for (let a = 0; a < 3; a++) { limites.min[a] = Math.min(limites.min[a], v[a]); limites.max[a] = Math.max(limites.max[a], v[a]); }
      }
    }
    for (const filho of no.children || []) visita(filho, m, grupo);
  }
  for (const id of doc.scenes[doc.scene || 0].nodes) visita(id, identidade(), 'chassi');
  const pecas = [...conjuntos.values()].map((p) => ({...p, vertices: new Float32Array(p.vertices)}));
  return {pecas, limites, triangulos: pecas.reduce((n, p) => n + p.vertices.length / 18, 0), visor: achaVisor(pecas)};
}

function criaGrade() {
  const a = [], n = [0, 1, 0];
  for (let i = -8; i <= 8; i++) {
    const x = i * 0.05;
    a.push(x, -0.002, -0.4, ...n, x, -0.002, 0.4, ...n);
    a.push(-0.4, -0.002, x, ...n, 0.4, -0.002, x, ...n);
  }
  return new Float32Array(a);
}
function criaSeta() {
  const n = [0, 1, 0], a = [];
  for (const [x, z] of [[0.1, -0.015], [0.145, 0], [0.1, 0.015]]) a.push(x, 0.002, z, ...n);
  return new Float32Array(a);
}

/** Devolve null quando WebGL não existe; a aplicação mostra o mapa 2D nesse caso. */
export async function criarGemeo(canvas) {
  const gl = canvas.getContext('webgl', {antialias: true, alpha: false, powerPreference: 'low-power'});
  if (!gl) return null;
  const fonte = document.getElementById('modeloDados')?.textContent.trim();
  if (!fonte) throw new Error('Modelo 3D ausente');
  const {pecas: todas, limites, visor} = lerModeloGLB(await abrirModelo(fonte));
  const pecas = visor ? todas.filter((p) => !p.leitura) : todas;   // o mostrador ao vivo toma o lugar da leitura fixa da foto
  const shader = (tipo, src) => {
    const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const at = {pos: gl.getAttribLocation(prog, 'aPos'), nor: gl.getAttribLocation(prog, 'aNormal')};
  const un = Object.fromEntries(['Eye', 'Alvo', 'Foco', 'Aspecto', 'Rumo', 'Grid', 'GradeOffset', 'Cor', 'Fator', 'Esteira', 'Fase', 'Emissor'].map((n) => [n, gl.getUniformLocation(prog, 'u' + n)]));
  const prepara = (p) => { p.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, p.buf); gl.bufferData(gl.ARRAY_BUFFER, p.vertices, gl.STATIC_DRAW); p.n = p.vertices.length / 6; delete p.vertices; return p; };
  pecas.forEach(prepara);
  const grade = prepara({vertices: criaGrade(), cor: [0.025, 0.052, 0.082], parte: 'grade'});
  const seta = prepara({vertices: criaSeta(), cor: [0.12, 0.38, 0.9], parte: 'seta'});
  // Voltímetro ao vivo: a janela e os dígitos acesos; a malha dos dígitos só muda quando a leitura muda.
  const janela = visor && prepara({vertices: janelaVisor(visor), cor: visor.vidro, parte: visor.parte});
  const digitos = visor && {buf: gl.createBuffer(), n: 0, cor: visor.aceso, parte: visor.parte, emissor: true, texto: null};
  let vista = 'perspectiva', parte = 'todos', az = 0.75, el = 0.55, zoom = 0.49;
  let estado = {pose: {x: 0, y: 0, rumo: 0}, esteiras: {esq: 0, dir: 0}, frente: null, semRobo: true, vbat: null};
  let sujo = true, antes = 0, arraste = null;
  gl.enable(gl.DEPTH_TEST);
  const ajusta = (p) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
    gl.enableVertexAttribArray(at.pos); gl.enableVertexAttribArray(at.nor);
    gl.vertexAttribPointer(at.pos, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(at.nor, 3, gl.FLOAT, false, 24, 12);
  };
  const desenha = (p, modo, cor, fator, fase = 0) => {
    ajusta(p);
    gl.uniform3fv(un.Cor, cor || p.cor); gl.uniform1f(un.Fator, fator);
    gl.uniform1f(un.Esteira, p.esteira ? 1 : 0); gl.uniform1f(un.Fase, fase);
    gl.uniform1f(un.Emissor, p.emissor ? 1 : 0);
    gl.drawArrays(modo, 0, p.n);
  };
  // Montagem em destaque: as outras ficam esmaecidas.
  const destaque = (p) => parte === 'todos' || p.parte === parte || parte === 'esteiras' && (p.parte === 'esq' || p.parte === 'dir') ? 1 : 0.24;
  function quadro() {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.5), w = Math.min(1200, Math.round(r.width * dpr)), h = Math.min(900, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0.027, 0.039, 0.063, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const alvo = [0, Math.max(0.055, (limites.min[1] + limites.max[1]) * 0.5), 0];
    const olho = [alvo[0] + Math.cos(az) * Math.cos(el) * zoom, alvo[1] + Math.sin(el) * zoom, alvo[2] + Math.sin(az) * Math.cos(el) * zoom];
    gl.uniform3fv(un.Eye, olho); gl.uniform3fv(un.Alvo, alvo);
    gl.uniform1f(un.Foco, 1 / Math.tan((42 * Math.PI / 180) / 2)); gl.uniform1f(un.Aspecto, w / h);
    const giro = estado.pose.rumo + (estado.frente === 'B' ? Math.PI : 0);
    gl.uniform1f(un.Rumo, giro);
    gl.uniform2f(un.GradeOffset, -(estado.pose.x % 50) / 1000, -(estado.pose.y % 50) / 1000);
    gl.uniform1f(un.Grid, 1); desenha(grade, gl.LINES, null, 1);
    gl.uniform1f(un.Grid, 0);
    for (const p of pecas) {
      const fase = p.parte === 'esq' ? estado.esteiras.esq / 1000 : estado.esteiras.dir / 1000;
      desenha(p, gl.TRIANGLES, null, destaque(p), fase);
    }
    // o mostrador só existe de frente: por trás do plano dele não se desenha nada (a câmera é levada ao modelo)
    const olhoNoModelo = [Math.cos(giro) * olho[0] + Math.sin(giro) * olho[2], olho[1], Math.cos(giro) * olho[2] - Math.sin(giro) * olho[0]];
    if (visor && (olhoNoModelo[visor.eixo] - visor.plano) * visor.fora > 0) {
      const texto = leituraVisor(estado.vbat);
      if (texto !== digitos.texto) {
        const malha = malhaVisor(visor, texto);
        gl.bindBuffer(gl.ARRAY_BUFFER, digitos.buf); gl.bufferData(gl.ARRAY_BUFFER, malha, gl.DYNAMIC_DRAW);
        digitos.n = malha.length / 6; digitos.texto = texto;
      }
      // rente à moldura: o deslocamento de profundidade evita que as faces briguem pelo mesmo pixel
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1, -1); desenha(janela, gl.TRIANGLES, null, destaque(janela));
      // sem resposta do robô a última leitura fica, mais fraca, como os cartões de dados (0,6 mantém 3:1 sobre a janela)
      gl.polygonOffset(-2, -2); desenha(digitos, gl.TRIANGLES, null, destaque(digitos) * (estado.semRobo && texto !== '---' ? 0.6 : 1));
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    if (estado.frente) {
      gl.uniform1f(un.Rumo, estado.pose.rumo);  // a seta aponta o avanço, qualquer que seja a ponta da frente
      desenha(seta, gl.TRIANGLES, null, 1);
    }
  }
  function ciclo(t) {
    requestAnimationFrame(ciclo);
    if (!sujo || document.hidden || t - antes < 32) return;
    antes = t; sujo = false; quadro();
  }
  requestAnimationFrame(ciclo);
  canvas.addEventListener('pointerdown', (ev) => { arraste = {x: ev.clientX, y: ev.clientY, az, el}; canvas.setPointerCapture(ev.pointerId); });
  canvas.addEventListener('pointermove', (ev) => {
    if (!arraste) return;
    az = arraste.az + (ev.clientX - arraste.x) * 0.008;
    el = Math.max(0.15, Math.min(1.43, arraste.el + (ev.clientY - arraste.y) * 0.008)); sujo = true;
  });
  canvas.addEventListener('pointerup', () => { arraste = null; });
  canvas.addEventListener('pointercancel', () => { arraste = null; });
  canvas.addEventListener('wheel', (ev) => { ev.preventDefault(); zoom = Math.max(0.22, Math.min(0.7, zoom * Math.exp(ev.deltaY * 0.001))); sujo = true; }, {passive: false});
  canvas.addEventListener('webglcontextrestored', () => { sujo = true; });
  return {
    atualizar(dados) { estado = dados; sujo = true; },
    vista(nome) {
      vista = nome;
      [az, el, zoom] = vista === 'topo' ? [0.8, 1.43, 0.48] : vista === 'lado' ? [Math.PI / 2, 0.32, 0.46] : [0.75, 0.55, 0.49];
      sujo = true;
    },
    parte(nome) { parte = nome; sujo = true; },
    redesenhar() { sujo = true; },
  };
}
