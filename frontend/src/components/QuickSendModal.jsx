import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Send,
  Copy,
  Check,
  MessageCircle,
  Settings2,
  Share2,
  ExternalLink,
  AlertTriangle,
  MessageSquare,
  Globe,
} from 'lucide-react';
import {
  bulkCreateCatalogLinks,
  getPublicCatalogShortUrl,
} from '../api';
import { logInteractionSafe } from '../utils/interactionOutbox';
import {
  toInternationalIranMobile,
  copyToClipboard,
  copyToClipboardSync,
} from '../utils/format';
import { isMobileDevice, isAndroid } from '../utils/device';
import {
  isNativePlatform,
  copyTextNativeOrWeb,
  launchNativeMessenger,
  launchNativeSms,
  buildSmsHref,
  shareNativeMessageAndFiles,
  getAutoSaveContactPref,
  setAutoSaveContactPref,
  ensureContactSavedInNativePhonebook,
} from '../utils/native';

function extractMessengerUsernames(target, business) {
  const result = { eitaa: null, bale: null, rubika: null };
  const sources = [
    target?.eitaa_id,
    target?.bale_id,
    target?.rubika_id,
    ...Object.entries(business?.extra_data || {}).flatMap(([k, v]) => [k, v]),
    business?.source,
  ].filter(Boolean);

  for (const raw of sources) {
    const str = String(raw).trim();
    const eitaaUrl = str.match(/(?:https?:\/\/)?(?:www\.)?eitaa\.com\/([A-Za-z0-9_]{3,})/i);
    if (eitaaUrl && !result.eitaa) result.eitaa = eitaaUrl[1];
    const baleUrl = str.match(/(?:https?:\/\/)?(?:www\.)?ble\.ir\/([A-Za-z0-9_]{3,})/i);
    if (baleUrl && !result.bale) result.bale = baleUrl[1];
    const rubikaUrl = str.match(/(?:https?:\/\/)?(?:www\.)?rubika\.ir\/([A-Za-z0-9_]{3,})/i);
    if (rubikaUrl && !result.rubika) result.rubika = rubikaUrl[1];
  }

  for (const [k, v] of Object.entries(business?.extra_data || {})) {
    const keyLower = String(k).toLowerCase();
    const val = String(v || '').trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{3,64}$/.test(val)) continue;
    if ((keyLower.includes('ایتا') || keyLower.includes('eitaa')) && !result.eitaa) result.eitaa = val;
    if ((keyLower.includes('بله') || keyLower.includes('bale')) && !result.bale) result.bale = val;
    if ((keyLower.includes('روبیکا') || keyLower.includes('rubika')) && !result.rubika) result.rubika = val;
  }

  return result;
}

const ANDROID_MESSENGER_INTENTS = {
  eitaa: {
    label: 'ایتا',
    host: 'eitaa.com',
    pkg: 'ir.eitaa.messenger',
    webUrl: 'https://web.eitaa.com/',
    usernameBase: 'https://eitaa.com/',
    cls: 'bg-amber-600 hover:bg-amber-500',
  },
  bale: {
    label: 'بله',
    host: 'ble.ir',
    pkg: 'ir.nasim',
    webUrl: 'https://web.bale.ai/',
    usernameBase: 'https://ble.ir/',
    cls: 'bg-teal-600 hover:bg-teal-500',
  },
  rubika: {
    label: 'روبیکا',
    host: 'rubika.ir',
    pkg: 'app.rbmain.a',
    webUrl: 'https://web.rubika.ir/',
    usernameBase: 'https://rubika.ir/',
    cls: 'bg-indigo-600 hover:bg-indigo-500',
  },
};

function buildAndroidIntentUrl(cfg, username) {
  if (username) {
    const clean = encodeURIComponent(String(username).replace(/^@/, ''));
    const fallback = encodeURIComponent(`${cfg.usernameBase}${clean}`);
    return `intent://${cfg.host}/${clean}#Intent;scheme=https;package=${cfg.pkg};S.browser_fallback_url=${fallback};end`;
  }
  const fallback = encodeURIComponent(cfg.webUrl);
  return `intent://${cfg.host}/#Intent;scheme=https;package=${cfg.pkg};S.browser_fallback_url=${fallback};end`;
}

function dedupConsecutivePhrase(str, phrase) {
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
}

const AUTO_CATALOG_LINK_PREF_KEY = 'blackbook_auto_catalog_link_v1';

function getAutoCatalogLinkPref() {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(AUTO_CATALOG_LINK_PREF_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

function setAutoCatalogLinkPref(enabled) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUTO_CATALOG_LINK_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

function applyCatalogLinkToText(baseText, shortUrl) {
  const clean = String(baseText || '').trim();
  const url = String(shortUrl || '').trim();
  if (!url) return clean;
  if (clean.includes('{catalog_link}')) {
    return clean.split('{catalog_link}').join(url);
  }
  if (clean.includes(url) || /https?:\/\/(?:www\.)?example\.com\/c\/[a-z0-9]{4,}/i.test(clean)) {
    return clean;
  }
  return clean ? `${clean}\n${url}` : url;
}

function stripCatalogLinkFromText(text, shortUrl) {
  let out = String(text || '');
  if (shortUrl) {
    out = out.split(shortUrl).join('');
  }
  out = out
    .replace(/https?:\/\/(?:www\.)?(?:crm\.)?example\.com(?:\/c\/[a-z0-9]*)?/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out;
}

function renderTemplateBody(rawBody, { contactName, businessName, userName, userPhone, catalogLink = '' }) {
  const cName = contactName || 'همکار گرامی';
  const bName = businessName || 'مجموعه شما';
  let out = (rawBody || '')
    .split('{contact_name}').join(cName)
    .split('{business_name}').join(bName)
    .split('{user_name}').join(userName || 'تیم فروش')
    .split('{user_phone}').join(userPhone || '');
  if (catalogLink) {
    out = out.split('{catalog_link}').join(catalogLink);
  }
  out = dedupConsecutivePhrase(out, cName);
  out = dedupConsecutivePhrase(out, bName);
  return out;
}

export default function QuickSendModal({
  isOpen,
  onClose,
  target,
  business,
  currentUser,
  templates = [],
  onOpenTemplateManager,
  onLogged,
}) {
  const [selectedTemplateId, setSelectedTemplateId] = useState(null);
  const [message, setMessage] = useState('');
  const [autoLog, setAutoLog] = useState(true);
  const [toast, setToast] = useState(null);
  const [copiedOnly, setCopiedOnly] = useState(false);
  const [sending, setSending] = useState(false);
  const [sharingText, setSharingText] = useState(false);
  const [competitorConfirmed, setCompetitorConfirmed] = useState(false);
  const [insertingCatalogLink, setInsertingCatalogLink] = useState(false);
  const [autoCatalogLink, setAutoCatalogLink] = useState(() => getAutoCatalogLinkPref());
  const [trackedCatalogUrl, setTrackedCatalogUrl] = useState('');
  const catalogLinkCacheRef = useRef({});
  const [autoSaveContact, setAutoSaveContact] = useState(() => getAutoSaveContactPref());

  const isCompetitor = business?.customer_role === 'competitor';
  const sendBlockedByCompetitor = isCompetitor && !competitorConfirmed;

  const intlPhone = useMemo(() => toInternationalIranMobile(target?.phone), [target?.phone]);
  const localMobile = useMemo(() => (intlPhone ? `0${intlPhone.slice(2)}` : ''), [intlPhone]);
  const nativeApp = useMemo(() => isNativePlatform(), []);
  const mobileDevice = useMemo(() => isMobileDevice(), []);
  const androidDevice = useMemo(() => isAndroid(), []);
  const messengerUsernames = useMemo(
    () => extractMessengerUsernames(target, business),
    [target, business]
  );

  const contextVars = useMemo(
    () => ({
      contactName: (target?.contactName || '').trim() || 'همکار گرامی',
      businessName: (business?.name || '').trim() || 'مجموعه شما',
      userName: (currentUser?.full_name || currentUser?.username || '').trim() || 'تیم فروش',
      userPhone: (currentUser?.phone || '').trim(),
    }),
    [target?.contactName, business?.name, currentUser]
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setToast(null);
    setCopiedOnly(false);
    setCompetitorConfirmed(false);
    setAutoSaveContact(getAutoSaveContactPref());
    const wantAutoLink = getAutoCatalogLinkPref();
    setAutoCatalogLink(wantAutoLink);

    const bizIdNum = business?.id ? Number(business.id) : 0;
    const cachedUrl = bizIdNum > 0 ? catalogLinkCacheRef.current[String(bizIdNum)] || '' : '';
    setTrackedCatalogUrl(cachedUrl);

    let baseText = '';
    if (templates.length > 0) {
      const first = templates[0];
      setSelectedTemplateId(first.id);
      baseText = renderTemplateBody(first.body, { ...contextVars, catalogLink: cachedUrl });
    } else {
      setSelectedTemplateId(null);
      baseText = `سلام ${contextVars.contactName} عزیز، وقتتون بخیر.`;
    }
    setMessage(wantAutoLink && cachedUrl ? applyCatalogLinkToText(baseText, cachedUrl) : baseText);

    if (wantAutoLink && !cachedUrl) {
      setInsertingCatalogLink(true);
      (async () => {
        let resolvedUrl = getPublicCatalogShortUrl('');
        try {
          if (bizIdNum > 0) {
            const res = await bulkCreateCatalogLinks({
              businessIds: [bizIdNum],
              campaignLabel: 'ارسال تکی سریع',
            });
            const code = res?.links?.[String(bizIdNum)]?.code;
            if (code) {
              resolvedUrl = getPublicCatalogShortUrl(code);
              catalogLinkCacheRef.current[String(bizIdNum)] = resolvedUrl;
            }
          }
        } catch {
          // fallback to general catalog URL
        }
        if (cancelled) return;
        setTrackedCatalogUrl(resolvedUrl);
        setInsertingCatalogLink(false);
        setMessage((prev) => applyCatalogLinkToText(prev, resolvedUrl));
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, templates, contextVars, business?.id]);

  const finalMessage = useMemo(() => message.trim(), [message]);

  const smsHref = useMemo(() => {
    if (!localMobile || !finalMessage) return '';
    return buildSmsHref(localMobile, finalMessage);
  }, [localMobile, finalMessage]);

  if (!isOpen || !target) return null;

  const handleSelectTemplate = (tpl) => {
    setSelectedTemplateId(tpl.id);
    const rendered = renderTemplateBody(tpl.body, {
      ...contextVars,
      catalogLink: autoCatalogLink ? trackedCatalogUrl : '',
    });
    setMessage(autoCatalogLink && trackedCatalogUrl ? applyCatalogLinkToText(rendered, trackedCatalogUrl) : rendered);
  };

  const handleToggleAutoCatalogLink = async (checked) => {
    setAutoCatalogLink(checked);
    setAutoCatalogLinkPref(checked);
    if (!checked) {
      setMessage((prev) => stripCatalogLinkFromText(prev, trackedCatalogUrl));
      return;
    }
    if (trackedCatalogUrl) {
      setMessage((prev) => applyCatalogLinkToText(prev, trackedCatalogUrl));
      return;
    }
    await handleInsertTrackedCatalogLink();
  };

  const showToast = (text) => {
    setToast(text);
    setTimeout(() => setToast(null), 3500);
  };

  const maybeLogInteraction = async (channelLabel) => {
    if (!autoLog || !business?.id || !finalMessage) return;
    const selectedTpl = templates.find((t) => t.id === selectedTemplateId);
    const shortSnippet = finalMessage.replace(/\s+/g, ' ').slice(0, 70);
    const summaryText = selectedTpl
      ? `ارسال پیام در ${channelLabel} (${selectedTpl.title})`
      : `ارسال پیام در ${channelLabel}: ${shortSnippet}`;

    try {
      await logInteractionSafe({
        businessId: business.id,
        businessName: business.name || '',
        source: 'quick_send',
        createdByName: currentUser?.full_name || currentUser?.username || '',
        payload: {
          contact_id: target.contactId || null,
          status: 'answered',
          summary: summaryText,
          next_followup_at: null,
          clear_followup: channelLabel === 'پیامک' || /example\.com|\/c\//i.test(finalMessage),
        },
      });
      if (onLogged) onLogged();
    } catch {
      // نباید مانع باز شدن پیام‌رسان شود
    }
  };

  const maybeAutoSaveNativeContact = async () => {
    if (!nativeApp || !autoSaveContact) return null;
    const bizObj =
      business ||
      (target?.phone ? { name: target.contactName || '', phone_normalized: target.phone } : null);
    if (!bizObj) return null;
    const singleContact =
      target?.contactId && Array.isArray(business?.contacts)
        ? business.contacts.find((c) => c.id === target.contactId) || null
        : null;
    return await ensureContactSavedInNativePhonebook({
      business: bizObj,
      singleContact,
      rawPhone: target?.phone || '',
      formatTemplate: currentUser?.vcard_format,
      contactSuffix: currentUser?.contact_suffix,
    });
  };

  const handleWhatsApp = async () => {
    if (!intlPhone || !finalMessage) return;
    setSending(true);
    try {
      if (nativeApp) {
        await maybeAutoSaveNativeContact();
        await launchNativeMessenger({
          key: 'whatsapp',
          intlPhone,
          rawPhone: target?.phone,
          message: finalMessage,
        });
      } else {
        const url = `https://wa.me/${intlPhone}?text=${encodeURIComponent(finalMessage)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      await maybeLogInteraction('واتساپ');
    } catch (err) {
      showToast(err?.message || 'خطا در باز کردن واتساپ.');
    } finally {
      setSending(false);
    }
  };

  const handleInsertTrackedCatalogLink = async () => {
    if (insertingCatalogLink) return;
    setInsertingCatalogLink(true);
    try {
      let shortUrl = getPublicCatalogShortUrl('');
      if (business?.id) {
        const res = await bulkCreateCatalogLinks({
          businessIds: [Number(business.id)],
          campaignLabel: 'ارسال تکی سریع',
        });
        const code = res?.links?.[String(business.id)]?.code;
        if (code) {
          shortUrl = getPublicCatalogShortUrl(code);
          catalogLinkCacheRef.current[String(business.id)] = shortUrl;
        }
      }
      setTrackedCatalogUrl(shortUrl);
      setMessage((prev) => applyCatalogLinkToText(prev, shortUrl));
      showToast('لینک اختصاصی کاتالوگ (قابل ردیابی در رادار) اضافه شد.');
    } catch {
      const fallback = getPublicCatalogShortUrl('');
      setMessage((prev) => ((prev || '').trim() ? `${prev.trim()}\n${fallback}` : fallback));
      showToast('لینک کاتالوگ آنلاین اضافه شد.');
    } finally {
      setInsertingCatalogLink(false);
    }
  };

  const handleSmsNativeOrDesktop = async () => {
    if (!localMobile || !finalMessage) return;
    setSending(true);
    try {
      if (nativeApp) {
        await maybeAutoSaveNativeContact();
        await launchNativeSms({ rawPhone: localMobile, message: finalMessage });
        await maybeLogInteraction('پیامک');
      } else {
        copyToClipboardSync(finalMessage);
        showToast('روی کامپیوتر هستید — متن پیامک کپی شد (یا از موبایل مستقیم به پیامک گوشی بروید).');
      }
    } catch (err) {
      showToast(err?.message || 'خطا در باز کردن پیامک.');
    } finally {
      setSending(false);
    }
  };

  const handleTelegram = async () => {
    if (!intlPhone || !finalMessage) return;
    setSending(true);
    try {
      if (nativeApp) {
        await maybeAutoSaveNativeContact();
        const res = await launchNativeMessenger({
          key: 'telegram',
          intlPhone,
          rawPhone: target?.phone,
          message: finalMessage,
        });
        showToast(
          res.copied
            ? 'متن در کلیپ‌بورد کپی شد — در صورت نیاز Paste کنید.'
            : 'تلگرام باز شد.'
        );
      } else {
        await copyToClipboard(finalMessage);
        showToast('متن در کلیپ‌بورد کپی شد — در صورت نیاز Paste کنید.');
        const tgUrl = `https://t.me/+${intlPhone}?text=${encodeURIComponent(finalMessage)}`;
        if (mobileDevice) {
          window.location.href = tgUrl;
        } else {
          window.open(tgUrl, '_blank', 'noopener,noreferrer');
        }
      }
      await maybeLogInteraction('تلگرام');
    } catch (err) {
      showToast(err?.message || 'خطا در باز کردن تلگرام.');
    } finally {
      setSending(false);
    }
  };

  const handleIranianMessenger = async (key, mode = 'send') => {
    const cfg = ANDROID_MESSENGER_INTENTS[key];
    if (!cfg || (!finalMessage && !target?.phone)) return;
    setSending(true);

    const username = messengerUsernames[key];
    const textToSend = finalMessage;
    const textToCopy = textToSend || target?.phone || '';

    try {
      if (nativeApp) {
        await maybeAutoSaveNativeContact();
        const res = await launchNativeMessenger({
          key,
          intlPhone,
          rawPhone: target?.phone,
          username,
          message: textToSend,
          mode,
        });
        if (mode === 'username' && username) {
          showToast(
            res.copied
              ? `متن کپی شد — چت @${username} در ${cfg.label} باز شد.`
              : `چت @${username} در ${cfg.label} باز شد.`
          );
        } else if (res.usedChooser) {
          showToast(`متن برای ارسال آماده شد — پیام‌رسان ${cfg.label} را از لیست انتخاب کنید.`);
        } else {
          showToast(
            res.copied
              ? `متن آماده ارسال در ${cfg.label} شد — مخاطب را انتخاب کنید.`
              : `اپلیکیشن ${cfg.label} با متن پیام باز شد.`
          );
        }
      } else if (androidDevice) {
        // Synchronous copy + direct navigation preserves Chrome's user-activation gesture for intent://
        const ok = copyToClipboardSync(textToCopy);
        const intentUrl = buildAndroidIntentUrl(cfg, username);
        showToast(
          ok
            ? username
              ? `متن کپی شد — چت @${username} در اپلیکیشن ${cfg.label} باز می‌شود.`
              : `متن کپی شد — اپلیکیشن ${cfg.label} باز می‌شود (متن را Paste کنید).`
            : `اپلیکیشن ${cfg.label} باز می‌شود...`
        );
        window.location.href = intentUrl;
      } else {
        const ok = await copyToClipboard(textToCopy);
        if (username) {
          const deepUrl = `${cfg.usernameBase}${username}`;
          showToast(
            ok
              ? `متن کپی شد — چت @${username} در ${cfg.label} باز می‌شود.`
              : `چت @${username} در ${cfg.label} باز شد.`
          );
          if (mobileDevice) {
            window.location.href = deepUrl;
          } else {
            window.open(deepUrl, '_blank', 'noopener,noreferrer');
          }
        } else {
          showToast(
            ok
              ? `متن در کلیپ‌بورد کپی شد — در ${cfg.label} Paste کنید.`
              : `${cfg.label} باز شد — لطفاً متن را کپی کنید.`
          );
          window.open(cfg.webUrl, '_blank', 'noopener,noreferrer');
        }
      }

      await maybeLogInteraction(cfg.label);
    } catch (err) {
      showToast(err?.message || `خطا در باز کردن ${cfg.label}.`);
    } finally {
      setSending(false);
    }
  };

  const handleCopyOnly = async () => {
    if (!finalMessage) return;
    const ok = await copyTextNativeOrWeb(finalMessage);
    if (ok) {
      setCopiedOnly(true);
      showToast('متن پیام در کلیپ‌بورد کپی شد.');
      setTimeout(() => setCopiedOnly(false), 1800);
    } else {
      showToast('خطا در دسترسی به کلیپ‌بورد.');
    }
  };

  const canNativeShare = nativeApp || (typeof navigator !== 'undefined' && typeof navigator.share === 'function');

  const handleMobileNativeShare = async () => {
    if (!canNativeShare || !finalMessage) return;
    setSharingText(true);
    try {
      if (nativeApp) {
        await maybeAutoSaveNativeContact();
        await shareNativeMessageAndFiles({
          title: business?.name || 'ارسال از دفترچه سیاه',
          text: finalMessage,
        });
        await maybeLogInteraction('اشتراک‌گذاری مستقیم');
        return;
      }

      await navigator.share({
        title: business?.name || 'ارسال پیام',
        text: finalMessage,
      });
      await maybeLogInteraction('اشتراک‌گذاری مستقیم');
    } catch (err) {
      const msg = err?.message || '';
      if (err?.name !== 'AbortError' && !/cancel/i.test(msg)) {
        showToast(msg || 'امکان اشتراک‌گذاری مستقیم در این دستگاه نیست.');
      }
    } finally {
      setSharingText(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-semibold text-zinc-100 text-sm flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              ارسال سریع پیام
            </h2>
            <p className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-2 flex-wrap">
              <span>{target.contactName || business?.name || 'مخاطب'}</span>
              <span className="font-mono text-zinc-300" dir="ltr">
                {target.phone}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenTemplateManager && (
              <button
                type="button"
                onClick={onOpenTemplateManager}
                title="مدیریت قالب‌ها"
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-zinc-700 transition"
              >
                <Settings2 className="w-3.5 h-3.5" />
                قالب‌ها
              </button>
            )}
            <button
              onClick={onClose}
              className="text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg hover:bg-zinc-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {isCompetitor && (
            <div className="rounded-xl border-2 border-rose-500/75 bg-rose-950/60 p-3.5 space-y-2.5 text-xs text-rose-100">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong className="text-rose-200">اخطار: این مخاطب نقش «رقیب» دارد!</strong>
                  <div className="text-rose-200/90 mt-0.5">
                    آیا مطمئن هستید که می‌خواهید برای این مخاطب پیام ارسال کنید؟
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 rounded-lg bg-rose-950/80 border border-rose-500/40 px-2.5 py-2 cursor-pointer text-[11px] font-semibold text-rose-100">
                <input
                  type="checkbox"
                  checked={competitorConfirmed}
                  onChange={(e) => setCompetitorConfirmed(e.target.checked)}
                  className="rounded border-rose-400 bg-zinc-950 text-rose-500 focus:ring-0"
                />
                بله، با آگاهی از اینکه نقش این مخاطب «رقیب» است می‌خواهم ارسال کنم
              </label>
            </div>
          )}

          {toast && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs text-emerald-200 text-center">
              {toast}
            </div>
          )}

          {/* Template Selector Chips */}
          <div className="space-y-1.5">
            <label className="block text-xs text-zinc-400">انتخاب قالب آماده</label>
            {templates.length === 0 ? (
              <p className="text-xs text-zinc-500">هیچ قالبی یافت نشد.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {templates.map((tpl) => {
                  const active = tpl.id === selectedTemplateId;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs border transition ${
                        active
                          ? 'border-blue-500 bg-blue-500/20 text-blue-200 font-medium'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {tpl.title}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Editable Message */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="block text-xs text-zinc-400">متن پیام</label>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-[11px] font-medium text-blue-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoCatalogLink}
                  onChange={(e) => handleToggleAutoCatalogLink(e.target.checked)}
                  className="rounded border-blue-400/60 bg-zinc-950 text-blue-500 focus:ring-0"
                />
                <Globe className="w-3 h-3 text-blue-300" />
                <span>
                  {insertingCatalogLink
                    ? 'در حال ساخت لینک اختصاصی...'
                    : autoCatalogLink && trackedCatalogUrl
                    ? 'لینک اختصاصی فعال (خودکار ✓)'
                    : 'درج خودکار لینک اختصاصی'}
                </span>
              </label>
            </div>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-sm text-zinc-100 leading-6 focus:border-blue-500 focus:outline-none resize-none"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoLog}
              onChange={(e) => setAutoLog(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-950 text-blue-600 focus:ring-0"
            />
            ثبت خودکار در تایم‌لاین تعاملات هنگام ارسال
          </label>

          {nativeApp && (
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSaveContact}
                onChange={(e) => {
                  const val = e.target.checked;
                  setAutoSaveContact(val);
                  setAutoSaveContactPref(val);
                }}
                className="rounded border-zinc-700 bg-zinc-950 text-emerald-500 focus:ring-0"
              />
              ذخیره خودکار مخاطب در گوشی قبل از ارسال (با فرمت CRM، بدون تکرار)
            </label>
          )}

          {/* Prominent One-Tap Mobile Native Share */}
          {canNativeShare && (
            <button
              type="button"
              disabled={sendBlockedByCompetitor || sharingText || !finalMessage}
              onClick={handleMobileNativeShare}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-blue-500/45 bg-gradient-to-l from-blue-600/30 to-indigo-600/25 hover:from-blue-600/40 hover:to-indigo-600/35 disabled:opacity-40 py-2.5 px-4 text-xs font-semibold text-blue-100 shadow-sm transition"
            >
              <Share2 className="w-4 h-4 text-blue-300" />
              {sharingText ? 'در حال آماده‌سازی...' : 'اشتراک‌گذاری مستقیم در پیام‌رسان‌ها'}
            </button>
          )}

          {/* Messengers + SMS + Copy Only */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-zinc-800">
            {mobileDevice && !nativeApp ? (
              <a
                href={sendBlockedByCompetitor || !smsHref ? undefined : smsHref}
                onClick={(e) => {
                  if (sendBlockedByCompetitor || !smsHref) {
                    e.preventDefault();
                    return;
                  }
                  copyToClipboardSync(finalMessage);
                  maybeLogInteraction('پیامک');
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-3 text-xs font-medium text-white transition ${
                  sendBlockedByCompetitor || !smsHref
                    ? 'bg-blue-600/40 pointer-events-none opacity-40'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                پیامک گوشی
              </a>
            ) : (
              <button
                type="button"
                disabled={sendBlockedByCompetitor || !localMobile || !finalMessage || sending}
                onClick={handleSmsNativeOrDesktop}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 py-2.5 px-3 text-xs font-medium text-white transition"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                پیامک
              </button>
            )}

            <button
              type="button"
              disabled={sendBlockedByCompetitor || !intlPhone || !finalMessage || sending}
              onClick={handleWhatsApp}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 py-2.5 px-3 text-xs font-medium text-white transition"
            >
              <Send className="w-3.5 h-3.5" />
              واتساپ
            </button>

            <button
              type="button"
              disabled={sendBlockedByCompetitor || !intlPhone || !finalMessage || sending}
              onClick={handleTelegram}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 py-2.5 px-3 text-xs font-medium text-white transition"
            >
              <Send className="w-3.5 h-3.5" />
              تلگرام
            </button>

            {(['eitaa', 'bale', 'rubika']).map((key) => {
              const cfg = ANDROID_MESSENGER_INTENTS[key];
              const hasUsername = Boolean(messengerUsernames[key]);
              return (
                <button
                  key={key}
                  type="button"
                  disabled={sendBlockedByCompetitor || (!finalMessage && !target?.phone) || sending}
                  onClick={() => handleIranianMessenger(key, 'send')}
                  className={`inline-flex flex-col items-center justify-center gap-0.5 rounded-xl ${cfg.cls} disabled:opacity-40 py-2 px-3 text-xs font-medium text-white transition`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {(nativeApp || androidDevice) && (!hasUsername || nativeApp) ? (
                      <ExternalLink className="w-3.5 h-3.5" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {cfg.label}
                  </span>
                  {nativeApp ? (
                    <span className="text-[10px] text-white/85 font-normal">
                      ارسال مستقیم متن به اپ
                    </span>
                  ) : (
                    androidDevice &&
                    !hasUsername && (
                      <span className="text-[10px] text-white/85 font-normal">
                        باز کردن مستقیم اپلیکیشن
                      </span>
                    )
                  )}
                </button>
              );
            })}

            <button
              type="button"
              disabled={!finalMessage}
              onClick={handleCopyOnly}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 py-2.5 px-3 text-xs font-medium text-zinc-100 transition"
            >
              {copiedOnly ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              کپی متن
            </button>
          </div>

          {nativeApp && (messengerUsernames.eitaa || messengerUsernames.bale || messengerUsernames.rubika) && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5 space-y-1.5">
              <div className="text-[11px] text-zinc-400">باز کردن مستقیم چت با آیدی:</div>
              <div className="flex flex-wrap gap-1.5">
                {(['eitaa', 'bale', 'rubika']).map((key) => {
                  const username = messengerUsernames[key];
                  if (!username) return null;
                  const cfg = ANDROID_MESSENGER_INTENTS[key];
                  return (
                    <button
                      key={`uid-${key}`}
                      type="button"
                      disabled={sending}
                      onClick={() => handleIranianMessenger(key, 'username')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] text-zinc-200 transition"
                    >
                      <ExternalLink className="w-3 h-3 text-blue-400" />
                      <span>{cfg.label}: @{username}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
