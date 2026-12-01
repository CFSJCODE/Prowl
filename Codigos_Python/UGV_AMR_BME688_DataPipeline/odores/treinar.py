"""Avalia com honestidade e treina o classificador de odores.

    python treinar.py

A nota que vale é "gravação inteira fora do treino". O sorteio aleatório aparece só para mostrar o
quanto engana: matrizes vizinhas da mesma gravação são quase iguais.
Salva o modelo e o relatório em BME688/modelos (não versionados).
"""
import json
import time

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import ExtraTreesClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, confusion_matrix
from sklearn.model_selection import LeaveOneGroupOut, StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

from dados import DADOS, RAIZ, atributos, carrega

SAIDA = RAIZ / "BME688" / "modelos"
MODELOS = {
    "floresta": lambda: RandomForestClassifier(200, random_state=0, n_jobs=-1),
    "extra": lambda: ExtraTreesClassifier(200, random_state=0, n_jobs=-1),
    "logistica": lambda: make_pipeline(StandardScaler(), LogisticRegression(max_iter=5000)),
    "svm": lambda: make_pipeline(StandardScaler(), SVC(C=3, probability=True, random_state=0)),
}


def preve(F, y, divisoes, modelo):
    classes = np.unique(y)
    prob = np.zeros((len(y), len(classes)))
    for tr, te in divisoes:
        m = modelo().fit(F[tr], y[tr])
        prob[np.ix_(te, np.searchsorted(classes, m.classes_))] = m.predict_proba(F[te])
    return classes, prob


def main():
    d = carrega()
    X, y, g, s = d["X"], d["classe"], d["gravacao"], d["sensor"]
    print(f"{len(y)} matrizes ({len(d['repetidos'])} repetidas descartadas), {len(set(g))} gravações, "
          f"{len(set(s))} sensores", flush=True)
    por_gravacao = list(LeaveOneGroupOut().split(X, y, g))
    por_sensor = list(LeaveOneGroupOut().split(X, y, s))
    resultados = []
    for tipo in ("nivel", "formato", "passos"):
        F = atributos(X, tipo)
        for nome, modelo in MODELOS.items():
            ini = time.time()
            classes, prob = preve(F, y, por_gravacao, modelo)
            p = classes[prob.argmax(1)]
            certas = sum(int(np.bincount(np.searchsorted(classes, p[g == k]), minlength=len(classes)).argmax()
                             == np.searchsorted(classes, y[g == k][0])) for k in np.unique(g))
            _, ps = preve(F, y, por_sensor, modelo)
            r = {"atributos": tipo, "modelo": nome,
                 "gravacao_fora": round(100 * balanced_accuracy_score(y, p), 1),
                 "gravacoes_certas_por_maioria": f"{certas}/{len(set(g))}",
                 "sensor_fora": round(100 * balanced_accuracy_score(y, classes[ps.argmax(1)]), 1)}
            resultados.append(r)
            print(r, f"({time.time() - ini:.0f} s)", flush=True)
    melhor = max(resultados, key=lambda r: r["gravacao_fora"])
    F = atributos(X, melhor["atributos"])
    modelo = MODELOS[melhor["modelo"]]
    classes, prob = preve(F, y, por_gravacao, modelo)
    p, conf = classes[prob.argmax(1)], prob.max(1)
    _, pa = preve(F, y, list(StratifiedKFold(5, shuffle=True, random_state=0).split(F, y)), modelo)
    limiares = []
    for lim in (0.0, 0.5, 0.6, 0.7, 0.8, 0.9):
        q = conf >= lim
        limiares.append({"confianca_minima": lim, "responde_pct": round(100 * float(q.mean()), 1),
                         "acerto_quando_responde_pct": round(100 * float((p[q] == y[q]).mean()), 1) if q.any() else None})
    relatorio = {
        "dados": str(DADOS), "matrizes": len(y), "repetidas_descartadas": len(d["repetidos"]),
        "gravacoes": len(set(g)), "comparacao": resultados, "escolhido": melhor,
        "aviso": "o escolhido foi o melhor desta mesma comparação: a nota dele é levemente otimista",
        "sorteio_aleatorio_pct": round(100 * balanced_accuracy_score(y, classes[pa.argmax(1)]), 1),
        "acerto_por_classe_pct": {str(c): round(100 * float((p[y == c] == c).mean()), 1) for c in classes},
        "confusao_linhas_verdade": {"classes": classes.tolist(), "matriz": confusion_matrix(y, p, labels=classes).tolist()},
        "limiares": limiares, "sklearn": sklearn.__version__,
    }
    SAIDA.mkdir(parents=True, exist_ok=True)
    joblib.dump({"modelo": modelo().fit(F, y), "atributos": melhor["atributos"], "sklearn": sklearn.__version__},
                SAIDA / "odores.joblib", compress=3)
    (SAIDA / "relatorio.json").write_text(json.dumps(relatorio, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: relatorio[k] for k in ("escolhido", "sorteio_aleatorio_pct", "acerto_por_classe_pct",
                                                "limiares", "confusao_linhas_verdade")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
