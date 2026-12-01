#!/usr/bin/env node
// Teste de ponta a ponta do painel no Chromium, contra o servidor de teste (robô de mentira).
// Confere o que importa para a segurança (parar, armar, perda de ligação) e as cores dos dados.
//   node teste/e2e.mjs [--capturas]      (precisa do Playwright; ver ESBUILD_DEPS em build.mjs)
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DEPS = process.env.ESBUILD_DEPS || path.join(process.env.USERPROFILE || process.env.HOME, '.claude/skills/teardown/node_modules');
const {chromium} = createRequire(path.join(DEPS, 'x.js'))('playwright');
const CAPTURAS = process.argv.includes('--capturas');
const SAIDA = path.join(AQUI, '../saida');

const servidores = [];
function sobe(porta, ...extra) {
  const p = spawn(process.execPath, [path.join(AQUI, 'api-de-teste.mjs'), '--porta', String(porta), ...extra], {stdio: 'ignore'});
  servidores.push(p);
  return `http://127.0.0.1:${porta}`;
}
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const pega = async (base, rota) => (await fetch(base + rota)).json();
const forcar = (base, obj) => fetch(base + '/teste/forcar', {method: 'POST', body: new URLSearchParams({j: JSON.stringify(obj)})});
const reiniciar = (base) => fetch(base + '/teste/reiniciar', {method: 'POST'});
async function ate(descricao, fn, prazoMs = 3000) {
  const fim = Date.now() + prazoMs;
  let ultimo;
  while (Date.now() < fim) { try { ultimo = await fn(); if (ultimo) return ultimo; } catch (e) { ultimo = e.message; } await dorme(60); }
  throw new Error(`não aconteceu em ${prazoMs} ms: ${descricao} (último: ${JSON.stringify(ultimo)})`);
}

let passou = 0;
const falhas = [];
const SO = process.argv.includes('--so') ? process.argv[process.argv.indexOf('--so') + 1] : '';
async function caso(nome, fn) {
  if (SO && !nome.includes(SO)) return;
  try { await fn(); passou++; console.log(`  ok  ${nome}`); } catch (e) { falhas.push(nome); console.log(`FALHA ${nome}\n      ${e.message}`); }
}
const igual = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };

const base = sobe(8138), baseVelho = sobe(8139, '--sem-estado');
await dorme(900);
const nav = await chromium.launch();
const ctx = await nav.newContext({viewport: {width: 1366, height: 900}});
const pg = await ctx.newPage();
const erros = [];
pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) erros.push(m.text()); });
pg.on('pageerror', (e) => erros.push('ERRO: ' + e.message));
pg.on('dialog', (d) => d.accept());
const txt = (sel) => pg.locator(sel).innerText();
const nivel = (sel) => pg.locator(sel).getAttribute('data-n');
const dado = (nome) => pg.locator('.dado', {has: pg.locator('.dado-nome', {hasText: new RegExp(`^${nome}`)})});
const foto = async (nome) => { if (CAPTURAS) await pg.screenshot({path: path.join(SAIDA, `e2e-${nome}.png`), fullPage: true}); };
const abre = async (b = base) => { await reiniciar(b); await pg.goto(b + '/'); await ate('primeiro estado', async () => /PARADO/.test(await txt('#pEstado'))); };

try {
  console.log('Comando e segurança');
  await abre();
  await caso('carrega parado, em manual, sem erro no console', async () => {
    igual(await txt('#pEstado'), 'PARADO · Manual', 'pílula de estado');
    igual((await pega(base, '/teste/robo')).parado, true, 'robô');
  });
  await caso('Armar arma e o botão passa a servir para parar', async () => {
    await pg.click('#armar');
    await ate('armado', async () => !(await pega(base, '/teste/robo')).parado);
    await ate('pílula ARMADO', async () => (await txt('#pEstado')) === 'ARMADO · Manual');
    igual(await txt('#armar'), 'Armado: tocar para parar', 'texto do botão');
    igual(await nivel('#pEstado'), 'ok', 'cor da pílula');
  });
  await caso('segurar ▲ anda para a frente e soltar para', async () => {
    const b = await pg.locator('.dir [data-v="1"][data-w="0"]').boundingBox();
    await pg.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await pg.mouse.down();
    await ate('motores a 60 %', async () => { const e = await pega(base, '/api/estado'); return e.esq >= 55 && e.dir >= 55; });
    await ate('velocidade estimada acima de zero', async () => parseFloat((await dado('Velocidade').locator('.dado-valor b').innerText()).replace(',', '.')) > 0.1);
    igual(await nivel('.motor >> nth=0'), 'ok', 'barra do motor esquerdo verde');
    await foto('andando');
    await pg.mouse.up();
    await ate('motores a zero', async () => { const e = await pega(base, '/api/estado'); return e.esq === 0 && e.dir === 0; }, 1500);
    if ((await pega(base, '/teste/robo')).pose.x < 20) throw new Error('o robô de mentira não saiu do lugar');
  });
  await caso('teclas W A S D dirigem; soltar a tecla para', async () => {
    await pg.keyboard.down('a');
    await ate('gira para a esquerda', async () => { const e = await pega(base, '/api/estado'); return e.esq < -30 && e.dir > 30; });
    await pg.keyboard.up('a');
    await ate('parou de girar', async () => { const e = await pega(base, '/api/estado'); return e.esq === 0 && e.dir === 0; }, 1500);
  });
  await caso('W+A e S+D fazem curva: a esteira do lado da tecla anda à metade', async () => {
    const lado = async (descricao, teclas, cond) => {
      for (const t of teclas) await pg.keyboard.down(t);
      await ate(descricao, async () => { const e = await pega(base, '/api/estado'); return cond(e); });
      for (const t of teclas) await pg.keyboard.up(t);
      await ate('parou', async () => { const e = await pega(base, '/api/estado'); return e.esq === 0 && e.dir === 0; }, 1500);
    };
    const meio = (a, b) => Math.abs(b) > 30 && Math.abs(a / b - 0.5) < 0.04;
    await lado('frente e esquerda', ['w', 'a'], (e) => e.esq > 0 && e.dir > 0 && meio(e.esq, e.dir));
    await lado('frente e direita', ['w', 'd'], (e) => e.esq > 0 && e.dir > 0 && meio(e.dir, e.esq));
    await lado('ré e esquerda', ['s', 'a'], (e) => e.esq < 0 && e.dir < 0 && meio(e.esq, e.dir));
    await lado('ré e direita', ['s', 'd'], (e) => e.esq < 0 && e.dir < 0 && meio(e.dir, e.esq));
  });
  await caso('espaço para, mesmo com o foco no botão Armar, e não rearma', async () => {
    await pg.focus('#armar');
    igual((await pega(base, '/teste/robo')).parado, false, 'ainda armado antes do espaço');
    await pg.keyboard.press('Space');
    await ate('parado', async () => (await pega(base, '/teste/robo')).parado);
    await dorme(1200);
    igual((await pega(base, '/teste/robo')).parado, true, 'continua parado 1,2 s depois');
    await pg.keyboard.press('Space');            // parado, foco em Armar: espaço não pode armar
    await dorme(900);
    igual((await pega(base, '/teste/robo')).parado, true, 'espaço com o robô parado não arma');
    igual((await pega(base, '/teste/robo')).pedidos.armar, 1, 'só um pedido de armar foi enviado no teste todo');
  });
  await caso('trocar de modo desarma e explica o modo', async () => {
    await pg.click('#armar');
    await ate('armado', async () => !(await pega(base, '/teste/robo')).parado);
    await pg.click('[data-m=assistido]');
    await ate('assistido e parado', async () => { const r = await pega(base, '/teste/robo'); return r.modo === 'assistido' && r.parado; });
    await ate('pílula', async () => (await txt('#pEstado')) === 'PARADO · Assistido');
    if (!/LiDAR freia/.test(await txt('#notaModo'))) throw new Error('nota do modo assistido');
    await pg.click('[data-m=manual]');
    await ate('manual', async () => (await pega(base, '/teste/robo')).modo === 'manual');
  });
  await caso('no autônomo a potência vira teto e o robô anda sozinho', async () => {
    await pg.click('[data-m=autonomo]');
    await ate('autônomo', async () => (await pega(base, '/teste/robo')).modo === 'autonomo');
    await ate('rótulo da potência vira teto', async () => (await txt('#rotPot')) === 'Teto de velocidade');
    await pg.click('#armar');
    await ate('anda sem botão apertado', async () => { const e = await pega(base, '/api/estado'); return !e.parado && (e.esq > 10 || e.dir > 10); }, 4000);
    await pg.click('#parar');
    await ate('parado', async () => (await pega(base, '/teste/robo')).parado);
    await pg.click('[data-m=manual]');
    await ate('manual', async () => (await pega(base, '/teste/robo')).modo === 'manual');
  });
  await caso('todo POST leva o cabeçalho X-UGV-AMR', async () => igual((await pega(base, '/teste/robo')).pedidos.semCabecalho, 0, 'pedidos sem cabeçalho'));
  await caso('modo sport: liga com confirmação, mostra o teto e desliga', async () => {
    await pg.click('#sport');
    await ate('ligado na placa', async () => (await pega(base, '/teste/robo')).aj.modo_sport === 1);
    await ate('botão', async () => /ligado \(até 8,4 V\)/.test(await txt('#sport')));
    await pg.click('#sport');
    await ate('desligado na placa', async () => (await pega(base, '/teste/robo')).aj.modo_sport === 0);
  });

  console.log('Cores dos dados');
  await abre();
  await caso('estado normal: bateria, LiDAR, temperatura, umidade e pressão em verde', async () => {
    for (const nome of ['Bateria', 'Livre à frente', 'Rotação', 'Temperatura', 'Umidade', 'Pressão', 'Sinal do Wi-Fi', 'Memória livre'])
      await ate(`${nome} verde`, async () => (await dado(nome).getAttribute('data-n')) === 'ok');
    igual(await dado('Temperatura').locator('.selo').innerText(), 'Normal', 'palavra do selo');
    await foto('normal');
  });
  await caso('BME688: temperatura alta fica amarela e muito alta fica vermelha', async () => {
    await forcar(base, {bme: {t: 28.2}});
    await ate('amarela', async () => (await dado('Temperatura').getAttribute('data-n')) === 'at');
    igual(await dado('Temperatura').locator('.selo').innerText(), 'Atenção', 'palavra');
    if (!/26 °C ou mais/.test(await dado('Temperatura').locator('.dado-msg').innerText())) throw new Error('motivo');
    igual(await nivel('#sAmbiente'), 'at', 'selo do grupo Ambiente');
    await forcar(base, {bme: {t: 34}});
    await ate('vermelha', async () => (await dado('Temperatura').getAttribute('data-n')) === 'cr');
    igual(await dado('Temperatura').locator('.selo').innerText(), 'Crítico', 'palavra');
  });
  await caso('BME688: umidade e pressão mudam de cor', async () => {
    await forcar(base, {bme: {u: 65, p: 1090}});
    await ate('umidade amarela', async () => (await dado('Umidade').getAttribute('data-n')) === 'at');
    await ate('pressão amarela', async () => (await dado('Pressão').getAttribute('data-n')) === 'at');
    await forcar(base, {bme: {u: 92, p: 250}});
    await ate('umidade vermelha', async () => (await dado('Umidade').getAttribute('data-n')) === 'cr');
    await ate('pressão vermelha', async () => (await dado('Pressão').getAttribute('data-n')) === 'cr');
    await foto('bme-critico');
  });
  await caso('BME688 sem leitura: grupo em atenção e medidas sem dado', async () => {
    await forcar(base, {bme: null});
    await ate('sem dado', async () => (await dado('Temperatura').getAttribute('data-n')) === 'nd');
    igual(await dado('Temperatura').locator('.dado-valor b').innerText(), '—', 'valor');
    igual(await nivel('#sAmbiente'), 'at', 'grupo');
    if (!/SDA/.test(await txt('#notaAmbiente'))) throw new Error('nota de diagnóstico');
    await forcar(base, {bme: 'apaga'});
  });
  await caso('bateria: 6,5 V amarela, 5,9 V vermelha com aviso de bloqueio', async () => {
    await forcar(base, {vbat: 6500});
    await ate('amarela', async () => (await dado('Bateria').getAttribute('data-n')) === 'at');
    igual(await nivel('#pBateria'), 'at', 'pílula');
    await forcar(base, {vbat: 5900});
    await ate('vermelha', async () => (await dado('Bateria').getAttribute('data-n')) === 'cr');
    await ate('faixa de aviso', async () => /se continuar|motores bloqueados/.test(await txt('#aviso')));
    igual(await nivel('#aviso'), 'cr', 'cor do aviso');
    igual(await txt('#pEstado'), 'BLOQUEADO · Manual', 'pílula de estado');
    await foto('bateria-baixa');
    await forcar(base, {vbat: 'apaga'});
  });
  await caso('LiDAR parado: vermelho, distâncias sem dado e aviso', async () => {
    await forcar(base, {lidarParado: true});
    await ate('rotação sem dado', async () => (await dado('Rotação').getAttribute('data-n')) === 'nd');
    igual(await dado('Livre à frente').getAttribute('data-n'), 'nd', 'livre à frente');
    igual(await nivel('#sLidar'), 'cr', 'selo do grupo');
    await ate('aviso', async () => /LiDAR sem dados/.test(await txt('#aviso')));
    await foto('sem-lidar');
    await forcar(base, {lidarParado: 'apaga'});
  });
  await caso('rede e sistema: sinal fraco, memória baixa e reinício por queda de tensão', async () => {
    await forcar(base, {rssi: -78, heap: 60000, reset: 'queda de tensao'});
    await ate('sinal amarelo', async () => (await dado('Sinal').getAttribute('data-n')) === 'at');
    await ate('memória amarela', async () => (await dado('Memória').getAttribute('data-n')) === 'at');
    if (!/alimentação caiu/.test(await txt('#linhasSistema'))) throw new Error('motivo do reinício');
    await forcar(base, {rssi: -90, heap: 30000});
    await ate('sinal vermelho', async () => (await dado('Sinal').getAttribute('data-n')) === 'cr');
    await ate('memória vermelha', async () => (await dado('Memória').getAttribute('data-n')) === 'cr');
    await foto('rede-critica');
    await forcar(base, {rssi: 'apaga', heap: 'apaga', reset: 'apaga'});
  });
  await caso('robô fora do ar: aviso vermelho e volta sozinho', async () => {
    await forcar(base, {fora: true});
    await ate('sem resposta', async () => (await txt('#pEstado')) === 'SEM RESPOSTA', 5000);
    if (!/para sozinho/.test(await txt('#aviso'))) throw new Error('texto do aviso');
    igual(await dado('Tempo de resposta').getAttribute('data-n'), 'cr', 'tempo de resposta');
    await foto('sem-resposta');
    await forcar(base, {fora: 'apaga'});
    await ate('voltou', async () => /PARADO/.test(await txt('#pEstado')), 5000);
  });

  console.log('Telemetria, ajustes e sistema');
  await caso('abas: clique e setas; gráficos e registro de eventos', async () => {
    await pg.click('#aba-telemetria');
    igual(await pg.locator('#telemetria').isVisible(), true, 'telemetria visível');
    igual(await pg.locator('#graficos canvas').count(), 11, 'gráficos');
    if ((await pg.locator('#registro li').count()) < 5) throw new Error('registro de eventos vazio');
    await pg.keyboard.press('ArrowRight');
    igual(await pg.locator('#ajustes').isVisible(), true, 'seta foi para Ajustes');
    igual(await pg.evaluate(() => document.activeElement.id), 'aba-ajustes', 'foco acompanha');
    await foto('telemetria');
  });
  await caso('ajustes: valor inválido bloqueia; válido salva na placa e muda as faixas', async () => {
    await pg.click('#aba-ajustes');
    await pg.fill('#aj-parar_mm', '5');
    igual(await pg.locator('#salvar').isDisabled(), true, 'salvar bloqueado');
    if (!/Fora da faixa/.test(await txt('#aj-parar_mm-ajuda'))) throw new Error('mensagem de erro');
    await pg.fill('#aj-parar_mm', '100');  // menor que frear_mm (150)
    igual(await txt('#estadoAjustes'), '1 alteração por salvar.', 'contador');
    await pg.click('#salvar');
    await ate('gravou', async () => (await pega(base, '/teste/robo')).aj.parar_mm === 100);
    await ate('tela limpa', async () => (await txt('#estadoAjustes')) === 'Tudo salvo.');
    await pg.click('#aba-sistema');
    if (!/abaixo de 100/.test(await txt('#tabelaCores'))) throw new Error('a legenda não acompanhou o ajuste');
  });
  await caso('papel de observador: para de mandar comandos, lê o estado e ainda consegue parar', async () => {
    await pg.selectOption('#modoPainel', 'observador');
    await dorme(400);
    const a = (await pega(base, '/teste/robo')).pedidos;
    await dorme(1200);
    const b = (await pega(base, '/teste/robo')).pedidos;
    igual(b.comando, a.comando, 'nenhum comando novo');
    if (b.estado - a.estado < 3) throw new Error('não está lendo /api/estado');
    await pg.click('#aba-operacao');
    igual(await pg.locator('#armar').isDisabled(), true, 'Armar desligado');
    igual(await pg.locator('#parar').isDisabled(), false, 'PARAR continua ligado');
    await ate('pílula', async () => /Observador/.test(await txt('#pLigacao')));
    await pg.click('#parar');
    await ate('pedido de parada chegou', async () => (await pega(base, '/teste/robo')).pedidos.parar > b.parar);
    await pg.click('#aba-sistema');
    await pg.selectOption('#modoPainel', 'comando');
  });
  await caso('firmware sem /api/estado: observador fica indisponível e o painel segue no comando', async () => {
    await reiniciar(baseVelho);
    await pg.goto(baseVelho + '/');
    await pg.evaluate(() => localStorage.setItem('ugv_amr_painel', JSON.stringify({papel: 'observador'})));
    await pg.reload();
    await ate('estado chegou pelo comando', async () => /PARADO/.test(await txt('#pEstado')), 5000);
    igual(await pg.locator('#modoPainel').inputValue(), 'comando', 'voltou para comando');
    igual(await pg.locator('#modoPainel option[value=observador]').isDisabled(), true, 'observador desligado');
    await pg.evaluate(() => localStorage.removeItem('ugv_amr_painel'));
  });

  console.log('Tela pequena e prévia');
  await caso('celular (390 px): PARAR ocupa a largura e continua visível ao rolar', async () => {
    await pg.setViewportSize({width: 390, height: 844});
    await abre();
    const b = await pg.locator('#parar').boundingBox();
    if (b.width < 340) throw new Error(`PARAR estreito: ${b.width}`);
    await pg.evaluate(() => scrollTo(0, 2000));
    await dorme(200);
    const c = await pg.locator('#parar').boundingBox();
    if (c.y < 0 || c.y > 200) throw new Error(`PARAR saiu da tela ao rolar: y=${c.y}`);
    igual(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'sem rolagem horizontal');
    await foto('celular');
    await pg.setViewportSize({width: 1366, height: 900});
  });
  await caso('320 px (zoom de 400 % numa tela de 1280): tudo cabe sem rolagem horizontal, nas quatro abas', async () => {
    await pg.setViewportSize({width: 320, height: 640});
    await abre();
    for (const aba of ['operacao', 'telemetria', 'ajustes', 'sistema']) {
      await pg.click(`#aba-${aba}`);
      await dorme(250);
      const sobra = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (sobra > 0) throw new Error(`aba ${aba}: ${sobra} px de rolagem horizontal`);
    }
    await pg.setViewportSize({width: 1366, height: 900});
  });
  await caso('teclado: o primeiro Tab mostra "Pular para o conteúdo" e o segundo chega ao PARAR, com foco visível', async () => {
    await abre();
    await pg.keyboard.press('Tab');
    igual(await pg.evaluate(() => document.activeElement.className), 'pular', 'primeira parada');
    if ((await pg.locator('.pular').boundingBox()).x < 0) throw new Error('o atalho continua fora da tela ao receber foco');
    await pg.keyboard.press('Tab');
    igual(await pg.evaluate(() => document.activeElement.id), 'parar', 'segunda parada');
    igual(await pg.evaluate(() => { const c = getComputedStyle(document.activeElement); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2; }), true, 'contorno de foco no PARAR');
  });
  await caso('prévia offline: roda sozinha, avisa que é demonstração e deixa assumir', async () => {
    await pg.goto(base + '/previa');
    if (!/DEMONSTRAÇÃO/.test(await txt('.demo'))) throw new Error('faixa de demonstração');
    await ate('o roteiro arma e anda', async () => (await txt('#pEstado')) === 'ARMADO · Manual', 6000);
    await pg.click('#parar');
    await ate('parou', async () => /PARADO/.test(await txt('#pEstado')));
  });
  await caso('prévia: queda do gás aparece em amarelo e depois em vermelho (leva cerca de 90 s)', async () => {
    await pg.goto(base + '/previa');
    await ate('gás aguardando a linha de base', async () => (await dado('Gás').locator('.selo').innerText()) === 'Aguarde', 5000);
    await ate('gás normal depois de 1 min', async () => (await dado('Gás').getAttribute('data-n')) === 'ok', 75000);
    await ate('gás amarelo', async () => (await dado('Gás').getAttribute('data-n')) === 'at', 30000);
    if (!/Queda de \d+ %/.test(await dado('Gás').locator('.dado-msg').innerText())) throw new Error('motivo da queda');
    await ate('gás vermelho', async () => (await dado('Gás').getAttribute('data-n')) === 'cr', 30000);
    igual(await dado('Temperatura').getAttribute('data-n'), 'at', 'temperatura amarela ao mesmo tempo');
    await foto('previa-gas');
    await pg.click('#aba-telemetria');
    await dorme(700);
    await foto('previa-telemetria');
  });
  await caso('nenhum erro de JavaScript durante o teste', async () => { if (erros.length) throw new Error(erros.join(' | ')); });
} finally {
  await nav.close();
  for (const s of servidores) s.kill();
}
console.log(`\n${passou} passaram, ${falhas.length} falharam${falhas.length ? ': ' + falhas.join('; ') : ''}`);
process.exit(falhas.length ? 1 : 0);
