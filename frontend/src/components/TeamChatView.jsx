import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  MessageSquare,
  Send,
  Paperclip,
  Search,
  X,
  Check,
  CheckCheck,
  Clock,
  MoreVertical,
  Reply,
  Edit3,
  Trash2,
  Copy,
  Download,
  FileText,
  FileSpreadsheet,
  FileArchive,
  File as FileIcon,
  Image as ImageIcon,
  Film,
  Music,
  ArrowRight,
  FolderOpen,
  RefreshCw,
  AlertCircle,
  Loader2,
  UploadCloud,
  Sparkles,
  Bell,
  BellOff,
} from 'lucide-react';
import {
  fetchTeamChatBootstrap,
  fetchTeamChatMessages,
  sendTeamChatMessage,
  editTeamChatMessage,
  deleteTeamChatMessage,
  markTeamChatRead,
  fetchTeamChatFiles,
  clearTeamChatRoom,
  getTeamChatAttachmentUrl,
} from '../api';
import {
  getCachedTeamChatBootstrap,
  setCachedTeamChatBootstrap,
  getCachedRoomMessages,
  setCachedRoomMessages,
} from '../utils/teamChatCache';
import { getAvatarInitial, getAvatarClasses } from '../utils/format';
import {
  getChatNotificationStatus,
  requestChatNotificationPermission,
  isChatNotifMuted,
  setChatNotifMuted,
  openNativeChatNotificationSettings,
} from '../utils/chatNotifications';

const CHAT_PREFS_KEY = 'blackbook_team_chat_prefs_v1';
const MAX_FILE_BYTES = 50 * 1024 * 1024;

function formatBytesFa(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '۰ بایت';
  if (n < 1024) return `${n.toLocaleString('fa-IR')} بایت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

let _timeFmt = null;
function formatTimeTehran(iso) {
  if (!iso) return '';
  try {
    if (!_timeFmt) {
      _timeFmt = new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return _timeFmt.format(new Date(iso));
  } catch {
    return '';
  }
}

let _dayKeyFmt = null;
let _dayLabelFmt = null;
function getTehranDayKey(iso) {
  if (!iso) return '';
  try {
    if (!_dayKeyFmt) {
      _dayKeyFmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }
    return _dayKeyFmt.format(new Date(iso));
  } catch {
    return '';
  }
}

function formatDayDividerLabel(iso) {
  if (!iso) return '';
  try {
    const key = getTehranDayKey(iso);
    const nowKey = getTehranDayKey(new Date().toISOString());
    if (key === nowKey) return 'امروز';
    const yesterdayIso = new Date(Date.now() - 86400000).toISOString();
    if (key === getTehranDayKey(yesterdayIso)) return 'دیروز';
    if (!_dayLabelFmt) {
      _dayLabelFmt = new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran',
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
    }
    return _dayLabelFmt.format(new Date(iso));
  } catch {
    return '';
  }
}

function formatRoomLastTime(iso) {
  if (!iso) return '';
  const key = getTehranDayKey(iso);
  const todayKey = getTehranDayKey(new Date().toISOString());
  if (key === todayKey) return formatTimeTehran(iso);
  const yKey = getTehranDayKey(new Date(Date.now() - 86400000).toISOString());
  if (key === yKey) return 'دیروز';
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      month: 'short',
      day: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function getFileVisualMeta(kind) {
  switch (kind) {
    case 'image':
      return { icon: ImageIcon, label: 'تصویر', tone: 'bg-sky-500/15 text-sky-400 border-sky-500/30' };
    case 'pdf':
      return { icon: FileText, label: 'PDF', tone: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
    case 'excel':
      return { icon: FileSpreadsheet, label: 'اکسل', tone: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
    case 'doc':
      return { icon: FileText, label: 'سند', tone: 'bg-blue-500/15 text-blue-400 border-blue-500/30' };
    case 'archive':
      return { icon: FileArchive, label: 'فشرده', tone: 'bg-amber-500/15 text-amber-400 border-amber-500/30' };
    case 'video':
      return { icon: Film, label: 'ویدئو', tone: 'bg-violet-500/15 text-violet-400 border-violet-500/30' };
    case 'audio':
      return { icon: Music, label: 'صوت', tone: 'bg-pink-500/15 text-pink-400 border-pink-500/30' };
    default:
      return { icon: FileIcon, label: 'فایل', tone: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30' };
  }
}

function readChatPrefs() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(CHAT_PREFS_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

function writeChatPrefs(prefs) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(CHAT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

function isDesktopViewport() {
  return typeof window !== 'undefined' && window.innerWidth >= 768;
}

export default function TeamChatView({
  uiMode = 'soft',
  isVisible = true,
  currentUser,
  realtimeStatus = 'offline',
  initialTargetRoomKey = null,
  onConsumeTargetRoom = null,
  onSendRealtime = null,
  onUnreadTotalChange = null,
  onActiveRoomChange = null,
  onBack = null,
}) {
  const isSoft = uiMode === 'soft';
  const myUserId = currentUser?.id ?? null;

  const initialPrefs = useMemo(() => readChatPrefs(), []);

  const [sidebarTab, setSidebarTab] = useState(initialPrefs.sidebarTab === 'files' ? 'files' : 'chats');
  const [notifStatus, setNotifStatus] = useState('default');
  const [notifMuted, setNotifMuted] = useState(() => isChatNotifMuted());

  useEffect(() => {
    const refreshNotif = () => {
      getChatNotificationStatus().then((st) => setNotifStatus(st));
      setNotifMuted(isChatNotifMuted());
    };
    refreshNotif();
    window.addEventListener('blackbook:chat-notif-pref-changed', refreshNotif);
    return () => window.removeEventListener('blackbook:chat-notif-pref-changed', refreshNotif);
  }, []);

  const handleToggleChatNotif = async () => {
    if (notifStatus !== 'granted') {
      const res = await requestChatNotificationPermission();
      setNotifStatus(res);
      if (res === 'granted') {
        setChatNotifMuted(false);
        setNotifMuted(false);
        showToast('اعلان چت فعال شد ✓');
      } else {
        const opened = await openNativeChatNotificationSettings();
        showToast(
          opened
            ? 'تنظیمات اعلان گوشی باز شد؛ اعلان‌ها را روشن کنید و برگردید'
            : 'مجوز اعلان تایید نشد (از تنظیمات مرورگر فعال کنید)'
        );
      }
      return;
    }
    const nextMuted = !notifMuted;
    setChatNotifMuted(nextMuted);
    setNotifMuted(nextMuted);
    showToast(nextMuted ? 'اعلان چت بی‌صدا شد' : 'اعلان چت فعال شد ✓');
  };
  const [rooms, setRooms] = useState([]);
  const [loadingBootstrap, setLoadingBootstrap] = useState(true);
  const [refreshingBootstrap, setRefreshingBootstrap] = useState(false);
  const [roomSearch, setRoomSearch] = useState('');

  const [activeRoomKey, setActiveRoomKey] = useState(() => {
    if (initialTargetRoomKey) return initialTargetRoomKey;
    if (isDesktopViewport() && initialPrefs.activeRoomKey) return initialPrefs.activeRoomKey;
    return null;
  });

  // Room messages state
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
  const [msgSearch, setMsgSearch] = useState('');
  const [onlyRoomFiles, setOnlyRoomFiles] = useState(false);

  // Composer state
  const [composerText, setComposerText] = useState('');
  const [pendingFile, setPendingFile] = useState(null);
  const [pendingFilePreviewUrl, setPendingFilePreviewUrl] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null); // { loaded, total, percent }
  const [errorBanner, setErrorBanner] = useState('');
  const [toastNotice, setToastNotice] = useState('');
  const [dragActive, setDragActive] = useState(false);

  // Menus & Modals
  const [openMenuMsgId, setOpenMenuMsgId] = useState(null);
  const [roomMenuOpen, setRoomMenuOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null); // { title, description, confirmLabel, onConfirm }
  const [lightboxImage, setLightboxImage] = useState(null); // { url, downloadUrl, name }
  const [highlightedMsgId, setHighlightedMsgId] = useState(null);

  // Typing indicators by room_key -> { userId, expiresAt }
  const [typingByRoom, setTypingByRoom] = useState({});

  // Global Files History tab
  const [filesList, setFilesList] = useState([]);
  const [filesTotalBytes, setFilesTotalBytes] = useState(0);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesKind, setFilesKind] = useState('all');
  const [filesSearch, setFilesSearch] = useState('');

  const messagesEndRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const activeRoomKeyRef = useRef(activeRoomKey);
  const isVisibleRef = useRef(isVisible);
  const lastTypingSentAtRef = useRef(0);
  const typingStopTimerRef = useRef(null);
  const dragDepthRef = useRef(0);

  activeRoomKeyRef.current = activeRoomKey;
  isVisibleRef.current = isVisible;

  const activeRoom = useMemo(
    () => rooms.find((r) => r.room_key === activeRoomKey) || null,
    [rooms, activeRoomKey]
  );

  // Notify parent of active room (for mobile bottom nav & live toast suppression)
  useEffect(() => {
    if (onActiveRoomChange) {
      onActiveRoomChange(isVisible ? activeRoomKey : null);
    }
  }, [activeRoomKey, isVisible, onActiveRoomChange]);

  // Persist prefs
  useEffect(() => {
    writeChatPrefs({
      sidebarTab,
      activeRoomKey: activeRoomKey || '',
    });
  }, [sidebarTab, activeRoomKey]);

  // Handle deep-link target room (e.g. clicking a live notification toast)
  useEffect(() => {
    if (initialTargetRoomKey) {
      setSidebarTab('chats');
      setActiveRoomKey(initialTargetRoomKey);
      if (onConsumeTargetRoom) onConsumeTargetRoom();
    }
  }, [initialTargetRoomKey, onConsumeTargetRoom]);

  // Clean up object URL for pending image preview
  useEffect(() => {
    if (!pendingFile || !String(pendingFile.type || '').startsWith('image/')) {
      setPendingFilePreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(pendingFile);
    setPendingFilePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingFile]);

  const showToast = useCallback((text) => {
    setToastNotice(text);
    setTimeout(() => {
      setToastNotice((cur) => (cur === text ? '' : cur));
    }, 2400);
  }, []);

  const reportTotalUnread = useCallback(
    (nextRooms) => {
      if (!onUnreadTotalChange) return;
      const sum = (nextRooms || []).reduce((acc, r) => acc + Number(r.unread_count || 0), 0);
      onUnreadTotalChange(sum);
    },
    [onUnreadTotalChange]
  );

  const loadBootstrap = useCallback(
    async ({ silent = false } = {}) => {
      if (!myUserId) return;
      if (!silent) setLoadingBootstrap(true);
      else setRefreshingBootstrap(true);
      try {
        const data = await fetchTeamChatBootstrap();
        const nextRooms = Array.isArray(data?.rooms) ? data.rooms : [];
        setRooms(nextRooms);
        reportTotalUnread(nextRooms);
        setCachedTeamChatBootstrap(myUserId, data);

        // Auto-select first colleague on desktop if none selected or stale
        if (isDesktopViewport() && nextRooms.length > 0) {
          setActiveRoomKey((prev) => {
            if (prev && nextRooms.some((r) => r.room_key === prev)) return prev;
            return nextRooms[0].room_key;
          });
        }
      } catch (err) {
        console.error('Failed to load team chat bootstrap', err);
      } finally {
        setLoadingBootstrap(false);
        setRefreshingBootstrap(false);
      }
    },
    [myUserId, reportTotalUnread]
  );

  // Initial cache-first bootstrap load
  useEffect(() => {
    if (!myUserId) return;
    let cancelled = false;
    (async () => {
      const cached = await getCachedTeamChatBootstrap(myUserId);
      if (!cancelled && cached?.data?.rooms) {
        const cachedRooms = cached.data.rooms;
        setRooms(cachedRooms);
        reportTotalUnread(cachedRooms);
        setLoadingBootstrap(false);
        if (isDesktopViewport() && cachedRooms.length > 0) {
          setActiveRoomKey((prev) =>
            prev && cachedRooms.some((r) => r.room_key === prev) ? prev : cachedRooms[0].room_key
          );
        }
      }
      if (!cancelled) {
        loadBootstrap({ silent: Boolean(cached?.data?.rooms) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [myUserId, loadBootstrap, reportTotalUnread]);

  // Refresh bootstrap whenever view becomes visible
  useEffect(() => {
    if (isVisible && myUserId) {
      loadBootstrap({ silent: true });
    }
  }, [isVisible, myUserId, loadBootstrap]);

  const scrollToBottom = useCallback((smooth = false) => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
    });
  }, []);

  const markActiveRoomAsRead = useCallback(
    async (roomKey, latestId) => {
      if (!roomKey || !latestId || latestId <= 0) return;
      // Optimistically zero unread badge in sidebar
      setRooms((prev) => {
        let changed = false;
        const next = prev.map((r) => {
          if (r.room_key === roomKey && (r.unread_count > 0 || (r.my_last_read_id || 0) < latestId)) {
            changed = true;
            return { ...r, unread_count: 0, my_last_read_id: Math.max(r.my_last_read_id || 0, latestId) };
          }
          return r;
        });
        if (changed) reportTotalUnread(next);
        return changed ? next : prev;
      });
      try {
        await markTeamChatRead(roomKey, latestId);
      } catch {
        // ignore transient read errors
      }
    },
    [reportTotalUnread]
  );

  // Load messages for active room (cache-first when no search/filter)
  const loadRoomMessages = useCallback(
    async (roomKey, { search = '', onlyFiles = false } = {}) => {
      if (!roomKey || !myUserId) return;
      const isDefaultFeed = !search.trim() && !onlyFiles;
      let showedCache = false;

      if (isDefaultFeed) {
        const cached = await getCachedRoomMessages(myUserId, roomKey);
        if (cached?.messages && activeRoomKeyRef.current === roomKey) {
          setMessages(cached.messages);
          setHasMore(Boolean(cached.hasMore));
          showedCache = true;
          scrollToBottom(false);
        }
      }

      if (!showedCache) setLoadingMessages(true);
      try {
        const data = await fetchTeamChatMessages(roomKey, {
          limit: 60,
          search,
          onlyFiles,
        });
        if (activeRoomKeyRef.current !== roomKey) return;
        const fetched = Array.isArray(data?.messages) ? data.messages : [];
        setMessages(fetched);
        setHasMore(Boolean(data?.has_more));
        if (isDefaultFeed) {
          setCachedRoomMessages(myUserId, roomKey, fetched, Boolean(data?.has_more));
          if (fetched.length > 0 && isVisibleRef.current) {
            const last = fetched[fetched.length - 1];
            markActiveRoomAsRead(roomKey, last.id);
          }
        }
        scrollToBottom(false);
      } catch (err) {
        console.error('Failed to load room messages', err);
        if (!showedCache) {
          setErrorBanner('بارگذاری پیام‌ها با خطا مواجه شد.');
        }
      } finally {
        if (activeRoomKeyRef.current === roomKey) {
          setLoadingMessages(false);
        }
      }
    },
    [myUserId, scrollToBottom, markActiveRoomAsRead]
  );

  useEffect(() => {
    if (!activeRoomKey) {
      setMessages([]);
      setHasMore(false);
      return;
    }
    setOpenMenuMsgId(null);
    setRoomMenuOpen(false);
    setErrorBanner('');
    setReplyingTo(null);
    setEditingMessage(null);
    const timer = setTimeout(() => {
      loadRoomMessages(activeRoomKey, { search: msgSearch, onlyFiles: onlyRoomFiles });
    }, msgSearch ? 220 : 0);
    return () => clearTimeout(timer);
  }, [activeRoomKey, msgSearch, onlyRoomFiles, loadRoomMessages]);

  // Load older messages
  const handleLoadOlder = async () => {
    if (!activeRoomKey || loadingOlder || !hasMore || messages.length === 0) return;
    const firstReal = messages.find((m) => Number(m.id) > 0);
    if (!firstReal) return;
    const container = scrollContainerRef.current;
    const prevScrollHeight = container ? container.scrollHeight : 0;

    setLoadingOlder(true);
    try {
      const data = await fetchTeamChatMessages(activeRoomKey, {
        beforeId: firstReal.id,
        limit: 50,
        search: msgSearch,
        onlyFiles: onlyRoomFiles,
      });
      if (activeRoomKeyRef.current !== activeRoomKey) return;
      const older = Array.isArray(data?.messages) ? data.messages : [];
      setHasMore(Boolean(data?.has_more));
      if (older.length > 0) {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueOlder = older.filter((m) => !existingIds.has(m.id));
          return [...uniqueOlder, ...prev];
        });
        requestAnimationFrame(() => {
          if (container) {
            container.scrollTop = container.scrollHeight - prevScrollHeight;
          }
        });
      }
    } catch {
      setErrorBanner('خطا در دریافت پیام‌های قدیمی‌تر.');
    } finally {
      setLoadingOlder(false);
    }
  };

  // Load global files history tab
  const loadGlobalFiles = useCallback(async () => {
    setFilesLoading(true);
    try {
      const data = await fetchTeamChatFiles({
        kind: filesKind,
        search: filesSearch,
        limit: 150,
      });
      setFilesList(Array.isArray(data?.files) ? data.files : []);
      setFilesTotalBytes(Number(data?.total_bytes || 0));
    } catch (err) {
      console.error('Failed to load team chat files', err);
    } finally {
      setFilesLoading(false);
    }
  }, [filesKind, filesSearch]);

  useEffect(() => {
    if (sidebarTab !== 'files' || !isVisible) return;
    const t = setTimeout(loadGlobalFiles, filesSearch ? 220 : 0);
    return () => clearTimeout(t);
  }, [sidebarTab, isVisible, filesKind, filesSearch, loadGlobalFiles]);

  // Expire stale typing indicators
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setTypingByRoom((prev) => {
        let changed = false;
        const next = {};
        for (const [rk, info] of Object.entries(prev)) {
          if (info && info.expiresAt > now) {
            next[rk] = info;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1500);
    return () => clearInterval(interval);
  }, []);

  // Listen to WebSocket team chat events dispatched by App.jsx
  useEffect(() => {
    const onRealtimeEvent = (evt) => {
      const msg = evt?.detail;
      if (!msg || typeof msg !== 'object') return;
      const type = msg.type;

      if (type === 'team_chat_presence' || type === 'connected') {
        if (Array.isArray(msg.online_user_ids)) {
          const onlineSet = new Set(msg.online_user_ids.map((id) => Number(id)));
          setRooms((prev) =>
            prev.map((r) => ({
              ...r,
              is_online: onlineSet.has(Number(r.peer_user_id)),
            }))
          );
        }
        return;
      }

      if (type === 'team_chat_typing') {
        const rk = msg.room_key;
        if (!rk || Number(msg.user_id) === Number(myUserId)) return;
        setTypingByRoom((prev) => {
          if (!msg.is_typing) {
            if (!prev[rk]) return prev;
            const copy = { ...prev };
            delete copy[rk];
            return copy;
          }
          return {
            ...prev,
            [rk]: {
              userId: msg.user_id,
              expiresAt: Date.now() + 4500,
            },
          };
        });
        return;
      }

      if (type === 'team_chat_message' && msg.message) {
        const incoming = msg.message;
        const rk = incoming.room_key;
        const isCurrentActiveRoom = isVisibleRef.current && activeRoomKeyRef.current === rk;
        const isFromMe = Number(incoming.sender_id) === Number(myUserId);

        // Clear typing for that room
        setTypingByRoom((prev) => {
          if (!prev[rk]) return prev;
          const copy = { ...prev };
          delete copy[rk];
          return copy;
        });

        // Update rooms list & unread count
        setRooms((prev) => {
          let found = false;
          const next = prev.map((r) => {
            if (r.room_key !== rk) return r;
            found = true;
            const incUnread = !isFromMe && !isCurrentActiveRoom ? 1 : 0;
            return {
              ...r,
              last_message: incoming,
              unread_count: isCurrentActiveRoom ? 0 : Number(r.unread_count || 0) + incUnread,
            };
          });
          if (!found) {
            // New user added in backend; reload bootstrap
            loadBootstrap({ silent: true });
            return prev;
          }
          next.sort((a, b) => {
            const aid = a.last_message?.id || 0;
            const bid = b.last_message?.id || 0;
            return bid - aid;
          });
          reportTotalUnread(next);
          return next;
        });

        // Append to active messages if viewing this room
        if (activeRoomKeyRef.current === rk) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            const withoutTemp = incoming.client_temp_id
              ? prev.filter((m) => m._tempId !== incoming.client_temp_id)
              : prev;
            const updated = [...withoutTemp, incoming];
            if (myUserId && !msgSearch.trim() && !onlyRoomFiles) {
              setCachedRoomMessages(myUserId, rk, updated, hasMore);
            }
            return updated;
          });
          scrollToBottom(true);
          if (isCurrentActiveRoom && !isFromMe) {
            markActiveRoomAsRead(rk, incoming.id);
          }
        }
        return;
      }

      if (type === 'team_chat_edited' && msg.message) {
        const edited = msg.message;
        const rk = edited.room_key;
        setRooms((prev) =>
          prev.map((r) =>
            r.room_key === rk && r.last_message?.id === edited.id
              ? { ...r, last_message: edited }
              : r
          )
        );
        if (activeRoomKeyRef.current === rk) {
          setMessages((prev) => {
            const updated = prev.map((m) => (m.id === edited.id ? { ...m, ...edited } : m));
            if (myUserId && !msgSearch.trim() && !onlyRoomFiles) {
              setCachedRoomMessages(myUserId, rk, updated, hasMore);
            }
            return updated;
          });
        }
        return;
      }

      if (type === 'team_chat_deleted') {
        const rk = msg.room_key;
        const deletedId = Number(msg.message_id);
        if (activeRoomKeyRef.current === rk) {
          setMessages((prev) => {
            const updated = prev.filter((m) => Number(m.id) !== deletedId);
            if (myUserId && !msgSearch.trim() && !onlyRoomFiles) {
              setCachedRoomMessages(myUserId, rk, updated, hasMore);
            }
            return updated;
          });
        }
        setFilesList((prev) => prev.filter((f) => Number(f.id) !== deletedId));
        loadBootstrap({ silent: true });
        return;
      }

      if (type === 'team_chat_read') {
        const rk = msg.room_key;
        const readerId = Number(msg.reader_id);
        const lastReadId = Number(msg.last_read_message_id || 0);
        if (!rk || !lastReadId) return;

        setRooms((prev) => {
          const next = prev.map((r) => {
            if (r.room_key !== rk) return r;
            if (readerId === Number(myUserId)) {
              return {
                ...r,
                unread_count: 0,
                my_last_read_id: Math.max(r.my_last_read_id || 0, lastReadId),
              };
            }
            const nextLastMsg =
              r.last_message && Number(r.last_message.id) <= lastReadId
                ? { ...r.last_message, is_read_by_other: true }
                : r.last_message;
            return {
              ...r,
              peer_last_read_id: Math.max(r.peer_last_read_id || 0, lastReadId),
              last_message: nextLastMsg,
            };
          });
          reportTotalUnread(next);
          return next;
        });

        if (activeRoomKeyRef.current === rk && readerId !== Number(myUserId)) {
          setMessages((prev) =>
            prev.map((m) => {
              if (Number(m.sender_id) === Number(myUserId) && Number(m.id) <= lastReadId) {
                return { ...m, is_read_by_other: true };
              }
              return m;
            })
          );
        }
        return;
      }

      if (type === 'team_chat_cleared') {
        const rk = msg.room_key;
        if (activeRoomKeyRef.current === rk) {
          loadRoomMessages(rk, { search: msgSearch, onlyFiles: onlyRoomFiles });
        }
        loadBootstrap({ silent: true });
        if (sidebarTab === 'files') loadGlobalFiles();
      }
    };

    window.addEventListener('blackbook:team-chat-event', onRealtimeEvent);
    return () => window.removeEventListener('blackbook:team-chat-event', onRealtimeEvent);
  }, [
    myUserId,
    msgSearch,
    onlyRoomFiles,
    hasMore,
    sidebarTab,
    loadBootstrap,
    loadRoomMessages,
    loadGlobalFiles,
    markActiveRoomAsRead,
    reportTotalUnread,
    scrollToBottom,
  ]);

  // Android native back button handling
  useEffect(() => {
    if (!isVisible) return undefined;
    const handleBeforeBack = (e) => {
      if (lightboxImage) {
        e.preventDefault();
        setLightboxImage(null);
        return;
      }
      if (confirmDialog) {
        e.preventDefault();
        setConfirmDialog(null);
        return;
      }
      if (openMenuMsgId) {
        e.preventDefault();
        setOpenMenuMsgId(null);
        return;
      }
      if (roomMenuOpen) {
        e.preventDefault();
        setRoomMenuOpen(false);
        return;
      }
      if (!isDesktopViewport() && activeRoomKeyRef.current) {
        e.preventDefault();
        setActiveRoomKey(null);
      }
    };
    window.addEventListener('blackbook:before-back', handleBeforeBack);
    return () => window.removeEventListener('blackbook:before-back', handleBeforeBack);
  }, [isVisible, lightboxImage, confirmDialog, openMenuMsgId, roomMenuOpen]);

  // Close popovers on outside click / Escape
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (lightboxImage) setLightboxImage(null);
        else if (confirmDialog) setConfirmDialog(null);
        else if (openMenuMsgId) setOpenMenuMsgId(null);
        else if (roomMenuOpen) setRoomMenuOpen(false);
        else if (editingMessage) {
          setEditingMessage(null);
          setComposerText('');
        } else if (replyingTo) {
          setReplyingTo(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage, confirmDialog, openMenuMsgId, roomMenuOpen, editingMessage, replyingTo]);

  // Send typing signal (throttled)
  const emitTyping = useCallback(
    (isTyping) => {
      if (!onSendRealtime || !activeRoomKeyRef.current) return;
      const now = Date.now();
      if (isTyping && now - lastTypingSentAtRef.current < 2200) return;
      lastTypingSentAtRef.current = isTyping ? now : 0;
      onSendRealtime({
        type: 'team_chat_typing',
        room_key: activeRoomKeyRef.current,
        is_typing: isTyping,
      });
    },
    [onSendRealtime]
  );

  const handleComposerChange = (val) => {
    setComposerText(val);
    if (!editingMessage && val.trim()) {
      emitTyping(true);
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = setTimeout(() => emitTyping(false), 3200);
    } else {
      emitTyping(false);
    }
  };

  const attachFileCandidate = (file) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setErrorBanner('حجم فایل انتخاب‌شده بیشتر از ۵۰ مگابایت است.');
      return;
    }
    setErrorBanner('');
    setEditingMessage(null);
    setPendingFile(file);
  };

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    if (file) attachFileCandidate(file);
    e.target.value = '';
  };

  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          const namedFile =
            f.name && f.name !== 'image.png'
              ? f
              : new File([f], `screenshot-${Date.now()}.png`, { type: f.type || 'image/png' });
          attachFileCandidate(namedFile);
          break;
        }
      }
    }
  };

  // Drag & Drop handlers on chat pane
  const handleDragEnter = (e) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    if (e.dataTransfer?.types?.includes('Files')) {
      setDragActive(true);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) attachFileCandidate(file);
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!activeRoomKey || sending) return;

    const trimmed = composerText.trim();

    // Edit mode
    if (editingMessage) {
      if (!trimmed && !editingMessage.has_attachment) {
        setErrorBanner('متن پیام نمی‌تواند خالی باشد.');
        return;
      }
      setSending(true);
      setErrorBanner('');
      try {
        const updated = await editTeamChatMessage(editingMessage.id, trimmed);
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)));
        setRooms((prev) =>
          prev.map((r) =>
            r.room_key === activeRoomKey && r.last_message?.id === updated.id
              ? { ...r, last_message: updated }
              : r
          )
        );
        setEditingMessage(null);
        setComposerText('');
        showToast('پیام ویرایش شد');
      } catch (err) {
        setErrorBanner(err?.response?.data?.detail || 'خطا در ویرایش پیام.');
      } finally {
        setSending(false);
      }
      return;
    }

    if (!trimmed && !pendingFile) return;

    const fileToSend = pendingFile;
    const replyTarget = replyingTo;
    const tempId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const optimisticMsg = {
      id: -Date.now(),
      _tempId: tempId,
      _pending: true,
      room_key: activeRoomKey,
      sender_id: myUserId,
      sender_name: currentUser?.full_name || currentUser?.username || 'من',
      body: trimmed,
      reply_to_id: replyTarget?.id || null,
      reply_to: replyTarget
        ? {
            id: replyTarget.id,
            sender_id: replyTarget.sender_id,
            sender_name: replyTarget.sender_name,
            body: (replyTarget.body || '').slice(0, 180),
            attachment_name: replyTarget.attachment_name,
            attachment_kind: replyTarget.attachment_kind,
          }
        : null,
      has_attachment: Boolean(fileToSend),
      attachment_name: fileToSend?.name || null,
      attachment_size: fileToSend?.size || null,
      attachment_kind: fileToSend
        ? String(fileToSend.type || '').startsWith('image/')
          ? 'image'
          : 'file'
        : null,
      created_at: new Date().toISOString(),
      is_read_by_other: false,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setComposerText('');
    setPendingFile(null);
    setReplyingTo(null);
    setErrorBanner('');
    setSending(true);
    emitTyping(false);
    scrollToBottom(true);

    try {
      const saved = await sendTeamChatMessage(activeRoomKey, {
        body: trimmed,
        replyToId: replyTarget?.id || null,
        file: fileToSend,
        clientTempId: tempId,
        onUploadProgress: fileToSend ? (p) => setUploadProgress(p) : null,
      });

      setMessages((prev) => {
        const replaced = prev.map((m) => (m._tempId === tempId ? saved : m));
        // Deduplicate in case WS event arrived first
        const seen = new Set();
        const deduped = [];
        for (const item of replaced) {
          const key = item.id > 0 ? `id:${item.id}` : `tmp:${item._tempId}`;
          if (!seen.has(key)) {
            seen.add(key);
            deduped.push(item);
          }
        }
        if (myUserId && !msgSearch.trim() && !onlyRoomFiles) {
          setCachedRoomMessages(myUserId, activeRoomKey, deduped, hasMore);
        }
        return deduped;
      });

      setRooms((prev) => {
        const next = prev.map((r) =>
          r.room_key === activeRoomKey ? { ...r, last_message: saved, unread_count: 0 } : r
        );
        next.sort((a, b) => (b.last_message?.id || 0) - (a.last_message?.id || 0));
        return next;
      });
      scrollToBottom(true);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m._tempId !== tempId));
      setComposerText(trimmed);
      if (fileToSend) setPendingFile(fileToSend);
      setErrorBanner(err?.response?.data?.detail || 'ارسال پیام ناموفق بود. اتصال اینترنت را بررسی کنید.');
    } finally {
      setSending(false);
      setUploadProgress(null);
      textareaRef.current?.focus();
    }
  };

  const handleDeleteMessage = (msg) => {
    setOpenMenuMsgId(null);
    setConfirmDialog({
      title: 'حذف پیام',
      description: msg.has_attachment
        ? `این پیام و فایل پیوست «${msg.attachment_name}» به‌صورت کامل از سرور حذف خواهند شد.`
        : 'این پیام برای هر دو طرف حذف خواهد شد.',
      confirmLabel: 'حذف پیام',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await deleteTeamChatMessage(msg.id);
          setMessages((prev) => prev.filter((m) => m.id !== msg.id));
          setFilesList((prev) => prev.filter((f) => f.id !== msg.id));
          loadBootstrap({ silent: true });
          showToast('پیام حذف شد');
        } catch (err) {
          setErrorBanner(err?.response?.data?.detail || 'خطا در حذف پیام.');
        }
      },
    });
  };

  const handleClearRoom = (onlyFiles) => {
    if (!activeRoomKey) return;
    setRoomMenuOpen(false);
    setConfirmDialog({
      title: onlyFiles ? 'پاکسازی فایل‌های این گفتگو' : 'پاکسازی کل تاریخچه گفتگو',
      description: onlyFiles
        ? `تمام فایل‌های ارسال‌شده در گفتگوی «${activeRoom?.title || 'همکار'}» از روی سرور حذف می‌شوند (متن پیام‌ها باقی می‌ماند).`
        : `تمام پیام‌ها و فایل‌های گفتگوی «${activeRoom?.title || 'همکار'}» به‌صورت دائمی پاک می‌شوند.`,
      confirmLabel: onlyFiles ? 'حذف فایل‌ها' : 'پاکسازی کامل',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await clearTeamChatRoom(activeRoomKey, { onlyFiles });
          await loadRoomMessages(activeRoomKey, { search: msgSearch, onlyFiles: onlyRoomFiles });
          loadBootstrap({ silent: true });
          showToast(onlyFiles ? 'فایل‌های این گفتگو پاکسازی شد' : 'تاریخچه گفتگو پاک شد');
        } catch (err) {
          setErrorBanner(err?.response?.data?.detail || 'خطا در پاکسازی گفتگو.');
        }
      },
    });
  };

  const jumpToMessage = (targetId) => {
    if (!targetId) return;
    const el = document.getElementById(`team-msg-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(targetId);
      setTimeout(() => setHighlightedMsgId((cur) => (cur === targetId ? null : cur)), 1800);
    }
  };

  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        String(r.title || '').toLowerCase().includes(q) ||
        String(r.subtitle || '').toLowerCase().includes(q) ||
        String(r.peer_username || '').toLowerCase().includes(q)
    );
  }, [rooms, roomSearch]);

  const activePeerIsTyping = Boolean(activeRoomKey && typingByRoom[activeRoomKey]);

  const renderMessageBubble = (msg, idx) => {
    const isMine = Number(msg.sender_id) === Number(myUserId);
    const canEdit = isMine && !msg._pending;
    const canDelete = (isMine || currentUser?.role === 'admin') && !msg._pending;
    const prevMsg = idx > 0 ? messages[idx - 1] : null;
    const showDateDivider =
      !prevMsg || getTehranDayKey(prevMsg.created_at) !== getTehranDayKey(msg.created_at);
    const isHighlighted = highlightedMsgId === msg.id;
    const menuOpen = openMenuMsgId === msg.id;

    const imageUrl = msg.attachment_url ? getTeamChatAttachmentUrl(msg.attachment_url) : '';
    const downloadUrl = msg.attachment_url
      ? getTeamChatAttachmentUrl(msg.attachment_url, { download: true })
      : '';
    const fileMeta = getFileVisualMeta(msg.attachment_kind);
    const FileKindIcon = fileMeta.icon;

    return (
      <React.Fragment key={msg._tempId || msg.id}>
        {showDateDivider && (
          <div className="flex items-center justify-center my-3">
            <span className="px-3 py-1 rounded-full text-[11px] font-medium bg-zinc-800/80 text-zinc-400 border border-zinc-700/50">
              {formatDayDividerLabel(msg.created_at)}
            </span>
          </div>
        )}

        <div
          id={`team-msg-${msg.id}`}
          className={`group flex w-full mb-2 ${isMine ? 'justify-start' : 'justify-end'} transition-colors ${
            isHighlighted ? 'bg-blue-500/15 rounded-2xl py-1 px-1.5 -mx-1.5' : ''
          }`}
        >
          <div
            className={`relative max-w-[85%] sm:max-w-[74%] md:max-w-[66%] rounded-2xl px-3.5 py-2.5 shadow-sm transition ${
              isMine
                ? 'bg-blue-600 text-white rounded-tr-md'
                : isSoft
                ? 'soft-surface text-zinc-100 rounded-tl-md'
                : 'bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-tl-md'
            } ${msg._pending ? 'opacity-80' : ''}`}
          >
            {/* Three-dot action button */}
            {!msg._pending && (
              <div className={`absolute top-1.5 ${isMine ? 'left-1.5' : 'left-1.5'}`}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuMsgId(menuOpen ? null : msg.id);
                  }}
                  aria-label="گزینه‌های پیام"
                  className={`p-1 rounded-lg transition ${
                    menuOpen
                      ? isMine
                        ? 'bg-white/20 text-white'
                        : 'bg-zinc-800 text-zinc-100'
                      : isMine
                      ? 'text-blue-100/75 hover:text-white hover:bg-white/15 md:opacity-0 md:group-hover:opacity-100'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 md:opacity-0 md:group-hover:opacity-100'
                  }`}
                >
                  <MoreVertical className="w-3.5 h-3.5" />
                </button>

                {menuOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-7 z-40 w-40 rounded-xl bg-zinc-900 border border-zinc-700/80 shadow-xl py-1 text-xs text-zinc-100"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingTo(msg);
                        setEditingMessage(null);
                        setOpenMenuMsgId(null);
                        textareaRef.current?.focus();
                      }}
                      className="w-full px-3 py-2 text-right hover:bg-zinc-800 flex items-center gap-2"
                    >
                      <Reply className="w-3.5 h-3.5 text-sky-400" />
                      پاسخ (Reply)
                    </button>
                    {msg.body && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(msg.body);
                          setOpenMenuMsgId(null);
                          showToast('متن پیام کپی شد');
                        }}
                        className="w-full px-3 py-2 text-right hover:bg-zinc-800 flex items-center gap-2"
                      >
                        <Copy className="w-3.5 h-3.5 text-zinc-400" />
                        کپی متن
                      </button>
                    )}
                    {msg.has_attachment && downloadUrl && (
                      <a
                        href={downloadUrl}
                        download={msg.attachment_name || 'file'}
                        onClick={() => setOpenMenuMsgId(null)}
                        className="w-full px-3 py-2 text-right hover:bg-zinc-800 flex items-center gap-2"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-400" />
                        دانلود فایل
                      </a>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMessage(msg);
                          setReplyingTo(null);
                          setPendingFile(null);
                          setComposerText(msg.body || '');
                          setOpenMenuMsgId(null);
                          textareaRef.current?.focus();
                        }}
                        className="w-full px-3 py-2 text-right hover:bg-zinc-800 flex items-center gap-2"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                        ویرایش
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(msg)}
                        className="w-full px-3 py-2 text-right hover:bg-rose-500/15 text-rose-400 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        حذف پیام
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Reply quote */}
            {msg.reply_to && (
              <button
                type="button"
                onClick={() => jumpToMessage(msg.reply_to.id)}
                className={`w-full text-right mb-2 px-2.5 py-1.5 rounded-xl border-r-2 text-[11px] block transition ${
                  isMine
                    ? 'bg-black/15 border-r-white/80 text-blue-50 hover:bg-black/20'
                    : 'bg-zinc-800/70 border-r-blue-400 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <div className="font-semibold truncate">{msg.reply_to.sender_name}</div>
                <div className="truncate opacity-85">
                  {msg.reply_to.body ||
                    (msg.reply_to.attachment_name ? `📎 ${msg.reply_to.attachment_name}` : 'پیام')}
                </div>
              </button>
            )}

            {/* Attachment */}
            {msg.has_attachment && (
              <div className="mb-1.5">
                {msg.attachment_kind === 'image' && imageUrl ? (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          url: imageUrl,
                          downloadUrl,
                          name: msg.attachment_name || 'image',
                        })
                      }
                      className="block rounded-xl overflow-hidden border border-white/10 bg-black/20 max-w-full"
                    >
                      <img
                        src={imageUrl}
                        alt={msg.attachment_name || 'تصویر پیوست'}
                        loading="lazy"
                        className="max-h-72 max-w-full object-contain block"
                      />
                    </button>
                    <div className="flex items-center justify-between gap-2 text-[10px] opacity-80">
                      <span className="truncate max-w-[190px]" dir="ltr">
                        {msg.attachment_name}
                      </span>
                      <span className="shrink-0">{formatBytesFa(msg.attachment_size)}</span>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                      isMine
                        ? 'bg-black/15 border-white/15'
                        : 'bg-zinc-950/60 border-zinc-800'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        isMine ? 'bg-white/15 border-white/20 text-white' : fileMeta.tone
                      }`}
                    >
                      <FileKindIcon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate" dir="auto">
                        {msg.attachment_name || 'فایل پیوست'}
                      </div>
                      <div className={`text-[10px] mt-0.5 ${isMine ? 'text-blue-100/80' : 'text-zinc-400'}`}>
                        {fileMeta.label} • {formatBytesFa(msg.attachment_size)}
                      </div>
                    </div>
                    {downloadUrl && !msg._pending && (
                      <a
                        href={downloadUrl}
                        download={msg.attachment_name || 'file'}
                        title="دانلود فایل"
                        className={`p-2 rounded-xl transition shrink-0 ${
                          isMine
                            ? 'bg-white/15 hover:bg-white/25 text-white'
                            : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                        }`}
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Body text */}
            {msg.body && (
              <p
                className="text-[13px] leading-relaxed whitespace-pre-wrap break-words pl-5"
                dir="auto"
              >
                {msg.body}
              </p>
            )}

            {/* Footer: timestamp, edited, read receipts */}
            <div
              className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] select-none ${
                isMine ? 'text-blue-100/80' : 'text-zinc-400'
              }`}
            >
              {msg.is_edited && <span>ویرایش‌شده</span>}
              <span>{formatTimeTehran(msg.created_at)}</span>
              {isMine && (
                <span
                  title={
                    msg._pending
                      ? 'در حال ارسال...'
                      : msg.is_read_by_other
                      ? 'خوانده شده'
                      : 'ارسال شده'
                  }
                  className="inline-flex items-center"
                >
                  {msg._pending ? (
                    <Clock className="w-3 h-3 opacity-80" />
                  ) : msg.is_read_by_other ? (
                    <CheckCheck className="w-3.5 h-3.5 text-sky-200" />
                  ) : (
                    <Check className="w-3.5 h-3.5 opacity-80" />
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
      </React.Fragment>
    );
  };

  return (
    <div
      className="flex-1 min-w-0 h-[100dvh] flex overflow-hidden bg-zinc-950 text-zinc-100 relative"
      onClick={() => {
        if (openMenuMsgId) setOpenMenuMsgId(null);
        if (roomMenuOpen) setRoomMenuOpen(false);
      }}
    >
      {/* Floating small toast */}
      {toastNotice && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl bg-zinc-900 border border-zinc-700/80 text-xs font-medium text-zinc-100 shadow-xl">
          {toastNotice}
        </div>
      )}

      {/* ==================== RIGHT PANE: COLLEAGUES LIST / FILES HISTORY ==================== */}
      <aside
        className={`${
          activeRoomKey ? 'hidden md:flex' : 'flex'
        } w-full md:w-[330px] lg:w-[350px] shrink-0 flex-col h-full border-l border-zinc-800/70 bg-zinc-950/60`}
      >
        {/* Header */}
        <div className="p-3.5 border-b border-zinc-800/60 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="md:hidden p-1.5 rounded-xl bg-zinc-800/70 text-zinc-300 hover:text-white"
                  aria-label="بازگشت"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-zinc-100 truncate">چت خصوصی همکاران</h1>
                <p className="text-[10px] text-zinc-400 truncate">
                  {realtimeStatus === 'connected'
                    ? `${rooms.filter((r) => r.is_online).length.toLocaleString('fa-IR')} همکار آنلاین`
                    : 'در حال همگام‌سازی...'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {notifStatus !== 'unsupported' && (
                <button
                  type="button"
                  onClick={handleToggleChatNotif}
                  title={
                    notifStatus !== 'granted'
                      ? 'فعال‌سازی اعلان چت'
                      : notifMuted
                      ? 'اعلان چت بی‌صدا است (برای فعال‌سازی کلیک کنید)'
                      : 'اعلان چت فعال است (برای بی‌صدا کردن کلیک کنید)'
                  }
                  className={`p-2 rounded-xl transition ${
                    notifStatus === 'granted' && !notifMuted
                      ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30'
                      : notifStatus === 'denied'
                      ? 'bg-rose-500/10 text-rose-300 border border-rose-500/25'
                      : 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30'
                  }`}
                >
                  {notifStatus === 'granted' && !notifMuted ? (
                    <Bell className="w-3.5 h-3.5" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => (sidebarTab === 'files' ? loadGlobalFiles() : loadBootstrap({ silent: true }))}
                disabled={refreshingBootstrap || filesLoading}
                title="بروزرسانی"
                className="p-2 rounded-xl bg-zinc-800/60 hover:bg-zinc-800 text-zinc-300 transition disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingBootstrap || filesLoading ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
          </div>

          {/* Tabs: Chats vs Files History */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-zinc-900/90 border border-zinc-800/70">
            <button
              type="button"
              onClick={() => setSidebarTab('chats')}
              className={`py-1.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition ${
                sidebarTab === 'chats'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              گفتگوها
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('files')}
              className={`py-1.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition ${
                sidebarTab === 'files'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              تاریخچه فایل‌ها
            </button>
          </div>

          {/* Search input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={sidebarTab === 'chats' ? roomSearch : filesSearch}
              onChange={(e) =>
                sidebarTab === 'chats' ? setRoomSearch(e.target.value) : setFilesSearch(e.target.value)
              }
              placeholder={sidebarTab === 'chats' ? 'جستجوی همکار...' : 'جستجوی نام فایل یا همکار...'}
              className="w-full pr-9 pl-8 py-2 rounded-2xl bg-zinc-900/80 border border-zinc-800/70 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500/60"
            />
            {(sidebarTab === 'chats' ? roomSearch : filesSearch) && (
              <button
                type="button"
                onClick={() => (sidebarTab === 'chats' ? setRoomSearch('') : setFilesSearch(''))}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* File kind filters when in Files tab */}
          {sidebarTab === 'files' && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {[
                { key: 'all', label: 'همه' },
                { key: 'image', label: 'تصاویر' },
                { key: 'pdf', label: 'PDF' },
                { key: 'excel', label: 'اکسل' },
                { key: 'doc', label: 'سند' },
                { key: 'archive', label: 'فشرده' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilesKind(tab.key)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-medium whitespace-nowrap transition ${
                    filesKind === tab.key
                      ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                      : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Body list */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 pb-24 md:pb-4">
          {sidebarTab === 'chats' ? (
            loadingBootstrap ? (
              <div className="py-12 flex flex-col items-center justify-center text-zinc-500 gap-2 text-xs">
                <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                <span>در حال بارگذاری لیست همکاران...</span>
              </div>
            ) : filteredRooms.length === 0 ? (
              <div className="py-12 px-4 text-center text-zinc-500 text-xs space-y-2">
                <MessageSquare className="w-8 h-8 mx-auto opacity-40" />
                <p>
                  {rooms.length === 0
                    ? 'هنوز همکار فعال دیگری در سیستم ثبت نشده است.'
                    : 'همکاری با این نام پیدا نشد.'}
                </p>
              </div>
            ) : (
              filteredRooms.map((room) => {
                const isSelected = room.room_key === activeRoomKey;
                const isTyping = Boolean(typingByRoom[room.room_key]);
                const last = room.last_message;
                const lastIsMine = last && Number(last.sender_id) === Number(myUserId);
                return (
                  <button
                    key={room.room_key}
                    type="button"
                    onClick={() => setActiveRoomKey(room.room_key)}
                    className={`w-full text-right p-3 rounded-2xl flex items-center gap-3 transition ${
                      isSelected
                        ? 'bg-blue-500/15 ring-1 ring-blue-500/40'
                        : isSoft
                        ? 'soft-surface soft-card-hover'
                        : 'bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800/70'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`w-11 h-11 rounded-2xl bg-gradient-to-br border flex items-center justify-center text-sm font-bold ${getAvatarClasses(
                          room.title
                        )}`}
                      >
                        {getAvatarInitial(room.title)}
                      </div>
                      <span
                        title={room.is_online ? 'آنلاین' : 'آفلاین'}
                        className={`absolute -bottom-0.5 -left-0.5 w-3 h-3 rounded-full ring-2 ring-zinc-950 ${
                          room.is_online ? 'bg-emerald-400' : 'bg-zinc-600'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-zinc-100 truncate">
                          {room.title}
                        </span>
                        {last?.created_at && (
                          <span className="text-[10px] text-zinc-500 shrink-0">
                            {formatRoomLastTime(last.created_at)}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1 flex items-center gap-1 text-[11px] truncate">
                          {isTyping ? (
                            <span className="text-emerald-400 font-medium animate-pulse">
                              در حال نوشتن...
                            </span>
                          ) : last ? (
                            <>
                              {lastIsMine && (
                                <span className="shrink-0 inline-flex items-center">
                                  {last.is_read_by_other ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5 text-zinc-500" />
                                  )}
                                </span>
                              )}
                              <span className="text-zinc-400 truncate">
                                {last.body
                                  ? last.body
                                  : last.attachment_name
                                  ? `📎 ${last.attachment_name}`
                                  : 'پیام'}
                              </span>
                            </>
                          ) : (
                            <span className="text-zinc-500 truncate">{room.subtitle}</span>
                          )}
                        </div>

                        {room.unread_count > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {room.unread_count > 99 ? '99+' : room.unread_count.toLocaleString('fa-IR')}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : (
            // Global Files History list
            <div className="space-y-2">
              {filesList.length > 0 && (
                <div className="px-2 py-1 flex items-center justify-between text-[10px] text-zinc-400">
                  <span>{filesList.length.toLocaleString('fa-IR')} فایل</span>
                  <span>مجموع حجم: {formatBytesFa(filesTotalBytes)}</span>
                </div>
              )}

              {filesLoading ? (
                <div className="py-10 flex flex-col items-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                  <span>در حال بارگذاری فایل‌ها...</span>
                </div>
              ) : filesList.length === 0 ? (
                <div className="py-12 px-4 text-center text-zinc-500 text-xs space-y-2">
                  <FolderOpen className="w-8 h-8 mx-auto opacity-40" />
                  <p>هنوز فایلی در گفتگوهای خصوصی ارسال نشده است.</p>
                </div>
              ) : (
                filesList.map((f) => {
                  const meta = getFileVisualMeta(f.attachment_kind);
                  const Icon = meta.icon;
                  const dlUrl = getTeamChatAttachmentUrl(f.attachment_url, { download: true });
                  const viewUrl = getTeamChatAttachmentUrl(f.attachment_url);
                  return (
                    <div
                      key={f.id}
                      className="p-2.5 rounded-2xl bg-zinc-900/80 border border-zinc-800/70 flex items-center gap-2.5"
                    >
                      {f.attachment_kind === 'image' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              url: viewUrl,
                              downloadUrl: dlUrl,
                              name: f.attachment_name,
                            })
                          }
                          className="w-11 h-11 rounded-xl overflow-hidden border border-zinc-700/60 shrink-0 bg-zinc-950"
                        >
                          <img
                            src={viewUrl}
                            alt={f.attachment_name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ) : (
                        <div
                          className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${meta.tone}`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-zinc-100 truncate" dir="auto">
                          {f.attachment_name}
                        </div>
                        <div className="text-[10px] text-zinc-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSidebarTab('chats');
                              setActiveRoomKey(f.room_key);
                            }}
                            className="text-blue-400 hover:underline truncate max-w-[110px]"
                          >
                            {f.room_title}
                          </button>
                          <span>•</span>
                          <span>{formatBytesFa(f.attachment_size)}</span>
                          <span>•</span>
                          <span>{formatRoomLastTime(f.created_at)}</span>
                        </div>
                      </div>
                      <a
                        href={dlUrl}
                        download={f.attachment_name || 'file'}
                        title="دانلود"
                        className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition shrink-0"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </aside>

      {/* ==================== LEFT PANE: ACTIVE PRIVATE CONVERSATION ==================== */}
      <section
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`${
          activeRoomKey ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 flex-col h-full bg-zinc-950 relative overflow-hidden`}
      >
        {/* Drag & Drop Overlay */}
        {dragActive && activeRoom && (
          <div className="absolute inset-0 z-50 bg-blue-950/75 backdrop-blur-sm border-2 border-dashed border-blue-400 m-3 rounded-3xl flex flex-col items-center justify-center gap-3 pointer-events-none">
            <UploadCloud className="w-12 h-12 text-blue-300 animate-bounce" />
            <div className="text-sm font-bold text-white">فایل را اینجا رها کنید</div>
            <div className="text-xs text-blue-200">ارسال مستقیم به {activeRoom.title} (حداکثر ۵۰ مگابایت)</div>
          </div>
        )}

        {!activeRoom ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-zinc-400">
            <div className="w-16 h-16 rounded-3xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 mb-4">
              <MessageSquare className="w-8 h-8" />
            </div>
            <h2 className="text-base font-bold text-zinc-100">گفتگوی خصوصی و انتقال سریع فایل</h2>
            <p className="text-xs text-zinc-400 mt-1.5 max-w-sm leading-relaxed">
              یکی از همکاران را از لیست انتخاب کنید تا پیام، تصویر، فاکتور، PDF یا فایل اکسل تا ۵۰ مگابایت را لحظه‌ای و با امنیت کامل ارسال کنید.
            </p>
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <header className="px-3.5 py-3 border-b border-zinc-800/70 bg-zinc-900/70 backdrop-blur-md flex items-center justify-between gap-2 shrink-0 z-20">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveRoomKey(null)}
                  aria-label="بازگشت به لیست همکاران"
                  className="md:hidden p-2 rounded-xl bg-zinc-800/70 text-zinc-200 hover:bg-zinc-800 shrink-0"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="relative shrink-0">
                  <div
                    className={`w-10 h-10 rounded-2xl bg-gradient-to-br border flex items-center justify-center text-sm font-bold ${getAvatarClasses(
                      activeRoom.title
                    )}`}
                  >
                    {getAvatarInitial(activeRoom.title)}
                  </div>
                  <span
                    className={`absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-zinc-900 ${
                      activeRoom.is_online ? 'bg-emerald-400' : 'bg-zinc-600'
                    }`}
                  />
                </div>

                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-zinc-100 truncate">{activeRoom.title}</h2>
                  <p className="text-[11px] truncate">
                    {activePeerIsTyping ? (
                      <span className="text-emerald-400 font-medium animate-pulse">در حال نوشتن...</span>
                    ) : activeRoom.is_online ? (
                      <span className="text-emerald-400">آنلاین</span>
                    ) : (
                      <span className="text-zinc-400">{activeRoom.subtitle || 'آفلاین'}</span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setOnlyRoomFiles((v) => !v)}
                  title="فقط فایل‌های این گفتگو"
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium flex items-center gap-1 transition ${
                    onlyRoomFiles
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">فایل‌ها</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMsgSearchOpen((v) => {
                      if (v) setMsgSearch('');
                      return !v;
                    });
                  }}
                  title="جستجو در پیام‌ها"
                  className={`p-2 rounded-xl transition ${
                    msgSearchOpen
                      ? 'bg-blue-500/20 text-blue-300'
                      : 'bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>

                {notifStatus !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={handleToggleChatNotif}
                    title={
                      notifStatus !== 'granted'
                        ? 'فعال‌سازی اعلان چت'
                        : notifMuted
                        ? 'اعلان چت بی‌صدا است (برای فعال‌سازی کلیک کنید)'
                        : 'اعلان چت فعال است (برای بی‌صدا کردن کلیک کنید)'
                    }
                    className={`p-2 rounded-xl transition ${
                      notifStatus === 'granted' && !notifMuted
                        ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30'
                        : notifStatus === 'denied'
                        ? 'bg-rose-500/10 text-rose-300 border border-rose-500/25'
                        : 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30'
                    }`}
                  >
                    {notifStatus === 'granted' && !notifMuted ? (
                      <Bell className="w-4 h-4" />
                    ) : (
                      <BellOff className="w-4 h-4" />
                    )}
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRoomMenuOpen((v) => !v);
                    }}
                    title="گزینه‌های گفتگو"
                    className="p-2 rounded-xl bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800 transition"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                  {roomMenuOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-0 top-11 z-40 w-52 rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl py-1.5 text-xs text-zinc-100"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setRoomMenuOpen(false);
                          loadRoomMessages(activeRoomKey, { search: msgSearch, onlyFiles: onlyRoomFiles });
                        }}
                        className="w-full px-3.5 py-2 text-right hover:bg-zinc-800 flex items-center gap-2"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                        بروزرسانی پیام‌ها
                      </button>
                      <button
                        type="button"
                        onClick={() => handleClearRoom(true)}
                        className="w-full px-3.5 py-2 text-right hover:bg-amber-500/15 text-amber-300 flex items-center gap-2"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        پاکسازی فایل‌های این گفتگو
                      </button>
                      <button
                        type="button"
                        onClick={() => handleClearRoom(false)}
                        className="w-full px-3.5 py-2 text-right hover:bg-rose-500/15 text-rose-400 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        پاکسازی کل تاریخچه گفتگو
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* In-room search bar */}
            {msgSearchOpen && (
              <div className="px-3.5 py-2 border-b border-zinc-800/60 bg-zinc-900/40 flex items-center gap-2 shrink-0">
                <Search className="w-4 h-4 text-zinc-500 shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="جستجو در متن پیام‌ها یا نام فایل..."
                  className="flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none"
                />
                {msgSearch && (
                  <button
                    type="button"
                    onClick={() => setMsgSearch('')}
                    className="text-zinc-400 hover:text-zinc-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {/* Error banner */}
            {errorBanner && (
              <div className="mx-3.5 mt-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorBanner}</span>
                </div>
                <button type="button" onClick={() => setErrorBanner('')}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Messages Feed */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-1"
            >
              {hasMore && (
                <div className="flex justify-center mb-3">
                  <button
                    type="button"
                    onClick={handleLoadOlder}
                    disabled={loadingOlder}
                    className="px-3.5 py-1.5 rounded-full text-[11px] font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 flex items-center gap-1.5 transition disabled:opacity-60"
                  >
                    {loadingOlder && <Loader2 className="w-3 h-3 animate-spin" />}
                    بارگذاری پیام‌های قدیمی‌تر
                  </button>
                </div>
              )}

              {loadingMessages ? (
                <div className="py-16 flex flex-col items-center justify-center text-zinc-500 gap-2 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                  <span>در حال دریافت پیام‌ها...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center text-center text-zinc-500 gap-2">
                  <Sparkles className="w-8 h-8 opacity-40 text-blue-400" />
                  <p className="text-xs">
                    {msgSearch || onlyRoomFiles
                      ? 'موردی مطابق فیلتر پیدا نشد.'
                      : `هنوز پیامی با ${activeRoom.title} ردوبدل نشده است.`}
                  </p>
                  {!msgSearch && !onlyRoomFiles && (
                    <p className="text-[11px] text-zinc-500">
                      می‌توانید متن بنویسید، فایل بکشید و رها کنید یا عکس را مستقیم Paste کنید.
                    </p>
                  )}
                </div>
              ) : (
                messages.map((m, idx) => renderMessageBubble(m, idx))
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer Area */}
            <form
              onSubmit={handleSubmit}
              className="p-2.5 sm:p-3 border-t border-zinc-800/70 bg-zinc-900/75 backdrop-blur-md space-y-2 shrink-0 safe-area-bottom"
            >
              {/* Reply or Edit banner */}
              {(replyingTo || editingMessage) && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950/80 border border-zinc-800 text-xs">
                  <div className="min-w-0 flex items-center gap-2">
                    {editingMessage ? (
                      <Edit3 className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <Reply className="w-4 h-4 text-sky-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-zinc-200">
                        {editingMessage ? 'در حال ویرایش پیام' : `پاسخ به ${replyingTo.sender_name}`}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {(editingMessage || replyingTo).body ||
                          ((editingMessage || replyingTo).attachment_name
                            ? `📎 ${(editingMessage || replyingTo).attachment_name}`
                            : '')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (editingMessage) setComposerText('');
                      setEditingMessage(null);
                      setReplyingTo(null);
                    }}
                    className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Pending File Preview */}
              {pendingFile && (
                <div className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-zinc-950/90 border border-blue-500/35">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {pendingFilePreviewUrl ? (
                      <img
                        src={pendingFilePreviewUrl}
                        alt="پیش‌نمایش"
                        className="w-11 h-11 rounded-lg object-cover border border-zinc-700 shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                        <Paperclip className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100 truncate" dir="auto">
                        {pendingFile.name}
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5">
                        {formatBytesFa(pendingFile.size)}
                      </div>
                    </div>
                  </div>
                  {!sending && (
                    <button
                      type="button"
                      onClick={() => setPendingFile(null)}
                      className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {/* Live Upload Progress Bar */}
              {uploadProgress && (
                <div className="px-1 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-blue-300">
                    <span>در حال آپلود فایل...</span>
                    <span dir="ltr">
                      {uploadProgress.percent}% ({formatBytesFa(uploadProgress.loaded)} /{' '}
                      {formatBytesFa(uploadProgress.total)})
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-all duration-150 rounded-full"
                      style={{ width: `${Math.max(4, uploadProgress.percent)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Input Row */}
              <div className="flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleFileInputChange}
                />

                {!editingMessage && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    title="پیوست فایل یا تصویر (حداکثر ۵۰ مگابایت)"
                    className="p-2.5 rounded-2xl bg-zinc-800/80 hover:bg-zinc-800 text-zinc-300 hover:text-blue-400 transition shrink-0 disabled:opacity-50"
                  >
                    <Paperclip className="w-5 h-5" />
                  </button>
                )}

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={composerText}
                  onChange={(e) => handleComposerChange(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && isDesktopViewport()) {
                      e.preventDefault();
                      handleSubmit();
                    }
                  }}
                  placeholder={
                    editingMessage
                      ? 'متن جدید پیام را بنویسید...'
                      : pendingFile
                      ? 'توضیح اختیاری برای فایل...'
                      : `پیام به ${activeRoom.title}...`
                  }
                  className="flex-1 max-h-36 min-h-[42px] resize-none rounded-2xl bg-zinc-950/90 border border-zinc-800 px-3.5 py-2.5 text-xs sm:text-[13px] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500/70 leading-relaxed"
                />

                <button
                  type="submit"
                  disabled={sending || (!composerText.trim() && !pendingFile)}
                  title={editingMessage ? 'ذخیره ویرایش' : 'ارسال'}
                  className="p-2.5 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition shrink-0 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                >
                  {sending ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : editingMessage ? (
                    <Check className="w-5 h-5" />
                  ) : (
                    <Send className="w-5 h-5 -rotate-90" />
                  )}
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* ==================== IMAGE LIGHTBOX MODAL ==================== */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl flex items-center justify-between mb-3 text-white"
          >
            <span className="text-xs font-medium truncate max-w-[70%]" dir="ltr">
              {lightboxImage.name}
            </span>
            <div className="flex items-center gap-2">
              <a
                href={lightboxImage.downloadUrl}
                download={lightboxImage.name || 'image'}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                دانلود
              </a>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82dvh] max-w-full object-contain rounded-2xl shadow-2xl"
          />
        </div>
      )}

      {/* ==================== CONFIRMATION MODAL ==================== */}
      {confirmDialog && (
        <div
          onClick={() => setConfirmDialog(null)}
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-zinc-900 border border-zinc-800 p-5 shadow-2xl space-y-4"
          >
            <h3 className="text-sm font-bold text-zinc-100">{confirmDialog.title}</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">{confirmDialog.description}</p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white"
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
