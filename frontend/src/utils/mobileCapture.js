import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  getApiBase,
  getAuthToken,
  ingestMobileCapturedMessages,
} from '../api';

const MessageCapture = registerPlugin('MessageCapture');
const ENABLED_KEY = 'blackbook_mobile_capture_enabled_v1';
const LAST_SMS_SYNC_KEY = 'blackbook_mobile_capture_last_sms_ms_v1';

let bridgeStarted = false;
let syncInFlight = false;

export function isMobileCaptureSupported() {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getMobileCaptureEnabledPref() {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(ENABLED_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setMobileCaptureEnabledPref(enabled) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export async function syncMobileCaptureConfig({ enabled = getMobileCaptureEnabledPref() } = {}) {
  if (!isMobileCaptureSupported()) return { ok: false, skipped: true };
  try {
    const apiBase = getApiBase();
    const authToken = getAuthToken();
    await MessageCapture.configure({
      apiBase: apiBase || '',
      authToken: authToken || '',
      enabled: Boolean(enabled),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'configure_failed' };
  }
}

export async function clearMobileCaptureAuth() {
  if (!isMobileCaptureSupported()) return;
  try {
    await MessageCapture.configure({ authToken: '' });
  } catch {
    // ignore
  }
}

export async function getMobileCaptureStatus() {
  if (!isMobileCaptureSupported()) {
    return {
      supported: false,
      notificationAccessGranted: false,
      smsPermissionGranted: false,
      contactsPermissionGranted: false,
      enabled: false,
      pendingCount: 0,
      lastSyncAt: 0,
      lastSyncCount: 0,
      lastError: '',
    };
  }
  try {
    const st = await MessageCapture.getStatus();
    return { supported: true, ...st };
  } catch {
    return {
      supported: true,
      notificationAccessGranted: false,
      smsPermissionGranted: false,
      contactsPermissionGranted: false,
      enabled: getMobileCaptureEnabledPref(),
      pendingCount: 0,
      lastSyncAt: 0,
      lastSyncCount: 0,
      lastError: 'plugin_unavailable',
    };
  }
}

export async function openNotificationAccessSettings() {
  if (!isMobileCaptureSupported()) return false;
  try {
    await MessageCapture.openNotificationAccessSettings();
    return true;
  } catch {
    return false;
  }
}

export async function requestSmsCapturePermission() {
  if (!isMobileCaptureSupported()) return false;
  try {
    const res = await MessageCapture.requestSmsPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function flushPendingMobileCaptures() {
  if (!isMobileCaptureSupported() || !getAuthToken()) {
    return { ok: false, saved: 0, matched: 0, duplicates: 0, unmatched: 0 };
  }
  try {
    const drained = await MessageCapture.drainPendingEvents();
    const items = Array.isArray(drained?.items) ? drained.items : [];
    if (items.length === 0) {
      return { ok: true, saved: 0, matched: 0, duplicates: 0, unmatched: 0 };
    }
    let totalSaved = 0;
    let totalMatched = 0;
    let totalDuplicates = 0;
    let totalUnmatched = 0;
    let acked = 0;

    for (let i = 0; i < items.length; i += 100) {
      const chunk = items.slice(i, i + 100);
      const res = await ingestMobileCapturedMessages(chunk);
      totalSaved += Number(res?.saved || 0);
      totalMatched += Number(res?.matched || 0);
      totalDuplicates += Number(res?.duplicates || 0);
      totalUnmatched += Number(res?.unmatched || 0);
      acked += chunk.length;
    }

    if (acked > 0) {
      await MessageCapture.ackPendingEvents({ count: acked });
    }
    return {
      ok: true,
      saved: totalSaved,
      matched: totalMatched,
      duplicates: totalDuplicates,
      unmatched: totalUnmatched,
    };
  } catch (err) {
    return { ok: false, saved: 0, matched: 0, duplicates: 0, unmatched: 0, error: err?.message };
  }
}

export async function syncRecentPhoneSms({ days = 14, forceFull = false } = {}) {
  if (!isMobileCaptureSupported() || !getAuthToken()) {
    return { ok: false, skipped: true, saved: 0, matched: 0, duplicates: 0, unmatched: 0 };
  }
  try {
    const status = await getMobileCaptureStatus();
    if (!status.smsPermissionGranted) {
      return { ok: false, skipped: true, reason: 'no_permission', saved: 0, matched: 0, duplicates: 0, unmatched: 0 };
    }
    let sinceMs = 0;
    if (!forceFull) {
      const savedLast = Number(localStorage.getItem(LAST_SMS_SYNC_KEY) || 0);
      if (Number.isFinite(savedLast) && savedLast > 0) {
        // 5-minute overlap safety window
        sinceMs = Math.max(0, savedLast - 5 * 60 * 1000);
      }
    }
    const smsRes = await MessageCapture.readRecentSms({ days, limit: 180, sinceMs });
    const items = Array.isArray(smsRes?.items) ? smsRes.items : [];
    if (items.length === 0) {
      localStorage.setItem(LAST_SMS_SYNC_KEY, String(Date.now()));
      return { ok: true, saved: 0, matched: 0, duplicates: 0, unmatched: 0 };
    }

    let totalSaved = 0;
    let totalMatched = 0;
    let totalDuplicates = 0;
    let totalUnmatched = 0;

    for (let i = 0; i < items.length; i += 100) {
      const chunk = items.slice(i, i + 100);
      const res = await ingestMobileCapturedMessages(chunk);
      totalSaved += Number(res?.saved || 0);
      totalMatched += Number(res?.matched || 0);
      totalDuplicates += Number(res?.duplicates || 0);
      totalUnmatched += Number(res?.unmatched || 0);
    }

    localStorage.setItem(LAST_SMS_SYNC_KEY, String(Date.now()));
    return {
      ok: true,
      saved: totalSaved,
      matched: totalMatched,
      duplicates: totalDuplicates,
      unmatched: totalUnmatched,
    };
  } catch (err) {
    return { ok: false, saved: 0, matched: 0, duplicates: 0, unmatched: 0, error: err?.message };
  }
}

export async function runFullMobileCaptureSync({ forceFullSms = false } = {}) {
  if (!isMobileCaptureSupported() || !getAuthToken()) {
    return { ok: false, saved: 0, matched: 0, duplicates: 0, unmatched: 0 };
  }
  if (syncInFlight) {
    return { ok: true, busy: true, saved: 0, matched: 0, duplicates: 0, unmatched: 0 };
  }
  syncInFlight = true;
  try {
    await syncMobileCaptureConfig();
    const notifRes = await flushPendingMobileCaptures();
    const smsRes = await syncRecentPhoneSms({ days: 14, forceFull: forceFullSms });
    return {
      ok: Boolean(notifRes.ok || smsRes.ok),
      saved: Number(notifRes.saved || 0) + Number(smsRes.saved || 0),
      matched: Number(notifRes.matched || 0) + Number(smsRes.matched || 0),
      duplicates: Number(notifRes.duplicates || 0) + Number(smsRes.duplicates || 0),
      unmatched: Number(notifRes.unmatched || 0) + Number(smsRes.unmatched || 0),
    };
  } finally {
    syncInFlight = false;
  }
}

export function startMobileCaptureBridge() {
  if (!isMobileCaptureSupported()) return;
  syncMobileCaptureConfig();
  if (getMobileCaptureEnabledPref()) {
    setTimeout(() => {
      runFullMobileCaptureSync({ forceFullSms: false }).catch(() => {});
    }, 2500);
  }
  if (bridgeStarted) return;
  bridgeStarted = true;

  try {
    MessageCapture.addListener('messageCaptured', () => {
      if (getMobileCaptureEnabledPref() && getAuthToken()) {
        flushPendingMobileCaptures().catch(() => {});
      }
    });
  } catch {
    // ignore if listener unsupported
  }

  try {
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive && getAuthToken() && getMobileCaptureEnabledPref()) {
        runFullMobileCaptureSync({ forceFullSms: false }).catch(() => {});
      }
    });
  } catch {
    // ignore
  }
}
