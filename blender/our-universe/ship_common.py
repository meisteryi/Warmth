"""
우주선 공용 정의 — 부품 키/단계 계약 + 디자인 공용 세부 부품 빌더.

부품 키는 TS 런타임(src/features/our-universe/stages.ts)과 1:1 로 맞는다.
approach = 부품이 날아와 결합하는 방향(우주선 좌표, Blender Z-up), dist = 정렬 대기 거리.
"""
import math, bmesh
from mathutils import Vector, Matrix
import kit
from kit import (box, cylinder, lathe, solid_lathe, shell_patch, tube_path, strut, hex_bolt, rivet,
                 scatter_on_cyl, ring, torus, place, bm_merge, bevel_sharp, extrude_profile, TAU)

# key: (stage, approach, dist)
PARTS = {
    'frame_lower':   (3,  (0, 0, 1), 1.4),
    'frame_core':    (4,  (0, 0, 1), 1.6),
    'frame_upper':   (5,  (0, 0, 1), 1.2),
    'fuel_tank':     (6,  (0, 0, 1), 2.6),
    'fuel_lines':    (7,  (0, 1, 0), 0.9),
    'engine_main':   (8,  (0, -1, -0.35), 0.9),
    'engine_left':   (9,  (1, 0, 0), 0.9),
    'engine_right':  (10, (-1, 0, 0), 0.9),
    'skin_lower':    (11, (0, 0, -1), 0.5),
    'skin_left':     (12, (1, -0.25, 0), 0.9),
    'skin_right':    (13, (-1, -0.25, 0), 0.9),
    'skin_rear':     (14, (0, 1, 0), 0.9),
    'cockpit_floor': (15, (0, 0, 1), 1.6),
    'seat_1':        (16, (0, 0, 1), 1.2),
    'seat_2':        (17, (0, 0, 1), 1.2),
    'dashboard':     (18, (0, 0, 1), 1.2),
    'canopy':        (19, (0, -1, 0.2), 0.9),
    'nose':          (20, (0, 0, 1), 1.6),
    'wing_left':     (21, (1, 0, 0), 0.9),
    'wing_right':    (22, (-1, 0, 0), 0.9),
    'rcs':           (23, (0, 0, 1), 0.35),
    'landing_gear':  (24, (0, 0, -1), 0.35),
    'antenna':       (25, (0, 1, 0.3), 0.7),
    'lights':        (26, (0, 0, 1), 0.4),
    'solar':         (27, (0, 1, 0), 0.9),
    'emblem':        (28, (0, -1, 0), 0.6),
}

# 조립 묶음(청크) — 지연 로딩 단위
CHUNKS = {
    'structure': ['frame_lower', 'frame_core', 'frame_upper', 'fuel_tank', 'fuel_lines', 'engine_main', 'engine_left', 'engine_right'],
    'hull': ['skin_lower', 'skin_left', 'skin_right', 'skin_rear'],
    'cockpit': ['cockpit_floor', 'seat_1', 'seat_2', 'dashboard', 'canopy', 'nose'],
    'systems': ['wing_left', 'wing_right', 'rcs', 'landing_gear', 'antenna', 'lights', 'solar', 'emblem'],
}


def new_part(key, anchor, coll, extra=None):
    stage, appr, dist = PARTS[key]
    meta = {'approach': list(Vector(appr).normalized()), 'dist': dist, 'chunk': next(c for c, ks in CHUNKS.items() if key in ks)}
    meta.update(extra or {})
    return kit.PartBuilder(f'P{stage:02d}_{key}', stage, anchor, coll, meta)


def polar(r, t, z):
    return Vector((r * math.cos(t), r * math.sin(t), z))


D = math.radians


# ───────────────────────── 공용 세부 부품 ─────────────────────────
def bell(r_exit, r_throat, length, chamber_r, chamber_len, thk=0.012, z_exit=0.0, ribs=24, flare=0.65):
    """
    로켓 엔진 벨(노즐) — 포물선 윤곽, 두께, 냉각 리브, 내부 발광 코어.
    반환: dict(shell, ribs, glow, chamber) — 각각 bmesh. z_exit = 노즐 출구 높이.
    """
    prof = []
    n = 14 if kit.Q.detail else 9
    for i in range(n + 1):
        u = i / n  # 0=출구, 1=목
        r = r_throat + (r_exit - r_throat) * (1 - u) ** flare * (1 - 0.15 * u * (1 - u))
        prof.append((r, z_exit + length * u))
    # 연소실
    prof += [(r_throat * 1.15, z_exit + length + 0.03), (chamber_r, z_exit + length + 0.09),
             (chamber_r, z_exit + length + chamber_len - 0.03), (chamber_r * 0.82, z_exit + length + chamber_len)]
    out = {}
    out['shell'] = solid_lathe(prof, thk, bevel=thk * 0.3)
    # 출구 립(립 링)
    bm_merge(out['shell'], ring(r_exit + thk * 0.2, thk * 2.4, thk * 2.2, z_exit + thk, bevel=thk * 0.4))
    # 냉각 리브: 벨 외피를 따라 세로로 붙은 가는 튜브
    rb = kit._tmp()
    nrib = ribs if kit.Q.detail else max(8, ribs // 2)
    for k in range(nrib):
        t = TAU * k / nrib
        pts = [polar(pr + thk * 0.8, t, pz) for (pr, pz) in prof[1:n]]
        bm_merge(rb, tube_path(pts, thk * 0.55, segs=6, cap=True))
    out['ribs'] = rb
    # 내부 발광 코어: 인젝터 판 + 안쪽 원뿔
    g = cylinder(chamber_r * 0.7, 0.01, kit.Q.seg_s, (0, 0, z_exit + length + 0.02))
    bm_merge(g, lathe([(r_throat * 0.9, z_exit + length - 0.02), (r_exit * 0.55, z_exit + length * 0.35), (0.0, z_exit + length * 0.2)], kit.Q.seg_s))
    out['glow'] = g
    return out


def turbine(r, z, blades=14, hub_r=None, depth=0.04, twist=0.6):
    """터빈 날개 원판 (Z 축 회전). 블레이드는 꼬인 얇은 판."""
    bm = kit._tmp()
    hub_r = hub_r or r * 0.3
    bm_merge(bm, lathe([(0, z + depth * 0.9), (hub_r * 0.6, z + depth * 0.85), (hub_r, z + depth * 0.3), (hub_r, z - depth * 0.5), (0, z - depth * 0.6)], kit.Q.seg_s))
    nb = blades if kit.Q.detail else max(8, blades * 2 // 3)
    for k in range(nb):
        t = TAU * k / nb
        b = box((r - hub_r, 0.006, depth * 0.85), ((r + hub_r) / 2, 0, 0), bevel=0.0015)
        # 뿌리→끝 꼬임
        for v in b.verts:
            s = (v.co.x - hub_r) / (r - hub_r)
            a = twist * (0.6 + 0.4 * s)
            y, zz = v.co.y, v.co.z
            v.co.y = y * math.cos(a) - zz * math.sin(a)
            v.co.z = y * math.sin(a) + zz * math.cos(a)
        bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=b.verts)
        bmesh.ops.translate(b, vec=(0, 0, z), verts=b.verts)
        bm_merge(bm, b)
    return bm


def bolt_ring(dst, r, z, count, outward=True, size=1.0, t0=0.0, t1=TAU):
    """원주 방향 볼트 열 (밖을 향함)."""
    scatter_on_cyl(dst, lambda: hex_bolt(0.011 * size, 0.008 * size), r, z, max(4, int(count * (1 if kit.Q.detail else 0.6))), t0, t1, outward=outward)


def bolt_ring_up(dst, r, z, count, size=1.0, down=False):
    """위(또는 아래)를 향한 볼트 원형 배열 — 플랜지 체결."""
    count = max(4, int(count * (1 if kit.Q.detail else 0.6)))
    for k in range(count):
        t = TAU * (k + 0.5) / count
        bm_merge(dst, place(hex_bolt(0.011 * size, 0.008 * size), polar(r, t, z), (0, 0, -1 if down else 1)))


def rivet_rows(dst, rfun, z0, z1, t0, t1, rows_z=(), cols_t=(), pitch=0.06, r=0.0055, off=0.0):
    """외장판 이음새를 따라 리벳 열. rows_z: 이 높이를 따라 둘레 방향, cols_t: 이 각도를 따라 세로."""
    pitch = pitch / kit.Q.rivet
    for z in rows_z:
        rr = rfun(z) + off
        n = max(2, int(rr * (t1 - t0) / pitch))
        for k in range(n):
            t = t0 + (t1 - t0) * (k + 0.5) / n
            nrm = Vector((math.cos(t), math.sin(t), 0))
            bm_merge(dst, place(rivet(r), polar(rr, t, z), nrm))
    for t in cols_t:
        n = max(2, int((z1 - z0) / pitch))
        nrm = Vector((math.cos(t), math.sin(t), 0))
        for k in range(n):
            z = z0 + (z1 - z0) * (k + 0.5) / n
            bm_merge(dst, place(rivet(r), polar(rfun(z) + off, t, z), nrm))


def seat(pb, x, y, z, color_mat='seat', yaw=0.0, side=1):
    """
    조종석 좌석 (정면 -Y 를 향함). 버킷 시트 + 헤드레스트 + 팔걸이 + 5점식 벨트(pivot 'belt') + 레일.
    pb: PartBuilder. 좌석 앞면 헤드레스트에 이니셜 데칼 앵커(decal_initial)를 남긴다.
    """
    base = Vector((x, y, z))
    # 레일 + 받침
    for sx in (-0.12, 0.12):
        pb.add(box((0.03, 0.42, 0.025), base + Vector((sx, 0.02, 0.0125)), bevel=0.006), 'steel_dark')
    pb.add(box((0.28, 0.26, 0.05), base + Vector((0, 0.03, 0.07)), bevel=0.012), 'gunmetal')
    pb.add(cylinder(0.035, 0.12, kit.Q.seg_s, base + Vector((0, 0.03, 0.14)), bevel=0.004), 'chrome')
    # 쿠션 (방석)
    cush = box((0.36, 0.34, 0.07), base + Vector((0, -0.01, 0.23)), bevel=0.03)
    pb.add(cush, color_mat)
    # 등받이 (살짝 뒤로 기울어짐)
    back = box((0.36, 0.07, 0.42), (0, 0, 0.21), bevel=0.03)
    place(back, base + Vector((0, 0.16, 0.24)))
    bmesh.ops.rotate(back, cent=base + Vector((0, 0.16, 0.24)), matrix=Matrix.Rotation(D(-12), 3, 'X'), verts=back.verts)
    pb.add(back, color_mat)
    # 측면 볼스터 (버킷 형태)
    for sx in (-1, 1):
        bol = box((0.05, 0.1, 0.36), (0, 0, 0.18), bevel=0.02)
        place(bol, base + Vector((sx * 0.185, 0.15, 0.26)))
        bmesh.ops.rotate(bol, cent=base + Vector((sx * 0.185, 0.15, 0.26)), matrix=Matrix.Rotation(D(-12), 3, 'X'), verts=bol.verts)
        pb.add(bol, color_mat)
        # 팔걸이
        pb.add(box((0.05, 0.24, 0.035), base + Vector((sx * 0.215, 0.0, 0.36)), bevel=0.012), 'gunmetal')
        pb.add(cylinder(0.012, 0.1, 8, base + Vector((sx * 0.215, 0.08, 0.31)), bevel=0.002), 'chrome')
    # 헤드레스트
    hr = box((0.22, 0.08, 0.13), base + Vector((0, 0.27, 0.74)), bevel=0.035)
    pb.add(hr, color_mat)
    for sx in (-0.06, 0.06):
        pb.add(cylinder(0.008, 0.1, 8, base + Vector((sx, 0.255, 0.65))), 'chrome')
    # 이니셜 데칼 앵커 (헤드레스트 앞면)
    kit.empty(f'{pb.key}__decal_initial', base + Vector((0, 0.228, 0.74)), parent=pb.root, coll=pb.coll,
              props={'decal': 'initial', 'w': 0.15, 'h': 0.09, 'normal': [0, -1, 0]}, size=0.05)
    # 5점식 벨트 — 'belt' pivot: 어깨 위에서 접혀 있다가 내려와 버클 체결
    pv = pb.pivot('belt', base + Vector((0, 0.2, 0.62)), axis=(1, 0, 0), props={'kind': 'belt'})
    for sx in (-0.07, 0.07):
        pts = [base + Vector((sx * 1.4, 0.2, 0.62)), base + Vector((sx * 1.1, 0.05, 0.5)), base + Vector((sx * 0.4, -0.06, 0.34)), base + Vector((0, -0.08, 0.3))]
        b = tube_path(pts, 0.016, segs=4, smooth_corners=0.05)
        bmesh.ops.scale(b, vec=(1, 1, 1), verts=b.verts)
        pb.add(b, 'fabric', pv)
    pb.add(box((0.06, 0.02, 0.05), base + Vector((0, -0.085, 0.3)), bevel=0.008), 'chrome', pv)


def dashboard(pb, r, z, t0, t1, screens=3, depth=0.22, height=0.26, rmax=None):
    """
    조종 계기판 (Phase 3 재설계) — 좌석 앞 곡면 콘솔.
      · 아래: 무릎 높이의 곡면 하부 콘솔(앞면 수직) — 시스템별 부팅 스위치 모듈 + 아날로그 게이지 2개
      · 위: 조종사 쪽으로 기울어진 계기 패널(약 29°) — 평면 화면 N개(데칼 screen_i, 런타임 캔버스)
      · 맨 위: 눈부심 가림 후드 + 고무 립, 가운데 별 참(charm)
      · 선반: 토글 스위치 열 + 양 끝 컵홀더와 머그 2개 + 폴라로이드 메모(데칼 note) — 두 사람의 흔적
      · 바닥 쪽 배선 묶음, 양 끝 측판(통풍구)
    rmax(z): 이 높이에서 넘으면 안 되는 반경(유리 돔 안쪽) — 없으면 r.
    pivot: lamp_i(부팅 표시등, 런타임이 점등) · gauge_k(바늘, kind 'gauge') · belt 없음
    """
    rmax = rmax or (lambda zz: r + 1.0)
    H_LOW = 0.26           # 하부 콘솔 높이
    PANEL_H = 0.17         # 기울어진 패널 높이
    SLOPE = 0.55           # 패널이 높이당 뒤로 물러나는 비율 (≈29°)
    ri = r - depth         # 하부 콘솔 앞면(조종사 쪽) 반경
    z0 = z + H_LOW
    z1 = z0 + PANEL_H
    span = t1 - t0
    tm = (t0 + t1) / 2
    rp = lambda zz: ri + 0.03 + (zz - z0) * SLOPE          # 패널 뒷면(바깥) 반경
    # ── 하부 콘솔 (곡면 블록) + 윗면 트림
    pb.add(shell_patch(lambda zz: r, z, z0, t0, t1, depth, bevel=0.012), 'gunmetal')
    pb.add(shell_patch(lambda zz: ri + 0.012, z0 - 0.012, z0 + 0.006, t0, t1, 0.018, bevel=0.004), 'accent')
    # ── 기울어진 계기 패널 + 뒤쪽 하우징 (돔 안쪽으로 제한)
    pb.add(shell_patch(rp, z0, z1, t0 + 0.02, t1 - 0.02, 0.028, bevel=0.006), 'hull_dark')
    rh = lambda zz: min(r, rmax(zz) - 0.015)
    back_t = max(0.02, rh(z1) - rp(z1) + 0.03)
    pb.add(shell_patch(rh, z0, z1, t0 + 0.02, t1 - 0.02, back_t, bevel=0.006), 'gunmetal')
    # 후드 (눈부심 가림) — 패널 위로 6cm 돌출 + 고무 립
    hood_in = rp(z1) - 0.085
    pb.add(shell_patch(lambda zz: rh(z1), z1 - 0.004, z1 + 0.026, t0 + 0.01, t1 - 0.01, rh(z1) - hood_in, bevel=0.008), 'hull_dark')
    pb.add(shell_patch(lambda zz: hood_in + 0.012, z1 - 0.01, z1 + 0.024, t0 + 0.03, t1 - 0.03, 0.014, bevel=0.005), 'rubber')
    # 패널 법선(안쪽·위) — 화면을 패널에 평평하게 붙인다 (곡면에 평면 데칼을 붙이면 가장자리가 묻힘)
    L = math.hypot(SLOPE, 1.0)
    nr, nz = -1.0 / L, SLOPE / L
    alpha = math.atan2(nz, -nr)
    usable = span - 0.08
    sw = usable / screens
    zc = (z0 + z1) / 2 + 0.006
    for i in range(screens):
        tc = t0 + 0.04 + sw * (i + 0.5)
        rs = rp(zc) - 0.028 - 0.018
        w = max(0.08, (rs) * sw * 0.86)
        h = PANEL_H * L * 0.74
        rot = Matrix.Rotation(tc + math.pi / 2, 3, 'Z') @ Matrix.Rotation(alpha, 3, 'X')
        nrm = rot @ Vector((0, 1, 0))
        c = polar(rs, tc, zc)
        bez = box((w + 0.026, 0.016, h + 0.026), (0, 0, 0), bevel=0.006)
        bmesh.ops.rotate(bez, cent=(0, 0, 0), matrix=rot, verts=bez.verts)
        bmesh.ops.translate(bez, vec=c, verts=bez.verts)
        pb.add(bez, 'steel_dark')
        scr = box((w, 0.004, h), (0, 0.009, 0))
        bmesh.ops.rotate(scr, cent=(0, 0, 0), matrix=rot, verts=scr.verts)
        bmesh.ops.translate(scr, vec=c, verts=scr.verts)
        pb.add(scr, 'screen')
        kit.empty(f'{pb.key}__decal_screen_{i}', c + nrm * 0.0125, parent=pb.root, coll=pb.coll,
                  props={'decal': f'screen_{i}', 'w': w * 0.97, 'h': h * 0.95, 'normal': list(nrm)}, size=0.04)
        # 화면 아래 작은 기능 버튼 4개
        for b in range(4):
            bp = c + rot @ Vector(((b - 1.5) * w * 0.2, 0.012, -h / 2 - 0.012))
            pb.add(place(box((w * 0.12, 0.008, 0.008), (0, 0, 0), bevel=0.002), bp), 'chrome' if b % 2 else 'steel_dark')
    # ── 하부 콘솔 앞면: 시스템별 부팅 모듈 (가드 + 로커 + 표시등) · 게이지 2개
    systems = 3
    zf = z + H_LOW * 0.55
    for i in range(systems):
        tc = t0 + span * (i + 0.5) / systems
        nrm = -Vector((math.cos(tc), math.sin(tc), 0))
        rot = Matrix.Rotation(tc + math.pi / 2, 3, 'Z')
        c = polar(ri - 0.004, tc, zf)
        plate = box((0.11, 0.012, 0.12), (0, 0, 0), bevel=0.006)
        bmesh.ops.rotate(plate, cent=(0, 0, 0), matrix=rot, verts=plate.verts)
        bmesh.ops.translate(plate, vec=c, verts=plate.verts)
        pb.add(plate, 'steel_dark')
        for sx in (-1, 1):  # 가드 레일
            g = box((0.01, 0.03, 0.09), (sx * 0.045, 0.02, -0.005), bevel=0.003)
            bmesh.ops.rotate(g, cent=(0, 0, 0), matrix=rot, verts=g.verts)
            bmesh.ops.translate(g, vec=c, verts=g.verts)
            pb.add(g, 'chrome')
        rk = box((0.05, 0.022, 0.05), (0, 0.016, -0.012), bevel=0.008)
        bmesh.ops.rotate(rk, cent=(0, 0, 0), matrix=rot, verts=rk.verts)
        bmesh.ops.translate(rk, vec=c, verts=rk.verts)
        pb.add(rk, 'rubber')
        lp = c + rot @ Vector((0, 0.014, 0.038))
        pv = pb.pivot(f'lamp_{i}', lp, axis=(0, 0, 1), props={'kind': 'lamp', 'idx': i})
        pb.add(place(cylinder(0.011, 0.012, 12, (0, 0, 0)), lp, direction=nrm), 'nav_green', pv)
        pb.add(place(torus(0.013, 0.003, 12, 6), lp + nrm * 0.004, direction=nrm), 'chrome')
    for k in range(2):
        tc = t0 + span * (k + 1) / systems
        nrm = -Vector((math.cos(tc), math.sin(tc), 0))
        c = polar(ri - 0.006, tc, zf + 0.005)
        pb.add(place(cylinder(0.042, 0.014, 24, (0, 0, 0), bevel=0.004), c, direction=nrm), 'gunmetal')
        pb.add(place(torus(0.042, 0.005, 24, 8), c + nrm * 0.007, direction=nrm), 'chrome')
        pb.add(place(cylinder(0.036, 0.003, 24, (0, 0, 0)), c + nrm * 0.008, direction=nrm), 'ivory')
        # 눈금 (짧은 막대 9개)
        side = Vector((math.sin(tc), -math.cos(tc), 0)).normalized()
        upv = Vector((0, 0, 1))
        for m in range(9):
            a = math.radians(-120 + m * 30)
            d = side * math.sin(a) + upv * math.cos(a)
            pb.add(place(box((0.003, 0.002, 0.009), (0, 0, 0)), c + nrm * 0.0105 + d * 0.029, direction=nrm, rot_z=0), 'gunmetal')
        gv = pb.pivot(f'gauge_{k}', c + nrm * 0.012, axis=tuple(nrm), props={'kind': 'gauge'})
        nd = box((0.004, 0.003, 0.03), (0, 0, 0.012))
        bmesh.ops.rotate(nd, cent=(0, 0, 0), matrix=Matrix.Rotation(tc + math.pi / 2, 3, 'Z'), verts=nd.verts)
        bmesh.ops.translate(nd, vec=c + nrm * 0.012, verts=nd.verts)
        pb.add(nd, 'nav_red', gv)
        pb.add(place(cylinder(0.006, 0.004, 10, (0, 0, 0)), c + nrm * 0.013, direction=nrm), 'chrome')
    # ── 선반: 토글 스위치 열 (보호 바 + 레버)
    nt = 12 if kit.Q.detail else 7
    for k in range(nt):
        tc = t0 + 0.12 + (span - 0.24) * (k + 0.5) / nt
        p = polar(ri + 0.014, tc, z0 + 0.008)
        pb.add(cylinder(0.008, 0.008, 8, p), 'steel_dark')
        lever = tube_path([p, p + Vector((0, 0, 0.018)) - Vector((math.cos(tc), math.sin(tc), 0)) * 0.006], 0.0028, segs=6)
        pb.add(lever, 'chrome')
    # ── 양 끝 측판 (통풍구) + 컵홀더와 머그 2개 (두 사람의 흔적)
    for j, te in enumerate((t0, t1)):
        nrm_t = Vector((-math.sin(te), math.cos(te), 0)) * (1 if j == 0 else -1)
        cp = polar((r + ri) / 2, te, (z + z1) / 2 - 0.02)
        cheek = box((0.012, depth + 0.02, z1 - z + 0.0), (0, 0, 0), bevel=0.006)
        bmesh.ops.rotate(cheek, cent=(0, 0, 0), matrix=Matrix.Rotation(te, 3, 'Z'), verts=cheek.verts)
        bmesh.ops.translate(cheek, vec=cp + nrm_t * -0.004, verts=cheek.verts)
        pb.add(cheek, 'hull_dark')
        for v in range(4):
            sl = box((0.004, depth * 0.55, 0.008), (0, 0, 0))
            bmesh.ops.rotate(sl, cent=(0, 0, 0), matrix=Matrix.Rotation(te, 3, 'Z'), verts=sl.verts)
            bmesh.ops.translate(sl, vec=cp + nrm_t * 0.003 + Vector((0, 0, -0.08 + v * 0.03)), verts=sl.verts)
            pb.add(sl, 'rubber')
        # 컵홀더 + 머그
        tcup = te + (0.13 if j == 0 else -0.13)
        mp = polar(ri + 0.04, tcup, z0 + 0.006)
        cup = lathe([(0.0, 0.0), (0.033, 0.0), (0.035, 0.012)], 16)
        bmesh.ops.translate(cup, vec=mp, verts=cup.verts)
        pb.add(cup, 'steel_dark')
        mug = lathe([(0.0, 0.004), (0.022, 0.004), (0.024, 0.07), (0.02, 0.07), (0.019, 0.012), (0.0, 0.012)], 18)
        bmesh.ops.translate(mug, vec=mp, verts=mug.verts)
        pb.add(mug, 'ivory' if j == 0 else 'accent')
        hd = torus(0.015, 0.004, 12, 6)
        bmesh.ops.rotate(hd, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=hd.verts)
        bmesh.ops.rotate(hd, cent=(0, 0, 0), matrix=Matrix.Rotation(tcup, 3, 'Z'), verts=hd.verts)
        bmesh.ops.translate(hd, vec=mp + Vector((0, 0, 0.04)) + Vector((math.cos(tcup + 1.57), math.sin(tcup + 1.57), 0)) * 0.026, verts=hd.verts)
        pb.add(hd, 'ivory' if j == 0 else 'accent')
        pb.add(place(cylinder(0.019, 0.003, 18, (0, 0, 0)), mp + Vector((0, 0, 0.06))), 'gunmetal')
    # ── 폴라로이드 메모 (후드 아래 가운데, 조종사 쪽) — 런타임이 이니셜·날짜를 그린다
    nrm_m = -Vector((math.cos(tm + 0.33), math.sin(tm + 0.33), 0))
    nrm_m = (nrm_m * 0.88 + Vector((0, 0, 0.47))).normalized()
    mpos = polar(rp(z1 - 0.03) - 0.031, tm + 0.33, z1 - 0.045)
    pb.add(place(box((0.062, 0.074, 0.002), (0, 0, 0)), mpos, direction=nrm_m), 'ivory')
    kit.empty(f'{pb.key}__decal_note', mpos + nrm_m * 0.0025, parent=pb.root, coll=pb.coll,
              props={'decal': 'note', 'w': 0.056, 'h': 0.068, 'normal': list(nrm_m)}, size=0.03)
    # ── 후드 가운데 별 참 (짧은 체인)
    hp = polar(hood_in + 0.01, tm, z1 - 0.012)
    for q in range(3):
        lk = torus(0.006, 0.0015, 8, 4)
        if q % 2:
            bmesh.ops.rotate(lk, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Z'), verts=lk.verts)
        bmesh.ops.rotate(lk, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=lk.verts)
        bmesh.ops.translate(lk, vec=hp - Vector((0, 0, 0.01 * q)), verts=lk.verts)
        pb.add(lk, 'gold')
    star = []
    for q in range(10):
        a = math.pi / 2 + q * math.pi / 5
        rr = 0.016 if q % 2 == 0 else 0.007
        star.append((math.cos(a) * rr, math.sin(a) * rr))
    st = extrude_profile(star, 0.004, bevel=0.001)
    bmesh.ops.rotate(st, cent=(0, 0, 0), matrix=Matrix.Rotation(tm + math.pi / 2, 3, 'Z'), verts=st.verts)
    bmesh.ops.translate(st, vec=hp - Vector((0, 0, 0.042)), verts=st.verts)
    pb.add(st, 'gold')
    # ── 배선 묶음 (하부 콘솔 아래 안쪽 가장자리)
    for k, off in enumerate((0.0, 0.012, 0.024)):
        pts = [polar(ri + 0.02 + off * 0.3, t0 + 0.05 + s * (span - 0.1) / 8, z + 0.018 + off * 0.4 + 0.01 * math.sin(s * 1.7 + k)) for s in range(9)]
        pb.add(tube_path(pts, 0.006, segs=6, smooth_corners=0.03), 'rubber' if k != 1 else 'copper')
    # ── 조종간 2개 (좌석 앞) — 그립 + 트리거
    for sx in (-0.3, 0.3):
        p = Vector((sx, -(ri - 0.1), z + 0.01))
        pb.add(cylinder(0.04, 0.03, kit.Q.seg_s, p, bevel=0.008), 'gunmetal')
        pb.add(place(torus(0.035, 0.008, kit.Q.seg_s, 8), p + Vector((0, 0, 0.032))), 'rubber')
        stick = tube_path([p, p + Vector((0, 0.0, 0.14)), p + Vector((0, 0.03, 0.2))], 0.011, segs=8, smooth_corners=0.03)
        pb.add(stick, 'chrome')
        pb.add(box((0.038, 0.042, 0.075), p + Vector((0, 0.036, 0.232)), bevel=0.016), 'rubber')
        pb.add(box((0.012, 0.01, 0.018), p + Vector((0, 0.008, 0.25)), bevel=0.003), 'nav_red')


def cockpit_floor(pb, r, z, thk=0.04):
    """조종석 바닥 — 격자 판 + 전력 도관(발광) + 좌석 레일 마운트 + 테두리 볼트."""
    pb.add(cylinder(r, thk, kit.Q.seg, (0, 0, z + thk / 2), bevel=0.008), 'steel_dark')
    # 미끄럼 방지 격자 패널 (살짝 돋은 판)
    for gx in (-1, 1):
        g = box((r * 0.55, r * 1.1, 0.008), (gx * r * 0.32, 0.05, z + thk + 0.004), bevel=0.003)
        pb.add(g, 'titanium')
        if kit.Q.detail:
            for k in range(9):
                pb.add(box((r * 0.5, 0.008, 0.004), (gx * r * 0.32, 0.05 - r * 0.5 + k * r * 0.125, z + thk + 0.01)), 'gunmetal')
    # 중앙 전력 도관 (발광 유리 띠 + 크롬 커버)
    pb.add(box((0.06, r * 1.5, 0.014), (0, 0, z + thk + 0.007), bevel=0.004), 'chrome')
    pb.add(box((0.026, r * 1.45, 0.006), (0, 0, z + thk + 0.016)), 'glow_flow')
    # 둘레 도관 링
    pb.add(ring(r * 0.86, 0.024, 0.012, z + thk + 0.006, bevel=0.003), 'chrome')
    pb.add(ring(r * 0.86, 0.01, 0.004, z + thk + 0.014, bevel=0), 'glow_flow')
    bolt_ring_up(pb_bm := kit._tmp(), r * 0.95, z + thk, 24, 0.8)
    pb.add(pb_bm, 'chrome')
    # 하부 보강 리브
    for k in range(6):
        t = TAU * k / 6
        b = box((r * 0.9, 0.025, 0.05), (r * 0.45, 0, -0.025), bevel=0.006)
        bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(t, 3, 'Z'), verts=b.verts)
        bmesh.ops.translate(b, vec=(0, 0, z), verts=b.verts)
        pb.add(b, 'gunmetal')


def rcs_pod(pb, t, r, z, scale=1.0, mat='hull_dark'):
    """방향 조절 추진기 쿼드 — 하우징 + 노즐 3개(위·좌·우) + 볼트. 노즐마다 불꽃 앵커."""
    n = Vector((math.cos(t), math.sin(t), 0))
    tan = Vector((-math.sin(t), math.cos(t), 0))
    c = polar(r + 0.05 * scale, t, z)
    h = box((0.1 * scale, 0.16 * scale, 0.2 * scale), (0, 0, 0), bevel=0.02 * scale)
    m = Matrix.Translation(c) @ Matrix((tan, n, (0, 0, 1))).transposed().to_4x4()
    bmesh.ops.transform(h, matrix=Matrix.Translation(c) @ Matrix(((n.x, tan.x, 0), (n.y, tan.y, 0), (0, 0, 1))).to_4x4(), verts=h.verts)
    pb.add(h, mat)
    dirs = [Vector((0, 0, 1)), tan, -tan, -Vector((0, 0, 1))]
    for k, d in enumerate(dirs):
        p = c + d * (0.1 * scale if abs(d.z) > 0.5 else 0.08 * scale) + n * 0.01
        nz = lathe([(0.012 * scale, 0), (0.016 * scale, 0.01 * scale), (0.026 * scale, 0.045 * scale)], 12)
        place(nz, p, d)
        bm_merge(nz_all := kit._tmp(), nz)
        pb.add(nz_all, 'chrome')
        kit.empty(f'{pb.key}__jet_{int(round(math.degrees(t))) % 360}_{k}', p + d * 0.045 * scale, parent=pb.root, coll=pb.coll,
                  props={'jet': list(d), 'size': 0.05 * scale}, size=0.03)
    for dz in (-0.07, 0.07):
        for dt in (-0.05, 0.05):
            bm = place(hex_bolt(0.008, 0.006), c + n * 0.05 * scale + tan * dt * scale + Vector((0, 0, dz * scale)), n)
            pb.add(bm, 'chrome')


def nav_light(pb, p, nrm, mat):
    """항법등 — 크롬 베이스 + 발광 렌즈 + 광원 앵커."""
    nrm = Vector(nrm).normalized()
    b = cylinder(0.03, 0.02, 16, (0, 0, 0.01), bevel=0.005)
    place(b, p, nrm)
    pb.add(b, 'chrome')
    l = kit._tmp()
    bmesh.ops.create_uvsphere(l, u_segments=12, v_segments=6, radius=0.022)
    bmesh.ops.delete(l, geom=[v for v in l.verts if v.co.z < -1e-4], context='VERTS')
    bmesh.ops.holes_fill(l, edges=l.edges, sides=0)
    bmesh.ops.recalc_face_normals(l, faces=l.faces)
    place(l, p + nrm * 0.02, nrm)
    pb.add(l, mat)
    kit.empty(f'{pb.key}__lamp_{mat}_{len(pb.buckets)}', p + nrm * 0.05, parent=pb.root, coll=pb.coll,
              props={'lamp': mat, 'normal': list(nrm)}, size=0.03)


def light_strip(pb, rfun, z, t0, t1, w=0.012):
    """외장 둘레 발광 띠 — 크롬 채널 안에 매립."""
    r = rfun(z)
    pb.add(shell_patch(lambda zz: r + 0.018, z - w * 1.4, z + w * 1.4, t0, t1, 0.012, bevel=0.003), 'chrome')
    pb.add(shell_patch(lambda zz: r + 0.022, z - w * 0.6, z + w * 0.6, t0 + 0.01, t1 - 0.01, 0.006, bevel=0), 'glow_light')


def decal_anchor(pb, name, p, nrm, w, h, kind):
    kit.empty(f'{pb.key}__decal_{name}', p, parent=pb.root, coll=pb.coll,
              props={'decal': kind, 'w': w, 'h': h, 'normal': list(Vector(nrm).normalized())}, size=0.04)


def wing_detail(pb, wing, pv, normal, sx, line_mat='hull_dark', rivet_mat='chrome', span_fracs=(0.28, 0.52, 0.76), chord_fracs=(0.7,), pitch=0.055):
    """
    날개 표면 디테일 (QA OQ-13: 무디테일 평판) — 실제 날개 표면에 레이캐스트로 붙인다.
      · 시위 방향 패널 라인(돋움선) span_fracs 위치, 양면
      · 스팬 방향 플랩 라인 chord_fracs 위치, 양면
      · 라인을 따라 리벳 열
    wing: 최종 위치의 날개 bmesh, normal: 두께 방향 단위 벡터, sx: 좌(+1)/우(-1)
    """
    from mathutils.bvhtree import BVHTree
    N = Vector(normal).normalized()
    S = Vector((1, 0, 0))
    C = N.cross(S).normalized()
    # FromBMesh 는 이 빌드(5.3)에서 병합 직후 bmesh 에 대해 간헐적으로 크래시 → 다각형 목록으로 만든다
    wing.verts.index_update()
    bvh = BVHTree.FromPolygons([v.co.copy() for v in wing.verts], [[v.index for v in f.verts] for f in wing.faces if len(f.verts) >= 3], epsilon=0.0)
    us = [v.co.dot(S) for v in wing.verts]
    vs = [v.co.dot(C) for v in wing.verts]
    ns = [v.co.dot(N) for v in wing.verts]
    u0, u1 = min(us), max(us)
    v0, v1 = min(vs), max(vs)
    nc = (min(ns) + max(ns)) / 2
    far = (max(ns) - min(ns)) + 0.2

    def hit(u, v, side):
        o = S * u + C * v + N * (nc + side * far)
        r = bvh.ray_cast(o, -N * side, far * 2)
        if r[0] is None:
            return None
        n = r[1] if r[1].dot(N * side) > 0 else -r[1]
        return r[0], n

    lines = kit._tmp()
    rivs = kit._tmp()

    def emit(samples, side):
        run = []
        for h in samples:
            if h is not None and (not run or (h[0] - run[-1][0]).length > 0.006):
                run.append(h)
        if len(run) < 3:
            return
        pts = [p + n * 0.0026 for (p, n) in run]
        bm_merge(lines, tube_path(pts, 0.0026, segs=5))
        acc = 0.0
        for i in range(1, len(run)):
            acc += (run[i][0] - run[i - 1][0]).length
            if acc >= pitch:
                acc = 0.0
                p, n = run[i]
                rv = rivet(0.0042)
                place(rv, p + n * 0.0008, n)
                bm_merge(rivs, rv)

    span = u1 - u0
    for f in span_fracs:
        u = u0 + span * f if sx > 0 else u1 - span * f
        for side in (1, -1):
            hs = [hit(u, v0 + (v1 - v0) * k / 60, side) for k in range(61)]
            idx = [i for i, h in enumerate(hs) if h is not None]
            if not idx:
                continue
            a, b = idx[0], idx[-1]
            trim = max(1, (b - a) // 18)
            emit(hs[a + trim:b - trim + 1], side)
    for f in chord_fracs:
        for side in (1, -1):
            hs = []
            for k in range(41):
                u = u0 + span * (0.06 + 0.82 * k / 40) if sx > 0 else u1 - span * (0.06 + 0.82 * k / 40)
                col = [hit(u, v0 + (v1 - v0) * j / 50, side) for j in range(51)]
                idx = [i for i, h in enumerate(col) if h is not None]
                if not idx:
                    hs.append(None)
                    continue
                # 표본 칸에 맞춰 고르면(테이퍼 날개) 칸이 바뀔 때마다 1~2cm 계단 → 지그재그 선. 정확한 시위 위치로 다시 쏜다
                # 표본 칸에 맞춰 고르면(테이퍼 날개) 칸이 바뀔 때마다 1~2cm 계단 → 지그재그 선.
                # 앞·뒤 가장자리를 이분 탐색으로 정확히 찾고 그 사이 비율 위치에 다시 쏜다
                def edge(i_in, i_out):
                    a_, b_ = v0 + (v1 - v0) * i_in / 50, v0 + (v1 - v0) * i_out / 50
                    for _ in range(10):
                        m_ = (a_ + b_) / 2
                        if hit(u, m_, side) is not None:
                            a_ = m_
                        else:
                            b_ = m_
                    return a_
                va = edge(idx[0], idx[0] - 1) if idx[0] > 0 else v0
                vb = edge(idx[-1], idx[-1] + 1) if idx[-1] < 50 else v1
                hs.append(hit(u, va + (vb - va) * f, side))
            emit(hs, side)
    pb.add(lines, line_mat, pv)
    pb.add(rivs, rivet_mat, pv)
