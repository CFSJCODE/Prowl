# Unmanned Ground Vehicle - Autonomous Mobile Robot
# Gera UGV_AMR_RocketTank.blend (projeto Blender editável).
#
# Uso:  blender --background --python blender_ugv_amr.py -- [pasta_dos_renders]
#
# Origem das medidas:
#   [DESENHO] RoboCore Rocket Tank v1.0 (175 x 152 x 79,5 mm; entre-eixos 116 mm;
#             esteiras, rodas, placas e furos traçados sobre o desenho oficial).
#             furos_topo.json = contornos vetoriais extraídos do próprio PDF.
#   [STL]     Torre_LiDAR_RocketTank_v2.stl (peça impressa real).
#   [LD14]    Datasheet LDROBOT: envelope 96,3 x 59,8 x 38,8 mm e orelhas de fixação.
#   [FOTO]    Posição e tamanho estimados nas 10 fotos (cerca de +/- 5 a 10 mm):
#             eletrônica, porta-pilhas, voltímetro, motores, BME688, emendas e fios.
# Referencial: +X = ponta do LiDAR, +Y = esquerda, +Z = cima, Z = 0 no chão.

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
STL_TORRE = os.path.join(RAIZ, "Modelo_3D_Suporte_LiDAR", "Suporte_LiDAR_LD14P",
                         "Torre_LiDAR_RocketTank_v2.stl")
FUROS = os.path.join(AQUI, "furos_topo.json")
ARQUIVO = os.path.join(AQUI, "UGV_AMR_RocketTank.blend")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PASTA_RENDER = ARGS[0] if ARGS else ""

MM = 0.001
TAU = 2 * math.pi


def V(x, y, z):
    return Vector((x * MM, y * MM, z * MM))


# --------------------------------------------------------------------------- cena
bpy.ops.wm.read_factory_settings(use_empty=False)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
cena = bpy.context.scene
cena.name = "Unmanned Ground Vehicle - Autonomous Mobile Robot"[:63]
cena.unit_settings.system = "METRIC"
cena.unit_settings.length_unit = "MILLIMETERS"


def mat(nome, cor, rug=0.5, metal=0.0, emissao=0.0, alfa=1.0):
    m = bpy.data.materials.new(nome)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    lin = tuple(((c / 255) / 12.92 if c / 255 <= 0.04045 else (((c / 255) + 0.055) / 1.055) ** 2.4)
                for c in cor) + (1.0,)
    b.inputs["Base Color"].default_value = lin
    b.inputs["Roughness"].default_value = rug
    b.inputs["Metallic"].default_value = metal
    if emissao:
        b.inputs["Emission Color"].default_value = lin
        b.inputs["Emission Strength"].default_value = emissao
    if alfa < 1:
        b.inputs["Alpha"].default_value = alfa
        m.surface_render_method = "BLENDED"
    m.diffuse_color = lin[:3] + (alfa,)
    m.roughness = rug
    m.metallic = metal
    return m


ACRILICO = mat("Acrilico preto", (22, 22, 24), 0.28)
BORRACHA = mat("Borracha da esteira", (30, 29, 28), 0.78)
PLASTICO = mat("Plastico preto", (18, 18, 19), 0.45)
BRILHO = mat("Plastico preto brilhante", (8, 8, 10), 0.2)
AMARELO = mat("Nylon amarelo", (205, 178, 52), 0.45)
ACO = mat("Aco", (178, 176, 170), 0.32, 1.0)
LATAO = mat("Latao", (196, 160, 84), 0.35, 1.0)
BRONZE = mat("PLA bronze", (146, 116, 76), 0.42, 0.35)
ROXO = mat("Celula roxa", (140, 96, 214), 0.4)
VERMELHO_LD = mat("Tampa LD14P", (196, 82, 62), 0.55)
BRANCO = mat("Branco", (222, 220, 212), 0.4)
PCB = mat("PCB preta", (14, 20, 18), 0.35)
SILK = mat("Serigrafia amarela", (232, 206, 40), 0.6)
SILKB = mat("Serigrafia branca", (225, 225, 225), 0.6)
LED_V = mat("LED verde", (60, 255, 90), 0.3, 0.0, 6.0)
LED_R = mat("Digitos vermelhos", (255, 28, 12), 0.3, 0.0, 1.6)
VISOR = mat("Visor fume", (46, 8, 8), 0.1)
FIO_R = mat("Fio vermelho", (196, 28, 32), 0.4)
FIO_K = mat("Fio preto", (12, 12, 12), 0.4)
FIO_B = mat("Fio branco", (225, 225, 220), 0.4)
FIO_A = mat("Fio azul", (36, 62, 190), 0.4)
FIO_P = mat("Fio roxo", (112, 66, 180), 0.4)
FIO_G = mat("Fio verde", (30, 130, 72), 0.4)
LARANJA = mat("Alavanca laranja", (236, 118, 22), 0.35)
CLARO = mat("Conector transparente", (190, 198, 200), 0.08, 0.0, 0.0, 0.45)
OCO = mat("Recesso escuro", (2, 2, 2), 0.9)

RAIZ_COL = bpy.data.collections.new("UGV_AMR")
cena.collection.children.link(RAIZ_COL)


def montagem(nome, pai=None, pos=(0, 0, 0)):
    """Coleção + Empty: cada montagem pode ser ocultada ou movida como um bloco."""
    col = bpy.data.collections.new(nome)
    RAIZ_COL.children.link(col)
    e = bpy.data.objects.new(nome + " [grupo]", None)
    e.empty_display_size = 0.012
    e.location = V(*pos)
    col.objects.link(e)
    if pai:
        e.parent = pai
        e.matrix_parent_inverse = Matrix.Translation(-pai.location)
    e.hide_set(False)
    return col, e


robo = bpy.data.objects.new("Unmanned Ground Vehicle - AMR", None)
robo.empty_display_size = 0.03
RAIZ_COL.objects.link(robo)


def registrar(obj, grupo, suave=False, chanfro=0.0):
    col, e = grupo
    col.objects.link(obj)
    obj.parent = e
    obj.matrix_parent_inverse = Matrix.Translation(-e.location)
    if obj.type == "MESH":
        if suave:
            obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
            obj.data.set_sharp_from_angle(angle=math.radians(35))
        if chanfro:
            m = obj.modifiers.new("Chanfro", "BEVEL")
            m.width = chanfro * MM
            m.segments = 2
            m.limit_method = "ANGLE"
    return obj


def malha(nome, verts, faces, material, grupo, **kw):
    me = bpy.data.meshes.new(nome)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    return registrar(bpy.data.objects.new(nome, me), grupo, **kw)


def prisma(nome, contorno, a, b, material, grupo, plano="XY", furos=(), chanfro=0.25):
    """Extrusão de um contorno (mm), com furos. plano XY extruda em Z; XZ em Y; YZ em X."""
    mapa = {"XY": lambda u, v, w: V(u, v, w), "XZ": lambda u, v, w: V(u, w, v),
            "YZ": lambda u, v, w: V(w, u, v)}[plano]
    lacos = [list(contorno)] + [list(f) for f in furos]
    planos = [(u, v) for laco in lacos for (u, v) in laco]
    n = len(planos)
    verts = [mapa(u, v, a) for u, v in planos] + [mapa(u, v, b) for u, v in planos]
    tris = tessellate_polygon([[Vector((u, v, 0)) for u, v in laco] for laco in lacos])
    faces = [tuple(t) for t in tris] + [tuple(i + n for i in t) for t in tris]
    ini = 0
    for laco in lacos:
        k = len(laco)
        for i in range(k):
            p, q = ini + i, ini + (i + 1) % k
            faces.append((p, q, q + n, p + n))
        ini += k
    return malha(nome, verts, faces, material, grupo, chanfro=chanfro)


def circulo(cu, cv, r, n=28):
    return [(cu + r * math.cos(TAU * i / n), cv + r * math.sin(TAU * i / n)) for i in range(n)]


def ret(cu, cv, lu, lv):
    return [(cu - lu / 2, cv - lv / 2), (cu + lu / 2, cv - lv / 2),
            (cu + lu / 2, cv + lv / 2), (cu - lu / 2, cv + lv / 2)]


def ranhura(p0, p1, r, n=8):
    a = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
    pts = []
    for centro, base in ((p1, a - math.pi / 2), (p0, a + math.pi / 2)):
        pts += [(centro[0] + r * math.cos(base + math.pi * i / n),
                 centro[1] + r * math.sin(base + math.pi * i / n)) for i in range(n + 1)]
    return pts


def caixa(nome, centro, dim, material, grupo, chanfro=0.4, rot=None):
    cx, cy, cz = centro
    hx, hy, hz = (d / 2 for d in dim)
    local = [Vector((sx * hx, sy * hy, sz * hz)) for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
    verts = [v * MM for v in local]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = malha(nome, verts, faces, material, grupo, chanfro=min(chanfro, min(dim) * 0.3))
    o.location = V(cx, cy, cz) - grupo[1].location * 0
    if rot:
        o.rotation_euler = rot
    return o


def cil(nome, p0, p1, r, material, grupo, n=36, r1=None, chanfro=0.2):
    a, b = V(*p0), V(*p1)
    eixo = b - a
    q = eixo.to_track_quat("Z", "Y")
    alt = eixo.length
    r1 = r if r1 is None else r1
    verts = [Vector((r * MM * math.cos(TAU * i / n), r * MM * math.sin(TAU * i / n), -alt / 2)) for i in range(n)]
    verts += [Vector((r1 * MM * math.cos(TAU * i / n), r1 * MM * math.sin(TAU * i / n), alt / 2)) for i in range(n)]
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    o = malha(nome, verts, faces, material, grupo, suave=True, chanfro=chanfro)
    o.location = (a + b) / 2
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = q
    return o


def parafuso(nome, pos, direcao, r, grupo, material=ACO):
    """Cabeça panela com fenda em cruz."""
    p = Vector(pos)
    d = Vector(direcao).normalized()
    cil(nome, p, p + d * 1.6, r, material, grupo, n=24, chanfro=0.5)
    ref = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    u = d.cross(ref).normalized()
    w = d.cross(u).normalized()
    c = p + d * 1.55
    for i, (e1, e2) in enumerate(((u, w), (w, u))):
        verts = []
        for s in (0.0, 0.2):
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                verts.append(V(*(c + d * s + e1 * (a * r * 0.62) + e2 * (b * r * 0.13))))
        malha(f"{nome} fenda {i}", verts,
              [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
              OCO, grupo)


def fio(nome, pontos, material, grupo, r=0.65):
    cu = bpy.data.curves.new(nome, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r * MM
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    s = cu.splines.new("BEZIER")
    s.bezier_points.add(len(pontos) - 1)
    for bp, p in zip(s.bezier_points, pontos):
        bp.co = V(*p)
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    cu.materials.append(material)
    return registrar(bpy.data.objects.new(nome, cu), grupo)


def texto(nome, conteudo, pos, tam, material, grupo, rot=(0, 0, 0)):
    cu = bpy.data.curves.new(nome, "FONT")
    cu.body = conteudo
    cu.size = tam * MM
    cu.align_x = cu.align_y = "CENTER"
    cu.extrude = 0.05 * MM
    cu.materials.append(material)
    o = bpy.data.objects.new(nome, cu)
    o.location = V(*pos)
    o.rotation_euler = rot
    return registrar(o, grupo)


def dentro(p, poligono):
    x, y = p
    r = False
    for (x1, y1), (x2, y2) in zip(poligono, poligono[1:] + poligono[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            r = not r
    return r


# conversões das vistas do desenho oficial (pixels de referência -> mm)
def LAT(px, py):
    return ((px - 963.5) / 8.51, (805 - py) / 8.51)


def TOPO(px, py):
    return ((1863 - py) / 8.53 - 84.9, (860 - px) / 8.53)


# --------------------------------------------------------------------- montagens
G_CHASSI = montagem("01 Chassi", robo)
G_ESQ = montagem("02 Esteira esquerda", robo)
G_DIR = montagem("03 Esteira direita", robo)
G_TRACAO = montagem("04 Motores e engrenagens", robo)
G_TORRE = montagem("05 Torre do LiDAR", robo, (39, 0, 79.5))
G_LIDAR = montagem("06 LiDAR LD14P", robo, (39, 0, 129.5))
G_VESPA = montagem("07 RoboCore Vespa", robo, (28, 0, 52))
G_BME = montagem("08 Sensor BME688", robo, (13, 0, 112))
G_BAT = montagem("09 Porta-pilhas", robo, (-47, 0, 46.5))
G_VOLT = montagem("10 Voltimetro", robo, (-80, 0, 35))
G_FIOS = montagem("11 Fiacao e emendas", robo)

# ------------------------------------------------------------------- chassi [DESENHO]
furos = json.load(open(FUROS, encoding="utf-8"))
conves = [TOPO(*p) for p in (
    (307, 405), (318, 399), (400, 399), (625, 509), (1092, 509), (1318, 399), (1402, 399),
    (1413, 408), (1413, 737), (1402, 747), (1183, 875), (540, 875), (312, 745), (307, 735))]
principal = [TOPO(*p) for p in (
    (433, 600), (520, 540), (1200, 540), (1287, 600), (1287, 865), (1292, 882), (1325, 913),
    (1325, 1443), (1292, 1475), (1287, 1487), (1287, 1590), (1262, 1590), (1163, 1713),
    (1150, 1718), (570, 1718), (558, 1713), (460, 1590), (433, 1590), (433, 1487),
    (429, 1475), (395, 1443), (395, 913), (429, 882), (433, 865))]


def selecionar_furos(contorno, filtro):
    escolhidos = []
    for f in sorted(furos, key=lambda f: -f["a"]):
        pts = [tuple(p) for p in f["p"]]
        if not filtro(f["c"][0]) or not all(dentro(p, contorno) for p in pts):
            continue
        toca = any(dentro(f["c"], g) or dentro((sum(p[0] for p in g) / len(g), sum(p[1] for p in g) / len(g)), pts)
                   or any(dentro(p, g) for p in pts) or any(dentro(p, pts) for p in g)
                   for g in escolhidos)
        if not toca:
            limpo = [pts[0]]
            for p in pts[1:]:
                if math.dist(p, limpo[-1]) > 0.15:
                    limpo.append(p)
            escolhidos.append(limpo)
    return escolhidos


f_conves = selecionar_furos(conves, lambda x: x > 31)
f_principal = selecionar_furos(principal, lambda x: x <= 31)
prisma("Conves dianteiro", conves, 76.3, 79.5, ACRILICO, G_CHASSI, furos=f_conves)
prisma("Placa principal", principal, 43.5, 46.5, ACRILICO, G_CHASSI, furos=f_principal)
base = [(-68, -36), (-60, -47), (62, -47), (72, -34), (72, 34), (62, 47), (-60, 47), (-68, 36)]
prisma("Placa inferior", base, 15.5, 18.5, ACRILICO, G_CHASSI, furos=[
    ranhura((-55, -16), (-55, 16), 1.8), ranhura((-47, -16), (-47, 16), 1.8),
    ret(38, -17, 14, 7), ret(38, 17, 14, 7), circulo(20, -22, 1.7), circulo(20, 22, 1.7),
    circulo(53, -22, 1.7), circulo(53, 22, 1.7)])

for lado, s in (("esq", 1), ("dir", -1)):
    parede = [LAT(*p) for p in ((395, 435), (1500, 435), (1500, 560), (1450, 648), (395, 648))]
    prisma(f"Parede interna {lado}", parede, s * 47, s * 50, ACRILICO, G_CHASSI, "XZ", furos=[
        circulo(*LAT(470, 576), 3.2), circulo(*LAT(1457, 531), 3.2),
        ret(*LAT(740, 540), 14, 6), ret(*LAT(1130, 540), 14, 6)])
    suporte = [LAT(*p) for p in ((1322, 155), (1645, 155), (1645, 188), (1600, 232),
                                 (1561, 292), (1561, 412), (1334, 412), (1334, 228), (1322, 180))]
    prisma(f"Suporte do conves {lado}", suporte, s * 47, s * 50, ACRILICO, G_CHASSI, "XZ")

    lateral = [LAT(*p) for p in (
        (470, 499), (440, 505), (415, 522), (398, 548), (394, 576), (398, 604), (415, 630),
        (440, 647), (470, 653), (485, 651), (585, 630), (612, 626), (1405, 626), (1420, 625),
        (1475, 614), (1500, 605), (1523, 588), (1537, 562), (1542, 531), (1537, 501),
        (1520, 475), (1492, 454), (1457, 446), (1440, 449), (1346, 476), (1322, 475),
        (1088, 380), (1070, 376), (815, 376), (802, 385), (770, 442), (752, 455),
        (615, 496), (590, 499))]
    grade = [ranhura(LAT(*a), LAT(*b), 1.05) for a, b in (
        ((947, 451), (976, 462)), ((912, 466), (974, 489)), ((912, 494), (974, 517)),
        ((912, 521), (974, 544)), ((912, 548), (941, 559)))]
    rasgos = [ret(*LAT(x, y), 9.4, 2.7) for x, y in ((867, 422), (1019, 422), (815, 576), (1071, 576))]
    redondos = [circulo(*LAT(x, 521), 2.5) for x in (716, 771)] + [circulo(*LAT(x, 499), 1.5) for x in (858, 1028)]
    triangulo = [LAT(*p) for p in ((1120, 449), (1135, 447), (1283, 509), (1278, 524),
                                   (1222, 541), (1162, 541), (1149, 534), (1115, 460))]
    g = G_ESQ if s > 0 else G_DIR
    prisma(f"Placa lateral {lado}", lateral, s * 73, s * 76, ACRILICO, g, "XZ",
           furos=grade + rasgos + redondos + [triangulo])
    for px, py in ((470, 576), (1457, 531)):
        x, z = LAT(px, py)
        parafuso(f"Parafuso de eixo {lado} {px}", (x, s * 76, z), (0, s, 0), 4.1, g)

# ----------------------------------------------------------- esteiras e rodas [DESENHO]
C1 = Vector((*LAT(470, 576),))
C2 = Vector((*LAT(1457, 531),))
R1, R2 = 22.9, 28.2


def caminho_esteira(passo=0.5):
    d = C2 - C1
    base_ang = math.atan2(d.y, d.x)
    th = math.acos((R1 - R2) / d.length)
    a_baixo, a_cima = base_ang - th, base_ang + th
    nrm = lambda a: Vector((math.cos(a), math.sin(a)))
    pts = []

    def reta(p, q, n):
        k = max(2, int((q - p).length / passo))
        pts.extend((p.lerp(q, i / k), n) for i in range(k))

    def arco(c, r, a0, a1):
        k = max(2, int(r * (a1 - a0) / passo))
        for i in range(k):
            a = a0 + (a1 - a0) * i / k
            pts.append((c + nrm(a) * r, nrm(a)))

    reta(C1 + nrm(a_baixo) * R1, C2 + nrm(a_baixo) * R2, nrm(a_baixo))
    arco(C2, R2, a_baixo, a_cima)
    reta(C2 + nrm(a_cima) * R2, C1 + nrm(a_cima) * R1, nrm(a_cima))
    arco(C1, R1, a_cima, a_baixo + TAU)
    return pts


def distribuir(pts, passo):
    seg = [(pts[(i + 1) % len(pts)][0] - pts[i][0]).length for i in range(len(pts))]
    total = sum(seg)
    k = round(total / passo)
    alvo, acum, saida = 0.0, 0.0, []
    for i, l in enumerate(seg):
        while len(saida) < k and acum + l >= alvo:
            t = (alvo - acum) / l if l else 0
            p = pts[i][0].lerp(pts[(i + 1) % len(pts)][0], t)
            saida.append((p, pts[i][1]))
            alvo += total / k
        acum += l
    return saida


def bloco_na_esteira(p, n, comp, h0, h1, y0, y1, arred=0.0):
    t = Vector((-n.y, n.x))
    cant = ((-comp / 2, h0), (comp / 2, h0), (comp / 2 - arred, h1), (-comp / 2 + arred, h1))
    verts = []
    for y in (y0, y1):
        for u, h in cant:
            q = p + t * u + n * h
            verts.append(V(q.x, y, q.y))
    faces = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return verts, faces


def juntar(nome, blocos, material, grupo, **kw):
    verts, faces = [], []
    for v, f in blocos:
        faces += [tuple(i + len(verts) for i in face) for face in f]
        verts += v
    return malha(nome, verts, faces, material, grupo, **kw)


def engrenagem(nome, c, y0, y1, r_ponta, dentes, grupo, furo=3.0, janelas=True):
    r_pe = r_ponta - 2.0
    cont = []
    for i in range(dentes):
        for frac, r in ((0.0, r_pe), (0.22, r_ponta), (0.48, r_ponta), (0.70, r_pe)):
            a = TAU * (i + frac) / dentes
            cont.append((c.x + r * math.cos(a), c.y + r * math.sin(a)))
    fur = [circulo(c.x, c.y, furo, 20)]
    if janelas:
        for k in range(5):
            a = TAU * k / 5 + 0.3
            fur.append(circulo(c.x + math.cos(a) * r_pe * 0.58, c.y + math.sin(a) * r_pe * 0.58, r_pe * 0.2, 18))
    return prisma(nome, cont, y0, y1, AMARELO, grupo, "XZ", furos=fur, chanfro=0.2)


pista = caminho_esteira()
for lado, s, grupo in (("esq", 1, G_ESQ), ("dir", -1, G_DIR)):
    yi, ye = s * 54.5, s * 72.5
    n = len(pista)
    verts, faces = [], []
    for p, nv in pista:
        for h, y in ((0.0, yi), (0.0, ye), (2.5, ye), (2.5, yi)):
            q = p + nv * h
            verts.append(V(q.x, y, q.y))
    for i in range(n):
        a, b = 4 * i, 4 * ((i + 1) % n)
        faces += [(a + k, a + (k + 1) % 4, b + (k + 1) % 4, b + k) for k in range(4)]
    malha(f"Esteira {lado} - cinta", verts, faces, BORRACHA, grupo, suave=True)
    juntar(f"Esteira {lado} - garras", [bloco_na_esteira(p, nv, 3.4, 2.3, 4.0, yi, ye, 0.35)
                                        for p, nv in distribuir(pista, 6.3)], BORRACHA, grupo, chanfro=0.25)
    juntar(f"Esteira {lado} - guias internas", [bloco_na_esteira(p, -nv, 5.6, -0.1, 2.6, s * 60.5, s * 66.5, 1.9)
                                                for p, nv in distribuir(pista, 11.8)], BORRACHA, grupo, chanfro=0.4)
    for nome, c, r, rin, rout, rpar in (("traseira", C1, R1, 9.5, 17.5, 15.0), ("dianteira", C2, R2, 12.5, 22.0, 20.0)):
        gr = montagem(f"Roda {nome} {lado}", grupo[1], (c.x, s * 63.5, c.y))
        janelas = []
        for k in range(3):
            a0 = TAU * k / 3
            meia = math.radians(37)
            fora = [(c.x + rout * math.cos(a0 - meia + 2 * meia * i / 12),
                     c.y + rout * math.sin(a0 - meia + 2 * meia * i / 12)) for i in range(13)]
            mi = math.radians(26)
            den = [(c.x + rin * math.cos(a0 + mi - 2 * mi * i / 8),
                    c.y + rin * math.sin(a0 + mi - 2 * mi * i / 8)) for i in range(9)]
            janelas.append(fora + den)
        for face, y0, y1 in (("externo", 69.5, 72.6), ("interno", 54.4, 57.5)):
            prisma(f"Roda {nome} {lado} - disco {face}", circulo(c.x, c.y, r - 0.1, 72), s * y0, s * y1,
                   ACRILICO, gr, "XZ", furos=janelas + [circulo(c.x, c.y, 3.2, 20)])
        engrenagem(f"Roda {nome} {lado} - miolo amarelo", c, s * 66.8, s * 69.4, r * 0.74,
                   26 if r < 25 else 32, gr)
        cil(f"Roda {nome} {lado} - cubo", (c.x, s * 54.4, c.y), (c.x, s * 72.8, c.y), 5.0, PLASTICO, gr)
        for k in range(3):
            a = math.radians(60 + 120 * k)
            px, pz = c.x + rpar * math.cos(a), c.y + rpar * math.sin(a)
            parafuso(f"Roda {nome} {lado} - parafuso {k}", (px, s * 72.6, pz), (0, s, 0), 2.8, gr)
            cil(f"Roda {nome} {lado} - espacador {k}", (px, s * 57.4, pz), (px, s * 69.6, pz), 2.2, PLASTICO, gr)
        cil(f"Eixo {nome} {lado}", (c.x, s * 46, c.y), (c.x, s * 74, c.y), 2.0, ACO, gr)
    # coroa motora (ponta A) e bucha amarela do eixo livre (ponta B)  [FOTO]
    engrenagem(f"Coroa motora {lado}", C2, s * 50.2, s * 54.3, 23.0, 36, G_TRACAO)
    cil(f"Bucha amarela {lado}", (C1.x, s * 50.1, C1.y), (C1.x, s * 54.3, C1.y), 5.4, AMARELO, G_TRACAO)

# ------------------------------------------------------------- motores [FOTO]
for lado, s in (("esq", 1), ("dir", -1)):
    caixa(f"Caixa de reducao {lado}", (44, s * 34.5, 30), (22, 24, 22), ACO, G_TRACAO, 1.0)
    cil(f"Motor DC {lado}", (33, s * 34.5, 30), (8, s * 34.5, 30), 10.0, ACO, G_TRACAO)
    cil(f"Tampa do motor {lado}", (8.2, s * 34.5, 30), (5.5, s * 34.5, 30), 7.0, BRANCO, G_TRACAO)
    cil(f"Eixo de saida {lado}", (48, s * 46, 27), (48, s * 54, 27), 2.5, ACO, G_TRACAO)
    engrenagem(f"Pinhao {lado}", Vector((48, 27)), s * 50.3, s * 54.2, 7.0, 10, G_TRACAO, 2.5, False)
    for x in (37, 51):
        parafuso(f"Fixacao do motor {lado} {x}", (x, s * 50, 38), (0, s, 0), 2.4, G_TRACAO, LATAO)

# --------------------------------------------------------------- torre [STL]
bpy.ops.wm.stl_import(filepath=STL_TORRE)
imp = bpy.context.selected_objects[0]
bm = bmesh.new()
bm.from_mesh(imp.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
vistos, ilhas = set(), []
for v0 in bm.verts:
    if v0 in vistos:
        continue
    pilha, ilha = [v0], []
    vistos.add(v0)
    while pilha:
        v = pilha.pop()
        ilha.append(v)
        for e in v.link_edges:
            o = e.other_vert(v)
            if o not in vistos:
                vistos.add(o)
                pilha.append(o)
    ilhas.append(ilha)
# os blocos soltos do STL (auxiliares de impressão) não existem no robô montado
soltos = [v for ilha in ilhas
          if min(abs(sum(v.co.x for v in ilha) / len(ilha)), 99) > 45 and len(ilha) < 200 for v in ilha]
print("ilhas do STL:", sorted(len(i) for i in ilhas), "removidos:", len(soltos))
bmesh.ops.delete(bm, geom=soltos, context="VERTS")
bm.transform(Matrix.Scale(MM, 4))
bm.transform(Matrix.Rotation(math.radians(-90), 4, "Z"))
me = bpy.data.meshes.new("Torre impressa")
bm.to_mesh(me)
bm.free()
bpy.data.objects.remove(imp)
me.materials.append(BRONZE)
torre = bpy.data.objects.new("Torre impressa (STL)", me)
registrar(torre, G_TORRE, suave=True)
torre.location = V(39, 0, 79.5)
for s in (1, -1):
    parafuso(f"Parafuso da base da torre {s}", (48.3, s * 32.5, 81.2), (0, 0, 1), 2.7, G_TORRE)

# --------------------------------------------------------------- LD14P [LD14/FOTO]
LX, Z0 = 39.0, 129.5


def casco(pts):
    pts = sorted(set(pts))
    cruz = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    saida = []
    for seq in (pts, pts[::-1]):
        meio = []
        for p in seq:
            while len(meio) > 1 and cruz(meio[-2], meio[-1], p) <= 0:
                meio.pop()
            meio.append(p)
        saida += meio[:-1]
    return saida


orelhas = [(LX, 35.3), (LX + 18, -36.0), (LX - 18, -36.0)]
contorno_ld = casco(circulo(LX, 0, 29.9, 72) + circulo(LX, -44, 14.0, 40)
                    + [q for x, y in orelhas for q in circulo(x, y, 3.0, 16)])
prisma("LD14P - base", contorno_ld, Z0, Z0 + 6.0, PLASTICO, G_LIDAR,
       furos=[circulo(x, y, 1.6, 14) for x, y in orelhas], chanfro=0.8)
for i, (x, y) in enumerate(orelhas):
    parafuso(f"LD14P - parafuso de fixacao {i}", (x, y, Z0 + 6.0), (0, 0, 1), 2.4, G_LIDAR)
cil("LD14P - colar", (LX, 0, Z0 + 6), (LX, 0, Z0 + 9), 26.0, BRILHO, G_LIDAR, n=72)
cil("LD14P - cabeca giratoria", (LX, 0, Z0 + 9), (LX, 0, Z0 + 27.5), 29.0, BRILHO, G_LIDAR, n=96, chanfro=1.2)
cil("LD14P - tampa superior", (LX, 0, Z0 + 27.4), (LX, 0, Z0 + 28.3), 27.6, PLASTICO, G_LIDAR, n=96)
cil("LD14P - tampa central", (LX, 0, Z0 + 28.2), (LX, 0, Z0 + 29.4), 6.4, VERMELHO_LD, G_LIDAR, chanfro=0.4)
for s in (1, -1):
    parafuso(f"LD14P - parafuso do topo {s}", (LX + s * 21, 0, Z0 + 27.4), (0, 0, 1), 2.6, G_LIDAR, PLASTICO)
    # janelas ópticas (laser e receptor)
    a = s * math.radians(26)
    n3 = Vector((math.cos(a), math.sin(a), 0))
    comp = 13.0 if s > 0 else 8.0
    caixa(f"LD14P - janela optica {s}", tuple(Vector((LX, 0, Z0 + 18)) + n3 * 28.8), (1.2, comp, 7.0),
          VISOR, G_LIDAR, 3.0, (0, 0, a))
cil("LD14P - motor", (LX, -44, Z0 - 12.0), (LX, -44, Z0 + 0.1), 12.4, BRANCO, G_LIDAR, n=48, chanfro=0.8)
cil("LD14P - base do motor", (LX, -44, Z0 - 12.6), (LX, -44, Z0 - 11.9), 11.0, ACO, G_LIDAR)
cil("LD14P - polia", (LX, -44, Z0 + 6), (LX, -44, Z0 + 7.2), 5.6, PLASTICO, G_LIDAR)
cil("LD14P - eixo da polia", (LX, -44, Z0 + 7.1), (LX, -44, Z0 + 7.8), 1.4, ACO, G_LIDAR)
prisma("LD14P - placa inferior", circulo(LX, 0, 23.0, 8), Z0 - 1.4, Z0 - 0.1, PCB, G_LIDAR)
caixa("LD14P - conector ZH 4 vias", (LX - 24, -9, Z0 - 3.2), (4, 8, 4), BRANCO, G_LIDAR)

# --------------------------------------------------------------- Vespa [FOTO]
for x in (-3, 58):
    for y in (-23, 23):
        cil(f"Vespa - espacador {x} {y}", (x, y, 46.5), (x, y, 52), 2.4, LATAO, G_VESPA, n=6)
        parafuso(f"Vespa - parafuso {x} {y}", (x, y, 53.6), (0, 0, 1), 2.4, G_VESPA)
prisma("Vespa - placa", [(-7, -24), (-4, -27), (60, -27), (63, -24), (63, 24), (60, 27), (-4, 27), (-7, 24)],
       52.0, 53.6, PCB, G_VESPA)
caixa("Vespa - modulo ESP32 (blindagem)", (12, 10, 55.2), (18, 17, 3.2), ACO, G_VESPA)
caixa("Vespa - base do modulo", (10.5, 10, 54.1), (26, 18.5, 1.0), PCB, G_VESPA, 0.1)
for k in range(6):
    caixa(f"Vespa - antena {k}", (-4.2 + (k % 2) * 1.8, 3.2 + k * 2.7, 54.7), (3.4, 0.7, 0.12), LATAO, G_VESPA, 0)
for i, y in enumerate((-15.5, -7.4, 0.7)):
    caixa(f"Vespa - borne {i}", (58.5, y, 58.6), (8.4, 7.7, 10), PLASTICO, G_VESPA, 0.5)
    for dy in (-1.9, 1.9):
        cil(f"Vespa - parafuso do borne {i} {dy}", (59, y + dy, 63.5), (59, y + dy, 63.9), 1.35, ACO, G_VESPA, n=18)
        caixa(f"Vespa - entrada do borne {i} {dy}", (62.75, y + dy, 57.5), (0.3, 2.4, 3), OCO, G_VESPA, 0)
caixa("Vespa - micro USB", (60.8, 14.5, 55.0), (6, 8, 2.8), ACO, G_VESPA, 0.8)
caixa("Vespa - abertura USB", (63.85, 14.5, 55.0), (0.2, 6.4, 1.5), OCO, G_VESPA, 0)
caixa("Vespa - LED verde", (52, 9, 54.2), (1.8, 1.2, 0.9), LED_V, G_VESPA, 0.2)
for nome, cx, cy, nx, ny in (("S", 26, -20, 8, 3), ("lateral A", 22, 23, 15, 1), ("lateral B", 22, -2, 10, 2), ("I2C", 2, -18, 4, 2)):
    caixa(f"Vespa - barra de pinos {nome}", (cx, cy, 54.9), (nx * 2.54, ny * 2.54, 2.5), PLASTICO, G_VESPA, 0.2)
    pinos = []
    for i in range(nx):
        for j in range(ny):
            x, y = cx + (i - (nx - 1) / 2) * 2.54, cy + (j - (ny - 1) / 2) * 2.54
            vs = [V(x + a * 0.32, y + b * 0.32, z) for z in (56.1, 61.8) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            pinos.append((vs, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]))
    juntar(f"Vespa - pinos {nome}", pinos, LATAO, G_VESPA)
for i, (x, y, a, b) in enumerate(((40, -8, 6, 6), (40, 4, 5, 4), (46, 18, 3, 5), (31, -9, 3, 3), (47, -19, 4, 3), (34, 15, 2, 4))):
    caixa(f"Vespa - componente {i}", (x, y, 54.4), (a, b, 1.5), OCO, G_VESPA, 0.2)
texto("Vespa - serigrafia RoboCore", "RoboCore", (34, 22.0 - 12.5, 53.7), 5.2, SILK, G_VESPA, (0, 0, math.radians(-90)))
texto("Vespa - serigrafia VESPA", "VESPA", (28.5, 5, 53.7), 5.6, SILK, G_VESPA, (0, 0, math.radians(-90)))

# --------------------------------------------------------------- BME688 [FOTO]
BX = 12.0
caixa("BME688 - suporte superior", (BX + 4, 0, 118), (9, 22, 3), PLASTICO, G_BME)
caixa("BME688 - suporte inferior", (BX + 4, 0, 101), (9, 22, 3), PLASTICO, G_BME)
caixa("BME688 - placa", (BX - 1.0, 0, 110), (1.6, 18, 26), PCB, G_BME, 0.3)
caixa("BME688 - sensor", (BX - 2.3, 0, 111), (1.0, 3, 3), ACO, G_BME, 0.2)
for z in (121, 99.5):
    caixa(f"BME688 - conector {z}", (BX - 3.0, 0, z), (2.4, 7, 4), BRANCO, G_BME, 0.3)
for i in range(5):
    cil(f"BME688 - pino {i}", (BX - 3.4, 6.6, 104 + i * 3), (BX - 1.8, 6.6, 104 + i * 3), 0.7, ACO, G_BME, n=12)
texto("BME688 - serigrafia", "BME688", (BX - 1.9, -5.8, 110), 3.4, SILKB, G_BME,
      (math.radians(90), math.radians(-90), math.radians(-90)))

# ------------------------------------------------------- porta-pilhas 4 vãos [FOTO]
BCX, BZ = -47.0, 46.5
caixa("Porta-pilhas - fundo", (BCX, 0, BZ + 1.2), (78, 76, 2.4), PLASTICO, G_BAT)
for s in (1, -1):
    caixa(f"Porta-pilhas - testeira {s}", (BCX, s * 36.4, BZ + 10), (78, 3.2, 20), PLASTICO, G_BAT, 0.8)
    caixa(f"Porta-pilhas - borda {s}", (BCX + s * 38.2, 0, BZ + 8), (1.6, 76, 16), PLASTICO, G_BAT, 0.5)
for k in (-1, 0, 1):
    caixa(f"Porta-pilhas - divisoria {k}", (BCX + k * 19, 0, BZ + 5.5), (1.2, 70, 8), PLASTICO, G_BAT, 0.3)
vaos = [BCX - 28.5, BCX - 9.5, BCX + 9.5, BCX + 28.5]
for i, x in enumerate(vaos[:2]):
    z = BZ + 12.0
    cil(f"Celula {i + 1} - involucro", (x, -31.5, z), (x, 30.8, z), 9.25, ROXO, G_BAT, n=48, chanfro=1.0)
    cil(f"Celula {i + 1} - polo positivo", (x, 30.8, z), (x, 33.2, z), 3.6, ACO, G_BAT)
    cil(f"Celula {i + 1} - polo negativo", (x, -32.4, z), (x, -31.4, z), 7.0, ACO, G_BAT)
# avaria visível numa célula (metal exposto): a célula deve ser substituída
for j, (dy, r) in enumerate(((-6.0, 2.1), (9.0, 1.2))):
    cil(f"AVARIA - metal exposto {j}", (vaos[0] + 1.5, dy, BZ + 20.9), (vaos[0] + 1.5, dy, BZ + 21.35), r, ACO, G_BAT, n=7)
for i, x in enumerate(vaos):
    for s in (1, -1):
        if i < 2:
            continue
        pts = []
        for k in range(0, 5 * 12 + 1):
            t = k / 12
            raio = 4.6 - t * 0.45
            pts.append((x + raio * math.cos(TAU * t), s * (34.6 - t * 1.5), BZ + 11.5 + raio * math.sin(TAU * t)))
        if s < 0:
            fio(f"Mola {i}", pts, ACO, G_BAT, 0.4)
        else:
            cil(f"Contato {i}", (x, 34.8, BZ + 11.5), (x, 32.6, BZ + 11.5), 2.6, LATAO, G_BAT)
    cil(f"Porta-pilhas - parafuso {i}", (x, 38.0, BZ + 6), (x, 38.5, BZ + 6), 2.4, OCO, G_BAT, n=18)
parafuso("Porta-pilhas - fixacao", (BCX + 19, 0, BZ + 2.4), (0, 0, 1), 3.0, G_BAT)

# ------------------------------------------------------------- voltímetro [FOTO]
caixa("Voltimetro - corpo", (-79, 0, 34.5), (17, 43, 23), PLASTICO, G_VOLT, 1.0)
prisma("Voltimetro - moldura", ret(0, 34.5, 48, 27), -89.6, -87.4, PLASTICO, G_VOLT, "YZ",
       furos=[ret(0, 34.5, 38, 18.5)], chanfro=0.6)
caixa("Voltimetro - visor", (-87.6, 0, 34.5), (0.4, 38, 18.5), VISOR, G_VOLT, 0)
texto("Voltimetro - leitura da foto", "7.87", (-88.1, 0, 34.5), 15.5, LED_R, G_VOLT,
      (math.radians(90), 0, math.radians(-90)))
caixa("Voltimetro - suporte", (-71, 0, 43), (8, 30, 5), PLASTICO, G_VOLT)

# ------------------------------------------------------- fiação e emendas [FOTO]
for i, (m, d) in enumerate(((FIO_P, -2.4), (FIO_B, -1.2), (FIO_A, 0.0), (FIO_P, 1.2))):
    fio(f"Fio I2C {i}", [(8.8, 7 + d * 0.4, 104 + i * 3), (1, 13 + d, 100), (-2, 12 + d, 82),
                         (-3, -14 + d, 70), (2 + d, -18, 61.5)], m, G_FIOS)
for i, (m, d) in enumerate(((FIO_B, -1.5), (FIO_K, -0.3), (FIO_G, 0.9), (FIO_R, 2.1))):
    fio(f"Cabo do LD14P {i}", [(13.5, -9 + d, Z0 - 3), (9, -15 + d, 112), (12 + d, -25, 86),
                              (18, -27 + d, 70), (22 + d * 1.5, -20, 61.5)], m, G_FIOS, 0.55)
for i, (m, y, fim) in enumerate(((FIO_R, -17.4, (69, -31, 28)), (FIO_K, -13.6, (69, -25, 28)),
                                 (FIO_R, -9.3, (48, 32, 31)), (FIO_K, -5.5, (48, 28, 26)),
                                 (FIO_R, -1.2, (62, -10, 30)), (FIO_K, 2.6, (62, -4, 30)))):
    fio(f"Fio de potencia {i}", [(62.5, y, 57), (72, y * 1.2, 52), (71, (y + fim[1]) / 2, 40),
                                 (fim[0] + 6, fim[1], fim[2] + 3), fim], m, G_FIOS, 1.0)
fio("Bateria positivo", [(-60, 37.5, 53), (-52, 43, 50), (-28, 42, 51), (-10, 30, 50), (8, 20, 44)], FIO_R, G_FIOS, 1.0)
fio("Bateria negativo", [(-40, 37.5, 51), (-30, 42, 55), (-14, 36, 49), (4, 14, 45)], FIO_K, G_FIOS, 1.0)
for y, x, z, ang in ((-28, 69, 27, -18), (-7, 62, 29, 12)):
    r = (0, 0, math.radians(ang))
    caixa(f"Emenda Wago {y} corpo", (x, y, z), (19, 13, 9), CLARO, G_FIOS, 1.0, r)
    caixa(f"Emenda Wago {y} alavanca", (x + 3.5, y, z + 5.0), (9, 11, 3), LARANJA, G_FIOS, 0.8, r)
laco = [(39, -53, 133), (36, -62, 118), (33, -58, 90), (30, -45, 68), (28, -42, 44),
        (24, -47, 62), (25, -56, 95), (30, -56, 128), (37, -50, 135)]
fio("Abracadeira de nylon", laco, PLASTICO, G_FIOS, 0.9)

# ------------------------------------------------------------------ estúdio
estudio = bpy.data.collections.new("Estudio (cameras e luz)")
cena.collection.children.link(estudio)
chao_me = bpy.data.meshes.new("Chao")
chao_me.from_pydata([V(-900, -900, -0.05), V(900, -900, -0.05), V(900, 900, -0.05), V(-900, 900, -0.05)], [], [(0, 1, 2, 3)])
chao_me.materials.append(mat("Mesa azul", (70, 90, 128), 0.55))
estudio.objects.link(bpy.data.objects.new("Chao (mesa)", chao_me))
mundo = bpy.data.worlds.new("Estudio")
mundo.use_nodes = True
fundo = mundo.node_tree.nodes["Background"]
fundo.inputs[0].default_value = (0.78, 0.8, 0.84, 1)
fundo.inputs[1].default_value = 0.75
cena.world = mundo


def mirar(o, alvo):
    o.rotation_euler = (Vector(alvo) - o.location).to_track_quat("-Z", "Y").to_euler()


for nome, pos, forca, tam in (("Luz principal", (260, -300, 420), 4.0, 250),
                              ("Luz de preenchimento", (-340, 120, 260), 2.2, 300),
                              ("Luz de recorte", (60, 360, 300), 3.0, 180)):
    l = bpy.data.lights.new(nome, "AREA")
    l.energy = forca
    l.size = tam * MM
    o = bpy.data.objects.new(nome, l)
    o.location = V(*pos)
    mirar(o, V(0, 0, 60))
    estudio.objects.link(o)

cameras = {}
for nome, pos, alvo, lente, orto in (
        ("Camera 3-4 ponta A", (360, -330, 270), (0, -4, 70), 60, 0),
        ("Camera 3-4 ponta B", (-360, 300, 260), (0, 0, 68), 60, 0),
        ("Camera lateral direita", (2, -600, 80), (2, 0, 80), 82, 0),
        ("Camera frente (LiDAR)", (600, 0, 170), (0, 0, 78), 85, 0),
        ("Camera traseira (voltimetro)", (-600, 0, 210), (0, 0, 76), 85, 0),
        ("Camera topo", (0, 0, 700), (0, 0, 60), 80, 0),
        ("Camera lateral cotada (ortografica)", (2, -600, 80), (2, 0, 80), 50, 230)):
    c = bpy.data.cameras.new(nome)
    c.lens = lente
    c.clip_start = 0.005
    if orto:
        c.type = "ORTHO"
        c.ortho_scale = orto * MM
    o = bpy.data.objects.new(nome, c)
    o.location = V(*pos)
    mirar(o, V(*alvo))
    if abs(pos[0]) < 1 and abs(pos[1]) < 1:
        o.rotation_euler = (0, 0, math.radians(-90))
    estudio.objects.link(o)
    cameras[nome] = o
cena.camera = cameras["Camera 3-4 ponta A"]
cena.render.engine = "BLENDER_EEVEE"
cena.render.resolution_x, cena.render.resolution_y = 1600, 1200
cena.view_settings.view_transform = "AgX"
cena.view_settings.look = "AgX - Medium High Contrast"
cena.view_settings.exposure = -0.2

notas = bpy.data.texts.new("LEIA-ME")
notas.write("Unmanned Ground Vehicle - Autonomous Mobile Robot\n\n"
            "Unidades: milimetros. +X = ponta do LiDAR, +Y = esquerda, Z = 0 no chao.\n\n"
            "Cotado no desenho oficial RoboCore Rocket Tank v1.0: chassi, esteiras, rodas, placas e furos.\n"
            "Torre: STL da peca impressa. LD14P: envelope do datasheet.\n"
            "Estimado pelas fotos (+/- 5 a 10 mm): eletronica, porta-pilhas, voltimetro, motores,\n"
            "BME688, emendas e fios. Nao usar essas partes para fabricar ou calcular colisao.\n"
            "A marca AVARIA reproduz a celula danificada vista nas fotos.\n\n"
            "Cada montagem e uma colecao com um objeto [grupo] que move todas as pecas.\n")

# vista inicial ao abrir o arquivo
for tela in bpy.data.screens:
    for area in tela.areas:
        if area.type != "VIEW_3D":
            continue
        sp = area.spaces.active
        sp.shading.type = "MATERIAL"
        sp.clip_start = 0.001
        sp.overlay.show_floor = False
        sp.overlay.show_axis_x = sp.overlay.show_axis_y = False
        r3 = sp.region_3d
        r3.view_location = V(0, 0, 70)
        r3.view_distance = 0.52
        r3.view_rotation = cameras["Camera 3-4 ponta A"].rotation_euler.to_quaternion()
        r3.view_perspective = "PERSP"
for o in bpy.data.objects:
    if o.type == "EMPTY":
        o.hide_viewport = False
        o.hide_render = True

bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in RAIZ_COL.all_objects if o.type == "MESH" for c in o.bound_box]
lim = [(min(p[i] for p in pts) / MM, max(p[i] for p in pts) / MM) for i in range(3)]
print("furos no conves/placa:", len(f_conves), len(f_principal))
print("limites mm (x, y, z):", [(round(a, 1), round(b, 1)) for a, b in lim])
for nome in ("Esteira esq - cinta", "Esteira esq - garras", "Conves dianteiro"):
    o = bpy.data.objects[nome]
    q = [o.matrix_world @ v.co for v in o.data.vertices]
    print(nome, [(round(min(p[i] for p in q) / MM, 1), round(max(p[i] for p in q) / MM, 1)) for i in range(3)])
print("objetos:", len(RAIZ_COL.all_objects))

bpy.ops.wm.save_as_mainfile(filepath=ARQUIVO, compress=True)
if PASTA_RENDER:
    for nome, cam in cameras.items():
        cena.camera = cam
        cena.render.filepath = os.path.join(PASTA_RENDER, nome.replace(" ", "_") + ".png")
        bpy.ops.render.render(write_still=True)
print("OK", ARQUIVO)
