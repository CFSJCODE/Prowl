#!/usr/bin/env node
// Auditoria automática de acessibilidade (axe-core, regras WCAG 2.x A e AA) nas quatro abas do painel,
// nos temas claro e escuro, em tela larga e de celular, mais contraste e ordem de foco pelo teclado.
//   AXE=caminho/para/axe.min.js node teste/acessibilidade.mjs        (servidor de teste já no ar em :8137)
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const DEPS = process.env.ESBUILD_DEPS || path.join(process.env.USERPROFILE || process.env.HOME, '.claude/skills/teardown/node_modules');
const {chromium} = createRequire(path.join(DEPS, 'x.js'))('playwright');
const axe = fs.readFileSync(process.env.AXE, 'utf8');
const base = process.env.BASE || 'http://127.0.0.1:8137';

const nav = await chromium.launch();
let total = 0;
const paletas = [];
for (const [largura, altura] of [[1366, 768], [390, 844]]) {
  for (const tema of ['escuro', 'claro']) {
  const pg = await (await nav.newContext({viewport: {width: largura, height: altura}})).newPage();
  await pg.goto(base + '/');
  await pg.evaluate((t) => { document.documentElement.dataset.tema = t; }, tema);
  await pg.waitForTimeout(800);
  if (largura === 1366) paletas.push(await pg.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    const nomes = ['fundo', 'cartao', 'cartao-alto', 'cartao2', 'texto', 'suave', 'acento', 'primario', 'perigo', 'ok', 'at', 'cr', 'nd', 'ok-t', 'at-t', 'cr-t', 'nd-t', 'ok-f', 'at-f', 'cr-f', 'nd-f'];
    return {tema: document.documentElement.dataset.tema, ...Object.fromEntries(nomes.map((n) => [n, css.getPropertyValue('--' + n).trim()]))};
  }));
  for (const aba of ['operacao', 'telemetria', 'ajustes', 'sistema']) {
    await pg.click(`#aba-${aba}`);
    await pg.waitForTimeout(400);
    await pg.addScriptTag({content: axe});
    const r = await pg.evaluate(() => axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}}));
    console.log(`${largura}px ${tema} ${aba}: ${r.violations.length} violações, ${r.passes.length} regras aprovadas, ${r.incomplete.length} a conferir à mão`);
    for (const v of r.violations) { total++; console.log(`   [${v.impact}] ${v.id}: ${v.help}\n      ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`); }
    for (const v of r.incomplete) console.log(`   (conferir) ${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  }
  if (largura === 1366 && tema === 'escuro') {
    // ordem de foco: as primeiras paradas do Tab a partir do topo
    await pg.goto(base + '/');
    const ordem = [];
    for (let i = 0; i < 16; i++) {
      await pg.keyboard.press('Tab');
      ordem.push(await pg.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); const cs = getComputedStyle(a); return `${a.id || a.getAttribute('aria-label') || a.textContent.trim().slice(0, 18)}${cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 ? '' : ' [SEM FOCO VISÍVEL]'}${r.width < 24 || r.height < 24 ? ` [ALVO ${Math.round(r.width)}x${Math.round(r.height)}]` : ''}`; }));
    }
    console.log('ordem do Tab:', ordem.join(' > '));
    // alvos de toque menores que 24 px (WCAG 2.5.8)
    const pequenos = await pg.evaluate(() => [...document.querySelectorAll('button, input, select, a')].filter((e) => e.offsetParent && (e.getBoundingClientRect().width < 24 || e.getBoundingClientRect().height < 24)).map((e) => e.id || e.textContent.trim().slice(0, 20)));
    console.log('alvos menores que 24 px:', pequenos.length ? pequenos : 'nenhum');
  }
  await pg.context().close();
  }
}
await nav.close();

// contraste (WCAG 1.4.3): texto de cada estado sobre os fundos em que aparece
const lum = (value) => {
  const hex = value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value;
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error(`cor inválida no teste de contraste: ${value}`);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const razao = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mistura = (frente, fundo, alfa) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(frente.slice(i, i + 2), 16) * alfa + parseInt(fundo.slice(i, i + 2), 16) * (1 - alfa)).toString(16).padStart(2, '0')).join('');
const tingido = (rgba, fundo) => {
  const [r, g, b, a] = rgba.match(/[\d.]+/g).map(Number);
  return mistura('#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join(''), fundo, a);
};
let ruins = 0;
for (const p of paletas) {
  const pares = [
    ['texto sobre cartão', p.texto, p.cartao], ['texto sobre cartão alto', p.texto, p['cartao-alto']],
    ['texto suave sobre cartão', p.suave, p.cartao], ['texto suave sobre cartão interno', p.suave, p.cartao2],
    ['título de cartão', p.acento, p['cartao-alto']],
    ['verde sobre cartão interno', p['ok-t'], p.cartao2], ['amarelo sobre cartão interno', p['at-t'], p.cartao2],
    ['vermelho sobre cartão interno', p['cr-t'], p.cartao2], ['sem dado sobre cartão interno', p['nd-t'], p.cartao2],
    ['verde na pílula', p['ok-t'], tingido(p['ok-f'], p.fundo)],
    ['amarelo na pílula', p['at-t'], tingido(p['at-f'], p.fundo)],
    ['vermelho na pílula e aviso', p['cr-t'], tingido(p['cr-f'], p.fundo)],
    ['PARAR: branco sobre vermelho', '#ffffff', p.perigo], ['botão primário: branco sobre azul', '#ffffff', p.primario],
  ];
  for (const [nome, a, b] of pares) { const r = razao(a, b); if (r < 4.5) ruins++; console.log(`${r < 4.5 ? 'BAIXO' : '  ok '} ${r.toFixed(2)}:1  ${p.tema}: ${nome}`); }
  // Componentes gráficos (WCAG 1.4.11, mínimo 3:1): marca de estado sobre cartão interno.
  for (const [nome, a] of [['verde', p.ok], ['amarelo', p.at], ['vermelho', p.cr], ['cinza', p.nd]]) {
    const r = razao(a, p.cartao2); if (r < 3) ruins++;
    console.log(`${r < 3 ? 'BAIXO' : '  ok '} ${r.toFixed(2)}:1  ${p.tema}: preenchimento ${nome} (mínimo 3:1)`);
  }
}
console.log(`\n${total} violações do axe, ${ruins} contrastes abaixo do mínimo`);
process.exit(total || ruins ? 1 : 0);
