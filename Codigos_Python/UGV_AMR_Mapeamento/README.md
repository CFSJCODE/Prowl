# Mapeamento e desvio antecipado (computador)

Programa que roda no computador, conversa com a placa pelo Wi-Fi e não exige gravar firmware.

| Arquivo | O que faz |
|---|---|
| `navegador.py` | Localiza pelo LiDAR, monta o mapa, planeja o caminho e prevê a trajetória antes de comandar |
| `explorar.py` | Liga o navegador à placa real, com as travas de parada |
| `simulador.py` | Mundo 2D de exemplo e placa de mentira para testar sem o robô |

[← Visão geral do projeto](../../README.md)

## Uso

    python -m pip install -r requirements.txt
    python explorar.py --minutos 3            # só mapeia; quem quiser dirige pelo painel
    python explorar.py --minutos 3 --mover    # o programa dirige

O mapa ao vivo fica em `build\mapeamento\atual.png`; cada sessão salva `mapa.png`, `mapa.npz`,
`registro.jsonl` e `resumo.json` numa pasta própria.

## Como desvia

1. Localiza o robô comparando cada volta do LiDAR com o mapa (não há odometria nem IMU).
2. Planeja um caminho até a área ainda não vista, mais caro perto de obstáculos (passa pelo meio).
3. Antes de enviar cada comando, simula cerca de 1,7 s de trajetória com o contorno do robô; se
   fosse encostar, troca por outra manobra antes de chegar perto.
4. A placa fica no modo assistido e continua freando por conta própria.

A folga prevista é o contorno do robô mais 12 mm (pior erro do LiDAR perto dele). Em 30/11, com
esse valor, 9 corridas simuladas ficaram sem colisão (menor folga: 17 mm); não testado no robô.

## Paradas

O programa termina com PARAR no painel, botão da placa, Ctrl+C, arquivo `build\mapeamento\PARAR`,
fim do tempo (`--minutos 0` = sem limite) ou outro controle trocando o modo. Falta de rede, de volta do
LiDAR ou de posição apenas faz esperar (ou começar mapa novo). Se o programa morrer, a placa segura os
motores em 0,5 s sem comando. O programa nunca rearma depois de parado.

## Limites

- Com `--mover`, feche o painel ou deixe-o como observador: no papel de comando ele envia "parado" 10 vezes
  por segundo e anula o programa (visto em 30/11). O programa detecta isso e encerra.
- Curva fechada trava a esteira de dentro: o programa limita a diferença entre as esteiras e gira no lugar.
- Em 30/11, numa rodada de 3 min, a posição escorregou nos giros e o mapa deformou. O casamento ficou mais
  rigoroso e o programa para se perder a posição; isso ainda não foi testado no robô. Cada sessão grava
  `voltas.npz` para investigar sem mover.
- O LiDAR só enxerga na altura dele: degraus, beiradas de mesa, fios e objetos baixos não aparecem.
  Vidro e preto fosco podem falhar. Alguém precisa estar olhando.
- Corredor liso ou área ampla sem detalhes dificulta a localização.
- O modelo de velocidade vem de ensaios curtos de 30/11 e é corrigido durante a corrida.
- Cada sessão começa um mapa novo.

## Testes

    python simulador.py --segundos 120 --semente 1 2 3
    python simulador.py --giro 0.4 --assistido ..\..\build\mapeamento\assistencia.dll

A segunda forma aplica a assistência do firmware (compile `assistencia.cpp`, comando no topo do arquivo).
