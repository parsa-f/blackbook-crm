import React, { useMemo } from 'react';
import { Calendar, Check, Sparkles, RotateCcw } from 'lucide-react';
import { parsePersianNote } from '../utils/persianNoteParser';

export default function NoteSmartSuggestion({
  text = '',
  currentStatus = '',
  currentFollowupDate = '',
  onApply,
  onClearFollowup,
}) {
  const parsed = useMemo(() => parsePersianNote(text), [text]);

  if (!parsed.hasMatch) return null;

  const statusMatches = !parsed.status || currentStatus === parsed.status;
  const dateMatches =
    !parsed.nextFollowupIso ||
    (currentFollowupDate &&
      Math.abs(new Date(currentFollowupDate).getTime() - new Date(parsed.nextFollowupIso).getTime()) < 60000);
  const isApplied = statusMatches && dateMatches;

  return (
    <div className="flex items-center justify-between gap-2 flex-wrap rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[11px] text-indigo-200">
      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
        <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
        <span className="text-indigo-300 font-medium">تشخیص خودکار:</span>
        {parsed.displayDateLabel && (
          <span className="inline-flex items-center gap-1 rounded-md bg-indigo-950/80 border border-indigo-500/30 px-1.5 py-0.5 text-indigo-100">
            <Calendar className="w-3 h-3 text-indigo-300" />
            {parsed.displayDateLabel}
          </span>
        )}
        {parsed.statusLabel && (
          <span className="inline-flex items-center rounded-md bg-zinc-900/90 border border-zinc-700 px-1.5 py-0.5 text-zinc-200">
            وضعیت: {parsed.statusLabel}
          </span>
        )}
      </div>

      {isApplied ? (
        <div className="inline-flex items-center gap-1.5 shrink-0">
          <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
            <Check className="w-3.5 h-3.5" />
            اعمال شد
          </span>
          {onClearFollowup && parsed.nextFollowupIso && (
            <button
              type="button"
              onClick={onClearFollowup}
              className="inline-flex items-center gap-0.5 rounded-md border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              لغو
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() =>
            onApply &&
            onApply({
              status: parsed.status,
              nextFollowupIso: parsed.nextFollowupIso,
            })
          }
          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-medium text-white shrink-0 transition"
        >
          اعمال
        </button>
      )}
    </div>
  );
}
