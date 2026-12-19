import React, { useState } from 'react';
import { Lock, User, LogIn, Eye, EyeOff, Server, Check } from 'lucide-react';
import { loginUser, isNativeApp, getServerUrl, setServerUrl } from '../api';

export default function LoginScreen({ onSuccess }) {
  const nativeApp = isNativeApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showServerBox, setShowServerBox] = useState(nativeApp);
  const [serverInput, setServerInput] = useState(() => getServerUrl());
  const [serverSaved, setServerSaved] = useState(false);

  const handleSaveServer = () => {
    const updated = setServerUrl(serverInput);
    setServerInput(updated);
    setServerSaved(true);
    setTimeout(() => setServerSaved(false), 2000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    if (nativeApp && serverInput.trim()) {
      setServerUrl(serverInput.trim());
    }
    setLoading(true);
    setError(null);
    try {
      const data = await loginUser(username.trim(), password);
      onSuccess(data.user || { username: data.username, role: 'user' });
    } catch (err) {
      if (err.response?.status === 429) {
        setError(
          err.response?.data?.detail ||
            'تعداد تلاش‌های ناموفق بیش از حد مجاز بوده است. لطفاً چند دقیقه دیگر دوباره امتحان کنید.'
        );
      } else {
        setError(err.response?.data?.detail || 'خطا در برقراری ارتباط با سرور.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-zinc-100">دفترچه سیاه</h1>
          <p className="text-xs text-zinc-500">ورود امن به بانک مشتریان</p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200 text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs text-zinc-400">نام کاربری</label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                type="text"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 pr-9 pl-3 py-2.5 text-sm text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                autoComplete="username"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-zinc-400">رمز عبور</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 pr-9 pl-9 py-2.5 text-sm text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                tabIndex={-1}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !username.trim() || !password}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 py-2.5 text-sm font-medium text-white shadow-sm transition"
          >
            <LogIn className="w-4 h-4" />
            {loading ? 'در حال ورود...' : 'ورود به سیستم'}
          </button>
        </form>

        {(nativeApp || showServerBox) && (
          <div className="pt-3 border-t border-zinc-800 space-y-2">
            <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Server className="w-3.5 h-3.5 text-zinc-500" />
              آدرس سرور (برای تغییر به crm.example.com بدون نیاز به آپدیت APK)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="url"
                dir="ltr"
                value={serverInput}
                onChange={(e) => setServerInput(e.target.value)}
                placeholder="https://crm.example.com"
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-mono text-zinc-200 text-left focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveServer}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 px-3 py-2 text-xs text-zinc-200 shrink-0 transition"
              >
                {serverSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : 'ذخیره'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
