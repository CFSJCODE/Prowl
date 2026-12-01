"""Mapeia o ambiente pelo Wi-Fi e, com --mover, dirige o robô desviando por antecipação.

    python explorar.py --minutos 3            # só mapeia (dirija pelo painel, se quiser)
    python explorar.py --minutos 3 --mover    # o programa dirige (alguém precisa estar olhando)

Para parar: PARAR no painel, botão da placa, Ctrl+C ou criar o arquivo build/mapeamento/PARAR.
Com --mover o painel deve ficar fechado ou como observador, para não disputar os comandos.
O robô usa o modo "assistido": a placa continua freando por conta própria como segunda proteção.
O LiDAR só enxerga na altura dele: degraus, beiradas e objetos baixos não aparecem.
"""
import argparse
import base64
import http.client
import json
import math
import re
import struct
import sys
import threading
import time
from pathlib import Path
from urllib.parse import urlencode

import numpy as np

from navegador import Navegador

RAIZ = Path(__file__).resolve().parents[2]
SAIDA = RAIZ / "build" / "mapeamento"


class Fim(Exception):
    pass


class Placa:
    def __init__(self, host):
        self.host = host
        senha = "simulador"
        if not host.startswith("127.0.0.1"):
            texto = (RAIZ / "Firmwares/UGV_AMR/segredos.h").read_text(encoding="utf-8")
            senha = re.search(r'^\s*#define\s+ADMIN_SENHA\s+"(.*)"', texto, re.M).group(1)
        self._auth = {"Authorization": "Basic " + base64.b64encode(f"ugv_amr:{senha}".encode()).decode()}

    def pede(self, rota, dados=None, prazo=1.0):
        c = http.client.HTTPConnection(self.host, timeout=prazo)
        try:
            if dados is None:
                c.request("GET", rota, headers=self._auth)
            else:
                c.request("POST", rota, body=urlencode(dados), headers={
                    **self._auth, "X-UGV-AMR": "1", "Content-Type": "application/x-www-form-urlencoded"})
            r = c.getresponse()
            corpo = r.read()
            if r.status != 200:
                raise Fim(f"{rota}: HTTP {r.status}")
            return corpo
        finally:
            c.close()

    def json(self, rota, prazo=3.0):
        return json.loads(self.pede(rota, prazo=prazo))

    def volta(self):
        b = self.pede("/api/pontos")
        magica, numero, t_ms, _, _, n = struct.unpack_from("<4sIIhhH", b, 0)
        if magica != b"LDP1" or len(b) != 18 + 5 * n:
            raise Fim("resposta de /api/pontos inesperada (firmware sem leitura completa?)")
        v = np.frombuffer(b, np.dtype([("a", "<u2"), ("d", "<u2"), ("i", "u1")]), count=n, offset=18)
        return numero, t_ms / 1000.0, v["a"] / 100.0, v["d"].astype(float), v["i"].astype(float)

    def parar(self):
        for _ in range(15):
            try:
                self.pede("/api/parar", {}, prazo=0.5)
                return True
            except Exception:
                time.sleep(0.1)
        return False


class Comandante(threading.Thread):
    """Repete o último comando a 10 Hz. Se o planejador atrasar, manda parar."""

    def __init__(self, placa):
        super().__init__(daemon=True)
        self.placa = placa
        self.cmd, self.validade = (0, 0), 0.0
        self.estado, self.falhas, self.erro = None, 0, None
        self.fim = threading.Event()
        self.t_ok, self.lacunas = time.monotonic(), []

    def maior_lacuna(self, janela=2.0):
        """Maior intervalo sem comando entregue nos últimos `janela` segundos."""
        agora = time.monotonic()
        return max([agora - self.t_ok] + [d for t, d in self.lacunas if agora - t <= janela])

    def define(self, cmd):
        self.cmd, self.validade = cmd, time.monotonic() + 0.45

    def run(self):
        while not self.fim.is_set():
            ini = time.monotonic()
            v, w = self.cmd if ini < self.validade else (0, 0)
            try:
                r = self.placa.pede("/api/comando", {"v": v, "w": w}, prazo=0.4)
                self.falhas = 0
                agora = time.monotonic()
                self.lacunas = (self.lacunas + [(agora, agora - self.t_ok)])[-40:]
                self.t_ok = agora
                try:
                    self.estado = json.loads(r)
                except ValueError:
                    self.estado = self.placa.json("/api/estado", prazo=0.4)
            except Fim as e:
                self.erro = str(e)
            except OSError:
                self.falhas += 1   # a própria placa desarma em 0,5 s sem comando
            self.fim.wait(max(0.0, 0.1 - (time.monotonic() - ini)))


def confere(e, mover, historico=[]):
    if e["lidar"]["erro"]:
        raise Fim(f"LiDAR com erro {e['lidar']['erro']}")
    # em 30/11 a rotação caiu por instantes a 1795 graus/s (5 Hz): só para se persistir
    historico.append(not 1440 <= e["lidar"]["dps"] <= 2700)
    del historico[:-8]
    if len(historico) >= 8 and all(historico):
        raise Fim(f"LiDAR longe dos 6 Hz ({e['lidar']['dps']} graus/s)")
    if mover and not 6700 <= e["vbat"] <= 8600:
        raise Fim(f"bateria em {e['vbat']} mV: não movo")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="192.168.0.213")
    ap.add_argument("--minutos", type=float, default=3.0, help="0 = sem limite de tempo")
    ap.add_argument("--mover", action="store_true")
    ap.add_argument("--saida", type=Path, default=SAIDA)
    a = ap.parse_args()
    a.saida.mkdir(parents=True, exist_ok=True)
    parar_arq = a.saida / "PARAR"
    parar_arq.unlink(missing_ok=True)
    pasta = a.saida / time.strftime("%Y%m%d-%H%M%S")
    pasta.mkdir()

    placa = Placa(a.host)
    nav = Navegador()
    com, motivo, armado, offset = None, "tempo esgotado", False, 0
    registro = open(pasta / "registro.jsonl", "w", encoding="utf-8")
    cruas = []                       # voltas do LiDAR para reprocessar depois, sem mover o robô
    perdido_desde = None
    try:
        e = placa.json("/api/estado", prazo=8)
        aj = placa.json("/api/ajustes", prazo=8)
        confere(e, a.mover)
        if a.mover:
            if not e["parado"]:
                raise Fim("o robô já está armado por outro controle: pare-o no painel primeiro")
            if aj.get("modo_sport"):
                raise Fim("modo sport ligado (até 8,4 V): desligue antes de explorar")
        offset, invertido = aj["lidar_offset"], bool(aj.get("lidar_invertido"))
        nav.cfg.curva = aj.get("curva_pct", 70) / 100.0
        ultima, t_nova, t_img, t_palpite, anulados = None, time.monotonic(), 0.0, 0.0, []
        dps, t_armado, parado_motor = e["lidar"]["dps"], 0.0, None
        if a.mover:
            placa.pede("/api/modo", {"m": "assistido"})
            time.sleep(0.15)
            placa.pede("/api/comando", {"v": 0, "w": 0})
            placa.pede("/api/armar", {})
            armado, t_armado = True, time.monotonic()
            com = Comandante(placa)
            com.start()
        inicio = time.monotonic()
        while not a.minutos or time.monotonic() - inicio < a.minutos * 60:
            agora = time.monotonic()
            if parar_arq.exists():
                raise Fim("arquivo PARAR encontrado")
            if com:
                if com.erro:
                    raise Fim(com.erro)
                e = com.estado or e
                if agora - t_armado > 0.7 and com.estado:
                    if e["parado"]:
                        lacuna = com.maior_lacuna()
                        causa = e.get("aviso") or (f"a rede ficou {lacuna:.1f} s sem entregar comando" if lacuna > 0.45
                                                   else "painel ou botão")
                        raise Fim("o robô foi parado: " + causa)
                    if e["modo"] != "assistido":
                        raise Fim("outro controle trocou o modo")
                    dps = e["lidar"]["dps"] or dps
            try:
                numero, t_placa, ang, dist, inten = placa.volta()
            except OSError:
                numero = ultima
            if numero == ultima:
                if com and agora - t_nova > 0.6:   # sem rede ou sem LiDAR: espera, sem desarmar
                    com.define((0, 0))
                time.sleep(0.03)
                continue
            ultima, t_nova = numero, agora
            cruas.append((t_placa, dps, ang.astype(np.float32), dist.astype(np.uint16), inten.astype(np.uint8)))
            cmd = nav.passo(t_placa, ang, dist, inten, offset, invertido, periodo=360.0 / max(dps, 700))
            if nav.perdidas >= 2 or nav.fracas >= 12:
                perdido_desde = perdido_desde or agora
                if a.mover and agora - perdido_desde > 8:
                    nav.imagem(pasta / f"mapa-antes-{nav.voltas}.png")
                    cfg, nav, perdido_desde = nav.cfg, Navegador(nav.cfg), None   # mapa novo e segue
                    print("posição perdida: começo um mapa novo", flush=True)
            else:
                perdido_desde = None
            if not a.mover:
                if agora - t_palpite > 0.5:
                    t_palpite = agora
                    try:
                        e = placa.json("/api/estado", prazo=0.8)
                        dps = e["lidar"]["dps"] or dps
                        confere(e, False)
                    except OSError:
                        pass
                # dirigido por outra pessoa: o comando dos motores serve de palpite
                cmd = (0, 0)
                nav.cmd = (int((e["esq"] + e["dir"]) / 2), int((e["esq"] - e["dir"]) / 2))
            else:
                com.define(cmd)
                # a placa segurou o movimento (obstáculo): o planejador deve escolher outra saída
                saida_placa = com.estado and (com.estado["esq"] or com.estado["dir"])
                # com o caminho livre a placa não tem por que segurar um avanço: outro controle está
                # enviando "parado" por cima (painel aberto no papel de comando)
                if cmd[0] > 0 and com.estado and com.estado.get("livre", 0) > 700:
                    anulados = (anulados + [not saida_placa])[-15:]
                    if len(anulados) == 15 and sum(anulados) >= 8:
                        print("outro controle está anulando os comandos: feche o painel ou use o papel observador", flush=True)
                        anulados = []
                if cmd[0] > 0 and not saida_placa and com.estado and com.estado.get("livre", 0) > 700:
                    parado_motor = None   # não é obstáculo: não vetar o movimento
                elif cmd != (0, 0) and not saida_placa:
                    parado_motor = parado_motor or agora
                    if agora - parado_motor > 0.9:
                        nav.veta(cmd, t_placa + 4.0)
                        parado_motor = None
                else:
                    parado_motor = None
            registro.write(json.dumps({"t": t_placa, "cmd": cmd, "pose": [round(float(x), 3) for x in nav.pose],
                                       "motivo": nav.motivo, "area": round(nav.area_livre_m2(), 2),
                                       "placa": [e.get("esq"), e.get("dir"), e.get("livre")],
                                       "casamento": nav.qualidade,
                                       "vbat": e["vbat"]}, ensure_ascii=False) + "\n")
            if agora - t_img > 2.0:
                t_img = agora
                nav.imagem(a.saida / "atual.png")
                print(f"{agora - inicio:5.0f} s  área {nav.area_livre_m2():5.1f} m2  {cmd}  {nav.motivo}", flush=True)
    except Fim as erro:
        motivo = str(erro)
    except KeyboardInterrupt:
        motivo = "interrompido pelo teclado"
    except OSError as erro:
        motivo = f"sem comunicação com a placa ({type(erro).__name__})"
    finally:
        if com:
            com.fim.set()
            com.join(1.5)
        if armado:
            if placa.parar():
                try:
                    placa.pede("/api/modo", {"m": "manual"})
                except Exception:
                    pass
            else:
                print("ATENÇÃO: a parada não foi confirmada; use o botão da placa")
        registro.close()
        if cruas:
            np.savez_compressed(pasta / "voltas.npz", t=[c[0] for c in cruas], dps=[c[1] for c in cruas],
                                n=[len(c[2]) for c in cruas], ang=np.concatenate([c[2] for c in cruas]),
                                dist=np.concatenate([c[3] for c in cruas]),
                                intensidade=np.concatenate([c[4] for c in cruas]), offset=offset)
        resumo = {"motivo": motivo, "voltas": nav.voltas, "area_livre_m2": round(nav.area_livre_m2(), 2),
                  "desvios_antecipados": nav.desvios,
                  "distancia_m": round(sum(math.dist(p, q) for p, q in zip(nav.trajeto, nav.trajeto[1:])) / 1000, 2),
                  "pasta": str(pasta)}
        if nav.voltas:
            nav.imagem(pasta / "mapa.png")
            np.savez_compressed(pasta / "mapa.npz", grade=nav.mapa.grade, pose=nav.pose, trajeto=np.array(nav.trajeto),
                                celula=nav.cfg.celula)
        (pasta / "resumo.json").write_text(json.dumps(resumo, ensure_ascii=False, indent=1), encoding="utf-8")
        print(json.dumps(resumo, ensure_ascii=False))
    return 0 if motivo == "tempo esgotado" else 2


if __name__ == "__main__":
    sys.exit(main())
