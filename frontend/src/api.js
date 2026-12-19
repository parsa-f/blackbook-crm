import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import {
  getApiCache,
  putApiCache,
  upsertCachedBusiness,
  upsertCachedBusinessList,
  getCachedBusiness,
  getCachedBusinessesByIds,
  listOfflineTempBusinesses,
  listCachedBusinessesByStage,
  getOutboxOverlays,
  isNetworkLikeError,
  isRecentlyOffline,
  markOnlineSuccess,
  markNetworkOffline,
  markServingFromCache,
} from './utils/offlineCache';

const TOKEN_STORAGE_KEY = 'blackbook_auth_token';
const SERVER_URL_STORAGE_KEY = 'blackbook_server_url';
export const CLIENT_ID = `bb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
export const DEFAULT_NATIVE_SERVER_URL = 'https://crm.example.com';

export function isNativeApp() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function normalizeServerOrigin(raw = '') {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!cleaned) return DEFAULT_NATIVE_SERVER_URL;
  if (/^https?:\/\/127\.0\.0\.1(?::48291)?$/i.test(cleaned)) {
    return DEFAULT_NATIVE_SERVER_URL;
  }
  return cleaned;
}

export function normalizeApiBase(raw = '') {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '/api';
  if (cleaned === '/api' || cleaned.endsWith('/api')) return cleaned;
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const u = new URL(cleaned);
      const isDirectBackendPort = u.port === '8000' || u.port === '18000';
      if ((u.pathname === '' || u.pathname === '/') && !isDirectBackendPort) {
        return `${u.origin}/api`;
      }
      return cleaned;
    } catch {
      return `${cleaned}/api`;
    }
  }
  return cleaned;
}

export function getServerUrl() {
  if (typeof window !== 'undefined') {
    const saved = (localStorage.getItem(SERVER_URL_STORAGE_KEY) || '').trim();
    if (saved) return normalizeServerOrigin(saved);
  }
  const buildBase = (import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_BASE_URL || '').trim();
  if (buildBase) return normalizeServerOrigin(buildBase.replace(/\/api$/i, ''));
  return DEFAULT_NATIVE_SERVER_URL;
}

export function setServerUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    if (trimmed) {
      localStorage.setItem(SERVER_URL_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    }
  }
  api.defaults.baseURL = getApiBase();
  return getServerUrl();
}

export function getApiBase() {
  if (isNativeApp()) {
    return normalizeApiBase(getServerUrl());
  }
  const envBaseUrl = (import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_BASE_URL || '').trim();
  if (envBaseUrl) return normalizeApiBase(envBaseUrl);

  const envUrl = (import.meta.env.VITE_API_URL || '').trim();
  if (envUrl === '/api') return '/api';
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    const isLocalHost = host === 'localhost' || host === '127.0.0.1';
    if (!isLocalHost && (!envUrl || envUrl.includes('localhost') || envUrl.includes('127.0.0.1'))) {
      return `${window.location.protocol}//${host}:18000`;
    }
  }
  return envUrl || '/api';
}

export const API_BASE = getApiBase();

export function getAuthToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
}

export function setAuthToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function clearAuthToken() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export const api = axios.create({
  baseURL: getApiBase(),
  timeout: 25000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  config.baseURL = getApiBase();
  config.headers['X-Client-Id'] = CLIENT_ID;
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function getWebSocketUrl() {
  const token = getAuthToken();
  if (!token) return null;
  const base = getApiBase();
  let httpBase = base;
  if (!/^https?:\/\//i.test(httpBase)) {
    const origin = typeof window !== 'undefined' ? window.location.origin : DEFAULT_NATIVE_SERVER_URL;
    httpBase = `${origin}${httpBase.startsWith('/') ? '' : '/'}${httpBase}`;
  }
  const wsBase = httpBase.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:').replace(/\/+$/, '');
  return `${wsBase}/ws?token=${encodeURIComponent(token)}&client_id=${encodeURIComponent(CLIENT_ID)}`;
}

export function resolvePublicServerUrl(pathOrUrl) {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const origin = isNativeApp()
    ? getServerUrl()
    : typeof window !== 'undefined'
    ? window.location.origin
    : DEFAULT_NATIVE_SERVER_URL;
  return `${origin.replace(/\/+$/, '')}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

api.interceptors.response.use(
  (res) => {
    markOnlineSuccess();
    return res;
  },
  (err) => {
    if (err.response?.status === 401 && !err.config?.url?.includes('/auth/login')) {
      clearAuthToken();
      window.dispatchEvent(new Event('blackbook:unauthorized'));
    }
    return Promise.reject(err);
  }
);

async function cachedGet(url, config = {}, { onCache = null, fallbackBuilder = null } = {}) {
  const tryCache = async () => {
    const cached = await getApiCache(url);
    if (cached && cached.data !== undefined) {
      markServingFromCache();
      return cached.data;
    }
    if (fallbackBuilder) {
      const built = await fallbackBuilder();
      if (built !== null && built !== undefined) {
        markServingFromCache();
        return built;
      }
    }
    return undefined;
  };

  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || isRecentlyOffline()) {
    const cachedVal = await tryCache();
    if (cachedVal !== undefined) return cachedVal;
  }

  try {
    const { data } = await api.get(url, config);
    putApiCache(url, data);
    if (onCache) {
      try {
        onCache(data);
      } catch {
        // ignore cache side-effect errors
      }
    }
    return data;
  } catch (err) {
    if (isNetworkLikeError(err)) {
      markNetworkOffline();
      const cachedVal = await tryCache();
      if (cachedVal !== undefined) return cachedVal;
    }
    throw err;
  }
}

function applyFieldOverlayToBiz(biz, fieldPatchesById) {
  if (!biz || !fieldPatchesById || fieldPatchesById.size === 0) return biz;
  const patch = fieldPatchesById.get(Number(biz.id));
  if (!patch) return biz;
  return { ...biz, ...patch };
}

function matchesTextQuery(biz, qLower) {
  if (!qLower) return true;
  return (
    String(biz?.name || '').toLowerCase().includes(qLower) ||
    String(biz?.phone_normalized || '').toLowerCase().includes(qLower) ||
    String(biz?.city || '').toLowerCase().includes(qLower) ||
    String(biz?.district || '').toLowerCase().includes(qLower)
  );
}

export async function loginUser(username, password) {
  const { data } = await api.post('/auth/login', { username, password });
  setAuthToken(data.access_token);
  return data;
}

export async function fetchCurrentUser() {
  const { data } = await api.get('/auth/me');
  return data;
}

export async function updateMyProfile(payload) {
  const { data } = await api.patch('/auth/me', payload);
  if (data.access_token) {
    setAuthToken(data.access_token);
  }
  return data;
}

export async function changeMyPassword(currentPassword, newPassword) {
  const { data } = await api.post('/auth/change-password', {
    current_password: currentPassword,
    new_password: newPassword,
  });
  if (data.access_token) {
    setAuthToken(data.access_token);
  }
  return data;
}

// --- Admin: Users & Security Logs ---
export async function fetchUsers() {
  return cachedGet('/users');
}

export async function createUser(payload) {
  const { data } = await api.post('/users', payload);
  return data;
}

export async function updateUser(userId, payload) {
  const { data } = await api.patch(`/users/${userId}`, payload);
  return data;
}

export async function resetUserPassword(userId, newPassword) {
  const { data } = await api.post(`/users/${userId}/reset-password`, {
    new_password: newPassword,
  });
  return data;
}

export async function deleteUser(userId) {
  const { data } = await api.delete(`/users/${userId}`);
  return data;
}

export async function fetchAuditLogs(limit = 100) {
  const { data } = await api.get(`/audit-logs?limit=${limit}`);
  return data;
}

export function getMediaUrl(path) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  const token = getAuthToken();
  const base = `${getApiBase()}${path}`;
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}

export async function fetchStats({ ownerId = null, scope = '' } = {}) {
  const params = new URLSearchParams();
  if (ownerId) params.append('owner_id', String(ownerId));
  else if (scope) params.append('scope', scope);
  const qs = params.toString();
  return cachedGet(qs ? `/stats?${qs}` : '/stats');
}

export async function fetchBusinesses({
  q = '',
  tagIds = [],
  folderIds = [],
  folderMatch = 'all',
  customerGrade = 'all',
  customerRole = 'all',
  preferredChannel = 'all',
  leadSource = 'all',
  suffix = 'all',
  dueFollowups = false,
  uncontacted = false,
  followupBucket = '',
  ownerId = null,
  scope = '',
} = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.append('q', q.trim());
  if (folderIds && folderIds.length > 0) {
    params.append('folder_ids', folderIds.join(','));
    params.append('folder_match', folderMatch || 'all');
  }
  if (customerGrade && customerGrade !== 'all') params.append('customer_grade', customerGrade);
  if (customerRole && customerRole !== 'all') params.append('customer_role', customerRole);
  if (preferredChannel && preferredChannel !== 'all') params.append('preferred_channel', preferredChannel);
  if (leadSource && leadSource !== 'all') params.append('lead_source', leadSource);
  if (suffix && suffix !== 'all') params.append('suffix', suffix);
  if (dueFollowups) params.append('due_followups', 'true');
  if (uncontacted) params.append('uncontacted', 'true');
  if (followupBucket) params.append('followup_bucket', followupBucket);
  if (ownerId) params.append('owner_id', String(ownerId));
  else if (scope) params.append('scope', scope);
  tagIds.forEach((id) => params.append('tag_ids', String(id)));
  const url = `/businesses?${params.toString()}`;
  const qLower = q.trim().toLowerCase();
  const matchesBizFilters = (b) => {
    if (!b) return false;
    if (!matchesTextQuery(b, qLower)) return false;
    if (customerGrade && customerGrade !== 'all' && b.customer_grade !== customerGrade) return false;
    if (customerRole && customerRole !== 'all' && b.customer_role !== customerRole) return false;
    if (preferredChannel && preferredChannel !== 'all') {
      if (preferredChannel === 'none' ? b.preferred_channel : b.preferred_channel !== preferredChannel) {
        return false;
      }
    }
    if (leadSource && leadSource !== 'all' && b.lead_source !== leadSource) return false;
    if (suffix && suffix !== 'all' && String(b.contact_suffix || '').toUpperCase() !== suffix.toUpperCase()) {
      return false;
    }
    return true;
  };
  const data = await cachedGet(url, {}, {
    onCache: (list) => upsertCachedBusinessList(list),
    fallbackBuilder: async () => {
      const cachedActive = await listCachedBusinessesByStage('active');
      return cachedActive.filter((b) => {
        if (!matchesBizFilters(b)) return false;
        if (followupBucket === 'my_day') {
          return b.followup_bucket === 'overdue' || b.followup_bucket === 'today' || Boolean(b._offlineTemp);
        }
        if (followupBucket === 'upcoming') return b.followup_bucket === 'upcoming';
        return true;
      });
    },
  });
  const overlays = getOutboxOverlays();
  let list = (Array.isArray(data) ? data : []).map((b) =>
    applyFieldOverlayToBiz(b, overlays.fieldPatchesById)
  );
  if (!followupBucket || followupBucket === 'my_day' || uncontacted) {
    const [temps, promotedCached] = await Promise.all([
      listOfflineTempBusinesses(),
      overlays.promotedToActiveIds?.size > 0
        ? getCachedBusinessesByIds(Array.from(overlays.promotedToActiveIds))
        : Promise.resolve([]),
    ]);
    const promotedCandidates = promotedCached
      .map((b) => applyFieldOverlayToBiz(b, overlays.fieldPatchesById))
      .filter((b) => {
        if (followupBucket === 'my_day') {
          return overlays.scheduledForTodayIds?.has(Number(b.id));
        }
        return true;
      });
    const combinedExtras = [...temps, ...promotedCandidates].filter(matchesBizFilters);
    if (combinedExtras.length > 0) {
      const existingIds = new Set(list.map((b) => Number(b.id)));
      const extra = combinedExtras.filter((tb) => !existingIds.has(Number(tb.id)));
      if (extra.length > 0) {
        list = [...extra, ...list];
      }
    }
  }
  return list;
}

export async function fetchAllContacts(
  {
    q = '',
    tagIds = [],
    folderIds = [],
    folderMatch = 'all',
    customerGrade = 'all',
    customerRole = 'all',
    preferredChannel = 'all',
    leadSource = 'all',
    suffix = 'all',
    uncontacted = false,
    ownerId = null,
    scope = '',
    limit = 50,
    offset = 0,
  } = {},
  { signal } = {}
) {
  const params = new URLSearchParams();
  if (q && q.trim()) params.append('q', q.trim());
  if (folderIds && folderIds.length > 0) {
    params.append('folder_ids', folderIds.join(','));
    params.append('folder_match', folderMatch || 'all');
  }
  if (customerGrade && customerGrade !== 'all') params.append('customer_grade', customerGrade);
  if (customerRole && customerRole !== 'all') params.append('customer_role', customerRole);
  if (preferredChannel && preferredChannel !== 'all') params.append('preferred_channel', preferredChannel);
  if (leadSource && leadSource !== 'all') params.append('lead_source', leadSource);
  if (suffix && suffix !== 'all') params.append('suffix', suffix);
  if (uncontacted) params.append('uncontacted', 'true');
  if (ownerId) params.append('owner_id', String(ownerId));
  else if (scope) params.append('scope', scope);
  (tagIds || []).forEach((id) => params.append('tag_ids', String(id)));
  params.append('limit', String(limit));
  params.append('offset', String(offset));
  const url = `/all-contacts?${params.toString()}`;
  const qLower = (q || '').trim().toLowerCase();
  const matchesContactFilters = (b) => {
    if (!b) return false;
    if (!matchesTextQuery(b, qLower)) return false;
    if (customerGrade && customerGrade !== 'all' && b.customer_grade !== customerGrade) return false;
    if (customerRole && customerRole !== 'all' && b.customer_role !== customerRole) return false;
    if (preferredChannel && preferredChannel !== 'all') {
      if (preferredChannel === 'none' ? b.preferred_channel : b.preferred_channel !== preferredChannel) {
        return false;
      }
    }
    if (leadSource && leadSource !== 'all' && b.lead_source !== leadSource) return false;
    if (suffix && suffix !== 'all' && String(b.contact_suffix || '').toUpperCase() !== suffix.toUpperCase()) {
      return false;
    }
    if (folderIds && folderIds.length > 0) {
      const fIds = new Set((b.folders || []).map((f) => Number(f.id)));
      const matched =
        folderMatch === 'any'
          ? folderIds.some((fid) => fIds.has(Number(fid)))
          : folderIds.every((fid) => fIds.has(Number(fid)));
      if (!matched) return false;
    }
    return true;
  };

  const data = await cachedGet(url, { signal }, {
    onCache: (res) => {
      if (res && Array.isArray(res.items)) upsertCachedBusinessList(res.items);
    },
    fallbackBuilder: async () => {
      const cachedActive = await listCachedBusinessesByStage('active');
      const overlays = getOutboxOverlays();
      const hydrated = cachedActive.map((b) => applyFieldOverlayToBiz(b, overlays.fieldPatchesById));
      const countsByGrade = { strong: 0, medium: 0, weak: 0 };
      const countsByRole = { installer: 0, contractor: 0, reseller: 0, end_user: 0, competitor: 0 };
      const countsByChannel = {};
      const sufSet = new Set();
      for (const b of hydrated) {
        if (b.customer_grade && countsByGrade[b.customer_grade] !== undefined) countsByGrade[b.customer_grade] += 1;
        if (b.customer_role && countsByRole[b.customer_role] !== undefined) countsByRole[b.customer_role] += 1;
        if (b.preferred_channel) countsByChannel[b.preferred_channel] = (countsByChannel[b.preferred_channel] || 0) + 1;
        if (b.contact_suffix) sufSet.add(b.contact_suffix);
      }
      const filtered = hydrated.filter(matchesContactFilters);
      return {
        items: filtered.slice(offset, offset + limit),
        total_filtered: filtered.length,
        total_active: hydrated.length,
        counts_by_grade: countsByGrade,
        counts_by_role: countsByRole,
        counts_by_channel: countsByChannel,
        available_suffixes: Array.from(sufSet).sort(),
      };
    },
  });

  if (data && Array.isArray(data.items)) {
    const overlays = getOutboxOverlays();
    let items = data.items.map((b) => applyFieldOverlayToBiz(b, overlays.fieldPatchesById));
    let addedCount = 0;
    if (offset === 0) {
      const [temps, promotedCached] = await Promise.all([
        listOfflineTempBusinesses(),
        overlays.promotedToActiveIds?.size > 0
          ? getCachedBusinessesByIds(Array.from(overlays.promotedToActiveIds))
          : Promise.resolve([]),
      ]);
      const promotedHydrated = promotedCached.map((b) =>
        applyFieldOverlayToBiz(b, overlays.fieldPatchesById)
      );
      const candidates = [...temps, ...promotedHydrated].filter(matchesContactFilters);
      if (candidates.length > 0) {
        const existingIds = new Set(items.map((b) => Number(b.id)));
        const extra = candidates.filter((tb) => !existingIds.has(Number(tb.id)));
        if (extra.length > 0) {
          items = [...extra, ...items];
          addedCount = extra.length;
        }
      }
    }
    return {
      ...data,
      items,
      total_filtered: (Number(data.total_filtered) || 0) + addedCount,
      total_active: (Number(data.total_active) || 0) + addedCount,
    };
  }
  return data;
}

export async function bulkQualifyBusinesses(payload) {
  const { data } = await api.post('/businesses/bulk-qualify', payload);
  return data;
}

export async function bulkRescheduleFollowups(payload) {
  const { data } = await api.post('/businesses/bulk-followup', payload);
  return data;
}

export function getExcelExportUrl({
  q = '',
  tagIds = [],
  dueFollowups = false,
  uncontacted = false,
  followupBucket = '',
  ownerId = null,
  scope = '',
} = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.append('q', q.trim());
  if (dueFollowups) params.append('due_followups', 'true');
  if (uncontacted) params.append('uncontacted', 'true');
  if (followupBucket) params.append('followup_bucket', followupBucket);
  if (ownerId) params.append('owner_id', String(ownerId));
  else if (scope) params.append('scope', scope);
  tagIds.forEach((id) => params.append('tag_ids', String(id)));
  const token = getAuthToken();
  if (token) params.append('token', token);
  return `${getApiBase()}/export/excel?${params.toString()}`;
}

export function getFullBackupUrl() {
  const token = getAuthToken();
  const base = getApiBase();
  return token
    ? `${base}/export/backup?token=${encodeURIComponent(token)}`
    : `${base}/export/backup`;
}

export async function downloadAdminDbBackup() {
  try {
    const res = await api.get('/admin/backup-db', {
      responseType: 'blob',
      timeout: 180000,
    });
    const cd = res.headers?.['content-disposition'] || '';
    const match = /filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i.exec(cd);
    const filename = match ? decodeURIComponent(match[1]) : 'blackbook_db_backup.sql.gz';
    const blob = new Blob([res.data], { type: 'application/gzip' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    return { filename, size: blob.size };
  } catch (err) {
    if (err.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed?.detail) {
          throw new Error(parsed.detail);
        }
      } catch (innerErr) {
        if (innerErr instanceof Error && innerErr.message && !innerErr.message.includes('JSON')) {
          throw innerErr;
        }
      }
    }
    throw new Error(err.response?.data?.detail || 'خطا در تهیه و دانلود بکاپ دیتابیس.');
  }
}

export async function fetchBusinessDetail(id) {
  const numId = Number(id);
  const overlays = getOutboxOverlays();
  if (Number.isFinite(numId) && numId < 0) {
    const cachedTemp = await getCachedBusiness(numId);
    if (cachedTemp?.data) {
      return applyFieldOverlayToBiz(cachedTemp.data, overlays.fieldPatchesById);
    }
    throw new Error('مشتری آفلاین در حافظه محلی پیدا نشد.');
  }
  const biz = await cachedGet(`/businesses/${numId}`, {}, {
    onCache: (b) => upsertCachedBusiness(b, { isFullDetail: true }),
    fallbackBuilder: async () => {
      const cached = await getCachedBusiness(numId);
      return cached ? cached.data : null;
    },
  });
  return applyFieldOverlayToBiz(biz, overlays.fieldPatchesById);
}

export async function createBusiness(payload) {
  const { data } = await api.post('/businesses', payload);
  return data;
}

export async function updateBusiness(id, payload) {
  const { data } = await api.patch(`/businesses/${id}`, payload);
  return data;
}

export async function deleteBusiness(id) {
  const { data } = await api.delete(`/businesses/${id}`);
  return data;
}

export async function fetchTags() {
  return cachedGet('/tags');
}

export async function createTag(payload) {
  const { data } = await api.post('/tags', payload);
  return data;
}

export async function deleteTag(tagId) {
  const { data } = await api.delete(`/tags/${tagId}`);
  return data;
}

export async function attachTag(businessId, tagId) {
  const { data } = await api.post(`/businesses/${businessId}/tags/${tagId}`);
  return data;
}

export async function detachTag(businessId, tagId) {
  const { data } = await api.delete(`/businesses/${businessId}/tags/${tagId}`);
  return data;
}

export async function addContact(businessId, payload) {
  const { data } = await api.post(`/businesses/${businessId}/contacts`, payload);
  return data;
}

export async function deleteContact(businessId, contactId) {
  const { data } = await api.delete(`/businesses/${businessId}/contacts/${contactId}`);
  return data;
}

export async function addSocialContact(businessId, payload) {
  const { data } = await api.post(`/businesses/${businessId}/social-contacts`, payload);
  return data;
}

export async function updateSocialContact(businessId, socialId, payload) {
  const { data } = await api.patch(`/businesses/${businessId}/social-contacts/${socialId}`, payload);
  return data;
}

export async function deleteSocialContact(businessId, socialId) {
  const { data } = await api.delete(`/businesses/${businessId}/social-contacts/${socialId}`);
  return data;
}

export async function logInteraction(businessId, payload) {
  const { data } = await api.post(`/businesses/${businessId}/interactions`, payload);
  return data;
}

export async function deleteInteraction(businessId, interactionId) {
  const { data } = await api.delete(`/businesses/${businessId}/interactions/${interactionId}`);
  return data;
}

// --- Images ---
export async function uploadAvatar(businessId, file) {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post(`/businesses/${businessId}/avatar`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function uploadAttachment(businessId, file, caption = '') {
  const formData = new FormData();
  formData.append('file', file);
  if (caption) formData.append('caption', caption);
  const { data } = await api.post(`/businesses/${businessId}/attachments`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function deleteAttachment(businessId, attachmentId) {
  const { data } = await api.delete(`/businesses/${businessId}/attachments/${attachmentId}`);
  return data;
}

// --- Excel / CSV Import ---
export async function previewExcelImport(file, sheetName = null) {
  const formData = new FormData();
  formData.append('file', file);
  if (sheetName) formData.append('sheet_name', sheetName);
  const { data } = await api.post('/import/preview', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function commitExcelImport({
  file,
  mapping,
  defaultSource,
  tagIds,
  sheetName = null,
  skipGoogleDuplicates = true,
  syncToGoogle = false,
}) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('mapping', JSON.stringify(mapping));
  formData.append('default_source', defaultSource || '');
  formData.append('tag_ids', JSON.stringify(tagIds || []));
  formData.append('skip_google_duplicates', String(Boolean(skipGoogleDuplicates)));
  formData.append('sync_to_google', String(Boolean(syncToGoogle)));
  if (sheetName) formData.append('sheet_name', sheetName);
  const { data } = await api.post('/import/commit', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 180000,
  });
  return data;
}

// --- AI Smart Capture ---
export async function parseSmartNote(text, businessId = null) {
  const { data } = await api.post('/ai/parse', {
    text,
    business_id: businessId,
  });
  return data;
}

export async function commitSmartNote(payload) {
  const { data } = await api.post('/ai/commit', payload);
  return data;
}

// --- Message Templates ---
export async function fetchTemplates() {
  return cachedGet('/templates');
}

export async function createTemplate(payload) {
  const { data } = await api.post('/templates', payload);
  return data;
}

export async function updateTemplate(id, payload) {
  const { data } = await api.patch(`/templates/${id}`, payload);
  return data;
}

export async function deleteTemplate(id) {
  const { data } = await api.delete(`/templates/${id}`);
  return data;
}

// --- Catalog & Shared Files ---
export async function fetchCatalogFiles() {
  return cachedGet('/catalog-files');
}

const CATALOG_CHUNK_SIZE = 1024 * 1024; // 1 MB per chunk for reliable uploads on weak networks
const CATALOG_CHUNK_MAX_RETRIES = 4;

function isAbortError(err) {
  return (
    err?.code === 'ERR_CANCELED' ||
    err?.name === 'CanceledError' ||
    err?.name === 'AbortError'
  );
}

function waitMs(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const e = new Error('canceled');
      e.name = 'AbortError';
      reject(e);
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const e = new Error('canceled');
      e.name = 'AbortError';
      reject(e);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function uploadCatalogFile(file, title, { onProgress, signal } = {}) {
  const totalSize = file?.size || 0;

  // Small files (<= 1 MB): single request
  if (totalSize <= CATALOG_CHUNK_SIZE) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', title);
    const { data } = await api.post('/catalog-files', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 90000,
      signal,
      onUploadProgress: (evt) => {
        if (!onProgress) return;
        const total = evt.total || totalSize || 0;
        const loaded = evt.loaded || 0;
        const percent = total > 0 ? Math.min(100, Math.round((loaded * 100) / total)) : 0;
        onProgress({ percent, loaded, total, chunkIndex: 1, totalChunks: 1, retrying: false });
      },
    });
    return data;
  }

  // Large files (> 1 MB): chunked upload in 1 MB pieces with automatic retries
  const totalChunks = Math.ceil(totalSize / CATALOG_CHUNK_SIZE);
  const { data: initData } = await api.post(
    '/catalog-files/chunked/init',
    {
      title,
      filename: file.name || 'catalog.pdf',
      total_size: totalSize,
      total_chunks: totalChunks,
    },
    { timeout: 30000, signal }
  );

  const uploadId = initData.upload_id;
  let uploadedBytesBefore = 0;

  try {
    for (let idx = 0; idx < totalChunks; idx += 1) {
      if (signal?.aborted) {
        const e = new Error('canceled');
        e.name = 'AbortError';
        throw e;
      }

      const start = idx * CATALOG_CHUNK_SIZE;
      const end = Math.min(totalSize, start + CATALOG_CHUNK_SIZE);
      const blob = file.slice(start, end);
      const chunkSize = end - start;

      let lastErr = null;
      for (let attempt = 1; attempt <= CATALOG_CHUNK_MAX_RETRIES; attempt += 1) {
        try {
          const formData = new FormData();
          formData.append('chunk_index', String(idx));
          formData.append('chunk', blob, `chunk_${idx}.part`);

          await api.post(`/catalog-files/chunked/${uploadId}/chunk`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 60000,
            signal,
            onUploadProgress: (evt) => {
              if (!onProgress) return;
              const chunkLoaded = Math.min(chunkSize, evt.loaded || 0);
              const totalLoaded = Math.min(totalSize, uploadedBytesBefore + chunkLoaded);
              const percent = totalSize > 0 ? Math.min(99, Math.round((totalLoaded * 100) / totalSize)) : 0;
              onProgress({
                percent,
                loaded: totalLoaded,
                total: totalSize,
                chunkIndex: idx + 1,
                totalChunks,
                retrying: attempt > 1,
              });
            },
          });

          lastErr = null;
          break;
        } catch (err) {
          if (isAbortError(err)) throw err;
          // Do not retry 4xx client errors (except 408/429)
          const st = err?.response?.status;
          if (st && st >= 400 && st < 500 && st !== 408 && st !== 429) {
            throw err;
          }
          lastErr = err;
          if (attempt < CATALOG_CHUNK_MAX_RETRIES) {
            if (onProgress) {
              onProgress({
                percent: totalSize > 0 ? Math.min(99, Math.round((uploadedBytesBefore * 100) / totalSize)) : 0,
                loaded: uploadedBytesBefore,
                total: totalSize,
                chunkIndex: idx + 1,
                totalChunks,
                retrying: true,
              });
            }
            await waitMs(attempt * 1500, signal);
          }
        }
      }

      if (lastErr) throw lastErr;

      uploadedBytesBefore += chunkSize;
      if (onProgress) {
        onProgress({
          percent: Math.min(99, Math.round((uploadedBytesBefore * 100) / totalSize)),
          loaded: uploadedBytesBefore,
          total: totalSize,
          chunkIndex: idx + 1,
          totalChunks,
          retrying: false,
        });
      }
    }

    if (onProgress) {
      onProgress({
        percent: 100,
        loaded: totalSize,
        total: totalSize,
        chunkIndex: totalChunks,
        totalChunks,
        retrying: false,
      });
    }

    const { data: completed } = await api.post(
      `/catalog-files/chunked/${uploadId}/complete`,
      {},
      { timeout: 120000, signal }
    );
    return completed;
  } catch (err) {
    // Best-effort cleanup of partial chunks on server
    api.delete(`/catalog-files/chunked/${uploadId}`, { timeout: 10000 }).catch(() => {});
    throw err;
  }
}

export async function deleteCatalogFile(id) {
  const { data } = await api.delete(`/catalog-files/${id}`);
  return data;
}

export function getPublicFileUrl(shareToken) {
  if (!shareToken) return '';
  const base = getApiBase();
  if (base.startsWith('http')) {
    return `${base}/public/files/${shareToken}`;
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${base}/public/files/${shareToken}`;
}

export function getPublicFileShareUrl(shareToken) {
  if (!shareToken) return '';
  const base = getApiBase();
  if (base.startsWith('http')) {
    try {
      const u = new URL(base);
      const isDirectBackendPort = u.port === '8000' || u.port === '18000';
      if (isDirectBackendPort) {
        return `${u.origin}/public/file-page/${shareToken}`;
      }
      return `${u.origin}/f/${shareToken}`;
    } catch {
      return `${base}/public/file-page/${shareToken}`;
    }
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/f/${shareToken}`;
}

// --- Google Contacts Sync & Duplicate Radar ---
export async function checkDuplicatePhone(phone) {
  const { data } = await api.get(`/contacts/check-duplicate?phone=${encodeURIComponent(phone)}`);
  return data;
}

export async function fetchGoogleStatus() {
  return cachedGet('/google/status');
}

export async function saveGoogleConfig(payload) {
  const { data } = await api.post('/google/config', payload);
  return data;
}

export async function fetchGoogleAuthUrl() {
  const { data } = await api.get('/google/auth-url');
  return data;
}

export async function exchangeGoogleCode(code) {
  const { data } = await api.post('/google/exchange-code', { code });
  return data;
}

export async function syncGoogleCache() {
  const { data } = await api.post('/google/sync-cache', null, { timeout: 180000 });
  return data;
}

export async function disconnectGoogle() {
  const { data } = await api.post('/google/disconnect');
  return data;
}

export async function syncBusinessGoogle(businessId) {
  const { data } = await api.post(`/businesses/${businessId}/google-sync`);
  return data;
}

export async function deleteBusinessGoogle(businessId, forceDelete = false) {
  const { data } = await api.delete(
    `/businesses/${businessId}/google-sync?force_delete=${forceDelete ? 'true' : 'false'}`
  );
  return data;
}

export async function syncContactGoogle(businessId, contactId) {
  const { data } = await api.post(`/businesses/${businessId}/contacts/${contactId}/google-sync`);
  return data;
}

export async function deleteContactGoogle(businessId, contactId, forceDelete = false) {
  const { data } = await api.delete(
    `/businesses/${businessId}/contacts/${contactId}/google-sync?force_delete=${forceDelete ? 'true' : 'false'}`
  );
  return data;
}

// --- Dormant Lead Pool / Archive (بایگانی) & Folders ---
export async function fetchFolders(stage = 'pool', { signal, ownerId = null, scope = '' } = {}) {
  const params = new URLSearchParams();
  params.append('stage', stage);
  if (ownerId) params.append('owner_id', String(ownerId));
  else if (scope) params.append('scope', scope);
  return cachedGet(`/folders?${params.toString()}`, { signal });
}

export async function fetchLeadSources({ signal } = {}) {
  return cachedGet('/lead-sources', { signal });
}

export async function createFolder(name, color = 'blue') {
  const { data } = await api.post('/folders', { name, color });
  return data;
}

export async function deleteFolder(folderId) {
  const { data } = await api.delete(`/folders/${folderId}`);
  return data;
}

export async function setBusinessFolders(businessId, folderIds) {
  const { data } = await api.put(`/businesses/${businessId}/folders`, {
    folder_ids: folderIds,
  });
  return data;
}

export async function bulkUpdatePoolFolders({
  businessIds,
  addFolderIds = [],
  removeFolderIds = [],
}) {
  const { data } = await api.post('/pool/bulk-folders', {
    business_ids: businessIds,
    add_folder_ids: addFolderIds,
    remove_folder_ids: removeFolderIds,
  });
  return data;
}

export async function fetchBusinessWhatsAppMessages(
  businessId,
  { limit = 300, offset = 0, search = '' } = {}
) {
  const params = new URLSearchParams();
  params.append('limit', String(limit));
  params.append('offset', String(offset));
  if (search && search.trim()) params.append('search', search.trim());
  return cachedGet(`/businesses/${businessId}/whatsapp-messages?${params.toString()}`);
}

export async function resetWhatsAppPool() {
  const { data } = await api.delete('/pool/reset-whatsapp');
  return data;
}

export async function fetchPoolLeads({
  tier = 'all',
  classification = 'all',
  inactivity = 'all',
  tag = '',
  folderIds = [],
  folderMatch = 'all',
  unassignedOnly = false,
  unansweredOnly = false,
  suffix = 'all',
  leadSource = 'all',
  sortBy = 'default',
  sortDir = 'asc',
  search = '',
  limit = 50,
  offset = 0,
} = {}, { signal } = {}) {
  const params = new URLSearchParams();
  if (tier && tier !== 'all') params.append('tier', tier);
  if (classification && classification !== 'all') params.append('classification', classification);
  if (inactivity && inactivity !== 'all') params.append('inactivity', inactivity);
  if (tag && tag.trim()) params.append('tag', tag.trim());
  if (folderIds && folderIds.length > 0) {
    params.append('folder_ids', folderIds.join(','));
    params.append('folder_match', folderMatch || 'all');
  }
  if (unassignedOnly) params.append('unassigned_only', 'true');
  if (unansweredOnly) params.append('unanswered_only', 'true');
  if (suffix && suffix !== 'all') params.append('suffix', suffix);
  if (leadSource && leadSource !== 'all') params.append('lead_source', leadSource);
  if (sortBy && sortBy !== 'default') params.append('sort_by', sortBy);
  if (sortDir) params.append('sort_dir', sortDir);
  if (search && search.trim()) params.append('search', search.trim());
  params.append('limit', String(limit));
  params.append('offset', String(offset));
  const data = await cachedGet(`/pool?${params.toString()}`, { signal }, {
    onCache: (res) => {
      if (res && Array.isArray(res.items)) upsertCachedBusinessList(res.items);
    },
    fallbackBuilder: async () => {
      const cachedPool = await listCachedBusinessesByStage('pool');
      const overlays = getOutboxOverlays();
      const qLower = (search || '').trim().toLowerCase();
      const visiblePool = cachedPool
        .filter((b) => !overlays.removedFromPoolIds?.has(Number(b.id)))
        .map((b) => applyFieldOverlayToBiz(b, overlays.fieldPatchesById));
      const clsCounts = {
        active_weekly: 0,
        active_periodic: 0,
        inactive_buyer: 0,
        potential_buyer: 0,
        unresponsive: 0,
        other: 0,
      };
      let unansweredCnt = 0;
      const sufSet = new Set();
      for (const b of visiblePool) {
        if (b.wa_classification && clsCounts[b.wa_classification] !== undefined) {
          clsCounts[b.wa_classification] += 1;
        }
        if (b.wa_needs_reply) unansweredCnt += 1;
        if (b.contact_suffix) sufSet.add(b.contact_suffix);
      }
      const filtered = visiblePool.filter((b) => {
        if (classification && classification !== 'all' && b.wa_classification !== classification) return false;
        if (unansweredOnly && !b.wa_needs_reply) return false;
        if (suffix && suffix !== 'all' && String(b.contact_suffix || '').toUpperCase() !== suffix.toUpperCase()) {
          return false;
        }
        if (leadSource && leadSource !== 'all' && b.lead_source !== leadSource) return false;
        if (!matchesTextQuery(b, qLower)) return false;
        if (folderIds && folderIds.length > 0) {
          const fIds = new Set((b.folders || []).map((f) => Number(f.id)));
          const ok =
            folderMatch === 'any'
              ? folderIds.some((fid) => fIds.has(Number(fid)))
              : folderIds.every((fid) => fIds.has(Number(fid)));
          if (!ok) return false;
        }
        return true;
      });
      filtered.sort((a, b) => (Number(b.wa_priority_score) || 0) - (Number(a.wa_priority_score) || 0));
      return {
        items: filtered.slice(offset, offset + limit),
        total_filtered: filtered.length,
        total_pool: visiblePool.length,
        past_buyers: 0,
        warm_inquiries: 0,
        unanswered: unansweredCnt,
        unassigned_count: visiblePool.filter((b) => !b.folders || b.folders.length === 0).length,
        counts_by_classification: clsCounts,
        available_suffixes: Array.from(sufSet).sort(),
      };
    },
  });
  if (data && Array.isArray(data.items)) {
    const overlays = getOutboxOverlays();
    const removedSet = overlays.removedFromPoolIds;
    const beforeLen = data.items.length;
    const items = data.items
      .filter((b) => !removedSet || !removedSet.has(Number(b.id)))
      .map((b) => applyFieldOverlayToBiz(b, overlays.fieldPatchesById));
    const removedCount = beforeLen - items.length;
    return {
      ...data,
      items,
      total_filtered: Math.max(0, (Number(data.total_filtered) || 0) - removedCount),
      total_pool: Math.max(0, (Number(data.total_pool) || 0) - removedCount),
    };
  }
  return data;
}

export async function syncPoolGoogleNames() {
  const { data } = await api.post('/pool/sync-google-names', null, { timeout: 180000 });
  return data;
}

export async function recomputePoolMetrics() {
  const { data } = await api.post('/pool/recompute-metrics', null, { timeout: 180000 });
  return data;
}

// --- Dedicated Phonebook Vault (مخاطبین گوشی) ---
export async function importGoogleToPhonebook(refreshGoogle = false) {
  const { data } = await api.post('/phonebook/import-google', {
    refresh_google: Boolean(refreshGoogle),
  }, { timeout: 180000 });
  return data;
}

export async function fetchPhonebookLeads({
  search = '',
  suffix = 'all',
  folderIds = [],
  folderMatch = 'all',
  leadSource = 'all',
  tag = '',
  untaggedOnly = false,
  limit = 50,
  offset = 0,
} = {}) {
  const params = new URLSearchParams();
  if (search && search.trim()) params.append('search', search.trim());
  if (suffix && suffix !== 'all') params.append('suffix', suffix);
  if (folderIds && folderIds.length > 0) {
    params.append('folder_ids', folderIds.join(','));
    params.append('folder_match', folderMatch || 'all');
  }
  if (leadSource && leadSource !== 'all') params.append('lead_source', leadSource);
  if (tag && tag.trim()) params.append('tag', tag.trim());
  if (untaggedOnly) params.append('untagged_only', 'true');
  params.append('limit', String(limit));
  params.append('offset', String(offset));
  const data = await cachedGet(`/phonebook?${params.toString()}`, {}, {
    onCache: (res) => {
      if (res && Array.isArray(res.items)) upsertCachedBusinessList(res.items);
    },
    fallbackBuilder: async () => {
      const cachedPb = await listCachedBusinessesByStage('phonebook');
      const overlays = getOutboxOverlays();
      const qLower = (search || '').trim().toLowerCase();
      const visible = cachedPb
        .filter((b) => !overlays.removedFromPhonebookIds?.has(Number(b.id)))
        .map((b) => applyFieldOverlayToBiz(b, overlays.fieldPatchesById));
      const sufSet = new Set();
      for (const b of visible) {
        if (b.contact_suffix) sufSet.add(b.contact_suffix);
      }
      const filtered = visible.filter((b) => {
        if (!matchesTextQuery(b, qLower)) return false;
        if (suffix && suffix !== 'all' && String(b.contact_suffix || '').toUpperCase() !== suffix.toUpperCase()) {
          return false;
        }
        if (leadSource && leadSource !== 'all' && b.lead_source !== leadSource) return false;
        if (folderIds && folderIds.length > 0) {
          const fIds = new Set((b.folders || []).map((f) => Number(f.id)));
          const ok =
            folderMatch === 'any'
              ? folderIds.some((fid) => fIds.has(Number(fid)))
              : folderIds.every((fid) => fIds.has(Number(fid)));
          if (!ok) return false;
        }
        return true;
      });
      return {
        items: filtered.slice(offset, offset + limit),
        total_filtered: filtered.length,
        total_phonebook: visible.length,
        untagged_count: visible.filter((b) => !b.tags || b.tags.length === 0).length,
        available_suffixes: Array.from(sufSet).sort(),
      };
    },
  });
  if (data && Array.isArray(data.items)) {
    const overlays = getOutboxOverlays();
    const removedSet = overlays.removedFromPhonebookIds;
    const beforeLen = data.items.length;
    const items = data.items
      .filter((b) => !removedSet || !removedSet.has(Number(b.id)))
      .map((b) => applyFieldOverlayToBiz(b, overlays.fieldPatchesById));
    const removedCount = beforeLen - items.length;
    return {
      ...data,
      items,
      total_filtered: Math.max(0, (Number(data.total_filtered) || 0) - removedCount),
      total_phonebook: Math.max(0, (Number(data.total_phonebook) || 0) - removedCount),
    };
  }
  return data;
}

export async function phonebookBulkAction(payload) {
  const { data } = await api.post('/phonebook/bulk-action', payload);
  return data;
}

export async function claimPoolLeads(
  businessIds,
  scheduleForToday = true,
  {
    folderIds = null,
    customerGrade = null,
    setCustomerGrade = false,
    customerRole = null,
    setCustomerRole = false,
  } = {}
) {
  const { data } = await api.post('/pool/claim', {
    business_ids: businessIds,
    schedule_for_today: scheduleForToday,
    ...(Array.isArray(folderIds) ? { folder_ids: folderIds } : {}),
    ...(setCustomerGrade || customerGrade !== null ? { customer_grade: customerGrade, set_customer_grade: true } : {}),
    ...(setCustomerRole || customerRole !== null ? { customer_role: customerRole, set_customer_role: true } : {}),
  });
  return data;
}

export async function archivePoolLead(businessId) {
  const { data } = await api.post(`/pool/${businessId}/archive`);
  return data;
}

export async function moveBusinessToPool(businessId, shared = true) {
  const { data } = await api.post(`/businesses/${businessId}/move-to-pool`, { shared });
  return data;
}

export async function importWhatsAppPool({
  file,
  replaceExistingWhatsapp = true,
  tiers = ['past_buyer', 'warm_inquiry', 'weak_reply', 'no_reply'],
  autoAssignFolders = true,
  sharedPool = true,
  minDaysInactive = 0,
  maxTotalMsgs = 0,
}) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('replace_existing_whatsapp', String(Boolean(replaceExistingWhatsapp)));
  formData.append('tiers', JSON.stringify(tiers));
  formData.append('auto_assign_folders', String(Boolean(autoAssignFolders)));
  formData.append('shared_pool', String(Boolean(sharedPool)));
  formData.append('min_days_inactive', String(minDaysInactive || 0));
  formData.append('max_total_msgs', String(maxTotalMsgs || 0));
  const { data } = await api.post('/pool/import-whatsapp', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 300000,
  });
  return data;
}

// --- App Versioning & Android Release Updates ---
export async function fetchAppVersion() {
  const { data } = await api.get('/app-version', { timeout: 15000 });
  return data;
}

export async function updateAppRelease(payload) {
  const { data } = await api.put('/admin/app-release', payload, { timeout: 25000 });
  return data;
}

export async function uploadAndroidApk(file, { onProgress, signal } = {}) {
  const totalSize = file?.size || 0;
  const chunkSizeLimit = 1024 * 1024; // 1MB chunks
  const totalChunks = Math.max(1, Math.ceil(totalSize / chunkSizeLimit));

  const { data: initData } = await api.post(
    '/admin/app-release/apk/init',
    {
      filename: file.name || 'BlackBook-CRM.apk',
      total_size: totalSize,
      total_chunks: totalChunks,
    },
    { timeout: 30000, signal }
  );

  const uploadId = initData.upload_id;
  let uploadedBefore = 0;

  try {
    for (let idx = 0; idx < totalChunks; idx += 1) {
      if (signal?.aborted) {
        const e = new Error('canceled');
        e.name = 'AbortError';
        throw e;
      }
      const start = idx * chunkSizeLimit;
      const end = Math.min(totalSize, start + chunkSizeLimit);
      const blob = file.slice(start, end);
      const cSize = end - start;

      let lastErr = null;
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        try {
          const fd = new FormData();
          fd.append('chunk_index', String(idx));
          fd.append('chunk', blob, `apk_${idx}.part`);
          await api.post(`/admin/app-release/apk/${uploadId}/chunk`, fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 60000,
            signal,
            onUploadProgress: (evt) => {
              if (!onProgress) return;
              const cLoaded = Math.min(cSize, evt.loaded || 0);
              const totalLoaded = Math.min(totalSize, uploadedBefore + cLoaded);
              const percent = totalSize > 0 ? Math.min(99, Math.round((totalLoaded * 100) / totalSize)) : 0;
              onProgress({
                percent,
                loaded: totalLoaded,
                total: totalSize,
                chunkIndex: idx + 1,
                totalChunks,
                retrying: attempt > 1,
              });
            },
          });
          lastErr = null;
          break;
        } catch (err) {
          if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
            throw err;
          }
          const st = err?.response?.status;
          if (st && st >= 400 && st < 500 && st !== 408 && st !== 429) throw err;
          lastErr = err;
          if (attempt < 4) {
            await new Promise((r) => setTimeout(r, attempt * 1500));
          }
        }
      }
      if (lastErr) throw lastErr;

      uploadedBefore += cSize;
      if (onProgress) {
        onProgress({
          percent: Math.min(99, Math.round((uploadedBefore * 100) / totalSize)),
          loaded: uploadedBefore,
          total: totalSize,
          chunkIndex: idx + 1,
          totalChunks,
          retrying: false,
        });
      }
    }

    if (onProgress) {
      onProgress({ percent: 100, loaded: totalSize, total: totalSize, chunkIndex: totalChunks, totalChunks, retrying: false });
    }
    const { data: done } = await api.post(
      `/admin/app-release/apk/${uploadId}/complete`,
      {},
      { timeout: 120000, signal }
    );
    return done;
  } catch (err) {
    api.delete(`/admin/app-release/apk/${uploadId}`, { timeout: 10000 }).catch(() => {});
    throw err;
  }
}

export async function deleteUploadedApk() {
  const { data } = await api.delete('/admin/app-release/apk', { timeout: 25000 });
  return data;
}

// --- Live Read-Only WhatsApp Sync Bridge ---
export async function fetchWaLiveStatus() {
  const { data } = await api.get('/wa-live/status', { timeout: 15000 });
  return data;
}

export async function connectWaLive(payload = {}) {
  const { data } = await api.post('/admin/wa-live/connect', payload, { timeout: 20000 });
  return data;
}

export async function syncNowWaLive() {
  const { data } = await api.post('/admin/wa-live/sync-now', {}, { timeout: 20000 });
  return data;
}

export async function sleepWaLive() {
  const { data } = await api.post('/admin/wa-live/sleep', {}, { timeout: 20000 });
  return data;
}

export async function updateWaLiveSchedule(schedule) {
  const { data } = await api.post('/admin/wa-live/schedule', schedule, { timeout: 15000 });
  return data;
}

export async function pauseWaLive(paused) {
  const { data } = await api.post('/admin/wa-live/pause', { paused: Boolean(paused) }, { timeout: 15000 });
  return data;
}

export async function logoutWaLive() {
  const { data } = await api.post('/admin/wa-live/logout', {}, { timeout: 20000 });
  return data;
}

// --- Interactive Catalog Mini-Website & Short Tracked Links ---
export const PUBLIC_CATALOG_HOST = 'example.com';
export const PUBLIC_CATALOG_ORIGIN = `https://${PUBLIC_CATALOG_HOST}`;

export function getPublicCatalogOrigin() {
  return PUBLIC_CATALOG_ORIGIN;
}

export function getPublicCatalogShortUrl(code = '', { stripProtocol = false } = {}) {
  const origin = getPublicCatalogOrigin();
  const suffix = code ? `/c/${encodeURIComponent(String(code).trim())}` : '';
  const full = `${origin}${suffix}`;
  return stripProtocol ? full.replace(/^https?:\/\//i, '') : full;
}

export async function fetchCatalogSiteSettings() {
  const { data } = await api.get('/catalog-site', { timeout: 15000 });
  return data;
}

export async function updateCatalogSiteSettings(payload) {
  const { data } = await api.put('/catalog-site', payload, { timeout: 20000 });
  return data;
}

export async function uploadCatalogProductImage(file) {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post('/catalog-site/upload-image', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 30000,
  });
  return data;
}

export async function fetchCatalogPdfBatches() {
  const { data } = await api.get('/catalog-site/pdf-extractor/batches', { timeout: 20000 });
  return data;
}

export async function runCatalogPdfExtraction({
  batchId = null,
  productId = null,
  fileId = null,
  replaceExisting = false,
  maxPerProduct = 3,
} = {}) {
  const { data } = await api.post(
    '/catalog-site/pdf-extractor/run',
    {
      batch_id: batchId,
      product_id: productId,
      file_id: fileId || null,
      replace_existing: Boolean(replaceExisting),
      max_per_product: maxPerProduct,
    },
    { timeout: 120000 }
  );
  return data;
}

export async function resolveCatalogDuplicateImage({
  imageUrl,
  keepProductId = '',
} = {}) {
  const { data } = await api.post(
    '/catalog-site/resolve-duplicate-image',
    {
      image_url: imageUrl,
      keep_product_id: keepProductId || '',
    },
    { timeout: 20000 }
  );
  return data;
}

export async function cleanupCatalogDuplicateGalleries() {
  const { data } = await api.post(
    '/catalog-site/cleanup-duplicate-galleries',
    {},
    { timeout: 20000 }
  );
  return data;
}

export async function downloadCatalogImagesZip({
  fmt = 'png',
  onlyCover = false,
  onlySplit = false,
} = {}) {
  const params = new URLSearchParams();
  params.append('fmt', fmt);
  params.append('only_cover', String(Boolean(onlyCover)));
  if (onlySplit) params.append('only_split', 'true');
  const res = await api.get(`/catalog-site/export-images-zip?${params.toString()}`, {
    responseType: 'blob',
    timeout: 120000,
  });
  const cd = res.headers?.['content-disposition'] || '';
  const match = cd.match(/filename="?([^";]+)"?/i);
  const filename = match ? match[1] : `rahab-product-images-${fmt}.zip`;
  const blobUrl = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
  return { filename };
}

export async function bulkCreateCatalogLinks({
  businessIds = [],
  fileId = null,
  campaignLabel = '',
} = {}) {
  const { data } = await api.post(
    '/catalog-links/bulk-create',
    {
      business_ids: businessIds,
      file_id: fileId || null,
      campaign_label: campaignLabel || null,
    },
    { timeout: 30000 }
  );
  return data;
}

export async function fetchCatalogRadar({ onlyOpened = true, limit = 80 } = {}) {
  const params = new URLSearchParams();
  params.append('only_opened', String(Boolean(onlyOpened)));
  params.append('limit', String(limit || 80));
  const { data } = await api.get(`/catalog-links/radar?${params.toString()}`, { timeout: 20000 });
  return data;
}

// ==================== TEAM PRIVATE CHAT & FILE TRANSFER ====================

export function getTeamChatAttachmentUrl(pathOrId, { download = false } = {}) {
  if (!pathOrId) return '';
  let path = String(pathOrId);
  if (/^\d+$/.test(path)) {
    path = `/team-chat/attachments/${path}`;
  }
  const base = path.startsWith('http') ? path : `${getApiBase()}${path.startsWith('/') ? '' : '/'}${path}`;
  const [cleanBase, existingQs = ''] = base.split('?');
  const params = new URLSearchParams(existingQs);
  if (download) params.set('download', '1');
  const token = getAuthToken();
  if (token) params.set('token', token);
  const qs = params.toString();
  return qs ? `${cleanBase}?${qs}` : cleanBase;
}

export async function fetchTeamChatBootstrap() {
  const { data } = await api.get('/team-chat/bootstrap', { timeout: 15000 });
  return data;
}

export async function fetchTeamChatMessages(
  roomKey,
  { beforeId = null, limit = 60, search = '', onlyFiles = false } = {}
) {
  const params = new URLSearchParams();
  if (beforeId) params.append('before_id', String(beforeId));
  if (limit) params.append('limit', String(limit));
  if (search && search.trim()) params.append('search', search.trim());
  if (onlyFiles) params.append('only_files', 'true');
  const qs = params.toString();
  const { data } = await api.get(
    `/team-chat/rooms/${encodeURIComponent(roomKey)}/messages${qs ? `?${qs}` : ''}`,
    { timeout: 20000 }
  );
  return data;
}

export async function sendTeamChatMessage(
  roomKey,
  { body = '', replyToId = null, file = null, clientTempId = '', onUploadProgress = null } = {}
) {
  const fd = new FormData();
  fd.append('body', body || '');
  if (replyToId) fd.append('reply_to_id', String(replyToId));
  if (clientTempId) fd.append('client_temp_id', clientTempId);
  if (file) fd.append('file', file);

  const { data } = await api.post(
    `/team-chat/rooms/${encodeURIComponent(roomKey)}/messages`,
    fd,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: file ? 300000 : 25000,
      onUploadProgress: onUploadProgress
        ? (evt) => {
            const total = evt.total || file?.size || 0;
            const loaded = evt.loaded || 0;
            const percent = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0;
            onUploadProgress({ loaded, total, percent });
          }
        : undefined,
    }
  );
  return data;
}

export async function editTeamChatMessage(messageId, body) {
  const { data } = await api.patch(`/team-chat/messages/${messageId}`, { body }, { timeout: 15000 });
  return data;
}

export async function deleteTeamChatMessage(messageId) {
  const { data } = await api.delete(`/team-chat/messages/${messageId}`, { timeout: 15000 });
  return data;
}

export async function markTeamChatRead(roomKey, lastReadMessageId = null) {
  const { data } = await api.post(
    `/team-chat/rooms/${encodeURIComponent(roomKey)}/read`,
    { last_read_message_id: lastReadMessageId },
    { timeout: 10000 }
  );
  return data;
}

export async function fetchTeamChatFiles({ roomKey = '', kind = 'all', search = '', limit = 120 } = {}) {
  const params = new URLSearchParams();
  if (roomKey) params.append('room_key', roomKey);
  if (kind && kind !== 'all') params.append('kind', kind);
  if (search && search.trim()) params.append('search', search.trim());
  if (limit) params.append('limit', String(limit));
  const { data } = await api.get(`/team-chat/files?${params.toString()}`, { timeout: 20000 });
  return data;
}

export async function clearTeamChatRoom(roomKey, { onlyFiles = false } = {}) {
  const qs = onlyFiles ? '?only_files=true' : '';
  const { data } = await api.delete(
    `/team-chat/rooms/${encodeURIComponent(roomKey)}/clear${qs}`,
    { timeout: 30000 }
  );
  return data;
}

export async function ingestMobileCapturedMessages(items = []) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: true, received: 0, matched: 0, saved: 0, duplicates: 0, unmatched: 0 };
  }
  const { data } = await api.post('/mobile-capture/ingest', { items }, { timeout: 30000 });
  return data;
}
