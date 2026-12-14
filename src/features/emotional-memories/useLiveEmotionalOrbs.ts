'use client';

import { useEffect, useMemo, useState } from 'react';
import { auth, db, subscribeAuthUser } from '@/lib/firebase';
import { getOrFetchRoomSalt } from '@/lib/roomService';
import type { WaxPieceData } from '@/features/memory-jar-3d/types';
import { parseIntensities, renderIntensities } from './intensities';
import type { EmotionWeight } from './emotions';
import { emotionalStore } from './store';

type Projection = { room: string; uid: string; pieces: WaxPieceData[]; byDiary: Record<string, EmotionWeight[]> };

export function useLiveEmotionalOrbs(room: string, pieces: WaxPieceData[], enabled: boolean): WaxPieceData[] {
  const [projection, setProjection] = useState<Projection>();
  useEffect(() => {
    if (!enabled || room === '777777') return;
    let generation = 0;
    const stops: (() => void)[] = [];
    const unsubscribe = subscribeAuthUser(async (user) => {
      const current = ++generation;
      stops.splice(0).forEach((stop) => stop());
      setProjection(undefined);
      if (!user) return;
      try {
        const salt = await getOrFetchRoomSalt(room);
        if (!salt || current !== generation) return;
        for (const piece of pieces) {
          const diary = piece.diary;
          if (!diary || piece.sealed) continue;
          const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(diary.content));
          if (current !== generation) return;
          const version = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
          const store = emotionalStore(db, { room, diary: diary.diaryId, salt, userUid: user.uid });
          const publish = (weights: EmotionWeight[] | null) => {
            if (current !== generation) return;
            setProjection((old) => ({
              room, uid: user.uid, pieces, byDiary: { ...old?.byDiary, [diary.diaryId]: weights ?? [] },
            }));
          };
          stops.push(store.watchEmotion((data) => {
            if (!data || typeof data !== 'object') return null;
            const item = data as Record<string, unknown>;
            if (item.schemaVersion !== 2 || item.status !== 'completed' || item.confidence === 'low' ||
                item.contentVersion !== version || !item.intensities || typeof item.intensities !== 'object') return null;
            const intensities = parseIntensities(Object.entries(item.intensities).map(([id, intensity]) => ({ id, intensity })));
            return intensities ? renderIntensities(intensities) : null;
          }, publish, () => publish(null)));
        }
      } catch {
        if (current === generation) setProjection(undefined);
      }
    });
    return () => {
      generation++;
      unsubscribe();
      stops.splice(0).forEach((stop) => stop());
    };
  }, [enabled, pieces, room]);

  return useMemo(() => {
    if (!enabled || !projection || projection.room !== room || projection.pieces !== pieces || projection.uid !== auth.currentUser?.uid) return pieces;
    return pieces.map((piece) => {
      const emotions = !piece.sealed && projection.byDiary[piece.diaryId ?? piece.id];
      return emotions && emotions.length ? { ...piece, emotions } : piece;
    });
  }, [enabled, pieces, projection, room]);
}
