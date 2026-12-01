# Unmanned Ground Vehicle - Autonomous Mobile Robot

O Unmanned Ground Vehicle - Autonomous Mobile Robot é um protótipo UGV acadêmico para IoT, navegação e monitoramento ambiental. O projeto combina firmware ESP32/RoboCore Vespa, LiDAR LD14P, telemetria BME688 via MQTT, persistência MySQL e camadas Python para visualização, treinamento de IA e exportação para o Bosch BME AI-Studio.

## Estado atual

- Sensor ambiental principal: BME688.
- Navegação: LiDAR LD14P com frenagem assistida e desvio reativo (sem mapa: o robô não tem odometria).
- Persistência: coletores MQTT/MySQL com tabelas separadas para visualização, treinamento, inferências e exportação Bosch.
- Firmware: um único programa (`Firmwares/UGV_AMR`) com motores, LD14P, BME688, página web, OTA e MQTT.
- Referências: datasheets, manuais, limites operacionais e modelos 3D do suporte do LiDAR.

MQ-2 e AHT10 aparecem apenas em versões históricas, mas o fluxo ambiental ativo está centrado no BME688. O LiDAR LD14P permanece como a exceção de navegação.

## Instalações anteriores

O identificador técnico é `UGV_AMR`/`ugv_amr`. Quem usava uma versão anterior precisa alinhar tópicos
MQTT, tabelas MySQL e o acesso ao painel; configurações antigas da placa não são migradas.

## Segurança

- Nunca versione `.env`, senhas, tokens, credenciais de rede ou o caderno local de integração.
- Trate credenciais presentes em revisões históricas como comprometidas e faça a rotação no roteador, nos dispositivos e nos serviços correspondentes.
- Mantenha configurações reais somente em arquivos locais ignorados ou no armazenamento seguro do dispositivo.

## Estrutura do repositório

```text
D:\Prowl_Robotica/
|-- Codigos_Python/
|   |-- Banco De Dados/      (consulta SQL, script de carga MySQL e reset de senha root)
|   |-- UGV_AMR_BME688_BoschExporter/
|   |-- UGV_AMR_BME688_DataPipeline/
|   `-- UGV_AMR_Mapeamento/  (mapa e navegação no PC, com simulador)
|-- Datasheets_Manuais/
|-- docs/                    (elétrica, robótica e interface)
|-- Firmwares/
|   `-- UGV_AMR/             (firmware ativo: motores, LD14P, BME688, web e OTA)
|-- Modelo_3D_Chassi/        (modelo do robô usado no painel)
|-- Modelo_3D_Suporte_LiDAR/ (SCAD e STL da torre do LiDAR)
|-- Painel_Web/              (fontes e testes do painel; gera Firmwares/UGV_AMR/pagina.h)
|-- Softwares/               (instruções para recompor SDKs e ferramentas)
|-- tests/                   (testes no computador)
|-- tools/                   (compilação e validação)
`-- .github/workflows/       (validação automática)
```

## Pipelines Python

### Pipeline BME688 para IA

```powershell
cd Codigos_Python\UGV_AMR_BME688_DataPipeline
python -m pip install -r requirements.txt
copy .env.example .env
python bd_bme688_mqtt_ia.py
```

Tabelas principais:

- `dados_bme688_colunar`
- `dados_bme688_ia_treinamento`
- `dados_bme688_ia_inferencias`

Tópicos MQTT publicados pelo firmware:

```text
cfsj/ugv_amr/bme688/temperature
cfsj/ugv_amr/bme688/pressure
cfsj/ugv_amr/bme688/humidity
cfsj/ugv_amr/bme688/gas
cfsj/ugv_amr/bme688/altitude
```

### Exportador Bosch BME AI-Studio

```powershell
cd Codigos_Python\UGV_AMR_BME688_BoschExporter
python -m pip install -r requirements.txt
copy .env.example .env
python collectors\bd_bme688_mqtt_raw.py
python exporters\export_bmerawdata.py --sessao S001 --out exports\bmerawdata
python exporters\validate_bmerawdata.py exports\bmerawdata\S001_ar_limpo.bmerawdata
```

Tabela dedicada:

- `dados_bme688_bosch_raw`

O coletor Bosch assina os mesmos cinco tópicos.

A camada Bosch trabalha em paralelo. Ela não substitui `dados_bme688_colunar`, `dados_bme688_ia_treinamento` nem `dados_bme688_ia_inferencias`.

## Firmware

Ligações, gravação, primeiro teste, ajustes, OTA e limites: [Firmwares/UGV_AMR/README.md](Firmwares/UGV_AMR/README.md).

## Testes sem a placa

```bash
g++ -std=c++17 -Wall -Wextra -Werror -O2 tests/teste_ugv_amr.cpp -o teste && ./teste

```

O teste verifica protocolo, compensação angular do LD14P e lógica de controle. A validação física permanece necessária. O simulador (`tests/simulador.cpp`) não faz parte da validação padrão.

## Softwares e binários

SDKs Bosch, instaladores, bibliotecas compiladas, arquivos extraídos do BME AI-Studio e outros binários grandes não são versionados. A pasta `Softwares/` contém apenas um README explicando como recompor o ambiente local.

## Validação

Valide o repositório antes de publicar:

```powershell
powershell -ExecutionPolicy Bypass -File tools\validate-project.ps1
```

O script compila todos os arquivos Python e, se houver `g++`, roda somente os testes unitários, sem simulador. A CI também compila o firmware para ESP32.

## Autoria

Projeto acadêmico da disciplina Internet das Coisas I, Engenharia de Computação - PUC Minas.
