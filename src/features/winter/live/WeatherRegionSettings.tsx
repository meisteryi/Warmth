'use client';

/** 설정 › 내 날씨 지역. 내 지역만 보고 바꿀 수 있으며 상대방의 지역은 표시하지 않는다 */
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, LocateFixed, MapPin, Search } from 'lucide-react';
import FeatureBoundary from '@/components/FeatureBoundary';
import { useLanguage } from '@/lib/i18n';
import { WINTER_ENABLED } from '../flags';
import { nearestRegion, searchRegions, toRegion, type Region, type RegionRow } from '../regions';
import { callWinter, refreshWinter } from './weather';

let list: Promise<Region[]> | null = null;
/** 지역 목록은 이 화면을 펼쳤을 때만 받는다 */
const loadRegions = () => (list ??= import('../data/regions.json').then((m) => (m.default as RegionRow[]).map(toRegion)).catch((e) => { list = null; throw e; }));

/** 받침에 맞는 조사: 우동으로 · 제주로 · 서울로 */
const ro = (w: string) => { const k = (w.charCodeAt(w.length - 1) - 0xac00) % 28; return k > 0 && k !== 8 ? '으로' : '로'; };

const COPY = {
  ko: {
    title: '내 날씨 지역', hint: '둘 중 한 곳에 눈 소식이 있으면 온기에도 함께 눈이 내려요.',
    unset: '아직 정하지 않았어요', loading: '불러오는 중…', change: '변경', close: '닫기', here: '현재 위치로 설정', finding: '위치 확인 중…',
    placeholder: '동네 이름으로 찾기 (예: 마포구 대흥동)', empty: '찾는 지역이 없어요. 시·군·구나 동 이름으로 다시 찾아보세요.', reset: '지역 설정 초기화',
    saved: (n: string) => `날씨 지역을 ${n}${ro(n)} 정했어요`, cleared: '날씨 지역을 초기화했어요',
    denied: '위치 권한이 꺼져 있어요. 아래에서 동네 이름으로 찾아주세요.', fail: '현재 위치를 찾지 못했어요. 동네 이름으로 찾아주세요.',
    abroad: '국내 지역만 설정할 수 있어요.', error: '저장하지 못했어요. 잠시 후 다시 시도해주세요.', privacy: '정확한 위치는 저장하지 않고, 동네 이름만 기억해요.',
  },
  en: {
    title: 'My weather area', hint: 'If snow is on the way for either of you, it snows here for both.',
    unset: 'Not set yet', loading: 'Loading…', change: 'Change', close: 'Close', here: 'Use current location', finding: 'Locating…',
    placeholder: 'Search by Korean area name (e.g. 대흥동)', empty: 'No matching area. Try a district or neighborhood name in Korean.', reset: 'Reset area',
    saved: (n: string) => `Weather area set to ${n}`, cleared: 'Weather area reset',
    denied: 'Location access is off. Please search by name below.', fail: 'Could not find your location. Please search by name.',
    abroad: 'Only areas in Korea are supported.', error: 'Could not save. Please try again shortly.', privacy: 'Your exact location is never stored, only the area name.',
  },
};

function Inner({ roomCode, onToast }: { roomCode: string; onToast: (m: string) => void }) {
  const { language } = useLanguage();
  const c = COPY[language === 'en' ? 'en' : 'ko'];
  const [region, setRegion] = useState<string | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Region[] | null>(null);
  const [busy, setBusy] = useState<'' | 'gps' | 'save'>('');
  const [note, setNote] = useState('');
  const alive = useRef(true);
  const demo = roomCode === '777777';

  useEffect(() => {
    alive.current = true;
    if (!demo) callWinter<{ region: string | null }>('region', { room: roomCode, action: 'get' }).then((r) => alive.current && setRegion(r.region), () => alive.current && setRegion(null));
    return () => { alive.current = false; };
  }, [roomCode, demo]);

  useEffect(() => {
    if (!open || !q.trim()) return;
    let off = false;
    const t = setTimeout(() => loadRegions().then((all) => { if (!off) setFound(searchRegions(all, q)); }, () => { if (!off) setNote(c.error); }), 120);
    return () => { off = true; clearTimeout(t); };
  }, [q, open, c.error]);

  const save = async (r: Region | null) => {
    setBusy('save');
    setNote('');
    try {
      const res = await callWinter<{ region: string | null }>('region', r ? { room: roomCode, action: 'set', code: r.code } : { room: roomCode, action: 'clear' });
      onToast(r ? c.saved(r.full.split(' ').slice(-1)[0]) : c.cleared);
      // 새 지역의 예보가 도착하는 대로 반영한다 (화면을 벗어나도 계속)
      for (const ms of [300, 5000, 15000]) setTimeout(() => void refreshWinter(roomCode, true), ms);
      if (!alive.current) return;
      setRegion(res.region);
      setQ('');
      setFound(null);
      setOpen(false);
    } catch { if (alive.current) setNote(c.error); } finally { if (alive.current) setBusy(''); }
  };

  const locate = () => {
    if (!navigator.geolocation) { setNote(c.fail); return; }
    setBusy('gps');
    setNote('');
    // 좌표는 이 기기 안에서 동네 이름으로 바꾸는 데만 쓰고 서버로 보내지 않는다
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        try {
          const r = nearestRegion(await loadRegions(), p.coords.latitude, p.coords.longitude);
          if (!alive.current) return;
          if (r) await save(r);
          else { setNote(c.abroad); setBusy(''); }
        } catch { if (alive.current) { setNote(c.fail); setBusy(''); } }
      },
      (e) => { if (alive.current) { setBusy(''); setNote(e.code === 1 ? c.denied : c.fail); } },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  };

  if (demo) return null;
  const show = q.trim() ? found : null;
  return (
    <div data-testid="weather-region" className="bg-[#FDFBF7] rounded-2xl border border-[#E8DFD3] shadow-2xs overflow-hidden divide-y divide-[#E8DFD3]/80">
      <div className="px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 text-sm font-medium text-stone-800">
              <MapPin className="w-4 h-4 text-[#6B1724] shrink-0" />
              <span>{c.title}</span>
            </div>
            <p data-testid="region-current" className={`mt-1 pl-[26px] text-[13px] break-keep ${region ? 'text-stone-800 font-semibold' : 'text-stone-500'}`}>
              {region === undefined ? c.loading : region ?? c.unset}
            </p>
          </div>
          <button type="button" data-testid="region-toggle" aria-expanded={open} onClick={() => { setOpen(!open); setNote(''); }}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-amber-100/70 border border-stone-200 text-xs font-semibold text-stone-700 flex items-center gap-1 transition-colors cursor-pointer shrink-0">
            <span>{open ? c.close : c.change}</span>
            <ChevronDown className={`w-3.5 h-3.5 text-stone-500 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
        <p className="mt-2 pl-[26px] text-[12px] leading-relaxed text-stone-500 break-keep">{c.hint}</p>
      </div>

      {open && (
        <div className="px-4 py-3.5 space-y-3">
          <button type="button" data-testid="region-gps" onClick={locate} disabled={Boolean(busy)}
            className="w-full min-h-[44px] rounded-xl bg-[#6B1724] hover:bg-[#831F2E] text-white text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.99] disabled:opacity-60 cursor-pointer">
            <LocateFixed className="w-4 h-4" />
            <span>{busy === 'gps' ? c.finding : c.here}</span>
          </button>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400 pointer-events-none" />
            {/* 16px 미만이면 iOS 가 입력할 때 화면을 확대한다 */}
            <input type="search" data-testid="region-search" value={q} onChange={(e) => { setQ(e.target.value); setFound(null); }} placeholder={c.placeholder} aria-label={c.placeholder}
              autoComplete="off" autoCorrect="off" enterKeyHint="search"
              className="w-full h-11 pl-9 pr-3 rounded-xl border border-stone-200 bg-white text-[16px] text-stone-800 placeholder:text-[13px] placeholder:text-stone-400 outline-none focus:border-[#6B1724]/50" />
          </div>
          {note && <p role="status" data-testid="region-note" className="text-[12.5px] leading-relaxed text-[#6B1724] break-keep">{note}</p>}
          {show && (show.length ? (
            <ul data-testid="region-results" className="max-h-[248px] overflow-y-auto overscroll-contain rounded-xl border border-stone-200 bg-white divide-y divide-stone-100">
              {show.map((r) => (
                <li key={r.code}>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void save(r)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-left text-[13.5px] text-stone-800 flex items-center justify-between gap-2 hover:bg-amber-50 active:bg-amber-50 disabled:opacity-60 cursor-pointer">
                    <span className="break-keep">{r.full}</span>
                    {r.full === region && <Check className="w-4 h-4 text-[#6B1724] shrink-0" />}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p data-testid="region-empty" className="text-[12.5px] leading-relaxed text-stone-500 break-keep">{c.empty}</p>)}
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11.5px] leading-relaxed text-stone-500 break-keep">{c.privacy}</p>
            {region && (
              <button type="button" data-testid="region-reset" disabled={Boolean(busy)} onClick={() => void save(null)}
                className="min-h-[32px] text-[12px] text-stone-600 underline underline-offset-4 shrink-0 cursor-pointer disabled:opacity-60">{c.reset}</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function WeatherRegionSettings(p: { roomCode: string; onToast: (m: string) => void }) {
  return WINTER_ENABLED ? <FeatureBoundary name="Winter"><Inner {...p} /></FeatureBoundary> : null;
}
