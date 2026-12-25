package com.dolatodo.app.widget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import com.dolatodo.app.R

/**
 * 小组件长按「配置」入口。子类通过 [mode] 决定展示哪些选项。
 */
open class TodoWidgetConfigActivity : Activity() {

    enum class Mode { LIST, ADD, STATS }

    open val mode: Mode = Mode.LIST

    private var appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID
    private var listIds: List<String> = emptyList()
    private val themeValues = arrayOf("system", "light", "dark")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.WHITE
        window.navigationBarColor = Color.WHITE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            window.decorView.systemUiVisibility =
                window.decorView.systemUiVisibility or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        }
        setResult(RESULT_CANCELED)
        setContentView(R.layout.widget_config)

        appWidgetId = intent?.extras?.getInt(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID,
        ) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }

        val title = findViewById<TextView>(R.id.config_title)
        title.setText(
            when (mode) {
                Mode.ADD -> R.string.widget_add_title
                Mode.STATS -> R.string.widget_stats_title
                else -> R.string.widget_title
            }
        )

        val snapshot = WidgetSnapshotStore.read(this)
        val listNames = snapshot?.lists?.map { it.name }
            ?: listOf(getString(R.string.widget_default_list))
        listIds = snapshot?.lists?.map { it.id }
            ?: listOf("list_default")

        val listSection = findViewById<LinearLayout>(R.id.config_list_section)
        listSection.visibility = if (mode == Mode.ADD) View.VISIBLE else View.GONE

        val listSpinner = findViewById<Spinner>(R.id.config_list_spinner)
        listSpinner.adapter = spinnerAdapter(listNames)
        val savedListId = WidgetPrefs.listId(this, appWidgetId)
        val savedIndex = listIds.indexOf(savedListId)
        listSpinner.setSelection(if (savedIndex >= 0) savedIndex else 0)

        val themeSpinner = findViewById<Spinner>(R.id.config_theme_spinner)
        themeSpinner.adapter = spinnerAdapter(
            listOf(
                getString(R.string.widget_theme_system),
                getString(R.string.widget_theme_light),
                getString(R.string.widget_theme_dark),
            )
        )
        themeSpinner.setSelection(
            themeValues.indexOf(WidgetPrefs.theme(this, appWidgetId)).coerceAtLeast(0)
        )

        val showMeta = findViewById<CheckBox>(R.id.config_show_meta)
        showMeta.visibility = if (mode == Mode.LIST) View.VISIBLE else View.GONE
        showMeta.isChecked = WidgetPrefs.showMeta(this, appWidgetId)

        findViewById<Button>(R.id.config_cancel).setOnClickListener { finish() }
        findViewById<Button>(R.id.config_save).setOnClickListener {
            val listId = listIds.getOrElse(listSpinner.selectedItemPosition) {
                listIds.firstOrNull() ?: "list_default"
            }
            val theme = themeValues.getOrElse(themeSpinner.selectedItemPosition) {
                "system"
            }
            WidgetPrefs.save(this, appWidgetId, theme, listId, showMeta.isChecked)

            when (mode) {
                Mode.ADD -> TodoAddWidgetProvider.refresh(this)
                Mode.STATS -> TodoStatsWidgetProvider.refresh(this)
                else -> TodoWidgetProvider.refresh(this)
            }

            setResult(
                RESULT_OK,
                Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId),
            )
            finish()
        }
    }

    private fun spinnerAdapter(items: List<String>): ArrayAdapter<String> =
        ArrayAdapter(this, android.R.layout.simple_spinner_item, items).also {
            it.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        }
}

class TodoAddWidgetConfigActivity : TodoWidgetConfigActivity() {
    override val mode: Mode = Mode.ADD
}

class TodoStatsWidgetConfigActivity : TodoWidgetConfigActivity() {
    override val mode: Mode = Mode.STATS
}
