"""Mundo 2D simulado para testar o navegador antes do robô real. Dados de exemplo, não medições.

    python simulador.py [--segundos 150] [--semente 1] [--png saida.png]
"""
import argparse
import ctypes
import json
import math
import struct
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

import numpy as np

from navegador import Config, Navegador, rot, volta_para_pontos

OFFSET = -105.0


def caixa(x0, y0, x1, y1):
    return [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))]


def mundo(nome):
    if nome == "sala":
        s = caixa(-1200, -1500, 2800, 1500)
        s += caixa(700, -300, 1000, 150) + caixa(1700, 500, 1900, 900) + caixa(300, 700, 420, 820)
        s += caixa(1600, -1000, 2100, -800) + caixa(-600, -800, -450, -650)
    elif nome == "quartos":
        s = caixa(-1000, -1200, 3400, 1800)
        s += [((1200, -1200), (1200, 200)), ((1200, 800), (1200, 1800)), ((2300, 200), (3400, 200))]
        s += caixa(500, -500, 650, -350) + caixa(2000, 900, 2250, 1100) + caixa(100, 900, 500, 1050)
    else:  # aperto: corredor estreito com um beco
        s = caixa(-700, -450, 2600, 450)
        s += caixa(600, -450, 800, -60) + caixa(1500, 60, 1650, 450)
    return np.array(s, float)


class Robo:
    def __init__(self, segmentos, semente=1):
        self.s = segmentos
        self.rng = np.random.default_rng(semente)
        self.pose = np.zeros(3)
        self.cfg = Config()
        self.esc_v = self.rng.uniform(0.8, 1.2)   # o robô real não anda exatamente como o modelo
        self.esc_w = self.rng.uniform(0.75, 1.25)
        self.fila = []
        self.v = self.w = 0.0
        self.colisoes = 0
        self.folga_min = 1e9

    def scan(self, n=660, ang=None):
        if ang is None:
            ang = np.linspace(0, 360, n, endpoint=False) + self.rng.uniform(0, 0.4)
        n = len(ang)
        a = np.radians(ang + OFFSET) + self.pose[2]
        d = np.column_stack([np.cos(a), np.sin(a)])
        p0, p1 = self.s[:, 0], self.s[:, 1]
        e = p1 - p0
        q = p0 - self.pose[:2]
        den = d[:, 0:1] * e[:, 1] - d[:, 1:2] * e[:, 0]
        den = np.where(np.abs(den) < 1e-9, 1e-9, den)
        t = (q[:, 0] * e[:, 1] - q[:, 1] * e[:, 0]) / den
        u = (q[:, 0] * d[:, 1:2] - q[:, 1] * d[:, 0:1]) / den
        t = np.where((t > 0) & (u >= 0) & (u <= 1), t, np.inf)
        r = t.min(1)
        r = r + self.rng.normal(0, 6, n)
        r[(r > 8000) | (r < 100) | ~np.isfinite(r) | (self.rng.random(n) < 0.02)] = 0
        return ang % 360, r, np.full(n, 100.0)

    def volta(self, cmd, dt, partes=6):
        """Anda `dt` com o LiDAR girando: cada trecho da volta é medido de uma pose (distorção real)."""
        ang = np.linspace(0, 360, 660, endpoint=False) + self.rng.uniform(0, 0.4)
        pedacos = np.array_split(ang, partes)
        medidas = []
        self.avanca(cmd, dt, partes, lambda k: medidas.append(self.scan(ang=pedacos[k])))
        return tuple(np.concatenate([m[j] for m in medidas]) for j in range(3))

    def avanca(self, cmd, dt, partes=5, depois=None):
        """Aplica o comando com atraso, rampa e erro de modelo; mede colisões."""
        self.fila.append(cmd)
        v_pc, w_pc = self.fila.pop(0) if len(self.fila) > 1 else (0, 0)
        mm = 0.0 if v_pc == 0 else math.copysign(85 + 1.6 * abs(v_pc), v_pc) * self.esc_v
        if w_pc == 0:
            rad = 0.0
        else:
            base = 28 + 0.5 * abs(w_pc) if v_pc == 0 else 0.7 * abs(w_pc)
            rad = math.copysign(math.radians(base), w_pc) * self.esc_w
        if v_pc and abs(w_pc) * 0.7 > 0.35 * abs(v_pc):
            mm = rad = 0.0   # visto no robô real: curva fechada trava a esteira de dentro
        eixo = np.array(self.cfg.eixo)
        for k in range(partes):
            h = dt / partes
            self.v += (mm - self.v) * min(1.0, h / 0.15)
            self.w += (rad - self.w) * min(1.0, h / 0.12)
            c = self.pose[:2] + rot(self.pose[2]) @ eixo
            self.pose[2] += self.w * h * self.rng.normal(1, 0.05)
            c = c + rot(self.pose[2]) @ np.array([self.v * h * self.rng.normal(1, 0.05), 0])
            self.pose[:2] = c - rot(self.pose[2]) @ eixo
            if depois:
                depois(k)
        f = self.folga()
        self.folga_min = min(self.folga_min, f)
        if f <= 0:
            self.colisoes += 1

    def folga(self):
        """Menor distância (mm) entre a carcaça e as paredes."""
        t = np.linspace(0, 1, 400)[None, :, None]
        p = (self.s[:, 0:1] * (1 - t) + self.s[:, 1:2] * t).reshape(-1, 2)
        p = (p - self.pose[:2]) @ rot(self.pose[2])
        c = np.array([(self.cfg.frente - self.cfg.tras) / 2, 0])
        meio = np.array([(self.cfg.frente + self.cfg.tras) / 2, self.cfg.meia_larg])
        q = np.abs(p - c) - meio
        fora = np.linalg.norm(np.maximum(q, 0), axis=1)
        return float(np.where((q < 0).all(1), q.max(1), fora).min())


def assistencia(dll):
    """A assistência do firmware (assistencia.cpp compilado): devolve f(cmd, ang, dist, intens) -> cmd."""
    f = ctypes.CDLL(str(dll)).assistir_c
    vet = np.ctypeslib.ndpointer(np.float32, flags="C_CONTIGUOUS")
    f.argtypes = [vet, vet, ctypes.c_int, ctypes.c_float, ctypes.c_float, ctypes.c_float, ctypes.c_float, vet]

    def aplica(cmd, ang, r, i):
        pts, _, ok = volta_para_pontos(ang, r, i, OFFSET)
        x, y = (np.ascontiguousarray(pts[ok, k], np.float32) for k in (0, 1))
        saida = np.zeros(2, np.float32)
        f(x, y, len(x), cmd[0] / 100, cmd[1] / 100, 12, 150, saida)
        return (int(round(float(saida[0]) * 100)), int(round(float(saida[1]) * 100)))

    return aplica


def roda(nome, segundos, semente, png=None, verbose=False, assiste=None, giro=None):
    robo = Robo(mundo(nome), semente)
    if giro:
        robo.esc_w = giro
    nav = Navegador()
    dt, t = 1 / 6, 0.0
    erro_max, lento, dist, antes = 0.0, 0.0, 0.0, robo.pose[:2].copy()
    motivos = {}
    presos, parado_desde = 0, None
    ang, r, i = robo.scan()
    while t < segundos:
        ini = time.perf_counter()
        cmd = nav.passo(t, ang, r, i, OFFSET)
        lento = max(lento, time.perf_counter() - ini)
        motivos[nav.motivo] = motivos.get(nav.motivo, 0) + 1
        if assiste:  # como no explorar.py: movimento segurado pela placa por 0,9 s é vetado
            saiu = assiste(cmd, ang, r, i)
            if cmd != (0, 0) and saiu == (0, 0):
                presos += 1
                parado_desde = t if parado_desde is None else parado_desde
                if t - parado_desde > 0.9:
                    nav.veta(cmd, t + 4.0)
                    parado_desde = None
            else:
                parado_desde = None
            cmd = saiu
        ang, r, i = robo.volta(cmd, dt)
        t += dt
        dist += np.linalg.norm(robo.pose[:2] - antes)
        antes = robo.pose[:2].copy()
        erro = np.linalg.norm(robo.pose[:2] - nav.pose[:2])
        erro_max = max(erro_max, erro)
        if verbose and int(t * 6) % 60 == 0:
            print(f"  t={t:5.1f} cmd={cmd} erro={erro:5.0f} folga={robo.folga():5.0f} livre={nav.area_livre_m2():.1f} {nav.motivo}")
    if png:
        nav.imagem(png)
    res = {"mundo": nome, "semente": semente, "andou_m": round(dist / 1000, 1), "area_m2": round(nav.area_livre_m2(), 1),
           "amostras_em_colisao": robo.colisoes, "folga_min_mm": round(robo.folga_min), "erro_pos_max_mm": round(erro_max),
           "erro_pos_final_mm": round(float(erro)), "desvios": nav.desvios, "passo_max_ms": round(lento * 1000)}
    if assiste:
        res["voltas_seguradas_pct"] = round(100 * presos / max(t * 6, 1))
    if verbose:
        print(motivos)
    return res


def servidor(porta, nome, semente):
    """Placa de mentira em tempo real, só em 127.0.0.1."""
    robo = Robo(mundo(nome), semente)
    st = {"modo": "manual", "parado": True, "cmd": (0, 0), "t_cmd": 0.0, "n": 0, "pacote": b""}
    trava = threading.Lock()
    inicio = time.monotonic()

    def fisica():
        antes = time.monotonic()
        while True:
            time.sleep(1 / 6)
            agora = time.monotonic()
            with trava:
                velho = agora - st["t_cmd"] > 0.5   # como na placa: sem comando só segura os motores
                robo.avanca((0, 0) if st["parado"] or velho else st["cmd"], min(agora - antes, 0.3))
                ang, r, i = robo.scan()
                st["n"] += 1
                v = np.zeros(len(r), np.dtype([("a", "<u2"), ("d", "<u2"), ("i", "u1")]))
                v["a"], v["d"], v["i"] = np.round(ang * 100) % 36000, r, i
                st["pacote"] = struct.pack("<4sIIhhH", b"LDP1", st["n"], int((agora - inicio) * 1000), 0, 0, len(r)) + v.tobytes()
            antes = agora

    def estado():
        c = (0, 0) if st["parado"] else st["cmd"]
        return {"modo": st["modo"], "parado": st["parado"], "aviso": "", "vbat": 7800, "esq": c[0] or c[1],
                "dir": c[0] or -c[1], "livre": 1500, "lidar": {"dps": 2160, "erro": 0}, "colisoes": robo.colisoes,
                "folga_min": round(robo.folga_min)}

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def manda(self, corpo):
            if not isinstance(corpo, bytes):
                corpo = json.dumps(corpo).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)

        def do_GET(self):
            with trava:
                if self.path == "/api/pontos":
                    return self.manda(st["pacote"])
                if self.path == "/api/estado":
                    return self.manda(estado())
                return self.manda({"lidar_offset": OFFSET, "lidar_invertido": 0, "modo_sport": 0})

        def do_POST(self):
            d = parse_qs(self.rfile.read(int(self.headers.get("Content-Length", 0))).decode())
            with trava:
                st["t_cmd"] = time.monotonic()
                if self.path == "/api/comando":
                    antes = estado()   # como na placa: a resposta mostra a saída de antes deste comando
                    st["cmd"] = (int(d["v"][0]), int(d["w"][0]))
                    return self.manda(antes)
                elif self.path == "/api/armar":
                    st["parado"], st["cmd"] = False, (0, 0)
                elif self.path == "/api/parar":
                    st["parado"] = True
                elif self.path == "/api/modo":
                    st["modo"], st["parado"] = d["m"][0], True
                self.manda(estado())

    threading.Thread(target=fisica, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", porta), H).serve_forever()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--segundos", type=float, default=150)
    ap.add_argument("--semente", type=int, nargs="*", default=[1, 2, 3])
    ap.add_argument("--mundo", nargs="*", default=["sala", "quartos", "aperto"])
    ap.add_argument("--png")
    ap.add_argument("-v", action="store_true")
    ap.add_argument("--giro", type=float, help="fração da rotação do modelo que o robô consegue (real: ~0,4)")
    ap.add_argument("--assistido", help="assistencia.dll: aplica a trava do firmware aos comandos")
    ap.add_argument("--servidor", type=int, help="imita a API da placa nesta porta (testa explorar.py)")
    a = ap.parse_args()
    if a.servidor:
        servidor(a.servidor, a.mundo[0], a.semente[0])
    ruim = 0
    for m in a.mundo:
        for s in a.semente:
            res = roda(m, a.segundos, s, a.png and a.png.replace(".png", f"-{m}-{s}.png"), a.v,
                       a.assistido and assistencia(a.assistido), a.giro)
            print(res, flush=True)
            ruim += res["amostras_em_colisao"] > 0
    sys.exit(1 if ruim else 0)
