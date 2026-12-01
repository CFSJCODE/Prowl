# Painel do Unmanned Ground Vehicle - Autonomous Mobile Robot

Fonte da página que o robô serve em `/`. Um arquivo HTML só, sem dependências externas: funciona na rede do
próprio robô, sem internet. O arquivo `Firmwares/UGV_AMR/pagina.h` é **gerado** daqui; não edite à mão.

## Uso

```powershell
cd Painel_Web
npm install                      # só o esbuild; ou defina ESBUILD_DEPS com uma pasta node_modules que o tenha
node build.mjs                   # dist/painel.html (placa) e dist/previa.html (robô de mentira)
node build.mjs --previa          # atualiza docs/ui/painel_navegador.html
node build.mjs --firmware        # grava Firmwares/UGV_AMR/pagina.h em gzip, conforme a rota "/"
npm test                         # medidas, faixas de cor e paridade com o firmware (sem navegador)
node teste/api-de-teste.mjs      # painel em http://127.0.0.1:8137/ com o robô de mentira
node teste/e2e.mjs               # ponta a ponta no Chromium (precisa do Playwright)
```

Depois de mudar `src/` ou `modelo/Chassi_RocketTank.glb`: `npm test`, `node build.mjs --previa --firmware` e recompile o
firmware. Gravar na placa continua sendo decisão do líder do canal.

## Arquivos

| Arquivo | Conteúdo |
| --- | --- |
| `src/kin.js` | Medidas reais do robô e leis de movimento (mesma conta de `duty_motor()` do firmware). |
| `src/faixas.js` | Faixas verde, amarelo e vermelho de cada dado. Os medidores e a legenda desenham estas escalas. |
| `src/campos.js` | Ajustes da aba Ajustes, com os limites de `CAMPOS[]` do firmware. |
| `src/api.js` | Rotas do firmware. Todo POST leva o cabeçalho `X-UGV-AMR`. |
| `src/main.js`, `src/ui.js`, `src/gemeo3d.js` | Tela de comando, mapa LiDAR, modelo GLB em WebGL, cartões, gráficos, ajustes e sistema. |
| `modelo/Chassi_RocketTank.glb` | Modelo 3D leve do painel (recuperado do painel anterior em 30/11); embutido no HTML pelo build. |
| `src/robo-falso.js`, `src/demo.js` | Robô de mentira para teste e para a prévia. **Não vão para a placa** (o build confere). |
| `teste/firmware.test.mjs` | Lê `UGV_AMR.ino` e falha se o painel e o firmware divergirem em ajustes, limites, campos ou rotas. |
| `teste/visor.test.mjs` | Voltímetro ao vivo do modelo 3D: número mostrado, lugar no GLB e desenho dos dígitos. |
| `anterior/` | Cópia do `pagina.h` que estava gravado na placa em 29/11/2026 (versão 5.0.0) e da demonstração antiga. |

## Regras de segurança da tela

- **PARAR** fica sempre visível e é a segunda parada do Tab. A barra de espaço para de qualquer lugar e
  nunca aciona o botão em foco; um pedido de armar é ignorado por 0,6 s depois de uma parada.
- A parada é repetida até o robô confirmar.
- Cada envio de comando é também o "estou vivo". Com a aba escondida os envios param e o robô desarma
  sozinho (0,5 s no manual e no assistido, 2 s no autônomo).
- Ao sair de Operação no papel de comando, o painel envia PARAR, solta as teclas e passa a ler somente
  `/api/estado`. No papel de observador, a troca de aba só solta as teclas; PARAR continua disponível
  como ação explícita.
- Papel **observador** (aba Sistema): o painel só lê `GET /api/estado` e não manda comandos. Sem essa rota
  no firmware, o painel volta sozinho para o papel de comando e avisa.
- Trocar de modo, salvar ajustes ou a rede desarma o robô (regra do firmware); a tela pede confirmação.

## Cores

Verde: normal. Amarelo: atenção. Vermelho: crítico ou bloqueado. Cinza: sem dado. Cada estado tem também
forma e palavra (círculo "Normal", triângulo "Atenção", quadrado "Crítico", traço), para quem não distingue
as cores. A aba Sistema mostra a legenda gerada das mesmas escalas.

| Dado | Verde | Amarelo | Vermelho | De onde vem |
| --- | --- | --- | --- | --- |
| Bateria | 7,0 a 8,5 V | corte a 7,0 V e 8,5 a 8,7 V | abaixo do corte ou acima de 8,7 V | cortes do firmware e `corte_mv` |
| Tensão nos motores | até 6,0 V | acima de 6,0 V (modo sport) | sem vermelho | nominal do motor |
| Livre à frente, mais próximo | acima de `frear_mm` | de `parar_mm` a `frear_mm` | até `parar_mm` | ajustes da placa |
| Rotação do LiDAR | alvo com folga de 0,5 Hz | fora do alvo | sem dados ou falha | `lidar_hz` |
| Temperatura (BME688) | 18 a 26 °C | 16 a 18 e 26 a 32 °C | abaixo de 16 ou a partir de 32 °C | OMS (18 e 32 °C), Anvisa (26 °C) |
| Umidade (BME688) | 30 a 60 % | 20 a 30 e 60 a 70 % | abaixo de 20 ou a partir de 70 % | EPA (30 a 60 %); vermelho escolhido no painel |
| Índice do ar (relativo) | 80 a 100 | 60 a 80 | abaixo de 60 | escolha do painel; não é norma |
| Pressão (BME688) | 800 a 1080 hPa | 300 a 800 e 1080 a 1100 hPa | fora de 300 a 1100 hPa | faixa do sensor |
| Gás (BME688) | 70 % ou mais do melhor ar da sessão | 40 a 70 % | abaixo de 40 % | padrão do painel, relativo |
| Sinal do Wi-Fi | acima de -70 dBm | -85 a -70 dBm | abaixo de -85 dBm | padrão do painel |
| Tempo de resposta | até 150 ms | 150 a 400 ms | acima de 400 ms ou sem resposta | padrão do painel |
| Memória livre | 80 kB ou mais | 40 a 80 kB | abaixo de 40 kB | padrão do painel |
| Último reinício | energia ou comando | motivo desconhecido | travamento, vigia ou queda de tensão | motivo dado pela placa |

Os limites ficam todos em `src/faixas.js`; os "padrões do painel" são hipóteses de partida. Fontes de saúde e conforto:
[OMS, habitação e saúde (2018)](https://www.ncbi.nlm.nih.gov/books/NBK535294/),
[folheto da OMS sobre calor](https://www.who.int/docs/default-source/documents/radiation/phe-info-for-the-public--heatwaves.pdf),
[Anvisa RE 9/2003](https://www.legisweb.com.br/legislacao/?id=100103) (confira se segue vigente) e
[EPA, umidade e mofo](https://www.epa.gov/mold/mold-course-chapter-2). Gás não tem limite da OMS para resistência. Temperatura e umidade
são do ar junto ao BME688, não da bateria. O gás não tem escala
absoluta sem a biblioteca BSEC: o painel compara a leitura atual com o melhor ar medido desde que a página
abriu, espera 5 min de robô ligado e 1 min de leituras antes de dar cor. O gráfico mostra essa razão
com as mesmas faixas coloridas do cartão; a resistência bruta em kΩ continua no cartão e no CSV.

## Tamanho

No build local de 30/11, o HTML com o modelo GLB embutido tem 309,2 KiB; gzip reduz para 199,4 KiB.
O arquivo `pagina.h` gerado tem 739,8 KiB de texto C, mas a página servida ocupa 199,4 KiB compactados.
A rota `/` envia gzip e
`Cache-Control: no-store`. A antiga rota `/operacao` saiu; o arquivo legado foi preservado.

## Modelo 3D e orientação

O painel lê o GLB real exportado pelo Blender e desenha as montagens separadas sem biblioteca remota.
O chassi, as duas esteiras, a bateria, a placa e o LiDAR podem ser destacados; a câmera tem perspectivas
livres, de topo e de lado. O mapa LiDAR permanece alternável e vira a visualização padrão se WebGL faltar.
As peças seguem as fotos e as cotas do Rocket Tank. Elementos sem cota própria nas fotos ainda são
estimativas visuais, não uma digitalização nem fotogrametria.

O movimento do corpo, o giro e a passagem das esteiras usam o mesmo cálculo de tensão e velocidade
teórica dos medidores. Não há encoder, IMU nem pose real na telemetria; o desenho pode se afastar da
posição verdadeira, sobretudo em curvas e patinagem. A seta da frente só aparece se `lidar_offset` salvo
na placa for +90° (ponta do LiDAR) ou −90° (ponta da bateria); outro valor mostra orientação não
confirmada. Para atualizar o modelo, exporte o GLB novamente e rode o build. Não há chamada de rede para
buscar a malha.

### Voltímetro ao vivo

O mostrador do voltímetro no modelo mostra a tensão da bateria que a placa mede (`vbat`, o mesmo campo
do cartão Bateria), em dígitos de 7 segmentos como os do aparelho: duas casas até 9,99 V e uma a partir
de 10 V. Muda a cada estado recebido, até 10 vezes por segundo no papel de comando e 4 no de observador;
a placa já entrega a tensão filtrada (média de cerca de 0,4 s). Não é uma cópia do voltímetro físico: os
dois medem a mesma bateria com instrumentos diferentes e podem diferir em alguns centésimos.

| Situação | O mostrador mostra |
| --- | --- |
| Estado chegando | a tensão medida, também sem bateria (só USB, perto de 0,8 V) |
| Nenhum estado recebido desde que a página abriu | `---` |
| Robô sem resposta | a última leitura, mais fraca |

O nome acessível do canvas repete o número (`Voltímetro: 7,84 V.`). No celular, onde a peça fica pequena,
o selo da bateria sobre a visão 3D também mostra o valor e o estado. A cor dos dígitos é a da peça, não um
estado: o estado da bateria continua no selo "Bateria" e no cartão.

A leitura fixa do modelo ("7.87", copiada da foto) não é desenhada. O painel procura no GLB o material
`Digitos vermelhos`, que marca o lugar e o lado da leitura, e a peça de material `Visor fume` que o
contém, que dá o tamanho da janela; desenha a janela e os dígitos no plano mais saliente dali, porque na
exportação de 30/11 a moldura do voltímetro cobre metade da janela. Por trás desse plano o mostrador não
é desenhado. Se o modelo deixar de exportar essas duas peças, o mostrador ao vivo some e
`teste/visor.test.mjs` falha.

## Medidas do robô

Ver `docs/ui/referencias-do-modelo.md`.
