"""
우리의 우주 — 탐험 환경 · 장비 에셋 (Blender 백그라운드, 재현 가능)

  blender -b --factory-startup -P blender/our-universe/env_assets.py -- [--only case,rocks,moonbase,flag,marsbase,rover,satellite,newworld] [--render] [--quality hi|mobile|both]

산출물: public/our-universe/models/env-<이름>-<hi|mobile>.glb , renders/env_<이름>.png
노드 이름 계약 (three.js 런타임):
  case-kit     CASE_corner · CASE_latch(+__lever pivot) · CASE_handle · CASE_hinge · CASE_foot · CASE_rail(길이 1m, X축)
  rocks        ROCK_0..5 (불규칙 소행성, 크레이터·균열·붙은 파편) · PEBBLE_0..2
  moonbase     MB_<모듈>  (건설 연출 순서: pad, hab, airlock, power, solar_0, solar_1, antenna, storage, lamp_*, plate)
  flag         FLAG_pole · FLAG_cloth(UV, 앞면 데칼) · FLAG_base
  marsbase     MS_<모듈>  (pad, hab_a, hab_b, tunnel, dome, airlock, stairs, solar_*, antenna, storage, lamp_*, plate)
  rover        ROVER (wheel_0..5 회전 pivot, mast pivot)
  satellite    SAT (wing_L/R pivot)
  newworld     NW_<모듈> (observatory, bench, lamp_*, plate, path)
모든 모듈의 원점 = 바닥 접지점. 단위 m, Blender Z-up (glTF 에서 Y-up 으로 변환).
"""
import sys, os, math, random
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector, Matrix, noise
import importlib
import kit, materials
for m in (kit, materials):
    importlib.reload(m)
from kit import (box, cylinder, lathe, solid_lathe, tube_path, strut, hex_bolt, ring, torus, place, bm_merge, extrude_profile, TAU)

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_MODELS = os.path.join(ROOT, 'public', 'our-universe', 'models')
OUT_RENDERS = os.path.join(HERE, 'renders')

ENV_PAL = {
    'rock': ((0.30, 0.28, 0.26), 0.0, 0.92, {}),
    'rock_dark': ((0.16, 0.15, 0.14), 0.0, 0.95, {}),
    'foil_gold': ((0.85, 0.62, 0.30), 1.0, 0.38, {}),
    'flag_cloth': ((0.92, 0.90, 0.86), 0.0, 0.85, {'sheen': 0.6}),
    'case_shell': ((0.78, 0.74, 0.66), 0.0, 0.38, {'coat': 0.6}),
    'case_metal': ((0.72, 0.68, 0.62), 1.0, 0.3, {}),
    'foam': ((0.08, 0.08, 0.09), 0.0, 0.95, {}),
    'glow_window': ((1.0, 0.78, 0.5), 0.0, 0.4, {'emit': 3.0}),
    'ivory': ((0.80, 0.74, 0.62), 0.0, 0.32, {'coat': 0.6}),
    'accent': ((0.80, 0.64, 0.42), 1.0, 0.26, {}),
    'hull_dark': ((0.30, 0.27, 0.23), 1.0, 0.35, {}),
    'pad': ((0.22, 0.21, 0.2), 0.3, 0.7, {}),
    'warn': ((0.95, 0.65, 0.18), 0.0, 0.5, {}),
}


def emat(name):
    if name in ENV_PAL:
        materials.COMMON[name] = ENV_PAL[name]
    return materials.make_material(name)


def D(x):
    return math.radians(x)


def polar(r, t, z):
    return Vector((r * math.cos(t), r * math.sin(t), z))


class G:
    """모듈 = 루트 Empty + 재질별 병합 메시 (PartBuilder 재사용, stage/part 메타 없음)"""
    def __init__(self, name, coll, loc=(0, 0, 0), props=None, sharp=40):
        self.sharp = sharp
        self.pb = kit.PartBuilder(name, 0, loc, coll, props or {})
        for k in ('stage', 'part'):
            if k in self.pb.root.keys():
                del self.pb.root[k]
        self.root = self.pb.root
        self.name = name

    def add(self, bm, mat, pivot=None):
        self.pb.add(bm, mat, pivot)

    def pivot(self, name, loc, axis=(0, 0, 1), props=None, parent=None):
        return self.pb.pivot(name, loc, axis, props, parent=parent)

    def finish(self):
        return self.pb.finish(sharp_deg=self.sharp)


def rotz(bm, a, c=(0, 0, 0)):
    bmesh.ops.rotate(bm, cent=c, matrix=Matrix.Rotation(a, 3, 'Z'), verts=bm.verts)
    return bm


def tr(bm, v):
    bmesh.ops.translate(bm, vec=Vector(v), verts=bm.verts)
    return bm


def capsule_h(r, length, segs=None):
    """수평(X축) 캡슐 셸 — 양 끝 반구"""
    n = 8
    prof = [(0.0, -length / 2 - r)]
    for i in range(1, n + 1):
        a = math.pi / 2 * i / n
        prof.append((r * math.sin(a), -length / 2 - r * math.cos(a)))
    prof.append((r, length / 2))
    for i in range(1, n + 1):
        a = math.pi / 2 * i / n
        prof.append((r * math.cos(a), length / 2 + r * math.sin(a)))
    bm = lathe(prof, segs or kit.Q.seg)
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'), verts=bm.verts)
    return bm


def porthole(g, center, normal, r=0.14, mat_glow='glow_window'):
    g.add(place(torus(r, 0.028, 24, 8), center, normal), 'accent')
    g.add(place(cylinder(r * 0.98, 0.01, 24, (0, 0, 0)), center - Vector(normal).normalized() * 0.004, normal), mat_glow)


def ladder(g, base, top, w=0.36, mat='titanium'):
    base, top = Vector(base), Vector(top)
    side = Vector((0, 1, 0)) if abs((top - base).normalized().y) < 0.9 else Vector((1, 0, 0))
    for s in (-1, 1):
        g.add(strut(base + side * s * w / 2, top + side * s * w / 2, 0.016, segs=8, sleeve=False), mat)
    n = max(3, int((top - base).length / 0.28))
    for i in range(1, n):
        p = base + (top - base) * (i / n)
        g.add(strut(p - side * w / 2, p + side * w / 2, 0.011, segs=6, sleeve=False), mat)


def lamp_post(g, at, h=1.5, mat='steel_dark'):
    at = Vector(at)
    g.add(cylinder(0.12, 0.05, 16, at + Vector((0, 0, 0.025)), bevel=0.01), 'hull_dark')
    g.add(strut(at, at + Vector((0, 0, h)), 0.025, segs=10, sleeve=False), mat)
    g.add(place(lathe([(0.0, 0.0), (0.1, 0.0), (0.12, -0.04), (0.07, -0.07)], 16), at + Vector((0, 0, h + 0.05))), 'accent')
    g.add(place(cylinder(0.065, 0.01, 16, (0, 0, 0)), at + Vector((0, 0, h - 0.025))), 'glow_light')
    kit.empty(f'{g.name}__light_{int(at.x * 10)}_{int(at.y * 10)}', at + Vector((0, 0, h - 0.06)), parent=g.root, coll=g.pb.coll, props={'lamp': 1}, size=0.05)


def solar_table(g, at, yaw, w=1.6, d=0.9, tilt=28, h=0.7):
    at = Vector(at)
    g.add(cylinder(0.05, h, 12, at + Vector((0, 0, h / 2)), bevel=0.006), 'titanium')
    g.add(cylinder(0.14, 0.04, 16, at + Vector((0, 0, 0.02)), bevel=0.008), 'hull_dark')
    panel = box((w, d, 0.03), (0, 0, 0), bevel=0.006)
    frame = box((w + 0.05, d + 0.05, 0.02), (0, 0, -0.022), bevel=0.006)
    for bm, mat in ((panel, 'solar'), (frame, 'case_metal')):
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(D(tilt), 3, 'X'), verts=bm.verts)
        rotz(bm, yaw)
        tr(bm, at + Vector((0, 0, h + 0.05)))
        g.add(bm, mat)


def dish(g, at, direction, R=0.45, pivot=None):
    at = Vector(at)
    bm = solid_lathe([(0.0, 0.0), (R * 0.4, 0.01), (R * 0.75, 0.05), (R, 0.11)], 0.012, segs=kit.Q.seg_s * 2)
    g.add(place(bm, at, direction), 'ivory', pivot)
    g.add(place(ring(R, 0.014, 0.016, 0.11, bevel=0.003), at, direction), 'accent', pivot)
    dv = Vector(direction).normalized()
    feed = at + dv * R * 0.6
    for k in range(3):
        rp = at + place_offset(dv, R * 0.85, k * TAU / 3) + dv * 0.1
        g.add(strut(rp, feed, 0.006, segs=6, sleeve=False), 'chrome', pivot)
    g.add(place(cylinder(0.03, 0.06, 12, (0, 0, 0), bevel=0.005), feed, dv), 'gold', pivot)


def place_offset(n, r, t):
    n = Vector(n).normalized()
    a = Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 1, 0))
    u = n.cross(a).normalized()
    v = n.cross(u)
    return u * math.cos(t) * r + v * math.sin(t) * r


def nameplate(g, at, yaw, w=0.7, h=0.36, post=1.0):
    at = Vector(at)
    for s in (-1, 1):
        p = at + Vector((math.cos(yaw) * s * w * 0.4, math.sin(yaw) * s * w * 0.4, 0))
        g.add(strut(p, p + Vector((0, 0, post)), 0.02, segs=10, sleeve=False), 'steel_dark')
    pl = box((w, 0.035, h), (0, 0, 0), bevel=0.012)
    fr = box((w + 0.05, 0.03, h + 0.05), (0, 0.006, 0), bevel=0.012)
    for bm, mat in ((pl, 'emblem'), (fr, 'accent')):
        rotz(bm, yaw)
        tr(bm, at + Vector((0, 0, post + h / 2)))
        g.add(bm, mat)
    nrm = Vector((-math.sin(yaw), math.cos(yaw), 0)) * -1
    kit.empty(f'{g.name}__decal', at + Vector((0, 0, post + h / 2)) + nrm * 0.022, parent=g.root, coll=g.pb.coll,
              props={'decal': 'plate', 'w': w * 0.9, 'h': h * 0.85, 'normal': list(nrm)}, size=0.05)


# ═════════════════════════ 운송 케이스 키트 ═════════════════════════
def case_kit(coll):
    out = []
    g = G('CASE_corner', coll)
    # 3방향 금속 모서리 캡: 둥근 큐브 + 볼트 3개 (원점 = 케이스 꼭짓점, 안쪽이 +X+Y+Z)
    c = 0.07
    g.add(box((c, c, c), (c / 2 - 0.006, c / 2 - 0.006, c / 2 - 0.006), bevel=0.016), 'case_metal')
    for ax in ((1, 0, 0), (0, 1, 0), (0, 0, 1)):
        n = Vector(ax)
        p = Vector((c * 0.55, c * 0.55, c * 0.55)) - n * (c * 0.55 + 0.006)
        g.add(place(hex_bolt(0.008, 0.005), p, -n), 'chrome')
    out.append(g)
    g = G('CASE_rail', coll)
    # 길이 1m L-앵글 레일 (원점 = 한쪽 끝, X 방향)
    prof = [(0, 0), (0.045, 0), (0.045, 0.008), (0.008, 0.008), (0.008, 0.045), (0, 0.045)]
    bm = extrude_profile(prof, 1.0, bevel=0.002, axis='Y')
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'Z'), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0.5, 0, 0), verts=bm.verts)
    mn = min(v.co.x for v in bm.verts)
    bmesh.ops.translate(bm, vec=(-mn, 0, 0), verts=bm.verts)
    g.add(bm, 'case_metal')
    out.append(g)
    g = G('CASE_latch', coll)
    # 오버센터 래치: 베이스 판 + 레버(pivot, X축) + 후크 · 원점 = 몸체 쪽 장착면 중심(+Y 가 바깥)
    g.add(box((0.09, 0.016, 0.1), (0, 0.008, -0.04), bevel=0.005), 'case_metal')
    g.add(box((0.07, 0.012, 0.035), (0, 0.008, 0.055), bevel=0.004), 'case_metal')  # 뚜껑 쪽 고리 받침
    g.add(place(cylinder(0.008, 0.06, 10, (0, 0, 0)), (0, 0.022, 0.062), (1, 0, 0)), 'chrome')
    lv = g.pivot('lever', (0, 0.024, -0.075), axis=(1, 0, 0), props={'kind': 'latch', 'open': -95})
    g.add(box((0.075, 0.014, 0.12), (0, 0.032, -0.02), bevel=0.006), 'chrome', lv)
    g.add(place(torus(0.022, 0.006, 16, 6), (0, 0.03, 0.048), (0, 0, 1)), 'chrome', lv)
    g.add(box((0.05, 0.006, 0.02), (0, 0.042, -0.06), bevel=0.003), 'warn', lv)
    out.append(g)
    g = G('CASE_handle', coll)
    # 접이식 손잡이 (원점 = 장착면 중심, +Y 바깥)
    g.add(box((0.2, 0.012, 0.05), (0, 0.006, 0), bevel=0.005), 'case_metal')
    hp = g.pivot('grip', (0, 0.02, 0.0), axis=(1, 0, 0), props={'kind': 'handle'})
    g.add(tube_path([(-0.075, 0.02, 0), (-0.075, 0.06, -0.035), (0.075, 0.06, -0.035), (0.075, 0.02, 0)], 0.01, segs=10, smooth_corners=0.02), 'chrome', hp)
    g.add(place(cylinder(0.016, 0.11, 12, (0, 0, 0), bevel=0.004), (0, 0.06, -0.035), (1, 0, 0)), 'rubber', hp)
    out.append(g)
    g = G('CASE_hinge', coll)
    g.add(place(cylinder(0.014, 0.16, 12, (0, 0, 0), bevel=0.003), (0, 0, 0), (1, 0, 0)), 'chrome')
    g.add(box((0.15, 0.006, 0.05), (0, -0.01, -0.03), bevel=0.002), 'case_metal')
    g.add(box((0.15, 0.006, 0.05), (0, -0.01, 0.03), bevel=0.002), 'case_metal')
    out.append(g)
    g = G('CASE_foot', coll)
    g.add(cylinder(0.05, 0.03, 16, (0, 0, 0.015), bevel=0.008), 'rubber')
    g.add(cylinder(0.035, 0.02, 16, (0, 0, 0.04), bevel=0.005), 'case_metal')
    out.append(g)
    g = G('CASE_stamp', coll)
    # 각인된 금속 명판 (런타임 캔버스 데칼이 앞에 붙음)
    g.add(box((0.32, 0.006, 0.14), (0, 0.003, 0), bevel=0.004), 'emblem')
    for sx in (-1, 1):
        for sz in (-1, 1):
            g.add(place(hex_bolt(0.006, 0.003), (sx * 0.14, 0.007, sz * 0.05), (0, 1, 0)), 'chrome')
    out.append(g)
    return out


# ═════════════════════════ 소행성 ═════════════════════════
def rock_bm(seed, subdiv, elong=(1.0, 1.0, 1.0), craters=7, rough=0.32):
    r = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    offs = Vector((r.uniform(-50, 50), r.uniform(-50, 50), r.uniform(-50, 50)))
    cr = []
    for _ in range(craters):
        d = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized()
        cr.append((d, r.uniform(0.18, 0.5), r.uniform(0.06, 0.16)))
    crack_n = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized()
    for v in bm.verts:
        n = v.co.normalized()
        p = n * 1.3 + offs
        h = max(-1.0, min(1.0, noise.fractal(p, 0.9, 2.0, 5, noise_basis='PERLIN_ORIGINAL') * 0.6)) * rough
        h += noise.noise(p * 4.0, noise_basis='PERLIN_ORIGINAL') * 0.025
        for (cd, cs, depth) in cr:
            ang = n.angle(cd)
            x = ang / cs
            if x < 1.35:
                h += (x * x - 1) * depth if x < 1 else math.exp(-((x - 1) / 0.18) ** 2) * depth * 0.45
        # 얕은 균열 (평면 근처 홈)
        dcr = abs(n.dot(crack_n))
        if dcr < 0.035:
            h -= (0.035 - dcr) * 1.4
        s = 1 + h
        v.co = Vector((n.x * s * elong[0], n.y * s * elong[1], n.z * s * elong[2]))
    return bm


def rocks(coll):
    out = []
    shapes = [(1.4, 1.0, 0.85), (1.0, 1.0, 0.9), (1.7, 0.9, 0.8), (1.2, 1.1, 0.7), (1.05, 0.85, 1.0), (1.5, 1.2, 1.0)]
    sub = 5 if kit.Q.name == 'hi' else 3
    for i, el in enumerate(shapes):
        g = G(f'ROCK_{i}', coll, sharp=75)
        bm = rock_bm(100 + i, sub, el, craters=6 + i % 3)
        g.add(bm, 'rock')
        # 표면에 붙은 작은 바위·파편
        r = random.Random(500 + i)
        for k in range(4 if kit.Q.name == 'hi' else 2):
            d = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized()
            sm = rock_bm(900 + i * 10 + k, 2 if kit.Q.name == 'hi' else 1, (1, 0.8, 0.7), craters=1, rough=0.4)
            sc = r.uniform(0.1, 0.22)
            bmesh.ops.scale(sm, vec=(sc, sc, sc), verts=sm.verts)
            tr(sm, Vector((d.x * el[0], d.y * el[1], d.z * el[2])) * 0.95)
            g.add(sm, 'rock_dark')
        out.append(g)
    for i in range(3):
        g = G(f'PEBBLE_{i}', coll, sharp=75)
        g.add(rock_bm(700 + i, 2 if kit.Q.name == 'hi' else 1, (1.3, 1, 0.8), craters=1, rough=0.45), 'rock')
        out.append(g)
    return out


# ═════════════════════════ 달 기지 ═════════════════════════
def moonbase(coll):
    out = []
    g = G('MB_pad', coll, (0, 0, 0))
    g.add(cylinder(3.2, 0.06, 64, (0, 0, 0.03), bevel=0.02), 'pad')
    g.add(ring(3.05, 0.1, 0.015, 0.065, bevel=0.004), 'warn')
    for k in range(8):
        t = TAU * k / 8
        p = polar(3.25, t, 0.0)
        g.add(cylinder(0.07, 0.08, 16, p + Vector((0, 0, 0.04)), bevel=0.01), 'hull_dark')
        g.add(cylinder(0.05, 0.012, 16, p + Vector((0, 0, 0.085))), 'glow_light')
    out.append(g)
    # 거주 모듈: 수평 캡슐 + 리브 + 둥근 창 + 다리
    hab_c = Vector((6.0, 2.0, 0.0))
    g = G('MB_hab', coll, tuple(hab_c))
    L, R = 3.2, 1.05
    zc = 1.45
    shell = capsule_h(R, L)
    tr(shell, hab_c + Vector((0, 0, zc)))
    g.add(shell, 'ivory')
    for x in (-1.2, -0.4, 0.4, 1.2):
        g.add(place(torus(R + 0.02, 0.035, kit.Q.seg, 8), hab_c + Vector((x, 0, zc)), (1, 0, 0)), 'accent')
    for x in (-0.8, 0.0, 0.8):
        porthole(g, hab_c + Vector((x, -R - 0.005, zc + 0.1)), (0, -1, 0), 0.16)
    g.add(box((L + 0.4, 0.5, 0.04), hab_c + Vector((0, 0, zc + R - 0.02)), bevel=0.01), 'hull_dark')  # 상부 장비 데크
    for k, x in enumerate((-1.3, 1.3)):
        for y in (-0.6, 0.6):
            foot = hab_c + Vector((x, y * 1.4, 0))
            top = hab_c + Vector((x, y, zc - R * 0.7))
            g.add(strut(top, foot + Vector((0, 0, 0.08)), 0.045, segs=12), 'titanium')
            g.add(cylinder(0.2, 0.05, 16, foot + Vector((0, 0, 0.025)), bevel=0.01), 'hull_dark')
    out.append(g)
    g = G('MB_airlock', coll, tuple(hab_c + Vector((-L / 2 - R - 0.5, 0, 0))))
    al = hab_c + Vector((-L / 2 - R - 0.45, 0, zc))
    g.add(place(cylinder(0.62, 0.9, kit.Q.seg, (0, 0, 0), bevel=0.03), al, (1, 0, 0)), 'ivory')
    g.add(place(torus(0.63, 0.04, kit.Q.seg, 8), al + Vector((-0.45, 0, 0)), (1, 0, 0)), 'accent')
    door = box((0.05, 0.75, 1.0), al + Vector((-0.48, 0, -0.05)), bevel=0.04)
    g.add(door, 'hull_dark')
    porthole(g, al + Vector((-0.51, 0, 0.18)), (-1, 0, 0), 0.12)
    ladder(g, al + Vector((-0.65, 0, -zc)), al + Vector((-0.55, 0, -0.5)))
    g.add(box((0.6, 0.9, 0.05), al + Vector((-0.75, 0, -0.55)), bevel=0.01), 'titanium')
    out.append(g)
    g = G('MB_power', coll, (8.6, -0.6, 0))
    pc = Vector((8.6, -0.6, 0))
    g.add(cylinder(0.32, 1.0, 24, pc + Vector((0, 0, 0.55)), bevel=0.02), 'hull_dark')
    for k in range(12):
        fin = box((0.2, 0.02, 0.9), (0.38, 0, 0), bevel=0.004)
        rotz(fin, TAU * k / 12)
        tr(fin, pc + Vector((0, 0, 0.55)))
        g.add(fin, 'titanium')
    g.add(cylinder(0.36, 0.06, 24, pc + Vector((0, 0, 0.05)), bevel=0.01), 'accent')
    g.add(tube_path([pc + Vector((-0.3, 0, 0.3)), pc + Vector((-1.2, 0.8, 0.05)), hab_c + Vector((1.4, -0.6, 0.05))], 0.03, smooth_corners=0.3), 'rubber')
    out.append(g)
    for i, (x, y) in enumerate(((3.6, 4.4), (5.2, 4.9))):
        g = G(f'MB_solar_{i}', coll, (x, y, 0))
        solar_table(g, (x, y, 0), D(10), 2.0, 1.0, 35, 1.1)
        out.append(g)
    g = G('MB_antenna', coll, (8.2, 3.2, 0))
    ac = Vector((8.2, 3.2, 0))
    for k in range(3):
        t = TAU * k / 3
        g.add(strut(ac + polar(0.4, t, 0), ac + Vector((0, 0, 2.6)), 0.022, segs=8), 'titanium')
        g.add(cylinder(0.08, 0.03, 12, ac + polar(0.4, t, 0.015)), 'hull_dark')
    for zz in (0.9, 1.7):
        g.add(place(torus(0.4 * (1 - zz / 2.6), 0.012, 16, 6), ac + Vector((0, 0, zz))), 'titanium')
    dish(g, ac + Vector((0, 0, 2.65)), (0.3, -0.6, 0.75), 0.55)
    g.add(cylinder(0.025, 0.5, 8, ac + Vector((0.25, 0, 2.9))), 'chrome')
    kit.empty('MB_antenna__beacon', ac + Vector((0.25, 0, 3.17)), parent=g.root, coll=coll, props={'lamp': 1, 'blink': 1}, size=0.05)
    out.append(g)
    g = G('MB_storage', coll, (3.4, -2.0, 0))
    sc = Vector((3.4, -2.0, 0))
    g.add(box((1.6, 1.1, 1.0), sc + Vector((0, 0, 0.5)), bevel=0.05), 'case_shell')
    for x in (-0.7, 0, 0.7):
        g.add(box((0.06, 1.14, 1.02), sc + Vector((x, 0, 0.5)), bevel=0.01), 'case_metal')
    g.add(box((0.7, 0.02, 0.8), sc + Vector((0.0, -0.56, 0.46)), bevel=0.01), 'hull_dark')
    g.add(box((0.5, 0.03, 0.05), sc + Vector((0.0, -0.575, 0.8)), bevel=0.005), 'warn')
    for (x, y, s) in ((1.05, -0.2, 0.45), (1.0, 0.35, 0.35)):
        g.add(box((s, s, s), sc + Vector((x, y, s / 2)), bevel=0.02), 'case_shell')
    out.append(g)
    for i, (x, y) in enumerate(((2.8, -1.0), (4.6, 0.3), (4.2, 3.4), (7.6, -1.2))):
        g = G(f'MB_lamp_{i}', coll, (x, y, 0))
        lamp_post(g, (x, y, 0), 1.6)
        out.append(g)
    g = G('MB_plate', coll, (3.4, 1.4, 0))
    nameplate(g, (3.4, 1.4, 0), D(-15), 0.8, 0.4, 0.9)
    out.append(g)
    return out


# ═════════════════════════ 깃발 ═════════════════════════
def flag(coll):
    out = []
    g = G('FLAG_pole', coll)
    H = 2.2
    g.add(cylinder(0.022, H * 0.55, 16, (0, 0, H * 0.275), bevel=0.004), 'chrome')            # 하단 마디
    g.add(cylinder(0.018, H * 0.5, 16, (0, 0, H * 0.75), bevel=0.004), 'chrome')              # 상단 마디 (텔레스코픽)
    g.add(place(torus(0.026, 0.006, 16, 6), (0, 0, H * 0.55)), 'accent')                       # 잠금 칼라
    g.add(lathe([(0.0, 0.0), (0.03, 0.0), (0.035, 0.02), (0.02, 0.045), (0.0, 0.05)], 16), 'accent') if False else None
    g.add(place(lathe([(0.0, 0.0), (0.03, 0.0), (0.035, 0.02), (0.02, 0.045), (0.0, 0.06)], 16), (0, 0, H)), 'accent')   # 꼭대기 장식
    # 가로대 (대기가 없어 천이 늘어지지 않도록 위를 받치는 막대)
    g.add(place(cylinder(0.011, 1.25, 12, (0, 0, 0), bevel=0.003), (0.62, 0, H - 0.06), (1, 0, 0)), 'chrome')
    g.add(place(torus(0.022, 0.006, 12, 6), (0, 0, H - 0.06)), 'chrome')
    out.append(g)
    g = G('FLAG_base', coll)
    # 지면 고정: 스파이크 + 3방향 지지 핀 + 받침 원판
    g.add(place(lathe([(0.0, -0.28), (0.02, -0.06), (0.028, 0.0)], 12), (0, 0, 0)), 'steel_dark')
    g.add(cylinder(0.09, 0.02, 24, (0, 0, 0.01), bevel=0.006), 'hull_dark')
    for k in range(3):
        t = TAU * k / 3 + 0.3
        g.add(strut(polar(0.03, t, 0.25), polar(0.28, t, -0.05), 0.008, segs=6, sleeve=False), 'titanium')
        g.add(cylinder(0.025, 0.015, 12, polar(0.28, t, 0.0)), 'hull_dark')
    g.add(cylinder(0.034, 0.12, 16, (0, 0, 0.08), bevel=0.006), 'accent')
    out.append(g)
    # 천: 접힌 주름 + 봉제선 (UV 0..1, 앞면 데칼)
    g = G('FLAG_cloth', coll)
    W, Hh = 1.2, 0.78
    nx, nz = (40, 26) if kit.Q.name == 'hi' else (16, 10)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    verts = []
    for j in range(nz + 1):
        row = []
        for i in range(nx + 1):
            u, v = i / nx, j / nz
            x = 0.03 + u * W
            z = H - 0.07 - (1 - v) * Hh
            y = 0.03 * math.sin(u * 7.5 + 0.4) * (0.4 + u) + 0.012 * math.sin(u * 19 + v * 3) * u + 0.02 * (1 - v) * u * u
            row.append(bm.verts.new((x, y, z)))
        verts.append(row)
    for j in range(nz):
        for i in range(nx):
            f = bm.faces.new((verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i]))
            for lp, (uu, vv) in zip(f.loops, ((i / nx, j / nz), ((i + 1) / nx, j / nz), ((i + 1) / nx, (j + 1) / nz), (i / nx, (j + 1) / nz))):
                lp[uvl].uv = (uu, vv)
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.004) if hasattr(bmesh.ops, 'solidify') else None
    g.add(bm, 'flag_cloth')
    # 봉제선: 가장자리 이중 박음질 띠 + 깃대 슬리브
    seam = []
    for i in range(nx + 1):
        u = i / nx
        x = 0.03 + u * W
        y = 0.03 * math.sin(u * 7.5 + 0.4) * (0.4 + u) + 0.012 * math.sin(u * 19) * u
        seam.append((x, y + 0.004, H - 0.085))
    g.add(tube_path(seam, 0.004, segs=6), 'accent')
    g.add(cylinder(0.026, Hh + 0.02, 16, (0.0, 0, H - 0.07 - Hh / 2), bevel=0.004), 'flag_cloth')
    out.append(g)
    return out


# ═════════════════════════ 화성 기지 ═════════════════════════
def hab_tower(g, c, r=1.35, h=2.6, windows=6):
    c = Vector(c)
    g.add(cylinder(r + 0.1, 0.5, kit.Q.seg, c + Vector((0, 0, 0.25)), bevel=0.03), 'hull_dark')     # 기초 링
    g.add(cylinder(r, h, kit.Q.seg, c + Vector((0, 0, 0.5 + h / 2)), bevel=0.04), 'ivory')
    roof = [(r, 0.0), (r * 0.98, 0.12), (r * 0.85, 0.42), (r * 0.6, 0.62), (r * 0.3, 0.74), (0.0, 0.78)]
    g.add(place(solid_lathe(roof, 0.04, segs=kit.Q.seg), c + Vector((0, 0, 0.5 + h))), 'ivory')
    for zz in (0.5 + 0.06, 0.5 + h * 0.5, 0.5 + h - 0.04):
        g.add(place(torus(r + 0.015, 0.035, kit.Q.seg, 8), c + Vector((0, 0, zz))), 'accent')
    # 창문 띠 (따뜻한 실내광) — 2층
    for floor_z in (0.5 + h * 0.3, 0.5 + h * 0.72):
        for k in range(windows):
            t = TAU * (k + 0.5) / windows
            nrm = polar(1, t, 0)
            p = c + polar(r + 0.005, t, floor_z)
            w = box((0.42, 0.03, 0.34), (0, 0, 0), bevel=0.012)
            rotz(w, t + math.pi / 2)
            tr(w, p)
            g.add(w, 'glow_window')
            fr = box((0.5, 0.035, 0.42), (0, 0, 0), bevel=0.012)
            rotz(fr, t + math.pi / 2)
            tr(fr, p - nrm * 0.008)
            g.add(fr, 'accent')
    # 지붕 장비: 환기구 + 작은 안테나
    g.add(cylinder(0.18, 0.2, 16, c + Vector((r * 0.4, 0, 0.5 + h + 0.6)), bevel=0.02), 'titanium')
    g.add(cylinder(0.012, 0.6, 8, c + Vector((-r * 0.35, 0.2, 0.5 + h + 0.85))), 'chrome')


def marsbase(coll):
    out = []
    g = G('MS_pad', coll, (0, 0, 0))
    g.add(cylinder(3.3, 0.08, 64, (0, 0, 0.04), bevel=0.02), 'pad')
    for k in range(24):
        t = TAU * k / 24
        tile = box((0.5, 0.06, 0.012), (3.0, 0, 0.086), bevel=0.003)
        rotz(tile, t)
        g.add(tile, 'warn' if k % 2 else 'pad')
    g.add(ring(1.5, 0.08, 0.012, 0.086, bevel=0.003), 'warn')
    for k in range(6):
        t = TAU * k / 6
        p = polar(3.45, t, 0)
        g.add(cylinder(0.08, 0.12, 16, p + Vector((0, 0, 0.06)), bevel=0.01), 'hull_dark')
        g.add(cylinder(0.055, 0.012, 16, p + Vector((0, 0, 0.125))), 'glow_light')
    out.append(g)
    A = Vector((7.0, 1.0, 0))
    B = Vector((10.4, -1.6, 0))
    g = G('MS_hab_a', coll, tuple(A))
    hab_tower(g, A, 1.45, 2.8, 7)
    out.append(g)
    g = G('MS_hab_b', coll, tuple(B))
    hab_tower(g, B, 1.2, 2.2, 6)
    out.append(g)
    g = G('MS_tunnel', coll, tuple((A + B) / 2))
    a2 = A + (B - A).normalized() * 1.4 + Vector((0, 0, 1.3))
    b2 = B - (B - A).normalized() * 1.15 + Vector((0, 0, 1.3))
    g.add(strut(a2, b2, 0.55, segs=kit.Q.seg_s * 2, sleeve=False), 'ivory')
    n = 5
    for i in range(n + 1):
        p = a2 + (b2 - a2) * (i / n)
        g.add(place(torus(0.58, 0.04, kit.Q.seg_s * 2, 8), p, b2 - a2), 'accent')
    for i in range(2):
        p = a2 + (b2 - a2) * (0.33 + i * 0.34)
        g.add(strut(p - Vector((0, 0, 0.5)), Vector((p.x, p.y, 0.0)), 0.06, segs=10), 'titanium')
        g.add(cylinder(0.2, 0.05, 16, Vector((p.x, p.y, 0.025)), bevel=0.01), 'hull_dark')
        porthole(g, p + (b2 - a2).cross(Vector((0, 0, 1))).normalized() * 0.56 + Vector((0, 0, 0.1)), (b2 - a2).cross(Vector((0, 0, 1))).normalized(), 0.1)
    out.append(g)
    # 유리 전망 돔: 반구 유리 + 자오선·위도 금속 프레임 + 기초 링 + 실내 조명
    Dc = Vector((7.6, 5.2, 0))
    g = G('MS_dome', coll, tuple(Dc))
    Rd = 2.0
    g.add(cylinder(Rd + 0.15, 0.4, kit.Q.seg, Dc + Vector((0, 0, 0.2)), bevel=0.03), 'hull_dark')
    prof = [(Rd * math.cos(a), Rd * math.sin(a)) for a in [math.pi / 2 * i / 12 for i in range(13)]]
    prof[-1] = (0.0, Rd)
    g.add(place(lathe(prof, kit.Q.seg * 2), Dc + Vector((0, 0, 0.4))), 'glass')
    for k in range(12):
        t = TAU * k / 12
        pts = [Dc + Vector((0, 0, 0.4)) + polar(Rd * math.cos(a) + 0.01, t, Rd * math.sin(a) + 0.01) for a in [math.pi / 2 * i / 10 for i in range(10)]]
        g.add(tube_path(pts, 0.03, segs=8), 'accent')
    for zz in (0.35, 0.7):
        a = math.asin(zz)
        g.add(place(torus(Rd * math.cos(a) + 0.01, 0.025, kit.Q.seg, 6), Dc + Vector((0, 0, 0.4 + Rd * zz))), 'accent')
    g.add(place(cylinder(0.25, 0.06, 24, (0, 0, 0)), Dc + Vector((0, 0, 0.4 + Rd + 0.01))), 'accent')
    # 실내: 둥근 테이블 + 화분 + 따뜻한 조명
    g.add(cylinder(0.5, 0.05, 24, Dc + Vector((0, 0, 1.15)), bevel=0.01), 'ivory')
    g.add(cylinder(0.06, 0.7, 12, Dc + Vector((0, 0, 0.78))), 'accent')
    for k in range(3):
        p = Dc + polar(1.2, TAU * k / 3 + 0.5, 0.4)
        g.add(cylinder(0.2, 0.3, 16, p + Vector((0, 0, 0.15)), bevel=0.02), 'case_shell')
        leaves = bmesh.new()
        bmesh.ops.create_icosphere(leaves, subdivisions=2, radius=0.28)
        tr(leaves, p + Vector((0, 0, 0.5)))
        g.add(leaves, 'seat')
    kit.empty('MS_dome__light', Dc + Vector((0, 0, 1.9)), parent=g.root, coll=coll, props={'lamp': 1, 'warm': 1, 'intensity': 4}, size=0.05)
    out.append(g)
    g = G('MS_airlock', coll, tuple(A + Vector((0, -1.9, 0))))
    al = A + Vector((0, -1.75, 0))
    g.add(box((1.1, 0.9, 1.8), al + Vector((0, 0, 0.5 + 0.9)), bevel=0.06), 'ivory')
    g.add(box((0.78, 0.06, 1.35), al + Vector((0, -0.45, 1.25)), bevel=0.03), 'hull_dark')
    g.add(box((0.88, 0.05, 1.45), al + Vector((0, -0.43, 1.25)), bevel=0.02), 'accent')
    porthole(g, al + Vector((0, -0.49, 1.6)), (0, -1, 0), 0.1)
    g.add(box((0.05, 0.03, 0.3), al + Vector((0.28, -0.49, 1.15)), bevel=0.008), 'chrome')   # 손잡이
    g.add(box((0.14, 0.04, 0.1), al + Vector((-0.5, -0.47, 1.5)), bevel=0.008), 'glow_light')  # 상태등
    # 받침대: 에어록이 지면에서 0.5m 떠 있던 단차 제거 (E-24) + 계단 최상단과 문턱을 잇는 문턱판
    g.add(box((1.04, 0.86, 0.5), al + Vector((0, 0, 0.25)), bevel=0.02), 'hull_dark')
    g.add(box((0.92, 0.16, 0.03), al + Vector((0, -0.5, 0.5)), bevel=0.006), 'titanium')
    out.append(g)
    # 계단 + 손잡이 (지면 → 에어록 0.5m)
    g = G('MS_stairs', coll, tuple(A + Vector((0, -3.0, 0))))
    st = A + Vector((0, -2.25, 0))
    steps = 4
    for i in range(steps):
        z = 0.5 * (i + 1) / steps
        g.add(box((0.9, 0.3, 0.04), st + Vector((0, -0.3 * (steps - 1 - i) - 0.15, z)), bevel=0.008), 'titanium')
    for sx in (-1, 1):
        base = st + Vector((sx * 0.47, -0.3 * steps, 0))
        top = st + Vector((sx * 0.47, 0, 0.5))
        g.add(strut(base, base + Vector((0, 0, 0.9)), 0.018, segs=8, sleeve=False), 'chrome')
        g.add(strut(top, top + Vector((0, 0, 0.9)), 0.018, segs=8, sleeve=False), 'chrome')
        g.add(strut(base + Vector((0, 0, 0.9)), top + Vector((0, 0, 0.9)), 0.016, segs=8, sleeve=False), 'chrome')
        g.add(box((0.04, 0.3 * steps, 0.12), st + Vector((sx * 0.45, -0.15 * steps, 0.22)), bevel=0.006), 'hull_dark')
    out.append(g)
    for i, (x, y) in enumerate(((11.6, 3.0), (13.4, 3.0), (11.6, 4.6), (13.4, 4.6))):
        g = G(f'MS_solar_{i}', coll, (x, y, 0))
        solar_table(g, (x, y, 0), D(0), 1.6, 1.0, 30, 0.8)
        out.append(g)
    g = G('MS_antenna', coll, (13.6, -1.0, 0))
    ac = Vector((13.6, -1.0, 0))
    g.add(cylinder(0.35, 0.3, 24, ac + Vector((0, 0, 0.15)), bevel=0.02), 'hull_dark')
    g.add(cylinder(0.08, 2.8, 16, ac + Vector((0, 0, 1.7)), bevel=0.01), 'titanium')
    for k in range(3):
        t = TAU * k / 3
        g.add(strut(ac + Vector((0, 0, 1.6)), ac + polar(1.0, t, 0.0), 0.012, segs=6, sleeve=False), 'chrome')
    dish(g, ac + Vector((0, 0, 3.1)), (-0.4, 0.5, 0.75), 0.8)
    kit.empty('MS_antenna__beacon', ac + Vector((0, 0, 3.15)), parent=g.root, coll=coll, props={'lamp': 1, 'blink': 1}, size=0.05)
    out.append(g)
    # 장비 보관소: 퀀셋형 반원통 + 골판 리브 + 문
    g = G('MS_storage', coll, (2.8, -5.2, 0))
    sc = Vector((2.8, -5.2, 0))
    Lq, Rq = 3.0, 1.1
    prof = [(Rq * math.cos(a), Rq * math.sin(a)) for a in [math.pi * i / 16 for i in range(17)]]
    shell = bmesh.new()
    for i in range(len(prof) - 1):
        pass
    qs = lathe([(Rq, -Lq / 2), (Rq, Lq / 2)], kit.Q.seg_s * 2, 0, math.pi)
    bmesh.ops.rotate(qs, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=qs.verts)
    bmesh.ops.rotate(qs, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Z'), verts=qs.verts)
    tr(qs, sc)
    g.add(qs, 'case_shell')
    for k in range(9):
        x = -Lq / 2 + Lq * k / 8
        rib = lathe([(Rq + 0.03, -0.03), (Rq + 0.03, 0.03)], kit.Q.seg_s * 2, 0, math.pi)
        bmesh.ops.rotate(rib, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=rib.verts)
        bmesh.ops.rotate(rib, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Z'), verts=rib.verts)
        tr(rib, sc + Vector((x, 0, 0)))
        g.add(rib, 'case_metal')
    end = lathe([(0.0, 0.0), (Rq, 0.0)], kit.Q.seg_s * 2, 0, math.pi)
    bmesh.ops.rotate(end, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=end.verts)
    bmesh.ops.rotate(end, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Z'), verts=end.verts)
    for x in (-Lq / 2, Lq / 2):
        e2 = end.copy()
        tr(e2, sc + Vector((x, 0, 0)))
        g.add(e2, 'ivory')
    g.add(box((0.05, 1.1, 1.3), sc + Vector((Lq / 2 + 0.02, 0, 0.65)), bevel=0.02), 'hull_dark')
    g.add(box((0.06, 1.2, 0.06), sc + Vector((Lq / 2 + 0.03, 0, 1.33)), bevel=0.01), 'warn')
    for (x, y, s) in ((Lq / 2 + 0.7, 0.8, 0.5), (Lq / 2 + 0.6, -0.9, 0.4)):
        g.add(box((s, s, s), sc + Vector((x, y, s / 2)), bevel=0.02), 'case_shell')
    out.append(g)
    for i, (x, y) in enumerate(((4.4, -1.8), (5.0, 3.4), (9.0, 3.6), (12.0, 0.6), (8.6, -3.6))):
        g = G(f'MS_lamp_{i}', coll, (x, y, 0))
        lamp_post(g, (x, y, 0), 1.7)
        out.append(g)
    g = G('MS_plate', coll, (4.6, -3.2, 0))
    nameplate(g, (4.6, -3.2, 0), D(-25), 0.9, 0.42, 1.0)
    out.append(g)
    return out


# ═════════════════════════ 탐사 로버 ═════════════════════════
def rover(coll):
    g = G('ROVER', coll, (0, 0, 0))
    zc = 0.78
    g.add(box((1.5, 0.95, 0.34), (0, 0, zc), bevel=0.05), 'ivory')               # 차체
    g.add(box((1.52, 0.97, 0.05), (0, 0, zc - 0.15), bevel=0.01), 'hull_dark')
    g.add(box((1.3, 0.9, 0.03), (0, 0, zc + 0.2), bevel=0.01), 'solar')           # 태양광 상판
    g.add(box((1.34, 0.94, 0.02), (0, 0, zc + 0.18), bevel=0.006), 'accent')
    for x in (-0.5, 0.0, 0.5):
        g.add(box((0.03, 0.96, 0.36), (x, 0, zc), bevel=0.006), 'accent')
    # RTG (뒤쪽, 방열핀)
    g.add(place(cylinder(0.12, 0.42, 16, (0, 0, 0), bevel=0.01), (-0.92, 0, zc + 0.05), (1, 0, -0.4)), 'hull_dark')
    for k in range(8):
        fin = box((0.36, 0.012, 0.1), (0, 0, 0.13), bevel=0.003)
        bmesh.ops.rotate(fin, cent=(0, 0, 0), matrix=Matrix.Rotation(TAU * k / 8, 3, 'X'), verts=fin.verts)
        tr(fin, (-0.92, 0, zc + 0.05))
        g.add(fin, 'titanium')
    # 마스트 + 카메라 헤드 (pivot)
    g.add(cylinder(0.035, 0.75, 12, (0.55, 0.3, zc + 0.55), bevel=0.006), 'titanium')
    mp = g.pivot('mast', (0.55, 0.3, zc + 0.95), axis=(0, 0, 1), props={'kind': 'spin', 'rpm': 2})
    g.add(box((0.26, 0.12, 0.12), (0.6, 0.3, zc + 0.98), bevel=0.02), 'ivory', mp)
    for dy in (-0.035, 0.035):
        g.add(place(cylinder(0.025, 0.04, 16, (0, 0, 0), bevel=0.004), (0.74, 0.3 + dy, zc + 0.99), (1, 0, 0)), 'gunmetal', mp)
        g.add(place(cylinder(0.016, 0.005, 16, (0, 0, 0.02)), (0.74, 0.3 + dy, zc + 0.99), (1, 0, 0)), 'glass', mp)
    # 고이득 안테나
    dish(g, Vector((-0.3, -0.3, zc + 0.35)), (0.2, -0.3, 1.0), 0.2)
    g.add(cylinder(0.008, 0.5, 8, (-0.55, 0.38, zc + 0.42)), 'chrome')
    # 로커-보기 서스펜션 + 6바퀴 (각 바퀴 pivot 회전)
    wheel_x = (-0.62, 0.0, 0.62)
    for sy in (-1, 1):
        y = sy * 0.62
        g.add(strut(Vector((0.0, sy * 0.48, zc - 0.05)), Vector((0.0, y, zc - 0.2)), 0.03, segs=8), 'titanium')
        g.add(strut(Vector((0.0, y, zc - 0.2)), Vector((wheel_x[2], y, 0.24)), 0.028, segs=8), 'titanium')   # 로커
        g.add(strut(Vector((0.0, y, zc - 0.2)), Vector((-0.31, y, 0.42)), 0.028, segs=8), 'titanium')
        g.add(strut(Vector((-0.31, y, 0.42)), Vector((wheel_x[0], y, 0.24)), 0.026, segs=8), 'titanium')      # 보기
        g.add(strut(Vector((-0.31, y, 0.42)), Vector((wheel_x[1], y, 0.24)), 0.026, segs=8), 'titanium')
        g.add(place(cylinder(0.05, 0.06, 16, (0, 0, 0), bevel=0.008), (0.0, y, zc - 0.2), (0, 1, 0)), 'accent')
        g.add(place(cylinder(0.04, 0.06, 16, (0, 0, 0), bevel=0.008), (-0.31, y, 0.42), (0, 1, 0)), 'accent')
        for i, x in enumerate(wheel_x):
            k = i + (0 if sy < 0 else 3)
            c = Vector((x, y + sy * 0.06, 0.24))
            wp = g.pivot(f'wheel_{k}', tuple(c), axis=(0, 1, 0), props={'kind': 'wheel'})
            rim = solid_lathe([(0.24, -0.08), (0.24, 0.08)], 0.02, segs=kit.Q.seg_s * 2)
            g.add(place(rim, c - Vector((0, 0.08, 0)) * 0, (0, 1, 0)), 'gunmetal', wp)
            g.add(place(cylinder(0.08, 0.17, 16, (0, 0, 0), bevel=0.01), c, (0, 1, 0)), 'accent', wp)
            for s in range(6):
                t = TAU * s / 6
                g.add(strut(c + Vector((0.07 * math.cos(t), 0, 0.07 * math.sin(t))), c + Vector((0.22 * math.cos(t), 0, 0.22 * math.sin(t))), 0.01, segs=6, sleeve=False), 'titanium', wp)
            for s in range(16 if kit.Q.name == 'hi' else 8):
                t = TAU * s / (16 if kit.Q.name == 'hi' else 8)
                gr = box((0.03, 0.17, 0.02), (0, 0, 0), bevel=0.004)
                bmesh.ops.rotate(gr, cent=(0, 0, 0), matrix=Matrix.Rotation(-t, 3, 'Y'), verts=gr.verts)
                tr(gr, c + Vector((0.255 * math.cos(t), 0, 0.255 * math.sin(t))))
                g.add(gr, 'rubber', wp)
    for sx in (-1, 1):
        g.add(place(cylinder(0.04, 0.01, 12, (0, 0, 0)), (sx * 0.76, 0.3, zc + 0.08), (sx, 0, 0)), 'glow_light')
    return [g]


# ═════════════════════════ 인공위성 ═════════════════════════
def satellite(coll):
    g = G('SAT', coll, (0, 0, 0))
    g.add(box((0.9, 0.9, 1.1), (0, 0, 0), bevel=0.03), 'foil_gold')
    for zz in (-0.56, 0.56):
        g.add(box((0.94, 0.94, 0.04), (0, 0, zz), bevel=0.01), 'titanium')
    for sx in (-1, 1):
        wp = g.pivot(f'wing_{"L" if sx > 0 else "R"}', (sx * 0.48, 0, 0), axis=(1, 0, 0), props={'kind': 'spin', 'rpm': 0})
        g.add(place(cylinder(0.025, 0.5, 12, (0, 0, 0)), (sx * 0.72, 0, 0), (1, 0, 0)), 'chrome', wp)
        for k in range(3):
            x = sx * (1.05 + k * 0.82)
            g.add(box((0.78, 0.02, 0.62), (x, 0, 0), bevel=0.006), 'solar', wp)
            g.add(box((0.8, 0.026, 0.64), (x, -0.004, 0), bevel=0.006), 'case_metal', wp)
    dish(g, Vector((0, -0.46, 0.2)), (0, -1, 0.15), 0.55)
    g.add(cylinder(0.01, 0.9, 8, (0.3, 0.3, 0.98)), 'chrome')
    g.add(cylinder(0.01, 0.7, 8, (-0.3, 0.3, 0.88)), 'chrome')
    for k in range(4):
        t = TAU * k / 4 + TAU / 8
        g.add(place(lathe([(0.015, 0), (0.03, 0.06)], 12), polar(0.5, t, -0.58), (0, 0, -1)), 'chrome')
    return [g]


# ═════════════════════════ 365 새 행성 기념지 ═════════════════════════
def newworld(coll):
    out = []
    c = Vector((5.5, 2.5, 0))
    g = G('NW_observatory', coll, tuple(c))
    g.add(cylinder(1.6, 0.3, kit.Q.seg, c + Vector((0, 0, 0.15)), bevel=0.04), 'case_shell')
    g.add(cylinder(1.3, 1.6, kit.Q.seg, c + Vector((0, 0, 0.3 + 0.8)), bevel=0.04), 'ivory')
    dome = [(1.36 * math.cos(a), 1.36 * math.sin(a)) for a in [math.pi / 2 * i / 12 for i in range(13)]]
    dome[-1] = (0.0, 1.36)
    g.add(place(solid_lathe(dome, 0.04, segs=kit.Q.seg), c + Vector((0, 0, 1.9))), 'accent')
    g.add(place(torus(1.36, 0.05, kit.Q.seg, 8), c + Vector((0, 0, 1.92))), 'ivory')
    slit = box((0.38, 1.4, 0.06), (0, -0.6, 0), bevel=0.01)
    bmesh.ops.rotate(slit, cent=(0, 0, 0), matrix=Matrix.Rotation(D(-45), 3, 'X'), verts=slit.verts)
    tr(slit, c + Vector((0, 0, 2.55)))
    g.add(slit, 'hull_dark')
    g.add(place(cylinder(0.12, 1.2, 16, (0, 0, 0), bevel=0.02), c + Vector((0, -0.95, 2.95)), (0, -1, 1)), 'gold')   # 망원경
    for k in range(8):
        t = TAU * (k + 0.5) / 8
        if abs(((t + math.pi / 2 + math.pi) % TAU) - math.pi) < 0.4:
            continue
        p = c + polar(1.305, t, 1.15)
        w = box((0.36, 0.03, 0.6), (0, 0, 0), bevel=0.015)
        rotz(w, t + math.pi / 2)
        tr(w, p)
        g.add(w, 'glow_window')
    door = box((0.7, 0.05, 1.15), c + Vector((0, -1.31, 0.88)), bevel=0.04)
    g.add(door, 'hull_dark')
    g.add(box((0.8, 0.04, 1.25), c + Vector((0, -1.3, 0.88)), bevel=0.03), 'accent')
    out.append(g)
    g = G('NW_bench', coll, (3.6, -0.3, 0))
    bc = Vector((3.6, -0.3, 0))
    g.add(box((1.4, 0.42, 0.06), bc + Vector((0, 0, 0.45)), bevel=0.02), 'seat')
    g.add(box((1.4, 0.06, 0.4), bc + Vector((0, 0.2, 0.72)), bevel=0.02), 'seat')
    for sx in (-0.6, 0.6):
        g.add(box((0.06, 0.4, 0.45), bc + Vector((sx, 0, 0.22)), bevel=0.01), 'accent')
    out.append(g)
    for i, (x, y) in enumerate(((2.6, -1.6), (4.4, 0.9), (3.4, 2.8))):
        g = G(f'NW_lamp_{i}', coll, (x, y, 0))
        lamp_post(g, (x, y, 0), 1.5, 'accent')
        out.append(g)
    g = G('NW_plate', coll, (2.4, 0.6, 0))
    nameplate(g, (2.4, 0.6, 0), D(-30), 0.9, 0.45, 0.9)
    out.append(g)
    g = G('NW_path', coll, (0, 0, 0))
    r = random.Random(77)
    for k in range(22):
        u = k / 21
        p = Vector((1.6 + u * 3.6, -1.2 + math.sin(u * 2.6) * 0.9 + u * 3.2, 0))
        st = rock_bm(1000 + k, 2 if kit.Q.name == 'hi' else 1, (1.2, 1.0, 0.25), craters=0, rough=0.15)
        s = r.uniform(0.16, 0.24)
        bmesh.ops.scale(st, vec=(s, s, s), verts=st.verts)
        rotz(st, r.random() * TAU)
        tr(st, p + Vector((0, 0, 0.02)))
        g.add(st, 'case_shell')
    out.append(g)
    return out


BUILDERS = {
    'case': ('env-case', case_kit), 'rocks': ('env-rocks', rocks), 'moonbase': ('env-moonbase', moonbase), 'flag': ('env-flag', flag),
    'marsbase': ('env-marsbase', marsbase), 'rover': ('env-rover', rover), 'satellite': ('env-satellite', satellite), 'newworld': ('env-newworld', newworld),
}


def export(fn, uv=False):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=fn, export_format='GLB', use_selection=True, export_extras=True, export_apply=True,
                              export_yup=True, export_materials='EXPORT', export_cameras=False, export_lights=False,
                              export_animations=False, export_texcoords=uv, export_normals=True,
                              export_meshopt_compression_enable=True)
    return os.path.getsize(fn)


def render(name, objs):
    import build
    build.setup_render(720)
    sc = bpy.context.scene
    mn = Vector((1e9, 1e9, 1e9))
    mx = -mn
    for ob in objs:
        for c in ob.bound_box:
            w = ob.matrix_world @ Vector(c)
            mn = Vector((min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)))
            mx = Vector((max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)))
    ctr = (mn + mx) / 2
    size = (mx - mn).length
    build.studio(max(1.0, size * 0.6))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    cam.data.lens = 50
    cam.location = ctr + Vector((size * 0.85, -size * 1.15, size * 0.6))
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.filepath = os.path.join(OUT_RENDERS, f'env_{name}.png')
    bpy.ops.render.render(write_still=True)
    print(f'[render] env_{name}.png')


def main():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    only = None
    quality = 'both'
    do_render = '--render' in a
    for i, k in enumerate(a):
        if k == '--only':
            only = a[i + 1].split(',')
        if k == '--quality':
            quality = a[i + 1]
    os.makedirs(OUT_MODELS, exist_ok=True)
    for key, (fname, fn) in BUILDERS.items():
        if only and key not in only:
            continue
        for q in (['hi', 'mobile'] if quality == 'both' else [quality]):
            kit.clear_scene()
            kit.set_quality(q)
            materials.use_design('B')
            materials.RENDER_NODES = q == 'hi' and do_render
            kit.register_materials(emat)
            coll = kit.collection(key)
            groups = fn(coll)
            objs = []
            tris = 0
            for g in groups:
                for ob in g.finish():
                    objs.append(ob)
                    tris += sum(len(p.vertices) - 2 for p in ob.data.polygons)
            size = export(os.path.join(OUT_MODELS, f'{fname}-{q}.glb'), uv=key in ('flag',))
            print(f'[env] {fname}-{q}: {tris} tris, {size / 1024:.0f} KB')
            if do_render and q == 'hi':
                if key in ('rocks', 'case'):
                    # 렌더 전용 배치 (내보내기 이후라 GLB 원점에는 영향 없음)
                    for i, g in enumerate(groups):
                        sp = 4.2 if key == 'rocks' else 0.5
                        g.root.location = ((i % 3) * sp, (i // 3) * sp, 0)
                    bpy.context.view_layer.update()
                render(key, objs)


main()
