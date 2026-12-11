"""
디자인 B · 「온기 레트로」 — 레트로 퓨처리즘, 아이보리 에나멜 + 샴페인 골드 + 크롬.
- 실루엣: 물방울(티어드롭) 동체 + 투명 유리 돔 조종석 + 크레스트가 달린 칼라 카울
- 엔진: 아르데코 링이 감긴 중앙 벨 + 목 부분 노출 터빈 링, 어뢰형 보조 엔진(크롬 노즈콘)
- 날개: 위로 접히는 대형 후퇴 핀(Y축 힌지), 후방 고정 등지느러미
- 외장: 원형 현창(골드 림), 세로 자오선 이음새, 원형 메달리온 엠블럼
"""
import math, bmesh
from mathutils import Vector, Matrix
import kit
from kit import (wrap_cyl, subdivide_long_edges, box, cylinder, lathe, solid_lathe, shell_patch, tube_path, strut,
                 hex_bolt, rivet, ring, torus, place, bm_merge, bevel_sharp, extrude_profile, airfoil_wing, TAU)
from ship_common import (wing_detail, new_part, polar, D, bell, turbine, bolt_ring, bolt_ring_up, rivet_rows, seat, dashboard,
                         cockpit_floor, rcs_pod, nav_light, light_strip, decal_anchor)

NAME = 'B'
TITLE = '온기 레트로'

Z_THRUST = 0.9
Z_BODY0, Z_BODY1 = 1.22, 2.9
Z_DECK = 2.93
DOME_R = 0.74
DOME_Z = Z_DECK + 0.07      # 돔 적도 높이
DOME_H = 1.0               # 돔 세로 반축
LONG_N = 8
AUX_T = {'engine_left': math.radians(45), 'engine_right': math.radians(135)}   # 후방 대각 보조 엔진
GEAR_T = (math.radians(-45), math.radians(-135), math.radians(90))            # 3점 착륙장치


def rotz(bm, t):
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=bm.verts)
    return bm

# 동체 반경 윤곽 (z, r) — 부드러운 보간
PROFILE = [(0.42, 0.66), (0.62, 0.8), (0.9, 0.93), (1.25, 1.0), (1.6, 1.03), (2.0, 1.0), (2.4, 0.93), (2.75, 0.85), (2.98, 0.8), (3.0, 0.8)]


def r_body(z):
    pts = PROFILE
    if z <= pts[0][0]:
        return pts[0][1]
    for (z0, r0), (z1, r1) in zip(pts[:-1], pts[1:]):
        if z <= z1:
            u = (z - z0) / (z1 - z0)
            # 이웃 기울기를 쓰는 에르미트 보간 (매끈한 곡선)
            i = pts.index((z0, r0))
            m0 = (pts[min(i + 1, len(pts) - 1)][1] - pts[max(i - 1, 0)][1]) / (pts[min(i + 1, len(pts) - 1)][0] - pts[max(i - 1, 0)][0])
            j = i + 1
            m1 = (pts[min(j + 1, len(pts) - 1)][1] - pts[max(j - 1, 0)][1]) / (pts[min(j + 1, len(pts) - 1)][0] - pts[max(j - 1, 0)][0])
            h = z1 - z0
            u2, u3 = u * u, u * u * u
            return (2 * u3 - 3 * u2 + 1) * r0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * r1 + (u3 - u2) * h * m1
    return pts[-1][1]


def r_in(z, off):
    return r_body(z) - off


def build(coll):
    parts = {}

    # ── 3 하부 프레임: 추력 링 + 8각 스포크 + 추력 허브
    p = new_part('frame_lower', (0, 0, Z_THRUST), coll)
    rr = r_body(Z_THRUST) - 0.07
    p.add(ring(rr - 0.02, 0.06, 0.08, Z_THRUST, bevel=0.008), 'gold')
    p.add(cylinder(0.19, 0.09, kit.Q.seg_s * 2, (0, 0, Z_THRUST), bevel=0.012), 'chrome')
    b = kit._tmp()
    bolt_ring_up(b, 0.15, Z_THRUST + 0.045, 10)
    for k in range(LONG_N):
        t = TAU * (k + 0.5) / LONG_N
        sp = box((rr - 0.19, 0.03, 0.06), ((rr + 0.19) / 2, 0, 0), bevel=0.008)
        bmesh.ops.rotate(sp, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=sp.verts)
        bmesh.ops.translate(sp, vec=(0, 0, Z_THRUST), verts=sp.verts)
        p.add(sp, 'steel_dark')
        bm_merge(b, place(hex_bolt(0.009, 0.007), polar(rr - 0.02, t, Z_THRUST + 0.04), (0, 0, 1)))
    for t in AUX_T.values():
        p.add(rotz(box((0.06, 0.12, 0.08), (rr + 0.01, 0, Z_THRUST - 0.02), bevel=0.012), t), 'chrome')
    p.add(b, 'chrome')
    parts['frame_lower'] = p

    # ── 4 중앙 골격: 동체 곡선을 따르는 8개 곡선 리브 + 링 2개
    p = new_part('frame_core', (0, 0, 1.9), coll)
    z0, z1 = Z_THRUST + 0.045, 2.88
    for k in range(LONG_N):
        t = TAU * (k + 0.5) / LONG_N
        zs = [z0 + (z1 - z0) * i / 14 for i in range(15)]
        rib = tube_path([polar(r_in(z, 0.075), t, z) for z in zs], 0.022, segs=8)
        p.add(rib, 'steel_dark')
        for zz in (1.35, 2.15):
            bb = kit._tmp()
            bm_merge(bb, place(hex_bolt(0.008, 0.006), polar(r_in(zz, 0.05), t, zz + 0.03), polar(1, t, 0)))
            p.add(bb, 'gold')
    for zz in (1.35, 2.15, z1):
        p.add(ring(r_in(zz, 0.075), 0.04, 0.04, zz, bevel=0.006), 'chrome' if zz == 2.15 else 'steel_dark')
    # 탱크 가이드 레일 4개 (탱크는 위에서 레일 사이로 내려와 앉는다) + 링 연결 스포크
    for k in range(4):
        t = D(22.5) + TAU * k / 4
        p.add(box((0.03, 0.05, 1.1), (0, 0, 0), bevel=0.006) if False else rotz(box((0.03, 0.05, 1.1), (0.715, 0, 1.95), bevel=0.006), t), 'titanium')
        for zz in (1.45, 2.15):
            p.add(strut(polar(0.73, t, zz), polar(r_in(zz, 0.075) - 0.02, t, zz), 0.012, segs=8), 'steel_dark')
    parts['frame_core'] = p

    # ── 5 상부 골격: 데크 링 + 돔 받침 링 + 방사형 거셋
    p = new_part('frame_upper', (0, 0, Z_DECK), coll)
    dr = r_body(Z_DECK) - 0.06
    p.add(ring(dr, 0.05, 0.05, Z_DECK, bevel=0.008), 'steel_dark')
    p.add(ring(DOME_R + 0.02, 0.05, 0.03, Z_DECK + 0.04, bevel=0.006), 'gold')
    for k in range(16):
        t = TAU * (k + 0.5) / 16
        lg = box((0.07, 0.04, 0.02), (0, 0, 0), bevel=0.005)
        bmesh.ops.rotate(lg, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=lg.verts)
        bmesh.ops.translate(lg, vec=polar(dr - 0.06, t, Z_DECK + 0.015), verts=lg.verts)
        p.add(lg, 'chrome')
    bb = kit._tmp()
    bolt_ring_up(bb, DOME_R + 0.02, Z_DECK + 0.055, 20, 0.8)
    p.add(bb, 'chrome')
    parts['frame_upper'] = p

    # ── 6 연료 탱크: 구형 탱크 + 적도 링 + 골드 밴드 + 압력계
    p = new_part('fuel_tank', (0, 0, 1.95), coll)
    tr = 0.5
    prof = [(tr * math.sin(math.pi * i / 24), 1.95 - tr * math.cos(math.pi * i / 24)) for i in range(25)]
    p.add(lathe(prof), 'chrome')
    p.add(ring(tr + 0.006, 0.02, 0.04, 1.95, bevel=0.006), 'gold')
    for tilt in (D(35), D(-35)):
        band = torus(tr + 0.008, 0.008, kit.Q.seg, 6)
        bmesh.ops.rotate(band, cent=(0, 0, 0), matrix=Matrix.Rotation(tilt, 3, 'X'), verts=band.verts)
        bmesh.ops.translate(band, vec=(0, 0, 1.95), verts=band.verts)
        p.add(band, 'gold')
    for k in range(4):
        t = TAU * k / 4 + D(22.5)
        st = strut(polar(tr - 0.02, t, 1.95), polar(0.685, t, 1.95), 0.018, segs=10)
        p.add(st, 'steel_dark')
    p.add(cylinder(0.06, 0.1, kit.Q.seg_s, (0, 0, 1.42), bevel=0.01), 'chrome')
    p.add(cylinder(0.09, 0.02, kit.Q.seg_s, (0, 0, 1.36), bevel=0.005), 'gold')
    gp = polar(tr + 0.02, D(-90), 2.15)
    p.add(place(cylinder(0.055, 0.03, 24, (0, 0, 0), bevel=0.01), gp, (0, -1, 0.3)), 'gold')
    p.add(place(cylinder(0.045, 0.004, 24, (0, 0, 0.016)), gp, (0, -1, 0.3)), 'ivory')
    p.pivot('gauge_needle', gp + Vector((0, -0.021, 0.006)), axis=[0, -1, 0.3], props={'kind': 'gauge'})
    nd = box((0.004, 0.034, 0.003), (0, 0.013, 0))
    place(nd, gp + Vector((0, -0.022, 0.007)), (0, -1, 0.3))
    p.add(nd, 'nav_red', 'gauge_needle')
    parts['fuel_tank'] = p

    # ── 7 연료 공급관: 구리 이중 배관(나선 벤딩) + 매니폴드 + 관찰창
    p = new_part('fuel_lines', (0, 0.3, 1.15), coll)
    p.add(cylinder(0.09, 0.07, kit.Q.seg_s, (0, 0, 1.0), bevel=0.012), 'gold')
    p.add(cylinder(0.07, 0.015, kit.Q.seg_s, (0, 0, 1.343), bevel=0.004), 'steel_dark')
    for k, sx in enumerate((-1, 1)):
        pts = []
        for i in range(25):
            u = i / 24
            a = D(90) + sx * (u * math.pi * 1.1)
            rr2 = 0.08 + 0.18 * math.sin(math.pi * u)
            pts.append(polar(rr2, a, 1.335 - u * 0.3))
        p.add(tube_path(pts, 0.017, segs=kit.Q.seg_s), 'copper')
        mid = pts[12]
        p.add(place(cylinder(0.019, 0.07, kit.Q.seg_s, (0, 0, 0)), mid, pts[13] - pts[11]), 'glow_flow')
        for q in (6, 18):
            p.add(place(cylinder(0.024, 0.016, kit.Q.seg_s, (0, 0, 0), bevel=0.004), pts[q], pts[q + 1] - pts[q - 1]), 'gold')
    parts['fuel_lines'] = p

    # ── 8 중앙 엔진: 아르데코 링 벨 + 노출 터빈 링 + 발광 코어
    p = new_part('engine_main', (0, 0, 0.55), coll)
    e = bell(0.36, 0.13, 0.4, 0.19, 0.14, thk=0.014, z_exit=0.26, ribs=0, flare=0.5)
    p.add(e['shell'], 'chrome')
    p.add(e['glow'], 'glow_engine')
    for i, zz in enumerate((0.3, 0.38, 0.46, 0.54)):
        u = (zz - 0.26) / 0.4
        rr2 = 0.13 + (0.36 - 0.13) * (1 - u) ** 0.5 * (1 - 0.15 * u * (1 - u))
        p.add(place(torus(rr2 + 0.01, 0.009, kit.Q.seg, 8), (0, 0, zz)), 'gold')
    # 터빈 링 하우징 (목 위) — 창 사이로 블레이드가 보인다
    p.add(place(ring(0.2, 0.03, 0.025, 0, bevel=0.006), (0, 0, 0.8)), 'gold')
    p.add(place(ring(0.2, 0.03, 0.025, 0, bevel=0.006), (0, 0, 0.71)), 'gold')
    for k in range(6):
        t = TAU * k / 6
        p.add(strut(polar(0.2, t, 0.71), polar(0.2, t, 0.8), 0.012, segs=8, sleeve=False), 'chrome')
    spin = p.pivot('turbine', (0, 0, 0.755), axis=(0, 0, 1), props={'kind': 'spin', 'rpm': 900})
    p.add(turbine(0.19, 0.755, blades=18, hub_r=0.14, depth=0.05, twist=0.7), 'chrome', spin)
    p.add(cylinder(0.15, 0.05, kit.Q.seg_s, (0, 0, 0.83), bevel=0.01), 'steel_dark')
    kit.empty('P08_engine_main__flame', (0, 0, 0.24), parent=p.root, coll=coll, props={'flame': 1, 'radius': 0.32, 'length': 1.5}, size=0.1)
    parts['engine_main'] = p

    # ── 9/10 보조 엔진: 어뢰형 포드 + 크롬 노즈콘 + 꼬리 핀 3장 + 골드 밴드 + 스윕 파일런 (후방 대각)
    for key, t in AUX_T.items():
        cx = 1.22
        p = new_part(key, tuple(polar(cx, t, 0.7)), coll, {'approach': list(polar(1, t, 0)), 'dist': 0.9})
        def add(bm, mat, pv=None):
            p.add(rotz(bm, t), mat, pv)
        pod = [(0.09, 0.2), (0.13, 0.26), (0.16, 0.36), (0.17, 0.6), (0.165, 0.9), (0.15, 1.02)]
        bp = solid_lathe(pod, 0.01, bevel=0.003)
        bmesh.ops.translate(bp, vec=(cx, 0, 0), verts=bp.verts)
        add(bp, 'ivory')
        cone = lathe([(0.15, 1.02), (0.13, 1.1), (0.09, 1.18), (0.045, 1.23), (0.0, 1.25)])
        bmesh.ops.translate(cone, vec=(cx, 0, 0), verts=cone.verts)
        add(cone, 'chrome')
        for zz, rp in ((0.36, 0.168), (0.62, 0.174), (1.02, 0.152)):
            add(place(torus(rp, 0.008, kit.Q.seg_s * 2, 8), (cx, 0, zz)), 'gold')
        for k in range(3):
            tf = TAU * k / 3
            fin = extrude_profile([(0, 0), (0.12, -0.05), (0.13, 0.1), (0, 0.28)], 0.012, bevel=0.003)
            rotz(fin, tf)
            bmesh.ops.translate(fin, vec=polar(0.14, tf, 0.22) + Vector((cx, 0, 0)), verts=fin.verts)
            add(fin, 'ivory')
        eb = bell(0.1, 0.05, 0.12, 0.08, 0.06, thk=0.008, z_exit=0.08, ribs=0)
        for kk in ('shell', 'glow'):
            bmesh.ops.translate(eb[kk], vec=(cx, 0, 0), verts=eb[kk].verts)
        add(eb['shell'], 'chrome'); add(eb['glow'], 'glow_engine')
        # 흡입 스피너(회전) — 포드 상부 크롬 링 사이로 보이는 팬
        spin = p.pivot('turbine', tuple(polar(cx, t, 0.5)), axis=(0, 0, 1), props={'kind': 'spin', 'rpm': 1200})
        vent = ring(0.171, 0.012, 0.06, 0.5, bevel=0.003)
        bmesh.ops.translate(vent, vec=(cx, 0, 0), verts=vent.verts)
        add(vent, 'gunmetal')
        root = Vector((r_body(Z_THRUST) - 0.03, 0, Z_THRUST - 0.02))
        tipp = Vector((cx - 0.15, 0, 0.62))
        pyl = extrude_profile([(0, -0.06), (0, 0.06), (tipp.x - root.x, tipp.z - root.z + 0.12), (tipp.x - root.x, tipp.z - root.z - 0.1)], 0.07, bevel=0.012)
        bmesh.ops.translate(pyl, vec=root, verts=pyl.verts)
        add(pyl, 'gold')
        kit.empty(f'{p.key}__flame', tuple(polar(cx, t, 0.06)), parent=p.root, coll=coll, props={'flame': 1, 'radius': 0.09, 'length': 0.7}, size=0.08)
        parts[key] = p

    # ── 11 하부 외장: 둥근 바닥 쉘 + 골드 내열 링 + 착륙장치 러그
    p = new_part('skin_lower', (0, 0, 0.8), coll)
    notch = D(5)
    a45, a135 = AUX_T['engine_left'], AUX_T['engine_right']
    for (ta, tb) in ((a45 + notch, a135 - notch), (a135 + notch, a45 + TAU - notch)):
        p.add(shell_patch(r_body, 0.46, Z_BODY0, ta, tb, 0.02, bevel=0.005), 'accent')
        p.add(shell_patch(lambda z: r_body(z) + 0.008, 1.0, 1.04, ta, tb, 0.012, bevel=0.003), 'chrome')
    for c in (a45, a135):
        p.add(shell_patch(r_body, Z_THRUST + 0.07, Z_BODY0, c - notch - 0.01, c + notch + 0.01, 0.02, bevel=0.004), 'accent')
    p.add(shell_patch(lambda z: r_body(z) + 0.006, 0.42, 0.5, 0, TAU, 0.03, bevel=0.006), 'gold')
    for t in GEAR_T:
        for s in (-1, 1):
            lug = box((0.07, 0.025, 0.09), (0, 0, 0), bevel=0.008)
            bmesh.ops.rotate(lug, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=lug.verts)
            bmesh.ops.translate(lug, vec=polar(r_body(0.78) + 0.03, t, 0.83) + polar(0.05 * s, t + math.pi / 2, 0), verts=lug.verts)
            p.add(lug, 'gold')
    parts['skin_lower'] = p

    # ── 12/13/14 동체 외장: 자오선 이음새 패널 + 원형 현창(좌우) / 등지느러미(후면)
    gap = D(0.7)
    # 이음새: 세 패널이 맞닿도록(이전 4° 틈 → 앞 중앙에 6.6cm 세로 틈이 열려 내부가 보였다, QA OQ-09)
    sectors = {'skin_left': (D(-90), D(30)), 'skin_rear': (D(30), D(150)), 'skin_right': (D(150), D(270))}
    for key, (ta, tb) in sectors.items():
        mid = (ta + tb) / 2
        p = new_part(key, polar(r_body(2.0), mid, 2.05), coll)
        nseg = 3
        for i in range(nseg):
            a0 = ta + (tb - ta) * i / nseg
            a1 = ta + (tb - ta) * (i + 1) / nseg
            p.add(shell_patch(r_body, Z_BODY0 + 0.004, Z_BODY1 - 0.004, a0 + gap, a1 - gap, 0.02, segs_z=24, bevel=0.005), 'hull')
            # 이음새 뒤 받침 띠 — 패널 사이 홈은 남기고 안쪽 공동은 막는다 (역광에서 '검은 틈'으로 보이던 문제, E-23)
            p.add(shell_patch(lambda z: r_body(z) - 0.019, Z_BODY0 + 0.01, Z_BODY1 - 0.01, a0 - D(1.6), a0 + D(1.6), 0.012, segs_z=12, bevel=0.002), 'hull_dark')
        # 골드 몰딩 라인 (레트로 차체 크롬 라인)
        p.add(shell_patch(lambda z: r_body(z) + 0.01, 1.66, 1.69, ta + gap, tb - gap, 0.014, bevel=0.004), 'gold')
        rv = kit._tmp()
        rivet_rows(rv, r_body, Z_BODY0, Z_BODY1, ta + gap, tb - gap, rows_z=(Z_BODY0 + 0.02, Z_BODY1 - 0.02), pitch=0.09)
        p.add(rv, 'gold')
        if key != 'skin_rear':
            # 원형 현창 2개 — 골드 림 + 유리 + 볼트
            for (tt, zz) in (((ta + tb) / 2 + D(20), 2.25), ((ta + tb) / 2 - D(20), 2.25)):
                if key == 'skin_left' and tt < D(-60):
                    continue
                if key == 'skin_right' and tt > D(240):
                    continue
                n = polar(1, tt, 0)
                c = polar(r_body(zz), tt, zz)
                rim = torus(0.085, 0.018, kit.Q.seg_s * 2, 10)
                place(rim, c + n * 0.006, n)
                p.add(rim, 'gold')
                gl = lathe([(0.0, 0.012), (0.04, 0.01), (0.075, 0.0)], kit.Q.seg_s * 2)
                place(gl, c, n)
                p.add(gl, 'glass')
                pb_ = kit._tmp()
                for k in range(8):
                    a = TAU * k / 8
                    bt = hex_bolt(0.006, 0.005)
                    bmesh.ops.translate(bt, vec=(math.cos(a) * 0.106, math.sin(a) * 0.106, 0.0), verts=bt.verts)
                    place(bt, c + n * 0.004, n)
                    bm_merge(pb_, bt)
                p.add(pb_, 'chrome')
        else:
            # 등지느러미 (고정) — 후방 중앙
            fin = airfoil_wing([(2.55 - 2.0, 1.3 - 2.0, 0.0, 0.0), (2.3 - 2.0, 1.45 - 2.0, 0.32, 0.0), (1.95 - 2.0, 1.6 - 2.0, 0.5, 0.0)], 0.09)
            bmesh.ops.rotate(fin, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=fin.verts)
            bmesh.ops.rotate(fin, cent=(0, 0, 0), matrix=Matrix.Rotation(D(90), 3, 'Z'), verts=fin.verts)
            bmesh.ops.translate(fin, vec=(0, r_body(1.9) - 0.03, 2.0), verts=fin.verts)
            p.add(fin, 'ivory')
            le = tube_path([(0, r_body(2.5) + 0.0, 2.55), (0, r_body(1.9) + 0.32, 2.3), (0, r_body(1.9) + 0.47, 1.98)], 0.011, segs=10, smooth_corners=0.1)
            p.add(le, 'gold')
        parts[key] = p

    # ── 15 조종석 바닥 (돔 안)
    p = new_part('cockpit_floor', (0, 0, Z_DECK + 0.03), coll)
    cockpit_floor(p, DOME_R - 0.04, Z_DECK + 0.03)
    parts['cockpit_floor'] = p

    for key, sx in (('seat_1', 1), ('seat_2', -1)):
        p = new_part(key, (sx * 0.27, 0.08, Z_DECK + 0.07), coll)
        seat(p, sx * 0.27, 0.08, Z_DECK + 0.07)
        parts[key] = p

    p = new_part('dashboard', (0, -0.5, Z_DECK + 0.08), coll)
    dome_r = lambda zz: DOME_R * math.sqrt(max(0.0, 1 - (max(0.0, zz - DOME_Z) / DOME_H) ** 2)) - 0.025
    dashboard(p, DOME_R - 0.06, Z_DECK + 0.09, D(-145), D(-35), screens=3, depth=0.18, height=0.2, rmax=dome_r)
    parts['dashboard'] = p

    # ── 19 조종석 유리 돔 + 골드 베이스 링 + 꼭대기 피니얼
    p = new_part('canopy', (0, 0, DOME_Z + 0.3), coll, {'approach': [0, 0, 1], 'dist': 1.2})
    prof = [(DOME_R, Z_DECK + 0.07)] + [(DOME_R * math.cos(math.pi / 2 * i / 20), DOME_Z + 0.01 + DOME_H * math.sin(math.pi / 2 * i / 20)) for i in range(21)]
    p.add(solid_lathe(prof[:-1] + [(0.04, prof[-1][1])], 0.01), 'glass')
    p.add(ring(DOME_R + 0.008, 0.03, 0.05, Z_DECK + 0.09, bevel=0.008), 'gold')
    bb = kit._tmp()
    bolt_ring(bb, DOME_R + 0.023, Z_DECK + 0.09, 28)
    p.add(bb, 'chrome')
    top = DOME_Z + 0.01 + DOME_H
    p.add(lathe([(0.0, top - 0.01), (0.06, top - 0.005), (0.05, top + 0.03), (0.02, top + 0.06), (0.012, top + 0.22), (0.0, top + 0.24)]), 'chrome')
    p.add(place(torus(0.03, 0.01, 16, 8), (0, 0, top + 0.08)), 'gold')
    parts['canopy'] = p

    # ── 20 머리: 칼라 카울(아이보리) + 골드 크레스트 3개 (1950년대 후드 장식)
    p = new_part('nose', (0, 0, Z_DECK + 0.25), coll)
    cr = DOME_R + 0.05
    cowl = solid_lathe([(r_body(Z_DECK) + 0.0, Z_DECK - 0.02), (r_body(Z_DECK) + 0.01, Z_DECK + 0.08), (cr + 0.06, Z_DECK + 0.2), (cr + 0.02, Z_DECK + 0.26)], 0.02, bevel=0.005)
    p.add(cowl, 'hull')
    p.add(place(torus(cr + 0.025, 0.012, kit.Q.seg, 10), (0, 0, Z_DECK + 0.262)), 'gold')
    for k, t in enumerate((D(90), D(30), D(150))):
        h = 0.78 if k == 0 else 0.46
        crest = extrude_profile([(0, 0), (0.24, 0), (0.1, h * 0.5), (0.02, h), (-0.03, h * 0.62)], 0.026, bevel=0.01)
        bmesh.ops.rotate(crest, cent=(0, 0, 0), matrix=Matrix.Rotation(t - math.pi / 2, 3, 'Z'), verts=crest.verts)
        bmesh.ops.translate(crest, vec=polar(cr + 0.05, t, Z_DECK + 0.2), verts=crest.verts)
        p.add(crest, 'gold')
    parts['nose'] = p

    # ── 21/22 날개: 아래로 늘어진 대형 후퇴 핀(코드 = 세로), 뿌리 힌지(Y축) — 접힘(위로 세움) ↔ 전개
    for key, sx in (('wing_left', 1), ('wing_right', -1)):
        hz = 1.5
        hinge = Vector((sx * (r_body(hz) + 0.02), 0.0, hz))
        p = new_part(key, tuple(hinge), coll, {'fold_deg': -62 * sx})
        pv = p.pivot('hinge', hinge, axis=(0, 1, 0), props={'kind': 'wing', 'fold': -62 * sx})
        # (위 앞전 z, 아래 뒷전 z, 스팬 x) — 힌지 기준
        secs = [(0.58, -0.62, 0.0), (0.3, -0.78, 0.24), (-0.05, -0.92, 0.46), (-0.42, -1.02, 0.64), (-0.66, -1.05, 0.72)]
        wing = airfoil_wing([(a, b, x, 0.0) for (a, b, x) in secs], 0.08)
        bmesh.ops.rotate(wing, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=wing.verts)
        if sx < 0:
            bmesh.ops.scale(wing, vec=(-1, 1, 1), verts=wing.verts)
            bmesh.ops.reverse_faces(wing, faces=wing.faces)
        bmesh.ops.translate(wing, vec=hinge + Vector((sx * 0.02, 0, 0)), verts=wing.verts)
        wing_detail(p, wing, pv, (0, 1, 0), sx, line_mat='hull_dark')
        p.add(wing, 'ivory', pv)
        le = tube_path([hinge + Vector((sx * (0.02 + x), 0, a - 0.004)) for (a, b, x) in secs], 0.012, segs=10, smooth_corners=0.12)
        p.add(le, 'gold', pv)
        tip = hinge + Vector((sx * 0.75, 0, -0.86))
        p.add(place(lathe([(0.0, -0.2), (0.04, -0.15), (0.05, 0.05), (0.035, 0.18), (0.0, 0.24)], 16), tip, None, scale=(1, 0.8, 1)), 'accent', pv)
        p.add(place(cylinder(0.035, 1.1, kit.Q.seg_s, (0, 0, 0), bevel=0.012), hinge + Vector((sx * 0.01, 0, -0.03))), 'gold', pv)
        # 힌지 너클 브래킷 3개 (선체 쪽 고정) + 볼트 — 날개가 무엇에 매달려 있는지 보이게
        for zo in (-0.42, 0.0, 0.4):
            bc = hinge + Vector((-sx * 0.018, 0, zo - 0.03))
            p.add(box((0.07, 0.11, 0.09), bc, bevel=0.012), 'gunmetal')
            for yo in (-0.035, 0.035):
                bt = hex_bolt(0.007, 0.006)
                place(bt, bc + Vector((-sx * 0.036, yo, 0)), (-sx, 0, 0))
                p.add(bt, 'chrome')
        # 유압 액추에이터: 선체 쪽 실린더 + 날개 쪽 로드
        a0 = hinge + Vector((-sx * 0.05, 0.0, -0.75))
        a1 = hinge + Vector((sx * 0.22, 0.0, -0.5))
        p.add(strut(a0, a0.lerp(a1, 0.55), 0.016), 'gunmetal')
        p.add(strut(a0.lerp(a1, 0.5), a1, 0.009), 'chrome', pv)
        parts[key] = p

    # ── 23 방향 조절 추진기 (대각 4곳, 골드 트림 블리스터)
    p = new_part('rcs', (0, 0, 2.6), coll)
    for k in range(4):
        rcs_pod(p, D(45) + TAU * k / 4, r_body(2.6) + 0.005, 2.6, 0.9, 'ivory')
    parts['rcs'] = p

    # ── 24 착륙 장치: 대각 4다리, 볼 조인트 풋
    p = new_part('landing_gear', (0, 0, 0.45), coll, {'fold_deg': -140})
    for k, t in enumerate(GEAR_T):
        hinge = polar(r_body(0.78) + 0.04, t, 0.78)
        tang = polar(1, t + math.pi / 2, 0)
        foot = polar(1.3, t, 0.06)
        ap = (polar(1, t, 0) + Vector((0, 0, -0.25))).normalized()
        pv = p.pivot(f'leg_{k}', hinge, axis=list(tang), props={'kind': 'gear', 'fold': -140, 'approach': list(ap), 'dist': 0.5})
        mid = hinge + (foot - hinge) * 0.55
        p.add(strut(hinge + (foot - hinge) * 0.1, mid, 0.042, segs=kit.Q.seg_s), 'ivory', pv)
        p.add(strut(mid - (foot - hinge) * 0.05, foot + Vector((0, 0, 0.05)), 0.03, segs=kit.Q.seg_s), 'chrome', pv)
        # 토크 링크(가위형) + 유압 라인 + 보조 버팀대 — 가는 막대 한 줄이던 다리에 실제 기계 구조 (QA E-22)
        dirv = (foot - hinge).normalized()
        side = tang.normalized()
        l0 = mid - dirv * 0.16 + side * 0.05
        l2 = mid + dirv * 0.16 + side * 0.05
        l1 = mid + side * 0.11
        p.add(strut(l0, l1, 0.011, segs=8, sleeve=False), 'gunmetal', pv)
        p.add(strut(l1, l2, 0.011, segs=8, sleeve=False), 'gunmetal', pv)
        p.add(place(cylinder(0.014, 0.03, 10, (0, 0, 0)), l1, tang), 'chrome', pv)
        hl = [hinge + dirv * 0.12 - side * 0.05, mid - dirv * 0.05 - side * 0.055, mid + dirv * 0.2 - side * 0.04, foot + Vector((0, 0, 0.12)) - side * 0.035]
        p.add(tube_path(hl, 0.006, segs=6, smooth_corners=0.04), 'rubber', pv)
        b0 = hinge + Vector((0, 0, -0.16)) - polar(1, t, 0) * 0.05
        p.add(strut(b0, mid - dirv * 0.02, 0.018, segs=10), 'gunmetal', pv)
        p.add(place(torus(0.044, 0.008, 16, 6), mid, foot - hinge), 'gold', pv)
        p.add(place(cylinder(0.032, 0.07, 16, (0, 0, 0), bevel=0.006), hinge, tang), 'gold', pv)
        p.add(place(cylinder(0.012, 0.13, 12, (0, 0, 0)), hinge, tang), 'chrome', pv)
        ball = kit._tmp()
        bmesh.ops.create_uvsphere(ball, u_segments=kit.Q.seg_s, v_segments=kit.Q.seg_s // 2, radius=0.06)
        p.add(place(ball, foot + Vector((0, 0, 0.0))), 'chrome', pv)
        pad = lathe([(0.0, 0.0), (0.12, 0.0), (0.13, 0.02), (0.07, 0.045), (0.0, 0.05)], kit.Q.seg_s)
        p.add(place(pad, foot - Vector((0, 0, 0.06))), 'gold', pv)
    parts['landing_gear'] = p

    # ── 25 안테나: 후방 크레스트 뒤 마스트 + 회전하는 '아톰' 이중 링
    base = Vector((0, cr + 0.06, Z_DECK + 0.22))
    p = new_part('antenna', tuple(base), coll)
    p.add(place(cylinder(0.05, 0.03, 20, (0, 0, 0), bevel=0.006), base), 'gold')
    pm = p.pivot('mast', base, axis=(1, 0, 0), props={'kind': 'mast', 'fold': -60})
    top = base + Vector((0, 0.18, 0.55))
    p.add(strut(base, top, 0.012, segs=10), 'chrome', pm)
    pd = p.pivot('dish', top, axis=[0, 0, 1], props={'kind': 'spin', 'rpm': 10})
    for tilt in (D(60), D(-60)):
        r1 = torus(0.11, 0.008, kit.Q.seg_s * 2, 8)
        bmesh.ops.rotate(r1, cent=(0, 0, 0), matrix=Matrix.Rotation(tilt, 3, 'X'), verts=r1.verts)
        bmesh.ops.translate(r1, vec=top, verts=r1.verts)
        p.add(r1, 'gold', pd)
    orb = kit._tmp()
    bmesh.ops.create_uvsphere(orb, u_segments=16, v_segments=8, radius=0.035)
    p.add(place(orb, top), 'glow_light', pd)
    kit.empty('P25_antenna__signal', top, parent=p.root, coll=coll, props={'signal': 1}, size=0.05)
    parts['antenna'] = p

    # ── 26 외부 조명: 칼라 아래 마커 전구 링 + 항법등 + 투광등
    p = new_part('lights', (0, 0, 3.1), coll, {'approach': [0, 0, 1], 'dist': 0.5})
    crest_t = (D(90), D(30), D(150))
    for k in range(16):
        t = TAU * k / 16
        if min(abs(((t - c + math.pi) % TAU) - math.pi) for c in crest_t) < D(13):
            continue
        zz = Z_DECK + 0.19
        c = polar(DOME_R + 0.05 + 0.07, t, zz)
        n = polar(1, t, 0.5).normalized()
        p.add(place(cylinder(0.024, 0.014, 16, (0, 0, 0.007), bevel=0.004), c, n), 'gold')
        bulb = kit._tmp()
        bmesh.ops.create_uvsphere(bulb, u_segments=12, v_segments=6, radius=0.016)
        p.add(place(bulb, c + n * 0.018), 'glow_light')
    nav_light(p, polar(r_body(1.8) + 0.008, D(12), 1.8), (1, 0.2, 0), 'nav_red')
    nav_light(p, polar(r_body(1.8) + 0.008, D(168), 1.8), (-1, 0.2, 0), 'nav_green')
    for t in (D(-75), D(-105)):
        hp = polar(r_body(1.15) + 0.03, t, 1.15)
        h = lathe([(0.0, -0.03), (0.04, -0.03), (0.05, 0.03), (0.045, 0.04)], 16)
        p.add(place(h, hp, (math.cos(t) * 0.4, math.sin(t) * 0.4, 1)), 'gold')
        p.add(place(cylinder(0.04, 0.004, 16, (0, 0, 0.04)), hp, (math.cos(t) * 0.4, math.sin(t) * 0.4, 1)), 'glow_light')
        kit.empty(f'P26_lights__spot_{int(math.degrees(t))}', hp, parent=p.root, coll=coll, props={'spot': [0.0, -0.4, 1.0]}, size=0.04)
    parts['lights'] = p

    # ── 27 태양광: 육각 패널 2단 날개 (등지느러미 양옆)
    hy = r_body(2.1) + 0.02
    p = new_part('solar', (0, hy, 2.15), coll)
    for sx in (1, -1):
        p.add(box((0.08, 0.12, 0.26), (sx * 0.12, hy + 0.04, 2.15), bevel=0.02), 'ivory')
        h1 = Vector((sx * 0.16, hy + 0.08, 2.15))
        pv1 = p.pivot(f'arm_{"l" if sx > 0 else "r"}', h1, axis=(0, 0, 1), props={'kind': 'solar', 'fold': 90 * sx})
        p.add(place(cylinder(0.016, 0.24, 12, (0, 0, 0), bevel=0.004), h1), 'gold', pv1)
        def hexpanel(cx, cy, pv):
            hx = []
            for k in range(6):
                a = TAU * k / 6
                hx.append((cx + 0.2 * math.cos(a), 0.2 * math.sin(a) * 0.86))
            pan = extrude_profile(hx, 0.012, bevel=0.003)
            bmesh.ops.translate(pan, vec=(0, cy, 2.15), verts=pan.verts)
            p.add(pan, 'solar', pv)
            fr = torus(0.2, 0.008, 6, 6)
            bmesh.ops.rotate(fr, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=fr.verts)
            bmesh.ops.scale(fr, vec=(1, 1, 0.86), verts=fr.verts)
            bmesh.ops.translate(fr, vec=(cx, cy, 2.15), verts=fr.verts)
            p.add(fr, 'gold', pv)
        hexpanel(sx * 0.4, hy + 0.08, pv1)
        # 지지 암: 힌지 봉 → 패널 중심까지 이어지는 실제 연결 (QA E-05: 접힌 패널이 선체에서 떠 보임)
        for dz in (-0.07, 0.07):
            arm = box((0.26, 0.022, 0.022), (sx * 0.29, hy + 0.08 - 0.012, 2.15 + dz), bevel=0.006)
            p.add(arm, 'chrome', pv1)
        p.add(place(cylinder(0.03, 0.05, 16, (0, 0, 0), bevel=0.006), Vector((sx * 0.4, hy + 0.06, 2.15)), (0, 1, 0)), 'gold', pv1)
        # 고정 받침: 선체 쪽 힌지 블록을 몸체에 붙이는 브래킷 2개
        for dz in (-0.1, 0.1):
            p.add(box((0.1, 0.06, 0.03), (sx * 0.13, hy + 0.03, 2.15 + dz), bevel=0.008), 'gunmetal')
        h2 = Vector((sx * 0.6, hy + 0.1, 2.15))
        pv2 = p.pivot(f'panel_{"l" if sx > 0 else "r"}', h2, axis=(0, 0, 1), props={'kind': 'solar2', 'fold': 180 * sx})
        hexpanel(sx * 0.8, hy + 0.1, pv2)
        # 두 패널 사이 힌지 너클
        p.add(place(cylinder(0.014, 0.2, 12, (0, 0, 0), bevel=0.003), h2), 'gold', pv1)
        for dz in (-0.06, 0.06):
            p.add(box((0.12, 0.018, 0.02), (sx * 0.66, hy + 0.1 - 0.012, 2.15 + dz), bevel=0.005), 'chrome', pv2)
    parts['solar'] = p

    # ── 28 엠블럼: 정면 원형 메달리온 (골드 톱니 테두리 + 각인 면)
    p = new_part('emblem', polar(r_body(1.75), D(-90), 1.75), coll)
    rz = 1.75
    R0 = r_body(rz)
    med = lathe([(0.23, 0.0), (0.22, 0.016), (0.2, 0.026), (0.0, 0.03)], kit.Q.seg, cap_bottom=True)
    for v in med.verts:
        x, y, z = v.co
        v.co = Vector((x, z + 0.002, y))
    subdivide_long_edges(med, 0.04)
    wrap_cyl(med, R0, D(-90), rz)
    p.add(med, 'emblem')
    teeth = kit._tmp()
    nt = 36 if kit.Q.detail else 24
    for k in range(nt):
        a = TAU * k / nt
        tb_ = box((0.03, 0.02, 0.018), (0.235 * math.cos(a), 0.012, 0.235 * math.sin(a)), bevel=0.004)
        bmesh.ops.rotate(tb_, cent=(0.235 * math.cos(a), 0.012, 0.235 * math.sin(a)), matrix=Matrix.Rotation(-a, 3, 'Y'), verts=tb_.verts)
        bm_merge(teeth, tb_)
    wrap_cyl(teeth, R0, D(-90), rz)
    p.add(teeth, 'gold')
    rimg = torus(0.205, 0.009, kit.Q.seg, 8)
    for v in rimg.verts:
        x, y, z = v.co
        v.co = Vector((x, z + 0.03, y))
    wrap_cyl(rimg, R0, D(-90), rz)
    p.add(rimg, 'gold')
    decal_anchor(p, 'logo', polar(R0 + 0.034, D(-90), rz + 0.07), (0, -1, 0), 0.16, 0.16, 'logo')
    decal_anchor(p, 'name', polar(R0 + 0.034, D(-90), rz - 0.08), (0, -1, 0), 0.3, 0.07, 'name')
    decal_anchor(p, 'initials', polar(R0 + 0.034, D(-90), rz - 0.15), (0, -1, 0), 0.14, 0.05, 'initials')
    parts['emblem'] = p
    return parts


def anchors():
    return {'height': DOME_Z + DOME_H + 0.26, 'radius': 1.03, 'cockpit': [0, 0.1, Z_DECK + 0.4], 'visor': [0, -0.9, Z_DECK + 0.35]}
