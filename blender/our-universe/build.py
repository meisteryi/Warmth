"""
온기 · 우리의 우주 — Blender 빌드 진입점 (백그라운드 실행)

  blender -b --factory-startup -P blender/our-universe/build.py -- --design A --export --render --validate

옵션
  --design A|B|C|hangar     대상
  --quality hi|mobile|both  내보낼 품질 (기본 both)
  --export                  GLB 청크 내보내기 → public/our-universe/models/
  --render [views]          EEVEE 렌더 → blender/our-universe/renders/  (front,side,rear,three_q,interior,top)
  --stages                  단계별(1~30) 조립 상태 렌더
  --validate                부품 관통·조립 경로 검증 → renders/validate_<design>.json
  --res N                   렌더 해상도 (기본 900)
"""
import sys, os, json, math, time, importlib
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

import kit, materials, ship_common
for m in (kit, materials, ship_common):
    importlib.reload(m)

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_MODELS = os.path.join(ROOT, 'public', 'our-universe', 'models')
OUT_RENDERS = os.path.join(HERE, 'renders')
OUT_BLEND = os.path.join(HERE, 'blend')


def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {'design': 'A', 'quality': 'both', 'export': False, 'render': None, 'validate': False, 'res': 900, 'stages': False, 'nosave': False}
    i = 0
    while i < len(a):
        k = a[i]
        if k == '--design': o['design'] = a[i + 1]; i += 1
        elif k == '--quality': o['quality'] = a[i + 1]; i += 1
        elif k == '--export': o['export'] = True
        elif k == '--validate': o['validate'] = True
        elif k == '--stages': o['stages'] = True
        elif k == '--nosave': o['nosave'] = True
        elif k == '--res': o['res'] = int(a[i + 1]); i += 1
        elif k == '--render':
            if i + 1 < len(a) and not a[i + 1].startswith('--'):
                o['render'] = a[i + 1].split(','); i += 1
            else:
                o['render'] = ['front', 'side', 'rear', 'three_q', 'interior']
        i += 1
    return o


def design_module(d):
    mod = importlib.import_module({'A': 'design_a', 'B': 'design_b', 'C': 'design_c'}[d])
    importlib.reload(mod)
    return mod


def build_ship(design, quality, render_nodes):
    kit.clear_scene()
    kit.set_quality(quality)
    materials.use_design(design)
    materials.RENDER_NODES = render_nodes
    kit.register_materials(materials.make_material)
    coll = kit.collection(f'ship_{design}')
    mod = design_module(design)
    t = time.time()
    parts = mod.build(coll)
    objs = {}
    for key, pb in parts.items():
        objs[key] = pb.finish()
    # 디자인 메타 (런타임 카메라 등)
    meta = kit.empty(f'SHIP_{design}', (0, 0, 0), coll=coll, props={'design': design, 'title': mod.TITLE, **{k: v for k, v in mod.anchors().items()}})
    print(f'[build] design {design} {quality}: {len(parts)} parts, {time.time() - t:.1f}s')
    return parts, objs, mod


def stats(parts):
    out = {}
    tot = 0
    for key, pb in parts.items():
        tris = 0
        for ob in pb.root.children_recursive:
            if ob.type == 'MESH':
                tris += sum(len(p.vertices) - 2 for p in ob.data.polygons)
        out[key] = tris
        tot += tris
    out['_total'] = tot
    return out


def export_chunks(design, quality, parts):
    os.makedirs(OUT_MODELS, exist_ok=True)
    files = {}
    for chunk, keys in ship_common.CHUNKS.items():
        bpy.ops.object.select_all(action='DESELECT')
        for key in keys:
            pb = parts[key]
            pb.root.select_set(True)
            for ob in pb.root.children_recursive:
                ob.select_set(True)
        fn = os.path.join(OUT_MODELS, f'ship-{design}-{chunk}-{quality}.glb')
        bpy.ops.export_scene.gltf(
            filepath=fn, export_format='GLB', use_selection=True, export_extras=True, export_apply=True,
            export_yup=True, export_materials='EXPORT', export_cameras=False, export_lights=False,
            export_animations=False, export_texcoords=False, export_normals=True,
            export_meshopt_compression_enable=True,
        )
        files[chunk] = os.path.getsize(fn)
        print(f'[export] {os.path.basename(fn)} {files[chunk] / 1024:.0f} KB')
    return files


# ───────────────────────── 렌더 ─────────────────────────
def setup_render(res, transparent=False):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.film_transparent = transparent
    ee = sc.eevee
    for attr, val in (('taa_render_samples', 48), ('use_raytracing', True), ('use_shadows', True),
                      ('shadow_ray_count', 2), ('shadow_step_count', 8), ('use_fast_gi', True)):
        if hasattr(ee, attr):
            setattr(ee, attr, val)
    try:
        ee.ray_tracing_options.resolution_scale = '1'
    except Exception:
        pass
    sc.view_settings.view_transform = 'AgX'
    try:
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    # 월드: 따뜻한 격납고 톤 그라데이션 (반사용)
    w = bpy.data.worlds.get('studio') or bpy.data.worlds.new('studio')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    grad = nt.nodes.new('ShaderNodeTexGradient')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Rotation'].default_value = (0, -math.pi / 2, 0)
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.02, 0.022, 0.03, 1)
    ramp.color_ramp.elements[1].position = 0.62
    ramp.color_ramp.elements[1].color = (0.35, 0.33, 0.31, 1)
    e = ramp.color_ramp.elements.new(0.5)
    e.color = (0.09, 0.085, 0.08, 1)
    nt.links.new(tc.outputs['Generated'], mp.inputs['Vector'])
    nt.links.new(tc.outputs['Normal'], mp.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], grad.inputs['Vector'])
    nt.links.new(grad.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.0
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])


def studio(height):
    coll = kit.collection('studio')
    def area(name, loc, energy, color, size):
        L = bpy.data.lights.new(name, 'AREA')
        L.energy = energy
        L.color = color
        L.size = size
        ob = bpy.data.objects.new(name, L)
        coll.objects.link(ob)
        ob.location = loc
        d = Vector((0, 0, height * 0.45)) - Vector(loc)
        ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        return ob
    area('key', (-3.2, -4.2, 5.2), 1500, (1.0, 0.93, 0.84), 3.0)
    area('fill', (4.5, -2.5, 2.5), 500, (0.78, 0.86, 1.0), 4.0)
    area('rim', (1.5, 5.0, 4.5), 1300, (1.0, 0.9, 0.8), 2.5)
    area('top', (0, 0, 9), 450, (1, 1, 1), 6.0)
    # 바닥: 짙은 반광 금속 원판 (접촉 그림자·반사)
    import bmesh
    bm = kit.cylinder(14.0, 0.05, 128, (0, 0, -0.025))
    me = bpy.data.meshes.new('floor')
    bm.to_mesh(me)
    bm.free()
    mat = bpy.data.materials.new('floor_mat')
    mat.use_nodes = True
    b = mat.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.018, 0.018, 0.02, 1)
    b.inputs['Metallic'].default_value = 0.5
    b.inputs['Roughness'].default_value = 0.28
    me.materials.append(mat)
    fl = bpy.data.objects.new('floor', me)
    coll.objects.link(fl)
    return coll


CAMS = {
    # name: (azimuth deg from front(-Y) toward +X, elevation deg, distance factor, lens)
    'front': (0, 6, 2.3, 50),
    'side': (90, 6, 2.3, 50),
    'rear': (180, 8, 2.3, 50),
    'three_q': (-38, 18, 2.15, 50),
    'interior': (-35, 22, 2.0, 50),
    'top': (-30, 62, 2.3, 50),
    'cockpit': (0, 12, 0.85, 35),
}


def camera(view, height, radius):
    az, el, df, lens = CAMS[view]
    cam = bpy.data.cameras.new('cam')
    cam.lens = lens
    ob = bpy.data.objects.new('cam', cam)
    bpy.context.scene.collection.objects.link(ob)
    dist = height * df
    tgt = Vector((0, 0, height * 0.47))
    if view == 'cockpit':
        tgt = Vector((0, 0.1, 3.3))
        dist = 1.6
    a, e = math.radians(az), math.radians(el)
    loc = tgt + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
    ob.location = loc
    ob.rotation_euler = (tgt - loc).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = ob
    return ob


def render_views(design, parts, mod, views, res, suffix=''):
    os.makedirs(OUT_RENDERS, exist_ok=True)
    setup_render(res)
    studio(mod.anchors()['height'])
    H = mod.anchors()['height']
    for v in views:
        hidden = []
        if v in ('interior', 'cockpit'):
            hide_keys = ['skin_lower', 'skin_left', 'skin_right', 'skin_rear', 'nose', 'emblem'] if v == 'interior' else ['nose', 'canopy', 'skin_left', 'emblem']
            for k in hide_keys:
                for ob in parts[k].root.children_recursive:
                    if not ob.hide_render:
                        ob.hide_render = True
                        hidden.append(ob)
        cam = camera(v, H, mod.anchors()['radius'])
        fn = os.path.join(OUT_RENDERS, f'{design}_{v}{suffix}.png')
        bpy.context.scene.render.filepath = fn
        t = time.time()
        bpy.ops.render.render(write_still=True)
        print(f'[render] {os.path.basename(fn)} {time.time() - t:.1f}s')
        bpy.data.objects.remove(cam, do_unlink=True)
        for ob in hidden:
            ob.hide_render = False


def render_stages(design, parts, mod, res):
    """단계별 조립 상태: 단계 n 까지의 부품만 보이게 렌더 (1·2·29·30 은 작업대·연출 단계라 생략)."""
    setup_render(res)
    studio(mod.anchors()['height'])
    H = mod.anchors()['height']
    order = sorted(parts.items(), key=lambda kv: kv[1].stage)
    cam = camera('three_q', H, mod.anchors()['radius'])
    for i, (key, pb) in enumerate(order):
        for k2, pb2 in order:
            vis = pb2.stage <= pb.stage
            for ob in pb2.root.children_recursive:
                ob.hide_render = not vis
        fn = os.path.join(OUT_RENDERS, 'stages', f'{design}_stage{pb.stage:02d}_{key}.png')
        os.makedirs(os.path.dirname(fn), exist_ok=True)
        bpy.context.scene.render.filepath = fn
        bpy.ops.render.render(write_still=True)
        print(f'[stage] {os.path.basename(fn)}')
    for k2, pb2 in order:
        for ob in pb2.root.children_recursive:
            ob.hide_render = False


# ───────────────────────── 검증 ─────────────────────────
def world_bvh(pb, offset=Vector((0, 0, 0))):
    verts, polys = [], []
    for ob in pb.root.children_recursive:
        if ob.type != 'MESH':
            continue
        mw = ob.matrix_world
        base = len(verts)
        verts.extend([(mw @ v.co) + offset for v in ob.data.vertices])
        polys.extend([[base + i for i in p.vertices] for p in ob.data.polygons])
    if not polys:
        return None
    return BVHTree.FromPolygons(verts, polys, epsilon=0.0)


def world_mesh(pb, offset=Vector((0, 0, 0)), stride=1):
    verts, polys = [], []
    for ob in pb.root.children_recursive:
        if ob.type != 'MESH':
            continue
        mw = ob.matrix_world
        base = len(verts)
        verts.extend([(mw @ v.co) + offset for v in ob.data.vertices])
        polys.extend([[base + i for i in p.vertices] for p in ob.data.polygons])
    return verts, polys


def penetration(verts, bvh, tol=0.004, stride=2):
    """verts 중 다른 부품 표면 안쪽으로 tol 이상 파고든 정점 수 (접촉·볼트 체결면은 제외)."""
    n = 0
    for v in verts[::stride]:
        loc, nrm, idx, d = bvh.find_nearest(v, 0.08)
        if loc is None:
            continue
        if (v - loc).dot(nrm) < -tol:
            n += 1
    return n


def validate(design, parts, tol=0.004):
    """
    침투 깊이 기반 검증 (tol=4mm 이상 파고든 정점만 셈 — 맞닿는 체결면은 정상).
    1) 최종 위치에서 부품 쌍 침투
    2) 조립 경로: approach 방향 dist 거리에서 직선으로 들어오는 동안 이미 장착된 부품과의 침투
    """
    bpy.context.view_layer.update()
    order = sorted(parts.items(), key=lambda kv: kv[1].stage)
    meshes = {k: world_mesh(pb) for k, pb in order}
    bvhs = {k: (BVHTree.FromPolygons(v, p) if p else None) for k, (v, p) in meshes.items()}
    report = {'design': design, 'tol_m': tol, 'final': {}, 'path': {}}
    for i, (ka, pa) in enumerate(order):
        for kb, pbb in order[i + 1:]:
            if bvhs[ka] is None or bvhs[kb] is None:
                continue
            if not bvhs[ka].overlap(bvhs[kb]):
                continue
            n = penetration(meshes[ka][0], bvhs[kb], tol) + penetration(meshes[kb][0], bvhs[ka], tol)
            if n:
                report['final'][f'{ka}|{kb}'] = n
    for i, (key, pb) in enumerate(order):
        # 하위 pivot 에 approach 가 있으면 그 묶음은 따로 장착된다 (예: 착륙 다리를 하나씩 방사형으로)
        groups = {}
        for ob in pb.root.children_recursive:
            if ob.type != 'MESH':
                continue
            anc = ob.parent
            g = None
            while anc is not None and anc != pb.root:
                if 'approach' in anc.keys():
                    g = anc
                    break
                anc = anc.parent
            src = g if g is not None else pb.root
            groups.setdefault(src.name, (src, []))[1].append(ob)
        hits = {}
        for gname, (src, obs) in groups.items():
            appr = Vector(src['approach'])
            dist = src['dist']
            verts, polys = [], []
            for ob in obs:
                base = len(verts)
                verts.extend([ob.matrix_world @ v.co for v in ob.data.vertices])
                polys.extend([[base + j for j in p.vertices] for p in ob.data.polygons])
            if not polys:
                continue
            for s in range(1, 9):
                off = appr * dist * (s / 8)
                mv = [v + off for v in verts]
                mb = BVHTree.FromPolygons(mv, polys)
                for k2, pb2 in order[:i]:
                    if bvhs[k2] is None or not mb.overlap(bvhs[k2]):
                        continue
                    n = penetration(mv, bvhs[k2], tol, 3) + penetration(meshes[k2][0], mb, tol, 3)
                    if n:
                        hits[k2] = max(hits.get(k2, 0), n)
        if hits:
            report['path'][key] = hits
    fn = os.path.join(OUT_RENDERS, f'validate_{design}.json')
    os.makedirs(OUT_RENDERS, exist_ok=True)
    with open(fn, 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=1, ensure_ascii=False)
    print('[validate] final penetrations:', json.dumps(report['final']))
    print('[validate] path penetrations:', json.dumps(report['path']))
    return report


def main():
    o = args()
    d = o['design']
    if d == 'hangar':
        import hangar
        importlib.reload(hangar)
        hangar.main(o, OUT_MODELS, OUT_RENDERS, OUT_BLEND)
        return
    summary = {}
    qualities = ['hi', 'mobile'] if o['quality'] == 'both' else [o['quality']]
    if o['export']:
        for q in qualities:
            parts, objs, mod = build_ship(d, q, render_nodes=False)
            summary[q] = {'tris': stats(parts), 'bytes': export_chunks(d, q, parts)}
            if o['validate'] and q == 'hi':
                validate(d, parts)
    if o['render'] or o['stages'] or (o['validate'] and not o['export']):
        parts, objs, mod = build_ship(d, 'hi', render_nodes=True)
        if o['validate'] and not o['export']:
            validate(d, parts)
        if not o['nosave']:
            os.makedirs(OUT_BLEND, exist_ok=True)
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_BLEND, f'ship_{d}.blend'), compress=True)
        if o['render']:
            render_views(d, parts, mod, o['render'], o['res'])
        if o['stages']:
            render_stages(d, parts, mod, max(480, o['res'] // 2))
    if summary:
        fn = os.path.join(OUT_MODELS, f'ship-{d}.stats.json')
        with open(fn, 'w') as f:
            json.dump(summary, f, indent=1)
        print('[stats]', json.dumps({q: s['tris']['_total'] for q, s in summary.items()}))


if __name__ == "__main__":
    main()
