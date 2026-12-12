'use client';

/**
 * 감사일기 — 운영 화면 연결 (실제 로그인 커플 · Firestore)
 *
 * page.tsx 는 이 컴포넌트들을 기존 슬롯(HomeView.dailyDiscoverySlot · ArchiveModal.renderGratitudeArchive ·
 * SettingsView.extraSection)에 끼워 넣기만 한다. 오류(네트워크 · 규칙 미배포 등)가 나면 이 영역만 숨긴다.
 *
 * 읽기 비용
 * - 홈 카드 · 책장: 주 문서(본문 없음)만 실시간 구독.
 * - 본문(암호화)은 공개 보기 · 지난 행복 꺼내보기 · 서재 탭을 열 때만 불러온다.
 * - 공개 전 상대 본문 문서는 어떤 경우에도 읽지 않는다.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type { RoomData } from '@/types/diary';
import { getOrCreateUserId } from '@/lib/roomService';
import { useLanguage } from '@/lib/i18n';
import { soundEngine } from '@/lib/audio';
import FeatureBoundary from '@/components/FeatureBoundary';
import { resolveCoupleMembers, type CoupleMembers } from '@/features/daily-discovery/store';
import type { GratitudeEntry, GratitudeItem, GratitudeWeek } from '../types';
import { getLatestArrivedWeekKey, isArrivalSunday } from '../schedule';
import { countGratitudeMoments, emptyGratitudeItems, listRevealedMoments } from '../rules';
import { buildGratitudeArchive } from '../archive';
import { WEEKLY_GRATITUDE_ENABLED } from '../flags';
import { clearGratitudeDraft, loadGratitudeDraft, saveGratitudeDraft } from '../drafts';
import { syncGratitudeReminder } from '../reminder';
import { weekFromDoc, type GratitudeStore, type GratitudeWeekDoc } from '../store';
import { getGratitudeStore } from '../firestore';
import GratitudeHomeCard from '../components/GratitudeHomeCard';
import GratitudeComposer from '../components/GratitudeComposer';
import GratitudeRevealSheet from '../components/GratitudeRevealSheet';
import GratitudeJar from '../components/GratitudeJar';
import GratitudeArchive from '../components/GratitudeArchive';

type GratitudePrefs = { notify?: boolean };
type RoomWithPrefs = RoomData & {
  memberInfo: Record<string, RoomData['memberInfo'][string] & { gratitudePrefs?: GratitudePrefs }>;
};

const TOAST = {
  ko: {
    sealed: (name: string) => `🍀 감사 노트를 봉인했어요. ${name} 님도 봉인하면 함께 열려요.`,
    sealFailed: '봉인하지 못했어요. 잠시 후 다시 시도해 주세요.',
    loadFailed: '감사일기를 불러오지 못했어요.',
    retry: '다시 불러오기',
    loading: '감사일기를 펼치는 중…',
    settingsTitle: '감사일기',
    notify: '일요일 아침 감사 노트 알림',
    notifyHint: '매주 일요일 오전 8시에 알려 드려요',
    saveFailed: '저장하지 못했어요.',
  },
  en: {
    sealed: (name: string) => `🍀 Sealed. It opens when ${name} seals too.`,
    sealFailed: "Couldn't seal. Please try again.",
    loadFailed: "Couldn't load your gratitude notes.",
    retry: 'Retry',
    loading: 'Opening your gratitude notes…',
    settingsTitle: 'Gratitude',
    notify: 'Sunday gratitude note reminder',
    notifyHint: 'Every Sunday at 8 AM (KST)',
    saveFailed: "Couldn't save.",
  },
};

function useLang(): 'ko' | 'en' {
  const { language } = useLanguage();
  return language === 'en' ? 'en' : 'ko';
}

function useMembers(roomData: RoomData | null | undefined, userName: string): CoupleMembers | null {
  return useMemo(() => {
    if (!roomData || typeof window === 'undefined') return null;
    return resolveCoupleMembers(roomData, getOrCreateUserId(), userName);
  }, [roomData, userName]);
}

function useStore(roomCode: string | null | undefined) {
  const [store, setStore] = useState<GratitudeStore | null>(null);
  useEffect(() => {
    let alive = true;
    if (!roomCode) return;
    getGratitudeStore(roomCode)
      .then((s) => alive && setStore(s))
      .catch((e) => console.warn('[Gratitude] store init failed:', e));
    return () => {
      alive = false;
    };
  }, [roomCode]);
  return roomCode ? store : null;
}

function useClock(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, intervalMs);
    const onVis = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [intervalMs]);
  return now;
}

/** 모든 주의 상태 문서 실시간 구독 (본문 없음) */
export function useGratitudeWeeks(store: GratitudeStore | null) {
  const [weeks, setWeeks] = useState<GratitudeWeekDoc[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!store) return;
    return store.subscribeWeeks(
      (w) => setWeeks(w),
      (e) => {
        console.warn('[Gratitude] subscribe failed:', e);
        setFailed(true);
      }
    );
  }, [store]);
  return { weeks: store ? weeks : null, failed };
}

/** 홈 카드용: 본문 없이 개수만 맞춘 주 (공개 전 상대 항목 수는 넣지 않음) */
export function weekForCard(d: GratitudeWeekDoc, myId: string): GratitudeWeek {
  const w = weekFromDoc(d);
  for (const [uid, e] of Object.entries(w.entries)) {
    const visible = uid === myId || Boolean(d.revealedAt);
    const n = visible ? (d.itemCount?.[uid] ?? 0) : 0;
    w.entries[uid] = { ...e, items: Array.from({ length: n }, (_, i) => ({ id: `${uid}-${i}`, text: '', photo: null })) };
  }
  return w;
}

/* ------------------------------------------------------------------ */
/* 작성 · 공개 흐름 (홈 카드와 서재 탭이 함께 사용)                            */
/* ------------------------------------------------------------------ */

function useComposeFlow(opts: {
  roomCode: string;
  store: GratitudeStore | null;
  members: CoupleMembers | null;
  userName: string;
  weekDoc: (weekKey: string) => GratitudeWeekDoc | null;
  onToast?: (msg: string) => void;
  onSealed?: () => void;
}) {
  const { roomCode, store, members, userName, weekDoc, onToast, onSealed } = opts;
  const t = TOAST[useLang()];
  const [composeWeek, setComposeWeek] = useState<string | null>(null);
  const [composeItems, setComposeItems] = useState<GratitudeItem[]>([]);
  const [draftTick, setDraftTick] = useState(0);
  const [revealWeek, setRevealWeek] = useState<GratitudeWeek | null>(null);
  const [revealAnimate, setRevealAnimate] = useState(false);
  const me = members ? { id: members.myId, name: members.myName || userName } : null;
  const partner = members ? { id: members.partnerId, name: members.partnerName } : null;
  const who = members ? { myId: members.myId, partnerId: members.partnerId } : null;

  const draftOf = useCallback(
    (weekKey: string) => (members ? loadGratitudeDraft(roomCode, weekKey, members.myId) : null),
    // draftTick: 초안 저장 후 다시 읽기
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomCode, members, draftTick]
  );

  const openCompose = (weekKey: string) => {
    const doc = weekDoc(weekKey);
    if (!store || !me || !doc || doc.sealedAt?.[me.id]) return;
    if (!doc.openedAt?.[me.id]) store.markOpened(weekKey, me.id).catch((e) => console.warn('[Gratitude] open failed:', e));
    setComposeItems(draftOf(weekKey)?.items ?? emptyGratitudeItems());
    setComposeWeek(weekKey);
  };

  const openReveal = async (weekKey: string, animate: boolean) => {
    const doc = weekDoc(weekKey);
    if (!store || !who || !doc) return;
    try {
      const w = await store.hydrateWeek(doc, who);
      setRevealAnimate(animate);
      setRevealWeek(w);
    } catch (e) {
      console.warn('[Gratitude] load reveal failed:', e);
      onToast?.(t.loadFailed);
    }
  };

  const composeDoc = composeWeek ? weekDoc(composeWeek) : null;
  const elements =
    store && me && partner && who ? (
      <>
        <GratitudeComposer
          isOpen={Boolean(composeDoc)}
          weekKey={composeWeek ?? ''}
          initialItems={composeItems}
          partnerName={partner.name}
          partnerAlreadySealed={Boolean(composeDoc?.sealedAt?.[partner.id])}
          onDraftChange={(items) => {
            if (!composeWeek) return;
            saveGratitudeDraft(roomCode, composeWeek, me.id, items);
            setDraftTick((n) => n + 1);
          }}
          onSeal={async (items) => {
            const wk = composeWeek;
            setComposeWeek(null);
            if (!wk) return;
            try {
              const r = await store.seal(wk, who, items);
              if (!r.ok) {
                // 실패해도 초안은 남겨 두어 다시 시도할 수 있다
                saveGratitudeDraft(roomCode, wk, me.id, items);
                setDraftTick((n) => n + 1);
                onToast?.(r.error ?? t.sealFailed);
                return;
              }
              clearGratitudeDraft(roomCode, wk, me.id);
              setDraftTick((n) => n + 1);
              soundEngine.playTileSlideSound();
              onSealed?.();
              if (r.revealedNow) {
                const doc = await store.getWeek(wk);
                if (doc) {
                  setRevealAnimate(true);
                  setRevealWeek(await store.hydrateWeek(doc, who));
                }
              } else onToast?.(t.sealed(partner.name));
            } catch (e) {
              console.warn('[Gratitude] seal failed:', e);
              saveGratitudeDraft(roomCode, wk, me.id, items);
              setDraftTick((n) => n + 1);
              onToast?.(t.sealFailed);
            }
          }}
          onClose={() => setComposeWeek(null)}
        />
        <GratitudeRevealSheet
          isOpen={Boolean(revealWeek)}
          week={revealWeek}
          me={me}
          partner={partner}
          animate={revealAnimate}
          onClose={() => {
            setRevealWeek(null);
            setRevealAnimate(false);
          }}
        />
      </>
    ) : null;

  return { openCompose, openReveal, draftOf, elements };
}

/* ------------------------------------------------------------------ */
/* 홈 카드 + 작성 · 공개 · 지난 행복 꺼내보기                                  */
/* ------------------------------------------------------------------ */

function GratitudeHomeInner({
  roomCode,
  roomData,
  userName,
  onToast,
}: {
  roomCode: string;
  roomData: RoomData | null;
  userName: string;
  onToast?: (msg: string) => void;
}) {
  const lang = useLang();
  const t = TOAST[lang];
  const members = useMembers(roomData, userName);
  const store = useStore(roomCode);
  const now = useClock();
  const isSundayOpen = isArrivalSunday(now);
  const latestKey = getLatestArrivedWeekKey(now);
  const { weeks, failed } = useGratitudeWeeks(store);
  const [ensureFailed, setEnsureFailed] = useState(false);
  const [jar, setJar] = useState<{ open: boolean; weeks: GratitudeWeek[] | null }>({ open: false, weeks: null });
  const byKey = useMemo(() => new Map((weeks ?? []).map((w) => [w.weekKey, w])), [weeks]);
  const flow = useComposeFlow({ roomCode, store, members, userName, weekDoc: (k) => byKey.get(k) ?? null, onToast });

  // 매주 일요일 08:00(KST) 이후에만 이번 주 노트 확정 (그 전에는 잠금 상태 유지)
  useEffect(() => {
    if (!store || !members || !isSundayOpen) return;
    store.ensureLatestWeek().catch((e) => {
      console.warn('[Gratitude] ensure week failed:', e);
      setEnsureFailed(true);
    });
  }, [store, members, latestKey, isSundayOpen]);

  const myInfo = members ? (roomData as RoomWithPrefs | null)?.memberInfo?.[members.myId] : undefined;
  const notifyPref = myInfo?.gratitudePrefs?.notify !== false;
  useEffect(() => {
    if (!members) return;
    void syncGratitudeReminder(notifyPref, lang);
  }, [members, notifyPref, lang]);

  if (!members || failed || ensureFailed || !weeks || !store) return null;
  const me = { id: members.myId, name: members.myName || userName };
  const partner = { id: members.partnerId, name: members.partnerName };
  const current = byKey.get(latestKey) ?? null;
  const cardWeek = current ? weekForCard(current, me.id) : null;
  const myDraft = current ? flow.draftOf(current.weekKey) : null;
  const myCount = current?.sealedAt?.[me.id] ? (current.itemCount?.[me.id] ?? 0) : countGratitudeMoments(myDraft?.items ?? []);
  const older = weeks.filter((w) => w.weekKey < latestKey && !w.sealedAt?.[me.id]).map((w) => w.weekKey).sort();
  const revealedMomentCount = weeks.filter((w) => w.revealedAt).reduce((n, w) => n + Object.values(w.itemCount ?? {}).reduce((a, b) => a + b, 0), 0);

  const openJar = async () => {
    setJar({ open: true, weeks: null });
    try {
      const revealed = weeks.filter((w) => w.revealedAt);
      const full = await Promise.all(revealed.map((d) => store.hydrateWeek(d, { myId: me.id, partnerId: partner.id })));
      setJar({ open: true, weeks: full });
    } catch (e) {
      console.warn('[Gratitude] jar load failed:', e);
      setJar({ open: false, weeks: null });
      onToast?.(t.loadFailed);
    }
  };

  return (
    <>
      <GratitudeHomeCard
        nowMs={now}
        week={isSundayOpen ? cardWeek : null}
        me={me}
        partner={partner}
        myCount={myCount}
        hasDraft={Boolean(myDraft && countGratitudeMoments(myDraft.items) > 0)}
        olderPendingWeekKeys={isSundayOpen ? older : []}
        revealedMomentCount={revealedMomentCount}
        lockedUntilSunday={!isSundayOpen}
        onLockedClick={() =>
          onToast?.(
            lang === 'en'
              ? '🍀 Gratitude letters open every Sunday at 8 AM (KST).'
              : '🍀 감사 편지는 매주 일요일 오전 8시에 열려요.'
          )
        }
        onOpenNote={(weekKey) => {
          if (!isSundayOpen) return;
          const doc = byKey.get(weekKey);
          if (doc && !doc.openedAt?.[me.id]) store.markOpened(weekKey, me.id).catch((e) => console.warn('[Gratitude] open failed:', e));
        }}
        onWrite={(weekKey) => {
          if (!isSundayOpen) return;
          flow.openCompose(weekKey);
        }}
        onViewReveal={(weekKey) => void flow.openReveal(weekKey, false)}
        onOpenJar={() => void openJar()}
      />
      {flow.elements}
      <GratitudeJar
        isOpen={jar.open && Boolean(jar.weeks)}
        moments={jar.weeks ? listRevealedMoments(jar.weeks) : []}
        members={{ [me.id]: me, [partner.id]: partner }}
        onClose={() => setJar({ open: false, weeks: null })}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 서재 · 감사일기 탭                                                     */
/* ------------------------------------------------------------------ */

function GratitudeLibraryInner({
  roomCode,
  roomData,
  userName,
  onToast,
}: {
  roomCode: string;
  roomData: RoomData | null;
  userName: string;
  onToast?: (msg: string) => void;
}) {
  const lang = useLang();
  const t = TOAST[lang];
  const members = useMembers(roomData, userName);
  const store = useStore(roomCode);
  const [weeks, setWeeks] = useState<GratitudeWeek[] | null>(null);
  const [docs, setDocs] = useState<Map<string, GratitudeWeekDoc>>(new Map());
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const flow = useComposeFlow({ roomCode, store, members, userName, weekDoc: (k) => docs.get(k) ?? null, onToast, onSealed: () => setReload((n) => n + 1) });

  useEffect(() => {
    if (!store || !members) return;
    let alive = true;
    const who = { myId: members.myId, partnerId: members.partnerId };
    store
      .listWeeks()
      .then((list) => {
        if (alive) setDocs(new Map(list.map((d) => [d.weekKey, d])));
        return Promise.all(list.map((d) => store.hydrateWeek(d, who)));
      })
      .then((w) => {
        if (!alive) return;
        setWeeks(w);
        setError(false);
      })
      .catch((e) => {
        console.warn('[Gratitude] archive load failed:', e);
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [store, members, reload]);

  const entries = useMemo(
    () => (weeks && members ? buildGratitudeArchive(weeks, { myId: members.myId, partnerId: members.partnerId }, lang) : []),
    [weeks, members, lang]
  );

  if (!members) return null;
  if (error && !weeks) {
    return (
      <div className="py-14 text-center space-y-3">
        <p className="font-serif-warm text-stone-600 text-sm">{t.loadFailed}</p>
        <button
          type="button"
          onClick={() => {
            setError(false);
            setReload((n) => n + 1);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#6B1724] text-white rounded-xl text-xs font-serif-warm font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {t.retry}
        </button>
      </div>
    );
  }
  if (!weeks) {
    return (
      <div className="py-14 text-center text-stone-500 font-serif-warm text-sm">
        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#6B1724]" />
        {t.loading}
      </div>
    );
  }
  return (
    <>
      <GratitudeArchive
        entries={entries}
        me={{ id: members.myId, name: members.myName || userName }}
        partner={{ id: members.partnerId, name: members.partnerName }}
        onWrite={flow.openCompose}
      />
      {flow.elements}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 설정 · 감사일기 알림                                                    */
/* ------------------------------------------------------------------ */

function GratitudeSettingsInner({
  roomCode,
  roomData,
  userName,
  onToast,
}: {
  roomCode: string;
  roomData: RoomData | null;
  userName: string;
  onToast?: (msg: string) => void;
}) {
  const lang = useLang();
  const t = TOAST[lang];
  const members = useMembers(roomData, userName);
  const store = useStore(roomCode);
  const [pending, setPending] = useState<boolean | null>(null);
  if (!members) return null;
  const saved = (roomData as RoomWithPrefs | null)?.memberInfo?.[members.myId]?.gratitudePrefs?.notify !== false;
  const on = pending ?? saved;
  const toggle = async () => {
    if (!store) return;
    const next = !on;
    setPending(next);
    try {
      await store.setNotify(members.myId, next);
      await syncGratitudeReminder(next, lang);
      soundEngine.playTileSlideSound();
    } catch (e) {
      console.warn('[Gratitude] prefs save failed:', e);
      setPending(null);
      onToast?.(t.saveFailed);
    }
  };
  return (
    <div className="bg-[#FDFBF7] rounded-2xl border border-[#E8DFD3] shadow-2xs overflow-hidden" data-testid="gratitude-settings">
      <div className="px-4 pt-3 pb-2 text-[11px] font-semibold tracking-wide text-stone-500">{t.settingsTitle}</div>
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div>
          <div className="text-[13.5px] font-serif-warm text-stone-800">{t.notify}</div>
          <div className="text-[11.5px] text-stone-500 mt-0.5">{t.notifyHint}</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={t.notify}
          data-testid="gratitude-notify-toggle"
          onClick={() => void toggle()}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${on ? 'bg-[#6B1724]' : 'bg-stone-300'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** 기능을 끈 배포에서는 기기에 예약된 일요일 알림도 지운다 */
function GratitudeReminderCleanup() {
  useEffect(() => {
    void syncGratitudeReminder(false);
  }, []);
  return null;
}

export function GratitudeHome(props: React.ComponentProps<typeof GratitudeHomeInner>) {
  if (!WEEKLY_GRATITUDE_ENABLED) return <GratitudeReminderCleanup />;
  return (
    <FeatureBoundary name="Gratitude">
      <GratitudeHomeInner {...props} />
    </FeatureBoundary>
  );
}

export function GratitudeLibrary(props: React.ComponentProps<typeof GratitudeLibraryInner>) {
  if (!WEEKLY_GRATITUDE_ENABLED) return null;
  return (
    <FeatureBoundary name="GratitudeLibrary">
      <GratitudeLibraryInner {...props} />
    </FeatureBoundary>
  );
}

export function GratitudeSettings(props: React.ComponentProps<typeof GratitudeSettingsInner>) {
  if (!WEEKLY_GRATITUDE_ENABLED) return null;
  return (
    <FeatureBoundary name="GratitudeSettings">
      <GratitudeSettingsInner {...props} />
    </FeatureBoundary>
  );
}

export type { GratitudeEntry };
export { WEEKLY_GRATITUDE_ENABLED };
