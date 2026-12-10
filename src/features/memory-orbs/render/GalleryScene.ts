import * as THREE from 'three';
import { ORB_DESIGN_IDS, type OrbDesignId, type OrbTuning, tuningOf } from '../designs';
import { ORB_MOODS, orbLook, type OrbMood } from '../palette';
import { applyTuning, createOrbUniforms, setBackdrop, type OrbBackdrop, type OrbUniforms } from './orbMaterial';
import { OrbField } from './OrbField';
import { HeroOrb, type PhotoMode } from './HeroOrb';

export type GalleryLayout = 'compare' | 'moods' | 'siblings' | 'single';

/**
 * [프리뷰 전용] 디자인 비교 갤러리
 * - compare: 같은 감정 · 같은 기록 · 같은 사진 · 같은 조명의 C1/C2/C3 을 나란히 (고품질, 꺼낸 상태)
 * - moods: 실제 감정 스탬프 8종 × C1/C2/C3 (병 속 크기 · 병 속 사진 투영)
 * - siblings: 같은 감정, 다른 기록 8개 (고유성 확인)
 * - single: 현재 디자인 1개 확대 · 자유 회전
 */
export class OrbGalleryScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  readonly uniforms: Record<OrbDesignId, OrbUniforms>;
  private heroes: Record<OrbDesignId, HeroOrb>;
  private fields: Record<OrbDesignId, OrbField>;
  private layout: GalleryLayout = 'compare';
  private mood: OrbMood = 'flutter';
  private design: OrbDesignId = 'C3';
  private photo: { tex: THREE.Texture; aspect: number; mode: PhotoMode } | null = null;
  private recordId = 'diary_preview_0001';
  private rot = new THREE.Quaternion();
  private spin = new THREE.Vector2();
  private time = 0;
  paused = false;
  private raf = 0;
  private last = 0;
  private width = 1;
  private height = 1;
  onFrame?: (dtMs: number) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.uniforms = Object.fromEntries(ORB_DESIGN_IDS.map((id) => [id, createOrbUniforms(tuningOf(id))])) as Record<OrbDesignId, OrbUniforms>;
    this.heroes = {} as Record<OrbDesignId, HeroOrb>;
    this.fields = {} as Record<OrbDesignId, OrbField>;
    for (const id of ORB_DESIGN_IDS) {
      const h = new HeroOrb(this.uniforms[id]);
      h.material.depthTest = true;
      h.addTo(this.scene);
      this.heroes[id] = h;
      const f = new OrbField(this.uniforms[id], 8);
      this.uniforms[id].uMaxSteps.value = 28;
      this.scene.add(f.mesh);
      this.fields[id] = f;
    }
    this.camera.position.set(0, 0, 10);
    this.camera.lookAt(0, 0, 0);
    this.rebuild();
  }

  setLayout(l: GalleryLayout) {
    this.layout = l;
    this.rebuild();
  }
  setMood(m: OrbMood) {
    this.mood = m;
    this.rebuild();
  }
  setDesign(d: OrbDesignId) {
    this.design = d;
    this.rebuild();
  }
  setRecordId(id: string) {
    this.recordId = id;
    this.rebuild();
  }
  setBackdrop(b: OrbBackdrop) {
    for (const id of ORB_DESIGN_IDS) setBackdrop(this.uniforms[id], b);
  }
  setTuning(id: OrbDesignId, t: OrbTuning) {
    applyTuning(this.uniforms[id], t);
  }
  /** 조명 방위각 · 고도 (도) */
  setLight(azimuthDeg: number, elevationDeg: number) {
    const az = THREE.MathUtils.degToRad(azimuthDeg);
    const el = THREE.MathUtils.degToRad(elevationDeg);
    const d = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
    for (const id of ORB_DESIGN_IDS) (this.uniforms[id].uLightDir.value as THREE.Vector3).copy(d);
  }
  /** 같은 사진을 모든 디자인에 (꺼낸 구슬 = 원본, 병 속 구슬 = 같은 텍스처를 투영 강도만 낮게) */
  setPhoto(tex: THREE.Texture | null, aspect: number, mode: PhotoMode) {
    this.photo = tex ? { tex, aspect, mode } : null;
    this.applyPhoto();
  }
  private applyPhoto() {
    const p = this.photo;
    for (const id of ORB_DESIGN_IDS) {
      this.heroes[id].setPhoto(p?.tex ?? null, p?.aspect ?? 1, p?.mode ?? 'C');
      if (p) this.uniforms[id].uPhoto.value = p.tex;
      const f = this.fields[id];
      for (let i = 0; i < f.count; i++) f.setPhoto(i, p ? [0, 0, 1, 1] : null, p?.aspect ?? 1);
    }
  }
  setReveal(v: number) {
    for (const id of ORB_DESIGN_IDS) this.heroes[id].reveal = v;
  }
  /** 손가락 드래그 회전 (px) */
  drag(dx: number, dy: number) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(dy * 0.008, dx * 0.008, 0, 'XYZ'));
    this.rot.premultiply(q);
    this.spin.set(dx, dy);
  }
  resetRotation() {
    this.rot.identity();
    this.spin.set(0, 0);
  }

  private rebuild() {
    for (const id of ORB_DESIGN_IDS) {
      this.heroes[id].setVisible(false);
      this.fields[id].mesh.visible = false;
    }
    const look = orbLook(this.recordId, this.mood);
    if (this.layout === 'compare') {
      ORB_DESIGN_IDS.forEach((id) => {
        const h = this.heroes[id];
        h.setLook(look, false);
        h.setVisible(true);
      });
    } else if (this.layout === 'single') {
      const h = this.heroes[this.design];
      h.setLook(look, false);
      h.setVisible(true);
    } else if (this.layout === 'moods') {
      ORB_DESIGN_IDS.forEach((id) => {
        const f = this.fields[id];
        f.setLooks(ORB_MOODS.map((m) => orbLook(this.recordId, m)));
        f.mesh.visible = true;
      });
    } else {
      const f = this.fields[this.design];
      f.setLooks(Array.from({ length: 8 }, (_, i) => orbLook(`${this.recordId}_${i}`, this.mood)));
      f.mesh.visible = true;
    }
    this.applyPhoto();
    this.place();
  }

  /** 화면 비율에 맞춘 배치 (세로 모바일 · 가로 데스크톱) */
  private place() {
    const aspect = this.width / this.height;
    const portrait = aspect < 1;
    const viewH = 2 * this.camera.position.z * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const viewW = viewH * aspect;
    const m = new THREE.Matrix4();
    const s = new THREE.Vector3();
    if (this.layout === 'compare') {
      ORB_DESIGN_IDS.forEach((id, i) => {
        const h = this.heroes[id];
        if (portrait) {
          h.radius = Math.min(viewW * 0.3, viewH * 0.14);
          h.position.set(0, (1 - i) * viewH * 0.31, 0);
        } else {
          h.radius = Math.min(viewW * 0.13, viewH * 0.27);
          h.position.set((i - 1) * viewW * 0.32, 0.05 * viewH, 0);
        }
      });
    } else if (this.layout === 'single') {
      const h = this.heroes[this.design];
      h.radius = Math.min(viewW, viewH) * 0.36;
      h.position.set(0, 0.04 * viewH, 0);
    } else if (this.layout === 'moods') {
      ORB_DESIGN_IDS.forEach((id, row) => {
        const f = this.fields[id];
        for (let i = 0; i < 8; i++) {
          let x: number, y: number, r: number;
          if (portrait) {
            // 3열(디자인) × 8행(감정)
            r = Math.min(viewW * 0.12, viewH * 0.045);
            x = (row - 1) * viewW * 0.3;
            y = (3.5 - i) * viewH * 0.112;
          } else {
            r = Math.min(viewW * 0.042, viewH * 0.11);
            x = (i - 3.5) * viewW * 0.118;
            y = (1 - row) * viewH * 0.3;
          }
          m.compose(new THREE.Vector3(x, y, 0), this.rot, s.setScalar(r));
          f.setMatrix(i, m);
        }
        f.commitMatrices();
      });
    } else {
      const f = this.fields[this.design];
      for (let i = 0; i < 8; i++) {
        const col = portrait ? i % 2 : i % 4;
        const row = portrait ? Math.floor(i / 2) : Math.floor(i / 4);
        const cols = portrait ? 2 : 4;
        const rows = portrait ? 4 : 2;
        const r = Math.min(viewW / cols, viewH / rows) * 0.36;
        const x = (col - (cols - 1) / 2) * (viewW / cols) * 0.95;
        const y = ((rows - 1) / 2 - row) * (viewH / rows) * 0.92;
        m.compose(new THREE.Vector3(x, y, 0), this.rot, s.setScalar(r));
        f.setMatrix(i, m);
      }
      f.commitMatrices();
    }
  }

  resize(w: number, h: number, dpr: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    const px = (this.height * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    for (const id of ORB_DESIGN_IDS) this.uniforms[id].uPx.value = px;
    this.place();
  }

  start() {
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0.016;
      this.last = t;
      this.frame(dt);
      this.onFrame?.(dt * 1000);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** 한 프레임 (스크린샷 · 테스트에서 직접 호출 가능) */
  frame(dt: number) {
    if (!this.paused) this.time += dt;
    // 드래그 관성
    if (this.spin.lengthSq() > 0.01) {
      this.spin.multiplyScalar(0.92);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.spin.y * 0.004, this.spin.x * 0.004, 0));
      this.rot.premultiply(q);
    }
    for (const id of ORB_DESIGN_IDS) {
      this.uniforms[id].uTime.value = this.time;
      const h = this.heroes[id];
      h.quaternion.copy(this.rot);
      h.setTilt(this.rot);
      h.update(this.camera);
    }
    if (this.layout === 'moods' || this.layout === 'siblings') this.place();
    this.renderer.render(this.scene, this.camera);
  }

  setTime(t: number) {
    this.time = t;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    for (const id of ORB_DESIGN_IDS) {
      this.heroes[id].dispose();
      this.fields[id].dispose();
    }
    this.renderer.dispose();
  }
}
