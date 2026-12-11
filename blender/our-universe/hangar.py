"""
우주선 제작소(격납고) + 발사대 + 배송 상자 — Blender 절차적 모델.

좌표: 작업대 중심 = 원점, 관람 카메라는 정면(-Y)에서, 격납고 문은 후면(+Y) 벽 → 문 너머 통로 → 발사대.
노드 이름 계약 (three.js 런타임):
  platform            작업대(2단계에 바닥 피트에서 상승)       extras.rise
  cradle_post_*       조립 지그 기둥 (디자인별 높이 조절)
  arm_{L,R}_base/shoulder/elbow/wrist/tool/finger_*  로봇팔 관절 계층 (축 extras.axis)
  door_L / door_R     격납고 문 (X 방향 슬라이드)
  monitor_*           상태 모니터 (decal 앵커)
  crate / crate__lid / crate__latch_*   배송 상자 템플릿
  life_N              진행도 N 단계에서 켜지는 소품 묶음
  holo_emitter_*      홀로그램 설계도 발광기
"""
import math, os, json, time, bmesh, bpy
from mathutils import Vector, Matrix
import kit, materials
from kit import (box, cylinder, lathe, solid_lathe, shell_patch, tube_path, strut, hex_bolt, ring, torus, place,
                 bm_merge, extrude_profile, TAU)

HANGAR_PAL = {
    'floor': ((0.11, 0.11, 0.12), 0.85, 0.42, {}),
    'floor_line': ((0.95, 0.62, 0.32), 0.0, 0.5, {'emit': 1.4}),
    'wall': ((0.30, 0.29, 0.28), 0.6, 0.5, {}),
    'wall_panel': ((0.72, 0.68, 0.60), 0.0, 0.55, {}),
    'beam': ((0.16, 0.16, 0.17), 1.0, 0.4, {}),
    'robot': ((0.86, 0.82, 0.74), 0.0, 0.35, {'coat': 0.5}),
    'robot_joint': ((0.12, 0.12, 0.13), 1.0, 0.32, {}),
    'crate': ((0.55, 0.42, 0.30), 0.0, 0.6, {}),
    'crate_metal': ((0.75, 0.62, 0.45), 1.0, 0.32, {}),
    'foam': ((0.08, 0.08, 0.09), 0.0, 0.95, {}),
    'warn': ((0.95, 0.65, 0.18), 0.0, 0.5, {}),
    'lamp_warm': ((1.0, 0.82, 0.6), 0.0, 0.4, {'emit': 5.0}),
    'lamp_cool': ((0.75, 0.86, 1.0), 0.0, 0.4, {'emit': 3.0}),
    'concrete': ((0.32, 0.31, 0.30), 0.0, 0.85, {}),
}


def hmat(name):
    if name in HANGAR_PAL:
        rgb, metal, rough, ex = HANGAR_PAL[name]
        materials.COMMON[name] = HANGAR_PAL[name]
    return materials.make_material(name)


class Group:
    """격납고 오브젝트 묶음 = 루트 Empty + 재질별 병합 메시 (PartBuilder 재사용)."""
    def __init__(self, name, coll, loc=(0, 0, 0), props=None):
        self.pb = kit.PartBuilder(name, 0, loc, coll, props or {})
        self.pb.root.keys()  # noqa
        for k in ('stage', 'part'):
            if k in self.pb.root.keys():
                del self.pb.root[k]
        self.root = self.pb.root

    def add(self, bm, mat, pivot=None):
        self.pb.add(bm, mat, pivot)

    def pivot(self, name, loc, axis=(0, 0, 1), props=None, parent=None):
        return self.pb.pivot(name, loc, axis, props, parent=parent)

    def finish(self):
        return self.pb.finish(sharp_deg=40)


def floor_and_walls(coll):
    g = Group('hangar_shell', coll)
    R_FLOOR = 9.0
    # 바닥: 방사형 패널 (홈으로 분리된 판재) + 링 홈
    rings_r = [2.3, 3.6, 5.2, 7.0, R_FLOOR]
    r0 = 2.3
    for r1 in rings_r[1:]:
        n = int(TAU * r1 / 1.6)
        for k in range(n):
            t0, t1 = TAU * k / n, TAU * (k + 1) / n
            prof = [(r0 + 0.012, 0.0), (r1 - 0.012, 0.0)]
            bm = lathe([(r0 + 0.012, -0.04), (r1 - 0.012, -0.04), (r1 - 0.012, 0.0), (r0 + 0.012, 0.0)], max(3, int(kit.Q.seg * (t1 - t0) / TAU) + 2), t0 + 0.004, t1 - 0.004)
            g.add(bm, 'floor')
        r0 = r1
    g.add(cylinder(R_FLOOR + 0.2, 0.05, 96, (0, 0, -0.07)), 'beam')
    # 작업대 피트 테두리 (플랫폼이 올라오는 구멍) + 경고 줄무늬 링
    g.add(ring(2.2, 0.16, 0.04, -0.02, bevel=0.006), 'beam')
    n = 48
    for k in range(n):
        if k % 2:
            continue
        g.add(lathe([(2.06, -0.0), (2.14, -0.0), (2.14, 0.004), (2.06, 0.004)], 3, TAU * k / n, TAU * (k + 1) / n), 'warn')
    # 바닥 안내선 (발광) — 작업대에서 격납고 문까지
    for sx in (-1.3, 1.3):
        g.add(box((0.05, 6.4, 0.006), (sx, 5.6, 0.003)), 'floor_line')
    # 벽: 리브 + 아이보리 패널 (문 쪽 +Y 개구부 제외)
    WALL_R = R_FLOOR
    H = 7.0
    door_half = D(26)
    ribs = 28
    for k in range(ribs):
        t = TAU * k / ribs
        if abs(((t - math.pi / 2 + math.pi) % TAU) - math.pi) < door_half:
            continue
        rib = box((0.35, 0.3, H), (0, 0, 0), bevel=0.04)
        bmesh.ops.rotate(rib, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=rib.verts)
        bmesh.ops.translate(rib, vec=polar(WALL_R, t, H / 2), verts=rib.verts)
        g.add(rib, 'beam')
    for k in range(ribs):
        t0, t1 = TAU * k / ribs, TAU * (k + 1) / ribs
        tm = (t0 + t1) / 2
        if abs(((tm - math.pi / 2 + math.pi) % TAU) - math.pi) < door_half:
            continue
        for (z0, z1, mat) in ((0.0, 1.1, 'wall'), (1.15, 4.2, 'wall_panel'), (4.25, H, 'wall')):
            g.add(shell_patch(lambda z: WALL_R + 0.12, z0 + 0.02, z1 - 0.02, t0 + 0.012, t1 - 0.012, 0.08, segs_t=4, segs_z=1, bevel=0.01), mat)
        # 벽 조명 띠 (따뜻한 간접광)
        g.add(shell_patch(lambda z: WALL_R + 0.02, 1.12, 1.14, t0 + 0.03, t1 - 0.03, 0.02, segs_t=4, segs_z=1, bevel=0), 'lamp_warm')
    # Phase 3 (OQ-14): 무지 벽 → 배관 2줄 + 브래킷, 바닥 경고 걸레받이, 상부 환기 그릴
    def _in_door(t):
        return abs(((t - math.pi / 2 + math.pi) % TAU) - math.pi) < door_half + D(3)
    t_start, t_end = math.pi / 2 + door_half + D(4), math.pi / 2 + TAU - door_half - D(4)
    nseg = 64
    for (zz, rr_, rad, mat) in ((0.62, WALL_R - 0.2, 0.055, 'chrome'), (0.82, WALL_R - 0.2, 0.04, 'copper'), (5.6, WALL_R - 0.22, 0.07, 'beam')):
        pts = [polar(rr_, t_start + (t_end - t_start) * i / nseg, zz) for i in range(nseg + 1)]
        g.add(tube_path(pts, rad, segs=10, smooth_corners=0.0), mat)
    for k in range(ribs * 2):
        t = TAU * (k + 0.5) / (ribs * 2)
        if _in_door(t):
            continue
        # 배관 브래킷
        for zz in (0.72, 5.6):
            br = box((0.06, 0.28, 0.32 if zz < 1 else 0.18), (0, 0, 0), bevel=0.01)
            place(br, polar(WALL_R - 0.12, t, zz), None, rot_z=t)
            g.add(br, 'beam')
        # 경고 걸레받이 (노랑/검정 교대)
        for h in range(2):
            ta, tb = t - TAU / (ribs * 4) + h * TAU / (ribs * 4), t + h * TAU / (ribs * 4)
            g.add(shell_patch(lambda z: WALL_R - 0.04, 0.0, 0.16, ta + 0.002, tb - 0.002, 0.03, segs_t=2, segs_z=1, bevel=0), 'warn' if (k + h) % 2 else 'beam')
    for k in range(0, ribs, 2):
        tm = TAU * (k + 0.5) / ribs
        if _in_door(tm):
            continue
        # 환기 그릴 (상부 패널)
        g.add(shell_patch(lambda z: WALL_R - 0.0, 4.55, 5.25, tm - 0.07, tm + 0.07, 0.03, segs_t=3, segs_z=1, bevel=0.005), 'beam')
        for i in range(6):
            z0 = 4.62 + i * 0.1
            g.add(shell_patch(lambda z: WALL_R - 0.04, z0, z0 + 0.045, tm - 0.062, tm + 0.062, 0.02, segs_t=3, segs_z=1, bevel=0), 'robot_joint')
    # 천장 트러스 링 + 방사형 빔
    for rr in (3.0, 6.0, 8.6):
        g.add(place(torus(rr, 0.09, 96 if rr > 5 else 64, 8), (0, 0, H)), 'beam')
    for k in range(12):
        t = TAU * k / 12
        g.add(strut(polar(0.8, t, H + 0.4), polar(WALL_R, t, H), 0.08, segs=8), 'beam')
        g.add(strut(polar(3.0, t, H), polar(6.0, t + TAU / 24, H), 0.035, segs=6, sleeve=False), 'beam')
    g.add(place(torus(0.8, 0.12, 32, 8), (0, 0, H + 0.4)), 'beam')
    # 천장 조명 고리 (원형 작업대 위) + 스팟 하우징
    g.add(place(torus(2.6, 0.06, 96, 8), (0, 0, H - 0.4)), 'lamp_warm')
    for k in range(8):
        t = TAU * k / 8
        p = polar(2.6, t, H - 0.3)
        g.add(place(lathe([(0.0, 0.25), (0.16, 0.2), (0.2, 0.0), (0.18, -0.02)], 16), p), 'beam')
        g.add(place(cylinder(0.17, 0.01, 16, (0, 0, -0.01)), p), 'lamp_warm')
        g.add(strut(p + Vector((0, 0, 0.25)), polar(3.0, t, H), 0.02, segs=6, sleeve=False), 'beam')
    return g


def D(x):
    return math.radians(x)


def polar(r, t, z):
    return Vector((r * math.cos(t), r * math.sin(t), z))


def platform(coll):
    """원형 작업대 — 2단계에 바닥 피트에서 상승 (extras.rise = 상승 거리)."""
    g = Group('platform', coll, (0, 0, 0), {'rise': 0.32})
    g.add(cylinder(2.0, 0.22, 96, (0, 0, -0.11), bevel=0.02), 'beam')
    g.add(cylinder(1.85, 0.03, 96, (0, 0, 0.0), bevel=0.008), 'floor')
    g.add(ring(1.95, 0.08, 0.05, -0.02, bevel=0.01), 'chrome')
    g.add(ring(1.9, 0.02, 0.012, 0.012, bevel=0), 'lamp_cool')
    for rr in (0.6, 1.2):
        g.add(ring(rr, 0.015, 0.008, 0.016, bevel=0), 'floor_line')
    for k in range(24):
        t = TAU * k / 24
        g.add(place(hex_bolt(0.016, 0.01), polar(1.78, t, 0.015)), 'chrome')
    # 홀로그램 발광기 3개 (설계도 투사)
    for k in range(3):
        t = D(90) + TAU * k / 3
        p = polar(1.72, t, 0.015)
        g.add(place(lathe([(0.0, 0.0), (0.08, 0.0), (0.09, 0.03), (0.05, 0.08), (0.0, 0.09)], 24), p), 'robot_joint')
        g.add(place(cylinder(0.035, 0.01, 16, (0, 0, 0.085)), p), 'hologram')
        kit.empty(f'holo_emitter_{k}', p + Vector((0, 0, 0.1)), parent=g.root, coll=coll, props={'emitter': 1}, size=0.05)
    # 조립 지그 기둥 4개 (기둥 = 별도 노드 → 디자인별 높이 스케일)
    for k, t in enumerate((D(30), D(150), D(210), D(330))):
        pv = g.pivot(f'cradle_post_{k}', polar(0.72, t, 0.0), axis=(0, 0, 1), props={'kind': 'cradle'})
        g.add(cylinder(0.07, 0.86, 16, polar(0.72, t, 0.45), bevel=0.01), 'robot', pv)
        g.add(cylinder(0.11, 0.06, 16, polar(0.72, t, 0.04), bevel=0.01), 'robot_joint', pv)
        g.add(box((0.14, 0.1, 0.03), polar(0.72, t, 0.885), bevel=0.008), 'rubber', pv)
        g.add(box((0.02, 0.06, 0.5), polar(0.72, t, 0.45) + polar(0.07, t, 0), bevel=0.004), 'warn', pv)
    return g


def robot_arm(coll, name, base_loc, yaw):
    """
    6축 산업용 로봇팔. 관절 계층: base(yaw, Z) → shoulder(pitch) → elbow(pitch) → wrist(pitch) → tool(spin) → finger_a/b.
    휴지 자세: 위로 세운 L 자. 길이 — 상완 1.25, 전완 1.1, 손목 0.28.
    """
    g = Group(name, coll, base_loc, {'arm': 1, 'upper': 1.25, 'fore': 1.1, 'wrist': 0.28, 'shoulder_h': 0.62})
    B = Vector(base_loc)
    fwd = Vector((math.cos(yaw), math.sin(yaw), 0))
    side = Vector((-math.sin(yaw), math.cos(yaw), 0))
    g.add(cylinder(0.42, 0.12, 48, B + Vector((0, 0, 0.06)), bevel=0.02), 'robot_joint')
    for k in range(8):
        t = TAU * k / 8
        g.add(place(hex_bolt(0.014, 0.01), B + polar(0.36, t, 0.12)), 'chrome')
    pb = g.pivot('base', B + Vector((0, 0, 0.12)), axis=(0, 0, 1), props={'joint': 'yaw'})
    g.add(cylinder(0.34, 0.3, 48, B + Vector((0, 0, 0.27)), bevel=0.03), 'robot', pb)
    g.add(ring(0.345, 0.02, 0.03, B.z + 0.2, bevel=0.004), 'warn', pb)
    sh = B + Vector((0, 0, 0.62))
    # 어깨 요크
    for s in (-1, 1):
        g.add(box((0.3, 0.08, 0.36), sh + side * 0.2 * s - Vector((0, 0, 0.12)), bevel=0.03), 'robot', pb)
    ps = g.pivot('shoulder', sh, axis=list(side), props={'joint': 'pitch'}, parent='base')
    g.add(place(cylinder(0.17, 0.32, 32, (0, 0, 0), bevel=0.02), sh, side), 'robot_joint', ps)
    el = sh + Vector((0, 0, 1.25))
    up = box((0.22, 0.2, 1.25), (0, 0, 0), bevel=0.05)
    place(up, (sh + el) / 2, None, rot_z=yaw)
    g.add(up, 'robot', ps)
    g.add(tube_path([sh + side * 0.13 + Vector((0, 0, 0.15)), sh + side * 0.13 + fwd * 0.1 + Vector((0, 0, 0.7)), el + side * 0.13 - Vector((0, 0, 0.12))], 0.018, segs=8, smooth_corners=0.2), 'copper', ps)
    pe = g.pivot('elbow', el, axis=list(side), props={'joint': 'pitch'}, parent='shoulder')
    g.add(place(cylinder(0.14, 0.28, 32, (0, 0, 0), bevel=0.02), el, side), 'robot_joint', pe)
    wr = el + fwd * 1.1
    fo = box((1.1, 0.16, 0.16), (0, 0, 0), bevel=0.04)
    place(fo, (el + wr) / 2, None, rot_z=yaw)
    g.add(fo, 'robot', pe)
    g.add(ring(0.09, 0.02, 0.03, 0, bevel=0.004) if False else place(torus(0.1, 0.014, 24, 8), el + fwd * 0.55, fwd), 'warn', pe)
    pw = g.pivot('wrist', wr, axis=list(side), props={'joint': 'pitch'}, parent='elbow')
    g.add(place(cylinder(0.09, 0.2, 24, (0, 0, 0), bevel=0.015), wr, side), 'robot_joint', pw)
    tl = wr + fwd * 0.2
    g.add(place(cylinder(0.08, 0.14, 24, (0, 0, 0), bevel=0.012), wr + fwd * 0.1, fwd), 'robot', pw)
    pt = g.pivot('tool', tl, axis=list(fwd), props={'joint': 'roll'}, parent='wrist')
    g.add(place(cylinder(0.09, 0.05, 24, (0, 0, 0), bevel=0.01), tl, fwd), 'chrome', pt)
    for s, nm in ((-1, 'finger_a'), (1, 'finger_b')):
        pf = g.pivot(nm, tl + side * 0.05 * s, axis=list(side), props={'joint': 'grip', 'dir': s}, parent='tool')
        f = box((0.12, 0.025, 0.05), (0, 0, 0), bevel=0.008)
        place(f, tl + fwd * 0.08 + side * 0.05 * s, None, rot_z=yaw)
        g.add(f, 'robot_joint', pf)
        g.add(place(box((0.04, 0.03, 0.05), (0, 0, 0), bevel=0.006), tl + fwd * 0.14 + side * 0.04 * s), 'rubber', pf)
    kit.empty(f'{name}__tcp', tl + fwd * 0.16, parent=g.pivots_obj('tool') if False else g.pb.pivots['tool'], coll=coll, props={'tcp': 1}, size=0.05)
    return g


def crate(coll):
    """배송 상자 템플릿 (런타임이 복제). 뚜껑 힌지(후면, X축) + 잠금쇠 4개 + 폼 인서트."""
    g = Group('crate', coll, (0, 0, 0), {'template': 1, 'w': 0.9, 'd': 0.7, 'h': 0.55})
    W, Dd, H = 0.9, 0.7, 0.55
    g.add(box((W, Dd, H * 0.78), (0, 0, H * 0.39), bevel=0.03), 'crate')
    for sx in (-1, 1):  # 모서리 금속 보강
        for sy in (-1, 1):
            g.add(box((0.06, 0.06, H * 0.78 + 0.004), (sx * (W / 2 - 0.02), sy * (Dd / 2 - 0.02), H * 0.39), bevel=0.012), 'crate_metal')
    g.add(box((W + 0.01, Dd + 0.01, 0.04), (0, 0, 0.05), bevel=0.01), 'crate_metal')
    g.add(box((W - 0.1, Dd - 0.1, 0.05), (0, 0, H * 0.78 - 0.02), bevel=0.01), 'foam')
    for sy in (-1, 1):  # 손잡이
        g.add(place(torus(0.06, 0.012, 16, 6), (0, sy * (Dd / 2 + 0.01), H * 0.5), (0, sy, 0)), 'crate_metal')
    lid = g.pivot('lid', (0, Dd / 2, H * 0.78), axis=(1, 0, 0), props={'kind': 'lid', 'open': -110})
    g.add(box((W + 0.02, Dd + 0.02, H * 0.22), (0, 0, H * 0.78 + H * 0.11), bevel=0.03), 'crate', lid)
    g.add(box((W * 0.5, Dd * 0.5, 0.01), (0, 0, H + 0.003), bevel=0.003), 'warn', lid)
    for k, (sx, sy) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        x = sx * W * 0.3
        y = sy * (Dd / 2 + 0.012)
        lt = g.pivot(f'latch_{k}', (x, y, H * 0.78), axis=(1, 0, 0), props={'kind': 'latch', 'open': 70 * -sy})
        g.add(box((0.08, 0.02, 0.12), (x, y, H * 0.78 + 0.0), bevel=0.006), 'crate_metal', lt)
        g.add(box((0.05, 0.012, 0.03), (x, y + sy * 0.012, H * 0.78 - 0.03), bevel=0.004), 'chrome', lt)
    kit.empty('crate__slot', (0, 0, H * 0.78 + 0.05), parent=g.root, coll=coll, props={'slot': 1}, size=0.1)
    return g


def door(coll):
    """대형 격납고 문 2짝 (X 슬라이드) + 문틀 + 경고등."""
    out = []
    W, H = 4.0, 6.2
    yw = 9.0 + 0.1
    for s, nm in ((-1, 'door_L'), (1, 'door_R')):
        g = Group(nm, coll, (s * W / 2, yw, 0), {'slide': [s * W, 0, 0]})
        g.add(box((W, 0.3, H), (s * W / 2, yw, H / 2), bevel=0.04), 'wall')
        for k in range(5):
            g.add(box((W - 0.3, 0.06, 0.08), (s * W / 2, yw - 0.17, 0.8 + k * 1.15), bevel=0.02), 'beam')
        for k in range(6):
            g.add(box((0.12, 0.04, 0.5), (s * (0.4 + k * 0.6), yw - 0.17, 0.35), bevel=0.01), 'warn' if k % 2 else 'beam')
        g.add(box((0.08, 0.32, H), (s * 0.04, yw, H / 2), bevel=0.02), 'rubber')
        out.append(g)
    fr = Group('door_frame', coll)
    fr.add(box((W * 2 + 1.2, 0.6, 0.8), (0, yw, H + 0.4), bevel=0.05), 'beam')
    for s in (-1, 1):
        fr.add(box((0.6, 0.6, H + 0.8), (s * (W + 0.3), yw, (H + 0.8) / 2), bevel=0.05), 'beam')
        p = Vector((s * (W + 0.3), yw - 0.32, H + 0.2))
        fr.add(place(lathe([(0.0, 0.0), (0.12, 0.0), (0.12, 0.05), (0.08, 0.16), (0.0, 0.18)], 16), p, (0, -1, 0)), 'nav_red')
        kit.empty(f'warn_lamp_{s}', p + Vector((0, -0.2, 0)), parent=fr.root, coll=coll, props={'warnlamp': 1}, size=0.05)
    out.append(fr)
    return out


def corridor(coll):
    """문 너머 발사대로 이어지는 통로 (조명 아치 + 레일)."""
    g = Group('corridor', coll)
    for k in range(9):
        y = 9.6 + k * 2.2
        arch = lathe([(4.6, 0.0), (4.9, 0.0), (4.9, 0.35), (4.6, 0.35)], 32, 0.0, math.pi)
        bmesh.ops.rotate(arch, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=arch.verts)
        bmesh.ops.scale(arch, vec=(1, 1, 1.35), verts=arch.verts)
        bmesh.ops.translate(arch, vec=(0, y, 0), verts=arch.verts)
        g.add(arch, 'beam')
        g.add(box((0.6, 0.05, 0.06), (-3.6, y - 0.18, 5.2)), 'lamp_cool')
        g.add(box((0.6, 0.05, 0.06), (3.6, y - 0.18, 5.2)), 'lamp_cool')
    g.add(box((8.0, 20.0, 0.1), (0, 19.0, -0.05)), 'concrete')
    for sx in (-0.9, 0.9):
        g.add(box((0.14, 20.0, 0.1), (sx, 19.0, 0.04), bevel=0.02), 'chrome')
    for k in range(20):
        g.add(box((2.4, 0.18, 0.05), (0, 9.5 + k, 0.0), bevel=0.01), 'beam')
    return g


def racks_and_props(coll):
    """부품 보관 랙·공구 카트·모니터·용접기 — life 레벨별 묶음."""
    groups = []
    # 항상 있는 것: 모니터 3대 (정면 좌우 + 후면)
    base = Group('monitors', coll)
    for k, (t, h) in enumerate(((D(-140), 2.6), (D(-40), 2.6), (D(115), 3.2))):
        p = polar(4.4, t, h)
        n = (Vector((0, 0, h)) - p).normalized()
        n.z = 0
        n.normalize()
        base.add(strut(polar(4.4, t, 0.0), p - Vector((0, 0, 0.5)), 0.05, segs=12), 'beam')
        scr = box((1.6, 0.08, 0.95), (0, 0, 0), bevel=0.03)
        place(scr, p, None, rot_z=math.atan2(n.y, n.x) + math.pi / 2)
        base.add(scr, 'robot_joint')
        sc = box((1.48, 0.01, 0.84), (0, 0, 0))
        place(sc, p + n * 0.045, None, rot_z=math.atan2(n.y, n.x) + math.pi / 2)
        base.add(sc, 'screen')
        kit.empty(f'monitor_{k}', p + n * 0.055, parent=base.root, coll=coll, props={'decal': f'monitor_{k}', 'w': 1.44, 'h': 0.8, 'normal': list(n)}, size=0.1)
    groups.append(base)
    # life_1: 부품 보관 랙 (후면 좌측) — 2단계 작업대 가동 이후
    g1 = Group('life_1', coll, (0, 0, 0), {'life': 1})
    for k in range(3):
        t = D(130) + D(14) * k
        c = polar(7.6, t, 0)
        rot = t + math.pi / 2
        for lvl in range(3):
            sh = box((1.6, 0.6, 0.05), (0, 0, 0), bevel=0.01)
            place(sh, c + Vector((0, 0, 0.3 + lvl * 0.8)), None, rot_z=rot)
            g1.add(sh, 'beam')
            for b in range(3):
                # 상자 3종(크기·재질) + 테이프 띠 + 라벨 (똑같은 큐브 30개 → OQ-14)
                v = (k * 7 + lvl * 3 + b) % 5
                sx_, sy_, sz_ = ((0.42, 0.4, 0.32), (0.36, 0.34, 0.42), (0.44, 0.38, 0.24), (0.3, 0.3, 0.3), (0.4, 0.36, 0.36))[v]
                mat = ('crate', 'warn', 'crate_metal', 'crate', 'robot')[v]
                off = Vector((math.cos(rot), math.sin(rot), 0)) * (-0.5 + b * 0.5)
                base_z = 0.3 + lvl * 0.8 + 0.025
                ctr = c + off + Vector((0, 0, base_z + sz_ / 2))
                yaw = rot + (((k + b + lvl) % 3) - 1) * 0.08
                bx = box((sx_, sy_, sz_), (0, 0, 0), bevel=0.02)
                place(bx, ctr, None, rot_z=yaw)
                g1.add(bx, mat)
                if mat in ('crate', 'robot'):
                    tp = box((0.07, sy_ + 0.006, sz_ + 0.006), (0, 0, 0))
                    place(tp, ctr, None, rot_z=yaw)
                    g1.add(tp, 'accent' if v % 2 else 'wall_panel')
                lb = box((sx_ * 0.45, 0.006, sz_ * 0.35), (0, 0, 0))
                nrm = Vector((-math.sin(yaw), math.cos(yaw), 0))
                # 라벨은 격납고 중심 쪽 면
                if nrm.dot(-c) < 0:
                    nrm = -nrm
                place(lb, ctr + nrm * (sy_ / 2 + 0.003) + Vector((0, 0, sz_ * 0.12)), None, rot_z=yaw)
                g1.add(lb, 'wall_panel')
        for s in (-0.78, 0.78):
            off = Vector((math.cos(rot), math.sin(rot), 0)) * s
            g1.add(box((0.05, 0.6, 2.4), (0, 0, 0), bevel=0.01) if False else place(box((0.05, 0.6, 2.4), (0, 0, 0), bevel=0.01), c + off + Vector((0, 0, 1.2)), None, rot_z=rot), 'beam')
    groups.append(g1)
    # life_2: 공구 카트 + 용접기 + 케이블 릴 (10단계 이후)
    g2 = Group('life_2', coll, (0, 0, 0), {'life': 2})
    c = polar(3.4, D(-115), 0)
    g2.add(box((0.9, 0.55, 0.06), c + Vector((0, 0, 0.85)), bevel=0.015), 'robot')
    g2.add(box((0.9, 0.55, 0.06), c + Vector((0, 0, 0.35)), bevel=0.015), 'robot')
    for sx in (-0.4, 0.4):
        for sy in (-0.23, 0.23):
            g2.add(cylinder(0.02, 0.85, 8, c + Vector((sx, sy, 0.45))), 'chrome')
            g2.add(cylinder(0.05, 0.03, 12, c + Vector((sx, sy, 0.05))), 'rubber')
    for k in range(5):  # 렌치 세트
        g2.add(box((0.03, 0.22 - k * 0.02, 0.012), c + Vector((-0.3 + k * 0.08, 0, 0.885)), bevel=0.004), 'chrome')
    g2.add(cylinder(0.06, 0.25, 16, c + Vector((0.25, 0.05, 1.0)), bevel=0.01), 'warn')   # 드릴
    g2.add(box((0.2, 0.06, 0.06), c + Vector((0.32, 0.05, 1.1)), bevel=0.01), 'robot_joint')
    c2 = polar(3.5, D(-62), 0)
    # 용접기: 바퀴 달린 본체 + 손잡이 + 전면 패널(화면·다이얼 2) + 측면 통풍구 + 경고 띠 (민짜 검은 큐브 → OQ-10)
    g2.add(box((0.6, 0.45, 0.68), c2 + Vector((0, 0, 0.46)), bevel=0.04), 'robot_joint')
    g2.add(box((0.62, 0.47, 0.05), c2 + Vector((0, 0, 0.14)), bevel=0.01), 'warn')
    for sx in (-0.24, 0.24):
        for sy in (-0.16, 0.16):
            g2.add(place(cylinder(0.055, 0.04, 14, (0, 0, 0)), c2 + Vector((sx, sy, 0.06)), (1, 0, 0)), 'rubber')
            g2.add(box((0.05, 0.05, 0.05), c2 + Vector((sx, sy, 0.1)), bevel=0.005), 'chrome')
    for sx in (-0.24, 0.24):
        g2.add(cylinder(0.014, 0.2, 8, c2 + Vector((sx, 0.12, 0.88))), 'chrome')
    g2.add(place(cylinder(0.016, 0.5, 8, (0, 0, 0)), c2 + Vector((0, 0.12, 0.98)), (1, 0, 0)), 'chrome')
    g2.add(box((0.4, 0.02, 0.2), c2 + Vector((0, -0.23, 0.62)), bevel=0.01), 'screen')
    for dx in (-0.12, 0.12):
        g2.add(place(cylinder(0.035, 0.03, 16, (0, 0, 0)), c2 + Vector((dx, -0.235, 0.38)), (0, 1, 0)), 'chrome')
    for i in range(4):
        g2.add(box((0.006, 0.3, 0.025), c2 + Vector((0.302, 0, 0.5 + i * 0.06))), 'beam')
    # 케이블 릴: A형 받침 + 플랜지 2장 + 감긴 동선 + 축 (바닥에 서 있다)
    rc = c2 + Vector((0.72, 0.05, 0))
    for sy in (-0.11, 0.11):
        g2.add(place(cylinder(0.27, 0.02, 28, (0, 0, 0)), rc + Vector((0, sy, 0.32)), (0, 1, 0)), 'beam')
        g2.add(strut(rc + Vector((-0.2, sy * 1.25, 0.0)), rc + Vector((0, sy * 1.25, 0.32)), 0.018, segs=6, sleeve=False), 'chrome')
        g2.add(strut(rc + Vector((0.2, sy * 1.25, 0.0)), rc + Vector((0, sy * 1.25, 0.32)), 0.018, segs=6, sleeve=False), 'chrome')
    g2.add(place(cylinder(0.2, 0.2, 28, (0, 0, 0)), rc + Vector((0, 0, 0.32)), (0, 1, 0)), 'copper')
    g2.add(place(cylinder(0.025, 0.3, 10, (0, 0, 0)), rc + Vector((0, 0, 0.32)), (0, 1, 0)), 'chrome')
    g2.add(box((0.46, 0.34, 0.02), rc + Vector((0, 0, 0.01)), bevel=0.005), 'beam')
    # 용접기 → 릴 케이블
    g2.add(tube_path([c2 + Vector((0.2, -0.235, 0.3)), c2 + Vector((0.4, -0.3, 0.05)), rc + Vector((-0.15, -0.2, 0.03)), rc + Vector((0, 0, 0.12))], 0.018, segs=8, smooth_corners=0.6), 'rubber')
    groups.append(g2)
    # life_3: 행잉 배너 고리 + 추가 조명 타워 + 탐사 깃발 (20단계 이후)
    g3 = Group('life_3', coll, (0, 0, 0), {'life': 3})
    for t in (D(-160), D(-20), D(40), D(140)):
        p = polar(5.6, t, 0)
        g3.add(cylinder(0.08, 3.6, 12, p + Vector((0, 0, 1.8))), 'beam')
        g3.add(cylinder(0.3, 0.1, 16, p + Vector((0, 0, 0.05)), bevel=0.02), 'beam')
        head = box((0.6, 0.18, 0.35), (0, 0, 0), bevel=0.04)
        place(head, p + Vector((0, 0, 3.7)), None, rot_z=t + math.pi / 2)
        g3.add(head, 'robot_joint')
        lamp = box((0.5, 0.02, 0.25), (0, 0, 0))
        nn = -polar(1, t, 0)
        place(lamp, p + Vector((0, 0, 3.7)) + nn * 0.1, None, rot_z=t + math.pi / 2)
        g3.add(lamp, 'lamp_warm')
    for k in range(10):
        t = D(-170) + D(16) * k
        g3.add(place(extrude_profile([(0, 0), (0.5, 0), (0.25, -0.6)], 0.01), polar(8.7, t, 6.4), None, rot_z=t + math.pi / 2), 'accent' if k % 2 else 'wall_panel')
    groups.append(g3)
    # life_4: 발사 준비 — 엄빌리컬 호스 + 경광등 (29단계 이후)
    g4 = Group('life_4', coll, (0, 0, 0), {'life': 4})
    for s in (-1, 1):
        g4.add(tube_path([polar(3.2, D(90) + s * D(40), 0.2), polar(2.6, D(90) + s * D(35), 1.4), polar(1.4, D(90) + s * D(25), 2.0)], 0.06, segs=12, smooth_corners=0.6), 'rubber')
        g4.add(place(cylinder(0.12, 0.5, 16, (0, 0, 0)), polar(3.2, D(90) + s * D(40), 0.25)), 'warn')
    groups.append(g4)
    return groups


def launchpad(coll):
    """발사대 (통로 끝, +Y 30m) — 화염 배출구 + 서비스 타워 + 지지 클램프."""
    g = Group('launchpad', coll, (0, 30.0, 0))
    O = Vector((0, 30.0, 0))
    g.add(cylinder(6.0, 0.4, 64, O + Vector((0, 0, -0.2)), bevel=0.05), 'concrete')
    g.add(cylinder(2.2, 0.5, 64, O + Vector((0, 0, 0.25)), bevel=0.04), 'beam')
    g.add(ring(1.3, 0.25, 0.12, O.z + 0.5, bevel=0.02), 'chrome')
    for k in range(6):
        t = TAU * k / 6
        g.add(place(box((0.25, 0.3, 0.5), (0, 0, 0), bevel=0.03), O + polar(1.55, t, 0.75)), 'warn')
    tw = O + Vector((3.6, 1.0, 0))
    for sx in (-0.5, 0.5):
        for sy in (-0.5, 0.5):
            g.add(cylinder(0.08, 9.0, 8, tw + Vector((sx, sy, 4.5))), 'beam')
    for k in range(10):
        z = 0.9 * k
        for (a, b) in (((-0.5, -0.5), (0.5, 0.5)), ((0.5, -0.5), (-0.5, 0.5))):
            g.add(strut(tw + Vector((a[0], a[1], z)), tw + Vector((b[0], b[1], z + 0.9)), 0.03, segs=6, sleeve=False), 'warn')
    arm = g.pivot('tower_arm', tw + Vector((-0.5, 0, 4.2)), axis=(0, 0, 1), props={'kind': 'tower_arm', 'open': -80})
    g.add(box((2.2, 0.4, 0.3), tw + Vector((-1.6, 0, 4.2)), bevel=0.04), 'beam', arm)
    g.add(place(lathe([(0.0, 0.0), (0.2, 0.0), (0.2, 0.4), (0.0, 0.4)], 16), tw + Vector((0, 0, 9.1))), 'nav_red')
    return g


def main(o, out_models, out_renders, out_blend):
    kit.clear_scene()
    for q in (['hi', 'mobile'] if o['quality'] == 'both' else [o['quality']]):
        kit.clear_scene()
        kit.set_quality(q)
        materials.use_design('A')
        materials.RENDER_NODES = False
        kit.register_materials(lambda n: hmat(n))
        coll = kit.collection('hangar')
        groups = [floor_and_walls(coll), platform(coll), robot_arm(coll, 'arm_L', (2.75, 0.9, 0.0), D(180) + D(-18)),
                  robot_arm(coll, 'arm_R', (-2.75, -0.6, 0.0), D(0) + D(14)), crate(coll), corridor(coll), launchpad(coll)]
        groups += door(coll)
        groups += racks_and_props(coll)
        tris = 0
        for g in groups:
            for ob in g.finish():
                tris += sum(len(p.vertices) - 2 for p in ob.data.polygons)
        print(f'[hangar] {q} tris {tris}')
        if o['export']:
            os.makedirs(out_models, exist_ok=True)
            fn = os.path.join(out_models, f'hangar-{q}.glb')
            bpy.ops.object.select_all(action='SELECT')
            bpy.ops.export_scene.gltf(filepath=fn, export_format='GLB', use_selection=True, export_extras=True, export_apply=True,
                                      export_yup=True, export_materials='EXPORT', export_cameras=False, export_lights=False,
                                      export_animations=False, export_texcoords=False, export_normals=True,
                                      export_meshopt_compression_enable=True)
            print(f'[hangar] export {os.path.basename(fn)} {os.path.getsize(fn) / 1024:.0f} KB')
        if q == 'hi' and not o.get('nosave'):
            os.makedirs(out_blend, exist_ok=True)
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_blend, 'hangar.blend'), compress=True)
