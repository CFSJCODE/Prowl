# Reconstrói o chassi do UGV-AMR (Rocket Tank) no Blender, seguindo o visual das
# 10 fotos reais do robô (mensagem do canal, 29/11/2026: esteiras com roliços e
# cubo amarelo visíveis, convés fino com caixa de pilhas e voltímetro, placa
# ESP32 exposta, torre bronze com o LD14P em cima). A versão anterior só juntava
# três caixas lisas ("um cubo com o suporte em cima", como o Cláudio resumiu);
# esta separa cada peça visível nas fotos, na mesma escala das cotas reais.
#
# Cotas medidas (fonte única, igual a Chassi_RocketTank.scad): 175 x 152 x 79,5 mm
# de chassi nu, entre-eixos 116 mm, 100 mm livres entre esteiras. O resto
# (diâmetro do roliço, tamanho da caixa de pilhas, do LD14P etc.) não tem cota
# própria no desenho oficial: foi ajustado nas fotos (proporção visual), não é
# medição — ver aviso no relatório do canal.
#
# Uso (headless, sem abrir a interface):
#   blender --background --python blender_build.py
#
# Saídas, nesta mesma pasta: preview_blender.png (render) e Chassi_RocketTank.glb.

import bpy
import math
import os
from mathutils import Vector

DIR = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------------------
# Cotas medidas (mesma fonte e mesmos valores de Chassi_RocketTank.scad)
# ---------------------------------------------------------------------------
COMPR = 0.175
LARG_TOTAL = 0.152
ALT = 0.0795           # altura do chassi nu (esteira + convés), medida
ENTRE_EIXOS = 0.116
LIDAR_DX = 0.039        # ponta A (+X); lido do modelo detalhado UGV_AMR_RocketTank.blend

# 30/11: valores corrigidos a partir do modelo detalhado (UGV_AMR_RocketTank.blend,
# cotado pelo desenho oficial via furos_topo.json) — substituem a estimativa de
# ontem (26 mm / rodas simétricas), que era por proporção de foto, não medida.
ESTEIRA_LARG = 0.018     # medida (era 26 mm estimado por foto)
# Centro da esteira em Y: a borda externa encosta na largura total medida
# (152 mm) — 63,5 mm (lido do modelo detalhado) deixava a esteira 7 mm mais
# estreita que a cota oficial, então uso a borda real como referência.
RODA_Y = LARG_TOTAL / 2 - ESTEIRA_LARG / 2
RODA_R_FRENTE = 0.0322   # medida: roda da ponta A (dianteira) é maior
RODA_R_TRAS = 0.0269     # medida: roda da ponta B (traseira) é menor — 5,3 mm de diferença

DECK_ESP = 0.005                              # ajustado na foto, não é cota
# Altura da correia (caixa) = do chão até a base do convés — fixa em ALT-DECK_ESP,
# não no raio da roda: como as rodas agora são assimétricas, usar o raio aqui
# deixava a correia baixa demais e abria um vão entre ela e o convés (defeito
# visto no Blender pelo Cláudio — "flutuando"). As duas rodas ficam dentro
# dessa altura (os raios reais, 32,2 e 26,9 mm, cabem em metade de 74,5 mm).
SPROCKET_R = (ALT - DECK_ESP) / 2

TOWER_STL = os.path.normpath(os.path.join(
    DIR, "..", "Modelo_3D_Suporte_LiDAR", "Suporte_LiDAR_LD14P",
    "Torre_LiDAR_RocketTank_v2.stl"))
TOWER_H = 0.050  # altura da torre, já cotada no .scad daquela peça

# ---------------------------------------------------------------------------
# Cena limpa
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'


def material(nome, cor_rgba, rugosidade=0.6, metalico=0.0, emissao=0.0):
    mat = bpy.data.materials.new(nome)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = cor_rgba
    bsdf.inputs["Roughness"].default_value = rugosidade
    bsdf.inputs["Metallic"].default_value = metalico
    if emissao > 0:
        bsdf.inputs["Emission Color"].default_value = cor_rgba
        bsdf.inputs["Emission Strength"].default_value = emissao
    return mat


mat_deck = material("Deck_Acrilico_Preto", (0.04, 0.04, 0.045, 1.0), 0.35)
mat_esteira = material("Esteira_Borracha", (0.015, 0.015, 0.015, 1.0), 0.85)
mat_roliço = material("Roliço_Amarelo", (0.75, 0.62, 0.08, 1.0), 0.45)
mat_torre = material("Torre_Bronze", (0.45, 0.30, 0.12, 1.0), 0.45, 0.6)
mat_bateria_caixa = material("Caixa_Pilhas", (0.03, 0.03, 0.03, 1.0), 0.5)
mat_pilha = material("Pilha_18650", (0.35, 0.05, 0.45, 1.0), 0.3)
mat_display = material("Display_Voltimetro", (0.9, 0.05, 0.03, 1.0), 0.4, emissao=2.0)
mat_pcb = material("PCB_Verde", (0.05, 0.25, 0.08, 1.0), 0.55)
mat_chip = material("Chip_Preto", (0.02, 0.02, 0.02, 1.0), 0.3)
mat_lidar = material("LiDAR_Corpo", (0.03, 0.03, 0.03, 1.0), 0.35)
mat_lidar_tampa = material("LiDAR_Tampa", (0.65, 0.15, 0.08, 1.0), 0.45)
mat_motor_branco = material("Motor_Branco", (0.85, 0.84, 0.80, 1.0), 0.4)
mat_motor_preto = material("Caixa_Reducao_Preta", (0.03, 0.03, 0.03, 1.0), 0.4)


def grupo(nome):
    """Empty vazio que representa uma montagem real (Chassi, Esteiras, Motor...).
    Vira um nó de verdade na hierarquia, inclusive na exportação glTF — não é
    só um nome solto: toda peça dessa montagem é filha dele de fato."""
    bpy.ops.object.empty_add(type='PLAIN_AXES', radius=0.01)
    emp = bpy.context.active_object
    emp.name = nome
    return emp


def _parentear(obj, g):
    if g is not None:
        obj.parent = g
        obj.matrix_parent_inverse = g.matrix_world.inverted()


def cubo(nome, dim, loc, mat, rot=(0, 0, 0), g=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = nome
    obj.scale = (dim[0] / 2, dim[1] / 2, dim[2] / 2)
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    _parentear(obj, g)
    return obj


def cilindro(nome, r, h, loc, mat, rot=(0, 0, 0), segs=28, g=None):
    bpy.ops.mesh.primitive_cylinder_add(
        radius=r, depth=h, location=loc, rotation=rot, vertices=segs)
    obj = bpy.context.active_object
    obj.name = nome
    obj.data.materials.append(mat)
    _parentear(obj, g)
    return obj


EIXO_Y = math.radians(90)  # deita o cilindro com o eixo ao longo de Y

# ---------------------------------------------------------------------------
# Montagens reais: cada Empty abaixo é um nó de verdade na hierarquia (inclusive
# no .glb exportado) — "separação real", não só nomes soltos no mesmo nível.
# ---------------------------------------------------------------------------
g_chassi = grupo("Chassi (convés)")
g_esteira_a = grupo("Esteira esquerda")
g_esteira_b = grupo("Esteira direita")
g_bateria = grupo("Bateria")
g_eletronica = grupo("Placa ESP32 / driver")
g_torre = grupo("Torre do LiDAR")
g_sensor = grupo("Sensor LD14P")
g_motor = grupo("Motor (visível junto à torre)")

# ---------------------------------------------------------------------------
# Esteiras: roliços (cubo de roda) + correia (caixa entre os dois roliços) +
# ressaltos de banda de rodagem — não é mais uma caixa lisa.
# ---------------------------------------------------------------------------
VAO_ESTEIRAS = 2 * RODA_Y - ESTEIRA_LARG  # vão livre entre as esteiras, derivado das medidas acima

for lado, y, g_lado in (("A", RODA_Y, g_esteira_a), ("B", -RODA_Y, g_esteira_b)):
    cubo(f"Esteira_{lado}_Correia", (ENTRE_EIXOS, ESTEIRA_LARG, 2 * SPROCKET_R),
         (0, y, SPROCKET_R), mat_esteira, g=g_lado)
    # Roda da ponta A (dianteira, +X) é maior que a da ponta B (traseira, -X) —
    # 5,3 mm de diferença, medida no modelo detalhado; não são mais simétricas.
    for x, r in ((ENTRE_EIXOS / 2, RODA_R_FRENTE), (-ENTRE_EIXOS / 2, RODA_R_TRAS)):
        # Nas fotos a roda é preta (mesma esteira) com só o cubo/coroa amarelo
        # visível no meio — não um disco amarelo inteiro.
        cilindro(f"Roda_{lado}_{x:.3f}", r, ESTEIRA_LARG,
                 (x, y, r), mat_esteira, rot=(EIXO_Y, 0, 0), g=g_lado)
        cilindro(f"Cubo_{lado}_{x:.3f}", r * 0.40, ESTEIRA_LARG * 1.08,
                 (x, y, r), mat_roliço, rot=(EIXO_Y, 0, 0), g=g_lado)
    # ressaltos da banda de rodagem (topo e base da correia), só visual
    n_ressaltos = 12
    for i in range(n_ressaltos + 1):
        x = -ENTRE_EIXOS / 2 + i * (ENTRE_EIXOS / n_ressaltos)
        for z in (0.0015, 2 * SPROCKET_R - 0.0015):
            cubo(f"Ressalto_{lado}_{i}_{z:.3f}", (0.004, ESTEIRA_LARG * 1.02, 0.003),
                 (x, y, z), mat_esteira, g=g_lado)

# ---------------------------------------------------------------------------
# Convés (placa fina sobre as esteiras — não um bloco maciço até 79,5 mm)
# ---------------------------------------------------------------------------
cubo("Conves", (COMPR, VAO_ESTEIRAS, DECK_ESP), (0, 0, ALT - DECK_ESP / 2), mat_deck, g=g_chassi)

# ---------------------------------------------------------------------------
# Caixa de pilhas + 2 células 18650 + voltímetro, na ponta B (-X), como nas fotos.
# Posição em X corrigida pelo modelo detalhado (porta-pilhas real em X=-47 mm);
# a altura (Z) continua aproximada sobre o convés — o modelo detalhado tem a
# bateria dentro do casco, não empilhada, e essa diferença ainda não foi
# refeita aqui (ver aviso no relatório do canal).
# ---------------------------------------------------------------------------
BAT_X = -0.047
cubo("Caixa_Pilhas", (0.075, 0.062, 0.028), (BAT_X, 0, ALT + 0.014), mat_bateria_caixa, g=g_bateria)
for y in (-0.011, 0.011):
    cilindro("Pilha_18650", 0.0090, 0.065, (BAT_X, y, ALT + 0.028), mat_pilha,
             rot=(0, EIXO_Y, 0), g=g_bateria)
cubo("Display_Voltimetro", (0.004, 0.040, 0.020),
     (BAT_X - 0.0395, 0, ALT + 0.010), mat_display, g=g_bateria)

# ---------------------------------------------------------------------------
# Placa ESP32 / driver, entre a caixa de pilhas e a torre (como nas fotos).
# Posição em X corrigida pelo modelo detalhado (Vespa real em X=28 mm, bem
# mais perto da torre do que a estimativa de ontem).
# ---------------------------------------------------------------------------
PCB_X = 0.028
cubo("PCB_Controle", (0.050, 0.040, 0.0016), (PCB_X, 0, ALT + 0.0028), mat_pcb, g=g_eletronica)
for dx, dy in ((-0.012, 0.008), (0.010, -0.006)):
    cubo("Chip", (0.008, 0.008, 0.004), (PCB_X + dx, dy, ALT + 0.0055), mat_chip, g=g_eletronica)

# ---------------------------------------------------------------------------
# Torre do LiDAR: peça real já modelada e cotada, só importada e posicionada
# ---------------------------------------------------------------------------
bpy.ops.wm.stl_import(filepath=TOWER_STL)
torre = bpy.context.selected_objects[0]
torre.name = "Torre_LiDAR"
torre.scale = (0.001, 0.001, 0.001)
torre.location = (LIDAR_DX, 0, ALT)
torre.data.materials.append(mat_torre)
_parentear(torre, g_torre)

# ---------------------------------------------------------------------------
# LD14P (disco preto, tampa central avermelhada, lóbulo do motor de lado) em
# cima da torre — a torre é só o suporte; o sensor em si não tinha peça 3D.
# ---------------------------------------------------------------------------
LIDAR_Z = ALT + TOWER_H
cilindro("LiDAR_Corpo", 0.035, 0.028, (LIDAR_DX, 0, LIDAR_Z + 0.014), mat_lidar, segs=40, g=g_sensor)
cilindro("LiDAR_Tampa", 0.011, 0.004, (LIDAR_DX, 0, LIDAR_Z + 0.030), mat_lidar_tampa, segs=24, g=g_sensor)
cubo("LiDAR_Lóbulo_Motor", (0.012, 0.014, 0.014), (LIDAR_DX, 0.040, LIDAR_Z + 0.014), mat_lidar, g=g_sensor)

# ---------------------------------------------------------------------------
# Motorzinho branco + caixa de redução preta, encostado na base da torre
# (visível nas fotos 647094/647080; posição ajustada na foto, não é cota).
# Os dois motores que giram as esteiras ficam fechados dentro do chassi — não
# aparecem em nenhuma foto, então não entraram como peça própria (não inventar
# o que não foi visto).
# ---------------------------------------------------------------------------
cilindro("Motor_Branco", 0.009, 0.022, (LIDAR_DX - 0.028, 0.018, ALT + 0.011),
         mat_motor_branco, rot=(EIXO_Y, 0, math.radians(20)), g=g_motor)
cubo("Caixa_Reducao", (0.018, 0.014, 0.016), (LIDAR_DX - 0.010, 0.018, ALT + 0.008),
     mat_motor_preto, g=g_motor)

# ---------------------------------------------------------------------------
# Conferência da separação real (sai no log do terminal, não só promessa)
# ---------------------------------------------------------------------------
print("\n== Montagens (hierarquia real) ==")
for g in (g_chassi, g_esteira_a, g_esteira_b, g_bateria, g_eletronica, g_torre, g_sensor, g_motor):
    filhos = [o.name for o in bpy.data.objects if o.parent == g]
    print(f"  {g.name}: {filhos}")

ALT_TOTAL = LIDAR_Z + 0.030  # conferência: ~165 mm, perto dos ~170 mm estimados por foto

# ---------------------------------------------------------------------------
# Luz de estúdio clara (fundo claro, um único acento) e câmera em 3/4
# ---------------------------------------------------------------------------
def mirar(obj, alvo):
    direcao = Vector(alvo) - obj.location
    obj.rotation_euler = direcao.to_track_quat('-Z', 'Y').to_euler()


CENTRO = Vector((0.0, 0.0, ALT_TOTAL * 0.45))

bpy.ops.object.light_add(type='AREA', radius=0.15, location=(0.35, -0.35, 0.40))
key = bpy.context.active_object
key.data.energy = 5.0
mirar(key, CENTRO)

bpy.ops.object.light_add(type='AREA', radius=0.18, location=(-0.28, 0.22, 0.28))
fill = bpy.context.active_object
fill.data.energy = 1.5
mirar(fill, CENTRO)

bpy.context.scene.world = bpy.data.worlds.new("Mundo")
bpy.context.scene.world.use_nodes = True
bg = bpy.context.scene.world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.94, 0.94, 0.90, 1.0)
bg.inputs[1].default_value = 1.0

bpy.ops.object.camera_add(location=(0.36, -0.36, 0.26))
cam = bpy.context.active_object
cam.data.lens = 42
mirar(cam, CENTRO)
scene.camera = cam

# ---------------------------------------------------------------------------
# Render (Eevee, rápido) e exportação glTF
# ---------------------------------------------------------------------------
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 1100
scene.render.resolution_y = 800
scene.render.filepath = os.path.join(DIR, "preview_blender.png")
bpy.ops.render.render(write_still=True)

bpy.ops.export_scene.gltf(
    filepath=os.path.join(DIR, "Chassi_RocketTank.glb"),
    export_format='GLB')

print("OK: render e GLB exportados em", DIR, "- altura total ~%.1f mm" % (ALT_TOTAL * 1000))
