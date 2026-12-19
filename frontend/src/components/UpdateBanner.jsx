import React, { useEffect, useState } from 'react';
import {
  Download,
  RefreshCw,
  Sparkles,
  X,
  AlertTriangle,
  ShieldAlert,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { APP_VERSION } from '../version';
import { formatFileSize } from '../utils/format';
import {
  downloadAndInstallNativeApk,
  installDownloadedNativeApk,
  cancelNativeApkDownload,
  openNativeInstallPermissionSettings,
  canInstallNativeApk,
  openExternalUrlNativeOrWeb,
} from '../utils/native';

export default function UpdateBanner({
  updateInfo,
  isNative = false,
  onDismiss,
  onReloadWeb,
}) {
  const [dlState, setDlState] = useState('idle'); // 'idle' | 'downloading' | 'permission_required' | 'installing' | 'error'
  const [progress, setProgress] = useState({ percent: 0, downloadedBytes: 0, totalBytes: 0 });
  const [dlError, setDlError] = useState(null);

  useEffect(() => {
    if (!isNative || dlState !== 'permission_required') return undefined;
    const handleVisible = async () => {
      if (document.visibilityState !== 'visible') return;
      const granted = await canInstallNativeApk();
      if (granted) {
        try {
          setDlError(null);
          const res = await installDownloadedNativeApk();
          if (res?.status === 'installing') {
            setDlState('installing');
          }
        } catch (err) {
          setDlError(err?.message || 'خطا در شروع نصب نسخه جدید.');
          setDlState('error');
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    return () => document.removeEventListener('visibilitychange', handleVisible);
  }, [isNative, dlState]);

  if (!updateInfo) return null;

  const {
    kind, // 'android_apk' | 'web_reload'
    currentVersion = APP_VERSION,
    latestVersion,
    releaseNotes,
    downloadUrl,
    apkFilename,
    apkFileSize,
    mandatory = false,
  } = updateInfo;

  const startNativeUpdate = async () => {
    if (!downloadUrl || dlState === 'downloading') return;
    setDlError(null);
    setDlState('downloading');
    setProgress({ percent: 0, downloadedBytes: 0, totalBytes: apkFileSize || 0 });
    try {
      const res = await downloadAndInstallNativeApk({
        url: downloadUrl,
        filename: apkFilename || `BlackBook-CRM-v${latestVersion}.apk`,
        onProgress: (p) => {
          setProgress({
            percent: p.percent >= 0 ? p.percent : 0,
            downloadedBytes: p.downloadedBytes || 0,
            totalBytes: p.totalBytes || apkFileSize || 0,
          });
        },
      });
      if (res?.status === 'permission_required') {
        setDlState('permission_required');
      } else if (res?.status === 'installing') {
        setDlState('installing');
      } else if (res?.status === 'canceled') {
        setDlState('idle');
      }
    } catch (err) {
      setDlError(err?.message || 'خطا در دانلود نسخه جدید.');
      setDlState('error');
    }
  };

  const handleOpenPermission = async () => {
    try {
      await openNativeInstallPermissionSettings();
    } catch (err) {
      setDlError(err?.message || 'خطا در باز کردن تنظیمات گوشی.');
    }
  };

  const handleRetryInstallCached = async () => {
    try {
      setDlError(null);
      const res = await installDownloadedNativeApk();
      if (res?.status === 'permission_required') {
        setDlState('permission_required');
      } else if (res?.status === 'installing') {
        setDlState('installing');
      }
    } catch (err) {
      setDlError(err?.message || 'خطا در اجرای نصب‌کننده.');
      setDlState('error');
    }
  };

  const handleCancelDownload = async () => {
    await cancelNativeApkDownload();
    setDlState('idle');
  };

  if (mandatory && kind === 'android_apk') {
    return (
      <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-zinc-900 p-5 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-zinc-100">
                بروزرسانی ضروری اپلیکیشن (نسخه {latestVersion})
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                نسخه فعلی نصب‌شده روی گوشی شما ({currentVersion}) قدیمی است و برای هماهنگی کامل با سرور باید نسخه جدید را نصب کنید.
              </p>
            </div>
          </div>

          {releaseNotes && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
              {releaseNotes}
            </div>
          )}

          {dlError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {dlError}
            </div>
          )}

          {dlState === 'downloading' ? (
            <div className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-emerald-200 font-medium">در حال دانلود نسخه جدید...</span>
                <span className="font-mono text-emerald-300" dir="ltr">
                  {progress.percent}%
                  {progress.totalBytes > 0
                    ? ` (${formatFileSize(progress.downloadedBytes)} / ${formatFileSize(progress.totalBytes)})`
                    : ''}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-zinc-950 overflow-hidden border border-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-200"
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                />
              </div>
              <button
                type="button"
                onClick={handleCancelDownload}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-800/80 py-2 text-xs text-zinc-300 hover:bg-zinc-800 transition"
              >
                لغو دانلود
              </button>
            </div>
          ) : dlState === 'permission_required' ? (
            <div className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  فایل آپدیت دانلود شد. برای نصب مستقیم، مجوز «نصب برنامه‌های ناشناس» را برای BlackBook CRM فعال کنید و برگردید.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenPermission}
                  className="flex-1 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold py-2.5 px-3 transition"
                >
                  باز کردن تنظیمات مجوز
                </button>
                <button
                  type="button"
                  onClick={handleRetryInstallCached}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-600/20 text-emerald-200 font-medium py-2.5 px-3 transition"
                >
                  نصب فایل
                </button>
              </div>
            </div>
          ) : downloadUrl ? (
            <div className="space-y-2">
              {isNative ? (
                <button
                  type="button"
                  onClick={startNativeUpdate}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 py-3 px-4 text-xs font-bold text-white shadow-lg transition"
                >
                  <Download className="w-4 h-4" />
                  دانلود و نصب نسخه {latestVersion}
                  {apkFileSize ? ` (${formatFileSize(apkFileSize)})` : ''}
                </button>
              ) : (
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 py-3 px-4 text-xs font-bold text-white shadow-lg transition"
                >
                  <Download className="w-4 h-4" />
                  دانلود و نصب نسخه {latestVersion}
                  {apkFileSize ? ` (${formatFileSize(apkFileSize)})` : ''}
                </a>
              )}
              {isNative && (
                <button
                  type="button"
                  onClick={() => openExternalUrlNativeOrWeb(downloadUrl)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950/70 hover:bg-zinc-800 py-2 px-3 text-[11px] text-zinc-400 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  دانلود جایگزین از طریق مرورگر
                </button>
              )}
            </div>
          ) : (
            <div className="text-xs text-amber-300 text-center">
              لطفاً فایل نسخه جدید را از ادمین سیستم دریافت کنید.
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[94%] max-w-lg rounded-2xl border border-emerald-500/45 bg-zinc-900/95 backdrop-blur-md shadow-2xl px-3.5 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 shrink-0 mt-0.5">
            {dlState === 'installing' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-bold text-zinc-100">
              {kind === 'android_apk'
                ? `نسخه جدید اپ اندروید (v${latestVersion}) منتشر شد`
                : `نسخه جدید سیستم (v${latestVersion}) آماده است`}
            </div>
            <div className="text-[11px] text-zinc-400 truncate">
              {dlState === 'downloading'
                ? `در حال دانلود... ${progress.percent}%`
                : dlState === 'permission_required'
                ? 'برای نصب مستقیم، مجوز نصب برنامه را فعال کنید.'
                : dlState === 'installing'
                ? 'پنجره بروزرسانی اندروید باز شد.'
                : releaseNotes
                ? releaseNotes.split('\n')[0]
                : isNative
                ? `نسخه فعلی شما: v${currentVersion}`
                : 'برای دریافت امکانات جدید صفحه را رفرش کنید.'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {kind === 'android_apk' && downloadUrl ? (
            isNative ? (
              dlState === 'downloading' ? (
                <button
                  type="button"
                  onClick={handleCancelDownload}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 transition"
                >
                  لغو
                </button>
              ) : dlState === 'permission_required' ? (
                <button
                  type="button"
                  onClick={handleOpenPermission}
                  className="inline-flex items-center gap-1 rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-zinc-950 shadow-sm transition"
                >
                  مجوز نصب
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startNativeUpdate}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  آپدیت
                </button>
              )
            ) : (
              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition"
              >
                <Download className="w-3.5 h-3.5" />
                دانلود APK
              </a>
            )
          ) : (
            <button
              type="button"
              onClick={onReloadWeb}
              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              بروزرسانی
            </button>
          )}
          {onDismiss && dlState !== 'downloading' && (
            <button
              type="button"
              onClick={onDismiss}
              title="بعداً"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {dlState === 'downloading' && (
        <div className="space-y-1">
          <div className="h-1.5 w-full rounded-full bg-zinc-950 overflow-hidden border border-zinc-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-200"
              style={{ width: `${Math.max(4, progress.percent)}%` }}
            />
          </div>
          {progress.totalBytes > 0 && (
            <div className="text-[10px] font-mono text-zinc-400 text-left" dir="ltr">
              {formatFileSize(progress.downloadedBytes)} / {formatFileSize(progress.totalBytes)}
            </div>
          )}
        </div>
      )}

      {dlError && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-2.5 py-1.5">
          <span className="truncate">{dlError}</span>
          {downloadUrl && (
            <button
              type="button"
              onClick={() => openExternalUrlNativeOrWeb(downloadUrl)}
              className="shrink-0 text-emerald-300 underline"
            >
              مرورگر
            </button>
          )}
        </div>
      )}
    </div>
  );
}
