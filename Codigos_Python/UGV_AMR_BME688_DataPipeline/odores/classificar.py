"""Classifica matrizes de 10 passos x 5 ciclos (perfil HP-354) com o modelo treinado.

    python classificar.py arquivo.csv [outro.csv | pasta ...] [--confianca 0.7]

NÃO serve para a telemetria atual do robô, que usa um só passo (320 °C). O modelo conhece apenas
ar, anis, canela, cacau, café e chá: qualquer outro cheiro será forçado numa dessas classes ou
marcado como "não sei". Carregue somente modelos que você mesmo treinou (joblib executa código).
"""
import argparse
from pathlib import Path

import joblib
import numpy as np

from dados import PISO_OHM, RAIZ, atributos, le_matriz


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("entradas", nargs="+", type=Path)
    ap.add_argument("--confianca", type=float, default=0.7)
    a = ap.parse_args()
    arquivos = [f for e in a.entradas for f in (sorted(e.rglob("*.csv")) if e.is_dir() else [e])]
    if not arquivos:
        raise SystemExit("nenhum CSV encontrado")
    pacote = joblib.load(RAIZ / "BME688" / "modelos" / "odores.joblib")
    X = np.array([le_matriz(f) for f in arquivos])
    m = pacote["modelo"]
    prob = m.predict_proba(atributos(X, pacote["atributos"]))
    for f, x, p in zip(arquivos, X, prob):
        i = int(p.argmax())
        nome = m.classes_[i] if p[i] >= a.confianca else "não sei"
        aviso = "  (muitas leituras no piso do sensor)" if (x == PISO_OHM).mean() > 0.2 else ""
        print(f"{f.name}: {nome}  [{m.classes_[i]} {100 * p[i]:.0f}%]{aviso}")
    if len(arquivos) > 1:
        media = prob.mean(axis=0)
        i = int(media.argmax())
        print(f"conjunto ({len(arquivos)} matrizes): {m.classes_[i]} {100 * media[i]:.0f}%")


if __name__ == "__main__":
    main()
