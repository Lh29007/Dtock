package fr.dtock.tuxhud;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Build;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class TuxWidgetProvider extends AppWidgetProvider {

    // Action interne : rafraîchissement chaque minute.
    static final String ACTION_TICK = "fr.dtock.tuxhud.TICK";
    private static final long ONE_MINUTE_MS = 60_000L;

    @Override
    public void onEnabled(Context context) {
        scheduleTicks(context);
    }

    @Override
    public void onDisabled(Context context) {
        cancelTicks(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (ACTION_TICK.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            refreshAll(context);
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            updateWidget(context, manager, id);
        }
    }

    private static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, TuxWidgetProvider.class));
        for (int id : ids) {
            updateWidget(context, manager, id);
        }
    }

    private static PendingIntent tickIntent(Context context) {
        Intent intent = new Intent(context, TuxWidgetProvider.class).setAction(ACTION_TICK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, 0, intent, flags);
    }

    // Démarre à la prochaine minute pleine, puis toutes les minutes.
    private static void scheduleTicks(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) {
            return;
        }
        long now = System.currentTimeMillis();
        long nextMinute = (now / ONE_MINUTE_MS + 1) * ONE_MINUTE_MS;
        alarms.setRepeating(AlarmManager.RTC, nextMinute, ONE_MINUTE_MS, tickIntent(context));
    }

    private static void cancelTicks(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) {
            alarms.cancel(tickIntent(context));
        }
    }

    static void updateWidget(Context context, AppWidgetManager manager, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_tux);

        views.setTextViewText(R.id.tv_kernel,
                "$ uname -r\n" + System.getProperty("os.version"));
        views.setTextViewText(R.id.tv_android,
                "$ android --version\nAndroid " + Build.VERSION.RELEASE
                        + " (API " + Build.VERSION.SDK_INT + ")");
        String time = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date());
        views.setTextViewText(R.id.tv_time, "$ date\n" + time);
        views.setTextViewText(R.id.tv_message, statusMessage(context));

        manager.updateAppWidget(widgetId, views);
    }

    // Messages basés uniquement sur l'état réel de la batterie.
    private static String statusMessage(Context context) {
        Intent battery = context.registerReceiver(null,
                new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (battery == null) {
            return "System operational!";
        }
        int status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1);

        boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                || status == BatteryManager.BATTERY_STATUS_FULL;
        if (charging) {
            return "Charging in progress...";
        }
        if (scale > 0 && level * 100 / scale <= 15) {
            return "Battery running low!";
        }
        return "All systems nominal.";
    }
}
