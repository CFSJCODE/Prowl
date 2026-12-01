# Odores: dataset local do BME688

Dados em `BME688\archive` (cópia do Kaggle `laurabasa/bme688-odours`, licença não informada). A pasta
`BME688\` fica fora do Git: não redistribua os dados nem o modelo treinado com eles.

    pip install -r requirements.txt
    python treinar.py                              # alguns minutos; grava BME688\modelos
    python classificar.py caminho\para\matrizes    # CSV 10 passos x 5 ciclos

## Qualidade dos dados (medida em 30/11)

- 4.649 arquivos, 6 classes, 3 sensores; **270 são cópias exatas** (anis, sensor 1, sessão 2 = sessão 1).
  São descartados, restando 4.379 matrizes em 29 gravações.
- **10 % das leituras estão em 5684 ohms**, o menor valor, repetido: leitura limitada pela faixa. No café
  são 45 %; o acerto quase total dessa classe pode vir disso, não do cheiro.
- A resistência muda muito dentro de uma mesma gravação (de -81 % a +181 % do início ao fim).
- Não há temperatura nem umidade.

## Resultado (acerto balanceado, 6 classes; chute = 17 %)

| Teste | Faixa entre 12 combinações |
|---|---|
| Gravação inteira fora do treino | 41 a 52 % (escolhida: SVM com "formato", 52 %) |
| Sensor inteiro fora do treino | 38 a 56 % |
| Sorteio aleatório (engana) | 92 % na combinação escolhida |

Por gravação, a maioria dos votos acerta 15 a 17 de 29. A confiança informada pelo modelo é exagerada:
exigindo 90 %, ele responde 49 % das vezes e acerta 66 %.

## O que não faz

Não reconhece cola, álcool ou qualquer classe fora das seis. Não serve para a telemetria atual do robô,
que usa um único passo a 320 °C.
