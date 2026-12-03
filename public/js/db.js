// Minimal IndexedDB wrapper. Two stores, kept separate on purpose:
// "books"    -> { id, title, author, cover, file, addedAt }
// "progress" -> { id, cfi, percentage, lastRead }
// A future sync layer can mirror these two stores by id without touching reader code.

const DB_NAME = 'ereader';
const DB_VERSION = 1;
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('progress')) {
        db.createObjectStore('progress', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(storeName, mode) {
  return openDb().then(db => db.transaction(storeName, mode).objectStore(storeName));
}

async function hashFile(arrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

const DB = {
  async addBook(book) {
    const store = await tx('books', 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.put(book);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  },

  async getAllBooks() {
    const store = await tx('books', 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  async getBook(id) {
    const store = await tx('books', 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  async deleteBook(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(['books', 'progress'], 'readwrite');
      transaction.objectStore('books').delete(id);
      transaction.objectStore('progress').delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  },

  async setProgress(id, data) {
    const store = await tx('progress', 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.put({ id, ...data });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  },

  async getProgress(id) {
    const store = await tx('progress', 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },

  hashFile,
};
