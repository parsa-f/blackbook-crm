import React, { useState, useEffect, useRef } from 'react';
import { Tag, ChevronDown, X, Plus } from 'lucide-react';
import { fetchLeadSources } from '../api';

export default function LeadSourcePicker({
  value = '',
  options: externalOptions = null,
  onChange,
  placeholder = '+ منبع مشتری',
  compact = false,
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [localOptions, setLocalOptions] = useState([]);
  const inputRef = useRef(null);

  useEffect(() => {
    if (externalOptions && externalOptions.length > 0) {
      setLocalOptions(externalOptions);
      return;
    }
    if (!open) return;
    fetchLeadSources()
      .then((res) => setLocalOptions(res || []))
      .catch(() => {});
  }, [open, externalOptions]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const allOptions = Array.from(
    new Set([...(externalOptions || localOptions || []), ...(value ? [value] : [])])
  ).filter(Boolean);

  const trimmed = query.trim();
  const filtered = trimmed
    ? allOptions.filter((o) => o.toLowerCase().includes(trimmed.toLowerCase()))
    : allOptions;
  const exactExists = trimmed && allOptions.some((o) => o.trim() === trimmed);

  const commitValue = async (nextVal) => {
    setOpen(false);
    setQuery('');
    if (onChange) {
      await onChange(nextVal || null);
    }
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((s) => !s)}
        className={`inline-flex items-center gap-1 rounded-lg border transition disabled:opacity-40 ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
        } ${
          value
            ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
            : 'border-dashed border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500'
        }`}
      >
        <Tag className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
        <span className="truncate max-w-[130px]">{value || placeholder}</span>
        <ChevronDown className={compact ? 'w-2.5 h-2.5 opacity-70' : 'w-3 h-3 opacity-70'} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-30 space-y-1.5">
            <div className="flex items-center gap-1">
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (trimmed) {
                      commitValue(trimmed);
                    }
                  } else if (e.key === 'Escape') {
                    setOpen(false);
                  }
                }}
                placeholder="جستجو یا تایپ منبع جدید..."
                className="flex-1 min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
              {value && (
                <button
                  type="button"
                  onClick={() => commitValue(null)}
                  title="پاک کردن منبع"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-300 hover:bg-zinc-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {trimmed && !exactExists && (
              <button
                type="button"
                onClick={() => commitValue(trimmed)}
                className="w-full flex items-center gap-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/35 px-2.5 py-1.5 text-xs text-indigo-200 font-medium text-right"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">ثبت «{trimmed}»</span>
              </button>
            )}

            <div className="max-h-44 overflow-y-auto space-y-0.5">
              {filtered.length === 0 ? (
                <div className="text-[11px] text-zinc-500 text-center py-2">
                  Enter را بزنید تا ثبت شود
                </div>
              ) : (
                filtered.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => commitValue(opt)}
                    className={`w-full text-right rounded-lg px-2.5 py-1.5 text-xs transition ${
                      opt === value
                        ? 'bg-indigo-500/20 text-indigo-200 font-medium'
                        : 'text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    {opt}
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
