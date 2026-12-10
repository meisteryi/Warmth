'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbGalleryScene, type GalleryLayout } from '@/features/memory-orbs/render/GalleryScene';
import { ORB_DESIGNS, ORB_DESIGN_IDS, type OrbDesignId, type OrbTuning } from '@/features/memory-orbs/designs';
import { MOOD_PALETTES, ORB_MOODS, type OrbMood } from '@/features/memory-orbs/palette';
import { PHOTO_MODE_LABEL, type PhotoMode } from '@/features/memory-orbs/render/HeroOrb';
import type { OrbBackdrop } from '@/features/memory-orbs/render/orbMaterial';
import { PREVIEW_PHOTOS, PREVIEW_PHOTO_BY_ID } from './realPhotos';
import { Chip, Row } from './ui';

declare global {
  interface Window {
    __orbGallery?: OrbGalleryScene | null;
  }
}

const LAYOUTS: { id: GalleryLayout; label: string }[] = [
  { id: 'compare', label: 'C1/C2/C3 나란히' },
  { id: 'moods', label: '감정별 전체' },
  { id: 'siblings', label: '같은 감정 · 고유성' },
  { id: 'single', label: '확대 · 회전' },
];

export default function GalleryView({
  tunings,
  design,
  backdrop,
  onDesign,
}: {
  tunings: Record<OrbDesignId, OrbTuning>;
  design: OrbDesignId;
  backdrop: OrbBackdrop;
  onDesign: (d: OrbDesignId) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<OrbGalleryScene | null>(null);
  const [layout, setLayout] = useState<GalleryLayout>('compare');
  const [mood, setMood] = useState<OrbMood>('flutter');
  const [paused, setPaused] = useState(false);
  const [az, setAz] = useState(55);
  const [el, setEl] = useState(40);
  const [photo, setPhoto] = useState<string>(() => {
    const g = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('gphoto') : null;
    return g && (g === 'none' || PREVIEW_PHOTO_BY_ID.has(g)) ? g : 'couple-bench';
  });
  const [photoMode, setPhotoMode] = useState<PhotoMode>('C');
  const [reveal, setReveal] = useState(1);
  const [variant, setVariant] = useState(1);
  const texRef = useRef<THREE.Texture | null>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const s = new OrbGalleryScene(canvas);
    sceneRef.current = s;
    window.__orbGallery = s;
    const ro = new ResizeObserver(() => s.resize(wrap.clientWidth, wrap.clientHeight, Math.min(window.devicePixelRatio || 1, 2)));
    ro.observe(wrap);
    s.resize(wrap.clientWidth, wrap.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
    s.start();
    return () => {
      ro.disconnect();
      s.dispose();
      sceneRef.current = null;
      window.__orbGallery = null;
      texRef.current?.dispose();
      texRef.current = null;
    };
  }, []);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    for (const id of ORB_DESIGN_IDS) s.setTuning(id, tunings[id]);
  }, [tunings]);
  useEffect(() => sceneRef.current?.setLayout(layout), [layout]);
  useEffect(() => sceneRef.current?.setMood(mood), [mood]);
  useEffect(() => sceneRef.current?.setDesign(design), [design]);
  useEffect(() => sceneRef.current?.setBackdrop(backdrop), [backdrop]);
  useEffect(() => sceneRef.current?.setLight(az, el), [az, el]);
  useEffect(() => sceneRef.current?.setRecordId(`diary_preview_${String(variant).padStart(4, '0')}`), [variant]);
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.paused = paused;
  }, [paused]);
  useEffect(() => sceneRef.current?.setReveal(reveal), [reveal]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    let cancelled = false;
    const meta = photo === 'none' ? null : PREVIEW_PHOTO_BY_ID.get(photo);
    if (!meta) {
      s.setPhoto(null, 1, photoMode);
      texRef.current?.dispose();
      texRef.current = null;
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      const t = new THREE.Texture(img);
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.needsUpdate = true;
      s.setPhoto(t, img.naturalWidth / img.naturalHeight, photoMode);
      texRef.current?.dispose();
      texRef.current = t;
    };
    img.src = meta.src;
    return () => {
      cancelled = true;
    };
  }, [photo, photoMode]);

  return (
    <div className="flex flex-col h-full">
      <div ref={wrapRef} className="relative flex-1 min-h-0 touch-none"
        onPointerDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY };
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          sceneRef.current?.drag(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y);
          dragRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => (dragRef.current = null)}
        onPointerCancel={() => (dragRef.current = null)}
      >
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" data-testid="orb-gallery-canvas" />
        {layout === 'compare' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col sm:flex-row">
            {ORB_DESIGN_IDS.map((id) => (
              <div key={id} className="flex-1 flex items-end justify-center pb-2 sm:pb-[16%]">
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-serif-warm ${backdrop === 'night' ? 'bg-white/10 text-amber-100' : 'bg-white/70 text-stone-700'}`}>
                  {id} · {ORB_DESIGNS[id].name}
                </span>
              </div>
            ))}
          </div>
        )}
        {layout === 'moods' && (
          <div className={`pointer-events-none absolute top-2 inset-x-0 text-center text-[10px] ${backdrop === 'night' ? 'text-amber-100/70' : 'text-stone-500'}`}>
            {ORB_MOODS.map((m) => MOOD_PALETTES[m].symbol).join('  ')} · 행: C1 / C2 / C3
          </div>
        )}
      </div>
      <div className="shrink-0 max-h-[42%] overflow-y-auto px-3 py-2 space-y-2 bg-white/80 border-t border-stone-200 text-[11px] text-stone-700">
        <Row>
          {LAYOUTS.map((l) => (
            <Chip key={l.id} on={layout === l.id} onClick={() => setLayout(l.id)}>{l.label}</Chip>
          ))}
        </Row>
        {(layout === 'single' || layout === 'siblings') && (
          <Row>
            {ORB_DESIGN_IDS.map((id) => (
              <Chip key={id} on={design === id} onClick={() => onDesign(id)}>{id} {ORB_DESIGNS[id].name}</Chip>
            ))}
          </Row>
        )}
        <Row>
          {ORB_MOODS.map((m) => (
            <Chip key={m} on={mood === m} onClick={() => setMood(m)}>{MOOD_PALETTES[m].symbol} {MOOD_PALETTES[m].label}</Chip>
          ))}
        </Row>
        <Row>
          <Chip on={paused} onClick={() => setPaused((p) => !p)}>{paused ? '▶ 움직임' : '⏸ 정지'}</Chip>
          <Chip on={false} onClick={() => sceneRef.current?.resetRotation()}>회전 초기화</Chip>
          <Chip on={false} onClick={() => setVariant((v) => v + 1)}>다른 기록 #{variant}</Chip>
        </Row>
        <Row>
          <label className="flex items-center gap-1">조명 방위 <input type="range" min={-90} max={90} value={az} onChange={(e) => setAz(+e.target.value)} /></label>
          <label className="flex items-center gap-1">고도 <input type="range" min={0} max={85} value={el} onChange={(e) => setEl(+e.target.value)} /></label>
        </Row>
        <Row>
          <Chip on={photo === 'none'} onClick={() => setPhoto('none')}>사진 없음</Chip>
          {PREVIEW_PHOTOS.map((p) => (
            <Chip key={p.id} on={photo === p.id} onClick={() => setPhoto(p.id)}>{p.label}</Chip>
          ))}
        </Row>
        {(layout === 'compare' || layout === 'single') && (
          <>
            {photo !== 'none' && (
              <Row>
                {(['A', 'B', 'C', 'D'] as PhotoMode[]).map((m) => (
                  <Chip key={m} on={photoMode === m} onClick={() => setPhotoMode(m)}>{PHOTO_MODE_LABEL[m]}</Chip>
                ))}
                <label className="flex items-center gap-1">공개 (0 = 병 속 · 1 = 꺼냄) <input type="range" min={0} max={1} step={0.01} value={reveal} onChange={(e) => setReveal(+e.target.value)} /></label>
              </Row>
            )}
          </>
        )}
      </div>
    </div>
  );
}
