package fr.dtock.tuxhud;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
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

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            updateWidget(context, manager, id);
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
