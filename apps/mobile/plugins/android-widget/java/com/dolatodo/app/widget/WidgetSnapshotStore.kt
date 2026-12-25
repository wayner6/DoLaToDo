package com.dolatodo.app.widget

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.File

private const val TAG = "TodoWidget"

data class SnapshotItem(
    val id: String,
    val title: String,
    val listName: String,
    val dueLabel: String?,
    val overdue: Boolean,
    val important: Boolean,
)

data class WidgetListOption(
    val id: String,
    val name: String,
)

data class StatsDay(
    val iso: String,
    val count: Int,
)

data class WidgetSnapshot(
    val dateISO: String,
    val locale: String,
    val myDayCount: Int,
    val overdueCount: Int,
    val accentColor: String,
    val items: List<SnapshotItem>,
    val lists: List<WidgetListOption>,
    val statsTotal: Int,
    val statsToday: Int,
    val statsAverage: Double,
    val statsDays: List<StatsDay>,
)

/**
 * 读取 JS 侧写入的 `files/dolatodo/widget-snapshot.json`。
 * 小组件与主应用同进程，可直接访问应用私有目录，无需额外 SharedPreferences 桥。
 */
object WidgetSnapshotStore {
    private const val RELATIVE_PATH = "dolatodo/widget-snapshot.json"

    fun read(context: Context): WidgetSnapshot? {
        val file = File(context.filesDir, RELATIVE_PATH)
        if (!file.exists()) return null
        return runCatching {
            val root = JSONObject(file.readText(Charsets.UTF_8))

            val itemsJson = root.optJSONArray("items")
            val items = ArrayList<SnapshotItem>()
            if (itemsJson != null) {
                for (index in 0 until itemsJson.length()) {
                    val item = itemsJson.optJSONObject(index) ?: continue
                    val id = item.optString("id")
                    if (id.isBlank()) continue
                    items.add(
                        SnapshotItem(
                            id = id,
                            title = item.optString("title"),
                            listName = item.optString("listName"),
                            dueLabel = item.optString("dueLabel").takeIf { it.isNotBlank() },
                            overdue = item.optBoolean("overdue"),
                            important = item.optBoolean("important"),
                        )
                    )
                }
            }

            val listsJson = root.optJSONArray("lists")
            val lists = ArrayList<WidgetListOption>()
            if (listsJson != null) {
                for (index in 0 until listsJson.length()) {
                    val list = listsJson.optJSONObject(index) ?: continue
                    val id = list.optString("id")
                    if (id.isBlank()) continue
                    lists.add(WidgetListOption(id, list.optString("name")))
                }
            }

            val stats = root.optJSONObject("stats")
            val daysJson = stats?.optJSONArray("days")
            val statsDays = ArrayList<StatsDay>()
            if (daysJson != null) {
                for (index in 0 until daysJson.length()) {
                    val day = daysJson.optJSONObject(index) ?: continue
                    val iso = day.optString("iso")
                    if (iso.isBlank()) continue
                    statsDays.add(StatsDay(iso, day.optInt("count")))
                }
            }

            WidgetSnapshot(
                dateISO = root.optString("dateISO"),
                locale = root.optString("locale", "zh-CN"),
                myDayCount = root.optInt("myDayCount"),
                overdueCount = root.optInt("overdueCount"),
                accentColor = root.optString("accentColor", "#2564cf"),
                items = items,
                lists = lists,
                statsTotal = stats?.optInt("total") ?: 0,
                statsToday = stats?.optInt("today") ?: 0,
                statsAverage = stats?.optDouble("average", 0.0) ?: 0.0,
                statsDays = statsDays,
            )
        }.onFailure {
            Log.w(TAG, "Failed to read widget snapshot", it)
        }.getOrNull()
    }
}
