package com.dolatodo.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import com.dolatodo.app.MainActivity
import com.dolatodo.app.R

/** 「近 30 天完成统计」组件：数字 + 原生绘制柱状图。 */
class TodoStatsWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        appWidgetIds.forEach { widgetId ->
            render(context, appWidgetManager, widgetId)
        }
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        appWidgetIds.forEach { WidgetPrefs.delete(context, it) }
    }

    companion object {
        private const val CHART_WIDTH = 600
        private const val CHART_HEIGHT = 160

        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, TodoStatsWidgetProvider::class.java)
            )
            ids.forEach { widgetId -> render(context, manager, widgetId) }
        }

        private fun render(
            context: Context,
            manager: AppWidgetManager,
            widgetId: Int,
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_stats)
            val snapshot = WidgetSnapshotStore.read(context)
            val palette = resolveWidgetPalette(context, widgetId)

            views.setInt(R.id.stats_root, "setBackgroundResource", palette.bgDrawable)
            views.setTextColor(R.id.stats_title, palette.text)
            views.setTextColor(R.id.stats_total_value, palette.text)
            views.setTextColor(R.id.stats_today_value, palette.text)
            views.setTextColor(R.id.stats_average_value, palette.text)
            views.setTextColor(R.id.stats_total_label, palette.secondary)
            views.setTextColor(R.id.stats_today_label, palette.secondary)
            views.setTextColor(R.id.stats_average_label, palette.secondary)
            views.setTextColor(R.id.stats_empty, palette.secondary)
            views.setOnClickPendingIntent(
                R.id.stats_root,
                openAppPendingIntent(context, widgetId),
            )

            val total = snapshot?.statsTotal ?: 0
            views.setTextViewText(R.id.stats_total_value, total.toString())
            views.setTextViewText(
                R.id.stats_today_value,
                (snapshot?.statsToday ?: 0).toString(),
            )
            views.setTextViewText(
                R.id.stats_average_value,
                formatAverage(snapshot?.statsAverage ?: 0.0),
            )

            val days = snapshot?.statsDays ?: emptyList()
            if (total <= 0 || days.isEmpty()) {
                views.setViewVisibility(R.id.stats_chart, View.GONE)
                views.setViewVisibility(R.id.stats_empty, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.stats_chart, View.VISIBLE)
                views.setViewVisibility(R.id.stats_empty, View.GONE)
                views.setImageViewBitmap(
                    R.id.stats_chart,
                    drawChart(days, palette.accent),
                )
            }

            manager.updateAppWidget(widgetId, views)
        }

        private fun formatAverage(value: Double): String =
            if (value == value.toLong().toDouble()) {
                value.toLong().toString()
            } else {
                String.format(java.util.Locale.US, "%.1f", value)
            }

        private fun drawChart(days: List<StatsDay>, accent: Int): Bitmap {
            val bitmap = Bitmap.createBitmap(
                CHART_WIDTH,
                CHART_HEIGHT,
                Bitmap.Config.ARGB_8888,
            )
            val canvas = Canvas(bitmap)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            paint.color = accent

            val max = days.maxOfOrNull { it.count }?.coerceAtLeast(1) ?: 1
            val gap = 4f
            val barWidth = (CHART_WIDTH - gap * (days.size - 1)) / days.size
            val baseline = CHART_HEIGHT - 2f
            val minBar = 3f

            days.forEachIndexed { index, day ->
                val ratio = day.count.toFloat() / max
                val height = (baseline * ratio).coerceAtLeast(minBar)
                val left = index * (barWidth + gap)
                val rect = RectF(
                    left,
                    baseline - height,
                    left + barWidth,
                    baseline,
                )
                paint.alpha = if (day.count == 0) 60 else 210
                canvas.drawRoundRect(rect, 2f, 2f, paint)
            }
            return bitmap
        }

        private fun openAppPendingIntent(
            context: Context,
            requestCode: Int,
        ): PendingIntent {
            val intent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("dolatodo://"),
                context,
                MainActivity::class.java,
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            return PendingIntent.getActivity(
                context,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
    }
}
