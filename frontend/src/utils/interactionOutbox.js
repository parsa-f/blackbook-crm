import {
  logInteraction,
  createBusiness,
  updateBusiness,
  bulkQualifyBusinesses,
  claimPoolLeads,
  archivePoolLead,
  phonebookBulkAction,
  setBusinessFolders,
  bulkUpdatePoolFolders,
  getAuthToken,
} from '../api';
import {
  isNetworkLikeError,
  isRecentlyOffline,
  markNetworkOffline,
  registerOutboxOverlayProvider,
  upsertCachedBusiness,
  patchCachedBusiness,
  deleteCachedBusiness,
  appendOptimisticInteractionToCache,
} from './offlineCache';

const OUTBOX_STORAGE_KEY = 'blackbook_interaction_outbox_v1';

const MULTI_ID_ITEM_TYPES = new Set([
  'claim_pool',
  'phonebook_action',
  'bulk_qualify',
  'bulk_pool_folders',
]);

let queue = loadFromStorage();
let isProcessing = false;
let retryTimer = null;
let initialized = false;
let activeUserId = null;

const stateListeners = new Set();
const syncedListeners = new Set();

function makeClientRequestId(prefix = 'ob') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeTempBusinessId() {
  // Unique negative 32-bit-safe integer ID for offline-created businesses
  const base = Math.floor(Date.now() % 100000000) * 10 + Math.floor(Math.random() * 9) + 1;
  return -Math.abs(base);
}

function loadFromStorage() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Reset any 'syncing' status left over from a crash/reload back to 'pending'
    return parsed
      .filter((item) => {
        if (!item || !item.id || !item.payload) return false;
        const t = item.type || 'log_interaction';
        if (t === 'create_business') return Boolean(item.tempId);
        if (MULTI_ID_ITEM_TYPES.has(t)) {
          return Array.isArray(item.businessIds) && item.businessIds.length > 0;
        }
        return Boolean(item.businessId);
      })
      .map((item) => ({
        ...item,
        type: item.type || 'log_interaction',
        status: item.status === 'syncing' ? 'pending' : item.status || 'pending',
        nextRetryAt: 0,
      }));
  } catch {
    return [];
  }
}

function saveToStorage() {
  if (typeof window === 'undefined') return;
  try {
    if (queue.length === 0) {
      localStorage.removeItem(OUTBOX_STORAGE_KEY);
    } else {
      localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(queue));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function isOwnedByActiveUser(item) {
  if (!item) return false;
  if (activeUserId == null || item.userId == null) return true;
  return Number(item.userId) === Number(activeUserId);
}

export function setOutboxActiveUser(userId) {
  activeUserId = userId != null ? Number(userId) : null;
  emitState();
  if (activeUserId != null) {
    flushInteractionOutbox({ forceRetryAll: true });
  }
}

export function getOutboxSnapshot() {
  const visibleItems = queue.filter(isOwnedByActiveUser);
  let pendingCount = 0;
  let syncingCount = 0;
  let failedCount = 0;
  let retryingCount = 0;
  let lastError = null;
  let nextRetryAt = null;

  for (const item of visibleItems) {
    if (item.status === 'failed_permanent') {
      failedCount += 1;
      if (item.lastError) lastError = item.lastError;
    } else if (item.status === 'syncing') {
      syncingCount += 1;
    } else {
      pendingCount += 1;
      if ((item.attempts || 0) > 0) {
        retryingCount += 1;
        if (item.lastError) lastError = item.lastError;
      }
      const t = Number(item.nextRetryAt) || 0;
      if (t > 0 && (nextRetryAt === null || t < nextRetryAt)) {
        nextRetryAt = t;
      }
    }
  }

  const isOffline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    isRecentlyOffline();

  return {
    items: visibleItems.slice(),
    pendingCount,
    syncingCount,
    failedCount,
    retryingCount,
    activeCount: pendingCount + syncingCount,
    totalUnsynced: visibleItems.length,
    isProcessing,
    isOffline,
    lastError,
    nextRetryAt,
  };
}

export function computeOutboxOverlays() {
  const removedFromPoolIds = new Set();
  const removedFromPhonebookIds = new Set();
  const promotedToActiveIds = new Set();
  const scheduledForTodayIds = new Set();
  const fieldPatchesById = new Map();

  const mergeFieldPatch = (id, patch) => {
    const numId = Number(id);
    if (!Number.isFinite(numId)) return;
    const prev = fieldPatchesById.get(numId) || {};
    fieldPatchesById.set(numId, { ...prev, ...patch });
  };

  for (const item of queue) {
    if (!isOwnedByActiveUser(item)) continue;
    if (item.status === 'failed_permanent') continue;
    const t = item.type || 'log_interaction';

    if (t === 'claim_pool') {
      const ids = item.payload?.businessIds || item.businessIds || [];
      const sched = Boolean(item.payload?.scheduleForToday);
      const opts = item.payload?.options || {};
      for (const rawId of ids) {
        const id = Number(rawId);
        if (!Number.isFinite(id)) continue;
        removedFromPoolIds.add(id);
        promotedToActiveIds.add(id);
        if (sched) scheduledForTodayIds.add(id);
        const patch = { stage: 'active', _offlinePendingMove: true };
        if (opts.setCustomerGrade || opts.customerGrade !== undefined) {
          if (opts.setCustomerGrade || opts.customerGrade !== null) {
            patch.customer_grade = opts.customerGrade ?? null;
          }
        }
        if (opts.setCustomerRole || opts.customerRole !== undefined) {
          if (opts.setCustomerRole || opts.customerRole !== null) {
            patch.customer_role = opts.customerRole ?? null;
          }
        }
        if (sched) {
          patch.followup_bucket = 'today';
          patch.next_followup_at = new Date(item.createdAt || Date.now()).toISOString();
        }
        mergeFieldPatch(id, patch);
      }
    } else if (t === 'archive_pool') {
      const id = Number(item.businessId);
      if (Number.isFinite(id)) {
        removedFromPoolIds.add(id);
        mergeFieldPatch(id, { stage: 'archived' });
      }
    } else if (t === 'phonebook_action') {
      const ids = item.payload?.business_ids || item.businessIds || [];
      const action = item.payload?.action;
      const sched = Boolean(item.payload?.schedule_for_today);
      for (const rawId of ids) {
        const id = Number(rawId);
        if (!Number.isFinite(id)) continue;
        const patch = {};
        if (item.payload?.set_customer_grade) patch.customer_grade = item.payload.customer_grade ?? null;
        if (item.payload?.set_customer_role) patch.customer_role = item.payload.customer_role ?? null;
        if (item.payload?.set_preferred_channel) patch.preferred_channel = item.payload.preferred_channel ?? null;
        if (item.payload?.set_lead_source) patch.lead_source = item.payload.lead_source ?? null;
        if (action === 'promote_active') {
          removedFromPhonebookIds.add(id);
          promotedToActiveIds.add(id);
          patch.stage = 'active';
          patch._offlinePendingMove = true;
          if (sched) {
            scheduledForTodayIds.add(id);
            patch.followup_bucket = 'today';
            patch.next_followup_at = new Date(item.createdAt || Date.now()).toISOString();
          }
        } else if (action === 'move_to_pool') {
          removedFromPhonebookIds.add(id);
          patch.stage = 'pool';
        } else if (action === 'archive') {
          removedFromPhonebookIds.add(id);
          patch.stage = 'archived';
        }
        if (Object.keys(patch).length > 0) mergeFieldPatch(id, patch);
      }
    } else if (t === 'update_business') {
      if (item.businessId != null && item.payload && typeof item.payload === 'object') {
        mergeFieldPatch(item.businessId, item.payload);
      }
    } else if (t === 'bulk_qualify') {
      const ids = item.payload?.business_ids || item.businessIds || [];
      const patch = {};
      if (item.payload?.set_customer_grade) patch.customer_grade = item.payload.customer_grade ?? null;
      if (item.payload?.set_customer_role) patch.customer_role = item.payload.customer_role ?? null;
      if (item.payload?.set_preferred_channel) patch.preferred_channel = item.payload.preferred_channel ?? null;
      if (item.payload?.set_wa_classification) {
        patch.wa_classification = item.payload.wa_classification ?? null;
        patch.wa_classification_manual = item.payload.wa_classification != null;
      }
      if (item.payload?.set_lead_source) patch.lead_source = item.payload.lead_source ?? null;
      if (Object.keys(patch).length > 0) {
        for (const rawId of ids) mergeFieldPatch(rawId, patch);
      }
    } else if (t === 'set_folders') {
      if (item.businessId != null && Array.isArray(item.folderObjects)) {
        mergeFieldPatch(item.businessId, { folders: item.folderObjects });
      }
    }
  }

  return {
    removedFromPoolIds,
    removedFromPhonebookIds,
    promotedToActiveIds,
    scheduledForTodayIds,
    fieldPatchesById,
  };
}

registerOutboxOverlayProvider(computeOutboxOverlays);

export function getPendingInteractionsForBusiness(businessId) {
  if (businessId == null) return [];
  const targetId = Number(businessId);
  return queue
    .filter(
      (item) =>
        isOwnedByActiveUser(item) &&
        (item.type || 'log_interaction') === 'log_interaction' &&
        Number(item.businessId) === targetId
    )
    .map((item) => ({
      id: item.id,
      business_id: targetId,
      contact_id: item.payload?.contact_id || null,
      status: item.payload?.status || 'answered',
      summary: item.payload?.summary || '',
      next_followup_at: item.payload?.next_followup_at || null,
      created_by_name: item.createdByName || 'شما (آفلاین)',
      created_at: new Date(item.createdAt || Date.now()).toISOString(),
      client_request_id: item.payload?.client_request_id || item.id,
      _offlinePending: true,
      _offlineStatus: item.status,
    }))
    .reverse();
}

function emitState() {
  const snap = getOutboxSnapshot();
  for (const listener of stateListeners) {
    try {
      listener(snap);
    } catch {
      // ignore listener errors
    }
  }
}

function emitSynced(item) {
  for (const cb of syncedListeners) {
    try {
      cb(item);
    } catch {
      // ignore callback errors
    }
  }
}

function hasPendingParentCreate(tempBusinessId) {
  return queue.some(
    (it) =>
      isOwnedByActiveUser(it) &&
      it.type === 'create_business' &&
      Number(it.tempId) === Number(tempBusinessId)
  );
}

function itemReferencesTempId(item, tempId = null) {
  const t = item.type || 'log_interaction';
  if (t === 'create_business') return false;
  if (tempId != null) {
    const target = Number(tempId);
    if (item.businessId != null && Number(item.businessId) === target) return true;
    if (Array.isArray(item.businessIds) && item.businessIds.some((x) => Number(x) === target)) return true;
    return false;
  }
  if (item.businessId != null && Number(item.businessId) < 0) return true;
  if (Array.isArray(item.businessIds) && item.businessIds.some((x) => Number(x) < 0)) return true;
  return false;
}

function scheduleNextFlush() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  const now = Date.now();
  let earliest = Infinity;
  for (const item of queue) {
    if (!isOwnedByActiveUser(item)) continue;
    if (item.status === 'pending') {
      // Skip child item waiting on a failed parent create_business
      if (itemReferencesTempId(item)) {
        const negId =
          item.businessId != null && Number(item.businessId) < 0
            ? Number(item.businessId)
            : (item.businessIds || []).find((x) => Number(x) < 0);
        const parent = queue.find(
          (p) => p.type === 'create_business' && Number(p.tempId) === Number(negId)
        );
        if (!parent || parent.status === 'failed_permanent') continue;
      }
      const t = Number(item.nextRetryAt) || 0;
      if (t < earliest) earliest = t;
    }
  }
  if (!Number.isFinite(earliest)) return;
  const delay = Math.max(250, earliest - now);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    flushInteractionOutbox();
  }, delay);
}

function pickNextReadyItem() {
  const now = Date.now();
  // Prioritize ready create_business items before dependent items so temp IDs resolve first
  const readyCreate = queue.find(
    (item) =>
      isOwnedByActiveUser(item) &&
      item.type === 'create_business' &&
      item.status === 'pending' &&
      (Number(item.nextRetryAt) || 0) <= now
  );
  if (readyCreate) return readyCreate;

  return queue.find((item) => {
    if (!isOwnedByActiveUser(item)) return false;
    if (item.status !== 'pending') return false;
    if ((Number(item.nextRetryAt) || 0) > now) return false;
    if (itemReferencesTempId(item)) {
      // Cannot send negative tempId directly to backend until parent create_business resolves
      return false;
    }
    return true;
  });
}

function rewriteDependentTempId(oldTempId, realBusinessId) {
  let changed = false;
  const oldNum = Number(oldTempId);
  const newNum = Number(realBusinessId);
  queue = queue.map((it) => {
    if (it.type === 'create_business') return it;
    let next = it;
    let itemChanged = false;
    if (it.businessId != null && Number(it.businessId) === oldNum) {
      next = { ...next, businessId: newNum, nextRetryAt: 0 };
      itemChanged = true;
    }
    if (Array.isArray(it.businessIds) && it.businessIds.some((x) => Number(x) === oldNum)) {
      const mappedIds = it.businessIds.map((x) => (Number(x) === oldNum ? newNum : x));
      next = { ...next, businessIds: mappedIds, nextRetryAt: 0 };
      if (next.payload?.business_ids) {
        next = { ...next, payload: { ...next.payload, business_ids: mappedIds } };
      }
      if (next.payload?.businessIds) {
        next = { ...next, payload: { ...next.payload, businessIds: mappedIds } };
      }
      itemChanged = true;
    }
    if (itemChanged) changed = true;
    return next;
  });
  return changed;
}

export async function flushInteractionOutbox({ forceRetryAll = false } = {}) {
  initInteractionOutbox();

  if (forceRetryAll) {
    let changed = false;
    queue = queue.map((item) => {
      if (
        isOwnedByActiveUser(item) &&
        item.status === 'pending' &&
        (item.nextRetryAt || 0) > 0
      ) {
        changed = true;
        return { ...item, nextRetryAt: 0 };
      }
      return item;
    });
    if (changed) {
      saveToStorage();
      emitState();
    }
  }

  if (isProcessing) return;
  if (!getAuthToken()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    emitState();
    return;
  }

  let nextItem = pickNextReadyItem();
  if (!nextItem) {
    scheduleNextFlush();
    return;
  }

  isProcessing = true;
  emitState();

  try {
    while (nextItem) {
      if (!getAuthToken()) break;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;

      const targetId = nextItem.id;
      const itemType = nextItem.type || 'log_interaction';
      queue = queue.map((it) =>
        it.id === targetId ? { ...it, status: 'syncing' } : it
      );
      emitState();

      try {
        if (itemType === 'create_business') {
          const requestPayload = {
            ...nextItem.payload,
            client_request_id: nextItem.payload?.client_request_id || nextItem.id,
          };
          const createdBiz = await createBusiness(requestPayload);
          const realId = Number(createdBiz.id);
          const oldTempId = Number(nextItem.tempId);

          // Remove this create_business item and rewrite any dependent queued interactions to realId
          queue = queue.filter((it) => it.id !== targetId);
          rewriteDependentTempId(oldTempId, realId);
          saveToStorage();

          // Swap temp cached record with the authoritative server record
          await deleteCachedBusiness(oldTempId);
          await upsertCachedBusiness(createdBiz, { isFullDetail: true });

          emitState();
          emitSynced({
            ...nextItem,
            businessId: realId,
            resolvedBusinessId: realId,
            tempId: oldTempId,
            createdBusiness: createdBiz,
          });
        } else if (itemType === 'claim_pool') {
          const ids = nextItem.payload?.businessIds || nextItem.businessIds || [];
          const sched = Boolean(nextItem.payload?.scheduleForToday);
          const opts = nextItem.payload?.options || {};
          await claimPoolLeads(ids, sched, opts);
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          for (const bid of ids) {
            await patchCachedBusiness(bid, { stage: 'active', _offlinePendingMove: false });
          }
          emitState();
          emitSynced(nextItem);
        } else if (itemType === 'archive_pool') {
          await archivePoolLead(nextItem.businessId);
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          await patchCachedBusiness(nextItem.businessId, { stage: 'archived' });
          emitState();
          emitSynced(nextItem);
        } else if (itemType === 'phonebook_action') {
          await phonebookBulkAction(nextItem.payload);
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          for (const bid of nextItem.payload?.business_ids || nextItem.businessIds || []) {
            await patchCachedBusiness(bid, { _offlinePendingMove: false });
          }
          emitState();
          emitSynced(nextItem);
        } else if (itemType === 'update_business') {
          const updatedBiz = await updateBusiness(nextItem.businessId, nextItem.payload);
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          if (updatedBiz) {
            await upsertCachedBusiness(updatedBiz, { isFullDetail: true });
          }
          emitState();
          emitSynced(nextItem);
        } else if (itemType === 'bulk_qualify') {
          await bulkQualifyBusinesses(nextItem.payload);
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          emitState();
          emitSynced(nextItem);
        } else if (itemType === 'set_folders') {
          const updatedFolders = await setBusinessFolders(
            nextItem.businessId,
            nextItem.payload?.folder_ids || []
          );
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          if (Array.isArray(updatedFolders)) {
            await patchCachedBusiness(nextItem.businessId, { folders: updatedFolders });
          }
          emitState();
          emitSynced(nextItem);
        } else if (itemType === 'bulk_pool_folders') {
          await bulkUpdatePoolFolders(nextItem.payload);
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          emitState();
          emitSynced(nextItem);
        } else {
          const requestPayload = {
            ...nextItem.payload,
            client_request_id: nextItem.payload?.client_request_id || nextItem.id,
          };
          await logInteraction(nextItem.businessId, requestPayload);
          // Success: remove from persistent outbox immediately
          queue = queue.filter((it) => it.id !== targetId);
          saveToStorage();
          emitState();
          emitSynced(nextItem);
        }
      } catch (err) {
        const status = err?.response?.status;
        const isNetworkError = isNetworkLikeError(err);
        if (isNetworkError) {
          markNetworkOffline();
        }
        const rawDetail = err?.response?.data?.detail;
        const detail =
          (typeof rawDetail === 'string'
            ? rawDetail
            : rawDetail?.message) ||
          (isNetworkError
            ? 'ارتباط با سرور برقرار نشد (تلاش خودکار ادامه دارد)'
            : err?.message) ||
          'خطای ارتباط با سرور';

        if (status === 401) {
          // Pause without dropping item; user needs to re-login
          queue = queue.map((it) =>
            it.id === targetId
              ? {
                  ...it,
                  status: 'pending',
                  nextRetryAt: 0,
                  lastError: 'نیاز به ورود مجدد',
                }
              : it
          );
          saveToStorage();
          emitState();
          break;
        }

        const isPermanentClientError =
          status && status >= 400 && status < 500 && status !== 408 && status !== 429;

        if (isPermanentClientError) {
          const conflictDetail =
            status === 409 && rawDetail && typeof rawDetail === 'object'
              ? rawDetail
              : null;
          queue = queue.map((it) =>
            it.id === targetId
              ? {
                  ...it,
                  status: 'failed_permanent',
                  attempts: (it.attempts || 0) + 1,
                  lastError: detail,
                  conflictDetail,
                }
              : it
          );
          saveToStorage();
          emitState();
        } else {
          // Transient network/timeout/5xx error: retry automatically with exponential backoff (never drops item)
          const attempts = (nextItem.attempts || 0) + 1;
          const backoffMs = Math.min(30000, Math.round(2000 * Math.pow(1.7, attempts - 1)));
          const retryAt = Date.now() + backoffMs;
          queue = queue.map((it) =>
            it.id === targetId
              ? {
                  ...it,
                  status: 'pending',
                  attempts,
                  nextRetryAt: retryAt,
                  lastError: detail,
                }
              : it
          );
          saveToStorage();
          emitState();

          if (isNetworkError) {
            break;
          }
        }
      }

      nextItem = pickNextReadyItem();
    }
  } finally {
    isProcessing = false;
    emitState();
    scheduleNextFlush();
  }
}

export function enqueueInteractionLog({
  businessId,
  businessName = '',
  payload,
  source = 'bulk_whatsapp',
  userId = activeUserId,
  createdByName = '',
  clientRequestId = null,
}) {
  initInteractionOutbox();
  const id = clientRequestId || makeClientRequestId('ob');
  const item = {
    id,
    type: 'log_interaction',
    businessId: Number(businessId),
    businessName: String(businessName || '').trim(),
    userId: userId != null ? Number(userId) : activeUserId,
    createdByName: String(createdByName || '').trim(),
    payload: {
      ...payload,
      client_request_id: payload?.client_request_id || id,
    },
    source,
    createdAt: Date.now(),
    attempts: 0,
    nextRetryAt: 0,
    status: 'pending',
    lastError: null,
  };

  // Write-ahead persistence BEFORE firing any network call
  queue = [...queue, item];
  saveToStorage();
  emitState();

  // Optimistically inject into cached business profile so user sees it immediately offline
  appendOptimisticInteractionToCache(item.businessId, {
    id: item.id,
    business_id: item.businessId,
    contact_id: item.payload?.contact_id || null,
    status: item.payload?.status || 'answered',
    summary: item.payload?.summary || '',
    next_followup_at: item.payload?.next_followup_at || null,
    created_by_name: item.createdByName || 'شما (در صف ثبت)',
    created_at: new Date(item.createdAt).toISOString(),
    client_request_id: item.payload.client_request_id,
    _offlinePending: true,
  });

  // Trigger background worker asynchronously (never blocks caller)
  setTimeout(() => {
    flushInteractionOutbox();
  }, 0);

  return item.id;
}

export async function logInteractionSafe({
  businessId,
  businessName = '',
  payload,
  source = 'profile',
  createdByName = '',
}) {
  initInteractionOutbox();
  const clientReqId = payload?.client_request_id || makeClientRequestId('int');
  const finalPayload = {
    ...payload,
    client_request_id: clientReqId,
  };

  const isOfflineNow =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    isRecentlyOffline();

  if (isOfflineNow || Number(businessId) < 0) {
    const id = enqueueInteractionLog({
      businessId,
      businessName,
      payload: finalPayload,
      source,
      createdByName,
      clientRequestId: clientReqId,
    });
    return { queued: true, offline: true, id };
  }

  try {
    const data = await logInteraction(businessId, finalPayload);
    return { queued: false, offline: false, data };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      const id = enqueueInteractionLog({
        businessId,
        businessName,
        payload: finalPayload,
        source,
        createdByName,
        clientRequestId: clientReqId,
      });
      return { queued: true, offline: true, id };
    }
    throw err;
  }
}

export async function createBusinessSafe({
  payload,
  tagsList = [],
  currentUser = null,
}) {
  initInteractionOutbox();
  const clientReqId = payload?.client_request_id || makeClientRequestId('biz');
  const finalPayload = {
    ...payload,
    client_request_id: clientReqId,
  };

  const isOfflineNow =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    isRecentlyOffline();

  const queueOfflineBusiness = async () => {
    const tempId = makeTempBusinessId();
    const nowIso = new Date().toISOString();
    const matchedTags = Array.isArray(finalPayload.tag_ids)
      ? tagsList.filter((t) => finalPayload.tag_ids.includes(t.id))
      : [];
    const optimisticBiz = {
      id: tempId,
      name: finalPayload.name || null,
      city: finalPayload.city || null,
      district: finalPayload.district || null,
      address: finalPayload.address || null,
      phone_normalized: finalPayload.phone || null,
      source: finalPayload.source || null,
      lead_source: finalPayload.lead_source || null,
      customer_grade: finalPayload.customer_grade || null,
      customer_role: finalPayload.customer_role || null,
      preferred_channel: finalPayload.preferred_channel || null,
      stage: 'active',
      tags: matchedTags,
      folders: [],
      contacts: [],
      interactions: [],
      attachments: [],
      social_contacts: (finalPayload.social_contacts || []).map((sc, idx) => ({
        id: -(idx + 1),
        platform: sc.platform || 'whatsapp',
        value: sc.value,
        note: sc.note || null,
      })),
      extra_data: finalPayload.extra_data || {},
      owner_id: currentUser?.id ?? activeUserId,
      created_by_id: currentUser?.id ?? activeUserId,
      created_by_name: currentUser?.full_name || currentUser?.username || 'شما',
      created_at: nowIso,
      updated_at: nowIso,
      _offlineTemp: true,
    };

    await upsertCachedBusiness(optimisticBiz, { isFullDetail: true });

    const item = {
      id: clientReqId,
      type: 'create_business',
      tempId,
      businessId: tempId,
      businessName: finalPayload.name || finalPayload.phone || 'مشتری جدید',
      userId: currentUser?.id != null ? Number(currentUser.id) : activeUserId,
      payload: finalPayload,
      source: 'quick_add',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
      conflictDetail: null,
    };

    queue = [...queue, item];
    saveToStorage();
    emitState();

    setTimeout(() => {
      flushInteractionOutbox();
    }, 0);

    return { business: optimisticBiz, queued: true, offline: true };
  };

  if (isOfflineNow) {
    return queueOfflineBusiness();
  }

  try {
    const created = await createBusiness(finalPayload);
    await upsertCachedBusiness(created, { isFullDetail: true });
    return { business: created, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineBusiness();
    }
    throw err;
  }
}

function enqueueGenericAction(item) {
  initInteractionOutbox();
  queue = [...queue, item];
  saveToStorage();
  emitState();
  setTimeout(() => {
    flushInteractionOutbox();
  }, 0);
  return item.id;
}

export async function claimPoolLeadsSafe({
  businessIds = [],
  businesses = [],
  scheduleForToday = true,
  options = {},
  currentUser = null,
}) {
  initInteractionOutbox();
  const cleanIds = Array.from(new Set((businessIds || []).map((x) => Number(x)).filter(Number.isFinite)));
  if (cleanIds.length === 0) {
    return { claimed_count: 0, already_claimed_count: 0, claimed_ids: [], queued: false, offline: false };
  }
  const snapMap = new Map((businesses || []).filter(Boolean).map((b) => [Number(b.id), b]));
  const nowIso = new Date().toISOString();

  const applyLocalClaimPatch = async (pendingMove = false) => {
    for (const id of cleanIds) {
      const snap = snapMap.get(id) || null;
      const patch = {
        stage: 'active',
        owner_id: currentUser?.id ?? activeUserId ?? snap?.owner_id ?? null,
        _offlinePendingMove: pendingMove,
      };
      if (options.setCustomerGrade || options.customerGrade !== undefined) {
        if (options.setCustomerGrade || options.customerGrade !== null) {
          patch.customer_grade = options.customerGrade ?? null;
        }
      }
      if (options.setCustomerRole || options.customerRole !== undefined) {
        if (options.setCustomerRole || options.customerRole !== null) {
          patch.customer_role = options.customerRole ?? null;
        }
      }
      if (scheduleForToday) {
        patch.followup_bucket = 'today';
        patch.next_followup_at = nowIso;
      }
      await patchCachedBusiness(id, patch, snap);
    }
  };

  const queueOfflineClaim = async () => {
    await applyLocalClaimPatch(true);
    const firstSnap = snapMap.get(cleanIds[0]);
    const label =
      cleanIds.length === 1
        ? firstSnap?.name || firstSnap?.phone_normalized || `مشتری #${cleanIds[0]}`
        : `${cleanIds.length.toLocaleString('fa-IR')} سرنخ از بایگانی`;
    const id = enqueueGenericAction({
      id: makeClientRequestId('claim'),
      type: 'claim_pool',
      businessIds: cleanIds,
      businessId: cleanIds.length === 1 ? cleanIds[0] : null,
      businessName: label,
      userId: currentUser?.id != null ? Number(currentUser.id) : activeUserId,
      payload: {
        businessIds: cleanIds,
        scheduleForToday: Boolean(scheduleForToday),
        options: options || {},
      },
      source: 'pool_claim',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
    });
    return {
      claimed_count: cleanIds.length,
      already_claimed_count: 0,
      claimed_ids: cleanIds,
      queued: true,
      offline: true,
      id,
    };
  };

  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || isRecentlyOffline()) {
    return queueOfflineClaim();
  }

  try {
    const res = await claimPoolLeads(cleanIds, scheduleForToday, options);
    await applyLocalClaimPatch(false);
    return { ...res, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineClaim();
    }
    throw err;
  }
}

export async function archivePoolLeadSafe({
  businessId,
  businessName = '',
  businessSnapshot = null,
}) {
  initInteractionOutbox();
  const numId = Number(businessId);
  const queueOfflineArchive = async () => {
    await patchCachedBusiness(numId, { stage: 'archived' }, businessSnapshot);
    const id = enqueueGenericAction({
      id: makeClientRequestId('arch'),
      type: 'archive_pool',
      businessId: numId,
      businessName: businessName || businessSnapshot?.name || `مشتری #${numId}`,
      userId: activeUserId,
      payload: {},
      source: 'pool_archive',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
    });
    return { ok: true, id: numId, stage: 'archived', queued: true, offline: true, outboxId: id };
  };

  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || isRecentlyOffline()) {
    return queueOfflineArchive();
  }

  try {
    const res = await archivePoolLead(numId);
    await patchCachedBusiness(numId, { stage: 'archived' }, businessSnapshot);
    return { ...res, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineArchive();
    }
    throw err;
  }
}

export async function phonebookBulkActionSafe({
  payload,
  businesses = [],
  currentUser = null,
}) {
  initInteractionOutbox();
  const cleanIds = Array.from(
    new Set((payload?.business_ids || []).map((x) => Number(x)).filter(Number.isFinite))
  );
  if (cleanIds.length === 0) {
    return { ok: true, updated_count: 0, queued: false, offline: false };
  }
  const snapMap = new Map((businesses || []).filter(Boolean).map((b) => [Number(b.id), b]));
  const nowIso = new Date().toISOString();

  const applyLocalPatch = async (pendingMove = false) => {
    for (const id of cleanIds) {
      const snap = snapMap.get(id) || null;
      const patch = {};
      if (payload.set_customer_grade || payload.customer_grade !== undefined) {
        if (payload.set_customer_grade || payload.customer_grade !== null) {
          patch.customer_grade = payload.customer_grade ?? null;
        }
      }
      if (payload.set_customer_role || payload.customer_role !== undefined) {
        if (payload.set_customer_role || payload.customer_role !== null) {
          patch.customer_role = payload.customer_role ?? null;
        }
      }
      if (payload.set_preferred_channel || payload.preferred_channel !== undefined) {
        if (payload.set_preferred_channel || payload.preferred_channel !== null) {
          patch.preferred_channel = payload.preferred_channel ?? null;
        }
      }
      if (payload.set_lead_source || payload.lead_source !== undefined) {
        if (payload.set_lead_source || payload.lead_source !== null) {
          patch.lead_source = payload.lead_source ?? null;
        }
      }
      if (payload.action === 'promote_active') {
        patch.stage = 'active';
        patch.owner_id = currentUser?.id ?? activeUserId ?? snap?.owner_id ?? null;
        patch._offlinePendingMove = pendingMove;
        if (payload.schedule_for_today) {
          patch.followup_bucket = 'today';
          patch.next_followup_at = nowIso;
        }
      } else if (payload.action === 'move_to_pool') {
        patch.stage = 'pool';
      } else if (payload.action === 'archive') {
        patch.stage = 'archived';
      }
      if (Object.keys(patch).length > 0) {
        await patchCachedBusiness(id, patch, snap);
      }
    }
  };

  const queueOfflineAction = async () => {
    await applyLocalPatch(true);
    const firstSnap = snapMap.get(cleanIds[0]);
    const label =
      cleanIds.length === 1
        ? firstSnap?.name || firstSnap?.phone_normalized || `مخاطب #${cleanIds[0]}`
        : `${cleanIds.length.toLocaleString('fa-IR')} مخاطب گوشی`;
    const id = enqueueGenericAction({
      id: makeClientRequestId('pb'),
      type: 'phonebook_action',
      businessIds: cleanIds,
      businessId: cleanIds.length === 1 ? cleanIds[0] : null,
      businessName: label,
      userId: currentUser?.id != null ? Number(currentUser.id) : activeUserId,
      payload: { ...payload, business_ids: cleanIds },
      source: 'phonebook',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
    });
    return { ok: true, updated_count: cleanIds.length, queued: true, offline: true, id };
  };

  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || isRecentlyOffline()) {
    return queueOfflineAction();
  }

  try {
    const res = await phonebookBulkAction({ ...payload, business_ids: cleanIds });
    await applyLocalPatch(false);
    return { ...res, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineAction();
    }
    throw err;
  }
}

export async function updateBusinessSafe({
  businessId,
  businessName = '',
  patch,
  businessSnapshot = null,
}) {
  initInteractionOutbox();
  const numId = Number(businessId);

  const queueOfflineUpdate = async () => {
    const cachePatch = { ...patch };
    if ('wa_classification' in cachePatch && !('wa_classification_manual' in cachePatch)) {
      cachePatch.wa_classification_manual = cachePatch.wa_classification != null;
    }
    const updatedLocal = await patchCachedBusiness(numId, cachePatch, businessSnapshot);
    const id = enqueueGenericAction({
      id: makeClientRequestId('upd'),
      type: 'update_business',
      businessId: numId,
      businessName: businessName || businessSnapshot?.name || `مشتری #${numId}`,
      userId: activeUserId,
      payload: patch,
      source: 'update_business',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
    });
    return { business: updatedLocal, queued: true, offline: true, id };
  };

  if (
    numId < 0 ||
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    isRecentlyOffline()
  ) {
    return queueOfflineUpdate();
  }

  try {
    const updated = await updateBusiness(numId, patch);
    if (updated) await upsertCachedBusiness(updated, { isFullDetail: true });
    return { business: updated, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineUpdate();
    }
    throw err;
  }
}

export async function bulkQualifyBusinessesSafe({
  payload,
  businesses = [],
}) {
  initInteractionOutbox();
  const cleanIds = Array.from(
    new Set((payload?.business_ids || []).map((x) => Number(x)).filter(Number.isFinite))
  );
  if (cleanIds.length === 0) {
    return { ok: true, updated_count: 0, queued: false, offline: false };
  }
  const snapMap = new Map((businesses || []).filter(Boolean).map((b) => [Number(b.id), b]));

  const applyLocalPatch = async () => {
    const fieldPatch = {};
    if (payload.set_customer_grade || payload.customer_grade !== undefined) {
      if (payload.set_customer_grade || payload.customer_grade !== null) {
        fieldPatch.customer_grade = payload.customer_grade ?? null;
      }
    }
    if (payload.set_customer_role || payload.customer_role !== undefined) {
      if (payload.set_customer_role || payload.customer_role !== null) {
        fieldPatch.customer_role = payload.customer_role ?? null;
      }
    }
    if (payload.set_preferred_channel || payload.preferred_channel !== undefined) {
      if (payload.set_preferred_channel || payload.preferred_channel !== null) {
        fieldPatch.preferred_channel = payload.preferred_channel ?? null;
      }
    }
    if (payload.set_wa_classification || payload.wa_classification !== undefined) {
      if (payload.set_wa_classification || payload.wa_classification !== null) {
        fieldPatch.wa_classification = payload.wa_classification ?? null;
        fieldPatch.wa_classification_manual = payload.wa_classification != null;
      }
    }
    if (payload.set_lead_source || payload.lead_source !== undefined) {
      if (payload.set_lead_source || payload.lead_source !== null) {
        fieldPatch.lead_source = payload.lead_source ?? null;
      }
    }
    if (Object.keys(fieldPatch).length > 0) {
      for (const id of cleanIds) {
        await patchCachedBusiness(id, fieldPatch, snapMap.get(id) || null);
      }
    }
  };

  const queueOfflineBulk = async () => {
    await applyLocalPatch();
    const id = enqueueGenericAction({
      id: makeClientRequestId('bq'),
      type: 'bulk_qualify',
      businessIds: cleanIds,
      businessId: cleanIds.length === 1 ? cleanIds[0] : null,
      businessName: `ویرایش گروهی ${cleanIds.length.toLocaleString('fa-IR')} مشتری`,
      userId: activeUserId,
      payload: { ...payload, business_ids: cleanIds },
      source: 'bulk_qualify',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
    });
    return { ok: true, updated_count: cleanIds.length, queued: true, offline: true, id };
  };

  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || isRecentlyOffline()) {
    return queueOfflineBulk();
  }

  try {
    const res = await bulkQualifyBusinesses({ ...payload, business_ids: cleanIds });
    await applyLocalPatch();
    return { ...res, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineBulk();
    }
    throw err;
  }
}

export async function setBusinessFoldersSafe({
  businessId,
  businessName = '',
  folderIds = [],
  folderObjects = null,
  businessSnapshot = null,
}) {
  initInteractionOutbox();
  const numId = Number(businessId);
  const cleanFolderIds = Array.from(new Set((folderIds || []).map((x) => Number(x)).filter(Number.isFinite)));

  const queueOfflineFolders = async () => {
    if (Array.isArray(folderObjects)) {
      await patchCachedBusiness(numId, { folders: folderObjects }, businessSnapshot);
    }
    const id = enqueueGenericAction({
      id: makeClientRequestId('fld'),
      type: 'set_folders',
      businessId: numId,
      businessName: businessName || businessSnapshot?.name || `مشتری #${numId}`,
      userId: activeUserId,
      payload: { folder_ids: cleanFolderIds },
      folderObjects: Array.isArray(folderObjects) ? folderObjects : null,
      source: 'set_folders',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
    });
    return { folders: folderObjects || [], queued: true, offline: true, id };
  };

  if (
    numId < 0 ||
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    isRecentlyOffline()
  ) {
    return queueOfflineFolders();
  }

  try {
    const updated = await setBusinessFolders(numId, cleanFolderIds);
    await patchCachedBusiness(numId, { folders: updated }, businessSnapshot);
    return { folders: updated, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineFolders();
    }
    throw err;
  }
}

export async function bulkUpdatePoolFoldersSafe({
  businessIds = [],
  addFolderIds = [],
  removeFolderIds = [],
  folderObj = null,
  businesses = [],
}) {
  initInteractionOutbox();
  const cleanIds = Array.from(new Set((businessIds || []).map((x) => Number(x)).filter(Number.isFinite)));
  if (cleanIds.length === 0) {
    return { ok: true, updated_count: 0, queued: false, offline: false };
  }
  const snapMap = new Map((businesses || []).filter(Boolean).map((b) => [Number(b.id), b]));

  const applyLocalFolderPatch = async () => {
    for (const id of cleanIds) {
      await patchCachedBusiness(
        id,
        (cur) => {
          let nextFolders = Array.isArray(cur.folders) ? cur.folders.slice() : [];
          if (removeFolderIds.length > 0) {
            const remSet = new Set(removeFolderIds.map(Number));
            nextFolders = nextFolders.filter((f) => !remSet.has(Number(f.id)));
          }
          if (addFolderIds.length > 0 && folderObj) {
            if (!nextFolders.some((f) => Number(f.id) === Number(folderObj.id))) {
              nextFolders.push(folderObj);
            }
          }
          return { folders: nextFolders };
        },
        snapMap.get(id) || null
      );
    }
  };

  const queueOfflineBulkFolders = async () => {
    await applyLocalFolderPatch();
    const id = enqueueGenericAction({
      id: makeClientRequestId('bfld'),
      type: 'bulk_pool_folders',
      businessIds: cleanIds,
      businessId: cleanIds.length === 1 ? cleanIds[0] : null,
      businessName: `تغییر پوشه ${cleanIds.length.toLocaleString('fa-IR')} مورد`,
      userId: activeUserId,
      payload: {
        businessIds: cleanIds,
        addFolderIds,
        removeFolderIds,
      },
      source: 'bulk_pool_folders',
      createdAt: Date.now(),
      attempts: 0,
      nextRetryAt: 0,
      status: 'pending',
      lastError: null,
    });
    return { ok: true, updated_count: cleanIds.length, queued: true, offline: true, id };
  };

  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || isRecentlyOffline()) {
    return queueOfflineBulkFolders();
  }

  try {
    const res = await bulkUpdatePoolFolders({ businessIds: cleanIds, addFolderIds, removeFolderIds });
    await applyLocalFolderPatch();
    return { ...res, queued: false, offline: false };
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      return queueOfflineBulkFolders();
    }
    throw err;
  }
}

export async function resolveDuplicateBusinessOutboxItem(itemId, { mergeInteractions = true } = {}) {
  const target = queue.find((it) => it.id === itemId && it.type === 'create_business');
  if (!target) return null;

  const existingId = target.conflictDetail?.existing_id
    ? Number(target.conflictDetail.existing_id)
    : null;
  const oldTempId = Number(target.tempId);

  if (mergeInteractions && existingId && !target.conflictDetail?.is_other_owner) {
    rewriteDependentTempId(oldTempId, existingId);
  } else {
    // Drop orphaned dependent interactions if not merging
    queue = queue.filter(
      (it) =>
        !(
          (it.type || 'log_interaction') === 'log_interaction' &&
          Number(it.businessId) === oldTempId
        )
    );
  }

  queue = queue.filter((it) => it.id !== itemId);
  saveToStorage();
  await deleteCachedBusiness(oldTempId);
  emitState();

  if (mergeInteractions && existingId && !target.conflictDetail?.is_other_owner) {
    flushInteractionOutbox({ forceRetryAll: true });
    return existingId;
  }
  return null;
}

export function retryFailedOutboxItems() {
  queue = queue.map((item) => {
    if (!isOwnedByActiveUser(item)) return item;
    return {
      ...item,
      status: item.status === 'syncing' ? 'syncing' : 'pending',
      nextRetryAt: 0,
    };
  });
  saveToStorage();
  emitState();
  flushInteractionOutbox({ forceRetryAll: true });
}

export function dismissOutboxItem(id) {
  const target = queue.find((item) => item.id === id);
  if (target?.type === 'create_business' && target.tempId) {
    deleteCachedBusiness(target.tempId);
    // Also clean up any dependent interactions referencing this dismissed temp business
    queue = queue.filter(
      (item) =>
        item.id !== id &&
        !(
          (item.type || 'log_interaction') === 'log_interaction' &&
          Number(item.businessId) === Number(target.tempId)
        )
    );
  } else {
    queue = queue.filter((item) => item.id !== id);
  }
  saveToStorage();
  emitState();
}

export function subscribeInteractionOutbox(listener) {
  initInteractionOutbox();
  stateListeners.add(listener);
  listener(getOutboxSnapshot());
  return () => {
    stateListeners.delete(listener);
  };
}

export function onInteractionOutboxSynced(callback) {
  syncedListeners.add(callback);
  return () => {
    syncedListeners.delete(callback);
  };
}

export function initInteractionOutbox() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('online', () => {
    emitState();
    flushInteractionOutbox({ forceRetryAll: true });
  });

  window.addEventListener('offline', () => {
    emitState();
  });

  window.addEventListener('focus', () => {
    flushInteractionOutbox({ forceRetryAll: true });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      flushInteractionOutbox({ forceRetryAll: true });
    }
  });

  window.addEventListener('beforeunload', (e) => {
    const snap = getOutboxSnapshot();
    if (snap.activeCount > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

// Re-export helper so callers can check parent status if needed
export { hasPendingParentCreate };
