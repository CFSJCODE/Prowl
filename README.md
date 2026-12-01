<div align="center">

# Unmanned Ground Vehicle - Autonomous Mobile Robot

**Robô acadêmico de esteiras com ESP32, desvio de obstáculos por LiDAR, painel web 3D embarcado e telemetria ambiental.**

[![Validação](https://github.com/CFSJCODE/Prowl/actions/workflows/validate.yml/badge.svg?branch=main)](https://github.com/CFSJCODE/Prowl/actions/workflows/validate.yml)
[![CodeFactor](https://www.codefactor.io/repository/github/cfsjcode/prowl/badge)](https://www.codefactor.io/repository/github/cfsjcode/prowl)
[![Último commit](https://img.shields.io/github/last-commit/CFSJCODE/Prowl?label=%C3%BAltimo%20commit)](https://github.com/CFSJCODE/Prowl/commits/main)

![ESP32](https://img.shields.io/badge/ESP32-RoboCore_Vespa-E7352C?logo=espressif&logoColor=white)
![Arduino](https://img.shields.io/badge/Arduino_core-3.3.11-00878F?logo=arduino&logoColor=white)
![C++](https://img.shields.io/badge/C%2B%2B-17-00599C?logo=cplusplus&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2020-F7DF1E?logo=javascript&logoColor=black)
![WebGL](https://img.shields.io/badge/WebGL-modelo_3D-990000?logo=webgl&logoColor=white)
![MQTT](https://img.shields.io/badge/MQTT-telemetria-660066?logo=mqtt&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-persist%C3%AAncia-4479A1?logo=mysql&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-classifica%C3%A7%C3%A3o-F7931E?logo=scikitlearn&logoColor=white)
![Blender](https://img.shields.io/badge/Blender-modelagem-E87D0D?logo=blender&logoColor=white)
![OpenSCAD](https://img.shields.io/badge/OpenSCAD-pe%C3%A7as-F9D72C?logo=openscad&logoColor=black)

<img src="docs/ui/img/painel-operacao.png" alt="Painel web em modo de demonstração: comandos, modelo 3D do robô e medidores de LiDAR e bateria" width="900">

<sub>Painel em modo de demonstração: os dados são de um robô simulado.</sub>

</div>

## Sumário

- [Visão geral](#visão-geral)
- [Funcionalidades](#funcionalidades)
- [Arquitetura](#arquitetura)
- [Hardware](#hardware)
- [Tecnologias](#tecnologias)
- [Começando](#começando)
- [Modos de operação e segurança](#modos-de-operação-e-segurança)
- [Interfaces](#interfaces)
- [Testes](#testes)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Limitações conhecidas](#limitações-conhecidas)
- [Documentação](#documentação)
- [Autoria e licença](#autoria-e-licença)

## Visão geral

O projeto reúne, em um só repositório, o robô e as ferramentas em volta dele:

- um **firmware** para a RoboCore Vespa que dirige os motores, lê o LiDAR e o sensor ambiental e serve a própria interface web;
- um **painel** que funciona sem internet, na rede do roteador ou na rede criada pelo robô;
- **programas de computador** para mapear com o LiDAR, simular a navegação, coletar dados do BME688 e treinar classificadores;
- o **modelo 3D** do chassi e a torre impressa do LiDAR.

É um protótipo de estudo. Ele desvia de obstáculos de forma reativa e **exige supervisão**: veja as
[limitações](#limitações-conhecidas) antes de colocá-lo no chão.

## Funcionalidades

| Área | O que existe |
| --- | --- |
| Condução | Manual (teclado e botões), assistido (o LiDAR freia) e autônomo |
| Navegação autônoma | Escolha do vão livre, saída de apertos e detecção de travamento por falta de mudança na cena |
| Segurança | Parada pela tela, teclado, botão da placa e MQTT; corte por bateria baixa; vigias do controle e da rede |
| Painel | Modelo 3D com tensão ao vivo, mapa LiDAR, gráficos, ajustes salvos na placa e exportação CSV |
| Rede | Roteador e rede própria `ugv-amr`, mDNS e atualização do firmware pela rede (OTA) |
| Ambiente | Temperatura, umidade, pressão e gás (BME688), com índice relativo do ar |
| Dados | Coleta por MQTT para MySQL, coleta no perfil HP-354 e arquivos `.bmerawdata` |
| Computador | Mapa e planejamento com o LiDAR, simulador 2D e classificação de cheiros (experimental) |

<table>
<tr>
<td><img src="docs/ui/img/painel-mapa-lidar.png" alt="Mapa LiDAR em modo de demonstração"></td>
<td><img src="docs/ui/img/painel-telemetria.png" alt="Gráficos de telemetria em modo de demonstração"></td>
</tr>
<tr>
<td align="center"><sub>Mapa LiDAR (demonstração)</sub></td>
<td align="center"><sub>Telemetria (demonstração)</sub></td>
</tr>
</table>

## Arquitetura

```mermaid
flowchart LR
    subgraph Robo["Robô: RoboCore Vespa (ESP32)"]
        L[LiDAR LD14P] -->|UART 230400| C["Controle a cada 20 ms<br/>navegação e segurança"]
        C -->|PWM| M[Motores e esteiras]
        B[BME688] -->|I2C| T[Telemetria]
        C --- W[Servidor web e API]
        T --- W
    end
    P[Painel no navegador] <-->|HTTP| W
    N[Mapeamento em Python] <-->|HTTP| W
    H[Coleta HP-354] <-->|HTTP| W
    T -->|MQTT, opcional| Q[(Broker)]
    Q --> D[Coletores Python] --> S[(MySQL)]
    H --> A["Arquivos .bmerawdata<br/>e treino local"]
```

No ESP32, o controle roda em uma tarefa própria, separada da rede e da leitura do ambiente. A lógica de
movimento e o protocolo do LiDAR ficam em cabeçalhos sem dependência da placa (`controle.h`, `ld14p.h`), por
isso os mesmos arquivos são testados no computador.

## Hardware

| Componente | Detalhe |
| --- | --- |
| Chassi | RoboCore Rocket Tank, esteiras, 175 x 152 x 79,5 mm |
| Controladora | RoboCore Vespa (ESP32) com ponte H DRV8837 |
| LiDAR | LDROBOT LD14P, 2 a 8 Hz (6 Hz de fábrica) |
| Sensor ambiental | Bosch BME688 |
| Alimentação | Bateria 2S; o firmware aceita de 6 a 8,7 V |
| Estrutura | Torre impressa do LiDAR ([SCAD e STL](Modelo_3D_Suporte_LiDAR/Suporte_LiDAR_LD14P/)) |

| Sinal | GPIO |
| --- | --- |
| Motor esquerdo (MA) | 13 e 14 |
| Motor direito (MB) | 27 e 4 |
| LiDAR TX (pino 3 do sensor) | 16 |
| LiDAR PWM (pino 1 do sensor) | 26 (S1) |
| BME688 SDA e SCL | 21 e 22 |
| Bateria, botão e LED | 34, 35 e 15 |

> [!WARNING]
> Antes de energizar, leia a [revisão elétrica](docs/eletrica/validacao_hardware.md): a entrada PWM do LD14P
> aceita cerca de 3,3 V, os fios devem ser identificados pelo **número do pino** (não pela cor) e a faixa de
> bateria aceita pelo firmware vai abaixo do mínimo de 7 V indicado pela fabricante da placa. Não use célula
> de lítio com revestimento rasgado, amassada ou estufada.

## Tecnologias

| Camada | Tecnologias |
| --- | --- |
| Firmware | C++, Arduino core `esp32` 3.3.11, FreeRTOS, `WiFi`, `WebServer`, `ESPmDNS`, `ArduinoOTA`, `Preferences` |
| Bibliotecas do firmware | Adafruit BME680 2.0.6, Adafruit Unified Sensor 1.1.15, PubSubClient 2.8 |
| Painel | HTML, CSS e JavaScript sem framework, WebGL com leitor de GLB próprio, Canvas, esbuild 0.28.1 |
| Navegação no computador | Python, NumPy, SciPy, Pillow |
| Dados e IA | paho-mqtt, MySQL Connector, pandas, scikit-learn, joblib |
| Modelagem | Blender, OpenSCAD, glTF binário (GLB) |
| Qualidade | Testes em C++ e `node:test`, Playwright, GitHub Actions, CodeFactor |

## Começando

### Requisitos

| Para | Instale |
| --- | --- |
| Compilar e gravar | [Arduino CLI](https://arduino.github.io/arduino-cli/) ou Arduino IDE, core `esp32` 3.3.11 e as três bibliotecas acima |
| Painel | Node.js (usado com a versão 24) |
| Programas Python | Python 3.12 ou mais novo |
| Testes em C++ | `g++` com C++17 |

```bash
git clone https://github.com/CFSJCODE/Prowl.git
cd Prowl
```

### 1. Firmware

Crie o arquivo de senhas a partir do modelo. Ele é ignorado pelo Git.

```powershell
copy Firmwares\UGV_AMR\segredos.exemplo.h Firmwares\UGV_AMR\segredos.h
```

Edite `segredos.h` (rede do roteador, `AP_SENHA` e `ADMIN_SENHA`, com 8 caracteres ou mais) e então:

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32 Firmwares/UGV_AMR
arduino-cli upload  --fqbn esp32:esp32:esp32 -p COM5 Firmwares/UGV_AMR   # troque pela sua porta
```

A primeira gravação é por USB; as seguintes podem ser feitas pela rede. Em seguida, faça o
[primeiro teste com as esteiras suspensas](Firmwares/UGV_AMR/README.md#primeiro-teste-esteiras-suspensas).

### 2. Painel do robô

1. Conecte-se à rede `ugv-amr` e abra `http://192.168.4.1`, ou use o IP do robô na rede do roteador.
2. Entre com o usuário `ugv_amr` e a sua `ADMIN_SENHA`.
3. O robô liga **parado**: escolha o modo e toque em **Armar**.

Para desenvolver o painel sem o robô:

```powershell
cd Painel_Web
npm install
node build.mjs                # gera dist/previa.html, a demonstração
node teste/api-de-teste.mjs   # http://127.0.0.1:8137 com um robô simulado
```

### 3. Mapeamento e simulação

```powershell
cd Codigos_Python\UGV_AMR_Mapeamento
python -m pip install -r requirements.txt
python simulador.py --segundos 120 --semente 1 2 3   # sem robô
python explorar.py --host 192.168.4.1 --minutos 3    # robô real, só mapeia
```

Com `--mover`, o programa passa a dirigir. Leia antes o [guia de mapeamento](Codigos_Python/UGV_AMR_Mapeamento/README.md).

### 4. Dados do BME688

| Objetivo | Guia |
| --- | --- |
| Coletar no perfil HP-354 direto do robô e treinar localmente | [Exportador Bosch](Codigos_Python/UGV_AMR_BME688_BoschExporter/README.md) |
| Gravar telemetria MQTT no MySQL, com rótulos para treino | [Pipeline de dados](Codigos_Python/UGV_AMR_BME688_DataPipeline/README.md) |
| Classificar cheiros a partir de um conjunto local | [Odores](Codigos_Python/UGV_AMR_BME688_DataPipeline/odores/README.md) |

## Modos de operação e segurança

| Modo | Comportamento | Os motores esperam quando |
| --- | --- | --- |
| Manual | W A S D ou botões; o LiDAR não interfere | ficam 0,5 s sem comando |
| Assistido | O LiDAR freia avanço e ré e verifica giros | falta comando ou LiDAR |
| Autônomo | Segue o vão mais livre, sem precisar da página aberta | a placa perde a rede ou o LiDAR |

- **Esperar** segura os motores sem desarmar; eles voltam sozinhos quando a condição passa.
- **Desarmam o robô:** PARAR (tela, barra de espaço, botão da placa ou MQTT), troca de modo, gravação de
  ajustes, rede ou firmware, falha de PWM ou do controle, bateria abaixo do corte por 3 s e travamento que
  não se resolve.
- Mantenha o robô à vista enquanto estiver armado. Sem rede, o botão da placa é a parada local.

## Interfaces

### API HTTP

Todas as rotas pedem senha; as rotas `POST` exigem o cabeçalho `X-UGV-AMR`.

| Rota | Função |
| --- | --- |
| `GET /api/estado` | Telemetria completa, somente leitura |
| `GET /api/varredura`, `GET /api/pontos` | Volta do LiDAR resumida ou completa |
| `GET /api/ajustes`, `POST /api/ajustes` | Ler e gravar ajustes |
| `POST /api/comando`, `/api/modo`, `/api/armar`, `/api/parar` | Condução |
| `POST /api/wifi`, `POST /update` | Rede e atualização do firmware |
| `POST /api/bme/coleta`, `GET /api/bme/linhas` | Coleta HP-354 |

### MQTT

Desligado por padrão. Ligado, publica a cada 2 s em um servidor público (`broker.emqx.io` no modelo):

```text
cfsj/ugv_amr/lidar/nearest_mm
cfsj/ugv_amr/bme688/{temperature,pressure,humidity,gas,altitude}
cfsj/ugv_amr/status
```

Pela rede MQTT o robô aceita **somente parar**. Em um servidor público, qualquer pessoa pode ler os dados.

## Testes

| O que | Comando | Na CI |
| --- | --- | --- |
| Python e testes do controle e da coleta | `powershell -ExecutionPolicy Bypass -File tools\validate-project.ps1` | ✓ |
| Compilação do firmware | `tools\build-firmware.ps1` | ✓ |
| Motor do LiDAR | `g++ -std=c++17 -O2 tests/teste_lidar_motor.cpp -o teste && ./teste` | — |
| Simulação do laço completo | `g++ -std=c++17 -O2 tests/simulador.cpp -o sim && ./sim` | — |
| Painel, unidade | `cd Painel_Web && npm test` | — |
| Painel, ponta a ponta | `cd Painel_Web && node teste/e2e.mjs` (precisa do Playwright) | — |

Os testes no computador não substituem o ensaio no robô.

## Estrutura do repositório

```text
.
├── Firmwares/UGV_AMR/                  firmware da Vespa
├── Painel_Web/                         fontes e testes do painel (gera pagina.h)
├── Codigos_Python/
│   ├── UGV_AMR_Mapeamento/             mapa, planejamento e simulador
│   ├── UGV_AMR_BME688_DataPipeline/    MQTT, MySQL e classificação
│   ├── UGV_AMR_BME688_BoschExporter/   HP-354 e .bmerawdata
│   └── Banco De Dados/                 carga e consulta MySQL
├── Modelo_3D_Chassi/                   modelo do robô (Blender, GLB, SCAD)
├── Modelo_3D_Suporte_LiDAR/            torre do LiDAR
├── Datasheets_Manuais/                 referências dos fabricantes
├── docs/                               elétrica, robótica e interface
├── tests/                              testes em C++
├── tools/                              compilação e validação
└── .github/workflows/                  integração contínua
```

Ficam fora do Git: `segredos.h`, arquivos `.env`, dados coletados, modelos treinados, SDKs e saídas de
compilação. A pasta [`Softwares/`](Softwares/README.md) explica como recompor o ambiente local.

## Limitações conhecidas

- Sem encoders nem IMU: a placa não tem odometria nem mapa; o mapa existe só no programa do computador.
- O LiDAR enxerga apenas o próprio plano, a cerca de 15 cm do chão. Degraus, cabos, objetos baixos, vidro e
  preto fosco podem passar despercebidos.
- O autônomo ainda pode ficar preso em lugares estreitos. O desarme por travamento e o vigia da rede ainda
  não foram ensaiados no robô.
- A página usa HTTP sem criptografia: use somente em rede confiável.
- Sem sensor de corrente, um motor travado não é medido. O modo sport pode ultrapassar o limite contínuo da
  ponte H.
- A leitura de bateria não está calibrada com multímetro e a proteção não substitui um BMS.
- O BME688 não identifica gases por si só; o índice do ar é relativo e não é o IAQ da Bosch.
- O modelo 3D exportado está defasado em relação ao arquivo do Blender, e um teste do painel acusa isso.
- A importação dos arquivos `.bmerawdata` no BME AI-Studio ainda não foi testada.

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [Firmware](Firmwares/UGV_AMR/README.md) | Ligações, gravação, ajustes, OTA, MQTT e limites |
| [Painel](Painel_Web/README.md) | Compilação, regras de tela, cores e modelo 3D |
| [Mapeamento](Codigos_Python/UGV_AMR_Mapeamento/README.md) | Localização, planejamento e simulador |
| [Revisão elétrica](docs/eletrica/validacao_hardware.md) | Pinagem, níveis de tensão e limites |
| [Medidas e referências do modelo](docs/ui/referencias-do-modelo.md) | Cotas do chassi e do LiDAR |
| [Rotação do LiDAR e modelo 3D](docs/robotica/lidar-rotacao-modelo-blender-20261130.md) | Controle do motor do sensor |

## Autoria e licença

Projeto acadêmico da disciplina Internet das Coisas I, Engenharia de Computação, PUC Minas.

O repositório ainda não tem arquivo de licença. Datasheets e manuais pertencem aos respectivos fabricantes.

O identificador técnico é `UGV_AMR`/`ugv_amr`. Quem usava uma versão anterior precisa alinhar tópicos MQTT,
tabelas MySQL e o acesso ao painel; configurações antigas da placa não são migradas. Use senhas próprias e
nunca versione `.env`, `segredos.h` ou tokens.
