import './polyfills'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { isNativeApp } from './api'
import './index.css'

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || String(error || 'خطای ناشناخته'),
    };
  }

  componentDidCatch(error, info) {
    console.error('BlackBook UI ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen w-full bg-zinc-950 text-zinc-100 flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full rounded-2xl border border-rose-500/40 bg-zinc-900 p-6 space-y-4 text-center shadow-2xl">
            <h1 className="text-base font-bold text-rose-300">خطا در بارگذاری صفحه</h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              اگر روی گوشی اندروید قدیمی هستید، یک‌بار اپلیکیشن <strong>Android System WebView</strong> را از گوگل‌پلی یا مایکت/بازار آپدیت کنید و دوباره تلاش کنید.
            </p>
            <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 text-[11px] font-mono text-rose-300/90 break-all" dir="ltr">
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full rounded-xl bg-blue-600 hover:bg-blue-500 py-2.5 text-xs font-bold text-white transition"
            >
              بارگذاری مجدد برنامه
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (isNativeApp()) {
      // Native Capacitor APK bundles assets locally; unregister any old SW & caches
      // so APK updates always display the new UI immediately without stale shell caching.
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if ('caches' in window) {
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => {});
      }
      return;
    }
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
