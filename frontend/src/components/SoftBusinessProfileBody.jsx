import React, { useState, useEffect } from 'react';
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
  ChevronDown,
  SkipForward,
  Sparkles,
  ArrowRight,
  PhoneCall,
  MessageCircle,
  Zap,
  Contact,
  CloudOff,
  RefreshCw,
  Ban,
  Folder,
  Users,
  Clock,
  RotateCcw,
  AtSign,
  AlertTriangle,
  MoreHorizontal,
} from 'lucide-react';
import LeadSourcePicker from './LeadSourcePicker';
import JalaliDateTimePicker from './JalaliDateTimePicker';
import DuplicateRadarBanner from './DuplicateRadarBanner';
import VoiceInputButton from './VoiceInputButton';
import NoteSmartSuggestion from './NoteSmartSuggestion';
import SoftBadge, {
  SOFT_CLASSIFICATION_META,
  SOFT_GRADE_META,
  SOFT_ROLE_META,
  SOFT_CHANNEL_META,
  SOFT_INTERACTION_META,
  FolderIcon,
  FolderBadge,
} from './SoftBadge';
import { getMediaUrl } from '../api';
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
  WA_CLASSIFICATION_META,
  CUSTOMER_GRADE_META,
  CUSTOMER_ROLE_META,
  PREFERRED_CHANNEL_META,
  getWhatsAppDirectUrl,
  SOCIAL_PLATFORMS,
  getSocialDirectUrl,
  toEnglishDigits,
} from '../utils/format';
import {
  isNativePlatform,
  openPhoneDialerNativeOrWeb,
  openWhatsAppChatDirect,
} from '../utils/native';

const BUSINESS_DAY_CHIPS = [1, 2, 3, 5];

function isUrl(val) {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim());
}

export default function SoftBusinessProfileBody({
  business,
  quickFollowupActions,
  queueIndex,
  queueLength,
  onPrev,
  onNext,
  onBackMobile,
  onRefresh,
  isRefreshing,
  onStartCall,
  onOpenTagModal,
  // Media & Notice
  avatarUrl,
  avatarInputRef,
  attachmentInputRef,
  handleAvatarChange,
  handleAttachmentUpload,
  handleDeleteAttachment,
  uploadingImage,
  setLightboxUrl,
  // Status flags
  isOfflineTemp,
  disableOnlineOnly,
  isCompetitor,
  // Phone & Socials
  copied,
  copyPhone,
  setQuickSendTarget,
  showSocialForm,
  setShowSocialForm,
  socialForm,
  setSocialForm,
  savingSocial,
  socialError,
  setSocialError,
  copiedSocialId,
  handleAddSocialContact,
  handleDeleteSocialContact,
  handleCopySocialValue,
  // Edit & Delete & Stage
  editing,
  setEditing,
  editForm,
  setEditForm,
  editError,
  startEdit,
  saveEdit,
  confirmDelete,
  setConfirmDelete,
  handleDeleteBusiness,
  movingStage,
  handleClaimFromProfile,
  handleMoveToPool,
  handleExportBusinessVCard,
  setChatDrawerOpen,
  // Qualify, Folders, Tags
  handleQuickQualifyChange,
  handleQuickLeadSourceChange,
  allFolders,
  showFolderPicker,
  setShowFolderPicker,
  folderBtnRef,
  folderPopoverDir,
  setFolderPopoverDir,
  handleToggleProfileFolder,
  availableTags,
  showTagPicker,
  setShowTagPicker,
  tagBtnRef,
  tagPopoverDir,
  setTagPopoverDir,
  handleAttachTag,
  handleDetachTag,
  // Interactions
  status,
  setStatus,
  summary,
  setSummary,
  undoSummary,
  setUndoSummary,
  followupDate,
  setFollowupDate,
  submittingLog,
  quickActionNotice,
  handleInstantQuickAction,
  handleMarkIrrelevant,
  handleOrganizeMessyNote,
  setQuickBusinessDayFollowup,
  handleLogInteraction,
  handleDeleteInteraction,
  mergedInteractions,
  // Contacts
  showContactForm,
  setShowContactForm,
  contactForm,
  setContactForm,
  handleAddContact,
  handleDeleteContact,
  renderGoogleSyncControls,
  // Extra data
  longExtraEntries,
  shortExtraEntries,
}) {
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [openPillMenu, setOpenPillMenu] = useState(null); // 'grade' | 'role' | 'status' | 'channel' | null
  const [mobileSectionTab, setMobileSectionTab] = useState('activity'); // 'activity' | 'details'

  useEffect(() => {
    setMoreMenuOpen(false);
    setOpenPillMenu(null);
    setMobileSectionTab('activity');
  }, [business?.id]);

  const hasWaChat =
    (business.message_count || 0) > 0 ||
    Boolean(business.wa_tier) ||
    business.source === 'whatsapp_dormant';

  const canSendQuickMsg = Boolean(toInternationalIranMobile(business.phone_normalized));
  const waDirectUrl = getWhatsAppDirectUrl(business.phone_normalized);

  const triggerCall = (e) => {
    if (!business.phone_normalized) return;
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
  };

  return (
    <>
      {/* Clean Mobile Sticky Top Bar */}
      <div className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-zinc-800/60 bg-zinc-950/90 backdrop-blur-xl px-3 py-2.5 w-full max-w-full">
        <button
          type="button"
          onClick={onBackMobile}
          className="inline-flex items-center gap-1 rounded-2xl bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-200 active:bg-zinc-800 shrink-0"
        >
          <ArrowRight className="w-4 h-4" />
          {business.stage === 'pool'
            ? 'بایگانی'
            : business.stage === 'phonebook'
            ? 'دفترچه گوشی'
            : 'لیست'}
        </button>

        {queueLength > 1 && queueIndex >= 0 && (
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={queueIndex <= 0}
              title="نفر قبلی"
              className="p-1.5 rounded-xl bg-zinc-900/90 text-zinc-300 disabled:opacity-35"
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
              className="p-1.5 rounded-xl bg-blue-500/15 text-blue-400 disabled:opacity-35"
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
              className="p-2 rounded-2xl bg-zinc-900/90 text-zinc-300 disabled:opacity-60 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
          {business.phone_normalized && (
            <a
              href={`tel:${business.phone_normalized}`}
              onClick={triggerCall}
              className="inline-flex items-center gap-1 rounded-2xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              تماس
            </a>
          )}
        </div>
      </div>

      <div className="max-w-6xl mx-auto w-full min-w-0 p-3.5 sm:p-5 md:p-6 pb-24 md:pb-8 space-y-4">
        {/* Minimal Desktop Navigation Bar */}
        {(onBackMobile || onRefresh || (queueLength > 1 && queueIndex >= 0)) && (
          <div className="hidden md:flex items-center justify-between gap-2 px-1 text-xs">
            <div className="flex items-center gap-3 min-w-0">
              {onBackMobile && (
                <button
                  type="button"
                  onClick={onBackMobile}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-zinc-900/80 hover:bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-zinc-300 transition"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  بازگشت به{' '}
                  {business.stage === 'pool'
                    ? 'بایگانی'
                    : business.stage === 'phonebook'
                    ? 'دفترچه گوشی'
                    : 'لیست'}
                </button>
              )}
              {queueLength > 1 && queueIndex >= 0 && (
                <span className="text-zinc-500">
                  مشتری <strong className="text-zinc-200">{queueIndex + 1}</strong> از{' '}
                  <strong className="text-zinc-200">{queueLength}</strong>
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={isRefreshing}
                  title="بروزرسانی اطلاعات"
                  className="inline-flex items-center gap-1 rounded-2xl bg-zinc-900/80 hover:bg-zinc-800 px-3 py-1.5 text-zinc-300 disabled:opacity-60 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  بروزرسانی
                </button>
              )}
              {queueLength > 1 && queueIndex >= 0 && (
                <>
                  <button
                    type="button"
                    onClick={onPrev}
                    disabled={queueIndex <= 0}
                    title="نفر قبلی (Alt+↑)"
                    className="inline-flex items-center gap-1 rounded-2xl bg-zinc-900/80 hover:bg-zinc-800 px-3 py-1.5 text-zinc-300 disabled:opacity-35 transition"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    قبلی
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    disabled={queueIndex >= queueLength - 1}
                    title="نفر بعدی (Alt+↓)"
                    className="inline-flex items-center gap-1 rounded-2xl bg-blue-500/15 hover:bg-blue-500/25 px-3 py-1.5 text-blue-400 font-medium disabled:opacity-35 transition"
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
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-xs text-amber-300 flex items-center gap-2.5">
            <CloudOff className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              {isOfflineTemp
                ? 'این مشتری در حالت آفلاین ثبت شده و به محض اتصال اینترنت در سرور ذخیره می‌شود.'
                : 'حالت آفلاین: نمایش خلاصه ذخیره‌شده مشتری. پس از اتصال اینترنت، جزئیات کامل بارگذاری می‌شود.'}
            </span>
          </div>
        )}

        {/* Competitor Red Alert Banner */}
        {isCompetitor && (
          <div className="rounded-3xl border border-rose-500/50 bg-rose-500/10 px-4 py-3.5 text-xs text-rose-200 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <div className="font-bold text-rose-300 text-sm">
                هشدار: این مخاطب «رقیب» است
              </div>
              <p className="text-rose-200/85">
                پیش از ارسال لیست قیمت، کاتالوگ، موجودی یا شرایط همکاری دقت کنید.
              </p>
            </div>
          </div>
        )}

        {/* HERO STRIP CARD (Calm, Clean, Clickable Inline Pills) */}
        <section
          className={`rounded-3xl p-4 sm:p-5 space-y-4 relative ${
            isCompetitor
              ? 'bg-rose-500/8 ring-1 ring-rose-500/35'
              : 'soft-surface'
          }`}
        >
          {!editing ? (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                {/* Identity */}
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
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
                        className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover ring-1 ring-zinc-700/60"
                      />
                    ) : (
                      <div
                        className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br border flex items-center justify-center text-lg sm:text-xl font-bold ${getAvatarClasses(
                          business.id
                        )}`}
                      >
                        {getAvatarInitial(business.name)}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      title="تغییر عکس پروفایل"
                      className="absolute inset-0 rounded-2xl bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition"
                    >
                      <Camera className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2
                        dir="auto"
                        className="text-lg sm:text-xl font-bold text-zinc-100 break-words"
                      >
                        {business.name || 'مشتری بدون نام'}
                      </h2>
                      {business.contact_suffix && (
                        <span
                          dir="ltr"
                          title="پسوند مخاطب در گوشی"
                          className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300"
                        >
                          [{business.contact_suffix}]
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap text-xs text-zinc-400">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full ${
                          business.stage === 'pool'
                            ? 'bg-cyan-500/12 text-cyan-400'
                            : business.stage === 'phonebook'
                            ? 'bg-violet-500/12 text-violet-400'
                            : business.stage === 'archived'
                            ? 'bg-zinc-800 text-zinc-400'
                            : 'bg-blue-500/12 text-blue-400'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            business.stage === 'pool'
                              ? 'bg-cyan-400'
                              : business.stage === 'phonebook'
                              ? 'bg-violet-400'
                              : business.stage === 'archived'
                              ? 'bg-zinc-500'
                              : 'bg-blue-400'
                          }`}
                        />
                        {business.stage === 'pool'
                          ? 'بایگانی واتساپ'
                          : business.stage === 'phonebook'
                          ? 'دفترچه گوشی'
                          : business.stage === 'archived'
                          ? 'بایگانی‌شده'
                          : 'مشتری فعال'}
                      </span>

                      {(business.city || business.district) && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          {[business.city, business.district].filter(Boolean).join(' — ')}
                        </span>
                      )}

                      {business.created_by_name && (
                        <span className="text-[11px] text-zinc-500">
                          ثبت: {business.created_by_name}
                        </span>
                      )}
                    </div>

                    {business.address && (
                      <p className="text-xs text-zinc-400/90 leading-relaxed break-words">
                        {business.address}
                      </p>
                    )}
                  </div>
                </div>

                {/* Primary Actions: Call + Message + Optional Claim + More Menu */}
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  {business.phone_normalized && (
                    <a
                      href={`tel:${business.phone_normalized}`}
                      onClick={triggerCall}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition active:scale-[0.98]"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      تماس
                    </a>
                  )}

                  {canSendQuickMsg && (
                    <button
                      type="button"
                      onClick={() =>
                        setQuickSendTarget({
                          phone: business.phone_normalized,
                          contactName: business.contacts?.[0]?.full_name || '',
                          contactId: business.contacts?.[0]?.id || null,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition active:scale-[0.98]"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      پیام سریع
                    </button>
                  )}

                  {(business.stage === 'pool' || business.stage === 'phonebook') && (
                    <button
                      type="button"
                      disabled={movingStage}
                      onClick={() => handleClaimFromProfile(true)}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-500/15 hover:bg-amber-500/25 px-3.5 py-2 text-xs font-semibold text-amber-400 disabled:opacity-40 transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      امروز من
                    </button>
                  )}

                  {/* Overflow More Menu (⋯) */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPillMenu(null);
                        setMoreMenuOpen((v) => !v);
                      }}
                      title="عملیات بیشتر"
                      aria-label="عملیات بیشتر"
                      className="p-2 rounded-2xl bg-zinc-800/70 hover:bg-zinc-800 text-zinc-300 transition"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>

                    {moreMenuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setConfirmDelete(false);
                          }}
                        />
                        <div className="absolute left-0 top-full mt-2 w-56 rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl p-1.5 z-40 space-y-0.5 text-xs">
                          {hasWaChat && (
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                setChatDrawerOpen(true);
                              }}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-cyan-300 hover:bg-zinc-800/80 text-right transition"
                            >
                              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                مشاهده کل چت ({(business.message_count || 0).toLocaleString('fa-IR')})
                              </span>
                            </button>
                          )}

                          {waDirectUrl && (
                            <a
                              href={waDirectUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => {
                                setMoreMenuOpen(false);
                                if (isNativePlatform()) {
                                  e.preventDefault();
                                  openWhatsAppChatDirect(business.phone_normalized, { business });
                                }
                              }}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-emerald-300 hover:bg-zinc-800/80 text-right transition"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              <span>مشاهده در واتساپ</span>
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              handleExportBusinessVCard(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-zinc-200 hover:bg-zinc-800/80 text-right transition"
                          >
                            <Contact className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>ذخیره در مخاطبین گوشی</span>
                          </button>

                          {(business.stage === 'pool' || business.stage === 'phonebook') && (
                            <button
                              type="button"
                              disabled={movingStage}
                              onClick={() => {
                                setMoreMenuOpen(false);
                                handleClaimFromProfile(false);
                              }}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-blue-300 hover:bg-zinc-800/80 text-right transition"
                            >
                              <Users className="w-3.5 h-3.5 shrink-0" />
                              <span>انتقال به همه مخاطبین</span>
                            </button>
                          )}

                          {business.stage === 'active' && (
                            <button
                              type="button"
                              disabled={movingStage || disableOnlineOnly}
                              onClick={() => {
                                setMoreMenuOpen(false);
                                handleMoveToPool();
                              }}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-cyan-300 hover:bg-zinc-800/80 disabled:opacity-40 text-right transition"
                            >
                              <Database className="w-3.5 h-3.5 shrink-0" />
                              <span>انتقال به بایگانی</span>
                            </button>
                          )}

                          <div className="my-1 border-t border-zinc-800/80" />

                          <button
                            type="button"
                            disabled={disableOnlineOnly}
                            onClick={() => {
                              setMoreMenuOpen(false);
                              startEdit();
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-zinc-200 hover:bg-zinc-800/80 disabled:opacity-40 text-right transition"
                          >
                            <Edit3 className="w-3.5 h-3.5 shrink-0" />
                            <span>ویرایش اطلاعات مشتری</span>
                          </button>

                          {!confirmDelete ? (
                            <button
                              type="button"
                              disabled={disableOnlineOnly}
                              onClick={() => setConfirmDelete(true)}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 text-right transition"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>حذف مشتری</span>
                            </button>
                          ) : (
                            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-500/15">
                              <button
                                type="button"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  handleDeleteBusiness();
                                }}
                                className="text-rose-300 font-bold hover:text-rose-200"
                              >
                                تأیید حذف قطعی؟
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(false)}
                                className="text-zinc-400 hover:text-zinc-200"
                              >
                                انصراف
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Inline Clickable Qualification Pills (Minimal Icon Pills — No Loud Colors) */}
              <div className="flex items-center gap-2 flex-wrap pt-1">
                {/* Pill 1: Customer Grade */}
                <div className="relative">
                  {(() => {
                    const m = business.customer_grade && SOFT_GRADE_META[business.customer_grade];
                    const Icon = m?.icon;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setOpenPillMenu((cur) => (cur === 'grade' ? null : 'grade'));
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                          m
                            ? 'soft-pill-muted hover:bg-zinc-800'
                            : 'bg-zinc-800/50 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {Icon && <Icon className={`w-3 h-3 shrink-0 ${m.iconCls}`} />}
                        <span>{m ? m.label : 'سطح مشتری'}</span>
                        <ChevronDown className="w-3 h-3 opacity-60" />
                      </button>
                    );
                  })()}
                  {openPillMenu === 'grade' && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setOpenPillMenu(null)} />
                      <div className="absolute right-0 top-full mt-1.5 w-48 rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl p-1.5 z-40 space-y-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenPillMenu(null);
                            handleQuickQualifyChange('customer_grade', '');
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-400 hover:bg-zinc-800 text-right"
                        >
                          <span>نامشخص</span>
                          {!business.customer_grade && <Check className="w-3.5 h-3.5 text-blue-400" />}
                        </button>
                        {Object.entries(SOFT_GRADE_META).map(([k, m]) => {
                          const Icon = m.icon;
                          return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => {
                                setOpenPillMenu(null);
                                handleQuickQualifyChange('customer_grade', k);
                              }}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-200 hover:bg-zinc-800 text-right"
                            >
                              <span className="inline-flex items-center gap-2">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${m.iconCls}`} />
                                {m.label}
                              </span>
                              {business.customer_grade === k && <Check className="w-3.5 h-3.5 text-blue-400" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                {/* Pill 2: Customer Role */}
                <div className="relative">
                  {(() => {
                    const m = business.customer_role && SOFT_ROLE_META[business.customer_role];
                    const Icon = m?.icon;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setOpenPillMenu((cur) => (cur === 'role' ? null : 'role'));
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                          m?.isDanger
                            ? 'bg-rose-500/12 border border-rose-500/35 text-rose-300 font-semibold'
                            : m
                            ? 'soft-pill-muted hover:bg-zinc-800'
                            : 'bg-zinc-800/50 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {Icon && <Icon className={`w-3 h-3 shrink-0 ${m.iconCls}`} />}
                        <span>{m ? m.label : 'نقش مشتری'}</span>
                        <ChevronDown className="w-3 h-3 opacity-60" />
                      </button>
                    );
                  })()}
                  {openPillMenu === 'role' && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setOpenPillMenu(null)} />
                      <div className="absolute right-0 top-full mt-1.5 w-48 rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl p-1.5 z-40 space-y-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenPillMenu(null);
                            handleQuickQualifyChange('customer_role', '');
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-400 hover:bg-zinc-800 text-right"
                        >
                          <span>نامشخص</span>
                          {!business.customer_role && <Check className="w-3.5 h-3.5 text-blue-400" />}
                        </button>
                        {Object.entries(SOFT_ROLE_META).map(([k, m]) => {
                          const Icon = m.icon;
                          return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => {
                                setOpenPillMenu(null);
                                handleQuickQualifyChange('customer_role', k);
                              }}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-200 hover:bg-zinc-800 text-right"
                            >
                              <span className="inline-flex items-center gap-2">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${m.iconCls}`} />
                                {m.label}
                              </span>
                              {business.customer_role === k && <Check className="w-3.5 h-3.5 text-blue-400" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                {/* Pill 3: Purchase / WA Classification */}
                <div className="relative">
                  {(() => {
                    const m =
                      business.wa_classification &&
                      SOFT_CLASSIFICATION_META[business.wa_classification];
                    const Icon = m?.icon;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setOpenPillMenu((cur) => (cur === 'status' ? null : 'status'));
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                          m
                            ? 'soft-pill-muted hover:bg-zinc-800'
                            : 'bg-zinc-800/50 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {Icon && <Icon className={`w-3 h-3 shrink-0 ${m.iconCls}`} />}
                        <span>{m ? m.label : 'وضعیت خرید'}</span>
                        <ChevronDown className="w-3 h-3 opacity-60" />
                      </button>
                    );
                  })()}
                  {openPillMenu === 'status' && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setOpenPillMenu(null)} />
                      <div className="absolute right-0 top-full mt-1.5 w-52 rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl p-1.5 z-40 space-y-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenPillMenu(null);
                            handleQuickQualifyChange('wa_classification', '');
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-400 hover:bg-zinc-800 text-right"
                        >
                          <span>نامشخص</span>
                          {!business.wa_classification && <Check className="w-3.5 h-3.5 text-blue-400" />}
                        </button>
                        {Object.entries(SOFT_CLASSIFICATION_META).map(([k, m]) => {
                          const Icon = m.icon;
                          return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => {
                                setOpenPillMenu(null);
                                handleQuickQualifyChange('wa_classification', k);
                              }}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-200 hover:bg-zinc-800 text-right"
                            >
                              <span className="inline-flex items-center gap-2">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${m.iconCls}`} />
                                {m.label}
                              </span>
                              {business.wa_classification === k && <Check className="w-3.5 h-3.5 text-blue-400" />}
                            </button>
                          );
                        })}
                        {business.wa_classification_manual && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenPillMenu(null);
                              handleQuickQualifyChange('wa_classification', '__auto__');
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-amber-300 hover:bg-zinc-800 text-right border-t border-zinc-800/80 mt-1 pt-2"
                          >
                            <span>↺ بازگشت به محاسبه خودکار</span>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Pill 4: Preferred Chat Channel */}
                <div className="relative">
                  {(() => {
                    const m =
                      business.preferred_channel && SOFT_CHANNEL_META[business.preferred_channel];
                    const Icon = m?.icon || MessageCircle;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setOpenPillMenu((cur) => (cur === 'channel' ? null : 'channel'));
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                          m
                            ? 'soft-pill-muted hover:bg-zinc-800'
                            : 'bg-zinc-800/50 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        <Icon className={`w-3 h-3 shrink-0 ${m ? m.iconCls : 'text-zinc-500'}`} />
                        <span>{m ? `چت: ${m.label}` : 'پیام‌رسان اصلی'}</span>
                        <ChevronDown className="w-3 h-3 opacity-60" />
                      </button>
                    );
                  })()}
                  {openPillMenu === 'channel' && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setOpenPillMenu(null)} />
                      <div className="absolute right-0 top-full mt-1.5 w-48 rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl p-1.5 z-40 space-y-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenPillMenu(null);
                            handleQuickQualifyChange('preferred_channel', '');
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-400 hover:bg-zinc-800 text-right"
                        >
                          <span>نامشخص</span>
                          {!business.preferred_channel && <Check className="w-3.5 h-3.5 text-blue-400" />}
                        </button>
                        {Object.entries(SOFT_CHANNEL_META).map(([k, m]) => {
                          const Icon = m.icon;
                          return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => {
                                setOpenPillMenu(null);
                                handleQuickQualifyChange('preferred_channel', k);
                              }}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-zinc-200 hover:bg-zinc-800 text-right"
                            >
                              <span className="inline-flex items-center gap-2">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${m.iconCls}`} />
                                {m.label}
                              </span>
                              {business.preferred_channel === k && <Check className="w-3.5 h-3.5 text-blue-400" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                {/* Quick WhatsApp History Chip */}
                {hasWaChat && (
                  <button
                    type="button"
                    onClick={() => setChatDrawerOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium soft-pill-muted hover:bg-zinc-800 transition"
                  >
                    <MessageSquare className="w-3 h-3 text-cyan-400" />
                    تاریخچه چت ({(business.message_count || 0).toLocaleString('fa-IR')})
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Inline Edit Form */
            <div className="space-y-3">
              {editError && (
                <div className="rounded-2xl border border-rose-500/40 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
                  {editError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  placeholder="نام فروشگاه"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
                <input
                  dir="ltr"
                  placeholder="شماره تلفن"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-sm text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                />
                <input
                  placeholder="شهر"
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                  className="rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
                <input
                  placeholder="منطقه / بازار"
                  value={editForm.district}
                  onChange={(e) => setEditForm({ ...editForm, district: e.target.value })}
                  className="rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <DuplicateRadarBanner phone={editForm.phone} excludeBusinessId={business.id} />
              <input
                placeholder="آدرس کامل"
                value={editForm.address}
                onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                className="w-full rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-400 shrink-0">منبع سرنخ:</span>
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
                    className="flex-1 rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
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

              <div className="rounded-2xl soft-inset p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-300">پیام‌رسان‌ها و شبکه‌های اجتماعی</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm((prev) => ({
                        ...prev,
                        social_contacts: [
                          ...(prev.social_contacts || []),
                          { platform: 'whatsapp', value: '', note: '' },
                        ],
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
                        className="sm:col-span-3 rounded-xl border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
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
                        className="sm:col-span-4 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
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
                        className="sm:col-span-4 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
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
                        className="sm:col-span-1 p-1.5 rounded-xl text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-2xl px-4 py-2 text-xs text-zinc-400 hover:bg-zinc-800"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={saveEdit}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white"
                >
                  <Save className="w-3.5 h-3.5" />
                  ذخیره تغییرات
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Mobile Segmented Switcher (Activity vs Details) */}
        <div className="lg:hidden flex items-center p-1 rounded-2xl bg-zinc-800/55">
          <button
            type="button"
            onClick={() => setMobileSectionTab('activity')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold transition ${
              mobileSectionTab === 'activity'
                ? 'bg-zinc-900 text-zinc-100 shadow-sm'
                : 'text-zinc-400'
            }`}
          >
            فعالیت و یادداشت ({mergedInteractions.length.toLocaleString('fa-IR')})
          </button>
          <button
            type="button"
            onClick={() => setMobileSectionTab('details')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold transition ${
              mobileSectionTab === 'details'
                ? 'bg-zinc-900 text-zinc-100 shadow-sm'
                : 'text-zinc-400'
            }`}
          >
            مشخصات و پرونده
          </button>
        </div>

        {/* Two-Column Workspace (Desktop: 8 cols Action + Timeline | 4 cols Inspector) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
          {/* MAIN COLUMN: Quick Log + Timeline */}
          <div
            className={`lg:col-span-8 space-y-4 min-w-0 ${
              mobileSectionTab === 'activity' ? 'block' : 'hidden lg:block'
            }`}
          >
            {/* Long Research / Evidence Notes */}
            {longExtraEntries.length > 0 && (
              <section className="rounded-3xl bg-indigo-500/8 ring-1 ring-indigo-500/20 p-4 sm:p-5 space-y-3 min-w-0 overflow-hidden">
                {longExtraEntries.map(([k, v]) => (
                  <div key={k} className="space-y-1.5 min-w-0">
                    <h3 className="text-xs font-semibold text-indigo-400 flex items-center gap-1.5">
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

            {/* Unified Calm Interaction Composer + Compact 1-Click Chips */}
            <section className="rounded-3xl soft-surface p-4 sm:p-5 space-y-3.5 min-w-0">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-blue-400" />
                    ثبت مکالمه و پیگیری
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
                    className="inline-flex items-center gap-1 rounded-full bg-violet-500/12 hover:bg-violet-500/20 disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1 text-[11px] font-medium text-violet-400 transition"
                  >
                    <Sparkles className="w-3 h-3" />
                    تحلیل متن
                  </button>
                  {undoSummary !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setSummary(undoSummary);
                        setUndoSummary(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-zinc-800/80 hover:bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-300 transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      بازگشت
                    </button>
                  )}
                </div>

                {quickActionNotice && (
                  <span className="text-[11px] text-emerald-400 bg-emerald-500/12 rounded-full px-3 py-1 font-medium">
                    {quickActionNotice}
                  </span>
                )}
              </div>

              {/* Status Pills (Minimal Icon Chips) */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {Object.entries(SOFT_INTERACTION_META).map(([key, cfg]) => {
                  const Icon = cfg.icon;
                  const active = status === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatus(key)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] transition ${
                        active
                          ? 'soft-pill-muted ring-1 ring-blue-500/45 text-zinc-100 font-semibold'
                          : 'bg-zinc-800/45 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                      }`}
                    >
                      <Icon className={`w-3 h-3 shrink-0 ${active ? cfg.iconCls : 'text-zinc-500'}`} />
                      {cfg.label}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleLogInteraction} className="space-y-3">
                <div className="relative">
                  <textarea
                    rows={3}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        handleLogInteraction();
                      }
                    }}
                    placeholder="خلاصه صحبت چی شد؟ (Ctrl+Enter برای ثبت سریع)"
                    className="w-full rounded-2xl border border-zinc-800/70 bg-zinc-950/75 p-3.5 pl-24 text-sm text-zinc-100 placeholder-zinc-500 focus:border-blue-500/70 focus:outline-none resize-none leading-relaxed"
                  />
                  <div className="absolute left-2.5 bottom-2.5">
                    <VoiceInputButton
                      value={summary}
                      onChange={setSummary}
                      disabled={submittingLog}
                      compact
                    />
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
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-zinc-500 inline-flex items-center gap-1 ml-1">
                      <Calendar className="w-3.5 h-3.5" />
                      پیگیری:
                    </span>
                    {BUSINESS_DAY_CHIPS.map((days) => {
                      const targetDate = addBusinessDays(new Date(), days);
                      return (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setQuickBusinessDayFollowup(days)}
                          title={`تنظیم برای ${formatPersianWeekdayDate(targetDate)} ساعت ۱۰:۰۰`}
                          className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-800/65 hover:bg-zinc-800 text-zinc-300 transition"
                        >
                          +{days.toLocaleString('fa-IR')} روز
                        </button>
                      );
                    })}
                    <JalaliDateTimePicker value={followupDate} onChange={setFollowupDate} />
                  </div>

                  <div className="flex items-center gap-2">
                    {queueLength > 1 && queueIndex >= 0 && queueIndex < queueLength - 1 && (
                      <button
                        type="button"
                        disabled={submittingLog || !summary.trim()}
                        onClick={() => handleLogInteraction(null, true)}
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 px-3.5 py-2 text-xs font-semibold text-emerald-400 transition"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                        ثبت و بعدی
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={submittingLog || !summary.trim()}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white shadow-sm transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                      ثبت یادداشت
                    </button>
                  </div>
                </div>
              </form>

              {/* Compact 1-Click Quick Followups Strip */}
              <div className="pt-3 border-t border-zinc-800/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-500 inline-flex items-center gap-1">
                    <Zap className="w-3 h-3 text-amber-400" />
                    ثبت تک‌کلیکی (بدون نیاز به تایپ):
                  </span>
                  <button
                    type="button"
                    disabled={submittingLog}
                    onClick={handleMarkIrrelevant}
                    title="ثبت به عنوان نامرتبط و پاک‌سازی خودکار از گوگل کانتکتس"
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-800/60 hover:bg-rose-500/15 hover:text-rose-400 px-2.5 py-1 text-[10px] text-zinc-400 transition"
                  >
                    <Ban className="w-3 h-3" />
                    نامرتبط
                  </button>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {quickFollowupActions.map((act) => {
                    const targetDate = addBusinessDays(new Date(), act.days);
                    return (
                      <button
                        key={act.key}
                        type="button"
                        disabled={submittingLog}
                        onClick={() => handleInstantQuickAction(act)}
                        title={`${formatPersianWeekdayDate(targetDate)} — ۱۰:۰۰`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800/55 hover:bg-zinc-800 px-3 py-1.5 text-[11px] text-zinc-200 disabled:opacity-40 transition"
                      >
                        <span className="font-medium">{act.label}</span>
                        <span className="text-[10px] text-zinc-500 hidden sm:inline">
                          ({formatPersianWeekdayDate(targetDate)})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Timeline Section */}
            <section className="space-y-3 min-w-0">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-xs font-bold text-zinc-400">
                  تاریخچه مکالمات و رادار ({mergedInteractions.length.toLocaleString('fa-IR')})
                </h3>
                {hasWaChat && (
                  <button
                    type="button"
                    onClick={() => setChatDrawerOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 transition"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    باز کردن چت واتساپ
                  </button>
                )}
              </div>

              {mergedInteractions.length === 0 ? (
                <div className="rounded-3xl soft-surface p-8 text-center text-xs text-zinc-500">
                  هنوز هیچ مکالمه‌ای برای این مشتری ثبت نشده.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {mergedInteractions.map((item) => {
                    const isCatalogEvent = Boolean(item._isCatalogEvent);
                    const st = isCatalogEvent
                      ? item._catalogMeta
                      : INTERACTION_STATUSES[item.status] || INTERACTION_STATUSES.answered;
                    const isPendingOffline = Boolean(item._offlinePending);
                    return (
                      <div
                        key={item.id}
                        className={`rounded-3xl p-4 space-y-2 ${
                          isPendingOffline
                            ? 'bg-amber-500/8 ring-1 ring-amber-500/30'
                            : isCatalogEvent
                            ? 'bg-sky-500/[0.06] ring-1 ring-sky-500/25'
                            : 'soft-surface'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2.5 py-0.5 rounded-full text-[11px] border ${st.color}`}>
                              {st.label}
                            </span>
                            {isPendingOffline && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-medium">
                                در صف ثبت آفلاین
                              </span>
                            )}
                            {item.created_by_name && (
                              <span className="text-[11px] text-zinc-500">
                                {item.created_by_name}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-zinc-500">
                              {formatPersianDate(item.created_at)}
                            </span>
                            {!isPendingOffline && !isCatalogEvent && (
                              <button
                                type="button"
                                onClick={() => handleDeleteInteraction(item.id)}
                                disabled={disableOnlineOnly}
                                title={
                                  disableOnlineOnly
                                    ? 'حذف در حالت آفلاین غیرفعال است'
                                    : 'حذف مکالمه'
                                }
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
          </div>

          {/* INSPECTOR SIDEBAR COLUMN (Notion-like Calm Properties + Contacts + Gallery) */}
          <aside
            className={`lg:col-span-4 space-y-4 min-w-0 ${
              mobileSectionTab === 'details' ? 'block' : 'hidden lg:block'
            }`}
          >
            {/* Unified Properties Inspector Card */}
            <div className="rounded-3xl soft-surface p-4 space-y-4 divide-y divide-zinc-800/60">
              {/* Property 1: Phone & Socials */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-zinc-500">تماس و پیام‌رسان‌ها</span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSocialForm((s) => !s);
                      setSocialError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 hover:text-blue-300"
                  >
                    <Plus className="w-3 h-3" />
                    پیام‌رسان
                  </button>
                </div>

                {business.phone_normalized ? (
                  <div className="flex items-center justify-between gap-2 rounded-2xl soft-inset px-3 py-2">
                    <a
                      href={`tel:${business.phone_normalized}`}
                      onClick={triggerCall}
                      className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-zinc-100 hover:text-emerald-400 transition"
                      dir="ltr"
                    >
                      <Phone className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      {business.phone_normalized}
                    </a>
                    <button
                      type="button"
                      onClick={copyPhone}
                      title="کپی شماره"
                      className="p-1.5 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-zinc-500">شماره اصلی ثبت نشده</div>
                )}

                {socialError && (
                  <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3 py-2 text-xs text-rose-300">
                    {socialError}
                  </div>
                )}

                {showSocialForm && (
                  <form
                    onSubmit={handleAddSocialContact}
                    className="rounded-2xl soft-inset p-3 space-y-2"
                  >
                    <div className="grid grid-cols-1 gap-2">
                      <select
                        value={socialForm.platform}
                        onChange={(e) => setSocialForm({ ...socialForm, platform: e.target.value })}
                        className="rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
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
                        placeholder={
                          (SOCIAL_PLATFORMS[socialForm.platform] || SOCIAL_PLATFORMS.other)
                            .placeholder
                        }
                        className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={socialForm.note}
                        onChange={(e) => setSocialForm({ ...socialForm, note: e.target.value })}
                        placeholder="توضیح کوتاه (اختیاری)"
                        className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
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
                        className="rounded-xl px-3 py-1 text-xs text-zinc-400 hover:bg-zinc-800"
                      >
                        انصراف
                      </button>
                      <button
                        type="submit"
                        disabled={savingSocial || !socialForm.value.trim()}
                        className="rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3.5 py-1 text-xs font-medium text-white"
                      >
                        {savingSocial ? '...' : 'ذخیره'}
                      </button>
                    </div>
                  </form>
                )}

                {(business.social_contacts || []).length > 0 && (
                  <div className="space-y-1.5">
                    {business.social_contacts.map((sc) => {
                      const pCfg = SOCIAL_PLATFORMS[sc.platform] || SOCIAL_PLATFORMS.other;
                      const directUrl = getSocialDirectUrl(sc.platform, sc.value);
                      return (
                        <div
                          key={sc.id}
                          className="rounded-2xl soft-inset px-3 py-2 flex items-center justify-between gap-2 min-w-0"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${pCfg.badge}`}
                              >
                                <AtSign className="w-2.5 h-2.5" />
                                {pCfg.label}
                              </span>
                              <span className="text-xs font-mono text-zinc-100 truncate" dir="ltr">
                                {sc.value}
                              </span>
                            </div>
                            {sc.note && <p className="text-[11px] text-zinc-400 truncate">{sc.note}</p>}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopySocialValue(sc)}
                              title="کپی"
                              className="p-1.5 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 transition"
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
                                className="p-1.5 rounded-xl bg-emerald-500/12 text-emerald-400 hover:bg-emerald-500/20 transition"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteSocialContact(sc.id)}
                              title="حذف"
                              className="p-1.5 rounded-xl text-zinc-500 hover:text-rose-400 transition"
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

              {/* Property 2: Product Folders */}
              <div className="pt-3.5 space-y-2">
                <span className="text-[11px] font-semibold text-zinc-500 inline-flex items-center gap-1.5">
                  <Folder className="w-3.5 h-3.5 text-zinc-400" />
                  پوشه‌های محصولی
                </span>
                <div className="flex items-center flex-wrap gap-1.5">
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
                          setFolderPopoverDir(
                            rect.top > 250 && window.innerHeight - rect.bottom < 250 ? 'up' : 'down'
                          );
                        }
                        setShowTagPicker(false);
                        setShowFolderPicker((s) => !s);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-zinc-800/60 hover:bg-zinc-800 text-zinc-300 transition"
                    >
                      <Plus className="w-3 h-3" />
                      پوشه
                    </button>
                    {showFolderPicker && (
                      <>
                        <div
                          className="fixed inset-0 z-20"
                          onClick={() => setShowFolderPicker(false)}
                        />
                        <div
                          className={`absolute right-0 w-56 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-30 space-y-1 max-h-56 overflow-y-auto ${
                            folderPopoverDir === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
                          }`}
                        >
                          {allFolders.map((f) => {
                            const checked = (business.folders || []).some((bf) => bf.id === f.id);
                            return (
                              <label
                                key={f.id}
                                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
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
              </div>

              {/* Property 3: Tags */}
              <div className="pt-3.5 space-y-2">
                <span className="text-[11px] font-semibold text-zinc-500">تگ‌ها</span>
                <div className="flex items-center flex-wrap gap-1.5">
                  {(business.tags || []).map((tag) => (
                    <span
                      key={tag.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] bg-zinc-800/70 text-zinc-200"
                    >
                      <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                      {tag.name}
                      <button
                        type="button"
                        onClick={() => handleDetachTag(tag.id)}
                        className="text-zinc-500 hover:text-rose-400"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-zinc-800/60 hover:bg-zinc-800 text-zinc-300 transition"
                    >
                      <Plus className="w-3 h-3" />
                      تگ
                    </button>
                    {showTagPicker && (
                      <>
                        <div className="fixed inset-0 z-20" onClick={() => setShowTagPicker(false)} />
                        <div
                          className={`absolute right-0 w-56 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl p-2 z-30 space-y-1 ${
                            tagPopoverDir === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
                          }`}
                        >
                          {availableTags.length === 0 ? (
                            <p className="text-xs text-zinc-500 p-2 text-center">
                              تگ اضافه نشده‌ای باقی نمانده
                            </p>
                          ) : (
                            <div className="max-h-48 overflow-y-auto space-y-0.5">
                              {availableTags.map((t) => (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => handleAttachTag(t.id)}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs text-zinc-200 hover:bg-zinc-800 text-right"
                                >
                                  <Tag className="w-3 h-3 text-zinc-400 shrink-0" />
                                  <span className="truncate">{t.name}</span>
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="pt-1 border-t border-zinc-800">
                            <button
                              type="button"
                              onClick={() => {
                                setShowTagPicker(false);
                                onOpenTagModal();
                              }}
                              className="w-full text-center py-1.5 text-xs text-blue-400 hover:bg-blue-500/10 rounded-xl"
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

              {/* Property 4: Key Dates */}
              <div className="pt-3.5 space-y-1.5">
                <span className="text-[11px] font-semibold text-zinc-500 inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  تاریخ‌های کلیدی
                </span>
                {business.wa_first_msg_date ||
                business.wa_last_msg_date ||
                business.wa_last_customer_date ||
                business.wa_last_out_msg_date ? (
                  <div className="space-y-1.5 text-xs text-zinc-300">
                    {business.wa_first_msg_date && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">اولین تماس</span>
                        <span className="font-medium">
                          {formatPersianDate(business.wa_first_msg_date)}
                        </span>
                      </div>
                    )}
                    {business.wa_last_msg_date && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">آخرین پیام</span>
                        <span className="font-medium">
                          {formatPersianDate(business.wa_last_msg_date)}
                        </span>
                      </div>
                    )}
                    {business.wa_last_customer_date && (
                      <div className="flex items-center justify-between gap-2 text-emerald-400">
                        <span className="opacity-80">پاسخ مشتری</span>
                        <span className="font-medium">
                          {formatPersianDate(business.wa_last_customer_date)}
                        </span>
                      </div>
                    )}
                    {business.wa_last_out_msg_date && (
                      <div className="flex items-center justify-between gap-2 text-sky-400">
                        <span className="opacity-80">صدا زدن</span>
                        <span className="font-medium">
                          {formatPersianDate(business.wa_last_out_msg_date)}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500">ثبت در CRM</span>
                    <span className="text-zinc-300">{formatPersianDate(business.created_at)}</span>
                  </div>
                )}
              </div>

              {/* Property 5: Lead Source */}
              <div className="pt-3.5 space-y-2">
                <span className="text-[11px] font-semibold text-zinc-500">منبع مشتری</span>
                <LeadSourcePicker
                  value={business.lead_source || ''}
                  onChange={handleQuickLeadSourceChange}
                  compact
                />
                {business.source &&
                  (isHttpUrl(business.source) ? (
                    <a
                      href={business.source}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      title={business.source}
                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full bg-blue-500/12 text-blue-400 hover:bg-blue-500/20 max-w-full truncate transition"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span className="truncate">{formatSourceLabel(business.source)}</span>
                    </a>
                  ) : (
                    <div className="text-[11px] text-zinc-400 truncate" title={business.source}>
                      آرشیو: {business.source}
                    </div>
                  ))}
              </div>

              {/* Property 6: Google Contacts Sync */}
              <div className="pt-3.5 space-y-2">
                <span className="text-[11px] font-semibold text-zinc-500">مخاطبین گوگل</span>
                {business.phone_normalized ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderGoogleSyncControls(business, 'biz')}
                  </div>
                ) : (
                  <div className="text-xs text-zinc-500">نیازمند شماره تماس</div>
                )}
              </div>
            </div>

            {/* Related Contacts Card */}
            <div className="rounded-3xl soft-surface p-4 space-y-3 min-w-0">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-300">اشخاص مرتبط</h3>
                <button
                  type="button"
                  onClick={() => setShowContactForm((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  افزودن
                </button>
              </div>

              {showContactForm && (
                <form
                  onSubmit={handleAddContact}
                  className="space-y-2 pt-2 border-t border-zinc-800/60"
                >
                  <input
                    placeholder="نام و نام خانوادگی"
                    value={contactForm.full_name}
                    onChange={(e) => setContactForm({ ...contactForm, full_name: e.target.value })}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    placeholder="سمت (مالک، مسئول خرید...)"
                    value={contactForm.role}
                    onChange={(e) => setContactForm({ ...contactForm, role: e.target.value })}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    dir="ltr"
                    placeholder="شماره موبایل"
                    value={contactForm.mobile}
                    onChange={(e) => setContactForm({ ...contactForm, mobile: e.target.value })}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-xs text-zinc-100 font-mono text-left focus:border-blue-500 focus:outline-none"
                  />
                  <DuplicateRadarBanner phone={contactForm.mobile} excludeBusinessId={business.id} />
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-blue-600 hover:bg-blue-500 py-1.5 text-xs font-semibold text-white"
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
                    <div key={c.id} className="group rounded-2xl soft-inset p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-zinc-200 truncate">
                            {c.full_name || 'بدون نام'}
                          </span>
                          {c.role && (
                            <span className="text-[10px] text-zinc-500 shrink-0">({c.role})</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleExportBusinessVCard(c)}
                            title="ذخیره در مخاطبین"
                            className="text-zinc-500 hover:text-emerald-400 p-0.5 transition"
                          >
                            <Contact className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteContact(c.id)}
                            title="حذف شخص"
                            className="text-zinc-600 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      {c.mobile_normalized && (
                        <div className="space-y-1.5 min-w-0">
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
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 hover:bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-400 transition"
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

            {/* Gallery / Business Cards */}
            <div className="rounded-3xl soft-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
                  گالری و کارت ویزیت
                </h3>
                <div>
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAttachmentUpload}
                  />
                  <button
                    type="button"
                    onClick={() => attachmentInputRef.current?.click()}
                    disabled={uploadingImage}
                    className="text-xs font-medium text-blue-400 hover:text-blue-300"
                  >
                    {uploadingImage ? '...' : '+ آپلود'}
                  </button>
                </div>
              </div>
              <p className="text-[10px] text-zinc-500">
                عکس یا اسکرین‌شات را همینجا <span className="font-mono text-zinc-300">Ctrl+V</span>{' '}
                بزنید.
              </p>
              {!business.attachments || business.attachments.length === 0 ? (
                <div className="rounded-2xl soft-inset p-4 text-center text-[11px] text-zinc-500">
                  تصویری ثبت نشده
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {business.attachments.map((att) => {
                    const url = getMediaUrl(att.file_path);
                    return (
                      <div
                        key={att.id}
                        className="relative group rounded-2xl overflow-hidden bg-zinc-950 aspect-square"
                      >
                        <img
                          src={url}
                          alt={att.caption || ''}
                          onClick={() => setLightboxUrl(url)}
                          className="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteAttachment(att.id)}
                          title="حذف تصویر"
                          className="absolute top-1.5 left-1.5 p-1 rounded-xl bg-black/70 text-zinc-300 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Extra Metadata & Links */}
            {shortExtraEntries.length > 0 && (
              <div className="rounded-3xl soft-surface p-4 space-y-2.5 min-w-0 overflow-hidden">
                <h3 className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-zinc-500" />
                  اطلاعات تکمیلی و لینک‌ها
                </h3>
                <div className="space-y-2 min-w-0">
                  {shortExtraEntries.map(([k, v]) => {
                    const strVal = String(v).trim();
                    const link = isUrl(strVal);
                    return (
                      <div
                        key={k}
                        className="space-y-0.5 text-xs border-b border-zinc-800/60 pb-2 last:border-0 last:pb-0 min-w-0"
                      >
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
          </aside>
        </div>
      </div>
    </>
  );
}
