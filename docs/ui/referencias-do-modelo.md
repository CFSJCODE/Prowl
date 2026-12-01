# Medidas reais do Unmanned Ground Vehicle - Autonomous Mobile Robot

Levantadas em 29/11/2026 para o painel e para o modelo 3D. Estes números estão em `Painel_Web/src/kin.js`
e são conferidos por `Painel_Web/teste/kin.test.mjs`.

**Referencial:** `xf` = mm a partir da ponta B (roda livre, lado da bateria); `yl` = lateral a partir do
centro; `z` = altura a partir do chão. Ponta A = coroa tracionadora = lado do LiDAR.

## 1. Desenho técnico RoboCore (vetorial)

Fonte: `Datasheets_Manuais/Rocket_Tank/Desenho_Tecnico_Dimensoes_Rocket-TankV1.0.pdf`. O PDF é vetorial
(30 776 segmentos) em escala 5:9, ou seja, 0,635 mm por ponto. As medidas abaixo saíram dos próprios
vetores, e as cotas escritas no desenho (175, 152, 116, 79,5, 46,5, 15,5, 5,25) batem com elas.

| Item | Medida |
| --- | --- |
| Envelope | 175,3 x 152,2 x 79,5 mm; chassi nu 405 g |
| Eixo da roda livre (ponta B) | xf 27,0; z 27,0 |
| Eixo da coroa (ponta A) | xf 143,0; z 32,23 (entre-eixos 116,0; 5,23 mais alto) |
| Roda livre | disco r 23,0; janela r 16,0; cubo r 9,0; 3 parafusos M3 em r 15,0 |
| Coroa | disco r 28,25; janela r 20,9; cubo r 10,0; 3 parafusos em r 20,0; 15 cavas |
| Esteira | largura 18,1 (yl 54,6 a 72,7); corpo 2,54; travas externas de 1,46; 64 travas externas com passo de 6,40 |
| Guias internas da esteira | meia-lua r 3,0; passo 11,81 nas retas |
| Comprimento da face interna da esteira | 393,5 mm |
| Bitola (centro a centro das esteiras) | 127,3 mm |
| Placa lateral externa (formato de osso) | yl 73,1 a 76,1; borda inferior z 21,1; topo z 50,4 |
| Placa lateral interna | yl 47,1 a 50,0 (caixa de 100 mm de largura) |
| Chapa de topo | z 43,5 a 46,5; borda dianteira em xf 17,0 |
| Chapa de fundo | z 15,5 a 18,5 (vão livre de 15,5) |
| Aerofólio (convés triangular da ponta A) | z 76,5 a 79,5; de xf 116,0 a 171,9; 130 mm de largura |
| Eixo do motor (engrenagem F05) | xf 120,45; z 30,85, a 22,6 mm do eixo da coroa |

A esteira não é "de 26 mm": (152 - 100) / 2 = 26 inclui a placa externa de 3 mm e as folgas.

## 2. Manual de montagem

Fonte: `Datasheets_Manuais/Rocket_Tank/manual_rocket_A3.pdf`.

- Placas A a D em PSAI preto de 3 mm; placa E em PSAI preto de 4 mm; placa F em acrílico amarelo de 6 mm.
- As engrenagens vêm gravadas na placa F: **18-D M1** (eixo do motor) e **27-D M1** (coroa). Módulo 1,
  distância nominal entre centros de 22,5 mm; o desenho dá 22,6.
- Pilha de cada roda, da placa interna para fora: engrenagem 6, disco 4, coroa 6, disco 3, arruela 3 mm.
  O tubo de 6 x 23 mm cabe no vão de 23,1 mm entre as placas.
- "Roda Frontal" é a ponta B. A coroa, os pinos da torre e o aerofólio ficam na ponta A.

## 3. Motor e velocidade

Fonte: `Datasheets_Manuais/RobocoreVespa/Limites Operacionais da Vespa.xlsx` (planilha do projeto).

- 20 RPM por volt em vazio (120 RPM a 6 V); 100 mA em vazio e 1000 mA travado a 6 V.
- Velocidade teórica da esteira: V x 20 RPM x 18/27 x 2 pi x 28,65 mm = **40,0 mm/s por volt**:
  0,240 m/s a 6 V e 0,336 m/s a 8,4 V. É o teto sem carga; o painel chama de "velocidade estimada".

## 4. Torre do LiDAR e LD14P

Fontes: `Modelo_3D_Suporte_LiDAR/Suporte_LiDAR_LD14P/Torre_LiDAR_RocketTank_v2.stl`,
`Datasheets_Manuais/LiDAR_LD14P/LD14.pdf` (p. 4 a 6) e `LD14P_Development_Manual.pdf` (p. 10).

- O STL v2 não é igual ao `.scad`: base de 114 x 53 x 5 mm, coluna de r 19,5 a r 21,8, altura 50 mm,
  furos em (+-32,5; +9,25) e (+-13,5; -9,25), plataforma de -35,3 a +24,0.
- LD14: 96,3 x 59,8 x 38,8 mm, 131 g; cabeça de 59,8 mm; 26,3 mm do plano de fixação ao topo; janela
  óptica 7,6 mm abaixo do topo; motor de 24,4 x 22 mm a 44,0 mm do eixo de rotação.
- 0 grau aponta do centro para o motor; o ângulo cresce no sentido horário, visto de cima.
- Topo do LiDAR = 79,5 + 50 + 26,3 = **155,8 mm**; plano de varredura a **148,2 mm** do chão.

## 5. Montagem real (10 fotos de 29/11/2026)

Análise completa em `docs/robotica/referencia-fotos-2026-11-29.md`.

- Torre cor de bronze sobre o aerofólio preto, na ponta A; coluna em xf de cerca de 127,5 (4 cm atrás
  do centro, estimativa com erro de 1 cm).
- LD14P com cabeça preta e tampa central laranja-avermelhada; o motor fica à esquerda de quem olha de A para B.
- Vespa (76,9 x 53,7 mm pela peça Fritzing do projeto) sobre a chapa de topo; bornes e micro USB para a ponta A.
- BME688 preso na coluna da torre, virado para a ponta B.
- Porta-pilhas de 4 vãos com 2 células roxas na ponta B; voltímetro de LED vermelho abaixo dele.

## 6. O que ainda não foi confirmado

- Qual ponta é a frente no uso real. O painel mostra a orientação derivada do `lidar_offset` salvo na
  placa (+90° = ponta do LiDAR, −90° = ponta da bateria) e alerta quando o valor não confirma uma delas.
- A posição exata da torre ao longo do chassi (por foto).
- O número real de guias internas da esteira: o desenho não fecha em número inteiro; 33 guias casam com
  a coroa de 15 cavas na linha primitiva de r 28,65.
- Modelo e medidas do porta-pilhas e do voltímetro (só por foto).
