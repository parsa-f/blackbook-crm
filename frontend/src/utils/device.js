export function isAndroid() {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function isIOS() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  // iPadOS Safari reports MacIntel with touch points
  return /macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
}

export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  if (isAndroid() || isIOS()) return true;
  if (/mobile|tablet|blackberry|opera mini|iemobile/i.test(navigator.userAgent || '')) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 768;
  }
  return false;
}

export function formatCallElapsed(startedAtMs) {
  if (!startedAtMs) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return `${mm}:${ss}`.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}
