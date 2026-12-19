import React, { useState, useEffect, useCallback, useRef } from 'react';
import SidebarQueue from './components/SidebarQueue';
import BusinessProfile from './components/BusinessProfile';
import QuickAddModal from './components/QuickAddModal';
import TagModal from './components/TagModal';
import ExcelImportModal from './components/ExcelImportModal';
import SmartCaptureModal from './components/SmartCaptureModal';
import LoginScreen from './components/LoginScreen';
import SettingsModal from './components/SettingsModal';
import PostCallSheet from './components/PostCallSheet';
import PowerDialerModal from './components/PowerDialerModal';
import BulkWhatsAppModal from './components/BulkWhatsAppModal';
import MobileBottomNav from './components/MobileBottomNav';
import QuickSendModal from './components/QuickSendModal';
import PoolView from './components/PoolView';
import PhonebookView from './components/PhonebookView';
import AllContactsView from './components/AllContactsView';
import UpdateBanner from './components/UpdateBanner';
import OutboxSyncBanner from './components/OutboxSyncBanner';
import SoftDesktopRail from './components/SoftDesktopRail';
import SoftContactsSubNav from './components/SoftContactsSubNav';
import PinLockScreen from './components/PinLockScreen';
import TeamChatView from './components/TeamChatView';
import { MessageSquare, X } from 'lucide-react';
import { hasLocalPin, getPinTimeoutSec } from './utils/pinLock';
import { clearTeamChatCacheForUser } from './utils/teamChatCache';
import { initChatNotifications, showChatNotification, isChatNotifMuted } from './utils/chatNotifications';
import { startMobileCaptureBridge, clearMobileCaptureAuth } from './utils/mobileCapture';
import {
  setOutboxActiveUser,
  onInteractionOutboxSynced,
  flushInteractionOutbox,
} from './utils/interactionOutbox';
import {
  setOfflineCacheUser,
  requestPersistentStorage,
  clearOfflineCacheForUser,
} from './utils/offlineCache';
import {
  fetchBusinesses,
  fetchBusinessDetail,
  fetchTags,
  fetchStats,
  fetchTemplates,
  fetchCatalogFiles,
  fetchGoogleStatus,
  fetchUsers,
  fetchAppVersion,
  resolvePublicServerUrl,
  getExcelExportUrl,
  getFullBackupUrl,
  getAuthToken,
  clearAuthToken,
  fetchCurrentUser,
  fetchTeamChatBootstrap,
  isNativeApp,
  CLIENT_ID,
} from './api';
import { APP_VERSION, APP_VERSION_CODE, compareVersions, isVersionNewer } from './version';
import { getSavedTheme, applyTheme, getSavedUiMode, applyUiMode } from './utils/theme';
import { createRealtimeClient } from './utils/realtime';
import { buildBulkVCards, downloadVCardFile } from './utils/vcard';
import {
  registerNativeBackButton,
  minimizeNativeApp,
  openPhoneDialerNativeOrWeb,
  getNativeAppInfo,
} from './utils/native';

const VALID_QUEUE_MODES = new Set(['my_day', 'uncontacted', 'all', 'pool', 'phonebook', 'chat']);
const CACHED_USER_KEY = 'blackbook_cached_user_v1';
const NAV_PREFS_KEY = 'blackbook_nav_prefs_v1';

function playSoftChatChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(980, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    setTimeout(() => {
      try {
        ctx.close();
      } catch {
        // ignore
      }
    }, 400);
  } catch {
    // ignore audio autoplay restrictions
  }
}

function readRouteFromUrl() {
  if (typeof window === 'undefined') {
    return { queueMode: 'my_day', selectedId: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawTab = (params.get('tab') || '').trim();
    const queueMode = VALID_QUEUE_MODES.has(rawTab) ? rawTab : 'my_day';
    const rawBiz = params.get('biz');
    const parsedBiz = rawBiz ? Number(rawBiz) : NaN;
    const selectedId = Number.isInteger(parsedBiz) && parsedBiz > 0 ? parsedBiz : null;
    return { queueMode, selectedId };
  } catch {
    return { queueMode: 'my_day', selectedId: null };
  }
}

function buildRouteUrl(mode, bizId) {
  if (typeof window === 'undefined') return '/';
  try {
    const params = new URLSearchParams(window.location.search);
    if (mode && mode !== 'my_day' && VALID_QUEUE_MODES.has(mode)) {
      params.set('tab', mode);
    } else {
      params.delete('tab');
    }
    if (bizId && Number(bizId) > 0) {
      params.set('biz', String(bizId));
    } else {
      params.delete('biz');
    }
    const qs = params.toString();
    return `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`;
  } catch {
    return window.location.pathname || '/';
  }
}

function readNavPrefs() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(NAV_PREFS_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

function writeNavPrefs(prefs) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(NAV_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function readCachedUser() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(userObj) {
  if (typeof window === 'undefined') return;
  try {
    if (userObj) {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(userObj));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const initialRouteRef = useRef(null);
  if (initialRouteRef.current === null) {
    initialRouteRef.current = readRouteFromUrl();
  }
  const initialPrefsRef = useRef(null);
  if (initialPrefsRef.current === null) {
    initialPrefsRef.current = readNavPrefs();
  }

  const [authStatus, setAuthStatus] = useState('checking'); // 'checking' | 'authenticated' | 'unauthenticated'
  const [currentUser, setCurrentUser] = useState(null);
  const [businesses, setBusinesses] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [stats, setStats] = useState(null);
  const [ownerFilter, setOwnerFilter] = useState(() => initialPrefsRef.current.ownerFilter || 'mine'); // 'mine' | 'all' | String(userId)
  const [usersList, setUsersList] = useState([]);

  const [selectedId, setSelectedId] = useState(() => initialRouteRef.current.selectedId);
  const [selectedBusiness, setSelectedBusiness] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [tags, setTags] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [catalogFiles, setCatalogFiles] = useState([]);
  const [searchQuery, setSearchQuery] = useState(() => initialPrefsRef.current.searchQuery || '');
  const [selectedTagIds, setSelectedTagIds] = useState(() =>
    Array.isArray(initialPrefsRef.current.selectedTagIds) ? initialPrefsRef.current.selectedTagIds : []
  );
  const [queueMode, setQueueMode] = useState(() => initialRouteRef.current.queueMode); // 'my_day' | 'uncontacted' | 'all' | 'pool' | 'phonebook'
  const [mountedViews, setMountedViews] = useState(() => ({
    pool: initialRouteRef.current.queueMode === 'pool',
    phonebook: initialRouteRef.current.queueMode === 'phonebook',
    all: initialRouteRef.current.queueMode === 'all',
    chat: initialRouteRef.current.queueMode === 'chat',
  }));
  const [teamChatUnread, setTeamChatUnread] = useState(0);
  const [teamChatTargetRoom, setTeamChatTargetRoom] = useState(null);
  const [teamChatActiveRoom, setTeamChatActiveRoom] = useState(null);
  const [incomingChatToast, setIncomingChatToast] = useState(null);
  const realtimeClientRef = useRef(null);
  const currentUserIdRef = useRef(null);
  const queueModeRef = useRef(queueMode);
  const teamChatActiveRoomRef = useRef(null);
  const chatToastTimerRef = useRef(null);
  currentUserIdRef.current = currentUser?.id ?? null;
  queueModeRef.current = queueMode;
  teamChatActiveRoomRef.current = teamChatActiveRoom;
  const [poolRefreshTrigger, setPoolRefreshTrigger] = useState(0);
  const [phonebookRefreshTrigger, setPhonebookRefreshTrigger] = useState(0);
  const [allContactsRefreshTrigger, setAllContactsRefreshTrigger] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState('offline');
  const [updateInfo, setUpdateInfo] = useState(null);
  const [dismissedUpdateVer, setDismissedUpdateVer] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem('blackbook_dismissed_update_ver_v1') || '';
    } catch {
      return '';
    }
  });
  const lastVersionCheckAtRef = useRef(0);

  const dismissUpdateBanner = useCallback((ver) => {
    const cleanVer = String(ver || '');
    setDismissedUpdateVer(cleanVer);
    try {
      if (cleanVer) {
        localStorage.setItem('blackbook_dismissed_update_ver_v1', cleanVer);
      } else {
        localStorage.removeItem('blackbook_dismissed_update_ver_v1');
      }
    } catch {
      // ignore storage errors
    }
  }, []);
  const [theme, setTheme] = useState(() => getSavedTheme());
  const [uiMode, setUiMode] = useState(() => getSavedUiMode());
  const [pinOverlayMode, setPinOverlayMode] = useState(null); // null | 'setup' | 'unlock' | 'change'
  const pinUnlockedForUserRef = useRef(null);
  const hiddenAtRef = useRef(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyUiMode(uiMode);
  }, [uiMode]);

  // Enforce Telegram-style local PIN in Soft Minimal UI (setup on first use, unlock on saved session)
  useEffect(() => {
    if (authStatus !== 'authenticated' || !currentUser?.id) {
      setPinOverlayMode(null);
      return;
    }
    if (uiMode !== 'soft') {
      setPinOverlayMode((prev) => (prev === 'change' ? 'change' : null));
      return;
    }
    if (!hasLocalPin(currentUser.id)) {
      setPinOverlayMode('setup');
      return;
    }
    if (pinUnlockedForUserRef.current !== currentUser.id) {
      setPinOverlayMode('unlock');
    }
  }, [authStatus, currentUser?.id, uiMode]);

  // Auto-lock when returning after configured inactivity/background timeout
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        const hiddenAt = hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (
          hiddenAt &&
          uiMode === 'soft' &&
          authStatus === 'authenticated' &&
          currentUser?.id &&
          hasLocalPin(currentUser.id)
        ) {
          const timeoutSec = getPinTimeoutSec(currentUser.id);
          const elapsedSec = (Date.now() - hiddenAt) / 1000;
          if (elapsedSec >= timeoutSec) {
            pinUnlockedForUserRef.current = null;
            setPinOverlayMode('unlock');
          }
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [uiMode, authStatus, currentUser?.id]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const handleChangeUiMode = useCallback((nextMode) => {
    setUiMode(nextMode === 'classic' ? 'classic' : 'soft');
  }, []);

  const handleLockApp = useCallback(() => {
    if (!currentUser?.id) return;
    if (hasLocalPin(currentUser.id)) {
      pinUnlockedForUserRef.current = null;
      setPinOverlayMode('unlock');
    } else {
      setPinOverlayMode('setup');
    }
  }, [currentUser?.id]);

  const handleOpenPinChange = useCallback(() => {
    if (!currentUser?.id) return;
    setPinOverlayMode(hasLocalPin(currentUser.id) ? 'change' : 'setup');
  }, [currentUser?.id]);
  const previousQueueModeRef = useRef(
    initialRouteRef.current.queueMode !== 'pool' && initialRouteRef.current.queueMode !== 'phonebook'
      ? initialRouteRef.current.queueMode
      : 'my_day'
  );
  const selectedIdRef = useRef(null);
  const selectedBusinessRef = useRef(null);
  const mountedViewsRef = useRef(mountedViews);
  selectedIdRef.current = selectedId;
  selectedBusinessRef.current = selectedBusiness;
  mountedViewsRef.current = mountedViews;
  const [showUpcoming, setShowUpcoming] = useState(() => Boolean(initialPrefsRef.current.showUpcoming));
  const [upcomingBusinesses, setUpcomingBusinesses] = useState([]);
  const [loadingUpcoming, setLoadingUpcoming] = useState(false);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [smartCaptureOpen, setSmartCaptureOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState('profile');
  const [googleStatus, setGoogleStatus] = useState(null);
  const [oauthBanner, setOauthBanner] = useState(null);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [postCallInfo, setPostCallInfo] = useState(null);
  const [powerDialerOpen, setPowerDialerOpen] = useState(false);
  const [bulkWhatsAppQueue, setBulkWhatsAppQueue] = useState(null);
  const [globalQuickSend, setGlobalQuickSend] = useState(null);
  const [lastLoggedEvent, setLastLoggedEvent] = useState({ businessId: null, source: '', seq: 0 });

  const searchInputRef = useRef(null);
  const pendingCallRef = useRef(null);
  const backStateRef = useRef({});

  backStateRef.current = {
    pinOverlayMode,
    postCallInfo,
    globalQuickSend,
    quickAddOpen,
    tagModalOpen,
    importModalOpen,
    smartCaptureOpen,
    settingsModalOpen,
    powerDialerOpen,
    bulkWhatsAppQueue,
    queueMode,
    selectedId,
  };

  const navigateTo = useCallback((nextMode, nextSelectedId = null, pushHistory = true) => {
    const resolvedMode = nextMode || backStateRef.current.queueMode || 'my_day';
    const normalizedId = nextSelectedId ? Number(nextSelectedId) : null;
    setQueueMode((prevMode) => {
      if (resolvedMode && resolvedMode !== prevMode && prevMode !== 'pool' && prevMode !== 'phonebook') {
        previousQueueModeRef.current = prevMode;
      }
      return resolvedMode;
    });
    setSelectedId(normalizedId);
    if (!normalizedId) {
      setSelectedBusiness(null);
    }
    if (typeof window !== 'undefined' && window.history) {
      const targetUrl = buildRouteUrl(resolvedMode, normalizedId);
      const stateObj = { queueMode: resolvedMode, selectedId: normalizedId };
      if (pushHistory && window.history.pushState) {
        window.history.pushState(stateObj, '', targetUrl);
      } else if (window.history.replaceState) {
        window.history.replaceState(stateObj, '', targetUrl);
      }
    }
  }, []);

  const handleGoBack = useCallback(() => {
    const curMode = backStateRef.current.queueMode;
    if (backStateRef.current.selectedId) {
      navigateTo(curMode, null);
      return;
    }
    if (curMode === 'pool' || curMode === 'phonebook' || curMode === 'chat') {
      const target =
        previousQueueModeRef.current &&
        previousQueueModeRef.current !== 'pool' &&
        previousQueueModeRef.current !== 'phonebook' &&
        previousQueueModeRef.current !== 'chat'
          ? previousQueueModeRef.current
          : 'my_day';
      navigateTo(target, null);
      return;
    }
    if (curMode !== 'my_day') {
      navigateTo('my_day', null);
    }
  }, [navigateTo]);

  useEffect(() => {
    writeNavPrefs({
      ownerFilter,
      showUpcoming,
      searchQuery,
      selectedTagIds,
    });
  }, [ownerFilter, showUpcoming, searchQuery, selectedTagIds]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (window.history?.replaceState) {
      const initRoute = initialRouteRef.current || readRouteFromUrl();
      const targetUrl = buildRouteUrl(initRoute.queueMode, initRoute.selectedId);
      window.history.replaceState(
        { queueMode: initRoute.queueMode, selectedId: initRoute.selectedId },
        '',
        targetUrl
      );
    }
    const onPopState = (event) => {
      const st = event.state;
      if (st && typeof st === 'object' && st.queueMode) {
        setQueueMode(VALID_QUEUE_MODES.has(st.queueMode) ? st.queueMode : 'my_day');
        setSelectedId(st.selectedId ?? null);
        if (!st.selectedId) setSelectedBusiness(null);
      } else {
        const parsed = readRouteFromUrl();
        setQueueMode(parsed.queueMode);
        setSelectedId(parsed.selectedId);
        if (!parsed.selectedId) setSelectedBusiness(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    return registerNativeBackButton(() => {
      const s = backStateRef.current;
      if (s.pinOverlayMode) {
        if (s.pinOverlayMode === 'change') {
          setPinOverlayMode(null);
        } else {
          minimizeNativeApp();
        }
        return;
      }
      if (s.postCallInfo) {
        setPostCallInfo(null);
      } else if (s.globalQuickSend) {
        setGlobalQuickSend(null);
      } else if (s.bulkWhatsAppQueue) {
        setBulkWhatsAppQueue(null);
      } else if (s.quickAddOpen) {
        setQuickAddOpen(false);
      } else if (s.tagModalOpen) {
        setTagModalOpen(false);
      } else if (s.importModalOpen) {
        setImportModalOpen(false);
      } else if (s.smartCaptureOpen) {
        setSmartCaptureOpen(false);
      } else if (s.settingsModalOpen) {
        setSettingsModalOpen(false);
      } else if (s.powerDialerOpen) {
        setPowerDialerOpen(false);
      } else {
        if (typeof window !== 'undefined') {
          const ev = new CustomEvent('blackbook:before-back', { cancelable: true });
          window.dispatchEvent(ev);
          if (ev.defaultPrevented) return;
        }
        if (s.selectedId) {
          navigateTo(s.queueMode, null);
        } else if (s.queueMode !== 'my_day') {
          handleGoBack();
        } else {
          minimizeNativeApp();
        }
      }
    });
  }, [navigateTo, handleGoBack]);

  const resetSessionData = useCallback(() => {
    setSelectedId(null);
    setSelectedBusiness(null);
    setBusinesses([]);
    setUpcomingBusinesses([]);
    setStats(null);
    setTags([]);
    setTemplates([]);
    setCatalogFiles([]);
    setGoogleStatus(null);
    setUsersList([]);
    setSearchQuery('');
    setSelectedTagIds([]);
    setQueueMode('my_day');
    setMountedViews({ pool: false, phonebook: false, all: false, chat: false });
    setTeamChatUnread(0);
    setTeamChatTargetRoom(null);
    setTeamChatActiveRoom(null);
    setIncomingChatToast(null);
    setShowUpcoming(false);
    setOwnerFilter('mine');
    setQuickAddOpen(false);
    setTagModalOpen(false);
    setImportModalOpen(false);
    setSmartCaptureOpen(false);
    setSettingsModalOpen(false);
    setPostCallInfo(null);
    setPowerDialerOpen(false);
    setGlobalQuickSend(null);
    pendingCallRef.current = null;
    try {
      sessionStorage.removeItem('blackbook_pending_call');
      sessionStorage.removeItem(NAV_PREFS_KEY);
      sessionStorage.removeItem('blackbook_pool_filters_v1');
      sessionStorage.removeItem('blackbook_phonebook_filters_v1');
      sessionStorage.removeItem('blackbook_all_contacts_filters_v1');
    } catch {
      // ignore storage errors
    }
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState({ queueMode: 'my_day', selectedId: null }, '', buildRouteUrl('my_day', null));
    }
  }, []);

  const getOwnerScopeParams = useCallback(() => {
    if (currentUser?.role !== 'admin' || ownerFilter === 'mine') {
      return { ownerId: null, scope: '' };
    }
    if (ownerFilter === 'all') {
      return { ownerId: null, scope: 'all' };
    }
    const parsed = Number(ownerFilter);
    return { ownerId: Number.isFinite(parsed) && parsed > 0 ? parsed : null, scope: '' };
  }, [currentUser?.role, ownerFilter]);

  const loadStats = useCallback(async () => {
    try {
      const { ownerId, scope } = getOwnerScopeParams();
      const data = await fetchStats({ ownerId, scope });
      setStats(data);
    } catch (err) {
      console.error('Failed to load stats', err);
    }
  }, [getOwnerScopeParams]);

  const loadTags = useCallback(async () => {
    try {
      const data = await fetchTags();
      setTags(data);
    } catch (err) {
      console.error('Failed to load tags', err);
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    try {
      const data = await fetchTemplates();
      setTemplates(data);
    } catch (err) {
      console.error('Failed to load templates', err);
    }
  }, []);

  const loadCatalogFiles = useCallback(async () => {
    try {
      const data = await fetchCatalogFiles();
      setCatalogFiles(data);
    } catch (err) {
      console.error('Failed to load catalog files', err);
    }
  }, []);

  const loadGoogleStatus = useCallback(async () => {
    try {
      const data = await fetchGoogleStatus();
      setGoogleStatus(data);
    } catch (err) {
      console.error('Failed to load google status', err);
    }
  }, []);

  const loadBusinesses = useCallback(async ({ silent = false } = {}) => {
    if (queueMode === 'pool' || queueMode === 'phonebook' || queueMode === 'all' || queueMode === 'chat') {
      setLoadingList(false);
      return;
    }
    if (!silent) setLoadingList(true);
    try {
      const { ownerId, scope } = getOwnerScopeParams();
      const data = await fetchBusinesses({
        q: searchQuery,
        tagIds: selectedTagIds,
        uncontacted: queueMode === 'uncontacted',
        followupBucket: queueMode === 'my_day' ? 'my_day' : '',
        ownerId,
        scope,
      });
      setBusinesses(data);
    } catch (err) {
      console.error('Failed to load businesses', err);
    } finally {
      if (!silent) setLoadingList(false);
    }
  }, [searchQuery, selectedTagIds, queueMode, getOwnerScopeParams]);

  const loadUpcoming = useCallback(async ({ silent = false } = {}) => {
    if (queueMode !== 'my_day' || !showUpcoming) {
      setUpcomingBusinesses([]);
      return;
    }
    if (!silent) setLoadingUpcoming(true);
    try {
      const { ownerId, scope } = getOwnerScopeParams();
      const data = await fetchBusinesses({
        q: searchQuery,
        tagIds: selectedTagIds,
        followupBucket: 'upcoming',
        ownerId,
        scope,
      });
      setUpcomingBusinesses(data);
    } catch (err) {
      console.error('Failed to load upcoming followups', err);
    } finally {
      if (!silent) setLoadingUpcoming(false);
    }
  }, [queueMode, showUpcoming, searchQuery, selectedTagIds, getOwnerScopeParams]);

  const loadDetail = useCallback(async (id, { silent = false } = {}) => {
    if (!id) {
      setSelectedBusiness(null);
      return;
    }
    const isSameBusiness = selectedBusinessRef.current?.id === id;
    if (!silent && !isSameBusiness) {
      setLoadingDetail(true);
    }
    try {
      const data = await fetchBusinessDetail(id);
      if (selectedIdRef.current === id) {
        setSelectedBusiness(data);
      }
    } catch (err) {
      console.error('Failed to load business detail', err);
      if (!silent && selectedIdRef.current === id) {
        setSelectedBusiness(null);
      }
    } finally {
      if (!silent && !isSameBusiness) {
        setLoadingDetail(false);
      }
    }
  }, []);

  const checkAppVersion = useCallback(async (forceResetDismiss = false) => {
    const now = Date.now();
    if (!forceResetDismiss && now - lastVersionCheckAtRef.current < 45000) {
      return;
    }
    lastVersionCheckAtRef.current = now;
    try {
      const data = await fetchAppVersion();
      if (!data) return;
      if (isNativeApp()) {
        const nativeInfo = await getNativeAppInfo();
        const nativeVer = nativeInfo?.versionName || '';
        const localVer =
          nativeVer && compareVersions(nativeVer, APP_VERSION) > 0
            ? nativeVer
            : APP_VERSION;
        const localCode = Math.max(Number(nativeInfo?.versionCode || 0), APP_VERSION_CODE);
        const android = data.android || {};
        const remoteVer = android.latest_version || data.server_version || APP_VERSION;
        const remoteCode = Number(android.version_code || data.server_version_code || APP_VERSION_CODE);
        const minVer = android.min_supported_version || null;
        const mandatory = Boolean(minVer && compareVersions(localVer, minVer) < 0);
        const hasUpdate = isVersionNewer(remoteVer, localVer) || remoteCode > localCode;
        if (hasUpdate || mandatory) {
          if (forceResetDismiss) dismissUpdateBanner('');
          setUpdateInfo({
            kind: 'android_apk',
            currentVersion: localVer,
            latestVersion: remoteVer,
            releaseNotes: android.release_notes || '',
            downloadUrl: resolvePublicServerUrl(android.download_url),
            apkFilename: android.apk_filename || `BlackBook-CRM-v${remoteVer}.apk`,
            apkFileSize: android.apk_file_size || null,
            mandatory,
          });
        } else {
          setUpdateInfo(null);
        }
      } else {
        const remoteServerVer = data.server_version || APP_VERSION;
        if (isVersionNewer(remoteServerVer, APP_VERSION)) {
          if (forceResetDismiss) dismissUpdateBanner('');
          setUpdateInfo({
            kind: 'web_reload',
            latestVersion: remoteServerVer,
            releaseNotes: data.android?.release_notes || '',
            downloadUrl: null,
            apkFileSize: null,
            mandatory: false,
          });
        } else {
          setUpdateInfo(null);
        }
      }
    } catch {
      // ignore version check network failures
    }
  }, [dismissUpdateBanner]);

  useEffect(() => {
    const isCompactViewport = typeof window !== 'undefined' && window.innerWidth < 768;
    if (isCompactViewport) {
      // On mobile / low-RAM Android phones, keep only the active heavy view mounted to prevent WebView OOM/freezes
      setMountedViews({
        pool: queueMode === 'pool',
        phonebook: queueMode === 'phonebook',
        all: queueMode === 'all',
        chat: queueMode === 'chat',
      });
      return;
    }
    if (queueMode === 'pool' || queueMode === 'phonebook' || queueMode === 'all' || queueMode === 'chat') {
      setMountedViews((prev) => (prev[queueMode] ? prev : { ...prev, [queueMode]: true }));
    }
  }, [queueMode]);

  useEffect(() => {
    checkAppVersion();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') checkAppVersion();
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [checkAppVersion]);

  // بررسی وضعیت ورود در شروع برنامه و هنگام 401
  useEffect(() => {
    const verify = async () => {
      if (!getAuthToken()) {
        writeCachedUser(null);
        setOfflineCacheUser(null);
        setAuthStatus('unauthenticated');
        return;
      }
      const cached = readCachedUser();
      if (typeof navigator !== 'undefined' && navigator.onLine === false && cached) {
        setOfflineCacheUser(cached.id ?? null);
        setCurrentUser(cached);
        setAuthStatus('authenticated');
        return;
      }
      try {
        const me = await fetchCurrentUser();
        writeCachedUser(me);
        setOfflineCacheUser(me?.id ?? null);
        requestPersistentStorage();
        setCurrentUser(me);
        setAuthStatus('authenticated');
      } catch (err) {
        const status = err?.response?.status;
        if (status !== 401 && status !== 403 && cached) {
          setOfflineCacheUser(cached.id ?? null);
          setCurrentUser(cached);
          setAuthStatus('authenticated');
          return;
        }
        clearAuthToken();
    clearMobileCaptureAuth();
        writeCachedUser(null);
        setOfflineCacheUser(null);
        setCurrentUser(null);
        setAuthStatus('unauthenticated');
      }
    };
    verify();

    const handleUnauth = () => {
      writeCachedUser(null);
      resetSessionData();
      setCurrentUser(null);
      setAuthStatus('unauthenticated');
    };
    window.addEventListener('blackbook:unauthorized', handleUnauth);
    return () => window.removeEventListener('blackbook:unauthorized', handleUnauth);
  }, [resetSessionData]);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    loadTags();
    loadTemplates();
    loadCatalogFiles();
    loadGoogleStatus();
    fetchTeamChatBootstrap()
      .then((res) => {
        if (typeof res?.total_unread === 'number') setTeamChatUnread(res.total_unread);
      })
      .catch(() => {});
    if (currentUser?.role === 'admin') {
      fetchUsers().then(setUsersList).catch(() => setUsersList([]));
    } else {
      setUsersList([]);
    }

    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const oauthRes = params.get('google_oauth');
      if (oauthRes) {
        if (oauthRes === 'success') {
          setOauthBanner({
            type: 'success',
            text: 'حساب گوگل دفتر با موفقیت متصل شد و همگام‌سازی اولیه در حال انجام است.',
          });
        } else {
          const msg = params.get('msg') || 'خطا در اتصال به گوگل.';
          setOauthBanner({ type: 'error', text: `خطا در اتصال گوگل: ${msg}` });
        }
        setSettingsInitialTab('google');
        setSettingsModalOpen(true);
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }
  }, [authStatus, currentUser?.role, loadTags, loadTemplates, loadCatalogFiles, loadGoogleStatus]);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    loadStats();
  }, [authStatus, loadStats]);

  // دریافت رویداد نصب اپلیکیشن (PWA Install Prompt)
  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    const timer = setTimeout(() => {
      loadBusinesses();
      loadUpcoming();
    }, 200);
    return () => clearTimeout(timer);
  }, [authStatus, loadBusinesses, loadUpcoming]);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    loadDetail(selectedId);
  }, [authStatus, selectedId, loadDetail]);

  const handleStartCall = useCallback(({ businessId, businessName, contactName, phone }) => {
    if (!businessId) return;
    const payload = {
      businessId,
      businessName: businessName || 'مشتری',
      contactName: contactName || '',
      phone: phone || '',
      startedAt: Date.now(),
    };
    pendingCallRef.current = payload;
    try {
      sessionStorage.setItem('blackbook_pending_call', JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (authStatus !== 'authenticated') return;

    const checkPendingCallReturn = () => {
      if (document.visibilityState === 'hidden') return;
      let pending = pendingCallRef.current;
      if (!pending) {
        try {
          const raw = sessionStorage.getItem('blackbook_pending_call');
          if (raw) pending = JSON.parse(raw);
        } catch {
          pending = null;
        }
      }
      if (!pending || !pending.startedAt) return;
      const elapsed = Date.now() - Number(pending.startedAt);
      if (elapsed >= 3000) {
        pendingCallRef.current = null;
        try {
          sessionStorage.removeItem('blackbook_pending_call');
        } catch {
          // ignore
        }
        setPostCallInfo(pending);
      }
    };

    document.addEventListener('visibilitychange', checkPendingCallReturn);
    window.addEventListener('focus', checkPendingCallReturn);
    return () => {
      document.removeEventListener('visibilitychange', checkPendingCallReturn);
      window.removeEventListener('focus', checkPendingCallReturn);
    };
  }, [authStatus]);

  const currentIndex = businesses.findIndex((b) => b.id === selectedId);

  const goPrev = useCallback(() => {
    if (currentIndex > 0) {
      navigateTo(queueMode, businesses[currentIndex - 1].id, false);
    }
  }, [businesses, currentIndex, navigateTo, queueMode]);

  const goNext = useCallback(() => {
    if (currentIndex >= 0 && currentIndex < businesses.length - 1) {
      navigateTo(queueMode, businesses[currentIndex + 1].id, false);
    }
  }, [businesses, currentIndex, navigateTo, queueMode]);

  // کیبورد شورتکات‌ها: Ctrl+K سرچ، Ctrl+N جدید، Alt+↑/↓ حرکت در صف تماس
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setQuickAddOpen(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setSmartCaptureOpen(true);
      }
      if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        goNext();
      }
      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev]);

  const toggleTagFilter = (tagId) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const handleBusinessUpdated = useCallback(() => {
    loadBusinesses({ silent: true });
    loadUpcoming({ silent: true });
    loadStats();
    if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
    if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
    if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
    if (selectedId) loadDetail(selectedId, { silent: true });
  }, [loadBusinesses, loadUpcoming, loadStats, loadDetail, selectedId]);

  const notifyBusinessLogged = useCallback(
    (businessId, source = 'other') => {
      loadBusinesses({ silent: true });
      loadUpcoming({ silent: true });
      loadStats();
      if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
      if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
      if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
      if (selectedId && selectedId === businessId) {
        loadDetail(selectedId, { silent: true });
      }
      setLastLoggedEvent((prev) => ({ businessId, source, seq: prev.seq + 1 }));
    },
    [loadBusinesses, loadUpcoming, loadStats, loadDetail, selectedId]
  );

  const handleBusinessDeleted = useCallback(
    (deletedId) => {
      if (queueMode === 'pool' || queueMode === 'phonebook' || queueMode === 'all') {
        navigateTo(queueMode, null, false);
        loadStats();
        if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
        if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
        if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
        return;
      }
      const idx = businesses.findIndex((b) => b.id === deletedId);
      const nextCandidate = businesses[idx + 1] || businesses[idx - 1] || null;
      navigateTo(queueMode, nextCandidate ? nextCandidate.id : null, false);
      loadBusinesses({ silent: true });
      loadUpcoming({ silent: true });
      loadStats();
      if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
      if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
    },
    [queueMode, businesses, navigateTo, loadBusinesses, loadUpcoming, loadStats]
  );

  const handleManualRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    const minSpin = new Promise((resolve) => setTimeout(resolve, 420));
    try {
      flushInteractionOutbox({ forceRetryAll: true });
      const tasks = [
        loadStats(),
        loadTags(),
        loadTemplates(),
        loadCatalogFiles(),
        loadBusinesses({ silent: true }),
        loadUpcoming({ silent: true }),
        checkAppVersion(),
      ];
      if (selectedIdRef.current) {
        tasks.push(loadDetail(selectedIdRef.current, { silent: true }));
      }
      if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
      if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
      if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
      await Promise.allSettled([...tasks, minSpin]);
    } finally {
      setIsRefreshing(false);
    }
  }, [
    isRefreshing,
    loadStats,
    loadTags,
    loadTemplates,
    loadCatalogFiles,
    loadBusinesses,
    loadUpcoming,
    loadDetail,
    checkAppVersion,
  ]);

  // Realtime WebSocket live sync (Telegram-like instant updates across devices)
  const realtimeActionsRef = useRef({});
  realtimeActionsRef.current = {
    loadStats,
    loadBusinesses,
    loadUpcoming,
    loadDetail,
    loadTags,
    loadTemplates,
    loadCatalogFiles,
    checkAppVersion,
  };

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      setRealtimeStatus('offline');
      return undefined;
    }

    let debounceTimer = null;
    const pendingEntities = new Set();
    let pendingBizIds = new Set();
    let anyGenericBizChange = false;

    const flushRealtime = () => {
      debounceTimer = null;
      const acts = realtimeActionsRef.current;
      const entities = new Set(pendingEntities);
      const bizIds = new Set(pendingBizIds);
      const genericChange = anyGenericBizChange;
      pendingEntities.clear();
      pendingBizIds.clear();
      anyGenericBizChange = false;

      if (entities.has('tags')) acts.loadTags();
      if (entities.has('templates')) acts.loadTemplates();
      if (entities.has('catalogs')) acts.loadCatalogFiles();

      const crmTouched =
        entities.has('business') ||
        entities.has('pool') ||
        entities.has('phonebook') ||
        entities.has('folders') ||
        entities.has('tags') ||
        entities.has('crm');

      if (crmTouched) {
        acts.loadStats();
        acts.loadBusinesses({ silent: true });
        acts.loadUpcoming({ silent: true });
        if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
        if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
        if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);

        const curSelectedId = selectedIdRef.current;
        if (curSelectedId && (genericChange || bizIds.has(curSelectedId))) {
          acts.loadDetail(curSelectedId, { silent: true });
        }
      }
    };

    const client = createRealtimeClient({
      onStatusChange: (nextStatus) => {
        setRealtimeStatus(nextStatus);
        if (nextStatus === 'online' || nextStatus === 'connected') {
          flushInteractionOutbox({ forceRetryAll: true });
        }
      },
      onEvent: (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'connected') {
          realtimeActionsRef.current.checkAppVersion();
          window.dispatchEvent(new CustomEvent('blackbook:team-chat-event', { detail: msg }));
          return;
        }
        if (typeof msg.type === 'string' && msg.type.startsWith('team_chat_')) {
          window.dispatchEvent(new CustomEvent('blackbook:team-chat-event', { detail: msg }));
          if (msg.type === 'team_chat_message' && msg.message) {
            const incoming = msg.message;
            const isFromMe = Number(incoming.sender_id) === Number(currentUserIdRef.current);
            const isTabHidden =
              typeof document !== 'undefined' && document.visibilityState !== 'visible';
            const isViewingSameRoom =
              queueModeRef.current === 'chat' && teamChatActiveRoomRef.current === incoming.room_key;
            if (!isFromMe && (!isViewingSameRoom || isTabHidden)) {
              if (!isViewingSameRoom && !mountedViewsRef.current.chat) {
                setTeamChatUnread((n) => n + 1);
              }
              if (!isChatNotifMuted()) {
                playSoftChatChime();
              }
              const previewText = incoming.body
                ? incoming.body.slice(0, 90)
                : incoming.attachment_name
                ? `📎 ${incoming.attachment_name}`
                : 'پیام جدید';
              showChatNotification({
                id: incoming.id,
                roomKey: incoming.room_key,
                senderName: incoming.sender_name || 'همکار',
                body: previewText,
              });
              if (!isViewingSameRoom) {
                setIncomingChatToast({
                  id: incoming.id,
                  roomKey: incoming.room_key,
                  senderName: incoming.sender_name || 'همکار',
                  preview: previewText,
                });
                if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
                chatToastTimerRef.current = setTimeout(() => {
                  setIncomingChatToast(null);
                }, 5500);
              }
            }
          }
          return;
        }
        if (msg.type === 'app_release') {
          realtimeActionsRef.current.checkAppVersion(true);
          return;
        }
        if (msg.type === 'crm_changed') {
          if (msg.origin_client_id && msg.origin_client_id === CLIENT_ID) {
            return;
          }
          pendingEntities.add(msg.entity || 'crm');
          if (msg.business_id) {
            pendingBizIds.add(Number(msg.business_id));
          } else {
            anyGenericBizChange = true;
          }
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(flushRealtime, 320);
        }
      },
    });
    realtimeClientRef.current = client;
    startMobileCaptureBridge();
    initChatNotifications((roomKey) => {
      if (roomKey) {
        setTeamChatTargetRoom(roomKey);
        navigateTo('chat', null);
      }
    });

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
      if (realtimeClientRef.current === client) realtimeClientRef.current = null;
      client.destroy();
    };
  }, [authStatus]);

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      setOutboxActiveUser(null);
      return undefined;
    }
    setOfflineCacheUser(currentUser?.id ?? null);
    requestPersistentStorage();
    setOutboxActiveUser(currentUser?.id ?? null);
    flushInteractionOutbox({ forceRetryAll: true });

    let refreshTimer = null;
    let lastSyncedItem = null;
    const unsubscribe = onInteractionOutboxSynced((item) => {
      lastSyncedItem = item;
      if (
        item?.type === 'create_business' &&
        item.tempId != null &&
        item.resolvedBusinessId != null &&
        Number(selectedIdRef.current) === Number(item.tempId)
      ) {
        navigateTo(backStateRef.current.queueMode, item.resolvedBusinessId, false);
      }
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (lastSyncedItem) {
          notifyBusinessLogged(
            lastSyncedItem.resolvedBusinessId || lastSyncedItem.businessId,
            lastSyncedItem.source || 'outbox'
          );
        }
      }, 350);
    });

    const handleOnlineReconnect = () => {
      flushInteractionOutbox({ forceRetryAll: true });
      realtimeActionsRef.current.loadStats?.();
      realtimeActionsRef.current.loadBusinesses?.({ silent: true });
      realtimeActionsRef.current.loadUpcoming?.({ silent: true });
      const curId = selectedIdRef.current;
      if (curId && Number(curId) > 0) {
        realtimeActionsRef.current.loadDetail?.(curId, { silent: true });
      }
      if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
      if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
      if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
    };
    window.addEventListener('online', handleOnlineReconnect);

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener('online', handleOnlineReconnect);
      unsubscribe();
    };
  }, [authStatus, currentUser?.id, notifyBusinessLogged, navigateTo]);

  const handleExportExcel = () => {
    const { ownerId, scope } = getOwnerScopeParams();
    const url = getExcelExportUrl({
      q: searchQuery,
      tagIds: selectedTagIds,
      uncontacted: queueMode === 'uncontacted',
      followupBucket: queueMode === 'my_day' ? 'my_day' : '',
      ownerId,
      scope,
    });
    window.open(url, '_blank');
  };

  const handleExportVCards = () => {
    const listToExport =
      queueMode === 'my_day' && showUpcoming && upcomingBusinesses.length > 0
        ? [...businesses, ...upcomingBusinesses]
        : businesses;
    const vcf = buildBulkVCards(listToExport, currentUser?.vcard_format);
    if (!vcf) return;
    downloadVCardFile(vcf, `BlackBook_Contacts_${queueMode}.vcf`);
  };

  const handleDownloadBackup = () => {
    window.open(getFullBackupUrl(), '_blank');
  };

  const openSettings = (tab = 'profile') => {
    setSettingsInitialTab(tab);
    setSettingsModalOpen(true);
  };

  const handleLogout = () => {
    const prevUserId = currentUser?.id ?? null;
    clearAuthToken();
    clearMobileCaptureAuth();
    writeCachedUser(null);
    clearOfflineCacheForUser(prevUserId);
    clearTeamChatCacheForUser(prevUserId);
    setOfflineCacheUser(null);
    pinUnlockedForUserRef.current = null;
    setPinOverlayMode(null);
    resetSessionData();
    setCurrentUser(null);
    setAuthStatus('unauthenticated');
  };

  const activeUpdateBanner =
    updateInfo && (updateInfo.mandatory || dismissedUpdateVer !== updateInfo.latestVersion)
      ? updateInfo
      : null;

  if (authStatus === 'checking') {
    return (
      <div className="min-h-[100dvh] w-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
        در حال بررسی نشست...
      </div>
    );
  }

  if (authStatus === 'unauthenticated') {
    return (
      <>
        <UpdateBanner
          updateInfo={activeUpdateBanner}
          isNative={isNativeApp()}
          onDismiss={
            activeUpdateBanner?.mandatory
              ? null
              : () => dismissUpdateBanner(activeUpdateBanner?.latestVersion || '')
          }
          onReloadWeb={() => window.location.reload()}
        />
        <LoginScreen
          onSuccess={async (userObj) => {
            resetSessionData();
            writeCachedUser(userObj);
            setOfflineCacheUser(userObj?.id ?? null);
            requestPersistentStorage();
            if (userObj?.id && hasLocalPin(userObj.id)) {
              pinUnlockedForUserRef.current = userObj.id;
            }
            setCurrentUser(userObj);
            setAuthStatus('authenticated');
            try {
              const me = await fetchCurrentUser();
              writeCachedUser(me);
              setOfflineCacheUser(me?.id ?? null);
              setCurrentUser(me);
            } catch {
              // fallback already set
            }
          }}
        />
      </>
    );
  }

  const showPool = queueMode === 'pool' && !selectedId;
  const showPhonebook = queueMode === 'phonebook' && !selectedId;
  const showAllContacts = queueMode === 'all' && !selectedId;
  const showTeamChat = queueMode === 'chat' && !selectedId;
  const showContactsWorkspace = showPool || showPhonebook || showAllContacts;
  const showProfile = !showContactsWorkspace && !showTeamChat;
  const hideBottomNavForActiveChat = showTeamChat && Boolean(teamChatActiveRoom);

  return (
    <div className="flex h-[100dvh] w-full max-w-full overflow-x-hidden overflow-y-hidden bg-zinc-950 text-zinc-100">
      {incomingChatToast && (
        <div className="fixed top-3 left-3 right-3 sm:right-auto sm:left-4 sm:w-80 z-[65] rounded-2xl bg-zinc-900/95 backdrop-blur-xl border border-blue-500/40 shadow-2xl p-3 flex items-start gap-2.5">
          <button
            type="button"
            onClick={() => {
              const target = incomingChatToast.roomKey;
              setIncomingChatToast(null);
              setTeamChatTargetRoom(target);
              navigateTo('chat', null);
            }}
            className="flex items-start gap-2.5 min-w-0 flex-1 text-right"
          >
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/35 text-blue-400 flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-zinc-100 truncate">
                {incomingChatToast.senderName}
              </div>
              <div className="text-[11px] text-zinc-300 truncate mt-0.5">
                {incomingChatToast.preview}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setIncomingChatToast(null)}
            aria-label="بستن اعلان"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <UpdateBanner
        updateInfo={activeUpdateBanner}
        isNative={isNativeApp()}
        onDismiss={
          activeUpdateBanner?.mandatory
            ? null
            : () => dismissUpdateBanner(activeUpdateBanner?.latestVersion || '')
        }
        onReloadWeb={() => window.location.reload()}
      />

      {uiMode === 'soft' && (
        <SoftDesktopRail
          queueMode={queueMode}
          stats={stats}
          teamChatUnread={teamChatUnread}
          realtimeStatus={realtimeStatus}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onChangeQueueMode={(mode) => {
            if (mode === 'pool' || mode === 'phonebook' || mode === 'all' || mode === 'chat') {
              navigateTo(mode, null);
            } else {
              navigateTo(mode, selectedId);
            }
          }}
          onOpenQuickAdd={() => setQuickAddOpen(true)}
          onOpenPowerDialer={() => setPowerDialerOpen(true)}
          onOpenSettings={openSettings}
          onLockApp={handleLockApp}
        />
      )}

      <SidebarQueue
        uiMode={uiMode}
        teamChatUnread={teamChatUnread}
        businesses={businesses}
        loading={loadingList}
        stats={stats}
        selectedId={selectedId}
        onSelect={(id) => navigateTo(queueMode, id)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchInputRef={searchInputRef}
        tags={tags}
        selectedTagIds={selectedTagIds}
        onToggleTagFilter={toggleTagFilter}
        queueMode={queueMode}
        onChangeQueueMode={(mode) => {
          if (mode === 'pool' || mode === 'phonebook' || mode === 'all' || mode === 'chat') {
            navigateTo(mode, null);
          } else {
            navigateTo(mode, selectedId);
          }
        }}
        onOpenQuickAdd={() => setQuickAddOpen(true)}
        onOpenTagModal={() => setTagModalOpen(true)}
        onOpenImportModal={() => setImportModalOpen(true)}
        onExportExcel={handleExportExcel}
        onExportVCards={handleExportVCards}
        onDownloadBackup={handleDownloadBackup}
        onOpenSmartCapture={() => setSmartCaptureOpen(true)}
        isHiddenOnMobile={Boolean(selectedId)}
        canInstallPwa={Boolean(deferredPrompt)}
        onInstallPwa={handleInstallPwa}
        onLogout={handleLogout}
        currentUser={currentUser}
        onOpenSettings={openSettings}
        upcomingBusinesses={upcomingBusinesses}
        loadingUpcoming={loadingUpcoming}
        showUpcoming={showUpcoming}
        onToggleUpcoming={() => setShowUpcoming((s) => !s)}
        ownerFilter={ownerFilter}
        onChangeOwnerFilter={(val) => {
          navigateTo(queueMode, null, false);
          setOwnerFilter(val);
        }}
        usersList={usersList}
        onOpenPowerDialer={() => setPowerDialerOpen(true)}
        onOpenBulkWhatsApp={(selectedList) => setBulkWhatsAppQueue(selectedList)}
        onBulkFollowupUpdated={handleBusinessUpdated}
        realtimeStatus={realtimeStatus}
        onRefresh={handleManualRefresh}
        isRefreshing={isRefreshing}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onSwipeCall={(biz) => {
          if (!biz.phone_normalized) return;
          handleStartCall({
            businessId: biz.id,
            businessName: biz.name || 'مشتری',
            contactName: '',
            phone: biz.phone_normalized,
          });
          openPhoneDialerNativeOrWeb(biz.phone_normalized);
        }}
        onSwipeMessage={(biz) =>
          setGlobalQuickSend({
            business: biz,
            target: { phone: biz.phone_normalized, contactName: '', contactId: null },
          })
        }
      />

      <div
        className={
          showContactsWorkspace
            ? 'flex-1 min-w-0 flex flex-col h-[100dvh] overflow-hidden'
            : 'hidden'
        }
      >
        {uiMode === 'soft' && (
          <SoftContactsSubNav
            queueMode={queueMode}
            stats={stats}
            onChangeQueueMode={(mode) => navigateTo(mode, null)}
          />
        )}

        {mountedViews.pool && (
          <div className={showPool ? 'flex-1 min-w-0 min-h-0 flex' : 'hidden'}>
            <PoolView
              uiMode={uiMode}
              isVisible={showPool}
              currentUser={currentUser}
              onSelectBusiness={(id) => navigateTo('pool', id)}
              onOpenQuickSend={({ business, target }) => setGlobalQuickSend({ business, target })}
              onOpenBulkWhatsApp={(selectedList) => setBulkWhatsAppQueue(selectedList)}
              onClaimedRefresh={() => {
                loadStats();
                loadBusinesses({ silent: true });
                loadUpcoming({ silent: true });
                if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
              }}
              onGoMyDay={() => navigateTo('my_day', null)}
              onGoAllContacts={() => navigateTo('all', null)}
              onOpenSettings={openSettings}
              onBack={handleGoBack}
              onRefresh={handleManualRefresh}
              isRefreshing={isRefreshing}
              refreshTrigger={poolRefreshTrigger}
            />
          </div>
        )}

        {mountedViews.phonebook && (
          <div className={showPhonebook ? 'flex-1 min-w-0 min-h-0 flex' : 'hidden'}>
            <PhonebookView
              uiMode={uiMode}
              isVisible={showPhonebook}
              allTags={tags}
              googleActive={Boolean(googleStatus?.is_active)}
              onTagsChanged={loadTags}
              onSelectBusiness={(id) => navigateTo('phonebook', id)}
              onOpenQuickSend={({ business, target }) => setGlobalQuickSend({ business, target })}
              onClaimedRefresh={() => {
                loadStats();
                loadBusinesses({ silent: true });
                loadUpcoming({ silent: true });
                if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
                if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
              }}
              onGoAllContacts={() => navigateTo('all', null)}
              onOpenSettings={openSettings}
              onBack={handleGoBack}
              onRefresh={handleManualRefresh}
              isRefreshing={isRefreshing}
              refreshTrigger={phonebookRefreshTrigger}
            />
          </div>
        )}

        {mountedViews.all && (
          <div className={showAllContacts ? 'flex-1 min-w-0 min-h-0 flex' : 'hidden'}>
            <AllContactsView
              uiMode={uiMode}
              isVisible={showAllContacts}
              allTags={tags}
              ownerScopeParams={getOwnerScopeParams()}
              onSelectBusiness={(id) => navigateTo('all', id)}
              onOpenQuickSend={({ business, target }) => setGlobalQuickSend({ business, target })}
              onOpenQuickAdd={() => setQuickAddOpen(true)}
              onChangedRefresh={() => {
                loadStats();
                loadBusinesses({ silent: true });
                loadUpcoming({ silent: true });
              }}
              onOpenSettings={openSettings}
              onBack={handleGoBack}
              onRefresh={handleManualRefresh}
              isRefreshing={isRefreshing}
              refreshTrigger={allContactsRefreshTrigger}
            />
          </div>
        )}
      </div>

      {mountedViews.chat && (
        <div className={showTeamChat ? 'flex-1 min-w-0 h-[100dvh] flex overflow-hidden' : 'hidden'}>
          <TeamChatView
            uiMode={uiMode}
            isVisible={showTeamChat}
            currentUser={currentUser}
            realtimeStatus={realtimeStatus}
            initialTargetRoomKey={teamChatTargetRoom}
            onConsumeTargetRoom={() => setTeamChatTargetRoom(null)}
            onSendRealtime={(payload) => realtimeClientRef.current?.send(payload)}
            onUnreadTotalChange={setTeamChatUnread}
            onActiveRoomChange={setTeamChatActiveRoom}
            onBack={handleGoBack}
          />
        </div>
      )}

      {showProfile && (
        <BusinessProfile
          uiMode={uiMode}
          business={selectedBusiness}
          loading={loadingDetail}
          allTags={tags}
          onUpdated={handleBusinessUpdated}
          onDeleted={handleBusinessDeleted}
          onOpenTagModal={() => setTagModalOpen(true)}
          queueIndex={currentIndex}
          queueLength={businesses.length}
          onPrev={goPrev}
          onNext={goNext}
          onOpenSmartCapture={() => setSmartCaptureOpen(true)}
          onBackMobile={handleGoBack}
          templates={templates}
          catalogFiles={catalogFiles}
          currentUser={currentUser}
          googleActive={Boolean(googleStatus?.is_active)}
          onOpenTemplateManager={() => openSettings('assets')}
          onStartCall={handleStartCall}
          onRefresh={handleManualRefresh}
          isRefreshing={isRefreshing}
        />
      )}

      <QuickAddModal
        isOpen={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        tags={tags}
        currentUser={currentUser}
        onCreated={(biz) => {
          loadBusinesses({ silent: true });
          loadStats();
          if (mountedViewsRef.current.all || queueMode === 'all') {
            setAllContactsRefreshTrigger((n) => n + 1);
          }
          navigateTo(queueMode, biz.id);
        }}
        onJumpToExisting={(id) => navigateTo(queueMode, id)}
      />

      <TagModal
        isOpen={tagModalOpen}
        onClose={() => setTagModalOpen(false)}
        tags={tags}
        onChanged={() => {
          loadTags();
          loadBusinesses();
          if (selectedId) loadDetail(selectedId);
        }}
      />

      <ExcelImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        tags={tags}
        onImported={() => {
          loadBusinesses();
          loadStats();
        }}
      />

      <SmartCaptureModal
        isOpen={smartCaptureOpen}
        onClose={() => setSmartCaptureOpen(false)}
        allTags={tags}
        activeBusiness={selectedBusiness}
        onCommitted={(savedBiz) => {
          loadTags();
          loadBusinesses();
          loadStats();
          if (savedBiz?.id) {
            navigateTo(queueMode, savedBiz.id);
            loadDetail(savedBiz.id);
          }
        }}
      />

      <SettingsModal
        isOpen={settingsModalOpen}
        onClose={() => {
          setSettingsModalOpen(false);
          setOauthBanner(null);
        }}
        initialTab={settingsInitialTab}
        currentUser={currentUser}
        onProfileUpdated={(updatedUser) => setCurrentUser(updatedUser)}
        templates={templates}
        onTemplatesChanged={loadTemplates}
        catalogFiles={catalogFiles}
        onCatalogFilesChanged={loadCatalogFiles}
        oauthBanner={oauthBanner}
        onGoogleStatusChanged={loadGoogleStatus}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        uiMode={uiMode}
        onChangeUiMode={handleChangeUiMode}
        onOpenPinChange={handleOpenPinChange}
        onLockApp={handleLockApp}
        onOpenSmartCapture={() => setSmartCaptureOpen(true)}
        onOpenQuickAdd={() => setQuickAddOpen(true)}
        onOpenImportModal={() => setImportModalOpen(true)}
        onExportExcel={handleExportExcel}
        onExportVCards={handleExportVCards}
        onDownloadBackup={handleDownloadBackup}
        onOpenTagModal={() => setTagModalOpen(true)}
        onRefresh={handleManualRefresh}
        isRefreshing={isRefreshing}
        canInstallPwa={Boolean(deferredPrompt)}
        onInstallPwa={handleInstallPwa}
        onLogout={handleLogout}
        onSelectBusiness={(bizId, stage) =>
          navigateTo(stage === 'pool' ? 'pool' : stage === 'phonebook' ? 'phonebook' : 'all', bizId)
        }
        onDataMutated={() => {
          loadStats();
          loadBusinesses({ silent: true });
          loadUpcoming({ silent: true });
          if (mountedViewsRef.current.pool) setPoolRefreshTrigger((n) => n + 1);
          if (mountedViewsRef.current.phonebook) setPhonebookRefreshTrigger((n) => n + 1);
          if (mountedViewsRef.current.all) setAllContactsRefreshTrigger((n) => n + 1);
        }}
      />

      <PowerDialerModal
        isOpen={powerDialerOpen}
        onClose={() => setPowerDialerOpen(false)}
        initialQueue={queueMode === 'my_day' ? businesses : []}
        ownerScopeParams={getOwnerScopeParams()}
        googleActive={Boolean(googleStatus?.is_active)}
        onStartCall={handleStartCall}
        onOpenQuickSend={({ business, target }) => setGlobalQuickSend({ business, target })}
        onLogged={notifyBusinessLogged}
        lastLoggedEvent={lastLoggedEvent}
      />

      <BulkWhatsAppModal
        isOpen={Boolean(bulkWhatsAppQueue)}
        onClose={() => setBulkWhatsAppQueue(null)}
        recipients={bulkWhatsAppQueue || []}
        currentUser={currentUser}
        templates={templates}
        catalogFiles={catalogFiles}
        onOpenTemplateManager={() => {
          setBulkWhatsAppQueue(null);
          openSettings('assets');
        }}
        onLogged={notifyBusinessLogged}
      />

      <PostCallSheet
        pendingCall={postCallInfo}
        onClose={() => setPostCallInfo(null)}
        onSaved={(bizId) => notifyBusinessLogged(bizId, 'post_call')}
        onOpenQuickSend={(callInfo) =>
          setGlobalQuickSend({
            business: { id: callInfo.businessId, name: callInfo.businessName },
            target: {
              phone: callInfo.phone,
              contactName: callInfo.contactName || '',
              contactId: null,
            },
          })
        }
      />

      <QuickSendModal
        isOpen={Boolean(globalQuickSend)}
        onClose={() => setGlobalQuickSend(null)}
        target={globalQuickSend?.target}
        business={globalQuickSend?.business}
        currentUser={currentUser}
        templates={templates}
        catalogFiles={catalogFiles}
        onOpenTemplateManager={() => {
          setGlobalQuickSend(null);
          openSettings('assets');
        }}
        onLogged={() =>
          globalQuickSend?.business?.id && notifyBusinessLogged(globalQuickSend.business.id, 'quick_send')
        }
      />

      {!bulkWhatsAppQueue && (
        <OutboxSyncBanner
          hasBottomNav={!powerDialerOpen}
          onJumpToExisting={(id) => navigateTo(queueMode, id)}
        />
      )}

      {!powerDialerOpen && !bulkWhatsAppQueue && !hideBottomNavForActiveChat && (
        <MobileBottomNav
          uiMode={uiMode}
          queueMode={queueMode}
          selectedId={selectedId}
          myDayCount={stats?.my_day_count || 0}
          overdueCount={stats?.overdue_count || 0}
          poolCount={stats?.pool_count || 0}
          phonebookCount={stats?.phonebook_count || 0}
          teamChatUnread={teamChatUnread}
          onGoMyDay={() => navigateTo('my_day', null)}
          onGoPool={() => navigateTo('pool', null)}
          onGoPhonebook={() => navigateTo('phonebook', null)}
          onGoAll={() => navigateTo('all', null)}
          onGoChat={() => navigateTo('chat', null)}
          onOpenQuickAdd={() => setQuickAddOpen(true)}
          onOpenPowerDialer={() => setPowerDialerOpen(true)}
          onOpenSettings={openSettings}
        />
      )}

      {pinOverlayMode && currentUser?.id && (
        <PinLockScreen
          mode={pinOverlayMode}
          user={currentUser}
          onSuccess={() => {
            pinUnlockedForUserRef.current = currentUser.id;
            setPinOverlayMode(null);
          }}
          onCancel={() => {
            if (pinOverlayMode === 'change') {
              setPinOverlayMode(null);
            }
          }}
        />
      )}
    </div>
  );
}
