"""Mapeamento e desvio antecipado para o Unmanned Ground Vehicle - Autonomous Mobile Robot.

Núcleo sem rede: recebe uma volta do LiDAR e devolve o comando (v, w) em % para o robô.
O robô não tem odometria: a posição vem do casamento de cada volta com o mapa já feito.

Convenções (mm, graus): no robô x = frente, y = direita, origem no LiDAR; ângulo positivo = horário.
"""
import math
from dataclasses import dataclass

import numpy as np
from scipy import ndimage
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree


@dataclass
class Config:
    # carcaça vista do LiDAR e eixo real de giro (medido nos giros de 30/11)
    frente: float = 129.0
    tras: float = 51.0
    meia_larg: float = 76.0
    eixo: tuple = (16.0, 33.0)
    margem: float = 12.0          # folga em volta da carcaça: pior erro do LiDAR perto do robô
    # mapa
    celula: float = 50.0
    tamanho: int = 360            # células por lado (18 m)
    raio_inflado: float = 121.0   # caminho planejado: do eixo de giro à lateral mais distante (33 + 76) + erro (12)
    raio_conforto: float = 380.0  # abaixo disso o caminho fica mais "caro": passa pelo meio
    # velocidades (% do teto de potência da placa)
    v_cruzeiro: int = 30
    v_lenta: int = 18
    w_giro: int = 25
    w_curva: int = 30
    curva: float = 0.7            # ajuste curva_pct da placa
    # no robô (30/11), com a esteira de dentro abaixo de ~70 % da de fora ele trava em vez de curvar
    queda_max: float = 0.3
    horizonte: float = 1.4        # s de trajetória prevista
    atraso: float = 0.30          # s entre medir e o robô obedecer


def rot(th):
    c, s = math.cos(th), math.sin(th)
    return np.array([[c, -s], [s, c]])


def volta_para_pontos(angulos_graus, dist_mm, intensidade, offset, invertido=False):
    """Volta crua (referencial do sensor) -> pontos no robô, fração do tempo de cada um e máscara válida."""
    a = np.asarray(angulos_graus, float)
    d = np.asarray(dist_mm, float)
    i = np.asarray(intensidade, float)
    if invertido:
        a = 360.0 - a
    a = np.radians(a + offset)
    n = len(d)
    frac = np.arange(n) / max(n - 1, 1)
    ok = (d >= 100) & (d <= 8000) & (i >= 10)
    # ponto distante sem vizinho parecido é leitura espúria (borda de objeto, reflexo)
    viz = np.zeros(n, bool)
    folga = np.maximum(d / 20.0, 40.0)
    for k in (-2, -1, 1, 2):
        viz |= np.roll(ok, k) & (np.abs(np.roll(d, k) - d) <= folga)
    ok &= (d <= 300) | viz
    pts = np.column_stack([d * np.cos(a), d * np.sin(a)])
    return pts, frac, ok


def setores_cegos(angulos_graus, dist_mm, offset, rumo, abertura=30.0, minimo=18.0):
    """Há um vão de `minimo` graus sem nenhum retorno em rumo±abertura? (objeto colado não devolve eco)"""
    h = (np.asarray(angulos_graus) + offset - rumo + 180.0) % 360.0 - 180.0
    h = np.sort(h[(np.asarray(dist_mm) > 0) & (np.abs(h) <= abertura)])
    bordas = np.concatenate([[-abertura], h, [abertura]])
    return bool(np.max(np.diff(bordas)) >= minimo)


class Mapa:
    """Grade de ocupação (para planejar) e pontos por voxel (para localizar)."""

    def __init__(self, cfg):
        self.cfg = cfg
        self.grade = np.zeros((cfg.tamanho, cfg.tamanho), np.float32)  # [linha=y, coluna=x]
        self.voxels = {}
        self._arvore = None

    def indice(self, p):
        i = np.floor(np.asarray(p) / self.cfg.celula).astype(int) + self.cfg.tamanho // 2
        return i

    def centro(self, col, lin):
        return (np.column_stack([col, lin]) - self.cfg.tamanho // 2 + 0.5) * self.cfg.celula

    def integra(self, origem, pts, referencia=True):
        """pts: pontos no mundo vistos do sensor em `origem`.

        `referencia=False` só atualiza a grade: voltas medidas girando rápido não entram na localização.
        """
        n = self.cfg.tamanho
        v = pts - origem
        d = np.linalg.norm(v, axis=1)
        passo = self.cfg.celula * 0.7
        k = np.maximum(((d - self.cfg.celula) / passo).astype(int), 0)
        raio = np.repeat(np.arange(len(d)), k)
        s = (np.arange(k.sum()) - np.repeat(np.cumsum(k) - k, k)) * passo
        livres = origem + v[raio] * (s / d[raio])[:, None]
        il = self.indice(livres)
        il = il[((il >= 0) & (il < n)).all(1)]
        io = self.indice(pts)
        io = io[((io >= 0) & (io < n)).all(1)]
        fl = np.unique(il[:, 1] * n + il[:, 0])
        oc = np.unique(io[:, 1] * n + io[:, 0])
        fl = np.setdiff1d(fl, oc, assume_unique=True)
        g = self.grade.reshape(-1)
        g[fl] -= 0.35
        g[oc] += 0.9
        np.clip(self.grade, -4.0, 4.0, out=self.grade)
        for x, y in (pts if referencia else ()):
            chave = (int(x // 30), int(y // 30))
            q = self.voxels.get(chave)
            if q is None:
                self.voxels[chave] = [x, y, 1]
            elif q[2] < 40:
                q[0] += x
                q[1] += y
                q[2] += 1
        self._arvore = None

    def limpa_fantasmas(self):
        """Tira dos pontos de localização o que a grade já vê como livre (algo que se moveu)."""
        n = self.cfg.tamanho
        for chave, q in list(self.voxels.items()):
            i = self.indice((q[0] / q[2], q[1] / q[2]))
            if (0 <= i).all() and (i < n).all() and self.grade[i[1], i[0]] < -1.0:
                del self.voxels[chave]
        self._arvore = None

    def referencia(self):
        if self._arvore is None:
            q = np.array(list(self.voxels.values()), float)
            p = q[:, :2] / q[:, 2:3]
            arv = cKDTree(p)
            _, viz = arv.query(p, k=min(8, len(p)))
            g = p[viz]
            c = g - g.mean(1, keepdims=True)
            sxx, syy = (c[..., 0] ** 2).sum(1), (c[..., 1] ** 2).sum(1)
            sxy = (c[..., 0] * c[..., 1]).sum(1)
            th = 0.5 * np.arctan2(2 * sxy, sxx - syy)           # direção da reta local
            normais = np.column_stack([-np.sin(th), np.cos(th)])
            espalha = np.linalg.norm(c, axis=2).max(1)
            bom = espalha < 400
            self._arvore = (cKDTree(p[bom]), p[bom], normais[bom]) if bom.sum() > 20 else (arv, p, normais)
        return self._arvore

    def casa(self, pts, previsto):
        """Ajusta a pose (x, y, th) para os pontos do robô caírem sobre o mapa. -> pose, fração, erro."""
        arv, q, nrm = self.referencia()
        x = np.array(previsto, float)
        sig = np.array([70.0, 70.0, math.radians(9)])
        frac, rms = 0.0, 1e9
        for lim in (300, 220, 160, 120, 90, 70, 60, 50, 45, 40, 40, 40):
            R = rot(x[2])
            w_pts = pts @ R.T + x[:2]
            dist, j = arv.query(w_pts, distance_upper_bound=lim)
            ok = np.isfinite(dist)
            if ok.sum() < 40:
                return np.array(previsto, float), 0.0, 1e9
            m, n_, alvo, p = w_pts[ok], nrm[j[ok]], q[j[ok]], pts[ok]
            r = ((m - alvo) * n_).sum(1)
            deriv = p @ np.array([[-math.sin(x[2]), math.cos(x[2])], [-math.cos(x[2]), -math.sin(x[2])]])
            J = np.column_stack([n_[:, 0], n_[:, 1], (deriv * n_).sum(1)])
            peso = 1.0 / (1.0 + (r / 25.0) ** 2) / 25.0 ** 2
            prior = np.diag(1.0 / sig ** 2)
            H = (J * peso[:, None]).T @ J + prior
            g = (J * peso[:, None]).T @ r + prior @ (x - previsto)
            x = x - np.linalg.solve(H, g)
            frac = float(ok.mean())
            rms = float(np.sqrt(np.average(r ** 2, weights=peso)))
        dist, _ = arv.query(pts @ rot(x[2]).T + x[:2])
        return x, float((dist < 70).mean()), rms


def colide(cfg, obst, v_mm, w_rad, horizonte, atual=(0.0, 0.0), dt=0.1, margem=None):
    """Tempo (s) até a carcaça encostar num obstáculo seguindo (v, w); None se não encostar.

    obst: pontos no robô. Pontos já dentro da margem só contam se o movimento os aproximar mais.
    """
    m = cfg.margem if margem is None else margem
    if len(obst) == 0:
        return None
    eixo = np.array(cfg.eixo)
    centro = np.array([(cfg.frente - cfg.tras) / 2, 0.0])
    meio = np.array([(cfg.frente + cfg.tras) / 2 + m, cfg.meia_larg + m])

    def dentro(p):
        return np.min(meio - np.abs(p - centro), axis=1)  # > 0: penetrou (quanto)

    p0 = obst[np.linalg.norm(obst - centro, axis=1) < 750]
    if len(p0) == 0:
        return None
    ini = np.maximum(dentro(p0), 0.0)
    pose = np.zeros(3)  # pose do eixo de giro, no referencial inicial
    t = 0.0
    while t < horizonte - 1e-9:
        t += dt
        pose[2] += w_rad * dt
        pose[:2] += rot(pose[2]) @ np.array([v_mm * dt, 0.0])
        # obstáculo visto do robô deslocado: p' = R(-th) (p - eixo - desl) + eixo
        p = (p0 - eixo - pose[:2]) @ rot(pose[2]) + eixo
        if np.any(dentro(p) > ini + 1.0):
            return t
    return None


class Navegador:
    def __init__(self, cfg=None):
        self.cfg = cfg or Config()
        self.mapa = Mapa(self.cfg)
        self.pose = np.zeros(3)
        self.vel = np.zeros(2)           # (mm/s, rad/s) estimadas
        self.t = None
        self.perdidas = 0
        self.fracas = 0                   # voltas seguidas com casamento ruim
        self.qualidade = (1.0, 0.0)       # fração casada e erro (mm) da última volta
        self.voltas = 0
        self.cmd = (0, 0)
        self.girando = 0
        self.caminho = None
        self.alvo = None
        self.t_plano = -1e9
        self.bloqueados = []             # (xy, até quando)
        self.visitas = np.zeros_like(self.mapa.grade)
        self.trajeto = []
        self.motivo = "iniciando"
        self.desvios = 0
        self.sem_saida_desde = None
        self.progresso = (0.0, np.zeros(2))
        self.k_v, self.k_w = 1.0, 1.0    # correção aprendida do modelo de velocidade
        self.vetos = {}                  # movimento que a placa segurou -> até quando evitar

    @staticmethod
    def _tipo(c):
        v, w = c
        if v:
            return "frente" if v > 0 else "re"
        return "giro+" if w > 0 else "giro-"

    def veta(self, cmd, ate):
        self.vetos[self._tipo(cmd)] = ate
        self.girando = 0

    def curva_possivel(self, v, w):
        """Limita a curva para a esteira de dentro não travar; giro no lugar (v = 0) não muda."""
        if v == 0:
            return v, w
        teto = int(abs(v) * self.cfg.queda_max / max(self.cfg.curva, 0.1))
        return v, int(max(-teto, min(teto, w)))

    # modelo medido em 30/11 (potência % -> mm/s e rad/s)
    def modelo(self, v, w):
        mm = 0.0 if v == 0 else math.copysign(85 + 1.6 * abs(v), v) * self.k_v
        if w == 0:
            return mm, 0.0
        if v == 0:
            rad = math.radians(28 + 0.5 * abs(w)) * self.k_w
        else:
            rad = math.radians(0.7 * abs(w)) * self.k_w
        return mm, math.copysign(rad, w)

    # ------------------------------------------------------------------ localização
    def localiza(self, t, pts, frac, periodo):
        dt = 0.0 if self.t is None else max(t - self.t, 1e-3)
        self.t = t
        mv, mw = self.modelo(*self.cmd)
        prior_v = 0.5 * self.vel + 0.5 * np.array([mv, mw])
        atraso = (frac - 1.0) * periodo
        # desfaz a distorção do movimento durante a volta
        ang = prior_v[1] * atraso
        c, s = np.cos(ang), np.sin(ang)
        pd = np.column_stack([c * pts[:, 0] - s * pts[:, 1] + prior_v[0] * atraso,
                              s * pts[:, 0] + c * pts[:, 1]])
        if self.voltas == 0:
            self.mapa.integra(self.pose[:2], pd @ rot(self.pose[2]).T + self.pose[:2])
            self.voltas = 1
            return pd, True
        eixo = np.array(self.cfg.eixo)
        th = self.pose[2] + prior_v[1] * dt
        pe = self.pose[:2] + rot(self.pose[2]) @ eixo + rot(self.pose[2]) @ np.array([prior_v[0] * dt, 0.0])
        previsto = np.array([*(pe - rot(th) @ eixo), th])
        amostra = pd[:: max(1, len(pd) // 450)]
        novo, f, rms = self.mapa.casa(amostra, previsto)
        salto = np.linalg.norm(novo[:2] - previsto[:2])
        self.qualidade = (round(f, 2), round(float(min(rms, 999)), 1))
        if f < 0.4 or rms > 35 or salto > 180 or abs(novo[2] - previsto[2]) > math.radians(25):
            self.perdidas += 1
            self.pose = previsto if self.perdidas <= 2 else self.pose
            self.vel *= 0.5
            return pd, False
        self.perdidas = 0
        # velocidade medida do eixo, no referencial do robô
        antes = self.pose[:2] + rot(self.pose[2]) @ eixo
        depois = novo[:2] + rot(novo[2]) @ eixo
        local = rot(self.pose[2]).T @ (depois - antes)
        medida = np.array([local[0] / dt, (novo[2] - self.pose[2]) / dt])
        self.vel = 0.4 * self.vel + 0.6 * medida
        self.pose = novo
        self._aprende(medida, mv, mw)
        self.voltas += 1
        # volta mal casada não entra no mapa: no robô real (30/11) a posição foi escorregando nos giros
        # e as paredes se multiplicaram
        bom = f >= 0.6 and rms <= 25
        self.fracas = 0 if bom else self.fracas + 1
        if not bom and self.voltas >= 15:
            return pd, True
        calmo = (abs(self.vel[1]) < 0.18 and f >= 0.7) or self.voltas < 15
        self.mapa.integra(self.pose[:2], pd @ rot(self.pose[2]).T + self.pose[:2], referencia=calmo)
        if self.voltas % 30 == 0:
            self.mapa.limpa_fantasmas()
        return pd, True

    def _aprende(self, medida, mv, mw):
        if abs(mv) > 50 and self.cmd[1] == 0:
            r = np.clip(medida[0] / mv, 0.0, 2.0)
            self.k_v = float(np.clip(self.k_v + 0.03 * (r - 1) * self.k_v, 0.6, 1.6))
        if abs(mw) > 0.2 and self.cmd[0] == 0:
            r = np.clip(medida[1] / mw, 0.0, 2.0)
            self.k_w = float(np.clip(self.k_w + 0.03 * (r - 1) * self.k_w, 0.6, 1.6))

    # ------------------------------------------------------------------ plano global
    def planeja(self, t):
        cfg, g, n = self.cfg, self.mapa.grade, self.cfg.tamanho
        ocup = g > 0.5
        livre = g < -0.3
        dist = ndimage.distance_transform_edt(~ocup) * cfg.celula
        eu = self.pose[:2] + rot(self.pose[2]) @ np.array(cfg.eixo)
        ie = np.clip(self.mapa.indice(eu), 0, n - 1)
        lin, col = np.ogrid[:n, :n]
        perto = (lin - ie[1]) ** 2 + (col - ie[0]) ** 2 <= (300 / cfg.celula) ** 2
        # junto do robô o chão é conhecido (ele está ali) e vale uma folga menor para sair de apertos
        passa = (livre & (dist > cfg.raio_inflado)) | (perto & ~ocup & (dist > 80))
        passa[ie[1], ie[0]] = True
        ids = -np.ones((n, n), int)
        ids[passa] = np.arange(passa.sum())
        custo_cel = 1.0 + 4.0 * np.clip((cfg.raio_conforto - dist) / (cfg.raio_conforto - cfg.raio_inflado), 0, 1)
        li, co, pe = [], [], []
        for dl, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
            a = ids[0: n - dl, max(0, -dc): n - max(0, dc)]
            b = ids[dl: n, max(0, dc): n - max(0, -dc)]
            ca = custo_cel[0: n - dl, max(0, -dc): n - max(0, dc)]
            cb = custo_cel[dl: n, max(0, dc): n - max(0, -dc)]
            m = (a >= 0) & (b >= 0)
            li.append(a[m])
            co.append(b[m])
            pe.append(math.hypot(dl, dc) * cfg.celula * (ca[m] + cb[m]) / 2)
        nn = int(passa.sum())
        grafo = csr_matrix((np.concatenate(pe), (np.concatenate(li), np.concatenate(co))), shape=(nn, nn))
        custo, ant = dijkstra(grafo, directed=False, indices=ids[ie[1], ie[0]], return_predecessors=True)
        mapa_custo = np.full((n, n), np.inf)
        mapa_custo[passa] = custo
        self.bloqueados = [(p, ate) for p, ate in self.bloqueados if ate > t]
        for p, _ in self.bloqueados:
            i = self.mapa.indice(p)
            mapa_custo[((lin - i[1]) ** 2 + (col - i[0]) ** 2) <= (300 / cfg.celula) ** 2] = np.inf
        mapa_custo[((lin - ie[1]) ** 2 + (col - ie[0]) ** 2) <= (250 / cfg.celula) ** 2] = np.inf
        desconhecido = ~ocup & ~livre
        fronteira = livre & ndimage.binary_dilation(desconhecido, np.ones((3, 3))) & np.isfinite(mapa_custo)
        rotulos, k = ndimage.label(fronteira, np.ones((3, 3)))
        melhor = None
        for c in range(1, k + 1):
            ls, cs = np.nonzero(rotulos == c)
            if len(ls) < 4:
                continue
            j = np.argmin(mapa_custo[ls, cs])
            xy = self.mapa.centro([cs[j]], [ls[j]])[0]
            nota = mapa_custo[ls[j], cs[j]] - 25.0 * min(len(ls), 60)
            if self.alvo is not None and np.linalg.norm(xy - self.alvo) < 400:
                nota -= 700  # não trocar de objetivo a todo momento
            if melhor is None or nota < melhor[0]:
                melhor = (nota, ls[j], cs[j], xy, "explorando área nova")
        if melhor is None:  # tudo visto: patrulha pelo lugar menos visitado e mais folgado
            cand = np.isfinite(mapa_custo) & livre
            if cand.any():
                nota = mapa_custo * 0.3 + self.visitas * 400 - np.minimum(dist, 600)
                nota[~cand] = np.inf
                if self.alvo is not None:
                    ia = np.clip(self.mapa.indice(self.alvo), 0, n - 1)
                    if cand[ia[1], ia[0]]:
                        nota[ia[1], ia[0]] -= 1500
                l, c = np.unravel_index(np.argmin(nota), nota.shape)
                melhor = (0, l, c, self.mapa.centro([c], [l])[0], "patrulhando")
        self.t_plano = t
        if melhor is None:
            self.caminho, self.alvo = None, None
            return "sem caminho livre"
        _, l, c, xy, motivo = melhor
        indices = np.flatnonzero(passa.reshape(-1))
        no, rota = ids[l, c], []
        while no >= 0:
            q = indices[no]
            rota.append((q % n, q // n))
            no = ant[no]
        rota = np.array(rota[::-1])
        self.caminho = self.mapa.centro(rota[:, 0], rota[:, 1])
        self.alvo = xy
        return motivo

    # ------------------------------------------------------------------ passo de controle
    def obstaculos(self, pd):
        """Pontos atuais mais o que o mapa lembra em volta (cobre sombras momentâneas), no robô."""
        ls, cs = np.nonzero(self.mapa.grade > 1.2)
        if len(ls):
            p = self.mapa.centro(cs, ls)
            p = p[np.linalg.norm(p - self.pose[:2], axis=1) < 800]
            lembrados = (p - self.pose[:2]) @ rot(self.pose[2])
        else:
            lembrados = np.zeros((0, 2))
        return pd, lembrados

    def seguro(self, atuais, lembrados, v, w, cego):
        mv, mw = self.modelo(v, w)
        if v > 0 and cego(0.0):
            return 0.0
        if v < 0 and cego(180.0):
            return 0.0
        h = self.cfg.horizonte + self.cfg.atraso
        ta = colide(self.cfg, atuais, mv, mw, h)
        # a memória do mapa tem 5 cm de resolução: margem menor para não inventar paredes
        tb = colide(self.cfg, lembrados, mv, mw, h * 0.7, margem=5.0)
        tempos = [x for x in (ta, tb) if x is not None]
        return min(tempos) if tempos else None

    def passo(self, t, angulos, dist, intens, offset, invertido=False, periodo=1 / 6):
        """Uma volta do LiDAR -> (v, w) em %."""
        pts, frac, ok = volta_para_pontos(angulos, dist, intens, offset, invertido)
        if ok.sum() < 80:
            self.cmd, self.motivo = (0, 0), "poucas leituras do LiDAR"
            return self.cmd
        pd, localizado = self.localiza(t, pts[ok], frac[ok], periodo)
        if not localizado:
            if self.perdidas >= 2:
                self.cmd, self.motivo = (0, 0), "posição incerta: parado até reencontrar o mapa"
                return self.cmd
        eu = self.pose[:2] + rot(self.pose[2]) @ np.array(self.cfg.eixo)
        self.trajeto.append(eu.copy())
        i = self.mapa.indice(eu)
        if (0 <= i).all() and (i < self.cfg.tamanho).all():
            self.visitas[max(i[1] - 4, 0): i[1] + 5, max(i[0] - 4, 0): i[0] + 5] += 0.02
        if self.fracas >= 12:
            self.cmd, self.motivo = (0, 0), "casamento fraco: parado para não deformar o mapa"
            return self.cmd
        if self.voltas < 8:  # primeiras voltas paradas: formar o mapa inicial
            self.cmd, self.motivo = (0, 0), "olhando em volta"
            return self.cmd
        chegou = self.alvo is not None and np.linalg.norm(eu - self.alvo) < 220
        if chegou:
            self.alvo = None
        if self.caminho is None or chegou or t - self.t_plano > 1.0:
            self.motivo = self.planeja(t)
        # sem progresso em 12 s: desiste deste objetivo
        if np.linalg.norm(eu - self.progresso[1]) > 150:
            self.progresso = (t, eu.copy())
        elif t - self.progresso[0] > 12 and self.alvo is not None:
            self.bloqueados.append((self.alvo.copy(), t + 60))
            self.alvo, self.caminho, self.progresso = None, None, (t, eu.copy())
            return self.cmd

        atuais, lembrados = self.obstaculos(pd)

        def vetado(c):
            return c != (0, 0) and self.vetos.get(self._tipo(c), -1e9) > t

        def cego(rumo):
            return setores_cegos(angulos, dist, offset, rumo)

        desejado = None
        if self.caminho is not None and len(self.caminho) > 1:
            d = np.linalg.norm(self.caminho - eu, axis=1)
            j = int(np.argmin(d))
            k = j
            while k + 1 < len(self.caminho) and np.linalg.norm(self.caminho[k] - eu) < 300:
                k += 1
            alvo_r = rot(self.pose[2]).T @ (self.caminho[k] - eu)
            erro = math.degrees(math.atan2(alvo_r[1], alvo_r[0]))
            # histerese: começa a girar acima de 38 graus, só para abaixo de 14
            if self.girando and abs(erro) < 14:
                self.girando = 0
            elif not self.girando and abs(erro) > 30:
                self.girando = 1 if erro > 0 else -1
            elif self.girando and abs(erro) < 150:
                self.girando = 1 if erro > 0 else -1
            if self.girando:
                desejado = (0, self.girando * self.cfg.w_giro)
            else:
                perto = colide(self.cfg, atuais, self.modelo(self.cfg.v_cruzeiro, 0)[0], 0.0, 2.8)
                v = self.cfg.v_lenta if perto is not None else self.cfg.v_cruzeiro
                w = 0 if abs(erro) < 5 else int(np.clip(erro * 1.1, -self.cfg.w_curva, self.cfg.w_curva))
                desejado = self.curva_possivel(v, w)

        escolha = None
        if desejado is not None:
            v, w = desejado
            lado = 1 if w >= 0 else -1
            candidatos = [desejado]
            if v > 0:
                candidatos += [(self.cfg.v_lenta, w), (self.cfg.v_lenta, int(np.clip(w + 20 * lado, -40, 40))),
                               (self.cfg.v_lenta, int(np.clip(w - 20 * lado, -40, 40))),
                               (self.cfg.v_lenta, self.cfg.w_curva * lado), (self.cfg.v_lenta, -self.cfg.w_curva * lado),
                               (0, self.cfg.w_giro * lado), (0, -self.cfg.w_giro * lado)]
            else:
                candidatos += [(0, -w), (self.cfg.v_lenta, 0), (-self.cfg.v_lenta, 0)]
            candidatos = list(dict.fromkeys(self.curva_possivel(*c) for c in candidatos))
            for c in candidatos:
                if not vetado(c) and self.seguro(atuais, lembrados, *c, cego) is None:
                    escolha = c
                    break
            if escolha is not None and escolha != desejado:
                self.desvios += 1
                self.motivo = "desvio antecipado"
                if escolha[0] == 0 and escolha[1] != 0:
                    self.girando = 1 if escolha[1] > 0 else -1
                elif escolha[0] < 0 or (v == 0 and escolha[0] > 0):
                    self.girando = 0

        if escolha is None:
            if self.sem_saida_desde is None:
                self.sem_saida_desde = t
            if self.alvo is not None:
                self.bloqueados.append((self.alvo.copy(), t + 20))
                self.alvo, self.caminho = None, None
            # sair do aperto: ré curta ou giro, o que a previsão liberar
            for c in ((-self.cfg.v_lenta, 0), (0, self.cfg.w_giro), (0, -self.cfg.w_giro), (self.cfg.v_lenta, 0)):
                if t - self.sem_saida_desde > 1.0 and not vetado(c) and self.seguro(atuais, lembrados, *c, cego) is None:
                    escolha = c
                    self.motivo = "saindo de um aperto"
                    break
            if escolha is None:
                escolha, self.motivo = (0, 0), "sem movimento seguro"
        else:
            self.sem_saida_desde = None
        self.cmd = (int(escolha[0]), int(escolha[1]))
        return self.cmd

    # ------------------------------------------------------------------ desenho e arquivo
    def imagem(self, caminho_png, escala=3):
        from PIL import Image, ImageDraw
        g = self.mapa.grade
        ls, cs = np.nonzero(np.abs(g) > 0.3)
        if len(ls) == 0:
            return
        l0, l1 = max(ls.min() - 6, 0), min(ls.max() + 7, g.shape[0])
        c0, c1 = max(cs.min() - 6, 0), min(cs.max() + 7, g.shape[1])
        r = g[l0:l1, c0:c1]
        rgb = np.full((*r.shape, 3), 118, np.uint8)
        rgb[r < -0.3] = (236, 240, 244)
        rgb[r > 0.5] = (20, 24, 32)
        im = Image.fromarray(rgb).resize((r.shape[1] * escala * 2, r.shape[0] * escala * 2), Image.NEAREST)
        d = ImageDraw.Draw(im)

        def px(p):
            i = np.asarray(p) / self.cfg.celula + self.cfg.tamanho // 2
            return tuple((i - (c0, l0)) * escala * 2)

        if len(self.trajeto) > 1:
            d.line([px(p) for p in self.trajeto], fill=(30, 110, 230), width=3)
        if self.caminho is not None and len(self.caminho) > 1:
            d.line([px(p) for p in self.caminho], fill=(240, 150, 20), width=2)
        eu = self.pose[:2]
        R = rot(self.pose[2])
        cantos = [(self.cfg.frente, 0), (-self.cfg.tras, self.cfg.meia_larg), (-self.cfg.tras, -self.cfg.meia_larg)]
        d.polygon([px(eu + R @ np.array(c)) for c in cantos], fill=(210, 40, 40))
        # a escala: 1 metro
        d.line([(10, im.height - 12), (10 + 1000 / self.cfg.celula * escala * 2, im.height - 12)], fill=(255, 60, 60), width=4)
        d.text((14, im.height - 28), "1 m", fill=(255, 60, 60))
        im.save(caminho_png)

    def area_livre_m2(self):
        return float((self.mapa.grade < -0.3).sum()) * (self.cfg.celula / 1000.0) ** 2
