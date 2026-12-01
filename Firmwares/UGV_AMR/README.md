# Firmware: Unmanned Ground Vehicle - Autonomous Mobile Robot

[← Visão geral do projeto](../../README.md)

Um único firmware para a RoboCore Vespa: motores, LiDAR LD14P, BME688, página web, MQTT e OTA.

| Arquivo | Conteúdo |
| --- | --- |
| `UGV_AMR.ino` | tarefas, segurança, web, OTA, telemetria |
| `ota_rollback.cpp` | confirmação adiada da imagem OTA, sem pré-processamento de sketch |
| `ld14p.h` | protocolo do LiDAR e resumo da volta em 72 setores de 5° |
| `controle.h` | mistura diferencial, rampa, tensão do motor, nuvem de pontos, assistido, autônomo, bateria |
| `ar.h` | índice relativo do ar do BME688 (0 a 100); não identifica gases nem é o IAQ da Bosch |
| `coleta.h`, `coleta_bme.h` | coleta do BME688 no perfil HP-354 (10 passos) para o BME AI-Studio |
| `config.h` | pinos e constantes |
| `pagina.h` | interface web (sem dependência de internet) |
| `segredos.exemplo.h` | modelo de `segredos.h` (senhas, fora do Git) |

## Ligações

| Item | Vespa / ESP32 |
| --- | --- |
| Motor esquerdo | saída MA (GPIO 13 / 14) |
| Motor direito | saída MB (GPIO 27 / 4) |
| LD14P pino 3 (TX do sensor) | GPIO 16 |
| LD14P pino 1 (PWM/RX) | S1 / GPIO 26, verificar nível máximo de 3,3 V |
| LD14P pino 4 / pino 2 | 5 V / GND |
| BME688 SDA / SCL | GPIO 21 / 22 |
| Bateria, botão, LED | GPIO 34, 35, 15 (na própria placa) |

Confira os números do conector. Se a sua montagem usa outro GPIO para o PWM do LiDAR, mude
`PINO_LIDAR_PWM` em `config.h`.

## Antes de energizar

- **Nível do sinal no S1:** o LD14P aceita no máximo ~3,3 V na entrada PWM. A revisão elétrica
  indica que as saídas S1–S4 podem operar em 5 V; meça com o LiDAR desconectado.
- Confira os fios do LiDAR pelo número do pino (1 PWM, 2 GND, 3 TX, 4 5 V), não pela cor.
- Bateria de 6 a 8,7 V (piso reduzido de 7 para 6 V e teto de sobretensão ajustado de 11 para 8,7 V,
  por pedido explícito, com risco de brownout aceito; 8,7 V dá folga sobre os ~8,4 V de um 2S cheio).
  Detalhes: [revisão elétrica](../../docs/eletrica/validacao_hardware.md).

## Compilar e gravar

1. Instale o core `esp32` 3.x e as bibliotecas **Adafruit BME680**, **Adafruit Unified Sensor** e **PubSubClient**.
2. Copie `segredos.exemplo.h` para `segredos.h` e troque `AP_SENHA` e `ADMIN_SENHA`.
3. Placa **ESP32 Dev Module**, core **3.3.11** validado, partição **Default** (duas áreas OTA).
   Identifique a porta com `arduino-cli board list`. Primeira gravação por USB:

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32 Firmwares/UGV_AMR
arduino-cli upload  --fqbn esp32:esp32:esp32 -p COM5 Firmwares/UGV_AMR
```

`COM5` é apenas exemplo; substitua pela porta da sua Vespa. A compilação não grava na placa.
`tools/build-firmware.ps1` compila para `build/firmware`. Sem `segredos.h`, a compilação usa o modelo e
o OTA fica desligado. Não envie senhas para o Git.

## Usar

1. Conecte na rede `ugv-amr` (senha `AP_SENHA` de `segredos.h`) e abra `http://192.168.4.1`; pelo
   roteador, use o IP do robô (o nome `ugv_amr.local` pode demorar no Windows).
2. Entre com o usuário `ugv_amr` e a `ADMIN_SENHA`.
3. O robô liga **parado**. Escolha o modo e clique em **Armar**.
4. **Espaço** ou **PARAR** param. O botão da placa para com um toque; com o robô parado,
   segurar 2 s arma.

| Modo | Comportamento |
| --- | --- |
| Manual | W A S D ou botões. Sem comando por 500 ms os motores param e voltam com o próximo comando. Não depende do LiDAR. |
| Assistido | LiDAR freia avanço/ré e verifica giros. Sem comando ou sem LiDAR, os motores esperam. |
| Autônomo | Segue o vão mais livre e desvia. Continua sem a página aberta; espera se a placa perder a rede Wi-Fi ou o LiDAR. Sem movimento seguro, espera 1 s e tenta pelo outro lado. |

Desde 30/11 (a pedido do dono do robô), o robô **só desarma** com: PARAR (painel, MQTT ou botão),
troca de modo, gravação de ajustes, rede ou firmware, falha de PWM ou do controle, bateria abaixo de
`corte_mv` por 3 s e, no autônomo, travamento que não se resolve (ver vigia de movimento). Falta de comando, de rede, de LiDAR ou tensão acima de 8,7 V apenas **seguram os
motores**, que voltam sozinhos: mantenha o robô à vista enquanto estiver armado. Para a placa, "rede"
é estar conectada ao roteador ou ter alguém na rede dela; ela pode levar alguns segundos para notar a
queda, e nesse intervalo o autônomo continua andando.

No autônomo, sem Wi-Fi não há PARAR pelo painel: o botão da placa é a parada local. O LiDAR só vê na
altura dele; degraus e objetos baixos não são detectados.

## Primeiro teste (esteiras suspensas)

1. Apoie o chassi com as esteiras no ar e confirme na tela a tensão da bateria.
2. Manual, potência baixa, ▲: as duas esteiras devem ir para a **frente**. Se uma inverter,
   mude `inv_esq` ou `inv_dir`. Se os lados estiverem trocados em ◀ ▶, troque os conectores MA/MB.
3. Desligue o Wi-Fi do celular com ▲ pressionado: os motores devem parar em menos de 1 s.
4. Coloque a mão 40 cm **à direita** do robô: o ponto verde deve aparecer à direita do radar.
   Se aparecer em outro lado, ajuste `lidar_offset` (graus, horário) ou `lidar_invertido`.
5. Em Ajustes → LiDAR, selecione `lidar_hz` entre 2 e 8 Hz. Use 6 Hz (360 rpm), nominal do fabricante. O PWM de 1 kHz é corrigido pela velocidade medida; 50% não garante 6 Hz. Valores antigos 0/1 são migrados para 6 Hz ao carregar. Se a rotação não converge, confira alimentação e sinal; não aumente o duty às cegas.
6. No chão, em área fechada, teste Assistido contra uma caixa antes do Autônomo.

## Ajustes (página web, salvos na memória)

| Ajuste | Padrão | Observação |
| --- | --- | --- |
| `vmax_mv` | 6000 | teto contínuo por motor (6 V), dentro do nominal 3–6 V do motor da Vespa; aprovado pela ECE para regime contínuo. Campo trava em 6000; acima disso só via `modo_sport` |
| `vmin_mv` | 3000 | tensão que vale em 1 % de potência: calibre como a menor que mantém as esteiras andando. Campo vai até 6000. Não encolhe com a bateria baixa |
| `modo_sport` | 0 | 1 = usa `vmax_sport_mv` em vez de `vmax_mv` como teto contínuo; liga manualmente pelo painel (não há sensor de inclinação) |
| `vmax_sport_mv` | 8400 | teto contínuo só com `modo_sport=1`; aceito explicitamente para arrancada/rampas, acima do nominal do motor |
| `corte_mv` | 6000 | mínimo permitido (reduzido de 7000 por pedido explícito); a proteção não substitui BMS nem mede células individuais |
| `equilibrio` | 0 | corrige o robô que puxa para um lado |
| `curva_pct` | 50 | em W+A, W+D, S+A e S+D, quanto a esteira do lado da tecla perde (100 = fica parada) |
| `partida_ms` | 0 | impulso na tensão da bateria ao sair do repouso ou inverter (máximo 1 a cada 300 ms por lado); desligado porque dá tranco |
| `acel_ms` | 800 | tempo para a potência subir de 0 a 100 %; a frenagem não muda |
| `freio_pwm` | 1 | 1 = a DRV8837 freia entre os pulsos, então a tensão ajustada chega ao motor (e a corrente sobe); 0 = motor solto, modo anterior |
| `parar_mm` / `frear_mm` | 12 / 150 | folga a partir da borda do robô (frente ou ré): para em `parar_mm`; de `frear_mm` até ali só reduz a velocidade |
| `meia_largura_mm` | 88 | metade do corredor: meia largura do robô (76) + erro do LiDAR (12) |
| `vel_auto_pct` / `vel_giro_pct` | 100 / 100 | 100 % = potência plena em autônomo e assistido; ajuste para menos se precisar limitar a velocidade |

Arrancada: a potência sobe em rampa (`acel_ms`) e não há mais reforço automático na tensão da
bateria (o pico de 400 ms foi removido em 30/11 porque causava tranco).

Movimentos do operador (manual e assistido): W/S andam, A/D giram no lugar e as combinações
fazem curva para o lado da tecla, na frente e na ré (`misturar_manual`). O autônomo mantém a
mistura anterior. O chassi de esteiras não anda de lado.

Distâncias de segurança (30/11, a pedido do Cláudio): contorno do robô + pior erro do LiDAR perto
dele (`LIDAR_ERRO_MM` = 12 mm: LD14P, alvo preto, até 1 m). Vale para a parada, o corredor e o giro;
a histerese para voltar a avançar é de 24 mm. Na ré a parada fica em ~61 mm da traseira, porque o
LiDAR não mede a menos de 100 mm. Essa folga **não cobre** o que o robô anda entre duas voltas do
LiDAR: na simulação no PC há toques (frente: até 4 mm além; autônomo: 11 a 17 de 40 corridas de
2 min). Com 40 mm não houve toques. Placas já usadas guardam os valores antigos: depois de gravar,
salve os novos em Ajustes.

Calibração de 01/12 (gravações reais): o autônomo comparava distâncias de metros e girava com 1,4 a
1,9 m livres. Agora, o que está além de `desviar_mm` (450) não muda o rumo; entre `desviar_mm` e
`frear_mm` ele contorna andando; mais perto, gira ou abre espaço. Para escolher o rumo prefere um
corredor 28 mm mais largo, mas parar e declarar "preso" valem pelo contorno + 12 mm. Retornos dentro
da carcaça são ignorados e, andando em linha reta, o que está ao lado do corpo não bloqueia: um
aglomerado no canto traseiro direito prendia o robô com 1,2 m livres. A curva muda aos poucos e a
parada desce em rampa (menos tranco).

Vigia de movimento (01/12): com motor acionado, se numa janela de 3,5 s menos de 35 % dos setores do
LiDAR mudarem mais de 30 mm (ou 2 %), o robô entende que está travado (pé de cadeira, objeto baixo), para, recua por 1,2 s e
tenta o outro lado; na terceira vez seguida descansa os motores por 10 s. Depois de três descansos sem
se soltar, desarma e avisa (a única situação nova de desarme). `travadas` em `/api/estado` conta os
episódios. Vigias que já existiam: controle parado por 150 ms zera os motores e o watchdog reinicia a
placa em 5 s. Novo: se o laço da rede (página e comandos) parar por 6 s os motores esperam, e em 30 s a
placa reinicia desarmada. Em ambiente que
não muda conforme ele anda (corredor longo e liso) pode disparar sem necessidade.

Saída de apertos no autônomo (30/11): sem caminho à frente, o robô gira para o lado livre; se o giro
não cabe (ou gira 6 s sem achar caminho), escolhe o lado com mais espaço medido, recua ou avança em
passos de pelo menos 0,7 s e só volta a seguir com 25 cm de folga à frente. Só fica parado quando
nenhum movimento é seguro; tenta de novo em 1 s, começando pelo outro lado. Um vão sem retorno só
conta como objeto colado se uma borda dele estiver a menos de 30 cm ou se passar de 90 graus; fora
isso o caminho vale até a borda mais próxima do vão, em qualquer direção (01/12). Antes, três
setores vazios atrás prendiam o robô com mais de 1 m livre (visto nas gravações de 30/11). Limite:
objeto fino a menos de 10 cm do LiDAR, sem nada perto ao lado, não é percebido.

Leitura e decisões (30/11): as decisões usam todos os pontos da volta (~666, um a cada 0,54°) no
referencial do robô, descartando só pontos isolados a mais de 30 cm. A folga conta a partir da borda
do chassi (LiDAR a 129 mm da frente e 51 mm da traseira) e o giro é verificado em torno do centro do
chassi. Nas curvas, a tensão de cada lado é proporcional ao comando (o lado lento pode ficar abaixo de
`vmin_mv`). O autônomo tem histerese na escolha do vão. O LD14P não deve receber o filtro de
proximidade do SDK oficial (o próprio SDK o desliga para este modelo); só a compensação angular.

Redução gradual perto do piso de bateria (só a parte acima de `vmin_mv`): entre `FATOR_PISO_FIM_MV` (6000 mV, corte) e
`FATOR_PISO_INICIO_MV` (7000 mV, mínimo nominal da Vespa), a potência cai linearmente em vez de
cortar tudo de uma vez no piso. Acima de 7000 mV o comportamento não muda (100% do fator).
Não é "100% = tensão crua da bateria": o teto continua em `vmax_mv` por decisão da ECE, para não
pedir ao motor/ponte H mais do que o contínuo documentado (ver seção acima).

Gravar ajustes ou a rede Wi-Fi desarma o robô.

## OTA

Disponível só com `ADMIN_SENHA` própria (8 caracteres ou mais).

- Navegador: seção **Atualizar firmware**, enviando `UGV_AMR.ino.bin`.
- Arduino IDE: porta de rede `ugv_amr`, com a mesma senha.

Os motores são desarmados antes de gravar. A imagem nova é confirmada depois de 30 s com o
controle funcionando. O core 3.3.11 usado no build tem rollback habilitado: o bootloader
pode recuperar a imagem anterior se a nova reiniciar antes de ser confirmada. A transferência pela
rota web já foi usada no robô; a recuperação automática ainda não foi ensaiada.
Não desligue o robô durante a atualização.

## MQTT

Desligado por padrão. Ao ativar `mqtt = 1`, publica a cada 2 s em `broker.emqx.io`:

```text
cfsj/ugv_amr/lidar/nearest_mm
cfsj/ugv_amr/bme688/temperature   (°C)
cfsj/ugv_amr/bme688/pressure      (hPa)
cfsj/ugv_amr/bme688/humidity      (%)
cfsj/ugv_amr/bme688/gas           (kΩ)
cfsj/ugv_amr/bme688/altitude      (m)
cfsj/ugv_amr/status               (online/offline, retido)
```

Assina `cfsj/ugv_amr/bme688/comando` e aceita **apenas** `OFF`, `PARAR` ou `STOP`.
O broker é público: qualquer pessoa pode ler os dados ou mandar parar. Para movimento
remoto, use um broker autenticado e privado, o que este firmware ainda não faz.

## API

Todas as rotas pedem senha; `POST` exige o cabeçalho `X-UGV-AMR`.

`GET /api/estado` (somente leitura, não mexe no robô), `GET /api/varredura`, `GET /api/pontos`
(última volta completa, binário `LDP1`),
`GET|POST /api/ajustes`, `POST /api/comando` (`v`, `w` de -100 a 100),
`/api/modo` (`m`), `/api/armar`, `/api/parar`, `/api/wifi`, `/update`.

Coleta HP-354: `POST /api/bme/coleta` (`modo` 0 desliga, 1 contínuo, 2 RDC-5-10) e
`GET /api/bme/linhas?desde=N`. Use por meio de
`Codigos_Python/UGV_AMR_BME688_BoschExporter/collectors/coletar_hp354.py`. Não mexe nos motores. Enquanto
ativa: o gás do painel só muda a cada ciclo (some durante o sono do RDC-5-10), o índice do ar fica
indisponível e o BME688 não é publicado por MQTT. Desliga sozinha após 10 min sem leitura.

## Painel

`/` é o painel de controle (`pagina.h`, gerado de `Painel_Web/src`): dirige o robô, define modo,
ajustes e OTA.

## Limites

- A página usa HTTP sem criptografia. Use somente em rede confiável.
- Sem encoders nem IMU: não há odometria, mapa ou ida a um ponto.
- Sem sensor de corrente: motor travado não é detectado.
- O LiDAR só vê o próprio plano: degraus, cabos baixos, vidro e preto fosco podem passar.
- Retorno abaixo de 10 cm conta como obstáculo a 10 cm; objeto colado pode não devolver nada.
  Por isso, 15° seguidos sem leitura bloqueiam o caminho (também diante de vidro, preto
  fosco ou vão acima de 8 m). Giro assistido/autônomo exige retorno nos 72 setores;
  uma área desconhecida pode impedir o giro mesmo sem obstáculo real.
- O ponto mais próximo é preservado, mesmo isolado: obstáculos finos não são descartados
  como ruído. Isso também pode causar paradas por leituras espúrias.
- Os ângulos recebem a compensação geométrica por distância do SDK oficial LD14P,
  antes de aplicar orientação de montagem e agregar os setores.
- O vigia de software verifica o controle a cada 50 ms e corta após 150 ms sem atualização
  (alvo de até 200 ms). Isso depende do escalonador; não substitui parada elétrica independente.
- O GPIO 14 do ESP32 pode emitir um pulso no boot; ligue o robô sem nada encostado.
- BME688 em modo bruto, sem BSEC (sem índice de qualidade do ar).

## Fontes e validação

- [SDK oficial LDROBOT: compensação LD14P](https://github.com/ldrobotSensorTeam/ldlidar_sl_sdk/blob/a1a8bfbc4512f4ed38b096cabadf2234e6f9dbe4/ldlidar_driver/src/sl_transform.cpp).
- [Manual LD14P, protocolo e PWM](https://files.waveshare.com/upload/9/99/LD14P_Development_Manual.pdf).
- [RoboCore: faixa de alimentação da Vespa](https://www.robocore.net/tutorials/vespa-reading-input-voltage).

Testes no computador (`tests/teste_ugv_amr.cpp`) usam pacotes documentados, dados corrompidos, retornos
próximos e falhas de comunicação. Não substituem a validação no robô.
