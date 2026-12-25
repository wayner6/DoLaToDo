# 移动端桌面小组件实现说明

## 数据链路

```
Zustand DB ──saveDb──▶ mobileAdapter.onDbSaved
                          │
                          ├─▶ buildMyDayWidgetSnapshot(db)   （packages/core，纯函数）
                          │      items[] + stats(近 30 天)
                          │
                          ├─▶ files/dolatodo/widget-snapshot.json
                          │
                          └─▶ NativeModules.TodoWidgetBridge.refresh()
                                 └─▶ TodoWidgetProvider.refresh(context)
                                        └─▶ 读取同一份 JSON → RemoteViews 渲染
```

- 小组件与主应用同进程，直接读取应用私有目录 `files/dolatodo/widget-snapshot.json`，不需要额外 SharedPreferences 写入。
- `updatePeriodMillis` 为 30 分钟的系统兜底刷新；应用内数据变更时由原生模块即时刷新。
- 点击任务行通过 `dolatodo://task/<id>` 深链打开任务详情；点击标题打开应用首页。

## Android 工程改动（通过 config plugin 注入）

`apps/mobile/android/` 是 gitignored 的 prebuild 产物，因此原生代码放在可提交的插件里：

- `apps/mobile/plugins/android-widget/java/...` — Kotlin 源码：
  - `TodoWidgetProvider`（我的一天列表）
  - `TodoAddWidgetProvider`（4×1 添加任务）
  - `TodoStatsWidgetProvider`（近 30 天完成统计）
  - `TodoWidgetConfigActivity` + 两个子类（长按配置：主题/清单/显示清单与日期）
  - `WidgetPrefs`（按 appWidgetId 存储配置与调色板）
  - `WidgetSnapshotStore`（读取快照 JSON）
  - `TodoWidgetModule` / `TodoWidgetPackage`（JS 刷新桥）
- `apps/mobile/plugins/android-widget/res/...` — layout / xml / drawable / widget 专属 strings & colors。
- `apps/mobile/plugins/withAndroidTodoWidget.js` — prebuild 时复制文件、注册 3 个 receiver + 3 个配置 Activity、注入 `TodoWidgetPackage()`。
- `apps/mobile/plugins/withAndroidCmakeVersion.js` — Windows 长路径缓解：
  - 在 `gradle.properties` 写入 `android.cmakeVersion=3.31.6` 与 `expo.android.cmakeObjectPathMax=220`；
  - 在 `android/build.gradle` 把所有模块的 CMake `buildStagingDirectory` 指向短目录 `C:/mht-cxx/<hash>`。
  - 组合效果：未哈希路径 >220 会触发 CMake 生成 ~140–216 字符的哈希路径，低于 Windows MAX_PATH。
- `app.config.ts` 已注册以上插件。

> `expo prebuild --clean` 后可自动恢复全部原生改动，不再依赖手工编辑 `android/`。

## 本机构建环境（已配置）

- SDK：`C:\software\Android\Sdk`（cmdline-tools / platform-tools 37.0.3 / platforms;android-36 / build-tools;36.0.0 / ndk;27.1.12297006 / cmake;3.22.1 / cmake;3.31.6）
- JDK：`C:\software\Java\jdk-21.0.9+10`
- 模拟器：MuMu Player，adb 路径 `C:\software\MuMuPlayer\nx_main\adb.exe`
- `apps/mobile/android/local.properties` 已写入 `sdk.dir`（gitignored，不提交）

构建 / 安装：

```bash
cd apps/mobile/android
ANDROID_HOME=C:/software/Android/Sdk JAVA_HOME=C:/software/Java/jdk-21.0.9+10 \
  ./gradlew.bat :app:assembleDebug -PreactNativeArchitectures=x86_64

"C:/software/MuMuPlayer/nx_main/adb.exe" install -r app/build/outputs/apk/debug/app-debug.apk
```

- MuMu 模拟器为 x86_64，构建时只编该 ABI 可显著缩短时间；发布包仍需全 ABI。
- Debug 包需要 Metro：`npm --prefix apps/mobile start`，并执行 `adb reverse tcp:8081 tcp:8081`。

## 验证清单

- [x] `expo prebuild --platform android` 从 config plugin 重建成功：manifest receiver、MainApplication 包注册、widget 资源、CMake 配置全部自动生成。
- [x] `./gradlew :app:assembleDebug` 通过（x86_64，CMake 3.31.6 + short staging）。
- [x] 安装到 MuMu 模拟器，`dumpsys package` 能看到 `.widget.TodoWidgetProvider`，`dumpsys appwidget` 能绑定。
- [x] 长按桌面 → 微件 → DoLaToDo → 添加「我的一天」（2×3）。
- [x] 快照存在时组件渲染标题、计数与任务行（日志：`render widget=7 heightDp=128 snapshotItems=4 rows=2`）。
- [x] 应用数据保存后 `TodoWidgetBridge.refresh()` 被调用并触发 `onUpdate` 渲染（日志：JS 启动后出现 `render widget=...`）。
- [x] 深色模式 / 中文文案资源已提供（`values-night`、`values-zh`）；英文资源在 `values`。
- [x] 「添加任务」组件：长按配置目标清单 → 点击打开 `/add?listId=...` 快速添加页（已在 MuMu 验证）。
- [x] 「近 30 天完成统计」组件：总数/今天/日均 + 30 天柱状图（MuMu 截图验证 55/5/1.8）。
- [x] 列表组件长按配置：主题（跟随/浅色/深色）、显示清单与日期开关（已选深色验证）。
- [x] 数据保存后原生 `TodoWidgetBridge.refresh()` 同时刷新列表/添加/统计三个 provider。
- [ ] 点击任务行深链打开任务详情（代码已接入 `dolatodo://task/<id>`，需手动点按确认）。
- [ ] 多尺寸 4×2 / 4×3 行数自适应（`rowsForHeight` 2/4/6，需手动拉伸确认）。

> 注意：新安装的 App 处于 Android stopped 状态，系统不会投递 `APPWIDGET_UPDATE`。安装后需先启动一次应用，再添加/刷新小组件；生产环境用户正常打开 App 后即恢复。

## iOS（待 macOS 环境）

- 需要 `expo prebuild` 生成 `ios/` 工程后，新增 WidgetKit Extension target。
- 通过 App Group `group.com.dolatodo.app` 共享快照 JSON（App Group 已在 `app.config.ts` 的 entitlements 中声明）。
- Windows 无法构建 WidgetKit，需在 macOS + Xcode 上完成并真机验收。
