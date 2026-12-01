"""Exporta o .blend original para GLB do painel, sem salvar/modificar o original.

blender --background --disable-autoexec UGV_AMR_RocketTank.blend --python exportar_painel.py
Remove chanfros de apresentação, simplifica malhas, reduz curvas e quantiza a 0,05 mm.
Mantém todas as peças, seus materiais, posições e furos do arquivo de origem.
"""
import bpy, json, struct, math, hashlib
from pathlib import Path
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/lidar-modelo-20261130/modelo-original.glb'
doc = {'asset':{'version':'2.0','generator':'UGV-AMR exportar_painel.py'},
       'extensionsUsed':['KHR_mesh_quantization'],'extensionsRequired':['KHR_mesh_quantization'],
       'scene':0,'scenes':[{'nodes':[]}],'nodes':[],'meshes':[],
       'materials':[],'accessors':[],'bufferViews':[],'buffers':[]}
binary = bytearray()
materials = {}
groups = {}
# Convenção do painel: ponta A (LiDAR) em +X e ponta B (voltímetro) em -X, como no .blend.
# Quem vira o voltímetro para a frente é o painel, quando a placa informa frente B.
# Só converte Z-up do Blender para Y-up do glTF: (x,z,-y).
orient = Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))

def accessor(values, fmt, typ, bounds=False, normalized=False):
    while len(binary)%4: binary.append(0)
    start=len(binary)
    for v in values:
        binary.extend(struct.pack('<'+fmt,*v))
        if fmt=='3h': binary.extend(b'\0\0')  # alinhamento de vértice glTF em 4 bytes
    view=len(doc['bufferViews'])
    doc['bufferViews'].append({'buffer':0,'byteOffset':start,'byteLength':len(binary)-start})
    a={'bufferView':view,'componentType':{'3h':5122,'4b':5120,'H':5123}[fmt],
       'count':len(values),'type':typ}
    if fmt=='3h': doc['bufferViews'][view]['byteStride']=8
    if fmt=='4b': doc['bufferViews'][view]['byteStride']=4
    if normalized: a['normalized']=True
    if bounds:
        a['min']=[min(v[i] for v in values) for i in range(3)]
        a['max']=[max(v[i] for v in values) for i in range(3)]
    doc['accessors'].append(a)
    return len(doc['accessors'])-1

def part(o):
    names=[]
    while o:
        names.append(o.name)
        o=o.parent
    text=' / '.join(names)
    # O .blend nomeia os lados olhando para +X; com a frente física em -X eles se trocam.
    if '02 Esteira esquerda' in text: return 'Esteira direita'
    if '03 Esteira direita' in text: return 'Esteira esquerda'
    if '09 Porta-pilhas' in text: return 'Bateria'
    if '05 Torre' in text or '06 LiDAR' in text: return 'Sensor LD14P'
    if any(s in text for s in ['07 RoboCore','08 Sensor','10 Voltimetro','11 Fiacao']): return 'Placa ESP32'
    return 'Chassi'

objects=[o for o in bpy.context.scene.objects if o.type in {'MESH','CURVE','FONT'} and o.parent]
for o in objects:
    for m in o.modifiers:
        if m.type=='BEVEL': m.show_viewport=False
    if o.type in {'CURVE','FONT'}:
        o.data.resolution_u=3
        o.data.bevel_resolution=1
    if o.type=='MESH' and len(o.data.polygons)>12:
        m=o.modifiers.new('LOD painel','DECIMATE')
        m.ratio=max(.12, 12 / len(o.data.polygons))
        m.use_collapse_triangulate=True
deps=bpy.context.evaluated_depsgraph_get()
for o in objects:
    ev=o.evaluated_get(deps)
    mesh=ev.to_mesh()
    mesh.calc_loop_triangles()
    mat=orient @ o.matrix_world
    norm=mat.to_3x3().inverted().transposed()
    for tri in mesh.loop_triangles:
        material=mesh.materials[tri.material_index] if mesh.materials else None
        name=material.name if material else 'Sem material'
        if name not in materials:
            materials[name]=len(doc['materials'])
            color=list(material.diffuse_color) if material else [.4,.4,.4,1]
            # glTF usa fator de cor linear; o painel aplica a curva de exibição.
            doc['materials'].append({'name':'Esteira_Borracha' if 'Borracha' in name else name,
                'pbrMetallicRoughness':{'baseColorFactor':color,'metallicFactor':0,'roughnessFactor':.65}})
        key=(part(o),materials[name])
        if key not in groups: groups[key]=({},[],[],[])
        lookup,pos,nor,idx=groups[key]
        for vi,li in zip(tri.vertices,tri.loops):
            v=mat @ mesh.vertices[vi].co
            n=(norm @ mesh.corner_normals[li].vector).normalized()
            pv=tuple(round(c/.00005) for c in v)
            nv=tuple(round(c*127) for c in n)+(0,)
            signature=pv+nv
            if signature not in lookup:
                lookup[signature]=len(pos);pos.append(pv);nor.append(nv)
            idx.append((lookup[signature],))
    ev.to_mesh_clear()
for (group,material),(_,pos,nor,idx) in groups.items():
    if len(pos)>65535: raise RuntimeError('Grupo excede índices de 16 bits')
    mesh_id=len(doc['meshes'])
    doc['meshes'].append({'primitives':[{'attributes':{'POSITION':accessor(pos,'3h','VEC3',True),
        'NORMAL':accessor(nor,'4b','VEC3',normalized=True)},'indices':accessor(idx,'H','SCALAR'),'material':material}]})
    doc['scenes'][0]['nodes'].append(len(doc['nodes']))
    doc['nodes'].append({'name':group,'mesh':mesh_id,'scale':[.00005]*3})
doc['buffers']=[{'byteLength':len(binary)}]
doc['asset']['extras']={'source_sha256':hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest(),
    'objects':len(objects),'front':'voltmeter at -X; viewer turns it forward','position_rounding_mm':.05}
js=json.dumps(doc,separators=(',',':'),ensure_ascii=True).encode()
js+=b' '*((-len(js))%4)
binary+=b'\0'*((-len(binary))%4)
data=struct.pack('<III',0x46546c67,2,28+len(js)+len(binary))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(binary),0x004e4942)+binary
OUT.parent.mkdir(parents=True,exist_ok=True)
OUT.write_bytes(data)
print(json.dumps({'output':str(OUT),'bytes':len(data),'triangles':sum(len(g[3])//3 for g in groups.values()),'objects':len(objects)}))
