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


def dashboard(pb, r, z, t0, t1, screens=3, depth=0.22, height=0.26):
    """
    곡면 계기판 — 정면 섹터(t0..t1)를 따라 굽은 콘솔 + 화면(screen) + 토글·다이얼 + 조종간 2개.
    화면마다 데칼 앵커(decal_screen_i) → 런타임 캔버스로 부팅·진단 화면을 그린다.
    """
    rf = lambda zz: r
    body = shell_patch(lambda zz: r - (zz - z) * 0.45, z, z + height, t0, t1, depth, bevel=0.012)
    pb.add(body, 'gunmetal')
    top = shell_patch(lambda zz: r - height * 0.45 + 0.01, z + height - 0.005, z + height + 0.02, t0 - 0.02, t1 + 0.02, depth + 0.04, bevel=0.008)
    pb.add(top, 'hull_dark')
    span = t1 - t0
    for i in range(screens):
        tc = t0 + span * (i + 0.5) / screens
        w = span / screens * 0.78
        sr = r - depth - 0.004
        # 화면 베젤 + 화면 (안쪽을 향하는 곡면)
        bez = shell_patch(lambda zz: sr + (zz - z) * 0.2, z + 0.05, z + height - 0.03, tc - w / 2, tc + w / 2, 0.012, bevel=0.003)
        pb.add(bez, 'steel_dark')
        scr = shell_patch(lambda zz: sr - 0.006 + (zz - z) * 0.2, z + 0.065, z + height - 0.045, tc - w / 2 + 0.03, tc + w / 2 - 0.03, 0.004, bevel=0)
        pb.add(scr, 'screen')
        mid_z = z + height * 0.5
        kit.empty(f'{pb.key}__decal_screen_{i}', polar(sr - 0.012 + (mid_z - z) * 0.2, tc, mid_z), parent=pb.root, coll=pb.coll,
                  props={'decal': f'screen_{i}', 'w': (sr) * (w - 0.06), 'h': height - 0.11, 'normal': list(-Vector((math.cos(tc), math.sin(tc), 0)))}, size=0.04)
    # 토글 스위치 열 / 상태 표시등
    nt = 10 if kit.Q.detail else 6
    for k in range(nt):
        tc = t0 + span * (k + 0.5) / nt
        p = polar(r - depth * 0.6, tc, z + height + 0.025)
        pb.add(cylinder(0.008, 0.012, 8, p), 'chrome')
        pb.add(cylinder(0.006, 0.006, 8, p + Vector((0, 0, 0.012))), 'nav_green' if k % 3 else 'glow_light')
    # 조종간 2개 (좌석 앞)
    for sx in (-0.32, 0.32):
        p = Vector((sx, -(r - depth - 0.12), z + 0.02))
        pb.add(cylinder(0.035, 0.03, kit.Q.seg_s, p, bevel=0.006), 'gunmetal')
        stick = tube_path([p, p + Vector((0, 0.0, 0.14)), p + Vector((0, 0.03, 0.2))], 0.012, segs=8, smooth_corners=0.03)
        pb.add(stick, 'chrome')
        pb.add(box((0.04, 0.04, 0.06), p + Vector((0, 0.035, 0.22)), bevel=0.015), 'rubber')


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
