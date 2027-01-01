/* eslint-disable @typescript-eslint/no-explicit-any */
/** [검수 전용] 메모리 안에서만 동작하는 작은 Firestore 대역. 네트워크 · 운영 데이터와 연결되지 않는다 */
type Data = Record<string, any>;
interface Ref { type: 'doc' | 'col'; path: string; id: string }
interface Query { path: string; filters: [string, string, any][]; order: [string, string][]; max: number }

const docs = new Map<string, Data>();
const watchers = new Set<() => void>();
const SERVER_TIME = { __op: 'time' };
const REMOVE = { __op: 'remove' };
const clone = <T,>(v: T): T => (v && typeof v === 'object' ? (Array.isArray(v) ? v.map(clone) : typeof (v as any).toDate === 'function' ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]))) : v) as T;
const stamp = (ms = Date.now()) => ({ toDate: () => new Date(ms), toMillis: () => ms, seconds: Math.floor(ms / 1000), nanoseconds: 0 });
const resolve = (v: any): any => (v === SERVER_TIME ? stamp() : v && typeof v === 'object' && !Array.isArray(v) && !v.toDate && !v.__op ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== REMOVE).map(([k, x]) => [k, resolve(x)])) : v);
const isMap = (v: any) => v && typeof v === 'object' && !Array.isArray(v) && !v.toDate;
function merge(a: Data, b: Data) { for (const [k, v] of Object.entries(b)) { if (v === REMOVE) delete a[k]; else if (isMap(v) && !v.__op && isMap(a[k])) merge(a[k], v); else a[k] = resolve(v); } return a; }
const emit = () => queueMicrotask(() => watchers.forEach((w) => w()));

const join = (base: any, parts: string[]) => [base?.path, ...parts].filter(Boolean).join('/');
export const doc = (base: any, ...p: string[]): Ref => { const path = base?.type === 'col' && !p.length ? `${base.path}/m${Math.random().toString(36).slice(2, 12)}` : join(base, p); return { type: 'doc', path, id: path.split('/').pop()! }; };
export const collection = (base: any, ...p: string[]): Ref => { const path = join(base, p); return { type: 'col', path, id: path.split('/').pop()! }; };
export const where = (f: string, op: string, v: any) => ({ w: [f, op, v] as [string, string, any] });
export const orderBy = (f: string, d = 'asc') => ({ o: [f, d] as [string, string] });
export const limit = (n: number) => ({ n });
export const query = (c: any, ...q: any[]): Query => ({ path: c.path, filters: [...(c.filters ?? []), ...q.filter((x) => x.w).map((x) => x.w)], order: [...(c.order ?? []), ...q.filter((x) => x.o).map((x) => x.o)], max: q.find((x) => x.n)?.n ?? c.max ?? Infinity });

export class FieldPath { parts: string[]; constructor(...p: string[]) { this.parts = p; } }
/** update(ref, {..}) 와 update(ref, 경로, 값, 경로, 값…) 를 모두 받는다 */
const pairs = (a: any[]): Data => (a.length === 1 ? a[0] : Object.fromEntries(Array.from({ length: a.length / 2 }, (_, i) => [a[i * 2] instanceof FieldPath ? a[i * 2].parts.join('.') : a[i * 2], a[i * 2 + 1]])));

const META = { hasPendingWrites: false, fromCache: false };
const snap = (path: string) => { const d = docs.get(path); return { id: path.split('/').pop()!, ref: doc(null, path), exists: () => Boolean(d), data: () => clone(d), get: (k: string) => clone(field(d, k)), metadata: META }; };
const field = (d: any, k: string) => k.split('.').reduce((v, x) => v?.[x], d);
function run(q: any) {
  const depth = q.path.split('/').length + 1;
  let r = [...docs.keys()].filter((k) => k.startsWith(q.path + '/') && k.split('/').length === depth).map(snap);
  for (const [f, op, v] of q.filters ?? []) r = r.filter((s) => { const x = s.get(f); return op === '==' ? x === v : op === 'in' ? v.includes(x) : op === 'array-contains' ? x?.includes?.(v) : op === '>=' ? x >= v : op === '<=' ? x <= v : op === '>' ? x > v : x < v; });
  for (const [f, d] of [...(q.order ?? [])].reverse()) r.sort((a, b) => { const x = a.get(f), y = b.get(f); return (x < y ? -1 : x > y ? 1 : 0) * (d === 'desc' ? -1 : 1); });
  r = r.slice(0, q.max ?? Infinity);
  return { docs: r, size: r.length, empty: !r.length, forEach: (f: any) => r.forEach(f), docChanges: () => r.map((d) => ({ type: 'added', doc: d })), metadata: META };
}
export const getDoc = async (r: Ref) => snap(r.path);
export const getDocs = async (q: any) => run(q);
function write(path: string, v: Data, mode: 'set' | 'merge' | 'update') {
  if (mode === 'update') {
    const cur = docs.get(path);
    if (!cur) throw Object.assign(new Error('not-found'), { code: 'not-found' });
    const next = clone(cur);
    for (const [k, x] of Object.entries(v)) { const ks = k.split('.'); let o: any = next; for (const q of ks.slice(0, -1)) o = isMap(o[q]) ? o[q] : (o[q] = {}); if (x === REMOVE) delete o[ks.at(-1)!]; else o[ks.at(-1)!] = resolve(x); }
    docs.set(path, next);
  } else docs.set(path, mode === 'merge' ? merge(clone(docs.get(path) ?? {}), v) : resolve(v));
  emit();
}
export const setDoc = async (r: Ref, v: Data, o?: any) => write(r.path, v, o?.merge ? 'merge' : 'set');
export const updateDoc = async (r: Ref, ...v: any[]) => write(r.path, pairs(v), 'update');
export const deleteDoc = async (r: Ref) => { docs.delete(r.path); emit(); };
export const addDoc = async (c: any, v: Data) => { const r = doc(c); write(r.path, v, 'set'); return r; };
export async function runTransaction(_db: any, f: (t: any) => Promise<any>) {
  const later: (() => void)[] = [];
  const t = { get: getDoc, set: (r: Ref, v: Data, o?: any) => { later.push(() => write(r.path, v, o?.merge ? 'merge' : 'set')); return t; }, update: (r: Ref, ...v: any[]) => { later.push(() => write(r.path, pairs(v), 'update')); return t; }, delete: (r: Ref) => { later.push(() => void deleteDoc(r)); return t; } };
  const out = await f(t);
  later.forEach((w) => w());
  return out;
}
export const writeBatch = () => { const l: (() => void)[] = []; return { set: (r: Ref, v: Data, o?: any) => l.push(() => write(r.path, v, o?.merge ? 'merge' : 'set')), update: (r: Ref, ...v: any[]) => l.push(() => write(r.path, pairs(v), 'update')), delete: (r: Ref) => l.push(() => void deleteDoc(r)), commit: async () => l.forEach((w) => w()) }; };
export function onSnapshot(q: any, ...a: any[]) {
  const f = a.find((x) => typeof x === 'function') ?? a.find((x) => x?.next)?.next;
  const read = () => (q.type === 'doc' ? snap(q.path) : run(q));
  const sig = () => JSON.stringify(q.type === 'doc' ? docs.get(q.path) ?? null : run(q).docs.map((d) => [d.id, d.data()]));
  let prev = sig();
  const w = () => { const s = sig(); if (s !== prev) { prev = s; f(read()); } };
  watchers.add(w);
  queueMicrotask(() => watchers.has(w) && f(read()));
  return () => { watchers.delete(w); };
}
export const serverTimestamp = () => SERVER_TIME;
export const deleteField = () => REMOVE;
/** 검수 화면의 시작 데이터 */
export const seed = (path: string, v: Data) => { docs.set(path, v); };
