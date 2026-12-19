import React, { useState, useEffect, useRef } from 'react';
import {
  Phone,
  Copy,
  Check,
  MapPin,
  Plus,
  X,
  Send,
  Calendar,
  UserPlus,
  MessageSquare,
  Edit3,
  Save,
  Database,
  Camera,
  Image as ImageIcon,
  Trash2,
  ExternalLink,
  FileText,
  ChevronRight,
  ChevronLeft,
  SkipForward,
  Sparkles,
  ArrowRight,
  PhoneCall,
  MessageCircle,
  Zap,
  Contact,
  Cloud,
  CloudOff,
  RefreshCw,
  Ban,
  Folder,
  Users,
  Clock,
  RotateCcw,
  AtSign,
  AlertTriangle,
} from 'lucide-react';
import QuickSendModal from './QuickSendModal';
import WhatsAppChatDrawer from './WhatsAppChatDrawer';
import LeadSourcePicker from './LeadSourcePicker';
import JalaliDateTimePicker from './JalaliDateTimePicker';
import DuplicateRadarBanner from './DuplicateRadarBanner';
import VoiceInputButton from './VoiceInputButton';
import NoteSmartSuggestion from './NoteSmartSuggestion';
import SoftBusinessProfileBody from './SoftBusinessProfileBody';
import { organizeMessyPersianNote } from '../utils/persianNoteParser';
import {
  attachTag,
  detachTag,
  addContact,
  addSocialContact,
  deleteSocialContact,
  updateBusiness,
  deleteBusiness,
  deleteContact,
  deleteInteraction,
  uploadAvatar,
  uploadAttachment,
  deleteAttachment,
  getMediaUrl,
  syncBusinessGoogle,
  deleteBusinessGoogle,
  syncContactGoogle,
  deleteContactGoogle,
  moveBusinessToPool,
  fetchFolders,
} from '../api';
import {
  logInteractionSafe,
  getPendingInteractionsForBusiness,
  subscribeInteractionOutbox,
  claimPoolLeadsSafe,
  phonebookBulkActionSafe,
  updateBusinessSafe,
  setBusinessFoldersSafe,
} from '../utils/interactionOutbox';
import {
  getOfflineCacheMeta,
  subscribeOfflineCacheMeta,
} from '../utils/offlineCache';
import {
  formatPersianDate,
  INTERACTION_STATUSES,
  isHttpUrl,
  formatSourceLabel,
  formatReadableUrl,
  getAvatarInitial,
  getAvatarClasses,
  toInternationalIranMobile,
  addBusinessDays,
  formatPersianWeekdayDate,
  copyToClipboard,
  WA_CLASSIFICATION_META,
  CUSTOMER_GRADE_META,
  CUSTOMER_ROLE_META,
  PREFERRED_CHANNEL_META,
  getWhatsAppDirectUrl,
  SOCIAL_PLATFORMS,
  getSocialDirectUrl,
  toEnglishDigits,
} from '../utils/format';
import SoftBadge, { FolderIcon, FolderBadge } from './SoftBadge';
import { buildBusinessVCards, downloadVCardFile } from '../utils/vcard';
import {
  isNativePlatform,
  saveContactToNativePhonebook,
  openPhoneDialerNativeOrWeb,
  openWhatsAppChatDirect,
} from '../utils/native';

const QUICK_FOLLOWUP_ACTIONS = [
  {
    key: 'no_answer_2bd',
    label: 'بی‌پاسخ ← ۲ روز کاری بعد',
    status: 'no_answer',
    summary: 'تماس بی‌پاسخ — پیگیری مجدد',
    days: 2,
    cls: 'border-zinc-700/80 bg-zinc-950/90 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800/80',
  },
  {
    key: 'callback_1bd',
    label: 'تماس مجدد ← فردای کاری',
    status: 'callback',
    summary: 'درخواست تماس مجدد',
    days: 1,
    cls: 'border-sky-500/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20',
  },
  {
    key: 'sent_3bd',
    label: 'ارسال شد ← ۳ روز کاری بعد',
    status: 'answered',
    summary: 'اطلاعات/قیمت ارسال شد — پیگیری نتیجه',
    days: 3,
    cls: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20',
  },
  {
    key: 'next_week_5bd',
    label: 'هفته آینده',
    status: 'answered',
    summary: 'پیگیری در هفته آینده',
    days: 5,
    cls: 'border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20',
  },
];

const BUSINESS_DAY_CHIPS = [1, 2, 3, 5];

function isUrl(val) {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim());
}

export default function BusinessProfile({
  business,
  loading,
  allTags,
  onUpdated,
  onDeleted,
  onOpenTagModal,
  queueIndex = -1,
  queueLength = 0,
  onPrev,
  onNext,
  onOpenSmartCapture,
  onBackMobile,
  templates = [],
  catalogFiles = [],
  currentUser = null,
  googleActive = false,
  onOpenTemplateManager,
  onStartCall,
  onRefresh,
  isRefreshing = false,
  uiMode = 'soft',
}) {
  const [copied, setCopied] = useState(false);
  const [showTagPicker, setShowTagPicker] = useState(false);

  // Edit business inline
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editForm, setEditForm] = useState({});

  // Quick interaction state
  const [status, setStatus] = useState('answered');
  const [summary, setSummary] = useState('');
  const [undoSummary, setUndoSummary] = useState(null);
  const [followupDate, setFollowupDate] = useState('');
  const [submittingLog, setSubmittingLog] = useState(false);

  // Add contact state
  const [showContactForm, setShowContactForm] = useState(false);
  const [contactForm, setContactForm] = useState({ full_name: '', role: '', mobile: '', notes: '' });

  // Social / messaging contacts state
  const [showSocialForm, setShowSocialForm] = useState(false);
  const [socialForm, setSocialForm] = useState({ platform: 'whatsapp', value: '', note: '' });
  const [savingSocial, setSavingSocial] = useState(false);
  const [socialError, setSocialError] = useState(null);
  const [copiedSocialId, setCopiedSocialId] = useState(null);
  const [editError, setEditError] = useState(null);

  // Images / Paste state
  const [uploadingImage, setUploadingImage] = useState(false);
  const [pasteNotice, setPasteNotice] = useState(null);
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [quickSendTarget, setQuickSendTarget] = useState(null);
  const [quickActionNotice, setQuickActionNotice] = useState(null);
  const [syncingKey, setSyncingKey] = useState(null);
  const [confirmLegacyDeleteKey, setConfirmLegacyDeleteKey] = useState(null);
  const [movingStage, setMovingStage] = useState(false);
  const [allFolders, setAllFolders] = useState([]);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [folderPopoverDir, setFolderPopoverDir] = useState('up');
  const [tagPopoverDir, setTagPopoverDir] = useState('up');
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [pendingOutboxInteractions, setPendingOutboxInteractions] = useState([]);
  const [isOffline, setIsOffline] = useState(() => getOfflineCacheMeta().isOffline);

  useEffect(() => {
    const unsubOutbox = subscribeInteractionOutbox(() => {
      setPendingOutboxInteractions(getPendingInteractionsForBusiness(business?.id));
    });
    const unsubMeta = subscribeOfflineCacheMeta((meta) => {
      setIsOffline(Boolean(meta?.isOffline));
    });
    return () => {
      unsubOutbox();
      unsubMeta();
    };
  }, [business?.id]);

  const avatarInputRef = useRef(null);
  const attachmentInputRef = useRef(null);
  const folderBtnRef = useRef(null);
  const tagBtnRef = useRef(null);
  const backOverlayRef = useRef({});
  backOverlayRef.current = {
    quickSendTarget,
    chatDrawerOpen,
    lightboxUrl,
    showFolderPicker,
    showTagPicker,
  };

  useEffect(() => {
    const onBeforeBack = (e) => {
      const s = backOverlayRef.current;
      if (s.quickSendTarget) {
        e.preventDefault();
        setQuickSendTarget(null);
      } else if (s.chatDrawerOpen) {
        e.preventDefault();
        setChatDrawerOpen(false);
      } else if (s.lightboxUrl) {
        e.preventDefault();
        setLightboxUrl(null);
      } else if (s.showFolderPicker) {
        e.preventDefault();
        setShowFolderPicker(false);
      } else if (s.showTagPicker) {
        e.preventDefault();
        setShowTagPicker(false);
      }
    };
    window.addEventListener('blackbook:before-back', onBeforeBack);
    return () => window.removeEventListener('blackbook:before-back', onBeforeBack);
  }, []);

  useEffect(() => {
    setConfirmDelete(false);
    setEditing(false);
    setEditError(null);
    setShowSocialForm(false);
    setSocialForm({ platform: 'whatsapp', value: '', note: '' });
    setSocialError(null);
    setCopiedSocialId(null);
    setQuickSendTarget(null);
    setQuickActionNotice(null);
    setConfirmLegacyDeleteKey(null);
    setShowFolderPicker(false);
    setChatDrawerOpen(false);
    setUndoSummary(null);
  }, [business?.id]);

  useEffect(() => {
    fetchFolders()
      .then((list) => setAllFolders(list || []))
      .catch(() => setAllFolders([]));
  }, [business?.id]);

  // پشتیبانی از Ctrl + V مستقیم روی صفحه پروفایل برای آپلود اسکرین‌شات / کارت ویزیت
  useEffect(() => {
    if (!business?.id) return;

    const handlePaste = async (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          e.preventDefault();
          setUploadingImage(true);
          setPasteNotice('در حال ذخیره تصویر از کلیپ‌بورد...');
          try {
            const file = new File([blob], `pasted-${Date.now()}.png`, { type: blob.type });
            await uploadAttachment(business.id, file);
            onUpdated();
            setPasteNotice('تصویر با موفقیت به گالری اضافه شد!');
            setTimeout(() => setPasteNotice(null), 2500);
          } catch {
            setPasteNotice('خطا در آپلود تصویر.');
            setTimeout(() => setPasteNotice(null), 2500);
          } finally {
            setUploadingImage(false);
          }
          break;
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [business?.id, onUpdated]);

  if (loading && !business) {
    return (
      <main className="flex-1 flex items-center justify-center text-sm text-zinc-500">
        در حال بارگذاری پروفایل...
      </main>
    );
  }

  if (!business) {
    return (
      <main className="hidden md:flex flex-1 flex-col items-center justify-center text-center p-8 space-y-3">
        <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-600">
          <Phone className="w-6 h-6" />
        </div>
        <h2 className="text-base font-medium text-zinc-300">یک مشتری از لیست انتخاب کن</h2>
        <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
          اطلاعات تماس، تگ‌ها، گالری تصاویر (با Ctrl+V) و تایم‌لاین مکالمات اینجا نمایش داده می‌شه. برای ثبت سریع مشتری جدید کلید{' '}
          <span className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-300">Ctrl+N</span> رو بزن.
        </p>
      </main>
    );
  }

  const copyPhone = async () => {
    if (!business.phone_normalized) return;
    await copyToClipboard(business.phone_normalized);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleExportBusinessVCard = async (singleContact = null) => {
    if (isNativePlatform()) {
      try {
        await saveContactToNativePhonebook({
          business,
          singleContact,
          formatTemplate: currentUser?.vcard_format,
          contactSuffix: currentUser?.contact_suffix,
        });
        setPasteNotice('✅ در مخاطبین گوشی ذخیره شد');
        setTimeout(() => setPasteNotice(null), 3000);
      } catch (err) {
        setPasteNotice(err?.message || 'خطا در ذخیره مخاطب در گوشی.');
        setTimeout(() => setPasteNotice(null), 3500);
      }
      return;
    }
    const vcf = buildBusinessVCards(business, currentUser?.vcard_format, singleContact);
    const baseName = singleContact?.full_name || business.name || business.phone_normalized || `contact-${business.id}`;
    const safeName = String(baseName).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    downloadVCardFile(vcf, `${safeName}.vcf`);
  };

  const handleSyncGoogle = async (kind, contactId = null) => {
    const key = kind === 'biz' ? 'biz' : `c-${contactId}`;
    setSyncingKey(key);
    try {
      if (kind === 'biz') {
        await syncBusinessGoogle(business.id);
      } else {
        await syncContactGoogle(business.id, contactId);
      }
      onUpdated();
    } catch (err) {
      setQuickActionNotice(err.response?.data?.detail || 'خطا در همگام‌سازی با گوگل.');
      setTimeout(() => setQuickActionNotice(null), 3500);
    } finally {
      setSyncingKey(null);
    }
  };

  const handleRemoveGoogle = async (kind, contactId = null, forceDelete = false) => {
    const key = kind === 'biz' ? 'biz' : `c-${contactId}`;
    setSyncingKey(key);
    setConfirmLegacyDeleteKey(null);
    try {
      if (kind === 'biz') {
        await deleteBusinessGoogle(business.id, forceDelete);
      } else {
        await deleteContactGoogle(business.id, contactId, forceDelete);
      }
      onUpdated();
    } catch (err) {
      setQuickActionNotice(err.response?.data?.detail || 'خطا در حذف از گوگل.');
      setTimeout(() => setQuickActionNotice(null), 3500);
    } finally {
      setSyncingKey(null);
    }
  };

  const renderGoogleSyncControls = (record, kind, contactId = null) => {
    const statusVal = record?.google_sync_status || 'none';
    const key = kind === 'biz' ? 'biz' : `c-${contactId}`;
    const isBusy = syncingKey === key;
    const isSynced = statusVal === 'synced' || statusVal === 'linked_existing';

    const statusBadge =
      statusVal === 'synced'
        ? { label: 'سینک شده با گوگل', dot: 'bg-emerald-400', text: 'text-emerald-300' }
        : statusVal === 'linked_existing'
        ? { label: 'موجود در مخاطبین دفتر', dot: 'bg-teal-400', text: 'text-teal-300' }
        : statusVal === 'error'
        ? { label: 'خطای سینک', dot: 'bg-rose-400', text: 'text-rose-300' }
        : { label: 'سینک نشده', dot: 'bg-zinc-500', text: 'text-zinc-500' };

    return (
      <div className="inline-flex items-center gap-1.5 flex-wrap">
        <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 ${statusBadge.text}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
          {statusBadge.label}
        </span>

        {googleActive && (!isSynced ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleSyncGoogle(kind, contactId)}
            title="ثبت در گوگل کانتکتس دفتر"
            className="inline-flex items-center gap-1 rounded-md border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 disabled:opacity-40 px-1.5 py-0.5 text-[10px] text-blue-300 transition"
          >
            {isBusy ? <RefreshCw className="w-2.5 h-2.5 animate-spin" /> : <Cloud className="w-2.5 h-2.5" />}
            ثبت در گوگل
          </button>
        ) : confirmLegacyDeleteKey === key ? (
          <div className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px]">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleRemoveGoogle(kind, contactId, true)}
              className="text-rose-200 hover:text-white font-medium"
            >
              حذف از گوشی دفتر؟
            </button>
            <button
              type="button"
              onClick={() => setConfirmLegacyDeleteKey(null)}
              className="text-zinc-400 hover:text-zinc-200"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              if (!record?.google_created_by_crm) {
                setConfirmLegacyDeleteKey(key);
              } else {
                handleRemoveGoogle(kind, contactId, true);
              }
            }}
            title="حذف از گوگل کانتکتس دفتر"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 hover:border-rose-500/40 bg-zinc-900 disabled:opacity-40 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:text-rose-300 transition"
          >
            {isBusy ? <RefreshCw className="w-2.5 h-2.5 animate-spin" /> : <CloudOff className="w-2.5 h-2.5" />}
            حذف از گوگل
          </button>
        ))}
      </div>
    );
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      await uploadAvatar(business.id, file);
      onUpdated();
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAttachmentUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      await uploadAttachment(business.id, file);
      onUpdated();
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleDeleteAttachment = async (attId) => {
    await deleteAttachment(business.id, attId);
    onUpdated();
  };

  const startEdit = () => {
    setEditError(null);
    setEditForm({
      name: business.name || '',
      phone: business.phone_normalized || '',
      city: business.city || '',
      district: business.district || '',
      address: business.address || '',
      source: business.source || '',
      lead_source: business.lead_source || '',
      preferred_channel: business.preferred_channel || '',
      social_contacts: (business.social_contacts || []).map((sc) => ({
        platform: sc.platform || 'whatsapp',
        value: sc.value || '',
        note: sc.note || '',
      })),
    });
    setEditing(true);
  };

  const saveEdit = async () => {
    setEditError(null);
    try {
      const cleanedSocials = (editForm.social_contacts || [])
        .map((sc) => ({
          platform: sc.platform || 'whatsapp',
          value: (sc.value || '').trim(),
          note: (sc.note || '').trim() || null,
        }))
        .filter((sc) => sc.value.length > 0);
      await updateBusiness(business.id, {
        ...editForm,
        preferred_channel: editForm.preferred_channel || null,
        social_contacts: cleanedSocials,
      });
      setEditing(false);
      onUpdated();
    } catch (err) {
      const detail = err.response?.data?.detail;
      setEditError(typeof detail === 'string' ? detail : detail?.message || 'خطا در ذخیره تغییرات.');
    }
  };

  const handleAddSocialContact = async (e) => {
    e.preventDefault();
    if (!socialForm.value.trim() || savingSocial) return;
    setSavingSocial(true);
    setSocialError(null);
    try {
      await addSocialContact(business.id, {
        platform: socialForm.platform,
        value: socialForm.value.trim(),
        note: socialForm.note.trim() || null,
      });
      setSocialForm({ platform: 'whatsapp', value: '', note: '' });
      setShowSocialForm(false);
      onUpdated();
    } catch (err) {
      const detail = err.response?.data?.detail;
      setSocialError(typeof detail === 'string' ? detail : detail?.message || 'خطا در ثبت شماره پیام‌رسان.');
    } finally {
      setSavingSocial(false);
    }
  };

  const handleDeleteSocialContact = async (socialId) => {
    setSocialError(null);
    try {
      await deleteSocialContact(business.id, socialId);
      onUpdated();
    } catch (err) {
      const detail = err.response?.data?.detail;
      setSocialError(typeof detail === 'string' ? detail : 'خطا در حذف شماره پیام‌رسان.');
    }
  };

  const handleCopySocialValue = async (sc) => {
    await copyToClipboard(sc.value);
    setCopiedSocialId(sc.id);
    setTimeout(() => setCopiedSocialId(null), 1800);
  };

  const handleAttachTag = async (tagId) => {
    await attachTag(business.id, tagId);
    setShowTagPicker(false);
    onUpdated();
  };

  const handleDetachTag = async (tagId) => {
    await detachTag(business.id, tagId);
    onUpdated();
  };

  const setQuickBusinessDayFollowup = (businessDays) => {
    const targetDate = addBusinessDays(new Date(), businessDays);
    setFollowupDate(targetDate.toISOString());
    setStatus('followup');
  };

  const handleInstantQuickAction = async (actionCfg) => {
    if (!business?.id || submittingLog) return;
    setSubmittingLog(true);
    setQuickActionNotice(null);
    try {
      const targetDate = addBusinessDays(new Date(), actionCfg.days);
      const res = await logInteractionSafe({
        businessId: business.id,
        businessName: business.name || '',
        source: 'profile',
        createdByName: currentUser?.full_name || currentUser?.username || '',
        payload: {
          status: actionCfg.status,
          summary: actionCfg.summary,
          next_followup_at: targetDate.toISOString(),
        },
      });
      setQuickActionNotice(
        res.queued
          ? `در صف آفلاین ذخیره شد (پیگیری: ${formatPersianWeekdayDate(targetDate)}) — پس از اتصال ثبت می‌شود.`
          : `ثبت شد و پیگیری برای ${formatPersianWeekdayDate(targetDate)} ساعت ۱۰:۰۰ تنظیم شد.`
      );
      setTimeout(() => setQuickActionNotice(null), 3500);
      if (!res.queued) onUpdated();
    } finally {
      setSubmittingLog(false);
    }
  };

  const handleMarkIrrelevant = async () => {
    if (!business?.id || submittingLog) return;
    setSubmittingLog(true);
    setQuickActionNotice(null);
    try {
      const res = await logInteractionSafe({
        businessId: business.id,
        businessName: business.name || '',
        source: 'profile',
        createdByName: currentUser?.full_name || currentUser?.username || '',
        payload: {
          status: 'irrelevant',
          summary: 'مشتری نامرتبط علامت‌گذاری شد',
          next_followup_at: null,
        },
      });
      setQuickActionNotice(
        res.queued
          ? 'وضعیت «نامرتبط» در صف آفلاین ذخیره شد — به محض اتصال در سرور ثبت می‌شود.'
          : 'وضعیت «نامرتبط» ثبت شد و مخاطب ساخته‌شده توسط CRM از گوگل پاک‌سازی می‌شود.'
      );
      setTimeout(() => setQuickActionNotice(null), 4000);
      if (!res.queued) onUpdated();
    } finally {
      setSubmittingLog(false);
    }
  };

  const handleOrganizeMessyNote = () => {
    if (!summary.trim() || submittingLog) return;
    setUndoSummary(summary);
    const organized = organizeMessyPersianNote(summary);
    if (organized.formattedText) {
      setSummary(organized.formattedText);
    }
    if (organized.status) {
      setStatus(organized.status);
    }
    if (organized.nextFollowupIso) {
      setFollowupDate(organized.nextFollowupIso);
    }
  };

  const handleLogInteraction = async (e, goNextAfter = false) => {
    e?.preventDefault();
    if (!summary.trim()) return;
    setSubmittingLog(true);
    try {
      const res = await logInteractionSafe({
        businessId: business.id,
        businessName: business.name || '',
        source: 'profile',
        createdByName: currentUser?.full_name || currentUser?.username || '',
        payload: {
          status,
          summary: summary.trim(),
          next_followup_at: followupDate || null,
        },
      });
      setSummary('');
      setUndoSummary(null);
      setFollowupDate('');
      setStatus('answered');
      if (res.queued) {
        setQuickActionNotice('یادداشت در صف آفلاین ذخیره شد و پس از اتصال خودکار ثبت می‌شود.');
        setTimeout(() => setQuickActionNotice(null), 3500);
      } else {
        onUpdated();
      }
      if (goNextAfter && onNext) {
        onNext();
      }
    } finally {
      setSubmittingLog(false);
    }
  };

  const handleDeleteBusiness = async () => {
    await deleteBusiness(business.id);
    setConfirmDelete(false);
    if (onDeleted) onDeleted(business.id);
  };

  const handleMoveToPool = async () => {
    if (!business?.id || movingStage) return;
    setMovingStage(true);
    try {
      await moveBusinessToPool(business.id, true);
      setQuickActionNotice('مشتری به بایگانی (Archive) منتقل شد.');
      setTimeout(() => setQuickActionNotice(null), 3000);
      if (onDeleted) onDeleted(business.id);
      else onUpdated();
    } finally {
      setMovingStage(false);
    }
  };

  const handleToggleProfileFolder = async (folderObj) => {
    if (!business?.id) return;
    const current = business.folders || [];
    const exists = current.some((f) => f.id === folderObj.id);
    const nextFolders = exists
      ? current.filter((f) => f.id !== folderObj.id)
      : [...current, folderObj];
    const nextIds = nextFolders.map((f) => f.id);
    try {
      const res = await setBusinessFoldersSafe({
        businessId: business.id,
        businessName: business.name || business.phone_normalized || '',
        folderIds: nextIds,
        folderObjects: nextFolders,
        businessSnapshot: business,
      });
      if (res.queued) {
        setQuickActionNotice('تغییر پوشه در صف آفلاین ذخیره شد.');
        setTimeout(() => setQuickActionNotice(null), 2500);
      }
      onUpdated();
    } catch {
      setQuickActionNotice('خطا در تغییر پوشه.');
      setTimeout(() => setQuickActionNotice(null), 2500);
    }
  };

  const handleClaimFromProfile = async (scheduleForToday = true) => {
    if (!business?.id || movingStage) return;
    setMovingStage(true);
    try {
      let res;
      if (business.stage === 'phonebook') {
        res = await phonebookBulkActionSafe({
          payload: {
            business_ids: [business.id],
            action: 'promote_active',
            schedule_for_today: scheduleForToday,
          },
          businesses: [business],
          currentUser,
        });
      } else {
        res = await claimPoolLeadsSafe({
          businessIds: [business.id],
          businesses: [business],
          scheduleForToday,
          options: {
            customerGrade: business.customer_grade || null,
            setCustomerGrade: Boolean(business.customer_grade),
            customerRole: business.customer_role || null,
            setCustomerRole: Boolean(business.customer_role),
          },
          currentUser,
        });
      }
      setQuickActionNotice(
        res?.queued
          ? scheduleForToday
            ? 'در صف آفلاین به «امروز من» اضافه شد (پس از اتصال سینک می‌شود).'
            : 'در صف آفلاین به «همه مخاطبین» منتقل شد (پس از اتصال سینک می‌شود).'
          : scheduleForToday
          ? 'به لیست «امروز من» اضافه شد.'
          : 'مشتری به بخش «همه مخاطبین» منتقل شد.'
      );
      setTimeout(() => setQuickActionNotice(null), 3500);
      onUpdated();
    } catch (err) {
      setQuickActionNotice(err?.response?.data?.detail || 'خطا در انتقال مشتری.');
      setTimeout(() => setQuickActionNotice(null), 3500);
    } finally {
      setMovingStage(false);
    }
  };

  const handleQuickLeadSourceChange = async (nextSource) => {
    if (!business?.id) return;
    try {
      const res = await updateBusinessSafe({
        businessId: business.id,
        businessName: business.name || business.phone_normalized || '',
        patch: { lead_source: nextSource || null },
        businessSnapshot: business,
      });
      if (res.queued) {
        setQuickActionNotice('منبع مشتری در صف آفلاین ذخیره شد.');
        setTimeout(() => setQuickActionNotice(null), 2500);
      }
      onUpdated();
    } catch {
      setQuickActionNotice('خطا در ذخیره منبع.');
      setTimeout(() => setQuickActionNotice(null), 2500);
    }
  };

  const handleQuickQualifyChange = async (field, nextVal) => {
    if (!business?.id) return;
    try {
      let body;
      if (field === 'wa_classification') {
        if (nextVal === '__auto__') {
          body = { wa_classification: null, wa_classification_manual: false };
        } else {
          body = {
            wa_classification: nextVal || null,
            wa_classification_manual: Boolean(nextVal),
          };
        }
      } else {
        body = { [field]: nextVal || null };
      }
      const res = await updateBusinessSafe({
        businessId: business.id,
        businessName: business.name || business.phone_normalized || '',
        patch: body,
        businessSnapshot: business,
      });
      if (res.queued) {
        setQuickActionNotice('دسته‌بندی مشتری در صف آفلاین ذخیره شد.');
        setTimeout(() => setQuickActionNotice(null), 2500);
      }
      onUpdated();
    } catch {
      setQuickActionNotice('خطا در ذخیره دسته‌بندی مشتری.');
      setTimeout(() => setQuickActionNotice(null), 2500);
    }
  };

  const handleDeleteInteraction = async (interactionId) => {
    await deleteInteraction(business.id, interactionId);
    onUpdated();
  };

  const handleDeleteContact = async (contactId) => {
    await deleteContact(business.id, contactId);
    onUpdated();
  };

  const handleAddContact = async (e) => {
    e.preventDefault();
    if (!contactForm.full_name.trim() && !contactForm.mobile.trim()) return;
    await addContact(business.id, {
      full_name: contactForm.full_name.trim() || null,
      role: contactForm.role.trim() || null,
      mobile: contactForm.mobile.trim() || null,
      notes: contactForm.notes.trim() || null,
    });
    setContactForm({ full_name: '', role: '', mobile: '', notes: '' });
    setShowContactForm(false);
    onUpdated();
  };

  const attachedIds = new Set((business.tags || []).map((t) => t.id));
  const availableTags = allTags.filter((t) => !attachedIds.has(t.id));
  const extraEntries = Object.entries(business.extra_data || {});

  // تفکیک متن‌های بلند (مثل شواهد فروش) از متادیتای کوتاه و لینک‌ها
  const longExtraEntries = extraEntries.filter(
    ([, v]) => typeof v === 'string' && !isUrl(v) && v.trim().length > 65
  );
  const shortExtraEntries = extraEntries.filter(
    ([, v]) => !(typeof v === 'string' && !isUrl(v) && v.trim().length > 65)
  );

  const avatarUrl = getMediaUrl(business.avatar_path);
  const isOfflineTemp = Boolean(business._offlineTemp || Number(business.id) < 0);
  const disableOnlineOnly = isOffline || isOfflineTemp;
  const isCompetitor = business.customer_role === 'competitor';

  const CATALOG_EVENT_META = {
    open: { label: 'بازدید ویترین', color: 'border-sky-500/35 bg-sky-500/10 text-sky-300' },
    product: { label: 'مشاهده محصول', color: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300' },
    calc: { label: 'محاسبه‌گر فنی', color: 'border-amber-500/35 bg-amber-500/10 text-amber-300' },
    whatsapp: { label: 'کلیک واتساپ/پیامک', color: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300' },
    call: { label: 'کلیک تماس', color: 'border-violet-500/35 bg-violet-500/10 text-violet-300' },
    download: { label: 'دانلود کاتالوگ', color: 'border-blue-500/35 bg-blue-500/10 text-blue-300' },
  };

  // Merge pending offline interactions + catalog link radar events into the rendered timeline
  const mergedInteractions = (() => {
    const serverList = Array.isArray(business.interactions) ? business.interactions : [];
    const seenIds = new Set(serverList.map((it) => String(it.id)));
    const seenClientReqIds = new Set(
      serverList.map((it) => it.client_request_id).filter(Boolean)
    );
    const extras = (pendingOutboxInteractions || []).filter((p) => {
      if (seenIds.has(String(p.id))) return false;
      if (p.client_request_id && seenClientReqIds.has(p.client_request_id)) return false;
      return true;
    });
    const catalogEvs = (Array.isArray(business.catalog_events) ? business.catalog_events : []).map((ev) => {
      const meta = CATALOG_EVENT_META[ev.event_type] || {
        label: 'فعالیت رادار لینک',
        color: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
      };
      return {
        id: `catalog-ev-${ev.id}`,
        _isCatalogEvent: true,
        _catalogMeta: meta,
        event_type: ev.event_type,
        status: 'catalog_radar',
        summary: ev.detail || meta.label,
        created_at: ev.created_at,
        created_by_name: 'رادار لینک',
        next_followup_at: null,
      };
    });
    const combined = [...extras, ...serverList, ...catalogEvs];
    combined.sort((a, b) => {
      const ta = a?.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b?.created_at ? new Date(b.created_at).getTime() : 0;
      return tb - ta;
    });
    return combined;
  })();

  return (
    <main className="flex-1 min-w-0 w-full max-w-full h-[100dvh] overflow-y-auto overflow-x-hidden bg-zinc-950 relative">
      {/* Toast for Ctrl+V & Native Contact Save */}
      {pasteNotice && (
        <div className="fixed bottom-24 md:bottom-5 left-4 right-4 sm:right-auto sm:left-5 z-50 rounded-xl border border-blue-500/40 bg-zinc-900 px-4 py-2.5 text-xs text-blue-300 shadow-2xl text-center sm:text-right">
          {pasteNotice}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-6"
        >
          <button
            onClick={() => setLightboxUrl(null)}
            className="absolute top-5 left-5 p-2 rounded-full bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt=""
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[90vw] rounded-2xl border border-zinc-800 shadow-2xl object-contain"
          />
        </div>
      )}

      {uiMode === 'soft' ? (
        <SoftBusinessProfileBody
          business={business}
          quickFollowupActions={QUICK_FOLLOWUP_ACTIONS}
          queueIndex={queueIndex}
          queueLength={queueLength}
          onPrev={onPrev}
          onNext={onNext}
          onBackMobile={onBackMobile}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          onStartCall={onStartCall}
          onOpenTagModal={onOpenTagModal}
          avatarUrl={avatarUrl}
          avatarInputRef={avatarInputRef}
          attachmentInputRef={attachmentInputRef}
          handleAvatarChange={handleAvatarChange}
          handleAttachmentUpload={handleAttachmentUpload}
          handleDeleteAttachment={handleDeleteAttachment}
          uploadingImage={uploadingImage}
          setLightboxUrl={setLightboxUrl}
          isOfflineTemp={isOfflineTemp}
          disableOnlineOnly={disableOnlineOnly}
          isCompetitor={isCompetitor}
          copied={copied}
          copyPhone={copyPhone}
          setQuickSendTarget={setQuickSendTarget}
          showSocialForm={showSocialForm}
          setShowSocialForm={setShowSocialForm}
          socialForm={socialForm}
          setSocialForm={setSocialForm}
          savingSocial={savingSocial}
          socialError={socialError}
          setSocialError={setSocialError}
          copiedSocialId={copiedSocialId}
          handleAddSocialContact={handleAddSocialContact}
          handleDeleteSocialContact={handleDeleteSocialContact}
          handleCopySocialValue={handleCopySocialValue}
          editing={editing}
          setEditing={setEditing}
          editForm={editForm}
          setEditForm={setEditForm}
          editError={editError}
          startEdit={startEdit}
          saveEdit={saveEdit}
          confirmDelete={confirmDelete}
          setConfirmDelete={setConfirmDelete}
          handleDeleteBusiness={handleDeleteBusiness}
          movingStage={movingStage}
          handleClaimFromProfile={handleClaimFromProfile}
          handleMoveToPool={handleMoveToPool}
          handleExportBusinessVCard={handleExportBusinessVCard}
          setChatDrawerOpen={setChatDrawerOpen}
          handleQuickQualifyChange={handleQuickQualifyChange}
          handleQuickLeadSourceChange={handleQuickLeadSourceChange}
          allFolders={allFolders}
          showFolderPicker={showFolderPicker}
          setShowFolderPicker={setShowFolderPicker}
          folderBtnRef={folderBtnRef}
          folderPopoverDir={folderPopoverDir}
          setFolderPopoverDir={setFolderPopoverDir}
          handleToggleProfileFolder={handleToggleProfileFolder}
          availableTags={availableTags}
          showTagPicker={showTagPicker}
          setShowTagPicker={setShowTagPicker}
          tagBtnRef={tagBtnRef}
          tagPopoverDir={tagPopoverDir}
          setTagPopoverDir={setTagPopoverDir}
          handleAttachTag={handleAttachTag}
          handleDetachTag={handleDetachTag}
          status={status}
          setStatus={setStatus}
          summary={summary}
          setSummary={setSummary}
          undoSummary={undoSummary}
          setUndoSummary={setUndoSummary}
          followupDate={followupDate}
          setFollowupDate={setFollowupDate}
          submittingLog={submittingLog}
          quickActionNotice={quickActionNotice}
          handleInstantQuickAction={handleInstantQuickAction}
          handleMarkIrrelevant={handleMarkIrrelevant}
          handleOrganizeMessyNote={handleOrganizeMessyNote}
          setQuickBusinessDayFollowup={setQuickBusinessDayFollowup}
          handleLogInteraction={handleLogInteraction}
          handleDeleteInteraction={handleDeleteInteraction}
          mergedInteractions={mergedInteractions}
          showContactForm={showContactForm}
          setShowContactForm={setShowContactForm}
          contactForm={contactForm}
          setContactForm={setContactForm}
          handleAddContact={handleAddContact}
          handleDeleteContact={handleDeleteContact}
          renderGoogleSyncControls={renderGoogleSyncControls}
          longExtraEntries={longExtraEntries}
          shortExtraEntries={shortExtraEntries}
        />
      ) : (
        <>
      {/* Consolidated Mobile Sticky Top Bar */}
      <div className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-950/95 backdrop-blur px-3 py-2 w-full max-w-full">
        <button
          onClick={onBackMobile}
          className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 active:bg-zinc-800 shrink-0"
        >
          <ArrowRight className="w-4 h-4" />
          {business.stage === 'pool'
            ? 'بایگانی'
            : business.stage === 'phonebook'
            ? 'مخاطبین گوشی'
            : 'لیست'}
        </button>

        {queueLength > 1 && queueIndex >= 0 && (
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={queueIndex <= 0}
              title="نفر قبلی"
              className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 disabled:opacity-35"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-medium text-zinc-400 px-1 whitespace-nowrap">
              {queueIndex + 1}/{queueLength}
            </span>
            <button
              type="button"
              onClick={onNext}
              disabled={queueIndex >= queueLength - 1}
              title="نفر بعدی"
              className="p-1.5 rounded-lg border border-blue-500/35 bg-blue-600/15 text-blue-300 disabled:opacity-35"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="بروزرسانی اطلاعات"
              className="p-1.5 rounded-xl border border-zinc-800 bg-zinc-900 text-cyan-400 hover:text-cyan-300 disabled:opacity-60 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
          {business.phone_normalized && (
            <a
              href={`tel:${business.phone_normalized}`}
              onClick={(e) => {
                if (onStartCall) {
                  onStartCall({
                    businessId: business.id,
                    businessName: business.name || 'مشتری',
                    contactName: business.contacts?.[0]?.full_name || '',
                    phone: business.phone_normalized,
                  });
                }
                if (isNativePlatform()) {
                  e.preventDefault();
                  openPhoneDialerNativeOrWeb(business.phone_normalized);
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              تماس
            </a>
          )}
        </div>
      </div>

      <div className="max-w-4xl mx-auto w-full min-w-0 p-3.5 sm:p-4 md:p-6 pb-24 md:pb-6 space-y-5">
        {/* Persistent Desktop Navigation & Back Bar */}
        {(onBackMobile || onRefresh || (queueLength > 1 && queueIndex >= 0)) && (
          <div className="hidden md:flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2 text-xs">
            <div className="flex items-center gap-3 min-w-0">
              {onBackMobile && (
                <button
                  type="button"
                  onClick={onBackMobile}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-950 hover:bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 transition"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  بازگشت به{' '}
                  {business.stage === 'pool'
                    ? 'بایگانی'
                    : business.stage === 'phonebook'
                    ? 'مخاطبین گوشی'
                    : 'لیست'}
                </button>
              )}
              {queueLength > 1 && queueIndex >= 0 && (
                <span className="text-zinc-400">
                  مشتری <strong className="text-zinc-200">{queueIndex + 1}</strong> از <strong className="text-zinc-200">{queueLength}</strong> در لیست فعلی
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={isRefreshing}
                  title="بروزرسانی اطلاعات همین صفحه"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-cyan-300 hover:border-cyan-500/40 disabled:opacity-60 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  بروزرسانی
                </button>
              )}
              {queueLength > 1 && queueIndex >= 0 && (
                <>
                  <button
                    onClick={onPrev}
                    disabled={queueIndex <= 0}
                    title="نفر قبلی (Alt+↑)"
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-zinc-300 hover:border-zinc-700 disabled:opacity-35 transition"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    قبلی
                  </button>
                  <button
                    onClick={onNext}
                    disabled={queueIndex >= queueLength - 1}
                    title="نفر بعدی (Alt+↓)"
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-500/30 bg-blue-600/15 px-2.5 py-1 text-blue-300 hover:bg-blue-600/25 disabled:opacity-35 transition"
                  >
                    نفر بعدی
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Offline / Temp Business Notice */}
        {(isOfflineTemp || business._offlineSummaryOnly) && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
            <CloudOff className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              {isOfflineTemp
                ? 'این مشتری در حالت آفلاین ثبت شده و به محض اتصال اینترنت در سرور ذخیره می‌شود. می‌توانید همین الان برایش یادداشت/تعامل ثبت کنید.'
                : 'حالت آفلاین: نمایش خلاصه ذخیره‌شده مشتری. پس از اتصال اینترنت، جزئیات کامل خودکار بارگذاری می‌شود.'}
            </span>
          </div>
        )}

        {/* Competitor Red Alert Banner */}
        {isCompetitor && (
          <div className="rounded-2xl border-2 border-rose-500/80 bg-rose-950/60 px-4 py-3 text-xs text-rose-100 flex items-start gap-2.5 shadow-lg shadow-rose-950/50">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5 animate-pulse" />
            <div className="space-y-0.5 leading-relaxed">
              <div className="font-bold text-rose-200 text-sm">
                هشدار: این مخاطب «رقیب» است!
              </div>
              <p className="text-rose-200/90">
                پیش از ارسال لیست قیمت، کاتالوگ، موجودی یا شرایط همکاری دقت کنید — با این مخاطب به عنوان رقیب علامت‌گذاری شده است.
              </p>
            </div>
          </div>
        )}

        {/* Header Card */}
        <section
          className={`rounded-2xl border p-3.5 sm:p-5 space-y-4 w-full min-w-0 relative ${
            isCompetitor
              ? 'border-rose-500/75 bg-rose-950/25 ring-1 ring-rose-500/35'
              : 'border-zinc-800 bg-zinc-900/70'
          }`}
        >
          {!editing ? (
            <div className="space-y-4 min-w-0">
              {/* Top Row: Avatar + Title + Badges + Action Buttons */}
              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3.5 min-w-0">
                <div className="flex items-start gap-3 sm:gap-4 min-w-0 flex-1">
                  {/* Clickable Avatar */}
                  <div className="relative group shrink-0">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleAvatarChange}
                    />
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={business.name || ''}
                        className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-zinc-700"
                      />
                    ) : (
                      <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br border flex items-center justify-center text-lg sm:text-xl font-bold ${getAvatarClasses(business.id)}`}>
                        {getAvatarInitial(business.name)}
                      </div>
                    )}
                    <button
                      onClick={() => avatarInputRef.current?.click()}
                      title="تغییر عکس پروفایل"
                      className="absolute inset-0 rounded-2xl bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition"
                    >
                      <Camera className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <h2 dir="auto" className="text-lg sm:text-xl font-bold text-zinc-100 break-words min-w-0">
                        {business.name || 'مشتری بدون نام'}
                      </h2>
                      {business.contact_suffix && (
                        <span
                          dir="ltr"
                          title="پسوند مخاطب در گوشی"
                          className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-indigo-500/20 border border-indigo-500/40 text-indigo-200"
                        >
                          [{business.contact_suffix}]
                        </span>
                      )}
                      {business.stage === 'pool' ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-medium">
                          بایگانی واتساپ
                        </span>
                      ) : business.stage === 'phonebook' ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-violet-500/15 border border-violet-500/35 text-violet-300 font-medium">
                          مخاطبین گوشی
                        </span>
                      ) : business.stage === 'archived' ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-400">
                          بایگانی‌شده
                        </span>
                      ) : (
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/35 text-blue-300 font-medium">
                          مشتری فعال
                        </span>
                      )}
                    </div>

                    {/* Badges Row */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {business.customer_grade && CUSTOMER_GRADE_META[business.customer_grade] && (
                        <span className={`text-[11px] px-2 py-0.5 rounded-lg border font-medium ${CUSTOMER_GRADE_META[business.customer_grade].badge}`}>
                          {CUSTOMER_GRADE_META[business.customer_grade].label}
                        </span>
                      )}
                      {business.customer_role && CUSTOMER_ROLE_META[business.customer_role] && (
                        <span className={`text-[11px] px-2 py-0.5 rounded-lg border font-medium ${CUSTOMER_ROLE_META[business.customer_role].badge}`}>
                          {CUSTOMER_ROLE_META[business.customer_role].label}
                        </span>
                      )}
                      {business.preferred_channel && PREFERRED_CHANNEL_META[business.preferred_channel] && (
                        <span
                          title="پیام‌رسان اصلی (چت فعال)"
                          className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg border font-medium ${PREFERRED_CHANNEL_META[business.preferred_channel].badge}`}
                        >
                          <MessageCircle className="w-3 h-3 shrink-0" />
                          چت فعال: {PREFERRED_CHANNEL_META[business.preferred_channel].label}
                        </span>
                      )}
                      {business.wa_classification && WA_CLASSIFICATION_META[business.wa_classification] ? (
                        <SoftBadge type="classification" value={business.wa_classification} />
                      ) : (
                        <>
                          {business.wa_tier === 'past_buyer' && (
                            <span className="text-[11px] px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 font-medium">
                              خریدار قدیمی واتساپ
                            </span>
                          )}
                          {business.wa_tier === 'warm_inquiry' && (
                            <span className="text-[11px] px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/35 text-blue-300 font-medium">
                              استعلام واتساپ
                            </span>
                          )}
                          {business.wa_tier === 'weak_reply' && (
                            <span className="text-[11px] px-2 py-0.5 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-300">
                              پاسخ کوتاه واتساپ
                            </span>
                          )}
                        </>
                      )}
                      {(business.city || business.district) && (
                        <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300">
                          <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                          {[business.city, business.district].filter(Boolean).join(' — ')}
                        </span>
                      )}
                      {business.created_by_name && (
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-zinc-800/80 text-zinc-400">
                          ثبت: {business.created_by_name}
                        </span>
                      )}
                    </div>

                    {business.address && (
                      <p className="text-xs text-zinc-400 break-words">{business.address}</p>
                    )}
                  </div>
                </div>

                {/* Action Bar */}
                <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto lg:max-w-[360px] lg:justify-end pt-2 lg:pt-0 border-t lg:border-t-0 border-zinc-800/60 shrink-0">
                  {(business.stage === 'pool' || business.stage === 'phonebook') && (
                    <>
                      <button
                        type="button"
                        disabled={movingStage}
                        onClick={() => handleClaimFromProfile(false)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-600/20 hover:bg-blue-600/30 disabled:opacity-40 px-2.5 py-1.5 text-xs font-semibold text-blue-200 transition"
                      >
                        <Users className="w-3.5 h-3.5" />
                        انتقال به همه مخاطبین
                      </button>
                      <button
                        type="button"
                        disabled={movingStage}
                        onClick={() => handleClaimFromProfile(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        امروز من
                      </button>
                    </>
                  )}
                  {business.stage === 'active' && (
                    <button
                      type="button"
                      disabled={movingStage || disableOnlineOnly}
                      onClick={handleMoveToPool}
                      title={
                        disableOnlineOnly
                          ? 'نیازمند اتصال اینترنت و ثبت نهایی در سرور'
                          : 'انتقال سرنخ سرد به بایگانی (Archive)'
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 hover:border-cyan-500/40 bg-zinc-950 hover:text-cyan-200 disabled:opacity-40 px-2.5 py-1.5 text-xs text-cyan-300 transition"
                    >
                      <Database className="w-3.5 h-3.5" />
                      انتقال به بایگانی
                    </button>
                  )}
                  {getWhatsAppDirectUrl(business.phone_normalized) && (
                    <a
                      href={getWhatsAppDirectUrl(business.phone_normalized)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        if (isNativePlatform()) {
                          e.preventDefault();
                          openWhatsAppChatDirect(business.phone_normalized, { business, currentUser });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1.5 text-xs font-medium text-emerald-200 transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      مشاهده در واتساپ
                    </a>
                  )}
                  {((business.message_count || 0) > 0 || business.wa_tier || business.source === 'whatsapp_dormant') && (
                    <button
                      type="button"
                      onClick={() => setChatDrawerOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      مشاهده کل چت ({(business.message_count || 0).toLocaleString('fa-IR')})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleExportBusinessVCard(null)}
                    title="ذخیره در مخاطبین گوشی / گوگل (.vcf)"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 hover:border-emerald-500/40 bg-zinc-950 px-2.5 py-1.5 text-xs text-emerald-300 transition"
                  >
                    <Contact className="w-3.5 h-3.5" />
                    <span>ذخیره مخاطب</span>
                  </button>
                  <button
                    onClick={startEdit}
                    disabled={disableOnlineOnly}
                    title={disableOnlineOnly ? 'ویرایش پروفایل نیازمند اتصال اینترنت است' : 'ویرایش اطلاعات مشتری'}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 hover:border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 disabled:opacity-40 transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    ویرایش
                  </button>
                  {!confirmDelete ? (
                    <button
                      onClick={() => setConfirmDelete(true)}
                      disabled={disableOnlineOnly}
                      title={disableOnlineOnly ? 'حذف مشتری در حالت آفلاین غیرفعال است' : 'حذف مشتری'}
                      className="p-1.5 rounded-xl border border-zinc-800 hover:border-rose-500/40 bg-zinc-950 text-zinc-500 hover:text-rose-400 disabled:opacity-35 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/10 px-2 py-1">
                      <button
                        onClick={handleDeleteBusiness}
                        className="text-[11px] font-medium text-rose-300 hover:text-rose-200 px-1"
                      >
                        حذف قطعی؟
                      </button>
                      <button
                        onClick={() => setConfirmDelete(false)}
                        className="text-zinc-400 hover:text-zinc-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Middle Row: 4 Structured Info Cards (Contact, Dates, Source, Google Sync) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {/* Box 1: Phone & Quick Send */}
                <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-3 space-y-2 min-w-0">
                  <div className="text-[11px] text-zinc-500 font-medium">اطلاعات تماس</div>
                  {business.phone_normalized ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <a
                          href={`tel:${business.phone_normalized}`}
                          onClick={(e) => {
                            if (onStartCall) {
                              onStartCall({
                                businessId: business.id,
                                businessName: business.name || 'مشتری',
                                contactName: business.contacts?.[0]?.full_name || '',
                                phone: business.phone_normalized,
                              });
                            }
                            if (isNativePlatform()) {
                              e.preventDefault();
                              openPhoneDialerNativeOrWeb(business.phone_normalized);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-zinc-100 hover:text-emerald-400 transition"
                          dir="ltr"
                          title="تماس مستقیم"
                        >
                          <Phone className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          {business.phone_normalized}
                        </a>
                        <button
                          onClick={copyPhone}
                          title="کپی شماره"
                          className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition shrink-0"
                        >
                          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      {toInternationalIranMobile(business.phone_normalized) && (
                        <button
                          type="button"
                          onClick={() =>
                            setQuickSendTarget({
                              phone: business.phone_normalized,
                              contactName: business.contacts?.[0]?.full_name || '',
                              contactId: business.contacts?.[0]?.id || null,
                            })
                          }
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 transition"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          ارسال پیام سریع
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-500">شماره اصلی ثبت نشده</div>
                  )}
                </div>

                {/* Box 2: Key Dates */}
                <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-3 space-y-1.5 min-w-0">
                  <div className="text-[11px] text-zinc-500 font-medium inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-cyan-400" />
                    تاریخ‌های کلیدی
                  </div>
                  {business.wa_first_msg_date ||
                  business.wa_last_msg_date ||
                  business.wa_last_customer_date ||
                  business.wa_last_out_msg_date ? (
                    <div className="space-y-1 text-[11px] text-zinc-300">
                      {business.wa_first_msg_date && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-500">اولین تماس:</span>
                          <span className="font-medium">{formatPersianDate(business.wa_first_msg_date)}</span>
                        </div>
                      )}
                      {business.wa_last_msg_date && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-500">آخرین پیام:</span>
                          <span className="font-medium">{formatPersianDate(business.wa_last_msg_date)}</span>
                        </div>
                      )}
                      {business.wa_last_customer_date && (
                        <div className="flex items-center justify-between gap-2 text-emerald-300">
                          <span className="text-emerald-400/75">پاسخ مشتری:</span>
                          <span className="font-medium">{formatPersianDate(business.wa_last_customer_date)}</span>
                        </div>
                      )}
                      {business.wa_last_out_msg_date && (
                        <div className="flex items-center justify-between gap-2 text-sky-300">
                          <span className="text-sky-400/75">صدا زدن:</span>
                          <span className="font-medium">{formatPersianDate(business.wa_last_out_msg_date)}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-[11px] text-zinc-400">
                      ثبت در CRM: <span className="text-zinc-200">{formatPersianDate(business.created_at)}</span>
                    </div>
                  )}
                </div>

                {/* Box 3: Lead Source */}
                <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-3 space-y-2 min-w-0">
                  <div className="text-[11px] text-zinc-500 font-medium">منبع مشتری</div>
                  <LeadSourcePicker
                    value={business.lead_source || ''}
                    onChange={handleQuickLeadSourceChange}
                    compact
                  />
                  {business.source && (
                    isHttpUrl(business.source) ? (
                      <a
                        href={business.source}
                        target="_blank"
                        rel="noopener noreferrer"
                        dir="ltr"
                        title={business.source}
                        className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg bg-blue-500/10 border border-blue-500/25 text-blue-300 hover:bg-blue-500/20 max-w-full truncate transition"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{formatSourceLabel(business.source)}</span>
                      </a>
                    ) : (
                      <div className="text-[11px] text-zinc-400 truncate" title={business.source}>
                        آرشیو: {business.source}
                      </div>
                    )
                  )}
                </div>

                {/* Box 4: Google Contacts Sync */}
                <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-3 space-y-2 min-w-0">
                  <div className="text-[11px] text-zinc-500 font-medium">وضعیت مخاطبین گوگل</div>
                  {business.phone_normalized ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderGoogleSyncControls(business, 'biz')}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-500">نیازمند شماره تماس</div>
                  )}
                </div>
              </div>

              {/* Social / Messaging Contacts & Preferred Channel Card */}
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-3 space-y-2.5">
                {/* 1-Click Preferred Chat Channel Selector */}
                <div className="flex items-center justify-between gap-2 flex-wrap pb-2.5 border-b border-zinc-800/80">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-medium text-zinc-400 shrink-0 ml-1">چت فعال در:</span>
                    {Object.entries(PREFERRED_CHANNEL_META).map(([k, m]) => {
                      const active = business.preferred_channel === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => handleQuickQualifyChange('preferred_channel', active ? '' : k)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition ${
                            active
                              ? m.activeBtn + ' font-semibold'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />
                          {m.label}
                        </button>
                      );
                    })}
                    {business.preferred_channel && (
                      <button
                        type="button"
                        onClick={() => handleQuickQualifyChange('preferred_channel', '')}
                        title="پاک کردن انتخاب پیام‌رسان اصلی"
                        className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg text-[10px] text-zinc-500 hover:text-rose-300 hover:bg-zinc-900 transition"
                      >
                        <X className="w-3 h-3" />
                        پاک کردن
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5">
                    <AtSign className="w-3.5 h-3.5 text-violet-400" />
                    پیام‌رسان‌ها و شبکه‌های اجتماعی
                    {(business.social_contacts || []).length > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-800 text-zinc-400">
                        {(business.social_contacts || []).length.toLocaleString('fa-IR')}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSocialForm((s) => !s);
                      setSocialError(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 px-2.5 py-1 text-[11px] font-medium text-blue-300 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    افزودن شماره پیام‌رسان
                  </button>
                </div>

                {socialError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                    {socialError}
                  </div>
                )}

                {showSocialForm && (
                  <form
                    onSubmit={handleAddSocialContact}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-3 space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={socialForm.platform}
                        onChange={(e) => setSocialForm({ ...socialForm, platform: e.target.value })}
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      >
                        {Object.entries(SOCIAL_PLATFORMS).map(([k, cfg]) => (
                          <option key={k} value={k}>
                            {cfg.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        dir="ltr"
                        value={socialForm.value}
                        onChange={(e) => setSocialForm({ ...socialForm, value: e.target.value })}
                        placeholder={(SOCIAL_PLATFORMS[socialForm.platform] || SOCIAL_PLATFORMS.other).placeholder}
                        className="sm:col-span-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <input
                      type="text"
                      value={socialForm.note}
                      onChange={(e) => setSocialForm({ ...socialForm, note: e.target.value })}
                      placeholder="توضیح کوتاه اختیاری (مثلاً: واتساپ خط دوم یا روبیکا مدیر خرید)"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
                    />
                    {toEnglishDigits(socialForm.value || '').replace(/\D/g, '').length >= 7 && (
                      <DuplicateRadarBanner phone={socialForm.value} excludeBusinessId={business.id} />
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowSocialForm(false);
                          setSocialError(null);
                        }}
                        className="rounded-lg px-3 py-1 text-xs text-zinc-400 hover:bg-zinc-800"
                      >
                        انصراف
                      </button>
                      <button
                        type="submit"
                        disabled={savingSocial || !socialForm.value.trim()}
                        className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3.5 py-1 text-xs font-medium text-white transition"
                      >
                        {savingSocial ? 'در حال ثبت...' : 'ذخیره'}
                      </button>
                    </div>
                  </form>
                )}

                {(!business.social_contacts || business.social_contacts.length === 0) ? (
                  !showSocialForm && (
                    <p className="text-[11px] text-zinc-500">
                      هنوز شماره یا آیدی پیام‌رسان جداگانه‌ای ثبت نشده است.
                    </p>
                  )
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {business.social_contacts.map((sc) => {
                      const pCfg = SOCIAL_PLATFORMS[sc.platform] || SOCIAL_PLATFORMS.other;
                      const directUrl = getSocialDirectUrl(sc.platform, sc.value);
                      return (
                        <div
                          key={sc.id}
                          className="rounded-xl border border-zinc-800/90 bg-zinc-900/75 px-3 py-2 flex items-center justify-between gap-2 min-w-0"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${pCfg.badge}`}
                              >
                                <MessageCircle className="w-2.5 h-2.5" />
                                {pCfg.label}
                              </span>
                              <span className="text-xs font-mono text-zinc-100 truncate" dir="ltr">
                                {sc.value}
                              </span>
                            </div>
                            {sc.note && (
                              <p className="text-[11px] text-zinc-400 truncate">{sc.note}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopySocialValue(sc)}
                              title="کپی شماره / آیدی"
                              className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700 transition"
                            >
                              {copiedSocialId === sc.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {directUrl && (
                              <a
                                href={directUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`باز کردن در ${pCfg.label}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[11px] font-medium text-emerald-300 transition"
                              >
                                <ExternalLink className="w-3 h-3" />
                                باز کردن
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteSocialContact(sc.id)}
                              title="حذف"
                              className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-rose-400 hover:border-rose-500/40 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {editError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                  {editError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  placeholder="نام فروشگاه"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
                <input
                  dir="ltr"
                  placeholder="شماره تلفن"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                />
                <input
                  placeholder="شهر"
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
                <input
                  placeholder="منطقه / بازار"
                  value={editForm.district}
                  onChange={(e) => setEditForm({ ...editForm, district: e.target.value })}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <DuplicateRadarBanner phone={editForm.phone} excludeBusinessId={business.id} />
              <input
                placeholder="آدرس کامل"
                value={editForm.address}
                onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-400 shrink-0">منبع آشنایی / سرنخ:</span>
                  <LeadSourcePicker
                    value={editForm.lead_source || ''}
                    onChange={(val) => setEditForm({ ...editForm, lead_source: val })}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-400 shrink-0">چت فعال در:</span>
                  <select
                    value={editForm.preferred_channel || ''}
                    onChange={(e) => setEditForm({ ...editForm, preferred_channel: e.target.value })}
                    className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="">نامشخص</option>
                    {Object.entries(PREFERRED_CHANNEL_META).map(([k, m]) => (
                      <option key={k} value={k}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Edit Social / Messaging Contacts */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-300">پیام‌رسان‌ها و شبکه‌های اجتماعی</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm((prev) => ({
                        ...prev,
                        social_contacts: [...(prev.social_contacts || []), { platform: 'whatsapp', value: '', note: '' }],
                      }))
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    افزودن شماره پیام‌رسان
                  </button>
                </div>
                {(editForm.social_contacts || []).map((row, idx) => {
                  const pCfg = SOCIAL_PLATFORMS[row.platform] || SOCIAL_PLATFORMS.other;
                  return (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                      <select
                        value={row.platform}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            social_contacts: prev.social_contacts.map((r, i) =>
                              i === idx ? { ...r, platform: e.target.value } : r
                            ),
                          }))
                        }
                        className="sm:col-span-3 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      >
                        {Object.entries(SOCIAL_PLATFORMS).map(([k, cfg]) => (
                          <option key={k} value={k}>
                            {cfg.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        dir="ltr"
                        value={row.value}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            social_contacts: prev.social_contacts.map((r, i) =>
                              i === idx ? { ...r, value: e.target.value } : r
                            ),
                          }))
                        }
                        placeholder={pCfg.placeholder}
                        className="sm:col-span-4 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={row.note}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            social_contacts: prev.social_contacts.map((r, i) =>
                              i === idx ? { ...r, note: e.target.value } : r
                            ),
                          }))
                        }
                        placeholder="توضیح کوتاه"
                        className="sm:col-span-4 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditForm((prev) => ({
                            ...prev,
                            social_contacts: prev.social_contacts.filter((_, i) => i !== idx),
                          }))
                        }
                        title="حذف ردیف"
                        className="sm:col-span-1 p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setEditing(false)}
                  className="rounded-xl px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-800"
                >
                  انصراف
                </button>
                <button
                  onClick={saveEdit}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-1.5 text-xs font-medium text-white"
                >
                  <Save className="w-3.5 h-3.5" />
                  ذخیره تغییرات
                </button>
              </div>
            </div>
          )}

          {/* Bottom Row: Grade, Role, Folders & Tags Bar */}
          <div className="pt-3 border-t border-zinc-800/80 space-y-3">
            {/* Customer Grade, Role & Purchase Status Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/75 px-3 py-1.5">
                <span className="text-[11px] text-zinc-500 shrink-0">سطح مشتری:</span>
                <select
                  value={business.customer_grade || ''}
                  onChange={(e) => handleQuickQualifyChange('customer_grade', e.target.value)}
                  className="flex-1 bg-transparent text-xs text-zinc-100 focus:outline-none cursor-pointer disabled:opacity-50"
                >
                  <option value="" className="bg-zinc-900 text-zinc-300">نامشخص</option>
                  {Object.entries(CUSTOMER_GRADE_META).map(([k, m]) => (
                    <option key={k} value={k} className="bg-zinc-900 text-zinc-100">
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 ${
                  isCompetitor
                    ? 'border-rose-500/70 bg-rose-950/40'
                    : 'border-zinc-800 bg-zinc-950/75'
                }`}
              >
                <span className={`text-[11px] shrink-0 ${isCompetitor ? 'text-rose-300 font-semibold' : 'text-zinc-500'}`}>
                  نقش مشتری:
                </span>
                <select
                  value={business.customer_role || ''}
                  onChange={(e) => handleQuickQualifyChange('customer_role', e.target.value)}
                  className={`flex-1 bg-transparent text-xs focus:outline-none cursor-pointer disabled:opacity-50 ${
                    isCompetitor ? 'text-rose-200 font-bold' : 'text-zinc-100'
                  }`}
                >
                  <option value="" className="bg-zinc-900 text-zinc-300">نامشخص</option>
                  {Object.entries(CUSTOMER_ROLE_META).map(([k, m]) => (
                    <option key={k} value={k} className="bg-zinc-900 text-zinc-100">
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/75 px-3 py-1.5">
                <span className="text-[11px] text-zinc-500 shrink-0">وضعیت خرید:</span>
                <select
                  value={business.wa_classification || ''}
                  onChange={(e) => handleQuickQualifyChange('wa_classification', e.target.value)}
                  title={
                    business.wa_classification_manual
                      ? 'تنظیم دستی (در بازمحاسبه خودکار تغییر نمی‌کند)'
                      : 'دسته‌بندی خرید مشتری (قابل ویرایش دستی)'
                  }
                  className="flex-1 bg-transparent text-xs text-zinc-100 focus:outline-none cursor-pointer disabled:opacity-50"
                >
                  <option value="" className="bg-zinc-900 text-zinc-300">نامشخص</option>
                  {Object.entries(WA_CLASSIFICATION_META).map(([k, m]) => (
                    <option key={k} value={k} className="bg-zinc-900 text-zinc-100">
                      {m.label}
                    </option>
                  ))}
                  {business.wa_classification_manual && (
                    <option value="__auto__" className="bg-zinc-900 text-amber-300">
                      ↺ بازگشت به محاسبه خودکار
                    </option>
                  )}
                </select>
              </div>
            </div>

            {/* Folders */}
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-[11px] text-zinc-500 inline-flex items-center gap-1">
                <Folder className="w-3 h-3 text-zinc-400" />
                پوشه‌های محصولی:
              </span>
              {(business.folders || []).map((f) => (
                <FolderBadge
                  key={f.id}
                  folder={f}
                  onRemove={() => handleToggleProfileFolder(f)}
                />
              ))}

              <div className="relative">
                <button
                  ref={folderBtnRef}
                  type="button"
                  onClick={() => {
                    const rect = folderBtnRef.current?.getBoundingClientRect();
                    if (rect) {
                      setFolderPopoverDir(rect.top > 250 && window.innerHeight - rect.bottom < 250 ? 'up' : 'down');
                    }
                    setShowTagPicker(false);
                    setShowFolderPicker((s) => !s);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border border-dashed border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 transition"
                >
                  <Plus className="w-3 h-3" />
                  پوشه‌ها
                </button>
                {showFolderPicker && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowFolderPicker(false)}
                    />
                    <div
                      className={`absolute right-0 w-56 max-w-[calc(100vw-2.5rem)] rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl p-2 z-30 space-y-1 max-h-56 overflow-y-auto ${
                        folderPopoverDir === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
                      }`}
                    >
                      {allFolders.map((f) => {
                        const checked = (business.folders || []).some((bf) => bf.id === f.id);
                        return (
                          <label
                            key={f.id}
                            className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleProfileFolder(f)}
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

            {/* Tags */}
            <div className="flex items-center flex-wrap gap-2">
              {(business.tags || []).map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-zinc-700/80 bg-zinc-950 text-zinc-200"
                >
                  <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                  {tag.name}
                  <button
                    onClick={() => handleDetachTag(tag.id)}
                    className="text-zinc-500 hover:text-rose-400 mr-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}

              <div className="relative">
                <button
                  ref={tagBtnRef}
                  type="button"
                  onClick={() => {
                    const rect = tagBtnRef.current?.getBoundingClientRect();
                    if (rect) {
                      setTagPopoverDir(
                        window.innerHeight - rect.bottom < 270 && rect.top > 240 ? 'up' : 'down'
                      );
                    }
                    setShowFolderPicker(false);
                    setShowTagPicker((s) => !s);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border border-dashed border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  افزودن تگ
                </button>

                {showTagPicker && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowTagPicker(false)}
                    />
                    <div
                      className={`absolute right-0 w-56 max-w-[calc(100vw-2.5rem)] rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl p-2 z-30 space-y-1 ${
                        tagPopoverDir === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
                      }`}
                    >
                      {availableTags.length === 0 ? (
                        <p className="text-xs text-zinc-500 p-2 text-center">تگ اضافه نشده‌ای باقی نمانده</p>
                      ) : (
                        <div className="max-h-48 overflow-y-auto space-y-0.5">
                          {availableTags.map((t) => (
                            <button
                              key={t.id}
                              onClick={() => handleAttachTag(t.id)}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-zinc-800 text-right"
                            >
                              <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                              <span className="truncate">{t.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="pt-1 border-t border-zinc-800">
                        <button
                          onClick={() => {
                            setShowTagPicker(false);
                            onOpenTagModal();
                          }}
                          className="w-full text-center py-1.5 text-xs text-blue-400 hover:bg-blue-500/10 rounded-lg"
                        >
                          + ساخت تگ جدید
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Readable Card for Long Research / Evidence Notes */}
        {longExtraEntries.length > 0 && (
          <section className="rounded-2xl border border-indigo-500/25 bg-indigo-950/20 p-4 sm:p-5 space-y-3 min-w-0 overflow-hidden">
            {longExtraEntries.map(([k, v]) => (
              <div key={k} className="space-y-1.5 min-w-0">
                <h3 className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  {k}
                </h3>
                <p className="text-sm text-zinc-200 leading-7 text-right whitespace-pre-wrap break-words">
                  {v}
                </p>
              </div>
            ))}
          </section>
        )}

        {/* Zero-Friction Quick Action Bar */}
        <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-3.5 space-y-2.5 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              ثبت و پیگیری تک‌کلیکی (با رد کردن پنج‌شنبه و جمعه)
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {quickActionNotice && (
                <span className="text-[11px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-lg px-2.5 py-0.5">
                  {quickActionNotice}
                </span>
              )}
              <button
                type="button"
                disabled={submittingLog}
                onClick={handleMarkIrrelevant}
                title="ثبت به عنوان نامرتبط و پاک‌سازی خودکار از گوگل کانتکتس"
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950 hover:border-rose-500/40 hover:text-rose-300 px-2 py-1 text-[11px] text-zinc-400 transition"
              >
                <Ban className="w-3 h-3" />
                نامرتبط
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {QUICK_FOLLOWUP_ACTIONS.map((act) => {
              const targetDate = addBusinessDays(new Date(), act.days);
              return (
                <button
                  key={act.key}
                  type="button"
                  disabled={submittingLog}
                  onClick={() => handleInstantQuickAction(act)}
                  className={`rounded-xl border px-3 py-2 text-right transition disabled:opacity-40 ${act.cls}`}
                >
                  <div className="text-xs font-medium truncate">{act.label}</div>
                  <div className="text-[10px] opacity-75 mt-0.5 truncate">
                    {formatPersianWeekdayDate(targetDate)} — ۱۰:۰۰
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Quick Interaction Logger */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-400" />
                ثبت سریع مکالمه
              </h3>
              <button
                type="button"
                disabled={submittingLog || !summary.trim()}
                onClick={handleOrganizeMessyNote}
                title={
                  summary.trim()
                    ? 'مرتب‌سازی درجا، استخراج اطلاعات و تنظیم خودکار وضعیت/پیگیری'
                    : 'ابتدا متن یادداشت را بنویسید یا با ویس ضبط کنید'
                }
                className="inline-flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-600/15 hover:bg-violet-600/25 disabled:opacity-40 disabled:cursor-not-allowed px-2 py-0.5 text-[11px] text-violet-300 transition"
              >
                <Sparkles className="w-3 h-3" />
                تحلیل متن نامرتب
              </button>
              {undoSummary !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setSummary(undoSummary);
                    setUndoSummary(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 transition"
                >
                  <RotateCcw className="w-3 h-3" />
                  بازگشت به متن قبلی
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {Object.entries(INTERACTION_STATUSES).map(([key, cfg]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatus(key)}
                  className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                    status === key
                      ? cfg.color + ' font-medium'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {cfg.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleLogInteraction} className="space-y-3">
            <div className="relative">
              <textarea
                rows={4}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    handleLogInteraction();
                  }
                }}
                placeholder="خلاصه صحبت چی شد؟ (Ctrl+Enter برای ثبت سریع)"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 pl-24 text-sm text-zinc-100 placeholder-zinc-600 focus:border-blue-500 focus:outline-none resize-none"
              />
              <div className="absolute left-2.5 bottom-2.5">
                <VoiceInputButton value={summary} onChange={setSummary} disabled={submittingLog} compact />
              </div>
            </div>

            <NoteSmartSuggestion
              text={summary}
              currentStatus={status}
              currentFollowupDate={followupDate}
              onApply={({ status: parsedStatus, nextFollowupIso }) => {
                if (parsedStatus) setStatus(parsedStatus);
                if (nextFollowupIso) setFollowupDate(nextFollowupIso);
              }}
              onClearFollowup={() => setFollowupDate('')}
            />

            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-zinc-400 inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  پیگیری بعدی:
                </span>
                {BUSINESS_DAY_CHIPS.map((days) => {
                  const targetDate = addBusinessDays(new Date(), days);
                  return (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setQuickBusinessDayFollowup(days)}
                      title={`تنظیم برای ${formatPersianWeekdayDate(targetDate)} ساعت ۱۰:۰۰`}
                      className="text-[11px] px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
                    >
                      +{days.toLocaleString('fa-IR')} روز کاری ({formatPersianWeekdayDate(targetDate)})
                    </button>
                  );
                })}
                <JalaliDateTimePicker
                  value={followupDate}
                  onChange={setFollowupDate}
                />
              </div>

              <div className="flex items-center gap-2">
                {queueLength > 1 && queueIndex >= 0 && queueIndex < queueLength - 1 && (
                  <button
                    type="button"
                    disabled={submittingLog || !summary.trim()}
                    onClick={() => handleLogInteraction(null, true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 px-3.5 py-2 text-xs font-medium text-emerald-300 transition"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    ثبت و نفر بعدی
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submittingLog || !summary.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
                >
                  <Send className="w-3.5 h-3.5" />
                  ثبت در تایم‌لاین
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Two-column lower section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 min-w-0">
          {/* Timeline (2 cols) */}
          <section className="lg:col-span-2 space-y-3 min-w-0">
            <h3 className="text-sm font-semibold text-zinc-300">
              تاریخچه مکالمات و رادار ({mergedInteractions.length})
            </h3>

            {mergedInteractions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                هنوز هیچ مکالمه‌ای برای این مشتری ثبت نشده.
              </div>
            ) : (
              <div className="space-y-3">
                {mergedInteractions.map((item) => {
                  const isCatalogEvent = Boolean(item._isCatalogEvent);
                  const st = isCatalogEvent
                    ? item._catalogMeta
                    : INTERACTION_STATUSES[item.status] || INTERACTION_STATUSES.answered;
                  const isPendingOffline = Boolean(item._offlinePending);
                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-4 space-y-2 ${
                        isPendingOffline
                          ? 'border-amber-500/40 bg-amber-500/5'
                          : isCatalogEvent
                          ? 'border-sky-500/25 bg-sky-500/[0.04]'
                          : 'border-zinc-800/90 bg-zinc-900/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] border ${st.color}`}>
                            {st.label}
                          </span>
                          {isPendingOffline && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-medium">
                              در صف ثبت آفلاین
                            </span>
                          )}
                          {item.created_by_name && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800/80 text-zinc-400">
                              ثبت: {item.created_by_name}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-zinc-500">
                            {formatPersianDate(item.created_at)}
                          </span>
                          {!isPendingOffline && !isCatalogEvent && (
                            <button
                              onClick={() => handleDeleteInteraction(item.id)}
                              disabled={disableOnlineOnly}
                              title={disableOnlineOnly ? 'حذف در حالت آفلاین غیرفعال است' : 'حذف مکالمه'}
                              className="text-zinc-600 hover:text-rose-400 disabled:opacity-35 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap break-words">
                        {item.summary}
                      </p>
                      {item.next_followup_at && (
                        <div className="pt-1 flex items-center gap-1.5 text-[11px] text-amber-400">
                          <Calendar className="w-3.5 h-3.5" />
                          یادآور پیگیری: {formatPersianDate(item.next_followup_at)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Sidebar: Gallery + Contacts + Short Extra Data & Links (1 col) */}
          <section className="space-y-5">
            {/* Gallery / Attachments with Ctrl+V */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
                  گالری و کارت ویزیت
                </h3>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAttachmentUpload}
                  />
                  <button
                    onClick={() => attachmentInputRef.current?.click()}
                    disabled={uploadingImage}
                    className="text-xs text-blue-400 hover:text-blue-300"
                  >
                    {uploadingImage ? '...' : '+ آپلود'}
                  </button>
                </div>
              </div>

              <p className="text-[10px] text-zinc-500">
                هر اسکرین‌شات یا عکسی رو کپی کردی، همینجا <span className="font-mono text-zinc-300">Ctrl+V</span> بزن تا خودکار ذخیره شه.
              </p>

              {!business.attachments || business.attachments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-[11px] text-zinc-600">
                  تصویری ثبت نشده
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {business.attachments.map((att) => {
                    const url = getMediaUrl(att.file_path);
                    return (
                      <div key={att.id} className="relative group rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950 aspect-square">
                        <img
                          src={url}
                          alt={att.caption || ''}
                          onClick={() => setLightboxUrl(url)}
                          className="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition"
                        />
                        <button
                          onClick={() => handleDeleteAttachment(att.id)}
                          title="حذف تصویر"
                          className="absolute top-1.5 left-1.5 p-1 rounded-lg bg-black/70 text-zinc-300 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Contacts */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3 min-w-0">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-300">اشخاص مرتبط</h3>
                <button
                  onClick={() => setShowContactForm((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  افزودن
                </button>
              </div>

              {showContactForm && (
                <form onSubmit={handleAddContact} className="space-y-2 pt-1 border-t border-zinc-800">
                  <input
                    placeholder="نام و نام خانوادگی"
                    value={contactForm.full_name}
                    onChange={(e) => setContactForm({ ...contactForm, full_name: e.target.value })}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    placeholder="سمت (مالک، مسئول خرید...)"
                    value={contactForm.role}
                    onChange={(e) => setContactForm({ ...contactForm, role: e.target.value })}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    dir="ltr"
                    placeholder="شماره موبایل"
                    value={contactForm.mobile}
                    onChange={(e) => setContactForm({ ...contactForm, mobile: e.target.value })}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                  />
                  <DuplicateRadarBanner phone={contactForm.mobile} excludeBusinessId={business.id} />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-blue-600 hover:bg-blue-500 py-1.5 text-xs font-medium text-white"
                  >
                    ذخیره شخص
                  </button>
                </form>
              )}

              {!business.contacts || business.contacts.length === 0 ? (
                <p className="text-xs text-zinc-500">هنوز شخصی ثبت نشده.</p>
              ) : (
                <div className="space-y-2">
                  {business.contacts.map((c) => (
                    <div key={c.id} className="group rounded-xl bg-zinc-950 border border-zinc-800/80 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-medium text-zinc-200 truncate">{c.full_name || 'بدون نام'}</span>
                          {c.role && <span className="text-[10px] text-zinc-500 shrink-0">({c.role})</span>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleExportBusinessVCard(c)}
                            title="ذخیره این شخص در مخاطبین (.vcf)"
                            className="text-zinc-500 hover:text-emerald-400 p-0.5 transition"
                          >
                            <Contact className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteContact(c.id)}
                            title="حذف شخص"
                            className="text-zinc-600 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      {c.mobile_normalized && (
                        <div className="space-y-1.5 pt-0.5 min-w-0">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <a
                              href={`tel:${c.mobile_normalized}`}
                              onClick={(e) => {
                                if (onStartCall) {
                                  onStartCall({
                                    businessId: business.id,
                                    businessName: business.name || 'مشتری',
                                    contactName: c.full_name || '',
                                    phone: c.mobile_normalized,
                                  });
                                }
                                if (isNativePlatform()) {
                                  e.preventDefault();
                                  openPhoneDialerNativeOrWeb(c.mobile_normalized);
                                }
                              }}
                              className="text-[11px] font-mono text-zinc-400 hover:text-emerald-400 transition"
                              dir="ltr"
                            >
                              {c.mobile_normalized}
                            </a>
                            {toInternationalIranMobile(c.mobile_normalized) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setQuickSendTarget({
                                    phone: c.mobile_normalized,
                                    contactName: c.full_name || '',
                                    contactId: c.id,
                                  })
                                }
                                title="ارسال سریع پیام به این شماره"
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300 transition"
                              >
                                <MessageCircle className="w-3 h-3" />
                                پیام
                              </button>
                            )}
                          </div>
                          {renderGoogleSyncControls(c, 'contact', c.id)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Extra JSONB Data (Short metadata & Clickable Links) */}
            {shortExtraEntries.length > 0 && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-2.5 min-w-0 overflow-hidden">
                <h3 className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-zinc-500" />
                  اطلاعات تکمیلی و لینک‌ها
                </h3>
                <div className="space-y-2 min-w-0">
                  {shortExtraEntries.map(([k, v]) => {
                    const strVal = String(v).trim();
                    const link = isUrl(strVal);
                    return (
                      <div key={k} className="space-y-0.5 text-xs border-b border-zinc-800/60 pb-2 last:border-0 last:pb-0 min-w-0">
                        <div className="text-[11px] text-zinc-500">{k}</div>
                        {link ? (
                          <a
                            href={strVal}
                            target="_blank"
                            rel="noopener noreferrer"
                            dir="ltr"
                            className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 break-all max-w-full text-left"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="break-all">{formatReadableUrl(strVal)}</span>
                          </a>
                        ) : (
                          <div className="text-zinc-200 break-words">{strVal}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
        </>
      )}

      <QuickSendModal
        isOpen={Boolean(quickSendTarget)}
        onClose={() => setQuickSendTarget(null)}
        target={quickSendTarget}
        business={business}
        currentUser={currentUser}
        templates={templates}
        catalogFiles={catalogFiles}
        onOpenTemplateManager={() => {
          setQuickSendTarget(null);
          if (onOpenTemplateManager) onOpenTemplateManager();
        }}
        onLogged={onUpdated}
      />

      <WhatsAppChatDrawer
        isOpen={chatDrawerOpen}
        businessId={business.id}
        businessName={business.name}
        phoneNormalized={business.phone_normalized}
        onClose={() => setChatDrawerOpen(false)}
      />
    </main>
  );
}
