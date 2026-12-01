# Unmanned Ground Vehicle - Autonomous Mobile Robot BME688 Bosch Exporter

Camada adicional do Unmanned Ground Vehicle - Autonomous Mobile Robot para coletar dados brutos estruturados do BME688 e exportar arquivos `.bmerawdata` para uso no BME AI-Studio.

## Coleta HP-354 direto do robô (caminho recomendado)

Exige o firmware com as rotas `/api/bme/coleta` e `/api/bme/linhas`. Não usa MQTT nem MySQL.

```powershell
python collectors\coletar_hp354.py "ar limpo" --minutos 140
python collectors\coletar_hp354.py "cafe" --minutos 140
python treinar_local.py ..\..\BME688\coletas
```

| Opção | Ciclos | Tempo para 50 ciclos de duty cycle |
| --- | --- | --- |
| padrão, RDC-5-10 (54 s medindo, 108 s dormindo) | 5 a cada 162 s | cerca de 2 h 15 min |
| `--continuo`, RDC-1-0 | 1 a cada 10,8 s | cerca de 9 min |

A documentação da Bosch pede pelo menos 50 pontos por situação, situações variadas, 24 h de funcionamento
para placa nova e no mínimo 2 classes. Para a nota do `treinar_local.py`, grave cada classe em pelo menos
2 momentos diferentes. Os arquivos ficam em `BME688\coletas\<classe>` (fora do Git).

Nada se aproxima do sensor com cola, solvente ou líquido sem ventilação; não encoste nele.

### No BME AI-Studio (Windows)

1. Baixe em <https://www.bosch-sensortec.com/en/software-tools/software/bme688-and-bme690-software/>.
   O download pede formulário com e-mail e aceite da licença da Bosch. Descompacte e abra o executável.
2. Crie um projeto, use importar dados e escolha os `.bmerawdata` (o `.bmelabelinfo` fica ao lado).
3. Crie ao menos 2 classes, treine e valide com gravações que ficaram fora do treino.
4. Para rodar o modelo na placa, exporte para BSEC. Isso exige a biblioteca BSEC2, com licença própria.

A importação no AI-Studio **ainda não foi testada**: o formato segue a documentação ("outros tipos de placa
são aceitos") e arquivos reais do kit da Bosch. `boardType` usado: `ugv_amr_vespa_1x`, com um sensor.

Formato: <https://www.bosch-sensortec.com/software/bme/docs/technical-specification/bmerawdata.html>

---

Esta pasta não substitui o pipeline anterior `UGV_AMR_BME688_DataPipeline`. Ela trabalha em paralelo e usa uma tabela exclusiva:

```text
dados_bme688_bosch_raw
```

## Estrutura

```text
UGV_AMR_BME688_BoschExporter/
├── collectors/
│   └── bd_bme688_mqtt_raw.py
├── exporters/
│   ├── export_bmerawdata.py
│   └── validate_bmerawdata.py
├── sql/
├── exports/
│   ├── bmerawdata/
│   └── reports/
└── docs/
```

## Finalidade das tabelas do projeto

| Tabela | Finalidade |
| --- | --- |
| `dados_bme688_colunar` | Visualização e monitoramento operacional. |
| `dados_bme688_ia_treinamento` | Dataset rotulado para IA em Python e rastreabilidade acadêmica. |
| `dados_bme688_bosch_raw` | Dados brutos estruturados para exportação `.bmerawdata`. |
| `dados_bme688_ia_inferencias` | Histórico de inferências de modelos. |

## Instalação

```powershell
cd Codigos_Python\UGV_AMR_BME688_BoschExporter
python -m pip install -r requirements.txt
```

Copie `.env.example` para `.env` e ajuste credenciais. Se `IOT_MYSQL_PASSWORD` estiver vazio ou ausente, os scripts solicitam a senha no terminal.

## Coletor MQTT raw

O coletor assina os cinco tópicos escalares do firmware:

```text
cfsj/ugv_amr/bme688/temperature
cfsj/ugv_amr/bme688/pressure
cfsj/ugv_amr/bme688/humidity
cfsj/ugv_amr/bme688/gas
cfsj/ugv_amr/bme688/altitude
```

Executar:

```powershell
python collectors\bd_bme688_mqtt_raw.py
```

O coletor cria `IoT.dados_bme688_bosch_raw` se a tabela ainda não existir e grava uma linha a cada conjunto completo das cinco leituras.

## Metadados

Os campos de sessão, placa e perfil vêm das variáveis `BME688_*` do `.env`; o firmware envia só as cinco leituras.

## Exportar `.bmerawdata`

```powershell
python exporters\export_bmerawdata.py --sessao S001 --out exports\bmerawdata
```

O arquivo gerado contém:

```json
{
  "configHeader": {},
  "configBody": {},
  "rawDataHeader": {},
  "rawDataBody": {}
}
```

O exportador também gera relatório JSON em `exports/reports/`.

## Validar `.bmerawdata`

```powershell
python exporters\validate_bmerawdata.py exports\bmerawdata\S001_ar_limpo.bmerawdata
```

O validador verifica seções obrigatórias, `dataColumns`, `dataBlock`, 13 campos por linha, tipos básicos e sequência temporal.

## Limitações técnicas

- Esta camada gera uma estrutura `.bmerawdata` customizada e mínima, alinhada aos campos solicitados para o projeto. A aceitação final no BME AI-Studio deve ser validada no próprio software.
- Um único BME688 no Unmanned Ground Vehicle - Autonomous Mobile Robot não equivale ao Development Kit Bosch com múltiplos sensores.
- No modo escalar (MQTT + MySQL), `sensor_id` e perfis vêm do `.env` e o firmware usa um único passo de aquecedor (320 °C, 150 ms). Esses dados **não são HP-354**: não os importe no AI-Studio como se fossem. Use a coleta direta acima. Os instantes são os da chegada ao coletor.

## Garantias desta fase

- Não altera `dados_bme688_colunar`.
- Não altera `dados_bme688_ia_treinamento`.
- Não altera `dados_bme688_ia_inferencias`.
- Não altera `UGV_AMR_BME688_DataPipeline\bd_bme688_mqtt_ia.py`.
- Os scripts desta pasta não executam upload automaticamente.
