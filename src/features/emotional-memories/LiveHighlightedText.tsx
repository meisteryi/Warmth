'use client';

import { useEffect, useState } from 'react';
import { db, subscribeAuthUser } from '@/lib/firebase';
import { getOrFetchRoomSalt } from '@/lib/roomService';
import { decodeDiaryHighlight, type DiaryHighlight } from './highlights';
import { HighlightedText } from './HighlightedText';
import { emotionalRequest } from './client';
import { emotionalStore } from './store';

type Connection = { uid: string; store: ReturnType<typeof emotionalStore>; highlights: DiaryHighlight[] };

export function LiveHighlightedText({ room, diaryId, text, canWrite, partnerName }: {
  room: string; diaryId: string; text: string; canWrite: boolean; partnerName?: string;
}) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const opened = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.room === room && detail.diary === diaryId) setRevision(n => n + 1);
    };
    window.addEventListener('warmth-emotional-open', opened);
    return () => window.removeEventListener('warmth-emotional-open', opened);
  }, [room, diaryId]);

  useEffect(() => {
    let version = 0;
    let stop: (() => void) | undefined;
    const unsubscribe = subscribeAuthUser(async (user) => {
      const current = ++version;
      stop?.();
      setConnection(null);
      if (!user) return;
      try {
        await emotionalRequest(room, 'prepare', { diary: diaryId });
        const salt = await getOrFetchRoomSalt(room);
        if (!salt || current !== version) return;
        const store = emotionalStore(db, { room, diary: diaryId, salt, userUid: user.uid });
        stop = store.watchHighlights((value, owner, id) => {
          return decodeDiaryHighlight(diaryId, value, owner, id);
        }, (highlights) => {
          if (current === version) setConnection({ uid: user.uid, store, highlights });
        }, () => { if (current === version) setConnection(null); });
      } catch {
        if (current === version) setConnection(null);
      }
    });
    return () => { version++; stop?.(); unsubscribe(); };
  }, [room, diaryId, revision]);

  if (!connection) return text;
  const names = Object.fromEntries(connection.highlights.map(({ creatorId }) =>
    [creatorId, creatorId === connection.uid ? '나' : partnerName || '상대방']));
  names[connection.uid] = '나';
  return <>
    <HighlightedText diaryId={diaryId} text={text} viewerId={connection.uid} canHighlight={canWrite}
      highlights={connection.highlights} names={names}
      onSave={async (item) => {
        setSaveFailed(false);
        try {
          await connection.store.save('highlights', item.id, item);
        } catch (err) {
          setSaveFailed(true);
          throw err;
        }
      }}
      onDelete={(id) => { setSaveFailed(false); void connection.store.remove('highlights', id).catch(() => setSaveFailed(true)); }} />
    {saveFailed && <p role="status">문장을 저장하지 못했어요. 다시 시도해 주세요.</p>}
  </>;
}
