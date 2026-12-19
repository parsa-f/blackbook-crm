import React, { useState, useRef, useEffect } from 'react';
import { Mic, MicOff } from 'lucide-react';

export default function VoiceInputButton({
  value = '',
  onChange,
  disabled = false,
  className = '',
  compact = false,
}) {
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState(null);
  const recognitionRef = useRef(null);
  const startingRef = useRef(false);
  const noticeTimerRef = useRef(null);
  const baseTextRef = useRef('');

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;
  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : false;
  const supported = Boolean(SpeechRecognitionCtor) && isSecure;

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup errors
      }
    };
  }, []);

  const showNotice = (msg) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 5000);
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    startingRef.current = false;
    setListening(false);
  };

  const handleToggle = () => {
    if (disabled || startingRef.current) return;
    if (listening) {
      stopListening();
      return;
    }

    if (!isSecure) {
      console.error('[VoiceInputButton] Insecure context: HTTPS required for SpeechRecognition.');
      showNotice('ویس‌تایپ فقط در بستر امن HTTPS کار می‌کند.');
      return;
    }
    if (!SpeechRecognitionCtor) {
      console.error('[VoiceInputButton] SpeechRecognition API is unavailable in this browser/WebView.');
      showNotice('مرورگر یا WebView فعلی از تبدیل گفتار به متن پشتیبانی نمی‌کند — از میکروفن کیبورد گوشی استفاده کنید.');
      return;
    }

    startingRef.current = true;
    setNotice(null);

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = 'fa-IR';
      recognition.interimResults = true;
      recognition.continuous = false;

      baseTextRef.current = (value || '').trimEnd();

      recognition.onstart = () => {
        startingRef.current = false;
        setListening(true);
        setNotice(null);
      };

      recognition.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const transcript = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalChunk += transcript;
          } else {
            interimChunk += transcript;
          }
        }
        const spoken = `${finalChunk}${interimChunk}`.trim();
        const prefix = baseTextRef.current;
        const combined = prefix ? (spoken ? `${prefix} ${spoken}` : prefix) : spoken;
        if (onChange) onChange(combined);
      };

      recognition.onerror = (event) => {
        startingRef.current = false;
        setListening(false);
        const code = String(event?.error || 'unknown');
        console.error('[VoiceInputButton] SpeechRecognition error:', code, event);
        if (code === 'not-allowed') {
          showNotice('دسترسی میکروفن مسدود شده است (not-allowed) — مجوز میکروفن مرورگر/سایت را فعال کنید.');
        } else if (code === 'service-not-allowed') {
          showNotice('سرویس تشخیص گفتار مرورگر غیرفعال است (service-not-allowed) — از میکروفن کیبورد استفاده کنید.');
        } else if (code === 'audio-capture') {
          showNotice('میکروفن شناسایی نشد یا قابل ضبط نیست (audio-capture).');
        } else if (code === 'network') {
          showNotice('خطای شبکه کروم در اتصال به سرویس صوتی گوگل (network).');
        } else if (code === 'no-speech') {
          showNotice('صدایی شنیده نشد (no-speech) — دوباره تلاش کنید.');
        } else if (code !== 'aborted') {
          showNotice(`خطا در تایپ صوتی (${code}) — دوباره تلاش کنید.`);
        }
      };

      recognition.onend = () => {
        startingRef.current = false;
        setListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      startingRef.current = false;
      setListening(false);
      console.error('[VoiceInputButton] Failed to start SpeechRecognition:', err);
      const errLabel = err?.name || err?.message || 'start-failed';
      showNotice(`امکان شروع ضبط صدا وجود ندارد (${errLabel}).`);
    }
  };

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        onClick={handleToggle}
        disabled={disabled}
        title={
          supported
            ? listening
              ? 'توقف ضبط صدا'
              : 'ثبت یادداشت با صدا (فارسی)'
            : 'تایپ صوتی فارسی با میکروفن'
        }
        className={`inline-flex items-center gap-1.5 rounded-xl border transition ${
          compact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        } ${
          listening
            ? 'border-rose-500/70 bg-rose-500/20 text-rose-200 animate-pulse'
            : supported
            ? 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-blue-500/50 hover:text-blue-200'
            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
        }`}
      >
        {listening ? (
          <>
            <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
            <MicOff className="w-3.5 h-3.5 text-rose-300" />
            <span>در حال گوش دادن...</span>
          </>
        ) : (
          <>
            <Mic className="w-3.5 h-3.5" />
            {!compact && <span>ویس</span>}
          </>
        )}
      </button>

      {notice && (
        <div className="absolute bottom-full left-0 mb-2 z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-amber-500/40 bg-zinc-900 px-3 py-2 text-[11px] leading-5 text-amber-200 shadow-2xl">
          {notice}
        </div>
      )}
    </div>
  );
}
