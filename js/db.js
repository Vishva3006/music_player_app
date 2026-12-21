// IndexedDB Offline Storage for Aurum Audio
const DB_NAME = 'aurum-audio-db';
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('tracks')) {
        db.createObjectStore('tracks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('playlists')) {
        db.createObjectStore('playlists', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txPromise(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export const db = {
  getAllTracks: () => txPromise('tracks', 'readonly', (s) => s.getAll()),
  putTrack: (track) => txPromise('tracks', 'readwrite', (s) => s.put(track)),
  deleteTrack: (id) => txPromise('tracks', 'readwrite', (s) => s.delete(id)),

  getAllPlaylists: () => txPromise('playlists', 'readonly', (s) => s.getAll()),
  putPlaylist: (pl) => txPromise('playlists', 'readwrite', (s) => s.put(pl)),
  deletePlaylist: (id) => txPromise('playlists', 'readwrite', (s) => s.delete(id)),

  getSetting: (key) => txPromise('settings', 'readonly', (s) => s.get(key)).then((r) => (r ? r.value : null)),
  setSetting: (key, value) => txPromise('settings', 'readwrite', (s) => s.put({ key, value }))
};

export async function getStorageSummary() {
  if (!navigator.storage || !navigator.storage.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    const usedMB = ((est.usage || 0) / (1024 * 1024)).toFixed(1);
    return `${usedMB} MB stored offline`;
  } catch {
    return null;
  }
}
