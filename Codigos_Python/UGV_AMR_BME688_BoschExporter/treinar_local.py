"""Resume arquivos .bmerawdata e avalia um classificador local, sem o AI-Studio.

    python treinar_local.py ..\\..\\BME688\\coletas
    python treinar_local.py pasta_de_um_projeto --classe-por pasta

A nota vem de "gravação inteira fora do treino": por isso cada classe precisa de pelo menos 2 gravações
feitas em momentos diferentes. Ciclos vizinhos da mesma gravação são quase iguais e enganam.
"""
import argparse
from collections import Counter
from pathlib import Path

import numpy as np

import bmerawdata as bme


def carrega(pastas: list[Path], classe_por: str):
    X, y, grupos, resumo = [], [], [], []
    arquivos = sorted({f for p in pastas for f in ([p] if p.is_file() else p.rglob("*.bmerawdata"))})
    for arquivo in arquivos:
        try:
            _, linhas, rotulos = bme.le(arquivo)
        except (ValueError, KeyError, OSError) as erro:
            print(f"{arquivo.name}: ignorado, não é um .bmerawdata legível ({type(erro).__name__})")
            continue
        completos = bme.ciclos(linhas)
        nomes = Counter()
        for ciclo in completos:
            etiqueta = int(ciclo[-1]["label_tag"])
            if classe_por == "pasta":
                nome = arquivo.parent.name
            elif etiqueta and etiqueta in rotulos:
                nome = rotulos[etiqueta]
            else:
                continue  # sem rótulo
            gas = np.log10([max(float(l["resistance_gassensor"]), 1.0) for l in ciclo])
            X.append(np.r_[gas, gas - gas.mean()])  # nível e formato da curva
            y.append(nome)
            grupos.append(str(arquivo))
            nomes[nome] += 1
        piso = np.mean([float(l["resistance_gassensor"]) <= bme.PISO_OHM for l in linhas]) if linhas else 0
        resumo.append((arquivo.name, len(linhas), len(completos), dict(nomes), piso))
    return np.array(X), np.array(y), np.array(grupos), resumo


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pastas", nargs="+", type=Path)
    ap.add_argument("--classe-por", choices=("rotulo", "pasta"), default="rotulo")
    a = ap.parse_args()
    X, y, grupos, resumo = carrega(a.pastas, a.classe_por)
    if not resumo:
        raise SystemExit("nenhum .bmerawdata legível")
    for nome, linhas, completos, classes, piso in resumo:
        print(f"{nome}: {linhas} linhas, {completos} ciclos, {100 * piso:.0f} % no piso, {classes}")
    if not len(y):
        raise SystemExit("nenhum ciclo rotulado")
    print("\nciclos por classe:", dict(Counter(y.tolist())))
    gravacoes = {c: len(set(grupos[y == c])) for c in sorted(set(y.tolist()))}
    print("gravações por classe:", gravacoes)
    if len(gravacoes) < 2 or min(gravacoes.values()) < 2:
        print("Sem nota: são necessárias 2 ou mais classes, cada uma com 2 ou mais gravações.")
        return 0

    from sklearn.ensemble import ExtraTreesClassifier
    from sklearn.metrics import balanced_accuracy_score, confusion_matrix
    from sklearn.model_selection import LeaveOneGroupOut
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from sklearn.svm import SVC

    modelos = {"extra": lambda: ExtraTreesClassifier(200, class_weight="balanced", random_state=0, n_jobs=-1),
               "svm": lambda: make_pipeline(StandardScaler(), SVC(C=3, class_weight="balanced"))}
    classes = sorted(gravacoes)
    for nome, modelo in modelos.items():
        previsto = y.copy()
        for treino, teste in LeaveOneGroupOut().split(X, y, grupos):
            previsto[teste] = modelo().fit(X[treino], y[treino]).predict(X[teste])
        print(f"\n{nome}: acerto balanceado com a gravação fora do treino = "
              f"{100 * balanced_accuracy_score(y, previsto):.1f} % (chute: {100 / len(classes):.0f} %)")
        print("linhas = verdade, colunas =", classes)
        print(confusion_matrix(y, previsto, labels=classes))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
