// Minimal IndexedDB wrapper. Everything lives on-device.
const DB_NAME = 'pockettavern';
const DB_VERSION = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('characters')) db.createObjectStore('characters', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('chats')) {
          const chats = db.createObjectStore('chats', { keyPath: 'id' });
          chats.createIndex('charId', 'charId');
        }
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function request(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const r = fn(tx.objectStore(store));
    let result;
    if (r) r.onsuccess = () => { result = r.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const get = (store, key) => request(store, 'readonly', (s) => s.get(key));
export const getAll = (store) => request(store, 'readonly', (s) => s.getAll());

// ---------- character list without pictures ----------
// Pictures are by far the biggest part of a character. Lists use these records,
// which have a short `avatarSig` instead of `avatar`. They are for reading only:
// saving one would lose the picture, so change characters with update().
let light = null; // id -> record, once loaded
let writes = 0;
export const pictureSig = (a) => (a ? `${a.length}:${a.slice(a.length >> 1, (a.length >> 1) + 24)}:${a.slice(-24)}` : '');
function lighten(c) {
  const { avatar, ...rest } = c;
  rest.avatarSig = pictureSig(avatar);
  return rest;
}
const noteChar = (c) => { writes++; if (light) light.set(c.id, lighten(c)); };

export async function charList() {
  if (light) return [...light.values()];
  const before = writes;
  const map = new Map();
  // A cursor reads one character at a time, so the pictures are never all in memory.
  await request('characters', 'readonly', (s) => {
    s.openCursor().onsuccess = (e) => {
      const cur = e.target.result;
      if (!cur) return;
      map.set(cur.value.id, lighten(cur.value));
      cur.continue();
    };
    return null;
  });
  if (before === writes) light = map;
  return [...map.values()];
}
// Another tab may have changed something while this one was in the background.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { writes++; light = null; } });

/** Change some fields of a stored character, keeping everything else (and its picture). */
export async function update(id, fields) {
  let saved = null;
  await request('characters', 'readwrite', (s) => {
    s.get(id).onsuccess = (e) => {
      if (!e.target.result) return;
      saved = { ...e.target.result, ...fields };
      s.put(saved);
    };
    return null;
  });
  if (saved) noteChar(saved);
}

/** Write several [value, key] pairs in ONE transaction: all land or none do. */
export const putMany = (store, pairs) => request(store, 'readwrite', (s) => { pairs.forEach(([v, k]) => s.put(v, k)); return null; });
export async function put(store, value, key) {
  const r = await request(store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key)));
  if (store === 'characters') noteChar(value);
  return r;
}
export async function del(store, key) {
  await request(store, 'readwrite', (s) => s.delete(key));
  if (store === 'characters') { writes++; if (light) light.delete(key); }
}
export async function clear(store) {
  await request(store, 'readwrite', (s) => s.clear());
  if (store === 'characters') { writes++; light = null; }
}
export const byIndex = (store, index, value) => request(store, 'readonly', (s) => s.index(index).getAll(value));

export function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}
