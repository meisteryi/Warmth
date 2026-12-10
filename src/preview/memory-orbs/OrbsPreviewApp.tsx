'use client';

import React, { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import { DEFAULT_ORB_DESIGN, ORB_DESIGN_IDS, ORB_DESIGNS, tuningOf, type OrbDesignId, type OrbTuning } from '@/features/memory-orbs/designs';
import type { OrbBackdrop } from '@/features/memory-orbs/render/orbMaterial';

const GalleryView = dynamic(() => import('./GalleryView'), { ssr: false, loading: () => <div className="flex-1" /> });
const JarView = dynamic(() => import('./JarView'), { ssr: false, loading: () => <div className="flex-1" /> });

type Tab = 'jar' | 'gallery';

export default function OrbsPreviewApp() {
  const [q] = useState(() => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search));
  const [tab, setTab] = useState<Tab>(() => (q.get('tab') === 'gallery' ? 'gallery' : 'jar'));
  const [design, setDesign] = useState<OrbDesignId>(() => ((ORB_DESIGN_IDS as readonly string[]).includes(q.get('design') ?? '') ? (q.get('design') as OrbDesignId) : DEFAULT_ORB_DESIGN));
  const [backdrop, setBackdrop] = useState<OrbBackdrop>(() => (q.get('bg') === 'night' ? 'night' : 'warm'));
  const [tunings, setTunings] = useState<Record<OrbDesignId, OrbTuning>>(() => Object.fromEntries(ORB_DESIGN_IDS.map((id) => [id, tuningOf(id)])) as Record<OrbDesignId, OrbTuning>);
  const onTuning = useCallback((id: OrbDesignId, t: OrbTuning) => setTunings((prev) => ({ ...prev, [id]: t })), []);

  return (
    <div
      className={`fixed inset-0 flex flex-col ${backdrop === 'night' ? 'bg-gradient-to-b from-[#211B2E] to-[#120E16]' : 'bg-gradient-to-b from-[#F8F5EE] via-[#F3EDE2] to-[#EBE2D4]'}`}
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <header className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-[11px] whitespace-nowrap">
        <span className={`font-serif-warm font-bold text-[13px] hidden min-[420px]:inline ${backdrop === 'night' ? 'text-amber-100' : 'text-[#6B1724]'}`}>기억구슬 프리뷰</span>
        <div className="flex rounded-full bg-white/85 border border-stone-200 p-0.5">
          {(['jar', 'gallery'] as Tab[]).map((t) => (
            <button key={t} type="button" data-testid={`tab-${t}`} onClick={() => setTab(t)} className={`px-2.5 py-1 rounded-full ${tab === t ? 'bg-[#6B1724] text-amber-50' : 'text-stone-600'}`}>
              {t === 'jar' ? '병' : '갤러리'}
            </button>
          ))}
        </div>
        <div className="flex rounded-full bg-white/85 border border-stone-200 p-0.5 ml-auto">
          {ORB_DESIGN_IDS.map((id) => (
            <button key={id} type="button" data-testid={`design-${id}`} title={ORB_DESIGNS[id].name} onClick={() => setDesign(id)} className={`w-7 py-1 rounded-full ${design === id ? 'bg-[#6B1724] text-amber-50' : 'text-stone-600'}`}>
              {id}
            </button>
          ))}
        </div>
        <button type="button" data-testid="backdrop" onClick={() => setBackdrop((b) => (b === 'warm' ? 'night' : 'warm'))} className="px-2.5 py-1 rounded-full bg-white/85 border border-stone-200 text-stone-700">
          {backdrop === 'warm' ? '☀︎ 낮' : '☾ 밤'}
        </button>
      </header>
      <main className="flex-1 min-h-0">
        {tab === 'gallery' ? <GalleryView tunings={tunings} design={design} backdrop={backdrop} onDesign={setDesign} /> : <JarView design={design} tunings={tunings} onTuning={onTuning} backdrop={backdrop} />}
      </main>
    </div>
  );
}
