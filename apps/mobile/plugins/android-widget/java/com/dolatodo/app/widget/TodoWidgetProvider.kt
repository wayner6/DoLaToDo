package com.dolatodo.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import com.dolatodo.app.MainActivity
import com.dolatodo.app.R

/** 桌面「我的一天」小组件：按组件高度展示 2–6 条今日任务，点击任务行直达任务详情。 */
class TodoWidgetProvider : AppWidgetProvider() {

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
        private const val MAX_ROWS = 6

        private fun rowsForHeight(heightDp: Int): Int = when {
            heightDp >= 230 -> 6
            heightDp >= 170 -> 4
            else -> 2
        }

        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, TodoWidgetProvider::class.java)
            )
            ids.forEach { widgetId -> render(context, manager, widgetId) }
        }

        private fun render(
            context: Context,
            manager: AppWidgetManager,
            widgetId: Int,
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_todo)
            val snapshot = WidgetSnapshotStore.read(context)
            val palette = resolveWidgetPalette(context, widgetId)
            val showMeta = WidgetPrefs.showMeta(context, widgetId)

            views.setInt(R.id.widget_root, "setBackgroundResource", palette.bgDrawable)
            views.setTextColor(R.id.widget_title, palette.text)
            views.setTextColor(R.id.widget_count, palette.secondary)
            views.setOnClickPendingIntent(
                R.id.widget_header,
                openAppPendingIntent(context, requestCode = 0),
            )

            if (snapshot == null) {
                views.setTextViewText(R.id.widget_title, context.getString(R.string.widget_title))
                views.setTextViewText(R.id.widget_count, "")
                views.removeAllViews(R.id.widget_rows)
                views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
                views.setTextViewText(
                    R.id.widget_empty,
                    context.getString(R.string.widget_empty_signed_out),
                )
                views.setTextColor(R.id.widget_empty, palette.secondary)
            } else {
                views.setTextViewText(R.id.widget_title, context.getString(R.string.widget_title))
                views.setTextViewText(
                    R.id.widget_count,
                    context.resources.getQuantityString(
                        R.plurals.widget_task_count,
                        snapshot.myDayCount,
                        snapshot.myDayCount,
                    ),
                )

                views.removeAllViews(R.id.widget_rows)
                val options = manager.getAppWidgetOptions(widgetId)
                val heightDp = options.getInt(
                    AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT,
                    110,
                )
                val items = snapshot.items.take(
                    rowsForHeight(heightDp).coerceAtMost(MAX_ROWS)
                )
                Log.d(
                    "TodoWidget",
                    "render widget=$widgetId heightDp=$heightDp snapshotItems=${snapshot.items.size} rows=${items.size}",
                )
                views.setViewVisibility(
                    R.id.widget_empty,
                    if (items.isEmpty()) View.VISIBLE else View.GONE,
                )
                views.setTextViewText(
                    R.id.widget_empty,
                    context.getString(R.string.widget_empty),
                )
                views.setTextColor(R.id.widget_empty, palette.secondary)

                items.forEachIndexed { index, item ->
                    val row = RemoteViews(context.packageName, R.layout.widget_todo_row)
                    row.setInt(R.id.row_root, "setBackgroundResource", palette.rowBgDrawable)
                    row.setTextViewText(R.id.row_title, item.title)
                    row.setTextColor(R.id.row_dot, palette.accent)
                    row.setTextColor(
                        R.id.row_title,
                        if (item.overdue) palette.danger else palette.text,
                    )

                    val meta = if (showMeta) {
                        listOfNotNull(
                            item.listName.takeIf { it.isNotBlank() },
                            item.dueLabel,
                        ).joinToString(" · ")
                    } else {
                        ""
                    }
                    row.setTextViewText(R.id.row_meta, meta)
                    row.setTextColor(R.id.row_meta, palette.secondary)
                    row.setViewVisibility(
                        R.id.row_meta,
                        if (meta.isBlank()) View.GONE else View.VISIBLE,
                    )
                    row.setOnClickPendingIntent(
                        R.id.row_root,
                        taskPendingIntent(context, item.id, index + 1),
                    )
                    views.addView(R.id.widget_rows, row)
                }
            }

            manager.updateAppWidget(widgetId, views)
        }

        private fun taskPendingIntent(
            context: Context,
            taskId: String,
            requestCode: Int,
        ): PendingIntent {
            val intent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("dolatodo://task/$taskId"),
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

        private fun openAppPendingIntent(context: Context, requestCode: Int): PendingIntent {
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
