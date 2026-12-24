package app.mersal;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/** Checks about every 15 minutes for letters that landed, and announces each one once. */
public class ArrivalWorker extends Worker {
    private static final String JOB = "arrivals", CHANNEL = "arrivals";

    public ArrivalWorker(@NonNull Context c, @NonNull WorkerParameters p) {
        super(c, p);
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("session", Context.MODE_PRIVATE);
    }

    static void session(Context c, String token, String url, String key) {
        if (token.isEmpty()) {
            prefs(c).edit().clear().apply();
            WorkManager.getInstance(c).cancelUniqueWork(JOB);
            c.getSystemService(NotificationManager.class).cancelAll();
            return;
        }
        prefs(c).edit().putString("token", token).putString("url", url).putString("key", key).apply();
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(JOB, ExistingPeriodicWorkPolicy.KEEP,
                new PeriodicWorkRequest.Builder(ArrivalWorker.class, 15, TimeUnit.MINUTES)
                        .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build());
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences p = prefs(c);
        String token = p.getString("token", "");
        if (token.isEmpty()) return Result.success();
        // Without permission nothing is marked as announced, so it can still be shown later.
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            return Result.success();
        try {
            JSONArray list = new JSONArray(post(p.getString("url", "") + "/rest/v1/rpc/arrived", p.getString("key", ""),
                    new JSONObject().put("p_token", token).toString()));
            Set<String> old = p.getStringSet("seen", new HashSet<>()), seen = new HashSet<>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject l = list.getJSONObject(i);
                seen.add(l.getString("id"));
                if (!old.contains(l.getString("id"))) announce(c, l);
            }
            if (token.equals(p.getString("token", ""))) p.edit().putStringSet("seen", seen).apply();
        } catch (Exception e) {
            return Result.success(); // the next period tries again
        }
        return Result.success();
    }

    private static String post(String url, String key, String body) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        try {
            h.setConnectTimeout(15000);
            h.setReadTimeout(15000);
            h.setDoOutput(true);
            h.setRequestProperty("apikey", key);
            h.setRequestProperty("Content-Type", "application/json");
            h.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[8192];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
            return out.toString("UTF-8");
        } finally {
            h.disconnect();
        }
    }

    private static void announce(Context c, JSONObject l) throws Exception {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "وصول الرسائل", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(c, MainActivity.class).putExtra("inbox", true);
        nm.notify(l.getString("id"), 1, new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_note).setColor(0xFFC8322B)
                .setContentTitle("وصلت رسالة من " + l.getString("from"))
                .setContentText(l.getString("title") + " من " + l.getString("place"))
                .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .setAutoCancel(true).build());
    }
}
