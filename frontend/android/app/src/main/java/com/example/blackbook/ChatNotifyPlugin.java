package com.example.blackbook;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "ChatNotify",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class ChatNotifyPlugin extends Plugin {

    public static final String CHANNEL_ID = "blackbook_team_chat_v2";
    public static final String EXTRA_CHAT_ROOM = "blackbook_open_chat_room";

    private volatile String pendingRoomKey = null;

    @Override
    public void load() {
        super.load();
        ensureChannel();
        try {
            if (getActivity() != null && getActivity().getIntent() != null) {
                extractRoomFromIntent(getActivity().getIntent(), false);
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        extractRoomFromIntent(intent, true);
    }

    private void extractRoomFromIntent(Intent intent, boolean emitNow) {
        if (intent == null) return;
        String roomKey = intent.getStringExtra(EXTRA_CHAT_ROOM);
        if (roomKey != null && !roomKey.trim().isEmpty()) {
            String clean = roomKey.trim();
            intent.removeExtra(EXTRA_CHAT_ROOM);
            pendingRoomKey = clean;
            if (emitNow) {
                JSObject data = new JSObject();
                data.put("roomKey", clean);
                notifyListeners("chatNotificationTapped", data, true);
            }
        }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            Context ctx = getContext();
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing != null) return;

            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "چت تیمی بلک‌بوک",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("اعلان پیام‌های جدید چت داخلی تیم");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[] { 0L, 220L, 120L, 220L });
            channel.enableLights(true);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);

            Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (soundUri != null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .build();
                channel.setSound(soundUri, attrs);
            }
            nm.createNotificationChannel(channel);
        } catch (Exception ignored) {
            // ignore channel creation failure
        }
    }

    private boolean isPostPermissionGranted() {
        if (Build.VERSION.SDK_INT < 33) {
            return true;
        }
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean areNotificationsEnabled() {
        try {
            return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        } catch (Exception ignored) {
            return true;
        }
    }

    private int getChannelImportance() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return NotificationManager.IMPORTANCE_HIGH;
        try {
            NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return -1;
            NotificationChannel ch = nm.getNotificationChannel(CHANNEL_ID);
            return ch != null ? ch.getImportance() : -1;
        } catch (Exception ignored) {
            return -1;
        }
    }

    @PluginMethod
    public void getPendingRoom(PluginCall call) {
        String room = pendingRoomKey;
        pendingRoomKey = null;
        JSObject ret = new JSObject();
        ret.put("roomKey", room != null ? room : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void checkStatus(PluginCall call) {
        ensureChannel();
        boolean postGranted = isPostPermissionGranted();
        boolean enabled = areNotificationsEnabled();
        int chImp = getChannelImportance();
        boolean granted = postGranted && enabled && chImp != NotificationManager.IMPORTANCE_NONE;

        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("postPermissionGranted", postGranted);
        ret.put("areNotificationsEnabled", enabled);
        ret.put("channelImportance", chImp);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        ensureChannel();
        if (Build.VERSION.SDK_INT < 33) {
            JSObject ret = new JSObject();
            ret.put("granted", areNotificationsEnabled());
            ret.put("areNotificationsEnabled", areNotificationsEnabled());
            call.resolve(ret);
            return;
        }
        if (isPostPermissionGranted()) {
            JSObject ret = new JSObject();
            ret.put("granted", areNotificationsEnabled());
            ret.put("postPermissionGranted", true);
            ret.put("areNotificationsEnabled", areNotificationsEnabled());
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notifPermsCallback");
    }

    @PermissionCallback
    private void notifPermsCallback(PluginCall call) {
        boolean postGranted = isPostPermissionGranted()
            || getPermissionState("notifications") == PermissionState.GRANTED;
        boolean enabled = areNotificationsEnabled();
        JSObject ret = new JSObject();
        ret.put("granted", postGranted && enabled);
        ret.put("postPermissionGranted", postGranted);
        ret.put("areNotificationsEnabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", ctx.getPackageName(), null));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception ex) {
            try {
                Context ctx = getContext();
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.fromParts("package", ctx.getPackageName(), null));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                JSObject ret = new JSObject();
                ret.put("opened", true);
                call.resolve(ret);
            } catch (Exception fallbackEx) {
                call.reject("امکان باز کردن تنظیمات اعلان وجود ندارد: " + fallbackEx.getMessage());
            }
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void showNotification(PluginCall call) {
        ensureChannel();
        boolean postGranted = isPostPermissionGranted();
        boolean enabled = areNotificationsEnabled();
        int chImp = getChannelImportance();

        if (!postGranted || !enabled) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", !enabled ? "notifications_disabled" : "permission_denied");
            ret.put("postPermissionGranted", postGranted);
            ret.put("areNotificationsEnabled", enabled);
            call.resolve(ret);
            return;
        }
        if (chImp == NotificationManager.IMPORTANCE_NONE) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", "channel_blocked");
            ret.put("channelImportance", chImp);
            call.resolve(ret);
            return;
        }

        try {
            Context ctx = getContext();
            String title = call.getString("title", "پیام جدید در چت تیمی");
            String body = call.getString("body", "پیام جدید");
            String roomKey = call.getString("roomKey", "general");
            Integer idObj = call.getInt("id", (int) (System.currentTimeMillis() % 2000000000L));
            int notifId = (idObj != null && idObj > 0) ? idObj : (int) (System.currentTimeMillis() % 2000000000L);
            if (notifId <= 0) notifId = 1001;

            Intent tapIntent = new Intent(ctx, MainActivity.class);
            tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            tapIntent.putExtra(EXTRA_CHAT_ROOM, roomKey != null ? roomKey : "general");

            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getActivity(ctx, notifId, tapIntent, piFlags);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_blackbook)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);

            NotificationManagerCompat.from(ctx).notify(notifId, builder.build());

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("id", notifId);
            ret.put("channelImportance", chImp);
            ret.put("areNotificationsEnabled", enabled);
            call.resolve(ret);
        } catch (Exception ex) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", "exception");
            ret.put("error", ex.getClass().getSimpleName() + ": " + ex.getMessage());
            call.resolve(ret);
        }
    }
}
