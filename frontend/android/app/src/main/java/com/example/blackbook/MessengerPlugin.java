package com.example.blackbook;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "Messenger")
public class MessengerPlugin extends Plugin {

    @PluginMethod
    public void openDirectUrl(PluginCall call) {
        String url = call.getString("url");
        String fallbackUrl = call.getString("fallbackUrl");

        if (url == null || url.trim().isEmpty()) {
            call.reject("آدرس لینک ارسال‌شده خالی است.");
            return;
        }

        try {
            String trimmedUrl = url.trim();
            String action = trimmedUrl.toLowerCase().startsWith("tel:")
                ? Intent.ACTION_DIAL
                : Intent.ACTION_VIEW;
            Intent intent = new Intent(action, Uri.parse(trimmedUrl));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);

            JSObject ret = new JSObject();
            ret.put("opened", true);
            ret.put("usedFallback", false);
            call.resolve(ret);
        } catch (ActivityNotFoundException ex) {
            if (fallbackUrl != null && !fallbackUrl.trim().isEmpty()) {
                try {
                    Intent fallbackIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl.trim()));
                    fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(fallbackIntent);

                    JSObject ret = new JSObject();
                    ret.put("opened", true);
                    ret.put("usedFallback", true);
                    call.resolve(ret);
                    return;
                } catch (Exception fallbackEx) {
                    call.reject("امکان باز کردن اپلیکیشن یا لینک وجود ندارد: " + fallbackEx.getMessage());
                    return;
                }
            }
            call.reject("اپلیکیشن یا مرورگر مناسب برای این لینک روی دستگاه یافت نشد.");
        } catch (Exception ex) {
            call.reject("خطا در باز کردن لینک: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void openSms(PluginCall call) {
        String phone = call.getString("phone", "");
        String message = call.getString("message", "");
        String cleanPhone = phone != null ? phone.replaceAll("[^0-9+]", "").trim() : "";
        if (cleanPhone.isEmpty()) {
            call.reject("شماره موبایل معتبر برای پیامک ارسال نشده است.");
            return;
        }
        try {
            Intent smsIntent = new Intent(Intent.ACTION_SENDTO);
            smsIntent.setData(Uri.parse("smsto:" + cleanPhone));
            if (message != null && !message.isEmpty()) {
                smsIntent.putExtra("sms_body", message);
            }
            smsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getContext().startActivity(smsIntent);
            } catch (ActivityNotFoundException ex) {
                Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse("sms:" + cleanPhone));
                if (message != null && !message.isEmpty()) {
                    fallback.putExtra("sms_body", message);
                }
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
            }
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("امکان باز کردن برنامه پیامک گوشی وجود ندارد: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void contactExistsByPhone(PluginCall call) {
        JSArray phones = call.getArray("phones");
        JSObject ret = new JSObject();
        ret.put("exists", false);
        ret.put("matchedName", JSONObject.NULL);

        if (phones == null || phones.length() == 0) {
            call.resolve(ret);
            return;
        }

        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            ret.put("permissionMissing", true);
            call.resolve(ret);
            return;
        }

        String[] projection = new String[] { ContactsContract.PhoneLookup.DISPLAY_NAME };
        for (int i = 0; i < phones.length(); i++) {
            try {
                String raw = phones.getString(i);
                if (raw == null || raw.trim().isEmpty()) continue;
                String clean = raw.trim();
                Uri lookupUri = Uri.withAppendedPath(
                    ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                    Uri.encode(clean)
                );
                try (Cursor cursor = getContext().getContentResolver().query(lookupUri, projection, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        String displayName = cursor.getString(0);
                        ret.put("exists", true);
                        ret.put("matchedName", displayName != null ? displayName : JSONObject.NULL);
                        call.resolve(ret);
                        return;
                    }
                }
            } catch (Exception ignored) {
                // ignore malformed entry or provider quirk
            }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void sendToApp(PluginCall call) {
        JSArray packages = call.getArray("packages");
        String text = call.getString("text", "");
        String fileUriStr = call.getString("fileUri");
        String mimeType = call.getString("mimeType");

        try {
            String foundPackage = findFirstInstalledPackage(packages);

            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            if (text != null && !text.isEmpty()) {
                sendIntent.putExtra(Intent.EXTRA_TEXT, text);
            }

            Uri sharedContentUri = null;
            if (fileUriStr != null && !fileUriStr.trim().isEmpty()) {
                sharedContentUri = resolveContentUri(fileUriStr.trim());
                if (sharedContentUri == null) {
                    call.reject("فایل کاتالوگ در حافظه موقت قابل دسترس نیست.");
                    return;
                }
                String effectiveMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "*/*";
                sendIntent.setType(effectiveMime);
                sendIntent.putExtra(Intent.EXTRA_STREAM, sharedContentUri);
                sendIntent.setClipData(ClipData.newRawUri("", sharedContentUri));
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                sendIntent.setType("text/plain");
            }

            if (foundPackage != null) {
                sendIntent.setPackage(foundPackage);
                if (sharedContentUri != null) {
                    try {
                        getContext().grantUriPermission(
                            foundPackage,
                            sharedContentUri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                        );
                    } catch (Exception ignored) {
                        // FLAG_GRANT_READ_URI_PERMISSION on intent remains active
                    }
                }
                try {
                    getContext().startActivity(sendIntent);
                    JSObject ret = new JSObject();
                    ret.put("opened", true);
                    ret.put("package", foundPackage);
                    ret.put("usedChooser", false);
                    call.resolve(ret);
                    return;
                } catch (ActivityNotFoundException ignored) {
                    // Fall back to system chooser if the specific package rejects the MIME/action
                    sendIntent.setPackage(null);
                }
            }

            Intent chooser = Intent.createChooser(sendIntent, "ارسال با پیام‌رسان");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("opened", true);
            ret.put("package", JSONObject.NULL);
            ret.put("usedChooser", true);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("خطا در ارسال مستقیم به پیام‌رسان: " + ex.getMessage());
        }
    }

    private String findFirstInstalledPackage(JSArray packages) {
        if (packages == null || packages.length() == 0) {
            return null;
        }
        PackageManager pm = getContext().getPackageManager();
        for (int i = 0; i < packages.length(); i++) {
            try {
                String pkg = packages.getString(i);
                if (pkg == null || pkg.trim().isEmpty()) continue;
                String cleanPkg = pkg.trim();
                if (isPackageInstalled(pm, cleanPkg)) {
                    return cleanPkg;
                }
            } catch (JSONException ignored) {
                // ignore malformed entry
            }
        }
        return null;
    }

    @SuppressWarnings("deprecation")
    private boolean isPackageInstalled(PackageManager pm, String packageName) {
        try {
            pm.getPackageInfo(packageName, 0);
            return true;
        } catch (PackageManager.NameNotFoundException | SecurityException ex) {
            return pm.getLaunchIntentForPackage(packageName) != null;
        }
    }

    private Uri resolveContentUri(String rawUri) {
        Uri parsed = Uri.parse(rawUri);
        String scheme = parsed.getScheme();
        if ("content".equalsIgnoreCase(scheme)) {
            return parsed;
        }
        String filePath = "file".equalsIgnoreCase(scheme) ? parsed.getPath() : rawUri;
        if (filePath == null || filePath.trim().isEmpty()) {
            return null;
        }
        File target = new File(filePath);
        if (!target.exists()) {
            return null;
        }
        String authority = getContext().getPackageName() + ".fileprovider";
        return FileProvider.getUriForFile(getContext(), authority, target);
    }
}
