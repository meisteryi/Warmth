"""
온기 · 우리의 우주 — Blender 절차적 모델링 키트 (bmesh 기반)

모든 형상은 스크립트로 재현 가능하게 만든다. 좌표계(Blender): Z 위, 우주선 정면 = -Y, 우주선 왼쪽 = +X.
glTF 내보내기 시 Y-up 으로 변환되므로 three.js 에서는 정면 = +Z.

핵심 개념
- Q: 품질 프로파일 (hi = 렌더·데스크톱 원본, mobile = 아이폰용 경량). 세그먼트 수·베벨 분할·리벳 밀도를 조절.
- PartBuilder: 한 부품의 형상을 (pivot, 재질) 단위로 하나의 메시로 병합해 draw call 을 줄인다.
  부품 루트 Empty = 장착 앵커(최종 위치), pivot Empty = 회전축(날개 힌지, 터빈 축 등).
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix, Quaternion

TAU = math.tau


# ───────────────────────── 품질 프로파일 ─────────────────────────
class Quality:
    def __init__(self, name):
        self.name = name
        hi = name == 'hi'
        self.seg = 64 if hi else 36          # 큰 회전체 둘레 분할
        self.seg_s = 24 if hi else 14        # 작은 원통(배관·스트럿)
        self.seg_xs = 12 if hi else 8        # 아주 작은 원통(볼트·핀)
        self.bevel_seg = 3 if hi else 2      # 베벨 분할
        self.rivet = 1.0 if hi else 0.45     # 리벳 밀도 비율
        self.pipe_step = 0.035 if hi else 0.06
        self.detail = hi                     # 미세 디테일(나사산·용접 비드 등)


Q = Quality('hi')


def set_quality(name):
    global Q
    Q = Quality(name)
    return Q


# ───────────────────────── 장면 유틸 ─────────────────────────
def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.cameras, bpy.data.lights, bpy.data.images):
        for d in list(coll):
            coll.remove(d)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)


def collection(name, parent=None):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    p = parent or bpy.context.scene.collection
    if c.name not in [x.name for x in p.children]:
        p.children.link(c)
    return c


def empty(name, loc=(0, 0, 0), parent=None, coll=None, props=None, rot=None, size=0.1):
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_size = size
    ob.empty_display_type = 'PLAIN_AXES'
    (coll or bpy.context.scene.collection).objects.link(ob)
    if parent is not None:
        bpy.context.view_layer.update()
        ob.parent = parent
        # 부모 기준 위치가 아니라 월드 위치로 지정한다
        ob.matrix_world = Matrix.Translation(Vector(loc)) @ (rot.to_matrix().to_4x4() if rot else Matrix())
    else:
        ob.location = loc
        if rot is not None:
            ob.rotation_mode = 'QUATERNION'
            ob.rotation_quaternion = rot
    for k, v in (props or {}).items():
        ob[k] = v
    return ob


# ───────────────────────── bmesh 기본 도형 ─────────────────────────
def _tmp():
    return bmesh.new()


def bm_merge(dst, src, mtx=None):
    """src bmesh 를 (변환 후) dst 에 덧붙인다."""
    if mtx is not None:
        bmesh.ops.transform(src, matrix=mtx, verts=src.verts)
    me = bpy.data.meshes.new('_merge_tmp')
    src.to_mesh(me)
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)
    src.free()


def bevel_edges(bm, edges, offset, segs=None, profile=0.5):
    edges = [e for e in edges if e.is_valid]
    if not edges or offset <= 0:
        return
    bmesh.ops.bevel(bm, geom=edges, offset=offset, offset_type='OFFSET', segments=segs or Q.bevel_seg,
                    profile=profile, affect='EDGES', clamp_overlap=True, harden_normals=False)


def bevel_sharp(bm, offset, angle_deg=40, segs=None):
    """일정 각도 이상 꺾인 모서리만 실제 형상으로 베벨 (프라모델 같은 부드러운 하이라이트)."""
    bm.normal_update()
    lim = math.radians(angle_deg)
    edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > lim]
    bevel_edges(bm, edges, offset, segs)


def box(size, center=(0, 0, 0), bevel=0.0, segs=None):
    bm = _tmp()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel:
        bevel_edges(bm, list(bm.edges), min(bevel, min(size) * 0.45), segs)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm


def cylinder(r, h, segs=None, center=(0, 0, 0), bevel=0.0, r2=None, cap=True):
    """Z 축 원통(또는 원뿔대). center = 중심."""
    bm = _tmp()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs or Q.seg_s,
                          radius1=r, radius2=r if r2 is None else r2, depth=h)
    if bevel and cap:
        ring = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > math.radians(50)]
        bevel_edges(bm, ring, bevel)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm


def lathe(profile, segs=None, theta0=0.0, theta1=TAU, cap_bottom=False, cap_top=False):
    """회전체. profile = [(r, z), ...] 아래→위. 완전한 원이면 이음새를 닫는다."""
    segs = segs or Q.seg
    full = abs((theta1 - theta0) - TAU) < 1e-6
    n = segs if full else segs + 1
    bm = _tmp()
    rings = []
    for (r, z) in profile:
        ring = []
        for i in range(n):
            t = theta0 + (theta1 - theta0) * i / segs
            ring.append(bm.verts.new((r * math.cos(t), r * math.sin(t), z)))
        rings.append(ring)
    m = segs if full else segs
    for a, b in zip(rings[:-1], rings[1:]):
        for i in range(m):
            j = (i + 1) % n
            if a[i] is a[j]:
                continue
            try:
                bm.faces.new((a[i], a[j], b[j], b[i]))
            except ValueError:
                pass
    if full and cap_bottom and profile[0][0] > 1e-5:
        bm.faces.new(list(reversed(rings[0])))
    if full and cap_top and profile[-1][0] > 1e-5:
        bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def solid_lathe(outer, thickness, segs=None, theta0=0.0, theta1=TAU, bevel=0.0):
    """두께가 있는 회전체 껍데기 (외장판·엔진 벨). outer profile 에서 법선 방향 안쪽으로 thickness."""
    inner = []
    for i, (r, z) in enumerate(outer):
        a = outer[max(i - 1, 0)]
        b = outer[min(i + 1, len(outer) - 1)]
        dr, dz = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dr, dz) or 1
        nr, nz = dz / L, -dr / L  # 바깥 법선
        inner.append((max(r - nr * thickness, 0.0), z - nz * thickness))
    prof = list(outer) + list(reversed(inner)) + [outer[0]]
    bm = lathe(prof[:-1] + [outer[0]], segs, theta0, theta1)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if bevel:
        bevel_sharp(bm, bevel, 50)
    return bm


def shell_patch(rfun, z0, z1, t0, t1, thk, segs_t=None, segs_z=None, bevel=0.006, inset=0.0):
    """곡면 외장판: 반경 함수 r(z), 높이 z0..z1, 각도 t0..t1. 두께 thk, 가장자리 실제 베벨."""
    segs_t = segs_t or max(4, int(Q.seg * (t1 - t0) / TAU) + 2)
    segs_z = segs_z or max(2, int((z1 - z0) / 0.08))
    bm = _tmp()
    def ring_pts(off):
        grid = []
        for iz in range(segs_z + 1):
            z = z0 + (z1 - z0) * iz / segs_z
            r = rfun(z) - off
            row = []
            for it in range(segs_t + 1):
                t = t0 + (t1 - t0) * it / segs_t
                row.append(bm.verts.new((r * math.cos(t), r * math.sin(t), z)))
            grid.append(row)
        return grid
    o = ring_pts(-inset)
    i = ring_pts(thk - inset)
    Z, T = segs_z, segs_t
    for iz in range(Z):
        for it in range(T):
            bm.faces.new((o[iz][it], o[iz][it + 1], o[iz + 1][it + 1], o[iz + 1][it]))
            bm.faces.new((i[iz][it], i[iz + 1][it], i[iz + 1][it + 1], i[iz][it + 1]))
    for iz in range(Z):  # 좌우 옆면
        bm.faces.new((o[iz][0], o[iz + 1][0], i[iz + 1][0], i[iz][0]))
        bm.faces.new((o[iz][T], i[iz][T], i[iz + 1][T], o[iz + 1][T]))
    for it in range(T):  # 위아래 옆면
        bm.faces.new((o[0][it], i[0][it], i[0][it + 1], o[0][it + 1]))
        bm.faces.new((o[Z][it], o[Z][it + 1], i[Z][it + 1], i[Z][it]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bevel_sharp(bm, min(bevel, thk * 0.45), 60)
    return bm


def tube_path(points, r, segs=None, closed=False, cap=True, smooth_corners=0.0):
    """경로를 따라 원형 단면을 스윕 (배관·케이블). 평행 이동 프레임으로 꼬임 방지."""
    segs = segs or Q.seg_s
    pts = [Vector(p) for p in points]
    if smooth_corners > 0 and len(pts) > 2:
        pts = round_corners(pts, smooth_corners)
    bm = _tmp()
    tangents = []
    for k in range(len(pts)):
        a = pts[max(k - 1, 0)]
        b = pts[min(k + 1, len(pts) - 1)]
        tangents.append((b - a).normalized())
    up = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = tangents[0].cross(up).normalized()
    rings = []
    for k, p in enumerate(pts):
        t = tangents[k]
        if k > 0:
            nrm = (nrm - t * nrm.dot(t)).normalized()
        bin_ = t.cross(nrm)
        ring = [bm.verts.new(p + (nrm * math.cos(TAU * i / segs) + bin_ * math.sin(TAU * i / segs)) * r) for i in range(segs)]
        rings.append(ring)
    for a, b in zip(rings[:-1], rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap and not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def round_corners(pts, radius):
    """폴리라인 모서리를 원호로 둥글게 (배관 벤딩)."""
    out = [pts[0]]
    for k in range(1, len(pts) - 1):
        a, b, c = pts[k - 1], pts[k], pts[k + 1]
        d1 = (a - b)
        d2 = (c - b)
        l1, l2 = d1.length, d2.length
        rr = min(radius, l1 * 0.45, l2 * 0.45)
        p1 = b + d1.normalized() * rr
        p2 = b + d2.normalized() * rr
        steps = max(3, int(rr / Q.pipe_step) + 2)
        for s in range(steps + 1):
            t = s / steps
            # 2차 베지어
            q = p1 * (1 - t) ** 2 + b * 2 * (1 - t) * t + p2 * t * t
            out.append(q)
    out.append(pts[-1])
    # 긴 직선 구간은 그대로 (정점 절약)
    return out


def orient_to(direction, up_hint=None):
    """Z 축을 direction 으로 돌리는 회전 행렬(4x4)."""
    d = Vector(direction).normalized()
    q = Vector((0, 0, 1)).rotation_difference(d)
    return q.to_matrix().to_4x4()


def place(bm, loc=(0, 0, 0), direction=None, rot_z=0.0, scale=None):
    """bmesh 를 Z축 기준으로 rot_z 회전 → direction 정렬 → loc 로 이동."""
    m = Matrix.Translation(Vector(loc))
    if direction is not None:
        m = m @ orient_to(direction)
    if rot_z:
        m = m @ Matrix.Rotation(rot_z, 4, 'Z')
    if scale is not None:
        m = m @ Matrix.Diagonal(Vector(scale).to_4d())
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return bm


def strut(p0, p1, r, segs=None, sleeve=True):
    """두 점을 잇는 스트럿 + 양 끝 슬리브 (실제 연결 구조)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    bm = cylinder(r, L, segs, (0, 0, 0), bevel=r * 0.25)
    if sleeve:
        for s in (-1, 1):
            sl = cylinder(r * 1.45, min(L * 0.12, r * 4), segs, (0, 0, s * (L / 2 - min(L * 0.06, r * 2))), bevel=r * 0.2)
            bm_merge(bm, sl)
    place(bm, (p0 + p1) / 2, d)
    return bm


def hex_bolt(r=0.012, h=0.008, washer=True):
    """육각 볼트 머리 + 와셔."""
    bm = cylinder(r, h, 6, (0, 0, h / 2), bevel=h * 0.25 if Q.detail else 0)
    if washer:
        bm_merge(bm, cylinder(r * 1.35, h * 0.3, Q.seg_xs, (0, 0, h * 0.15)))
        bmesh.ops.translate(bm, vec=(0, 0, 0), verts=bm.verts)
    return bm


def rivet(r=0.006):
    bm = _tmp()
    bmesh.ops.create_uvsphere(bm, u_segments=8 if Q.detail else 6, v_segments=4 if Q.detail else 3, radius=r)
    # 아래 절반 제거 → 돔
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context='VERTS')
    bmesh.ops.holes_fill(bm, edges=bm.edges, sides=0)   # 닫힌 메시 → 법선 일관
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.scale(bm, vec=(1, 1, 0.55), verts=bm.verts)
    return bm


def scatter_on_cyl(dst, maker, radius, z, count, t0=0.0, t1=TAU, inclusive=False, offset=0.0, outward=True):
    """원통 표면(반경 radius, 높이 z)에 볼트·리벳을 둘레 방향으로 배치."""
    count = max(1, int(round(count)))
    for k in range(count):
        if inclusive and count > 1:
            t = t0 + (t1 - t0) * k / (count - 1)
        else:
            t = t0 + (t1 - t0) * (k + 0.5) / count
        n = Vector((math.cos(t), math.sin(t), 0))
        p = n * (radius + offset) + Vector((0, 0, z))
        bm_merge(dst, place(maker(), p, n if outward else -n))


def ring(r, w, h, z=0.0, segs=None, bevel=0.003, t0=0.0, t1=TAU):
    """사각 단면 링 (격벽 링, 플랜지)."""
    prof = [(r - w / 2, z - h / 2), (r + w / 2, z - h / 2), (r + w / 2, z + h / 2), (r - w / 2, z + h / 2), (r - w / 2, z - h / 2)]
    bm = lathe(prof, segs, t0, t1)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    if bevel:
        bevel_sharp(bm, bevel, 60)
    return bm


def torus(R, r, segs=None, segs_minor=None):
    bm = _tmp()
    segs = segs or Q.seg_s
    sm = segs_minor or max(6, Q.seg_xs)
    rings = []
    for i in range(segs):
        t = TAU * i / segs
        c = Vector((math.cos(t), math.sin(t), 0)) * R
        n = Vector((math.cos(t), math.sin(t), 0))
        rings.append([bm.verts.new(c + n * r * math.cos(TAU * j / sm) + Vector((0, 0, r * math.sin(TAU * j / sm)))) for j in range(sm)])
    for i in range(segs):
        a, b = rings[i], rings[(i + 1) % segs]
        for j in range(sm):
            k = (j + 1) % sm
            bm.faces.new((a[j], b[j], b[k], a[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def extrude_profile(poly2d, depth, bevel=0.0, axis='Y'):
    """2D 다각형(XZ 평면 기준)을 두께 depth 로 돌출 (날개·브래킷·로봇팔 판재)."""
    bm = _tmp()
    vs = [bm.verts.new((x, 0, z)) for (x, z) in poly2d]
    f = bm.faces.new(vs)
    bmesh.ops.translate(bm, vec=(0, -depth / 2, 0), verts=bm.verts)
    res = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(0, depth, 0), verts=nv)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bevel_sharp(bm, min(bevel, depth * 0.45), 40)
    if axis == 'Z':
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=bm.verts)
    return bm


def airfoil_wing(span_pts, thickness_ratio=0.1, segs_chord=None, bevel=0.0):
    """
    날개: span_pts = [(y_le, y_te, x, z), ...] 날개 뿌리→끝 단면 (y: 앞전/뒷전, x: 스팬 위치, z: 높이).
    대칭 에어포일 단면을 로프트한다. 반환 bmesh.
    """
    nc = segs_chord or (16 if Q.detail else 10)
    bm = _tmp()
    secs = []
    for (yle, yte, x, z) in span_pts:
        c = yte - yle
        th = c * thickness_ratio
        top, bot = [], []
        for i in range(nc + 1):
            u = (1 - math.cos(math.pi * i / nc)) / 2
            yt = 5 * th * (0.2969 * math.sqrt(u) - 0.126 * u - 0.3516 * u ** 2 + 0.2843 * u ** 3 - 0.1036 * u ** 4)
            top.append((x, yle + u * c, z + yt))
            bot.append((x, yle + u * c, z - yt))
        ring = top + list(reversed(bot[1:-1]))
        secs.append([bm.verts.new(p) for p in ring])
    n = len(secs[0])
    for a, b in zip(secs[:-1], secs[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(secs[0])))
    bm.faces.new(secs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


# ───────────────────────── 부품 빌더 ─────────────────────────
class PartBuilder:
    """
    한 부품 = 루트 Empty(장착 앵커) + pivot Empty(선택) + 재질별 병합 메시.
    meta 는 glTF extras 로 내보내져 three.js 런타임이 단계·접근 방향·회전축을 읽는다.
    """

    def __init__(self, key, stage, anchor, coll, meta=None):
        self.key = key
        self.stage = stage
        self.anchor = Vector(anchor)
        self.coll = coll
        self.root = empty(key, anchor, coll=coll, props={'stage': stage, 'part': key, **(meta or {})}, size=0.15)
        self.pivots = {None: self.root}
        self.buckets = {}

    def pivot(self, name, loc, axis=(0, 0, 1), props=None, rot=None, parent=None):
        """회전·이동 가능한 하위 노드 (예: wing hinge, turbine spin, gear leg). parent 로 중첩 가능(엉덩이→무릎)."""
        p = empty(f'{self.key}__{name}', loc, parent=self.pivots[parent], coll=self.coll,
                  props={'axis': list(axis), **(props or {})}, rot=rot, size=0.08)
        self.pivots[name] = p
        return name

    def add(self, bm, mat, pivot=None):
        key = (pivot, mat)
        if key not in self.buckets:
            self.buckets[key] = bmesh.new()
        bm_merge(self.buckets[key], bm)

    def finish(self, sharp_deg=38):
        bpy.context.view_layer.update()
        objs = []
        for (pivot, mat), bm in self.buckets.items():
            if not bm.verts:
                bm.free()
                continue
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
            if mat != 'glass':
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            name = f'{self.key}__{pivot or "body"}__{mat}'
            me = bpy.data.meshes.new(name)
            bm.to_mesh(me)
            bm.free()
            me.shade_smooth()
            try:
                me.set_sharp_from_angle(angle=math.radians(sharp_deg))
            except Exception:
                pass
            me.materials.append(get_material(mat))
            ob = bpy.data.objects.new(name, me)
            self.coll.objects.link(ob)
            par = self.pivots[pivot]
            ob.parent = par
            ob.matrix_parent_inverse = par.matrix_world.inverted()
            objs.append(ob)
        return objs


# 재질은 materials.py 에서 주입
_MATS = {}


def register_materials(factory):
    _MATS.clear()
    _MATS['__factory__'] = factory


def get_material(name):
    m = bpy.data.materials.get(name)
    if m is None:
        m = _MATS['__factory__'](name)
    return m


def wrap_cyl(bm, R, theta_c, z_c):
    """평면 로컬 좌표(u=접선 m, v=바깥 방향 오프셋, w=위)를 반경 R 원통 표면으로 감싼다 (명판·데칼·패널)."""
    for v in bm.verts:
        u, o, w = v.co
        th = theta_c + u / R
        r = R + o
        v.co = Vector((r * math.cos(th), r * math.sin(th), z_c + w))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    return bm


def subdivide_long_edges(bm, max_len):
    """감싸기 전에 긴 모서리를 잘게 나눠 곡면을 따르게 한다."""
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
    for _ in range(10):
        long_e = [e for e in bm.edges if e.calc_length() > max_len]
        if not long_e:
            break
        bmesh.ops.subdivide_edges(bm, edges=long_e, cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    return bm


def oct_r(a, t, t_off=0.0, n=8):
    """정n각형(면 중심 각 = t_off + k·360/n, 내접반경 a)의 각도 t 방향 반경 — 평면 면을 정확히 따른다."""
    step = TAU / n
    u = ((t - t_off + step / 2) % step) - step / 2
    return a / math.cos(u)


def facet_patch(afun, z0, z1, t0, t1, thk, n=8, t_off=0.0, segs_z=None, bevel=0.006):
    """각면(정n각 기둥) 외장판: 꼭짓점에서만 꺾이는 평면 패널. afun(z)=내접반경."""
    step = TAU / n
    ts = [t0]
    k0 = math.floor((t0 - t_off - step / 2) / step) + 1
    while True:
        c = t_off + step / 2 + k0 * step
        if c >= t1 - 1e-6:
            break
        if c > t0 + 1e-6:
            ts.append(c)
        k0 += 1
    ts.append(t1)
    segs_z = segs_z or max(1, int((z1 - z0) / 0.25))
    bm = _tmp()
    def grid(off):
        g = []
        for iz in range(segs_z + 1):
            z = z0 + (z1 - z0) * iz / segs_z
            row = []
            for t in ts:
                r = oct_r(afun(z) - off, t, t_off, n)
                row.append(bm.verts.new((r * math.cos(t), r * math.sin(t), z)))
            g.append(row)
        return g
    o = grid(0.0)
    i = grid(thk)
    Z, T = segs_z, len(ts) - 1
    for iz in range(Z):
        for it in range(T):
            bm.faces.new((o[iz][it], o[iz][it + 1], o[iz + 1][it + 1], o[iz + 1][it]))
            bm.faces.new((i[iz][it], i[iz + 1][it], i[iz + 1][it + 1], i[iz][it + 1]))
    for iz in range(Z):
        bm.faces.new((o[iz][0], o[iz + 1][0], i[iz + 1][0], i[iz][0]))
        bm.faces.new((o[iz][T], i[iz][T], i[iz + 1][T], o[iz + 1][T]))
    for it in range(T):
        bm.faces.new((o[0][it], i[0][it], i[0][it + 1], o[0][it + 1]))
        bm.faces.new((o[Z][it], o[Z][it + 1], i[Z][it + 1], i[Z][it]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bevel_sharp(bm, min(bevel, thk * 0.45), 60)
    return bm
