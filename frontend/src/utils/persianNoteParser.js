import {
  toEnglishDigits,
  addBusinessDays,
  formatPersianWeekdayDate,
  formatPersianTimeTehran,
  INTERACTION_STATUSES,
} from './format';

const TEHRAN_OFFSET_MS = 210 * 60 * 1000;

const PERSIAN_NUMBER_WORDS = {
  یک: 1,
  یه: 1,
  دو: 2,
  دوتا: 2,
  سه: 3,
  چهار: 4,
  پنج: 5,
  شش: 6,
  شیش: 6,
  هفت: 7,
  هشت: 8,
  نه: 9,
  ده: 10,
  یازده: 11,
  دوازده: 12,
  سیزده: 13,
  چهارده: 14,
  پانزده: 15,
  شانزده: 16,
  هفده: 17,
  هجده: 18,
  نوزده: 19,
  بیست: 20,
};

// Ordered longest-first so "پنجشنبه" / "دوشنبه" / "چهارشنبه" aren't matched as "شنبه"
const WEEKDAY_PATTERNS = [
  { regex: /پنج\s*شنبه/, jsDay: 4, label: 'پنج‌شنبه' },
  { regex: /چهار\s*شنبه/, jsDay: 3, label: 'چهارشنبه' },
  { regex: /سه\s*شنبه/, jsDay: 2, label: 'سه‌شنبه' },
  { regex: /یک\s*شنبه/, jsDay: 0, label: 'یکشنبه' },
  { regex: /دو\s*شنبه/, jsDay: 1, label: 'دوشنبه' },
  { regex: /جمعه/, jsDay: 5, label: 'جمعه' },
  { regex: /شنبه/, jsDay: 6, label: 'شنبه' },
];

function normalizePersianText(raw = '') {
  return toEnglishDigits(String(raw || ''))
    .replace(/\u200c/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTehranDateParts(baseDate = new Date()) {
  return new Date(new Date(baseDate).getTime() + TEHRAN_OFFSET_MS);
}

function buildTehranDate({ baseDate = new Date(), addDays = 0, hour = 10, minute = 0, skipWeekend = false }) {
  const teh = getTehranDateParts(baseDate);
  if (addDays !== 0) {
    teh.setUTCDate(teh.getUTCDate() + addDays);
  }
  if (skipWeekend) {
    while (teh.getUTCDay() === 4 || teh.getUTCDay() === 5) {
      teh.setUTCDate(teh.getUTCDate() + 1);
    }
  }
  teh.setUTCHours(hour, minute, 0, 0);
  return new Date(teh.getTime() - TEHRAN_OFFSET_MS);
}

function extractTime(norm) {
  const hasMorning = /(صبح|قبل\s*از\s*ظهر)/.test(norm);
  const hasAfternoon = /(عصر|بعد\s*از\s*ظهر|بعدازظهر|غروب|شب)/.test(norm);

  // Match "ساعت 14:30", "ساعت ۴", "حوالی ۱۱", "ساعت چهار"
  const numTimeMatch = norm.match(/(?:ساعت|حوالی|حدود)\s*(\d{1,2})(?:\s*[:.]\s*(\d{1,2}))?/);
  if (numTimeMatch) {
    let hour = Number(numTimeMatch[1]);
    const minute = numTimeMatch[2] ? Math.min(59, Number(numTimeMatch[2])) : 0;
    if (hour >= 0 && hour <= 23) {
      if (hasAfternoon && hour >= 1 && hour <= 11) {
        hour += 12;
      } else if (hasMorning && hour === 12) {
        hour = 0;
      } else if (!hasMorning && !hasAfternoon && hour >= 1 && hour <= 7) {
        // B2B default: 1..7 without "صبح" means afternoon 13..19
        hour += 12;
      }
      return { hour, minute, matched: true };
    }
  }

  // Word hour like "ساعت چهار"
  const wordMatch = norm.match(/(?:ساعت|حوالی)\s*([آ-ی]+)/);
  if (wordMatch && PERSIAN_NUMBER_WORDS[wordMatch[1]] !== undefined) {
    let hour = PERSIAN_NUMBER_WORDS[wordMatch[1]];
    if (hour <= 23) {
      if (hasAfternoon && hour >= 1 && hour <= 11) {
        hour += 12;
      } else if (!hasMorning && !hasAfternoon && hour >= 1 && hour <= 7) {
        hour += 12;
      }
      return { hour, minute: 0, matched: true };
    }
  }

  if (hasAfternoon) return { hour: 16, minute: 0, matched: true };
  if (hasMorning) return { hour: 10, minute: 0, matched: true };
  return { hour: 10, minute: 0, matched: false };
}

function extractStatus(norm) {
  if (/(بی\s*پاسخ|جواب\s*نداد|پاسخ\s*نداد|رد\s*تماس|برنداشت|خاموش|در\s*دسترس\s*نبود)/.test(norm)) {
    return 'no_answer';
  }
  if (/(نامرتبط|شماره\s*اشتباه|اشتباه\s*بود|اشتباهه|حوزه\s*ما\s*نیست)/.test(norm)) {
    return 'irrelevant';
  }
  if (/(تماس\s*مجدد|بعدا\s*زنگ|دوباره\s*زنگ|زنگ\s*بزن|مجدد\s*تماس|دوباره\s*تماس)/.test(norm)) {
    return 'callback';
  }
  if (/(فعلا\s*نیاز\s*ندار|نیاز\s*ندارد|نمی\s*خواد|نمی\s*خواهند|انصراف)/.test(norm)) {
    return 'not_interested';
  }
  if (/(پیگیری|خبر\s*میده|خبر\s*می\s*ده|قرار\s*شد)/.test(norm)) {
    return 'followup';
  }
  if (/(جواب\s*داد|پاسخ\s*داد|صحبت\s*شد|صحبت\s*کردیم|ارسال\s*شد|فرستاده\s*شد|قیمت\s*داده\s*شد|پیش\s*فاکتور)/.test(norm)) {
    return 'answered';
  }
  return null;
}

export function parsePersianNote(rawText, now = new Date()) {
  const norm = normalizePersianText(rawText);
  if (!norm) {
    return {
      hasMatch: false,
      status: null,
      statusLabel: null,
      nextFollowupIso: null,
      displayDateLabel: '',
    };
  }

  const detectedStatus = extractStatus(norm);
  const timeInfo = extractTime(norm);
  let targetDate = null;

  // 1. Specific Persian weekday
  for (const wd of WEEKDAY_PATTERNS) {
    if (wd.regex.test(norm)) {
      const tehNow = getTehranDateParts(now);
      const currentDay = tehNow.getUTCDay();
      let diff = (wd.jsDay - currentDay + 7) % 7;
      if (diff === 0) diff = 7;
      if (/هفته\s*(بعد|آینده|دیگه)/.test(norm) && diff < 7) {
        diff += 7;
      }
      targetDate = buildTehranDate({
        baseDate: now,
        addDays: diff,
        hour: timeInfo.hour,
        minute: timeInfo.minute,
        skipWeekend: true,
      });
      break;
    }
  }

  // 2. Relative day expressions (checked in priority order)
  if (!targetDate) {
    const numDaysMatch = norm.match(/(\d{1,2})\s*روز\s*(?:دیگه|بعد|آینده)/);
    const wordDaysMatch = norm.match(/([آ-ی]+)\s*روز\s*(?:دیگه|بعد|آینده)/);

    if (/پس\s*فردا/.test(norm)) {
      targetDate = buildTehranDate({
        baseDate: now,
        addDays: 2,
        hour: timeInfo.hour,
        minute: timeInfo.minute,
        skipWeekend: true,
      });
    } else if (/فردا/.test(norm)) {
      const bizDay = addBusinessDays(now, 1);
      const tehBiz = getTehranDateParts(bizDay);
      tehBiz.setUTCHours(timeInfo.hour, timeInfo.minute, 0, 0);
      targetDate = new Date(tehBiz.getTime() - TEHRAN_OFFSET_MS);
    } else if (/امروز/.test(norm) && timeInfo.matched) {
      targetDate = buildTehranDate({
        baseDate: now,
        addDays: 0,
        hour: timeInfo.hour,
        minute: timeInfo.minute,
        skipWeekend: false,
      });
    } else if (/(یک\s*هفته\s*(?:دیگه|بعد|آینده)|هفته\s*(?:بعد|آینده|دیگه))/.test(norm)) {
      targetDate = buildTehranDate({
        baseDate: now,
        addDays: 7,
        hour: timeInfo.hour,
        minute: timeInfo.minute,
        skipWeekend: true,
      });
    } else if (numDaysMatch) {
      const n = Math.min(90, Math.max(1, Number(numDaysMatch[1]) || 1));
      targetDate = buildTehranDate({
        baseDate: now,
        addDays: n,
        hour: timeInfo.hour,
        minute: timeInfo.minute,
        skipWeekend: true,
      });
    } else if (wordDaysMatch && PERSIAN_NUMBER_WORDS[wordDaysMatch[1]]) {
      const n = PERSIAN_NUMBER_WORDS[wordDaysMatch[1]];
      targetDate = buildTehranDate({
        baseDate: now,
        addDays: n,
        hour: timeInfo.hour,
        minute: timeInfo.minute,
        skipWeekend: true,
      });
    } else if (timeInfo.matched) {
      // Only time mentioned (e.g. "ساعت ۴ زنگ بزن") -> next occurrence today or next business day
      const todayCandidate = buildTehranDate({
        baseDate: now,
        addDays: 0,
        hour: timeInfo.hour,
        minute: timeInfo.minute,
        skipWeekend: false,
      });
      if (todayCandidate.getTime() > now.getTime() + 5 * 60 * 1000) {
        targetDate = todayCandidate;
      } else {
        const nextBiz = addBusinessDays(now, 1);
        const tehBiz = getTehranDateParts(nextBiz);
        tehBiz.setUTCHours(timeInfo.hour, timeInfo.minute, 0, 0);
        targetDate = new Date(tehBiz.getTime() - TEHRAN_OFFSET_MS);
      }
    }
  }

  const nextFollowupIso = targetDate ? targetDate.toISOString() : null;
  const displayDateLabel = nextFollowupIso
    ? `${formatPersianWeekdayDate(nextFollowupIso)} ساعت ${formatPersianTimeTehran(nextFollowupIso)}`
    : '';
  const statusLabel = detectedStatus ? INTERACTION_STATUSES[detectedStatus]?.label || detectedStatus : null;

  return {
    hasMatch: Boolean(detectedStatus || nextFollowupIso),
    status: detectedStatus,
    statusLabel,
    nextFollowupIso,
    displayDateLabel,
  };
}

function fixPersianTypography(raw = '') {
  let text = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ۀ/g, 'ه')
    .replace(/[ \t]+/g, ' ');

  // Standardize half-spaces for mi-/nemi- prefixes and common suffixes/compounds
  text = text
    .replace(/(^|\s)(ن?می)\s+(?=[آ-ی]{2,})/g, '$1$2\u200c')
    .replace(/([آ-ی])\s+(ها(?:ی|ش|م|ت|ن)?)(?=$|[\s،.؛:!?])/g, '$1\u200c$2')
    .replace(/([آ-ی])\s+(تر(?:ین)?)(?=$|[\s،.؛:!?])/g, '$1\u200c$2')
    .replace(/بی\s+پاسخ/g, 'بی‌پاسخ')
    .replace(/پیش\s+فاکتور/g, 'پیش‌فاکتور')
    .replace(/پنج\s+شنبه/g, 'پنج‌شنبه')
    .replace(/سه\s+شنبه/g, 'سه‌شنبه')
    .replace(/چهار\s+شنبه/g, 'چهارشنبه')
    .replace(/دو\s+شنبه/g, 'دوشنبه')
    .replace(/یک\s+شنبه/g, 'یکشنبه')
    .replace(/ان\s*شاء?\s*الله|انشالله/g, 'انشاءالله')
    .replace(/بعد\s+از\s*ظهر/g, 'بعدازظهر')
    .replace(/مصرف\s+کننده/g, 'مصرف‌کننده')
    .replace(/\s+([،.؛:!?])/g, '$1')
    .replace(/([،؛:])(?=[^\s\n])/g, '$1 ');

  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

function extractNoteEntities(cleanText = '') {
  const normDigits = toEnglishDigits(cleanText);

  // 1. Phones (Iran mobile or landline with area code)
  const phoneMatches = [];
  const phoneRegex = /(?:\+?98|0098|0)?9\d{2}[\s-]?\d{3}[\s-]?\d{4}|\b0\d{2,3}[\s-]?\d{7,8}\b/g;
  let m;
  while ((m = phoneRegex.exec(normDigits)) !== null) {
    const digits = m[0].replace(/\D/g, '');
    let formatted = digits;
    if (/^989\d{9}$/.test(digits)) formatted = `0${digits.slice(2)}`;
    else if (/^00989\d{9}$/.test(digits)) formatted = `0${digits.slice(4)}`;
    else if (/^9\d{9}$/.test(digits)) formatted = `0${digits}`;
    if (!phoneMatches.includes(formatted)) {
      phoneMatches.push(formatted);
    }
  }

  // 2. Amounts / Prices
  const amountMatches = [];
  const amountRegex = /(?:قیمت|مبلغ|حدود|فی|پیش‌پرداخت|تخفیف)?\s*(\d[\d,./]*\s*(?:میلیارد|میلیون|ملیون|هزار|تومان|تومن|ریال|دلار|یورو)(?:\s*(?:تومان|تومن|ریال))?)/g;
  while ((m = amountRegex.exec(normDigits)) !== null) {
    const val = m[1].replace(/\s+/g, ' ').trim();
    if (val && !amountMatches.includes(val)) {
      amountMatches.push(val);
    }
  }

  // 3. Product models / Power ratings
  const productMatches = [];
  const productRegex = /((?:پمپ(?:\s+آب|\s+استخری|\s+تحت\s+فشار)?|موتور\s*برق|ژنراتور|دیزل\s*ژنراتور|بوستر\s*پمپ|مخزن|دیگ|مشعل|فیلتر\s*شنی|کفکش|لجن‌?کش|شناور|ست\s*کنترل|اینورتر|کلکتور|هیتر)(?:\s+(?:مدل\s+)?[A-Za-z0-9آ-ی/-]{1,20}){0,3}(?:\s+\d+(?:[./]\d+)?\s*(?:کیلووات|کیلو\s*وات|وات|اسب|لیتر|لیتری|اینچ|فاز|kw|kva|hp))?|\d+(?:[./]\d+)?\s*(?:کیلووات|کیلو\s*وات|اسب(?:\s*بخار)?|kw|kva|hp))/gi;
  while ((m = productRegex.exec(normDigits)) !== null) {
    const val = (m[1] || m[0]).replace(/\s+/g, ' ').trim();
    if (val && val.length >= 3 && !productMatches.includes(val)) {
      productMatches.push(val);
    }
  }

  return {
    phones: phoneMatches,
    amounts: amountMatches,
    products: productMatches,
  };
}

function splitVoiceRunOnClauses(cleanText = '') {
  const withConnectors = cleanText
    .replace(/^[•\-*]\s*/gm, '')
    .replace(
      /\s+(?=(?:ولی|اما|ضمنا|همچنین|بعدش|قرار\s+شد|گفتن|گفتند|گفت|فرمودند|فرمودن|می‌خواد|می‌خوان|نیاز\s+داره|لطفاً|لطفا)\s)/g,
      '\n'
    )
    .replace(
      /(?<=(?:نداد|داد|نکرد|کرد|نشد|شد|نداره|داره|بود|نیست|هست|فرستادم|می‌فرستم|بفرستم|بزنیم|زنگ\s+بزنم|خبر\s+می‌ده))\s+(?=[آ-ی]{2,})/g,
      '\n'
    )
    .replace(/\s*[.!؟؛]\s*/g, '\n')
    .replace(/\s*،\s*(?=(?:ولی|اما|بعدش|قرار|فردا|پس‌فردا|هفته|شنبه|یکشنبه|دوشنبه|سه‌شنبه|چهارشنبه|ساعت))/g, '\n');

  const rawLines = withConnectors
    .split('\n')
    .map((s) => s.replace(/^[•\-*،.\s]+/, '').trim())
    .filter(Boolean);

  // Merge tiny 1-2 word orphan fragments back onto the previous clause
  const merged = [];
  for (const line of rawLines) {
    const wordCount = line.split(/\s+/).filter(Boolean).length;
    if (merged.length > 0 && wordCount <= 2 && line.length < 14) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${line}`;
    } else {
      merged.push(line);
    }
  }
  return merged;
}

export function organizeMessyPersianNote(rawText, now = new Date()) {
  const raw = String(rawText || '').trim();
  if (!raw) {
    return {
      formattedText: '',
      status: null,
      nextFollowupIso: null,
      displayDateLabel: '',
      entities: { phones: [], amounts: [], products: [] },
    };
  }

  const typed = fixPersianTypography(raw);
  const parsed = parsePersianNote(typed, now);
  const entities = extractNoteEntities(typed);
  const clauses = splitVoiceRunOnClauses(typed);

  const bodyLines =
    clauses.length > 1 ? clauses.map((c) => `• ${c}`) : clauses;

  const metaLines = [];
  if (entities.products.length > 0) {
    metaLines.push(`📦 محصول/مدل: ${entities.products.join(' ، ')}`);
  }
  if (entities.amounts.length > 0) {
    metaLines.push(`💰 مبلغ/قیمت: ${entities.amounts.join(' ، ')}`);
  }
  if (entities.phones.length > 0) {
    metaLines.push(`📞 شماره تماس: ${entities.phones.join(' ، ')}`);
  }
  if (parsed.displayDateLabel) {
    metaLines.push(`📅 پیگیری بعدی: ${parsed.displayDateLabel}`);
  }

  const formattedText =
    metaLines.length > 0
      ? `${bodyLines.join('\n')}\n---\n${metaLines.join('\n')}`
      : bodyLines.join('\n');

  return {
    formattedText,
    status: parsed.status,
    nextFollowupIso: parsed.nextFollowupIso,
    displayDateLabel: parsed.displayDateLabel,
    entities,
  };
}
