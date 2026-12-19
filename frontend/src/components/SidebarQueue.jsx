import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Plus,
  Tag,
  Phone,
  MapPin,
  Users,
  FileSpreadsheet,
  PhoneOutgoing,
  Download,
  HardDriveDownload,
  Sparkles,
  Smartphone,
  LogOut,
  Settings,
  Contact,
  ChevronDown,
  ChevronLeft,
  CalendarCheck,
  CalendarClock,
  AlertCircle,
  CheckCircle2,
  Trash2,
  PhoneCall,
  MessageCircle,
  Database,
  BookUser,
  CheckSquare,
  Square,
  Send,
  X,
  RefreshCw,
  SlidersHorizontal,
  User,
  FolderOpen,
  Cloud,
  Shield,
  Sun,
  Moon,
  MessageSquare,
} from 'lucide-react';
import { getMediaUrl, bulkRescheduleFollowups } from '../api';
import { APP_VERSION } from '../version';
import SoftBadge from './SoftBadge';
import JalaliDateTimePicker from './JalaliDateTimePicker';
import {
  formatSourceLabel,
  getAvatarInitial,
  getAvatarClasses,
  formatPersianOverdueBadge,
  formatPersianTimeTehran,
  formatPersianWeekdayDate,
  addBusinessDays,
  toInternationalIranMobile,
  PREFERRED_CHANNEL_META,
  CUSTOMER_ROLE_META,
} from '../utils/format';

const MY_DAY_SECTIONS_KEY = 'blackbook_myday_sections_v1';

function readMyDaySectionPrefs() {
  if (typeof window === 'undefined') return { overdue: true, today: true };
  try {
    const raw = sessionStorage.getItem(MY_DAY_SECTIONS_KEY);
    if (!raw) return { overdue: true, today: true };
    const parsed = JSON.parse(raw);
    return {
      overdue: parsed?.overdue !== false,
      today: parsed?.today !== false,
    };
  } catch {
    return { overdue: true, today: true };
  }
}

function SwipeableBusinessCard({
  biz,
  onSwipeCall,
  onSwipeMessage,
  onClick,
  className,
  wrapperClassName = 'bg-zinc-950',
  children,
}) {
  const [offsetX, setOffsetX] = useState(0);
  const touchRef = useRef({ startX: 0, startY: 0, axis: null });
  const suppressClickRef = useRef(false);

  const canCall = Boolean(biz.phone_normalized);
  const canMsg = Boolean(toInternationalIranMobile(biz.phone_normalized));

  const handleTouchStart = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    touchRef.current = { startX: t.clientX, startY: t.clientY, axis: null };
    suppressClickRef.current = false;
  };

  const handleTouchMove = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    const dx = t.clientX - touchRef.current.startX;
    const dy = t.clientY - touchRef.current.startY;

    if (!touchRef.current.axis) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        touchRef.current.axis = 'y';
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        touchRef.current.axis = 'x';
        suppressClickRef.current = true;
      }
    }

    if (touchRef.current.axis === 'x') {
      const clamped = Math.max(-105, Math.min(105, dx));
      setOffsetX(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (touchRef.current.axis === 'x') {
      if (offsetX > 70 && canCall && onSwipeCall) {
        onSwipeCall(biz);
      } else if (offsetX < -70 && canMsg && onSwipeMessage) {
        onSwipeMessage(biz);
      }
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 150);
    }
    touchRef.current.axis = null;
    setOffsetX(0);
  };

  const showCallHint = offsetX > 15;
  const showMsgHint = offsetX < -15;

  return (
    <div className={`relative overflow-hidden ${wrapperClassName}`}>
      {/* Background swipe hints (mobile touch) */}
      {(showCallHint || showMsgHint) && (
        <div
          className={`absolute inset-0 flex items-center justify-between px-5 pointer-events-none transition-colors ${
            offsetX > 70
              ? 'bg-emerald-600/35'
              : showCallHint
              ? 'bg-emerald-600/15'
              : offsetX < -70
              ? 'bg-blue-600/35'
              : 'bg-blue-600/15'
          }`}
        >
          <div className={`flex items-center gap-1.5 text-xs font-semibold ${showMsgHint ? 'text-blue-200' : 'opacity-0'}`}>
            <MessageCircle className="w-4 h-4" />
            <span>{canMsg ? 'پیام سریع' : 'شماره موبایل ندارد'}</span>
          </div>
          <div className={`flex items-center gap-1.5 text-xs font-semibold ${showCallHint ? 'text-emerald-200' : 'opacity-0'}`}>
            <PhoneCall className="w-4 h-4" />
            <span>{canCall ? 'تماس سریع' : 'شماره ندارد'}</span>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            return;
          }
          onClick(e);
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={
          offsetX !== 0
            ? { transform: `translateX(${offsetX}px)`, transition: 'none' }
            : { transform: 'translateX(0px)', transition: 'transform 180ms ease-out' }
        }
        className={`relative bg-zinc-900/95 ${className}`}
      >
        {children}
      </button>
    </div>
  );
}

export default function SidebarQueue({
  businesses,
  loading,
  stats,
  selectedId,
  onSelect,
  searchQuery,
  onSearchChange,
  searchInputRef,
  tags,
  selectedTagIds,
  onToggleTagFilter,
  queueMode,
  onChangeQueueMode,
  onOpenQuickAdd,
  onOpenTagModal,
  onOpenImportModal,
  onExportExcel,
  onExportVCards,
  onDownloadBackup,
  onOpenSmartCapture,
  isHiddenOnMobile = false,
  canInstallPwa = false,
  onInstallPwa,
  onLogout,
  currentUser = null,
  onOpenSettings,
  upcomingBusinesses = [],
  loadingUpcoming = false,
  showUpcoming = false,
  onToggleUpcoming,
  ownerFilter = 'mine',
  onChangeOwnerFilter,
  usersList = [],
  onOpenPowerDialer,
  onOpenBulkWhatsApp,
  onBulkFollowupUpdated,
  onSwipeCall,
  onSwipeMessage,
  realtimeStatus = 'offline',
  onRefresh,
  isRefreshing = false,
  theme = 'dark',
  onToggleTheme,
  uiMode = 'soft',
  teamChatUnread = 0,
}) {
  const isSoft = uiMode === 'soft';
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [selectedBulkIds, setSelectedBulkIds] = useState([]);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [customFollowupIso, setCustomFollowupIso] = useState('');
  const [bulkRescheduleBusy, setBulkRescheduleBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [showOverdue, setShowOverdue] = useState(() => readMyDaySectionPrefs().overdue);
  const [showToday, setShowToday] = useState(() => readMyDaySectionPrefs().today);
  const mobileFiltersOpenRef = useRef(false);
  mobileFiltersOpenRef.current = mobileFiltersOpen;

  useEffect(() => {
    const onBeforeBack = (e) => {
      if (mobileFiltersOpenRef.current) {
        e.preventDefault();
        setMobileFiltersOpen(false);
      }
    };
    window.addEventListener('blackbook:before-back', onBeforeBack);
    return () => window.removeEventListener('blackbook:before-back', onBeforeBack);
  }, []);
  const isAdmin = currentUser?.role === 'admin';
  const overdueList = queueMode === 'my_day' ? businesses.filter((b) => b.followup_bucket === 'overdue') : [];
  const todayList = queueMode === 'my_day' ? businesses.filter((b) => b.followup_bucket === 'today') : [];
  const activeMobileFilterCount =
    (selectedTagIds?.length || 0) + (isAdmin && ownerFilter !== 'mine' ? 1 : 0);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        MY_DAY_SECTIONS_KEY,
        JSON.stringify({ overdue: showOverdue, today: showToday })
      );
    } catch {
      // ignore storage errors
    }
  }, [showOverdue, showToday]);

  useEffect(() => {
    if (queueMode !== 'my_day') {
      setBulkSelectMode(false);
      setSelectedBulkIds([]);
      setRescheduleOpen(false);
      setCustomFollowupIso('');
    }
  }, [queueMode]);

  useEffect(() => {
    if (!bulkSelectMode) return;
    const validIds = new Set([...businesses, ...upcomingBusinesses].map((b) => b.id));
    setSelectedBulkIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [businesses, upcomingBusinesses, bulkSelectMode]);

  const toggleBulkId = (id) => {
    setSelectedBulkIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const overdueIds = overdueList.map((b) => b.id);
  const todayIds = todayList.map((b) => b.id);
  const upcomingIds = showUpcoming ? upcomingBusinesses.map((b) => b.id) : [];
  const allVisibleMyDayIds = Array.from(new Set([...overdueIds, ...todayIds, ...upcomingIds]));

  const isGroupAllSelected = (ids) =>
    ids.length > 0 && ids.every((id) => selectedBulkIds.includes(id));

  const toggleSelectGroup = (ids) => {
    if (!ids || ids.length === 0) return;
    if (isGroupAllSelected(ids)) {
      const drop = new Set(ids);
      setSelectedBulkIds((prev) => prev.filter((id) => !drop.has(id)));
    } else {
      setSelectedBulkIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const allOverdueSelected = isGroupAllSelected(overdueIds);
  const allTodaySelected = isGroupAllSelected(todayIds);
  const allUpcomingSelected = isGroupAllSelected(upcomingIds);
  const allMyDaySelected = isGroupAllSelected(allVisibleMyDayIds);

  const toggleSelectAllMyDay = () => {
    toggleSelectGroup(allVisibleMyDayIds);
  };

  const getTodayFollowupIso = () => {
    const TEHRAN_OFFSET_MS = 3.5 * 60 * 60 * 1000;
    const teh = new Date(Date.now() + TEHRAN_OFFSET_MS);
    const nextHour = Math.min(23, teh.getUTCHours() + 1);
    teh.setUTCHours(nextHour, 0, 0, 0);
    return new Date(teh.getTime() - TEHRAN_OFFSET_MS).toISOString();
  };

  const handleBulkReschedule = async (nextFollowupIso, label) => {
    if (selectedBulkIds.length === 0 || bulkRescheduleBusy) return;
    setBulkRescheduleBusy(true);
    setBulkFeedback(null);
    try {
      const res = await bulkRescheduleFollowups({
        business_ids: selectedBulkIds,
        next_followup_at: nextFollowupIso,
        summary: nextFollowupIso
          ? `تغییر زمان پیگیری به ${label}`
          : 'حذف از صف پیگیری',
      });
      const count = Number(res?.updated_count ?? selectedBulkIds.length);
      setBulkFeedback(
        nextFollowupIso
          ? `پیگیری ${count.toLocaleString('fa-IR')} مخاطب به «${label}» منتقل شد.`
          : `${count.toLocaleString('fa-IR')} مخاطب از صف پیگیری خارج شد.`
      );
      setSelectedBulkIds([]);
      setRescheduleOpen(false);
      setCustomFollowupIso('');
      setBulkSelectMode(false);
      if (onBulkFollowupUpdated) onBulkFollowupUpdated();
      setTimeout(() => setBulkFeedback(null), 3500);
    } catch (err) {
      setBulkFeedback(err?.response?.data?.detail || 'خطا در تغییر تاریخ پیگیری.');
      setTimeout(() => setBulkFeedback(null), 4000);
    } finally {
      setBulkRescheduleBusy(false);
    }
  };

  const handleLaunchBulkWhatsApp = () => {
    if (!onOpenBulkWhatsApp || selectedBulkIds.length === 0) return;
    const allPool = [...businesses, ...upcomingBusinesses];
    const idSet = new Set(selectedBulkIds);
    const chosen = [];
    const seen = new Set();
    for (const b of allPool) {
      if (idSet.has(b.id) && !seen.has(b.id)) {
        seen.add(b.id);
        chosen.push(b);
      }
    }
    if (chosen.length > 0) {
      onOpenBulkWhatsApp(chosen);
      setBulkSelectMode(false);
      setSelectedBulkIds([]);
    }
  };

  const renderFollowupBadge = (biz) => {
    if (!biz.next_followup_at || !biz.followup_bucket) return null;
    if (isSoft) {
      if (biz.followup_bucket === 'overdue') {
        return (
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/12 border border-rose-500/30 text-rose-300 font-medium">
            {formatPersianOverdueBadge(biz.next_followup_at)}
          </span>
        );
      }
      if (biz.followup_bucket === 'today') {
        return (
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full soft-pill-muted text-amber-300 font-medium">
            امروز {formatPersianTimeTehran(biz.next_followup_at)}
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full soft-pill-muted text-sky-300">
          {formatPersianWeekdayDate(biz.next_followup_at)}
        </span>
      );
    }
    if (biz.followup_bucket === 'overdue') {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/35 text-rose-300 font-medium">
          {formatPersianOverdueBadge(biz.next_followup_at)}
        </span>
      );
    }
    if (biz.followup_bucket === 'today') {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/35 text-amber-300 font-medium">
          امروز {formatPersianTimeTehran(biz.next_followup_at)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300">
        {formatPersianWeekdayDate(biz.next_followup_at)}
      </span>
    );
  };

  const renderBusinessCard = (biz) => {
    const isSelected = biz.id === selectedId;
    const isBulkChecked = bulkSelectMode && queueMode === 'my_day' && selectedBulkIds.includes(biz.id);
    const isCompetitor = biz.customer_role === 'competitor';
    const avatarUrl = getMediaUrl(biz.avatar_path);
    return (
      <SwipeableBusinessCard
        key={biz.id}
        biz={biz}
        onSwipeCall={bulkSelectMode ? null : onSwipeCall}
        onSwipeMessage={bulkSelectMode ? null : onSwipeMessage}
        wrapperClassName={isSoft ? 'rounded-2xl bg-zinc-900/40' : 'bg-zinc-950'}
        onClick={() => {
          if (bulkSelectMode && queueMode === 'my_day') {
            toggleBulkId(biz.id);
          } else {
            onSelect(biz.id);
          }
        }}
        className={
          isSoft
            ? `w-full text-right p-3.5 rounded-2xl transition flex items-start gap-3 soft-card-hover ${
                isCompetitor
                  ? isSelected
                    ? 'bg-rose-500/15 ring-1 ring-rose-500/50'
                    : 'bg-rose-500/8 ring-1 ring-rose-500/25'
                  : isBulkChecked
                  ? 'bg-emerald-500/12 ring-1 ring-emerald-500/45'
                  : isSelected
                  ? 'bg-blue-500/12 ring-1 ring-blue-500/40 shadow-sm'
                  : 'soft-surface'
              }`
            : `w-full text-right p-3 sm:p-3.5 transition flex items-start gap-3 ${
                isCompetitor
                  ? isSelected
                    ? 'bg-rose-950/55 border-r-2 border-r-rose-500'
                    : 'bg-rose-950/25 hover:bg-rose-950/40 border-r-2 border-r-rose-500/80'
                  : isBulkChecked
                  ? 'bg-emerald-600/15 border-r-2 border-r-emerald-500'
                  : isSelected
                  ? 'bg-blue-600/15 border-r-2 border-r-blue-500'
                  : 'hover:bg-zinc-800/40 border-r-2 border-r-transparent'
              }`
        }
      >
        {bulkSelectMode && queueMode === 'my_day' && (
          <div className="shrink-0 mt-2">
            {isBulkChecked ? (
              <CheckSquare className="w-4 h-4 text-emerald-400" />
            ) : (
              <Square className="w-4 h-4 text-zinc-500" />
            )}
          </div>
        )}
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt=""
            className="w-9 h-9 rounded-xl object-cover border border-zinc-700 shrink-0 mt-0.5"
          />
        ) : (
          <div className={`w-9 h-9 rounded-xl bg-gradient-to-br border flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${getAvatarClasses(biz.id)}`}>
            {getAvatarInitial(biz.name)}
          </div>
        )}

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-sm text-zinc-100 truncate flex-1 min-w-0">
              {biz.name || 'مشتری بدون نام'}
            </span>
            {biz.source && (
              <span
                title={biz.source}
                className="shrink-0 max-w-[92px] truncate text-[10px] px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-400"
              >
                {formatSourceLabel(biz.source)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs text-zinc-400 flex-wrap">
            {biz.phone_normalized && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px]" dir="ltr">
                <Phone className="w-3 h-3 text-zinc-500" />
                {biz.phone_normalized}
              </span>
            )}
            {(biz.city || biz.district) && (
              <span className="inline-flex items-center gap-1 truncate text-[11px]">
                <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                {[biz.city, biz.district].filter(Boolean).join('، ')}
              </span>
            )}
          </div>

          {(isCompetitor ||
            biz.followup_bucket ||
            (biz.preferred_channel && PREFERRED_CHANNEL_META[biz.preferred_channel]) ||
            (biz.tags && biz.tags.length > 0) ||
            (isAdmin && ownerFilter === 'all' && biz.created_by_name)) && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              {isCompetitor &&
                (isSoft ? (
                  <SoftBadge type="role" value="competitor" compact />
                ) : (
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] ${CUSTOMER_ROLE_META.competitor.badge}`}>
                    {CUSTOMER_ROLE_META.competitor.label}
                  </span>
                ))}
              {renderFollowupBadge(biz)}
              {biz.preferred_channel &&
                PREFERRED_CHANNEL_META[biz.preferred_channel] &&
                (isSoft ? (
                  <SoftBadge type="channel" value={biz.preferred_channel} compact />
                ) : (
                  <span
                    title={`پیام‌رسان اصلی: ${PREFERRED_CHANNEL_META[biz.preferred_channel].label}`}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${PREFERRED_CHANNEL_META[biz.preferred_channel].badge}`}
                  >
                    <MessageCircle className="w-2.5 h-2.5 shrink-0" />
                    {PREFERRED_CHANNEL_META[biz.preferred_channel].label}
                  </span>
                ))}
              {isAdmin && ownerFilter === 'all' && biz.created_by_name && (
                <span
                  className={
                    isSoft
                      ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] soft-pill-muted text-zinc-300'
                      : 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-violet-500/15 border border-violet-500/30 text-violet-300'
                  }
                >
                  {biz.created_by_name}
                </span>
              )}
              {(biz.tags || []).map((t) => (
                <span
                  key={t.id}
                  className={
                    isSoft
                      ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] soft-pill-muted text-zinc-300'
                      : 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-zinc-800/90 text-zinc-300'
                  }
                >
                  <Tag className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                  {t.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </SwipeableBusinessCard>
    );
  };
  const hideAsideCompletely =
    queueMode === 'chat' ||
    (isSoft && (queueMode === 'pool' || queueMode === 'phonebook' || queueMode === 'all'));

  return (
    <aside
      className={`${
        hideAsideCompletely
          ? 'hidden'
          : isHiddenOnMobile || queueMode === 'pool' || queueMode === 'phonebook' || queueMode === 'all'
          ? 'hidden md:flex'
          : 'flex'
      } w-full ${
        isSoft
          ? 'md:w-[348px] shrink-0 md:border-l border-zinc-800/60 bg-zinc-950/50'
          : 'md:w-[370px] shrink-0 md:border-l border-zinc-800/80 bg-zinc-900/60'
      } flex-col h-[100dvh]`}
    >
      {/* Top Header (Unified Minimal for Mobile & Desktop) */}
      <div
        className={`relative z-20 shrink-0 ${
          isSoft
            ? 'px-3.5 pt-3.5 pb-2.5 space-y-2.5 border-b border-zinc-800/50 bg-zinc-950/70 backdrop-blur-md'
            : 'p-2.5 md:p-3 border-b border-zinc-800/80 space-y-2'
        }`}
      >
        {/* Row 1: Identity & Minimal Primary Actions */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {isSoft ? (
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-[15px] font-bold text-zinc-100 tracking-tight truncate">
                  {queueMode === 'uncontacted' ? 'صف تماس' : 'امروز من'}
                </h1>
                {businesses.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-800/70 text-zinc-300 shrink-0">
                    {businesses.length.toLocaleString('fa-IR')}
                  </span>
                )}
                <span
                  dir="ltr"
                  className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-lg border border-zinc-800/80 bg-zinc-900/70 text-zinc-400 shrink-0"
                >
                  v{APP_VERSION}
                </span>
                <span
                  title={
                    realtimeStatus === 'connected'
                      ? 'اتصال زنده با سرور برقرار است'
                      : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                      ? 'در حال اتصال مجدد...'
                      : 'حالت آفلاین'
                  }
                  className={`md:hidden w-2 h-2 rounded-full shrink-0 ${
                    realtimeStatus === 'connected'
                      ? 'bg-emerald-400'
                      : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-zinc-600'
                  }`}
                />
              </div>
            ) : (
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-sm md:text-[15px] font-bold text-zinc-100 tracking-tight whitespace-nowrap">
                  دفترچه سیاه
                </h1>
                <span
                  title={
                    realtimeStatus === 'connected'
                      ? 'اتصال زنده با سرور برقرار است (همگام‌سازی لحظه‌ای)'
                      : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                      ? 'در حال اتصال مجدد به سرور...'
                      : 'اتصال زنده برقرار نیست'
                  }
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-medium border ${
                    realtimeStatus === 'connected'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-500'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      realtimeStatus === 'connected'
                        ? 'bg-emerald-400 animate-pulse'
                        : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-zinc-600'
                    }`}
                  />
                  {realtimeStatus === 'connected'
                    ? 'لایو'
                    : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                    ? 'اتصال...'
                    : 'آفلاین'}
                </span>
                <span className="text-[9px] font-mono text-zinc-500 shrink-0" dir="ltr">
                  v{APP_VERSION}
                </span>
              </div>
            )}
          </div>

          {/* Unified Minimal Actions: Theme + Filter + Desktop Quick Add & Refresh + Settings */}
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'light' ? 'تغییر به حالت تاریک (Dark Mode)' : 'تغییر به حالت روشن (Light Mode)'}
                aria-label="تغییر تم روشن و تاریک"
                className={`${isSoft ? 'md:hidden ' : ''}p-2 rounded-xl border transition shrink-0 ${
                  theme === 'light'
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-600'
                    : 'border-zinc-800/80 bg-zinc-900/80 text-amber-300 hover:border-amber-500/40'
                }`}
              >
                {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              title="آمار و فیلترهای تگ/مالکیت"
              className={`relative z-40 inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition shrink-0 ${
                mobileFiltersOpen || activeMobileFilterCount > 0
                  ? 'border-blue-500/45 bg-blue-500/15 text-blue-300'
                  : isSoft
                  ? 'border-transparent bg-zinc-800/60 text-zinc-300 hover:bg-zinc-800'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>فیلتر</span>
              {activeMobileFilterCount > 0 && (
                <span className="px-1.5 rounded-full bg-blue-500 text-white text-[10px] font-bold">
                  {activeMobileFilterCount.toLocaleString('fa-IR')}
                </span>
              )}
            </button>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                title="بروزرسانی اطلاعات (بدون خروج از صفحه)"
                className={`${
                  isSoft
                    ? 'inline-flex items-center justify-center p-2 rounded-xl bg-zinc-800/60 hover:bg-zinc-800 text-zinc-300'
                    : 'hidden md:inline-flex items-center justify-center p-2 rounded-xl border border-zinc-800 bg-zinc-900 text-cyan-400 hover:text-cyan-300 hover:border-cyan-500/40'
                } disabled:opacity-60 transition shrink-0`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            )}

            {!isSoft && onOpenQuickAdd && (
              <button
                type="button"
                onClick={onOpenQuickAdd}
                title="ثبت مشتری جدید (Ctrl+N)"
                className="hidden md:inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm whitespace-nowrap shrink-0 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                جدید
              </button>
            )}

            {!isSoft && (
              <button
                type="button"
                onClick={() => onChangeQueueMode && onChangeQueueMode('chat')}
                title="چت خصوصی همکاران و انتقال فایل"
                className="relative p-2 rounded-xl border border-zinc-800 bg-zinc-900 text-blue-400 hover:text-blue-300 hover:border-blue-500/40 transition shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5 md:w-4 md:h-4" />
                {teamChatUnread > 0 && (
                  <span className="absolute -top-1 -left-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                    {teamChatUnread > 99 ? '99+' : teamChatUnread}
                  </span>
                )}
              </button>
            )}

            {!isSoft && (
              <button
                type="button"
                onClick={() => onOpenSettings && onOpenSettings('profile')}
                title="تنظیمات و ابزارها"
                className="p-2 rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-zinc-100 hover:border-zinc-700 transition shrink-0"
              >
                <Settings className="w-3.5 h-3.5 md:w-4 md:h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Search Input + Mobile Quick Mode Switcher */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="جستجو نام، شماره، منطقه..."
              className={`w-full pr-9 pl-8 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none transition ${
                isSoft
                  ? 'rounded-2xl border border-zinc-800/60 bg-zinc-900/80 py-2 focus:border-blue-500/60'
                  : 'rounded-xl border border-zinc-800 bg-zinc-950 py-1.5 md:py-2 focus:border-blue-500'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {/* Mobile-only compact switcher between امروز من & صف تماس (other tabs are in bottom nav) */}
          <div
            className={`flex md:hidden items-center p-0.5 shrink-0 ${
              isSoft
                ? 'rounded-2xl bg-zinc-800/60'
                : 'rounded-xl bg-zinc-950 border border-zinc-800/80'
            }`}
          >
            <button
              type="button"
              onClick={() => onChangeQueueMode('my_day')}
              className={`px-2.5 py-1.5 text-[10px] font-medium transition ${
                isSoft
                  ? queueMode === 'my_day'
                    ? 'rounded-xl bg-zinc-900 text-zinc-100 shadow-sm'
                    : 'rounded-xl text-zinc-400'
                  : queueMode === 'my_day'
                  ? 'rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/35'
                  : 'rounded-lg text-zinc-400'
              }`}
            >
              امروز
            </button>
            <button
              type="button"
              onClick={() => onChangeQueueMode('uncontacted')}
              className={`px-2.5 py-1.5 text-[10px] font-medium transition ${
                isSoft
                  ? queueMode === 'uncontacted'
                    ? 'rounded-xl bg-zinc-900 text-zinc-100 shadow-sm'
                    : 'rounded-xl text-zinc-400'
                  : queueMode === 'uncontacted'
                  ? 'rounded-lg bg-blue-600/25 text-blue-300 border border-blue-500/35'
                  : 'rounded-lg text-zinc-400'
              }`}
            >
              صف تماس
            </button>
          </div>
        </div>

        {/* Desktop 5-Way Queue Mode Tabs (Hidden in Soft mode since SoftDesktopRail handles navigation) */}
        {!isSoft && (
          <div className="hidden md:grid grid-cols-6 gap-1.5 rounded-xl bg-zinc-950 p-1.5 border border-zinc-800/70">
          <button
            onClick={() => onChangeQueueMode('my_day')}
            className={`col-span-2 flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 text-[11px] font-medium whitespace-nowrap transition ${
              queueMode === 'my_day' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/70'
            }`}
          >
            <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
            <span>امروز من</span>
            {stats && stats.my_day_count > 0 && (
              <span
                className={`text-[10px] px-1.5 rounded-full font-bold ${
                  stats.overdue_count > 0 ? 'bg-rose-500 text-white' : 'bg-amber-500 text-zinc-950'
                }`}
              >
                {stats.my_day_count}
              </span>
            )}
          </button>
          <button
            onClick={() => onChangeQueueMode('uncontacted')}
            className={`col-span-2 flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 text-[11px] font-medium whitespace-nowrap transition ${
              queueMode === 'uncontacted' ? 'bg-blue-600/25 text-blue-300 border border-blue-500/30' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/70'
            }`}
          >
            <PhoneOutgoing className="w-3.5 h-3.5 shrink-0" />
            <span>صف تماس</span>
            {stats && stats.uncontacted_count > 0 && (
              <span className="text-[10px] px-1.5 rounded-full bg-zinc-800/90 text-zinc-300 font-semibold">
                {stats.uncontacted_count}
              </span>
            )}
          </button>
          <button
            onClick={() => onChangeQueueMode('all')}
            className={`col-span-2 flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 text-[11px] font-medium whitespace-nowrap transition ${
              queueMode === 'all' ? 'bg-blue-500/20 text-blue-200 border border-blue-500/35' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/70'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>همه مخاطبین</span>
            {stats && stats.total_businesses > 0 && (
              <span className="text-[10px] px-1.5 rounded-full bg-zinc-800 text-zinc-300 font-semibold">
                {stats.total_businesses}
              </span>
            )}
          </button>
          <button
            onClick={() => onChangeQueueMode('pool')}
            className={`col-span-3 flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium whitespace-nowrap transition ${
              queueMode === 'pool' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/70'
            }`}
          >
            <Database className="w-3.5 h-3.5 shrink-0" />
            <span>بایگانی واتساپ</span>
            {stats && stats.pool_count > 0 && (
              <span className="text-[10px] px-1.5 rounded-full bg-cyan-500/20 text-cyan-300 font-semibold">
                {stats.pool_count}
              </span>
            )}
          </button>

          <button
            onClick={() => onChangeQueueMode('phonebook')}
            title="مخاطبین گوشی (دفترچه تلفن)"
            className={`col-span-3 flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-medium whitespace-nowrap transition ${
              queueMode === 'phonebook' ? 'bg-violet-500/20 text-violet-300 border border-violet-500/30' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/70'
            }`}
          >
            <BookUser className="w-3.5 h-3.5 shrink-0" />
            <span>مخاطبین گوشی</span>
            {stats && stats.phonebook_count > 0 && (
              <span className="text-[10px] px-1.5 rounded-full bg-violet-500/20 text-violet-300 font-semibold">
                {stats.phonebook_count}
              </span>
            )}
          </button>
        </div>
        )}

        {/* Active Filter Summary Pills (when filter popover is closed) */}
        {!mobileFiltersOpen && activeMobileFilterCount > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {isAdmin && ownerFilter !== 'mine' && (
              <button
                type="button"
                onClick={() => onChangeOwnerFilter && onChangeOwnerFilter('mine')}
                className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 text-[10px] text-violet-200"
              >
                <span>
                  {ownerFilter === 'all'
                    ? 'همه کارشناسان'
                    : usersList.find((u) => String(u.id) === String(ownerFilter))?.full_name || 'کارشناس'}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
            {(selectedTagIds || []).map((tid) => {
              const t = tags.find((item) => item.id === tid);
              if (!t) return null;
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => onToggleTagFilter(tid)}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-200"
                >
                  <Tag className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                  <span>{t.name}</span>
                  <X className="w-3 h-3" />
                </button>
              );
            })}
          </div>
        )}

        {/* Unified Floating Popover for Stats + Owner Filter + Tag Checkboxes (Mobile & Desktop) */}
        {mobileFiltersOpen && (
          <>
            <div
              className="fixed inset-0 z-30 bg-black/25 md:bg-transparent"
              onClick={() => setMobileFiltersOpen(false)}
            />
            <div className="absolute top-full inset-x-2.5 md:inset-x-3 mt-1.5 z-40 rounded-2xl border border-zinc-700/80 bg-zinc-900 shadow-2xl p-3 space-y-3 max-h-[70dvh] overflow-y-auto">
              <div className="flex items-center justify-between pb-1.5 border-b border-zinc-800/80">
                <span className="text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-blue-400" />
                  آمار و فیلتر لیست
                </span>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(false)}
                  className="text-[11px] text-blue-400 hover:text-blue-300 font-medium"
                >
                  بستن
                </button>
              </div>

              {stats && (
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-xl bg-zinc-950/90 border border-zinc-800/70 py-1.5 px-2">
                    <div className="text-xs font-bold text-zinc-100">{stats.total_businesses}</div>
                    <div className="text-[10px] text-zinc-500">کل مشتریان</div>
                  </div>
                  <div className="rounded-xl bg-zinc-950/90 border border-zinc-800/70 py-1.5 px-2">
                    <div className="text-xs font-bold text-emerald-400">{stats.today_interactions_count}</div>
                    <div className="text-[10px] text-zinc-500">تماس امروز</div>
                  </div>
                  <div className="rounded-xl bg-zinc-950/90 border border-zinc-800/70 py-1.5 px-2">
                    <div className={`text-xs font-bold ${stats.due_followups_count > 0 ? 'text-amber-400' : 'text-zinc-400'}`}>
                      {stats.due_followups_count}
                    </div>
                    <div className="text-[10px] text-zinc-500">پیگیری سررسید</div>
                  </div>
                </div>
              )}

              {/* Admin-only Owner Filter */}
              {isAdmin && (
                <div className="flex items-center gap-2 rounded-xl bg-zinc-950/90 border border-zinc-800/80 px-2.5 py-2">
                  <Users className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span className="text-[11px] text-zinc-400 shrink-0">مالکیت:</span>
                  <select
                    value={ownerFilter}
                    onChange={(e) => onChangeOwnerFilter && onChangeOwnerFilter(e.target.value)}
                    className="flex-1 bg-transparent text-xs text-zinc-200 focus:outline-none cursor-pointer"
                  >
                    <option value="mine" className="bg-zinc-900 text-zinc-100">مشتریان من</option>
                    <option value="all" className="bg-zinc-900 text-zinc-100">همه کارشناسان</option>
                    {usersList.map((u) => (
                      <option key={u.id} value={String(u.id)} className="bg-zinc-900 text-zinc-100">
                        {u.full_name || u.username}{u.role === 'admin' ? ' (ادمین)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Tag Filters with Checkboxes */}
              {tags.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-zinc-400 px-0.5">تگ‌ها (تیک چندتایی):</div>
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {tags.map((tag) => {
                      const active = selectedTagIds.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => onToggleTagFilter(tag.id)}
                          className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs border transition ${
                            active
                              ? 'border-blue-500/50 bg-blue-500/15 text-blue-100 font-medium'
                              : 'border-transparent bg-zinc-950/60 text-zinc-300 hover:bg-zinc-800/80'
                          }`}
                        >
                          {active ? (
                            <CheckSquare className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                          )}
                          <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                          <span className="truncate">{tag.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80">
                {activeMobileFilterCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (isAdmin && ownerFilter !== 'mine' && onChangeOwnerFilter) {
                        onChangeOwnerFilter('mine');
                      }
                      (selectedTagIds || []).forEach((tid) => onToggleTagFilter(tid));
                    }}
                    className="text-[11px] text-rose-300 hover:text-rose-200 px-1"
                  >
                    پاک کردن فیلترها
                  </button>
                ) : (
                  <span className="text-[10px] text-zinc-500 px-1">
                    {currentUser ? `${currentUser.full_name || currentUser.username}` : ''}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(false)}
                  className="rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1 text-[11px] font-semibold text-white"
                >
                  تأیید و بستن
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Business List */}
      <div
        className={`flex-1 overflow-y-auto pb-24 md:pb-3 ${
          isSoft ? 'px-2.5 pt-2.5 space-y-2' : 'divide-y divide-zinc-800/50'
        }`}
      >
        {queueMode === 'pool' ? (
          <div className="p-6 text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300">
              <Database className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-200">نمای بایگانی (Archive) باز است</p>
              <p className="text-xs text-zinc-500 leading-relaxed">
                فیلتر پوشه‌ها، جستجو در آرشیو و مشاهده کل چت‌های واتساپ از پنل سمت چپ انجام می‌شود و تا زمان برداشتن، وارد صف پیگیری «امروز من» نمی‌شوند.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeQueueMode('my_day')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 px-3.5 py-2 text-xs font-medium text-amber-200 transition"
            >
              <CalendarCheck className="w-3.5 h-3.5" />
              بازگشت به امروز من
            </button>
          </div>
        ) : queueMode === 'phonebook' ? (
          <div className="p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-violet-500/10 border border-violet-500/30 flex items-center justify-center mx-auto text-violet-400">
              <BookUser className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-200">مخاطبین گوشی باز است</p>
              <p className="text-xs text-zinc-500 leading-relaxed">
                این بخش کاملاً جدا از صف پیگیری و بایگانی واتساپ است. پس از تگ‌گذاری یا دسته‌بندی می‌توانید مخاطبین مورد نظر را وارد «همه مخاطبین» یا «امروز من» کنید.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeQueueMode('my_day')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 px-3.5 py-2 text-xs font-medium text-amber-200 transition"
            >
              <CalendarCheck className="w-3.5 h-3.5" />
              بازگشت به امروز من
            </button>
          </div>
        ) : queueMode === 'all' ? (
          <div className="p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center mx-auto text-blue-400">
              <Users className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-200">نمای فیلترپذیر «همه مخاطبین» باز است</p>
              <p className="text-xs text-zinc-500 leading-relaxed">
                فیلتر ترکیبی بر اساس پوشه محصولی، سطح مشتری، نقش، منبع و تگ‌ها در پنل اصلی فعال است.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeQueueMode('my_day')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 px-3.5 py-2 text-xs font-medium text-amber-200 transition"
            >
              <CalendarCheck className="w-3.5 h-3.5" />
              بازگشت به امروز من
            </button>
          </div>
        ) : loading ? (
          <div className="p-6 text-center text-xs text-zinc-500">در حال بارگذاری...</div>
        ) : queueMode === 'my_day' ? (
          <div className={isSoft ? 'space-y-3' : ''}>
            {bulkFeedback && (
              <div className="mx-2 mt-2 rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-2 text-[11px] font-medium text-blue-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{bulkFeedback}</span>
              </div>
            )}
            {(businesses.length > 0 || upcomingBusinesses.length > 0 || (stats?.upcoming_count || 0) > 0) && (
              <div
                className={
                  isSoft
                    ? 'space-y-2'
                    : 'p-2.5 border-b border-zinc-800/70 bg-zinc-950/60 space-y-2'
                }
              >
                {!bulkSelectMode ? (
                  <div className={`grid gap-1.5 ${businesses.length > 0 && onOpenPowerDialer ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {businesses.length > 0 && onOpenPowerDialer && (
                      <button
                        type="button"
                        onClick={onOpenPowerDialer}
                        className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2.5 text-[11px] font-bold text-white active:scale-[0.99] transition ${
                          isSoft
                            ? 'rounded-2xl bg-emerald-600 hover:bg-emerald-500 shadow-sm'
                            : 'rounded-xl bg-gradient-to-l from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-md shadow-emerald-950/50'
                        }`}
                      >
                        <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                        تماس پیاپی ({businesses.length.toLocaleString('fa-IR')})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setBulkSelectMode(true);
                        setSelectedBulkIds([]);
                        setRescheduleOpen(false);
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2.5 text-[11px] font-bold active:scale-[0.99] transition ${
                        isSoft
                          ? 'rounded-2xl bg-blue-500/12 hover:bg-blue-500/20 text-blue-300'
                          : 'rounded-xl border border-blue-500/40 bg-blue-500/15 hover:bg-blue-500/25 text-blue-200'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                      انتخاب / تغییر روز
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-blue-500/35 bg-zinc-900/90 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={allVisibleMyDayIds.length === 0}
                        onClick={toggleSelectAllMyDay}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-200 hover:text-white disabled:opacity-40 transition"
                      >
                        {allMyDaySelected ? (
                          <CheckSquare className="w-4 h-4 text-blue-400" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-400" />
                        )}
                        <span>
                          {allMyDaySelected
                            ? 'لغو انتخاب همه'
                            : `انتخاب همه (${allVisibleMyDayIds.length.toLocaleString('fa-IR')})`}
                        </span>
                      </button>
                      <div className="flex items-center gap-2">
                        {selectedBulkIds.length > 0 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 font-semibold">
                            {selectedBulkIds.length.toLocaleString('fa-IR')} انتخاب‌شده
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setBulkSelectMode(false);
                            setSelectedBulkIds([]);
                            setRescheduleOpen(false);
                            setCustomFollowupIso('');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                        >
                          <X className="w-3.5 h-3.5" />
                          انصراف
                        </button>
                      </div>
                    </div>

                    <div className={`grid gap-1.5 ${onOpenBulkWhatsApp ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      <button
                        type="button"
                        disabled={selectedBulkIds.length === 0 || bulkRescheduleBusy}
                        onClick={() => setRescheduleOpen((v) => !v)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 px-2.5 text-[11px] font-bold transition disabled:opacity-40 ${
                          rescheduleOpen
                            ? 'bg-blue-600 text-white'
                            : 'bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/40 text-blue-200'
                        }`}
                      >
                        <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                        تغییر روز پیگیری
                      </button>
                      {onOpenBulkWhatsApp && (
                        <button
                          type="button"
                          disabled={selectedBulkIds.length === 0 || bulkRescheduleBusy}
                          onClick={handleLaunchBulkWhatsApp}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600/90 hover:bg-emerald-500 disabled:opacity-40 py-2 px-2.5 text-[11px] font-bold text-white transition"
                        >
                          <Send className="w-3.5 h-3.5 shrink-0" />
                          پیامک / واتساپ
                        </button>
                      )}
                    </div>

                    {rescheduleOpen && selectedBulkIds.length > 0 && (
                      <div className="pt-2 border-t border-zinc-800 space-y-2">
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={bulkRescheduleBusy}
                            onClick={() => handleBulkReschedule(getTodayFollowupIso(), 'امروز')}
                            className="rounded-lg border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 py-1.5 px-2 text-[11px] font-medium text-amber-200 transition disabled:opacity-40"
                          >
                            امروز
                          </button>
                          <button
                            type="button"
                            disabled={bulkRescheduleBusy}
                            onClick={() =>
                              handleBulkReschedule(
                                addBusinessDays(new Date(), 1).toISOString(),
                                'فردای کاری'
                              )
                            }
                            className="rounded-lg border border-sky-500/35 bg-sky-500/15 hover:bg-sky-500/25 py-1.5 px-2 text-[11px] font-medium text-sky-200 transition disabled:opacity-40"
                          >
                            فردای کاری
                          </button>
                          <button
                            type="button"
                            disabled={bulkRescheduleBusy}
                            onClick={() =>
                              handleBulkReschedule(
                                addBusinessDays(new Date(), 2).toISOString(),
                                '۲ روز کاری بعد'
                              )
                            }
                            className="rounded-lg border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                          >
                            ۲ روز کاری
                          </button>
                          <button
                            type="button"
                            disabled={bulkRescheduleBusy}
                            onClick={() =>
                              handleBulkReschedule(
                                addBusinessDays(new Date(), 3).toISOString(),
                                '۳ روز کاری بعد'
                              )
                            }
                            className="rounded-lg border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                          >
                            ۳ روز کاری
                          </button>
                          <button
                            type="button"
                            disabled={bulkRescheduleBusy}
                            onClick={() =>
                              handleBulkReschedule(
                                addBusinessDays(new Date(), 5).toISOString(),
                                'هفته آینده'
                              )
                            }
                            className="rounded-lg border border-zinc-700 bg-zinc-950 hover:border-zinc-500 py-1.5 px-2 text-[11px] font-medium text-zinc-200 transition disabled:opacity-40"
                          >
                            هفته آینده
                          </button>
                          <button
                            type="button"
                            disabled={bulkRescheduleBusy}
                            onClick={() => handleBulkReschedule(null, '')}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 py-1.5 px-1.5 text-[10px] font-medium text-rose-300 transition disabled:opacity-40"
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
                            disabled={!customFollowupIso || bulkRescheduleBusy}
                            onClick={() =>
                              handleBulkReschedule(
                                customFollowupIso,
                                formatPersianWeekdayDate(customFollowupIso) || 'تاریخ انتخابی'
                              )
                            }
                            className="shrink-0 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3 py-1.5 text-xs font-bold text-white transition"
                          >
                            ثبت
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {businesses.length === 0 && (
              <div className={`p-6 text-center space-y-1.5 ${isSoft ? 'rounded-2xl soft-surface' : 'border-b border-zinc-800/60'}`}>
                <p className="text-sm text-zinc-300">برای امروز پیگیری سررسیدشده نداری!</p>
                <p className="text-xs text-zinc-500">می‌تونی برنامه‌های آینده رو از پایین باز کنی.</p>
              </div>
            )}

            {/* Collapsible Overdue Section (default open) */}
            {overdueList.length > 0 && (
              <div className={isSoft ? 'space-y-1.5' : 'border-b border-zinc-800/70'}>
                <div
                  className={
                    isSoft
                      ? 'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-zinc-800/40 text-xs font-semibold text-rose-400 transition'
                      : 'sticky top-0 z-10 w-full flex items-center justify-between gap-2 px-3.5 py-2.5 bg-rose-950/95 hover:bg-rose-950 backdrop-blur border-y border-rose-500/30 text-xs font-semibold text-rose-200 transition'
                  }
                >
                  <button
                    type="button"
                    onClick={() => setShowOverdue((v) => !v)}
                    className="flex-1 flex items-center justify-between gap-2 text-right min-w-0"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {showOverdue ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>عقب‌افتاده</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {!isSoft && !bulkSelectMode && (
                        <span className="text-[10px] text-rose-300/80 font-normal">
                          {showOverdue ? 'بستن' : 'باز کردن'}
                        </span>
                      )}
                      <span className={`text-[11px] px-2 py-0.5 font-semibold ${isSoft ? 'rounded-full bg-rose-500/15 text-rose-400' : 'rounded bg-rose-500/25 text-rose-200'}`}>
                        {overdueList.length.toLocaleString('fa-IR')}
                      </span>
                    </span>
                  </button>
                  {bulkSelectMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectGroup(overdueIds);
                      }}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 text-[10px] font-medium text-rose-200 transition"
                    >
                      {allOverdueSelected ? (
                        <CheckSquare className="w-3 h-3 text-rose-300" />
                      ) : (
                        <Square className="w-3 h-3 text-rose-300/80" />
                      )}
                      <span>{allOverdueSelected ? 'لغو' : 'انتخاب همه'}</span>
                    </button>
                  )}
                </div>
                {showOverdue && (
                  <div className={isSoft ? 'space-y-2' : 'divide-y divide-zinc-800/50'}>
                    {overdueList.map(renderBusinessCard)}
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Today Section (default open) */}
            {todayList.length > 0 && (
              <div className={isSoft ? 'space-y-1.5' : 'border-b border-zinc-800/70'}>
                <div
                  className={
                    isSoft
                      ? 'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-zinc-800/40 text-xs font-semibold text-amber-400 transition'
                      : 'sticky top-0 z-10 w-full flex items-center justify-between gap-2 px-3.5 py-2.5 bg-amber-950/95 hover:bg-amber-950 backdrop-blur border-y border-amber-500/30 text-xs font-semibold text-amber-200 transition'
                  }
                >
                  <button
                    type="button"
                    onClick={() => setShowToday((v) => !v)}
                    className="flex-1 flex items-center justify-between gap-2 text-right min-w-0"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {showToday ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                      <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>امروز</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {!isSoft && !bulkSelectMode && (
                        <span className="text-[10px] text-amber-300/80 font-normal">
                          {showToday ? 'بستن' : 'باز کردن'}
                        </span>
                      )}
                      <span className={`text-[11px] px-2 py-0.5 font-semibold ${isSoft ? 'rounded-full bg-amber-500/15 text-amber-400' : 'rounded bg-amber-500/25 text-amber-200'}`}>
                        {todayList.length.toLocaleString('fa-IR')}
                      </span>
                    </span>
                  </button>
                  {bulkSelectMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectGroup(todayIds);
                      }}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[10px] font-medium text-amber-200 transition"
                    >
                      {allTodaySelected ? (
                        <CheckSquare className="w-3 h-3 text-amber-300" />
                      ) : (
                        <Square className="w-3 h-3 text-amber-300/80" />
                      )}
                      <span>{allTodaySelected ? 'لغو' : 'انتخاب همه'}</span>
                    </button>
                  )}
                </div>
                {showToday && (
                  <div className={isSoft ? 'space-y-2' : 'divide-y divide-zinc-800/50'}>
                    {todayList.map(renderBusinessCard)}
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Upcoming Section */}
            <div className={isSoft ? 'space-y-1.5 pt-1' : 'border-t border-zinc-800/80'}>
              <div
                className={
                  isSoft
                    ? 'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-zinc-800/40 text-xs font-semibold text-sky-400 transition'
                    : 'w-full flex items-center justify-between gap-2 px-3.5 py-2.5 bg-sky-950/40 hover:bg-sky-950/60 text-xs font-semibold text-sky-200 transition'
                }
              >
                <button
                  type="button"
                  onClick={onToggleUpcoming}
                  className="flex-1 flex items-center justify-between gap-2 text-right min-w-0"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {showUpcoming ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                    <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                    <span>آینده</span>
                  </span>
                  <span className={`text-[11px] px-2 py-0.5 font-semibold ${isSoft ? 'rounded-full bg-sky-500/15 text-sky-400' : 'rounded bg-sky-500/20 text-sky-200'}`}>
                    {stats?.upcoming_count ?? upcomingBusinesses.length}
                  </span>
                </button>
                {bulkSelectMode && showUpcoming && upcomingBusinesses.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelectGroup(upcomingIds);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 px-2 py-0.5 text-[10px] font-medium text-sky-200 transition"
                  >
                    {allUpcomingSelected ? (
                      <CheckSquare className="w-3 h-3 text-sky-300" />
                    ) : (
                      <Square className="w-3 h-3 text-sky-300/80" />
                    )}
                    <span>{allUpcomingSelected ? 'لغو' : 'انتخاب همه'}</span>
                  </button>
                )}
              </div>
              {showUpcoming && (
                <div className={isSoft ? 'space-y-2' : 'divide-y divide-zinc-800/50'}>
                  {loadingUpcoming ? (
                    <div className="p-4 text-center text-xs text-zinc-500">در حال بارگذاری پیگیری‌های آینده...</div>
                  ) : upcomingBusinesses.length === 0 ? (
                    <div className="p-4 text-center text-xs text-zinc-500">پیگیری برنامه‌ریزی‌شده‌ای برای روزهای آینده نیست.</div>
                  ) : (
                    upcomingBusinesses.map(renderBusinessCard)
                  )}
                </div>
              )}
            </div>
          </div>
        ) : businesses.length === 0 ? (
          <div className={`p-8 text-center space-y-2 ${isSoft ? 'rounded-2xl soft-surface' : ''}`}>
            <p className="text-sm text-zinc-400">مشتری‌ای در این لیست نیست</p>
            <p className="text-xs text-zinc-600">
              {queueMode === 'uncontacted'
                ? 'ایول! با همه مشتری‌های لیست تماس گرفتی.'
                : 'با دکمه «جدید» (Ctrl+N) یا ایمپورت اکسل مشتری اضافه کن.'}
            </p>
          </div>
        ) : (
          <div className={isSoft ? 'space-y-2' : 'divide-y divide-zinc-800/50'}>
            {businesses.map(renderBusinessCard)}
          </div>
        )}
      </div>
    </aside>
  );
}
