r"""Compara sorteio e trecho contínuo fora do treino nos conjuntos CoffeePow-4 e Aroma-7 (Zenodo 15425922, MIT).

    python avalia_polimi.py ..\..\..\BME688\zenodo-15425922\CoffeePow-4.csv ..\..\..\BME688\zenodo-15425922\Aroma-7.csv

Cada classe é um único bloco no arquivo e não há coluna de sensor ou gravação: "trecho fora" separa
quintos de cada bloco e ainda é um teste mais fácil que "gravação nova".
"""
import csv, sys
import numpy as np
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import balanced_accuracy_score as bac, recall_score
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

modelos = {"extra": lambda: ExtraTreesClassifier(200, class_weight="balanced", random_state=0, n_jobs=-1),
           "svm": lambda: make_pipeline(StandardScaler(), SVC(C=10, class_weight="balanced"))}
for f in sys.argv[1:]:
    r = list(csv.reader(open(f, encoding="utf-8-sig")))[1:]
    v = np.array([float(a) for a, _ in r]); l = np.array([int(b) for _, b in r])
    n = len(v) // 10
    g = np.log10(v[:n * 10].reshape(n, 10)); y = l[9:n * 10:10]
    X = {"nivel+formato": np.c_[g, g - g.mean(1, keepdims=True)], "so formato": g - g.mean(1, keepdims=True)}
    pos = np.zeros(n)  # posição relativa (0..1) da sequência dentro do bloco da classe
    for c in np.unique(y):
        i = np.where(y == c)[0]; pos[i] = np.arange(len(i)) / len(i)
    sorteio = [te for _, te in StratifiedKFold(5, shuffle=True, random_state=0).split(g, y)]
    bloco = [np.where((pos >= k / 5) & (pos < (k + 1) / 5))[0] for k in range(5)]
    print("==", f.split("/")[-1], n, "sequências,", len(set(y)), "classes")
    for atr, F in X.items():
        for nome, m in modelos.items():
            linha = f"{atr:14} {nome:5}"
            for rot, dobras in (("sorteio", sorteio), ("trecho contínuo fora", bloco)):
                p = np.empty_like(y); notas = []
                for te in dobras:
                    tr = np.setdiff1d(np.arange(n), te)
                    p[te] = m().fit(F[tr], y[tr]).predict(F[te])
                    notas.append(bac(y[te], p[te]))
                linha += f" | {rot}: {100 * bac(y, p):.1f} % (dobras {100 * min(notas):.0f}-{100 * max(notas):.0f})"
                if rot != "sorteio" and nome == "extra" and atr == "nivel+formato":
                    linha += " por classe " + str([int(round(100 * x)) for x in recall_score(y, p, average=None)])
            print(linha, flush=True)
