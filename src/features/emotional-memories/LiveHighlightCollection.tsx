'use client';

import { useEffect, useMemo, useState } from 'react';
import { auth, db } from '@/lib/firebase';
import { getOrFetchRoomSalt } from '@/lib/roomService';
import type { DiaryData } from '@/types/diary';
import { monthKeyOfIso } from '@/features/memory-bookshelf/month';
import { HIGHLIGHT_COLORS, type DiaryHighlight } from './highlights';
import { emotionalStore } from './store';
import { watchDiaryAnnotations } from './watchReadingHighlights';

type Page = { uid: string; highlights: DiaryHighlight[] };

export default function LiveHighlightCollection({ room, diaries, onClose, onRead, embedded = false, readLabel = '책에서 읽기' }: {
  room: string;
  diaries: DiaryData[];
  onClose?: () => void;
  onRead: (diaryId: string, month: string) => void;
  embedded?: boolean;
  readLabel?: string;
}) {
  const [month, setMonth] = useState('ALL');
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('all');
  const [direction, setDirection] = useState('new');
  const [recalled, setRecalled] = useState('');
  const [pages, setPages] = useState<Record<string, Page>>({});
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState(false);
  const months = useMemo(() => [...new Set(diaries.filter((diary) => diary.isWaxBroken && diary.createdAt)
    .map((diary) => monthKeyOfIso(diary.createdAt)))].sort().reverse(), [diaries]);
  const currentMonth = month === 'ALL' || months.includes(month) ? month : 'ALL';
  const visible = useMemo(
    () => diaries.filter((diary) => diary.isWaxBroken && (currentMonth === 'ALL' || monthKeyOfIso(diary.createdAt) === currentMonth)),
    [diaries, currentMonth],
  );

  useEffect(() => watchDiaryAnnotations(room, visible.map(({ diaryId }) => diaryId), (id, uid, highlights) => {
    setPages((old) => ({ ...old, [id]: { uid, highlights } }));
  }), [room, visible]);

  async function handleRemove(diaryId: string, highlightId: string) {
    const uid = auth.currentUser?.uid;
    if (!uid || removingId) return;
    setRemovingId(highlightId);
    setRemoveError(false);
    try {
      const salt = await getOrFetchRoomSalt(room);
      if (!salt) throw new Error('ROOM_SALT_MISSING');
      await emotionalStore(db, { room, diary: diaryId, salt, userUid: uid }).remove('highlights', highlightId);
      if (recalled === highlightId) setRecalled('');
    } catch {
      setRemoveError(true);
    } finally {
      setRemovingId(null);
    }
  }

  const term = search.trim().toLocaleLowerCase();
  const rows = visible.flatMap((diary) => {
    const page = pages[diary.diaryId];
    if (!page || page.uid !== auth.currentUser?.uid) return [];
    return (page?.highlights ?? []).filter((item) => {
      const mine = item.creatorId === page?.uid;
      return (owner === 'all' || (owner === 'mine' ? mine : !mine)) &&
        [item.anchor.quote, item.comment, diary.title].some((value) => value?.toLocaleLowerCase().includes(term));
    }).map((item) => ({ item, diary, mine: item.creatorId === page?.uid }));
  }).sort((a, b) => (direction === 'new' ? -1 : 1) * a.item.createdAt.localeCompare(b.item.createdAt));
  const entry = rows.find(({ item }) => item.id === recalled);
  const displayed = entry ? [entry, ...rows.filter(({ item }) => item.id !== recalled)] : rows;

  return <section className={embedded ? 'space-y-3' : 'absolute inset-0 z-40 space-y-3 overflow-y-auto bg-[#faf7f2] p-4'}>
    {!embedded && <div className="flex items-center justify-between">
      <h2 className="text-xl font-semibold">마음에 담은 문장</h2>
      {onClose && <button type="button" className="rounded-full border border-stone-300 px-3 py-1.5 text-sm" onClick={onClose}>닫기</button>}
    </div>}
    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-sans-ui">
      <select aria-label="일기 월" value={currentMonth} onChange={(event) => setMonth(event.target.value)}
        className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-stone-700">
        <option value="ALL">전체 기간</option>
        {months.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
      <select aria-label="하이라이트 작성자" value={owner} onChange={(event) => setOwner(event.target.value)}
        className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-stone-700">
        <option value="all">전체</option><option value="mine">내가 담은 문장</option><option value="partner">상대가 담은 문장</option>
      </select>
      <select aria-label="정렬" value={direction} onChange={(event) => setDirection(event.target.value)}
        className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-stone-700">
        <option value="new">최신순</option><option value="old">오래된순</option>
      </select>
      <input type="search" className="min-w-0 flex-1 sm:flex-initial rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-stone-700" placeholder="문장 검색" aria-label="문장 검색" value={search} onChange={(event) => setSearch(event.target.value)} />
      <button type="button" className="rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-xs font-medium text-[#6B1724] hover:bg-amber-100/80 cursor-pointer disabled:opacity-40 disabled:cursor-default" disabled={!rows.length} onClick={() => setRecalled(rows[Math.floor(Math.random() * rows.length)].item.id)}>지난 마음 꺼내보기</button>
    </div>
    {removeError && <p role="status" className="text-xs text-rose-600">문장 담기 취소에 실패했어요. 다시 시도해 주세요.</p>}
    {!displayed.length && <p className="py-10 text-center text-sm text-stone-500 font-serif-warm">담아 둔 문장이 여기에 모여요.</p>}
    {displayed.map(({ item, diary, mine }) => <article key={item.id} className="space-y-2 rounded-2xl border border-[#E8DFD3] bg-white/85 p-4 shadow-2xs">
      <blockquote className="border-l-4 pl-3 font-serif-warm text-sm sm:text-base text-stone-800 leading-relaxed" style={{ borderColor: HIGHLIGHT_COLORS[item.color] }}>{item.anchor.quote}</blockquote>
      {item.comment && <p className="text-xs sm:text-sm text-stone-700 font-sans-ui">{item.comment}</p>}
      <p className="text-xs text-stone-500 font-sans-ui">{diary.title} · {diary.authorName}님의 일기 · {mine ? '내가 담음' : '상대가 담음'} · {item.createdAt.slice(0, 10)}</p>
      <div className="flex items-center justify-between pt-1">
        <button type="button" className="text-xs sm:text-sm font-medium text-[#6B1724] underline cursor-pointer" onClick={() => onRead(diary.diaryId, monthKeyOfIso(diary.createdAt))}>{readLabel}</button>
        {mine && <button type="button" disabled={removingId === item.id} onClick={() => void handleRemove(diary.diaryId, item.id)}
          className="text-xs text-rose-600 hover:text-rose-800 underline cursor-pointer disabled:opacity-50">
          {removingId === item.id ? '취소 중…' : '담기 취소'}
        </button>}
      </div>
    </article>)}
  </section>;
}
