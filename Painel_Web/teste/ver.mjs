#!/usr/bin/env node
// Abre o painel no Chromium e salva capturas. Uso: node teste/ver.mjs <url> <prefixo> [LARGxALT ...] [--espera ms] [--aba nome]
import path from 'node:path';
import {createRequire} from 'node:module';
const DEPS = process.env.ESBUILD_DEPS || path.join(process.env.USERPROFILE || process.env.HOME, '.claude/skills/teardown/node_modules');
const {chromium} = createRequire(path.join(DEPS, 'x.js'))('playwright');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const espera = Number(opt('--espera', 2500)), aba = opt('--aba', ''), cheia = opt('--cheia', '1') === '1';
const [url, prefixo, ...tamanhos] = args;
const nav = await chromium.launch();
for (const tam of tamanhos.length ? tamanhos : ['1366x768']) {
  const [w, h] = tam.split('x').map(Number);
  const ctx = await nav.newContext({viewport: {width: w, height: h}, deviceScaleFactor: 1});
  const pg = await ctx.newPage();
  const erros = [];
  pg.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  pg.on('pageerror', (e) => erros.push('ERRO: ' + e.message));
  await pg.goto(url);
  if (aba) await pg.click(`#aba-${aba}`);
  await pg.waitForTimeout(espera);
  await pg.screenshot({path: `${prefixo}-${tam}.png`, fullPage: cheia});
  console.log(tam, erros.length ? erros : 'sem erros no console');
  await ctx.close();
}
await nav.close();
