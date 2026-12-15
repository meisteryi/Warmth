'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { EmotionStyle, EmotionWeight } from '@/features/emotional-memories/emotions';
import { tuningOf } from '@/features/memory-orbs/designs';
import { emotionChannels, emotionPalette, orbLook } from '@/features/memory-orbs/palette';
import { HeroOrb } from '@/features/memory-orbs/render/HeroOrb';
import { createOrbUniforms } from '@/features/memory-orbs/render/orbMaterial';
import { renderSamplePhoto } from '@/preview/memory-orbs/samplePhotos';

export type RenderStyle = EmotionStyle | 'c3';
export type OrbSample = {
  key: string;
  label: string;
  seed: string;
  weights: EmotionWeight[];
  style: RenderStyle;
  matchPalette?: boolean;
  debug?: number;
};
export const fixedSeed = 'diary_preview_0001';
const size = 224;

function createScene() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setClearColor('#F3EDE2');
  renderer.setSize(size, size);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 30);
  camera.position.z = 4.4;
  camera.updateMatrixWorld();
  const shared = createOrbUniforms(tuningOf('C3'));
  shared.uTime.value = 12;
  shared.uPx.value = size / (2 * Math.tan(THREE.MathUtils.degToRad(15)));
  const hero = new HeroOrb(shared);
  hero.radius = .89;
  hero.material.defines = { ...hero.material.defines, EMOTION_DEBUG: '' };
  hero.uniforms.uEmotionDebug = { value: 0 };
  hero.addTo(scene);
  hero.setVisible(true);
  return { renderer, scene, camera, hero };
}

export default function OrbGallery({ samples, photo }: { samples: OrbSample[]; photo: string }) {
  const images = useRef(new Map<string, HTMLCanvasElement>());
  const [expanded, setExpanded] = useState<string>();
  const angle = useRef({ x: 0, y: 0 });
  const paintExpanded = useRef<() => void>(() => {});
  const [error, setError] = useState(false);

  const sceneRef = useRef<ReturnType<typeof createScene> | null>(null);

  useEffect(() => {
    let notification = 0;
    try {
      sceneRef.current = createScene();
    } catch {
      notification = requestAnimationFrame(() => setError(true));
    }
    return () => {
      cancelAnimationFrame(notification);
      const webgl = sceneRef.current;
      sceneRef.current = null;
      if (!webgl) return;
      webgl.hero.dispose();
      webgl.renderer.dispose();
      webgl.renderer.forceContextLoss();
    };
  }, []);

  useEffect(() => {
    const webgl = sceneRef.current;
    if (!webgl) return;
    const { renderer, scene, camera, hero } = webgl;
    const picture = photo ? renderSamplePhoto(photo, 512) : null;
    const texture = picture ? new THREE.CanvasTexture(picture) : null;
    if (texture) texture.colorSpace = THREE.SRGBColorSpace;
    function paint(sample: OrbSample, canvas: HTMLCanvasElement, rotate: boolean) {
      const match = sample.matchPalette && sample.weights.length === 1;
      const look = orbLook(sample.seed, sample.style === 'c3' && !match ? 'flutter' : 'none');
      if (match) {
        const palette = emotionPalette(sample.weights[0].id);
        look.colA = palette.core;
        look.colB = palette.body;
        look.colC = palette.accent;
      }
      if (sample.style !== 'c3') look.emotions = emotionChannels(sample.weights, sample.style);
      hero.setLook(look, false);
      hero.setPhoto(texture, picture ? picture.width / picture.height : 1, 'D');
      hero.reveal = texture ? .62 : 0;
      hero.uniforms.uEmotionDebug.value = sample.debug ?? 0;
      hero.quaternion.setFromEuler(new THREE.Euler(rotate ? angle.current.x : 0, rotate ? angle.current.y : 0, 0));
      hero.update(camera);
      renderer.render(scene, camera);
      canvas.getContext('2d')?.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
      canvas.dataset.rendered = 'true';
    }

    for (const canvas of images.current.values()) delete canvas.dataset.rendered;
    let frame = 0;
    let index = 0;
    function next() {
      const sample = samples[index++];
      if (!sample) return;
      const canvas = images.current.get(sample.key);
      if (canvas) paint(sample, canvas, false);
      frame = requestAnimationFrame(next);
    }
    frame = requestAnimationFrame(next);
    paintExpanded.current = () => {
      const sample = samples.find(({ key }) => key === expanded);
      const canvas = images.current.get('expanded');
      if (sample && canvas) paint(sample, canvas, true);
    };
    paintExpanded.current();
    return () => {
      cancelAnimationFrame(frame);
      paintExpanded.current = () => {};
      texture?.dispose();
    };
  }, [samples, photo, expanded]);

  function canvasRef(key: string, node: HTMLCanvasElement | null) {
    if (node) images.current.set(key, node);
    else images.current.delete(key);
  }

  if (error) return <p role="status">이 환경에서는 WebGL 구슬을 표시할 수 없어요.</p>;

  return <>
    {expanded && <section aria-label="확대 구슬" className="rounded-xl border border-[#dbc9b9] p-3 text-center">
      <canvas width={size} height={size} className="mx-auto w-56 max-w-full touch-pan-y"
        ref={(node) => canvasRef('expanded', node)} onPointerMove={(event) => {
          if (!event.buttons) return;
          angle.current = { x: angle.current.x + event.movementY * .015, y: angle.current.y + event.movementX * .015 };
          paintExpanded.current();
        }} aria-label="드래그하여 구슬 회전" />
      <div className="flex justify-center gap-3">
        <button type="button" className="em-tab" onClick={() => { angle.current.y += .55; paintExpanded.current(); }}>회전</button>
        <button type="button" className="em-tab" onClick={() => setExpanded(undefined)}>닫기</button>
      </div>
    </section>}
    <div className={`grid gap-2 ${samples.length === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
      {samples.map((sample) => <button key={sample.key} data-sample={sample.key} type="button" aria-label={sample.label}
        className="min-w-0 rounded-xl bg-[#F3EDE2] px-1 pb-2 text-xs leading-snug"
        onClick={() => { angle.current = { x: 0, y: 0 }; setExpanded(sample.key); }}>
        <canvas ref={(node) => canvasRef(sample.key, node)} className="aspect-square w-full rounded-xl" width={size} height={size} />
        <span>{sample.label}</span>
      </button>)}
    </div>
  </>;
}
