# Rotação do LD14P e modelo Blender no painel

Data: 30/11/2026. Projeto: Unmanned Ground Vehicle - Autonomous Mobile Robot.

## Decisões e fontes

- Alvo nominal: **6 Hz = 360 rpm**. Ajuste inteiro entre **2 e 8 Hz** (120–480 rpm).
  Fonte: [LDROBOT LD14P Datasheet, página 5](https://cdn.robotshop.com/rbm/54696a9c-3d36-46d3-9713-0702899f1a68/f/f4b6901b-4d9e-4845-ad78-1895c852450e/438636c4_ldrobot_ld14p-datasheet_en_v1.0.pdf).
  Esse é o nominal do fabricante; não foi realizado ensaio para determinar um ótimo específico deste robô.
- Sinal PWM de **1 kHz**, como recomendado no [Development Manual, página impressa 2 / página 4 do PDF](https://files.waveshare.com/upload/9/99/LD14P_Development_Manual.pdf).
  Cópia local: `Datasheets_Manuais/LiDAR_LD14P/LD14P_Development_Manual.pdf`.
  Ativação externa em 50%, por mais de 100 ms. **50% não significa 6 Hz garantidos**: o fabricante pede realimentação pela velocidade recebida.
- A ficha indica partida de até 3,5 s. O controlador aguarda esse intervalo com dados válidos antes de corrigir.
- Ganho, rampa máxima de 0,5 ponto percentual por atualização de 200 ms, zona morta de 0,05 Hz,
  duty limitado a 10–90%, validade de pacote de 500 ms e tentativa nova após saturação persistente
  são **escolhas de engenharia do projeto**, não especificações garantidas do fabricante.
- O modo antigo `lidar_hz=0` (PWM fixo) e o inválido 1 Hz migram para 6 Hz ao carregar configurações.
  Salvar ajustes continua desarmando o robô. Nenhum comando de movimento é adicionado.
- Capacidade de volta e nuvem ampliada para 2400 pontos: 4000 amostras/s a 2 Hz exigem 2000,
  com 20% de margem. Corrigido o nome do campo de ângulo do pacote cru para o usado pelo processamento.

## Modelo 3D

O arquivo anexado e `Modelo_3D_Chassi/UGV_AMR_RocketTank.blend` têm o mesmo SHA-256:
`05d7d6d8f02d09087edbdf94b262092fdfb54d2acd1831b1d7cd43ae3a0e25e3`.
O original foi apenas lido, com execução automática de scripts desativada.

`Modelo_3D_Chassi/exportar_painel.py` exporta as **280 peças do robô**; exclui a mesa de apresentação.
Mantém montagens e materiais, simplifica malhas e curvas, retira chanfros de apresentação e quantiza
coordenadas em passos de 0,05 mm. Essa resolução de armazenamento não é uma alegação de precisão física.
O painel mantém o voltímetro (ponta B) em -X, como no Blender, e o gira para a frente quando a placa informa
frente B; a seta aponta sempre o sentido de avanço. Os grupos esquerda/direita seguem o lado físico.
(A primeira exportação girava o modelo duas vezes e mostrava o voltímetro para trás; corrigido.)
Não modifica `lidar_offset` na placa nem comprova calibração física.

O GLB usa `KHR_mesh_quantization`, índices de 16 bits, normais de 8 bits e coordenadas de 16 bits.
O leitor do painel agora interpreta atributos normalizados. A versão exportada tem 20.180 triângulos
e 435.212 bytes. É derivada diretamente do `.blend`, com detalhe reduzido para caber no ESP32.
Dentro do painel o GLB vai com gzip (sem perda) e o navegador o abre com `DecompressionStream`; sem esse
recurso o painel mostra o mapa 2D. Isso reduziu a página compactada de cerca de 260 para 197 kB e o firmware
voltou a caber na partição OTA padrão. Não usar `PartitionScheme=no_ota`.

## Verificações

- Teste dedicado de controle: migração, ativação, dados vencidos, convergência em planta sintética para 2/6/8 Hz,
  limites de duty, recuperação de saturação e passagem do contador de tempo por zero.
- Suíte C++ de controle: 3312 verificações, sem falhas, incluindo volta de 2000 pontos sem truncar seu final.
- 33 testes do painel (limites, artefato, modelo embutido idêntico ao GLB, hash, orientação, normais e dimensões)
  e 28 no navegador contra o servidor de teste. Três vistas do modelo conferidas com a imagem do Blender.
- Navegador: modelo renderizado em perspectiva e topo; botão nominal retorna de 8 para 6 Hz;
  1 Hz é marcado inválido e impede salvar. Usada configuração fictícia local somente para testar o formulário,
  sem telemetria simulada, sem conexão com o robô e sem enviar comandos à placa.

Fontes alteradas: `Firmwares/UGV_AMR/{UGV_AMR.ino,lidar_motor.h,controle.h,README.md}`,
`Painel_Web/src/{campos.js,main.js,faixas.js,gemeo3d.js,robo-falso.js}`,
`Painel_Web/teste/{modelo3d.test.mjs,faixas.test.mjs}`, testes C++ e exportador Blender.
Gerados: GLB, HTML de distribuição e `pagina.h`.
Backup anterior e resultados de compilação: `build/lidar-modelo-20261130/`.
Essa pasta de compilação contém cópias de configurações locais privadas: não compartilhar a pasta nem o firmware indiscriminadamente.

## Compilação no Windows

Na identificação de bibliotecas, surgiram processos filhos do compilador em estado suspenso após a saída do pai.
Eles mantinham a compilação aguardando. `tools/build-firmware-monitorado.ps1` usa a compilação padrão do Arduino CLI
e encerra somente compiladores órfãos, suspensos e identificados pelo caminho desta pasta de build.
Não altera as ferramentas instaladas nem os processos de outros projetos. Uma tentativa com o compilador genérico
direto falhou na seleção das bibliotecas do linker e não é o procedimento de entrega.
`tools/inspecionar_blend_painel.py` é o auxiliar de inventário do arquivo 3D.

## Limites da entrega

Sem gravação de firmware ou alteração de configuração na placa nesta tarefa.
Consulta somente de leitura à placa: alvo persistido em 6 Hz; velocidade de 2162 graus/s (6,006 Hz),
PWM de 65%, modo manual, parado, erro 4 do LiDAR e indicação de alimentação de 809 mV.
O aviso do próprio firmware era alimentação fora de 6–8,7 V, com motores bloqueados.
Essa é uma leitura do firmware que já estava instalado, não uma validação do novo controlador.
Rotação real, convergência sob bateria, consumo e resposta a mudanças de alvo ainda precisam ser medidos no robô.
Compilar e testar no computador não substitui esse ensaio.
Ferramentas ai-memory e activity_memory_sync não estão disponíveis nesta execução; o resumo pode não ter sido sincronizado.
