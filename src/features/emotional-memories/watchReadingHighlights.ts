import { db, subscribeAuthUser } from '@/lib/firebase';
import { getOrFetchRoomSalt } from '@/lib/roomService';
import type { BookContent, TextHighlight } from '@/features/memory-bookshelf/reader/types';
import { decodeDiaryHighlight, resolveHighlights, type DiaryHighlight } from './highlights';
import { emotionalStore } from './store';

export function watchDiaryAnnotations(
  room: string,
  diaryIds: string[],
  receive: (diaryId: string, viewerUid: string, items: DiaryHighlight[]) => void,
) {
  let generation = 0;
  const stops: (() => void)[] = [];
  const stopAuth = subscribeAuthUser(async (user) => {
    const current = ++generation;
    stops.splice(0).forEach((stop) => stop());
    for (const id of diaryIds) receive(id, user?.uid ?? '', []);
    if (!user || !diaryIds.length) return;
    try {
      const salt = await getOrFetchRoomSalt(room);
      if (!salt || current !== generation) return;
      for (const diary of diaryIds) {
        const store = emotionalStore(db, { room, diary, salt, userUid: user.uid });
        stops.push(store.watchHighlights((value, owner, id) => decodeDiaryHighlight(diary, value, owner, id), (items) => {
          if (current === generation) receive(diary, user.uid, items);
        }, () => {}));
      }
    } catch {
      // Keep the standard archive and reader usable.
    }
  });
  return () => {
    generation++;
    stopAuth();
    stops.splice(0).forEach((stop) => stop());
  };
}

export function watchReadingHighlights(
  room: string,
  book: BookContent,
  apply: (diaryId: string, text: string, marks: TextHighlight[]) => void,
) {
  const textByDiary = new Map<string, string>();
  for (const record of book.records) {
    if (record.kind !== 'DIARY' || record.sealed) continue;
    const paragraph = record.blocks.find((block) => block.t === 'para');
    if (paragraph?.t === 'para') textByDiary.set(record.id, paragraph.text);
  }
  const revisions = new Map<string, number>();
  let active = true;
  const stop = watchDiaryAnnotations(room, [...textByDiary.keys()], (id, _uid, items) => {
    const text = textByDiary.get(id);
    if (text === undefined) return;
    const current = (revisions.get(id) ?? 0) + 1;
    revisions.set(id, current);
    void resolveHighlights(text, items).then((marks) => {
      if (active && revisions.get(id) === current) {
        apply(id, text, marks.map(({ start, end, highlight }) => ({ start, end, color: highlight.color })));
      }
    }).catch(() => {
      if (active && revisions.get(id) === current) apply(id, text, []);
    });
  });
  return () => { active = false; stop(); };
}
