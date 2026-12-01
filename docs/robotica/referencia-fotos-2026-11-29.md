# Referência do robô a partir de 10 fotos (29/11/2026)

Unmanned Ground Vehicle - Autonomous Mobile Robot. Base para o modelo 3D e para o painel.
Fotos originais (fora do projeto): `C:\Users\claud\OpenBot\Shared\Transfers\33ddd1f2-8c75-4490-850b-03ac6232f37e\`.

Aqui, "ponta A" = ponta do LiDAR (bornes e USB da Vespa, coroas amarelas dos redutores).
"Ponta B" = ponta da bateria (voltímetro). **Qual delas é a frente ainda não foi confirmado.**

## Cotas do desenho RoboCore Rocket Tank v1.0
- 175 (comprimento) x 152 (largura) x 79,5 mm (altura do chassi); entre-eixos 116 mm; 405 g (chassi nu).
- Eixos das rodas com 5,25 mm de diferença de altura; roda maior e coroa na ponta A.
- Largura útil entre esteiras cerca de 100 mm.

## Montagem real (vista nas fotos)
| Item | Posição e aparência | Fotos |
|---|---|---|
| Esteiras | borracha preta frisada; cubos e coroas amarelos; placas laterais pretas | 647082, 647079 |
| Convés triangular | acrílico preto na ponta A | 647094, 647080 |
| Torre do LiDAR | impressa, cor bronze, base triangular; ver `Modelo_3D_Suporte_LiDAR` (STL pronto) | 647094, 647081 |
| LD14P | disco preto, tampa central laranja-avermelhada; **lóbulo do motor para o lado** | 647093, 647091 |
| BME688 | placa na torre, voltada para a ponta B, acima da Vespa | 647077, 647079 |
| Vespa | sob a torre; bornes e micro USB na ponta A; LED verde | 647092, 647080 |
| Porta-pilhas | 4 vãos, 2 células roxas instaladas, na ponta B | 647091, 647077 |
| Voltímetro | display vermelho de 3 dígitos sob o porta-pilhas, ponta B (7,87 V na foto) | 647077 |
| Emendas | conectores de alavanca laranja e fios soltos sob o convés inferior | 647081, 647095 |

## Estimativas pelas fotos (perspectiva, cerca de +/- 1 cm; medir antes de usar no controle)
- Eixo do LiDAR cerca de 4 cm do centro do chassi, deslocado para a ponta A.
- Topo do LiDAR cerca de 17 cm do chão.

## Orientação do LiDAR
Manual LD14P, seção 3 (p. 10): 0 grau aponta para o lóbulo do motor; ângulo cresce no sentido horário.
Na montagem, o lóbulo aponta para o lado (à esquerda de quem olha a ponta A de frente).

| Frente do robô | Lado para onde o 0 grau aponta | `lidar_offset` correto |
|---|---|---|
| Ponta A | direita | `90` |
| Ponta B | esquerda | `-90` |

A placa estava com `lidar_offset = 0` na última leitura (29/11, cerca de 20:25).

**Confirmado em 30/11/2026:** a frente é a ponta B (voltímetro) e o 0 grau aponta para a esquerda do robô
(à direita de quem olha o robô de frente).

**Medido em 30/11/2026 com o robô andando** (casamento de varreduras, pulsos para a frente e de ré):
`lidar_offset = -105`. Com esse valor o avanço mede 0 grau e a ré 180 graus (erro menor que 1 grau); A gira à
esquerda e D à direita. O -90 anterior deixava um erro de 15 graus.

**Reconferido em 30/11 à tarde, só leitura:** a placa mantém `lidar_offset = -105`. Reanálise dos ensaios
gravados: 11 pulsos retos com -105 têm erro médio de -0,4 grau (de -1,0 a +0,6); 6 pulsos com -90 tinham
+15,3 graus. Nos 8 giros no lugar o LiDAR aparece atrás do eixo de giro (coerente com a frente no voltímetro),
cerca de 16 mm atrás e 33 mm à esquerda; isso não confirma os 39 mm do modelo. O painel que está na placa
só reconhece exatamente +/-90 e mostra "não confirmada" com -105; o painel novo (não gravado) aceita +/-25.

## Pendências no firmware
- `controle.h` supõe o LiDAR no centro do chassi (`giro_bloqueado`, `parar_mm`).

## Segurança
- Uma célula tem o invólucro roxo furado/rasgado em pelo menos dois pontos, com metal aparente
  (647091, 647077). Não usar nem carregar; substituir.
