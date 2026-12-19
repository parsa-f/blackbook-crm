const DB_NAME = 'blackbook_team_chat_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const MAX_CACHED_MESSAGES_PER_ROOM = 200;

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key, value) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeletePrefix(prefix) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCachedTeamChatBootstrap(userId) {
  if (!userId) return null;
  return idbGet(`u:${userId}:bootstrap`);
}

export async function setCachedTeamChatBootstrap(userId, payload) {
  if (!userId || !payload) return;
  await idbSet(`u:${userId}:bootstrap`, {
    data: payload,
    savedAt: Date.now(),
  });
}

export async function getCachedRoomMessages(userId, roomKey) {
  if (!userId || !roomKey) return null;
  return idbGet(`u:${userId}:room:${roomKey}`);
}

export async function setCachedRoomMessages(userId, roomKey, messages, hasMore = false) {
  if (!userId || !roomKey || !Array.isArray(messages)) return;
  const trimmed = messages
    .filter((m) => m && !m._pending && !m._failed)
    .slice(-MAX_CACHED_MESSAGES_PER_ROOM);
  await idbSet(`u:${userId}:room:${roomKey}`, {
    messages: trimmed,
    hasMore: Boolean(hasMore),
    savedAt: Date.now(),
  });
}

export async function clearTeamChatCacheForUser(userId) {
  if (!userId) return;
  await idbDeletePrefix(`u:${userId}:`);
}
