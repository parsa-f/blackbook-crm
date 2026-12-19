let _persianDateFmt = null;
function getPersianDateFmt() {
  if (!_persianDateFmt) {
    _persianDateFmt = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return _persianDateFmt;
}

export function formatPersianDate(isoString) {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    return getPersianDateFmt().format(date);
  } catch {
    return isoString;
  }
}

export const TAG_CATEGORIES = {
  product: { label: 'محصول', defaultColor: '#3b82f6' },
  role: { label: 'نقش در بازار', defaultColor: '#10b981' },
  vibe: { label: 'رفتاری / مالی', defaultColor: '#f59e0b' },
};

export const INTERACTION_STATUSES = {
  answered: { label: 'جواب داد', color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  callback: { label: 'تماس مجدد', color: 'bg-sky-500/15 text-sky-400 border-sky-500/30' },
  followup: { label: 'نیاز به پیگیری', color: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  no_answer: { label: 'جواب نداد', color: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/50' },
  not_interested: { label: 'فعلاً نیاز ندارد', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
  irrelevant: { label: 'نامرتبط', color: 'bg-zinc-800/80 text-zinc-400 border-zinc-700' },
};

export const TAG_COLORS = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ef4444', // red
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#64748b', // slate
];

export function isHttpUrl(val) {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim());
}

export function formatSourceLabel(source) {
  if (!source) return '';
  const trimmed = String(source).trim();
  if (isHttpUrl(trimmed)) {
    try {
      const host = new URL(trimmed).hostname.replace(/^www\./i, '');
      return host;
    } catch {
      return trimmed.slice(0, 20);
    }
  }
  return trimmed;
}

export function formatReadableUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^www\./i, '');
    const decodedPath = decodeURI(u.pathname);
    if (!decodedPath || decodedPath === '/') return host;
    const clean = `${host}${decodedPath}`;
    return clean.length > 42 ? clean.slice(0, 42) + '…' : clean;
  } catch {
    return url.replace(/^https?:\/\//i, '');
  }
}

const COMMON_PREFIXES = [
  'نمایشگاه و فروشگاه ',
  'دفتر بازرگانی ',
  'فروشگاه ماشین‌آلات کشاورزی ',
  'فروشگاه ادوات کشاورزی ',
  'فروشگاه ابزارآلات ',
  'فروشگاه ابزار صنعتی ',
  'فروشگاه تخصصی ',
  'کلینیک دیزل ژنراتور و موتور برق ',
  'بازرگانی موتورآلات کشاورزی ',
  'فروشگاه ',
  'بازرگانی ',
  'شرکت ',
  'تاسیسات ',
  'موتورآلات ',
  'موتور برق ',
  'ابزار ',
];

export function getAvatarInitial(name) {
  if (!name || !name.trim()) return '؟';
  let cleaned = name.trim();
  for (const prefix of COMMON_PREFIXES) {
    if (cleaned.startsWith(prefix) && cleaned.length > prefix.length) {
      cleaned = cleaned.slice(prefix.length).trim();
      break;
    }
  }
  return cleaned.slice(0, 1) || '؟';
}

const AVATAR_PALETTES = [
  'from-blue-600/30 to-indigo-600/20 border-blue-500/30 text-blue-300',
  'from-emerald-600/30 to-teal-600/20 border-emerald-500/30 text-emerald-300',
  'from-amber-600/30 to-orange-600/20 border-amber-500/30 text-amber-300',
  'from-violet-600/30 to-purple-600/20 border-violet-500/30 text-violet-300',
  'from-cyan-600/30 to-sky-600/20 border-cyan-500/30 text-cyan-300',
  'from-rose-600/30 to-pink-600/20 border-rose-500/30 text-rose-300',
];

export function getAvatarClasses(id = 0) {
  return AVATAR_PALETTES[Math.abs(Number(id) || 0) % AVATAR_PALETTES.length];
}

// --- Iranian Mobile Normalization ---
const FA_AR_DIGITS = '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
const EN_DIGITS = '01234567890123456789';

export function toEnglishDigits(str = '') {
  return String(str).replace(/[۰-۹٠-٩]/g, (ch) => {
    const idx = FA_AR_DIGITS.indexOf(ch);
    return idx >= 0 ? EN_DIGITS[idx] : ch;
  });
}

export function toInternationalIranMobile(raw) {
  if (!raw) return null;
  const digits = toEnglishDigits(raw).replace(/\D/g, '');
  if (!digits) return null;
  if (/^09\d{9}$/.test(digits)) return `98${digits.slice(1)}`;
  if (/^989\d{9}$/.test(digits)) return digits;
  if (/^00989\d{9}$/.test(digits)) return digits.slice(2);
  if (/^9\d{9}$/.test(digits)) return `98${digits}`;
  return null;
}

// --- Tehran Business Days (skips Thursday=4 & Friday=5) ---
const TEHRAN_OFFSET_MS = 210 * 60 * 1000;

export function addBusinessDays(baseDate = new Date(), days = 1) {
  const teh = new Date(new Date(baseDate).getTime() + TEHRAN_OFFSET_MS);
  let remaining = Math.max(0, Number(days) || 0);

  if (remaining === 0) {
    while (teh.getUTCDay() === 4 || teh.getUTCDay() === 5) {
      teh.setUTCDate(teh.getUTCDate() + 1);
    }
  } else {
    while (remaining > 0) {
      teh.setUTCDate(teh.getUTCDate() + 1);
      const day = teh.getUTCDay();
      if (day !== 4 && day !== 5) {
        remaining -= 1;
      }
    }
  }

  teh.setUTCHours(10, 0, 0, 0);
  return new Date(teh.getTime() - TEHRAN_OFFSET_MS);
}

export function toDatetimeLocalValue(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

let _persianWeekdayDateFmt = null;
function getPersianWeekdayDateFmt() {
  if (!_persianWeekdayDateFmt) {
    _persianWeekdayDateFmt = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }
  return _persianWeekdayDateFmt;
}

let _persianTimeFmt = null;
function getPersianTimeFmt() {
  if (!_persianTimeFmt) {
    _persianTimeFmt = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return _persianTimeFmt;
}

export function formatPersianWeekdayDate(dateOrIso) {
  if (!dateOrIso) return '';
  try {
    return getPersianWeekdayDateFmt().format(new Date(dateOrIso));
  } catch {
    return '';
  }
}

export function formatPersianTimeTehran(dateOrIso) {
  if (!dateOrIso) return '';
  try {
    return getPersianTimeFmt().format(new Date(dateOrIso));
  } catch {
    return '';
  }
}

export function getOverdueDaysTehran(dateOrIso) {
  if (!dateOrIso) return 0;
  const nowTeh = new Date(Date.now() + TEHRAN_OFFSET_MS);
  const targetTeh = new Date(new Date(dateOrIso).getTime() + TEHRAN_OFFSET_MS);
  const nowDayMs = Date.UTC(nowTeh.getUTCFullYear(), nowTeh.getUTCMonth(), nowTeh.getUTCDate());
  const targetDayMs = Date.UTC(targetTeh.getUTCFullYear(), targetTeh.getUTCMonth(), targetTeh.getUTCDate());
  return Math.round((nowDayMs - targetDayMs) / 86400000);
}

export function formatPersianOverdueBadge(dateOrIso) {
  const days = getOverdueDaysTehran(dateOrIso);
  if (days <= 0) return '';
  if (days === 1) return 'دیروز (۱ روز عقب‌افتاده)';
  return `${days.toLocaleString('fa-IR')} روز عقب‌افتاده`;
}

export function copyToClipboardSync(text) {
  const str = String(text || '');
  if (!str) return false;

  let copied = false;
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, str.length);
    copied = document.execCommand('copy');
    document.body.removeChild(ta);
  } catch {
    copied = false;
  }

  if (typeof window !== 'undefined' && window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      navigator.clipboard.writeText(str).catch(() => {});
      copied = true;
    } catch {
      // ignore
    }
  }
  return copied;
}

export async function copyToClipboard(text) {
  const str = String(text || '');
  if (!str) return false;

  if (typeof window !== 'undefined' && window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      // fallback below
    }
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, str.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function formatFileSize(bytes = 0) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num.toLocaleString('fa-IR')} بایت`;
  if (num < 1024 * 1024) return `${Math.round(num / 1024).toLocaleString('fa-IR')} کیلوبایت`;
  return `${(num / (1024 * 1024)).toFixed(1)} مگابایت`;
}

export const FOLDER_COLOR_STYLES = {
  emerald: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'تیک',
  },
  slate: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-300',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'توقف',
  },
  cyan: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'موج',
  },
  orange: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'شعله',
  },
  blue: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'قطره',
  },
  amber: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'رعد',
  },
  purple: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'لایه',
  },
  rose: {
    pill: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
    active: 'border-zinc-500 bg-zinc-800 text-zinc-100 ring-1 ring-zinc-500/40',
    dot: 'bg-zinc-400',
    label: 'نشان',
  },
};

export const WA_CLASSIFICATION_META = {
  active_weekly: {
    label: 'بالفعل (هفتگی)',
    shortLabel: 'بالفعل هفتگی',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
  },
  active_periodic: {
    label: 'بالفعل (۲-۳ ماهه)',
    shortLabel: 'بالفعل دوره‌ای',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
  },
  inactive_buyer: {
    label: 'غیرفعال (+۳ ماه)',
    shortLabel: 'خریدار غیرفعال',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-300',
  },
  potential_buyer: {
    label: 'خریدار بالقوه',
    shortLabel: 'خریدار بالقوه',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
  },
  unresponsive: {
    label: 'خریدار پرت',
    shortLabel: 'بی‌پاسخ / پرت',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-400',
  },
  other: {
    label: 'تعامل کم / سایر',
    shortLabel: 'سایر',
    badge: 'border-zinc-800 bg-zinc-900/70 text-zinc-400',
  },
};

export const CUSTOMER_GRADE_META = {
  strong: {
    label: 'مشتری قوی',
    shortLabel: 'قوی',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
  },
  medium: {
    label: 'مشتری متوسط',
    shortLabel: 'متوسط',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-300',
  },
  weak: {
    label: 'مشتری ضعیف',
    shortLabel: 'ضعیف',
    badge: 'border-zinc-800 bg-zinc-900/70 text-zinc-400',
  },
};

export const CUSTOMER_ROLE_META = {
  installer: {
    label: 'مجری',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
  },
  contractor: {
    label: 'پیمانکار',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
  },
  reseller: {
    label: 'همکار / فروشگاه',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-200',
  },
  end_user: {
    label: 'مصرف‌کننده نهایی',
    badge: 'border-zinc-700/80 bg-zinc-900/80 text-zinc-300',
  },
  competitor: {
    label: 'رقیب',
    badge: 'border-zinc-500 bg-zinc-800 text-zinc-100 font-bold',
  },
};

export const PREFERRED_CHANNEL_META = {
  whatsapp: {
    label: 'واتساپ',
    badge: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300',
    activeBtn: 'border-emerald-400 bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/50',
    dot: 'bg-emerald-400',
  },
  rubika: {
    label: 'روبیکا',
    badge: 'border-violet-500/45 bg-violet-500/15 text-violet-300',
    activeBtn: 'border-violet-400 bg-violet-500/25 text-violet-100 ring-1 ring-violet-400/50',
    dot: 'bg-violet-400',
  },
  eitaa: {
    label: 'ایتا',
    badge: 'border-orange-500/45 bg-orange-500/15 text-orange-300',
    activeBtn: 'border-orange-400 bg-orange-500/25 text-orange-100 ring-1 ring-orange-400/50',
    dot: 'bg-orange-400',
  },
  telegram: {
    label: 'تلگرام',
    badge: 'border-sky-500/45 bg-sky-500/15 text-sky-300',
    activeBtn: 'border-sky-400 bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/50',
    dot: 'bg-sky-400',
  },
  bale: {
    label: 'بله',
    badge: 'border-teal-500/45 bg-teal-500/15 text-teal-300',
    activeBtn: 'border-teal-400 bg-teal-500/25 text-teal-100 ring-1 ring-teal-400/50',
    dot: 'bg-teal-400',
  },
  instagram: {
    label: 'اینستاگرام',
    badge: 'border-pink-500/45 bg-pink-500/15 text-pink-300',
    activeBtn: 'border-pink-400 bg-pink-500/25 text-pink-100 ring-1 ring-pink-400/50',
    dot: 'bg-pink-400',
  },
};

export function getWhatsAppDirectUrl(rawPhone) {
  const intl = toInternationalIranMobile(rawPhone);
  return intl ? `https://wa.me/${intl}` : null;
}

export const SOCIAL_PLATFORMS = {
  whatsapp: {
    label: 'واتساپ',
    badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    placeholder: '0912... یا شماره واتساپ',
  },
  rubika: {
    label: 'روبیکا',
    badge: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
    placeholder: '0912... یا @username',
  },
  eitaa: {
    label: 'ایتا',
    badge: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
    placeholder: '0912... یا @username',
  },
  telegram: {
    label: 'تلگرام',
    badge: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
    placeholder: '0912... یا @username',
  },
  bale: {
    label: 'بله',
    badge: 'border-teal-500/40 bg-teal-500/15 text-teal-300',
    placeholder: '0912... یا @username',
  },
  instagram: {
    label: 'اینستاگرام',
    badge: 'border-pink-500/40 bg-pink-500/15 text-pink-300',
    placeholder: '@username یا لینک پیج',
  },
  other: {
    label: 'سایر',
    badge: 'border-zinc-700 bg-zinc-800/80 text-zinc-300',
    placeholder: 'شماره یا آیدی پیام‌رسان',
  },
};

export function getSocialDirectUrl(platform, rawValue) {
  const val = String(rawValue || '').trim();
  if (!val) return null;
  if (/^https?:\/\//i.test(val)) return val;

  const intl = toInternationalIranMobile(val);
  const digitsOnly = toEnglishDigits(val).replace(/\D/g, '');
  const cleanHandle = val.replace(/^@+/, '').trim();
  const isHandle = /^[A-Za-z0-9._]{3,64}$/.test(cleanHandle) && !/^\d+$/.test(cleanHandle);

  if (platform === 'whatsapp') {
    if (intl) return `https://wa.me/${intl}`;
    if (!/[A-Za-z@]/.test(val) && digitsOnly.length >= 10) return `https://wa.me/${digitsOnly}`;
    return null;
  }

  if (platform === 'telegram') {
    if (intl) return `https://t.me/+${intl}`;
    if (isHandle) return `https://t.me/${cleanHandle}`;
    return null;
  }

  if (platform === 'rubika') {
    if (isHandle) return `https://rubika.ir/${cleanHandle}`;
    return null;
  }

  if (platform === 'eitaa') {
    if (isHandle) return `https://eitaa.com/${cleanHandle}`;
    return null;
  }

  if (platform === 'bale') {
    if (isHandle) return `https://ble.ir/${cleanHandle}`;
    return null;
  }

  if (platform === 'instagram') {
    if (isHandle) return `https://instagram.com/${cleanHandle}`;
    return null;
  }

  return null;
}
