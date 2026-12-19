import React, { useState, useRef } from 'react';
import { X, Upload, CheckCircle2, FileJson, Users, User, Trash2, FolderKanban } from 'lucide-react';
import { importWhatsAppPool } from '../api';

const TIER_OPTIONS = [
  { key: 'past_buyer', label: 'خریداران قدیمی', desc: 'سابقه خرید، فاکتور یا ارسال شماره کارت', cls: 'text-amber-300' },
  { key: 'warm_inquiry', label: 'استعلام‌های واقعی', desc: 'استعلام قیمت، موجودی یا مشاوره محصول', cls: 'text-blue-300' },
  { key: 'weak_reply', label: 'پاسخ‌های ضعیف / کوتاه', desc: 'پیام‌های کوتاه بدون استعلام مشخص', cls: 'text-zinc-300' },
  { key: 'no_reply', label: 'بدون پاسخ / یک‌طرفه', desc: 'سایر چت‌های آرشیو برای تکمیل تاریخچه', cls: 'text-zinc-400' },
];

export default function WhatsAppImportModal({ isOpen, onClose, onImported }) {
  const [file, setFile] = useState(null);
  const [selectedTiers, setSelectedTiers] = useState(['past_buyer', 'warm_inquiry', 'weak_reply', 'no_reply']);
  const [replaceExistingWhatsapp, setReplaceExistingWhatsapp] = useState(true);
  const [autoAssignFolders, setAutoAssignFolders] = useState(true);
  const [sharedPool, setSharedPool] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setFile(null);
    setError(null);
    setResult(null);
    setSelectedTiers(['past_buyer', 'warm_inquiry', 'weak_reply', 'no_reply']);
    setReplaceExistingWhatsapp(true);
    setAutoAssignFolders(true);
    setSharedPool(true);
    onClose();
  };

  const toggleTier = (key) => {
    setSelectedTiers((prev) =>
      prev.includes(key) ? prev.filter((t) => t !== key) : [...prev, key]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('لطفاً فایل whatsapp_full_archive.json.gz یا .json را انتخاب کنید.');
      return;
    }
    if (selectedTiers.length === 0) {
      setError('حداقل یک سطح (Tier) را برای ورود انتخاب کنید.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await importWhatsAppPool({
        file,
        replaceExistingWhatsapp,
        tiers: selectedTiers,
        autoAssignFolders,
        sharedPool,
      });
      setResult(res);
      if (onImported) onImported();
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'خطا در ورود فایل آرشیو واتساپ.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4 shrink-0">
          <div className="flex items-center gap-2">
            <FileJson className="w-5 h-5 text-cyan-400" />
            <h2 className="font-semibold text-zinc-100 text-sm">ورود آرشیو کامل واتساپ (.json.gz / .json)</h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="text-zinc-400 hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {!result ? (
            <form id="wa-import-form" onSubmit={handleSubmit} className="space-y-4">
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) {
                    setFile(dropped);
                    setError(null);
                  }
                }}
                className="border-2 border-dashed border-zinc-700 hover:border-cyan-500/70 bg-zinc-950/60 rounded-2xl p-6 text-center cursor-pointer transition space-y-2"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".gz,.json,.json.gz,application/gzip,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    if (picked) {
                      setFile(picked);
                      setError(null);
                    }
                  }}
                />
                <div className="w-10 h-10 mx-auto rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Upload className="w-5 h-5" />
                </div>
                {file ? (
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-cyan-300">{file.name}</p>
                    <p className="text-[11px] text-zinc-500">
                      {(file.size / (1024 * 1024) >= 1
                        ? `${(file.size / (1024 * 1024)).toFixed(2)} مگابایت`
                        : `${Math.round(file.size / 1024)} کیلوبایت`)} — برای تغییر کلیک کنید
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-zinc-200">
                      فایل <span className="font-mono text-cyan-300">whatsapp_full_archive.json.gz</span> را انتخاب کنید
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      ورود سریع صدها هزار پیام، نام‌گذاری خودکار از گوگل کانتکتس و پوشه‌بندی هوشمند
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceExistingWhatsapp}
                    onChange={(e) => setReplaceExistingWhatsapp(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-rose-500 focus:ring-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-rose-200 inline-flex items-center gap-1.5">
                      <Trash2 className="w-3.5 h-3.5" />
                      پاکسازی داده‌های قبلی بایگانی واتساپ قبل از ورود
                    </div>
                    <div className="text-[11px] text-rose-200/70 mt-0.5">
                      فقط سرنخ‌های قبلی بایگانی واتساپ را پاک می‌کند (مشتریان فعال و مخاطبین گوگل حفظ می‌شوند)
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoAssignFolders}
                    onChange={(e) => setAutoAssignFolders(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-cyan-500 focus:ring-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-cyan-200 inline-flex items-center gap-1.5">
                      <FolderKanban className="w-3.5 h-3.5" />
                      دسته‌بندی خودکار در پوشه‌ها بر اساس متن چت
                    </div>
                    <div className="text-[11px] text-cyan-200/70 mt-0.5">
                      پوشه‌های پیشنهادی (استخری، موتورخانه، پمپ خانگی، موتور برق، فعال/غیرفعال) را خودکار اعمال می‌کند
                    </div>
                  </div>
                </label>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-300">سطوح قابل ورود به بایگانی (Tiers)</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {TIER_OPTIONS.map((opt) => {
                    const checked = selectedTiers.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className={`flex items-start gap-2 rounded-xl border p-2.5 cursor-pointer transition ${
                          checked
                            ? 'border-cyan-500/40 bg-cyan-500/10'
                            : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTier(opt.key)}
                          className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-cyan-500 focus:ring-0"
                        />
                        <div className="min-w-0">
                          <div className={`text-xs font-medium ${opt.cls}`}>{opt.label}</div>
                          <div className="text-[10px] text-zinc-500">{opt.desc}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] text-zinc-400">مالکیت بایگانی</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSharedPool(true)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 px-3 text-xs transition ${
                      sharedPool
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 font-medium'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    بایگانی مشترک دفتر
                  </button>
                  <button
                    type="button"
                    onClick={() => setSharedPool(false)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 px-3 text-xs transition ${
                      !sharedPool
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 font-medium'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    فقط بایگانی شخصی من
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="py-4 text-center space-y-5">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-zinc-100">ورود آرشیو کامل واتساپ با موفقیت انجام شد</h3>
                <p className="text-xs text-zinc-400">
                  تمامی چت‌ها و پیام‌ها بدون تداخل با مشتریان فعال در جدول مجزا ذخیره شدند:
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3">
                  <div className="text-lg font-bold text-emerald-400">
                    {(result.created_businesses || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-emerald-200/80">مشتری جدید بایگانی</div>
                </div>
                <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 p-3">
                  <div className="text-lg font-bold text-cyan-400">
                    {(result.imported_messages || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-cyan-200/80">پیام آرشیوشده</div>
                </div>
                <div className="rounded-xl bg-blue-500/10 border border-blue-500/30 p-3">
                  <div className="text-lg font-bold text-blue-400">
                    {(result.named_from_google || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-blue-200/80">نام‌گذاری از گوگل</div>
                </div>
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3">
                  <div className="text-lg font-bold text-amber-400">
                    {(result.enriched_existing || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-amber-200/80">تکمیل مشتریان موجود</div>
                </div>
                <div className="rounded-xl bg-zinc-800/60 border border-zinc-700 p-3 col-span-2 sm:col-span-2">
                  <div className="text-lg font-bold text-zinc-300">
                    {(result.deleted_previous || 0).toLocaleString('fa-IR')}
                  </div>
                  <div className="text-[11px] text-zinc-400">رکورد قبلی پاکسازی‌شده</div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3.5 shrink-0 bg-zinc-900/80">
          {!result ? (
            <>
              <button
                type="button"
                onClick={resetAndClose}
                className="rounded-xl px-4 py-2 text-xs text-zinc-400 hover:bg-zinc-800"
              >
                انصراف
              </button>
              <button
                type="submit"
                form="wa-import-form"
                disabled={loading || !file}
                className="rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 px-5 py-2 text-xs font-medium text-white transition"
              >
                {loading ? 'در حال ورود و پردازش پیام‌ها...' : 'ورود به بایگانی'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-xl bg-blue-600 hover:bg-blue-500 px-5 py-2 text-xs font-medium text-white transition"
            >
              بستن و مشاهده بایگانی
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
