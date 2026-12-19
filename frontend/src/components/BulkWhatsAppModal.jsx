import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  MessageCircle,
  MessageSquare,
  Send,
  ShieldCheck,
  AlertTriangle,
  Clock,
  SkipForward,
  CheckCircle2,
  Shuffle,
  Settings2,
  Phone,
  Copy,
  Check,
  RefreshCw,
  Cloud,
  Loader2,
  Trash2,
  Download,
  Globe,
  Lock,
  ExternalLink,
  Smartphone,
} from 'lucide-react';
import {
  getPublicCatalogShortUrl,
  bulkCreateCatalogLinks,
} from '../api';
import {
  toInternationalIranMobile,
  addBusinessDays,
  copyToClipboard,
  copyToClipboardSync,
} from '../utils/format';
import { isMobileDevice } from '../utils/device';
import {
  isNativePlatform,
  launchNativeMessenger,
  launchNativeSms,
  buildSmsHref,
  getAutoSaveContactPref,
  setAutoSaveContactPref,
  ensureContactSavedInNativePhonebook,
} from '../utils/native';
import {
  enqueueInteractionLog,
  subscribeInteractionOutbox,
  retryFailedOutboxItems,
  dismissOutboxItem,
  flushInteractionOutbox,
  getOutboxSnapshot,
} from '../utils/interactionOutbox';

const WA_HOURLY_STORAGE_KEY = 'blackbook_wa_hourly_sends_v1';
const SMS_DAILY_STORAGE_KEY = 'blackbook_sms_daily_sends_v1';
const SAFE_WA_HOURLY_LIMIT = 15;
const SAFE_SMS_DAILY_LIMIT = 50;
const WA_BATCH_SIZE = 8;
const WA_BATCH_BREAK_SEC = 180;
const SMS_BATCH_SIZE = 15;
const SMS_BATCH_BREAK_SEC = 300;

const URL_DETECTION_RE = /(?:https?:\/\/|www\.|(?:crm\.)?example\.com|\/f\/|\/c\/)/i;
const PERSIAN_NAME_RE = /[\u0600-\u06FF]/;

const WA_DELAY_PRESETS = [
  {
    key: 'strict',
    label: 'فوق‌العاده امن',
    rangeLabel: '۳۵ تا ۶۰ ثانیه',
    min: 35,
    max: 60,
    desc: 'همراه با استراحت ۳ دقیقه‌ای بعد از هر ۸ ارسال و قفل ساعتی ۱۵ نفر',
  },
  {
    key: 'safe',
    label: 'امن',
    rangeLabel: '۲۵ تا ۴۵ ثانیه',
    min: 25,
    max: 45,
    desc: 'مناسب مشتریان گرم با مکالمه دوطرفه اخیر (بدون لینک در پیام اول)',
  },
];

const SMS_DELAY_PRESETS = [
  {
    key: 'sim_safe',
    label: 'امن سیم‌کارت',
    rangeLabel: '۴۵ تا ۸۵ ثانیه',
    min: 45,
    max: 85,
    desc: 'همراه با استراحت ۵ دقیقه‌ای بعد از هر ۱۵ پیامک (مناسب ۴۰ تا ۵۰ پیامک روزانه)',
  },
  {
    key: 'sim_strict',
    label: 'محافظه‌کار',
    rangeLabel: '۶۰ تا ۱۱۰ ثانیه',
    min: 60,
    max: 110,
    desc: 'حداکثر ایمنی برای سیم‌کارت در ارسال‌های لینک‌دار',
  },
  {
    key: 'sim_fast',
    label: 'سریع‌تر',
    rangeLabel: '۲۵ تا ۴۵ ثانیه',
    min: 25,
    max: 45,
    desc: 'مناسب دسته‌های کوتاه زیر ۱۵ نفر',
  },
];

const SMS_BUILTIN_TEMPLATES = [
  {
    id: 'sms_collab_sales',
    title: 'دعوت همکاری + کاتالوگ (فروش)',
    body: '{سلام|درود|وقت بخیر} {contact_name} عزیز، کارشناس فروش هستم از بازرگانی نمونه. کاتالوگ همکاری ایماکس و استعلام قیمت:\n{catalog_link}',
  },
  {
    id: 'sms_followup_catalog',
    title: 'کاتالوگ جدید محصولات',
    body: '{سلام|وقت بخیر} همکار گرامی، کاتالوگ به‌روز تجهیزات استخری ایماکس و موتور برق (فروش) آماده شد:\n{catalog_link}',
  },
  {
    id: 'sms_ultra_short',
    title: 'کوتاه (۱ صفحه)',
    body: 'کاتالوگ همکاری ایماکس (واحد فروش):\n{catalog_link}',
  },
];

const FOLLOWUP_OPTIONS = [
  { key: 'none', label: 'بستن پیگیری امروز', days: null },
  { key: '2d', label: '+۲ روز کاری', days: 2 },
  { key: '3d', label: '+۳ روز کاری', days: 3 },
  { key: '5d', label: '+۵ روز کاری', days: 5 },
];

const AUTO_GREETINGS = [
  'سلام و عرض ادب',
  'سلام وقتتون بخیر',
  'درود و عرض احترام',
  'سلام، روزتون بخیر',
  'وقت بخیر و خسته نباشید',
];

const AUTO_CLOSINGS = [
  'در خدمتتون هستیم.',
  'ممنون از همراهیتون.',
  'سوالی بود در خدمتم.',
  'در صورت نیاز خوشحال میشم راهنماییتون کنم.',
  'با احترام، در خدمتم.',
];

function getRecentTimestamps(storageKey, windowMs) {
  try {
    const raw = localStorage.getItem(storageKey);
    const list = raw ? JSON.parse(raw) : [];
    const cutoff = Date.now() - windowMs;
    return Array.isArray(list) ? list.filter((ts) => typeof ts === 'number' && ts > cutoff) : [];
  } catch {
    return [];
  }
}

function recordTimestamp(storageKey, windowMs) {
  const valid = getRecentTimestamps(storageKey, windowMs);
  valid.push(Date.now());
  try {
    localStorage.setItem(storageKey, JSON.stringify(valid));
  } catch {
    // ignore storage quota errors
  }
  return valid;
}

function pickRandomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function resolveSpintax(text, seed = 0) {
  if (!text) return '';
  let counter = 0;
  return text.replace(/\{([^{}|]+\|[^{}]+)\}/g, (_, group) => {
    const options = group.split('|').map((s) => s.trim()).filter(Boolean);
    if (options.length === 0) return '';
    counter += 1;
    const idx = Math.abs(seed * 7 + counter * 13) % options.length;
    return options[idx];
  });
}

function resolveSafeContactName(biz) {
  const personName = (biz?.contacts?.[0]?.full_name || '').trim();
  if (personName && PERSIAN_NAME_RE.test(personName)) return personName;
  const bizName = (biz?.name || '').trim().replace(/(?:\s+[-–—]?\s*[A-Za-z]{1,2}\s*)+$/, '').trim();
  if (bizName && PERSIAN_NAME_RE.test(bizName) && bizName.length <= 28) return bizName;
  return 'همکار گرامی';
}

function toIranLocalMobile(raw) {
  const intl = toInternationalIranMobile(raw);
  if (!intl) return '';
  return `0${intl.slice(2)}`;
}

function isColdRecipient(biz) {
  if (!biz) return false;
  if (biz.wa_tier === 'no_reply' || biz.wa_classification === 'unresponsive') return true;
  if (typeof biz.wa_days_inactive === 'number' && biz.wa_days_inactive >= 180) return true;
  if (biz.stage === 'phonebook') return true;
  return false;
}

function stripUrlsFromMessage(text) {
  return String(text || '')
    .replace(/📎[^\n]*\n?https?:\/\/\S+/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/(?:www\.|(?:crm\.)?example\.com)\S*/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function calcSmsSegments(text) {
  const str = String(text || '');
  const len = str.length;
  if (len === 0) return { chars: 0, pages: 0, isUnicode: false };
  const isUnicode = /[^\u0000-\u007F]/.test(str);
  const singleMax = isUnicode ? 70 : 160;
  const multiMax = isUnicode ? 67 : 153;
  const pages = len <= singleMax ? 1 : Math.ceil(len / multiMax);
  return { chars: len, pages, isUnicode };
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildPersonalizedMessage({
  channel,
  rawTemplate,
  biz,
  currentUser,
  autoVary,
  variationSeed,
  recipientIndex,
  catalogLinkUrl,
  autoIncludeLink = true,
}) {
  const contactName = resolveSafeContactName(biz);
  const businessName = (biz?.name || '').trim() || 'مجموعه شما';
  const userName = (currentUser?.full_name || currentUser?.username || '').trim() || 'کارشناس فروش';
  const userPhone = (currentUser?.phone || '').trim();
  const linkVal = (catalogLinkUrl || '').trim();

  let body = (rawTemplate || '')
    .split('{contact_name}').join(contactName)
    .split('{business_name}').join(businessName)
    .split('{user_name}').join(userName)
    .split('{user_phone}').join(userPhone)
    .split('{catalog_link}').join(linkVal);

  const combinedSeed = (biz?.id || 1) + recipientIndex * 11 + variationSeed * 29;
  const hasExplicitSpintax = /\{[^{}|]+\|[^{}]+\}/.test(body);
  body = resolveSpintax(body, combinedSeed).trim();

  if (channel === 'whatsapp' && autoVary && body && !hasExplicitSpintax) {
    const greeting = AUTO_GREETINGS[Math.abs(combinedSeed) % AUTO_GREETINGS.length];
    const closing = AUTO_CLOSINGS[Math.abs(combinedSeed + 3) % AUTO_CLOSINGS.length];
    const startsWithGreeting = /^(سلام|درود|وقت\s*بخیر|روز\s*بخیر|عرض\s*ادب)/i.test(body);
    if (startsWithGreeting) {
      body = body.replace(/^(سلام(?:\s+و\s+عرض\s+ادب)?|درود|وقت\s*بخیر|روز\s*بخیر)/i, greeting);
    } else {
      body = `${greeting}\n${body}`;
    }
    if (!body.includes(closing)) {
      body = `${body}\n${closing}`;
    }
  }

  if ((autoIncludeLink || channel === 'sms') && linkVal && !body.includes(linkVal)) {
    body = body ? `${body}\n${linkVal}` : linkVal;
  }

  const dedupPhrase = (str, phrase) => {
    const p = String(phrase || '').trim();
    if (!p || p.length < 3) return str;
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let res = str.replace(new RegExp(`(${esc})(?:\\s+|\\s*[،,\\-–—]+\\s*)\\1`, 'gi'), '$1');
    const tokens = p.split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      const flex = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
      res = res.replace(new RegExp(`(${flex})(?:\\s+|\\s*[،,\\-–—]+\\s*)${flex}`, 'gi'), '$1');
    }
    return res;
  };
  let out = body.trim();
  out = dedupPhrase(out, contactName);
  out = dedupPhrase(out, businessName);
  return out;
}

export default function BulkWhatsAppModal({
  isOpen,
  onClose,
  recipients = [],
  currentUser = null,
  templates = [],
  onOpenTemplateManager,
  onLogged,
}) {
  const [channel, setChannel] = useState('sms'); // 'sms' | 'whatsapp'
  const [phase, setPhase] = useState('compose'); // 'compose' | 'sending' | 'done'
  const [selectedTemplateId, setSelectedTemplateId] = useState(null);
  const [rawMessage, setRawMessage] = useState('');
  const [stripProtocol, setStripProtocol] = useState(false);
  const [autoIncludeCatalogLink, setAutoIncludeCatalogLink] = useState(true);
  const [autoVary, setAutoVary] = useState(true);
  const [delayPresetKey, setDelayPresetKey] = useState('sim_safe');
  const [autoLog, setAutoLog] = useState(true);
  const [autoSaveContact, setAutoSaveContact] = useState(() => getAutoSaveContactPref());
  const [followupKey, setFollowupKey] = useState('3d');
  const [variationSeed, setVariationSeed] = useState(1);

  const [shortLinksByBizId, setShortLinksByBizId] = useState({});
  const [creatingLinks, setCreatingLinks] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const [queueIndex, setQueueIndex] = useState(0);
  const [currentDraft, setCurrentDraft] = useState('');
  const [openedCurrent, setOpenedCurrent] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [cooldownTotal, setCooldownTotal] = useState(0);
  const [cooldownEndsAt, setCooldownEndsAt] = useState(0);
  const [isBatchBreak, setIsBatchBreak] = useState(false);
  const [sentIds, setSentIds] = useState([]);
  const [skippedIds, setSkippedIds] = useState([]);
  const [waHourlyTimestamps, setWaHourlyTimestamps] = useState([]);
  const [smsDailyCount, setSmsDailyCount] = useState(0);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [toast, setToast] = useState(null);
  const [outbox, setOutbox] = useState(() => getOutboxSnapshot());
  const [competitorQueueConfirmed, setCompetitorQueueConfirmed] = useState(false);
  const [competitorCurrentConfirmed, setCompetitorCurrentConfirmed] = useState(false);
  const [coldLinkConfirmed, setColdLinkConfirmed] = useState(false);

  const nativeApp = useMemo(() => isNativePlatform(), []);
  const mobileDevice = useMemo(() => isMobileDevice(), []);
  const isDesktopBrowser = !nativeApp && !mobileDevice;
  const timerRef = useRef(null);
  const confirmLockRef = useRef(0);

  useEffect(() => {
    return subscribeInteractionOutbox(setOutbox);
  }, []);

  const { validRecipients, invalidRecipients } = useMemo(() => {
    const valid = [];
    const invalid = [];
    for (const biz of recipients || []) {
      const intl = toInternationalIranMobile(biz?.phone_normalized);
      if (intl) {
        valid.push({
          ...biz,
          _intlPhone: intl,
          _localMobile: toIranLocalMobile(biz?.phone_normalized),
        });
      } else {
        invalid.push(biz);
      }
    }
    return { validRecipients: valid, invalidRecipients: invalid };
  }, [recipients]);

  const competitorRecipients = useMemo(
    () => validRecipients.filter((b) => b.customer_role === 'competitor'),
    [validRecipients]
  );

  const coldRecipientsCount = useMemo(
    () => validRecipients.filter((b) => isColdRecipient(b)).length,
    [validRecipients]
  );

  const activeDelayPresets = channel === 'sms' ? SMS_DELAY_PRESETS : WA_DELAY_PRESETS;

  const delayPreset = useMemo(
    () => activeDelayPresets.find((p) => p.key === delayPresetKey) || activeDelayPresets[0],
    [activeDelayPresets, delayPresetKey]
  );

  const followupConfig = useMemo(
    () => FOLLOWUP_OPTIONS.find((f) => f.key === followupKey) || FOLLOWUP_OPTIONS[0],
    [followupKey]
  );

  const waHourlyCount = waHourlyTimestamps.length;
  const waHardLocked = channel === 'whatsapp' && waHourlyCount >= SAFE_WA_HOURLY_LIMIT;
  const waUnlockMinutes = useMemo(() => {
    if (!waHardLocked || waHourlyTimestamps.length === 0) return 0;
    const oldest = Math.min(...waHourlyTimestamps);
    const msLeft = oldest + 60 * 60 * 1000 - Date.now();
    return Math.max(1, Math.ceil(msLeft / 60000));
  }, [waHardLocked, waHourlyTimestamps]);

  // Reset state when opening
  useEffect(() => {
    if (!isOpen) return;
    setChannel('sms');
    setPhase('compose');
    setQueueIndex(0);
    setOpenedCurrent(false);
    setCompetitorQueueConfirmed(false);
    setCompetitorCurrentConfirmed(false);
    setColdLinkConfirmed(false);
    setCooldownSec(0);
    setCooldownTotal(0);
    setCooldownEndsAt(0);
    setIsBatchBreak(false);
    setSentIds([]);
    setSkippedIds([]);
    setStripProtocol(false);
    setAutoIncludeCatalogLink(true);
    setAutoVary(true);
    setAutoSaveContact(getAutoSaveContactPref());
    setDelayPresetKey('sim_safe');
    setVariationSeed(Math.floor(Math.random() * 100) + 1);
    setShortLinksByBizId({});
    setWaHourlyTimestamps(getRecentTimestamps(WA_HOURLY_STORAGE_KEY, 60 * 60 * 1000));
    setSmsDailyCount(getRecentTimestamps(SMS_DAILY_STORAGE_KEY, 24 * 60 * 60 * 1000).length);
    setToast(null);
    setSelectedTemplateId(SMS_BUILTIN_TEMPLATES[0].id);
    setRawMessage(SMS_BUILTIN_TEMPLATES[0].body);
  }, [isOpen]);

  const handleSwitchChannel = (nextChannel) => {
    if (nextChannel === channel) return;
    setChannel(nextChannel);
    setColdLinkConfirmed(false);
    if (nextChannel === 'sms') {
      setDelayPresetKey('sim_safe');
      setSelectedTemplateId(SMS_BUILTIN_TEMPLATES[0].id);
      setRawMessage(SMS_BUILTIN_TEMPLATES[0].body);
    } else {
      setDelayPresetKey('strict');
      setSelectedTemplateId(null);
      setRawMessage(
        '{سلام|درود|وقت بخیر} {contact_name} عزیز، کارشناس فروش هستم از بازرگانی نمونه.\n{کاتالوگ جدید|لیست به‌روز} تجهیزات استخری ایماکس آماده شده؛ مایل هستید همینجا براتون ارسال کنم؟'
      );
    }
  };

  // Real-clock Cooldown ticker
  useEffect(() => {
    if (!cooldownEndsAt || cooldownEndsAt <= Date.now()) {
      setCooldownSec(0);
      setIsBatchBreak(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return undefined;
    }

    const syncRemaining = () => {
      const rem = Math.max(0, Math.ceil((cooldownEndsAt - Date.now()) / 1000));
      setCooldownSec(rem);
      if (rem <= 0) {
        setCooldownEndsAt(0);
        setIsBatchBreak(false);
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
      }
    };

    syncRemaining();
    timerRef.current = setInterval(syncRemaining, 250);
    window.addEventListener('focus', syncRemaining);
    document.addEventListener('visibilitychange', syncRemaining);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      window.removeEventListener('focus', syncRemaining);
      document.removeEventListener('visibilitychange', syncRemaining);
    };
  }, [cooldownEndsAt]);

  const currentBiz = validRecipients[queueIndex] || null;

  const getRecipientCatalogUrl = (biz, linksMap = shortLinksByBizId) => {
    const entry = biz ? linksMap[String(biz.id)] : null;
    const code = entry?.code || '';
    return getPublicCatalogShortUrl(code || (phase === 'compose' ? 'ab12cd' : ''), {
      stripProtocol,
    });
  };

  useEffect(() => {
    if (phase !== 'sending' || !currentBiz) return;
    const needsUniqueLink = autoIncludeCatalogLink || channel === 'sms' || (rawMessage || '').includes('{catalog_link}');
    const linkUrl = needsUniqueLink ? getRecipientCatalogUrl(currentBiz) : '';
    const text = buildPersonalizedMessage({
      channel,
      rawTemplate: rawMessage,
      biz: currentBiz,
      currentUser,
      autoVary,
      variationSeed,
      recipientIndex: queueIndex,
      catalogLinkUrl: linkUrl,
      autoIncludeLink: autoIncludeCatalogLink,
    });
    setCurrentDraft(text);
    setOpenedCurrent(false);
    setCompetitorCurrentConfirmed(false);
    setColdLinkConfirmed(false);
    setCopiedPhone(false);
    setCopiedPreview(false);
  }, [phase, queueIndex, currentBiz?.id, channel, shortLinksByBizId, stripProtocol, autoIncludeCatalogLink]);

  const samplePreview = useMemo(() => {
    if (validRecipients.length === 0) return '';
    const first = validRecipients[0];
    const needsUniqueLink = autoIncludeCatalogLink || channel === 'sms' || (rawMessage || '').includes('{catalog_link}');
    const sampleUrl = needsUniqueLink
      ? getPublicCatalogShortUrl('x7k9m2', { stripProtocol })
      : '';
    return buildPersonalizedMessage({
      channel,
      rawTemplate: rawMessage,
      biz: first,
      currentUser,
      autoVary,
      variationSeed,
      recipientIndex: 0,
      catalogLinkUrl: sampleUrl,
      autoIncludeLink: autoIncludeCatalogLink,
    });
  }, [
    channel,
    validRecipients,
    rawMessage,
    currentUser,
    autoVary,
    variationSeed,
    stripProtocol,
    autoIncludeCatalogLink,
  ]);

  const sampleSmsMetrics = useMemo(() => calcSmsSegments(samplePreview), [samplePreview]);
  const currentSmsMetrics = useMemo(() => calcSmsSegments(currentDraft), [currentDraft]);

  const currentSmsHref = useMemo(() => {
    if (channel !== 'sms' || !currentBiz) return '';
    return buildSmsHref(currentBiz._localMobile || currentBiz.phone_normalized, currentDraft);
  }, [channel, currentBiz, currentDraft]);

  const currentHasColdLinkRisk =
    channel === 'whatsapp' &&
    isColdRecipient(currentBiz) &&
    URL_DETECTION_RE.test(currentDraft || '');

  const launchBlocked =
    cooldownSec > 0 ||
    !currentDraft.trim() ||
    waHardLocked ||
    (currentBiz?.customer_role === 'competitor' && !competitorCurrentConfirmed) ||
    (!autoIncludeCatalogLink && currentHasColdLinkRisk && !coldLinkConfirmed);

  if (!isOpen) return null;

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const insertSnippet = (snippet) => {
    setRawMessage((prev) => (prev ? `${prev} ${snippet}` : snippet));
  };

  const ensureShortLinks = async () => {
    const bizIds = validRecipients.map((b) => Number(b.id)).filter((id) => id > 0);
    if (bizIds.length === 0) return {};
    try {
      const res = await bulkCreateCatalogLinks({
        businessIds: bizIds,
        campaignLabel: 'صف پیامک ویترین محصولات',
      });
      const map = res?.links || {};
      setShortLinksByBizId(map);
      return map;
    } catch {
      showToast('ساخت لینک اختصاصی روی سرور انجام نشد؛ از لینک عمومی (example.com) استفاده می‌شود.');
      return {};
    }
  };

  const handleStartQueue = async () => {
    if (validRecipients.length === 0 || !rawMessage.trim()) return;
    if (channel === 'whatsapp' && waHardLocked) {
      showToast(`سقف ساعتی واتساپ پر شده است. حدود ${waUnlockMinutes} دقیقه دیگر مجدد تلاش کنید.`);
      return;
    }

    const needsUniqueLink = autoIncludeCatalogLink || channel === 'sms' || (rawMessage || '').includes('{catalog_link}');
    if (needsUniqueLink) {
      setCreatingLinks(true);
      try {
        await ensureShortLinks();
      } finally {
        setCreatingLinks(false);
      }
    }

    setQueueIndex(0);
    setSentIds([]);
    setSkippedIds([]);
    setCooldownSec(0);
    setCooldownTotal(0);
    setCooldownEndsAt(0);
    setIsBatchBreak(false);
    setPhase('sending');
  };

  const handleExportSmsCsv = async () => {
    if (validRecipients.length === 0 || !rawMessage.trim() || exportingCsv) return;
    setExportingCsv(true);
    try {
      const linksMap = await ensureShortLinks();
      const header = ['شماره موبایل', 'نام مشتری', 'لینک اختصاصی کاتالوگ', 'متن پیامک'];
      const rows = validRecipients.map((biz, idx) => {
        const linkEntry = linksMap[String(biz.id)];
        const linkUrl = getPublicCatalogShortUrl(linkEntry?.code || '', { stripProtocol });
        const msg = buildPersonalizedMessage({
          channel: 'sms',
          rawTemplate: rawMessage,
          biz,
          currentUser,
          autoVary: false,
          variationSeed,
          recipientIndex: idx,
          catalogLinkUrl: linkUrl,
        });
        return [
          biz._localMobile || biz.phone_normalized || '',
          biz.name || '',
          linkUrl,
          msg,
        ]
          .map(escapeCsvCell)
          .join(',');
      });

      const csvContent = '\uFEFF' + [header.map(escapeCsvCell).join(','), ...rows].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      a.href = url;
      a.download = `blackbook-sms-panel-${stamp}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(`فایل CSV برای ${validRecipients.length.toLocaleString('fa-IR')} نفر با لینک اختصاصی دانلود شد.`);
    } finally {
      setExportingCsv(false);
    }
  };

  const handleLaunchNativeOrWhatsApp = async () => {
    if (!currentBiz || !currentDraft.trim() || launchBlocked) return;

    try {
      if (nativeApp && autoSaveContact) {
        await ensureContactSavedInNativePhonebook({
          business: currentBiz,
          rawPhone: currentBiz._localMobile || currentBiz.phone_normalized,
          formatTemplate: currentUser?.vcard_format,
          contactSuffix: currentUser?.contact_suffix,
        }).catch(() => {});
      }
      if (channel === 'sms') {
        await launchNativeSms({
          rawPhone: currentBiz._localMobile || currentBiz.phone_normalized,
          message: currentDraft.trim(),
        });
      } else if (nativeApp) {
        await launchNativeMessenger({
          key: 'whatsapp',
          intlPhone: currentBiz._intlPhone,
          rawPhone: currentBiz.phone_normalized,
          message: currentDraft.trim(),
        });
      } else {
        const url = `https://wa.me/${currentBiz._intlPhone}?text=${encodeURIComponent(
          currentDraft.trim()
        )}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      setOpenedCurrent(true);
    } catch (err) {
      showToast(err?.message || 'خطا در باز کردن اپلیکیشن پیام.');
    }
  };

  const handleOpenGoogleMessagesWeb = () => {
    if (!currentBiz || launchBlocked) return;
    copyToClipboardSync(currentDraft.trim());
    window.open('https://messages.google.com/web/conversations/new', '_blank', 'noopener,noreferrer');
    setOpenedCurrent(true);
    showToast('متن پیامک کپی شد — در صفحه پیامک وب شماره را وارد و متن را Paste کنید.');
  };

  const advanceQueue = (withCooldown = true, nextSentCount = sentIds.length) => {
    if (queueIndex + 1 >= validRecipients.length) {
      setPhase('done');
      setCooldownSec(0);
      setCooldownTotal(0);
      setCooldownEndsAt(0);
      setIsBatchBreak(false);
      return;
    }
    setQueueIndex((prev) => prev + 1);
    if (withCooldown) {
      const batchSize = channel === 'sms' ? SMS_BATCH_SIZE : WA_BATCH_SIZE;
      const batchBreak = channel === 'sms' ? SMS_BATCH_BREAK_SEC : WA_BATCH_BREAK_SEC;
      const shouldBreak = nextSentCount > 0 && nextSentCount % batchSize === 0;
      const wait = shouldBreak ? batchBreak : pickRandomInt(delayPreset.min, delayPreset.max);
      setIsBatchBreak(shouldBreak);
      setCooldownTotal(wait);
      setCooldownSec(wait);
      setCooldownEndsAt(Date.now() + wait * 1000);
    } else {
      setIsBatchBreak(false);
      setCooldownTotal(0);
      setCooldownSec(0);
      setCooldownEndsAt(0);
    }
  };

  const handleConfirmSentAndNext = () => {
    if (!currentBiz) return;
    const now = Date.now();
    if (now - confirmLockRef.current < 350) return;
    confirmLockRef.current = now;

    if (autoLog) {
      const nextFollowup = followupConfig.days
        ? addBusinessDays(new Date(), followupConfig.days).toISOString()
        : null;

      let summaryText = '';
      if (channel === 'sms') {
        const code = shortLinksByBizId[String(currentBiz.id)]?.code;
        summaryText = code
          ? `ارسال پیامک کاتالوگ تعاملی (/c/${code})`
          : 'ارسال پیامک کاتالوگ تعاملی';
      } else {
        const selectedTpl = templates.find((t) => t.id === selectedTemplateId);
        const shortSnippet = currentDraft.replace(/\s+/g, ' ').slice(0, 70);
        summaryText = selectedTpl
          ? `ارسال گروهی واتساپ (${selectedTpl.title})`
          : `ارسال گروهی واتساپ: ${shortSnippet}`;
      }

      enqueueInteractionLog({
        businessId: currentBiz.id,
        businessName: currentBiz.name || currentBiz.phone_normalized || '',
        userId: currentUser?.id ?? null,
        payload: {
          contact_id: currentBiz.contacts?.[0]?.id || null,
          status: 'answered',
          summary: summaryText,
          next_followup_at: nextFollowup,
          clear_followup: !nextFollowup,
        },
        source: channel === 'sms' ? 'bulk_sms' : 'bulk_whatsapp',
      });
    }

    const nextSentCount = sentIds.length + 1;
    setSentIds((prev) => [...prev, currentBiz.id]);
    if (channel === 'sms') {
      const updated = recordTimestamp(SMS_DAILY_STORAGE_KEY, 24 * 60 * 60 * 1000);
      setSmsDailyCount(updated.length);
    } else {
      const updated = recordTimestamp(WA_HOURLY_STORAGE_KEY, 60 * 60 * 1000);
      setWaHourlyTimestamps(updated);
    }
    advanceQueue(true, nextSentCount);
    if (onLogged) {
      setTimeout(() => {
        try { onLogged(); } catch {}
      }, 650);
    }
  };

  const handleSkipCurrent = () => {
    if (!currentBiz) return;
    setSkippedIds((prev) => [...prev, currentBiz.id]);
    advanceQueue(false, sentIds.length);
  };

  const handleCopyCurrent = async () => {
    if (!currentDraft.trim()) return;
    const ok = await copyToClipboard(currentDraft.trim());
    if (ok) {
      setCopiedPreview(true);
      setTimeout(() => setCopiedPreview(false), 1800);
    }
  };

  const handleCopyCurrentPhone = async () => {
    const phone = currentBiz?._localMobile || currentBiz?.phone_normalized;
    if (!phone) return;
    const ok = await copyToClipboard(phone);
    if (ok) {
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1800);
    }
  };

  const projectedWaHourly = waHourlyCount + validRecipients.length;
  const projectedSmsDaily = smsDailyCount + validRecipients.length;

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950 flex flex-col h-[100dvh] w-screen">
      {/* Minimal Header */}
      <header className="flex items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-900/95 px-4 py-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-xl soft-pill-muted px-2.5 py-1 text-xs font-semibold shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            {channel === 'sms' ? 'صف ارسال پیامک کاتالوگ' : 'صف واتساپ محافظت‌شده'}
          </span>
          {phase === 'sending' && validRecipients.length > 0 && (
            <span className="text-xs font-semibold text-zinc-300 whitespace-nowrap">
              {(queueIndex + 1).toLocaleString('fa-IR')} از{' '}
              {validRecipients.length.toLocaleString('fa-IR')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {outbox.totalUnsynced > 0 && (
            <button
              type="button"
              onClick={() => flushInteractionOutbox({ forceRetryAll: true })}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] soft-pill-muted transition"
            >
              {outbox.isProcessing || outbox.syncingCount > 0 ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Cloud className="w-3 h-3" />
              )}
              صف ثبت: {outbox.totalUnsynced.toLocaleString('fa-IR')}
            </button>
          )}
          <span className="hidden sm:inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] soft-pill-muted">
            <Clock className="w-3 h-3 text-zinc-400" />
            {channel === 'sms'
              ? `امروز: ${smsDailyCount.toLocaleString('fa-IR')} / ${SAFE_SMS_DAILY_LIMIT.toLocaleString('fa-IR')}`
              : `ساعت اخیر: ${waHourlyCount.toLocaleString('fa-IR')} / ${SAFE_WA_HOURLY_LIMIT.toLocaleString('fa-IR')}`}
          </span>
          <button
            type="button"
            onClick={() => {
              if (sentIds.length > 0 && onLogged) onLogged();
              onClose();
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/75 hover:bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 transition"
          >
            <X className="w-4 h-4" />
            بستن
          </button>
        </div>
      </header>

      {/* Progress Strip */}
      {phase === 'sending' && validRecipients.length > 0 && (
        <div className="h-1 bg-zinc-900 w-full shrink-0">
          <div
            className={`h-full transition-all duration-300 ${
              channel === 'sms' ? 'bg-blue-500' : 'bg-emerald-500'
            }`}
            style={{
              width: `${Math.round(((queueIndex + 1) / validRecipients.length) * 100)}%`,
            }}
          />
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs text-zinc-100 shadow-2xl max-w-[90vw] text-center">
          {toast}
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-xl mx-auto space-y-4 pb-8">
          {phase === 'compose' && (
            <>
              {/* Clean Segmented Channel Switcher */}
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl soft-surface p-1.5">
                <button
                  type="button"
                  onClick={() => handleSwitchChannel('sms')}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 px-3 text-xs font-bold transition ${
                    channel === 'sms'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>پیامک + کاتالوگ آنلاین</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchChannel('whatsapp')}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 px-3 text-xs font-bold transition ${
                    channel === 'whatsapp'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>واتساپ (قفل ضدبن)</span>
                </button>
              </div>

              {/* Recipients Summary */}
              <div className="soft-surface rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-sm font-bold text-zinc-100">
                    {validRecipients.length.toLocaleString('fa-IR')} مخاطب آماده ارسال
                  </div>
                  <span className="text-[11px] px-2.5 py-0.5 rounded-full soft-pill-muted">
                    {channel === 'sms'
                      ? `ارسال امروز: ${smsDailyCount.toLocaleString('fa-IR')} از ${SAFE_SMS_DAILY_LIMIT.toLocaleString('fa-IR')}`
                      : `سقف ساعتی: ${waHourlyCount.toLocaleString('fa-IR')} از ${SAFE_WA_HOURLY_LIMIT.toLocaleString('fa-IR')}`}
                  </span>
                </div>

                {invalidRecipients.length > 0 && (
                  <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                    {invalidRecipients.length.toLocaleString('fa-IR')} مورد شماره موبایل معتبر ندارند و حذف شدند.
                  </p>
                )}

                {competitorRecipients.length > 0 && (
                  <div className="rounded-xl border border-rose-500/60 bg-rose-950/50 p-3 space-y-2 text-[11px] text-rose-100">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <strong>
                          {competitorRecipients.length.toLocaleString('fa-IR')} نفر نقش «رقیب» دارند:
                        </strong>{' '}
                        {competitorRecipients.map((c) => c.name || c.phone_normalized).join('، ')}
                      </div>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={competitorQueueConfirmed}
                        onChange={(e) => setCompetitorQueueConfirmed(e.target.checked)}
                        className="rounded border-rose-400 bg-zinc-950 text-rose-500"
                      />
                      با آگاهی از وجود رقیب در صف ادامه می‌دهم
                    </label>
                  </div>
                )}

                {channel === 'sms' && isDesktopBrowser && (
                  <div className="flex items-start gap-2 rounded-xl bg-zinc-950/60 border border-zinc-800 px-3 py-2 text-[11px] text-zinc-300 leading-relaxed">
                    <Smartphone className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <span>
                      روی کامپیوتر هستید: برای ارسال خودکار از سیم‌کارت گوشی، همین صفحه را روی <strong>موبایل</strong> باز کنید؛ یا روی کامپیوتر از دکمه <strong>دانلود CSV پنل پیامک</strong> / <strong>Google Messages Web</strong> استفاده کنید.
                    </span>
                  </div>
                )}

                {channel === 'sms' && !isDesktopBrowser && (
                  <div className="flex items-start gap-2 rounded-xl bg-zinc-950/60 border border-zinc-800 px-3 py-2 text-[11px] text-zinc-300 leading-relaxed">
                    <Globe className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <span>
                      برای هر مشتری یک لینک کوتاه اختصاصی (<span className="font-mono" dir="ltr">example.com/c/xxxxxx</span>) ساخته می‌شود و کلیک‌های هر نفر زنده در <strong>رادار لیدهای داغ</strong> ثبت می‌گردد.
                    </span>
                  </div>
                )}

                {channel === 'whatsapp' && waHardLocked && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-[11px] text-rose-200 leading-relaxed">
                    <Lock className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      سقف {SAFE_WA_HOURLY_LIMIT.toLocaleString('fa-IR')} ارسال ساعتی واتساپ پر شده و تا {waUnlockMinutes.toLocaleString('fa-IR')} دقیقه دیگر قفل است.
                    </span>
                  </div>
                )}

                {channel === 'whatsapp' && !waHardLocked && (coldRecipientsCount > 0 || projectedWaHourly > SAFE_WA_HOURLY_LIMIT) && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {coldRecipientsCount > 0
                        ? `${coldRecipientsCount.toLocaleString('fa-IR')} نفر مخاطب سرد هستند — در پیام اول واتساپ لینک نفرستید (یا از تب پیامک استفاده کنید).`
                        : `سیستم پس از ${SAFE_WA_HOURLY_LIMIT.toLocaleString('fa-IR')} ارسال در ۱ ساعت، صف واتساپ را خودکار قفل می‌کند.`}
                    </span>
                  </div>
                )}

                {channel === 'sms' && projectedSmsDaily > SAFE_SMS_DAILY_LIMIT && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      تعداد ارسال امروز از {SAFE_SMS_DAILY_LIMIT.toLocaleString('fa-IR')} پیامک سیم‌کارت بیشتر می‌شود؛ برای حجم بالاتر از خروجی CSV پنل پیامک استفاده کنید.
                    </span>
                  </div>
                )}
              </div>

              {/* Templates & Composer */}
              <div className="soft-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-200">
                    {channel === 'sms' ? 'قالب‌های پیامک' : 'قالب پیام واتساپ'}
                  </span>
                  {onOpenTemplateManager && (
                    <button
                      type="button"
                      onClick={onOpenTemplateManager}
                      className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      مدیریت قالب‌ها
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(channel === 'sms' ? SMS_BUILTIN_TEMPLATES : templates).map((tpl) => {
                    const active = selectedTemplateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setSelectedTemplateId(tpl.id);
                          setRawMessage(tpl.body || '');
                        }}
                        className={`rounded-xl px-2.5 py-1.5 text-xs border transition ${
                          active
                            ? 'border-blue-500/60 bg-blue-500/15 text-blue-200 font-semibold'
                            : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {tpl.title}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] text-zinc-400">متن پیام</span>
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => insertSnippet('{contact_name}')}
                        className="text-[10px] px-2 py-0.5 rounded-lg soft-pill-muted hover:text-zinc-100"
                      >
                        + نام مخاطب
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('{سلام|درود|وقت بخیر}')}
                        className="text-[10px] px-2 py-0.5 rounded-lg soft-pill-muted hover:text-zinc-100"
                      >
                        + تنوع سلام
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('{catalog_link}')}
                        className="text-[10px] px-2 py-0.5 rounded-lg soft-pill-muted text-blue-300"
                      >
                        + لینک اختصاصی
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={rawMessage}
                    onChange={(e) => setRawMessage(e.target.value)}
                    placeholder="متن پیام را بنویسید..."
                    className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/75 p-3 text-xs text-zinc-100 leading-relaxed focus:border-blue-500 focus:outline-none"
                  />

                  <label className="flex items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoIncludeCatalogLink}
                      onChange={(e) => setAutoIncludeCatalogLink(e.target.checked)}
                      className="rounded border-blue-400/60 bg-zinc-950 text-blue-500"
                    />
                    <Globe className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                    <span className="font-medium">
                      ساخت و درج خودکار لینک اختصاصی رادار برای همه پیام‌ها (فعال پیش‌فرض)
                    </span>
                  </label>

                  {channel === 'sms' ? (
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                      <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={stripProtocol}
                          onChange={(e) => setStripProtocol(e.target.checked)}
                          className="rounded border-zinc-700 bg-zinc-900 text-blue-500"
                        />
                        <span>حذف https:// از لینک</span>
                      </label>
                      <span className="soft-pill-muted px-2 py-0.5 rounded-lg text-[10.5px]">
                        {sampleSmsMetrics.chars.toLocaleString('fa-IR')} کاراکتر •{' '}
                        {sampleSmsMetrics.pages.toLocaleString('fa-IR')} صفحه پیامک
                      </span>
                    </div>
                  ) : (
                    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoVary}
                        onChange={(e) => setAutoVary(e.target.checked)}
                        className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                      />
                      <Shuffle className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span>تنوع خودکار سلام و جمله پایانی برای هر مشتری</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Realistic SMS / Message Preview Bubble */}
              {samplePreview && (
                <div className="soft-surface rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-400">
                      پیش‌نمایش پیام برای «{validRecipients[0]?.name || 'مشتری اول'}»
                    </span>
                    <button
                      type="button"
                      onClick={() => setVariationSeed((s) => s + 1)}
                      className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
                    >
                      <RefreshCw className="w-3 h-3" />
                      تنوع بعدی
                    </button>
                  </div>
                  <div className="rounded-2xl rounded-tr-sm bg-blue-600/15 border border-blue-500/25 p-3.5 text-xs text-zinc-100 whitespace-pre-wrap leading-7">
                    {samplePreview}
                  </div>
                </div>
              )}

              {/* Timing Settings */}
              <div className="soft-surface rounded-2xl p-4 space-y-3.5">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-zinc-200">فاصله زمانی ضدبن بین ارسال‌ها</div>
                  <div className={`grid gap-2 ${activeDelayPresets.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {activeDelayPresets.map((p) => {
                      const active = delayPresetKey === p.key;
                      return (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => setDelayPresetKey(p.key)}
                          className={`rounded-xl border p-2.5 text-center transition ${
                            active
                              ? 'border-blue-500/60 bg-blue-500/15 text-blue-200'
                              : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700'
                          }`}
                        >
                          <div className="text-xs font-semibold">{p.label}</div>
                          <div className="text-[10px] opacity-80 mt-0.5">{p.rangeLabel}</div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-zinc-500">{delayPreset.desc}</p>
                </div>

                <div className="border-t border-zinc-800/70 pt-3 space-y-2">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoLog}
                      onChange={(e) => setAutoLog(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-blue-500"
                    />
                    ثبت خودکار گزارش در پرونده مشتری
                  </label>
                  {nativeApp && (
                    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none pt-1">
                      <input
                        type="checkbox"
                        checked={autoSaveContact}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setAutoSaveContact(val);
                          setAutoSaveContactPref(val);
                        }}
                        className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                      />
                      ذخیره خودکار مخاطب در گوشی قبل از ارسال (با فرمت CRM، بدون تکرار)
                    </label>
                  )}
                  {autoLog && (
                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                      <span className="text-[11px] text-zinc-400">پیگیری بعدی:</span>
                      {FOLLOWUP_OPTIONS.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setFollowupKey(opt.key)}
                          className={`rounded-lg px-2 py-1 text-[11px] border transition ${
                            followupKey === opt.key
                              ? 'border-blue-500/50 bg-blue-500/20 text-blue-200 font-medium'
                              : 'border-zinc-800 bg-zinc-950/70 text-zinc-400'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Start & CSV Export CTAs */}
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={
                    creatingLinks ||
                    validRecipients.length === 0 ||
                    !rawMessage.trim() ||
                    (competitorRecipients.length > 0 && !competitorQueueConfirmed) ||
                    (channel === 'whatsapp' && waHardLocked)
                  }
                  onClick={handleStartQueue}
                  className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl disabled:opacity-40 py-3.5 px-4 text-sm font-bold text-white shadow-lg transition ${
                    channel === 'sms'
                      ? 'bg-blue-600 hover:bg-blue-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
                >
                  {creatingLinks ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {creatingLinks
                    ? 'در حال ساخت لینک‌های اختصاصی...'
                    : channel === 'sms'
                    ? `شروع صف پیامک برای ${validRecipients.length.toLocaleString('fa-IR')} نفر`
                    : `شروع صف واتساپ برای ${validRecipients.length.toLocaleString('fa-IR')} نفر`}
                </button>

                {channel === 'sms' && (
                  <button
                    type="button"
                    disabled={
                      exportingCsv ||
                      validRecipients.length === 0 ||
                      !rawMessage.trim() ||
                      (competitorRecipients.length > 0 && !competitorQueueConfirmed)
                    }
                    onClick={handleExportSmsCsv}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-zinc-700/80 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 py-2.5 px-4 text-xs font-semibold text-zinc-200 transition"
                  >
                    {exportingCsv ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4 text-blue-400" />
                    )}
                    دانلود CSV آماده برای پنل پیامک (با لینک یکتا برای هر نفر)
                  </button>
                )}
              </div>
            </>
          )}

          {phase === 'sending' && currentBiz && (
            <>
              {/* Competitor Alert */}
              {currentBiz.customer_role === 'competitor' && (
                <div className="rounded-2xl border-2 border-rose-500/80 bg-rose-950/60 p-3.5 space-y-2 text-xs text-rose-100">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <strong>اخطار: این مخاطب نقش «رقیب» دارد!</strong>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold">
                    <input
                      type="checkbox"
                      checked={competitorCurrentConfirmed}
                      onChange={(e) => setCompetitorCurrentConfirmed(e.target.checked)}
                      className="rounded border-rose-400 bg-zinc-950 text-rose-500"
                    />
                    بله، اجازه ارسال به این رقیب داده شود
                  </label>
                </div>
              )}

              {/* Cold Contact Link Shield (WhatsApp Only) */}
              {currentHasColdLinkRisk && (
                <div className="rounded-2xl border border-amber-500/60 bg-amber-950/40 p-3.5 space-y-2.5 text-xs text-amber-100">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <strong>سپر ضدبن: لینک در پیام اول واتساپ به مخاطب سرد!</strong>
                      <div className="text-[11px] text-amber-200/85 mt-0.5">
                        بهتر است لینک را حذف کنید و فقط بعد از پاسخ مشتری بفرستید.
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setCurrentDraft((prev) => stripUrlsFromMessage(prev))}
                      className="rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-zinc-950 transition"
                    >
                      حذف خودکار لینک
                    </button>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={coldLinkConfirmed}
                        onChange={(e) => setColdLinkConfirmed(e.target.checked)}
                        className="rounded border-amber-400 bg-zinc-950 text-amber-500"
                      />
                      با پذیرش ریسک ارسال شود
                    </label>
                  </div>
                </div>
              )}

              {/* WhatsApp Hard Hourly Lock Banner */}
              {waHardLocked && (
                <div className="rounded-2xl border border-rose-500/50 bg-rose-950/50 p-4 space-y-1 text-xs text-rose-200">
                  <div className="inline-flex items-center gap-2 font-bold">
                    <Lock className="w-4 h-4 text-rose-400" />
                    قفل ساعتی واتساپ فعال شد ({waUnlockMinutes.toLocaleString('fa-IR')} دقیقه دیگر باز می‌شود)
                  </div>
                </div>
              )}

              {/* Current Recipient Card */}
              <div className="soft-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-base font-bold text-zinc-100 break-words">
                      {currentBiz.name || 'مشتری بدون نام'}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-300" dir="ltr">
                        <Phone className="w-3.5 h-3.5 text-blue-400" />
                        {currentBiz._localMobile || currentBiz.phone_normalized}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyCurrentPhone}
                        className="text-[10px] px-2 py-0.5 rounded-md soft-pill-muted hover:text-zinc-100 transition"
                      >
                        {copiedPhone ? 'کپی شد ✓' : 'کپی شماره'}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0 text-[11px]">
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                      ارسال‌شده: {sentIds.length.toLocaleString('fa-IR')}
                    </span>
                    {skippedIds.length > 0 && (
                      <span className="px-2 py-0.5 rounded-lg soft-pill-muted">
                        ردشده: {skippedIds.length.toLocaleString('fa-IR')}
                      </span>
                    )}
                  </div>
                </div>

                {/* Editable Draft */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-400">
                      متن اختصاصی
                      {channel === 'sms' && (
                        <>
                          {' '}• {currentSmsMetrics.chars.toLocaleString('fa-IR')} کاراکتر (
                          {currentSmsMetrics.pages.toLocaleString('fa-IR')} صفحه)
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCurrent}
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-zinc-100"
                    >
                      {copiedPreview ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          کپی شد
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          کپی متن
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={currentDraft}
                    onChange={(e) => setCurrentDraft(e.target.value)}
                    className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/75 p-3 text-xs text-zinc-100 leading-relaxed focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Mandatory Anti-Ban Cooldown Banner */}
              {cooldownSec > 0 && (
                <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-200">
                      <Clock className="w-4 h-4 text-amber-400 animate-pulse" />
                      {isBatchBreak
                        ? `استراحت بین دسته‌ها: ${cooldownSec.toLocaleString('fa-IR')} ثانیه`
                        : `مکث ضدبن: ${cooldownSec.toLocaleString('fa-IR')} ثانیه تا ارسال بعدی`}
                    </div>
                    <span className="text-[10px] text-amber-300 px-2 py-0.5 rounded bg-amber-500/15">
                      اجباری
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-900 overflow-hidden">
                    <div
                      className="h-full bg-amber-400 transition-all duration-300"
                      style={{
                        width: `${
                          cooldownTotal > 0
                            ? Math.round(((cooldownTotal - cooldownSec) / cooldownTotal) * 100)
                            : 100
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Primary Launch Action — Native <a href="sms:..."> on Mobile Web so Chrome NEVER blocks it! */}
              <div className="space-y-2.5">
                {channel === 'sms' && !nativeApp && !isDesktopBrowser ? (
                  <a
                    href={launchBlocked ? undefined : currentSmsHref}
                    onClick={(e) => {
                      if (launchBlocked || !currentSmsHref) {
                        e.preventDefault();
                        return;
                      }
                      // Synchronous clipboard backup WITHOUT preventing default navigation
                      copyToClipboardSync(currentDraft.trim());
                      setOpenedCurrent(true);
                    }}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl py-3.5 px-4 text-sm font-bold text-white shadow-lg transition ${
                      launchBlocked
                        ? 'bg-blue-600/40 pointer-events-none opacity-50'
                        : 'bg-blue-600 hover:bg-blue-500'
                    }`}
                  >
                    <MessageSquare className="w-5 h-5" />
                    {cooldownSec > 0
                      ? `صبر کنید (${cooldownSec.toLocaleString('fa-IR')} ثانیه)...`
                      : openedCurrent
                      ? 'باز کردن مجدد در صفحه پیامک گوشی'
                      : '۱. باز کردن مستقیم در صفحه پیامک گوشی'}
                  </a>
                ) : channel === 'sms' && isDesktopBrowser ? (
                  <div className="soft-surface rounded-2xl p-3 space-y-2">
                    <div className="text-[11px] text-zinc-400 text-center">
                      مرورگر کامپیوتر اپلیکیشن پیامک سیم‌کارت ندارد — از پیامک وب یا کپی سریع استفاده کنید:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={launchBlocked}
                        onClick={handleOpenGoogleMessagesWeb}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 py-2.5 px-3 text-xs font-bold text-white transition"
                      >
                        <ExternalLink className="w-4 h-4" />
                        کپی متن + باز کردن Messages Web
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyCurrent}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950/70 hover:bg-zinc-800 py-2.5 px-3 text-xs font-semibold text-zinc-200 transition"
                      >
                        {copiedPreview ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        {copiedPreview ? 'متن کپی شد' : 'کپی متن پیامک'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={launchBlocked}
                    onClick={handleLaunchNativeOrWhatsApp}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl disabled:opacity-40 py-3.5 px-4 text-sm font-bold text-white shadow-lg transition ${
                      channel === 'sms'
                        ? 'bg-blue-600 hover:bg-blue-500'
                        : 'bg-emerald-600 hover:bg-emerald-500'
                    }`}
                  >
                    {channel === 'sms' ? (
                      <MessageSquare className="w-5 h-5" />
                    ) : (
                      <MessageCircle className="w-5 h-5" />
                    )}
                    {cooldownSec > 0
                      ? `صبر کنید (${cooldownSec.toLocaleString('fa-IR')} ثانیه)...`
                      : waHardLocked
                      ? `قفل ساعتی (${waUnlockMinutes.toLocaleString('fa-IR')} دقیقه)`
                      : openedCurrent
                      ? channel === 'sms'
                        ? 'باز کردن مجدد در صفحه پیامک گوشی'
                        : 'باز کردن مجدد در واتساپ'
                      : channel === 'sms'
                      ? '۱. باز کردن مستقیم در صفحه پیامک گوشی'
                      : '۱. باز کردن در واتساپ'}
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleConfirmSentAndNext}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-3 px-3 text-xs font-bold transition ${
                      openedCurrent
                        ? 'border-blue-500/60 bg-blue-600 hover:bg-blue-500 text-white shadow-md'
                        : 'border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    ۲. ارسال شد ← نفر بعدی
                  </button>

                  <button
                    type="button"
                    onClick={handleSkipCurrent}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/75 hover:bg-zinc-900 py-3 px-3 text-xs font-medium text-zinc-400 hover:text-zinc-200 transition"
                  >
                    <SkipForward className="w-4 h-4" />
                    رد کردن این نفر
                  </button>
                </div>
              </div>
            </>
          )}

          {phase === 'done' && (
            <div className="soft-surface rounded-3xl p-6 sm:p-8 text-center space-y-4 mt-6">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
              <h3 className="text-lg font-bold text-zinc-100">صف ارسال با موفقیت تمام شد</h3>
              <p className="text-xs text-zinc-300 leading-relaxed">
                برای{' '}
                <strong className="text-emerald-300">
                  {sentIds.length.toLocaleString('fa-IR')} مشتری
                </strong>{' '}
                پیام ارسال شد
                {skippedIds.length > 0
                  ? ` و ${skippedIds.length.toLocaleString('fa-IR')} نفر رد شدند.`
                  : '.'}
              </p>

              {outbox.totalUnsynced > 0 && (
                <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-right space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-200">
                      {outbox.activeCount.toLocaleString('fa-IR')} گزارش در صف ثبت روی سرور
                    </span>
                    <button
                      type="button"
                      onClick={retryFailedOutboxItems}
                      className="rounded-lg bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100"
                    >
                      تلاش مجدد
                    </button>
                  </div>
                  {outbox.failedCount > 0 &&
                    outbox.items
                      .filter((it) => it.status === 'failed_permanent')
                      .map((it) => (
                        <div
                          key={it.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-zinc-950/70 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate text-zinc-200">{it.businessName}</span>
                          <button
                            type="button"
                            onClick={() => dismissOutboxItem(it.id)}
                            className="p-1 text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  if (sentIds.length > 0 && onLogged) onLogged();
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-6 py-2.5 text-xs font-bold text-white transition"
              >
                بازگشت به لیست
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
