package com.example.blackbook;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean isDownloading = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private final AtomicReference<HttpURLConnection> activeConnection = new AtomicReference<>(null);
    private volatile String lastDownloadedApkPath = null;

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            PackageInfo info = pm.getPackageInfo(ctx.getPackageName(), 0);
            long versionCode;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                versionCode = info.getLongVersionCode();
            } else {
                @SuppressWarnings("deprecation")
                long legacyCode = info.versionCode;
                versionCode = legacyCode;
            }
            JSObject ret = new JSObject();
            ret.put("packageName", ctx.getPackageName());
            ret.put("versionName", info.versionName != null ? info.versionName : "0.0.0");
            ret.put("versionCode", versionCode);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("خطا در خواندن اطلاعات نسخه اپلیکیشن: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasInstallPermission());
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            Context ctx = getContext();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(intent);
                } catch (Exception fallbackEx) {
                    Intent secIntent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                    secIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(secIntent);
                }
            } else {
                Intent secIntent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                secIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(secIntent);
            }
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("خطا در باز کردن تنظیمات مجوز نصب: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelRequested.set(true);
        HttpURLConnection conn = activeConnection.getAndSet(null);
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
                // ignore
            }
        }
        JSObject ret = new JSObject();
        ret.put("canceled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        File apkFile = resolveCachedApkFile();
        if (apkFile == null || !apkFile.exists() || apkFile.length() < 1024) {
            call.reject("فایل دانلودشده نسخه جدید پیدا نشد. لطفاً دوباره دانلود کنید.");
            return;
        }
        if (!hasInstallPermission()) {
            JSObject ret = new JSObject();
            ret.put("status", "permission_required");
            ret.put("filePath", apkFile.getAbsolutePath());
            call.resolve(ret);
            return;
        }
        try {
            launchPackageInstaller(apkFile);
            JSObject ret = new JSObject();
            ret.put("status", "installing");
            ret.put("filePath", apkFile.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("خطا در اجرای نصب‌کننده اندروید: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String rawUrl = call.getString("url");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("لینک دانلود نسخه جدید مشخص نشده است.");
            return;
        }
        String trimmedUrl = rawUrl.trim();
        if (!trimmedUrl.startsWith("http://") && !trimmedUrl.startsWith("https://")) {
            call.reject("آدرس لینک دانلود نامعتبر است.");
            return;
        }
        if (!isDownloading.compareAndSet(false, true)) {
            call.reject("دانلود نسخه جدید در حال انجام است.");
            return;
        }
        cancelRequested.set(false);

        String requestedName = call.getString("filename", "BlackBook-CRM-update.apk");
        String safeName = sanitizeApkFilename(requestedName);

        executor.execute(() -> {
            File updatesDir = resolveUpdatesDir();
            if (!updatesDir.exists()) {
                updatesDir.mkdirs();
            }
            File partFile = new File(updatesDir, safeName + ".part");
            File finalFile = new File(updatesDir, safeName);

            try {
                emitProgress("downloading", 0, 0, 0);

                HttpURLConnection conn = openConnectionFollowingRedirects(trimmedUrl, 5);
                activeConnection.set(conn);

                int statusCode = conn.getResponseCode();
                if (statusCode < 200 || statusCode >= 300) {
                    throw new IOException("سرور کد خطای HTTP " + statusCode + " برگرداند.");
                }

                long totalBytes = conn.getContentLengthLong();
                if (partFile.exists()) {
                    partFile.delete();
                }

                long downloaded = 0;
                long lastEmitTime = 0;
                int lastEmitPercent = -1;

                try (
                    InputStream in = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream out = new FileOutputStream(partFile)
                ) {
                    byte[] buffer = new byte[32768];
                    int bytesRead;
                    while ((bytesRead = in.read(buffer)) != -1) {
                        if (cancelRequested.get()) {
                            throw new InterruptedException("canceled");
                        }
                        out.write(buffer, 0, bytesRead);
                        downloaded += bytesRead;

                        long now = System.currentTimeMillis();
                        int pct = totalBytes > 0
                            ? (int) Math.min(99L, (downloaded * 100L) / totalBytes)
                            : -1;
                        if (now - lastEmitTime >= 150 || (pct >= 0 && pct != lastEmitPercent && pct - lastEmitPercent >= 2)) {
                            emitProgress("downloading", pct, downloaded, Math.max(0L, totalBytes));
                            lastEmitTime = now;
                            lastEmitPercent = pct;
                        }
                    }
                    out.flush();
                }

                if (cancelRequested.get()) {
                    throw new InterruptedException("canceled");
                }

                if (downloaded < 4096 || !isValidZipMagic(partFile)) {
                    throw new IOException("فایل دانلودشده یک فایل نصب APK معتبر نیست.");
                }

                cleanupOldUpdates(updatesDir, partFile.getName());
                if (finalFile.exists()) {
                    finalFile.delete();
                }
                if (!partFile.renameTo(finalFile)) {
                    throw new IOException("خطا در آماده‌سازی فایل نصب روی حافظه دستگاه.");
                }

                lastDownloadedApkPath = finalFile.getAbsolutePath();
                emitProgress("ready", 100, downloaded, downloaded);

                if (!hasInstallPermission()) {
                    emitProgress("permission_required", 100, downloaded, downloaded);
                    JSObject ret = new JSObject();
                    ret.put("status", "permission_required");
                    ret.put("filePath", finalFile.getAbsolutePath());
                    ret.put("bytes", downloaded);
                    call.resolve(ret);
                    return;
                }

                launchPackageInstaller(finalFile);
                emitProgress("installing", 100, downloaded, downloaded);

                JSObject ret = new JSObject();
                ret.put("status", "installing");
                ret.put("filePath", finalFile.getAbsolutePath());
                ret.put("bytes", downloaded);
                call.resolve(ret);
            } catch (InterruptedException ex) {
                if (partFile.exists()) partFile.delete();
                emitProgress("canceled", 0, 0, 0);
                JSObject ret = new JSObject();
                ret.put("status", "canceled");
                call.resolve(ret);
            } catch (Exception ex) {
                if (partFile.exists()) partFile.delete();
                if (cancelRequested.get()) {
                    emitProgress("canceled", 0, 0, 0);
                    JSObject ret = new JSObject();
                    ret.put("status", "canceled");
                    call.resolve(ret);
                } else {
                    String msg = ex.getMessage() != null ? ex.getMessage() : "خطای ناشناخته در دانلود فایل.";
                    emitProgress("error", 0, 0, 0);
                    call.reject("خطا در دانلود نسخه جدید: " + msg);
                }
            } finally {
                HttpURLConnection conn = activeConnection.getAndSet(null);
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                        // ignore
                    }
                }
                isDownloading.set(false);
            }
        });
    }

    private boolean hasInstallPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    private File resolveUpdatesDir() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            File extCache = ctx.getExternalCacheDir();
            if (extCache != null) {
                return new File(extCache, "updates");
            }
        }
        return new File(ctx.getCacheDir(), "updates");
    }

    private void launchPackageInstaller(File apkFile) {
        Context ctx = getContext();
        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            String authority = ctx.getPackageName() + ".fileprovider";
            Uri apkUri = FileProvider.getUriForFile(ctx, authority, apkFile);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } else {
            // Android 5.0–6.0 (API 21–23) PackageInstaller requires file:// URI
            apkFile.setReadable(true, false);
            Uri fileUri = Uri.fromFile(apkFile);
            installIntent.setDataAndType(fileUri, "application/vnd.android.package-archive");
        }
        installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(installIntent);
    }

    private HttpURLConnection openConnectionFollowingRedirects(String urlStr, int maxRedirects) throws IOException {
        String currentUrl = urlStr;
        for (int i = 0; i <= maxRedirects; i++) {
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.connect();

            int code = conn.getResponseCode();
            if (
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308
            ) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("لینک انتقال دانلود نامعتبر است.");
                }
                currentUrl = new URL(url, location.trim()).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("تعداد ریدایرکت‌های لینک دانلود بیش از حد مجاز است.");
    }

    private File resolveCachedApkFile() {
        if (lastDownloadedApkPath != null) {
            File f = new File(lastDownloadedApkPath);
            if (f.exists() && f.isFile()) return f;
        }
        File updatesDir = resolveUpdatesDir();
        if (!updatesDir.exists() || !updatesDir.isDirectory()) return null;
        File[] files = updatesDir.listFiles((dir, name) -> name.toLowerCase().endsWith(".apk"));
        if (files == null || files.length == 0) return null;
        File newest = files[0];
        for (File f : files) {
            if (f.lastModified() > newest.lastModified()) {
                newest = f;
            }
        }
        return newest;
    }

    private void cleanupOldUpdates(File updatesDir, String keepName) {
        File[] files = updatesDir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (!f.getName().equals(keepName)) {
                f.delete();
            }
        }
    }

    private String sanitizeApkFilename(String raw) {
        String name = (raw == null ? "BlackBook-CRM-update.apk" : raw.trim())
            .replaceAll("[^a-zA-Z0-9._-]", "_");
        if (name.isEmpty()) name = "BlackBook-CRM-update.apk";
        if (!name.toLowerCase().endsWith(".apk")) {
            name = name + ".apk";
        }
        return name;
    }

    private boolean isValidZipMagic(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] header = new byte[4];
            if (fis.read(header) < 2) return false;
            return header[0] == 0x50 && header[1] == 0x4B; // 'PK'
        } catch (Exception ex) {
            return false;
        }
    }

    private void emitProgress(String status, int percent, long downloadedBytes, long totalBytes) {
        JSObject data = new JSObject();
        data.put("status", status);
        data.put("percent", percent);
        data.put("downloadedBytes", downloadedBytes);
        data.put("totalBytes", totalBytes);
        notifyListeners("updateProgress", data);
    }
}
