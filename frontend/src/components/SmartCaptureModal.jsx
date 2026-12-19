import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Sparkles,
  Wand2,
  CheckCircle2,
  Building2,
  UserCheck,
  Calendar,
  Tag,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { parseSmartNote, commitSmartNote } from '../api';
import { INTERACTION_STATUSES, TAG_CATEGORIES } from '../utils/format';
import JalaliDateTimePicker from './JalaliDateTimePicker';
import DuplicateRadarBanner from './DuplicateRadarBanner';

const SAMPLE_PROMPTS = [
  'آقای کریمی سعدی، ۰۹۱۲۳۴۵۶۷۸۹ هم پمپ کار می‌کنه هم موتوربرق، آدم پایه‌ای بود گفت سه‌شنبه ساعت ۱۱ لیست قیمت بفرست',
  'فروشگاه پارس پمپ لاله‌زار مهندس رضایی مسئول خرید تماس گرفتم جواب نداد فردا عصر دوباره زنگ بزن',
  'بازرگانی البرز ارومیه تجهیزات استخر و جکوزی عمده‌فروش چکی کار می‌کنه گفت هفته دیگه پیگیری کن',
];

export default function SmartCaptureModal({
  isOpen,
  onClose,
  allTags = [],
  activeBusiness = null,
  onCommitted,
}) {
  const [rawText, setRawText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Parsed editable state
  const [parsed, setParsed] = useState(null);
  const [linkToExisting, setLinkToExisting] = useState(true);
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [status, setStatus] = useState('answered');
  const [summary, setSummary] = useState('');
  const [followupLocal, setFollowupLocal] = useState('');
  const [selectedTags, setSelectedTags] = useState([]);
  const [customTagInput, setCustomTagInput] = useState('');

  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const resetAll = () => {
    setRawText('');
    setParsed(null);
    setError(null);
    setBusinessName('');
    setPhone('');
    setCity('');
    setDistrict('');
    setContactName('');
    setContactRole('');
    setStatus('answered');
    setSummary('');
    setFollowupLocal('');
    setSelectedTags([]);
    setCustomTagInput('');
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handleAnalyze = async (textOverride = null) => {
    const textToParse = (textOverride ?? rawText).trim();
    if (!textToParse) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await parseSmartNote(textToParse, activeBusiness?.id || null);
      setParsed(res);
      setLinkToExisting(Boolean(res.matched_business));
      setBusinessName(res.business_name || '');
      setPhone(res.phone || '');
      setCity(res.city || '');
      setDistrict(res.district || '');
      setContactName(res.contact_name || '');
      setContactRole(res.contact_role || '');
      setStatus(res.status || 'answered');
      setSummary(res.summary || textToParse);
      setFollowupLocal(res.next_followup_at || '');
      setSelectedTags(res.tags || []);
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در تحلیل متن.');
    } finally {
      setAnalyzing(false);
    }
  };

  const removeTag = (tagName) => {
    setSelectedTags((prev) => prev.filter((t) => t.name !== tagName));
  };

  const addCustomOrExistingTag = (e) => {
    e?.preventDefault();
    const clean = customTagInput.trim();
    if (!clean) return;
    if (selectedTags.some((t) => t.name === clean)) {
      setCustomTagInput('');
      return;
    }
    const existing = allTags.find((t) => t.name === clean);
    if (existing) {
      setSelectedTags((prev) => [
        ...prev,
        { id: existing.id, name: existing.name, category: existing.category, color: existing.color, is_new: false },
      ]);
    } else {
      setSelectedTags((prev) => [
        ...prev,
        { id: null, name: clean, category: 'product', color: '#3b82f6', is_new: true },
      ]);
    }
    setCustomTagInput('');
  };

  const handleCommit = async () => {
    if (!summary.trim()) {
      setError('خلاصه مکالمه نمی‌تواند خالی باشد.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const targetId = linkToExisting && parsed?.matched_business ? parsed.matched_business.id : null;
      const savedBiz = await commitSmartNote({
        target_business_id: targetId,
        business_name: businessName.trim() || null,
        phone: phone.trim() || null,
        city: city.trim() || null,
        district: district.trim() || null,
        source: 'ثبت هوشمند',
        contact_name: contactName.trim() || null,
        contact_role: contactRole.trim() || null,
        status,
        summary: summary.trim(),
        next_followup_at: followupLocal || null,
        tags: selectedTags.map((t) => ({
          id: t.id || null,
          name: t.name,
          category: t.category || 'product',
          color: t.color || '#3b82f6',
        })),
      });
      resetAll();
      onCommitted(savedBiz);
      onClose();
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'خطا در ذخیره اطلاعات.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4 shrink-0 bg-gradient-to-l from-violet-950/30 to-zinc-900">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-violet-400" />
            <h2 className="font-semibold text-zinc-100 text-sm">دستیار هوشمند ثبت تنبلانه</h2>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">Ctrl+I</span>
          </div>
          <button onClick={handleClose} className="text-zinc-400 hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Input Box */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs text-zinc-300 font-medium">
                هر چی از مکالمه تو ذهنت مونده رو تند و عامیانه بنویس:
              </label>
              {parsed && (
                <span className="text-[10px] text-violet-300 bg-violet-500/15 border border-violet-500/30 px-2 py-0.5 rounded-full">
                  {parsed.engine}
                </span>
              )}
            </div>

            <textarea
              ref={inputRef}
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleAnalyze();
                }
              }}
              placeholder="مثلاً: آقای کریمی سعدی، ۰۹۱۲۳۴۵۶۷۸۹ هم پمپ کار می‌کنه هم موتوربرق، آدم پایه‌ای بود گفت سه‌شنبه ساعت ۱۱ لیست قیمت بفرست..."
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3.5 text-sm text-zinc-100 placeholder-zinc-600 focus:border-violet-500 focus:outline-none resize-none leading-relaxed"
            />

            {/* Quick Sample Chips when empty */}
            {!parsed && (
              <div className="space-y-1.5">
                <span className="text-[11px] text-zinc-500 block">یا یکی از این نمونه‌ها را امتحان کن:</span>
                <div className="flex flex-col gap-1.5">
                  {SAMPLE_PROMPTS.map((sp, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setRawText(sp);
                        handleAnalyze(sp);
                      }}
                      className="text-right text-[11px] text-zinc-400 hover:text-zinc-200 bg-zinc-950/70 hover:bg-zinc-800/70 border border-zinc-800/80 rounded-lg px-3 py-1.5 truncate transition"
                    >
                      «{sp}»
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              {parsed ? (
                <button
                  type="button"
                  onClick={resetAll}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  پاک کردن و متن جدید
                </button>
              ) : (
                <span className="text-[11px] text-zinc-500">میانبر تحلیل: Ctrl + Enter</span>
              )}

              <button
                type="button"
                disabled={analyzing || !rawText.trim()}
                onClick={() => handleAnalyze()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white shadow-sm transition"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {analyzing ? 'در حال استخراج...' : parsed ? 'تحلیل مجدد' : 'استخراج هوشمند'}
              </button>
            </div>
          </div>

          {/* Extracted Preview & Edit Card */}
          {parsed && (
            <div className="rounded-2xl border border-violet-500/30 bg-zinc-950/90 p-4 space-y-4">
              {/* Matched Existing Customer Banner */}
              {parsed.matched_business && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-emerald-200">
                    <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      مشتری موجود شناسایی شد:{' '}
                      <strong>{parsed.matched_business.name || parsed.matched_business.phone_normalized}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLinkToExisting(true)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                        linkToExisting
                          ? 'bg-emerald-600 text-white font-medium'
                          : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      ثبت روی همین مشتری
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkToExisting(false)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                        !linkToExisting
                          ? 'bg-blue-600 text-white font-medium'
                          : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      ساخت مشتری جدید
                    </button>
                  </div>
                </div>
              )}

              {/* Business & Contact Fields */}
              {(!linkToExisting || !parsed.matched_business) && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="col-span-2">
                    <label className="block text-[10px] text-zinc-400 mb-1">نام فروشگاه / مشتری</label>
                    <input
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="نام فروشگاه یا شخص"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-1">شماره تماس</label>
                    <input
                      dir="ltr"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0912..."
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-1">شهر / منطقه</label>
                    <input
                      value={[city, district].filter(Boolean).join('، ')}
                      onChange={(e) => {
                        const parts = e.target.value.split(/[،,]/);
                        setCity((parts[0] || '').trim());
                        setDistrict((parts[1] || '').trim());
                      }}
                      placeholder="تهران، سعدی"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-4">
                    <DuplicateRadarBanner phone={phone} />
                  </div>
                </div>
              )}

              {/* Contact Person Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] text-zinc-400 mb-1 flex items-center gap-1">
                    <UserCheck className="w-3 h-3 text-blue-400" />
                    شخص طرف صحبت (اختیاری)
                  </label>
                  <input
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="مثلاً: آقای کریمی"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-400 mb-1">سمت شخص</label>
                  <input
                    value={contactRole}
                    onChange={(e) => setContactRole(e.target.value)}
                    placeholder="مالک، مسئول خرید..."
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Extracted Tags */}
              <div className="space-y-1.5">
                <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                  <Tag className="w-3 h-3 text-emerald-400" />
                  تگ‌های شناسایی‌شده (تگ‌های «جدید» خودکار ساخته می‌شوند)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedTags.map((t) => (
                    <span
                      key={t.name}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-zinc-700 bg-zinc-900 text-zinc-200"
                    >
                      <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                      {t.name}
                      {t.is_new && (
                        <span className="text-[9px] px-1 rounded bg-violet-500/25 text-violet-300">جدید</span>
                      )}
                      <button
                        type="button"
                        onClick={() => removeTag(t.name)}
                        className="text-zinc-500 hover:text-rose-400"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}

                  <form onSubmit={addCustomOrExistingTag} className="inline-flex items-center gap-1">
                    <input
                      type="text"
                      value={customTagInput}
                      onChange={(e) => setCustomTagInput(e.target.value)}
                      placeholder="+ افزودن تگ..."
                      className="w-28 rounded-lg border border-dashed border-zinc-700 bg-zinc-900/70 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                    />
                    {customTagInput.trim() && (
                      <button
                        type="submit"
                        className="p-1 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </form>
                </div>
              </div>

              {/* Status & Follow-up Reminder */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[10px] text-zinc-400 mb-1">نتیجه تماس</label>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(INTERACTION_STATUSES).map(([key, cfg]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStatus(key)}
                        className={`px-2 py-1 rounded-lg text-[11px] border transition ${
                          status === key
                            ? cfg.color + ' font-medium'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {cfg.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] text-zinc-400 mb-1 flex items-center gap-1.5">
                    <Calendar className="w-3 h-3 text-amber-400" />
                    یادآور پیگیری بعدی
                    {parsed.followup_label && (
                      <span className="text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded">
                        {parsed.followup_label}
                      </span>
                    )}
                  </label>
                  <JalaliDateTimePicker
                    value={followupLocal}
                    onChange={setFollowupLocal}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Summary */}
              <div>
                <label className="block text-[10px] text-zinc-400 mb-1">متن نهایی ثبت در تایم‌لاین</label>
                <textarea
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3.5 shrink-0 bg-zinc-900/80">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-xl px-4 py-2 text-xs text-zinc-400 hover:bg-zinc-800"
          >
            انصراف
          </button>
          {parsed && (
            <button
              type="button"
              disabled={saving || !summary.trim()}
              onClick={handleCommit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-5 py-2 text-xs font-medium text-white shadow-sm transition"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'در حال ثبت...' : 'تایید و ثبت در دیتابیس'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
