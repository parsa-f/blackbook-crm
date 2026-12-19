// Local Telegram-style Passcode (PIN) Lock utilities — per user, works on Web & Capacitor WebView

const PIN_HASH_PREFIX = 'blackbook_pin_hash_v1_';
const PIN_TIMEOUT_PREFIX = 'blackbook_pin_timeout_v1_';
const DEFAULT_TIMEOUT_SEC = 300; // 5 minutes

export const PIN_TIMEOUT_OPTIONS = [
  { value: 0, label: 'بلافاصله هنگام خروج از صفحه' },
  { value: 60, label: 'بعد از ۱ دقیقه' },
  { value: 300, label: 'بعد از ۵ دقیقه' },
  { value: 900, label: 'بعد از ۱۵ دقیقه' },
  { value: 3600, label: 'بعد از ۱ ساعت' },
];

// Compact synchronous SHA-256 (works reliably in both HTTPS and non-HTTPS WebViews)
function sha256Sync(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words = [];
  const asciiBitLength = ascii.length * 8;
  const hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};

  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  let str = ascii + '\x80';
  while ((str.length % 64) - 56) str += '\x00';
  for (let i = 0; i < str.length; i++) {
    const j = str.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash[7] = hash[6];
      hash[6] = hash[5];
      hash[5] = hash[4];
      hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2];
      hash[2] = hash[1];
      hash[1] = hash[0];
      hash[0] = (temp1 + temp2) | 0;
    }
    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

function hashPin(userId, pin) {
  return sha256Sync(`bb_local_pin_v1::${String(userId || 'anon')}::${String(pin || '')}`);
}

export function hasLocalPin(userId) {
  if (typeof window === 'undefined' || !userId) return false;
  try {
    return Boolean(localStorage.getItem(`${PIN_HASH_PREFIX}${userId}`));
  } catch {
    return false;
  }
}

export function saveLocalPin(userId, pin) {
  if (typeof window === 'undefined' || !userId) return false;
  const clean = String(pin || '').replace(/\D/g, '');
  if (clean.length !== 4) return false;
  try {
    localStorage.setItem(`${PIN_HASH_PREFIX}${userId}`, hashPin(userId, clean));
    return true;
  } catch {
    return false;
  }
}

export function verifyLocalPin(userId, pin) {
  if (typeof window === 'undefined' || !userId) return false;
  const clean = String(pin || '').replace(/\D/g, '');
  if (clean.length !== 4) return false;
  try {
    const saved = localStorage.getItem(`${PIN_HASH_PREFIX}${userId}`);
    if (!saved) return false;
    return saved === hashPin(userId, clean);
  } catch {
    return false;
  }
}

export function clearLocalPin(userId) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    localStorage.removeItem(`${PIN_HASH_PREFIX}${userId}`);
  } catch {
    // ignore
  }
}

export function getPinTimeoutSec(userId) {
  if (typeof window === 'undefined' || !userId) return DEFAULT_TIMEOUT_SEC;
  try {
    const raw = localStorage.getItem(`${PIN_TIMEOUT_PREFIX}${userId}`);
    if (raw === null) return DEFAULT_TIMEOUT_SEC;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_TIMEOUT_SEC;
  } catch {
    return DEFAULT_TIMEOUT_SEC;
  }
}

export function setPinTimeoutSec(userId, seconds) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    localStorage.setItem(`${PIN_TIMEOUT_PREFIX}${userId}`, String(Math.max(0, Number(seconds) || 0)));
  } catch {
    // ignore
  }
}
