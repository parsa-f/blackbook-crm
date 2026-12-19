import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Loader2,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Trash2,
  GitMerge,
  UserPlus,
  MessageSquare,
} from 'lucide-react';
import {
  subscribeInteractionOutbox,
  retryFailedOutboxItems,
  dismissOutboxItem,
  resolveDuplicateBusinessOutboxItem,
  getOutboxSnapshot,
} from '../utils/interactionOutbox';
import {
  subscribeOfflineCacheMeta,
  getOfflineCacheMeta,
} from '../utils/offlineCache';

export default function OutboxSyncBanner({ hasBottomNav = false, onJumpToExisting }) {
  const [outbox, setOutbox] = useState(() => getOutboxSnapshot());
  const [offlineMeta, setOfflineMeta] = useState(() => getOfflineCacheMeta());
  const [expanded, setExpanded] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const [resolvingId, setResolvingId] = useState(null);
  const prevUnsyncedRef = useRef(0);
  const completedTimerRef = useRef(null);

  useEffect(() => {
    const unsubOutbox = subscribeInteractionOutbox((snap) => {
      setOutbox(snap);
      if (prevUnsyncedRef.current > 0 && snap.totalUnsynced === 0) {
        setJustCompleted(true);
        setExpanded(false);
        if (completedTimerRef.current) clearTimeout(completedTimerRef.current);
        completedTimerRef.current = setTimeout(() => {
          setJustCompleted(false);
        }, 3200);
      } else if (snap.totalUnsynced > 0) {
        setJustCompleted(false);
      }
      prevUnsyncedRef.current = snap.totalUnsynced;
    });
    const unsubMeta = subscribeOfflineCacheMeta((meta) => {
      setOfflineMeta(meta);
    });
    return () => {
      unsubOutbox();
      unsubMeta();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (completedTimerRef.current) clearTimeout(completedTimerRef.current);
    };
  }, []);

  const bottomClass = hasBottomNav ? 'bottom-20 md:bottom-4' : 'bottom-4';
  const isOffline = outbox.isOffline || offlineMeta.isOffline;

  // Compact offline mode pill when offline with empty outbox
  if (outbox.totalUnsynced === 0 && !justCompleted) {
    if (!isOffline) return null;
    return (
      <div
        className={`fixed ${bottomClass} left-3 right-3 md:right-auto md:left-4 z-[65] md:max-w-sm rounded-2xl border border-amber-500/45 bg-zinc-900/95 backdrop-blur-md px-3.5 py-2.5 shadow-2xl flex items-center gap-2.5 text-xs text-amber-200`}
      >
        <CloudOff className="w-4 h-4 text-amber-400 shrink-0" />
        <div className="min-w-0">
          <div className="font-bold text-zinc-100">حالت آفلاین (نمایش حافظه محلی)</div>
          <div className="text-[11px] text-amber-200/80">
            ثبت مشتری جدید و یادداشت‌ها ذخیره و پس از اتصال خودکار سینک می‌شود.
          </div>
        </div>
      </div>
    );
  }

  if (justCompleted && outbox.totalUnsynced === 0) {
    return (
      <div
        className={`fixed ${bottomClass} left-3 right-3 md:right-auto md:left-4 z-[65] md:max-w-sm rounded-2xl border border-emerald-500/40 bg-zinc-900/95 backdrop-blur-md px-3.5 py-2.5 shadow-2xl flex items-center gap-2 text-xs text-emerald-200`}
      >
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>همه تغییرات صف آفلاین با موفقیت در سرور ثبت شد.</span>
      </div>
    );
  }

  const hasFailures = outbox.failedCount > 0;
  const isRetrying = outbox.retryingCount > 0;

  const borderTone = hasFailures
    ? 'border-rose-500/45 bg-zinc-900/95'
    : isOffline || isRetrying
    ? 'border-amber-500/45 bg-zinc-900/95'
    : 'border-blue-500/40 bg-zinc-900/95';

  const handleResolveDuplicate = async (item) => {
    if (resolvingId) return;
    setResolvingId(item.id);
    try {
      const targetBizId = await resolveDuplicateBusinessOutboxItem(item.id, {
        mergeInteractions: true,
      });
      if (targetBizId && onJumpToExisting) {
        onJumpToExisting(targetBizId);
      }
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div
      className={`fixed ${bottomClass} left-3 right-3 md:right-auto md:left-4 z-[65] md:w-96 rounded-2xl border ${borderTone} backdrop-blur-md shadow-2xl overflow-hidden`}
    >
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {hasFailures ? (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : isOffline ? (
            <CloudOff className="w-4 h-4 text-amber-400 shrink-0" />
          ) : outbox.isProcessing || outbox.syncingCount > 0 ? (
            <Loader2 className="w-4 h-4 text-blue-400 animate-spin shrink-0" />
          ) : (
            <Cloud className="w-4 h-4 text-amber-400 shrink-0" />
          )}

          <div className="min-w-0">
            <div className="text-xs font-bold text-zinc-100 truncate">
              {hasFailures
                ? `${outbox.failedCount.toLocaleString('fa-IR')} مورد نیاز به بررسی دارد`
                : isOffline
                ? `آفلاین — ${outbox.activeCount.toLocaleString('fa-IR')} مورد در صف امن`
                : `همگام‌سازی صف پس‌زمینه: ${outbox.activeCount.toLocaleString('fa-IR')} مورد`}
            </div>
            <div className="text-[11px] text-zinc-400 truncate">
              {isOffline
                ? 'به محض اتصال اینترنت خودکار ثبت می‌شود'
                : isRetrying && outbox.lastError
                ? `تلاش مجدد خودکار (${outbox.lastError})`
                : hasFailures
                ? outbox.lastError || 'خطا در ثبت یکی از موارد صف'
                : 'در حال همگام‌سازی خودکار با سرور...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(hasFailures || isRetrying || (!outbox.isProcessing && outbox.activeCount > 0)) && !isOffline && (
            <button
              type="button"
              onClick={retryFailedOutboxItems}
              title="تلاش فوری برای ثبت"
              className="inline-flex items-center gap-1 rounded-xl bg-blue-600/90 hover:bg-blue-500 px-2.5 py-1.5 text-[11px] font-semibold text-white transition"
            >
              <RefreshCw className="w-3 h-3" />
              تلاش
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            title="مشاهده جزئیات صف"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
          >
            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-zinc-800/90 max-h-60 overflow-y-auto divide-y divide-zinc-800/70 bg-zinc-950/70">
          {outbox.items.map((item) => {
            const itemType = item.type || 'log_interaction';
            const isBizCreate = itemType === 'create_business';
            const isMoveAction = itemType === 'claim_pool' || itemType === 'phonebook_action';
            const itemTitle = isBizCreate
              ? `مشتری جدید: ${item.businessName || 'بدون نام'}`
              : itemType === 'claim_pool'
              ? `انتقال به ${item.payload?.scheduleForToday ? 'امروز من' : 'مخاطبین'}: ${item.businessName || ''}`
              : itemType === 'phonebook_action'
              ? `مخاطبین گوشی: ${item.businessName || ''}`
              : itemType === 'archive_pool'
              ? `بایگانی دائمی: ${item.businessName || ''}`
              : itemType === 'update_business' || itemType === 'bulk_qualify'
              ? `به‌روزرسانی اطلاعات: ${item.businessName || ''}`
              : itemType === 'set_folders' || itemType === 'bulk_pool_folders'
              ? `تغییر پوشه: ${item.businessName || ''}`
              : item.businessName || `مشتری #${item.businessId}`;
            const canMergeDuplicate =
              isBizCreate &&
              item.status === 'failed_permanent' &&
              item.conflictDetail?.existing_id &&
              !item.conflictDetail?.is_other_owner;

            return (
              <div
                key={item.id}
                className="px-3.5 py-2 flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-zinc-200 truncate flex items-center gap-1.5">
                    {isBizCreate || isMoveAction ? (
                      <UserPlus className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <MessageSquare className="w-3 h-3 text-sky-400 shrink-0" />
                    )}
                    <span className="truncate">{itemTitle}</span>
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate mt-0.5">
                    {item.status === 'syncing'
                      ? 'در حال ارسال به سرور...'
                      : item.status === 'failed_permanent'
                      ? `خطا: ${item.lastError || 'نامشخص'}`
                      : item.attempts > 0
                      ? `در انتظار تلاش مجدد (${item.attempts.toLocaleString('fa-IR')})`
                      : 'در صف ثبت امن'}
                  </div>
                  {canMergeDuplicate && (
                    <button
                      type="button"
                      disabled={resolvingId === item.id}
                      onClick={() => handleResolveDuplicate(item)}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-semibold text-amber-200 transition"
                    >
                      <GitMerge className="w-3 h-3" />
                      ادغام یادداشت‌ها با «{item.conflictDetail.existing_name || 'مشتری موجود'}»
                    </button>
                  )}
                </div>
                {item.status === 'failed_permanent' && (
                  <button
                    type="button"
                    onClick={() => dismissOutboxItem(item.id)}
                    title="حذف از صف"
                    className="p-1 rounded-lg text-rose-400 hover:bg-rose-500/15 transition shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
