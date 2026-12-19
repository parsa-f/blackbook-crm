package com.example.blackbook;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.Settings;
import android.provider.Telephony;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.ref.WeakReference;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "MessageCapture",
    permissions = {
        @Permission(
            alias = "sms",
            strings = { Manifest.permission.READ_SMS }
        )
    }
)
public class MessageCapturePlugin extends Plugin {

    private static volatile WeakReference<MessageCapturePlugin> activeInstance = new WeakReference<>(null);

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    @Override
    protected void handleOnDestroy() {
        activeInstance = new WeakReference<>(null);
        super.handleOnDestroy();
    }

    public static void notifyCapturedFromService(JSONObject item) {
        MessageCapturePlugin plugin = activeInstance.get();
        if (plugin == null || item == null) return;
        try {
            JSObject js = JSObject.fromJSONObject(item);
            plugin.notifyListeners("messageCaptured", js);
        } catch (Exception ignored) {
            // ignore if bridge detached
        }
    }

    private boolean isNotificationAccessGranted() {
        try {
            Context ctx = getContext();
            String flat = Settings.Secure.getString(
                ctx.getContentResolver(),
                "enabled_notification_listeners"
            );
            if (flat == null || flat.isEmpty()) return false;
            String myPkg = ctx.getPackageName();
            String[] names = flat.split(":");
            for (String n : names) {
                ComponentName cn = ComponentName.unflattenFromString(n);
                if (cn != null && myPkg.equals(cn.getPackageName())) {
                    return true;
                }
            }
            return flat.contains(myPkg);
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean hasSmsPermission() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_SMS)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasContactsPermission() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CONTACTS)
            == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            MessageCaptureService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        SharedPreferences.Editor ed = prefs.edit();
        if (call.hasOption("apiBase")) {
            String apiBase = call.getString("apiBase", "");
            ed.putString(MessageCaptureService.KEY_API_BASE, apiBase != null ? apiBase.trim() : "");
        }
        if (call.hasOption("authToken")) {
            String token = call.getString("authToken", "");
            ed.putString(MessageCaptureService.KEY_AUTH_TOKEN, token != null ? token.trim() : "");
        }
        if (call.hasOption("enabled")) {
            Boolean en = call.getBoolean("enabled", true);
            ed.putBoolean(MessageCaptureService.KEY_ENABLED, en == null || en);
        }
        ed.apply();

        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            MessageCaptureService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        JSONArray queue = MessageCaptureService.readQueue(getContext());
        JSObject ret = new JSObject();
        ret.put("notificationAccessGranted", isNotificationAccessGranted());
        ret.put("smsPermissionGranted", hasSmsPermission());
        ret.put("contactsPermissionGranted", hasContactsPermission());
        ret.put("enabled", prefs.getBoolean(MessageCaptureService.KEY_ENABLED, true));
        ret.put("pendingCount", queue.length());
        ret.put("lastSyncAt", prefs.getLong(MessageCaptureService.KEY_LAST_SYNC_AT, 0L));
        ret.put("lastSyncCount", prefs.getInt(MessageCaptureService.KEY_LAST_SYNC_COUNT, 0));
        ret.put("lastError", prefs.getString(MessageCaptureService.KEY_LAST_ERROR, ""));
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("امکان باز کردن تنظیمات دسترسی نوتیفیکیشن وجود ندارد: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void requestSmsPermission(PluginCall call) {
        if (hasSmsPermission() || getPermissionState("sms") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("sms", call, "smsPermsCallback");
    }

    @PermissionCallback
    private void smsPermsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasSmsPermission() || getPermissionState("sms") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void drainPendingEvents(PluginCall call) {
        JSONArray queue = MessageCaptureService.readQueue(getContext());
        JSArray items = new JSArray();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject obj = queue.optJSONObject(i);
            if (obj != null) {
                items.put(obj);
            }
        }
        JSObject ret = new JSObject();
        ret.put("items", items);
        ret.put("count", items.length());
        call.resolve(ret);
    }

    @PluginMethod
    public void ackPendingEvents(PluginCall call) {
        Integer count = call.getInt("count", 0);
        int n = count != null ? Math.max(0, count) : 0;
        if (n > 0) {
            MessageCaptureService.clearQueueItems(getContext(), n);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("remaining", MessageCaptureService.readQueue(getContext()).length());
        call.resolve(ret);
    }

    @PluginMethod
    public void readRecentSms(PluginCall call) {
        if (!hasSmsPermission()) {
            call.reject("دسترسی خواندن پیامک (READ_SMS) فعال نیست.");
            return;
        }
        Integer daysObj = call.getInt("days", 14);
        Integer limitObj = call.getInt("limit", 150);
        Long sinceMsObj = call.getLong("sinceMs", 0L);

        int days = daysObj != null ? Math.max(1, Math.min(90, daysObj)) : 14;
        int limit = limitObj != null ? Math.max(1, Math.min(200, limitObj)) : 150;
        long cutoffMs = sinceMsObj != null && sinceMsObj > 0
            ? sinceMsObj
            : (System.currentTimeMillis() - (days * 86400000L));

        JSArray items = new JSArray();
        Cursor cursor = null;
        try {
            String[] projection = new String[] {
                Telephony.Sms._ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
                Telephony.Sms.TYPE
            };
            String selection = Telephony.Sms.DATE + " >= ? AND " + Telephony.Sms.TYPE + " IN (1, 2)";
            String[] selectionArgs = new String[] { String.valueOf(cutoffMs) };
            String sortOrder = Telephony.Sms.DATE + " DESC";

            cursor = getContext().getContentResolver().query(
                Telephony.Sms.CONTENT_URI,
                projection,
                selection,
                selectionArgs,
                sortOrder
            );

            if (cursor != null) {
                int idxId = cursor.getColumnIndex(Telephony.Sms._ID);
                int idxAddr = cursor.getColumnIndex(Telephony.Sms.ADDRESS);
                int idxBody = cursor.getColumnIndex(Telephony.Sms.BODY);
                int idxDate = cursor.getColumnIndex(Telephony.Sms.DATE);
                int idxType = cursor.getColumnIndex(Telephony.Sms.TYPE);

                int count = 0;
                while (cursor.moveToNext() && count < limit) {
                    String smsId = idxId >= 0 ? cursor.getString(idxId) : "";
                    String addr = idxAddr >= 0 ? cursor.getString(idxAddr) : "";
                    String body = idxBody >= 0 ? cursor.getString(idxBody) : "";
                    long dateMs = idxDate >= 0 ? cursor.getLong(idxDate) : System.currentTimeMillis();
                    int smsType = idxType >= 0 ? cursor.getInt(idxType) : 1;

                    if (addr == null || addr.trim().isEmpty()) continue;
                    if (body == null || body.trim().isEmpty()) continue;

                    // Skip short commercial/service codes (keep actual phone numbers)
                    String digits = addr.replaceAll("[^0-9]", "");
                    if (digits.length() < 9) continue;

                    JSONObject obj = new JSONObject();
                    obj.put("channel", "sms");
                    obj.put("direction", smsType == Telephony.Sms.MESSAGE_TYPE_SENT ? "outgoing" : "incoming");
                    obj.put("phone", addr.trim());
                    obj.put("sender_name", addr.trim());
                    obj.put("body", body.trim().length() > 3800 ? body.trim().substring(0, 3800) : body.trim());
                    obj.put("timestamp_ms", dateMs);
                    obj.put("external_uid", "sms_" + smsId + "_" + smsType);
                    items.put(obj);
                    count++;
                }
            }

            JSObject ret = new JSObject();
            ret.put("items", items);
            ret.put("count", items.length());
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("خطا در خواندن تاریخچه پیامک: " + ex.getMessage());
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }
    }
}
