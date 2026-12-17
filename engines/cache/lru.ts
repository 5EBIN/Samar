// Two-level LRU cache: memory first, then a persistent store (IndexedDB in the browser). Keys carry a version, so an
// update never reads an old entry. If the store fails (private mode, quota), the cache keeps working from memory.

export class MemoryLru<V> {
  private map = new Map<string, { v: V; size: number }>();
  private used = 0;
  constructor(readonly cap: number, private sizeOf: (v: V) => number = () => 1) {}
  get(k: string): V | undefined {
    const e = this.map.get(k);
    if (!e) return undefined;
    this.map.delete(k); this.map.set(k, e);
    return e.v;
  }
  set(k: string, v: V) {
    const old = this.map.get(k);
    if (old) { this.used -= old.size; this.map.delete(k); }
    const size = this.sizeOf(v);
    if (size > this.cap) return;
    this.map.set(k, { v, size }); this.used += size;
    for (const [key, e] of this.map) {
      if (this.used <= this.cap) break;
      this.map.delete(key); this.used -= e.size;
    }
  }
  keys() { return [...this.map.keys()]; }
  get bytes() { return this.used; }
}

/** What the persistent level needs; idbStore() is the browser one. */
export interface Store<V> {
  get(k: string): Promise<V | undefined>;
  set(k: string, v: V): Promise<void>;
  /** Drop least recently used entries until at most `keep` remain. */
  trim(keep: number): Promise<void>;
}

export class TwoLevelCache<V> {
  private mem: MemoryLru<V>;
  private store: Store<V> | null;
  constructor(readonly version: string, o: { memCap: number; sizeOf?: (v: V) => number; store?: Store<V> | null; storeKeep?: number }) {
    this.mem = new MemoryLru(o.memCap, o.sizeOf);
    this.store = o.store ?? null;
    this.storeKeep = o.storeKeep ?? 500;
  }
  private storeKeep: number;
  private key = (k: string) => `${this.version}:${k}`;
  getSync(k: string) { return this.mem.get(this.key(k)); }
  async get(k: string): Promise<V | undefined> {
    const hit = this.mem.get(this.key(k));
    if (hit !== undefined || !this.store) return hit;
    try {
      const v = await this.store.get(this.key(k));
      if (v !== undefined) this.mem.set(this.key(k), v);
      return v;
    } catch { this.store = null; return undefined; }
  }
  async set(k: string, v: V) {
    this.mem.set(this.key(k), v);
    if (!this.store) return;
    try { await this.store.set(this.key(k), v); await this.store.trim(this.storeKeep); } catch { this.store = null; }
  }
  /** Load these keys from the persistent level into memory, so the next synchronous reads hit. */
  async warm(keys: readonly string[]) {
    await Promise.all(keys.filter(k => this.mem.get(this.key(k)) === undefined).map(k => this.get(k)));
  }
  setSync(k: string, v: V) { this.mem.set(this.key(k), v); void this.set(k, v); }
  get persistent() { return this.store !== null; }
}

/** IndexedDB store: one object store, entries {k, v, t}; `t` (last use) drives trimming. Null if IndexedDB is missing. */
export function idbStore<V>(dbName: string): Store<V> | null {
  if (typeof indexedDB === 'undefined') return null;
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise((res, rej) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('e', { keyPath: 'k' }).createIndex('t', 't');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void) => {
    const d = await open();
    return new Promise<T | undefined>((res, rej) => {
      const t = d.transaction('e', mode), req = f(t.objectStore('e'));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    async get(k) {
      const e = await tx<{ k: string; v: V; t: number } | undefined>('readonly', s => s.get(k));
      if (e) void tx('readwrite', s => s.put({ ...e, t: Date.now() })).catch(() => {});
      return e?.v;
    },
    async set(k, v) { await tx('readwrite', s => s.put({ k, v, t: Date.now() })); },
    async trim(keep) {
      const n = (await tx<number>('readonly', s => s.count())) ?? 0;
      if (n <= keep) return;
      let drop = n - keep;
      await tx('readwrite', s => {
        const c = s.index('t').openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur && drop-- > 0) { cur.delete(); cur.continue(); } };
      });
    },
  };
}
