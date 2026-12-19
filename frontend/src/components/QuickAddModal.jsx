import React, { useState, useEffect, useRef } from 'react';
import { X, AlertTriangle, ArrowLeft, Plus, Trash2, MessageCircle, Tag } from 'lucide-react';
import { createBusinessSafe } from '../utils/interactionOutbox';
import { SOCIAL_PLATFORMS, PREFERRED_CHANNEL_META, toEnglishDigits } from '../utils/format';
import DuplicateRadarBanner from './DuplicateRadarBanner';
import LeadSourcePicker from './LeadSourcePicker';

export default function QuickAddModal({ isOpen, onClose, tags, currentUser = null, onCreated, onJumpToExisting }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('تهران');
  const [district, setDistrict] = useState('');
  const [source, setSource] = useState('دیوار');
  const [leadSource, setLeadSource] = useState('');
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [preferredChannel, setPreferredChannel] = useState('');
  const [socialContacts, setSocialContacts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [duplicateInfo, setDuplicateInfo] = useState(null);

  const phoneInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setDuplicateInfo(null);
      setTimeout(() => phoneInputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleTag = (id) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  };

  const addSocialRow = () => {
    setSocialContacts((prev) => [...prev, { platform: 'whatsapp', value: '', note: '' }]);
  };

  const updateSocialRow = (idx, field, val) => {
    setSocialContacts((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row))
    );
  };

  const removeSocialRow = (idx) => {
    setSocialContacts((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() && !phone.trim()) {
      setError('حداقل «شماره تلفن» یا «نام» را وارد کنید.');
      return;
    }
    setLoading(true);
    setError(null);
    setDuplicateInfo(null);

    try {
      const cleanedSocials = socialContacts
        .map((row) => ({
          platform: row.platform || 'whatsapp',
          value: (row.value || '').trim(),
          note: (row.note || '').trim() || null,
        }))
        .filter((row) => row.value.length > 0);

      const { business: created } = await createBusinessSafe({
        payload: {
          name: name.trim() || null,
          phone: phone.trim() || null,
          city: city.trim() || null,
          district: district.trim() || null,
          source: source.trim() || null,
          lead_source: leadSource.trim() || null,
          tag_ids: selectedTagIds,
          preferred_channel: preferredChannel || null,
          social_contacts: cleanedSocials,
        },
        tagsList: tags || [],
        currentUser,
      });
      setName('');
      setPhone('');
      setDistrict('');
      setSelectedTagIds([]);
      setPreferredChannel('');
      setSocialContacts([]);
      onCreated(created);
      onClose();
    } catch (err) {
      if (err.response?.status === 409 && err.response?.data?.detail) {
        setDuplicateInfo(err.response.data.detail);
      } else {
        setError(err.response?.data?.detail || 'خطا در ثبت مشتری.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4 shrink-0">
          <div className="flex items-center gap-2">
            <Plus className="w-5 h-5 text-blue-400" />
            <h2 className="font-semibold text-zinc-100">ثبت سریع مشتری</h2>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">Ctrl+N</span>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {duplicateInfo && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm text-amber-200 space-y-2">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{duplicateInfo.message}</span>
              </div>
              {!duplicateInfo.is_other_owner && duplicateInfo.existing_id && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-amber-300/80">
                    نام ثبت‌شده: {duplicateInfo.existing_name || 'بدون نام'}
                  </span>
                  {onJumpToExisting && (
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToExisting(duplicateInfo.existing_id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 px-2.5 py-1 text-xs font-medium text-amber-200 transition"
                    >
                      باز کردن پروفایل
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">شماره تماس (فارسی یا انگلیسی)</label>
              <input
                ref={phoneInputRef}
                type="text"
                dir="ltr"
                placeholder="0912... یا 021..."
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:border-blue-500 focus:outline-none text-left font-mono"
              />
              <DuplicateRadarBanner
                phone={phone}
                className="mt-2"
                onJumpToExisting={(id) => {
                  onJumpToExisting(id);
                  onClose();
                }}
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">نام فروشگاه / شخص (اختیاری)</label>
              <input
                type="text"
                placeholder="مثلاً: تاسیسات رضایی"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">شهر</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">منطقه / بازار</label>
                <input
                  type="text"
                  placeholder="سعدی، لاله‌زار..."
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">منبع شناور</label>
                <div className="pt-0.5">
                  <LeadSourcePicker
                    value={leadSource || source}
                    onChange={(val) => {
                      setLeadSource(val || '');
                      if (val) setSource(val);
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Preferred Chat Channel */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">چت فعال در:</span>
                {preferredChannel && (
                  <button
                    type="button"
                    onClick={() => setPreferredChannel('')}
                    className="text-[10px] text-zinc-400 hover:text-zinc-200"
                  >
                    پاک کردن
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(PREFERRED_CHANNEL_META).map(([k, m]) => {
                  const active = preferredChannel === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPreferredChannel((cur) => (cur === k ? '' : k))}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition ${
                        active
                          ? m.activeBtn
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Social / Messaging Contacts */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                  پیام‌رسان‌ها و شبکه‌های اجتماعی
                </span>
                <button
                  type="button"
                  onClick={addSocialRow}
                  className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
                >
                  <Plus className="w-3.5 h-3.5" />
                  افزودن شماره پیام‌رسان
                </button>
              </div>
              {socialContacts.length > 0 && (
                <div className="space-y-2">
                  {socialContacts.map((row, idx) => {
                    const pCfg = SOCIAL_PLATFORMS[row.platform] || SOCIAL_PLATFORMS.other;
                    const hasPhoneDigits = toEnglishDigits(row.value || '').replace(/\D/g, '').length >= 7;
                    return (
                      <div key={idx} className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2 space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={row.platform}
                            onChange={(e) => updateSocialRow(idx, 'platform', e.target.value)}
                            className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                          >
                            {Object.entries(SOCIAL_PLATFORMS).map(([k, cfg]) => (
                              <option key={k} value={k}>
                                {cfg.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            dir="ltr"
                            value={row.value}
                            onChange={(e) => updateSocialRow(idx, 'value', e.target.value)}
                            placeholder={pCfg.placeholder}
                            className="flex-1 min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => removeSocialRow(idx)}
                            title="حذف ردیف"
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={row.note}
                          onChange={(e) => updateSocialRow(idx, 'note', e.target.value)}
                          placeholder="توضیح کوتاه (اختیاری، مثلاً: واتساپ خط دوم)"
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-200 placeholder-zinc-600 focus:border-blue-500 focus:outline-none"
                        />
                        {hasPhoneDigits && (
                          <DuplicateRadarBanner
                            phone={row.value}
                            onJumpToExisting={(id) => {
                              onJumpToExisting(id);
                              onClose();
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {tags.length > 0 && (
            <div>
              <label className="block text-xs text-zinc-400 mb-2">تگ‌های سریع</label>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {tags.map((tag) => {
                  const active = selectedTagIds.includes(tag.id);
                  return (
                    <button
                      type="button"
                      key={tag.id}
                      onClick={() => toggleTag(tag.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                        active
                          ? 'border-blue-400 bg-blue-500/20 text-blue-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      <Tag className="inline-block w-3 h-3 ml-1.5 text-zinc-400" />
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-5 py-2 text-sm font-medium text-white transition"
            >
              {loading ? 'در حال ثبت...' : 'ثبت مشتری'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
