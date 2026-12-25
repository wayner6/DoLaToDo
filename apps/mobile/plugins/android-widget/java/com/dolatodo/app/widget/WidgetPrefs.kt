package com.dolatodo.app.widget

import android.content.Context
import android.content.res.Configuration
import com.dolatodo.app.R

/** 每个小组件实例的独立配置（按 appWidgetId 存储）。 */
object WidgetPrefs {
    private const val PREFS = "todo_widget_prefs"

    fun theme(context: Context, widgetId: Int): String =
        prefs(context).getString("${widgetId}_theme", "system") ?: "system"

    fun listId(context: Context, widgetId: Int): String =
        prefs(context).getString("${widgetId}_listId", "") ?: ""

    fun showMeta(context: Context, widgetId: Int): Boolean =
        prefs(context).getBoolean("${widgetId}_showMeta", true)

    fun save(
        context: Context,
        widgetId: Int,
        theme: String,
        listId: String,
        showMeta: Boolean,
    ) {
        prefs(context).edit()
            .putString("${widgetId}_theme", theme)
            .putString("${widgetId}_listId", listId)
            .putBoolean("${widgetId}_showMeta", showMeta)
            .apply()
    }

    fun delete(context: Context, widgetId: Int) {
        prefs(context).edit()
            .remove("${widgetId}_theme")
            .remove("${widgetId}_listId")
            .remove("${widgetId}_showMeta")
            .apply()
    }

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}

data class WidgetPalette(
    val bgDrawable: Int,
    val rowBgDrawable: Int,
    val text: Int,
    val secondary: Int,
    val danger: Int,
    val accent: Int,
)

/** 解析组件最终主题并给出调色板；`system` 跟随系统深色模式。 */
fun resolveWidgetPalette(context: Context, widgetId: Int): WidgetPalette {
    val theme = WidgetPrefs.theme(context, widgetId)
    val dark = when (theme) {
        "light" -> false
        "dark" -> true
        else -> (context.resources.configuration.uiMode and
            Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }
    return if (dark) {
        WidgetPalette(
            bgDrawable = R.drawable.widget_bg_dark,
            rowBgDrawable = R.drawable.widget_row_bg_dark,
            text = context.getColor(R.color.widget_text_dark),
            secondary = context.getColor(R.color.widget_text_secondary_dark),
            danger = context.getColor(R.color.widget_danger_dark),
            accent = context.getColor(R.color.widget_accent_dark),
        )
    } else {
        WidgetPalette(
            bgDrawable = R.drawable.widget_bg_light,
            rowBgDrawable = R.drawable.widget_row_bg_light,
            text = context.getColor(R.color.widget_text_light),
            secondary = context.getColor(R.color.widget_text_secondary_light),
            danger = context.getColor(R.color.widget_danger_light),
            accent = context.getColor(R.color.widget_accent_light),
        )
    }
}
