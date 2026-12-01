// Conversa com o robô pelas rotas do firmware. Toda rota pede a senha do painel (o navegador cuida disso);
// todo POST leva o cabeçalho X-UGV-AMR, que o firmware exige contra pedidos forjados por outros sites.
const CABECALHO = {'X-UGV-AMR': '1'};

async function pede(url, opcoes = {}, prazoMs = 800) {
  const r = await fetch(url, {...opcoes, signal: AbortSignal.timeout(prazoMs)});
  if (!r.ok) { const erro = new Error(`${url}: ${r.status}`); erro.status = r.status; throw erro; }
  return r;
}
const envia = (url, dados, prazoMs) => pede(url, {method: 'POST', headers: CABECALHO, body: dados ? new URLSearchParams(dados) : undefined}, prazoMs);

export function apiDoRobo() {
  return {
    demo: false,
    /** Envia o comando e recebe o estado. Cada envio também é o "estou vivo": sem ele o robô para sozinho. */
    comando: async (v, w) => (await envia('/api/comando', {v, w})).json(),
    /** Só leitura (firmware com a rota /api/estado). */
    estado: async () => (await pede('/api/estado')).json(),
    varredura: async () => (await pede('/api/varredura')).json(),
    ajustes: async () => (await pede('/api/ajustes', {}, 2500)).json(),
    gravarAjustes: (mudancas) => envia('/api/ajustes', mudancas, 4000),
    modo: (m) => envia('/api/modo', {m}),
    armar: () => envia('/api/armar'),
    parar: () => envia('/api/parar'),
    wifi: async (ssid, senha) => (await envia('/api/wifi', {ssid, senha}, 6000)).text(),
    /** Envia o firmware; progresso(0..1). Resolve com o texto de resposta da placa. */
    atualizar: (arquivo, progresso) => new Promise((ok, falha) => {
      const x = new XMLHttpRequest(), d = new FormData();
      d.append('firmware', arquivo);
      x.open('POST', '/update');
      x.setRequestHeader('X-UGV-AMR', '1');
      x.upload.onprogress = (ev) => progresso(ev.loaded / ev.total);
      x.onload = () => (x.status === 200 ? ok(x.responseText) : falha(new Error(x.responseText || `erro ${x.status}`)));
      x.onerror = () => falha(new Error('falha de rede'));
      x.send(d);
    }),
  };
}
