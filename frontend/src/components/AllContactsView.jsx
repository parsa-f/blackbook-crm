import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  Users,
  Phone,
  MessageCircle,
  Folder,
  X,
  CheckSquare,
  Square,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
  Plus,
  CheckCircle2,
  Tag,
  Settings,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  CalendarClock,
  Trash2,
} from 'lucide-react';
import {
  fetchAllContacts,
  fetchFolders,
  fetchLeadSources,
  bulkRescheduleFollowups,
} from '../api';
import {
  updateBusinessSafe,
  setBusinessFoldersSafe,
} from '../utils/interactionOutbox';
import {
  WA_CLASSIFICATION_META,
  CUSTOMER_GRADE_META,
  CUSTOMER_ROLE_META,
  PREFERRED_CHANNEL_META,
  getWhatsAppDirectUrl,
  formatPersianWeekdayDate,
  formatPersianTimeTehran,
  formatPersianOverdueBadge,
  addBusinessDays,
} from '../utils/format';
import { isNativePlatform, openWhatsAppChatDirect } from '../utils/native';
import LeadSourcePicker from './LeadSourcePicker';
import JalaliDateTimePicker from './JalaliDateTimePicker';
import SoftBadge, { FolderIcon, FolderBadge } from './SoftBadge';

const ALL_CONTACTS_FILTERS_KEY = 'blackbook_all_contacts_filters_v1';

function readAllContactsFilters() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(ALL_CONTACTS_FILTERS_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

export default function AllContactsView({
  allTags = [],
  ownerScopeParams = { ownerId: null, scope: '' },
  onSelectBusiness,
  onOpenQuickSend,
  onOpenQuickAdd,
  onChangedRefresh,
  onOpenSettings,
  onBack,
  onRefresh,
  isRefreshing = false,
  refreshTrigger = 0,
  isVisible = true,
  uiMode = 'soft',
}) {
  const isSoft = uiMode === 'soft';
  const initialFiltersRef = useRef(null);
  if (initialFiltersRef.current === null) {
    initialFiltersRef.current = readAllContactsFilters();
  }
  const initF = initialFiltersRef.current;

  const [items, setItems] = useState([]);
  const [folders, setFolders] = useState([]);
  const [leadSources, setLeadSources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [summary, setSummary] = useState({
    total_filtered: 0,
    total_active: 0,
    counts_by_grade: {},
    counts_by_role: {},
    counts_by_channel: {},
    available_suffixes: [],
  });

  // Multi-Dimensional AND Filters
  const [selectedFolderIds, setSelectedFolderIds] = useState(() =>
    Array.isArray(initF.selectedFolderIds) ? initF.selectedFolderIds : []
  );
  const [folderMatch, setFolderMatch] = useState(() => initF.folderMatch || 'all'); // 'all' | 'any'
  const [gradeFilter, setGradeFilter] = useState(() => initF.gradeFilter || 'all');
  const [roleFilter, setRoleFilter] = useState(() => initF.roleFilter || 'all');
  const [channelFilter, setChannelFilter] = useState(() => initF.channelFilter || 'all');
  const [leadSourceFilter, setLeadSourceFilter] = useState(() => initF.leadSourceFilter || 'all');
  const [suffixFilter, setSuffixFilter] = useState(() => initF.suffixFilter || 'all');
  const [selectedTagIds, setSelectedTagIds] = useState(() =>
    Array.isArray(initF.selectedTagIds) ? initF.selectedTagIds : []
  );
  const [search, setSearch] = useState(() => initF.search || '');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(
        ALL_CONTACTS_FILTERS_KEY,
        JSON.stringify({
          selectedFolderIds,
          folderMatch,
          gradeFilter,
          roleFilter,
          channelFilter,
          leadSourceFilter,
          suffixFilter,
          selectedTagIds,
          search,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [
    selectedFolderIds,
    folderMatch,
    gradeFilter,
    roleFilter,
    channelFilter,
    leadSourceFilter,
    suffixFilter,
    selectedTagIds,
    search,
  ]);

  // Selection, Popovers & Bulk Actions
  const [selectedBizIds, setSelectedBizIds] = useState([]);
  const [folderPopoverBizId, setFolderPopoverBizId] = useState(null);
  const [bulkRescheduleOpen, setBulkRescheduleOpen] = useState(false);
  const [customFollowupIso, setCustomFollowupIso] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [mobileDropdown, setMobileDropdown] = useState(null); // null | 'folders' | 'gradeRole' | 'more'

  const reqAbortRef = useRef(null);
  const reqSeqRef = useRef(0);
  const lastSearchRef = useRef(search);
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  const itemsCountRef = useRef(0);
  itemsCountRef.current = items.length;
  const mainRef = useRef(null);
  const scrollTopRef = useRef(0);
  const isVisibleRef = useRef(isVisible);
  isVisibleRef.current = isVisible;
  const backOverlayRef = useRef({});
  backOverlayRef.current = {
    folderPopoverBizId,
    bulkRescheduleOpen,
    mobileDropdown,
  };

  const ownerId = ownerScopeParams?.ownerId ?? null;
  const scope = ownerScopeParams?.scope || '';

  useEffect(() => {
    if (isVisible && mainRef.current && scrollTopRef.current > 0) {
      const target = scrollTopRef.current;
      requestAnimationFrame(() => {
        if (mainRef.current) mainRef.current.scrollTop = target;
      });
    }
  }, [isVisible]);

  useEffect(() => {
    const onBeforeBack = (e) => {
      if (!isVisibleRef.current) return;
      const s = backOverlayRef.current;
      if (s.mobileDropdown) {
        e.preventDefault();
        setMobileDropdown(null);
      } else if (s.folderPopoverBizId) {
        e.preventDefault();
        setFolderPopoverBizId(null);
      } else if (s.bulkRescheduleOpen) {
        e.preventDefault();
        setBulkRescheduleOpen(false);
      }
    };
    window.addEventListener('blackbook:before-back', onBeforeBack);
    return () => window.removeEventListener('blackbook:before-back', onBeforeBack);
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadFolders = useCallback(async () => {
    try {
      const fData = await fetchFolders('active', { ownerId, scope });
      if (Array.isArray(fData)) setFolders(fData);
    } catch (err) {
      console.error('Failed to load active folders', err);
    }
  }, [ownerId, scope]);

  const loadLeadSources = useCallback(async () => {
    try {
      const lsData = await fetchLeadSources();
      if (Array.isArray(lsData)) setLeadSources(lsData);
    } catch (err) {
      console.error('Failed to load lead sources', err);
    }
  }, []);

  const loadContacts = useCallback(
    async (offsetVal = 0, append = false, { silent = false } = {}) => {
      if (!append && reqAbortRef.current) {
        reqAbortRef.current.abort();
      }
      const controller = new AbortController();
      reqAbortRef.current = controller;
      const reqSeq = ++reqSeqRef.current;

      if (append) setLoadingMore(true);
      else if (!silent) setLoading(true);
      if (!silent) setLoadError(null);

      const pageSize = typeof window !== 'undefined' && window.innerWidth < 768 ? 20 : 50;
      const fetchLimit =
        silent && !append && offsetVal === 0
          ? Math.max(pageSize, Math.min(itemsCountRef.current || pageSize, 200))
          : pageSize;

      try {
        const res = await fetchAllContacts(
          {
            q: search,
            tagIds: selectedTagIds,
            folderIds: selectedFolderIds,
            folderMatch,
            customerGrade: gradeFilter,
            customerRole: roleFilter,
            preferredChannel: channelFilter,
            leadSource: leadSourceFilter,
            suffix: suffixFilter,
            ownerId,
            scope,
            limit: fetchLimit,
            offset: offsetVal,
          },
          { signal: controller.signal }
        );
        if (reqSeq !== reqSeqRef.current) return;
        if (!res || typeof res !== 'object' || !Array.isArray(res.items)) {
          throw new Error('پاسخ نامعتبر از سرور برای همه مخاطبین.');
        }
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setSummary({
          total_filtered: Number(res.total_filtered) || 0,
          total_active: Number(res.total_active) || 0,
          counts_by_grade: res.counts_by_grade || {},
          counts_by_role: res.counts_by_role || {},
          counts_by_channel: res.counts_by_channel || {},
          available_suffixes: Array.isArray(res.available_suffixes) ? res.available_suffixes : [],
        });
      } catch (err) {
        const canceled =
          err?.code === 'ERR_CANCELED' ||
          err?.name === 'CanceledError' ||
          err?.name === 'AbortError' ||
          controller.signal.aborted;
        if (canceled || reqSeq !== reqSeqRef.current) return;
        console.error('Failed to load all contacts', err);
        setLoadError(err?.response?.data?.detail || err?.message || 'خطا در بارگذاری لیست همه مخاطبین.');
      } finally {
        if (reqSeq === reqSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      search,
      selectedTagIds,
      selectedFolderIds,
      folderMatch,
      gradeFilter,
      roleFilter,
      channelFilter,
      leadSourceFilter,
      suffixFilter,
      ownerId,
      scope,
    ]
  );

  useEffect(() => {
    loadFolders();
  }, [loadFolders, refreshTrigger]);

  useEffect(() => {
    loadLeadSources();
  }, [loadLeadSources, refreshTrigger]);

  useEffect(() => {
    const searchChanged = lastSearchRef.current !== search;
    lastSearchRef.current = search;
    const onlyTriggerChanged = lastRefreshTriggerRef.current !== refreshTrigger;
    lastRefreshTriggerRef.current = refreshTrigger;
    const silent = onlyTriggerChanged && !searchChanged && itemsCountRef.current > 0;
    const delay = searchChanged ? 220 : 0;
    const timer = setTimeout(() => {
      loadContacts(0, false, { silent });
    }, delay);
    return () => clearTimeout(timer);
  }, [loadContacts, refreshTrigger, search]);

  useEffect(() => {
    return () => {
      if (reqAbortRef.current) reqAbortRef.current.abort();
    };
  }, []);

  const hasActiveFilter =
    selectedFolderIds.length > 0 ||
    gradeFilter !== 'all' ||
    roleFilter !== 'all' ||
    channelFilter !== 'all' ||
    leadSourceFilter !== 'all' ||
    suffixFilter !== 'all' ||
    selectedTagIds.length > 0 ||
    Boolean(search.trim());

  const resetAllFilters = () => {
    setSelectedFolderIds([]);
    setGradeFilter('all');
    setRoleFilter('all');
    setChannelFilter('all');
    setLeadSourceFilter('all');
    setSuffixFilter('all');
    setSelectedTagIds([]);
    setSearch('');
  };

  const toggleFolderFilter = (fid) => {
    setSelectedFolderIds((prev) =>
      prev.includes(fid) ? prev.filter((id) => id !== fid) : [...prev, fid]
    );
  };

  const toggleTagFilter = (tid) => {
    setSelectedTagIds((prev) =>
      prev.includes(tid) ? prev.filter((id) => id !== tid) : [...prev, tid]
    );
  };

  const toggleSelectBiz = (id) => {
    setSelectedBizIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllOnPage = () => {
    const pageIds = items.map((b) => b.id);
    const allSel = pageIds.length > 0 && pageIds.every((id) => selectedBizIds.includes(id));
    if (allSel) {
      setSelectedBizIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedBizIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleFieldChange = async (biz, field, value) => {
    const clean = value || null;
    const prev = biz[field] || null;
    setItems((list) => list.map((b) => (b.id === biz.id ? { ...b, [field]: clean } : b)));
    try {
      const res = await updateBusinessSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        patch: { [field]: clean },
        businessSnapshot: biz,
      });
      if (res.queued) {
        showToast('تغییر در صف آفلاین ذخیره شد.');
      } else {
        if (field === 'lead_source') loadLeadSources();
        if (onChangedRefresh) onChangedRefresh();
      }
    } catch {
      setItems((list) => list.map((b) => (b.id === biz.id ? { ...b, [field]: prev } : b)));
      showToast('خطا در ذخیره تغییرات.');
    }
  };

  const handleToggleBizFolder = async (biz, folderObj) => {
    const current = biz.folders || [];
    const exists = current.some((f) => f.id === folderObj.id);
    const next = exists ? current.filter((f) => f.id !== folderObj.id) : [...current, folderObj];
    setItems((list) => list.map((b) => (b.id === biz.id ? { ...b, folders: next } : b)));
    try {
      const res = await setBusinessFoldersSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        folderIds: next.map((f) => f.id),
        folderObjects: next,
        businessSnapshot: biz,
      });
      if (!res.queued && Array.isArray(res.folders)) {
        setItems((list) => list.map((b) => (b.id === biz.id ? { ...b, folders: res.folders } : b)));
        loadFolders();
      } else if (res.queued) {
        showToast('تغییر پوشه در صف آفلاین ذخیره شد.');
      }
    } catch {
      setItems((list) => list.map((b) => (b.id === biz.id ? { ...b, folders: current } : b)));
      showToast('خطا در تغییر پوشه.');
    }
  };

  const getTodayFollowupIso = () => {
    const TEHRAN_OFFSET_MS = 3.5 * 60 * 60 * 1000;
    const teh = new Date(Date.now() + TEHRAN_OFFSET_MS);
    const nextHour = Math.min(23, teh.getUTCHours() + 1);
    teh.setUTCHours(nextHour, 0, 0, 0);
    return new Date(teh.getTime() - TEHRAN_OFFSET_MS).toISOString();
  };

  const handleBulkReschedule = async (nextFollowupIso, label) => {
    if (selectedBizIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await bulkRescheduleFollowups({
        business_ids: selectedBizIds,
        next_followup_at: nextFollowupIso,
        summary: nextFollowupIso
          ? `تغییر زمان پیگیری به ${label}`
          : 'حذف از صف پیگیری',
      });
      const count = Number(res?.updated_count ?? selectedBizIds.length);
      setSelectedBizIds([]);
      setBulkRescheduleOpen(false);
      setCustomFollowupIso('');
      await loadContacts(0, false, { silent: true });
      if (onChangedRefresh) onChangedRefresh();
      showToast(
        nextFollowupIso
          ? `پیگیری ${count.toLocaleString('fa-IR')} مخاطب به «${label}» منتقل شد.`
          : `${count.toLocaleString('fa-IR')} مخاطب از صف پیگیری خارج شد.`
      );
    } catch (err) {
      showToast(err?.response?.data?.detail || 'خطا در تغییر تاریخ پیگیری.');
    } finally {
      setBulkBusy(false);
    }
  };

  const renderFollowupChip = (biz) => {
    if (!biz.next_followup_at || !biz.followup_bucket) return null;
    if (biz.followup_bucket === 'overdue') {
      return (
        <span className="text-[10px] px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/35 text-rose-300 font-medium">
          {formatPersianOverdueBadge(biz.next_followup_at)}
        </span>
      );
    }
    if (biz.followup_bucket === 'today') {
      return (
        <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/35 text-amber-300 font-medium">
          امروز {formatPersianTimeTehran(biz.next_followup_at)}
        </span>
      );
    }
    return (
      <span className="text-[10px] px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-sky-300">
        {formatPersianWeekdayDate(biz.next_followup_at)}
      </span>
    );
  };

  const allPageSelected = items.length > 0 && items.every((b) => selectedBizIds.includes(b.id));

  return (
    <main
      ref={mainRef}
      onScroll={(e) => {
        if (isVisibleRef.current) scrollTopRef.current = e.currentTarget.scrollTop;
      }}
      className="flex-1 min-w-0 min-h-0 w-full max-w-full h-full overflow-y-auto overflow-x-hidden bg-zinc-950 relative pb-28 md:pb-16"
    >
      {toast && (
        <div className="fixed bottom-24 md:bottom-5 left-4 right-4 sm:right-auto sm:left-5 z-40 rounded-xl border border-blue-500/40 bg-zinc-900 px-4 py-2.5 text-xs text-blue-200 shadow-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Floating Multi-Select Bulk Follow-up Bar (Active Contacts) */}
      {selectedBizIds.length > 0 && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1rem)] sm:w-[95%] max-w-xl rounded-2xl border border-zinc-700/90 bg-zinc-900/95 backdrop-blur-md shadow-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs text-zinc-100 font-semibold">
              <span>{selectedBizIds.length.toLocaleString('fa-IR')} مخاطب انتخاب‌شده</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedBizIds([]);
                  setBulkRescheduleOpen(false);
                  setCustomFollowupIso('');
                }}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 underline"
              >
                لغو انتخاب
              </button>
            </div>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setBulkRescheduleOpen((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:opacity-40 ${
                bulkRescheduleOpen
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span>تغییر روز پیگیری</span>
            </button>
          </div>

          {bulkRescheduleOpen && (
            <div className="pt-2 border-t border-zinc-800 space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleBulkReschedule(getTodayFollowupIso(), 'امروز')}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                >
                  امروز
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    handleBulkReschedule(
                      addBusinessDays(new Date(), 1).toISOString(),
                      'فردای کاری'
                    )
                  }
                  className="rounded-xl border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                >
                  فردای کاری
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    handleBulkReschedule(
                      addBusinessDays(new Date(), 2).toISOString(),
                      '۲ روز کاری بعد'
                    )
                  }
                  className="rounded-xl border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                >
                  ۲ روز کاری
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    handleBulkReschedule(
                      addBusinessDays(new Date(), 3).toISOString(),
                      '۳ روز کاری بعد'
                    )
                  }
                  className="rounded-xl border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                >
                  ۳ روز کاری
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    handleBulkReschedule(
                      addBusinessDays(new Date(), 5).toISOString(),
                      'هفته آینده'
                    )
                  }
                  className="rounded-xl border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                >
                  هفته آینده
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleBulkReschedule(null, '')}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 transition disabled:opacity-40"
                >
                  <Trash2 className="w-3 h-3 shrink-0" />
                  حذف پیگیری
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <JalaliDateTimePicker
                  value={customFollowupIso}
                  onChange={setCustomFollowupIso}
                  placeholder="انتخاب تاریخ دلخواه..."
                  className="flex-1 min-w-0"
                />
                <button
                  type="button"
                  disabled={!customFollowupIso || bulkBusy}
                  onClick={() =>
                    handleBulkReschedule(
                      customFollowupIso,
                      formatPersianWeekdayDate(customFollowupIso) || 'تاریخ انتخابی'
                    )
                  }
                  className="shrink-0 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3.5 py-1.5 text-xs font-bold text-white transition"
                >
                  ثبت
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="max-w-6xl mx-auto p-3 sm:p-4 space-y-3">
        {/* Unified Minimal Header & Floating Popover Filter Bar (Mobile & Desktop) */}
        <section className="relative z-20 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 md:p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 hover:bg-zinc-800 px-2 md:px-2.5 py-1.5 text-xs font-medium text-zinc-200 shrink-0 transition"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span className="hidden sm:inline">بازگشت</span>
                </button>
              )}
              <Users className="w-4 h-4 md:w-5 md:h-5 text-blue-400 shrink-0" />
              <h1 className="text-sm md:text-base font-bold text-zinc-100 truncate">همه مخاطبین</h1>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 font-semibold shrink-0">
                {summary.total_active.toLocaleString('fa-IR')}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenQuickAdd && (
                <button
                  type="button"
                  onClick={onOpenQuickAdd}
                  className="hidden sm:inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 px-2.5 py-1.5 text-xs font-medium text-white transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  مخاطب جدید
                </button>
              )}
              <button
                type="button"
                disabled={isRefreshing || loading}
                onClick={() => {
                  if (onRefresh) onRefresh();
                  else {
                    loadFolders();
                    loadLeadSources();
                    loadContacts(0, false, { silent: items.length > 0 });
                  }
                }}
                title="بروزرسانی لیست همه مخاطبین"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-50 p-2 sm:px-2.5 sm:py-1.5 text-xs text-cyan-300 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">بروزرسانی</span>
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => onOpenSettings('tools')}
                  title="تنظیمات و ابزارها"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-blue-500/50 p-2 sm:px-2.5 sm:py-1.5 text-xs text-zinc-200 transition"
                >
                  <Settings className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span className="hidden sm:inline">تنظیمات</span>
                </button>
              )}
            </div>
          </div>

          {/* Click-outside backdrop */}
          {mobileDropdown && (
            <div
              className="fixed inset-0 z-30 bg-black/25 md:bg-transparent"
              onClick={() => setMobileDropdown(null)}
            />
          )}

          {/* Unified Search + 3 Compact Popover Triggers (Stacked on mobile, 1 row on desktop) */}
          {(() => {
            const gradeRoleCount =
              (gradeFilter !== 'all' ? 1 : 0) + (roleFilter !== 'all' ? 1 : 0);
            const extraCount =
              (channelFilter !== 'all' ? 1 : 0) +
              selectedTagIds.length +
              (suffixFilter !== 'all' ? 1 : 0) +
              (leadSourceFilter !== 'all' ? 1 : 0);
            return (
              <div className="relative space-y-2">
                <div className="flex flex-col md:flex-row md:items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="جستجو نام، شماره، شهر یا منطقه..."
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-950 pr-9 pl-8 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none transition"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 md:flex md:items-center gap-1.5 shrink-0">
                    {/* Trigger 1: Product Folders */}
                    <div className="md:relative">
                      <button
                        type="button"
                        onClick={() => setMobileDropdown((c) => (c === 'folders' ? null : 'folders'))}
                        className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                          mobileDropdown === 'folders' || selectedFolderIds.length > 0
                            ? 'border-blue-500/60 bg-blue-500/15 text-blue-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                          <Folder className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                          <span className="truncate">پوشه‌ها</span>
                          {selectedFolderIds.length > 0 && (
                            <span className="px-1.5 rounded-full bg-blue-500 text-white text-[10px] font-bold shrink-0">
                              {selectedFolderIds.length.toLocaleString('fa-IR')}
                            </span>
                          )}
                        </span>
                        {mobileDropdown === 'folders' ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                      </button>

                      {mobileDropdown === 'folders' && (
                        <div className="absolute top-full inset-x-0 md:inset-x-auto md:left-0 mt-2 md:w-80 z-40 rounded-xl border border-zinc-700/80 bg-zinc-950 p-2.5 space-y-2 shadow-2xl max-h-[70dvh] overflow-y-auto">
                          <div className="flex items-center justify-between gap-2 px-1 pb-1 border-b border-zinc-800/80">
                            <span className="text-[11px] font-semibold text-zinc-300">پوشه محصولی (تیک چندتایی)</span>
                            {selectedFolderIds.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setFolderMatch((m) => (m === 'all' ? 'any' : 'all'))}
                                className="text-[10px] px-2 py-0.5 rounded-md border border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                              >
                                {folderMatch === 'all' ? 'اشتراک (AND)' : 'حداقل یکی (OR)'}
                              </button>
                            )}
                          </div>

                          {folders.length === 0 ? (
                            <div className="text-xs text-zinc-500 py-3 text-center">پوشه‌ای تعریف نشده است.</div>
                          ) : (
                            <div className="space-y-1 max-h-60 overflow-y-auto">
                              {folders.map((f) => {
                                const active = selectedFolderIds.includes(f.id);
                                return (
                                  <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => toggleFolderFilter(f.id)}
                                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs border transition ${
                                      active
                                        ? 'bg-blue-500/15 border-blue-500/40 text-zinc-100 font-medium'
                                        : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                                    }`}
                                  >
                                    <span className="inline-flex items-center gap-2 min-w-0">
                                      {active ? (
                                        <CheckSquare className="w-4 h-4 text-blue-400 shrink-0" />
                                      ) : (
                                        <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                                      )}
                                      <FolderIcon folder={f} className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                                      <span className="truncate">{f.name}</span>
                                    </span>
                                    <span className="text-[11px] text-zinc-400 shrink-0">
                                      {(f.business_count || 0).toLocaleString('fa-IR')}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80">
                            {selectedFolderIds.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setSelectedFolderIds([])}
                                className="text-[11px] text-zinc-400 hover:text-zinc-200 px-1"
                              >
                                پاک کردن انتخاب‌ها
                              </button>
                            ) : (
                              <span className="text-[10px] text-zinc-500 px-1">چند پوشه را همزمان تیک بزنید</span>
                            )}
                            <button
                              type="button"
                              onClick={() => setMobileDropdown(null)}
                              className="rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1 text-[11px] font-semibold text-white"
                            >
                              تأیید و بستن
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Trigger 2: Grade & Role */}
                    <div className="md:relative">
                      <button
                        type="button"
                        onClick={() => setMobileDropdown((c) => (c === 'gradeRole' ? null : 'gradeRole'))}
                        className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                          mobileDropdown === 'gradeRole' || gradeRoleCount > 0
                            ? 'border-blue-500/60 bg-blue-500/15 text-blue-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                          <Tag className="w-3.5 h-3.5 shrink-0 text-blue-400" />
                          <span className="truncate">سطح و نقش</span>
                          {gradeRoleCount > 0 && (
                            <span className="px-1.5 rounded-full bg-blue-500 text-white text-[10px] font-bold shrink-0">
                              {gradeRoleCount.toLocaleString('fa-IR')}
                            </span>
                          )}
                        </span>
                        {mobileDropdown === 'gradeRole' ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                      </button>

                      {mobileDropdown === 'gradeRole' && (
                        <div className="absolute top-full inset-x-0 md:inset-x-auto md:left-0 mt-2 md:w-80 z-40 rounded-xl border border-zinc-700/80 bg-zinc-950 p-2.5 space-y-3 shadow-2xl max-h-[70dvh] overflow-y-auto">
                          <div className="flex items-center justify-between px-1 pb-1 border-b border-zinc-800/80">
                            <span className="text-[11px] font-semibold text-zinc-300">سطح و نقش مشتری</span>
                            <button
                              type="button"
                              onClick={() => setMobileDropdown(null)}
                              className="text-[11px] text-blue-400 font-medium"
                            >
                              بستن
                            </button>
                          </div>

                          <div className="space-y-1">
                            <div className="text-[11px] text-zinc-400 px-1">سطح مشتری:</div>
                            {Object.entries(CUSTOMER_GRADE_META).map(([k, m]) => {
                              const active = gradeFilter === k;
                              const cnt = summary.counts_by_grade?.[k] || 0;
                              return (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => setGradeFilter((cur) => (cur === k ? 'all' : k))}
                                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs border transition ${
                                    active
                                      ? 'bg-blue-500/15 border-blue-500/40 text-zinc-100 font-medium'
                                      : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                                  }`}
                                >
                                  <span className="inline-flex items-center gap-2">
                                    {active ? (
                                      <CheckSquare className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                    ) : (
                                      <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                    )}
                                    <span>{m.label}</span>
                                  </span>
                                  <span className="text-[11px] text-zinc-400">
                                    {cnt.toLocaleString('fa-IR')}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="space-y-1">
                            <div className="text-[11px] text-zinc-400 px-1">نقش مشتری:</div>
                            {Object.entries(CUSTOMER_ROLE_META).map(([k, m]) => {
                              const active = roleFilter === k;
                              const cnt = summary.counts_by_role?.[k] || 0;
                              return (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => setRoleFilter((cur) => (cur === k ? 'all' : k))}
                                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs border transition ${
                                    active
                                      ? 'bg-blue-500/15 border-blue-500/40 text-zinc-100 font-medium'
                                      : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                                  }`}
                                >
                                  <span className="inline-flex items-center gap-2">
                                    {active ? (
                                      <CheckSquare className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                    ) : (
                                      <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                    )}
                                    <span>{m.label}</span>
                                  </span>
                                  <span className="text-[11px] text-zinc-400">
                                    {cnt.toLocaleString('fa-IR')}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80">
                            {gradeRoleCount > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setGradeFilter('all');
                                  setRoleFilter('all');
                                }}
                                className="text-[11px] text-zinc-400 hover:text-zinc-200 px-1"
                              >
                                پاک کردن سطح و نقش
                              </button>
                            ) : (
                              <span />
                            )}
                            <button
                              type="button"
                              onClick={() => setMobileDropdown(null)}
                              className="rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1 text-[11px] font-semibold text-white"
                            >
                              تأیید و بستن
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Trigger 3: More Filters (Channel, Tags, Suffix, Source) */}
                    <div className="md:relative">
                      <button
                        type="button"
                        onClick={() => setMobileDropdown((c) => (c === 'more' ? null : 'more'))}
                        className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                          mobileDropdown === 'more' || extraCount > 0
                            ? 'border-blue-500/60 bg-blue-500/15 text-blue-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                          <span className="truncate">فیلترها</span>
                          {extraCount > 0 && (
                            <span className="px-1.5 rounded-full bg-blue-500 text-white text-[10px] font-bold shrink-0">
                              {extraCount.toLocaleString('fa-IR')}
                            </span>
                          )}
                        </span>
                        {mobileDropdown === 'more' ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                      </button>

                      {mobileDropdown === 'more' && (
                        <div className="absolute top-full inset-x-0 md:inset-x-auto md:left-0 mt-2 md:w-80 z-40 rounded-xl border border-zinc-700/80 bg-zinc-950 p-2.5 space-y-3 shadow-2xl max-h-[70dvh] overflow-y-auto">
                          <div className="flex items-center justify-between px-1 pb-1 border-b border-zinc-800/80">
                            <span className="text-[11px] font-semibold text-zinc-300">پیام‌رسان، تگ، پسوند و منبع</span>
                            <button
                              type="button"
                              onClick={() => setMobileDropdown(null)}
                              className="text-[11px] text-blue-400 font-medium"
                            >
                              بستن
                            </button>
                          </div>

                          {/* Preferred Channel */}
                          <div className="space-y-1">
                            <div className="text-[11px] text-zinc-400 px-1">پیام‌رسان اصلی:</div>
                            <div className="grid grid-cols-2 gap-1">
                              {Object.entries(PREFERRED_CHANNEL_META).map(([k, m]) => {
                                const active = channelFilter === k;
                                const cnt = summary.counts_by_channel?.[k] || 0;
                                return (
                                  <button
                                    key={k}
                                    type="button"
                                    onClick={() => setChannelFilter((cur) => (cur === k ? 'all' : k))}
                                    className={`flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-[11px] border transition ${
                                      active
                                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100 font-medium'
                                        : 'border-zinc-800/80 bg-zinc-900/60 text-zinc-300'
                                    }`}
                                  >
                                    <span className="inline-flex items-center gap-1.5 min-w-0">
                                      {active ? (
                                        <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                      ) : (
                                        <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                      )}
                                      <span className="truncate">{m.label}</span>
                                    </span>
                                    <span className="text-[10px] text-zinc-400 shrink-0">
                                      {cnt.toLocaleString('fa-IR')}
                                    </span>
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                onClick={() => setChannelFilter((cur) => (cur === 'none' ? 'all' : 'none'))}
                                className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] border transition ${
                                  channelFilter === 'none'
                                    ? 'bg-zinc-700/60 border-zinc-400 text-zinc-100 font-medium'
                                    : 'border-zinc-800/80 bg-zinc-900/60 text-zinc-300'
                                }`}
                              >
                                {channelFilter === 'none' ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                )}
                                <span>نامشخص</span>
                              </button>
                            </div>
                          </div>

                          {/* Suffix & Lead Source */}
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={suffixFilter}
                              onChange={(e) => setSuffixFilter(e.target.value)}
                              className="rounded-xl border border-zinc-800 bg-zinc-900 px-2 py-2 text-[11px] text-zinc-200 focus:border-blue-500 focus:outline-none"
                            >
                              <option value="all">پسوند: همه</option>
                              {(summary.available_suffixes || []).map((suf) => (
                                <option key={suf} value={suf}>
                                  {suf}
                                </option>
                              ))}
                            </select>

                            <select
                              value={leadSourceFilter}
                              onChange={(e) => setLeadSourceFilter(e.target.value)}
                              className="rounded-xl border border-zinc-800 bg-zinc-900 px-2 py-2 text-[11px] text-zinc-200 focus:border-blue-500 focus:outline-none"
                            >
                              <option value="all">منبع: همه</option>
                              {leadSources.map((ls) => (
                                <option key={ls} value={ls}>
                                  {ls}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Multi-Select Tags */}
                          {allTags.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[11px] text-zinc-400 px-1">تگ‌ها (تیک چندتایی):</div>
                              <div className="space-y-1 max-h-44 overflow-y-auto">
                                {allTags.map((t) => {
                                  const active = selectedTagIds.includes(t.id);
                                  return (
                                    <button
                                      key={t.id}
                                      type="button"
                                      onClick={() => toggleTagFilter(t.id)}
                                      className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs border transition ${
                                        active
                                          ? 'bg-blue-500/15 border-blue-500/40 text-blue-100 font-medium'
                                          : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                                      }`}
                                    >
                                      {active ? (
                                        <CheckSquare className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                      ) : (
                                        <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                      )}
                                      <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                                      <span className="truncate">{t.name}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80">
                            {hasActiveFilter ? (
                              <button
                                type="button"
                                onClick={() => {
                                  resetAllFilters();
                                  setMobileDropdown(null);
                                }}
                                className="text-[11px] text-rose-300 hover:text-rose-200 px-1"
                              >
                                پاک کردن همه فیلترها
                              </button>
                            ) : (
                              <span />
                            )}
                            <button
                              type="button"
                              onClick={() => setMobileDropdown(null)}
                              className="rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1 text-[11px] font-semibold text-white"
                            >
                              تأیید و بستن
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Active Filter Summary Pills (Mobile & Desktop) */}
                {(selectedFolderIds.length > 0 ||
                  gradeRoleCount > 0 ||
                  extraCount > 0) && (
                  <div className="flex flex-wrap items-center gap-1">
                    {selectedFolderIds.map((fid) => {
                      const f = folders.find((item) => item.id === fid);
                      if (!f) return null;
                      return (
                        <button
                          key={fid}
                          type="button"
                          onClick={() => toggleFolderFilter(fid)}
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] text-cyan-200"
                        >
                          <span>{f.name}</span>
                          <X className="w-3 h-3" />
                        </button>
                      );
                    })}
                    {selectedFolderIds.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setFolderMatch((m) => (m === 'all' ? 'any' : 'all'))}
                        className="inline-flex items-center rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-200"
                      >
                        {folderMatch === 'all' ? 'حالت: AND' : 'حالت: OR'}
                      </button>
                    )}
                    {gradeFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setGradeFilter('all')}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-200"
                      >
                        <span>{CUSTOMER_GRADE_META[gradeFilter]?.label || gradeFilter}</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    {roleFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setRoleFilter('all')}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-200"
                      >
                        <span>{CUSTOMER_ROLE_META[roleFilter]?.label || roleFilter}</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    {channelFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setChannelFilter('all')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-200"
                      >
                        <span>
                          {channelFilter === 'none'
                            ? 'پیام‌رسان نامشخص'
                            : PREFERRED_CHANNEL_META[channelFilter]?.label || channelFilter}
                        </span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    {selectedTagIds.map((tid) => {
                      const t = allTags.find((item) => item.id === tid);
                      if (!t) return null;
                      return (
                        <button
                          key={tid}
                          type="button"
                          onClick={() => toggleTagFilter(tid)}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-200"
                        >
                          <span>{t.name}</span>
                          <X className="w-3 h-3" />
                        </button>
                      );
                    })}
                    {suffixFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setSuffixFilter('all')}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300"
                      >
                        <span>پسوند: {suffixFilter}</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    {leadSourceFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setLeadSourceFilter('all')}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300"
                      >
                        <span>منبع: {leadSourceFilter}</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </section>

        {/* Filtered Count & Reset */}
        <div className="flex items-center justify-between gap-2 px-1 text-xs text-zinc-400 flex-wrap">
          <div className="flex items-center gap-3">
            <span>
              نمایش {items.length.toLocaleString('fa-IR')} از {summary.total_filtered.toLocaleString('fa-IR')} مخاطب منطبق
            </span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllOnPage}
                className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
              >
                {allPageSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                {allPageSelected ? 'لغو انتخاب صفحه' : 'انتخاب همه در صفحه'}
              </button>
            )}
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-blue-400 hover:text-blue-300 text-[11px]"
            >
              پاک کردن فیلترها
            </button>
          )}
        </div>

        {/* Contact Cards */}
        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-xs text-zinc-500">
            در حال بارگذاری همه مخاطبین...
          </div>
        ) : loadError && items.length === 0 ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-950/20 p-8 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
            <p className="text-sm font-medium text-rose-200">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                loadFolders();
                loadLeadSources();
                loadContacts(0, false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-medium text-white transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تلاش مجدد
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-zinc-600 mx-auto" />
            <p className="text-sm font-medium text-zinc-300">
              {hasActiveFilter ? 'هیچ مخاطبی با ترکیب فیلترهای فعلی پیدا نشد' : 'هنوز مخاطب فعالی ثبت نشده است'}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs text-blue-400 hover:text-blue-300 underline"
              >
                پاک کردن فیلترها
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2">
              {items.map((biz) => {
                const isChecked = selectedBizIds.includes(biz.id);
                const bizFolders = biz.folders || [];
                const bizFolderIds = new Set(bizFolders.map((f) => f.id));
                const isPopoverOpen = folderPopoverBizId === biz.id;
                const waUrl = getWhatsAppDirectUrl(biz.phone_normalized);
                const isCompetitor = biz.customer_role === 'competitor';

                return (
                  <article
                    key={biz.id}
                    className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition relative ${
                      isCompetitor
                        ? 'border-rose-500/75 bg-rose-950/30 ring-1 ring-rose-500/30'
                        : isChecked
                        ? 'border-blue-500/60 bg-blue-950/15'
                        : 'border-zinc-800/90 bg-zinc-900/75 hover:border-zinc-700/90'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectBiz(biz.id)}
                            className="mt-0.5 rounded border-zinc-700 bg-zinc-950 text-blue-500 focus:ring-0 shrink-0 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1 flex-wrap">
                              <button
                                type="button"
                                dir="auto"
                                onClick={() => onSelectBusiness && onSelectBusiness(biz.id)}
                                className="text-[13px] font-bold text-zinc-100 hover:text-blue-300 truncate text-right transition max-w-full leading-snug"
                              >
                                {biz.name || 'مشتری بدون نام'}
                              </button>
                              {biz.contact_suffix && (
                                <span dir="ltr" className="text-[9px] font-mono font-bold px-1 py-0.5 rounded bg-purple-500/20 border border-purple-500/35 text-purple-200">
                                  [{biz.contact_suffix}]
                                </span>
                              )}
                              {renderFollowupChip(biz)}
                            </div>

                            {biz.phone_normalized && (
                              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 flex-wrap">
                                <span className="inline-flex items-center gap-1 font-mono text-zinc-300" dir="ltr">
                                  <Phone className="w-2.5 h-2.5 text-zinc-500" />
                                  {biz.phone_normalized}
                                </span>
                                <LeadSourcePicker
                                  compact
                                  value={biz.lead_source || ''}
                                  options={leadSources}
                                  onChange={(val) => handleFieldChange(biz, 'lead_source', val)}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap justify-end gap-1 shrink-0 max-w-[44%]">
                          {isSoft ? (
                            <>
                              <SoftBadge type="grade" value={biz.customer_grade} compact />
                              <SoftBadge type="role" value={biz.customer_role} compact />
                              <SoftBadge type="classification" value={biz.wa_classification} compact />
                              <SoftBadge type="channel" value={biz.preferred_channel} compact />
                            </>
                          ) : (
                            <>
                              {biz.customer_grade && CUSTOMER_GRADE_META[biz.customer_grade] && (
                                <span className={`text-[9px] px-1.5 py-0.5 rounded border font-medium ${CUSTOMER_GRADE_META[biz.customer_grade].badge}`}>
                                  {CUSTOMER_GRADE_META[biz.customer_grade].shortLabel}
                                </span>
                              )}
                              {biz.customer_role && CUSTOMER_ROLE_META[biz.customer_role] && (
                                <span className={`text-[9px] px-1.5 py-0.5 rounded border font-medium ${CUSTOMER_ROLE_META[biz.customer_role].badge}`}>
                                  {CUSTOMER_ROLE_META[biz.customer_role].label}
                                </span>
                              )}
                              {biz.wa_classification && WA_CLASSIFICATION_META[biz.wa_classification] && (
                                <span className={`text-[9px] px-1.5 py-0.5 rounded border font-medium ${WA_CLASSIFICATION_META[biz.wa_classification].badge}`}>
                                  {WA_CLASSIFICATION_META[biz.wa_classification].shortLabel}
                                </span>
                              )}
                              {biz.preferred_channel && PREFERRED_CHANNEL_META[biz.preferred_channel] && (
                                <span
                                  title={`پیام‌رسان اصلی: ${PREFERRED_CHANNEL_META[biz.preferred_channel].label}`}
                                  className={`inline-flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded border font-medium ${PREFERRED_CHANNEL_META[biz.preferred_channel].badge}`}
                                >
                                  <MessageCircle className="w-2.5 h-2.5 shrink-0" />
                                  {PREFERRED_CHANNEL_META[biz.preferred_channel].label}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Folders + Tags Row */}
                      <div className="flex flex-wrap items-center gap-1">
                        {bizFolders.map((f) => (
                          <FolderBadge key={f.id} folder={f} compact />
                        ))}

                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setFolderPopoverBizId((cur) => (cur === biz.id ? null : biz.id))}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] border border-dashed border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 transition"
                          >
                            <Folder className="w-2.5 h-2.5" />
                            پوشه
                          </button>
                          {isPopoverOpen && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setFolderPopoverBizId(null)} />
                              <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-20 space-y-1 max-h-56 overflow-y-auto">
                                {folders.map((f) => {
                                  const checked = bizFolderIds.has(f.id);
                                  return (
                                    <label key={f.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-800 cursor-pointer text-xs text-zinc-200">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => handleToggleBizFolder(biz, f)}
                                        className="rounded border-zinc-700 bg-zinc-950 text-blue-500 focus:ring-0"
                                      />
                                      <FolderIcon folder={f} className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                                      <span className="truncate">{f.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>

                        {(biz.tags || []).map((t) => (
                          <span key={t.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-zinc-950 border border-zinc-800 text-zinc-300">
                            <Tag className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                            {t.name}
                          </span>
                        ))}
                      </div>

                      {/* Inline Grade, Role, Purchase Status & Preferred Channel Selectors */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                        <select
                          value={biz.customer_grade || ''}
                          onChange={(e) => handleFieldChange(biz, 'customer_grade', e.target.value)}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200 focus:border-blue-500 focus:outline-none min-w-0"
                        >
                          <option value="">سطح</option>
                          {Object.entries(CUSTOMER_GRADE_META).map(([k, m]) => (
                            <option key={k} value={k}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={biz.customer_role || ''}
                          onChange={(e) => handleFieldChange(biz, 'customer_role', e.target.value)}
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] focus:outline-none min-w-0 ${
                            isCompetitor
                              ? 'border-rose-500/70 bg-rose-950/60 text-rose-200 font-bold'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-200 focus:border-blue-500'
                          }`}
                        >
                          <option value="">نقش</option>
                          {Object.entries(CUSTOMER_ROLE_META).map(([k, m]) => (
                            <option key={k} value={k}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={biz.wa_classification || ''}
                          onChange={(e) => handleFieldChange(biz, 'wa_classification', e.target.value)}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200 focus:border-blue-500 focus:outline-none min-w-0"
                        >
                          <option value="">وضعیت خرید</option>
                          {Object.entries(WA_CLASSIFICATION_META).map(([k, m]) => (
                            <option key={k} value={k}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={biz.preferred_channel || ''}
                          onChange={(e) => handleFieldChange(biz, 'preferred_channel', e.target.value)}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200 focus:border-blue-500 focus:outline-none min-w-0"
                        >
                          <option value="">چت فعال</option>
                          {Object.entries(PREFERRED_CHANNEL_META).map(([k, m]) => (
                            <option key={k} value={k}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1 pt-1.5 border-t border-zinc-800/70 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onSelectBusiness && onSelectBusiness(biz.id)}
                        className="flex-1 min-w-[90px] inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 py-1 px-2 text-[11px] font-semibold text-blue-200 transition"
                      >
                        پروفایل
                      </button>

                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            if (isNativePlatform()) {
                              e.preventDefault();
                              openWhatsAppChatDirect(biz.phone_normalized, { business: biz });
                            }
                          }}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 py-1 px-2 text-[11px] font-medium text-emerald-200 transition"
                        >
                          <ExternalLink className="w-3 h-3" />
                          واتساپ
                        </a>
                      )}

                      {biz.phone_normalized && onOpenQuickSend && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenQuickSend({
                              business: biz,
                              target: { phone: biz.phone_normalized, contactName: '', contactId: null },
                            })
                          }
                          title="ارسال سریع"
                          className="inline-flex items-center justify-center rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 py-1 px-1.5 text-[11px] text-emerald-200 transition"
                        >
                          <MessageCircle className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {items.length < summary.total_filtered && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => loadContacts(items.length, true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-5 py-2.5 text-xs font-medium text-zinc-200 transition"
                >
                  {loadingMore
                    ? 'در حال بارگذاری...'
                    : `نمایش بیشتر (${items.length.toLocaleString('fa-IR')} از ${summary.total_filtered.toLocaleString('fa-IR')})`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
