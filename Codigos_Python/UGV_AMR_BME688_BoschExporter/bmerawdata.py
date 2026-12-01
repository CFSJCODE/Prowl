"""Formato .bmerawdata / .bmelabelinfo do BME AI-Studio (leitura e gravação).

Referências: https://www.bosch-sensortec.com/software/bme/docs/technical-specification/bmerawdata.html
e arquivos reais gravados pelo kit de desenvolvimento da Bosch.
"""
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

HP_354 = [[320, 5], [100, 2], [100, 10], [100, 30], [200, 5],
          [200, 5], [200, 5], [320, 5], [320, 5], [320, 5]]
DUTY = {"1_0": ("duty_1", 1, 0), "5_10": ("duty_5_10", 5, 10)}
PISO_OHM = 5700.0  # leituras no limite inferior da faixa saem em ~5684 ohms

_COLUNAS = [
    ("Sensor Index", "", "integer", "sensor_index"),
    ("Sensor ID", "", "integer", "sensor_id"),
    ("Time Since PowerOn", "Milliseconds", "integer", "timestamp_since_poweron"),
    ("Real time clock", "Unix Timestamp: seconds since Jan 01 1970. (UTC); 0 = missing", "integer",
     "real_time_clock"),
    ("Temperature", "DegreesCelcius", "float", "temperature"),
    ("Pressure", "Hectopascals", "float", "pressure"),
    ("Relative Humidity", "Percent", "float", "relative_humidity"),
    ("Resistance Gassensor", "Ohms", "float", "resistance_gassensor"),
    ("Heater Profile Step Index", "", "integer", "heater_profile_step_index"),
    ("Scanning Mode Enabled", "", "boolean", "scanning_enabled"),
    ("Scanning Cycle Index", "", "integer", "scanning_cycle_index"),
    ("Label Tag", "", "integer", "label_tag"),
    ("Error Code", "", "integer", "error_code"),
]
COLUNAS = [{"name": n, "unit": u, "format": f, "key": k, "colId": i}
           for i, (n, u, f, k) in enumerate(_COLUNAS, 1)]
CHAVES = [c["key"] for c in COLUNAS]


def iso(instante: datetime) -> str:
    return instante.astimezone(timezone.utc).isoformat(timespec="seconds")


def nome_base(inicio: datetime, placa: str, semente: str) -> str:
    return f"{inicio.astimezone(timezone.utc):%Y_%m_%d_%H_%M}_Board_{placa}_PowerOnOff_1_{semente}_File_1"


def _cabecalho(inicio: datetime, placa: str, semente: str, firmware: str) -> dict:
    return {"counterPowerOnOff": 1, "seedPowerOnOff": semente, "counterFileLimit": 1,
            "dateCreated": str(int(inicio.timestamp())), "dateCreated_ISO": iso(inicio),
            "firmwareVersion": firmware, "boardId": placa}


def monta(linhas: list, duty: str, inicio: datetime, placa: str, semente: str, firmware: str) -> dict:
    """`linhas`: listas na ordem de CHAVES."""
    duty_id, medindo, dormindo = DUTY[duty]
    return {
        "configHeader": {
            "dateCreated_ISO": iso(inicio), "appVersion": "1.0.0",
            "boardType": "ugv_amr_vespa_1x",  # placa própria: a documentação aceita outros tipos
            "boardMode": "burn_in" if duty == "5_10" else "heater_profile_exploration",
            "boardLayout": "grouped",
        },
        "configBody": {
            "heaterProfiles": [{"id": "heater_354", "timeBase": 140, "temperatureTimeVectors": HP_354}],
            "dutyCycleProfiles": [{"id": duty_id, "numberScanningCycles": medindo,
                                   "numberSleepingCycles": dormindo}],
            "sensorConfigurations": [{"sensorIndex": 0, "heaterProfile": "heater_354",
                                      "dutyCycleProfile": duty_id}],
        },
        "rawDataHeader": _cabecalho(inicio, placa, semente, firmware),
        "rawDataBody": {"dataColumns": COLUNAS, "dataBlock": linhas},
    }


def monta_rotulos(classe: str, descricao: str, inicio: datetime, placa: str, semente: str,
                  firmware: str) -> dict:
    cab = _cabecalho(inicio, placa, semente, firmware)
    del cab["counterFileLimit"]
    return {"labelInfoHeader": cab, "labelInformation": [
        {"labelTag": 0, "labelName": "Initial", "labelDescription": "Standard label for no label has been set"},
        {"labelTag": 1, "labelName": classe, "labelDescription": descricao},
    ]}


def grava_json(destino: Path, conteudo: dict) -> None:
    """Grava por inteiro num temporário e troca: uma interrupção não deixa arquivo pela metade."""
    temporario = destino.with_name(destino.name + ".tmp")
    temporario.write_text(json.dumps(conteudo, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(temporario, destino)


def le(arquivo: Path) -> tuple[dict, list[dict], dict[int, str]]:
    """Retorna (documento, linhas como dicionários, nomes dos rótulos)."""
    doc = json.loads(Path(arquivo).read_text(encoding="utf-8-sig"))
    corpo = doc["rawDataBody"]
    chaves = [c["key"] for c in corpo["dataColumns"]]
    faltam = set(CHAVES) - set(chaves)
    if faltam:
        raise ValueError(f"{arquivo}: colunas ausentes: {sorted(faltam)}")
    linhas = [dict(zip(chaves, linha)) for linha in corpo["dataBlock"]]
    rotulos = {}
    info = Path(arquivo).with_suffix(".bmelabelinfo")
    if info.exists():
        for r in json.loads(info.read_text(encoding="utf-8-sig"))["labelInformation"]:
            rotulos[int(r["labelTag"])] = r["labelName"]
    return doc, linhas, rotulos


def ciclos(linhas: list[dict]) -> list[list[dict]]:
    """Ciclos completos (passos 0..9 em ordem, sem erro), separados por sensor."""
    abertos: dict[int, list[dict]] = {}
    prontos = []
    for linha in linhas:
        s, passo = int(linha["sensor_index"]), int(linha["heater_profile_step_index"])
        ciclo = abertos.get(s, [])
        if int(linha["error_code"]) not in (0, 2) or not linha["scanning_enabled"]:
            abertos[s] = []
            continue
        if passo == 0:
            ciclo = [linha]
        elif ciclo and passo == len(ciclo) and int(linha["error_code"]) == 0:
            ciclo.append(linha)
        else:
            ciclo = []
        if len(ciclo) == 10:
            prontos.append(ciclo)
            ciclo = []
        abertos[s] = ciclo
    return prontos


def nome_seguro(texto: str) -> str:
    return re.sub(r"[^\w.-]+", "_", texto).strip("_.") or "sem_nome"
