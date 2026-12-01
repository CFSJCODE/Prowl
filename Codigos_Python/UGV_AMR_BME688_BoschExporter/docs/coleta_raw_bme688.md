# Coleta bruta do BME688

## Objetivo

Coletar amostras do BME688 com a estrutura necessária para gerar `.bmerawdata`. Essa coleta é diferente da coleta de visualização e da coleta genérica de IA.

## Tópicos MQTT

```text
cfsj/ugv_amr/bme688/temperature
cfsj/ugv_amr/bme688/pressure
cfsj/ugv_amr/bme688/humidity
cfsj/ugv_amr/bme688/gas
cfsj/ugv_amr/bme688/altitude
```

Os metadados (`sessao_id`, `classe`, `fase`, perfis, placa) vêm do `.env` do coletor
(`BME688_SESSION_ID`, `BME688_CLASSE`, `BME688_FASE` e os demais `BME688_*`).

## Limite do modo escalar

O firmware usa um único passo de aquecedor (320 °C, 150 ms). Não há passo de perfil nem ciclo
de varredura reais; confira no BME AI-Studio se o arquivo exportado serve ao seu objetivo.

## Sessão, classe e fase

Use `sessao_id` para agrupar uma coleta exportável. Use `classe` e `fase` para manter a rastreabilidade:

```json
{
  "sessao_id": "S001",
  "classe": "ar_limpo",
  "fase": "baseline"
}
```

## Heater profile e duty cycle

Perfil inicial:

```json
{
  "heater_profile_id": "heater_354",
  "duty_cycle_profile_id": "duty_1"
}
```

O exportador inicial usa o heater profile `heater_354` com 10 passos e valida `heater_profile_step_index` entre 0 e 9.

## Limite do BME688 único

Um único BME688 pode gerar dados úteis para estudo, mas o BME AI-Studio foi pensado para fluxos Bosch com metadados específicos e, frequentemente, kits com múltiplos sensores. Por isso, valide o `.bmerawdata` no BME AI-Studio antes de tratar o fluxo como definitivo.
