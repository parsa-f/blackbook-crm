import React, { useState, useEffect } from 'react';
import { X, MessageSquareText, Plus, Edit3, Trash2, Save, Globe, User } from 'lucide-react';
import { createTemplate, updateTemplate, deleteTemplate } from '../api';

const TEMPLATE_CATEGORIES = {
  intro: { label: 'معرفی و کاتالوگ', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  pricing: { label: 'لیست قیمت', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  followup: { label: 'پیگیری', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  info: { label: 'اطلاعات تماس', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  general: { label: 'عمومی', cls: 'bg-zinc-800 text-zinc-300 border-zinc-700' },
};

const PLACEHOLDERS = [
  { token: '{contact_name}', label: 'نام مخاطب' },
  { token: '{business_name}', label: 'نام فروشگاه' },
  { token: '{user_name}', label: 'نام شما' },
];

export default function TemplateManagerModal({
  isOpen,
  onClose,
  templates = [],
  currentUser = null,
  onChanged,
}) {
  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('general');
  const [body, setBody] = useState('');
  const [isShared, setIsShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const isAdmin = currentUser?.role === 'admin';

  useEffect(() => {
    if (isOpen) {
      resetForm();
      setError(null);
    }
  }, [isOpen]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory('general');
    setBody('');
    setIsShared(false);
  };

  if (!isOpen) return null;

  const canModify = (tpl) => {
    if (tpl.user_id === null) return isAdmin;
    return isAdmin || tpl.user_id === currentUser?.id;
  };

  const handleStartEdit = (tpl) => {
    setEditingId(tpl.id);
    setTitle(tpl.title);
    setCategory(tpl.category || 'general');
    setBody(tpl.body);
    setIsShared(tpl.user_id === null);
    setError(null);
  };

  const insertPlaceholder = (token) => {
    setBody((prev) => (prev ? `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token}` : token));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        await updateTemplate(editingId, {
          title: title.trim(),
          body: body.trim(),
          category,
        });
      } else {
        await createTemplate({
          title: title.trim(),
          body: body.trim(),
          category,
          is_shared: isAdmin ? isShared : false,
        });
      }
      resetForm();
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ذخیره قالب پیام.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    setError(null);
    try {
      await deleteTemplate(id);
      if (editingId === id) resetForm();
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در حذف قالب.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <MessageSquareText className="w-4 h-4 text-emerald-400" />
            <h2 className="font-semibold text-zinc-100 text-sm">مدیریت قالب‌های پیام سریع</h2>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Create / Edit Form */}
          <form onSubmit={handleSubmit} className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                {editingId ? <Edit3 className="w-3.5 h-3.5 text-amber-400" /> : <Plus className="w-3.5 h-3.5 text-blue-400" />}
                {editingId ? 'ویرایش قالب پیام' : 'ساخت قالب جدید'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200"
                >
                  انصراف از ویرایش
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-zinc-400 mb-1">عنوان قالب</label>
                <input
                  type="text"
                  placeholder="مثلاً: ارسال پیش‌فاکتور"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">دسته‌بندی</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                >
                  {Object.entries(TEMPLATE_CATEGORIES).map(([key, cfg]) => (
                    <option key={key} value={key}>
                      {cfg.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between flex-wrap gap-1.5 mb-1.5">
                <label className="text-[11px] text-zinc-400">متن پیام</label>
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[10px] text-zinc-500">درج متغیر:</span>
                  {PLACEHOLDERS.map((p) => (
                    <button
                      key={p.token}
                      type="button"
                      onClick={() => insertPlaceholder(p.token)}
                      className="rounded-md border border-zinc-700 bg-zinc-900 hover:border-blue-500/50 px-1.5 py-0.5 text-[10px] text-blue-300 transition"
                    >
                      + {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="سلام {contact_name} عزیز..."
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-xs text-zinc-100 leading-6 focus:border-blue-500 focus:outline-none resize-none"
              />
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
              {isAdmin && !editingId ? (
                <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isShared}
                    onChange={(e) => setIsShared(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 text-blue-600 focus:ring-0"
                  />
                  اشتراک‌گذاری برای همه کاربران تیم (قالب عمومی)
                </label>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={saving || !title.trim() || !body.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'در حال ذخیره...' : editingId ? 'بروزرسانی قالب' : 'ذخیره قالب'}
              </button>
            </div>
          </form>

          {/* Existing Templates List */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-zinc-400">قالب‌های موجود ({templates.length})</h3>
            {templates.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-6">هنوز قالبی ثبت نشده است.</p>
            ) : (
              <div className="space-y-2">
                {templates.map((tpl) => {
                  const cat = TEMPLATE_CATEGORIES[tpl.category] || TEMPLATE_CATEGORIES.general;
                  const editable = canModify(tpl);
                  return (
                    <div
                      key={tpl.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-zinc-100">{tpl.title}</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-md border ${cat.cls}`}>
                            {cat.label}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                            {tpl.user_id === null ? (
                              <>
                                <Globe className="w-2.5 h-2.5 text-emerald-400" />
                                عمومی
                              </>
                            ) : (
                              <>
                                <User className="w-2.5 h-2.5 text-blue-400" />
                                شخصی
                              </>
                            )}
                          </span>
                        </div>

                        {editable && (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handleStartEdit(tpl)}
                              title="ویرایش"
                              className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-blue-300 transition"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(tpl.id)}
                              title="حذف"
                              className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-rose-400 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 whitespace-pre-wrap leading-6">{tpl.body}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
