'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { previewFeatureFlags } from '@/features/emotional-memories/flags';
import { HighlightedText } from '@/features/emotional-memories/HighlightedText';
import { HIGHLIGHT_COLORS, type DiaryHighlight } from '@/features/emotional-memories/highlights';
import { PAPER_THEMES, type PaperTheme } from '@/types/diary';

const BookTest = dynamic(() => import('./BookTest'), { ssr: false });
const OrbTests = dynamic(() => import('./OrbTests'), { ssr: false });
const names: Record<string, string> = { jiwoo: '지우', harin: '하린' };
const diaries = [
  { id: 'rain', authorId: 'harin', title: '비가 그친 저녁', date: '2026-12-12', text: '퇴근할 때까지 창문에 빗방울이 맺혀 있었어. 오늘은 유난히 긴 하루였는데, 네 전화 한 통에 마음이 놓였어. 🌧️\n\n“Take your time.” 그 한마디가 오래 남았어. 집에 오는 길에 네가 좋아하는 빵을 샀어. 내일 아침엔 같이 먹자.' },
  { id: 'walk', authorId: 'jiwoo', title: '서촌을 걷다가', date: '2026-11-28', text: '은행잎이 떨어진 골목을 걸었어. 네가 있어서 좋았어.\n\n' + '잠깐 멈춰 서서 같이 올려다본 하늘이 생각나. 동네에 불이 하나둘 켜지고, 우리는 이런저런 얘기를 하며 느리게 걸었지.\n\n'.repeat(16) + '집에 와서 사진을 펼쳐 보며 생각했어. 네가 있어서 좋았어.' },
  { id: 'sealed', authorId: 'harin', title: '봉인된 편지', date: '2026-12-15', text: '' },
];
const prefix = 'warmth-emotional-preview:';
const empty: DiaryHighlight[] = [];

export default function EmotionalMemoriesPreview() {
  const [showHighlights, setShowHighlights] = useState(previewFeatureFlags.highlights);
  const [showOrbs, setShowOrbs] = useState(previewFeatureFlags.emotionOrbs);
  const [tab, setTab] = useState<'diary' | 'archive' | 'orb'>(previewFeatureFlags.emotionOrbs ? 'orb' : 'diary');
  const [viewer, setViewer] = useState('jiwoo');
  const [diaryId, setDiaryId] = useState(diaries[0].id);
  const [book, setBook] = useState(false);
  const [theme, setTheme] = useState<PaperTheme>('IVORY');
  const [highlights, setHighlights] = useState<DiaryHighlight[]>([]);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [deleted, setDeleted] = useState<string[]>([]);
  const [filter, setFilter] = useState('all');
  const [month, setMonth] = useState('');
  const [query, setQuery] = useState('');
  const [oldest, setOldest] = useState(false);
  const [recalled, setRecalled] = useState<string>();
  const [storageError, setStorageError] = useState(false);
  const diary = diaries.find((record) => record.id === diaryId) ?? diaries[0];
  const sealed = diary.id === 'sealed';
  const text = texts[diary.id] ?? diary.text;
  const paper = PAPER_THEMES.find((entry) => entry.id === theme) ?? PAPER_THEMES[0];
  const diaryMarks = useMemo(() => highlights.filter((item) => item.diaryId === diary.id), [highlights, diary.id]);
  const visibleDiaries = diaries.filter((item) => !deleted.includes(item.id));

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'diary') setTab('diary');
  }, []);

  useEffect(() => {
    function sync() {
      try {
        const marks = Object.keys(localStorage).filter((key) => key.startsWith(prefix)).flatMap((key) => {
          try {
            const value = JSON.parse(localStorage.getItem(key) ?? 'null') as DiaryHighlight | null;
            return value?.id && value.anchor && value.color in HIGHLIGHT_COLORS ? [value] : [];
          } catch { return []; }
        });
        setHighlights(marks);
      } catch { setStorageError(true); }
    }
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function save(item: DiaryHighlight) {
    if (sealed || deleted.includes(item.diaryId) || diary.authorId === viewer || item.creatorId !== viewer) return;
    try { localStorage.setItem(prefix + item.id, JSON.stringify(item)); } catch { setStorageError(true); }
    setHighlights((current) => [...current.filter((mark) => mark.id !== item.id), item]);
  }

  function remove(id: string) {
    if (!highlights.some((item) => item.id === id && item.creatorId === viewer)) return;
    try { localStorage.removeItem(prefix + id); } catch { setStorageError(true); }
    setHighlights((current) => current.filter((item) => item.id !== id));
  }

  const archive = highlights.flatMap((item) => {
    const source = visibleDiaries.find((entry) => entry.id === item.diaryId && entry.id !== 'sealed');
    if (!source || (month && !source.date.startsWith(month))) return [];
    if ((filter === 'mine' && item.creatorId !== viewer) || (filter === 'partner' && source.authorId !== viewer)) return [];
    const searchable = [source.title, item.anchor.quote, item.comment, names[item.creatorId]].join(' ').toLowerCase();
    if (!searchable.includes(query.trim().toLowerCase())) return [];
    return [{ item, source }];
  }).sort((a, b) => (oldest ? 1 : -1) * a.item.createdAt.localeCompare(b.item.createdAt));

  return <main className="min-h-0 flex-1 overflow-y-auto bg-[#faf7f2] px-4 py-5 sm:px-8">
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="border-b border-[#e4d6c9] pb-4">
        <p className="text-xs text-[#79584e]">온기 · 가상 커플 프리뷰</p>
        <h1 className="mt-1 text-2xl font-semibold text-[#602c36]">편지에 남은 마음</h1>
        <nav aria-label="프리뷰" className="mt-4 flex flex-wrap gap-2">
          {([['diary', '교환일기'], ['archive', '마음에 담은 문장'], ['orb', '기억구슬']] as const).map(([id, label]) =>
            (id !== 'archive' || showHighlights) && (id !== 'orb' || showOrbs) && <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? 'em-tab em-tab-active' : 'em-tab'} onClick={() => setTab(id)}>{label}</button>)}
        </nav>
      </header>
      {tab !== 'orb' && <label className="flex items-center gap-3 text-sm">읽는 사람 <select value={viewer} onChange={(event) => setViewer(event.target.value)}>
        {Object.entries(names).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>}
      {storageError && <p role="status">이 브라우저에서 문장의 기기 저장을 사용할 수 없어요.</p>}
      {tab === 'diary' && <>
        <div className="flex flex-wrap gap-3 text-sm">
          <select aria-label="일기 선택" value={diaryId} onChange={(event) => setDiaryId(event.target.value)}>
            {visibleDiaries.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
          </select>
          <select aria-label="편지지" value={theme} onChange={(event) => setTheme(event.target.value as PaperTheme)}>
            {PAPER_THEMES.map((entry) => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
          </select>
        </div>
        <article className={`rounded-xl border p-5 sm:p-8 ${paper.className}`}>
          <p className="text-xs opacity-70">{diary.date} · {names[diary.authorId]}</p>
          <h2 className="mt-2 text-xl font-semibold">{diary.title}</h2>
          <div className="mt-5 whitespace-pre-wrap break-words leading-8">
            {sealed ? '편지를 개봉한 뒤 읽을 수 있어요.' : !showHighlights ? text : <HighlightedText key={diary.id + viewer + text} diaryId={diary.id} text={text} viewerId={viewer} canHighlight={diary.authorId !== viewer} highlights={diaryMarks.length ? diaryMarks : empty} names={names} onSave={save} onDelete={remove} />}
          </div>
        </article>
        <button type="button" className="em-tab" aria-expanded={book} onClick={() => setBook(!book)}>{book ? '3D 책장 닫기' : '3D 책장에서 보기'}</button>
        {book && <BookTest key={diary.id} diary={diary} text={text} viewer={viewer} highlights={showHighlights ? diaryMarks : empty} />}
        {!sealed && <details className="text-sm">
          <summary>TEST · 원문 변경</summary>
          <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" className="em-tab" onClick={() => setTexts((current) => ({ ...current, [diary.id]: '조금 늦게 덧붙이는 말.\n\n' + diary.text }))}>첫머리에 문장 추가</button>
            <button type="button" className="em-tab" onClick={() => { setDeleted((current) => [...current, diary.id]); setDiaryId('sealed'); }}>가상 일기 삭제</button>
            <button type="button" className="em-tab" onClick={() => { setTexts({}); setDeleted([]); }}>예문 복원</button>
          </div>
        </details>}
      </>}
      {tab === 'archive' && <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <select aria-label="문장 필터" value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">전체</option><option value="mine">내가 담은 문장</option><option value="partner">상대가 내 일기에서 담은 문장</option>
          </select>
          <input type="month" aria-label="월별 보기" value={month} onChange={(event) => setMonth(event.target.value)} />
          <select aria-label="정렬" value={oldest ? 'oldest' : 'newest'} onChange={(event) => setOldest(event.target.value === 'oldest')}>
            <option value="newest">최신순</option><option value="oldest">오래된순</option>
          </select>
          <input type="search" aria-label="문장 검색" placeholder="문장 검색" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button type="button" className="em-tab" disabled={!archive.length} onClick={() => setRecalled(archive[Math.floor(Math.random() * archive.length)]?.item.id)}>지난 마음 꺼내보기</button>
        </div>
        {!archive.length && <p className="py-8 text-center text-sm text-[#79584e]">담아 둔 문장이 여기에 모여요.</p>}
        {[...archive].sort((a, b) => Number(b.item.id === recalled) - Number(a.item.id === recalled)).map(({ item, source }) =>
          <figure key={item.id} className="rounded-xl border border-[#e4d6c9] bg-[#fffdf9] p-5">
            <blockquote className="whitespace-pre-wrap border-l-[3px] pl-4 text-lg leading-relaxed" style={{ borderColor: HIGHLIGHT_COLORS[item.color] }}>{item.anchor.quote}</blockquote>
            {item.comment && <p className="mt-2 text-sm text-[#79584e]">{item.comment}</p>}
            <figcaption className="mt-4 text-xs text-[#79584e]">{source.date} · {source.title} · {names[source.authorId]}의 일기 · {names[item.creatorId]}가 담음</figcaption>
            <button className="mt-2 text-sm underline" type="button" onClick={() => { setDiaryId(source.id); setTab('diary'); }}>일기 읽기</button>
          </figure>
        )}
      </section>}
      {tab === 'orb' && showOrbs && <OrbTests />}
      <details className="text-sm text-[#79584e]">
        <summary>TEST</summary>
        <div className="mt-2 flex flex-wrap gap-4">
          <label><input type="checkbox" checked={showHighlights} onChange={(e) => {
            setShowHighlights(e.target.checked);
            if (!e.target.checked && tab === 'archive') setTab('diary');
          }} /> 문장 하이라이트</label>
          <label><input type="checkbox" checked={showOrbs} onChange={(e) => {
            setShowOrbs(e.target.checked);
            if (!e.target.checked && tab === 'orb') setTab('diary');
          }} /> 복합 감정 기억구슬</label>
        </div>
      </details>
    </div>
    <style>{`
      .em-tab { border-radius: 999px; border: 1px solid #dbc9b9; padding: .35rem .75rem; font-size: .875rem; }
      .em-tab-active { background: #6b2738; color: #fff8ee; border-color: #6b2738; }
      .em-tab:disabled { opacity: .45; }
    `}</style>
  </main>;
}
