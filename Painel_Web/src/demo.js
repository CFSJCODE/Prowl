// Fonte de dados da prévia offline: o mesmo painel, ligado a um robô de mentira que roda no navegador.
// Só entra na prévia (docs/ui/painel_navegador.html). O painel gravado na placa não carrega este arquivo.
import {RoboFalso} from './robo-falso.js';

// Roteiro que roda sozinho até alguém tocar nos controles: [segundo, ação]
const ROTEIRO = [
  [1, (r) => r.armar()],
  [1.2, (r, d) => d.dirige(60, 0)],
  [6, (r, d) => d.dirige(60, 60)],
  [7.6, (r, d) => d.dirige(60, 0)],
  [11, (r, d) => d.dirige(0, 0)],
  [14, (r) => r.trocarModo('autonomo')],
  [15, (r) => r.armar()],
  [15.2, (r, d) => d.dirige(55, 0)],
  [50, (r) => r.parar()],
  [52, (r, d) => { r.trocarModo('manual'); d.dirige(0, 0); }],
  [70, (r) => { r.forcado.bme = {g: 75}; }],              // vapor perto do sensor: a resistência do gás cai
  [80, (r) => { r.forcado.bme = {g: 46, t: 28.5}; }],
  [94, (r) => { r.forcado.bme = undefined; }],
];
const VOLTA = 110;   // segundos

export function apiDeDemonstracao() {
  const robo = new RoboFalso();
  const d = {v: 0, w: 0, manual: false, dirige(v, w) { this.v = v; this.w = w; }};
  let inicio = performance.now(), proximo = 0, antes = performance.now();
  // o robô de mentira já está "ligado" há tempo suficiente para o sensor de gás estar quente
  robo.reinicio = -400000;
  setInterval(() => {
    const agora = performance.now(), dt = Math.min(agora - antes, 100);
    antes = agora;
    if (!d.manual) {
      const t = ((agora - inicio) / 1000) % VOLTA;
      if (t < 0.5 && proximo >= ROTEIRO.length) proximo = 0;
      while (proximo < ROTEIRO.length && ROTEIRO[proximo][0] <= t) ROTEIRO[proximo++][1](robo, d);
      robo.comando(d.v, d.w);
    }
    robo.passo(dt);
  }, 20);
  const assume = () => { if (!d.manual) { d.manual = true; robo.forcado.bme = undefined; } };
  const depois = (valor) => new Promise((ok) => setTimeout(() => ok(valor), 12));
  addEventListener('pointerdown', (ev) => { if (ev.target.closest && ev.target.closest('.a-comando, #parar')) assume(); }, true);
  addEventListener('keydown', (ev) => { if (ev.key.length === 1 && 'wasd '.includes(ev.key.toLowerCase()) && !ev.target.matches('input:not([type=range]), select')) assume(); }, true);
  return {
    demo: true,
    // no roteiro o painel só observa; quem assume é um toque nos controles (ver abaixo), nunca o envio periódico
    comando: (v, w) => { if (d.manual) robo.comando(v, w); return depois(robo.estado()); },
    estado: () => depois(robo.estado()),
    varredura: () => depois(robo.varredura()),
    ajustes: () => depois(robo.lerAjustes()),
    gravarAjustes: (m) => { assume(); robo.gravarAjustes(m); return depois(); },
    modo: (m) => { assume(); robo.trocarModo(m); return depois(); },
    armar: () => { assume(); robo.armar(); return depois(); },
    parar: () => { assume(); robo.parar(); return depois(); },
    wifi: () => depois('Demonstração: nada foi gravado.'),
    atualizar: (arquivo, progresso) => { progresso(1); return depois('Demonstração: nenhum firmware foi enviado.'); },
  };
}
