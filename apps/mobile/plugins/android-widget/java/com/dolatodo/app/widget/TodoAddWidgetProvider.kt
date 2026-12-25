package com.dolatodo.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import com.dolatodo.app.MainActivity
import com.dolatodo.app.R

/** 「添加任务」组件：点击打开指定清单的快速添加条。 */
class TodoAddWidgetProvider : AppWidgetProvider() {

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
        private const val DEFAULT_LIST_ID = "list_default"

        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, TodoAddWidgetProvider::class.java)
            )
            ids.forEach { widgetId -> render(context, manager, widgetId) }
        }

        private fun render(
            context: Context,
            manager: AppWidgetManager,
            widgetId: Int,
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_add)
            val snapshot = WidgetSnapshotStore.read(context)
            val palette = resolveWidgetPalette(context, widgetId)

            val configured = WidgetPrefs.listId(context, widgetId)
            val lists = snapshot?.lists ?: emptyList()
            val listId = configured.takeIf { id -> lists.any { it.id == id } }
                ?: lists.firstOrNull()?.id
                ?: DEFAULT_LIST_ID
            val listName = lists.firstOrNull { it.id == listId }?.name
                ?: context.getString(R.string.widget_default_list)

            views.setInt(R.id.add_root, "setBackgroundResource", palette.bgDrawable)
            views.setTextViewText(R.id.add_icon, "+")
            views.setTextColor(R.id.add_icon, palette.accent)
            views.setTextViewText(R.id.add_title, context.getString(R.string.widget_add_title))
            views.setTextColor(R.id.add_title, palette.text)
            views.setTextViewText(R.id.add_subtitle, listName)
            views.setTextColor(R.id.add_subtitle, palette.secondary)
            views.setOnClickPendingIntent(
                R.id.add_root,
                quickAddPendingIntent(context, listId, widgetId),
            )

            manager.updateAppWidget(widgetId, views)
        }

        private fun quickAddPendingIntent(
            context: Context,
            listId: String,
            requestCode: Int,
        ): PendingIntent {
            val intent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("dolatodo://add?listId=${Uri.encode(listId)}"),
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
