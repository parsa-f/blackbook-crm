import { Capacitor, registerPlugin } from '@capacitor/core';

const ChatNotify = registerPlugin('ChatNotify');
const MUTED_KEY = 'blackbook_chat_notif_muted_v1';
const ANDROID_CHANNEL_ID = 'blackbook_team_chat_v2';

let fallbackLocalNotifPlugin = null;
let nativeInitialized = false;
let swListenerAttached = false;
let openRoomCallback = null;

function isNative() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function isAndroidNative() {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

async function getFallbackLocalNotifPlugin() {
  if (!isNative()) return null;
  if (fallbackLocalNotifPlugin) return fallbackLocalNotifPlugin;
  try {
    const mod = await import('@capacitor/local-notifications');
    fallbackLocalNotifPlugin = mod.LocalNotifications || null;
    return fallbackLocalNotifPlugin;
  } catch {
    return null;
  }
}

export function isChatNotifMuted() {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setChatNotifMuted(muted) {
  try {
    localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('blackbook:chat-notif-pref-changed', { detail: { muted: Boolean(muted) } })
    );
  }
}

export async function openNativeChatNotificationSettings() {
  if (!isAndroidNative()) return false;
  try {
    await ChatNotify.openNotificationSettings();
    return true;
  } catch {
    return false;
  }
}

export async function getChatNotificationStatus() {
  if (isAndroidNative()) {
    try {
      const st = await ChatNotify.checkStatus();
      if (st?.granted) return 'granted';
      if (st?.areNotificationsEnabled === false || st?.channelImportance === 0) return 'denied';
      if (st?.postPermissionGranted === false) return 'default';
      return 'default';
    } catch {
      // Fallback to @capacitor/local-notifications if older APK
    }
  }

  if (isNative()) {
    const plugin = await getFallbackLocalNotifPlugin();
    if (!plugin) return 'unsupported';
    try {
      const res = await plugin.checkPermissions();
      const st = res?.display;
      if (st === 'granted') return 'granted';
      if (st === 'denied') return 'denied';
      return 'default';
    } catch {
      return 'default';
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission || 'default';
}

export async function requestChatNotificationPermission() {
  if (isAndroidNative()) {
    try {
      const res = await ChatNotify.requestPermission();
      if (res?.granted) return 'granted';
      return 'denied';
    } catch {
      // fallback below
    }
  }

  if (isNative()) {
    const plugin = await getFallbackLocalNotifPlugin();
    if (!plugin) return 'unsupported';
    try {
      await ensureFallbackAndroidChannel(plugin);
      const res = await plugin.requestPermissions();
      return res?.display === 'granted' ? 'granted' : res?.display || 'denied';
    } catch {
      return 'denied';
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    return res || 'default';
  } catch {
    return 'denied';
  }
}

async function ensureFallbackAndroidChannel(plugin) {
  if (!plugin || typeof plugin.createChannel !== 'function') return;
  try {
    await plugin.createChannel({
      id: ANDROID_CHANNEL_ID,
      name: 'چت تیمی بلک‌بوک',
      description: 'اعلان پیام‌های جدید چت داخلی تیم',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // ignore
  }
}

export async function initChatNotifications(onOpenRoom) {
  openRoomCallback = typeof onOpenRoom === 'function' ? onOpenRoom : null;

  if (typeof window !== 'undefined' && !swListenerAttached) {
    swListenerAttached = true;
    window.addEventListener('blackbook:open-chat-room', (ev) => {
      const roomKey = ev?.detail?.roomKey;
      if (roomKey && openRoomCallback) openRoomCallback(roomKey);
    });
    if ('serviceWorker' in navigator && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        const data = ev?.data;
        if (data?.type === 'OPEN_CHAT_ROOM' && data.roomKey && openRoomCallback) {
          openRoomCallback(data.roomKey);
        }
      });
    }
  }

  if (isAndroidNative() && !nativeInitialized) {
    nativeInitialized = true;
    try {
      await ChatNotify.addListener('chatNotificationTapped', (data) => {
        const roomKey = data?.roomKey;
        if (roomKey && openRoomCallback) {
          openRoomCallback(roomKey);
        }
      });
      const pending = await ChatNotify.getPendingRoom();
      if (pending?.roomKey && openRoomCallback) {
        openRoomCallback(pending.roomKey);
      }
      return;
    } catch {
      // Fallback to @capacitor/local-notifications listener on older APKs
      nativeInitialized = false;
    }
  }

  if (isNative() && !nativeInitialized) {
    const plugin = await getFallbackLocalNotifPlugin();
    if (plugin) {
      nativeInitialized = true;
      await ensureFallbackAndroidChannel(plugin);
      try {
        await plugin.addListener('localNotificationActionPerformed', (action) => {
          const roomKey = action?.notification?.extra?.roomKey;
          if (roomKey && openRoomCallback) {
            openRoomCallback(roomKey);
          }
        });
      } catch {
        // ignore listener failure
      }
    }
  }
}

export async function showChatNotification({ id, roomKey, senderName, body, force = false }) {
  if (!force && isChatNotifMuted()) return { ok: false, reason: 'muted' };
  const title = senderName ? `پیام جدید از ${senderName}` : 'پیام جدید در چت تیمی';
  const text = String(body || 'پیام جدید').slice(0, 140);
  const numericId = Math.abs(Number(id) || Math.floor(Date.now() % 2000000000)) || 1001;

  if (isAndroidNative()) {
    try {
      const res = await ChatNotify.showNotification({
        id: numericId,
        title,
        body: text,
        roomKey: roomKey || 'general',
      });
      if (res && typeof res.ok === 'boolean') {
        return res;
      }
      return { ok: true };
    } catch (err) {
      // Fallback to @capacitor/local-notifications only if ChatNotify plugin is missing
      const msg = String(err?.message || '');
      if (!/not implemented|unimplemented/i.test(msg)) {
        return { ok: false, reason: 'exception', error: msg };
      }
    }
  }

  if (isNative()) {
    const plugin = await getFallbackLocalNotifPlugin();
    if (!plugin) return { ok: false, reason: 'plugin_missing' };
    try {
      const perm = await plugin.checkPermissions();
      if (perm?.display !== 'granted') return { ok: false, reason: 'permission_denied' };
      await ensureFallbackAndroidChannel(plugin);
      await plugin.schedule({
        notifications: [
          {
            id: numericId,
            title,
            body: text,
            channelId: ANDROID_CHANNEL_ID,
            extra: { roomKey: roomKey || 'general' },
          },
        ],
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: 'exception', error: String(err?.message || '') };
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, reason: 'unsupported' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'permission_denied' };
  }

  const opts = {
    body: text,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: `blackbook-chat-${roomKey || 'general'}`,
    renotify: true,
    dir: 'rtl',
    lang: 'fa',
    data: { roomKey: roomKey || 'general', url: '/' },
  };

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, opts);
        return { ok: true };
      }
    }
  } catch {
    // fallback to window Notification
  }

  try {
    const n = new Notification(title, opts);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      window.dispatchEvent(
        new CustomEvent('blackbook:open-chat-room', {
          detail: { roomKey: roomKey || 'general' },
        })
      );
      n.close();
    };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: 'exception', error: String(err?.message || '') };
  }
}

export async function sendTestChatNotification() {
  let status = await getChatNotificationStatus();
  if (status === 'unsupported') {
    return { ok: false, status: 'unsupported', reason: 'unsupported' };
  }
  if (status !== 'granted') {
    status = await requestChatNotificationPermission();
  }
  if (status !== 'granted') {
    return { ok: false, status, reason: 'permission_denied' };
  }
  const res = await showChatNotification({
    id: Math.floor(Date.now() % 2000000000),
    roomKey: 'general',
    senderName: 'تست اعلان چت',
    body: 'نوتیفیکیشن چت تیمی بلک‌بوک روی این دستگاه با موفقیت فعال است.',
    force: true,
  });
  return {
    ok: Boolean(res?.ok),
    status: res?.ok ? 'granted' : status,
    reason: res?.reason || '',
    error: res?.error || '',
  };
}
