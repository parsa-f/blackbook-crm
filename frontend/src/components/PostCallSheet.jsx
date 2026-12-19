import React, { useState, useEffect } from 'react';
import {
  PhoneCall,
  X,
  Send,
  MessageCircle,
  Clock,
  Ban,
} from 'lucide-react';
import { logInteractionSafe } from '../utils/interactionOutbox';
import { addBusinessDays, formatPersianWeekdayDate } from '../utils/format';
import { formatCallElapsed } from '../utils/device';
import VoiceInputButton from './VoiceInputButton';
import NoteSmartSuggestion from './NoteSmartSuggestion';

const QUICK_OUTCOMES = [
  {
    key: 'no_answer',
    label: 'بی‌پاسخ ← ۲ روز کاری بعد',
    status: 'no_answer',
    summary: 'تماس بی‌پاسخ — پیگیری مجدد',
    days: 2,
    cls: 'border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-zinc-500',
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
    label: 'اطلاعات ارسال شد ← ۳ روز کاری بعد',
    status: 'answered',
    summary: 'اطلاعات ارسال شد — پیگیری نتیجه',
    days: 3,
    cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25',
  },
];

export default function PostCallSheet({
  pendingCall,
  onClose,
  onSaved,
  onOpenQuickSend,
}) {
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('answered');
  const [followupDate, setFollowupDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!pendingCall) return;
    setNote('');
    setStatus('answered');
    setFollowupDate('');
    setError(null);
  }, [pendingCall?.startedAt, pendingCall?.businessId]);

  if (!pendingCall) return null;

  const elapsedLabel = formatCallElapsed(pendingCall.startedAt);
  const headerSubject = pendingCall.contactName
    ? `${pendingCall.businessName || 'مشتری'} (${pendingCall.contactName})`
    : pendingCall.businessName || pendingCall.phone || 'مشتری';

  const handleQuickOutcome = async (cfg) => {
    if (!pendingCall.businessId || saving) return;
    setSaving(true);
    setError(null);
    try {
      const targetDate = addBusinessDays(new Date(), cfg.days);
      const finalSummary = note.trim() ? `${cfg.summary} — ${note.trim()}` : cfg.summary;
      await logInteractionSafe({
        businessId: pendingCall.businessId,
        businessName: pendingCall.businessName || '',
        source: 'post_call',
        payload: {
          status: cfg.status,
          summary: finalSummary,
          next_followup_at: targetDate.toISOString(),
        },
      });
      if (onSaved) onSaved(pendingCall.businessId);
      onClose();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ثبت نتیجه تماس.');
    } finally {
      setSaving(false);
    }
  };

  const handleIrrelevant = async () => {
    if (!pendingCall.businessId || saving) return;
    setSaving(true);
    setError(null);
    try {
      await logInteractionSafe({
        businessId: pendingCall.businessId,
        businessName: pendingCall.businessName || '',
        source: 'post_call',
        payload: {
          status: 'irrelevant',
          summary: note.trim() || 'مشتری نامرتبط علامت‌گذاری شد',
          next_followup_at: null,
        },
      });
      if (onSaved) onSaved(pendingCall.businessId);
      onClose();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ثبت وضعیت نامرتبط.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCustom = async (e) => {
    e?.preventDefault();
    if (!pendingCall.businessId || !note.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await logInteractionSafe({
        businessId: pendingCall.businessId,
        businessName: pendingCall.businessName || '',
        source: 'post_call',
        payload: {
          status,
          summary: note.trim(),
          next_followup_at: followupDate || null,
        },
      });
      if (onSaved) onSaved(pendingCall.businessId);
      onClose();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ثبت یادداشت.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]">
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <span className="w-10 h-1 rounded-full bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 px-5 py-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                <PhoneCall className="w-3 h-3" />
                پس از تماس
              </span>
              {elapsedLabel && (
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <Clock className="w-3 h-3" />
                  مدت: {elapsedLabel}
                </span>
              )}
            </div>
            <h2 className="text-sm font-bold text-zinc-100 leading-6">
              نتیجه تماس با {headerSubject} چی شد؟
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 p-1.5 rounded-xl hover:bg-zinc-800 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3.5 max-h-[82dvh] overflow-y-auto">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* One-Tap Quick Outcome Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {QUICK_OUTCOMES.map((cfg) => {
              const targetDate = addBusinessDays(new Date(), cfg.days);
              return (
                <button
                  key={cfg.key}
                  type="button"
                  disabled={saving}
                  onClick={() => handleQuickOutcome(cfg)}
                  className={`rounded-xl border px-3.5 py-2.5 text-right transition disabled:opacity-40 ${cfg.cls}`}
                >
                  <div className="text-xs font-semibold">{cfg.label}</div>
                  <div className="text-[10px] opacity-75 mt-0.5">
                    {formatPersianWeekdayDate(targetDate)} — ۱۰:۰۰
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              disabled={saving}
              onClick={handleIrrelevant}
              className="rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2.5 text-right text-rose-200 transition disabled:opacity-40"
            >
              <div className="text-xs font-semibold inline-flex items-center gap-1.5">
                <Ban className="w-3.5 h-3.5" />
                نامرتبط
              </div>
              <div className="text-[10px] opacity-75 mt-0.5">
                خروج از صف و پاک‌سازی از گوگل
              </div>
            </button>
          </div>

          {/* Note Input + Voice + Auto-Parser */}
          <form onSubmit={handleSaveCustom} className="space-y-2.5 pt-2 border-t border-zinc-800/80">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-zinc-400">یادداشت دستی یا صوتی</label>
              <VoiceInputButton value={note} onChange={setNote} disabled={saving} />
            </div>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثلاً: گفت فردا ساعت ۴ تماس بگیر یا کاتالوگ بفرست..."
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-sm text-zinc-100 placeholder-zinc-600 focus:border-blue-500 focus:outline-none resize-none"
            />

            <NoteSmartSuggestion
              text={note}
              currentStatus={status}
              currentFollowupDate={followupDate}
              onApply={({ status: parsedStatus, nextFollowupIso }) => {
                if (parsedStatus) setStatus(parsedStatus);
                if (nextFollowupIso) setFollowupDate(nextFollowupIso);
              }}
              onClearFollowup={() => setFollowupDate('')}
            />

            <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
              <div className="flex items-center gap-2">
                {pendingCall.phone && onOpenQuickSend && (
                  <button
                    type="button"
                    onClick={() => {
                      const info = pendingCall;
                      onClose();
                      onOpenQuickSend(info);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-2 text-xs font-medium text-emerald-200 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    ارسال سریع پیام
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition"
                >
                  رد کردن
                </button>
              </div>

              <button
                type="submit"
                disabled={saving || !note.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white transition"
              >
                <Send className="w-3.5 h-3.5" />
                {saving ? 'در حال ثبت...' : 'ثبت و بستن'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
