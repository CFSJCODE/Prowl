# Modernização visual do painel UGV-AMR

## Objetivo e referência

Tornar comando, parada e telemetria legíveis em notebook e celular sem mudar a lógica de controle. O [reel de Pineå Tree Farm OS](https://www.instagram.com/reel/DgXQoyDhG_O/) sugere uma visualização central imersiva, indicadores sobre a cena, cartões de leitura rápida e navegação em uma camada de vidro. As fotos de arena enviadas pelo usuário reforçam a necessidade de leitura rápida à distância, mas não representam o painel nem a identidade do UGV-AMR.

O painel de partida já tinha três colunas, modelo 3D, estados por palavra e forma, PARAR fixo e cores azul, verde, amarelo e vermelho. A hierarquia estava comprimida: texto base de 14 px, cabeçalhos e notas de 12 px, cartões com 12 px de respiro e quase nenhuma separação entre navegação e leituras.

## Wireframe

```text
┌ UGV-AMR ─────── estado · bateria · conexão ───────── PARAR ┐
├ Operação ─ Telemetria ─ Ajustes ─ Sistema ────────────────┤
│ Comando       │ Visão operacional       │ LiDAR/obstáculos │
│ modo          │ 3D / mapa               │ leituras rápidas │
│ armar         │ cena real do robô        ├──────────────────┤
│ direção      │ selos sobre a cena       │ Energia/tração   │
│ potência     │ câmeras/montagens        │ leituras rápidas │
├───────────────┴──────────────────────────┴──────────────────┤
│ Ambiente, rede, gráficos e ajustes seguem abaixo          │
└────────────────────────────────────────────────────────────┘
```

No celular, os cartões ficam em uma coluna: comando, visualização, telemetria. O PARAR ocupa uma linha inteira e continua fixo no topo.

## Decisões

- Escala de 12, 13, 15, 20, 24 e 32 px. Ritmo de 4/8 px: respiros de 8, 12, 16 e 20 px; botões de pelo menos 44 px, com exceção dos controles secundários densos do modelo que têm 40 px.
- Preservar azul UGV-AMR e cores semânticas. Estado continua com palavra e forma, além da cor. O vermelho do PARAR permanece sólido e independente do efeito de vidro.
- Usar fundo e cartões opacos para a telemetria. Cabeçalho, abas e selos sobre o visor usam transparência moderada, blur e borda iluminada. Isso é uma aproximação CSS: `backdrop-filter` não reproduz refração, resposta física nem os materiais nativos de Apple/Windows. Mica é opaco e não é simulado como vidro.
- O visor 3D e os gráficos técnicos mantêm o fundo escuro também no tema claro, para preservar o contraste dos desenhos existentes. Tema automático, claro e escuro são escolhidos na aba Sistema e salvos só no navegador.
- Motion limitado a 160 ms nos controles. Redução de movimento elimina deslocamento; redução de transparência e ausência de `backdrop-filter` usam superfícies opacas.

## Estados e segurança

Conectando, sem dado, aviso, crítico e sem robô continuam nomeados pelo painel. A ausência de conexão passa a usar borda tracejada nos dados, sem diminuir a opacidade dos textos. Mudança de aba, PARAR, armar, telemetria, modo observador e fluxo de Wi-Fi/OTA mantêm seus controladores existentes. O protótipo local é uma amostra visual sem conexão com a placa; a interface real usa a simulação do repositório para inspeção.

## Critérios de aceite

- PARAR visível em desktop e celular e na segunda parada do Tab, depois do link de salto.
- Sem rolagem horizontal da página a 375 px; abas acessíveis sem perder rótulos.
- Temas claro e escuro legíveis; seleção e foco visíveis; estados sem depender só da cor.
- Alternância 3D/Mapa, telemetria e ajustes preservadas; sem alteração de rotas ou limites do robô.
- Build e testes do painel executados, distinguindo defeitos anteriores de regressões.

## Fontes consultadas

- [Apple Human Interface Guidelines: Materials](https://developer.apple.com/design/human-interface-guidelines/materials) — vidro para controles e navegação, com parcimônia.
- [Microsoft Learn: Materials in Windows](https://learn.microsoft.com/en-us/windows/apps/design/signature-experiences/materials) — Acrylic transitório; Mica opaco.
- [Microsoft Learn: Design principles](https://learn.microsoft.com/en-us/windows/apps/design/design-principles) — cor, elevação e camadas.
- [W3C: WCAG 2.2](https://www.w3.org/TR/WCAG22/) — contraste, foco, teclado e redimensionamento.

## Validação

O protótipo local foi aberto antes da implementação; tema, potência e troca entre visualização 3D e mapa foram acionados. Depois, o painel real foi inspecionado no navegador com a API simulada, em desktop e celular, nos temas claro e escuro. O modelo 3D apareceu nos dois temas; a largura de 375 px não gerou rolagem horizontal, e PARAR continuou fixo após rolar. A preferência de tema foi alterada pela aba Sistema e persistiu no armazenamento local. O movimento reduzido removeu a transição dos botões.

`node build.mjs --previa --firmware` gerou `dist/painel.html` (309,2 kB; gzip 199,4 kB), `dist/previa.html`, `docs/ui/painel_navegador.html` e `Firmwares/UGV_AMR/pagina.h`. Este último é apenas código fonte gerado; nenhuma gravação na placa foi feita.

`node teste/e2e.mjs`: 28 cenários aprovados, 0 falhas. `teste/acessibilidade.mjs` com axe-core: 0 violações automáticas em 16 combinações (quatro abas × dois temas × desktop/celular), 0 pares de texto abaixo de 4,5:1 e 0 marcas de estado abaixo de 3:1 na paleta testada. A ordem inicial do Tab foi link de salto, PARAR e aba Operação. Permanecem conferências manuais de leitor de tela e de contraste sobre a transparência variável. Não houve teste com robô físico.

`npm test` antes das mudanças: 37/38; após as mudanças: 37/38. A falha existente em `teste/modelo3d.test.mjs:26` compara o hash do `.blend` atualizado às 15:51 com o GLB gerado antes, às 14:32; não é uma regressão desta mudança visual.

A compilação local com `arduino-cli compile --fqbn esp32:esp32:esp32 --jobs 1` terminou: 1.283.402 bytes (97 % do programa) e 117.200 bytes (35 % da memória dinâmica). A placa não foi gravada e o comportamento com sensores e motores reais não foi validado.

## Ampliação com as onze referências (30/11)

Os onze reels enviados foram abertos e analisados. A matriz de observações e decisões para os dois projetos está em `C:\Users\claud\OpenBot\Agents\agent-72af6f7a-75de-4f80-a7bd-082f33e99217\prototypes\referencias-liquid-glass-2026-11-30.md`. Para o UGV, acrescentei gradiente contextual e pontos discretos nos cartões de telemetria, ajustei a leitura dos numerais e tornei os selos do visor mais arredondados. A transparência continua concentrada no cabeçalho, nas abas e nos selos; PARAR e os valores permanecem sólidos.

Depois da ampliação, `node build.mjs --previa --firmware` regenerou o painel, a prévia e o cabeçalho do firmware. Conferi no navegador a operação em desktop claro e a telemetria em celular escuro a 375 px, com largura de conteúdo de 360 px e sem rolagem horizontal. `node teste/e2e.mjs` passou 28/28; a auditoria axe-core encontrou 0 violações automáticas nas 16 combinações e 0 contrastes abaixo dos limites testados. `npm test` continua em 37/38 pela divergência anterior entre o arquivo Blender e o GLB; não houve gravação da placa nem novo teste físico.

## Referência adicional: Travello (1º/12)

O [post de uiux.build](https://www.instagram.com/p/DgPKwezt7Xb/) mostra um pôster estático com telas de um aplicativo de viagens. A sequência torna claras as etapas de busca, seleção e confirmação, com filtros de estado explícito, hierarquia de texto e respiro. A imagem não demonstra animação, refração ou efeito de vidro. A análise e a aplicação nos dois projetos estão em `C:\Users\claud\OpenBot\Agents\agent-72af6f7a-75de-4f80-a7bd-082f33e99217\prototypes\referencia-travello-2026-12-01.md`.

No UGV, os alcances do mapa LiDAR receberam o rótulo visível "Alcance do mapa", um grupo acessível e botões de pelo menos 44 px com seleção marcada. Mantive a identidade azul e os controles críticos em superfícies sólidas. `node build.mjs --previa --firmware` regenerou os artefatos; conferi a escolha de 6 m no navegador móvel a 375 px, sem rolagem horizontal. `node teste/e2e.mjs` passou 28/28 e a auditoria axe-core registrou 0 violações automáticas nas 16 combinações. `npm test` permaneceu em 37/38 pela divergência preexistente entre Blender e GLB. Nenhum teste físico ou gravação da placa foi feito.

## Referência adicional: galerias de sites (1º/12)

O [carrossel de suraj.dsgn](https://www.instagram.com/p/DgXuCwPiMBK/) apresenta galerias de inspiração em capturas estáticas. Categorias visíveis, cartões de prévia e distinção entre conjunto completo e recortes temáticos orientaram o agrupamento dos controles já existentes. As sete imagens foram vistas; os sites retratados e suas interações não foram auditados. O detalhamento das mudanças nos dois projetos está em `C:\Users\claud\OpenBot\Agents\agent-72af6f7a-75de-4f80-a7bd-082f33e99217\prototypes\referencia-galerias-2026-12-01.md`.

No UGV, os controles do modelo 3D receberam os rótulos visíveis "Câmera" e "Peça em destaque", botões arredondados e alvos de 44 px. A seleção continua indicada por texto e `aria-pressed`; os dados de telemetria e o PARAR permanecem sólidos. `node build.mjs --previa --firmware` regenerou os artefatos, `node teste/e2e.mjs` passou 28/28 e a auditoria axe-core nas 16 combinações registrou 0 violações automáticas, com alguns itens ainda sujeitos a verificação manual. No navegador móvel a 360 px, os nove botões mediram 44 px, a seleção de Bateria foi confirmada e não houve rolagem horizontal. Não houve gravação da placa ou teste físico.
