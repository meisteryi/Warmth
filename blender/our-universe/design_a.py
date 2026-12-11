"""
디자인 A · 「온기 스테인리스」 — 스타십에서 영감을 받은 브러시드 스테인리스 동체.
- 실루엣: 둥근 원통 동체 + 뭉툭한 오자이브 머리, 랩어라운드 바이저(두 좌석이 보이는 큰 창)
- 엔진: 재생냉각 리브가 있는 중앙 벨 + 측면 나셀형 보조 엔진(상단 흡입구 터빈 노출)
- 날개: 동체 측면 힌지로 접히는 후방 플랩, 머리 쪽 고정 카나드
- 외장: 가로 용접 링(스택) 이음새 + 리벳, 로즈골드 포인트

치수 단위: m (프라모델처럼 보이는 상대 비율). 원점 = 작업대 상판 중심.
"""
import math, bmesh
from mathutils import Vector, Matrix
import kit
from kit import (wrap_cyl, subdivide_long_edges, box, cylinder, lathe, solid_lathe, shell_patch, tube_path, strut, hex_bolt, rivet, ring, torus,
                 place, bm_merge, bevel_sharp, extrude_profile, airfoil_wing, TAU)
from ship_common import (wing_detail, new_part, polar, D, bell, turbine, bolt_ring, bolt_ring_up, rivet_rows, seat, dashboard,
                         cockpit_floor, rcs_pod, nav_light, light_strip, decal_anchor)

NAME = 'A'
TITLE = '온기 스테인리스'

R = 0.95
Z_THRUST = 0.95
Z_BODY0, Z_BODY1 = 1.26, 2.96
Z_DECK = 2.995
Z_VISOR0, Z_VISOR1 = 3.1, 3.72
Z_HEAD = 3.75
Z_TIP = 5.02
VIS_T0, VIS_T1 = D(-172), D(-8)
LONG_R = 0.86


def r_skirt(z):
    return R + max(0.0, 0.8 - z) * 0.3


def r_head(z):
    u = min(max((z - Z_HEAD) / (Z_TIP - Z_HEAD), 0.0), 1.0)
    return R * (1 - u ** 1.75) ** 0.7


def r_visor(z):
    u = (z - Z_VISOR0) / (Z_VISOR1 - Z_VISOR0)
    return R + 0.008 + 0.045 * math.sin(math.pi * min(max(u, 0), 1))


def build(coll):
    parts = {}

    # ── 3 하부 프레임: 추력 링 + X 빔 + 추력 허브 + 보조엔진 파일런 피팅
    p = new_part('frame_lower', (0, 0, Z_THRUST), coll)
    p.add(ring(0.88, 0.07, 0.09, Z_THRUST, bevel=0.008), 'steel_dark')
    p.add(ring(0.88, 0.075, 0.012, Z_THRUST + 0.045, bevel=0.003), 'titanium')
    p.add(cylinder(0.2, 0.1, kit.Q.seg_s * 2, (0, 0, Z_THRUST), bevel=0.012), 'titanium')
    p.add(cylinder(0.12, 0.03, kit.Q.seg_s, (0, 0, Z_THRUST + 0.06), bevel=0.006), 'chrome')
    bolt_ring_up(b := kit._tmp(), 0.165, Z_THRUST + 0.05, 12)
    for k in range(6):
        t = D(30) + TAU * k / 6
        beam = box((0.66, 0.035, 0.08), (0.53, 0, 0), bevel=0.006)
        flange = box((0.66, 0.07, 0.012), (0.53, 0, 0.034), bevel=0.003)
        bm_merge(beam, flange)
        bm_merge(beam, box((0.66, 0.07, 0.012), (0.53, 0, -0.034), bevel=0.003))
        bmesh.ops.rotate(beam, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=beam.verts)
        bmesh.ops.translate(beam, vec=(0, 0, Z_THRUST), verts=beam.verts)
        p.add(beam, 'steel_dark')
        # 거셋 + 볼트
        g = extrude_profile([(0, 0), (0.12, 0), (0, 0.1)], 0.012, bevel=0.002)
        place(g, polar(0.82, t, Z_THRUST + 0.04), None)
        bmesh.ops.rotate(g, cent=polar(0.82, t, Z_THRUST + 0.04), matrix=Matrix.Rotation(t + math.pi, 3, 'Z'), verts=g.verts)
        p.add(g, 'steel_dark')
        for dd in (0.25, 0.5, 0.75):
            bm_merge(b, place(hex_bolt(0.009, 0.007), polar(0.2 + dd * 0.6, t, Z_THRUST + 0.041) + Vector((0, 0, 0)), (0, 0, 1)))
    bolt_ring(b, 0.92, Z_THRUST, 36)
    p.add(b, 'chrome')
    for sx in (1, -1):  # 파일런 루트 피팅 (±X)
        p.add(box((0.1, 0.16, 0.1), (sx * 0.86, 0, Z_THRUST - 0.03), bevel=0.015), 'titanium')
        for dy in (-0.05, 0.05):
            for dz in (-0.05, 0.05):
                p.add(place(hex_bolt(0.01, 0.008), (sx * 0.912, dy, Z_THRUST + dz), (sx, 0, 0)), 'chrome')
    parts['frame_lower'] = p

    # ── 4 중앙 골격: 6 롱거론 + 링 프레임 2개 + X 브레이싱 + 볼트
    p = new_part('frame_core', (0, 0, (Z_THRUST + Z_BODY1) / 2), coll)
    z0, z1 = Z_THRUST + 0.052, 2.94
    rings_z = (1.28, 2.1, z1)
    for k in range(6):
        t = TAU * k / 6
        lb = box((0.05, 0.05, z1 - z0), (0, 0, 0), bevel=0.008)
        bmesh.ops.rotate(lb, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=lb.verts)
        bmesh.ops.translate(lb, vec=polar(LONG_R, t, (z0 + z1) / 2), verts=lb.verts)
        p.add(lb, 'steel_dark')
        bb = kit._tmp()
        for zz in (z0 + 0.04,) + rings_z:
            for dz in (-0.018, 0.018):
                bm_merge(bb, place(hex_bolt(0.008, 0.006), polar(LONG_R + 0.025, t, zz + dz - (0.03 if zz == z1 else 0)), polar(1, t, 0)))
        p.add(bb, 'chrome')
    for zz in rings_z:
        p.add(ring(LONG_R, 0.05, 0.05, zz, bevel=0.006), 'titanium' if zz == 2.1 else 'steel_dark')
    # X 브레이싱 — 후방(60°~120°) 베이는 연료 라이저 통로로 비워둔다
    for k in range(6):
        if k == 1:
            continue
        ta, tb = TAU * k / 6, TAU * (k + 1) / 6
        for (za, zb) in ((1.32, 2.06), (2.14, 2.9)):
            p.add(strut(polar(LONG_R - 0.01, ta, za), polar(LONG_R - 0.01, tb, zb), 0.011, segs=8), 'titanium')
            p.add(strut(polar(LONG_R - 0.01, tb, za), polar(LONG_R - 0.01, ta, zb), 0.011, segs=8), 'titanium')
    parts['frame_core'] = p

    # ── 5 상부 골격: 데크 링 + 바닥 받침 + 조종석 기둥 4개 + 크라운 링 (레이저 정렬·용접)
    p = new_part('frame_upper', (0, 0, Z_DECK + 0.3), coll)
    p.add(ring(0.885, 0.05, 0.06, Z_DECK, bevel=0.007), 'steel_dark')
    for k in range(12):  # 바닥 받침 레지
        t = TAU * (k + 0.5) / 12
        lg = box((0.06, 0.05, 0.02), (0, 0, 0), bevel=0.005)
        bmesh.ops.rotate(lg, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=lg.verts)
        bmesh.ops.translate(lg, vec=polar(0.84, t, Z_DECK + 0.02), verts=lg.verts)
        p.add(lg, 'titanium')
    pillar_t = (VIS_T0, VIS_T1, D(60), D(120))
    for t in pillar_t:
        pl = box((0.05, 0.06, 0.7), (0, 0, 0), bevel=0.01)
        bmesh.ops.rotate(pl, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=pl.verts)
        bmesh.ops.translate(pl, vec=polar(0.885, t, Z_DECK + 0.38), verts=pl.verts)
        p.add(pl, 'titanium')
        # 용접 비드
        if kit.Q.detail:
            for zz in (Z_DECK + 0.032, 3.70):
                w = torus(0.04, 0.006, 12, 6)
                place(w, polar(0.885, t, zz))
                p.add(w, 'steel_dark')
    p.add(ring(0.895, 0.05, 0.04, 3.72, bevel=0.006), 'steel_dark')
    bolt_ring_up(b := kit._tmp(), 0.895, 3.74, 16)
    p.add(b, 'chrome')
    parts['frame_upper'] = p

    # ── 6 연료 탱크: 타원 돔 + 용접 링 + 밴드 + 압력계 + 출구 밸브
    p = new_part('fuel_tank', (0, 0, 2.05), coll)
    tr = 0.56
    prof = [(0.0, 1.30)]
    for i in range(1, 9):
        a = math.pi / 2 * i / 8
        prof.append((tr * math.sin(a), 1.45 - 0.15 * math.cos(a)))
    prof += [(tr, 2.65)]
    for i in range(1, 9):
        a = math.pi / 2 * i / 8
        prof.append((tr * math.cos(a), 2.65 + 0.15 * math.sin(a)))
    p.add(lathe(prof), 'titanium')
    for zz in (1.45, 1.85, 2.25, 2.65):
        p.add(ring(tr + 0.004, 0.012, 0.018, zz, bevel=0.004), 'steel_dark')
    for zz in (1.65, 2.45):  # 밴드 + 롱거론 브래킷
        p.add(ring(tr + 0.012, 0.018, 0.05, zz, bevel=0.006), 'accent')
        for k in range(6):
            t = TAU * k / 6
            br = box((0.22, 0.04, 0.04), (0, 0, 0), bevel=0.008)
            bmesh.ops.rotate(br, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=br.verts)
            bmesh.ops.translate(br, vec=polar(tr + 0.12, t, zz), verts=br.verts)
            p.add(br, 'steel_dark')
    p.add(cylinder(0.07, 0.11, kit.Q.seg_s, (0, 0, 1.25), bevel=0.01), 'chrome')  # 출구 밸브
    p.add(cylinder(0.1, 0.025, kit.Q.seg_s, (0, 0, 1.205), bevel=0.006), 'steel_dark')
    bolt_ring_up(b := kit._tmp(), 0.085, 1.2, 8, 0.7, down=True)
    p.add(b, 'chrome')
    p.add(cylinder(0.04, 0.06, 16, (0, 0, 2.82), bevel=0.008), 'chrome')   # 상단 벤트
    gp = polar(tr + 0.03, D(-60), 2.05)                                    # 압력계
    p.add(place(cylinder(0.05, 0.03, 24, (0, 0, 0), bevel=0.008), gp, polar(1, D(-60), 0)), 'chrome')
    p.add(place(cylinder(0.04, 0.005, 24, (0, 0, 0.016)), gp, polar(1, D(-60), 0)), 'ivory')
    p.pivot('gauge_needle', gp + polar(0.022, D(-60), 0), axis=list(polar(1, D(-60), 0)), props={'kind': 'gauge'})
    nd = box((0.004, 0.032, 0.003), (0, 0.012, 0))
    place(nd, gp + polar(0.023, D(-60), 0), polar(1, D(-60), 0))
    p.add(nd, 'nav_red', 'gauge_needle')
    parts['fuel_tank'] = p

    # ── 7 연료 공급관: 매니폴드 + 다운커머 + 후방 외부 라이저(내부 빛 흐름) + 클램프
    p = new_part('fuel_lines', (0, 0.45, 1.6), coll)
    p.add(cylinder(0.1, 0.07, kit.Q.seg_s, (0, 0, 1.075), bevel=0.012), 'titanium')      # 매니폴드
    p.add(cylinder(0.085, 0.016, kit.Q.seg_s, (0, 0, 1.176), bevel=0.004), 'steel_dark')  # 탱크 플랜지 결합부
    p.add(tube_path([(0, 0, 1.11), (0, 0, 1.168)], 0.045), 'chrome')
    for sx in (-0.05, 0.05):
        path = [(sx, 0.06, 1.1), (sx, 0.5, 1.12), (sx, 0.912, 1.12), (sx, 0.912, 1.4), (sx, 0.912, 2.9)]
        p.add(tube_path(path, 0.02, smooth_corners=0.08), 'chrome')
        # 투명 관찰창 구간 (내부 빛 흐름)
        for (za, zb) in ((1.5, 1.9), (2.3, 2.7)):
            p.add(tube_path([(sx, 0.912, za), (sx, 0.912, zb)], 0.0215, segs=kit.Q.seg_s), 'glow_flow')
        for zz in (1.5, 1.9, 2.3, 2.7):
            p.add(place(cylinder(0.026, 0.02, kit.Q.seg_s, (0, 0, 0), bevel=0.004), (sx, 0.912, zz)), 'steel_dark')
    for zz in (1.28, 2.1):  # 링 프레임에 고정하는 클램프 브래킷
        p.add(box((0.2, 0.04, 0.03), (0, 0.912, zz + 0.04), bevel=0.006), 'titanium')
    p.add(box((0.18, 0.04, 0.05), (0, 0.907, 2.93), bevel=0.01), 'titanium')
    parts['fuel_lines'] = p

    # ── 8 중앙 엔진: 벨 + 재생냉각 리브 + 짐벌 + 터보펌프(회전 터빈) + 발광 코어
    p = new_part('engine_main', (0, 0, 0.62), coll)
    e = bell(0.38, 0.13, 0.42, 0.2, 0.14, thk=0.012, z_exit=0.3)
    p.add(e['shell'], 'chrome')
    p.add(e['ribs'], 'copper')
    p.add(e['glow'], 'glow_engine')
    p.add(cylinder(0.14, 0.04, kit.Q.seg_s, (0, 0, 0.88), bevel=0.01), 'gunmetal')  # 짐벌 블록
    p.add(place(torus(0.15, 0.012, kit.Q.seg_s, 8), (0, 0, 0.865)), 'chrome')
    # 짐벌 액추에이터 2개
    for t in (D(45), D(135)):
        a0 = polar(0.18, t, 0.88)
        a1 = polar(0.21, t, 0.64)
        p.add(strut(a0, a1, 0.018, segs=12), 'steel_dark')
        p.add(tube_path([a0 + (a1 - a0) * 0.45, a1], 0.012, segs=10), 'chrome')
    # 터보펌프 (후방 +Y)
    tp = Vector((0.0, 0.32, 0.74))
    p.add(place(lathe([(0.0, -0.09), (0.07, -0.08), (0.085, -0.04), (0.085, 0.05), (0.06, 0.09), (0.0, 0.1)]), tp), 'titanium')
    p.add(place(ring(0.088, 0.012, 0.02, 0.0, bevel=0.003), tp), 'chrome')
    spin = p.pivot('turbine', tp + Vector((0, 0, 0.11)), axis=(0, 0, 1), props={'kind': 'spin', 'rpm': 900})
    p.add(turbine(0.07, tp.z + 0.115, blades=16, depth=0.025), 'chrome', spin)
    p.add(place(ring(0.075, 0.01, 0.03, 0.0, bevel=0.003), tp + Vector((0, 0, 0.115))), 'gunmetal')
    p.add(tube_path([tp + Vector((0, -0.08, -0.03)), Vector((0, 0.1, 0.8)), Vector((0, 0.06, 0.86))], 0.025, smooth_corners=0.04), 'chrome')
    kit.empty('P08_engine_main__flame', (0, 0, 0.28), parent=p.root, coll=coll, props={'flame': 1, 'radius': 0.34, 'length': 1.6}, size=0.1)
    parts['engine_main'] = p

    # ── 9/10 보조 엔진: 나셀 + 상단 흡입구 터빈 + 노즐 + 파일런(공급관 내장)
    for key, sx in (('engine_left', 1), ('engine_right', -1)):
        cx = sx * 1.32
        p = new_part(key, (cx, 0, 0.75), coll)
        nac = [(0.13, 0.28), (0.17, 0.34), (0.2, 0.45), (0.21, 0.7), (0.205, 1.05), (0.19, 1.16), (0.205, 1.2), (0.19, 1.24), (0.155, 1.25)]
        b = solid_lathe(nac, 0.012, bevel=0.003)
        bmesh.ops.translate(b, vec=(cx, 0, 0), verts=b.verts)
        p.add(b, 'hull')
        p.add(place(ring(0.208, 0.01, 0.03, 0, bevel=0.003), (cx, 0, 0.62)), 'accent')
        p.add(place(torus(0.17, 0.018, kit.Q.seg_s * 2, 10), (cx, 0, 1.25)), 'chrome')  # 흡입구 립
        spin = p.pivot('turbine', (cx, 0, 1.2), axis=(0, 0, 1), props={'kind': 'spin', 'rpm': 1400})
        p.add(place(turbine(0.15, 0.0, blades=20, depth=0.03, twist=0.7), (cx, 0, 1.18)), 'titanium', spin)
        p.add(place(lathe([(0, 0.06), (0.035, 0.04), (0.05, 0.0), (0.05, -0.03)], 16), (cx, 0, 1.18)), 'chrome', spin)
        p.add(place(cylinder(0.16, 0.02, kit.Q.seg_s, (0, 0, 0), cap=True), (cx, 0, 1.1)), 'gunmetal')
        eb = bell(0.14, 0.06, 0.2, 0.09, 0.06, thk=0.008, z_exit=0.12, ribs=12)
        for k in ('shell', 'ribs', 'glow'):
            bmesh.ops.translate(eb[k], vec=(cx, 0, 0), verts=eb[k].verts)
        p.add(eb['shell'], 'chrome'); p.add(eb['ribs'], 'copper'); p.add(eb['glow'], 'glow_engine')
        # 파일런 (동체 쪽 피팅까지) — 에어포일 단면 판 + 공급관
        py = box((0.4, 0.12, 0.2), (sx * 1.113, 0, Z_THRUST), bevel=0.03)
        p.add(py, 'hull_dark')
        p.add(tube_path([(sx * 0.93, 0.0, Z_THRUST - 0.12), (sx * 1.0, 0, Z_THRUST - 0.13), (cx - sx * 0.2, 0, 0.8)], 0.018, smooth_corners=0.05), 'chrome')
        for dz in (-0.06, 0.06):
            p.add(place(hex_bolt(0.01, 0.008), (cx - sx * 0.205, 0.035, Z_THRUST + dz), (-sx, 0, 0)), 'chrome')
            p.add(place(hex_bolt(0.01, 0.008), (cx - sx * 0.205, -0.035, Z_THRUST + dz), (-sx, 0, 0)), 'chrome')
        rv = kit._tmp()
        rivet_rows(rv, lambda z: 0.205, 0.5, 1.0, 0, TAU, rows_z=(0.5, 0.95), pitch=0.05)
        bmesh.ops.translate(rv, vec=(cx, 0, 0), verts=rv.verts)
        p.add(rv, 'chrome')
        kit.empty(f'{p.key}__flame', (cx, 0, 0.1), parent=p.root, coll=coll, props={'flame': 1, 'radius': 0.12, 'length': 0.8}, size=0.08)
        parts[key] = p

    # ── 11 하부 외장(스커트): 내열 밴드 + 파일런 노치 + 착륙장치 힌지 보스
    p = new_part('skin_lower', (0, 0, 0.85), coll)
    notch = D(7)
    for (ta, tb) in ((notch, math.pi - notch), (math.pi + notch, TAU - notch)):
        p.add(shell_patch(r_skirt, 0.62, 1.25, ta, tb, 0.02, bevel=0.005), 'hull_dark')
        p.add(shell_patch(lambda z: r_skirt(z) + 0.004, 0.45, 0.6, ta, tb, 0.026, bevel=0.005), 'ceramic')
    # 노치 위쪽 브리지 (파일런 위)
    for c in (0, math.pi):
        p.add(shell_patch(r_skirt, 1.08, 1.25, c - notch - 0.01, c + notch + 0.01, 0.02, bevel=0.004), 'hull_dark')
    rv = kit._tmp()
    rivet_rows(rv, r_skirt, 0.62, 1.25, notch, math.pi - notch, rows_z=(0.64, 1.23))
    rivet_rows(rv, r_skirt, 0.62, 1.25, math.pi + notch, TAU - notch, rows_z=(0.64, 1.23))
    p.add(rv, 'chrome')
    for k in range(4):
        t = D(45) + TAU * k / 4
        for s in (-1, 1):
            lug = box((0.07, 0.025, 0.09), (0, 0, 0), bevel=0.008)
            bmesh.ops.rotate(lug, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=lug.verts)
            bmesh.ops.translate(lug, vec=polar(R + 0.04, t, 0.86) + polar(0.05 * s, t + math.pi / 2, 0), verts=lug.verts)
            p.add(lug, 'titanium')
    parts['skin_lower'] = p

    # ── 12/13/14 동체 외장: 가로 용접 링 패널 + 리벳 + 날개 힌지 레일 / 후면 레이스웨이
    rows = [Z_BODY0, 1.68, 2.065, 2.135, 2.53, Z_BODY1]
    rbody = lambda z: R
    gap = D(0.6)
    # 세 패널이 맞닿게 (이전 4° 틈 → 정면 중앙 세로 틈, QA OQ-09) + 이음새 뒤 받침 띠
    sectors = {'skin_left': (D(-90), D(30)), 'skin_rear': (D(30), D(150)), 'skin_right': (D(150), D(270))}
    for key, (ta, tb) in sectors.items():
        mid = (ta + tb) / 2
        p = new_part(key, polar(R, mid, (Z_BODY0 + Z_BODY1) / 2), coll)
        for za, zb in zip(rows[:-1], rows[1:]):
            if zb - za < 0.1:
                continue
            if key == 'skin_rear':
                # 내열 타일 면 (스타십처럼 한쪽 면만 블랙 세라믹) — 엇갈린 타일 격자
                p.add(shell_patch(rbody, za + 0.004, zb - 0.004, ta + gap, tb - gap, 0.014, bevel=0.004), 'hull_dark')
                nz = max(2, int(round((zb - za) / 0.105)))
                for iz in range(nz):
                    z0t = za + 0.004 + (zb - za - 0.008) * iz / nz
                    z1t = za + 0.004 + (zb - za - 0.008) * (iz + 1) / nz
                    cols = 16 if kit.Q.detail else 9
                    sh = (0.5 if iz % 2 else 0.0)
                    for it in range(cols):
                        a0 = ta + gap + (tb - ta - 2 * gap) * (it + sh) / (cols + 0.5)
                        a1 = ta + gap + (tb - ta - 2 * gap) * (it + sh + 1) / (cols + 0.5)
                        p.add(shell_patch(lambda z: R + 0.006, z0t + 0.003, z1t - 0.003, a0 + D(0.25), a1 - D(0.25), 0.008, 2, 2, bevel=0.002), 'ceramic')
            else:
                p.add(shell_patch(rbody, za + 0.004, zb - 0.004, ta + gap, tb - gap, 0.02, bevel=0.005), 'hull')
        p.add(shell_patch(lambda z: R - 0.019, Z_BODY0 + 0.01, Z_BODY1 - 0.01, ta - D(1.5), ta + D(1.5), 0.012, segs_z=8, bevel=0.002), 'gunmetal')
        # 중간 벨트(티타늄) + 체결 볼트
        em0, em1 = D(-90) - D(18), D(-90) + D(18)
        belt_ranges = [(ta + gap, tb - gap)]
        if key == 'skin_left':
            belt_ranges = [(em1, tb - gap)]
        elif key == 'skin_right':
            belt_ranges = [(ta + gap, em0 + TAU)]
        bb = kit._tmp()
        for (ba, bz) in belt_ranges:
            p.add(shell_patch(lambda z: R + 0.014, 2.065, 2.135, ba, bz, 0.016, bevel=0.005), 'accent')
            bolt_ring(bb, R + 0.014, 2.1, int((bz - ba) / TAU * 40), t0=ba, t1=bz)
        p.add(bb, 'chrome')
        rv = kit._tmp()
        rivet_rows(rv, rbody, Z_BODY0, Z_BODY1, ta + gap, tb - gap, rows_z=[z + 0.018 for z in rows[:-1]] + [z - 0.018 for z in rows[1:]],
                   cols_t=(ta + D(1.6), tb - D(1.6)), pitch=0.07)
        p.add(rv, 'chrome')
        if key in ('skin_left', 'skin_right'):
            c = 0.0 if key == 'skin_left' else math.pi
            sx = 1 if key == 'skin_left' else -1
            rc = math.atan2(0.1, sx * 0.985)
            p.add(shell_patch(lambda z: R + 0.018, 1.42, 2.58, rc - D(3.4), rc + D(3.4), 0.02, bevel=0.005), 'titanium')
        else:
            # 레이스웨이 커버 (내부 배관 보호판)
            p.add(shell_patch(lambda z: R + 0.05, Z_BODY0 + 0.06, Z_BODY1 - 0.04, D(84), D(96), 0.05, bevel=0.012), 'hull_dark')
            rv2 = kit._tmp()
            rivet_rows(rv2, lambda z: R + 0.05, Z_BODY0 + 0.06, Z_BODY1 - 0.04, D(84), D(96), cols_t=(D(85.2), D(94.8)), pitch=0.08)
            p.add(rv2, 'chrome')
        parts[key] = p

    # ── 15 조종석 바닥
    p = new_part('cockpit_floor', (0, 0, Z_DECK + 0.03), coll)
    cockpit_floor(p, 0.835, Z_DECK + 0.03)
    parts['cockpit_floor'] = p

    # ── 16/17 좌석 (나란히, 정면을 향함)
    for key, sx in (('seat_1', 1), ('seat_2', -1)):
        p = new_part(key, (sx * 0.3, 0.05, Z_DECK + 0.07), coll)
        seat(p, sx * 0.3, 0.06, Z_DECK + 0.07)
        parts[key] = p

    # ── 18 조종 계기판
    p = new_part('dashboard', (0, -0.62, Z_DECK + 0.07), coll)
    dashboard(p, 0.83, Z_DECK + 0.09, D(-148), D(-32), screens=3, depth=0.2, height=0.22, rmax=lambda zz: (r_visor(zz) if zz > Z_VISOR0 else R) - 0.04)
    parts['dashboard'] = p

    # ── 19 조종석 유리창: 랩어라운드 바이저 + 크롬 림 + 중앙 멀리언 + 턱 패널
    p = new_part('canopy', polar(R, D(-90), (Z_VISOR0 + Z_VISOR1) / 2), coll)
    p.add(shell_patch(r_visor, Z_VISOR0 + 0.012, Z_VISOR1 - 0.012, VIS_T0 + D(1.2), VIS_T1 - D(1.2), 0.012, bevel=0.003), 'glass')
    rim = kit._tmp()
    for zz in (Z_VISOR0, Z_VISOR1):
        bm_merge(rim, shell_patch(lambda z: r_visor(zz) + 0.012, zz - 0.016, zz + 0.016, VIS_T0, VIS_T1, 0.04, bevel=0.006))
    for t in (VIS_T0, VIS_T1, D(-90)):
        w = D(1.4) if t != D(-90) else D(0.6)
        bm_merge(rim, shell_patch(lambda z: r_visor(z) + 0.012, Z_VISOR0, Z_VISOR1, t - w, t + w, 0.04, bevel=0.005))
    p.add(rim, 'chrome')
    p.add(shell_patch(lambda z: R, Z_DECK - 0.025, Z_VISOR0 - 0.016, VIS_T0 + D(0.8), VIS_T1 - D(0.8), 0.02, bevel=0.005), 'hull')
    for t in (VIS_T0, VIS_T1):   # 기둥 연결 브래킷
        for zz in (3.3, 3.6):
            br = box((0.07, 0.03, 0.04), (0, 0, 0), bevel=0.006)
            bmesh.ops.rotate(br, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=br.verts)
            bmesh.ops.translate(br, vec=polar(0.94, t, zz), verts=br.verts)
            p.add(br, 'titanium')
    rv = kit._tmp()
    rivet_rows(rv, lambda z: r_visor(Z_VISOR0) + 0.012, Z_VISOR0, Z_VISOR0, VIS_T0, VIS_T1, rows_z=(Z_VISOR0,), pitch=0.08, r=0.005)
    p.add(rv, 'gold')
    parts['canopy'] = p

    # ── 20 우주선 머리: 바이저 밖 스커트 + 오자이브 캡 + 크롬 팁 + 고정 카나드
    p = new_part('nose', (0, 0, 3.9), coll)
    skirt_t0, skirt_t1 = VIS_T1 + D(1.6), VIS_T0 + TAU - D(1.6)
    for za, zb in ((Z_DECK - 0.025, 3.36), (3.36, Z_HEAD)):
        p.add(shell_patch(lambda z: R, za + 0.004, zb - 0.004, skirt_t0, skirt_t1, 0.018, bevel=0.005), 'hull')
    zs = [Z_HEAD + (Z_TIP - Z_HEAD) * i / 16 for i in range(15)]
    capprof = [(r_head(z), z) for z in zs]
    p.add(solid_lathe([(R, Z_HEAD + 0.004)] + capprof[1:], 0.018, bevel=0.004), 'hull')
    p.add(ring(R + 0.004, 0.012, 0.022, Z_HEAD, bevel=0.004), 'accent')
    z14 = zs[14]
    tip = [(r_head(z14 - 0.012) + 0.004, z14 - 0.012)] + [(r_head(z) + 0.006, z) for z in [z14 + (Z_TIP - z14) * k / 6 for k in range(1, 6)]] + [(0.0, Z_TIP + 0.012)]
    p.add(lathe(tip), 'accent')
    p.add(ring(r_head(z14) + 0.008, 0.01, 0.012, z14 + 0.004, bevel=0.003), 'accent')
    # 바이저 차양(브로우) — 둥근 얼굴 인상을 만드는 크롬 챙
    p.add(shell_patch(lambda z: R + 0.05, Z_HEAD - 0.008, Z_HEAD + 0.03, VIS_T0 - D(3), VIS_T1 + D(3), 0.075, bevel=0.012), 'chrome')
    # 자오선 보강띠 8줄 + 상단 점검 해치
    for k in range(8):
        t = D(22.5) + TAU * k / 8
        zs8 = [Z_HEAD + 0.03 + (4.62 - Z_HEAD) * i / 10 for i in range(11)]
        p.add(tube_path([polar(r_head(z) + 0.002, t, z) for z in zs8], 0.009, segs=8), 'titanium')
    hz = 4.62
    p.add(place(cylinder(r_head(hz) * 0.5, 0.012, kit.Q.seg_s, (0, 0, 0), bevel=0.004), (0, 0, hz + 0.004)), 'hull_dark') if False else None
    rv = kit._tmp()
    rivet_rows(rv, lambda z: R, Z_DECK, Z_HEAD, skirt_t0, skirt_t1, rows_z=(Z_DECK + 0.02, 3.34, 3.38, Z_HEAD - 0.02), pitch=0.07)
    p.add(rv, 'chrome')
    for sx in (1, -1):  # 카나드 (고정)
        wing = airfoil_wing([(0.26, 0.0, 0.0, 0.0), (0.22, 0.08, 0.3, 0.0)], 0.12)
        bmesh.ops.rotate(wing, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=wing.verts)
        if sx < 0:
            bmesh.ops.scale(wing, vec=(-1, 1, 1), verts=wing.verts)
            bmesh.ops.reverse_faces(wing, faces=wing.faces)
        bmesh.ops.translate(wing, vec=(sx * (r_head(4.15) - 0.01), 0.0, 3.89), verts=wing.verts)
        p.add(wing, 'hull')
        p.add(place(cylinder(0.035, 0.05, 16, (0, 0, 0), bevel=0.006), (sx * (r_head(4.02) + 0.005), 0, 4.02), (sx, 0, 0)), 'titanium')
    parts['nose'] = p

    # ── 21/22 날개(후방 플랩): 동체 측면 힌지(Z축) 회전 — 접힘 ↔ 전개
    for key, sx in (('wing_left', 1), ('wing_right', -1)):
        hinge = Vector((sx * 0.985, 0.1, 2.0))
        p = new_part(key, tuple(hinge), coll, {'fold_deg': 78 * sx, 'deploy_deg': 0})
        pv = p.pivot('hinge', hinge, axis=(0, 0, 1), props={'kind': 'wing', 'fold': 78 * sx})
        secs = [(1.36, 2.74, 0.0, 0.0), (1.40, 2.66, 0.22, 0.0), (1.48, 2.52, 0.45, 0.0), (1.6, 2.34, 0.66, 0.0), (1.74, 2.14, 0.8, 0.0), (1.84, 2.0, 0.86, 0.0)]
        # (yle,yte,x,z) → 날개 좌표: x=스팬, y=코드(위로), z=두께  →  X축 90° 회전하여 코드가 Z(높이)
        wing = airfoil_wing([(b - 2.0, a - 2.0, x, z) for (a, b, x, z) in secs], 0.085)
        bmesh.ops.rotate(wing, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=wing.verts)
        if sx < 0:
            bmesh.ops.scale(wing, vec=(-1, 1, 1), verts=wing.verts)
            bmesh.ops.reverse_faces(wing, faces=wing.faces)
        bmesh.ops.translate(wing, vec=hinge + Vector((sx * 0.03, 0, 0)), verts=wing.verts)
        wing_detail(p, wing, pv, (0, 1, 0), sx, line_mat='titanium')
        p.add(wing, 'hull', pv)
        # 앞전 크롬 스트립 · 날개 끝 포인트 캡 · 스파 라인
        # 날개 끝 포인트 캡(커스터마이징 색) — 끝단 단면을 감싸는 둥근 캡
        cap = airfoil_wing([(b - 2.0, a - 2.0, x, z) for (a, b, x, z) in secs[-2:]], 0.1)
        bmesh.ops.scale(cap, vec=(1, 1.04, 1.25), verts=cap.verts)
        bmesh.ops.rotate(cap, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=cap.verts)
        if sx < 0:
            bmesh.ops.scale(cap, vec=(-1, 1, 1), verts=cap.verts)
            bmesh.ops.reverse_faces(cap, faces=cap.faces)
        bmesh.ops.translate(cap, vec=hinge + Vector((sx * 0.035, 0, 0.02)), verts=cap.verts)
        p.add(cap, 'accent', pv)
        le_pts = [hinge + Vector((sx * (0.03 + x), 0, b - 2.0 - 0.004)) for (a, b, x, z) in secs[:-1]]
        p.add(tube_path(le_pts, 0.011, segs=10, smooth_corners=0.1), 'chrome', pv)
        # 힌지 페어링
        p.add(place(cylinder(0.032, 1.3, kit.Q.seg_s, (0, 0, 0), bevel=0.016), hinge + Vector((sx * 0.015, 0, 0.05))), 'titanium', pv)
        # 액추에이터(동체에 고정, 날개는 pivot)
        p.add(strut(hinge + Vector((-sx * 0.01, 0.2, -0.42)), hinge + Vector((sx * 0.02, 0.06, -0.52)), 0.016, segs=10), 'steel_dark')
        parts[key] = p

    # ── 23 방향 조절 추진기 (대각 4곳)
    p = new_part('rcs', (0, 0, 2.75), coll, {'approach': [0, 0, -1]})  # 위에는 바이저 턱이 있어 아래에서 밀어 올림
    for k in range(4):
        rcs_pod(p, D(45) + TAU * k / 4, R + 0.005, 2.75, 1.0, 'hull_dark')
    parts['rcs'] = p

    # ── 24 착륙 장치: 대각 4다리, 힌지 pivot(접힘/전개) + 텔레스코픽 실린더 + 패드
    p = new_part('landing_gear', (0, 0, 0.5), coll, {'fold_deg': -145})
    for k in range(4):
        t = D(45) + TAU * k / 4
        hinge = polar(R + 0.05, t, 0.8)
        tang = polar(1, t + math.pi / 2, 0)
        ap = (polar(1, t, 0) + Vector((0, 0, -0.25))).normalized()
        pv = p.pivot(f'leg_{k}', hinge, axis=list(tang), props={'kind': 'gear', 'fold': -145, 'approach': list(ap), 'dist': 0.5})
        foot = polar(1.42, t, 0.06)
        mid = hinge + (foot - hinge) * 0.58
        p.add(strut(hinge + (foot - hinge) * 0.12, mid, 0.05, segs=kit.Q.seg_s), 'hull_dark', pv)            # 실린더 하우징
        p.add(strut(hinge, hinge + (foot - hinge) * 0.14, 0.03, segs=kit.Q.seg_s, sleeve=False), 'titanium', pv)
        p.add(strut(mid - (foot - hinge) * 0.05, foot + Vector((0, 0, 0.06)), 0.03, segs=kit.Q.seg_s), 'chrome', pv)  # 피스톤
        p.add(place(torus(0.052, 0.008, 16, 6), mid, foot - hinge), 'accent', pv)
        for q in (0.25, 0.42):
            p.add(place(torus(0.051, 0.005, 16, 6), hinge + (foot - hinge) * q, foot - hinge), 'titanium', pv)
        p.add(place(cylinder(0.02, 0.14, 10, (0, 0, 0), bevel=0.004), mid - (foot - hinge) * 0.25 + polar(0.06, t, 0.0), foot - hinge), 'copper', pv)
        p.add(place(cylinder(0.035, 0.07, 16, (0, 0, 0), bevel=0.006), hinge, tang), 'chrome', pv)
        p.add(place(cylinder(0.013, 0.13, 12, (0, 0, 0)), hinge, tang), 'chrome', pv)
        pad = lathe([(0.0, 0.0), (0.15, 0.0), (0.16, 0.02), (0.13, 0.05), (0.05, 0.07), (0.0, 0.075)], kit.Q.seg_s)
        p.add(place(pad, foot - Vector((0, 0, 0.06))), 'gunmetal', pv)
        p.add(place(torus(0.145, 0.012, kit.Q.seg_s, 6), foot - Vector((0, 0, 0.045))), 'rubber', pv)
        # 드래그 브레이스 (다리 → 동체 하부, 다리 pivot 에 함께)
        p.add(strut(hinge + (foot - hinge) * 0.4, polar(R + 0.04, t, 0.56), 0.014, segs=10), 'steel_dark', pv)
    parts['landing_gear'] = p

    # ── 25 통신 안테나: 머리 후면 마스트(접힘 pivot) + 접시(회전 pivot) + 피드혼
    base = Vector((0, r_head(3.98) + 0.005, 3.98))
    p = new_part('antenna', tuple(base), coll, {})
    p.add(place(cylinder(0.06, 0.03, 24, (0, 0, 0.015), bevel=0.006), base, (0, 0.6, 0.8)), 'titanium')
    pm = p.pivot('mast', base + Vector((0, 0.02, 0.02)), axis=(1, 0, 0), props={'kind': 'mast', 'fold': 70})
    top = base + Vector((0, 0.16, 0.34))
    p.add(strut(base + Vector((0, 0.02, 0.02)), top, 0.016, segs=12), 'chrome', pm)
    pd = p.pivot('dish', top, axis=[0, 0.42, 0.9], props={'kind': 'spin', 'rpm': 6})
    dish = solid_lathe([(0.0, 0.0), (0.06, 0.004), (0.12, 0.018), (0.17, 0.04)], 0.008, segs=kit.Q.seg_s * 2)
    p.add(place(dish, top + Vector((0, 0.0, 0.02)), (0, 0.55, 0.83)), 'ivory', pd)
    p.add(place(ring(0.17, 0.012, 0.012, 0.04, bevel=0.003), top + Vector((0, 0, 0.02)), (0, 0.55, 0.83)), 'accent', pd)
    feed = top + Vector((0, 0.55, 0.83)) * 0.13
    p.add(strut(top + Vector((0, 0, 0.02)), feed, 0.006, segs=8, sleeve=False), 'chrome', pd)
    p.add(place(cylinder(0.018, 0.035, 12, (0, 0, 0), bevel=0.004), feed, (0, 0.55, 0.83)), 'gold', pd)
    kit.empty('P25_antenna__signal', feed, parent=p.root, coll=coll, props={'signal': 1}, size=0.05)
    parts['antenna'] = p

    # ── 26 외부 조명: 이음새 발광 띠 2줄 + 항법등(좌 적·우 녹) + 후미등 + 엠블럼 투광등
    p = new_part('lights', (0, 0, 2.2), coll)
    light_strip(p, lambda z: R, 2.972, VIS_T1 + D(4), VIS_T0 + TAU - D(4))
    for (ta, tb) in ((D(14), D(81)), (D(99), D(166)), (D(194), D(346))):
        light_strip(p, lambda z: R, Z_BODY0 - 0.003, ta, tb)
    nav_light(p, polar(R + 0.01, 0.0, 2.85), (1, 0, 0.2), 'nav_red')
    nav_light(p, polar(R + 0.01, math.pi, 2.85), (-1, 0, 0.2), 'nav_green')
    nav_light(p, polar(R + 0.051, D(90), 2.84), (0, 1, 0), 'glow_light')
    for t in (D(-70), D(-110)):
        hp = polar(R + 0.03, t, 1.33)
        h = lathe([(0.0, -0.03), (0.04, -0.03), (0.05, 0.03), (0.045, 0.04)], 16)
        p.add(place(h, hp, (math.cos(t) * 0.4, math.sin(t) * 0.4, 1)), 'chrome')
        p.add(place(cylinder(0.04, 0.004, 16, (0, 0, 0.04)), hp, (math.cos(t) * 0.4, math.sin(t) * 0.4, 1)), 'glow_light')
        kit.empty(f'P26_lights__spot_{int(math.degrees(t))}', hp, parent=p.root, coll=coll, props={'spot': [0.0, -0.4, 1.0]}, size=0.04)
    parts['lights'] = p

    # ── 27 태양광 발전 장치: 후면 하우징 + 좌우 2단 접이식 패널 (각 pivot)
    hy = R + 0.07
    p = new_part('solar', (0, hy, 2.3), coll)
    p.add(box((0.26, 0.1, 0.32), (0, hy + 0.03, 2.3), bevel=0.02), 'hull_dark')
    p.add(box((0.27, 0.02, 0.04), (0, hy + 0.085, 2.3), bevel=0.006), 'accent')
    for sx in (1, -1):
        p.add(box((0.04, 0.07, 0.3), (sx * 0.1, R + 0.035, 2.3), bevel=0.008), 'titanium')   # 레이스웨이 위 스탠드오프
    for sx in (1, -1):
        h1 = Vector((sx * 0.13, hy + 0.06, 2.3))
        pv1 = p.pivot(f'arm_{"l" if sx > 0 else "r"}', h1, axis=(0, 0, 1), props={'kind': 'solar', 'fold': 90 * sx})
        p.add(place(cylinder(0.018, 0.36, 12, (0, 0, 0), bevel=0.004), h1), 'chrome', pv1)
        for seg_i in range(2):
            x0 = sx * (0.16 + seg_i * 0.47)
            pane = box((0.44, 0.012, 0.3), (x0 + sx * 0.22, hy + 0.06, 2.3), bevel=0.004)
            if seg_i == 0:
                p.add(pane, 'solar', pv1)
                p.add(box((0.45, 0.016, 0.31), (x0 + sx * 0.22, hy + 0.058, 2.3), bevel=0.004), 'gold', pv1)
            else:
                pane = box((0.44, 0.012, 0.3), (x0 + sx * 0.22, hy + 0.08, 2.3), bevel=0.004)
                h2 = Vector((sx * 0.62, hy + 0.08, 2.3))
                pv2 = p.pivot(f'panel_{"l" if sx > 0 else "r"}', h2, axis=(0, 0, 1), props={'kind': 'solar2', 'fold': 180 * sx})
                p.add(pane, 'solar', pv2)
                p.add(box((0.45, 0.016, 0.31), (x0 + sx * 0.22, hy + 0.078, 2.3), bevel=0.004), 'gold', pv2)
                p.add(place(cylinder(0.012, 0.3, 10, (0, 0, 0)), h2), 'chrome', pv2)
    parts['solar'] = p

    # ── 28 이름과 엠블럼: 정면 방패형 명판(동체 곡면에 감김) + 로즈골드 테두리 + 각인 데칼 앵커
    p = new_part('emblem', polar(R, D(-90), 2.2), coll)
    def shield(w, h, rr=0.05):
        pts = []
        for k in range(7):  # 윗변 둥근 모서리
            a = math.pi / 2 * k / 6
            pts.append((-w / 2 + rr - rr * math.cos(a), h / 2 - rr + rr * math.sin(a)))
        for k in range(7):
            a = math.pi / 2 * k / 6
            pts.append((w / 2 - rr + rr * math.sin(a), h / 2 - rr + rr * math.cos(a)))
        for k in range(1, 9):  # 아래 곡선 → 뾰족한 끝
            u = k / 8
            pts.append((w / 2 * (1 - u ** 1.6), h / 2 - h * 0.62 - h * 0.38 * math.sin(u * math.pi / 2)))
        for k in range(7, 0, -1):
            u = k / 8
            pts.append((-w / 2 * (1 - u ** 1.6), h / 2 - h * 0.62 - h * 0.38 * math.sin(u * math.pi / 2)))
        return list(reversed(pts))
    for (w, h, dep, off, mat) in ((0.56, 0.7, 0.024, 0.0, 'accent'), (0.5, 0.64, 0.014, 0.018, 'emblem')):
        sh = extrude_profile(shield(w, h), dep, bevel=0.006)
        bmesh.ops.rotate(sh, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi, 3, 'Z'), verts=sh.verts)
        for v in sh.verts:
            v.co = Vector((-v.co.x, v.co.y + dep / 2 + off + 0.001, v.co.z))
        subdivide_long_edges(sh, 0.04)
        for v in sh.verts:
            v.co = Vector((v.co.x, v.co.y, v.co.z))
        wrap_cyl(sh, R, D(-90), 2.2)
        p.add(sh, mat)
    rv = kit._tmp()
    for (u, w) in ((-0.23, 0.29), (0.23, 0.29), (-0.23, 0.1), (0.23, 0.1)):
        b = place(rivet(0.008), (0, 0, 0))
        for v in b.verts:
            v.co = Vector((v.co.x + u, v.co.z + 0.024, v.co.y + w))
        wrap_cyl(b, R, D(-90), 2.2)
        bm_merge(rv, b)
    p.add(rv, 'chrome')
    decal_anchor(p, 'logo', polar(R + 0.034, D(-90), 2.36), (0, -1, 0), 0.22, 0.22, 'logo')
    decal_anchor(p, 'name', polar(R + 0.034, D(-90), 2.12), (0, -1, 0), 0.42, 0.11, 'name')
    decal_anchor(p, 'initials', polar(R + 0.034, D(-90), 1.98), (0, -1, 0), 0.2, 0.08, 'initials')
    parts['emblem'] = p

    return parts


def anchors():
    """런타임에 필요한 설계 치수 (카메라·홀로그램)."""
    return {'height': Z_TIP + 0.06, 'radius': R, 'cockpit': [0, 0.1, 3.4], 'visor': [0, -1.0, 3.45]}
