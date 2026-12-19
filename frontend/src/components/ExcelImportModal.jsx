import React, { useState, useRef } from 'react';
import { X, FileSpreadsheet, Upload, CheckCircle2, ArrowRight, Sparkles, Layers, AlertTriangle, Tag } from 'lucide-react';
import { previewExcelImport, commitExcelImport } from '../api';

const TARGET_FIELDS = [
  { key: 'name', label: 'نام فروشگاه / شرکت' },
  { key: 'phone', label: 'شماره تماس اصلی (موبایل)' },
  { key: 'secondary_phone', label: 'شماره دوم / تلفن ثابت (اختیاری)' },
  { key: 'contact_name', label: 'نام مدیر یا مسئول فروش (اختیاری)' },
  { key: 'city', label: 'شهر / استان' },
  { key: 'district', label: 'منطقه / بازار' },
  { key: 'address', label: 'آدرس کامل' },
  { key: 'source', label: 'منبع (در صورت وجود ستون)' },
];

export default function ExcelImportModal({ isOpen, onClose, tags, onImported }) {
  const [step, setStep] = useState(1); // 1: upload, 2: mapping, 3: done
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selectedSheet, setSelectedSheet] = useState(null);
  const [mapping, setMapping] = useState({});
  const [defaultSource, setDefaultSource] = useState('اکسل');
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [skipGoogleDuplicates, setSkipGoogleDuplicates] = useState(true);
  const [syncToGoogle, setSyncToGoogle] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setStep(1);
    setFile(null);
    setPreview(null);
    setSelectedSheet(null);
    setMapping({});
    setSelectedTagIds([]);
    setSkipGoogleDuplicates(true);
    setSyncToGoogle(false);
    setError(null);
    setResult(null);
    onClose();
  };

  const handleFileSelect = async (selectedFile, sheetOverride = null) => {
    if (!selectedFile) return;
    setError(null);
    setLoading(true);
    try {
      const data = await previewExcelImport(selectedFile, sheetOverride);
      setFile(selectedFile);
      setPreview(data);
      setSelectedSheet(data.selected_sheet);
      setMapping(data.suggested_mapping || {});
      if (!sheetOverride) {
        setDefaultSource(selectedFile.name.replace(/\.(xlsx|xlsm|csv)$/i, ''));
      }
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در خواندن فایل.');
    } finally {
      setLoading(false);
    }
  };

  const handleSheetChange = async (newSheet) => {
    if (!file) return;
    await handleFileSelect(file, newSheet);
  };

  const toggleTag = (id) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  };

  const handleCommit = async () => {
    if (!mapping.name && !mapping.phone && !mapping.secondary_phone) {
      setError('حداقل باید ستون «نام» یا «شماره تماس» را مشخص کنید.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await commitExcelImport({
        file,
        mapping,
        defaultSource,
        tagIds: selectedTagIds,
        sheetName: selectedSheet,
        skipGoogleDuplicates,
        syncToGoogle,
      });
      setResult(res);
      setStep(3);
      onImported();
    } catch (err) {
      const detail = err.response?.data?.detail;
      const msg = typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail.map((d) => d.msg).join(' | ')
          : 'خطا در ایمپورت اطلاعات. لاگ داکر را چک کنید.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const mappedValues = new Set(Object.values(mapping).filter(Boolean));
  const extraColumns = (preview?.headers || []).filter(
    (h) => !mappedValues.has(h) && !['ردیف', '#', 'No', 'ID'].includes(h)
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4 shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
            <h2 className="font-semibold text-zinc-100 text-sm">ایمپورت هوشمند اکسل / CSV</h2>
          </div>
          <button onClick={resetAndClose} className="text-zinc-400 hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {step === 1 && (
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileSelect(e.dataTransfer.files?.[0]);
              }}
              className="border-2 border-dashed border-zinc-700 hover:border-emerald-500/70 bg-zinc-950/60 rounded-2xl p-10 text-center cursor-pointer transition space-y-3"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xlsm,.csv"
                className="hidden"
                onChange={(e) => handleFileSelect(e.target.files?.[0])}
              />
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Upload className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-zinc-200">
                  {loading ? 'در حال خواندن ستون‌های فایل...' : 'فایل اکسل (.xlsx) یا CSV را اینجا بکشید یا کلیک کنید'}
                </p>
                <p className="text-xs text-zinc-500 leading-relaxed">
                  پشتیبانی از فایل‌های چندشیتی، چند شماره در یک سلول، حذف خودکار «ثبت نشده» و شماره‌های ماسک‌شده، و ذخیره ستون‌های اضافه.
                </p>
              </div>
            </div>
          )}

          {step === 2 && preview && (
            <div className="space-y-5">
              {/* File Info + Multi-Sheet Selector */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-zinc-950 border border-zinc-800 px-4 py-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-zinc-200 font-medium truncate">{preview.filename}</span>
                  <span className="text-emerald-400 shrink-0">({preview.total_rows} ردیف)</span>
                </div>

                {preview.sheets && preview.sheets.length > 1 && (
                  <div className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-blue-400" />
                    <span className="text-zinc-400">شیت:</span>
                    <select
                      value={selectedSheet || ''}
                      disabled={loading}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                    >
                      {preview.sheets.map((sh) => (
                        <option key={sh} value={sh}>
                          {sh}
                        </option>
                      ))}
                      <option value="__ALL__">همه شیت‌ها ({preview.sheets.length} شیت)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Column Mapping */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-300">تطبیق ستون‌های فایل با سیستم</h3>
                  <span className="inline-flex items-center gap-1 text-[11px] text-blue-400">
                    <Sparkles className="w-3 h-3" />
                    تطبیق خودکار انجام شد
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {TARGET_FIELDS.map((field) => (
                    <div key={field.key} className="space-y-1">
                      <label className="block text-[11px] text-zinc-400">{field.label}</label>
                      <select
                        value={mapping[field.key] || ''}
                        onChange={(e) =>
                          setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="">— انتخاب نشده —</option>
                        {preview.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Unmapped Extra Columns Notice */}
              {extraColumns.length > 0 && (
                <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3.5 space-y-2">
                  <p className="text-[11px] text-blue-300">
                    ستون‌های زیر (به‌جز مقادیر خالی و «ثبت نشده») در بخش <strong>اطلاعات تکمیلی و شواهد</strong> هر مشتری ذخیره می‌شوند:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {extraColumns.map((col) => (
                      <span
                        key={col}
                        className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300"
                      >
                        {col}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Default Source & Batch Tags */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1.5">منبع پیش‌فرض برای این فایل</label>
                  <input
                    type="text"
                    value={defaultSource}
                    onChange={(e) => setDefaultSource(e.target.value)}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                {tags.length > 0 && (
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1.5">تگ مشترک برای همه ردیف‌ها (اختیاری)</label>
                    <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                      {tags.map((t) => {
                        const active = selectedTagIds.includes(t.id);
                        return (
                          <button
                            type="button"
                            key={t.id}
                            onClick={() => toggleTag(t.id)}
                            className={`px-2 py-1 rounded-lg text-[11px] border transition ${
                              active
                                ? 'border-blue-400 bg-blue-500/20 text-blue-200'
                                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                            }`}
                          >
                            <Tag className="inline-block w-2.5 h-2.5 ml-1 text-zinc-400" />
                            {t.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Google Contacts Duplicate Radar & Sync Options */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2.5">
                {preview.duplicate_summary && (preview.duplicate_summary.crm_count > 0 || preview.duplicate_summary.google_count > 0) && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-1.5 text-xs text-amber-200">
                    <div className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        رادار تکراری‌ها:{' '}
                        {preview.duplicate_summary.crm_count > 0 && `${preview.duplicate_summary.crm_count} شماره در CRM`}
                        {preview.duplicate_summary.crm_count > 0 && preview.duplicate_summary.google_count > 0 && ' • '}
                        {preview.duplicate_summary.google_count > 0 && `${preview.duplicate_summary.google_count} شماره در گوگل کانتکتس دفتر`}
                      </span>
                    </div>
                    {preview.duplicate_summary.google_samples?.length > 0 && (
                      <div className="text-[11px] text-amber-300/90 space-y-0.5 pr-6">
                        {preview.duplicate_summary.google_samples.slice(0, 4).map((s) => (
                          <div key={`${s.row_num}-${s.phone}`}>
                            ردیف {s.row_num}: <span className="font-mono" dir="ltr">{s.phone}</span> ← در گوگل: <strong>{s.google_name}</strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipGoogleDuplicates}
                      onChange={(e) => setSkipGoogleDuplicates(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-blue-600 focus:ring-0"
                    />
                    رد کردن خودکار شماره‌هایی که قبلاً توسط همکاران در گوگل کانتکتس دفتر ذخیره شده‌اند
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncToGoogle}
                      onChange={(e) => setSyncToGoogle(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-emerald-600 focus:ring-0"
                    />
                    ثبت خودکار شماره‌های جدید در گوگل کانتکتس (پیش‌فرض خاموش برای جلوگیری از شلوغ شدن گوشی)
                  </label>
                </div>
              </div>

              {/* Mini Preview Table */}
              {preview.sample_rows?.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-zinc-500">پیش‌نمایش ۳ ردیف اول:</p>
                  <div className="overflow-x-auto rounded-xl border border-zinc-800">
                    <table className="w-full text-[11px] text-right">
                      <thead className="bg-zinc-950 text-zinc-400">
                        <tr>
                          {preview.headers.slice(0, 5).map((h) => (
                            <th key={h} className="px-3 py-2 font-medium whitespace-nowrap border-b border-zinc-800">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                        {preview.sample_rows.slice(0, 3).map((r, idx) => (
                          <tr key={idx}>
                            {preview.headers.slice(0, 5).map((h) => (
                              <td key={h} className="px-3 py-1.5 whitespace-nowrap max-w-[160px] truncate">
                                {r[h] || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 3 && result && (
            <div className="py-6 text-center space-y-5">
              <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-zinc-100">ایمپورت با موفقیت انجام شد</h3>
                <p className="text-xs text-zinc-400">از مجموع {result.total_rows} ردیف پردازش‌شده:</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-lg mx-auto">
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3">
                  <div className="text-xl font-bold text-emerald-400">{result.imported}</div>
                  <div className="text-[11px] text-emerald-200/80">ثبت جدید</div>
                </div>
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3">
                  <div className="text-xl font-bold text-amber-400">{result.skipped_duplicates}</div>
                  <div className="text-[11px] text-amber-200/80">تکراری در CRM</div>
                </div>
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3">
                  <div className="text-xl font-bold text-rose-400">{result.skipped_google_duplicates || 0}</div>
                  <div className="text-[11px] text-rose-200/80">موجود در گوگل دفتر</div>
                </div>
                <div className="rounded-xl bg-zinc-800/60 border border-zinc-700 p-3">
                  <div className="text-xl font-bold text-zinc-300">{result.skipped_empty}</div>
                  <div className="text-[11px] text-zinc-400">ردیف ناقص</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Error Bar (Always Visible above Footer) */}
        {error && (
          <div className="mx-5 mb-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200 shrink-0">
            {error}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3.5 shrink-0 bg-zinc-900/80">
          {step === 2 ? (
            <>
              <button
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                انتخاب فایل دیگر
              </button>
              <button
                onClick={handleCommit}
                disabled={loading}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-5 py-2 text-xs font-medium text-white transition"
              >
                {loading ? 'در حال ایمپورت...' : `شروع ایمپورت (${preview?.total_rows || 0} ردیف)`}
              </button>
            </>
          ) : step === 3 ? (
            <div className="w-full flex justify-end">
              <button
                onClick={resetAndClose}
                className="rounded-xl bg-blue-600 hover:bg-blue-500 px-5 py-2 text-xs font-medium text-white"
              >
                بستن و مشاهده لیست
              </button>
            </div>
          ) : (
            <div className="w-full flex justify-end">
              <button
                onClick={resetAndClose}
                className="rounded-xl px-4 py-2 text-xs text-zinc-400 hover:bg-zinc-800"
              >
                بستن
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
