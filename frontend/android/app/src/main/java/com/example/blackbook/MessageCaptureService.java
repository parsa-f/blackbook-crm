package com.example.blackbook;

import android.Manifest;
import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.ContactsContract;
import android.provider.Telephony;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import androidx.core.content.ContextCompat;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public class MessageCaptureService extends NotificationListenerService {

    public static final String PREFS_NAME = "blackbook_msg_capture";
    public static final String KEY_ENABLED = "enabled";
    public static final String KEY_API_BASE = "api_base";
    public static final String KEY_AUTH_TOKEN = "auth_token";
    public static final String KEY_QUEUE = "pending_queue_json";
    public static final String KEY_LAST_SYNC_AT = "last_sync_at";
    public static final String KEY_LAST_SYNC_COUNT = "last_sync_count";
    public static final String KEY_LAST_ERROR = "last_error";

    private static final int MAX_QUEUE_SIZE = 400;
    private static final Object QUEUE_LOCK = new Object();
    private static final ExecutorService NETWORK_EXECUTOR = Executors.newSingleThreadExecutor();

    private static final Set<String> WHATSAPP_PACKAGES = new HashSet<>(Arrays.asList(
        "com.whatsapp",
        "com.whatsapp.w4b"
    ));

    private static final Set<String> SMS_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        "com.android.mms",
        "com.miui.sms",
        "com.oneplus.mms",
        "com.huawei.message",
        "com.sonyericsson.conversations",
        "com.htc.sense.mms",
        "com.motorola.messaging"
    ));

    private static final LinkedHashMap<String, Long> RECENT_DEDUP =
        new LinkedHashMap<String, Long>(256, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
                return size() > 250;
            }
        };

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            if (!prefs.getBoolean(KEY_ENABLED, true)) {
                return;
            }

            String pkg = sbn.getPackageName();
            if (pkg == null || pkg.isEmpty()) return;

            String channel = resolveChannel(pkg);
            if (channel == null) return;

            Notification notification = sbn.getNotification();
            if (notification == null) return;

            int flags = notification.flags;
            if ((flags & Notification.FLAG_GROUP_SUMMARY) != 0 ||
                (flags & Notification.FLAG_ONGOING_EVENT) != 0) {
                return;
            }

            Bundle extras = notification.extras;
            if (extras == null) return;

            // Skip WhatsApp group chats to avoid noisy irrelevant group chatter
            boolean isGroup = extras.getBoolean("android.isGroupConversation", false);
            if ("whatsapp".equals(channel) && isGroup) {
                return;
            }

            String title = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE));
            String text = charSeqToString(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
            if (text.isEmpty()) {
                text = charSeqToString(extras.getCharSequence(Notification.EXTRA_TEXT));
            }

            // Try extracting latest message from MessagingStyle bundle if available
            try {
                Parcelable[] msgs = extras.getParcelableArray("android.messages");
                if (msgs != null && msgs.length > 0) {
                    Parcelable lastP = msgs[msgs.length - 1];
                    if (lastP instanceof Bundle) {
                        Bundle lastMsg = (Bundle) lastP;
                        String mText = charSeqToString(lastMsg.getCharSequence("text"));
                        String mSender = charSeqToString(lastMsg.getCharSequence("sender"));
                        if (!mText.isEmpty()) {
                            text = mText;
                        }
                        if (!mSender.isEmpty() && title.isEmpty()) {
                            title = mSender;
                        }
                    }
                }
            } catch (Exception ignored) {
                // fallback to EXTRA_TITLE / EXTRA_TEXT
            }

            title = cleanSenderTitle(title);
            text = text.trim();
            if (title.isEmpty() || text.isEmpty()) return;
            if (isSystemNoise(title, text)) return;

            long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
            long bucket = postTime / 120000L;
            String dedupKey = channel + "|" + title.toLowerCase() + "|" + text + "|" + bucket;
            synchronized (RECENT_DEDUP) {
                Long prevTs = RECENT_DEDUP.get(dedupKey);
                if (prevTs != null && (postTime - prevTs) < 120000L) {
                    return;
                }
                RECENT_DEDUP.put(dedupKey, postTime);
            }

            String phone = extractPhoneOrLookupContact(this, title);

            JSONObject item = new JSONObject();
            item.put("channel", channel);
            item.put("direction", "incoming");
            item.put("sender_name", title.length() > 190 ? title.substring(0, 190) : title);
            if (phone != null && !phone.isEmpty()) {
                item.put("phone", phone);
            }
            item.put("body", text.length() > 3800 ? text.substring(0, 3800) : text);
            item.put("timestamp_ms", postTime);
            item.put("external_uid", "notif_" + channel + "_" + Math.abs(dedupKey.hashCode()) + "_" + bucket);

            enqueueItem(this, item);
            MessageCapturePlugin.notifyCapturedFromService(item);
            flushQueueAsync(this);
        } catch (Exception ignored) {
            // Never crash NotificationListenerService
        }
    }

    private String resolveChannel(String pkg) {
        if (WHATSAPP_PACKAGES.contains(pkg)) {
            return "whatsapp";
        }
        if (SMS_PACKAGES.contains(pkg)) {
            return "sms";
        }
        try {
            String defSms = Telephony.Sms.getDefaultSmsPackage(this);
            if (defSms != null && defSms.equals(pkg)) {
                return "sms";
            }
        } catch (Exception ignored) {
            // ignore
        }
        return null;
    }

    private static String charSeqToString(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }

    private static String cleanSenderTitle(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        // Strip WhatsApp unread badge suffix like "Ali (2 messages)"
        s = s.replaceAll("\\s*\\(\\d+\\s*(?:messages?|پیام|unread)\\)$", "").trim();
        return s;
    }

    private static boolean isSystemNoise(String title, String text) {
        String tl = title.toLowerCase();
        String tx = text.toLowerCase();
        if (tl.equals("whatsapp") || tl.equals("whatsapp business") || tl.equals("messages")) {
            return true;
        }
        if (tx.contains("checking for new messages") ||
            tx.contains("whatsapp web") ||
            tx.contains("linked devices") ||
            tx.contains("backing up messages") ||
            tx.contains("incoming voice call") ||
            tx.contains("incoming video call") ||
            tx.contains("missed voice call") ||
            tx.contains("در حال بررسی پیام") ||
            tx.contains("پشتیبان‌گیری") ||
            tx.matches("^\\d+\\s+new\\s+messages?.*$") ||
            tx.matches("^\\d+\\s+messages?\\s+from\\s+\\d+\\s+chats?.*$")) {
            return true;
        }
        return false;
    }

    public static String extractPhoneOrLookupContact(Context ctx, String senderTitle) {
        if (senderTitle == null || senderTitle.trim().isEmpty()) return "";
        String digits = senderTitle.replaceAll("[^0-9+]", "");
        String onlyDigits = digits.replaceAll("[^0-9]", "");
        if (onlyDigits.length() >= 10 && onlyDigits.length() <= 15) {
            return digits;
        }

        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            return "";
        }

        Cursor cursor = null;
        try {
            String[] projection = new String[] { ContactsContract.CommonDataKinds.Phone.NUMBER };
            String selection = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " = ?";
            cursor = ctx.getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                projection,
                selection,
                new String[] { senderTitle.trim() },
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                String num = cursor.getString(0);
                if (num != null && !num.trim().isEmpty()) {
                    return num.trim();
                }
            }
        } catch (Exception ignored) {
            // ignore contact lookup errors
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }
        return "";
    }

    public static void enqueueItem(Context ctx, JSONObject item) {
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String raw = prefs.getString(KEY_QUEUE, "[]");
            try {
                JSONArray arr = new JSONArray(raw);
                String uid = item.optString("external_uid", "");
                if (!uid.isEmpty()) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject existing = arr.optJSONObject(i);
                        if (existing != null && uid.equals(existing.optString("external_uid", ""))) {
                            return;
                        }
                    }
                }
                arr.put(item);
                while (arr.length() > MAX_QUEUE_SIZE) {
                    arr.remove(0);
                }
                prefs.edit().putString(KEY_QUEUE, arr.toString()).apply();
            } catch (Exception ignored) {
                JSONArray fresh = new JSONArray();
                fresh.put(item);
                prefs.edit().putString(KEY_QUEUE, fresh.toString()).apply();
            }
        }
    }

    public static JSONArray readQueue(Context ctx) {
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String raw = prefs.getString(KEY_QUEUE, "[]");
            try {
                return new JSONArray(raw);
            } catch (Exception ignored) {
                return new JSONArray();
            }
        }
    }

    public static void clearQueueItems(Context ctx, int countToRemove) {
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String raw = prefs.getString(KEY_QUEUE, "[]");
            try {
                JSONArray arr = new JSONArray(raw);
                JSONArray remaining = new JSONArray();
                for (int i = countToRemove; i < arr.length(); i++) {
                    remaining.put(arr.get(i));
                }
                prefs.edit().putString(KEY_QUEUE, remaining.toString()).apply();
            } catch (Exception ignored) {
                prefs.edit().putString(KEY_QUEUE, "[]").apply();
            }
        }
    }

    public static void flushQueueAsync(final Context appCtx) {
        final Context ctx = appCtx.getApplicationContext();
        NETWORK_EXECUTOR.execute(new Runnable() {
            @Override
            public void run() {
                flushQueueBlocking(ctx);
            }
        });
    }

    public static JSONObject flushQueueBlocking(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String apiBase = prefs.getString(KEY_API_BASE, "").trim();
        String token = prefs.getString(KEY_AUTH_TOKEN, "").trim();
        if (apiBase.isEmpty() || token.isEmpty()) {
            return null;
        }
        JSONArray queue = readQueue(ctx);
        if (queue.length() == 0) {
            return null;
        }

        int batchSize = Math.min(queue.length(), 100);
        JSONArray batch = new JSONArray();
        for (int i = 0; i < batchSize; i++) {
            JSONObject obj = queue.optJSONObject(i);
            if (obj != null) batch.put(obj);
        }
        if (batch.length() == 0) return null;

        HttpURLConnection conn = null;
        try {
            String endpoint = apiBase.replaceAll("/+$", "") + "/mobile-capture/ingest";
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Authorization", "Bearer " + token);

            JSONObject bodyObj = new JSONObject();
            bodyObj.put("items", batch);
            byte[] payloadBytes = bodyObj.toString().getBytes(StandardCharsets.UTF_8);

            OutputStream os = conn.getOutputStream();
            os.write(payloadBytes);
            os.flush();
            os.close();

            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                clearQueueItems(ctx, batchSize);
                prefs.edit()
                    .putLong(KEY_LAST_SYNC_AT, System.currentTimeMillis())
                    .putInt(KEY_LAST_SYNC_COUNT, batch.length())
                    .putString(KEY_LAST_ERROR, "")
                    .apply();
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("flushed", batch.length());
                return res;
            } else {
                prefs.edit().putString(KEY_LAST_ERROR, "HTTP " + code).apply();
            }
        } catch (Exception ex) {
            prefs.edit().putString(KEY_LAST_ERROR, ex.getMessage() != null ? ex.getMessage() : "network_error").apply();
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }
        return null;
    }
}
