"""Leitura do conjunto "BME688 Odours" em BME688/archive (somente leitura).

Cada CSV é uma matriz de 10 passos do aquecedor x 5 ciclos, em ohms. O nome diz
classe, sensor, gravação (sessão) e posição: coffee_1_0_matrix_12.csv.
Origem: Kaggle, laurabasa/bme688-odours; licença não informada: não redistribuir.
"""
import hashlib
import re
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parents[3]
DADOS = RAIZ / "BME688" / "archive"
NOME = re.compile(r"^(.+?)_([0-9]+)(?:_([0-9]+))?_matrix_([0-9]+)[.]csv$")
CABECALHO = "heater_step,cycle_1,cycle_2,cycle_3,cycle_4,cycle_5"
PISO_OHM = 5684.0  # menor valor, repetido milhares de vezes: leitura limitada, não medida


def le_matriz(caminho):
    linhas = Path(caminho).read_text(encoding="utf-8").strip().splitlines()
    if linhas[0].strip() != CABECALHO:
        raise ValueError(f"{caminho}: cabeçalho inesperado")
    a = np.array([linha.split(",") for linha in linhas[1:]], float)
    if a.shape != (10, 6) or not np.isfinite(a).all() or (a[:, 1:] <= 0).any():
        raise ValueError(f"{caminho}: matriz inválida (10 passos x 5 ciclos, ohms positivos)")
    return a[:, 1:]


def carrega(pasta=DADOS, sem_repetidos=True):
    """-> dict com X (n,10,5), classe, sensor, gravacao ('classe/sensor/sessão') e repetidos."""
    X, classe, sensor, grav, vistos, repetidos = [], [], [], [], {}, []
    for p in sorted(Path(pasta).rglob("*.csv")):
        m = NOME.match(p.name)
        if not m:
            raise ValueError(f"nome fora do padrão: {p.name}")
        h = hashlib.sha256(p.read_bytes()).hexdigest()
        if sem_repetidos and h in vistos:
            repetidos.append((p.name, vistos[h]))
            continue
        vistos[h] = p.name
        X.append(le_matriz(p))
        classe.append(m.group(1))
        sensor.append(int(m.group(2)))
        grav.append(f"{m.group(1)}/s{m.group(2)}/{m.group(3) or '-'}")
    if not X:
        raise SystemExit(f"nenhum CSV em {pasta}")
    return {"X": np.array(X), "classe": np.array(classe), "sensor": np.array(sensor),
            "gravacao": np.array(grav), "repetidos": repetidos}


def atributos(X, tipo):
    """X (n,10,5) em ohms -> um vetor por matriz."""
    lg = np.log(X)
    if tipo == "nivel":      # valores (em log): carrega o nível absoluto do sensor
        f = lg
    elif tipo == "formato":  # sem o nível médio da matriz: só a "assinatura"
        f = lg - lg.mean(axis=(1, 2), keepdims=True)
    elif tipo == "passos":   # formato entre passos + evolução entre ciclos
        f = np.concatenate([lg - lg.mean(axis=1, keepdims=True), lg - lg[:, :, :1]], axis=2)
    else:
        raise ValueError(tipo)
    return f.reshape(len(X), -1)
