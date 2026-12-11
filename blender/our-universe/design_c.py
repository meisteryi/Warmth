"""
디자인 C · 「온기 익스플로러」 — 첨단 탐사선, 티타늄 + 다크 실버 + 웜화이트 표시등.
- 실루엣: 8각 면(facet) 동체, 각진 3면 바이저, 센서 터렛이 달린 피라미드형 루프
- 엔진: 에어로스파이크형 링 엔진(소형 연소실 8개 + 중앙 플러그), 트러스 아웃리거의 이온 추진 포드
- 날개: 수직으로 접히는 델타익(Y축 힌지)
- 착륙장치: 엉덩이·무릎 관절의 곤충형 4다리 / 대형 고이득 접시 안테나 / 3단 태양광 어레이
면 중심 각 = 0°, 45°, 90° … (정면 = -90° 면)
"""
import math, bmesh
from mathutils import Vector, Matrix
import kit
from kit import (wrap_cyl, subdivide_long_edges, box, cylinder, lathe, solid_lathe, shell_patch, facet_patch, oct_r, tube_path,
                 strut, hex_bolt, rivet, ring, torus, place, bm_merge, bevel_sharp, extrude_profile, airfoil_wing, TAU)
from ship_common import (wing_detail, new_part, polar, D, bell, turbine, bolt_ring, bolt_ring_up, rivet_rows, seat, dashboard,
                         cockpit_floor, rcs_pod, nav_light, light_strip, decal_anchor)

NAME = 'C'
TITLE = '온기 익스플로러'

Z_THRUST = 0.92
Z_BODY0, Z_BODY1 = 1.02, 2.62
Z_DECK = 2.95
Z_VIS0, Z_VIS1 = 3.0, 3.6
Z_ROOF = 3.66
Z_TOP = 4.05
VIS_T0, VIS_T1 = D(-157.5), D(-22.5)
CORNER = D(22.5)


def a_body(z):
    """내접반경(면까지 거리)."""
    if z < 1.0:
        return 0.9 + 0.1 * max(0.0, min(1.0, (z - 0.5) / 0.5))
    if z < 2.62:
        return 1.0
    if z < 2.95:
        return 1.0 - 0.12 * (z - 2.62) / 0.33
    if z < Z_ROOF:
        return 0.88
    return 0.88 - 0.36 * min(1.0, (z - Z_ROOF) / (Z_TOP - Z_ROOF))


def oct_ring(a, w, h, z, bevel=0.006):
    """8각 링 (각진 격벽)."""
    rc_in = (a - w / 2) / math.cos(CORNER)
    rc_out = (a + w / 2) / math.cos(CORNER)
    prof = [(rc_in, z - h / 2), (rc_out, z - h / 2), (rc_out, z + h / 2), (rc_in, z + h / 2), (rc_in, z - h / 2)]
    bm = lathe(prof, 8)
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(CORNER, 3, 'Z'), verts=bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    if bevel:
        bevel_sharp(bm, bevel, 60)
    return bm


def rotz(bm, t):
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=bm.verts)
    return bm


def on_facet(fc, a, u, z):
    """면 중심각 fc, 내접반경 a 인 면 위의 점 (u = 면 접선 방향 오프셋)."""
    n = Vector((math.cos(fc), math.sin(fc), 0))
    tg = Vector((-math.sin(fc), math.cos(fc), 0))
    return n * a + tg * u + Vector((0, 0, z)), n


def build(coll):
    parts = {}

    # ── 3 하부 프레임: 8각 추력 링 + 크로스 빔 + 아웃리거 루트
    p = new_part('frame_lower', (0, 0, Z_THRUST), coll)
    p.add(oct_ring(0.86, 0.07, 0.09, Z_THRUST), 'steel_dark')
    p.add(oct_ring(0.86, 0.075, 0.012, Z_THRUST + 0.05, bevel=0.003), 'titanium')
    p.add(cylinder(0.24, 0.1, 8, (0, 0, Z_THRUST), bevel=0.012), 'titanium')
    b = kit._tmp()
    for k in range(4):
        t = D(45) * (2 * k + 1)
        beam = box((1.6, 0.04, 0.08), (0, 0, 0), bevel=0.006)
        bm_merge(beam, box((1.6, 0.08, 0.012), (0, 0, 0.034), bevel=0.003))
        rotz(beam, t)
        bmesh.ops.translate(beam, vec=(0, 0, Z_THRUST), verts=beam.verts)
        p.add(beam, 'steel_dark')
        for dd in (-0.6, -0.4, 0.4, 0.6):
            bm_merge(b, place(hex_bolt(0.009, 0.007), polar(dd, t, Z_THRUST + 0.04), (0, 0, 1)))
    for sx in (1, -1):
        p.add(box((0.08, 0.3, 0.12), (sx * 0.88, 0, Z_THRUST), bevel=0.012), 'titanium')
    p.add(b, 'chrome')
    parts['frame_lower'] = p

    # ── 4 중앙 골격: 8개 모서리 롱거론 + 8각 링 2개 + 아이소그리드 대각 보강
    p = new_part('frame_core', (0, 0, 1.8), coll)
    z0, z1 = Z_THRUST + 0.056, 2.9
    for k in range(8):
        t = CORNER + D(45) * k
        pts = [polar((a_body(z) - 0.09) / math.cos(CORNER) - 0.01, t, z) for z in (z0, 2.62, z1)]
        lb = tube_path(pts, 0.026, segs=6)
        p.add(lb, 'steel_dark')
    for zz in (1.4, 2.15):
        p.add(oct_ring(0.88, 0.05, 0.05, zz), 'titanium' if zz == 2.15 else 'steel_dark')
        bb = kit._tmp()
        for k in range(8):
            t = CORNER + D(45) * k
            bm_merge(bb, place(hex_bolt(0.009, 0.007), polar(0.88 / math.cos(CORNER) + 0.02, t, zz), polar(1, t, 0)))
        p.add(bb, 'chrome')
    p.add(oct_ring(0.8, 0.05, 0.05, z1), 'steel_dark')
    for k in range(8):
        if k == 3:   # 후방 베이(90° 면)는 배관 통로
            continue
        ta, tb = CORNER + D(45) * k, CORNER + D(45) * (k + 1)
        for (za, zb) in ((1.45, 2.1), (2.2, 2.85)):
            ra = (a_body(za) - 0.12) / math.cos(CORNER)
            rb = (a_body(zb) - 0.12) / math.cos(CORNER)
            p.add(strut(polar(ra, ta, za), polar(rb, tb, zb), 0.01, segs=6), 'titanium')
            p.add(strut(polar(ra, tb, za), polar(rb, ta, zb), 0.01, segs=6), 'titanium')
    parts['frame_core'] = p

    # ── 5 상부 골격: 데크 8각 링 + 바이저 멀리언 기둥 + 크라운 링
    p = new_part('frame_upper', (0, 0, 3.3), coll)
    p.add(oct_ring(0.825, 0.05, 0.06, Z_DECK), 'steel_dark')
    for k in range(16):
        t = TAU * (k + 0.5) / 16
        lg = rotz(box((0.06, 0.04, 0.02), (0.8, 0, Z_DECK + 0.02), bevel=0.005), t)
        p.add(lg, 'titanium')
    posts = [VIS_T0, D(-112.5), D(-67.5), VIS_T1, D(67.5), D(112.5)]
    for t in posts:
        rc = (0.83) / math.cos(CORNER)
        p.add(rotz(box((0.05, 0.05, Z_ROOF - Z_DECK - 0.04), (rc, 0, (Z_DECK + Z_ROOF) / 2), bevel=0.008), t), 'titanium')
    p.add(oct_ring(0.825, 0.04, 0.04, Z_ROOF - 0.02), 'steel_dark')
    parts['frame_upper'] = p

    # ── 6 연료 탱크: 아이소그리드 원통 탱크 (스트링거 + 링) + 상하 돔
    p = new_part('fuel_tank', (0, 0, 1.95), coll)
    tr = 0.54
    prof = [(0.0, 1.28)] + [(tr * math.sin(math.pi / 2 * i / 8), 1.45 - 0.17 * math.cos(math.pi / 2 * i / 8)) for i in range(1, 9)] + \
           [(tr, 2.5)] + [(tr * math.cos(math.pi / 2 * i / 8), 2.5 + 0.17 * math.sin(math.pi / 2 * i / 8)) for i in range(1, 9)]
    p.add(lathe(prof), 'steel_dark')
    for k in range(16):
        t = TAU * k / 16
        p.add(rotz(box((0.012, 0.016, 1.05), (tr + 0.006, 0, 1.975), bevel=0.003), t), 'titanium')
    for zz in (1.5, 1.85, 2.2, 2.45):
        p.add(ring(tr + 0.008, 0.014, 0.02, zz, bevel=0.004), 'titanium')
    for k in range(4):
        t = D(45) * (2 * k + 1)
        p.add(strut(polar(tr, t, 1.95), polar(0.76, t, 1.95), 0.016, segs=8), 'gunmetal')
    p.add(cylinder(0.07, 0.1, kit.Q.seg_s, (0, 0, 1.23), bevel=0.01), 'chrome')
    p.add(cylinder(0.1, 0.02, kit.Q.seg_s, (0, 0, 1.18), bevel=0.005), 'steel_dark')
    gp = polar(tr + 0.03, D(-60), 2.05)
    p.add(place(cylinder(0.05, 0.03, 24, (0, 0, 0), bevel=0.008), gp, polar(1, D(-60), 0)), 'chrome')
    p.add(place(cylinder(0.04, 0.005, 24, (0, 0, 0.016)), gp, polar(1, D(-60), 0)), 'ivory')
    p.pivot('gauge_needle', gp + polar(0.022, D(-60), 0), axis=list(polar(1, D(-60), 0)), props={'kind': 'gauge'})
    nd = box((0.004, 0.032, 0.003), (0, 0.012, 0))
    place(nd, gp + polar(0.023, D(-60), 0), polar(1, D(-60), 0))
    p.add(nd, 'nav_red', 'gauge_needle')
    parts['fuel_tank'] = p

    # ── 7 연료 공급관: 매니폴드 + 4방향 분배관 + 후방 라이저(관찰창 빛 흐름)
    p = new_part('fuel_lines', (0, 0.4, 1.4), coll)
    p.add(cylinder(0.11, 0.07, 8, (0, 0, 1.08), bevel=0.012), 'titanium')
    p.add(cylinder(0.09, 0.016, kit.Q.seg_s, (0, 0, 1.162), bevel=0.004), 'steel_dark')
    for sx in (-0.06, 0.06):
        path = [(sx, 0.08, 1.08), (sx, 0.55, 1.1), (sx, 0.82, 1.1), (sx, 0.82, 2.85)]
        p.add(tube_path(path, 0.022, smooth_corners=0.08), 'chrome')
        for (za, zb) in ((1.5, 1.9), (2.25, 2.65)):
            p.add(tube_path([(sx, 0.82, za), (sx, 0.82, zb)], 0.0235, segs=kit.Q.seg_s), 'glow_flow')
        for zz in (1.45, 1.95, 2.2, 2.7):
            p.add(place(cylinder(0.028, 0.02, 8, (0, 0, 0), bevel=0.004), (sx, 0.82, zz)), 'gunmetal')
    parts['fuel_lines'] = p

    # ── 8 중앙 엔진: 에어로스파이크 링 (소형 연소실 8개 + 중앙 플러그) + 터보펌프
    p = new_part('engine_main', (0, 0, 0.6), coll)
    plug = lathe([(0.0, 0.2), (0.06, 0.24), (0.14, 0.42), (0.22, 0.62), (0.28, 0.78), (0.3, 0.84), (0.24, 0.86), (0.0, 0.86)])
    p.add(plug, 'titanium')
    p.add(place(ring(0.3, 0.03, 0.03, 0, bevel=0.006), (0, 0, 0.83)), 'steel_dark')
    nch = 8
    for k in range(nch):
        t = TAU * (k + 0.5) / nch
        c = polar(0.36, t, 0.72)
        ch = lathe([(0.06, -0.1), (0.035, -0.04), (0.045, 0.0), (0.05, 0.06), (0.03, 0.09)], 16)
        place(ch, c, (math.cos(t) * -0.25, math.sin(t) * -0.25, 1))
        p.add(ch, 'chrome')
        gl = cylinder(0.045, 0.01, 12, (0, 0, -0.095))
        place(gl, c, (math.cos(t) * -0.25, math.sin(t) * -0.25, 1))
        p.add(gl, 'glow_engine')
        p.add(strut(c + Vector((0, 0, 0.09)), polar(0.2, t, 0.86), 0.01, segs=6), 'copper')
    p.add(cylinder(0.12, 0.012, kit.Q.seg_s, (0, 0, 0.205)), 'glow_engine')
    tp = Vector((0.0, 0.3, 0.72))
    p.add(place(box((0.16, 0.12, 0.16), (0, 0, 0), bevel=0.02), tp), 'gunmetal')
    spin = p.pivot('turbine', tp + Vector((0, 0.065, 0)), axis=(0, 1, 0), props={'kind': 'spin', 'rpm': 900})
    tb_ = turbine(0.055, 0.0, blades=14, depth=0.02)
    place(tb_, tp + Vector((0, 0.066, 0)), (0, 1, 0))
    p.add(tb_, 'chrome', spin)
    p.add(place(ring(0.06, 0.01, 0.02, 0, bevel=0.003), tp + Vector((0, 0.066, 0)), (0, 1, 0)), 'titanium')
    kit.empty('P08_engine_main__flame', (0, 0, 0.2), parent=p.root, coll=coll, props={'flame': 1, 'radius': 0.36, 'length': 1.5, 'style': 'aerospike'}, size=0.1)
    parts['engine_main'] = p

    # ── 9/10 보조 엔진: 이온 추진 포드 (육각 그리드 방출면 + 냉각팬 회전) + 트러스 아웃리거
    for key, sx in (('engine_left', 1), ('engine_right', -1)):
        cx = sx * 1.48
        p = new_part(key, (cx, 0, 0.85), coll)
        pod = solid_lathe([(0.24, 0.62), (0.27, 0.66), (0.28, 0.82), (0.26, 0.92), (0.2, 0.96)], 0.014, segs=kit.Q.seg_s * 2, bevel=0.004)
        bmesh.ops.translate(pod, vec=(cx, 0, 0), verts=pod.verts)
        p.add(pod, 'hull')
        p.add(place(ring(0.282, 0.012, 0.04, 0, bevel=0.004), (cx, 0, 0.74)), 'accent')
        p.add(place(cylinder(0.235, 0.01, kit.Q.seg_s * 2, (0, 0, 0)), (cx, 0, 0.63)), 'glow_engine')
        grid = kit._tmp()
        step = 0.06 if kit.Q.detail else 0.09
        n = int(0.22 / step)
        for i in range(-n, n + 1):
            for j in range(-n, n + 1):
                x = i * step + (step / 2 if j % 2 else 0)
                y = j * step * 0.866
                if x * x + y * y > 0.21 ** 2:
                    continue
                h = cylinder(step * 0.5, 0.012, 6, (cx + x, y, 0.622))
                bm_merge(grid, h)
        p.add(grid, 'gunmetal')
        spin = p.pivot('turbine', (cx, 0, 0.96), axis=(0, 0, 1), props={'kind': 'spin', 'rpm': 1300})
        p.add(place(turbine(0.17, 0.0, blades=12, depth=0.02, twist=0.5), (cx, 0, 0.965)), 'titanium', spin)
        p.add(place(ring(0.19, 0.02, 0.025, 0, bevel=0.004), (cx, 0, 0.97)), 'steel_dark')
        for k in range(6):
            t = TAU * k / 6
            p.add(strut(Vector((cx, 0, 0.98)) + polar(0.02, t, 0), Vector((cx, 0, 0.98)) + polar(0.19, t, 0), 0.005, segs=6, sleeve=False), 'steel_dark')
        # 트러스 아웃리거 (하부 프레임 피팅 → 포드)
        root_x = sx * 0.92
        for (ya, za, zb) in ((0.12, Z_THRUST + 0.04, 0.9), (-0.12, Z_THRUST + 0.04, 0.9), (0.12, Z_THRUST - 0.04, 0.72), (-0.12, Z_THRUST - 0.04, 0.72)):
            p.add(strut((root_x, ya, za), (cx - sx * 0.27, ya * 0.6, zb), 0.014, segs=8), 'titanium')
        p.add(strut((root_x, 0.12, Z_THRUST - 0.04), (cx - sx * 0.27, -0.07, 0.9), 0.01, segs=6), 'steel_dark')
        p.add(strut((root_x, -0.12, Z_THRUST - 0.04), (cx - sx * 0.27, 0.07, 0.9), 0.01, segs=6), 'steel_dark')
        kit.empty(f'{p.key}__flame', (cx, 0, 0.6), parent=p.root, coll=coll, props={'flame': 1, 'radius': 0.22, 'length': 0.6, 'style': 'ion'}, size=0.08)
        parts[key] = p

    # ── 11 하부 외장: 각면 스커트 + 내열 각면 밴드 + 다리 힙 마운트
    p = new_part('skin_lower', (0, 0, 0.75), coll)
    notch = D(8)
    for (ta, tb) in ((notch, math.pi - notch), (math.pi + notch, TAU - notch)):
        p.add(facet_patch(lambda z: a_body(z), 0.62, Z_BODY0 - 0.004, ta, tb, 0.02, segs_z=3), 'hull_dark')
        p.add(facet_patch(lambda z: a_body(z) + 0.004, 0.5, 0.6, ta, tb, 0.024), 'ceramic')
    for c in (0, math.pi):
        p.add(facet_patch(lambda z: a_body(z), 1.0 - 0.02, Z_BODY0 - 0.004, c - notch - 0.01, c + notch + 0.01, 0.02, segs_z=1), 'hull_dark')
    for k in range(4):
        fc = D(45) * (2 * k + 1)
        pt, nrm = on_facet(fc, a_body(0.8), 0.0, 0.8)
        mount = box((0.05, 0.2, 0.16), (0, 0, 0), bevel=0.012)
        rotz(mount, fc)
        bmesh.ops.translate(mount, vec=pt + nrm * 0.03, verts=mount.verts)
        p.add(mount, 'titanium')
    parts['skin_lower'] = p

    # ── 12/13/14 동체 외장: 평면 각면 패널 + 점검 해치 인셋 + 볼트 (후면은 다크 패널)
    gap = D(0.5)
    sectors = {'skin_left': (D(-90), D(22.5) - D(0.3)), 'skin_rear': (D(22.5) + D(0.3), D(157.5) - D(0.3)), 'skin_right': (D(157.5) + D(0.3), D(270))}
    rows = [Z_BODY0, 1.5, 2.08, Z_BODY1]
    for key, (ta, tb) in sectors.items():
        mid = (ta + tb) / 2
        p = new_part(key, polar(1.0, mid, 1.8), coll)
        for ri, (za, zb) in enumerate(zip(rows[:-1], rows[1:])):
            mat = 'hull_dark' if (key == 'skin_rear' or ri == 0) else 'hull'
            p.add(facet_patch(a_body, za + 0.004, zb - 0.004, ta + gap, tb - gap, 0.02, segs_z=2), mat)
        # 이음새 뒤 받침 띠 (패널 사이 2.8cm 틈으로 내부가 보이던 문제, QA OQ-09)
        p.add(facet_patch(lambda z: a_body(z) - 0.019, rows[0] + 0.01, rows[-1] - 0.01, ta - D(1.4), ta + D(1.4), 0.012, segs_z=2, bevel=0.002), 'gunmetal')
        # 투톤 경계 골드 벨트 (MLI 포일 느낌)
        p.add(facet_patch(lambda z: a_body(z) + 0.012, rows[1] - 0.022, rows[1] + 0.022, ta + gap, tb - gap, 0.014, segs_z=1), 'accent')
        # 점검 해치 (면 중앙 인셋 패널 + 손잡이)
        hb = kit._tmp()
        k0 = math.ceil((ta - D(22.5)) / D(45))
        fcs = [D(45) * k for k in range(k0 - 1, k0 + 4) if ta + D(10) < D(45) * k < tb - D(10)]
        for fc in fcs:
            if key != 'skin_rear' and abs(((fc + math.pi) % TAU) - math.pi - D(-90)) < D(5):
                continue
            for (zc, hh) in ((1.78, 0.36), (2.36, 0.3)):
                pt, nrm = on_facet(fc, 1.0, 0.0, zc)
                h = box((0.008, 0.28, hh), (0, 0, 0), bevel=0.003)
                rotz(h, fc)
                bmesh.ops.translate(h, vec=pt + nrm * 0.004, verts=h.verts)
                bm_merge(hb, h)
                for (u, w) in ((-0.12, hh / 2 - 0.03), (0.12, hh / 2 - 0.03), (-0.12, -hh / 2 + 0.03), (0.12, -hh / 2 + 0.03)):
                    bp, nn = on_facet(fc, 1.008, u, zc + w)
                    p.add(place(hex_bolt(0.007, 0.005), bp, nn), 'chrome')
        p.add(hb, 'titanium')
        if key in ('skin_left', 'skin_right'):
            sx = 1 if key == 'skin_left' else -1
            fc = 0.0 if sx > 0 else math.pi
            pt, nrm = on_facet(fc, 1.0, 0.0, 1.55)
            hm = box((0.04, 0.5, 0.06), (0, 0, 0), bevel=0.01)
            rotz(hm, fc)
            bmesh.ops.translate(hm, vec=pt + nrm * 0.02, verts=hm.verts)
            p.add(hm, 'titanium')
        parts[key] = p

    p = new_part('cockpit_floor', (0, 0, Z_DECK + 0.03), coll)
    cockpit_floor(p, 0.79, Z_DECK + 0.03)
    parts['cockpit_floor'] = p
    for key, sx in (('seat_1', 1), ('seat_2', -1)):
        p = new_part(key, (sx * 0.29, 0.06, Z_DECK + 0.07), coll)
        seat(p, sx * 0.29, 0.06, Z_DECK + 0.07)
        parts[key] = p
    p = new_part('dashboard', (0, -0.6, Z_DECK + 0.08), coll)
    dashboard(p, 0.78, Z_DECK + 0.09, D(-150), D(-30), screens=4, depth=0.2, height=0.22, rmax=lambda zz: 0.85)
    parts['dashboard'] = p

    # ── 19 조종석 유리: 3면 각진 바이저 + 티타늄 프레임 + 턱 패널
    p = new_part('canopy', polar(0.9, D(-90), 3.3), coll)
    p.add(facet_patch(lambda z: 0.9, Z_VIS0 + 0.014, Z_VIS1 - 0.014, VIS_T0 + D(1.2), VIS_T1 - D(1.2), 0.012, bevel=0.002), 'glass')
    fr = kit._tmp()
    for zz in (Z_VIS0, Z_VIS1):
        bm_merge(fr, facet_patch(lambda z: 0.915, zz - 0.018, zz + 0.018, VIS_T0, VIS_T1, 0.045, bevel=0.006))
    for t in (VIS_T0, D(-112.5), D(-67.5), VIS_T1):
        w = D(1.6)
        bm_merge(fr, facet_patch(lambda z: 0.915, Z_VIS0, Z_VIS1, t - w, t + w, 0.045, bevel=0.005))
    p.add(fr, 'titanium')
    p.add(facet_patch(lambda z: 0.88, Z_DECK - 0.02, Z_VIS0 - 0.018, VIS_T0 + D(0.6), VIS_T1 - D(0.6), 0.02, bevel=0.005), 'hull')
    parts['canopy'] = p

    # ── 20 머리: 바이저 외 각면 스커트 + 피라미드형 루프 + 센서 터렛
    p = new_part('nose', (0, 0, 3.7), coll)
    t0s, t1s = VIS_T1 + D(1.8), VIS_T0 + TAU - D(1.8)
    p.add(facet_patch(lambda z: 0.88, Z_DECK - 0.02, Z_ROOF + 0.01, t0s, t1s, 0.02, segs_z=2), 'hull')
    roof = kit._tmp()
    zs = [Z_ROOF + (Z_TOP - Z_ROOF) * i / 4 for i in range(5)]
    prof = [(a_body(z) / math.cos(CORNER) + 0.012, z) for z in zs]
    rl = solid_lathe(prof, 0.02, segs=8)
    rotz(rl, CORNER)
    p.add(rl, 'hull')
    p.add(oct_ring(0.89, 0.02, 0.03, Z_ROOF + 0.01, bevel=0.004), 'accent')
    p.add(oct_ring(a_body(Z_TOP) + 0.0, 0.04, 0.03, Z_TOP, bevel=0.005), 'titanium')
    p.add(cylinder(0.24, 0.06, 8, (0, 0, Z_TOP + 0.03), bevel=0.01), 'gunmetal')
    tur = p.pivot('sensor', (0, 0, Z_TOP + 0.06), axis=(0, 0, 1), props={'kind': 'spin', 'rpm': 4})
    ball = kit._tmp()
    bmesh.ops.create_uvsphere(ball, u_segments=kit.Q.seg_s, v_segments=kit.Q.seg_s // 2, radius=0.14)
    p.add(place(ball, (0, 0, Z_TOP + 0.17)), 'gunmetal', tur)
    p.add(place(cylinder(0.06, 0.05, 24, (0, 0, 0), bevel=0.01), (0, -0.14, Z_TOP + 0.18), (0, -1, 0)), 'titanium', tur)
    p.add(place(cylinder(0.04, 0.01, 24, (0, 0, 0.026)), (0, -0.14, Z_TOP + 0.18), (0, -1, 0)), 'glass', tur)
    p.add(place(cylinder(0.026, 0.004, 24, (0, 0, 0.03)), (0, -0.14, Z_TOP + 0.18), (0, -1, 0)), 'glow_light', tur)
    parts['nose'] = p

    # ── 21/22 델타익: Y축 힌지 — 접힘(수직 세움) ↔ 전개(수평)
    for key, sx in (('wing_left', 1), ('wing_right', -1)):
        hinge = Vector((sx * 1.045, 0.0, 1.55))
        p = new_part(key, tuple(hinge), coll, {'fold_deg': -88 * sx})
        pv = p.pivot('hinge', hinge, axis=(0, 1, 0), props={'kind': 'wing', 'fold': -88 * sx})
        secs = [(-0.55, 0.6, 0.0, 0.0), (-0.25, 0.62, 0.3, 0.0), (0.08, 0.62, 0.6, 0.0), (0.38, 0.6, 0.82, 0.0), (0.48, 0.6, 0.88, 0.0)]
        wing = airfoil_wing(secs, 0.05)
        if sx < 0:
            bmesh.ops.scale(wing, vec=(-1, 1, 1), verts=wing.verts)
            bmesh.ops.reverse_faces(wing, faces=wing.faces)
        bmesh.ops.translate(wing, vec=hinge + Vector((sx * 0.01, 0, 0)), verts=wing.verts)
        wing_detail(p, wing, pv, (0, 0, 1), sx, line_mat='titanium')
        p.add(wing, 'hull', pv)
        le = tube_path([hinge + Vector((sx * (0.01 + x), yle - 0.004, 0)) for (yle, yte, x, z) in secs[:-1]], 0.01, segs=8, smooth_corners=0.08)
        p.add(le, 'accent', pv)
        p.add(place(box((0.06, 0.14, 0.03), (0, 0, 0), bevel=0.01), hinge + Vector((sx * 0.86, 0.54, 0))), 'accent', pv)
        p.add(place(cylinder(0.03, 1.1, kit.Q.seg_s, (0, 0, 0), bevel=0.01), hinge + Vector((0, 0.02, 0)), (0, 1, 0)), 'titanium', pv)
        # 표면 패널 라인 (얇은 돋움선)
        for frac in (0.35, 0.65):
            p.add(tube_path([hinge + Vector((sx * 0.05, -0.4 + frac * 0.6, 0.016)), hinge + Vector((sx * (0.55 + frac * 0.15), 0.1 + frac * 0.35, 0.012))], 0.004, segs=5), 'titanium', pv)
        parts[key] = p

    # ── 23 방향 조절 추진기 (상부 경사면 대각 4곳)
    p = new_part('rcs', (0, 0, 2.72), coll)
    for k in range(4):
        fc = D(45) * (2 * k + 1)
        rcs_pod(p, fc, a_body(2.72) + 0.002, 2.72, 0.95, 'hull_dark')
    parts['rcs'] = p

    # ── 24 착륙장치: 곤충형 4다리 (엉덩이 pivot → 무릎 pivot 중첩)
    p = new_part('landing_gear', (0, 0, 0.5), coll, {'fold_deg': -120})
    for k in range(4):
        fc = D(45) * (2 * k + 1)
        hip, nrm = on_facet(fc, a_body(0.8) + 0.1, 0.0, 0.8)
        tang = Vector((-math.sin(fc), math.cos(fc), 0))
        knee = hip + nrm * 0.38 + Vector((0, 0, 0.26))
        foot = hip + nrm * 0.62 + Vector((0, 0, -0.74))
        ap = (nrm + Vector((0, 0, -0.2))).normalized()
        pv = p.pivot(f'leg_{k}', hip, axis=list(tang), props={'kind': 'gear', 'fold': -60, 'approach': list(ap), 'dist': 0.5})
        pk = p.pivot(f'knee_{k}', knee, axis=list(tang), props={'kind': 'knee', 'fold': 120}, parent=f'leg_{k}')
        p.add(strut(hip, knee, 0.038, segs=kit.Q.seg_s), 'hull_dark', pv)
        p.add(place(cylinder(0.05, 0.09, kit.Q.seg_s, (0, 0, 0), bevel=0.008), hip, tang), 'titanium', pv)
        p.add(place(cylinder(0.012, 0.14, 12, (0, 0, 0)), hip, tang), 'chrome', pv)
        p.add(place(cylinder(0.046, 0.085, kit.Q.seg_s, (0, 0, 0), bevel=0.008), knee, tang), 'accent', pk)
        mid = knee + (foot - knee) * 0.5
        p.add(strut(knee, mid, 0.034, segs=kit.Q.seg_s), 'titanium', pk)
        p.add(strut(mid - (foot - knee) * 0.05, foot + Vector((0, 0, 0.05)), 0.022, segs=kit.Q.seg_s), 'chrome', pk)
        p.add(strut(hip + (knee - hip) * 0.5 - Vector((0, 0, 0.03)), knee + (foot - knee) * 0.3, 0.01, segs=6, sleeve=False), 'copper', pk)
        pad = lathe([(0.0, 0.0), (0.13, 0.0), (0.14, 0.02), (0.06, 0.05), (0.0, 0.055)], 8)
        rotz(pad, fc + D(22.5))
        p.add(place(pad, foot - Vector((0, 0, 0.05))), 'gunmetal', pk)
    parts['landing_gear'] = p

    # ── 25 고이득 접시 안테나: 후방 루프 2축 짐벌
    base = Vector((0, a_body(3.85) + 0.02, 3.82))
    p = new_part('antenna', tuple(base), coll)
    p.add(place(box((0.12, 0.08, 0.1), (0, 0, 0), bevel=0.015), base), 'titanium')
    pm = p.pivot('mast', base + Vector((0, 0.03, 0.0)), axis=(1, 0, 0), props={'kind': 'mast', 'fold': -75})
    top = base + Vector((0, 0.24, 0.42))
    p.add(strut(base + Vector((0, 0.03, 0.0)), top, 0.02, segs=12), 'titanium', pm)
    pd = p.pivot('dish', top, axis=[0, 0, 1], props={'kind': 'spin', 'rpm': 3})
    dish = solid_lathe([(0.0, 0.0), (0.1, 0.008), (0.22, 0.035), (0.33, 0.075)], 0.01, segs=kit.Q.seg_s * 2)
    p.add(place(dish, top + Vector((0, 0.03, 0.02)), (0, 0.7, 0.7)), 'ivory', pd)
    p.add(place(ring(0.33, 0.016, 0.016, 0.075, bevel=0.004), top + Vector((0, 0.03, 0.02)), (0, 0.7, 0.7)), 'accent', pd)
    for k in range(3):
        t = TAU * k / 3
        o = top + Vector((0, 0.03, 0.02))
        q = orient = None
        tip = o + Vector((0, 0.7, 0.7)).normalized() * 0.24
        rim = o + Matrix.Rotation(0, 3, 'X') @ Vector((0.3 * math.cos(t), 0.3 * math.sin(t) * 0.7, 0.3 * math.sin(t) * -0.7 + 0.05))
        p.add(strut(rim, tip, 0.005, segs=6, sleeve=False), 'chrome', pd)
    p.add(place(cylinder(0.025, 0.05, 12, (0, 0, 0), bevel=0.005), top + Vector((0, 0.03, 0.02)) + Vector((0, 0.7, 0.7)).normalized() * 0.25, (0, 0.7, 0.7)), 'accent', pd)
    kit.empty('P25_antenna__signal', top + Vector((0, 0.2, 0.2)), parent=p.root, coll=coll, props={'signal': 1}, size=0.05)
    parts['antenna'] = p

    # ── 26 외부 조명: 모듈 경계 라이트 바 + 항법등 + 투광등
    p = new_part('lights', (0, 0, 2.6), coll)
    for k in range(8):
        fc = D(45) * k
        if abs(((fc - D(-90) + math.pi) % TAU) - math.pi) < D(5) or abs(((fc - D(90) + math.pi) % TAU) - math.pi) < D(5):
            continue
        pt, nrm = on_facet(fc, a_body(2.6) + 0.012, 0.0, 2.6)
        bar = box((0.02, 0.5, 0.03), (0, 0, 0), bevel=0.006)
        rotz(bar, fc)
        bmesh.ops.translate(bar, vec=pt, verts=bar.verts)
        p.add(bar, 'titanium')
        gl = box((0.006, 0.46, 0.012), (0, 0, 0))
        rotz(gl, fc)
        bmesh.ops.translate(gl, vec=pt + nrm * 0.012, verts=gl.verts)
        p.add(gl, 'glow_light')
    nav_light(p, on_facet(0.0, 1.0, 0.0, 1.75)[0] + Vector((0.006, 0, 0)), (1, 0, 0.1), 'nav_red')
    nav_light(p, on_facet(math.pi, 1.0, 0.0, 1.75)[0] + Vector((-0.006, 0, 0)), (-1, 0, 0.1), 'nav_green')
    for u in (-0.25, 0.25):
        hp, nrm = on_facet(D(-90), 1.03, u, 1.12)
        h = lathe([(0.0, -0.03), (0.04, -0.03), (0.05, 0.03), (0.045, 0.04)], 8)
        p.add(place(h, hp, (0, -0.4, 1)), 'titanium')
        p.add(place(cylinder(0.04, 0.004, 8, (0, 0, 0.04)), hp, (0, -0.4, 1)), 'glow_light')
        kit.empty(f'P26_lights__spot_{int(u * 100)}', hp, parent=p.root, coll=coll, props={'spot': [0.0, -0.4, 1.0]}, size=0.04)
    parts['lights'] = p

    # ── 27 태양광: 후면 3단 대형 어레이 (팔 → 2단 → 3단 pivot 중첩)
    hy = 1.0 + 0.02
    zc = 1.85
    p = new_part('solar', (0, hy, zc), coll)
    p.add(box((0.3, 0.1, 0.4), (0, hy + 0.05, zc), bevel=0.02), 'hull_dark')
    p.add(box((0.32, 0.02, 0.05), (0, hy + 0.1, zc + 0.12), bevel=0.006), 'accent')
    for sx in (1, -1):
        s = 'l' if sx > 0 else 'r'
        h1 = Vector((sx * 0.15, hy + 0.09, zc))
        p.pivot(f'arm_{s}', h1, axis=(0, 0, 1), props={'kind': 'solar', 'fold': 90 * sx})
        p.add(place(cylinder(0.018, 0.46, 12, (0, 0, 0), bevel=0.004), h1), 'titanium', f'arm_{s}')
        prev = f'arm_{s}'
        for i in range(3):
            x0 = sx * (0.18 + i * 0.5)
            yy = hy + 0.09 + i * 0.016
            if i > 0:
                hname = f'panel{i}_{s}'
                p.pivot(hname, (sx * (0.16 + i * 0.5), yy, zc), axis=(0, 0, 1), props={'kind': 'solar2' if i == 1 else 'solar3', 'fold': (180 if i % 2 else -180) * sx}, parent=prev)
                prev = hname
            p.add(box((0.47, 0.012, 0.44), (x0 + sx * 0.235, yy, zc), bevel=0.004), 'solar', prev)
            p.add(box((0.48, 0.016, 0.45), (x0 + sx * 0.235, yy - 0.002, zc), bevel=0.004), 'titanium', prev)
    parts['solar'] = p

    # ── 28 엠블럼: 정면 각면 위 8각 명판 (평면) + 액센트 테두리
    p = new_part('emblem', polar(1.0, D(-90), 1.86), coll)
    zc = 1.86
    for (rr, dep, mat) in ((0.27, 0.022, 'accent'), (0.24, 0.032, 'emblem')):
        o8 = [(rr * math.cos(CORNER + D(45) * k), rr * math.sin(CORNER + D(45) * k)) for k in range(8)]
        pl = extrude_profile(o8, dep, bevel=0.006)
        bmesh.ops.translate(pl, vec=(0, -1.0 - dep / 2 - 0.001, zc), verts=pl.verts)
        p.add(pl, mat)
    for k in range(8):
        t = CORNER + D(45) * k
        p.add(place(hex_bolt(0.008, 0.006), (0.255 * math.cos(t), -1.024, zc + 0.255 * math.sin(t)), (0, -1, 0)), 'chrome')
    decal_anchor(p, 'logo', (0, -1.036, zc + 0.08), (0, -1, 0), 0.18, 0.18, 'logo')
    decal_anchor(p, 'name', (0, -1.036, zc - 0.08), (0, -1, 0), 0.34, 0.08, 'name')
    decal_anchor(p, 'initials', (0, -1.036, zc - 0.16), (0, -1, 0), 0.16, 0.05, 'initials')
    parts['emblem'] = p
    return parts


def anchors():
    return {'height': Z_TOP + 0.32, 'radius': 1.08, 'cockpit': [0, 0.1, 3.3], 'visor': [0, -0.95, 3.3]}
