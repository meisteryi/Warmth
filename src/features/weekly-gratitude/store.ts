/**
 * 감사일기 — Firestore 저장소 (운영)
 *
 * 저장 위치 (기존 rooms/{roomCode} 아래, 오늘의 질문과 같은 구조)
 *   rooms/{roomCode}                                                   gratitude.{pushSentWeekKey, pushSentAt}  (서버 알림 중복 방지)
 *                                                                      memberInfo.{uid}.gratitudePrefs.notify
 *   rooms/{roomCode}/gratitudeWeeks/{weekKey}                          한 주의 노트 (도착·펼침·봉인 상태·공개 시각 — 본문 없음)
 *   rooms/{roomCode}/gratitudeWeeks/{weekKey}/entries/{uid}            각자의 감사일기 본문 (암호화)
 *   rooms/{roomCode}/gratitudeWeeks/{weekKey}/entries/{uid}/photos/{itemId}   사진 1장씩 (암호화, 문서 1MB 제한 대비)
 *
 * 정책 (프리뷰에서 승인된 그대로)
 * - 매주 일요일 08:00 KST 도착. 그 주 노트는 도착 이후 처음 앱을 연 사람이 트랜잭션으로 한 번만 만든다 (지난 주 소급 생성 없음).
 * - 각자 독립적으로 작성 · 봉인. 봉인 후 수정 · 삭제 불가. 마감 없음(늦은 작성 허용).
 * - 두 사람이 모두 봉인한 순간 공개. 공개는 되돌릴 수 없다.
 * - 작성 중 초안은 본인 기기에만 보관 (drafts.ts).
 * - 주 문서에는 본문이 없어서 책장 · 홈 카드는 주 문서만 읽는다. 본문은 열람할 때만 불러온다.
 * - 앱은 공개 전 상대 본문 문서를 읽지 않는다. (규칙 수준 차단은 인증 도입 이후 — docs/integration/SECURITY.md)
 *
 * 이 모듈은 Firestore 인스턴스 · 암호화 함수를 주입받아 에뮬레이터 통합 테스트에서 그대로 쓴다.
 */
import {
  collection,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  updateDoc,
  type DocumentData,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type { GratitudeEntry, GratitudeItem, GratitudeWeek } from './types';
import { getGratitudeArrivalMs, getLatestArrivedWeekKey } from './schedule';
import { cleanGratitudeItems, validateGratitudeItems } from './rules';

export const GRATITUDE_SCHEMA_VERSION = 1;

/** rooms/{roomCode}/gratitudeWeeks/{weekKey} — 본문 없는 상태 문서 */
export interface GratitudeWeekDoc {
  schemaVersion: number;
  weekKey: string;
  deliveredAt: string;
  openedAt: Record<string, string>;
  sealedAt: Record<string, string>;
  /** 봉인한 항목 수 · 사진 수 (책 두께 · 홈 카드용. 공개 전 상대 수치는 앱이 쓰지 않는다) */
  itemCount: Record<string, number>;
  photoCount: Record<string, number>;
  revealedAt: string | null;
}

/** rooms/{roomCode}/gratitudeWeeks/{weekKey}/entries/{uid} */
interface EntryDoc {
  memberId: string;
  weekKey: string;
  /** text 는 암호문. photoId 가 있으면 photos/{photoId} 문서에 사진 */
  items: { id: string; text: string; photoId: string | null }[];
  sealedAt: string;
}

interface PhotoDoc {
  memberId: string;
  src: string;
}

export interface GratitudeMembers {
  myId: string;
  partnerId: string;
}

export interface GratitudeStoreDeps {
  db: Firestore;
  roomCode: string;
  encrypt: (plain: string) => Promise<string>;
  decrypt: (cipher: string) => Promise<string>;
  now?: () => number;
}

export type GratitudeStore = ReturnType<typeof createGratitudeStore>;

const asWeek = (data: DocumentData | undefined): GratitudeWeekDoc | null =>
  data && typeof data.weekKey === 'string' ? (data as GratitudeWeekDoc) : null;

/**
 * 주 문서 → 화면용 GratitudeWeek (본문 없이 상태만).
 * entries 에는 봉인 여부를 나타내는 빈 항목만 들어간다. 본문은 hydrateWeek 로 붙인다.
 */
export function weekFromDoc(d: GratitudeWeekDoc): GratitudeWeek {
  const entries: Record<string, GratitudeEntry> = {};
  for (const [uid, at] of Object.entries(d.sealedAt ?? {})) entries[uid] = { memberId: uid, items: [], sealedAt: at };
  return {
    weekKey: d.weekKey,
    deliveredAt: d.deliveredAt,
    openedAt: { ...(d.openedAt ?? {}) },
    entries,
    revealedAt: d.revealedAt ?? null,
  };
}

export function createGratitudeStore({ db, roomCode, encrypt, decrypt, now = () => Date.now() }: GratitudeStoreDeps) {
  const weeksCol = collection(db, 'rooms', roomCode, 'gratitudeWeeks');
  const weekRef = (weekKey: string) => doc(db, 'rooms', roomCode, 'gratitudeWeeks', weekKey);
  const entryRef = (weekKey: string, uid: string) => doc(db, 'rooms', roomCode, 'gratitudeWeeks', weekKey, 'entries', uid);
  const photosCol = (weekKey: string, uid: string) => collection(db, 'rooms', roomCode, 'gratitudeWeeks', weekKey, 'entries', uid, 'photos');
  const photoRef = (weekKey: string, uid: string, id: string) => doc(db, 'rooms', roomCode, 'gratitudeWeeks', weekKey, 'entries', uid, 'photos', id);
  const iso = () => new Date(now()).toISOString();

  /** 가장 최근 도착한 주의 노트를 확정 (이미 있으면 그대로). 두 기기가 동시에 불러도 하나만 생성 */
  async function ensureLatestWeek(): Promise<GratitudeWeekDoc> {
    const t = now();
    const key = getLatestArrivedWeekKey(t);
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(weekRef(key));
      const found = asWeek(snap.data());
      if (found) return found;
      const week: GratitudeWeekDoc = {
        schemaVersion: GRATITUDE_SCHEMA_VERSION,
        weekKey: key,
        deliveredAt: new Date(Math.max(t, getGratitudeArrivalMs(key))).toISOString(),
        openedAt: {},
        sealedAt: {},
        itemCount: {},
        photoCount: {},
        revealedAt: null,
      };
      tx.set(weekRef(key), week);
      return week;
    });
  }

  /** 모든 주의 상태 문서 (본문 없음, 한 주에 문서 1개라 가볍다) */
  function subscribeWeeks(cb: (weeks: GratitudeWeekDoc[]) => void, onError?: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      weeksCol,
      (snap) => cb(snap.docs.map((s) => asWeek(s.data())).filter((w): w is GratitudeWeekDoc => Boolean(w))),
      (e) => onError?.(e)
    );
  }

  async function listWeeks(): Promise<GratitudeWeekDoc[]> {
    const snap = await getDocs(weeksCol);
    return snap.docs.map((s) => asWeek(s.data())).filter((w): w is GratitudeWeekDoc => Boolean(w));
  }

  async function getWeek(weekKey: string): Promise<GratitudeWeekDoc | null> {
    return asWeek((await getDoc(weekRef(weekKey))).data());
  }

  /** 노트 펼침 (사용자별 최초 1회) */
  async function markOpened(weekKey: string, uid: string): Promise<void> {
    await runTransaction(db, async (tx) => {
      const w = asWeek((await tx.get(weekRef(weekKey))).data());
      if (!w || w.openedAt?.[uid]) return;
      tx.update(weekRef(weekKey), new FieldPath('openedAt', uid), iso());
    });
  }

  /**
   * 봉인. 본문을 먼저 암호화한 뒤 트랜잭션 안에서 상태를 다시 확인하고 저장한다.
   * 상대가 이미 봉인했으면 같은 트랜잭션에서 공개 시각을 기록한다.
   */
  async function seal(
    weekKey: string,
    members: GratitudeMembers,
    items: GratitudeItem[]
  ): Promise<{ ok: boolean; error?: string; revealedNow?: boolean }> {
    const t = now();
    if (t < getGratitudeArrivalMs(weekKey)) return { ok: false, error: '아직 이번 주 감사 노트가 도착하지 않았어요.' };
    const v = validateGratitudeItems(items);
    if (!v.ok) return { ok: false, error: v.message };
    const clean = cleanGratitudeItems(items);
    const sealedAt = iso();
    const uid = members.myId;
    const encItems = await Promise.all(
      clean.map(async (it) => ({ id: it.id, text: await encrypt(it.text), photoId: it.photo?.src ? it.id : null }))
    );
    const encPhotos = await Promise.all(
      clean.filter((it) => it.photo?.src).map(async (it) => ({ id: it.id, src: await encrypt(it.photo!.src) }))
    );
    const entry: EntryDoc = { memberId: uid, weekKey, items: encItems, sealedAt };
    return runTransaction(db, async (tx) => {
      const w = asWeek((await tx.get(weekRef(weekKey))).data());
      if (!w) return { ok: false, error: '감사 노트를 찾을 수 없어요.' };
      if (w.sealedAt?.[uid]) return { ok: false, error: '이미 봉인한 감사일기예요.' };
      const partnerSealed = Boolean(w.sealedAt?.[members.partnerId]);
      // 사진 문서 → 본문 문서 → 주 문서 순 (규칙이 getAfter 로 주 문서의 내 봉인 상태를 확인)
      for (const p of encPhotos) tx.set(photoRef(weekKey, uid, p.id), { memberId: uid, src: p.src } satisfies PhotoDoc);
      tx.set(entryRef(weekKey, uid), entry);
      const pairs: unknown[] = [
        new FieldPath('sealedAt', uid),
        sealedAt,
        new FieldPath('itemCount', uid),
        clean.length,
        new FieldPath('photoCount', uid),
        encPhotos.length,
      ];
      if (!w.openedAt?.[uid]) pairs.push(new FieldPath('openedAt', uid), sealedAt);
      if (partnerSealed && !w.revealedAt) pairs.push('revealedAt', sealedAt);
      const [first, firstVal, ...rest] = pairs;
      tx.update(weekRef(weekKey), first as FieldPath, firstVal, ...rest);
      return { ok: true, revealedNow: partnerSealed && !w.revealedAt };
    });
  }

  /** 본문 불러오기. withPhotos=false 면 사진 자리만 남기고(photo: null) 사진 문서는 읽지 않는다 */
  async function loadEntry(weekKey: string, uid: string, withPhotos = true): Promise<GratitudeEntry | null> {
    const data = (await getDoc(entryRef(weekKey, uid))).data() as EntryDoc | undefined;
    if (!data) return null;
    const photoMap = new Map<string, string>();
    if (withPhotos && data.items.some((i) => i.photoId)) {
      const snap = await getDocs(photosCol(weekKey, uid));
      await Promise.all(
        snap.docs.map(async (s) => {
          const p = s.data() as PhotoDoc;
          photoMap.set(s.id, await decrypt(p.src));
        })
      );
    }
    const items: GratitudeItem[] = await Promise.all(
      data.items.map(async (it) => ({
        id: it.id,
        text: await decrypt(it.text),
        photo: it.photoId && photoMap.has(it.photoId) ? { src: photoMap.get(it.photoId)! } : null,
      }))
    );
    return { memberId: data.memberId, items, sealedAt: data.sealedAt };
  }

  /**
   * 한 주를 화면용으로: 내 본문(+공개된 경우 상대 본문).
   * 공개 전 상대 본문 문서는 절대 읽지 않는다.
   */
  async function hydrateWeek(d: GratitudeWeekDoc, members: GratitudeMembers, withPhotos = true): Promise<GratitudeWeek> {
    const base = weekFromDoc(d);
    const [mine, partner] = await Promise.all([
      d.sealedAt?.[members.myId] ? loadEntry(d.weekKey, members.myId, withPhotos) : Promise.resolve(null),
      d.revealedAt && d.sealedAt?.[members.partnerId] ? loadEntry(d.weekKey, members.partnerId, withPhotos) : Promise.resolve(null),
    ]);
    if (mine) base.entries[members.myId] = mine;
    if (partner) base.entries[members.partnerId] = partner;
    return base;
  }

  async function setNotify(uid: string, notify: boolean): Promise<void> {
    await updateDoc(doc(db, 'rooms', roomCode), new FieldPath('memberInfo', uid, 'gratitudePrefs', 'notify'), notify);
  }

  return { ensureLatestWeek, subscribeWeeks, listWeeks, getWeek, markOpened, seal, loadEntry, hydrateWeek, setNotify };
}
