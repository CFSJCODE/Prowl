# Validação elétrica: Vespa, LD14P e firmware (29/11/2026)

Revisão da Elétrica de 29/11/2026, com os caminhos atualizados em 01/12/2026. Nada foi medido na placa nesta revisão.

## Antes de energizar

1. **Nível do PWM do LiDAR.** A entrada PWM/Rx do LD14P aceita 0 a 3,3 V (manual, p. 3; datasheet LD14, máx. 3,5 V).
   As saídas S1 a S4 da Vespa operam em 5 V segundo resposta da equipe RoboCore na página do produto (não é especificação publicada).
   Meça o nível alto do sinal em S1 com osciloscópio e com o fio PWM do LiDAR desconectado.
   Se o sinal exceder 3,3 V, mantenha o S1/GPIO26 e use adaptação de nível para 3,3 V antes de ligar ao pino 1 do LD14P.
2. **Fios do LiDAR por número de pino, não por cor.** 1 = PWM/Rx, 2 = GND, 3 = TX, 4 = 5 V (4,5 a 5,5 V).
   Os sketches antigos anotam preto = 5 V e verde = GND, o contrário do costume.
3. **Bateria de 7 a 11 V** (somente 2S em LiPo/Li-ion; 3S cheia chega a 12,6 V e é incompatível, segundo a RoboCore).

## Pinagem conferida

A pinagem está em [`Firmwares/UGV_AMR/config.h`](../../Firmwares/UGV_AMR/config.h) e segue a dos sketches
originais do robô. A ligação física ainda precisa ser conferida pela identificação do conector.

| Função | GPIO | Fonte | Situação |
| --- | --- | --- | --- |
| Motor A | 13, 14 | Diagrama RoboCore e biblioteca 1.3 | Confere |
| Motor B | 27, 4 | Diagrama RoboCore e biblioteca 1.3 | Confere |
| Bateria / botão / LED | 34 / 35 / 15 | Diagrama e biblioteca | Confere |
| TX do LD14P (pino 3) → RX da Vespa | 16 (RX2) | Dois sketches originais | Confere no código |
| PWM da Vespa → entrada do LD14P (pino 1) | 26 (S1) | Sketch integrado original | Confere no código. Verificar o nível alto no robô. |
| BME688, SDA / SCL | 21 / 22 | I²C padrão do ESP32 usado no sketch integrado | Confere no código |

## Limites

- Ponte H: 2 x DRV8837, 800 mA contínuos e 1,8 A de pico por canal (página RoboCore).
- Motor (planilha `Limites Operacionais da Vespa.xlsx`): travado, 800 mA a 4,8 V e 1000 mA a 6 V.
  O firmware usa `vmax_mv = 6000` por padrão: com o motor travado, a corrente passa do limite contínuo da ponte.
- LiDAR: partida 400 mA e regime 240 mA a 5 V (datasheet do **LD14**, p. 4; o PDF não é do LD14P e cita 115200 baud).
- PWM do LiDAR (manual LD14P, p. 4): 500 a 1500 Hz; o controle externo só inicia com duty entre 45% e 55% por 100 ms.

Fontes: [página da Vespa](https://www.robocore.net/placa-robocore/vespa), [diagrama de pinos](https://d229kd5ey79jzj.cloudfront.net/1439/vespa_esquematica-01.jpg),
`Datasheets_Manuais/LiDAR_LD14P/`, `Datasheets_Manuais/RobocoreVespa/`.

Atividade de bancada em 5 V e bateria: o risco principal é curto na bateria e partida inesperada das esteiras. Testar com o robô suspenso e a chave da Vespa ao alcance.
