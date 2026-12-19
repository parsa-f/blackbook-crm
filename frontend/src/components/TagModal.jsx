import React, { useState } from 'react';
import { X, Tag, Trash2 } from 'lucide-react';
import { createTag, deleteTag } from '../api';
import { TAG_CATEGORIES, TAG_COLORS } from '../utils/format';

export default function TagModal({ isOpen, onClose, tags = [], onChanged }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('product');
  const [color, setColor] = useState('#3b82f6');
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    try {
      await createTag({ name: name.trim(), category, color });
      setName('');
      onChanged();
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (tagId) => {
    await deleteTag(tagId);
    onChanged();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-blue-400" />
            <h2 className="font-semibold text-zinc-100 text-sm">مدیریت و ساخت تگ‌ها</h2>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">نام تگ جدید</label>
              <input
                autoFocus
                type="text"
                placeholder="مثلاً: پمپ، عمده‌فروش، خوش‌برخورد"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">دسته‌بندی تگ</label>
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(TAG_CATEGORIES).map(([key, info]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setCategory(key);
                      setColor(info.defaultColor);
                    }}
                    className={`rounded-xl border px-2 py-2 text-xs transition ${
                      category === key
                        ? 'border-blue-500 bg-blue-500/15 text-blue-300 font-medium'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    {info.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {TAG_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 rounded-full transition transform ${
                      color === c ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>

              <button
                type="submit"
                disabled={loading || !name.trim()}
                className="rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white shrink-0"
              >
                {loading ? '...' : '+ افزودن'}
              </button>
            </div>
          </form>

          {/* Existing Tags List */}
          {tags.length > 0 && (
            <div className="pt-4 border-t border-zinc-800 space-y-2.5">
              <h3 className="text-xs font-medium text-zinc-400">تگ‌های موجود ({tags.length})</h3>
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {tags.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-xl bg-zinc-950 border border-zinc-800/80 px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Tag className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span className="text-xs text-zinc-200 truncate">{t.name}</span>
                      <span className="text-[10px] text-zinc-500">
                        ({TAG_CATEGORIES[t.category]?.label || t.category})
                      </span>
                    </div>
                    <button
                      onClick={() => handleDelete(t.id)}
                      title="حذف تگ"
                      className="text-zinc-500 hover:text-rose-400 p-1 rounded-lg hover:bg-rose-500/10 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
