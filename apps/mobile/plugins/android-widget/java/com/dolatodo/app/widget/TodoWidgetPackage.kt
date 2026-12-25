package com.dolatodo.app.widget

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class TodoWidgetPackage : BaseReactPackage() {
    override fun getModule(
        name: String,
        reactContext: ReactApplicationContext,
    ): NativeModule? =
        if (name == MODULE_NAME) TodoWidgetModule(reactContext) else null

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider =
        ReactModuleInfoProvider {
            mapOf(
                MODULE_NAME to ReactModuleInfo(
                    MODULE_NAME,
                    TodoWidgetModule::class.java.name,
                    false,
                    false,
                    false,
                    false,
                )
            )
        }

    private companion object {
        const val MODULE_NAME = "TodoWidgetBridge"
    }
}
