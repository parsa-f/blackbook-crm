import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  Upload,
  Phone,
  MessageCircle,
  MessageSquare,
  Archive,
  UserPlus,
  Users,
  ChevronDown,
  ChevronUp,
  Database,
  Clock,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Folder,
  FolderPlus,
  Trash2,
  X,
  CheckSquare,
  Square,
  RefreshCw,
  ArrowUpDown,
  Contact,
  AlertTriangle,
  ExternalLink,
  SlidersHorizontal,
  Settings,
  Tag,
  Send,
} from 'lucide-react';
import {
  fetchPoolLeads,
  fetchFolders,
  createFolder,
  deleteFolder,
  resetWhatsAppPool,
  syncPoolGoogleNames,
  recomputePoolMetrics,
  fetchLeadSources,
} from '../api';
import {
  claimPoolLeadsSafe,
  archivePoolLeadSafe,
  updateBusinessSafe,
  bulkQualifyBusinessesSafe,
  setBusinessFoldersSafe,
  bulkUpdatePoolFoldersSafe,
} from '../utils/interactionOutbox';
import {
  WA_CLASSIFICATION_META,
  CUSTOMER_GRADE_META,
  CUSTOMER_ROLE_META,
  formatPersianDate,
  getWhatsAppDirectUrl,
} from '../utils/format';
import { isNativePlatform, openWhatsAppChatDirect } from '../utils/native';
import WhatsAppImportModal from './WhatsAppImportModal';
import WhatsAppChatDrawer from './WhatsAppChatDrawer';
import LeadSourcePicker from './LeadSourcePicker';
import SoftBadge, {
  FolderIcon,
  FolderBadge,
  ClassificationIcon,
  FOLDER_ICON_BY_KEY,
} from './SoftBadge';

const INACTIVITY_CHIPS = [
  { key: '1-3m', label: '۱ تا ۳ ماه' },
  { key: '3-6m', label: '۳ تا ۶ ماه' },
  { key: '6-12m', label: '۶ تا ۱۲ ماه' },
  { key: '1-2y', label: '۱ تا ۲ سال' },
  { key: '2y+', label: '۲ سال+' },
];

const SORT_OPTIONS = [
  { key: 'default', label: 'پیش‌فرض هوشمند' },
  { key: 'first_date', label: 'از دورترین تاریخ' },
  { key: 'last_message', label: 'از دورترین پیام' },
  { key: 'last_reply', label: 'از دورترین پاسخ' },
  { key: 'last_outreach', label: 'از دورترین صدا کردن مشتری' },
];

const CLASSIFICATION_KEYS = [
  'active_weekly',
  'active_periodic',
  'inactive_buyer',
  'potential_buyer',
  'other',
  'unresponsive',
];

function ClassificationBadge({ classification }) {
  return <SoftBadge type="classification" value={classification} compact />;
}

function GoogleMatchedBadge() {
  return (
    <span
      title="نام از مخاطبین گوگل دفتر بازیابی شده است"
      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-zinc-800 border border-zinc-700 shrink-0"
    >
      <svg viewBox="0 0 24 24" className="w-2.5 h-2.5" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
        />
      </svg>
    </span>
  );
}

const POOL_FILTERS_KEY = 'blackbook_pool_filters_v1';

function readPoolFilters() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(POOL_FILTERS_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

export default function PoolView({
  onSelectBusiness,
  onOpenQuickSend,
  onOpenBulkWhatsApp,
  onClaimedRefresh,
  onGoMyDay,
  onGoAllContacts,
  onOpenSettings,
  onBack,
  onRefresh,
  isRefreshing = false,
  currentUser = null,
  refreshTrigger = 0,
  isVisible = true,
  uiMode = 'soft',
}) {
  const isSoft = uiMode === 'soft';
  const initialFiltersRef = useRef(null);
  if (initialFiltersRef.current === null) {
    initialFiltersRef.current = readPoolFilters();
  }
  const initF = initialFiltersRef.current;

  const isAdmin = currentUser?.role === 'admin';
  const [items, setItems] = useState([]);
  const [folders, setFolders] = useState([]);
  const [leadSources, setLeadSources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [poolError, setPoolError] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [summary, setSummary] = useState({
    total_filtered: 0,
    total_pool: 0,
    past_buyers: 0,
    warm_inquiries: 0,
    unanswered: 0,
    unassigned_count: 0,
    counts_by_classification: {},
    available_suffixes: [],
  });

  // Filters & Sorting
  const [selectedFolderIds, setSelectedFolderIds] = useState(() =>
    Array.isArray(initF.selectedFolderIds) ? initF.selectedFolderIds : []
  );
  const [folderMatch, setFolderMatch] = useState(() => initF.folderMatch || 'all'); // 'all' (AND) | 'any' (OR)
  const [unassignedOnly, setUnassignedOnly] = useState(() => Boolean(initF.unassignedOnly));
  const [classification, setClassification] = useState(() => initF.classification || 'all');
  const [inactivity, setInactivity] = useState(() => initF.inactivity || 'all');
  const [unansweredOnly, setUnansweredOnly] = useState(() => Boolean(initF.unansweredOnly));
  const [suffixFilter, setSuffixFilter] = useState(() => initF.suffixFilter || 'all');
  const [leadSourceFilter, setLeadSourceFilter] = useState(() => initF.leadSourceFilter || 'all');
  const [sortBy, setSortBy] = useState(() => initF.sortBy || 'default');
  const [sortDir, setSortDir] = useState(() => initF.sortDir || 'asc');
  const [search, setSearch] = useState(() => initF.search || '');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(
        POOL_FILTERS_KEY,
        JSON.stringify({
          selectedFolderIds,
          folderMatch,
          unassignedOnly,
          classification,
          inactivity,
          unansweredOnly,
          suffixFilter,
          leadSourceFilter,
          sortBy,
          sortDir,
          search,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [
    selectedFolderIds,
    folderMatch,
    unassignedOnly,
    classification,
    inactivity,
    unansweredOnly,
    suffixFilter,
    leadSourceFilter,
    sortBy,
    sortDir,
    search,
  ]);

  // UI & Modals
  const [expandedIds, setExpandedIds] = useState({});
  const [folderPopoverBizId, setFolderPopoverBizId] = useState(null);
  const [selectedBizIds, setSelectedBizIds] = useState([]);
  const [bulkFolderOpen, setBulkFolderOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState('blue');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [syncingGoogleNames, setSyncingGoogleNames] = useState(false);
  const [recomputing, setRecomputing] = useState(false);

  const [busyId, setBusyId] = useState(null);
  const [bulkClaiming, setBulkClaiming] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [chatDrawerTarget, setChatDrawerTarget] = useState(null);
  const [mobileDropdown, setMobileDropdown] = useState(null); // null | 'actions' | 'classification' | 'folders' | 'more'
  const [toast, setToast] = useState(null);
  const backOverlayRef = useRef({});
  backOverlayRef.current = {
    chatDrawerTarget,
    importOpen,
    newFolderOpen,
    bulkFolderOpen,
    folderPopoverBizId,
    mobileDropdown,
  };

  useEffect(() => {
    const onBeforeBack = (e) => {
      if (!isVisibleRef.current) return;
      const s = backOverlayRef.current;
      if (s.chatDrawerTarget) {
        e.preventDefault();
        setChatDrawerTarget(null);
      } else if (s.importOpen) {
        e.preventDefault();
        setImportOpen(false);
      } else if (s.newFolderOpen) {
        e.preventDefault();
        setNewFolderOpen(false);
      } else if (s.bulkFolderOpen) {
        e.preventDefault();
        setBulkFolderOpen(false);
      } else if (s.folderPopoverBizId) {
        e.preventDefault();
        setFolderPopoverBizId(null);
      } else if (s.mobileDropdown) {
        e.preventDefault();
        setMobileDropdown(null);
      }
    };
    window.addEventListener('blackbook:before-back', onBeforeBack);
    return () => window.removeEventListener('blackbook:before-back', onBeforeBack);
  }, []);

  const showToast = (msg, actionLabel = null, actionFn = null) => {
    setToast({ msg, actionLabel, actionFn });
    setTimeout(() => setToast(null), 4500);
  };

  const poolAbortRef = useRef(null);
  const poolReqSeqRef = useRef(0);
  const lastSearchRef = useRef(search);
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  const itemsCountRef = useRef(0);
  itemsCountRef.current = items.length;
  const mainRef = useRef(null);
  const scrollTopRef = useRef(0);
  const isVisibleRef = useRef(isVisible);
  isVisibleRef.current = isVisible;

  useEffect(() => {
    if (isVisible && mainRef.current && scrollTopRef.current > 0) {
      const target = scrollTopRef.current;
      requestAnimationFrame(() => {
        if (mainRef.current) mainRef.current.scrollTop = target;
      });
    }
  }, [isVisible]);

  const loadFolders = useCallback(async () => {
    try {
      setMetaError(null);
      const fData = await fetchFolders('pool');
      if (!Array.isArray(fData)) {
        throw new Error('ساختار پوشه‌های دریافتی نامعتبر است.');
      }
      setFolders(fData);
    } catch (err) {
      console.error('Failed to load pool folders', err);
      setMetaError(err?.response?.data?.detail || err?.message || 'خطا در دریافت پوشه‌ها.');
    }
  }, []);

  const loadLeadSources = useCallback(async () => {
    try {
      const lsData = await fetchLeadSources();
      if (Array.isArray(lsData)) {
        setLeadSources(lsData);
      }
    } catch (err) {
      console.error('Failed to load lead sources', err);
    }
  }, []);

  const loadMeta = useCallback(() => {
    return Promise.allSettled([loadFolders(), loadLeadSources()]);
  }, [loadFolders, loadLeadSources]);

  const loadPool = useCallback(
    async (offsetVal = 0, append = false, { silent = false } = {}) => {
      if (!append && poolAbortRef.current) {
        poolAbortRef.current.abort();
      }
      const controller = new AbortController();
      poolAbortRef.current = controller;
      const reqSeq = ++poolReqSeqRef.current;

      if (append) {
        setLoadingMore(true);
      } else if (!silent) {
        setLoading(true);
      }
      if (!silent) setPoolError(null);

      const pageSize = typeof window !== 'undefined' && window.innerWidth < 768 ? 20 : 50;
      const fetchLimit =
        silent && !append && offsetVal === 0
          ? Math.max(pageSize, Math.min(itemsCountRef.current || pageSize, 200))
          : pageSize;

      try {
        const res = await fetchPoolLeads(
          {
            classification,
            inactivity,
            folderIds: selectedFolderIds,
            folderMatch,
            unassignedOnly,
            unansweredOnly,
            suffix: suffixFilter,
            leadSource: leadSourceFilter,
            sortBy,
            sortDir,
            search,
            limit: fetchLimit,
            offset: offsetVal,
          },
          { signal: controller.signal }
        );
        if (reqSeq !== poolReqSeqRef.current) return;
        if (!res || typeof res !== 'object' || !Array.isArray(res.items)) {
          throw new Error('پاسخ نامعتبر از سرور دریافت شد.');
        }
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setSummary({
          total_filtered: Number(res.total_filtered) || 0,
          total_pool: Number(res.total_pool) || 0,
          past_buyers: Number(res.past_buyers) || 0,
          warm_inquiries: Number(res.warm_inquiries) || 0,
          unanswered: Number(res.unanswered) || 0,
          unassigned_count: Number(res.unassigned_count) || 0,
          counts_by_classification: res.counts_by_classification || {},
          available_suffixes: Array.isArray(res.available_suffixes) ? res.available_suffixes : [],
        });
      } catch (err) {
        const isCanceled =
          err?.code === 'ERR_CANCELED' ||
          err?.name === 'CanceledError' ||
          err?.name === 'AbortError' ||
          controller.signal.aborted;
        if (isCanceled || reqSeq !== poolReqSeqRef.current) {
          return;
        }
        console.error('Failed to load archive leads', err);
        const msg =
          err?.code === 'ECONNABORTED'
            ? 'زمان انتظار برای پاسخ سرور به پایان رسید. لطفاً دوباره تلاش کنید.'
            : err?.response?.data?.detail || err?.message || 'خطا در بارگذاری لیست بایگانی.';
        setPoolError(msg);
      } finally {
        if (reqSeq === poolReqSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      classification,
      inactivity,
      selectedFolderIds,
      folderMatch,
      unassignedOnly,
      unansweredOnly,
      suffixFilter,
      leadSourceFilter,
      sortBy,
      sortDir,
      search,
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
      loadPool(0, false, { silent });
    }, delay);
    return () => clearTimeout(timer);
  }, [loadPool, refreshTrigger, search]);

  useEffect(() => {
    return () => {
      if (poolAbortRef.current) {
        poolAbortRef.current.abort();
      }
    };
  }, []);

  const resetAllFilters = () => {
    setSelectedFolderIds([]);
    setUnassignedOnly(false);
    setClassification('all');
    setInactivity('all');
    setUnansweredOnly(false);
    setSuffixFilter('all');
    setLeadSourceFilter('all');
  };

  const isDefaultAll =
    selectedFolderIds.length === 0 &&
    !unassignedOnly &&
    classification === 'all' &&
    inactivity === 'all' &&
    !unansweredOnly &&
    suffixFilter === 'all' &&
    leadSourceFilter === 'all';

  const toggleFolderFilter = (fid) => {
    setUnassignedOnly(false);
    setSelectedFolderIds((prev) =>
      prev.includes(fid) ? prev.filter((id) => id !== fid) : [...prev, fid]
    );
  };

  const handleCreateFolder = async (e) => {
    e.preventDefault();
    if (!newFolderName.trim() || creatingFolder) return;
    setCreatingFolder(true);
    try {
      await createFolder(newFolderName.trim(), newFolderColor);
      setNewFolderName('');
      setNewFolderOpen(false);
      await loadMeta();
      showToast('پوشه جدید ساخته شد.');
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در ساخت پوشه.');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleDeleteCustomFolder = async (folder) => {
    try {
      await deleteFolder(folder.id);
      setSelectedFolderIds((prev) => prev.filter((id) => id !== folder.id));
      await loadMeta();
      await loadPool(0, false);
      showToast(`پوشه «${folder.name}» حذف شد (مشتریان حفظ شدند).`);
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در حذف پوشه.');
    }
  };

  const handleToggleBizFolder = async (biz, folderObj) => {
    const currentFolders = biz.folders || [];
    const exists = currentFolders.some((f) => f.id === folderObj.id);
    const nextFolders = exists
      ? currentFolders.filter((f) => f.id !== folderObj.id)
      : [...currentFolders, folderObj];
    const nextIds = nextFolders.map((f) => f.id);

    setItems((prev) =>
      prev.map((item) => (item.id === biz.id ? { ...item, folders: nextFolders } : item))
    );

    try {
      const res = await setBusinessFoldersSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        folderIds: nextIds,
        folderObjects: nextFolders,
        businessSnapshot: biz,
      });
      if (!res.queued && Array.isArray(res.folders)) {
        setItems((prev) =>
          prev.map((item) => (item.id === biz.id ? { ...item, folders: res.folders } : item))
        );
        loadMeta();
      } else if (res.queued) {
        showToast('تغییر پوشه در صف آفلاین ذخیره شد.');
      }
    } catch {
      setItems((prev) =>
        prev.map((item) => (item.id === biz.id ? { ...item, folders: currentFolders } : item))
      );
      showToast('خطا در تغییر پوشه.');
    }
  };

  const handleLeadSourceChange = async (biz, nextSource) => {
    const prevSource = biz.lead_source;
    setItems((prev) =>
      prev.map((item) => (item.id === biz.id ? { ...item, lead_source: nextSource } : item))
    );
    try {
      const res = await updateBusinessSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        patch: { lead_source: nextSource },
        businessSnapshot: biz,
      });
      if (res.queued) {
        showToast('منبع مشتری در صف آفلاین ذخیره شد.');
      } else {
        loadMeta();
      }
    } catch {
      setItems((prev) =>
        prev.map((item) => (item.id === biz.id ? { ...item, lead_source: prevSource } : item))
      );
      showToast('خطا در ذخیره منبع مشتری.');
    }
  };

  const handleSyncGoogleNames = async () => {
    if (syncingGoogleNames) return;
    setSyncingGoogleNames(true);
    try {
      const res = await syncPoolGoogleNames();
      await loadPool(0, false);
      showToast(
        `${(res.updated_names || 0).toLocaleString('fa-IR')} نام از گوگل به‌روزرسانی شد (${(res.with_suffix || 0).toLocaleString('fa-IR')} مورد دارای پسوند).`
      );
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در همگام‌سازی اسامی گوگل.');
    } finally {
      setSyncingGoogleNames(false);
    }
  };

  const handleRecomputeMetrics = async () => {
    if (recomputing) return;
    setRecomputing(true);
    try {
      const res = await recomputePoolMetrics();
      await Promise.allSettled([loadMeta(), loadPool(0, false)]);
      showToast(
        `تحلیل، سورت هوشمند و دسته‌بندی ${(res.processed_businesses || 0).toLocaleString('fa-IR')} مشتری بایگانی به‌روزرسانی شد.`
      );
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در بازمحاسبه دسته‌بندی.');
    } finally {
      setRecomputing(false);
    }
  };

  const toggleSelectBiz = (id) => {
    setSelectedBizIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllOnPage = () => {
    const pageIds = items.map((b) => b.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedBizIds.includes(id));
    if (allSelected) {
      setSelectedBizIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedBizIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBulkFolderAction = async (folderId, mode = 'add') => {
    if (selectedBizIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const folderObj = folders.find((f) => f.id === folderId) || null;
      const selectedObjects = items.filter((it) => selectedBizIds.includes(it.id));
      const res = await bulkUpdatePoolFoldersSafe({
        businessIds: selectedBizIds,
        addFolderIds: mode === 'add' ? [folderId] : [],
        removeFolderIds: mode === 'remove' ? [folderId] : [],
        folderObj,
        businesses: selectedObjects,
      });
      setBulkFolderOpen(false);
      if (res.queued) {
        setItems((prev) =>
          prev.map((it) => {
            if (!selectedBizIds.includes(it.id)) return it;
            let cur = Array.isArray(it.folders) ? it.folders.slice() : [];
            if (mode === 'remove') cur = cur.filter((f) => f.id !== folderId);
            else if (folderObj && !cur.some((f) => f.id === folderId)) cur.push(folderObj);
            return { ...it, folders: cur };
          })
        );
        showToast(
          mode === 'add'
            ? `${selectedBizIds.length.toLocaleString('fa-IR')} مورد در صف آفلاین به پوشه اضافه شد.`
            : `${selectedBizIds.length.toLocaleString('fa-IR')} مورد در صف آفلاین از پوشه حذف شد.`
        );
      } else {
        await loadMeta();
        await loadPool(0, false);
        showToast(
          mode === 'add'
            ? `${selectedBizIds.length.toLocaleString('fa-IR')} مورد به پوشه اضافه شد.`
            : `${selectedBizIds.length.toLocaleString('fa-IR')} مورد از پوشه حذف شد.`
        );
      }
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در به‌روزرسانی گروهی پوشه‌ها.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleQualifyFieldChange = async (biz, field, val) => {
    const cleanVal = val || null;
    const prevVal = biz[field] || null;
    setItems((prev) =>
      prev.map((item) => (item.id === biz.id ? { ...item, [field]: cleanVal } : item))
    );
    try {
      const res = await updateBusinessSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        patch: { [field]: cleanVal },
        businessSnapshot: biz,
      });
      if (res.queued) {
        showToast('تغییر دسته‌بندی در صف آفلاین ذخیره شد.');
      }
    } catch {
      setItems((prev) =>
        prev.map((item) => (item.id === biz.id ? { ...item, [field]: prevVal } : item))
      );
      showToast('خطا در ذخیره دسته‌بندی مشتری.');
    }
  };

  const handleBulkQualify = async (patch, msg) => {
    if (selectedBizIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const selectedObjects = items.filter((it) => selectedBizIds.includes(it.id));
      const res = await bulkQualifyBusinessesSafe({
        payload: {
          business_ids: selectedBizIds,
          ...patch,
        },
        businesses: selectedObjects,
      });
      if (res.queued) {
        setItems((prev) =>
          prev.map((it) => {
            if (!selectedBizIds.includes(it.id)) return it;
            const next = { ...it };
            if (patch.set_customer_grade) next.customer_grade = patch.customer_grade ?? null;
            if (patch.set_customer_role) next.customer_role = patch.customer_role ?? null;
            if (patch.set_wa_classification) next.wa_classification = patch.wa_classification ?? null;
            return next;
          })
        );
        showToast(`${msg} (در صف آفلاین ذخیره شد)`);
      } else {
        await loadPool(0, false);
        showToast(msg);
      }
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در به‌روزرسانی گروهی.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkClaimSelected = async (scheduleForToday = true) => {
    if (selectedBizIds.length === 0 || bulkClaiming) return;
    setBulkClaiming(true);
    try {
      const selectedObjects = items.filter((it) => selectedBizIds.includes(it.id));
      const claimedIdsCopy = selectedBizIds.slice();
      const res = await claimPoolLeadsSafe({
        businessIds: claimedIdsCopy,
        businesses: selectedObjects,
        scheduleForToday,
        currentUser,
      });
      const claimedSet = new Set(claimedIdsCopy);
      setItems((prev) => prev.filter((it) => !claimedSet.has(it.id)));
      setSelectedBizIds([]);
      setSummary((prev) => ({
        ...prev,
        total_filtered: Math.max(0, (Number(prev.total_filtered) || 0) - claimedIdsCopy.length),
        total_pool: Math.max(0, (Number(prev.total_pool) || 0) - claimedIdsCopy.length),
      }));
      if (onClaimedRefresh) onClaimedRefresh();
      if (!res.queued) {
        await loadMeta();
        await loadPool(0, false);
      }
      const suffix = res.queued ? ' (در صف آفلاین ذخیره شد و با اتصال سینک می‌شود)' : '';
      if (scheduleForToday) {
        showToast(
          `${(res.claimed_count || 0).toLocaleString('fa-IR')} سرنخ به لیست «امروز من» منتقل شد.${suffix}`,
          onGoMyDay ? 'رفتن به امروز من' : null,
          onGoMyDay || null
        );
      } else {
        showToast(
          `${(res.claimed_count || 0).toLocaleString('fa-IR')} سرنخ به «همه مخاطبین» منتقل شد.${suffix}`,
          onGoAllContacts ? 'رفتن به همه مخاطبین' : null,
          onGoAllContacts || null
        );
      }
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در انتقال موارد انتخاب‌شده.');
    } finally {
      setBulkClaiming(false);
    }
  };

  const handleClaimSingle = async (biz, scheduleForToday = true) => {
    if (busyId) return;
    setBusyId(biz.id);
    try {
      const res = await claimPoolLeadsSafe({
        businessIds: [biz.id],
        businesses: [biz],
        scheduleForToday,
        options: {
          customerGrade: biz.customer_grade || null,
          setCustomerGrade: Boolean(biz.customer_grade),
          customerRole: biz.customer_role || null,
          setCustomerRole: Boolean(biz.customer_role),
        },
        currentUser,
      });
      if (res.claimed_count > 0) {
        setItems((prev) => prev.filter((item) => item.id !== biz.id));
        setSelectedBizIds((prev) => prev.filter((id) => id !== biz.id));
        setSummary((prev) => ({
          ...prev,
          total_filtered: Math.max(0, (Number(prev.total_filtered) || 0) - 1),
          total_pool: Math.max(0, (Number(prev.total_pool) || 0) - 1),
        }));
        if (onClaimedRefresh) onClaimedRefresh();
        const suffix = res.queued ? ' (در صف آفلاین ذخیره شد)' : '';
        showToast(
          scheduleForToday
            ? `«${biz.name || biz.phone_normalized}» به امروز من اضافه شد.${suffix}`
            : `«${biz.name || biz.phone_normalized}» به همه مخاطبین منتقل شد.${suffix}`,
          'مشاهده پروفایل',
          () => onSelectBusiness && onSelectBusiness(biz.id)
        );
        if (!res.queued) {
          loadMeta();
          loadPool(0, false);
        }
      } else {
        setItems((prev) => prev.filter((item) => item.id !== biz.id));
        showToast('این سرنخ لحظاتی قبل توسط همکار دیگری برداشته شد.');
        loadPool(0, false);
      }
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در انتقال سرنخ.');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (biz) => {
    if (busyId) return;
    setBusyId(biz.id);
    try {
      const res = await archivePoolLeadSafe({
        businessId: biz.id,
        businessName: biz.name || biz.phone_normalized || '',
        businessSnapshot: biz,
      });
      setItems((prev) => prev.filter((item) => item.id !== biz.id));
      setSelectedBizIds((prev) => prev.filter((id) => id !== biz.id));
      setSummary((prev) => ({
        ...prev,
        total_filtered: Math.max(0, (Number(prev.total_filtered) || 0) - 1),
        total_pool: Math.max(0, (Number(prev.total_pool) || 0) - 1),
      }));
      if (onClaimedRefresh) onClaimedRefresh();
      if (!res.queued) {
        loadMeta();
        loadPool(0, false);
      }
      showToast(
        res.queued
          ? `«${biz.name || biz.phone_normalized}» در صف آفلاین پنهان شد.`
          : `«${biz.name || biz.phone_normalized}» از لیست بایگانی پنهان شد.`
      );
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در بایگانی سرنخ.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetWhatsAppPool = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      const res = await resetWhatsAppPool();
      setConfirmReset(false);
      setSelectedBizIds([]);
      if (onClaimedRefresh) onClaimedRefresh();
      await loadMeta();
      await loadPool(0, false);
      showToast(
        `${(res.deleted_businesses || 0).toLocaleString('fa-IR')} رکورد بایگانی واتساپ پاکسازی شد.`
      );
    } catch (err) {
      showToast(err.response?.data?.detail || 'خطا در پاکسازی بایگانی.');
    } finally {
      setResetting(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allPageSelected =
    items.length > 0 && items.every((b) => selectedBizIds.includes(b.id));

  const clsCounts = summary.counts_by_classification || {};

  const mobileMoreFilterCount =
    (sortBy !== 'default' ? 1 : 0) +
    (unansweredOnly ? 1 : 0) +
    (inactivity !== 'all' ? 1 : 0) +
    (suffixFilter !== 'all' ? 1 : 0) +
    (leadSourceFilter !== 'all' ? 1 : 0);

  const mobileFoldersBadgeCount = unassignedOnly ? 1 : selectedFolderIds.length;
  const activeClassificationMeta =
    classification !== 'all' ? WA_CLASSIFICATION_META[classification] : null;
  const toggleMobileDropdown = (key) =>
    setMobileDropdown((cur) => (cur === key ? null : key));

  return (
    <main
      ref={mainRef}
      onScroll={(e) => {
        if (isVisibleRef.current) scrollTopRef.current = e.currentTarget.scrollTop;
      }}
      className="flex-1 min-w-0 min-h-0 w-full max-w-full h-full overflow-y-auto overflow-x-hidden bg-zinc-950 relative pb-28 md:pb-16"
    >
      {toast && (
        <div className="fixed bottom-24 md:bottom-5 left-4 right-4 sm:right-auto sm:left-5 z-40 rounded-xl border border-cyan-500/40 bg-zinc-900 px-4 py-2.5 text-xs text-cyan-200 shadow-2xl flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {toast.msg}
          </span>
          {toast.actionLabel && toast.actionFn && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.actionFn;
                setToast(null);
                fn();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 shrink-0 transition"
            >
              {toast.actionLabel}
              <ArrowLeft className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Floating Multi-Select Bulk Action Bar */}
      {selectedBizIds.length > 0 && (
        <div className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[94%] max-w-2xl rounded-2xl border border-cyan-500/40 bg-zinc-900/95 backdrop-blur-md shadow-2xl px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-cyan-200 font-semibold">
            <span>{selectedBizIds.length.toLocaleString('fa-IR')} مشتری انتخاب‌شده</span>
            <button
              type="button"
              onClick={() => setSelectedBizIds([])}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 underline"
            >
              لغو
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap relative">
            <div className="relative">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkFolderOpen((s) => !s)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-cyan-500/50 px-3 py-1.5 text-xs text-zinc-200 transition"
              >
                <Folder className="w-3.5 h-3.5 text-cyan-400" />
                افزودن / حذف پوشه
              </button>
              {bulkFolderOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setBulkFolderOpen(false)} />
                  <div className="absolute bottom-full left-0 mb-2 w-64 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-20 space-y-1 max-h-64 overflow-y-auto">
                    <div className="text-[10px] text-zinc-400 px-2 py-1">
                      افزودن گروهی یا حذف از پوشه:
                    </div>
                    {folders.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 hover:bg-zinc-800/80 text-xs"
                      >
                        <span className="inline-flex items-center gap-1.5 text-zinc-200 truncate">
                          <FolderIcon folder={f} className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                          <span className="truncate">{f.name}</span>
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleBulkFolderAction(f.id, 'add')}
                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-[10px]"
                          >
                            + افزودن
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBulkFolderAction(f.id, 'remove')}
                            className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 text-[10px]"
                          >
                            حذف
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <select
              disabled={bulkBusy}
              defaultValue=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                e.target.value = '';
                handleBulkQualify(
                  { customer_grade: v, set_customer_grade: true },
                  `سطح «${CUSTOMER_GRADE_META[v]?.label || v}» ثبت شد.`
                );
              }}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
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
                handleBulkQualify(
                  { customer_role: v, set_customer_role: true },
                  `نقش «${CUSTOMER_ROLE_META[v]?.label || v}» ثبت شد.`
                );
              }}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">تعیین نقش...</option>
              {Object.entries(CUSTOMER_ROLE_META).map(([k, m]) => (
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
                handleBulkQualify(
                  { wa_classification: v, set_wa_classification: true },
                  `وضعیت خرید «${WA_CLASSIFICATION_META[v]?.shortLabel || v}» ثبت شد.`
                );
              }}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">وضعیت خرید...</option>
              {Object.entries(WA_CLASSIFICATION_META).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={bulkClaiming}
              onClick={() => handleBulkClaimSelected(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition"
            >
              <Users className="w-3.5 h-3.5" />
              انتقال به همه مخاطبین
            </button>

            <button
              type="button"
              disabled={bulkClaiming}
              onClick={() => handleBulkClaimSelected(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950 transition"
            >
              <UserPlus className="w-3.5 h-3.5" />
              امروز من
            </button>

            {onOpenBulkWhatsApp && (
              <button
                type="button"
                onClick={() => {
                  const idSet = new Set(selectedBizIds);
                  const chosen = items.filter((b) => idSet.has(b.id));
                  if (chosen.length > 0) {
                    onOpenBulkWhatsApp(chosen);
                    setSelectedBizIds([]);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white transition"
              >
                <Send className="w-3.5 h-3.5" />
                ارسال پیامک / واتساپ
              </button>
            )}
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
              <div className="flex items-center gap-1.5 md:gap-2 min-w-0">
                <Database className="w-4 h-4 md:w-5 md:h-5 text-cyan-400 shrink-0" />
                <h1 className="text-sm md:text-base font-bold text-zinc-100 truncate">
                  بایگانی واتساپ
                </h1>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-semibold shrink-0">
                  {summary.total_pool.toLocaleString('fa-IR')}
                </span>
              </div>
            </div>

            {/* Unified Minimal Header Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isRefreshing || loading}
                onClick={() => {
                  if (onRefresh) onRefresh();
                  else {
                    loadMeta();
                    loadPool(0, false, { silent: items.length > 0 });
                  }
                }}
                title="بروزرسانی لیست بایگانی"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-50 p-2 sm:px-2.5 sm:py-1.5 text-xs text-cyan-300 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">بروزرسانی</span>
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => onOpenSettings('whatsapp')}
                  title="تنظیمات واتساپ و بایگانی"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-cyan-500/50 p-2 sm:px-2.5 sm:py-1.5 text-xs text-zinc-200 transition"
                >
                  <Settings className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span className="hidden sm:inline">تنظیمات</span>
                </button>
              )}
            </div>
          </div>

          {/* Click-outside backdrop when any filter popover is open */}
          {mobileDropdown && (
            <div
              className="fixed inset-0 z-30 bg-black/25 md:bg-transparent"
              onClick={() => setMobileDropdown(null)}
            />
          )}

          {/* Unified Search + 3 Compact Popover Triggers (Stacked on mobile, 1 row on desktop) */}
          <div className="relative space-y-2">
            <div className="flex flex-col md:flex-row md:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="جستجو نام (انگلیسی/فارسی) یا شماره..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 pr-9 pl-8 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-cyan-500 focus:outline-none transition"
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
                {/* Trigger 1: Classification Dropdown */}
                <div className="md:relative">
                  <button
                    type="button"
                    onClick={() => toggleMobileDropdown('classification')}
                    className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                      mobileDropdown === 'classification' || classification !== 'all'
                        ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <Tag className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                      <span className="truncate">
                        {activeClassificationMeta ? activeClassificationMeta.shortLabel || activeClassificationMeta.label : 'وضعیت'}
                      </span>
                    </span>
                    {mobileDropdown === 'classification' ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-80" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
                    )}
                  </button>

                  {mobileDropdown === 'classification' && (
                    <div className="absolute top-full inset-x-0 md:inset-x-auto md:left-0 mt-2 md:w-72 z-40 rounded-xl border border-zinc-700/80 bg-zinc-950 p-2.5 space-y-1.5 shadow-2xl max-h-[70dvh] overflow-y-auto">
                      <div className="flex items-center justify-between px-1 pb-1 border-b border-zinc-800/80">
                        <span className="text-[11px] font-semibold text-zinc-300">دسته‌بندی وضعیت خرید</span>
                        <button
                          type="button"
                          onClick={() => setMobileDropdown(null)}
                          className="text-[11px] text-cyan-400 font-medium"
                        >
                          بستن
                        </button>
                      </div>

                      <div className="space-y-1 max-h-64 overflow-y-auto">
                        <button
                          type="button"
                          onClick={() => setClassification('all')}
                          className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                            classification === 'all'
                              ? 'bg-cyan-500/15 text-cyan-100 font-semibold border border-cyan-500/40'
                              : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {classification === 'all' ? (
                              <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                            )}
                            <span>همه</span>
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {summary.total_pool.toLocaleString('fa-IR')}
                          </span>
                        </button>

                        {CLASSIFICATION_KEYS.map((ckey) => {
                          const meta = WA_CLASSIFICATION_META[ckey];
                          const active = classification === ckey;
                          const cnt = clsCounts[ckey] || 0;
                          return (
                            <button
                              key={ckey}
                              type="button"
                              onClick={() => setClassification((cur) => (cur === ckey ? 'all' : ckey))}
                              className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                                active
                                  ? 'bg-zinc-900 text-zinc-100 font-semibold border border-zinc-600'
                                  : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                              }`}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                {active ? (
                                  <CheckSquare className="w-4 h-4 text-zinc-200 shrink-0" />
                                ) : (
                                  <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                                )}
                                <ClassificationIcon value={ckey} className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                                <span className="truncate">{meta.label}</span>
                              </span>
                              <span className="text-[11px] text-zinc-400 shrink-0">
                                {cnt.toLocaleString('fa-IR')}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Trigger 2: Folders Multi-Check Dropdown */}
                <div className="md:relative">
                  <button
                    type="button"
                    onClick={() => toggleMobileDropdown('folders')}
                    className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                      mobileDropdown === 'folders' || mobileFoldersBadgeCount > 0
                        ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <Folder className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                      <span className="truncate">پوشه‌ها</span>
                      {mobileFoldersBadgeCount > 0 && (
                        <span className="px-1.5 rounded-full bg-cyan-500 text-zinc-950 text-[10px] font-bold shrink-0">
                          {mobileFoldersBadgeCount.toLocaleString('fa-IR')}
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
                      <div className="flex items-center justify-between gap-2 px-1 pb-1.5 border-b border-zinc-800/80 flex-wrap">
                        <span className="text-[11px] font-semibold text-zinc-300">
                          پوشه‌ها (تیک چندتایی)
                        </span>
                        <div className="flex items-center gap-2">
                          {selectedFolderIds.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setFolderMatch((m) => (m === 'all' ? 'any' : 'all'))}
                              className="text-[10px] px-2 py-0.5 rounded-md border border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                            >
                              {folderMatch === 'all' ? 'اشتراک (AND)' : 'حداقل یکی (OR)'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setNewFolderOpen((s) => !s)}
                            className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                            جدید
                          </button>
                        </div>
                      </div>

                      {newFolderOpen && (
                        <form
                          onSubmit={handleCreateFolder}
                          className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/90 p-2"
                        >
                          <input
                            type="text"
                            value={newFolderName}
                            onChange={(e) => setNewFolderName(e.target.value)}
                            placeholder="نام پوشه جدید..."
                            className="flex-1 min-w-[140px] rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-cyan-500 focus:outline-none"
                          />
                          <div className="flex items-center gap-1">
                            {Object.entries(FOLDER_ICON_BY_KEY).map(([cKey, cMeta]) => (
                              <button
                                key={cKey}
                                type="button"
                                onClick={() => setNewFolderColor(cKey)}
                                title={cMeta.label}
                                className={`w-6 h-6 rounded-lg flex items-center justify-center border transition ${
                                  newFolderColor === cKey
                                    ? 'border-zinc-300 bg-zinc-800 text-zinc-100'
                                    : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                                }`}
                              >
                                <FolderIcon colorKey={cKey} className="w-3.5 h-3.5" />
                              </button>
                            ))}
                          </div>
                          <button
                            type="submit"
                            disabled={creatingFolder || !newFolderName.trim()}
                            className="rounded-lg bg-cyan-600 disabled:opacity-40 px-2.5 py-1.5 text-xs font-medium text-white"
                          >
                            ساخت
                          </button>
                        </form>
                      )}

                      {metaError && (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                          <span className="truncate">{metaError}</span>
                          <button
                            type="button"
                            onClick={loadFolders}
                            className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] shrink-0"
                          >
                            تلاش مجدد
                          </button>
                        </div>
                      )}

                      <div className="space-y-1 max-h-64 overflow-y-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFolderIds([]);
                            setUnassignedOnly(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                            selectedFolderIds.length === 0 && !unassignedOnly
                              ? 'bg-cyan-500/15 text-cyan-100 font-semibold border border-cyan-500/40'
                              : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {selectedFolderIds.length === 0 && !unassignedOnly ? (
                              <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                            )}
                            <span>همه بایگانی</span>
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {summary.total_pool.toLocaleString('fa-IR')}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFolderIds([]);
                            setUnassignedOnly((u) => !u);
                          }}
                          className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                            unassignedOnly
                              ? 'bg-amber-500/15 text-amber-100 font-semibold border border-amber-500/40'
                              : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {unassignedOnly ? (
                              <CheckSquare className="w-4 h-4 text-amber-400 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                            )}
                            <span>بدون پوشه</span>
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {summary.unassigned_count.toLocaleString('fa-IR')}
                          </span>
                        </button>

                        {folders.map((f) => {
                          const active = selectedFolderIds.includes(f.id);
                          return (
                            <div
                              key={f.id}
                              className={`flex items-center justify-between gap-1 rounded-lg border text-xs transition ${
                                active
                                  ? 'bg-zinc-800/80 border-zinc-600 text-zinc-100 font-medium'
                                  : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleFolderFilter(f.id)}
                                className="flex-1 flex items-center justify-between gap-2 px-2.5 py-2 min-w-0"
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
                              {!f.is_system && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomFolder(f)}
                                  title="حذف پوشه سفارشی"
                                  className="p-2 text-zinc-500 hover:text-rose-300 shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80">
                        {mobileFoldersBadgeCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedFolderIds([]);
                              setUnassignedOnly(false);
                            }}
                            className="text-[11px] text-zinc-400 hover:text-zinc-200 px-1"
                          >
                            پاک کردن انتخاب‌ها
                          </button>
                        ) : (
                          <span className="text-[10px] text-zinc-500 px-1">
                            چند پوشه را همزمان تیک بزنید
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setMobileDropdown(null)}
                          className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1 text-[11px] font-semibold text-white"
                        >
                          تأیید و بستن
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Trigger 3: Sort & More Filters Dropdown */}
                <div className="md:relative">
                  <button
                    type="button"
                    onClick={() => toggleMobileDropdown('more')}
                    className={`relative z-40 w-full md:w-auto flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition ${
                      mobileDropdown === 'more' || mobileMoreFilterCount > 0
                        ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                      <span className="truncate">فیلترها</span>
                      {mobileMoreFilterCount > 0 && (
                        <span className="px-1.5 rounded-full bg-cyan-500 text-zinc-950 text-[10px] font-bold shrink-0">
                          {mobileMoreFilterCount.toLocaleString('fa-IR')}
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
                        <span className="text-[11px] font-semibold text-zinc-300">مرتب‌سازی و فیلترهای تکمیلی</span>
                        <button
                          type="button"
                          onClick={() => setMobileDropdown(null)}
                          className="text-[11px] text-cyan-400 font-medium"
                        >
                          بستن
                        </button>
                      </div>

                      {/* Sort Section */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1">
                            <ArrowUpDown className="w-3 h-3 text-cyan-400" />
                            مرتب‌سازی:
                          </span>
                          {sortBy !== 'default' && (
                            <button
                              type="button"
                              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                              className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200"
                            >
                              {sortDir === 'asc' ? 'دورترین ↑' : 'جدیدترین ↓'}
                            </button>
                          )}
                        </div>
                        <div className="space-y-1">
                          {SORT_OPTIONS.map((opt) => {
                            const active = sortBy === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setSortBy(opt.key)}
                                className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition ${
                                  active
                                    ? 'bg-cyan-500/15 text-cyan-100 font-medium border border-cyan-500/40'
                                    : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                                }`}
                              >
                                {active ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                )}
                                <span>{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Suffix & Lead Source */}
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={suffixFilter}
                          onChange={(e) => setSuffixFilter(e.target.value)}
                          className="rounded-xl border border-zinc-800 bg-zinc-900 px-2 py-2 text-[11px] text-zinc-200 focus:border-cyan-500 focus:outline-none"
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
                          className="rounded-xl border border-zinc-800 bg-zinc-900 px-2 py-2 text-[11px] text-zinc-200 focus:border-cyan-500 focus:outline-none"
                        >
                          <option value="all">منبع: همه</option>
                          {leadSources.map((ls) => (
                            <option key={ls} value={ls}>
                              {ls}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Unanswered + Inactivity Checkboxes */}
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => setUnansweredOnly((u) => !u)}
                          className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                            unansweredOnly
                              ? 'bg-cyan-500/15 text-cyan-100 font-medium border border-cyan-500/40'
                              : 'text-zinc-300 hover:bg-zinc-900 border border-zinc-800/80'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {unansweredOnly ? (
                              <CheckSquare className="w-4 h-4 text-zinc-200 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                            )}
                            <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            <span>بی‌پاسخ مانده</span>
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {summary.unanswered.toLocaleString('fa-IR')}
                          </span>
                        </button>

                        <div className="text-[11px] text-zinc-400 px-1 pt-1">مدت بی‌فعالیتی:</div>
                        <div className="grid grid-cols-2 gap-1">
                          {INACTIVITY_CHIPS.map((chip) => {
                            const active = inactivity === chip.key;
                            return (
                              <button
                                key={chip.key}
                                type="button"
                                onClick={() => setInactivity((cur) => (cur === chip.key ? 'all' : chip.key))}
                                className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] border transition ${
                                  active
                                    ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-100 font-medium'
                                    : 'border-zinc-800/80 bg-zinc-900/60 text-zinc-300'
                                }`}
                              >
                                {active ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                )}
                                <span className="truncate">{chip.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80">
                        {!isDefaultAll ? (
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
                          className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1 text-[11px] font-semibold text-white"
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
            {(classification !== 'all' ||
              unassignedOnly ||
              selectedFolderIds.length > 0 ||
              mobileMoreFilterCount > 0) && (
              <div className="flex flex-wrap items-center gap-1">
                {activeClassificationMeta && (
                  <button
                    type="button"
                    onClick={() => setClassification('all')}
                    className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-200"
                  >
                    <ClassificationIcon value={classification} className="w-3 h-3 text-zinc-400 shrink-0" />
                    <span>{activeClassificationMeta.label}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {unassignedOnly && (
                  <button
                    type="button"
                    onClick={() => setUnassignedOnly(false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200"
                  >
                    <span>بدون پوشه</span>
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
                {sortBy !== 'default' && (
                  <button
                    type="button"
                    onClick={() => setSortBy('default')}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300"
                  >
                    <span>{SORT_OPTIONS.find((o) => o.key === sortBy)?.label}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {unansweredOnly && (
                  <button
                    type="button"
                    onClick={() => setUnansweredOnly(false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] text-cyan-200"
                  >
                    <span>بی‌پاسخ</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {inactivity !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setInactivity('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-200"
                  >
                    <span>{INACTIVITY_CHIPS.find((c) => c.key === inactivity)?.label}</span>
                    <X className="w-3 h-3" />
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

        {/* Filtered count + Select all */}
        <div className="flex items-center justify-between gap-2 px-1 text-xs text-zinc-400 flex-wrap">
          <div className="flex items-center gap-3">
            <span>
              نمایش {items.length.toLocaleString('fa-IR')} از {summary.total_filtered.toLocaleString('fa-IR')} مورد منطبق
            </span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllOnPage}
                className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300"
              >
                {allPageSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                {allPageSelected ? 'لغو انتخاب صفحه' : 'انتخاب همه در صفحه'}
              </button>
            )}
          </div>
          {!isDefaultAll && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-cyan-400 hover:text-cyan-300 text-[11px]"
            >
              پاک کردن فیلترها
            </button>
          )}
        </div>

        {/* Archive Lead Cards */}
        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-xs text-zinc-500">
            در حال بارگذاری بایگانی...
          </div>
        ) : poolError && items.length === 0 ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-950/20 p-8 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-rose-200">{poolError}</p>
              <p className="text-xs text-zinc-400">لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                loadMeta();
                loadPool(0, false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-medium text-white transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تلاش مجدد
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-3">
            <Database className="w-8 h-8 text-zinc-600 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-300">
                {summary.total_pool === 0
                  ? 'بایگانی واتساپ هنوز خالی است'
                  : 'هیچ موردی با فیلترهای فعلی پیدا نشد'}
              </p>
              <p className="text-xs text-zinc-500">
                {summary.total_pool === 0
                  ? 'برای شروع، فایل whatsapp_full_archive.json.gz را وارد کنید.'
                  : 'فیلترها یا پوشه‌های انتخاب‌شده را تغییر دهید.'}
              </p>
            </div>
            {summary.total_pool === 0 && (
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-4 py-2 text-xs font-medium text-white transition"
              >
                <Upload className="w-3.5 h-3.5" />
                ورود آرشیو واتساپ (.json.gz)
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {poolError && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-950/25 px-3.5 py-2.5 text-xs text-rose-200">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  {poolError}
                </span>
                <button
                  type="button"
                  onClick={() => loadPool(0, false)}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 px-2.5 py-1 text-[11px] font-medium text-rose-100 shrink-0 transition"
                >
                  <RefreshCw className="w-3 h-3" />
                  تلاش مجدد
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2">
              {items.map((biz) => {
                const isBusy = busyId === biz.id;
                const isChecked = selectedBizIds.includes(biz.id);
                const isPopoverOpen = folderPopoverBizId === biz.id;
                const bizFolders = biz.folders || [];
                const bizFolderIds = new Set(bizFolders.map((f) => f.id));
                const isCompetitor = biz.customer_role === 'competitor';

                return (
                  <article
                    key={biz.id}
                    className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition relative ${
                      isCompetitor
                        ? 'border-rose-500/75 bg-rose-950/30 ring-1 ring-rose-500/30'
                        : isChecked
                        ? 'border-cyan-500/60 bg-cyan-950/15'
                        : 'border-zinc-800/90 bg-zinc-900/75 hover:border-zinc-700/90'
                    }`}
                  >
                    <div className="space-y-1.5">
                      {/* Top row: Select checkbox + Verbatim Name + Suffix + Classification */}
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectBiz(biz.id)}
                            className="mt-0.5 rounded border-zinc-700 bg-zinc-950 text-cyan-500 focus:ring-0 shrink-0 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1 flex-wrap min-w-0">
                              <button
                                type="button"
                                dir="auto"
                                onClick={() => onSelectBusiness && onSelectBusiness(biz.id)}
                                className="text-[13px] font-bold text-zinc-100 hover:text-cyan-300 truncate text-right transition max-w-full leading-snug"
                              >
                                {biz.name || 'مشتری واتساپ'}
                              </button>
                              {biz.contact_suffix && (
                                <span
                                  dir="ltr"
                                  className="inline-flex items-center px-1 py-0.5 rounded bg-purple-500/20 border border-purple-500/35 text-[9px] font-mono font-bold text-purple-200 shrink-0"
                                >
                                  [{biz.contact_suffix}]
                                </span>
                              )}
                              {biz.google_sync_status === 'linked_existing' && <GoogleMatchedBadge />}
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
                                  onChange={(val) => handleLeadSourceChange(biz, val)}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {isCompetitor &&
                            (isSoft ? (
                              <SoftBadge type="role" value="competitor" compact />
                            ) : (
                              <span className={`text-[9px] px-1.5 py-0.5 rounded border ${CUSTOMER_ROLE_META.competitor.badge}`}>
                                {CUSTOMER_ROLE_META.competitor.label}
                              </span>
                            ))}
                          <ClassificationBadge classification={biz.wa_classification} isSoft={isSoft} />
                        </div>
                      </div>

                      {/* Key Dates Strip (Compact) */}
                      {(biz.wa_last_customer_date || biz.wa_last_out_msg_date || biz.wa_first_msg_date) && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-zinc-400 leading-tight px-1">
                          {biz.wa_last_customer_date && (
                            <span>
                              پاسخ: <strong className="text-zinc-200 font-medium">{formatPersianDate(biz.wa_last_customer_date)}</strong>
                            </span>
                          )}
                          {biz.wa_last_out_msg_date && (
                            <span>
                              • ما: <strong className="text-zinc-200 font-medium">{formatPersianDate(biz.wa_last_out_msg_date)}</strong>
                            </span>
                          )}
                          {!biz.wa_last_customer_date && biz.wa_first_msg_date && (
                            <span>
                              اولین: <strong className="text-zinc-200 font-medium">{formatPersianDate(biz.wa_first_msg_date)}</strong>
                            </span>
                          )}
                        </div>
                      )}

                      {/* Badges & Assigned Folders */}
                      <div className="flex flex-wrap items-center gap-1">
                        {biz.wa_days_inactive != null && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-300">
                            <Clock className="w-2.5 h-2.5 text-zinc-500" />
                            {biz.wa_days_inactive.toLocaleString('fa-IR')} روز
                          </span>
                        )}
                        {Boolean(biz.wa_needs_reply) && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-zinc-900/80 border border-zinc-700/80 text-zinc-300">
                            <Clock className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                            بی‌پاسخ
                          </span>
                        )}
                        {bizFolders.map((f) => (
                          <FolderBadge key={f.id} folder={f} compact />
                        ))}

                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setFolderPopoverBizId((cur) => (cur === biz.id ? null : biz.id))
                            }
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] border border-dashed border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 transition"
                          >
                            <Folder className="w-2.5 h-2.5" />
                            پوشه
                          </button>
                          {isPopoverOpen && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setFolderPopoverBizId(null)} />
                              <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-20 space-y-1 max-h-60 overflow-y-auto">
                                <div className="text-[10px] text-zinc-400 px-1.5 py-0.5">
                                  انتخاب پوشه‌های این مشتری:
                                </div>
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
                      </div>
                    </div>

                    {/* Quick Grade, Role & Purchase Status Qualification (Compact) */}
                    <div className="grid grid-cols-3 gap-1">
                      <select
                        value={biz.customer_grade || ''}
                        onChange={(e) => handleQualifyFieldChange(biz, 'customer_grade', e.target.value)}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[10px] text-zinc-200 focus:border-cyan-500 focus:outline-none min-w-0"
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
                        className={`rounded-md border px-1.5 py-1 text-[10px] focus:outline-none min-w-0 ${
                          isCompetitor
                            ? 'border-rose-500/70 bg-rose-950/60 text-rose-200 font-bold'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-200 focus:border-cyan-500'
                        }`}
                      >
                        <option value="">نقش: نامشخص</option>
                        {Object.entries(CUSTOMER_ROLE_META).map(([k, m]) => (
                          <option key={k} value={k}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={biz.wa_classification || ''}
                        onChange={(e) => handleQualifyFieldChange(biz, 'wa_classification', e.target.value)}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[10px] text-zinc-200 focus:border-cyan-500 focus:outline-none min-w-0"
                      >
                        <option value="">وضعیت خرید</option>
                        {Object.entries(WA_CLASSIFICATION_META).map(([k, m]) => (
                          <option key={k} value={k}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Single Compact Action Row */}
                    <div className="flex items-center gap-1 pt-1.5 border-t border-zinc-800/70 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          setChatDrawerTarget({
                            id: biz.id,
                            name: biz.name,
                            phone: biz.phone_normalized,
                          })
                        }
                        title="مشاهده کل چت"
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 py-1 px-2 text-[11px] font-medium text-cyan-200 transition"
                      >
                        <MessageSquare className="w-3 h-3" />
                        چت ({(biz.message_count || 0).toLocaleString('fa-IR')})
                      </button>

                      {getWhatsAppDirectUrl(biz.phone_normalized) && (
                        <a
                          href={getWhatsAppDirectUrl(biz.phone_normalized)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            if (isNativePlatform()) {
                              e.preventDefault();
                              openWhatsAppChatDirect(biz.phone_normalized, { business: biz, currentUser });
                            }
                          }}
                          title="مشاهده در واتساپ"
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 py-1 px-2 text-[11px] font-medium text-emerald-200 transition"
                        >
                          <ExternalLink className="w-3 h-3" />
                          واتساپ
                        </a>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleClaimSingle(biz, false)}
                        title="انتقال به همه مخاطبین"
                        className="flex-1 min-w-[78px] inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 disabled:opacity-40 py-1 px-2 text-[11px] font-semibold text-blue-200 transition"
                      >
                        <Users className="w-3 h-3" />
                        مخاطبین
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleClaimSingle(biz, true)}
                        title="افزودن به امروز من"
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
                        title="ارسال سریع با قالب"
                        className="inline-flex items-center justify-center rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 disabled:opacity-40 py-1 px-1.5 text-[11px] text-emerald-200 transition"
                      >
                        <MessageCircle className="w-3 h-3" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleArchive(biz)}
                        title="پنهان کردن / بایگانی دائمی"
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
                  onClick={() => loadPool(items.length, true)}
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

      <WhatsAppImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          loadMeta();
          loadPool(0, false);
          if (onClaimedRefresh) onClaimedRefresh();
        }}
      />

      <WhatsAppChatDrawer
        isOpen={Boolean(chatDrawerTarget)}
        businessId={chatDrawerTarget?.id}
        businessName={chatDrawerTarget?.name}
        phoneNormalized={chatDrawerTarget?.phone}
        onClose={() => setChatDrawerTarget(null)}
      />
    </main>
  );
}
