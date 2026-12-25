package com.dolatodo.app.widget

import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/** JS 数据变更后触发桌面小组件即时刷新。 */
class TodoWidgetModule(
    private val context: ReactApplicationContext,
) : ReactContextBaseJavaModule(context) {

    override fun getName(): String = "TodoWidgetBridge"

    @ReactMethod
    fun refresh() {
        runCatching {
            TodoWidgetProvider.refresh(context)
            TodoAddWidgetProvider.refresh(context)
            TodoStatsWidgetProvider.refresh(context)
        }.onFailure {
            Log.e("TodoWidget", "Failed to refresh widget", it)
        }
    }
}
