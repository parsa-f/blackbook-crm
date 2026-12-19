import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Clipboard } from '@capacitor/clipboard';
import { Contacts, PhoneType } from '@capacitor-community/contacts';
import { copyToClipboardSync, toInternationalIranMobile } from './format';
import { formatVCardDisplayName, DEFAULT_VCARD_FORMAT } from './vcard';

const Messenger = registerPlugin('Messenger');
const AppUpdater = registerPlugin('AppUpdater');

export const MESSENGER_PACKAGES = {
  rubika: ['app.rbmain.a', 'ir.resaneh1.iptv'],
  eitaa: ['ir.eitaa.messenger'],
  bale: ['ir.nasim'],
  whatsapp: ['com.whatsapp', 'com.whatsapp.w4b'],
  telegram: ['org.telegram.messenger', 'org.telegram.messenger.web', 'org.thunderdog.challegram'],
};

const USERNAME_BASE_URLS = {
  eitaa: 'https://eitaa.com/',
  bale: 'https://ble.ir/',
  rubika: 'https://rubika.ir/',
};

export function isNativePlatform() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function copyTextNativeOrWeb(text) {
  const str = String(text || '');
  if (!str) return false;
  if (isNativePlatform()) {
    try {
      await Clipboard.write({ string: str });
      return true;
    } catch {
      return copyToClipboardSync(str);
    }
  }
  return copyToClipboardSync(str);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function writeCatalogFileToCache(fileItem, getFileUrl) {
  const url = getFileUrl(fileItem.share_token);
  if (!url) {
    throw new Error('لینک فایل کاتالوگ نامعتبر است.');
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('خطا در دریافت فایل کاتالوگ از سرور');
  }
  const buffer = await res.arrayBuffer();
  const base64Data = arrayBufferToBase64(buffer);
  const safeName = `${Date.now()}_${String(fileItem.filename || 'catalog.pdf').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const written = await Filesystem.writeFile({
    path: safeName,
    data: base64Data,
    directory: Directory.Cache,
  });
  return {
    uri: written?.uri || '',
    mimeType: fileItem.mime_type || res.headers.get('content-type') || '*/*',
  };
}

export async function launchNativeMessenger({
  key,
  intlPhone = '',
  username = '',
  message = '',
  rawPhone = '',
  files = [],
  getFileUrl = null,
  mode = 'send', // 'send' | 'username'
}) {
  const copyPayload = (message || rawPhone || '').trim();
  let copied = false;
  if (copyPayload) {
    try {
      copied = await copyTextNativeOrWeb(copyPayload);
    } catch {
      copied = false;
    }
  }

  const encodedMsg = encodeURIComponent(message || '');

  if (key === 'whatsapp') {
    if (!intlPhone) {
      throw new Error('شماره موبایل معتبر برای واتساپ ثبت نشده است.');
    }
    const url = `https://api.whatsapp.com/send?phone=${intlPhone}&text=${encodedMsg}`;
    const fallbackUrl = `https://wa.me/${intlPhone}?text=${encodedMsg}`;
    const res = await Messenger.openDirectUrl({ url, fallbackUrl });
    return { ...res, copied };
  }

  if (key === 'telegram') {
    if (!intlPhone) {
      throw new Error('شماره موبایل معتبر برای تلگرام ثبت نشده است.');
    }
    const url = `https://t.me/+${intlPhone}?text=${encodedMsg}`;
    const res = await Messenger.openDirectUrl({ url });
    return { ...res, copied };
  }

  const cleanUser = String(username || '').trim().replace(/^@/, '');
  if (mode === 'username' && cleanUser && USERNAME_BASE_URLS[key]) {
    const url = `${USERNAME_BASE_URLS[key]}${encodeURIComponent(cleanUser)}`;
    const res = await Messenger.openDirectUrl({ url });
    return { ...res, copied };
  }

  // Rubika / Eitaa / Bale: targeted ACTION_SEND carrying text + optional first catalog file
  let fileUri;
  let mimeType;
  if (files && files.length > 0 && typeof getFileUrl === 'function') {
    const cached = await writeCatalogFileToCache(files[0], getFileUrl);
    if (cached.uri) {
      fileUri = cached.uri;
      mimeType = cached.mimeType;
    }
  }

  const res = await Messenger.sendToApp({
    packages: MESSENGER_PACKAGES[key] || [],
    text: message || '',
    fileUri,
    mimeType,
  });
  return { ...res, copied };
}

export async function shareNativeMessageAndFiles({
  title = 'ارسال از دفترچه سیاه',
  text = '',
  files = [],
  getFileUrl,
}) {
  const fileUris = [];
  if (files.length > 0 && typeof getFileUrl === 'function') {
    for (const f of files) {
      const cached = await writeCatalogFileToCache(f, getFileUrl);
      if (cached.uri) {
        fileUris.push(cached.uri);
      }
    }
  }

  await Share.share({
    title,
    text: text || undefined,
    files: fileUris.length > 0 ? fileUris : undefined,
    dialogTitle: 'اشتراک‌گذاری مستقیم در پیام‌رسان‌ها',
  });
}

function isIranMobileNumber(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  return /^0?9\d{9}$/.test(digits) || /^989\d{9}$/.test(digits);
}

export async function saveContactToNativePhonebook({
  business,
  singleContact = null,
  formatTemplate = DEFAULT_VCARD_FORMAT,
  contactSuffix = '',
}) {
  if (!business) throw new Error('اطلاعات مشتری موجود نیست.');

  const perm = await Contacts.requestPermissions();
  if (perm?.contacts !== 'granted') {
    throw new Error('دسترسی ذخیره مخاطبین توسط گوشی تایید نشد.');
  }

  const firstTag = business.tags?.[0]?.name || '';
  const contactObj = singleContact || business.contacts?.[0] || null;
  const bizPhone = (business.phone_normalized || '').trim();
  const cPhone = (contactObj?.mobile_normalized || '').trim();

  let displayName = formatVCardDisplayName(formatTemplate, {
    businessName: business.name || '',
    contactName: contactObj?.full_name || '',
    role: contactObj?.role || '',
    city: business.city || '',
    tag: firstTag,
    fallbackPhone: cPhone || bizPhone,
  });

  const cleanSuffix = (contactSuffix || '').trim();
  if (cleanSuffix) {
    const escSuf = cleanSuffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hasWordSuffix = new RegExp(`(?:^|[\\s._\\-–—])${escSuf}$`, 'i').test(displayName);
    const hasAttachedAsciiSuffix =
      /^[a-z]$/i.test(cleanSuffix) &&
      /[a-z]{3,}$/i.test(displayName) &&
      displayName.toLowerCase().endsWith(cleanSuffix.toLowerCase()) &&
      String(business.contact_suffix || '').trim().toLowerCase() === cleanSuffix.toLowerCase();
    if (!hasWordSuffix && !hasAttachedAsciiSuffix) {
      displayName = `${displayName} ${cleanSuffix}`;
    }
  }

  const phones = [];
  const seen = new Set();
  const pushPhone = (num, label) => {
    if (!num || seen.has(num)) return;
    seen.add(num);
    phones.push({
      type: label || (isIranMobileNumber(num) ? PhoneType.Mobile : PhoneType.Work),
      number: num,
    });
  };

  if (singleContact) {
    pushPhone(cPhone, PhoneType.Mobile);
    pushPhone(bizPhone);
  } else {
    pushPhone(cPhone, PhoneType.Mobile);
    pushPhone(bizPhone);
    for (const c of business.contacts || []) {
      pushPhone((c.mobile_normalized || '').trim(), PhoneType.Mobile);
    }
  }

  if (phones.length === 0) {
    throw new Error('هیچ شماره تماسی برای ذخیره وجود ندارد.');
  }

  const noteParts = [
    business.source ? `منبع: ${business.source}` : '',
    business.city || business.district ? [business.city, business.district].filter(Boolean).join('، ') : '',
    business.address || '',
  ].filter(Boolean);

  const bizNorm = (business.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const dispNorm = displayName.trim().toLowerCase().replace(/\s+/g, ' ');
  const includeOrg = Boolean(business.name && bizNorm && !dispNorm.startsWith(bizNorm));

  await Contacts.createContact({
    contact: {
      name: {
        given: displayName,
      },
      organization: includeOrg
        ? {
            company: business.name,
            jobTitle: contactObj?.role || undefined,
          }
        : contactObj?.role
        ? {
            jobTitle: contactObj.role,
          }
        : undefined,
      phones,
      note: noteParts.join(' | ') || undefined,
    },
  });

  return { ok: true, displayName };
}

const AUTO_SAVE_CONTACT_PREF_KEY = 'blackbook_native_auto_save_contact_v1';
const CACHED_USER_KEY = 'blackbook_cached_user_v1';

export function getAutoSaveContactPref() {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(AUTO_SAVE_CONTACT_PREF_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setAutoSaveContactPref(enabled) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUTO_SAVE_CONTACT_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function getCachedUserVCardSettings() {
  if (typeof window === 'undefined') return { formatTemplate: DEFAULT_VCARD_FORMAT, contactSuffix: '' };
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return { formatTemplate: DEFAULT_VCARD_FORMAT, contactSuffix: '' };
    const parsed = JSON.parse(raw);
    return {
      formatTemplate: parsed?.vcard_format || DEFAULT_VCARD_FORMAT,
      contactSuffix: parsed?.contact_suffix || '',
    };
  } catch {
    return { formatTemplate: DEFAULT_VCARD_FORMAT, contactSuffix: '' };
  }
}

export async function ensureContactSavedInNativePhonebook({
  business = null,
  singleContact = null,
  rawPhone = '',
  formatTemplate = '',
  contactSuffix = '',
} = {}) {
  // Strictly Android/iOS native app only — never touches Chrome/Web
  if (!isNativePlatform()) {
    return { ok: false, skipped: true, reason: 'web' };
  }

  const bizObj =
    business ||
    (rawPhone ? { name: '', phone_normalized: String(rawPhone).trim() } : null);
  if (!bizObj) {
    return { ok: false, skipped: true, reason: 'no_target' };
  }

  const effectiveBiz =
    !bizObj.phone_normalized && rawPhone
      ? { ...bizObj, phone_normalized: String(rawPhone).trim() }
      : bizObj;

  const lookupSet = new Set();
  const addLookupPhone = (p) => {
    const clean = String(p || '').trim();
    if (!clean) return;
    lookupSet.add(clean);
    const intl = toInternationalIranMobile(clean);
    if (intl) {
      lookupSet.add(`+${intl}`);
      lookupSet.add(`0${intl.slice(2)}`);
    }
  };

  addLookupPhone(singleContact?.mobile_normalized);
  addLookupPhone(effectiveBiz.phone_normalized);
  addLookupPhone(rawPhone);
  for (const c of effectiveBiz.contacts || []) {
    addLookupPhone(c?.mobile_normalized);
  }

  const lookupPhones = Array.from(lookupSet);
  if (lookupPhones.length === 0) {
    return { ok: false, skipped: true, reason: 'no_phone' };
  }

  try {
    let perm = await Contacts.checkPermissions().catch(() => null);
    if (perm?.contacts !== 'granted') {
      perm = await Contacts.requestPermissions().catch(() => null);
    }
    if (perm?.contacts !== 'granted') {
      return { ok: false, skipped: true, reason: 'permission_denied' };
    }

    // Fast indexed native Android PhoneLookup check to prevent duplicates
    try {
      const checkRes = await Messenger.contactExistsByPhone({ phones: lookupPhones });
      if (checkRes?.exists) {
        return {
          ok: true,
          alreadyExists: true,
          displayName: checkRes.matchedName || '',
        };
      }
    } catch {
      // If running on an older APK build without contactExistsByPhone, skip auto-create
      // rather than risking duplicate phonebook entries.
      return { ok: false, skipped: true, reason: 'lookup_unavailable' };
    }

    const cachedPrefs = getCachedUserVCardSettings();
    const res = await saveContactToNativePhonebook({
      business: effectiveBiz,
      singleContact,
      formatTemplate: formatTemplate || cachedPrefs.formatTemplate,
      contactSuffix: contactSuffix !== '' && contactSuffix !== undefined ? contactSuffix : cachedPrefs.contactSuffix,
    });
    return { ok: true, saved: true, displayName: res?.displayName || '' };
  } catch (err) {
    return { ok: false, error: err?.message || 'save_failed' };
  }
}

export function registerNativeBackButton(handler) {
  if (!isNativePlatform()) return () => {};
  const listenerPromise = CapApp.addListener('backButton', handler);
  return () => {
    listenerPromise.then((handle) => handle?.remove?.()).catch(() => {});
  };
}

export async function minimizeNativeApp() {
  if (!isNativePlatform()) return;
  try {
    await CapApp.minimizeApp();
  } catch {
    // ignore if unsupported
  }
}

export async function openPhoneDialerNativeOrWeb(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return;
  const telUrl = raw.startsWith('tel:') ? raw : `tel:${raw}`;
  if (isNativePlatform()) {
    try {
      await Messenger.openDirectUrl({ url: telUrl });
      return;
    } catch {
      // fall back to window.location
    }
  }
  if (typeof window !== 'undefined') {
    window.location.href = telUrl;
  }
}

export async function openWhatsAppChatDirect(rawPhone, { business = null, currentUser = null } = {}) {
  const intl = toInternationalIranMobile(rawPhone);
  if (!intl) return false;
  const waUrl = `https://wa.me/${intl}`;
  if (isNativePlatform()) {
    if (business && getAutoSaveContactPref()) {
      await ensureContactSavedInNativePhonebook({
        business,
        rawPhone,
        formatTemplate: currentUser?.vcard_format,
        contactSuffix: currentUser?.contact_suffix,
      }).catch(() => {});
    }
    try {
      await Messenger.openDirectUrl({
        url: `https://api.whatsapp.com/send?phone=${intl}`,
        fallbackUrl: waUrl,
      });
      return true;
    } catch {
      // fallback below
    }
  }
  if (typeof window !== 'undefined') {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }
  return true;
}

export async function getNativeAppInfo() {
  if (!isNativePlatform()) return null;
  try {
    const info = await AppUpdater.getAppInfo();
    return {
      packageName: info?.packageName || 'com.example.blackbook',
      versionName: String(info?.versionName || '').trim() || null,
      versionCode: Number.isFinite(Number(info?.versionCode)) ? Number(info.versionCode) : null,
    };
  } catch {
    return null;
  }
}

export async function canInstallNativeApk() {
  if (!isNativePlatform()) return false;
  try {
    const res = await AppUpdater.canInstallPackages();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function openNativeInstallPermissionSettings() {
  if (!isNativePlatform()) return false;
  await AppUpdater.openInstallPermissionSettings();
  return true;
}

export async function downloadAndInstallNativeApk({ url, filename = 'BlackBook-CRM-update.apk', onProgress } = {}) {
  if (!isNativePlatform()) {
    throw new Error('نصب مستقیم فقط در اپلیکیشن اندروید پشتیبانی می‌شود.');
  }
  let listenerHandle = null;
  try {
    if (typeof onProgress === 'function') {
      listenerHandle = await AppUpdater.addListener('updateProgress', (evt) => {
        onProgress({
          status: evt?.status || 'downloading',
          percent: typeof evt?.percent === 'number' ? evt.percent : 0,
          downloadedBytes: Number(evt?.downloadedBytes || 0),
          totalBytes: Number(evt?.totalBytes || 0),
        });
      });
    }
    return await AppUpdater.downloadAndInstall({ url, filename });
  } finally {
    if (listenerHandle?.remove) {
      listenerHandle.remove().catch(() => {});
    }
  }
}

export async function installDownloadedNativeApk() {
  if (!isNativePlatform()) {
    throw new Error('نصب مستقیم فقط در اپلیکیشن اندروید پشتیبانی می‌شود.');
  }
  return await AppUpdater.installDownloadedApk();
}

export async function cancelNativeApkDownload() {
  if (!isNativePlatform()) return;
  try {
    await AppUpdater.cancelDownload();
  } catch {
    // ignore
  }
}

export async function openExternalUrlNativeOrWeb(url) {
  const clean = String(url || '').trim();
  if (!clean) return;
  if (isNativePlatform()) {
    try {
      await Messenger.openDirectUrl({ url: clean });
      return;
    } catch {
      // fallback below
    }
  }
  if (typeof window !== 'undefined') {
    window.open(clean, '_blank', 'noopener,noreferrer');
  }
}

export function buildSmsHref(rawPhone = '', message = '') {
  const digits = String(rawPhone || '').replace(/[^\d+]/g, '').trim();
  if (!digits) return '';
  const cleanBody = String(message || '').trim();
  if (!cleanBody) return `sms:${digits}`;
  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/i.test(navigator.userAgent || '') ||
      (/Macintosh/i.test(navigator.userAgent || '') && (navigator.maxTouchPoints || 0) > 1));
  const sep = isIOS ? '&' : '?';
  return `sms:${digits}${sep}body=${encodeURIComponent(cleanBody)}`;
}

export async function launchNativeSms({ rawPhone = '', message = '' } = {}) {
  const digits = String(rawPhone || '').replace(/[^\d+]/g, '').trim();
  if (!digits) {
    throw new Error('شماره موبایل معتبر برای پیامک ثبت نشده است.');
  }
  const cleanBody = String(message || '').trim();
  const smsUrl = buildSmsHref(digits, cleanBody);

  // IMPORTANT: On mobile browsers, never await async clipboard before launching sms:
  // otherwise Chrome drops user-gesture activation and blocks the SMS app handoff.
  if (isNativePlatform()) {
    try {
      await Messenger.openSms({ phone: digits, message: cleanBody });
    } catch {
      await Messenger.openDirectUrl({
        url: smsUrl,
        fallbackUrl: `sms:${digits}`,
      });
    }
    const copied = cleanBody ? await copyTextNativeOrWeb(cleanBody).catch(() => false) : false;
    return { opened: true, copied };
  }

  const copied = cleanBody ? copyToClipboardSync(cleanBody) : false;
  if (typeof document !== 'undefined') {
    const a = document.createElement('a');
    a.href = smsUrl;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } else if (typeof window !== 'undefined') {
    window.location.href = smsUrl;
  }
  return { opened: true, copied };
}
