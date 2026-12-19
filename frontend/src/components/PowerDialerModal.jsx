import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  PhoneCall,
  MessageCircle,
  SkipForward,
  MapPin,
  Cloud,
  Send,
  CheckCircle2,
  Ban,
  Calendar,
  AlertCircle,
  CalendarCheck,
  Tag,
} from 'lucide-react';
import { fetchBusinesses, fetchBusinessDetail } from '../api';
import { logInteractionSafe } from '../utils/interactionOutbox';
import {
  formatPersianDate,
  addBusinessDays,
  formatPersianWeekdayDate,
  toInternationalIranMobile,
  INTERACTION_STATUSES,
} from '../utils/format';
import VoiceInputButton from './VoiceInputButton';
import NoteSmartSuggestion from './NoteSmartSuggestion';
import { isNativePlatform, openPhoneDialerNativeOrWeb } from '../utils/native';

const DIALER_OUTCOMES = [
  {
    key: 'no_answer',
    label: 'بی‌پاسخ ← ۲ روز کاری',
    status: 'no_answer',
    summary: 'تماس بی‌پاسخ — پیگیری مجدد',
    days: 2,
    cls: 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500',
  },
  {
    key: 'callback',
    label: 'تماس مجدد ← فردای کاری',
    status: 'callback',
    summary: 'درخواست تماس مجدد',
    days: 1,
    cls: 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25',
  },
  {
    key: 'sent',
    label: 'ارسال اطلاعات ← ۳ روز کاری',
    status: 'answered',
    summary: 'اطلاعات ارسال شد — پیگیری نتیجه',
    days: 3,
    cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25',
  },
  {
    key: 'irrelevant',
    label: 'نامرتبط',
    status: 'irrelevant',
    summary: 'مشتری نامرتبط علامت‌گذاری شد',
    days: null,
    cls: 'border-rose-500/35 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20',
  },
];

export default function PowerDialerModal({
  isOpen,
  onClose,
  initialQueue = [],
  ownerScopeParams = { ownerId: null, scope: '' },
  googleActive = false,
  onStartCall,
  onOpenQuickSend,
  onLogged,
  lastLoggedEvent = null,
}) {
  const [deck, setDeck] = useState([]);
  const [deckIndex, setDeckIndex] = useState(0);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [detailCache, setDetailCache] = useState({});
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [note, setNote] = useState('');
  const [status, setStatus] = useState('answered');
  const [followupDate, setFollowupDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [finishedAll, setFinishedAll] = useState(false);

  // Initialize queue snapshot when opening
  useEffect(() => {
    if (!isOpen) return;
    setDeckIndex(0);
    setFinishedAll(false);
    setNote('');
    setStatus('answered');
    setFollowupDate('');

    const init = async () => {
      if (initialQueue && initialQueue.length > 0) {
        setDeck(initialQueue);
        return;
      }
      setLoadingQueue(true);
      try {
        const list = await fetchBusinesses({
          followupBucket: 'my_day',
          ownerId: ownerScopeParams.ownerId,
          scope: ownerScopeParams.scope,
        });
        setDeck(list);
      } catch {
        setDeck([]);
      } finally {
        setLoadingQueue(false);
      }
    };
    init();
  }, [isOpen]);

  const currentCard = deck[deckIndex] || null;

  // Fetch full detail for current card (+ prefetch next card)
  useEffect(() => {
    if (!isOpen || !currentCard?.id) return;
    let cancelled = false;

    const loadCardDetail = async (id, isPrimary) => {
      if (detailCache[id]) return;
      if (isPrimary) setLoadingDetail(true);
      try {
        const data = await fetchBusinessDetail(id);
        if (!cancelled) {
          setDetailCache((prev) => ({ ...prev, [id]: data }));
        }
      } catch {
        // ignore prefetch failure
      } finally {
        if (!cancelled && isPrimary) setLoadingDetail(false);
      }
    };

    loadCardDetail(currentCard.id, true);
    const nextCard = deck[deckIndex + 1];
    if (nextCard?.id) {
      loadCardDetail(nextCard.id, false);
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, currentCard?.id, deckIndex, deck, detailCache]);

  const advanceDeck = useCallback(() => {
    setNote('');
    setStatus('answered');
    setFollowupDate('');
    setDeckIndex((prev) => {
      if (prev + 1 >= deck.length) {
        setFinishedAll(true);
        return prev;
      }
      return prev + 1;
    });
  }, [deck.length]);

  // Advance automatically if user logs via PostCallSheet while dialer is open
  useEffect(() => {
    if (!isOpen || !lastLoggedEvent?.businessId || !currentCard?.id) return;
    if (lastLoggedEvent.source === 'dialer') return;
    if (lastLoggedEvent.businessId === currentCard.id) {
      advanceDeck();
    }
  }, [lastLoggedEvent?.seq]);

  if (!isOpen) return null;

  const detail = currentCard ? detailCache[currentCard.id] || currentCard : null;
  const primaryContact = detail?.contacts?.[0] || null;
  const primaryPhone = detail?.phone_normalized || primaryContact?.mobile_normalized || null;
  const recentInteractions = (detail?.interactions || []).slice(0, 2);

  const handleDialerQuickOutcome = async (cfg) => {
    if (!detail?.id || submitting) return;
    setSubmitting(true);
    try {
      const targetDate = cfg.days ? addBusinessDays(new Date(), cfg.days) : null;
      const finalSummary = note.trim() ? `${cfg.summary} — ${note.trim()}` : cfg.summary;
      await logInteractionSafe({
        businessId: detail.id,
        businessName: detail.name || '',
        source: 'dialer',
        payload: {
          status: cfg.status,
          summary: finalSummary,
          next_followup_at: targetDate ? targetDate.toISOString() : null,
        },
      });
      if (onLogged) onLogged(detail.id, 'dialer');
      advanceDeck();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDialerCustomSave = async (e) => {
    e?.preventDefault();
    if (!detail?.id || !note.trim() || submitting) return;
    setSubmitting(true);
    try {
      await logInteractionSafe({
        businessId: detail.id,
        businessName: detail.name || '',
        source: 'dialer',
        payload: {
          status,
          summary: note.trim(),
          next_followup_at: followupDate || null,
        },
      });
      if (onLogged) onLogged(detail.id, 'dialer');
      advanceDeck();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-zinc-950 flex flex-col h-[100dvh] w-screen">
      {/* Top Progress Bar */}
      <header className="flex items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-900/90 px-4 py-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-500/35 px-2.5 py-1 text-xs font-semibold text-amber-300">
            <PhoneCall className="w-3.5 h-3.5" />
            صف تماس پیاپی
          </span>
          {deck.length > 0 && !finishedAll && (
            <span className="text-xs font-medium text-zinc-300">
              {(deckIndex + 1).toLocaleString('fa-IR')} از {deck.length.toLocaleString('fa-IR')}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 hover:bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 transition"
        >
          <X className="w-4 h-4" />
          بستن
        </button>
      </header>

      {/* Progress Strip */}
      {deck.length > 0 && (
        <div className="h-1 bg-zinc-900 w-full shrink-0">
          <div
            className="h-full bg-amber-500 transition-all duration-300"
            style={{
              width: `${finishedAll ? 100 : Math.round(((deckIndex + 1) / deck.length) * 100)}%`,
            }}
          />
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-xl mx-auto space-y-4">
          {loadingQueue ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-10 text-center text-sm text-zinc-400">
              در حال آماده‌سازی صف تماس...
            </div>
          ) : deck.length === 0 || finishedAll ? (
            <div className="rounded-3xl border border-emerald-500/30 bg-emerald-950/20 p-8 text-center space-y-4 mt-8">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
              <h3 className="text-lg font-bold text-zinc-100">
                {deck.length === 0 ? 'صف تماس امروز خالی است!' : 'تمامی تماس‌های این صف انجام شد!'}
              </h3>
              <p className="text-xs text-zinc-400">
                همه پیگیری‌های عقب‌افتاده و امروز مرور شدند.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-500 px-6 py-2.5 text-sm font-medium text-white transition"
              >
                بازگشت به لیست مشتریان
              </button>
            </div>
          ) : (
            <>
              {/* Customer Header Card */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 sm:p-5 space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {detail.followup_bucket === 'overdue' && (
                        <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-200 font-medium">
                          <AlertCircle className="w-3 h-3 text-zinc-300" />
                          عقب‌افتاده
                        </span>
                      )}
                      {detail.followup_bucket === 'today' && (
                        <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-200 font-medium">
                          <CalendarCheck className="w-3 h-3 text-zinc-300" />
                          پیگیری امروز
                        </span>
                      )}
                      {googleActive && (
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md border ${
                            detail.google_sync_status === 'synced' || detail.google_sync_status === 'linked_existing'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-zinc-700 bg-zinc-950 text-zinc-500'
                          }`}
                        >
                          <Cloud className="w-3 h-3" />
                          {detail.google_sync_status === 'synced'
                            ? 'سینک گوگل'
                            : detail.google_sync_status === 'linked_existing'
                            ? 'موجود در دفتر'
                            : 'گوگل: سینک‌نشده'}
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl font-bold text-zinc-100 leading-snug">
                      {detail.name || 'مشتری بدون نام'}
                    </h2>
                    <div className="flex items-center gap-3 flex-wrap text-xs text-zinc-400">
                      {primaryContact?.full_name && (
                        <span className="text-zinc-200 font-medium">
                          مخاطب: {primaryContact.full_name}
                          {primaryContact.role ? ` (${primaryContact.role})` : ''}
                        </span>
                      )}
                      {(detail.city || detail.district) && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-zinc-500" />
                          {[detail.city, detail.district].filter(Boolean).join('، ')}
                        </span>
                      )}
                    </div>
                  </div>
                  {primaryPhone && (
                    <span className="font-mono text-base font-bold text-emerald-300 bg-zinc-950 border border-zinc-800 px-3 py-1.5 rounded-xl" dir="ltr">
                      {primaryPhone}
                    </span>
                  )}
                </div>

                {/* Tags */}
                {detail.tags && detail.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {detail.tags.map((t) => (
                      <span
                        key={t.id}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[11px] bg-zinc-950 border border-zinc-800 text-zinc-300"
                      >
                        <Tag className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                        {t.name}
                      </span>
                    ))}
                  </div>
                )}

                {/* Last 2 Interactions */}
                <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                  <div className="text-[11px] font-semibold text-zinc-400">
                    آخرین مکالمات ({loadingDetail && !detail.interactions ? 'در حال بارگذاری...' : recentInteractions.length})
                  </div>
                  {recentInteractions.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      {loadingDetail && !detail.interactions ? 'در حال دریافت سابقه...' : 'سابقه مکالمه‌ای ثبت نشده است.'}
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {recentInteractions.map((inter) => {
                        const st = INTERACTION_STATUSES[inter.status] || INTERACTION_STATUSES.answered;
                        return (
                          <div key={inter.id} className="rounded-xl bg-zinc-950 border border-zinc-800/80 p-2.5 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[10px]">
                              <span className={`px-1.5 py-0.5 rounded border ${st.color}`}>{st.label}</span>
                              <span className="text-zinc-500">{formatPersianDate(inter.created_at)}</span>
                            </div>
                            <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">
                              {inter.summary}
                            </p>
                            {inter.next_followup_at && (
                              <div className="text-[10px] text-amber-400 inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                پیگیری: {formatPersianDate(inter.next_followup_at)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* Quick Outcome & Voice Note inside Dialer */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  {DIALER_OUTCOMES.map((cfg) => (
                    <button
                      key={cfg.key}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDialerQuickOutcome(cfg)}
                      className={`rounded-xl border px-3 py-2 text-right text-xs font-medium transition disabled:opacity-40 ${cfg.cls}`}
                    >
                      <div className="inline-flex items-center gap-1">
                        {cfg.key === 'irrelevant' && <Ban className="w-3 h-3" />}
                        <span>{cfg.label}</span>
                      </div>
                      {cfg.days && (
                        <div className="text-[10px] opacity-75 mt-0.5">
                          {formatPersianWeekdayDate(addBusinessDays(new Date(), cfg.days))}
                        </div>
                      )}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleDialerCustomSave} className="space-y-2 pt-2 border-t border-zinc-800/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-zinc-400">یادداشت سریع + زمان خودکار</span>
                    <VoiceInputButton value={note} onChange={setNote} disabled={submitting} compact />
                  </div>
                  <textarea
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="نتیجه تماس را بنویس یا با ویس بگو..."
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:border-blue-500 focus:outline-none resize-none"
                  />
                  <NoteSmartSuggestion
                    text={note}
                    currentStatus={status}
                    currentFollowupDate={followupDate}
                    onApply={({ status: st, nextFollowupIso }) => {
                      if (st) setStatus(st);
                      if (nextFollowupIso) setFollowupDate(nextFollowupIso);
                    }}
                    onClearFollowup={() => setFollowupDate('')}
                  />
                  {note.trim() && (
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 py-2 text-xs font-semibold text-white transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                      ثبت یادداشت و رفتن به نفر بعدی
                    </button>
                  )}
                </form>
              </section>
            </>
          )}
        </div>
      </div>

      {/* Giant Thumb-Friendly Bottom Deck Controls */}
      {!loadingQueue && deck.length > 0 && !finishedAll && detail && (
        <footer className="border-t border-zinc-800 bg-zinc-900/95 backdrop-blur px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shrink-0">
          <div className="max-w-xl mx-auto grid grid-cols-4 gap-2">
            {primaryPhone ? (
              <a
                href={`tel:${primaryPhone}`}
                onClick={(e) => {
                  if (onStartCall) {
                    onStartCall({
                      businessId: detail.id,
                      businessName: detail.name || 'مشتری',
                      contactName: primaryContact?.full_name || '',
                      phone: primaryPhone,
                    });
                  }
                  if (isNativePlatform()) {
                    e.preventDefault();
                    openPhoneDialerNativeOrWeb(primaryPhone);
                  }
                }}
                className="col-span-2 inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] py-3.5 px-4 text-sm font-bold text-white shadow-lg shadow-emerald-950/50 transition"
              >
                <PhoneCall className="w-5 h-5" />
                تماس
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="col-span-2 rounded-2xl bg-zinc-800 py-3.5 px-4 text-xs text-zinc-500"
              >
                شماره ندارد
              </button>
            )}

            <button
              type="button"
              disabled={!toInternationalIranMobile(primaryPhone) || !onOpenQuickSend}
              onClick={() =>
                onOpenQuickSend &&
                onOpenQuickSend({
                  business: detail,
                  target: {
                    phone: primaryPhone,
                    contactName: primaryContact?.full_name || '',
                    contactId: primaryContact?.id || null,
                  },
                })
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-blue-500/35 bg-blue-600/20 hover:bg-blue-600/30 disabled:opacity-35 py-3.5 px-3 text-xs font-semibold text-blue-200 transition"
            >
              <MessageCircle className="w-4 h-4" />
              ارسال پیام
            </button>

            <button
              type="button"
              onClick={advanceDeck}
              className="inline-flex items-center justify-center gap-1 rounded-2xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 py-3.5 px-3 text-xs font-semibold text-zinc-200 transition"
            >
              بعدی
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
