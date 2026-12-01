"""Coleta o BME688 do robô no perfil HP-354 e grava .bmerawdata + .bmelabelinfo para o BME AI-Studio.

    python collectors/coletar_hp354.py "ar limpo" --minutos 60
    python collectors/coletar_hp354.py "alcool" --minutos 20 --continuo

Padrão RDC-5-10 (54 s medindo, 108 s dormindo). --continuo mede sem parar (3 vezes mais ciclos).
Ctrl+C encerra e mantém o que já foi gravado. A senha é lida de segredos.h e nunca é mostrada.
Durante a coleta o painel só atualiza o gás a cada ciclo e o índice do ar fica indisponível.
"""
import argparse
import base64
import http.client
import json
import re
import secrets
import string
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

RAIZ = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmerawdata as bme  # noqa: E402

LOTE = 24  # linhas por resposta da placa


class Placa:
    def __init__(self, host: str, segredos: Path):
        achado = re.search(r'^\s*#define\s+ADMIN_SENHA\s+"(.*)"', segredos.read_text(encoding="utf-8"), re.M)
        if not achado:
            raise SystemExit(f"ADMIN_SENHA não encontrada em {segredos}")
        chave = base64.b64encode(f"ugv_amr:{achado.group(1)}".encode()).decode()
        self.host, self.auth = host, {"Authorization": "Basic " + chave}

    def pede(self, rota: str, dados: dict | None = None) -> bytes:
        c = http.client.HTTPConnection(self.host, timeout=4)
        try:
            if dados is None:
                c.request("GET", rota, headers=self.auth)
            else:
                c.request("POST", rota, body=urlencode(dados), headers={
                    **self.auth, "X-UGV-AMR": "1", "Content-Type": "application/x-www-form-urlencoded"})
            r = c.getresponse()
            corpo = r.read()
            if r.status == 404 and rota.startswith("/api/bme/"):
                raise SystemExit("A placa não tem a coleta HP-354: grave o firmware novo antes.")
            if r.status != 200:
                raise ConnectionError(f"{rota}: HTTP {r.status}")
            return corpo
        finally:
            c.close()

    def linhas(self, desde: int) -> dict:
        return json.loads(self.pede(f"/api/bme/linhas?desde={desde}"))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("classe", help="o que está na frente do sensor, por exemplo \"ar limpo\"")
    ap.add_argument("--minutos", type=float, default=60)
    ap.add_argument("--continuo", action="store_true", help="RDC-1-0 em vez de RDC-5-10")
    ap.add_argument("--nota", default="", help="observação (local, distância, recipiente...)")
    ap.add_argument("--host", default="192.168.0.213")
    ap.add_argument("--saida", type=Path, default=RAIZ / "BME688" / "coletas")
    ap.add_argument("--segredos", type=Path, default=RAIZ / "Firmwares" / "UGV_AMR" / "segredos.h")
    a = ap.parse_args()

    placa = Placa(a.host, a.segredos)
    duty, modo = ("1_0", 1) if a.continuo else ("5_10", 2)
    firmware = json.loads(placa.pede("/api/estado"))["versao"]
    anterior = placa.linhas(0)
    if anterior["modo"]:
        raise SystemExit("Já existe uma coleta em andamento. Espere terminar ou desligue-a antes.")

    pasta = a.saida / bme.nome_seguro(a.classe)
    pasta.mkdir(parents=True, exist_ok=True)
    semente = "".join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(16))
    inicio = datetime.now(timezone.utc)
    linhas: list = []
    arquivo = None
    perdidas = 0

    def salva(id_placa: str) -> None:
        nonlocal arquivo
        if not linhas:
            return
        if arquivo is None:
            arquivo = pasta / (bme.nome_base(inicio, id_placa, semente) + ".bmerawdata")
            bme.grava_json(arquivo.with_suffix(".bmelabelinfo"),
                           bme.monta_rotulos(a.classe, a.nota, inicio, id_placa, semente, firmware))
        bme.grava_json(arquivo, bme.monta(linhas, duty, inicio, id_placa, semente, firmware))

    placa.pede("/api/bme/coleta", {"modo": modo})
    id_placa = anterior["placa"]
    try:
        limite = time.monotonic() + 20
        while True:
            r = placa.linhas(0)
            if r["modo"] == modo and r["sessao"] != anterior["sessao"]:
                break
            if time.monotonic() > limite:
                raise SystemExit("A placa não iniciou a coleta: confira o BME688.")
            time.sleep(0.5)
        sessao, desde = r["sessao"], 0
        relogio = time.time() - r["agora"] / 1000  # hora do PC em que a placa ligou; fixa na coleta
        fim = time.monotonic() + a.minutos * 60
        proximo_salvar = proximo_aviso = 0.0
        print(f"Coletando \"{a.classe}\" por {a.minutos:g} min (RDC-{duty.replace('_', '-')}). Ctrl+C encerra.",
              flush=True)
        while time.monotonic() < fim:
            try:
                r = placa.linhas(desde)
            except (OSError, ConnectionError, json.JSONDecodeError, http.client.HTTPException) as erro:
                print(f"  sem resposta da placa ({type(erro).__name__}); tentando de novo", flush=True)
                time.sleep(3)
                continue
            if r["sessao"] != sessao or r["modo"] != modo:
                print("A placa reiniciou ou a coleta foi desligada; encerrando.")
                break
            for seq, t_ms, ciclo, passo, temp, pres, umid, gas in r["l"]:
                if seq < desde:
                    continue
                erro = 0
                if seq > desde:
                    perdidas += seq - desde
                    erro = 2  # perda de dados
                linhas.append([0, r["sensor"], t_ms, int(relogio + t_ms / 1000), temp, pres, umid, gas,
                               passo, 1, ciclo, 1, erro])
                desde = seq + 1
            agora = time.monotonic()
            if agora >= proximo_salvar:
                salva(id_placa)
                proximo_salvar = agora + 20
            if linhas and agora >= proximo_aviso:
                u = linhas[-1]
                print(f"  {len(linhas)} linhas | gás {u[7] / 1000:.1f} kohm no passo {u[8]} | "
                      f"{u[4]:.1f} °C {u[6]:.0f} %UR", flush=True)
                proximo_aviso = agora + 60
            if len(r["l"]) < LOTE:
                time.sleep(2)
    except KeyboardInterrupt:
        print("Interrompido.")
    finally:
        salva(id_placa)
        for _ in range(5):
            try:
                placa.pede("/api/bme/coleta", {"modo": 0})
                break
            except (OSError, ConnectionError, http.client.HTTPException):
                time.sleep(1)
        else:
            print("Não consegui desligar a coleta; a placa desliga sozinha em 10 min sem leitura.")

    if not linhas:
        print("Nenhuma linha recebida.")
        return 1
    _, dados, _ = bme.le(arquivo)
    completos = bme.ciclos(dados)
    piso = sum(d["resistance_gassensor"] <= bme.PISO_OHM for d in dados) / len(dados)
    print(f"{arquivo}\n{len(dados)} linhas, {len(completos)} ciclos completos, {perdidas} linhas perdidas, "
          f"{100 * piso:.0f} % no piso do sensor.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
