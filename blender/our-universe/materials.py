"""
PBR 재질 — 논리 이름 기반. 디자인 팔레트가 색·금속성·거칠기를 정한다.
three.js 런타임도 같은 이름으로 재질을 교체(커스터마이징)하므로 이름은 계약(contract)이다.

브러시드 금속: Blender 렌더용으로 원통 방향 이방성 + 미세 노이즈 범프.
"""
import bpy

# name: (base_rgb, metallic, roughness, extras)
PALETTES = {
    # A · 스테인리스 — 스타십에서 영감을 받은 브러시드 스테인리스, 크롬, 아이보리 + 로즈골드 포인트
    'A': {
        'hull': ((0.80, 0.76, 0.70), 0.92, 0.44, {'aniso': 0.3, 'brush': 1}),   # 웜 새틴 스테인리스
        'hull_dark': ((0.035, 0.032, 0.03), 0.3, 0.55, {}),                       # 블랙 내열 타일
        'accent': ((0.88, 0.52, 0.42), 1.0, 0.2, {}),            # 로즈골드
        'ivory': ((0.86, 0.83, 0.76), 0.0, 0.42, {'coat': 0.35}),
    },
    # B · 레트로 퓨처 — 아이보리 에나멜 + 샴페인 골드 + 크롬
    'B': {
        'hull': ((0.80, 0.74, 0.62), 0.0, 0.3, {'coat': 0.7}),
        'hull_dark': ((0.55, 0.50, 0.42), 1.0, 0.3, {}),
        'accent': ((0.80, 0.64, 0.42), 1.0, 0.24, {}),           # 샴페인 골드
        'ivory': ((0.78, 0.72, 0.60), 0.0, 0.32, {'coat': 0.7}),
    },
    # C · 탐사선 — 티타늄 + 다크 실버 + 웜화이트 표시등
    'C': {
        'hull': ((0.66, 0.63, 0.58), 0.85, 0.36, {'aniso': 0.3, 'brush': 1}),   # 웜 티타늄
        'hull_dark': ((0.045, 0.055, 0.075), 0.7, 0.4, {}),                       # 네이비 그래파이트
        'accent': ((0.85, 0.62, 0.30), 1.0, 0.32, {}),           # 골드 포일
        'ivory': ((0.86, 0.83, 0.77), 0.0, 0.45, {}),
    },
}

COMMON = {
    'chrome': ((0.92, 0.92, 0.93), 1.0, 0.06, {}),
    'titanium': ((0.50, 0.50, 0.53), 1.0, 0.3, {'aniso': 0.3, 'brush': 1}),
    'steel_dark': ((0.22, 0.22, 0.24), 1.0, 0.45, {}),
    'gunmetal': ((0.12, 0.12, 0.13), 1.0, 0.35, {}),
    'gold': ((0.95, 0.72, 0.52), 1.0, 0.18, {}),
    'copper': ((0.86, 0.48, 0.32), 1.0, 0.25, {}),
    'rubber': ((0.03, 0.03, 0.035), 0.0, 0.8, {}),
    'ceramic': ((0.022, 0.022, 0.025), 0.0, 0.55, {}),           # 내열 타일
    'seat': ((0.45, 0.30, 0.22), 0.0, 0.55, {'sheen': 0.6}),  # 가죽 좌석
    'fabric': ((0.20, 0.20, 0.22), 0.0, 0.85, {'sheen': 0.5}),
    'glass': ((0.85, 0.92, 0.98), 0.0, 0.03, {'glass': 1}),
    'glow_engine': ((1.0, 0.55, 0.25), 0.0, 0.4, {'emit': 6.0}),
    'glow_light': ((1.0, 0.92, 0.80), 0.0, 0.4, {'emit': 4.0}),
    'glow_flow': ((0.55, 0.80, 1.0), 0.0, 0.4, {'emit': 2.0}),
    'screen': ((0.25, 0.55, 0.65), 0.0, 0.2, {'emit': 1.5}),
    'nav_red': ((1.0, 0.12, 0.08), 0.0, 0.3, {'emit': 3.0}),
    'nav_green': ((0.1, 1.0, 0.35), 0.0, 0.3, {'emit': 3.0}),
    'emblem': ((0.80, 0.78, 0.74), 1.0, 0.35, {}),
    'solar': ((0.04, 0.06, 0.12), 0.6, 0.18, {'cells': 1}),
    'hologram': ((0.45, 0.75, 1.0), 0.0, 0.5, {'emit': 1.2}),
}

_current = {'design': 'A'}
RENDER_NODES = True  # False = glTF 내보내기용(노드 텍스처 없이 기본값만)


def use_design(design):
    _current['design'] = design


def spec(name):
    pal = PALETTES[_current['design']]
    if name in pal:
        return pal[name]
    return COMMON.get(name, ((0.6, 0.6, 0.6), 0.0, 0.5, {}))


def make_material(name):
    rgb, metal, rough, ex = spec(name)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    # glTF 내보내기 호환: Principled BSDF 의 기본 입력만 사용하면 metal/rough 가 그대로 나간다
    if ex.get('aniso'):
        try:
            bsdf.inputs['Anisotropic'].default_value = ex['aniso']
        except KeyError:
            pass
    if ex.get('coat'):
        bsdf.inputs['Coat Weight'].default_value = ex['coat']
        bsdf.inputs['Coat Roughness'].default_value = 0.08
    if ex.get('sheen'):
        bsdf.inputs['Sheen Weight'].default_value = ex['sheen']
    if ex.get('emit'):
        bsdf.inputs['Emission Color'].default_value = (*rgb, 1)
        bsdf.inputs['Emission Strength'].default_value = ex['emit']
    if ex.get('glass'):
        bsdf.inputs['Transmission Weight'].default_value = 1.0
        bsdf.inputs['IOR'].default_value = 1.45
        if hasattr(m, 'surface_render_method'):
            m.surface_render_method = 'DITHERED'
        try:
            bsdf.inputs['Alpha'].default_value = 0.35
        except KeyError:
            pass
    if RENDER_NODES and (ex.get('brush') or ex.get('cells') or (metal > 0.5 and rough > 0.2)):
        # 미세 표면 디테일: 브러시드(한 방향으로 늘린 노이즈) 범프 + 거칠기 변화 — 렌더 전용
        tex = nt.nodes.new('ShaderNodeTexNoise')
        tex.inputs['Scale'].default_value = 220.0 if ex.get('brush') else 60.0
        tex.inputs['Detail'].default_value = 6.0
        mapping = nt.nodes.new('ShaderNodeMapping')
        coord = nt.nodes.new('ShaderNodeTexCoord')
        mapping.inputs['Scale'].default_value = (1.0, 1.0, 0.04) if ex.get('brush') else (1, 1, 1)
        nt.links.new(coord.outputs['Object'], mapping.inputs['Vector'])
        nt.links.new(mapping.outputs['Vector'], tex.inputs['Vector'])
        bump = nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.035
        nt.links.new(tex.outputs['Fac'], bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
        ramp = nt.nodes.new('ShaderNodeMapRange')
        ramp.inputs['To Min'].default_value = rough * 0.8
        ramp.inputs['To Max'].default_value = rough * 1.25
        nt.links.new(tex.outputs['Fac'], ramp.inputs['Value'])
        nt.links.new(ramp.outputs['Result'], bsdf.inputs['Roughness'])
    if RENDER_NODES and ex.get('cells'):
        # 태양전지 셀 격자 — 렌더 전용 (웹에서는 캔버스 텍스처로 재현)
        brick = nt.nodes.new('ShaderNodeTexBrick')
        brick.offset = 0.0
        brick.inputs['Scale'].default_value = 26.0
        brick.inputs['Mortar Size'].default_value = 0.02
        brick.inputs['Color1'].default_value = (*rgb, 1)
        brick.inputs['Color2'].default_value = (rgb[0] * 1.3, rgb[1] * 1.3, rgb[2] * 1.5, 1)
        brick.inputs['Mortar'].default_value = (0.7, 0.7, 0.72, 1)
        nt.links.new(brick.outputs['Color'], bsdf.inputs['Base Color'])
    m.diffuse_color = (*rgb, 1)
    m.metallic = metal
    m.roughness = rough
    return m
