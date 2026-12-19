const DB_NAME = 'blackbook_offline_db_v1';
const DB_VERSION = 1;
const STORE_API = 'api_cache';
const STORE_BUSINESSES = 'businesses';

const MAX_API_ENTRIES = 320;
const MAX_BUSINESS_ENTRIES = 1600;
const LAST_ONLINE_LS_KEY = 'blackbook_last_online_at_v1';

let dbPromise = null;
let activeCacheUserId = 'anon';
let persistentStorageRequested = false;

let metaState = {
  isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
  servingFromCache: false,
  lastNetworkFailAt: null,
  lastOnlineAt: (() => {
    if (typeof window === 'undefined') return null;
    try {
      const v = Number(localStorage.getItem(LAST_ONLINE_LS_KEY));
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch {
      return null;
    }
  })(),
  lastCacheHitAt: null,
};

const metaListeners = new Set();
let outboxOverlayProvider = null;

export function registerOutboxOverlayProvider(fn) {
  outboxOverlayProvider = typeof fn === 'function' ? fn : null;
}

export function getOutboxOverlays() {
  if (typeof outboxOverlayProvider === 'function') {
    try {
      return outboxOverlayProvider() || {};
    } catch {
      return {};
    }
  }
  return {};
}

function emitMeta() {
  const snap = { ...metaState };
  for (const cb of metaListeners) {
    try {
      cb(snap);
    } catch {
      // ignore listener errors
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    metaState = { ...metaState, isOffline: false, lastNetworkFailAt: null };
    emitMeta();
  });
  window.addEventListener('offline', () => {
    metaState = { ...metaState, isOffline: true, lastNetworkFailAt: Date.now() };
    emitMeta();
  });
}

export function getOfflineCacheMeta() {
  return { ...metaState };
}

export function isRecentlyOffline(windowMs = 20000) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!metaState.isOffline || !metaState.lastNetworkFailAt) return false;
  return Date.now() - metaState.lastNetworkFailAt < windowMs;
}

export function subscribeOfflineCacheMeta(listener) {
  metaListeners.add(listener);
  listener(getOfflineCacheMeta());
  return () => {
    metaListeners.delete(listener);
  };
}

export function markOnlineSuccess() {
  const now = Date.now();
  metaState = {
    ...metaState,
    isOffline: false,
    servingFromCache: false,
    lastNetworkFailAt: null,
    lastOnlineAt: now,
  };
  try {
    localStorage.setItem(LAST_ONLINE_LS_KEY, String(now));
  } catch {
    // ignore storage errors
  }
  emitMeta();
}

export function markNetworkOffline() {
  metaState = {
    ...metaState,
    isOffline: true,
    lastNetworkFailAt: Date.now(),
  };
  emitMeta();
}

export function markServingFromCache() {
  metaState = {
    ...metaState,
    servingFromCache: true,
    lastCacheHitAt: Date.now(),
  };
  emitMeta();
}

export function setOfflineCacheUser(userId) {
  activeCacheUserId = userId != null ? String(userId) : 'anon';
}

export function getOfflineCacheUser() {
  return activeCacheUserId;
}

export function requestPersistentStorage() {
  if (persistentStorageRequested || typeof navigator === 'undefined') return;
  persistentStorageRequested = true;
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
  } catch {
    // ignore unsupported environments
  }
}

export function isNetworkLikeError(err) {
  if (!err) return false;
  if (
    err.code === 'ERR_CANCELED' ||
    err.name === 'CanceledError' ||
    err.name === 'AbortError'
  ) {
    return false;
  }
  if (!err.response) return true;
  const st = err.response.status;
  return st === 502 || st === 503 || st === 504 || st === 0;
}

function openDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_API)) {
          const s = db.createObjectStore(STORE_API, { keyPath: 'key' });
          s.createIndex('by_user_updated', ['userId', 'updatedAt'], { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_BUSINESSES)) {
          const s = db.createObjectStore(STORE_BUSINESSES, { keyPath: 'key' });
          s.createIndex('by_user_updated', ['userId', 'updatedAt'], { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

function reqPromise(req) {
  return new Promise((resolve) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function apiKey(url, userId = activeCacheUserId) {
  return `u:${userId}:${url}`;
}

function bizKey(id, userId = activeCacheUserId) {
  return `u:${userId}:b:${Number(id)}`;
}

let apiWriteCounter = 0;
let bizWriteCounter = 0;

async function pruneStore(storeName, maxEntries, userId) {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const idx = store.index('by_user_updated');
    const range = IDBKeyRange.bound([userId, 0], [userId, Number.MAX_SAFE_INTEGER]);
    const allKeys = await reqPromise(idx.getAllKeys(range));
    if (Array.isArray(allKeys) && allKeys.length > maxEntries) {
      const excess = allKeys.length - maxEntries;
      for (let i = 0; i < excess; i += 1) {
        const k = allKeys[i];
        // Never prune offline-created temp businesses (negative IDs)
        if (storeName === STORE_BUSINESSES && String(k).includes(':b:-')) continue;
        store.delete(k);
      }
    }
    await txDone(tx);
  } catch {
    // ignore prune errors
  }
}

function scheduleIdleWork(fn) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => fn(), { timeout: 1200 });
  } else {
    setTimeout(fn, 180);
  }
}

export function putApiCache(url, data) {
  if (!url) return Promise.resolve();
  const userId = activeCacheUserId;
  return new Promise((resolve) => {
    scheduleIdleWork(async () => {
      const db = await openDb();
      if (!db) {
        resolve();
        return;
      }
      try {
        const tx = db.transaction(STORE_API, 'readwrite');
        tx.objectStore(STORE_API).put({
          key: apiKey(url, userId),
          userId,
          url,
          data,
          updatedAt: Date.now(),
        });
        await txDone(tx);
        apiWriteCounter += 1;
        if (apiWriteCounter % 35 === 0) {
          pruneStore(STORE_API, MAX_API_ENTRIES, userId);
        }
      } catch {
        // ignore quota/storage errors
      } finally {
        resolve();
      }
    });
  });
}

export async function getApiCache(url) {
  const db = await openDb();
  if (!db || !url) return null;
  const userId = activeCacheUserId;
  try {
    const tx = db.transaction(STORE_API, 'readonly');
    const entry = await reqPromise(tx.objectStore(STORE_API).get(apiKey(url, userId)));
    return entry ? { data: entry.data, updatedAt: entry.updatedAt } : null;
  } catch {
    return null;
  }
}

export async function upsertCachedBusiness(biz, { isFullDetail = false } = {}) {
  if (!biz || biz.id == null) return;
  const db = await openDb();
  if (!db) return;
  const userId = activeCacheUserId;
  const key = bizKey(biz.id, userId);
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readwrite');
    const store = tx.objectStore(STORE_BUSINESSES);
    const existing = await reqPromise(store.get(key));

    let mergedData = biz;
    let finalFull = Boolean(isFullDetail);

    if (!isFullDetail && existing?.isFullDetail && existing?.data) {
      // Preserve full detail fields (interactions, contacts, attachments, extra_data)
      // while refreshing summary fields from the newer list response.
      mergedData = {
        ...existing.data,
        ...biz,
        interactions: existing.data.interactions || [],
        contacts: existing.data.contacts || [],
        attachments: existing.data.attachments || [],
        extra_data: existing.data.extra_data || biz.extra_data || {},
      };
      finalFull = true;
    }

    store.put({
      key,
      userId,
      id: Number(biz.id),
      data: mergedData,
      isFullDetail: finalFull,
      updatedAt: Date.now(),
    });
    await txDone(tx);

    bizWriteCounter += 1;
    if (bizWriteCounter % 60 === 0) {
      pruneStore(STORE_BUSINESSES, MAX_BUSINESS_ENTRIES, userId);
    }
  } catch {
    // ignore storage errors
  }
}

export function upsertCachedBusinessList(list) {
  if (!Array.isArray(list) || list.length === 0) return Promise.resolve();
  const snapshot = list.slice();
  const userId = activeCacheUserId;
  return new Promise((resolve) => {
    scheduleIdleWork(async () => {
      const db = await openDb();
      if (!db) {
        resolve();
        return;
      }
      const now = Date.now();
      try {
        const validItems = snapshot.filter((biz) => biz && biz.id != null);
        if (validItems.length === 0) {
          resolve();
          return;
        }
        const tx = db.transaction(STORE_BUSINESSES, 'readwrite');
        const store = tx.objectStore(STORE_BUSINESSES);
        const existingList = await Promise.all(
          validItems.map((biz) => reqPromise(store.get(bizKey(biz.id, userId))))
        );

        for (let i = 0; i < validItems.length; i += 1) {
          const biz = validItems[i];
          const existing = existingList[i];
          const key = bizKey(biz.id, userId);
          let mergedData = biz;
          let finalFull = false;
          if (existing?.isFullDetail && existing?.data) {
            mergedData = {
              ...existing.data,
              ...biz,
              interactions: existing.data.interactions || [],
              contacts: existing.data.contacts || [],
              attachments: existing.data.attachments || [],
              extra_data: existing.data.extra_data || biz.extra_data || {},
            };
            finalFull = true;
          }
          store.put({
            key,
            userId,
            id: Number(biz.id),
            data: mergedData,
            isFullDetail: finalFull,
            updatedAt: now,
          });
        }
        await txDone(tx);
        bizWriteCounter += validItems.length;
        if (bizWriteCounter >= 80) {
          bizWriteCounter = 0;
          pruneStore(STORE_BUSINESSES, MAX_BUSINESS_ENTRIES, userId);
        }
      } catch {
        // ignore storage errors
      } finally {
        resolve();
      }
    });
  });
}

export async function getCachedBusiness(id) {
  const db = await openDb();
  if (!db || id == null) return null;
  const userId = activeCacheUserId;
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readonly');
    const entry = await reqPromise(tx.objectStore(STORE_BUSINESSES).get(bizKey(id, userId)));
    if (!entry || !entry.data) return null;
    if (entry.isFullDetail) {
      return {
        data: entry.data,
        isFullDetail: true,
        updatedAt: entry.updatedAt,
      };
    }
    // Synthesize safe detail shape from cached summary item
    return {
      data: {
        contacts: [],
        interactions: [],
        attachments: [],
        social_contacts: [],
        tags: [],
        folders: [],
        extra_data: {},
        ...entry.data,
        _offlineSummaryOnly: true,
      },
      isFullDetail: false,
      updatedAt: entry.updatedAt,
    };
  } catch {
    return null;
  }
}

export async function deleteCachedBusiness(id) {
  const db = await openDb();
  if (!db || id == null) return;
  const userId = activeCacheUserId;
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readwrite');
    tx.objectStore(STORE_BUSINESSES).delete(bizKey(id, userId));
    await txDone(tx);
  } catch {
    // ignore
  }
}

export async function listOfflineTempBusinesses() {
  const db = await openDb();
  if (!db) return [];
  const userId = activeCacheUserId;
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readonly');
    const idx = tx.objectStore(STORE_BUSINESSES).index('by_user_updated');
    const range = IDBKeyRange.bound([userId, 0], [userId, Number.MAX_SAFE_INTEGER]);
    const rows = await reqPromise(idx.getAll(range));
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => r && Number(r.id) < 0 && r.data)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map((r) => r.data);
  } catch {
    return [];
  }
}

export async function listCachedBusinessesByStage(stage = null) {
  const db = await openDb();
  if (!db) return [];
  const userId = activeCacheUserId;
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readonly');
    const idx = tx.objectStore(STORE_BUSINESSES).index('by_user_updated');
    const range = IDBKeyRange.bound([userId, 0], [userId, Number.MAX_SAFE_INTEGER]);
    const rows = await reqPromise(idx.getAll(range));
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => {
        if (!r || !r.data) return false;
        if (!stage) return true;
        return (r.data.stage || 'active') === stage;
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map((r) => r.data);
  } catch {
    return [];
  }
}

export async function getCachedBusinessesByIds(ids = []) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const db = await openDb();
  if (!db) return [];
  const userId = activeCacheUserId;
  const uniqueIds = Array.from(new Set(ids.map((id) => Number(id)).filter(Number.isFinite)));
  if (uniqueIds.length === 0) return [];
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readonly');
    const store = tx.objectStore(STORE_BUSINESSES);
    const out = [];
    for (const id of uniqueIds) {
      const entry = await reqPromise(store.get(bizKey(id, userId)));
      if (entry?.data) out.push(entry.data);
    }
    return out;
  } catch {
    return [];
  }
}

export async function patchCachedBusiness(businessId, patchOrFn, fallbackSnapshot = null) {
  if (businessId == null) return null;
  const db = await openDb();
  if (!db) return null;
  const userId = activeCacheUserId;
  const key = bizKey(businessId, userId);
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readwrite');
    const store = tx.objectStore(STORE_BUSINESSES);
    const existing = await reqPromise(store.get(key));
    const baseData = existing?.data || fallbackSnapshot;
    if (!baseData) return null;
    const patch = typeof patchOrFn === 'function' ? patchOrFn(baseData) : patchOrFn;
    if (!patch || typeof patch !== 'object') return baseData;
    const mergedData = {
      ...baseData,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    store.put({
      key,
      userId,
      id: Number(businessId),
      data: mergedData,
      isFullDetail: Boolean(existing?.isFullDetail),
      updatedAt: Date.now(),
    });
    await txDone(tx);
    return mergedData;
  } catch {
    return null;
  }
}

export async function appendOptimisticInteractionToCache(businessId, interactionObj) {
  const db = await openDb();
  if (!db || businessId == null || !interactionObj) return;
  const userId = activeCacheUserId;
  const key = bizKey(businessId, userId);
  try {
    const tx = db.transaction(STORE_BUSINESSES, 'readwrite');
    const store = tx.objectStore(STORE_BUSINESSES);
    const existing = await reqPromise(store.get(key));
    if (!existing?.data) return;

    const currentList = Array.isArray(existing.data.interactions)
      ? existing.data.interactions
      : [];
    const alreadyExists = currentList.some(
      (it) =>
        (interactionObj.client_request_id &&
          it.client_request_id === interactionObj.client_request_id) ||
        it.id === interactionObj.id
    );
    if (alreadyExists) return;

    const updatedBiz = {
      ...existing.data,
      interactions: [interactionObj, ...currentList],
      last_interaction_at: interactionObj.created_at || new Date().toISOString(),
      next_followup_at:
        interactionObj.next_followup_at !== undefined
          ? interactionObj.next_followup_at
          : existing.data.next_followup_at,
    };
    store.put({
      ...existing,
      data: updatedBiz,
      updatedAt: Date.now(),
    });
    await txDone(tx);
  } catch {
    // ignore
  }
}

export async function clearOfflineCacheForUser(userId = activeCacheUserId) {
  const db = await openDb();
  if (!db) return;
  const targetUser = userId != null ? String(userId) : 'anon';
  try {
    for (const storeName of [STORE_API, STORE_BUSINESSES]) {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const idx = store.index('by_user_updated');
      const range = IDBKeyRange.bound([targetUser, 0], [targetUser, Number.MAX_SAFE_INTEGER]);
      const keys = await reqPromise(idx.getAllKeys(range));
      if (Array.isArray(keys)) {
        for (const k of keys) store.delete(k);
      }
      await txDone(tx);
    }
  } catch {
    // ignore
  }
}
