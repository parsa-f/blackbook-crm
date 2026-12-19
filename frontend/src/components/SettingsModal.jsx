import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  X,
  Settings,
  User,
  KeyRound,
  Save,
  Eye,
  EyeOff,
  MessageSquareText,
  FolderOpen,
  Upload,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  Plus,
  Edit3,
  Globe,
  FileText,
  Image as ImageIcon,
  Shield,
  Users,
  UserPlus,
  Unlock,
  Ban,
  CheckCircle2,
  Activity,
  RefreshCw,
  Lock,
  Cloud,
  CloudOff,
  Link2,
  HardDriveDownload,
  Smartphone,
  Download,
  MessageCircle,
  Pause,
  Play,
  QrCode,
  ShieldCheck,
  Clock,
  Moon,
  Sun,
  Zap,
  Power,
  Sparkles,
  FileSpreadsheet,
  Tag,
  Contact,
  LogOut,
  Database,
  BookUser,
  LayoutTemplate,
  Bell,
  BellOff,
} from 'lucide-react';
import {
  updateMyProfile,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  uploadCatalogFile,
  deleteCatalogFile,
  getPublicFileUrl,
  getPublicFileShareUrl,
  fetchUsers,
  createUser,
  updateUser,
  resetUserPassword,
  deleteUser,
  fetchAuditLogs,
  downloadAdminDbBackup,
  fetchGoogleStatus,
  saveGoogleConfig,
  fetchGoogleAuthUrl,
  exchangeGoogleCode,
  syncGoogleCache,
  disconnectGoogle,
  fetchAppVersion,
  updateAppRelease,
  uploadAndroidApk,
  deleteUploadedApk,
  resolvePublicServerUrl,
  isNativeApp,
  getServerUrl,
  setServerUrl,
  fetchWaLiveStatus,
  connectWaLive,
  syncNowWaLive,
  sleepWaLive,
  updateWaLiveSchedule,
  pauseWaLive,
  logoutWaLive,
  importGoogleToPhonebook,
  syncPoolGoogleNames,
  recomputePoolMetrics,
  resetWhatsAppPool,
} from '../api';
import WhatsAppImportModal from './WhatsAppImportModal';
import CatalogRadarPanel from './CatalogRadarPanel';
import { APP_VERSION, APP_VERSION_CODE, isVersionNewer } from '../version';
import { formatPersianDate, copyToClipboard, formatFileSize } from '../utils/format';
import {
  getNativeAppInfo,
  canInstallNativeApk,
  openNativeInstallPermissionSettings,
  downloadAndInstallNativeApk,
  installDownloadedNativeApk,
  cancelNativeApkDownload,
  openExternalUrlNativeOrWeb,
} from '../utils/native';
import {
  DEFAULT_VCARD_FORMAT,
  VCARD_PLACEHOLDERS,
  formatVCardDisplayName,
} from '../utils/vcard';
import {
  PIN_TIMEOUT_OPTIONS,
  getPinTimeoutSec,
  setPinTimeoutSec,
  hasLocalPin,
} from '../utils/pinLock';
import {
  isMobileCaptureSupported,
  getMobileCaptureEnabledPref,
  setMobileCaptureEnabledPref,
  syncMobileCaptureConfig,
  getMobileCaptureStatus,
  openNotificationAccessSettings,
  requestSmsCapturePermission,
  runFullMobileCaptureSync,
} from '../utils/mobileCapture';
import {
  getChatNotificationStatus,
  requestChatNotificationPermission,
  isChatNotifMuted,
  setChatNotifMuted,
  sendTestChatNotification,
  openNativeChatNotificationSettings,
} from '../utils/chatNotifications';

const TEMPLATE_CATEGORIES = {
  intro: { label: 'معرفی و کاتالوگ', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  pricing: { label: 'لیست قیمت', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  followup: { label: 'پیگیری', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  info: { label: 'اطلاعات تماس', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  general: { label: 'عمومی', cls: 'bg-zinc-800 text-zinc-300 border-zinc-700' },
};

const TEMPLATE_PLACEHOLDERS = [
  { token: '{contact_name}', label: 'نام مخاطب' },
  { token: '{business_name}', label: 'نام فروشگاه' },
  { token: '{user_name}', label: 'نام شما' },
  { token: '{user_phone}', label: 'شماره شما' },
];

const ACTION_LABELS = {
  login_success: { label: 'ورود موفق', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  login_failed: { label: 'ورود ناموفق', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  login_blocked_inactive: { label: 'ورود مسدود (غیرفعال)', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  password_changed: { label: 'تغییر رمز عبور', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  user_created: { label: 'ساخت کاربر', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  user_updated: { label: 'ویرایش کاربر', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  user_password_reset: { label: 'بازنشانی رمز', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  user_deleted: { label: 'حذف کاربر', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  full_backup_exported: { label: 'دانلود بکاپ کامل', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  db_backup_downloaded: { label: 'دانلود بکاپ دیتابیس', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  business_deleted: { label: 'حذف مشتری', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  google_connected: { label: 'اتصال گوگل دفتر', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  google_disconnected: { label: 'قطع اتصال گوگل', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  wa_live_connect: { label: 'اتصال واتساپ زنده', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  wa_live_logout: { label: 'قطع واتساپ زنده', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
};

export default function SettingsModal({
  isOpen,
  onClose,
  initialTab = 'profile',
  currentUser = null,
  onProfileUpdated,
  templates = [],
  onTemplatesChanged,
  catalogFiles = [],
  onCatalogFilesChanged,
  oauthBanner = null,
  onGoogleStatusChanged,
  theme = 'dark',
  onToggleTheme,
  uiMode = 'soft',
  onChangeUiMode,
  onOpenPinChange,
  onLockApp,
  onOpenSmartCapture,
  onOpenQuickAdd,
  onOpenImportModal,
  onExportExcel,
  onExportVCards,
  onDownloadBackup,
  onOpenTagModal,
  onRefresh,
  isRefreshing = false,
  canInstallPwa = false,
  onInstallPwa,
  onLogout,
  onDataMutated,
  onSelectBusiness,
}) {
  const isAdmin = currentUser?.role === 'admin';
  const [activeTab, setActiveTab] = useState(initialTab); // 'profile' | 'tools' | 'assets' | 'google' | 'whatsapp' | 'users'
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  // --- Merged Phonebook & Archive Actions inside Settings ---
  const [importingGooglePhonebook, setImportingGooglePhonebook] = useState(false);
  const [refreshGoogleFirst, setRefreshGoogleFirst] = useState(false);
  const [googleImportReport, setGoogleImportReport] = useState(null);
  const [syncingPoolNames, setSyncingPoolNames] = useState(false);
  const [recomputingPool, setRecomputingPool] = useState(false);
  const [confirmResetPool, setConfirmResetPool] = useState(false);
  const [resettingPool, setResettingPool] = useState(false);
  const [waImportModalOpen, setWaImportModalOpen] = useState(false);

  // --- Tab 1: My Profile ---
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [userPhone, setUserPhone] = useState('');
  const [vcardFormat, setVcardFormat] = useState(DEFAULT_VCARD_FORMAT);
  const [contactSuffix, setContactSuffix] = useState('');
  const [mcEnabled, setMcEnabled] = useState(() => getMobileCaptureEnabledPref());
  const [mcStatus, setMcStatus] = useState(null);
  const [mcSyncing, setMcSyncing] = useState(false);
  const [mcResultMsg, setMcResultMsg] = useState('');

  const [chatNotifStatus, setChatNotifStatus] = useState('default');
  const [chatNotifMuted, setChatNotifMutedState] = useState(() => isChatNotifMuted());
  const [chatNotifTesting, setChatNotifTesting] = useState(false);
  const [chatNotifMsg, setChatNotifMsg] = useState('');

  const refreshChatNotifState = useCallback(async () => {
    const st = await getChatNotificationStatus();
    setChatNotifStatus(st);
    setChatNotifMutedState(isChatNotifMuted());
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    refreshChatNotifState();
    const onPref = () => refreshChatNotifState();
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshChatNotifState();
    };
    window.addEventListener('blackbook:chat-notif-pref-changed', onPref);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('blackbook:chat-notif-pref-changed', onPref);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isOpen, refreshChatNotifState]);

  const handleToggleSettingsChatNotif = async () => {
    setChatNotifMsg('');
    if (chatNotifStatus !== 'granted') {
      if (chatNotifStatus === 'denied' && isNativeApp()) {
        await openNativeChatNotificationSettings();
        setChatNotifMsg('صفحه تنظیمات اعلان اپلیکیشن باز شد؛ پس از روشن کردن اعلان‌ها به برنامه برگردید.');
        return;
      }
      const res = await requestChatNotificationPermission();
      setChatNotifStatus(res);
      if (res === 'granted') {
        setChatNotifMuted(false);
        setChatNotifMutedState(false);
        setChatNotifMsg('اعلان چت تیمی با موفقیت فعال شد ✓');
      } else {
        if (isNativeApp()) {
          await openNativeChatNotificationSettings();
          setChatNotifMsg('تنظیمات اعلان اندروید باز شد؛ کلید «اجازه اعلان‌ها» را روشن کنید و برگردید.');
        } else {
          setChatNotifMsg('مجوز اعلان تایید نشد؛ لطفاً از تنظیمات مرورگر (Notifications) اجازه دهید.');
        }
      }
      return;
    }
    const nextMuted = !chatNotifMuted;
    setChatNotifMuted(nextMuted);
    setChatNotifMutedState(nextMuted);
    setChatNotifMsg(nextMuted ? 'اعلان چت موقتاً بی‌صدا شد.' : 'اعلان چت تیمی فعال است ✓');
  };

  const handleSendTestChatNotif = async () => {
    setChatNotifTesting(true);
    setChatNotifMsg('');
    try {
      const res = await sendTestChatNotification();
      await refreshChatNotifState();
      if (res?.ok) {
        setChatNotifMsg('اعلان آزمایشی ارسال شد ✓ (باید همین الان روی نوار اعلان ظاهر شده باشد).');
      } else if (res?.status === 'unsupported') {
        setChatNotifMsg('این مرورگر از اعلان سیستمی پشتیبانی نمی‌کند.');
      } else if (res?.reason === 'channel_blocked') {
        setChatNotifMsg('کانال «چت تیمی بلک‌بوک» در تنظیمات گوشی خاموش است؛ روی «تنظیمات اعلان گوشی» بزنید و روشنش کنید.');
      } else if (res?.reason === 'notifications_disabled') {
        setChatNotifMsg('اعلان‌های اپلیکیشن در تنظیمات گوشی خاموش است؛ روی «تنظیمات اعلان گوشی» بزنید و روشنش کنید.');
      } else if (res?.error) {
        setChatNotifMsg(`خطا در نمایش اعلان: ${res.error}`);
      } else {
        setChatNotifMsg('مجوز اعلان مسدود است؛ از تنظیمات مرورگر یا دکمه «تنظیمات اعلان گوشی» آن را فعال کنید.');
      }
    } catch (err) {
      setChatNotifMsg(`خطا در ارسال اعلان آزمایشی: ${err?.message || ''}`);
    } finally {
      setChatNotifTesting(false);
    }
  };

  const refreshMobileCaptureStatus = useCallback(async () => {
    if (!isMobileCaptureSupported()) return;
    const st = await getMobileCaptureStatus();
    setMcStatus(st);
  }, []);

  useEffect(() => {
    if (!isOpen || !isMobileCaptureSupported()) return undefined;
    refreshMobileCaptureStatus();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        refreshMobileCaptureStatus();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [isOpen, refreshMobileCaptureStatus]);

  const handleToggleMobileCapture = async (checked) => {
    setMcEnabled(checked);
    setMobileCaptureEnabledPref(checked);
    await syncMobileCaptureConfig({ enabled: checked });
    await refreshMobileCaptureStatus();
  };

  const handleRequestSmsPerm = async () => {
    await requestSmsCapturePermission();
    await refreshMobileCaptureStatus();
  };

  const handleOpenNotifAccess = async () => {
    await openNotificationAccessSettings();
  };

  const handleSyncMobileCaptureNow = async () => {
    setMcSyncing(true);
    setMcResultMsg('');
    try {
      const res = await runFullMobileCaptureSync({ forceFullSms: true });
      await refreshMobileCaptureStatus();
      if (res?.saved > 0) {
        setMcResultMsg(`${res.saved.toLocaleString('fa-IR')} پیام جدید از مشتریان در هیستوری CRM ثبت شد.`);
      } else if (res?.matched > 0) {
        setMcResultMsg('همه پیام‌های مشتریان قبلاً در هیستوری ثبت شده بودند (مورد جدیدی نبود).');
      } else {
        setMcResultMsg('همگام‌سازی انجام شد؛ پیام جدیدی منطبق با مشتریان CRM یافت نشد.');
      }
    } catch {
      setMcResultMsg('خطا در همگام‌سازی پیام‌های گوشی.');
    } finally {
      setMcSyncing(false);
    }
  };
  const [nativeServerUrl, setNativeServerUrl] = useState(() => getServerUrl());
  const [showPasswordSection, setShowPasswordSection] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwChars, setShowPwChars] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [pinTimeoutSec, setPinTimeoutSecState] = useState(() =>
    getPinTimeoutSec(currentUser?.id)
  );

  // --- In-App Update Card (Settings > Profile) ---
  const [nativeInstalledInfo, setNativeInstalledInfo] = useState(null);
  const [appUpdateData, setAppUpdateData] = useState(null);
  const [checkingAppUpdate, setCheckingAppUpdate] = useState(false);
  const [appDlState, setAppDlState] = useState('idle'); // 'idle' | 'downloading' | 'permission_required' | 'installing' | 'error'
  const [appDlProgress, setAppDlProgress] = useState({ percent: 0, downloadedBytes: 0, totalBytes: 0 });
  const [appDlError, setAppDlError] = useState(null);

  // --- Tab 2: Templates & Catalogs ---
  const [assetSubTab, setAssetSubTab] = useState('catalogs'); // 'catalogs' | 'templates'
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ percent: 0, loaded: 0, total: 0 });
  const [copiedFileId, setCopiedFileId] = useState(null);
  const [confirmDeleteFileId, setConfirmDeleteFileId] = useState(null);
  const [deletingFileId, setDeletingFileId] = useState(null);
  const catalogFileInputRef = useRef(null);
  const uploadAbortRef = useRef(null);

  const [editingTplId, setEditingTplId] = useState(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplCategory, setTplCategory] = useState('general');
  const [tplBody, setTplBody] = useState('');
  const [tplShared, setTplShared] = useState(false);
  const [savingTpl, setSavingTpl] = useState(false);

  // --- Tab 3: Admin Users, Audit Logs & App Release ---
  const [adminSubTab, setAdminSubTab] = useState('users'); // 'users' | 'logs' | 'release'
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newUserFullName, setNewUserFullName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState('user');
  const [creatingUser, setCreatingUser] = useState(false);
  const [resetTargetId, setResetTargetId] = useState(null);
  const [resetNewPw, setResetNewPw] = useState('');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState(null);
  const [downloadingDbBackup, setDownloadingDbBackup] = useState(false);

  // --- App Release / Versioning ---
  const [releaseInfo, setReleaseInfo] = useState(null);
  const [relVersion, setRelVersion] = useState(APP_VERSION);
  const [relCode, setRelCode] = useState(String(APP_VERSION_CODE));
  const [relMinVersion, setRelMinVersion] = useState('');
  const [relDownloadUrl, setRelDownloadUrl] = useState('');
  const [relNotes, setRelNotes] = useState('');
  const [savingRelease, setSavingRelease] = useState(false);
  const [apkFile, setApkFile] = useState(null);
  const [uploadingApk, setUploadingApk] = useState(false);
  const [apkProgress, setApkProgress] = useState({ percent: 0, loaded: 0, total: 0, chunkIndex: 0, totalChunks: 0, retrying: false });
  const [deletingApk, setDeletingApk] = useState(false);
  const [copiedApkLink, setCopiedApkLink] = useState(false);
  const apkInputRef = useRef(null);
  const apkAbortRef = useRef(null);

  // --- Tab 4: Google Office Integration ---
  const defaultCallbackUri =
    typeof window !== 'undefined' ? `${window.location.origin}/api/google/callback` : '';
  const [googleStatus, setGoogleStatus] = useState(null);
  const [gClientId, setGClientId] = useState('');
  const [gClientSecret, setGClientSecret] = useState('');
  const [gRedirectUri, setGRedirectUri] = useState(defaultCallbackUri);
  const [gManualCode, setGManualCode] = useState('');
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [syncingGoogleCache, setSyncingGoogleCache] = useState(false);
  const [copiedRedirectUri, setCopiedRedirectUri] = useState(false);

  // --- Tab 5: Live Read-Only WhatsApp Sync ---
  const [waLive, setWaLive] = useState(null);
  const [loadingWaLive, setLoadingWaLive] = useState(false);
  const [waActionBusy, setWaActionBusy] = useState(false);
  const [confirmWaLogout, setConfirmWaLogout] = useState(false);
  const [waSchedEnabled, setWaSchedEnabled] = useState(true);
  const [waSchedTimes, setWaSchedTimes] = useState(['09:00', '13:00', '17:30', '21:30']);
  const [waSchedNewTime, setWaSchedNewTime] = useState('15:00');
  const [waSchedDuration, setWaSchedDuration] = useState(5);
  const [waSchedManualAutoOff, setWaSchedManualAutoOff] = useState(15);
  const [waSchedDirty, setWaSchedDirty] = useState(false);
  const [savingWaSchedule, setSavingWaSchedule] = useState(false);

  const loadWaLiveStatus = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingWaLive(true);
    try {
      const data = await fetchWaLiveStatus();
      setWaLive(data);
      if (data?.schedule && !waSchedDirty) {
        setWaSchedEnabled(Boolean(data.schedule.enabled));
        if (Array.isArray(data.schedule.times) && data.schedule.times.length > 0) {
          setWaSchedTimes(data.schedule.times);
        }
        if (data.schedule.duration_minutes) {
          setWaSchedDuration(Number(data.schedule.duration_minutes));
        }
        if (data.schedule.manual_auto_off_minutes) {
          setWaSchedManualAutoOff(Number(data.schedule.manual_auto_off_minutes));
        }
      }
    } catch (err) {
      if (!silent) {
        setError(err.response?.data?.detail || 'خطا در دریافت وضعیت اتصال واتساپ.');
      }
    } finally {
      if (!silent) setLoadingWaLive(false);
    }
  }, [waSchedDirty]);

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const loadGoogleSettings = useCallback(async () => {
    try {
      const data = await fetchGoogleStatus();
      setGoogleStatus(data);
      if (data.client_id) setGClientId(data.client_id);
      if (data.redirect_uri) setGRedirectUri(data.redirect_uri);
      else setGRedirectUri(defaultCallbackUri);
    } catch {
      // ignore
    }
  }, [defaultCallbackUri]);

  const checkLatestAppRelease = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setCheckingAppUpdate(true);
      setAppDlError(null);
    }
    try {
      const [verData, nativeInfo] = await Promise.all([
        fetchAppVersion(),
        isNativeApp() ? getNativeAppInfo() : Promise.resolve(null),
      ]);
      if (nativeInfo) setNativeInstalledInfo(nativeInfo);
      if (verData) {
        setAppUpdateData(verData);
        if (!silent) {
          const android = verData.android || {};
          const localVer =
            nativeInfo?.versionName && isVersionNewer(nativeInfo.versionName, APP_VERSION)
              ? nativeInfo.versionName
              : APP_VERSION;
          const localCode = Math.max(Number(nativeInfo?.versionCode || 0), APP_VERSION_CODE);
          const remoteVer = android.latest_version || verData.server_version || APP_VERSION;
          const remoteCode = Number(android.version_code || verData.server_version_code || APP_VERSION_CODE);
          const hasNew = isVersionNewer(remoteVer, localVer) || remoteCode > localCode;
          showNotice(
            hasNew
              ? `نسخه جدید v${remoteVer} برای دانلود و نصب آماده است.`
              : `اپلیکیشن شما به‌روز است (v${localVer}).`
          );
        }
      }
    } catch (err) {
      if (!silent) {
        setAppDlError(err.response?.data?.detail || err?.message || 'خطا در بررسی نسخه جدید از سرور.');
      }
    } finally {
      if (!silent) setCheckingAppUpdate(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !isNativeApp() || appDlState !== 'permission_required') return undefined;
    const handleVisible = async () => {
      if (document.visibilityState !== 'visible') return;
      const granted = await canInstallNativeApk();
      if (granted) {
        try {
          setAppDlError(null);
          const res = await installDownloadedNativeApk();
          if (res?.status === 'installing') {
            setAppDlState('installing');
          }
        } catch (err) {
          setAppDlError(err?.message || 'خطا در باز کردن نصب‌کننده اندروید.');
          setAppDlState('error');
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    return () => document.removeEventListener('visibilitychange', handleVisible);
  }, [isOpen, appDlState]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab === 'users' && !isAdmin ? 'profile' : initialTab);
    setError(oauthBanner?.type === 'error' ? oauthBanner.text : null);
    setNotice(oauthBanner?.type === 'success' ? oauthBanner.text : null);
    setFullName(currentUser?.full_name || '');
    setJobTitle(currentUser?.job_title || '');
    setUserPhone(currentUser?.phone || '');
    setVcardFormat(currentUser?.vcard_format || DEFAULT_VCARD_FORMAT);
    setContactSuffix(currentUser?.contact_suffix || '');
    setPinTimeoutSecState(getPinTimeoutSec(currentUser?.id));
    setNativeServerUrl(getServerUrl());
    setGClientSecret('');
    setGManualCode('');
    setCopiedRedirectUri(false);
    setConfirmWaLogout(false);
    loadGoogleSettings();
    loadWaLiveStatus({ silent: true });
    checkLatestAppRelease({ silent: true });
    setShowPasswordSection(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setUploadTitle('');
    setUploadFile(null);
    setUploadProgress({ percent: 0, loaded: 0, total: 0 });
    setConfirmDeleteFileId(null);
    setDeletingFileId(null);
    if (catalogFileInputRef.current) catalogFileInputRef.current.value = '';
    setEditingTplId(null);
    setTplTitle('');
    setTplCategory('general');
    setTplBody('');
    setTplShared(false);
    setResetTargetId(null);
    setConfirmDeleteUserId(null);
  }, [isOpen, initialTab, currentUser, isAdmin, oauthBanner, loadGoogleSettings]);

  const applyReleaseState = (data) => {
    if (!data) return;
    setReleaseInfo(data);
    const android = data.android || {};
    setRelVersion(android.latest_version || data.server_version || APP_VERSION);
    setRelCode(String(android.version_code || data.server_version_code || APP_VERSION_CODE));
    setRelMinVersion(android.min_supported_version || '');
    setRelDownloadUrl(android.external_download_url || '');
    setRelNotes(android.release_notes || '');
  };

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingAdmin(true);
    setError(null);
    try {
      if (adminSubTab === 'users') {
        const data = await fetchUsers();
        setUsers(data);
      } else if (adminSubTab === 'logs') {
        const data = await fetchAuditLogs(100);
        setLogs(data);
      } else if (adminSubTab === 'release') {
        const data = await fetchAppVersion();
        applyReleaseState(data);
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در دریافت اطلاعات مدیریتی.');
    } finally {
      setLoadingAdmin(false);
    }
  }, [isAdmin, adminSubTab]);

  useEffect(() => {
    if (isOpen && activeTab === 'users' && isAdmin) {
      loadAdminData();
    }
  }, [isOpen, activeTab, isAdmin, loadAdminData]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'whatsapp') return undefined;
    loadWaLiveStatus();
    const timer = setInterval(() => {
      loadWaLiveStatus({ silent: true });
    }, 3000);
    return () => clearInterval(timer);
  }, [isOpen, activeTab, loadWaLiveStatus]);

  const vcardPreview = useMemo(
    () =>
      formatVCardDisplayName(vcardFormat, {
        businessName: 'تاسیسات پارس',
        contactName: 'آقای رضایی',
        role: 'مدیر فروش',
        city: 'تهران',
        tag: 'پمپ',
      }),
    [vcardFormat]
  );

  if (!isOpen) return null;

  // --- Handlers: Profile ---
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setError(null);
    if (showPasswordSection && (currentPassword || newPassword || confirmPassword)) {
      if (!currentPassword) {
        setError('برای تغییر رمز، وارد کردن رمز عبور فعلی الزامی است.');
        return;
      }
      if (newPassword.length < 8) {
        setError('رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('تکرار رمز عبور جدید مطابقت ندارد.');
        return;
      }
    }

    setSavingProfile(true);
    try {
      if (isNativeApp() && nativeServerUrl.trim()) {
        setServerUrl(nativeServerUrl.trim());
      }
      const payload = {
        full_name: fullName.trim() || null,
        job_title: jobTitle.trim() || null,
        phone: userPhone.trim() || null,
        vcard_format: vcardFormat.trim() || DEFAULT_VCARD_FORMAT,
        contact_suffix: contactSuffix.trim() || null,
      };
      if (showPasswordSection && newPassword) {
        payload.current_password = currentPassword;
        payload.new_password = newPassword;
      }
      const res = await updateMyProfile(payload);
      if (onProfileUpdated && res.user) onProfileUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswordSection(false);
      showNotice('تنظیمات پروفایل با موفقیت ذخیره شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ذخیره پروفایل.');
    } finally {
      setSavingProfile(false);
    }
  };

  // --- Handlers: Catalogs ---
  const clearSelectedCatalogFile = () => {
    setUploadFile(null);
    if (catalogFileInputRef.current) catalogFileInputRef.current.value = '';
  };

  const handleCancelCatalogUpload = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
  };

  const handleUploadCatalog = async (e) => {
    e.preventDefault();
    if (!uploadFile || !uploadTitle.trim() || uploadingFile) return;
    if (uploadFile.size > 50 * 1024 * 1024) {
      setError('حجم فایل انتخاب‌شده بیشتر از ۵۰ مگابایت است.');
      return;
    }
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setUploadingFile(true);
    setUploadProgress({ percent: 0, loaded: 0, total: uploadFile.size || 0 });
    setError(null);
    try {
      await uploadCatalogFile(uploadFile, uploadTitle.trim(), {
        signal: controller.signal,
        onProgress: (prog) => setUploadProgress(prog),
      });
      setUploadTitle('');
      clearSelectedCatalogFile();
      setUploadProgress({ percent: 100, loaded: uploadFile.size || 0, total: uploadFile.size || 0 });
      showNotice('فایل با موفقیت به کتابخانه اضافه شد.');
      if (onCatalogFilesChanged) await onCatalogFilesChanged();
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
        showNotice('آپلود فایل لغو شد.');
      } else {
        const status = err?.response?.status;
        const detail = err?.response?.data?.detail;
        const code = err?.code || '';
        const extra = status
          ? ` (کد ${status})`
          : code
          ? ` (${code})`
          : '';
        setError(
          detail ||
            (status === 413
              ? 'حجم فایل از سقف مجاز سرور/پروکسی بیشتر است (413).'
              : `خطا در آپلود فایل${extra}${err?.message ? ` — ${err.message}` : ''}`)
        );
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadingFile(false);
      setUploadProgress({ percent: 0, loaded: 0, total: 0 });
    }
  };

  const handleDeleteCatalog = async (id) => {
    if (deletingFileId) return;
    setDeletingFileId(id);
    setError(null);
    try {
      await deleteCatalogFile(id);
      setConfirmDeleteFileId(null);
      showNotice('فایل با موفقیت حذف شد.');
      if (onCatalogFilesChanged) await onCatalogFilesChanged();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در حذف فایل.');
    } finally {
      setDeletingFileId(null);
    }
  };

  const handleCopyPublicLink = async (fileObj) => {
    const url = getPublicFileShareUrl(fileObj.share_token);
    await copyToClipboard(url);
    setCopiedFileId(fileObj.id);
    showNotice('لینک صفحه دانلود فایل در کلیپ‌بورد کپی شد.');
    setTimeout(() => setCopiedFileId(null), 1800);
  };

  // --- Handlers: Templates ---
  const canModifyTpl = (tpl) => (tpl.user_id === null ? isAdmin : isAdmin || tpl.user_id === currentUser?.id);

  const resetTplForm = () => {
    setEditingTplId(null);
    setTplTitle('');
    setTplCategory('general');
    setTplBody('');
    setTplShared(false);
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    if (!tplTitle.trim() || !tplBody.trim()) return;
    setSavingTpl(true);
    setError(null);
    try {
      if (editingTplId) {
        await updateTemplate(editingTplId, {
          title: tplTitle.trim(),
          body: tplBody.trim(),
          category: tplCategory,
        });
        showNotice('قالب پیام بروزرسانی شد.');
      } else {
        await createTemplate({
          title: tplTitle.trim(),
          body: tplBody.trim(),
          category: tplCategory,
          is_shared: isAdmin ? tplShared : false,
        });
        showNotice('قالب جدید ساخته شد.');
      }
      resetTplForm();
      if (onTemplatesChanged) await onTemplatesChanged();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ذخیره قالب.');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleDeleteTemplate = async (id) => {
    setError(null);
    try {
      await deleteTemplate(id);
      if (editingTplId === id) resetTplForm();
      showNotice('قالب حذف شد.');
      if (onTemplatesChanged) await onTemplatesChanged();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در حذف قالب.');
    }
  };

  // --- Handlers: Admin ---
  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUsername.trim() || !newUserPassword) return;
    setCreatingUser(true);
    setError(null);
    try {
      await createUser({
        username: newUsername.trim().toLowerCase(),
        full_name: newUserFullName.trim() || null,
        password: newUserPassword,
        role: newUserRole,
      });
      setNewUsername('');
      setNewUserFullName('');
      setNewUserPassword('');
      setNewUserRole('user');
      showNotice('کاربر جدید با موفقیت ساخته شد.');
      await loadAdminData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ایجاد کاربر.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleUserActive = async (u) => {
    setError(null);
    try {
      await updateUser(u.id, { is_active: !u.is_active });
      showNotice(`وضعیت ${u.username} تغییر کرد.`);
      await loadAdminData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در تغییر وضعیت.');
    }
  };

  const handleToggleUserRole = async (u) => {
    setError(null);
    const nextRole = u.role === 'admin' ? 'user' : 'admin';
    try {
      await updateUser(u.id, { role: nextRole });
      showNotice(`نقش ${u.username} تغییر یافت.`);
      await loadAdminData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در تغییر نقش.');
    }
  };

  const handleUnlockUser = async (u) => {
    setError(null);
    try {
      await updateUser(u.id, { unlock: true });
      showNotice(`قفل حساب ${u.username} باز شد.`);
      await loadAdminData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در رفع قفل.');
    }
  };

  const handleResetUserPw = async (e) => {
    e.preventDefault();
    if (!resetTargetId || !resetNewPw) return;
    setError(null);
    try {
      await resetUserPassword(resetTargetId, resetNewPw);
      setResetTargetId(null);
      setResetNewPw('');
      showNotice('رمز عبور کاربر بازنشانی و نشست‌های قبلی ابطال شد.');
      await loadAdminData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در بازنشانی رمز.');
    }
  };

  const handleDeleteUser = async (id) => {
    setError(null);
    try {
      await deleteUser(id);
      setConfirmDeleteUserId(null);
      showNotice('کاربر حذف شد.');
      await loadAdminData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در حذف کاربر.');
    }
  };

  const handleDownloadDbBackup = async () => {
    if (!isAdmin || downloadingDbBackup) return;
    setDownloadingDbBackup(true);
    setError(null);
    try {
      const { filename } = await downloadAdminDbBackup();
      showNotice(`فایل بکاپ (${filename}) با موفقیت دانلود شد.`);
    } catch (err) {
      setError(err?.message || 'خطا در تهیه و دانلود بکاپ دیتابیس.');
    } finally {
      setDownloadingDbBackup(false);
    }
  };

  // --- Handlers: App Release & Versioning ---
  const handleSaveRelease = async (e) => {
    e.preventDefault();
    if (!isAdmin || savingRelease) return;
    setSavingRelease(true);
    setError(null);
    try {
      const updated = await updateAppRelease({
        latest_version: relVersion.trim(),
        version_code: Number(relCode) || APP_VERSION_CODE,
        min_supported_version: relMinVersion.trim() || null,
        download_url: relDownloadUrl.trim() || null,
        release_notes: relNotes.trim(),
      });
      applyReleaseState(updated);
      showNotice('اطلاعات نسخه جدید ثبت و به همه کاربران اطلاع‌رسانی شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ذخیره اطلاعات نسخه.');
    } finally {
      setSavingRelease(false);
    }
  };

  const handleUploadApk = async () => {
    if (!isAdmin || !apkFile || uploadingApk) return;
    const controller = new AbortController();
    apkAbortRef.current = controller;
    setUploadingApk(true);
    setApkProgress({ percent: 0, loaded: 0, total: apkFile.size || 0, chunkIndex: 0, totalChunks: 0, retrying: false });
    setError(null);
    try {
      const updated = await uploadAndroidApk(apkFile, {
        signal: controller.signal,
        onProgress: (p) => setApkProgress(p),
      });
      applyReleaseState(updated);
      setApkFile(null);
      if (apkInputRef.current) apkInputRef.current.value = '';
      showNotice('فایل APK با موفقیت آپلود شد و لینک دانلود مستقیم فعال است.');
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
        showNotice('آپلود فایل APK لغو شد.');
      } else {
        setError(err.response?.data?.detail || err?.message || 'خطا در آپلود فایل APK.');
      }
    } finally {
      apkAbortRef.current = null;
      setUploadingApk(false);
      setApkProgress({ percent: 0, loaded: 0, total: 0, chunkIndex: 0, totalChunks: 0, retrying: false });
    }
  };

  const handleCancelApkUpload = () => {
    if (apkAbortRef.current) {
      apkAbortRef.current.abort();
      apkAbortRef.current = null;
    }
  };

  const handleDeleteApk = async () => {
    if (!isAdmin || deletingApk) return;
    setDeletingApk(true);
    setError(null);
    try {
      const updated = await deleteUploadedApk();
      applyReleaseState(updated);
      showNotice('فایل APK از سرور حذف شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در حذف فایل APK.');
    } finally {
      setDeletingApk(false);
    }
  };

  const handleCopyApkLink = async () => {
    const dl = releaseInfo?.android?.download_url;
    if (!dl) return;
    const fullUrl = resolvePublicServerUrl(dl);
    await copyToClipboard(fullUrl);
    setCopiedApkLink(true);
    showNotice('لینک دانلود نسخه اندروید در کلیپ‌بورد کپی شد.');
    setTimeout(() => setCopiedApkLink(false), 1800);
  };

  // --- Handlers: In-App Android Update (All Users) ---
  const installedVerName =
    nativeInstalledInfo?.versionName &&
    isVersionNewer(nativeInstalledInfo.versionName, APP_VERSION)
      ? nativeInstalledInfo.versionName
      : APP_VERSION;
  const installedVerCode = Math.max(Number(nativeInstalledInfo?.versionCode || 0), APP_VERSION_CODE);
  const latestAndroidMeta = appUpdateData?.android || null;
  const latestAndroidVer = latestAndroidMeta?.latest_version || appUpdateData?.server_version || APP_VERSION;
  const latestAndroidCode = Number(latestAndroidMeta?.version_code || appUpdateData?.server_version_code || APP_VERSION_CODE);
  const latestAndroidUrl = latestAndroidMeta?.download_url
    ? resolvePublicServerUrl(latestAndroidMeta.download_url)
    : null;
  const hasNewAndroidUpdate = Boolean(
    appUpdateData &&
      (isVersionNewer(latestAndroidVer, installedVerName) || latestAndroidCode > installedVerCode)
  );

  const handleStartInAppUpdate = async () => {
    if (!latestAndroidUrl || appDlState === 'downloading') return;
    setAppDlError(null);
    setAppDlState('downloading');
    setAppDlProgress({
      percent: 0,
      downloadedBytes: 0,
      totalBytes: latestAndroidMeta?.apk_file_size || 0,
    });
    try {
      const bustSep = latestAndroidUrl.includes('?') ? '&' : '?';
      const cacheBustedUrl = `${latestAndroidUrl}${bustSep}vc=${latestAndroidCode}&t=${Date.now()}`;
      const res = await downloadAndInstallNativeApk({
        url: cacheBustedUrl,
        filename: latestAndroidMeta?.apk_filename || `BlackBook-CRM-v${latestAndroidVer}.apk`,
        onProgress: (p) => {
          setAppDlProgress({
            percent: p.percent >= 0 ? p.percent : 0,
            downloadedBytes: p.downloadedBytes || 0,
            totalBytes: p.totalBytes || latestAndroidMeta?.apk_file_size || 0,
          });
        },
      });
      if (res?.status === 'permission_required') {
        setAppDlState('permission_required');
      } else if (res?.status === 'installing') {
        setAppDlState('installing');
        showNotice('پنجره بروزرسانی اندروید باز شد.');
      } else if (res?.status === 'canceled') {
        setAppDlState('idle');
      }
    } catch (err) {
      setAppDlError(err?.message || 'خطا در دانلود فایل آپدیت.');
      setAppDlState('error');
    }
  };

  const handleCancelInAppUpdate = async () => {
    await cancelNativeApkDownload();
    setAppDlState('idle');
  };

  const handleOpenInstallPermSettings = async () => {
    try {
      await openNativeInstallPermissionSettings();
    } catch (err) {
      setAppDlError(err?.message || 'خطا در باز کردن تنظیمات مجوز نصب.');
    }
  };

  const handleInstallCachedApk = async () => {
    try {
      setAppDlError(null);
      const res = await installDownloadedNativeApk();
      if (res?.status === 'permission_required') {
        setAppDlState('permission_required');
      } else if (res?.status === 'installing') {
        setAppDlState('installing');
      }
    } catch (err) {
      setAppDlError(err?.message || 'خطا در اجرای نصب‌کننده اندروید.');
      setAppDlState('error');
    }
  };

  // --- Handlers: Google Office Sync ---
  const handleSaveGoogleConfig = async (e) => {
    e?.preventDefault();
    if (!gClientId.trim()) {
      setError('Client ID الزامی است.');
      return;
    }
    setLoadingGoogle(true);
    setError(null);
    try {
      await saveGoogleConfig({
        client_id: gClientId.trim(),
        client_secret: gClientSecret.trim() || null,
        redirect_uri: gRedirectUri.trim() || defaultCallbackUri,
      });
      setGClientSecret('');
      await loadGoogleSettings();
      if (onGoogleStatusChanged) onGoogleStatusChanged();
      showNotice('تنظیمات Google OAuth ذخیره شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ذخیره تنظیمات گوگل.');
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleStartGoogleOAuth = async () => {
    setLoadingGoogle(true);
    setError(null);
    try {
      if (gClientId.trim() && (gClientSecret.trim() || !googleStatus?.configured)) {
        await saveGoogleConfig({
          client_id: gClientId.trim(),
          client_secret: gClientSecret.trim() || null,
          redirect_uri: gRedirectUri.trim() || defaultCallbackUri,
        });
      }
      const { auth_url } = await fetchGoogleAuthUrl();
      window.location.assign(auth_url);
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ساخت لینک تایید گوگل.');
      setLoadingGoogle(false);
    }
  };

  const handleExchangeManualCode = async (e) => {
    e.preventDefault();
    if (!gManualCode.trim()) return;
    setLoadingGoogle(true);
    setError(null);
    try {
      await exchangeGoogleCode(gManualCode.trim());
      setGManualCode('');
      await loadGoogleSettings();
      if (onGoogleStatusChanged) onGoogleStatusChanged();
      showNotice('اتصال حساب گوگل شرکت برقرار شد و همگام‌سازی اولیه آغاز گردید.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در تایید کد گوگل.');
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleSyncGoogleCacheNow = async () => {
    setSyncingGoogleCache(true);
    setError(null);
    try {
      const res = await syncGoogleCache();
      await loadGoogleSettings();
      if (onGoogleStatusChanged) onGoogleStatusChanged();
      showNotice(`کش مخاطبین گوگل بروزرسانی شد (${res.total_cached} مخاطب در کش).`);
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در همگام‌سازی کش گوگل.');
    } finally {
      setSyncingGoogleCache(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setLoadingGoogle(true);
    setError(null);
    try {
      await disconnectGoogle();
      await loadGoogleSettings();
      if (onGoogleStatusChanged) onGoogleStatusChanged();
      showNotice('اتصال گوگل شرکت قطع شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در قطع اتصال گوگل.');
    } finally {
      setLoadingGoogle(false);
    }
  };

  // --- Handlers: Live Read-Only WhatsApp Sync ---
  const handleWaLiveConnect = async (mode = 'manual') => {
    if (!isAdmin || waActionBusy) return;
    setWaActionBusy(true);
    setError(null);
    try {
      await connectWaLive({ mode });
      await loadWaLiveStatus({ silent: true });
      showNotice(
        waLive?.has_session
          ? 'پل واتساپ به‌صورت دستی روشن شد و پس از زمان مقرر به‌طور خودکار خاموش می‌شود.'
          : 'اتصال پل واتساپ آغاز شد. کد QR ظرف چند ثانیه نمایش داده می‌شود.'
      );
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در شروع اتصال واتساپ.');
    } finally {
      setWaActionBusy(false);
    }
  };

  const handleWaLiveSyncNow = async () => {
    if (!isAdmin || waActionBusy) return;
    setWaActionBusy(true);
    setError(null);
    try {
      await syncNowWaLive();
      await loadWaLiveStatus({ silent: true });
      showNotice('سینک لحظه‌ای شروع شد؛ پس از دریافت پیام‌های جدید به‌صورت خودکار خاموش (خواب) می‌شود.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در شروع سینک لحظه‌ای.');
    } finally {
      setWaActionBusy(false);
    }
  };

  const handleWaLiveSleep = async () => {
    if (!isAdmin || waActionBusy) return;
    setWaActionBusy(true);
    setError(null);
    try {
      await sleepWaLive();
      await loadWaLiveStatus({ silent: true });
      showNotice('پل واتساپ خاموش شد (حالت خواب — سشن بدون نیاز به QR مجدد حفظ شد).');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در خاموش کردن پل واتساپ.');
    } finally {
      setWaActionBusy(false);
    }
  };

  const handleWaAddScheduleTime = () => {
    const t = String(waSchedNewTime || '').trim();
    if (!/^\d{2}:\d{2}$/.test(t)) return;
    if (!waSchedTimes.includes(t)) {
      setWaSchedTimes((prev) => [...prev, t].sort());
      setWaSchedDirty(true);
    }
  };

  const handleWaRemoveScheduleTime = (timeStr) => {
    setWaSchedTimes((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((item) => item !== timeStr);
    });
    setWaSchedDirty(true);
  };

  const handleWaSaveSchedule = async () => {
    if (!isAdmin || savingWaSchedule) return;
    setSavingWaSchedule(true);
    setError(null);
    try {
      await updateWaLiveSchedule({
        enabled: waSchedEnabled,
        times: waSchedTimes,
        duration_minutes: Math.max(2, Math.min(60, Number(waSchedDuration) || 5)),
        manual_auto_off_minutes: Math.max(5, Math.min(180, Number(waSchedManualAutoOff) || 15)),
      });
      setWaSchedDirty(false);
      await loadWaLiveStatus({ silent: true });
      showNotice('تنظیمات زمان‌بندی سینک واتساپ با موفقیت ذخیره شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ذخیره زمان‌بندی واتساپ.');
    } finally {
      setSavingWaSchedule(false);
    }
  };

  const handleWaLivePauseToggle = async () => {
    if (!isAdmin || waActionBusy || !waLive) return;
    setWaActionBusy(true);
    setError(null);
    try {
      const nextPaused = !waLive.paused;
      await pauseWaLive(nextPaused);
      await loadWaLiveStatus({ silent: true });
      showNotice(nextPaused ? 'دریافت پیام‌های واتساپ موقتاً متوقف شد.' : 'همگام‌سازی زنده واتساپ دوباره فعال شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در تغییر وضعیت همگام‌سازی.');
    } finally {
      setWaActionBusy(false);
    }
  };

  const handleWaLiveLogout = async () => {
    if (!isAdmin || waActionBusy) return;
    setWaActionBusy(true);
    setError(null);
    try {
      await logoutWaLive();
      setConfirmWaLogout(false);
      await loadWaLiveStatus({ silent: true });
      showNotice('اتصال واتساپ زنده با موفقیت قطع و نشست پاکسازی شد.');
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در قطع اتصال واتساپ.');
    } finally {
      setWaActionBusy(false);
    }
  };

  const handleImportGooglePhonebook = async () => {
    if (importingGooglePhonebook) return;
    setImportingGooglePhonebook(true);
    setError(null);
    setGoogleImportReport(null);
    try {
      const res = await importGoogleToPhonebook(refreshGoogleFirst);
      setGoogleImportReport(res);
      showNotice(
        `${(res.imported_new || 0).toLocaleString('fa-IR')} مخاطب جدید از گوشی (گوگل) به مخزن مخاطبین اضافه شد.`
      );
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در دریافت مخاطبین گوگل.');
    } finally {
      setImportingGooglePhonebook(false);
    }
  };

  const handleSyncPoolGoogleNames = async () => {
    if (syncingPoolNames) return;
    setSyncingPoolNames(true);
    setError(null);
    try {
      const res = await syncPoolGoogleNames();
      showNotice(
        `${(res.updated_count || 0).toLocaleString('fa-IR')} مخاطب بایگانی با اسامی گوگل تطبیق داده شد.`
      );
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در همگام‌سازی اسامی گوگل روی بایگانی.');
    } finally {
      setSyncingPoolNames(false);
    }
  };

  const handleRecomputePoolMetrics = async () => {
    if (recomputingPool) return;
    setRecomputingPool(true);
    setError(null);
    try {
      const res = await recomputePoolMetrics();
      showNotice(
        `دسته‌بندی و تاریخ‌های کلیدی برای ${(res.updated_count || 0).toLocaleString('fa-IR')} رکورد بازمحاسبه شد.`
      );
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در بازمحاسبه دسته‌بندی بایگانی.');
    } finally {
      setRecomputingPool(false);
    }
  };

  const handleResetWhatsAppPool = async () => {
    if (resettingPool) return;
    setResettingPool(true);
    setError(null);
    try {
      const res = await resetWhatsAppPool();
      setConfirmResetPool(false);
      showNotice(
        `${(res.deleted_businesses || 0).toLocaleString('fa-IR')} رکورد بایگانی واتساپ پاکسازی شد.`
      );
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در پاکسازی بایگانی واتساپ.');
    } finally {
      setResettingPool(false);
    }
  };

  const navTabs = [
    {
      key: 'profile',
      shortLabel: 'پروفایل',
      label: 'پروفایل و حساب',
      icon: User,
      activeCls: 'bg-blue-600/20 border-blue-500/45 text-blue-300',
      iconCls: 'text-blue-400',
    },
    {
      key: 'tools',
      shortLabel: 'ابزارها',
      label: 'ابزارها و خروجی',
      icon: Sparkles,
      activeCls: 'bg-violet-600/20 border-violet-500/45 text-violet-300',
      iconCls: 'text-violet-400',
    },
    {
      key: 'assets',
      shortLabel: 'قالب‌ها',
      label: 'قالب‌ها و فایل‌ها',
      icon: FolderOpen,
      activeCls: 'bg-emerald-600/20 border-emerald-500/45 text-emerald-300',
      iconCls: 'text-emerald-400',
    },
    {
      key: 'catalog',
      shortLabel: 'رادار لینک',
      label: 'کاتالوگ و رادار کلیک',
      icon: Globe,
      activeCls: 'bg-amber-500/20 border-amber-500/45 text-amber-300',
      iconCls: 'text-amber-400',
    },
    {
      key: 'google',
      shortLabel: 'گوگل',
      label: 'گوگل و مخاطبین',
      icon: Cloud,
      activeCls: 'bg-sky-600/20 border-sky-500/45 text-sky-300',
      iconCls: 'text-sky-400',
      dot: Boolean(googleStatus?.is_active),
    },
    {
      key: 'whatsapp',
      shortLabel: 'واتساپ',
      label: 'واتساپ و بایگانی',
      icon: MessageCircle,
      activeCls: 'bg-emerald-600/20 border-emerald-500/45 text-emerald-300',
      iconCls: 'text-emerald-400',
      pulseDot: waLive?.state === 'connected' && !waLive?.paused,
    },
    ...(isAdmin
      ? [
          {
            key: 'users',
            shortLabel: 'سیستم',
            label: 'مدیریت سیستم',
            icon: Shield,
            activeCls: 'bg-amber-500/20 border-amber-500/45 text-amber-300',
            iconCls: 'text-amber-400',
          },
        ]
      : []),
  ];

  return (
    <>
    <div
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="w-full sm:max-w-4xl h-[100dvh] sm:h-[88vh] rounded-none sm:rounded-2xl border-0 sm:border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 sm:px-5 py-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 rounded-xl bg-blue-600/15 border border-blue-500/30 text-blue-400 shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-bold text-zinc-100 text-sm truncate">تنظیمات و ابزارها</h2>
                <span className="text-[10px] font-mono text-zinc-500 shrink-0" dir="ltr">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-zinc-500 truncate">
                تنظیمات یکپارچه حساب، ابزارها، قالب‌ها، گوگل دفتر، واتساپ و بایگانی
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'light' ? 'تغییر به حالت تاریک' : 'تغییر به حالت روشن'}
                className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-amber-400 hover:bg-zinc-800 transition"
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg hover:bg-zinc-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Unified Master-Detail Split Body (Right Navigation Rail + Left Detail Content) */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Right Navigation Rail */}
          <nav className="w-[82px] sm:w-48 shrink-0 border-l border-zinc-800/80 bg-zinc-950/70 p-1.5 sm:p-2.5 space-y-1 overflow-y-auto">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.key);
                    setError(null);
                  }}
                  className={`relative w-full flex flex-col sm:flex-row items-center sm:justify-start justify-center gap-1 sm:gap-2.5 rounded-xl px-1.5 sm:px-3 py-2.5 text-[10px] sm:text-xs font-medium border transition ${
                    active
                      ? tab.activeCls
                      : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/90'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? tab.iconCls : 'text-zinc-500'}`} />
                  <span className="sm:hidden truncate max-w-full leading-tight">{tab.shortLabel}</span>
                  <span className="hidden sm:inline truncate">{tab.label}</span>
                  {tab.dot && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute top-1.5 left-1.5 sm:static sm:mr-auto" />
                  )}
                  {tab.pulseDot && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse absolute top-1.5 left-1.5 sm:static sm:mr-auto" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Left Content Pane */}
          <div className="flex-1 min-w-0 p-3 sm:p-5 overflow-y-auto overflow-x-hidden space-y-4 sm:space-y-5">
            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200">
                {notice}
              </div>
            )}

            {/* TAB 0: QUICK TOOLS & EXPORT */}
            {activeTab === 'tools' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-violet-400" />
                    ابزارهای سریع CRM
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {onOpenSmartCapture && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSmartCapture();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-violet-500/30 bg-violet-600/15 hover:bg-violet-600/25 px-3 py-2.5 text-xs text-violet-200 text-right transition"
                      >
                        <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
                        <span>دستیار هوشمند ثبت یادداشت</span>
                      </button>
                    )}
                    {onOpenQuickAdd && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenQuickAdd();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-blue-500/30 bg-blue-600/15 hover:bg-blue-600/25 px-3 py-2.5 text-xs text-blue-200 text-right transition"
                      >
                        <Plus className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>ثبت مشتری جدید</span>
                      </button>
                    )}
                    {onOpenTagModal && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenTagModal();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 px-3 py-2.5 text-xs text-zinc-200 text-right transition"
                      >
                        <Tag className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>مدیریت تگ‌ها</span>
                      </button>
                    )}
                    {onOpenImportModal && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenImportModal();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 px-3 py-2.5 text-xs text-zinc-200 text-right transition"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>ورود اطلاعات از اکسل / CSV</span>
                      </button>
                    )}
                    {onRefresh && (
                      <button
                        type="button"
                        disabled={isRefreshing}
                        onClick={() => {
                          onClose();
                          onRefresh();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 disabled:opacity-50 px-3 py-2.5 text-xs text-cyan-300 text-right transition"
                      >
                        <RefreshCw className={`w-4 h-4 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی اطلاعات برنامه</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                    <Download className="w-4 h-4 text-sky-400" />
                    خروجی گرفتن و بکاپ
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {onExportExcel && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onExportExcel();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 px-3 py-2.5 text-xs text-zinc-200 text-right transition"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>خروجی اکسل لیست فعلی (.xlsx)</span>
                      </button>
                    )}
                    {onExportVCards && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onExportVCards();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 px-3 py-2.5 text-xs text-zinc-200 text-right transition"
                      >
                        <Contact className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>خروجی مخاطبین لیست فعلی (.vcf)</span>
                      </button>
                    )}
                    {isAdmin && onDownloadBackup && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onDownloadBackup();
                        }}
                        className="flex items-center gap-2.5 rounded-xl border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/20 px-3 py-2.5 text-xs text-violet-200 text-right transition sm:col-span-2"
                      >
                        <HardDriveDownload className="w-4 h-4 text-violet-400 shrink-0" />
                        <span>دانلود بکاپ کامل سیستم (.zip)</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

          {/* TAB 1: MY PROFILE */}
          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-sm font-bold text-blue-300">
                    {(currentUser?.username || 'U').slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-xs font-mono text-zinc-100" dir="ltr">
                      {currentUser?.username}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {isAdmin ? 'مدیر سیستم (ادمین)' : 'کارشناس فروش / کاربر'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="text-[10px] font-mono px-2 py-0.5 rounded-md border border-zinc-700 bg-zinc-900 text-zinc-400"
                    dir="ltr"
                  >
                    v{APP_VERSION} ({isNativeApp() ? 'Android' : 'Web'})
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-md border ${
                      isAdmin
                        ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    {isAdmin ? 'دسترسی کامل' : 'دسترسی استاندارد'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">نام نمایشی (در پیام‌ها)</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثلاً: پارسا فلاح"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">سمت سازمانی</label>
                  <input
                    type="text"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="مثلاً: کارشناس فروش"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">شماره تماس شما</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={userPhone}
                    onChange={(e) => setUserPhone(e.target.value)}
                    placeholder="0912..."
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* vCard Naming Format */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-xs font-medium text-zinc-200">
                    فرمت نام‌گذاری هنگام ذخیره در مخاطبین (.vcf)
                  </label>
                  <button
                    type="button"
                    onClick={() => setVcardFormat(DEFAULT_VCARD_FORMAT)}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200"
                  >
                    بازگشت به پیش‌فرض
                  </button>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={vcardFormat}
                  onChange={(e) => setVcardFormat(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-zinc-500">متغیرها:</span>
                  {VCARD_PLACEHOLDERS.map((p) => (
                    <button
                      key={p.token}
                      type="button"
                      onClick={() =>
                        setVcardFormat((prev) =>
                          prev ? `${prev}${prev.endsWith(' ') ? '' : ' '}${p.token}` : p.token
                        )
                      }
                      className="rounded-md border border-zinc-700 bg-zinc-900 hover:border-blue-500/50 px-1.5 py-0.5 text-[10px] text-blue-300 transition"
                    >
                      + {p.label}
                    </button>
                  ))}
                </div>
                <div className="text-[11px] text-zinc-400 bg-zinc-900/90 border border-zinc-800 rounded-lg px-3 py-2">
                  پیش‌نمایش نمونه: <strong className="text-emerald-300">{vcardPreview}</strong>
                </div>
              </div>

              {/* Google Contact Suffix */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-xs font-medium text-zinc-200">
                    پسوند نام مخاطب در گوگل (مثلاً F یا P)
                  </label>
                  <span className="text-[10px] text-zinc-500">برای تشخیص اینکه مخاطب را چه کسی ثبت کرده</span>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={20}
                  value={contactSuffix}
                  onChange={(e) => setContactSuffix(e.target.value)}
                  placeholder="مثلاً F یا P"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                />
                <div className="text-[11px] text-zinc-400 bg-zinc-900/90 border border-zinc-800 rounded-lg px-3 py-2">
                  پیش‌نمایش در گوگل کانتکتس دفتر:{' '}
                  <strong className="text-sky-300">
                    {`تاسیسات نمونه - علی رضایی${contactSuffix.trim() ? ` ${contactSuffix.trim()}` : ''}`}
                  </strong>
                </div>
              </div>

              {/* In-App Update Card (Android Native & Web APK Download) */}
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/15 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-emerald-400" />
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">
                        بروزرسانی اپلیکیشن اندروید
                      </div>
                      <div className="text-[11px] text-zinc-400" dir="ltr">
                        {isNativeApp()
                          ? `نصب‌شده: v${installedVerName} (Build ${installedVerCode})`
                          : `نسخه وب: v${APP_VERSION}`}
                        {appUpdateData ? ` • آخرین نسخه: v${latestAndroidVer} (Build ${latestAndroidCode})` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {appUpdateData && (
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-md border font-medium ${
                          hasNewAndroidUpdate
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                            : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                        }`}
                      >
                        {hasNewAndroidUpdate ? 'نسخه جدید موجود است' : 'به‌روز هستید'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={checkingAppUpdate || appDlState === 'downloading'}
                      onClick={() => checkLatestAppRelease({ silent: false })}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-emerald-500/40 px-2.5 py-1 text-[11px] text-zinc-200 disabled:opacity-40 transition"
                    >
                      <RefreshCw className={`w-3 h-3 ${checkingAppUpdate ? 'animate-spin' : ''}`} />
                      بررسی نسخه جدید
                    </button>
                  </div>
                </div>

                {latestAndroidMeta?.release_notes && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-[11px] text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-28 overflow-y-auto">
                    {latestAndroidMeta.release_notes}
                  </div>
                )}

                {appDlError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                    {appDlError}
                  </div>
                )}

                {isNativeApp() ? (
                  appDlState === 'downloading' ? (
                    <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-zinc-950/80 p-3">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-emerald-300 font-medium">
                          در حال دانلود نسخه v{latestAndroidVer}...
                        </span>
                        <span className="font-mono text-emerald-200" dir="ltr">
                          {appDlProgress.percent}%
                          {appDlProgress.totalBytes > 0
                            ? ` (${formatFileSize(appDlProgress.downloadedBytes)} / ${formatFileSize(appDlProgress.totalBytes)})`
                            : ''}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-teal-400 transition-all duration-200"
                          style={{ width: `${Math.max(4, appDlProgress.percent)}%` }}
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleCancelInAppUpdate}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300"
                        >
                          <X className="w-3 h-3" />
                          لغو دانلود
                        </button>
                      </div>
                    </div>
                  ) : appDlState === 'permission_required' ? (
                    <div className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[11px] text-amber-200">
                      <p className="leading-relaxed">
                        فایل نسخه جدید دانلود شد. برای نصب مستقیم داخل برنامه، یک بار مجوز «نصب برنامه‌های ناشناس» را برای BlackBook CRM فعال کنید و برگردید.
                      </p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={handleOpenInstallPermSettings}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3.5 py-2 text-xs font-bold text-zinc-950 transition"
                        >
                          باز کردن تنظیمات مجوز
                        </button>
                        <button
                          type="button"
                          onClick={handleInstallCachedApk}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 px-3.5 py-2 text-xs font-medium text-emerald-200 transition"
                        >
                          نصب نسخه دانلودشده
                        </button>
                      </div>
                    </div>
                  ) : latestAndroidUrl ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleStartInAppUpdate}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                          hasNewAndroidUpdate
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                            : 'border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
                        }`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        {hasNewAndroidUpdate
                          ? `دانلود و نصب نسخه v${latestAndroidVer}`
                          : `دانلود مجدد نسخه v${latestAndroidVer}`}
                        {latestAndroidMeta?.apk_file_size
                          ? ` (${formatFileSize(latestAndroidMeta.apk_file_size)})`
                          : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => openExternalUrlNativeOrWeb(latestAndroidUrl)}
                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-900 hover:border-zinc-600 px-3 py-2 text-[11px] text-zinc-300 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        دانلود با مرورگر
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-zinc-500">
                      هنوز فایل APK جدیدی روی سرور منتشر نشده است.
                    </div>
                  )
                ) : latestAndroidUrl ? (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] text-zinc-400">
                      {latestAndroidMeta?.updated_at
                        ? `آخرین انتشار: ${formatPersianDate(latestAndroidMeta.updated_at)}`
                        : 'آماده دانلود مستقیم برای گوشی اندروید'}
                    </span>
                    <a
                      href={latestAndroidUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-medium text-white transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      دانلود نسخه اندروید v{latestAndroidVer}
                      {latestAndroidMeta?.apk_file_size
                        ? ` (${formatFileSize(latestAndroidMeta.apk_file_size)})`
                        : ''}
                    </a>
                  </div>
                ) : (
                  <div className="text-[11px] text-zinc-500">
                    هنوز فایل APK اندروید روی سرور منتشر نشده است.
                  </div>
                )}
              </div>

              {chatNotifStatus !== 'unsupported' && (
                <div className="rounded-2xl border border-blue-500/30 bg-blue-950/15 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      {chatNotifStatus === 'granted' && !chatNotifMuted ? (
                        <Bell className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <BellOff className="w-4 h-4 text-amber-400" />
                      )}
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">
                          اعلان چت تیمی (وب و گوشی)
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          نمایش نوتیفیکیشن هنگام دریافت پیام جدید از همکاران
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-md border font-medium ${
                        chatNotifStatus === 'granted' && !chatNotifMuted
                          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                          : chatNotifStatus === 'denied'
                          ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                          : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                      }`}
                    >
                      {chatNotifStatus === 'granted' && !chatNotifMuted
                        ? 'فعال ✓'
                        : chatNotifStatus === 'granted' && chatNotifMuted
                        ? 'بی‌صدا'
                        : chatNotifStatus === 'denied'
                        ? 'مسدود در تنظیمات دستگاه'
                        : 'نیاز به فعال‌سازی'}
                    </span>
                  </div>

                  {chatNotifMsg && (
                    <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-[11px] text-blue-100">
                      {chatNotifMsg}
                    </div>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleToggleSettingsChatNotif}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                        chatNotifStatus === 'granted' && !chatNotifMuted
                          ? 'border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200'
                          : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                    >
                      {chatNotifStatus === 'granted' && !chatNotifMuted ? (
                        <>
                          <BellOff className="w-3.5 h-3.5" />
                          بی‌صدا کردن اعلان
                        </>
                      ) : (
                        <>
                          <Bell className="w-3.5 h-3.5" />
                          {chatNotifStatus === 'granted' ? 'فعال‌سازی مجدد اعلان' : 'فعال‌سازی اعلان چت'}
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={chatNotifTesting}
                      onClick={handleSendTestChatNotif}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-emerald-200 transition"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      {chatNotifTesting ? 'در حال ارسال...' : 'ارسال اعلان آزمایشی'}
                    </button>

                    {isNativeApp() && (
                      <button
                        type="button"
                        onClick={() => openNativeChatNotificationSettings()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        تنظیمات اعلان گوشی
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isMobileCaptureSupported() && (
                <div className="rounded-2xl border border-cyan-500/30 bg-cyan-950/15 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <MessageSquareText className="w-4 h-4 text-cyan-400" />
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">
                          ثبت خودکار تاریخچه پیامک و واتساپ (روی گوشی)
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          پیام‌های مشتریان را از اعلان واتساپ و پیامک گوشی می‌خواند و در هیستوری پرونده ثبت می‌کند
                        </div>
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs text-zinc-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={mcEnabled}
                        onChange={(e) => handleToggleMobileCapture(e.target.checked)}
                        className="rounded border-cyan-500/60 bg-zinc-950 text-cyan-500"
                      />
                      <span>{mcEnabled ? 'فعال' : 'غیرفعال'}</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-zinc-200">اعلان‌های واتساپ و پیامک</div>
                        <div className={mcStatus?.notificationAccessGranted ? 'text-emerald-400' : 'text-amber-300'}>
                          {mcStatus?.notificationAccessGranted ? 'دسترسی فعال است ✓' : 'نیاز به فعال‌سازی در تنظیمات'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleOpenNotifAccess}
                        className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 shrink-0"
                      >
                        {mcStatus?.notificationAccessGranted ? 'تنظیمات' : 'فعال‌سازی'}
                      </button>
                    </div>

                    <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-zinc-200">پیامک‌های ارسالی و دریافتی</div>
                        <div className={mcStatus?.smsPermissionGranted ? 'text-emerald-400' : 'text-amber-300'}>
                          {mcStatus?.smsPermissionGranted ? 'دسترسی فعال است ✓' : 'نیاز به مجوز خواندن پیامک'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRequestSmsPerm}
                        className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 shrink-0"
                      >
                        {mcStatus?.smsPermissionGranted ? 'تاییدشده ✓' : 'اعطای مجوز'}
                      </button>
                    </div>
                  </div>

                  {mcResultMsg && (
                    <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-100">
                      {mcResultMsg}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10.5px] text-zinc-400">
                      فقط پیام‌هایی که شماره یا نامشان در CRM ثبت باشد ذخیره می‌شوند (چت‌های شخصی ذخیره نمی‌شوند).
                    </span>
                    <button
                      type="button"
                      disabled={mcSyncing}
                      onClick={handleSyncMobileCaptureNow}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white transition"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${mcSyncing ? 'animate-spin' : ''}`} />
                      {mcSyncing ? 'در حال همگام‌سازی...' : 'همگام‌سازی فوری پیامک‌ها و اعلان‌ها'}
                    </button>
                  </div>
                </div>
              )}

              {isNativeApp() && (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="text-xs font-medium text-zinc-200">
                      آدرس سرور اپلیکیشن موبایل
                    </label>
                    <span className="text-[10px] text-zinc-500">تغییر به https://crm.example.com بدون نیاز به آپدیت APK</span>
                  </div>
                  <input
                    type="url"
                    dir="ltr"
                    value={nativeServerUrl}
                    onChange={(e) => setNativeServerUrl(e.target.value)}
                    placeholder="https://crm.example.com"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}

              {/* Password Change Collapsible */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowPasswordSection((s) => !s)}
                  className="w-full flex items-center justify-between text-xs font-medium text-zinc-200"
                >
                  <span className="inline-flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-amber-400" />
                    تغییر رمز عبور حساب من
                  </span>
                  <span className="text-[11px] text-blue-400">
                    {showPasswordSection ? 'بستن' : 'تغییر رمز'}
                  </span>
                </button>

                {showPasswordSection && (
                  <div className="space-y-3 pt-2 border-t border-zinc-800">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">رمز عبور فعلی</label>
                        <input
                          type={showPwChars ? 'text' : 'password'}
                          dir="ltr"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">رمز جدید (حداقل ۸ کاراکتر)</label>
                        <input
                          type={showPwChars ? 'text' : 'password'}
                          dir="ltr"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">تکرار رمز جدید</label>
                        <input
                          type={showPwChars ? 'text' : 'password'}
                          dir="ltr"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPwChars((s) => !s)}
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                    >
                      {showPwChars ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showPwChars ? 'مخفی کردن رمزها' : 'نمایش رمزها'}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-5 py-2 text-xs font-medium text-white transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingProfile ? 'در حال ذخیره...' : 'ذخیره تنظیمات پروفایل'}
                </button>
              </div>

              {/* Account, Appearance & App Actions */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-3">
                <div className="text-xs font-semibold text-zinc-300">ظاهر برنامه و حساب کاربری</div>

                {/* UI Version Switcher (Soft Minimal vs Classic) */}
                {onChangeUiMode && (
                  <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                        <LayoutTemplate className="w-4 h-4 text-blue-400 shrink-0" />
                        نسخه طراحی رابط کاربری
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 font-medium">
                        {uiMode === 'soft' ? 'نسخه جدید (مینیمال نرم)' : 'نسخه قدیمی (کلاسیک)'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onChangeUiMode('soft');
                          showNotice('رابط کاربری به نسخه جدید (مینیمال نرم) تغییر کرد.');
                        }}
                        className={`text-right rounded-xl border p-2.5 transition space-y-1 ${
                          uiMode === 'soft'
                            ? 'border-blue-500/60 bg-blue-500/12 ring-1 ring-blue-500/25'
                            : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-100">نسخه جدید (مینیمال نرم)</span>
                          {uiMode === 'soft' && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-blue-300">
                              <Check className="w-3.5 h-3.5" />
                              فعال
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          ناوبری خلوت‌تر، سطوح آرام‌تر، پروفایل دو‌ستونه با بج‌های کلیک‌پذیر و تب‌های موبایل
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onChangeUiMode('classic');
                          showNotice('رابط کاربری به نسخه قدیمی (کلاسیک) بازگشت.');
                        }}
                        className={`text-right rounded-xl border p-2.5 transition space-y-1 ${
                          uiMode === 'classic'
                            ? 'border-blue-500/60 bg-blue-500/12 ring-1 ring-blue-500/25'
                            : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-100">نسخه قدیمی (کلاسیک)</span>
                          {uiMode === 'classic' && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-blue-300">
                              <Check className="w-3.5 h-3.5" />
                              فعال
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          چیدمان اولیه با سایدبار کامل، نوار ۶تایی پایین موبایل و فرم‌های یکجا
                        </p>
                      </button>
                    </div>
                  </div>
                )}

                {/* Local PIN Lock Settings (Telegram-style, enforced in Soft Minimal UI) */}
                {currentUser?.id && (onOpenPinChange || onLockApp) && (
                  <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                        <Lock className="w-4 h-4 text-blue-400 shrink-0" />
                        قفل پین محلی (شبیه تلگرام)
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-300 border border-emerald-500/25 font-medium">
                        {hasLocalPin(currentUser.id) ? 'فعال روی این دستگاه' : 'تنظیم نشده'}
                      </span>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="text-[11px] text-zinc-400 shrink-0">قفل خودکار:</span>
                        <select
                          value={pinTimeoutSec}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            setPinTimeoutSecState(nextVal);
                            setPinTimeoutSec(currentUser.id, nextVal);
                            showNotice('زمان قفل خودکار ذخیره شد.');
                          }}
                          className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                        >
                          {PIN_TIMEOUT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenPinChange && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenPinChange();
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-zinc-700/80 bg-zinc-950 hover:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-blue-400" />
                            {hasLocalPin(currentUser.id) ? 'تغییر پین' : 'تنظیم پین'}
                          </button>
                        )}
                        {onLockApp && hasLocalPin(currentUser.id) && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onLockApp();
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-blue-500/35 bg-blue-500/15 hover:bg-blue-500/25 px-3 py-1.5 text-xs font-medium text-blue-300 transition"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            قفل الان
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {onToggleTheme && (
                    <button
                      type="button"
                      onClick={onToggleTheme}
                      className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 px-3 py-2.5 text-xs text-zinc-200 transition"
                    >
                      <span className="inline-flex items-center gap-2">
                        {theme === 'light' ? (
                          <Moon className="w-4 h-4 text-amber-400 shrink-0" />
                        ) : (
                          <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                        <span>{theme === 'light' ? 'تغییر به حالت تاریک' : 'تغییر به حالت روشن'}</span>
                      </span>
                      <span className="text-[10px] text-zinc-400">
                        {theme === 'light' ? 'روشن' : 'تاریک'}
                      </span>
                    </button>
                  )}
                  {canInstallPwa && onInstallPwa && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onInstallPwa();
                      }}
                      className="flex items-center gap-2 rounded-xl border border-blue-500/35 bg-blue-500/15 hover:bg-blue-500/25 px-3 py-2.5 text-xs font-medium text-blue-200 transition"
                    >
                      <Smartphone className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>نصب اپلیکیشن روی گوشی</span>
                    </button>
                  )}
                  {onLogout && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onLogout();
                      }}
                      className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2.5 text-xs font-medium text-rose-300 transition"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>خروج از حساب کاربری</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          )}

          {/* TAB 2: TEMPLATES & CATALOG LIBRARY */}
          {activeTab === 'assets' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAssetSubTab('catalogs')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs border transition ${
                    assetSubTab === 'catalogs'
                      ? 'border-blue-500/40 bg-blue-500/15 text-blue-300 font-medium'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  کتابخانه کاتالوگ‌ها و فایل‌ها ({catalogFiles.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAssetSubTab('templates')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs border transition ${
                    assetSubTab === 'templates'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 font-medium'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <MessageSquareText className="w-3.5 h-3.5" />
                  قالب‌های پیام ({templates.length})
                </button>
              </div>

              {assetSubTab === 'catalogs' ? (
                <div className="space-y-4">
                  <form
                    onSubmit={handleUploadCatalog}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-4 space-y-3"
                  >
                    <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-blue-400" />
                      آپلود فایل یا کاتالوگ جدید (PDF، تصویر یا اکسل تا ۵۰ مگابایت)
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        placeholder="عنوان فایل (مثلاً: کاتالوگ پمپ‌های ۱۴۰۵)"
                        value={uploadTitle}
                        onChange={(e) => setUploadTitle(e.target.value)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        ref={catalogFileInputRef}
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx"
                        disabled={uploadingFile}
                        onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 disabled:opacity-50 file:ml-2 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-2.5 file:py-1 file:text-[11px] file:text-zinc-200"
                      />
                    </div>

                    {uploadFile && !uploadingFile && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-[11px] text-zinc-300">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          <span className="truncate" dir="ltr">{uploadFile.name}</span>
                          <span className="text-zinc-500 shrink-0">• {formatFileSize(uploadFile.size)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={clearSelectedCatalogFile}
                          title="حذف فایل انتخاب‌شده"
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 shrink-0 transition"
                        >
                          <X className="w-3 h-3" />
                          پاک کردن
                        </button>
                      </div>
                    )}

                    {uploadingFile && (
                      <div className="rounded-xl border border-blue-500/35 bg-blue-500/10 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-medium text-blue-200">
                            {uploadProgress.percent >= 100
                              ? 'در حال سرهم‌سازی و ذخیره نهایی روی سرور...'
                              : uploadProgress.retrying
                              ? `تلاش مجدد خودکار (تکه ${uploadProgress.chunkIndex} از ${uploadProgress.totalChunks})...`
                              : uploadProgress.totalChunks > 1
                              ? `در حال آپلود تکه‌ای (${uploadProgress.chunkIndex} از ${uploadProgress.totalChunks})...`
                              : 'در حال آپلود فایل...'}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-blue-300 font-semibold" dir="ltr">
                              {uploadProgress.percent}%
                            </span>
                            {uploadProgress.total > 0 && (
                              <span className="text-zinc-400" dir="ltr">
                                ({formatFileSize(uploadProgress.loaded)} / {formatFileSize(uploadProgress.total)})
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${
                              uploadProgress.percent >= 100
                                ? 'bg-emerald-500 animate-pulse'
                                : 'bg-gradient-to-l from-blue-500 to-cyan-400'
                            }`}
                            style={{ width: `${Math.max(4, uploadProgress.percent)}%` }}
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={handleCancelCatalogUpload}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-[11px] text-rose-300 transition"
                          >
                            <X className="w-3 h-3" />
                            لغو آپلود
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={uploadingFile || !uploadTitle.trim() || !uploadFile}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingFile ? `در حال آپلود (${uploadProgress.percent}%)...` : 'آپلود در کتابخانه'}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2">
                    {catalogFiles.length === 0 ? (
                      <p className="text-xs text-zinc-500 text-center py-6">
                        هنوز کاتالوگ یا فایلی آپلود نشده است.
                      </p>
                    ) : (
                      catalogFiles.map((f) => {
                        const isImg = f.mime_type?.startsWith('image/');
                        const publicUrl = getPublicFileShareUrl(f.share_token);
                        const canDelete = isAdmin || f.uploaded_by === currentUser?.id;
                        return (
                          <div
                            key={f.id}
                            className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 flex items-center justify-between gap-3 flex-wrap"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-blue-400 shrink-0">
                                {isImg ? <ImageIcon className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-zinc-100 truncate">{f.title}</div>
                                <div className="text-[11px] text-zinc-500 flex items-center gap-2 flex-wrap">
                                  <span className="truncate max-w-[180px]" dir="ltr">{f.filename}</span>
                                  <span>• {formatFileSize(f.file_size)}</span>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopyPublicLink(f)}
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-300 transition"
                              >
                                {copiedFileId === f.id ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                کپی لینک
                              </button>
                              <a
                                href={publicUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="باز کردن فایل"
                                className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-blue-300 transition"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                              {canDelete && (
                                confirmDeleteFileId === f.id ? (
                                  <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2 py-1">
                                    <button
                                      type="button"
                                      disabled={deletingFileId === f.id}
                                      onClick={() => handleDeleteCatalog(f.id)}
                                      className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 disabled:opacity-50"
                                    >
                                      {deletingFileId === f.id ? 'در حال حذف...' : 'حذف قطعی؟'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingFileId === f.id}
                                      onClick={() => setConfirmDeleteFileId(null)}
                                      className="text-zinc-400 hover:text-zinc-200 p-0.5"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteFileId(f.id)}
                                    title="حذف فایل از کتابخانه"
                                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 hover:border-rose-500/40 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-400 hover:text-rose-400 transition"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>حذف</span>
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <form
                    onSubmit={handleSaveTemplate}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                        {editingTplId ? <Edit3 className="w-3.5 h-3.5 text-amber-400" /> : <Plus className="w-3.5 h-3.5 text-blue-400" />}
                        {editingTplId ? 'ویرایش قالب پیام' : 'ساخت قالب جدید'}
                      </h3>
                      {editingTplId && (
                        <button type="button" onClick={resetTplForm} className="text-[11px] text-zinc-400 hover:text-zinc-200">
                          انصراف
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        placeholder="عنوان قالب"
                        value={tplTitle}
                        onChange={(e) => setTplTitle(e.target.value)}
                        className="sm:col-span-2 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                      <select
                        value={tplCategory}
                        onChange={(e) => setTplCategory(e.target.value)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      >
                        {Object.entries(TEMPLATE_CATEGORIES).map(([k, cfg]) => (
                          <option key={k} value={k}>
                            {cfg.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="flex items-center gap-1 flex-wrap mb-1.5">
                        <span className="text-[10px] text-zinc-500">درج متغیر:</span>
                        {TEMPLATE_PLACEHOLDERS.map((p) => (
                          <button
                            key={p.token}
                            type="button"
                            onClick={() =>
                              setTplBody((prev) =>
                                prev ? `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${p.token}` : p.token
                              )
                            }
                            className="rounded-md border border-zinc-700 bg-zinc-900 hover:border-blue-500/50 px-1.5 py-0.5 text-[10px] text-blue-300 transition"
                          >
                            + {p.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={3}
                        value={tplBody}
                        onChange={(e) => setTplBody(e.target.value)}
                        placeholder="سلام {contact_name} عزیز..."
                        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-xs text-zinc-100 leading-6 focus:border-blue-500 focus:outline-none resize-none"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      {isAdmin && !editingTplId ? (
                        <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={tplShared}
                            onChange={(e) => setTplShared(e.target.checked)}
                            className="rounded border-zinc-700 bg-zinc-900 text-blue-600 focus:ring-0"
                          />
                          اشتراک‌گذاری برای همه کاربران (عمومی)
                        </label>
                      ) : (
                        <span />
                      )}
                      <button
                        type="submit"
                        disabled={savingTpl || !tplTitle.trim() || !tplBody.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingTpl ? 'در حال ذخیره...' : editingTplId ? 'بروزرسانی قالب' : 'ذخیره قالب'}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2">
                    {templates.map((tpl) => {
                      const cat = TEMPLATE_CATEGORIES[tpl.category] || TEMPLATE_CATEGORIES.general;
                      return (
                        <div key={tpl.id} className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold text-zinc-100">{tpl.title}</span>
                              <span className={`text-[10px] px-2 py-0.5 rounded-md border ${cat.cls}`}>{cat.label}</span>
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
                            {canModifyTpl(tpl) && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTplId(tpl.id);
                                    setTplTitle(tpl.title);
                                    setTplCategory(tpl.category || 'general');
                                    setTplBody(tpl.body);
                                  }}
                                  className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-blue-300"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTemplate(tpl.id)}
                                  className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-rose-400"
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
                </div>
              )}
            </div>
          )}

          {/* TAB: INTERACTIVE CATALOG MINI-SITE & CLICK RADAR */}
          {activeTab === 'catalog' && (
            <CatalogRadarPanel
              catalogFiles={catalogFiles}
              onSelectBusiness={onSelectBusiness}
              onCloseSettings={onClose}
            />
          )}

          {/* TAB 3: ADMIN USER MANAGEMENT & DB BACKUP */}
          {activeTab === 'users' && isAdmin && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-violet-500/30 bg-violet-950/15 p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-300 shrink-0">
                    <HardDriveDownload className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-zinc-100">بکاپ‌گیری فوری دیتابیس (PostgreSQL)</h3>
                    <p className="text-[11px] text-zinc-400">
                      تهیه فایل فشرده <span className="font-mono" dir="ltr">.sql.gz</span> مستقیم از دیتابیس سرور (فقط ادمین)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadDbBackup}
                  disabled={downloadingDbBackup}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white shadow-sm transition"
                >
                  <HardDriveDownload className={`w-3.5 h-3.5 ${downloadingDbBackup ? 'animate-pulse' : ''}`} />
                  {downloadingDbBackup ? 'در حال تهیه بکاپ...' : 'دانلود بکاپ فوری دیتابیس'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminSubTab('users')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs border transition ${
                      adminSubTab === 'users'
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 font-medium'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    کاربران ({users.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminSubTab('logs')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs border transition ${
                      adminSubTab === 'logs'
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 font-medium'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    لاگ‌های امنیتی
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminSubTab('release')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs border transition ${
                      adminSubTab === 'release'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 font-medium'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    نسخه و آپدیت اپ
                  </button>
                </div>
                <button
                  type="button"
                  onClick={loadAdminData}
                  disabled={loadingAdmin}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingAdmin ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {adminSubTab === 'users' ? (
                <>
                  <form
                    onSubmit={handleCreateUser}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-4 space-y-3"
                  >
                    <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <UserPlus className="w-4 h-4 text-blue-400" />
                      تعریف کاربر جدید
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="نام کاربری انگلیسی (ali_rezaei)"
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 text-left font-mono focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        placeholder="نام و نام خانوادگی (اختیاری)"
                        value={newUserFullName}
                        onChange={(e) => setNewUserFullName(e.target.value)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="password"
                        dir="ltr"
                        placeholder="رمز عبور (حداقل ۸ کاراکتر)"
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                      />
                      <select
                        value={newUserRole}
                        onChange={(e) => setNewUserRole(e.target.value)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="user">کاربر عادی (فروش / پیگیری)</option>
                        <option value="admin">مدیر سیستم (ادمین)</option>
                      </select>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={creatingUser || !newUsername.trim() || newUserPassword.length < 8}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        {creatingUser ? 'در حال ساخت...' : 'ساخت کاربر'}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2">
                    {users.map((u) => {
                      const isSelf = currentUser?.id === u.id;
                      const isLocked = u.locked_until && new Date(u.locked_until) > new Date();
                      return (
                        <div key={u.id} className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-semibold font-mono text-zinc-100" dir="ltr">
                                  {u.username}
                                </span>
                                {u.full_name && <span className="text-xs text-zinc-400">({u.full_name})</span>}
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                    u.role === 'admin'
                                      ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                                      : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                  }`}
                                >
                                  {u.role === 'admin' ? 'ادمین' : 'کاربر'}
                                </span>
                                {!u.is_active && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300">
                                    غیرفعال
                                  </span>
                                )}
                                {isLocked && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-200">
                                    قفل‌شده
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-zinc-500 mt-0.5">
                                آخرین ورود: {u.last_login_at ? formatPersianDate(u.last_login_at) : 'هنوز وارد نشده'}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isLocked && (
                                <button
                                  type="button"
                                  onClick={() => handleUnlockUser(u)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/15 px-2 py-1 text-[11px] text-amber-300"
                                >
                                  <Unlock className="w-3 h-3" />
                                  رفع قفل
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTargetId(resetTargetId === u.id ? null : u.id);
                                  setResetNewPw('');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
                              >
                                <KeyRound className="w-3 h-3" />
                                رمز جدید
                              </button>
                              {!isSelf && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleUserRole(u)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
                                  >
                                    <Shield className="w-3 h-3" />
                                    {u.role === 'admin' ? 'کاربر کن' : 'ادمین کن'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleUserActive(u)}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                                      u.is_active
                                        ? 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-amber-300'
                                        : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                    }`}
                                  >
                                    {u.is_active ? <Ban className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                                    {u.is_active ? 'مسدود' : 'فعال'}
                                  </button>
                                  {confirmDeleteUserId === u.id ? (
                                    <div className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-0.5">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteUser(u.id)}
                                        className="text-[11px] text-rose-300 font-medium"
                                      >
                                        حذف؟
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteUserId(null)}
                                        className="text-zinc-400"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteUserId(u.id)}
                                      className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-rose-400"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          {resetTargetId === u.id && (
                            <form
                              onSubmit={handleResetUserPw}
                              className="flex items-center gap-2 pt-2 border-t border-zinc-800/80"
                            >
                              <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                              <input
                                type="password"
                                dir="ltr"
                                placeholder="رمز عبور جدید (حداقل ۸ کاراکتر)"
                                value={resetNewPw}
                                onChange={(e) => setResetNewPw(e.target.value)}
                                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={resetNewPw.length < 8}
                                className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3 py-1.5 text-xs font-medium text-white"
                              >
                                ثبت رمز
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : adminSubTab === 'release' ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/15 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-emerald-400" />
                        <h3 className="text-xs font-semibold text-zinc-100">
                          نسخه‌بندی و انتشار آپدیت اندروید (APK)
                        </h3>
                      </div>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-zinc-900 border border-zinc-800 text-emerald-300" dir="ltr">
                        Server v{releaseInfo?.server_version || APP_VERSION} (code {releaseInfo?.server_version_code || APP_VERSION_CODE})
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      هر زمان نسخه جدیدی ثبت یا فایل APK آپلود کنید، کاربرانی که با نسخه قدیمی روی گوشی وارد شوند بلافاصله بنر و لینک دانلود مستقیم نسخه جدید را دریافت می‌کنند.
                    </p>
                  </div>

                  {/* Release Metadata Form */}
                  <form
                    onSubmit={handleSaveRelease}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">آخرین نسخه (versionName)</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={relVersion}
                          onChange={(e) => setRelVersion(e.target.value)}
                          placeholder="2.1.0"
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">کد عددی نسخه (versionCode)</label>
                        <input
                          type="number"
                          min={1}
                          dir="ltr"
                          value={relCode}
                          onChange={(e) => setRelCode(e.target.value)}
                          placeholder="3"
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">حداقل نسخه مجاز (اجباری — اختیاری)</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={relMinVersion}
                          onChange={(e) => setRelMinVersion(e.target.value)}
                          placeholder="مثلاً 2.0.0"
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        لینک دانلود خارجی (اختیاری — در صورت آپلود فایل APK زیر، لینک مستقیم سرور اولویت دارد)
                      </label>
                      <input
                        type="url"
                        dir="ltr"
                        value={relDownloadUrl}
                        onChange={(e) => setRelDownloadUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">یادداشت تغییرات این نسخه (Release Notes)</label>
                      <textarea
                        rows={3}
                        value={relNotes}
                        onChange={(e) => setRelNotes(e.target.value)}
                        placeholder="مثال: همگام‌سازی زنده، حذف چشمک صفحه، حفظ فیلترها در بازگشت و آپلود تکه‌ای کاتالوگ"
                        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-xs text-zinc-100 leading-relaxed focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingRelease || !relVersion.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingRelease ? 'در حال ذخیره...' : 'ذخیره و انتشار نسخه'}
                      </button>
                    </div>
                  </form>

                  {/* Direct APK Upload Box */}
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 text-blue-400" />
                        آپلود مستقیم فایل نصب اندروید (.apk تا ۱۲۰ مگابایت — تکه‌ای)
                      </h4>
                      {releaseInfo?.android?.download_url && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleCopyApkLink}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-zinc-600 px-2.5 py-1 text-[11px] text-zinc-200 transition"
                          >
                            {copiedApkLink ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            کپی لینک دانلود
                          </button>
                          <a
                            href={resolvePublicServerUrl(releaseInfo.android.download_url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1 text-[11px] text-emerald-200 transition"
                          >
                            <Download className="w-3 h-3" />
                            تست دانلود
                          </a>
                        </div>
                      )}
                    </div>

                    {releaseInfo?.android?.has_apk_file && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono text-emerald-200 truncate" dir="ltr">
                            {releaseInfo.android.apk_filename}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            حجم: {formatFileSize(releaseInfo.android.apk_file_size)}
                            {releaseInfo.android.updated_at ? ` • آپدیت: ${formatPersianDate(releaseInfo.android.updated_at)}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={deletingApk}
                          onClick={handleDeleteApk}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[11px] text-rose-300 shrink-0 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {deletingApk ? 'در حال حذف...' : 'حذف APK'}
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        ref={apkInputRef}
                        type="file"
                        accept=".apk,application/vnd.android.package-archive"
                        disabled={uploadingApk}
                        onChange={(e) => setApkFile(e.target.files?.[0] || null)}
                        className="flex-1 min-w-[200px] rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 disabled:opacity-50 file:ml-2 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-2.5 file:py-1 file:text-[11px] file:text-zinc-200"
                      />
                      <button
                        type="button"
                        disabled={!apkFile || uploadingApk}
                        onClick={handleUploadApk}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingApk ? `آپلود (${apkProgress.percent}%)...` : 'آپلود فایل APK'}
                      </button>
                    </div>

                    {uploadingApk && (
                      <div className="rounded-xl border border-blue-500/35 bg-blue-500/10 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-blue-200 font-medium">
                            {apkProgress.percent >= 100
                              ? 'در حال سرهم‌سازی و ثبت فایل APK...'
                              : apkProgress.retrying
                              ? `تلاش مجدد خودکار (تکه ${apkProgress.chunkIndex} از ${apkProgress.totalChunks})...`
                              : `در حال آپلود تکه ${apkProgress.chunkIndex} از ${apkProgress.totalChunks}...`}
                          </span>
                          <span className="font-mono text-blue-300 font-semibold" dir="ltr">
                            {apkProgress.percent}% ({formatFileSize(apkProgress.loaded)} / {formatFileSize(apkProgress.total)})
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                          <div
                            className="h-full rounded-full bg-gradient-to-l from-blue-500 to-cyan-400 transition-all duration-200"
                            style={{ width: `${Math.max(4, apkProgress.percent)}%` }}
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={handleCancelApkUpload}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300"
                          >
                            <X className="w-3 h-3" />
                            لغو آپلود
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {logs.map((log) => {
                    const cfg = ACTION_LABELS[log.action] || {
                      label: log.action,
                      cls: 'bg-zinc-800 text-zinc-300 border-zinc-700',
                    };
                    return (
                      <div
                        key={log.id}
                        className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-[10px] px-2 py-0.5 rounded-md border ${cfg.cls}`}>
                              {cfg.label}
                            </span>
                            {log.username && (
                              <span className="text-xs font-mono text-zinc-200" dir="ltr">
                                {log.username}
                              </span>
                            )}
                            {log.ip_address && (
                              <span className="text-[11px] font-mono text-zinc-500" dir="ltr">
                                {log.ip_address}
                              </span>
                            )}
                          </div>
                          {log.detail && <p className="text-xs text-zinc-400">{log.detail}</p>}
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0">
                          {formatPersianDate(log.created_at)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: GOOGLE OFFICE SYNC & PHONEBOOK */}
          {activeTab === 'google' && (
            <div className="space-y-4">
              {/* Merged Phonebook Google Import Card */}
              <div className="rounded-2xl border border-purple-500/30 bg-purple-500/10 p-3.5 sm:p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 rounded-xl bg-purple-500/20 border border-purple-500/35 text-purple-300 shrink-0">
                    <BookUser className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-zinc-100">
                      مخاطبین گوشی (گوگل دفتر)
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                      دریافت کل مخاطبین ذخیره‌شده در حساب گوگل دفتر به مخزن مخاطبین گوشی و تطبیق اسامی.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={importingGooglePhonebook}
                    onClick={handleImportGooglePhonebook}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-white shadow-md transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${importingGooglePhonebook ? 'animate-spin' : ''}`} />
                    {importingGooglePhonebook ? 'در حال دریافت مخاطبین...' : 'دریافت کل مخاطبین از گوشی (گوگل)'}
                  </button>

                  {googleStatus?.is_active && (
                    <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={refreshGoogleFirst}
                        onChange={(e) => setRefreshGoogleFirst(e.target.checked)}
                        className="rounded border-zinc-700 bg-zinc-950 text-purple-500 focus:ring-0"
                      />
                      همگام‌سازی تازه با سرور گوگل قبل از ورود
                    </label>
                  )}
                </div>

                {googleImportReport && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-emerald-200">
                    <span>کل مخاطبین: <strong>{(googleImportReport.total_google_contacts || 0).toLocaleString('fa-IR')}</strong></span>
                    <span>جدید: <strong>{(googleImportReport.imported_new || 0).toLocaleString('fa-IR')}</strong></span>
                    <span>تکراری: <strong>{(googleImportReport.already_in_crm || 0).toLocaleString('fa-IR')}</strong></span>
                    <span>دارای پسوند: <strong>{(googleImportReport.with_suffix || 0).toLocaleString('fa-IR')}</strong></span>
                  </div>
                )}
              </div>

              {/* Status Card */}
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  googleStatus?.is_active
                    ? 'border-emerald-500/35 bg-emerald-950/20'
                    : 'border-zinc-800 bg-zinc-950/75'
                }`}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`p-2 rounded-xl border ${
                        googleStatus?.is_active
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {googleStatus?.is_active ? <Cloud className="w-4 h-4" /> : <CloudOff className="w-4 h-4" />}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">
                        {googleStatus?.is_active ? 'حساب گوگل دفتر متصل است' : 'حساب گوگل دفتر هنوز متصل نشده'}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {googleStatus?.account_email
                          ? `ایمیل متصل: ${googleStatus.account_email}`
                          : 'پس از اتصال، مخاطبین به‌صورت مشترک با گوشی دفتر همگام می‌شوند.'}
                      </div>
                    </div>
                  </div>

                  {googleStatus?.is_active && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={syncingGoogleCache}
                        onClick={handleSyncGoogleCacheNow}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-40 px-3 py-1.5 text-xs font-medium text-sky-200 transition"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncingGoogleCache ? 'animate-spin' : ''}`} />
                        {syncingGoogleCache ? 'در حال بروزرسانی...' : 'بروزرسانی الان کش گوگل'}
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={loadingGoogle}
                          onClick={handleDisconnectGoogle}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 px-3 py-1.5 text-xs font-medium text-rose-200 transition"
                        >
                          <CloudOff className="w-3.5 h-3.5" />
                          قطع اتصال
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {googleStatus?.is_active && (
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-zinc-800/70 text-xs">
                    <div className="rounded-xl bg-zinc-950/80 border border-zinc-800/80 px-3 py-2">
                      <div className="text-[10px] text-zinc-500">تعداد مخاطبین کش‌شده دفتر</div>
                      <div className="font-bold text-emerald-300 mt-0.5">
                        {(googleStatus.cached_count || 0).toLocaleString('fa-IR')} مخاطب
                      </div>
                    </div>
                    <div className="rounded-xl bg-zinc-950/80 border border-zinc-800/80 px-3 py-2">
                      <div className="text-[10px] text-zinc-500">آخرین همگام‌سازی کش</div>
                      <div className="text-zinc-200 mt-0.5 text-[11px]">
                        {googleStatus.last_synced_at
                          ? formatPersianDate(googleStatus.last_synced_at)
                          : 'در حال انجام / هنوز اجرا نشده'}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Admin OAuth Config & Connect */}
              {isAdmin ? (
                <>
                  <form
                    onSubmit={handleSaveGoogleConfig}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-4 space-y-3"
                  >
                    <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <Link2 className="w-4 h-4 text-sky-400" />
                      تنظیمات Google Cloud OAuth (فقط ادمین)
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Client ID</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={gClientId}
                          onChange={(e) => setGClientId(e.target.value)}
                          placeholder="xxxxx.apps.googleusercontent.com"
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Client Secret</label>
                        <input
                          type="password"
                          dir="ltr"
                          value={gClientSecret}
                          onChange={(e) => setGClientSecret(e.target.value)}
                          placeholder={googleStatus?.has_client_secret ? '•••••••• (قبلاً ثبت شده)' : 'GOCSPX-...'}
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <label className="text-[11px] text-zinc-400">
                          Redirect URI (این آدرس را دقیقاً در Google Cloud Console ثبت کنید)
                        </label>
                        <button
                          type="button"
                          onClick={() => setGRedirectUri('http://127.0.0.1:53682')}
                          className="text-[10px] text-amber-300 hover:text-amber-200"
                        >
                          حالت دستی لوکال‌هاست (127.0.0.1:53682)
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          dir="ltr"
                          value={gRedirectUri}
                          onChange={(e) => setGRedirectUri(e.target.value)}
                          className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await copyToClipboard(gRedirectUri);
                            setCopiedRedirectUri(true);
                            setTimeout(() => setCopiedRedirectUri(false), 1800);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-3 py-2 text-xs text-zinc-200 shrink-0"
                        >
                          {copiedRedirectUri ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          کپی
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={loadingGoogle}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-200 transition"
                      >
                        <Save className="w-3.5 h-3.5" />
                        ذخیره تنظیمات
                      </button>

                      <button
                        type="button"
                        disabled={loadingGoogle || !gClientId.trim()}
                        onClick={handleStartGoogleOAuth}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-5 py-2 text-xs font-medium text-white shadow-sm transition"
                      >
                        <Cloud className="w-3.5 h-3.5" />
                        اتصال به اکانت گوگل شرکت
                      </button>
                    </div>
                  </form>

                  {/* Manual Code Fallback */}
                  <form
                    onSubmit={handleExchangeManualCode}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-2.5"
                  >
                    <div className="text-xs font-medium text-zinc-300">
                      روش جایگزین (در صورت استفاده از Redirect لوکال‌هاست یا عدم انتشار دامنه HTTPS)
                    </div>
                    <p className="text-[11px] text-zinc-500 leading-relaxed">
                      پس از تایید دسترسی گوگل، اگر صفحه به <span className="font-mono">127.0.0.1</span> هدایت شد، کل آدرس نوار مرورگر (یا مقدار <span className="font-mono">code=...</span>) را اینجا Paste کنید:
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={gManualCode}
                        onChange={(e) => setGManualCode(e.target.value)}
                        placeholder="http://127.0.0.1:53682/?code=4/0A... یا خود کد"
                        className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={loadingGoogle || !gManualCode.trim()}
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white shrink-0"
                      >
                        ثبت کد و اتصال
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <p className="text-xs text-zinc-500 text-center py-4">
                  تنظیم یا تغییر اتصال حساب گوگل دفتر فقط توسط مدیر سیستم (ادمین) انجام می‌شود.
                </p>
              )}
            </div>
          )}

          {/* TAB 5: LIVE READ-ONLY WHATSAPP SYNC */}
          {activeTab === 'whatsapp' && (
            <div className="space-y-4">
              {/* Connection Status Card */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`p-2 rounded-xl border ${
                        waLive?.state === 'connected'
                          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                          : waLive?.state === 'sleeping'
                          ? 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300'
                          : waLive?.state === 'qr' || waLive?.state === 'connecting'
                          ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {waLive?.state === 'sleeping' ? (
                        <Moon className="w-4 h-4" />
                      ) : (
                        <MessageCircle className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-zinc-100">
                          پل همگام‌سازی هوشمند واتساپ
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          <ShieldCheck className="w-3 h-3" />
                          فقط‌خواندنی
                        </span>
                        {waLive?.state === 'sleeping' && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                            <Moon className="w-3 h-3" />
                            حالت خواب (آفلاین)
                          </span>
                        )}
                        {waLive?.state === 'connected' && waLive?.session_mode && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                            {waLive.session_mode === 'sync_now'
                              ? 'سینک لحظه‌ای (خاموشی خودکار)'
                              : waLive.session_mode === 'scheduled'
                              ? 'نوبت زمان‌بندی‌شده'
                              : waLive.session_mode === 'manual'
                              ? 'روشن دستی (دارای تایمر خاموشی)'
                              : 'آنلاین ۲۴ ساعته'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-1">
                        {loadingWaLive && !waLive
                          ? 'در حال بررسی وضعیت سرویس واتساپ...'
                          : !waLive?.available
                          ? 'سرویس پل واتساپ در دسترس نیست.'
                          : waLive.state === 'sleeping'
                          ? `خاموش (سشن ${waLive.connected_phone || 'واتساپ'} حفظ شده)${
                              waLive.next_sync_tehran ? ` — نوبت بعدی: ${waLive.next_sync_tehran}` : ''
                            }`
                          : waLive.state === 'connected'
                          ? waLive.paused
                            ? `متصل (${waLive.connected_phone || 'واتساپ'}) — دریافت پیام موقتاً متوقف است`
                            : `آنلاین و در حال سینک${waLive.connected_phone ? ` (${waLive.connected_phone})` : ''}${
                                waLive.auto_sleep_at
                                  ? ` — خاموشی خودکار: ${new Date(waLive.auto_sleep_at).toLocaleTimeString('fa-IR', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}`
                                  : ''
                              }`
                          : waLive.state === 'qr'
                          ? 'در انتظار اسکن کد QR با گوشی (از بخش Linked Devices در واتساپ)'
                          : waLive.state === 'connecting'
                          ? 'در حال برقراری ارتباط با سرور واتساپ...'
                          : 'هنوز به واتساپ متصل نشده است.'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      disabled={loadingWaLive}
                      onClick={() => loadWaLiveStatus()}
                      title="بروزرسانی وضعیت"
                      className="p-2 rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white transition"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingWaLive ? 'animate-spin' : ''}`} />
                    </button>

                    {/* Not linked yet -> QR connect */}
                    {isAdmin && waLive?.available && waLive.state === 'disconnected' && !waLive.has_session && (
                      <button
                        type="button"
                        disabled={waActionBusy}
                        onClick={() => handleWaLiveConnect('qr')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        {waActionBusy ? 'در حال شروع...' : 'اتصال و دریافت کد QR'}
                      </button>
                    )}

                    {/* Linked & Sleeping -> Sync Now + Manual Turn On + Unlink */}
                    {isAdmin && waLive?.available && waLive.has_session && (waLive.state === 'sleeping' || waLive.state === 'disconnected') && (
                      <>
                        <button
                          type="button"
                          disabled={waActionBusy}
                          onClick={handleWaLiveSyncNow}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          سینک لحظه‌ای
                        </button>
                        <button
                          type="button"
                          disabled={waActionBusy}
                          onClick={() => handleWaLiveConnect('manual')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-emerald-200 transition"
                        >
                          <Power className="w-3.5 h-3.5" />
                          روشن دستی
                        </button>
                      </>
                    )}

                    {/* Online / Connecting -> Sleep (turn off without logout) + Pause */}
                    {isAdmin && waLive?.available && (waLive.state === 'connected' || waLive.state === 'connecting') && (
                      <>
                        <button
                          type="button"
                          disabled={waActionBusy}
                          onClick={handleWaLiveSleep}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition"
                        >
                          <Moon className="w-3.5 h-3.5" />
                          خاموش کردن (خواب)
                        </button>

                        {waLive.state === 'connected' && (
                          <button
                            type="button"
                            disabled={waActionBusy}
                            onClick={handleWaLivePauseToggle}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                              waLive.paused
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                : 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                            }`}
                          >
                            {waLive.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                            {waLive.paused ? 'ادامه' : 'توقف'}
                          </button>
                        )}
                      </>
                    )}

                    {/* Full Logout / Unlink (only if session exists or connected) */}
                    {isAdmin && waLive?.available && (waLive.has_session || waLive.state === 'connected') && (
                      !confirmWaLogout ? (
                        <button
                          type="button"
                          disabled={waActionBusy}
                          onClick={() => setConfirmWaLogout(true)}
                          title="خروج کامل و حذف لینک دستگاه"
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition"
                        >
                          <CloudOff className="w-3.5 h-3.5" />
                          حذف لینک
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-950/70 px-2.5 py-1 text-xs">
                          <span className="text-rose-200">حذف کامل؟</span>
                          <button
                            type="button"
                            disabled={waActionBusy}
                            onClick={handleWaLiveLogout}
                            className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                          >
                            بله
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmWaLogout(false)}
                            className="px-1.5 py-0.5 text-zinc-400 hover:text-zinc-200"
                          >
                            خیر
                          </button>
                        </div>
                      )
                    )}
                  </div>
                </div>

                {waLive?.last_error && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    {waLive.last_error}
                  </div>
                )}

                {/* Protection & Watermark Guarantee */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-zinc-800/70 text-xs">
                  <div className="rounded-xl bg-zinc-900/90 border border-zinc-800 px-3 py-2">
                    <div className="text-[10px] text-zinc-500">آخرین پیام دیتابیس (ساعت تهران)</div>
                    <div className="font-bold text-cyan-300 mt-0.5 font-mono text-[11px]" dir="ltr">
                      {waLive?.db_watermark?.watermark_tehran || 'بدون پیام قبلی'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-zinc-900/90 border border-zinc-800 px-3 py-2">
                    <div className="text-[10px] text-zinc-500">نوبت بعدی سینک خودکار</div>
                    <div className="font-bold text-indigo-300 mt-0.5">
                      {waLive?.schedule?.enabled
                        ? waLive?.next_sync_tehran || 'تنظیم نشده'
                        : 'حالت آنلاین دائم'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-zinc-900/90 border border-zinc-800 px-3 py-2">
                    <div className="text-[10px] text-zinc-500">آمار نشست فعلی (جدید / مخاطب)</div>
                    <div className="font-bold text-emerald-300 mt-0.5">
                      {(waLive?.stats?.messagesInserted || 0).toLocaleString('fa-IR')} پیام •{' '}
                      {(waLive?.stats?.newBusinessesCreated || 0).toLocaleString('fa-IR')} مخاطب جدید
                    </div>
                  </div>
                </div>

                {/* Smart Schedule Settings Box (Admin Only) */}
                {isAdmin && waLive?.available && (
                  <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-indigo-300" />
                        <div>
                          <div className="text-xs font-bold text-zinc-100">
                            زمان‌بندی هوشمند سینک (به جای آنلاین ۲۴ ساعته)
                          </div>
                          <div className="text-[10px] text-zinc-400">
                            واتساپ در طول روز خاموش است و فقط در ساعت‌های زیر روشن شده، پیام‌ها را می‌گیرد و دوباره خاموش می‌شود.
                          </div>
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-zinc-200 select-none">
                        <input
                          type="checkbox"
                          checked={waSchedEnabled}
                          onChange={(e) => {
                            setWaSchedEnabled(e.target.checked);
                            setWaSchedDirty(true);
                          }}
                          className="rounded border-zinc-700 bg-zinc-950 text-indigo-500 focus:ring-0"
                        />
                        <span>فعال (پیشنهادی)</span>
                      </label>
                    </div>

                    {waSchedEnabled && (
                      <div className="space-y-3 pt-2 border-t border-indigo-500/20">
                        <div className="space-y-1.5">
                          <div className="text-[11px] text-zinc-300 font-medium">
                            ساعت‌های سینک خودکار (ساعت تهران — الان {waLive?.now_tehran || '--:--'}):
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {waSchedTimes.map((t) => (
                              <span
                                key={t}
                                dir="ltr"
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/35 bg-indigo-500/15 px-2 py-1 text-xs font-mono text-indigo-200"
                              >
                                {t}
                                {waSchedTimes.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleWaRemoveScheduleTime(t)}
                                    className="text-indigo-300 hover:text-rose-300"
                                    title="حذف این ساعت"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </span>
                            ))}
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="time"
                                value={waSchedNewTime}
                                onChange={(e) => setWaSchedNewTime(e.target.value)}
                                dir="ltr"
                                className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs font-mono text-zinc-200 focus:border-indigo-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={handleWaAddScheduleTime}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-600/25 hover:bg-indigo-600/40 px-2 py-1 text-xs text-indigo-200 transition"
                              >
                                <Plus className="w-3 h-3" />
                                افزودن
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-zinc-400">
                              مدت آنلاین بودن هر نوبت خودکار (دقیقه)
                            </span>
                            <input
                              type="number"
                              min={2}
                              max={60}
                              value={waSchedDuration}
                              onChange={(e) => {
                                setWaSchedDuration(e.target.value);
                                setWaSchedDirty(true);
                              }}
                              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-zinc-400">
                              خاموشی خودکار پس از روشن کردن دستی (دقیقه)
                            </span>
                            <input
                              type="number"
                              min={5}
                              max={180}
                              value={waSchedManualAutoOff}
                              onChange={(e) => {
                                setWaSchedManualAutoOff(e.target.value);
                                setWaSchedDirty(true);
                              }}
                              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        disabled={savingWaSchedule}
                        onClick={handleWaSaveSchedule}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-3.5 py-1.5 text-xs font-bold text-white transition"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingWaSchedule ? 'در حال ذخیره...' : 'ذخیره زمان‌بندی'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5 text-[11px] text-zinc-300 leading-relaxed space-y-1">
                  <div className="font-semibold text-emerald-300">
                    قوانین ایمنی فعال روی این اتصال:
                  </div>
                  <ul className="list-disc pr-4 space-y-0.5 text-zinc-400">
                    <li>
                      <strong className="text-zinc-200">خاموشی بدون نیاز به QR مجدد:</strong> در حالت «خواب» اتصال کاملاً قطع است اما نشست حفظ می‌شود تا در نوبت بعدی یا با دکمه «سینک لحظه‌ای» بلافاصله وصل شود.
                    </li>
                    <li>
                      <strong className="text-zinc-200">قفل کامل مشتری‌های سورت‌شده:</strong> برای مشتریان موجود، فقط پیام‌های جدید به چت‌شان اضافه می‌شود؛ پوشه‌ها، تگ‌ها، نقش، سطح و مرحله آن‌ها تغییر نمی‌کند.
                    </li>
                    <li>
                      <strong className="text-zinc-200">فقط‌خواندنی و ضدبن:</strong> هیچ پیام خودکاری ارسال نمی‌شود و گروه‌ها/استوری‌ها نادیده گرفته می‌شوند.
                    </li>
                  </ul>
                </div>
              </div>

              {/* QR Code Scanner Box (Admin Only) */}
              {isAdmin && waLive?.state === 'qr' && waLive?.qr_data_url && (
                <div className="rounded-2xl border border-emerald-500/40 bg-zinc-950/90 p-5 flex flex-col items-center text-center space-y-3">
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4" />
                    اسکن کد QR برای اتصال واتساپ شرکت
                  </div>
                  <div className="p-3 rounded-2xl bg-white shadow-xl">
                    <img
                      src={waLive.qr_data_url}
                      alt="WhatsApp QR Code"
                      className="w-56 h-56 object-contain"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-400 max-w-md leading-relaxed">
                    در گوشی وارد <strong>WhatsApp / WhatsApp Business</strong> شوید ← سه‌نقطه بالا ← <strong>Linked devices (دستگاه‌های مرتبط)</strong> ← <strong>Link a device</strong> را بزنید و این کد را اسکن کنید. صفحه هر ۳ ثانیه خودکار بروزرسانی می‌شود.
                  </p>
                </div>
              )}

              {isAdmin && waLive?.state === 'connecting' && (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-6 text-center space-y-2">
                  <RefreshCw className="w-5 h-5 text-emerald-400 animate-spin mx-auto" />
                  <div className="text-xs text-zinc-300">
                    در حال اتصال به واتساپ و دریافت کد QR...
                  </div>
                </div>
              )}

              {!isAdmin && (
                <p className="text-xs text-zinc-500 text-center py-2">
                  اتصال یا قطع پل واتساپ زنده فقط توسط مدیر سیستم (ادمین) انجام می‌شود.
                </p>
              )}

              {/* Merged WhatsApp Archive (Pool) Management Card */}
              <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-3.5 sm:p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 shrink-0">
                    <Database className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-zinc-100">
                      مدیریت بایگانی واتساپ (Archive)
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                      ورود فایل آرشیو، تطبیق اسامی گوگل روی بایگانی و ابزارهای نگهداری.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setWaImportModalOpen(true)}
                    className="flex items-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 px-3 py-2.5 text-xs font-medium text-cyan-200 text-right transition"
                  >
                    <Upload className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>ورود آرشیو واتساپ (.json.gz)</span>
                  </button>

                  <button
                    type="button"
                    disabled={syncingPoolNames}
                    onClick={handleSyncPoolGoogleNames}
                    className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 disabled:opacity-40 px-3 py-2.5 text-xs text-zinc-200 text-right transition"
                  >
                    <Contact className={`w-4 h-4 text-blue-400 shrink-0 ${syncingPoolNames ? 'animate-pulse' : ''}`} />
                    <span>{syncingPoolNames ? 'در حال تطبیق...' : 'همگام‌سازی اسامی گوگل در بایگانی'}</span>
                  </button>

                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        disabled={recomputingPool}
                        onClick={handleRecomputePoolMetrics}
                        className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 disabled:opacity-40 px-3 py-2.5 text-xs text-zinc-200 text-right transition"
                      >
                        <RefreshCw className={`w-4 h-4 text-emerald-400 shrink-0 ${recomputingPool ? 'animate-spin' : ''}`} />
                        <span>{recomputingPool ? 'در حال محاسبه...' : 'بازمحاسبه دسته‌بندی بایگانی'}</span>
                      </button>

                      {!confirmResetPool ? (
                        <button
                          type="button"
                          onClick={() => setConfirmResetPool(true)}
                          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2.5 text-xs text-rose-300 text-right transition"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>پاکسازی بایگانی واتساپ</span>
                        </button>
                      ) : (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/45 bg-rose-950/60 px-3 py-2 text-xs">
                          <span className="text-rose-200">همه رکوردها پاک شود؟</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={resettingPool}
                              onClick={handleResetWhatsAppPool}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-medium"
                            >
                              {resettingPool ? '...' : 'بله'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmResetPool(false)}
                              className="px-2 py-1 text-zinc-400"
                            >
                              خیر
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>

    <WhatsAppImportModal
      isOpen={waImportModalOpen}
      onClose={() => setWaImportModalOpen(false)}
      onImported={() => {
        setWaImportModalOpen(false);
        showNotice('آرشیو واتساپ با موفقیت وارد شد.');
        if (onDataMutated) onDataMutated();
      }}
    />
    </>
  );
}
