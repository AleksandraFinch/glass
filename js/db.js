/* Glass Archive — IndexedDB wrapper. Stores: pieces, images, projects, settings, photos. */
(function () {
  const DB_NAME = 'glass-archive';
  const DB_VERSION = 2;
  let dbPromise = null;

  // Copy every legacy 'images' record into 'photos' as the piece's MAIN photo,
  // then empty the old store. Runs inside the versionchange transaction so both
  // stores are reachable. Exposed on window for headless testing.
  function migrateImagesToPhotos(tx) {
    const imagesStore = tx.objectStore('images');
    const photosStore = tx.objectStore('photos');
    const getReq = imagesStore.getAll();
    getReq.onsuccess = () => {
      const records = getReq.result || [];
      for (const rec of records) {
        photosStore.put({
          id: rec.pieceId + '-main',
          ownerType: 'piece',
          ownerId: rec.pieceId,
          kind: 'MAIN',
          full: rec.full,
          thumb: rec.thumb,
          addedAt: Date.now(),
        });
      }
      imagesStore.clear();
    };
    return getReq;
  }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const tx = req.transaction;              // versionchange transaction
        if (!db.objectStoreNames.contains('pieces')) db.createObjectStore('pieces', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'pieceId' });
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('photos')) {
          db.createObjectStore('photos', { keyPath: 'id' });
          // Migrate legacy single-image records into the new photos store.
          migrateImagesToPhotos(tx);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function run(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const request = fn(t.objectStore(store));
      t.oncomplete = () => resolve(request ? request.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  window.GDB = {
    getAll: (store) => run(store, 'readonly', (s) => s.getAll()),
    get: (store, key) => run(store, 'readonly', (s) => s.get(key)),
    put: (store, value) => run(store, 'readwrite', (s) => s.put(value)),
    del: (store, key) => run(store, 'readwrite', (s) => s.delete(key)),
    clear: (store) => run(store, 'readwrite', (s) => s.clear()),
  };
  // Exposed for the migration test harness.
  window.GDBMigrate = migrateImagesToPhotos;
})();
