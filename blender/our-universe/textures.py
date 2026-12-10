"""
우리의 우주 — 우주 환경 텍스처 빌드 (재현 가능, 시스템 Python + numpy + Pillow)

  python blender/our-universe/textures.py <원본 폴더>

원본 폴더: Solar System Scope 텍스처(CC BY 4.0, https://www.solarsystemscope.com/textures/) 2k 세트 + 8k 은하수.
산출물: public/our-universe/space/*.webp (hi / mobile 두 벌)
  - sky_{hi,mobile}.webp        은하수(톤 보정) + 색온도별 별 + 옅은 성운 — 등장방형 스카이박스
  - <planet>_{hi,mobile}.webp   지구(낮·밤·구름·바다 마스크), 달, 화성, 목성, 토성(+고리), 천왕성, 해왕성
  - newworld_{hi,mobile}.webp   365편 새 행성 (절차적 생성, 자체 제작)
  - regolith_*.webp / sand_*.webp  달·화성 지면 근접 디테일 (타일링 알베도+노멀, 자체 생성)
"""
import os, sys, math
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'public', 'our-universe', 'space')
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'tex_src')
rng = np.random.default_rng(20261211)


def save(img, name, hi, mobile, quality=86, alpha=False):
    os.makedirs(OUT, exist_ok=True)
    im = img if isinstance(img, Image.Image) else Image.fromarray(img)
    for tag, size in (('hi', hi), ('mobile', mobile)):
        r = im.resize(size, Image.LANCZOS)
        r.save(os.path.join(OUT, f'{name}_{tag}.webp'), quality=quality, method=6, lossless=False, exact=alpha)
    print('wrote', name)


def to8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def srgb_to_lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(a):
    a = np.clip(a, 0, None)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


# ───────────────────────── 노이즈 ─────────────────────────
def fft_noise(h, w, beta=2.0, seed=0):
    """타일링되는 1/f^beta 노이즈 (FFT) → 0..1"""
    r = np.random.default_rng(seed)
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1
    spec = (r.normal(size=(h, w)) + 1j * r.normal(size=(h, w))) / f ** (beta / 2)
    spec[0, 0] = 0
    n = np.real(np.fft.ifft2(spec))
    n = (n - n.min()) / (n.max() - n.min())
    return n


def sphere_dirs(h, w):
    lat = (0.5 - (np.arange(h) + 0.5) / h) * math.pi
    lon = ((np.arange(w) + 0.5) / w) * 2 * math.pi - math.pi
    la, lo = np.meshgrid(lat, lon, indexing='ij')
    return np.cos(la) * np.cos(lo), np.sin(la), np.cos(la) * np.sin(lo), la


def value3(x, y, z, seed, freq):
    """3D 값 노이즈 (구면에서 이음새 없음)"""
    r = np.random.default_rng(seed)
    perm = r.permutation(256)
    perm = np.concatenate([perm, perm])
    vals = r.random(256)
    X, Y, Z = x * freq, y * freq, z * freq
    xi, yi, zi = np.floor(X).astype(int), np.floor(Y).astype(int), np.floor(Z).astype(int)
    xf, yf, zf = X - xi, Y - yi, Z - zi
    u, v, w = [t * t * (3 - 2 * t) for t in (xf, yf, zf)]

    def h(i, j, k):
        return vals[perm[(perm[(perm[i & 255] + j) & 255] + k) & 255]]
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                wgt = (u if dx else 1 - u) * (v if dy else 1 - v) * (w if dz else 1 - w)
                out = out + wgt * h(xi + dx, yi + dy, zi + dz)
    return out


def fbm3(x, y, z, seed, base=2.0, octaves=6, gain=0.5):
    s, a, tot = 0, 1.0, 0
    f = base
    for o in range(octaves):
        s = s + a * value3(x, y, z, seed + o * 17, f)
        tot += a
        a *= gain
        f *= 2.03
    return s / tot


# ───────────────────────── 하늘 ─────────────────────────
def build_sky():
    src = Image.open(os.path.join(SRC, '8k_stars_milky_way.jpg')).convert('RGB').resize((4096, 2048), Image.LANCZOS)
    a = srgb_to_lin(np.asarray(src).astype(np.float32) / 255)
    H, W = a.shape[:2]
    # 1) 은하수 톤: 검정은 검정으로 두고 띠만 은은하게 끌어올림 (과한 네온 금지)
    lum = a.mean(axis=2, keepdims=True)
    lifted = a * 2.6 / (1 + lum * 1.2)
    lifted = np.clip(lifted - 0.0015, 0, None)
    # 살짝 따뜻한 쪽으로 (온기 톤과 어울리도록), 채도는 낮춤
    grey = lifted.mean(axis=2, keepdims=True)
    lifted = grey + (lifted - grey) * 0.7
    lifted *= np.array([1.04, 1.0, 0.96])
    # 2) 옅은 성운: 구면 fbm, 띠 근처에서만, 저채도 (붉은 H-alpha · 청록 반사 성운)
    x, y, z, la = sphere_dirs(H // 4, W // 4)
    n1 = fbm3(x, y, z, 11, 2.2, 6)
    n2 = fbm3(x + 3.1, y, z, 29, 3.0, 5)
    band = Image.fromarray(to8(grey[..., 0] / max(1e-6, grey.max()))).resize((W // 4, H // 4), Image.BILINEAR)
    band = np.asarray(band).astype(np.float32) / 255
    band = np.clip(band * 6, 0, 1) ** 0.6
    m1 = np.clip((n1 - 0.56) * 5, 0, 1) ** 2 * band
    m2 = np.clip((n2 - 0.6) * 5, 0, 1) ** 2 * band
    neb = m1[..., None] * np.array([0.030, 0.010, 0.012]) + m2[..., None] * np.array([0.006, 0.014, 0.020])
    neb = np.asarray(Image.fromarray(to8(neb / 0.04)).resize((W, H), Image.BICUBIC)).astype(np.float32) / 255 * 0.04
    img = lifted + neb
    # 3) 색온도별 별 (멱법칙 밝기, 극지방 가로 늘어짐 보정)
    n = 26000
    u = rng.random(n)
    lat = np.arcsin(2 * rng.random(n) - 1)
    lon = rng.random(n) * 2 * math.pi
    py = ((0.5 - lat / math.pi) * H)
    px = (lon / (2 * math.pi) * W)
    mag = rng.pareto(2.1, n) + 1
    b = np.clip(0.0045 * mag ** 1.3, 0, 0.9)
    temp = rng.choice([3200, 4200, 5200, 5800, 6800, 8500, 11000], n, p=[0.12, 0.18, 0.2, 0.18, 0.15, 0.11, 0.06])
    def kelvin(t):
        t = t / 100
        r = np.where(t <= 66, 1.0, np.clip(1.292936 * (t - 60) ** -0.1332047, 0, 1))
        g = np.where(t <= 66, np.clip(0.390081 * np.log(t) - 0.631841, 0, 1), np.clip(1.129891 * np.maximum(t - 60, 1) ** -0.0755148, 0, 1))
        bl = np.where(t >= 66, 1.0, np.where(t <= 19, 0.0, np.clip(0.543207 * np.log(t - 10) - 1.196254, 0, 1)))
        c = np.stack([r, g, bl], -1)
        return c / c.max(axis=1, keepdims=True)
    col = kelvin(temp.astype(np.float64)) * 0.65 + 0.35
    for i in range(n):
        s = 0.5 + min(0.75, b[i] * 1.1)
        sx = s / max(0.08, math.cos(lat[i]))
        r = int(math.ceil(2.5 * max(s, 1)))
        rx = int(min(40, math.ceil(2.5 * sx)))
        cy, cx = py[i], px[i]
        ys = np.arange(int(cy) - r, int(cy) + r + 1)
        xs = np.arange(int(cx) - rx, int(cx) + rx + 1)
        ys = ys[(ys >= 0) & (ys < H)]
        if len(ys) == 0:
            continue
        g = np.exp(-(((ys[:, None] + 0.5 - cy) / s) ** 2 + ((xs[None, :] + 0.5 - cx) / sx) ** 2) / 2)
        img[ys[:, None], xs[None, :] % W] += g[..., None] * col[i] * b[i]
    out = lin_to_srgb(img / (1 + img * 0.15))
    save(to8(out), 'sky', (4096, 2048), (2048, 1024), quality=88)


# ───────────────────────── 행성 ─────────────────────────
def build_planets():
    def load(f):
        return Image.open(os.path.join(SRC, f)).convert('RGB')
    save(load('2k_earth_daymap.jpg'), 'earth_day', (2048, 1024), (1024, 512))
    save(load('2k_earth_nightmap.jpg'), 'earth_night', (2048, 1024), (1024, 512))
    save(load('2k_earth_clouds.jpg').convert('L'), 'earth_clouds', (2048, 1024), (1024, 512))
    spec = Image.open(os.path.join(SRC, '2k_earth_specular_map.tif')).convert('L')
    save(spec, 'earth_water', (1024, 512), (512, 256))
    for f, name in (('2k_moon.jpg', 'moon'), ('2k_mars.jpg', 'mars'), ('2k_jupiter.jpg', 'jupiter'), ('2k_saturn.jpg', 'saturn'),
                    ('2k_uranus.jpg', 'uranus'), ('2k_neptune.jpg', 'neptune')):
        save(load(f), name, (2048, 1024), (1024, 512))
    ring = Image.open(os.path.join(SRC, '2k_saturn_ring_alpha.png')).convert('RGBA')
    save(ring, 'saturn_ring', (2048, 64), (1024, 32), alpha=True)


# ───────────────────────── 새 행성 (자체 생성) ─────────────────────────
def build_newworld():
    H, W = 512, 1024
    x, y, z, la = sphere_dirs(H, W)
    cont = fbm3(x, y, z, 101, 1.6, 7)
    detail = fbm3(x, y, z, 202, 8.0, 4)
    h = cont + (detail - 0.5) * 0.12
    sea = 0.5
    land = np.clip((h - sea) / 0.25, 0, 1)
    ocean_deep = np.array([0.03, 0.12, 0.18])
    ocean_shallow = np.array([0.10, 0.42, 0.45])
    shore = np.array([0.86, 0.74, 0.58])
    meadow = np.array([0.36, 0.52, 0.40])     # 청록빛 초원
    bloom = np.array([0.78, 0.52, 0.55])      # 장밋빛 꽃 평원
    stone = np.array([0.62, 0.58, 0.55])
    snow = np.array([0.95, 0.94, 0.92])
    wv = np.clip((h - (sea - 0.12)) / 0.12, 0, 1)
    col = ocean_deep * (1 - wv[..., None]) + ocean_shallow * wv[..., None]
    veg = fbm3(x + 5, y, z, 303, 4.0, 5)
    landcol = np.where((land < 0.06)[..., None], shore, np.where((veg > 0.52)[..., None], bloom, meadow))
    landcol = landcol * (1 - np.clip((land - 0.55) / 0.4, 0, 1)[..., None]) + stone * np.clip((land - 0.55) / 0.4, 0, 1)[..., None]
    polar = np.clip((np.abs(la) - 1.15) / 0.2, 0, 1)
    landcol = landcol * (1 - polar[..., None]) + snow * polar[..., None]
    img = np.where((h > sea)[..., None], landcol, col)
    img = img * (0.9 + 0.2 * detail[..., None])
    save(to8(img), 'newworld', (2048, 1024), (1024, 512))
    # 구름 (알파)
    c = fbm3(x * 1.3, y * 1.6, z * 1.3, 404, 3.0, 6)
    cl = np.clip((c - 0.52) * 3.2, 0, 1) ** 1.3
    save(to8(cl), 'newworld_clouds', (2048, 1024), (1024, 512))


# ───────────────────────── 지면 디테일 (타일링) ─────────────────────────
def ground(name, palette, crater_n, seed, dune=False):
    N = 1024
    hgt = fft_noise(N, N, 2.4, seed) * 0.7 + fft_noise(N, N, 1.6, seed + 1) * 0.3
    if dune:
        yy, xx = np.mgrid[0:N, 0:N] / N
        warp = fft_noise(N, N, 3.0, seed + 5)
        hgt = hgt * 0.7 + 0.3 * (0.5 + 0.5 * np.sin((xx * 9 + yy * 3 + warp * 2.5) * 2 * math.pi)) * 0.6
    r = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:N, 0:N]
    for _ in range(crater_n):
        cx, cy = r.random() * N, r.random() * N
        rad = r.pareto(2.2) * 6 + 4
        rad = min(rad, 120)
        dx = (xx - cx + N / 2) % N - N / 2
        dy = (yy - cy + N / 2) % N - N / 2
        d = np.sqrt(dx * dx + dy * dy) / rad
        bowl = np.where(d < 1, (d * d - 1) * 0.35, 0)
        rim = np.exp(-((d - 1.0) / 0.22) ** 2) * 0.12
        hgt += (bowl + rim) * min(1, rad / 40) * 0.6
    hgt = (hgt - hgt.min()) / (hgt.max() - hgt.min())
    # 노멀 (타일링 차분)
    gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 6
    gy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 6
    nrm = np.stack([-gx, gy, np.ones_like(gx)], -1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    fine = fft_noise(N, N, 1.2, seed + 9)
    t = np.clip(hgt * 0.7 + fine * 0.3, 0, 1)
    c0, c1, c2 = [np.array(p) for p in palette]
    alb = np.where((t < 0.5)[..., None], c0 + (c1 - c0) * (t / 0.5)[..., None], c1 + (c2 - c1) * ((t - 0.5) / 0.5)[..., None])
    alb *= (0.85 + 0.3 * fine)[..., None]
    save(to8(alb), f'{name}_albedo', (1024, 1024), (512, 512))
    save(to8(nrm * 0.5 + 0.5), f'{name}_normal', (1024, 1024), (512, 512), quality=90)


if __name__ == '__main__':
    which = sys.argv[2:] or ['sky', 'planets', 'newworld', 'ground']
    if 'planets' in which:
        build_planets()
    if 'newworld' in which:
        build_newworld()
    if 'ground' in which:
        ground('regolith', [(0.20, 0.20, 0.21), (0.42, 0.41, 0.40), (0.62, 0.61, 0.59)], 260, 7)
        ground('sand', [(0.40, 0.22, 0.13), (0.58, 0.34, 0.21), (0.72, 0.50, 0.36)], 40, 13, dune=True)
    if 'sky' in which:
        build_sky()
