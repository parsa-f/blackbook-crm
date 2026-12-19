import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  BookUser,
  RefreshCw,
  ArrowRight,
  Phone,
  MessageCircle,
  UserPlus,
  Archive,
  Folder,
  Tag,
  Plus,
  X,
  CheckCircle2,
  CheckSquare,
  Square,
  Sparkles,
  Users,
  Settings,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Cloud,
} from 'lucide-react';
import {
  fetchPhonebookLeads,
  importGoogleToPhonebook,
  fetchFolders,
  fetchLeadSources,
  attachTag,
  detachTag,
  createTag,
} from '../api';
import {
  phonebookBulkActionSafe,
  updateBusinessSafe,
  setBusinessFoldersSafe,
} from '../utils/interactionOutbox';
import {
  CUSTOMER_GRADE_META,
  CUSTOMER_ROLE_META,
} from '../utils/format';
import LeadSourcePicker from './LeadSourcePicker';
import SoftBadge, { FolderIcon, FolderBadge } from './SoftBadge';

const PHONEBOOK_FILTERS_KEY = 'blackbook_phonebook_filters_v1';

function readPhonebookFilters() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(PHONEBOOK_FILTERS_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

export default function PhonebookView({
  allTags = [],
  googleActive = false,
  onTagsChanged,
  onSelectBusiness,
  onOpenQuickSend,
  onClaimedRefresh,
  onGoAllContacts,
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
    initialFiltersRef.current = readPhonebookFilters();
  }
  const initF = initialFiltersRef.current;

  const [items, setItems] = useState([]);
  const [folders, setFolders] = useState([]);
  const [leadSources, setLeadSources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [summary, setSummary] = useState({
    total_filtered: 0,
    total_phonebook: 0,
    untagged_count: 0,
    available_suffixes: [],
  });

  // Filters
  const [search, setSearch] = useState(() => initF.search || '');
  const [untaggedOnly, setUntaggedOnly] = useState(() => Boolean(initF.untaggedOnly));
  const [suffixFilter, setSuffixFilter] = useState(() => initF.suffixFilter || 'all');
  const [selectedFolderIds, setSelectedFolderIds] = useState(() =>
    Array.isArray(initF.selectedFolderIds) ? initF.selectedFolderIds : []
  );
  const [folderMatch, setFolderMatch] = useState(() => initF.folderMatch || 'all');
  const [leadSourceFilter, setLeadSourceFilter] = useState(() => initF.leadSourceFilter || 'all');
  const [tagFilter, setTagFilter] = useState(() => initF.tagFilter || '');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(
        PHONEBOOK_FILTERS_KEY,
        JSON.stringify({
          search,
          untaggedOnly,
          suffixFilter,
          selectedFolderIds,
          folderMatch,
          leadSourceFilter,
          tagFilter,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [search, untaggedOnly, suffixFilter, selectedFolderIds, folderMatch, leadSourceFilter, tagFilter]);

  // Import state
  const [importingGoogle, setImportingGoogle] = useState(false);
  const [refreshGoogleFirst, setRefreshGoogleFirst] = useState(false);
  const [importReport, setImportReport] = useState(null);

  // Per-card & bulk state
  const [folderPopoverBizId, setFolderPopoverBizId] = useState(null);
  const [tagPopoverBizId, setTagPopoverBizId] = useState(null);
  const [newTagInput, setNewTagInput] = useState('');
  const [selectedBizIds, setSelectedBizIds] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFolderOpen, setBulkFolderOpen] = useState(false);
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkTagText, setBulkTagText] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [toast, setToast] = useState(null);
  const [mobileDropdown, setMobileDropdown] = useState(null); // null | 'folders' | 'filters'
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
    tagPopoverBizId,
    bulkFolderOpen,
    bulkTagOpen,
    mobileDropdown,
  };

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
      } else if (s.tagPopoverBizId) {
        e.preventDefault();
        setTagPopoverBizId(null);
      } else if (s.bulkFolderOpen) {
        e.preventDefault();
        setBulkFolderOpen(false);
      } else if (s.bulkTagOpen) {
        e.preventDefault();
        setBulkTagOpen(false);
      }
    };
    window.addEventListener('blackbook:before-back', onBeforeBack);
    return () => window.removeEventListener('blackbook:before-back', onBeforeBack);
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadMeta = useCallback(async () => {
    try {
      const [fList, lsList] = await Promise.all([
        fetchFolders('phonebook'),
        fetchLeadSources(),
      ]);
      setFolders(fList || []);
      setLeadSources(lsList || []);
    } catch {
      // ignore
    }
  }, []);

  const loadPhonebook = useCallback(
    async (offsetVal = 0, append = false, { silent = false } = {}) => {
      if (append) setLoadingMore(true);
      else if (!silent) setLoading(true);
      const pageSize = typeof window !== 'undefined' && window.innerWidth < 768 ? 20 : 50;
      const fetchLimit =
        silent && !append && offsetVal === 0
          ? Math.max(pageSize, Math.min(itemsCountRef.current || pageSize, 200))
          : pageSize;
      try {
        const res = await fetchPhonebookLeads({
          search,
          suffix: suffixFilter,
          folderIds: selectedFolderIds,
          folderMatch,
          leadSource: leadSourceFilter,
          tag: tagFilter,
          untaggedOnly,
          limit: fetchLimit,
          offset: offsetVal,
        });
        setItems((prev) => (append ? [...prev, ...(res.items || [])] : res.items || []));
        setSummary({
          total_filtered: res.total_filtered || 0,
          total_phonebook: res.total_phonebook || 0,
          untagged_count: res.untagged_count || 0,
          available_suffixes: res.available_suffixes || [],
        });
      } catch (err) {
        console.error('Failed to load phonebook', err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [search, suffixFilter, selectedFolderIds, folderMatch, leadSourceFilter, tagFilter, untaggedOnly]
  );

  useEffect(() => {
    loadMeta();
  }, [loadMeta, refreshTrigger]);

  useEffect(() => {
    const onlyTriggerChanged = lastRefreshTriggerRef.current !== refreshTrigger;
    lastRefreshTriggerRef.current = refreshTrigger;
    const silent = onlyTriggerChanged && itemsCountRef.current > 0;
    const timer = setTimeout(() => {
      loadPhonebook(0, false, { silent });
    }, silent ? 0 : 180);
    return () => clearTimeout(timer);
  }, [loadPhonebook, refreshTrigger]);

  const handleImportFromGoogle = async () => {
    if (importingGoogle) return;
    setImportingGoogle(true);
    setImportReport(null);
    try {
      const res = await importGoogleToPhonebook(refreshGoogleFirst);
      setImportReport(res);
      await loadMeta();
      await loadPhonebook(0, false);
      if (onClaimedRefresh) onClaimedRefresh();
      showToast(`${(res.imported_new || 0).toLocaleString('fa-IR')} مخاطب جدید به مخزن مخاطبین گوشی اضافه شد.`);
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در دریافت مخاطبین گوگل.');
    } finally {
      setImportingGoogle(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setUntaggedOnly(false);
    setSuffixFilter('all');
    setSelectedFolderIds([]);
    setLeadSourceFilter('all');
    setTagFilter('');
  };

  const hasActiveFilter =
    Boolean(search.trim()) ||
    untaggedOnly ||
    suffixFilter !== 'all' ||
    selectedFolderIds.length > 0 ||
    leadSourceFilter !== 'all' ||
    Boolean(tagFilter);

  const toggleFolderFilter = (fid) => {
    setSelectedFolderIds((prev) =>
      prev.includes(fid) ? prev.filter((id) => id !== fid) : [...prev, fid]
    );
  };

  const handleToggleBizFolder = async (biz, folderObj) => {
    const current = biz.folders || [];
    const exists = current.some((f) => f.id === folderObj.id);
    const next = exists ? current.filter((f) => f.id !== folderObj.id) : [...current, folderObj];
    setItems((prev) => prev.map((x) => (x.id === biz.id ? { ...x, folders: next } : x)));
    try {
      const res = await setBusinessFoldersSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        folderIds: next.map((f) => f.id),
        folderObjects: next,
        businessSnapshot: biz,
      });
      if (!res.queued && Array.isArray(res.folders)) {
        setItems((prev) => prev.map((x) => (x.id === biz.id ? { ...x, folders: res.folders } : x)));
        loadMeta();
      } else if (res.queued) {
        showToast('تغییر پوشه در صف آفلاین ذخیره شد.');
      }
    } catch {
      setItems((prev) => prev.map((x) => (x.id === biz.id ? { ...x, folders: current } : x)));
      showToast('خطا در تغییر پوشه.');
    }
  };

  const handleLeadSourceChange = async (biz, nextSource) => {
    const prevSource = biz.lead_source;
    setItems((prev) => prev.map((x) => (x.id === biz.id ? { ...x, lead_source: nextSource } : x)));
    try {
      const res = await updateBusinessSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        patch: { lead_source: nextSource },
        businessSnapshot: biz,
      });
      if (res.queued) showToast('منبع مشتری در صف آفلاین ذخیره شد.');
      else loadMeta();
    } catch {
      setItems((prev) => prev.map((x) => (x.id === biz.id ? { ...x, lead_source: prevSource } : x)));
      showToast('خطا در ذخیره منبع مشتری.');
    }
  };

  const handleAttachExistingTag = async (biz, tagObj) => {
    try {
      const updated = await attachTag(biz.id, tagObj.id);
      setItems((prev) =>
        prev.map((x) => (x.id === biz.id ? { ...x, tags: updated.tags || [] } : x))
      );
    } catch {
      showToast('خطا در افزودن تگ.');
    }
  };

  const handleDetachBizTag = async (biz, tagId) => {
    try {
      const updated = await detachTag(biz.id, tagId);
      setItems((prev) =>
        prev.map((x) => (x.id === biz.id ? { ...x, tags: updated.tags || [] } : x))
      );
    } catch {
      showToast('خطا در حذف تگ.');
    }
  };

  const handleCreateAndAttachTag = async (e, biz) => {
    e.preventDefault();
    const tName = newTagInput.trim();
    if (!tName) return;
    try {
      const created = await createTag({ name: tName, category: 'product', color: '#3b82f6' });
      const updated = await attachTag(biz.id, created.id);
      setItems((prev) =>
        prev.map((x) => (x.id === biz.id ? { ...x, tags: updated.tags || [] } : x))
      );
      setNewTagInput('');
      if (onTagsChanged) onTagsChanged();
    } catch {
      showToast('خطا در ساخت تگ.');
    }
  };

  const handleQualifyFieldChange = async (biz, field, val) => {
    const cleanVal = val || null;
    const prevVal = biz[field] || null;
    setItems((prev) => prev.map((x) => (x.id === biz.id ? { ...x, [field]: cleanVal } : x)));
    try {
      const res = await updateBusinessSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        patch: { [field]: cleanVal },
        businessSnapshot: biz,
      });
      if (res.queued) showToast('تغییر دسته‌بندی در صف آفلاین ذخیره شد.');
    } catch {
      setItems((prev) => prev.map((x) => (x.id === biz.id ? { ...x, [field]: prevVal } : x)));
      showToast('خطا در ذخیره دسته‌بندی مشتری.');
    }
  };

  const handleSingleStageAction = async (biz, action, scheduleForToday = true) => {
    if (busyId) return;
    setBusyId(biz.id);
    try {
      const res = await phonebookBulkActionSafe({
        payload: {
          business_ids: [biz.id],
          action,
          schedule_for_today: scheduleForToday,
          ...(biz.customer_grade ? { customer_grade: biz.customer_grade, set_customer_grade: true } : {}),
          ...(biz.customer_role ? { customer_role: biz.customer_role, set_customer_role: true } : {}),
        },
        businesses: [biz],
      });
      setItems((prev) => prev.filter((x) => x.id !== biz.id));
      setSelectedBizIds((prev) => prev.filter((id) => id !== biz.id));
      setSummary((prev) => ({
        ...prev,
        total_filtered: Math.max(0, (Number(prev.total_filtered) || 0) - 1),
        total_phonebook: Math.max(0, (Number(prev.total_phonebook) || 0) - 1),
      }));
      if (onClaimedRefresh) onClaimedRefresh();
      if (!res.queued) {
        loadMeta();
        loadPhonebook(0, false);
      }
      const suffix = res.queued ? ' (در صف آفلاین ذخیره شد)' : '';
      showToast(
        action === 'promote_active'
          ? scheduleForToday
            ? `«${biz.name || biz.phone_normalized}» به پیگیری فعال (امروز من) منتقل شد.${suffix}`
            : `«${biz.name || biz.phone_normalized}» به «همه مخاطبین» منتقل شد.${suffix}`
          : `«${biz.name || biz.phone_normalized}» بایگانی شد.${suffix}`
      );
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در انجام عملیات.');
    } finally {
      setBusyId(null);
    }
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

  const runBulkAction = async (payload, successMsg) => {
    if (selectedBizIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const selectedObjects = items.filter((it) => selectedBizIds.includes(it.id));
      const idsCopy = selectedBizIds.slice();
      const res = await phonebookBulkActionSafe({
        payload: {
          business_ids: idsCopy,
          ...payload,
        },
        businesses: selectedObjects,
      });
      if (payload.action && payload.action !== 'update_meta') {
        const remSet = new Set(idsCopy);
        setItems((prev) => prev.filter((x) => !remSet.has(x.id)));
        setSelectedBizIds([]);
        setSummary((prev) => ({
          ...prev,
          total_filtered: Math.max(0, (Number(prev.total_filtered) || 0) - idsCopy.length),
          total_phonebook: Math.max(0, (Number(prev.total_phonebook) || 0) - idsCopy.length),
        }));
      }
      setBulkFolderOpen(false);
      setBulkTagOpen(false);
      if (onClaimedRefresh) onClaimedRefresh();
      if (!res.queued) {
        if (onTagsChanged) onTagsChanged();
        await loadMeta();
        await loadPhonebook(0, false);
      }
      showToast(res.queued ? `${successMsg} (در صف آفلاین ذخیره شد)` : successMsg);
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در عملیات گروهی.');
    } finally {
      setBulkBusy(false);
    }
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
        <div className="fixed bottom-24 md:bottom-5 left-4 right-4 sm:right-auto sm:left-5 z-40 rounded-xl border border-purple-500/40 bg-zinc-900 px-4 py-2.5 text-xs text-purple-200 shadow-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Floating Multi-Select Bulk Action Bar */}
      {selectedBizIds.length > 0 && (
        <div className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[95%] max-w-3xl rounded-2xl border border-purple-500/40 bg-zinc-900/95 backdrop-blur-md shadow-2xl px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-purple-200 font-semibold">
            <span>{selectedBizIds.length.toLocaleString('fa-IR')} مخاطب انتخاب‌شده</span>
            <button
              type="button"
              onClick={() => setSelectedBizIds([])}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 underline"
            >
              لغو
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap relative">
            {/* Bulk Tagging */}
            <div className="relative">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => {
                  setBulkTagOpen((s) => !s);
                  setBulkFolderOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-purple-500/50 px-2.5 py-1.5 text-xs text-zinc-200 transition"
              >
                <Tag className="w-3.5 h-3.5 text-purple-400" />
                تگ‌گذاری گروهی
              </button>
              {bulkTagOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setBulkTagOpen(false)} />
                  <div className="absolute bottom-full right-0 mb-2 w-64 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2.5 z-20 space-y-2">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const list = bulkTagText
                          .split(/[,،]+/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        if (list.length === 0) return;
                        runBulkAction(
                          { action: 'update_meta', add_tags: list },
                          'تگ‌ها به موارد انتخاب‌شده اضافه شد.'
                        );
                        setBulkTagText('');
                      }}
                      className="flex gap-1"
                    >
                      <input
                        type="text"
                        value={bulkTagText}
                        onChange={(e) => setBulkTagText(e.target.value)}
                        placeholder="نام تگ (با ویرگول جدا کنید)"
                        className="flex-1 min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100 focus:border-purple-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-purple-600 hover:bg-purple-500 px-2.5 py-1 text-xs text-white"
                      >
                        ثبت
                      </button>
                    </form>
                    {allTags.length > 0 && (
                      <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto pt-1 border-t border-zinc-800">
                        {allTags.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() =>
                              runBulkAction(
                                { action: 'update_meta', add_tags: [t.name] },
                                `تگ «${t.name}» اضافه شد.`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-zinc-950 border border-zinc-800 hover:border-purple-500/50 text-zinc-200"
                          >
                            <Tag className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                            {t.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Bulk Folders */}
            <div className="relative">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => {
                  setBulkFolderOpen((s) => !s);
                  setBulkTagOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-cyan-500/50 px-2.5 py-1.5 text-xs text-zinc-200 transition"
              >
                <Folder className="w-3.5 h-3.5 text-cyan-400" />
                افزودن به پوشه
              </button>
              {bulkFolderOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setBulkFolderOpen(false)} />
                  <div className="absolute bottom-full left-0 mb-2 w-60 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-20 space-y-1 max-h-56 overflow-y-auto">
                    {folders.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          runBulkAction(
                            { action: 'update_meta', add_folder_ids: [f.id] },
                            `به پوشه «${f.name}» اضافه شد.`
                          )
                        }
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 text-right"
                      >
                        <FolderIcon folder={f} className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                        <span className="truncate">{f.name}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Bulk Lead Source */}
            <LeadSourcePicker
              options={leadSources}
              placeholder="تعیین منبع"
              onChange={(val) =>
                runBulkAction(
                  { action: 'update_meta', lead_source: val, set_lead_source: true },
                  val ? `منبع «${val}» ثبت شد.` : 'منبع پاک شد.'
                )
              }
            />

            {/* Bulk Grade & Role */}
            <select
              disabled={bulkBusy}
              defaultValue=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                e.target.value = '';
                runBulkAction(
                  { action: 'update_meta', customer_grade: v, set_customer_grade: true },
                  `سطح «${CUSTOMER_GRADE_META[v]?.label || v}» ثبت شد.`
                );
              }}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="">تعیین سطح...</option>
              {Object.entries(CUSTOMER_GRADE_META).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              disabled={bulkBusy}
              defaultValue=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                e.target.value = '';
                runBulkAction(
                  { action: 'update_meta', customer_role: v, set_customer_role: true },
                  `نقش «${CUSTOMER_ROLE_META[v]?.label || v}» ثبت شد.`
                );
              }}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="">تعیین نقش...</option>
              {Object.entries(CUSTOMER_ROLE_META).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.label}
                </option>
              ))}
            </select>

            {/* Promote to All Contacts (without Today queue clutter) */}
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() =>
                runBulkAction(
                  { action: 'promote_active', schedule_for_today: false },
                  `${selectedBizIds.length.toLocaleString('fa-IR')} مخاطب به «همه مخاطبین» منتقل شد.`
                )
              }
              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition"
            >
              <Users className="w-3.5 h-3.5" />
              انتقال به همه مخاطبین
            </button>

            {/* Promote to Today */}
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() =>
                runBulkAction(
                  { action: 'promote_active', schedule_for_today: true },
                  `${selectedBizIds.length.toLocaleString('fa-IR')} مخاطب به پیگیری فعال (امروز من) منتقل شد.`
                )
              }
              className="inline-flex items-center gap-1 rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950 transition"
            >
              <UserPlus className="w-3.5 h-3.5" />
              امروز من
            </button>
          </div>
        </div>
      )}

      <div className="max-w-6xl mx-auto p-3 sm:p-4 space-y-3">
        {/* Unified Minimal Header & Floating Popover Filters (Mobile & Desktop) */}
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
              <BookUser className="w-4 h-4 md:w-5 md:h-5 text-purple-400 shrink-0" />
              <h1 className="text-sm md:text-base font-bold text-zinc-100 truncate">مخاطبین گوشی</h1>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-purple-300 font-semibold shrink-0">
                {summary.total_phonebook.toLocaleString('fa-IR')}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isRefreshing || loading}
                onClick={() => {
                  if (onRefresh) onRefresh();
                  else {
                    loadMeta();
                    loadPhonebook(0, false, { silent: items.length > 0 });
                  }
                }}
                title="بروزرسانی لیست مخاطبین"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-50 p-2 sm:px-2.5 sm:py-1.5 text-xs text-cyan-300 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">بروزرسانی</span>
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => onOpenSettings('google')}
                  title="تنظیمات و همگام‌سازی گوگل"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-purple-500/50 p-2 sm:px-2.5 sm:py-1.5 text-xs text-zinc-200 transition"
                >
                  <Settings className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span className="hidden sm:inline">تنظیمات</span>
                </button>
              )}
            </div>
          </div>

          {importReport && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
              <div className="flex flex-wrap items-center gap-3">
                <span>کل مخاطبین گوگل: <strong>{(importReport.total_google_contacts || 0).toLocaleString('fa-IR')}</strong></span>
                <span>جدید واردشده: <strong className="text-emerald-300">{(importReport.imported_new || 0).toLocaleString('fa-IR')}</strong></span>
                <span>قبلاً در CRM موجود بود: <strong>{(importReport.already_in_crm || 0).toLocaleString('fa-IR')}</strong></span>
                <span>دارای پسوند (مثل P): <strong>{(importReport.with_suffix || 0).toLocaleString('fa-IR')}</strong></span>
              </div>
              <button
                type="button"
                onClick={() => setImportReport(null)}
                className="text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Click-outside backdrop */}
          {mobileDropdown && (
            <div
              className="fixed inset-0 z-30 bg-black/25 md:bg-transparent"
              onClick={() => setMobileDropdown(null)}
            />
          )}

          {/* Unified Search + 2 Compact Popover Triggers (Stacked on mobile, 1 row on desktop) */}
          <div className="relative space-y-2">
            <div className="flex flex-col md:flex-row md:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="جستجو نام (فارسی/انگلیسی) یا شماره..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 pr-9 pl-8 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-purple-500 focus:outline-none transition"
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

              <div className="grid grid-cols-2 md:flex md:items-center gap-1.5 shrink-0">
                {/* Trigger 1: Folders Multi-Check */}
                <div className="md:relative">
                  <button
                    type="button"
                    onClick={() => setMobileDropdown((c) => (c === 'folders' ? null : 'folders'))}
                    className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                      mobileDropdown === 'folders' || selectedFolderIds.length > 0
                        ? 'border-purple-500/60 bg-purple-500/15 text-purple-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <Folder className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                      <span className="truncate">پوشه‌ها</span>
                      {selectedFolderIds.length > 0 && (
                        <span className="px-1.5 rounded-full bg-purple-500 text-white text-[10px] font-bold shrink-0">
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
                        <span className="text-[11px] font-semibold text-zinc-300">پوشه‌ها (تیک چندتایی)</span>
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
                                    ? 'bg-zinc-800/80 border-zinc-600 text-zinc-100 font-medium'
                                    : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 min-w-0">
                                  {active ? (
                                    <CheckSquare className="w-4 h-4 text-zinc-200 shrink-0" />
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
                          className="rounded-lg bg-purple-600 hover:bg-purple-500 px-3 py-1 text-[11px] font-semibold text-white"
                        >
                          تأیید و بستن
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Trigger 2: Tags, Suffix & Source Filters */}
                {(() => {
                  const extraCount =
                    (untaggedOnly ? 1 : 0) +
                    (tagFilter ? 1 : 0) +
                    (suffixFilter !== 'all' ? 1 : 0) +
                    (leadSourceFilter !== 'all' ? 1 : 0);
                  return (
                    <div className="md:relative">
                      <button
                        type="button"
                        onClick={() => setMobileDropdown((c) => (c === 'filters' ? null : 'filters'))}
                        className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                          mobileDropdown === 'filters' || extraCount > 0
                            ? 'border-purple-500/60 bg-purple-500/15 text-purple-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-purple-400" />
                          <span className="truncate">فیلترها</span>
                          {extraCount > 0 && (
                            <span className="px-1.5 rounded-full bg-purple-500 text-white text-[10px] font-bold shrink-0">
                              {extraCount.toLocaleString('fa-IR')}
                            </span>
                          )}
                        </span>
                        {mobileDropdown === 'filters' ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                      </button>

                      {mobileDropdown === 'filters' && (
                        <div className="absolute top-full inset-x-0 md:inset-x-auto md:left-0 mt-2 md:w-80 z-40 rounded-xl border border-zinc-700/80 bg-zinc-950 p-2.5 space-y-2.5 shadow-2xl max-h-[70dvh] overflow-y-auto">
                          <div className="flex items-center justify-between px-1 pb-1 border-b border-zinc-800/80">
                            <span className="text-[11px] font-semibold text-zinc-300">فیلتر برچسب، پسوند و منبع</span>
                            <button
                              type="button"
                              onClick={() => setMobileDropdown(null)}
                              className="text-[11px] text-purple-400 font-medium"
                            >
                              بستن
                            </button>
                          </div>

                          {/* Untagged checkbox */}
                          <button
                            type="button"
                            onClick={() => setUntaggedOnly((u) => !u)}
                            className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs border transition ${
                              untaggedOnly
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-100 font-medium'
                                : 'border-zinc-800/80 text-zinc-300 hover:bg-zinc-900'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              {untaggedOnly ? (
                                <CheckSquare className="w-4 h-4 text-amber-400 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                              )}
                              <span>نیاز به تگ‌گذاری</span>
                            </span>
                            <span className="text-[11px] text-zinc-400">
                              {summary.untagged_count.toLocaleString('fa-IR')}
                            </span>
                          </button>

                          {/* Suffix & Lead Source */}
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={suffixFilter}
                              onChange={(e) => setSuffixFilter(e.target.value)}
                              className="rounded-xl border border-zinc-800 bg-zinc-900 px-2 py-2 text-[11px] text-zinc-200 focus:border-purple-500 focus:outline-none"
                            >
                              <option value="all">همه پسوندها</option>
                              {(summary.available_suffixes || []).map((suf) => (
                                <option key={suf} value={suf}>
                                  {suf}
                                </option>
                              ))}
                            </select>

                            <select
                              value={leadSourceFilter}
                              onChange={(e) => setLeadSourceFilter(e.target.value)}
                              className="rounded-xl border border-zinc-800 bg-zinc-900 px-2 py-2 text-[11px] text-zinc-200 focus:border-purple-500 focus:outline-none"
                            >
                              <option value="all">همه منابع</option>
                              {leadSources.map((ls) => (
                                <option key={ls} value={ls}>
                                  {ls}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Tags with Checkboxes */}
                          {allTags.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[11px] text-zinc-400 px-1">تگ‌ها:</div>
                              <div className="space-y-1 max-h-48 overflow-y-auto">
                                {allTags.map((t) => {
                                  const active = tagFilter === t.name;
                                  return (
                                    <button
                                      key={t.id}
                                      type="button"
                                      onClick={() => setTagFilter((cur) => (cur === t.name ? '' : t.name))}
                                      className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs border transition ${
                                        active
                                          ? 'bg-purple-500/15 border-purple-500/40 text-purple-100 font-medium'
                                          : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                                      }`}
                                    >
                                      {active ? (
                                        <CheckSquare className="w-3.5 h-3.5 text-purple-400 shrink-0" />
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
                                  resetFilters();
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
                              className="rounded-lg bg-purple-600 hover:bg-purple-500 px-3 py-1 text-[11px] font-semibold text-white"
                            >
                              تأیید و بستن
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Active Filter Summary Pills (Mobile & Desktop) */}
            {(selectedFolderIds.length > 0 ||
              untaggedOnly ||
              Boolean(tagFilter) ||
              suffixFilter !== 'all' ||
              leadSourceFilter !== 'all') && (
              <div className="flex flex-wrap items-center gap-1">
                {untaggedOnly && (
                  <button
                    type="button"
                    onClick={() => setUntaggedOnly(false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200"
                  >
                    <span>نیاز به تگ‌گذاری</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {tagFilter && (
                  <button
                    type="button"
                    onClick={() => setTagFilter('')}
                    className="inline-flex items-center gap-1 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-[10px] text-purple-200"
                  >
                    <span>{tagFilter}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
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
        </section>

        {/* Count + Select All */}
        <div className="flex items-center justify-between gap-2 px-1 text-xs text-zinc-400 flex-wrap">
          <div className="flex items-center gap-3">
            <span>
              نمایش {items.length.toLocaleString('fa-IR')} از {summary.total_filtered.toLocaleString('fa-IR')} مخاطب
            </span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllOnPage}
                className="inline-flex items-center gap-1 text-[11px] text-purple-400 hover:text-purple-300"
              >
                {allPageSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                {allPageSelected ? 'لغو انتخاب صفحه' : 'انتخاب همه در صفحه'}
              </button>
            )}
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-purple-400 hover:text-purple-300 text-[11px]"
            >
              پاک کردن فیلترها
            </button>
          )}
        </div>

        {/* Phonebook Cards */}
        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-xs text-zinc-500">
            در حال بارگذاری مخاطبین گوشی...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-3">
            <BookUser className="w-8 h-8 text-zinc-600 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-300">
                {summary.total_phonebook === 0
                  ? 'هنوز مخاطبی در بخش «مخاطبین گوشی» وارد نشده است'
                  : 'مخاطبی با این فیلترها پیدا نشد'}
              </p>
              <p className="text-xs text-zinc-500">
                {summary.total_phonebook === 0
                  ? 'روی دکمه «دریافت کل مخاطبین از گوشی (گوگل)» بزنید تا مخاطبین تکراری‌نشده با اسامی اصلی‌شان وارد شوند.'
                  : 'فیلترها را تغییر دهید یا پاک کنید.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2">
              {items.map((biz) => {
                const isBusy = busyId === biz.id;
                const isChecked = selectedBizIds.includes(biz.id);
                const bizFolders = biz.folders || [];
                const bizFolderIds = new Set(bizFolders.map((f) => f.id));
                const bizTags = biz.tags || [];
                const bizTagIds = new Set(bizTags.map((t) => t.id));
                const availableTagsForCard = allTags.filter((t) => !bizTagIds.has(t.id));

                const isCompetitor = biz.customer_role === 'competitor';
                return (
                  <article
                    key={biz.id}
                    className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition ${
                      isCompetitor
                        ? 'border-rose-500/75 bg-rose-950/30 ring-1 ring-rose-500/30'
                        : isChecked
                        ? 'border-purple-500/60 bg-purple-950/15'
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
                            className="mt-0.5 rounded border-zinc-700 bg-zinc-950 text-purple-500 focus:ring-0 shrink-0 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1 flex-wrap min-w-0">
                              <button
                                type="button"
                                dir="auto"
                                onClick={() => onSelectBusiness && onSelectBusiness(biz.id)}
                                className="text-[13px] font-bold text-zinc-100 hover:text-purple-300 truncate text-right transition max-w-full leading-snug"
                              >
                                {biz.name || biz.phone_normalized || 'مخاطب بدون نام'}
                              </button>
                              {biz.contact_suffix && (
                                <span
                                  dir="ltr"
                                  className="inline-flex items-center px-1 py-0.5 rounded bg-purple-500/20 border border-purple-500/35 text-[9px] font-mono font-bold text-purple-200 shrink-0"
                                >
                                  [{biz.contact_suffix}]
                                </span>
                              )}
                              {isCompetitor &&
                                (isSoft ? (
                                  <SoftBadge type="role" value="competitor" compact />
                                ) : (
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded border ${CUSTOMER_ROLE_META.competitor.badge}`}>
                                    {CUSTOMER_ROLE_META.competitor.label}
                                  </span>
                                ))}
                            </div>

                            {biz.phone_normalized && (
                              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                                <span className="inline-flex items-center gap-1 font-mono text-zinc-300" dir="ltr">
                                  <Phone className="w-2.5 h-2.5 text-zinc-500" />
                                  {biz.phone_normalized}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <LeadSourcePicker
                          compact
                          value={biz.lead_source || ''}
                          options={leadSources}
                          onChange={(val) => handleLeadSourceChange(biz, val)}
                        />
                      </div>

                      {/* Folders + Tags Inline Editors */}
                      <div className="flex flex-wrap items-center gap-1">
                        {bizFolders.map((f) => (
                          <FolderBadge key={f.id} folder={f} compact />
                        ))}

                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => {
                              setFolderPopoverBizId((cur) => (cur === biz.id ? null : biz.id));
                              setTagPopoverBizId(null);
                            }}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] border border-dashed border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 transition"
                          >
                            <Folder className="w-2.5 h-2.5" />
                            پوشه
                          </button>
                          {folderPopoverBizId === biz.id && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setFolderPopoverBizId(null)} />
                              <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-20 space-y-1 max-h-56 overflow-y-auto">
                                {folders.map((f) => {
                                  const checked = bizFolderIds.has(f.id);
                                  return (
                                    <label
                                      key={f.id}
                                      className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-800 cursor-pointer text-xs text-zinc-200"
                                    >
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

                        {bizTags.map((t) => (
                          <span
                            key={t.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-zinc-950 border border-zinc-800 text-zinc-300"
                          >
                            <Tag className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                            {t.name}
                            <button
                              type="button"
                              onClick={() => handleDetachBizTag(biz, t.id)}
                              className="text-zinc-500 hover:text-zinc-200"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}

                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => {
                              setTagPopoverBizId((cur) => (cur === biz.id ? null : biz.id));
                              setFolderPopoverBizId(null);
                              setNewTagInput('');
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] border border-dashed border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-purple-200 hover:border-purple-500/50 transition"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            تگ
                          </button>
                          {tagPopoverBizId === biz.id && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setTagPopoverBizId(null)} />
                              <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-20 space-y-1.5">
                                <form onSubmit={(e) => handleCreateAndAttachTag(e, biz)} className="flex gap-1">
                                  <input
                                    type="text"
                                    value={newTagInput}
                                    onChange={(e) => setNewTagInput(e.target.value)}
                                    placeholder="تگ جدید..."
                                    className="flex-1 min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100 focus:border-purple-500 focus:outline-none"
                                  />
                                  <button
                                    type="submit"
                                    className="rounded-lg bg-purple-600 hover:bg-purple-500 px-2 py-1 text-[11px] text-white"
                                  >
                                    +
                                  </button>
                                </form>
                                {availableTagsForCard.length > 0 && (
                                  <div className="max-h-40 overflow-y-auto space-y-0.5">
                                    {availableTagsForCard.map((t) => (
                                      <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => handleAttachExistingTag(biz, t)}
                                        className="w-full flex items-center gap-2 px-2 py-1 rounded-lg text-xs text-zinc-200 hover:bg-zinc-800 text-right"
                                      >
                                        <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                                        <span className="truncate">{t.name}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Quick Grade & Role Qualification */}
                    <div className="grid grid-cols-2 gap-1">
                      <select
                        value={biz.customer_grade || ''}
                        onChange={(e) => handleQualifyFieldChange(biz, 'customer_grade', e.target.value)}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200 focus:border-purple-500 focus:outline-none min-w-0"
                      >
                        <option value="">سطح: نامشخص</option>
                        {Object.entries(CUSTOMER_GRADE_META).map(([k, m]) => (
                          <option key={k} value={k}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={biz.customer_role || ''}
                        onChange={(e) => handleQualifyFieldChange(biz, 'customer_role', e.target.value)}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200 focus:border-purple-500 focus:outline-none min-w-0"
                      >
                        <option value="">نقش: نامشخص</option>
                        {Object.entries(CUSTOMER_ROLE_META).map(([k, m]) => (
                          <option key={k} value={k}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1 flex-wrap pt-1.5 border-t border-zinc-800/70">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSingleStageAction(biz, 'promote_active', false)}
                        className="flex-1 min-w-[90px] inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 disabled:opacity-40 py-1 px-2 text-[11px] font-semibold text-blue-200 transition"
                      >
                        <Users className="w-3 h-3" />
                        مخاطبین
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSingleStageAction(biz, 'promote_active', true)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 disabled:opacity-40 py-1 px-2 text-[11px] font-semibold text-amber-200 transition"
                      >
                        <UserPlus className="w-3 h-3" />
                        امروز
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || !biz.phone_normalized}
                        onClick={() =>
                          onOpenQuickSend &&
                          onOpenQuickSend({
                            business: biz,
                            target: {
                              phone: biz.phone_normalized,
                              contactName: '',
                              contactId: null,
                            },
                          })
                        }
                        title="ارسال سریع"
                        className="inline-flex items-center justify-center rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 disabled:opacity-40 py-1 px-1.5 text-[11px] text-emerald-200 transition"
                      >
                        <MessageCircle className="w-3 h-3" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSingleStageAction(biz, 'archive', false)}
                        title="بایگانی"
                        className="inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-40 py-1 px-1.5 text-[11px] text-zinc-400 transition"
                      >
                        <Archive className="w-3 h-3" />
                      </button>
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
                  onClick={() => loadPhonebook(items.length, true)}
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
