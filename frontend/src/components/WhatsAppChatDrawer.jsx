import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Search, MessageSquare, Phone, ChevronUp, ArrowRight } from 'lucide-react';
import { fetchBusinessWhatsAppMessages } from '../api';

function extractDatePart(ts) {
  if (!ts) return '';
  const m = String(ts).match(/^(\d{4}[-/]\d{2}[-/]\d{2})/);
  return m ? m[1] : '';
}

function extractTimePart(ts) {
  if (!ts) return '';
  const m = String(ts).match(/(\d{2}:\d{2})/);
  return m ? m[1] : String(ts);
}

function isMediaHashOrFilename(text) {
  if (!text) return true;
  const s = String(text).trim();
  if (!s) return true;
  if (/^[a-f0-9_-]{16,}\.(opus|ogg|mp3|m4a|jpg|jpeg|png|webp|mp4|pdf|docx?|xlsx?)$/i.test(s)) {
    return true;
  }
  return /\.(opus|ogg)$/i.test(s) && s.length < 90 && !s.includes(' ');
}

function renderMessageBody(msg) {
  const mtype = (msg.msg_type || 'text').toLowerCase();
  const rawText = (msg.text || '').trim();

  if (mtype === 'audio') {
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium">🎤 پیام صوتی</span>;
  }
  if (mtype === 'image') {
    const caption = rawText && !isMediaHashOrFilename(rawText) ? rawText : '';
    return (
      <div className="space-y-1">
        <div className="text-xs font-medium">🖼️ تصویر</div>
        {caption && <p className="text-xs whitespace-pre-wrap break-words leading-relaxed">{caption}</p>}
      </div>
    );
  }
  if (mtype === 'video') {
    const caption = rawText && !isMediaHashOrFilename(rawText) ? rawText : '';
    return (
      <div className="space-y-1">
        <div className="text-xs font-medium">🎬 ویدیو</div>
        {caption && <p className="text-xs whitespace-pre-wrap break-words leading-relaxed">{caption}</p>}
      </div>
    );
  }
  if (mtype === 'document') {
    return (
      <div className="text-xs font-medium break-all">
        📄 فایل{rawText ? `: ${rawText}` : ''}
      </div>
    );
  }
  if (mtype === 'location') {
    return <span className="text-xs font-medium">📍 موقعیت مکانی{rawText ? `: ${rawText}` : ''}</span>;
  }
  if (mtype === 'contact') {
    return <span className="text-xs font-medium">👤 مخاطب{rawText ? `: ${rawText}` : ''}</span>;
  }
  if (mtype === 'sticker') {
    return <span className="text-xs font-medium">🏷️ استیکر</span>;
  }

  return (
    <p className="text-xs sm:text-[13px] whitespace-pre-wrap break-words leading-relaxed">
      {rawText || '—'}
    </p>
  );
}

export default function WhatsAppChatDrawer({
  isOpen,
  businessId,
  businessName,
  phoneNormalized,
  onClose,
}) {
  const [messages, setMessages] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [meta, setMeta] = useState({ name: '', phone: '' });

  const scrollContainerRef = useRef(null);

  const loadMessages = useCallback(
    async (offsetVal = 0, append = false) => {
      if (!businessId) return;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await fetchBusinessWhatsAppMessages(businessId, {
          limit: 300,
          offset: offsetVal,
          search,
        });
        setMessages((prev) => (append ? [...prev, ...(res.items || [])] : res.items || []));
        setTotal(res.total || 0);
        setMeta({
          name: res.business_name || businessName || 'مشتری واتساپ',
          phone: res.phone_normalized || phoneNormalized || '',
        });
      } catch (err) {
        console.error('Failed to load WhatsApp messages', err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [businessId, search, businessName, phoneNormalized]
  );

  useEffect(() => {
    if (!isOpen || !businessId) return;
    setSearch('');
  }, [isOpen, businessId]);

  useEffect(() => {
    if (!isOpen || !businessId) return;
    const timer = setTimeout(() => {
      loadMessages(0, false);
    }, 200);
    return () => clearTimeout(timer);
  }, [isOpen, businessId, loadMessages]);

  if (!isOpen || !businessId) return null;

  let lastDateLabel = '';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-[100dvh] bg-zinc-950 border-r border-zinc-800 shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="border-b border-zinc-800 bg-zinc-900/95 px-4 py-3.5 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                <h2 className="text-sm font-bold text-zinc-100 truncate">
                  {meta.name || businessName || 'تاریخچه کامل چت واتساپ'}
                </h2>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 shrink-0">
                  {total.toLocaleString('fa-IR')} پیام
                </span>
              </div>
              {(meta.phone || phoneNormalized) && (
                <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-0.5 font-mono" dir="ltr">
                  <Phone className="w-3 h-3 text-zinc-500" />
                  {meta.phone || phoneNormalized}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 transition shrink-0"
            >
              <ArrowRight className="w-4 h-4" />
              بازگشت
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو در پیام‌های این مشتری..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 pr-9 pl-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none transition"
            />
          </div>
        </div>

        {/* Messages Stream */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-zinc-950"
        >
          {loading ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              در حال بارگذاری تاریخچه پیام‌ها...
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              {search.trim() ? 'پیامی با این عبارت پیدا نشد.' : 'هیچ پیامی برای این مشتری ثبت نشده است.'}
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                const datePart = extractDatePart(msg.ts);
                const showDateSep = datePart && datePart !== lastDateLabel;
                if (showDateSep) lastDateLabel = datePart;
                const timePart = extractTimePart(msg.ts);

                return (
                  <React.Fragment key={msg.id}>
                    {showDateSep && (
                      <div className="flex justify-center py-1.5">
                        <span
                          dir="ltr"
                          className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400"
                        >
                          {datePart}
                        </span>
                      </div>
                    )}

                    <div className={`flex ${msg.from_me ? 'justify-start' : 'justify-end'}`}>
                      <div
                        className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-3.5 py-2 space-y-1 shadow-sm ${
                          msg.from_me
                            ? 'bg-emerald-950/75 border border-emerald-500/30 text-emerald-50 rounded-tr-sm'
                            : 'bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-tl-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-[10px] opacity-75">
                          <span className={msg.from_me ? 'text-emerald-300 font-medium' : 'text-cyan-300 font-medium'}>
                            {msg.from_me ? 'ما' : 'مشتری'}
                          </span>
                          {timePart && (
                            <span dir="ltr" className="font-mono text-zinc-400">
                              {timePart}
                            </span>
                          )}
                        </div>
                        {renderMessageBody(msg)}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}

              {messages.length < total && (
                <div className="pt-3 text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => loadMessages(messages.length, true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-4 py-2 text-xs text-zinc-200 transition"
                  >
                    <ChevronUp className="w-3.5 h-3.5 rotate-180" />
                    {loadingMore
                      ? 'در حال بارگذاری...'
                      : `نمایش پیام‌های بعدی (${messages.length.toLocaleString('fa-IR')} از ${total.toLocaleString('fa-IR')})`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
