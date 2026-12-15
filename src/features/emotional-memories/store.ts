import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import { decryptText, encryptTextStrict } from '@/lib/crypto';

type SidecarKind = 'highlights' | 'emotions';
type Scope = { room: string; diary: string; salt: string; userUid: string };
type Envelope = { schemaVersion: 2; ownerUid: string; ciphertext: string };

export function emotionalStore(db: Firestore, scope: Scope) {
  if (!scope.salt) throw new Error('EMOTIONAL_STORE_ROOM_SALT_REQUIRED');
  const root = doc(db, 'rooms', scope.room, 'emotionalAccess', scope.diary);
  const entry = (kind: SidecarKind, id: string) => doc(collection(root, kind), id);
  async function read<T>(stored: Envelope | undefined, decode: (payload: unknown, owner: string) => T | null): Promise<T | null> {
    if (!stored || stored.schemaVersion !== 2 || !stored.ciphertext.startsWith('e2ee:v1:')) return null;
    const plain = await decryptText(scope.room, stored.ciphertext, scope.salt);
    return decode(JSON.parse(plain), stored.ownerUid);
  }

  return {
    async save(kind: SidecarKind, id: string, value: unknown) {
      const ciphertext = await encryptTextStrict(scope.room, JSON.stringify(value), scope.salt);
      await setDoc(entry(kind, id), { schemaVersion: 2, ownerUid: scope.userUid, ciphertext, updatedAt: serverTimestamp(), ...(kind === 'emotions' ? { source: 'MANUAL' } : {}) });
    },
    remove(kind: SidecarKind, id: string) {
      return deleteDoc(entry(kind, id));
    },
    watchHighlights<T>(decode: (payload: unknown, owner: string, id?: string) => T | null, publish: (items: T[]) => void, reportError: () => void) {
      let version = 0;
      let verified = false;
      const unsubscribe = onSnapshot(collection(root, 'highlights'), { includeMetadataChanges: true }, (snapshot) => {
        if (!snapshot.metadata.fromCache) verified = true;
        if (!verified) return;
        const next = ++version;
        Promise.all(snapshot.docs.map((item) => read(item.data() as Envelope, (payload, owner) => decode(payload, owner, item.id)).catch(() => null)))
          .then((rows) => { if (next === version) publish(rows.flatMap((row) => row === null ? [] : [row])); });
      }, () => { version++; publish([]); reportError(); });
      return () => { version++; unsubscribe(); };
    },
    watchEmotion<T>(decode: (payload: unknown, owner: string) => T | null, publish: (value: T | null) => void, reportError: () => void) {
      let version = 0;
      let verified = false;
      const unsubscribe = onSnapshot(entry('emotions', 'current'), { includeMetadataChanges: true }, (snapshot) => {
        if (!snapshot.metadata.fromCache) verified = true;
        if (!verified) return;
        const next = ++version;
        read(snapshot.data() as Envelope | undefined, decode).then((value) => {
          if (next === version) publish(value);
        }).catch(() => { if (next === version) { publish(null); reportError(); } });
      }, () => { version++; publish(null); reportError(); });
      return () => { version++; unsubscribe(); };
    },
  };
}
