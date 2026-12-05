// Persistence: IndexedDB with an in-memory fallback.
// Stores: 'seasons' (full season saves), 'casts' (saved cast setups), 'kv' (autosave + working setup).
const DB_NAME = 'campbb-sim';
const DB_VERSION = 1;
let dbPromise = null;
const memory = { seasons: new Map(), casts: new Map(), kv: new Map() };

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of ['seasons', 'casts', 'kv']) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  if (!db) return fn(null);
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const os = t.objectStore(store);
    let result;
    Promise.resolve(fn(os)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function put(store, key, value) {
  const db = await open();
  if (!db) { memory[store].set(key, structuredClone(value)); return; }
  await tx(store, 'readwrite', os => reqP(os.put(value, key)));
}

export async function get(store, key) {
  const db = await open();
  if (!db) return structuredClone(memory[store].get(key));
  return tx(store, 'readonly', os => reqP(os.get(key)));
}

export async function del(store, key) {
  const db = await open();
  if (!db) { memory[store].delete(key); return; }
  await tx(store, 'readwrite', os => reqP(os.delete(key)));
}

export async function all(store) {
  const db = await open();
  if (!db) return [...memory[store].values()].map(v => structuredClone(v));
  return tx(store, 'readonly', os => reqP(os.getAll()));
}

// --- Season helpers -----------------------------------------------------------
export async function saveSeason(state) {
  const rec = { id: state.id, name: state.name, savedAt: Date.now(), week: state.weekState?.label || 'Not started', finished: state.finished, state: JSON.parse(JSON.stringify(state)) };
  await put('seasons', state.id, rec);
  return rec;
}
export const listSeasons = async () => (await all('seasons')).map(r => ({ id: r.id, name: r.name, savedAt: r.savedAt, week: r.week, finished: r.finished })).sort((a, b) => b.savedAt - a.savedAt);
export const loadSeason = async (id) => (await get('seasons', id))?.state;
export const deleteSeason = (id) => del('seasons', id);

export async function saveCast(name, setup) {
  const id = 'cast_' + Date.now().toString(36);
  await put('casts', id, { id, name, savedAt: Date.now(), setup: JSON.parse(JSON.stringify(setup)) });
  return id;
}
export const listCasts = async () => (await all('casts')).sort((a, b) => b.savedAt - a.savedAt);
export const deleteCast = (id) => del('casts', id);

export const setKV = (k, v) => put('kv', k, v);
export const getKV = (k) => get('kv', k);

// --- Export / import ----------------------------------------------------------
export function exportBlob(obj, kind) {
  const payload = { app: 'campbb-sim', kind, version: 1, exportedAt: new Date().toISOString(), data: obj };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}
export function parseImport(text) {
  const p = JSON.parse(text);
  if (p.app !== 'campbb-sim' || !p.data) throw new Error('Not a Camp BB Simulator file');
  return p;
}
