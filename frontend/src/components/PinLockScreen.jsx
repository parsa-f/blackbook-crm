import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  ShieldCheck,
  Delete,
  KeyRound,
  X,
  Eye,
  EyeOff,
  ArrowRight,
  User,
  CheckCircle2,
} from 'lucide-react';
import { saveLocalPin, verifyLocalPin, clearLocalPin } from '../utils/pinLock';
import { loginUser } from '../api';

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
];

const FA_DIGITS = {
  '0': '۰',
  '1': '۱',
  '2': '۲',
  '3': '۳',
  '4': '۴',
  '5': '۵',
  '6': '۶',
  '7': '۷',
  '8': '۸',
  '9': '۹',
};

export default function PinLockScreen({
  mode = 'unlock', // 'setup' | 'unlock' | 'change'
  user,
  onSuccess,
  onCancel,
}) {
  const userId = user?.id;
  const [step, setStep] = useState(() =>
    mode === 'change' ? 'verify_old' : mode === 'setup' ? 'create' : 'unlock'
  ); // 'unlock' | 'verify_old' | 'create' | 'confirm' | 'forgot_verify'
  const [digits, setDigits] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [error, setError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');
  const [shaking, setShaking] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Forgot PIN credential verification state
  const [loginUsername, setLoginUsername] = useState(() => user?.username || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [verifyingLogin, setVerifyingLogin] = useState(false);
  const [loginError, setLoginError] = useState('');

  useEffect(() => {
    setStep(mode === 'change' ? 'verify_old' : mode === 'setup' ? 'create' : 'unlock');
    setDigits('');
    setFirstPin('');
    setError('');
    setInfoNotice('');
    setLoginUsername(user?.username || '');
    setLoginPassword('');
    setLoginError('');
  }, [mode, userId, user?.username]);

  useEffect(() => {
    if (!cooldownUntil) return undefined;
    const id = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= cooldownUntil) {
        setCooldownUntil(0);
        setFailedCount(0);
        setError('');
      }
    }, 500);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  const cooldownSec = cooldownUntil > nowMs ? Math.ceil((cooldownUntil - nowMs) / 1000) : 0;

  const triggerShake = useCallback((msg) => {
    setError(msg);
    setShaking(true);
    setTimeout(() => {
      setShaking(false);
      setDigits('');
    }, 380);
  }, []);

  const handleCompletePin = useCallback(
    (code) => {
      if (cooldownSec > 0) return;

      if (step === 'unlock') {
        if (verifyLocalPin(userId, code)) {
          setFailedCount(0);
          setError('');
          if (onSuccess) onSuccess();
        } else {
          const nextFail = failedCount + 1;
          setFailedCount(nextFail);
          if (nextFail >= 5) {
            const until = Date.now() + 30_000;
            setCooldownUntil(until);
            setNowMs(Date.now());
            triggerShake('تلاش ناموفق بیش از حد — ۳۰ ثانیه صبر کنید');
          } else {
            triggerShake('پین اشتباه است، دوباره امتحان کنید');
          }
        }
        return;
      }

      if (step === 'verify_old') {
        if (verifyLocalPin(userId, code)) {
          setError('');
          setDigits('');
          setStep('create');
        } else {
          triggerShake('پین فعلی اشتباه است');
        }
        return;
      }

      if (step === 'create') {
        setFirstPin(code);
        setDigits('');
        setError('');
        setStep('confirm');
        return;
      }

      if (step === 'confirm') {
        if (code === firstPin) {
          saveLocalPin(userId, code);
          setError('');
          if (onSuccess) onSuccess();
        } else {
          setFirstPin('');
          setStep('create');
          triggerShake('پین‌ها یکسان نبودند؛ لطفاً دوباره وارد کنید');
        }
      }
    },
    [cooldownSec, step, userId, failedCount, firstPin, onSuccess, triggerShake]
  );

  const pushDigit = useCallback(
    (d) => {
      if (step === 'forgot_verify' || cooldownSec > 0 || shaking) return;
      setError('');
      setDigits((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + d;
        if (next.length === 4) {
          setTimeout(() => handleCompletePin(next), 90);
        }
        return next;
      });
    },
    [step, cooldownSec, shaking, handleCompletePin]
  );

  const popDigit = useCallback(() => {
    if (step === 'forgot_verify' || cooldownSec > 0 || shaking) return;
    setDigits((prev) => prev.slice(0, -1));
  }, [step, cooldownSec, shaking]);

  // Support physical keyboard on desktop when keypad is active
  useEffect(() => {
    if (step === 'forgot_verify') return undefined;
    const onKeyDown = (e) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        pushDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        popDigit();
      } else if (e.key === 'Escape' && mode === 'change' && onCancel) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, pushDigit, popDigit, mode, onCancel]);

  const handleForgotVerifySubmit = async (e) => {
    e.preventDefault();
    if (verifyingLogin) return;
    const uname = loginUsername.trim();
    if (!uname || !loginPassword) {
      setLoginError('نام کاربری و رمز عبور حساب را وارد کنید.');
      return;
    }
    if (user?.username && uname.toLowerCase() !== String(user.username).toLowerCase()) {
      setLoginError('نام کاربری واردشده با حساب کاربری فعلی مطابقت ندارد.');
      return;
    }

    setVerifyingLogin(true);
    setLoginError('');
    try {
      await loginUser(uname, loginPassword);
      clearLocalPin(userId);
      setFailedCount(0);
      setCooldownUntil(0);
      setDigits('');
      setFirstPin('');
      setLoginPassword('');
      setError('');
      setInfoNotice('اطلاعات لاگین تأیید شد. حالا پین ۴ رقمی جدید تنظیم کنید.');
      setStep('create');
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setLoginError(
        typeof detail === 'string'
          ? detail
          : 'اطلاعات ورود اشتباه است یا اتصال به سرور برقرار نیست.'
      );
    } finally {
      setVerifyingLogin(false);
    }
  };

  if (step === 'forgot_verify') {
    return (
      <div
        dir="rtl"
        className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-950/95 backdrop-blur-2xl p-4"
      >
        <div className="w-full max-w-xs rounded-3xl soft-surface p-6 space-y-5 relative">
          <button
            type="button"
            onClick={() => {
              setLoginError('');
              setLoginPassword('');
              setStep(mode === 'change' ? 'verify_old' : 'unlock');
            }}
            className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100 transition"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            بازگشت به پین
          </button>

          <div className="space-y-1.5 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-400">
              <KeyRound className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-zinc-100">بازیابی پین محلی</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              برای تنظیم پین جدید، اطلاعات لاگین حساب کاربری خود را وارد کنید.
            </p>
          </div>

          {loginError && (
            <div className="rounded-2xl border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-xs text-rose-300 text-center">
              {loginError}
            </div>
          )}

          <form onSubmit={handleForgotVerifySubmit} className="space-y-3">
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400 block">نام کاربری</label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="ltr"
                  autoComplete="username"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="username"
                  className="w-full rounded-2xl border border-zinc-700/70 bg-zinc-950/75 pr-9 pl-3 py-2.5 text-xs text-zinc-100 text-left font-mono focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400 block">رمز عبور حساب</label>
              <div className="relative">
                <input
                  type={showLoginPw ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  autoFocus
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-2xl border border-zinc-700/70 bg-zinc-950/75 px-3 pl-9 py-2.5 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPw((v) => !v)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 p-1"
                  tabIndex={-1}
                >
                  {showLoginPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={verifyingLogin || !loginUsername.trim() || !loginPassword}
              className="w-full rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 py-2.5 text-xs font-semibold text-white shadow-sm transition"
            >
              {verifyingLogin ? 'در حال بررسی...' : 'تأیید و تنظیم پین جدید'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const title =
    step === 'unlock'
      ? 'ورود پین محلی'
      : step === 'verify_old'
      ? 'پین فعلی را وارد کنید'
      : step === 'create'
      ? mode === 'change' || infoNotice
        ? 'پین جدید ۴ رقمی'
        : 'تنظیم پین امنیتی برنامه'
      : 'تکرار پین ۴ رقمی';

  const subtitle =
    step === 'unlock'
      ? `حساب ${user?.full_name || user?.username || 'کاربر'} قفل است`
      : step === 'verify_old'
      ? 'برای تغییر رمز محلی ابتدا پین فعلی را تأیید کنید'
      : step === 'create'
      ? 'شبیه تلگرام؛ این پین فقط روی همین دستگاه ذخیره می‌شود و امنیت دسترسی سریع شما را تضمین می‌کند.'
      : 'برای اطمینان، همان ۴ رقم را دوباره وارد کنید';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-950/95 backdrop-blur-2xl p-4 select-none"
    >
      <div className="w-full max-w-xs rounded-3xl soft-surface p-6 space-y-6 text-center relative">
        {mode === 'change' && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            title="بستن"
            className="absolute top-4 left-4 p-1.5 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Icon & Heading */}
        <div className="space-y-2.5 pt-1">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-400">
            {step === 'unlock' ? (
              <Lock className="w-6 h-6" />
            ) : step === 'verify_old' ? (
              <KeyRound className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>
          <h2 className="text-base font-bold text-zinc-100">{title}</h2>
          <p className="text-xs text-zinc-400 leading-relaxed px-1">{subtitle}</p>
        </div>

        {infoNotice && (
          <div className="rounded-2xl bg-emerald-500/12 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-300 flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{infoNotice}</span>
          </div>
        )}

        {/* 4-Dot PIN Indicator */}
        <div
          dir="ltr"
          className={`flex items-center justify-center gap-4 py-1 ${
            shaking ? 'animate-soft-shake' : ''
          }`}
        >
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < digits.length;
            return (
              <span
                key={idx}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                  filled
                    ? 'bg-blue-500 scale-110 shadow-sm shadow-blue-500/40'
                    : 'bg-zinc-800 ring-1 ring-zinc-700'
                }`}
              />
            );
          })}
        </div>

        {/* Error / Cooldown Status */}
        <div className="min-h-[18px]">
          {cooldownSec > 0 ? (
            <p className="text-[11px] font-medium text-rose-400">
              لطفاً {cooldownSec.toLocaleString('fa-IR')} ثانیه دیگر امتحان کنید
            </p>
          ) : error ? (
            <p className="text-[11px] font-medium text-rose-400">{error}</p>
          ) : (
            <p className="text-[10px] text-zinc-500">
              {step === 'confirm' ? 'تأیید پین انتخابی' : '۴ رقم وارد کنید'}
            </p>
          )}
        </div>

        {/* Numeric Keypad */}
        <div dir="ltr" className="grid grid-cols-3 gap-2.5 max-w-[236px] mx-auto">
          {KEYPAD_ROWS.flat().map((d) => (
            <button
              key={d}
              type="button"
              disabled={cooldownSec > 0}
              onClick={() => pushDigit(d)}
              className="h-14 rounded-2xl bg-zinc-800/65 hover:bg-zinc-800 active:scale-95 text-lg font-semibold text-zinc-100 transition disabled:opacity-40 flex items-center justify-center"
            >
              {FA_DIGITS[d]}
            </button>
          ))}

          {/* Bottom Row: Reset/Empty | 0 | Backspace */}
          <div className="h-14 flex items-center justify-center">
            {step === 'confirm' && (
              <button
                type="button"
                onClick={() => {
                  setStep('create');
                  setFirstPin('');
                  setDigits('');
                  setError('');
                }}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 px-2 py-1 rounded-xl hover:bg-zinc-800/50 transition"
              >
                اصلاح
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={cooldownSec > 0}
            onClick={() => pushDigit('0')}
            className="h-14 rounded-2xl bg-zinc-800/65 hover:bg-zinc-800 active:scale-95 text-lg font-semibold text-zinc-100 transition disabled:opacity-40 flex items-center justify-center"
          >
            {FA_DIGITS['0']}
          </button>

          <button
            type="button"
            disabled={digits.length === 0 || cooldownSec > 0}
            onClick={popDigit}
            aria-label="حذف رقم آخر"
            className="h-14 rounded-2xl hover:bg-zinc-800/60 active:scale-95 text-zinc-400 hover:text-zinc-100 disabled:opacity-30 transition flex items-center justify-center"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        {/* Forgot PIN -> Verify Account Login Credentials & Set New PIN */}
        {(step === 'unlock' || step === 'verify_old') && (
          <div className="pt-2 border-t border-zinc-800/60">
            <button
              type="button"
              onClick={() => {
                setLoginError('');
                setLoginPassword('');
                setLoginUsername(user?.username || '');
                setStep('forgot_verify');
              }}
              className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-blue-400 transition"
            >
              <KeyRound className="w-3.5 h-3.5" />
              فراموشی پین؟ ورود با رمز حساب و تنظیم پین جدید
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
