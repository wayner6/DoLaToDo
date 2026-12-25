# 清单待办与日程并行切换（List Todo / Event Switch）

## 背景与目标

底层数据模型中，日程（`kind: "event"`）本身支持归属任意清单（`listId`）、分组层级、标签与重要星标，但此前视图层仅在「日历」与「我的一天/明天」展示日程，导致在自定义清单、默认「任务」清单、「重要」和「全部」中无法浏览或直接新建该清单下的日程。

本任务在双端（Desktop & Mobile）将日程与待办提升为并排一等公民：在支持分类的视图右上角提供 **`[待办 | 日程]`** 分段切换，两者不同时混排，互不干扰。

## 范围与设计约定

1. **适用视图（`viewSupportsKindSwitch(view)`）**：
   - 启用 `[待办 | 日程]` 切换：所有自定义清单（`list:<id>`，含默认「任务」清单）、`smart:important`、`smart:all`。
   - 保持现状不叠加切换：`smart:myday` / `smart:tomorrow`（已有今天/明天切换并已对称分组展示今日日程/任务）、`smart:planned`、`smart:completed`、`smart:calendar`。
2. **并排切换与联动**：
   - 默认进入「待办」Tab；切换视图时默认重置回「待办」。
   - 顶部右上角常驻 `[待办 | 日程]` 分段胶囊（带各自计数角标，如日程为 0 也保留入口方便新建），样式分别对齐桌面端与移动端「我的一天」的 `[今天 | 明天]` 分段控件（移动端带丝滑滑动胶囊动画）。
   - 切到「日程」Tab 时：
     - 展示当前视图筛选出的日程（按日期连续分组 `buildCalendarAgendaSections`，含进行中跨天日程锚定今天、农历/节假日角标、可折叠「已过去」分组，空态显示日程专属引导）。
     - 底部快速添加栏自动切换为 `kind="event"`（`+ 添加日程`），新建的日程自动归属当前清单（在「重要」视图下自动标记重要星标）。
   - 侧边栏/首页列表数字角标保持现有未完成待办计数，不混入未来日程。

## 验收标准

- [ ] `@dolatodo/core` 新增 `viewSupportsKindSwitch(view)` 与 `eventsForView(db, view)` 共享纯函数，附完整单测。
- [ ] Desktop `MainPane` 与 Mobile `app/list/[id].tsx` 均接入 `[待办 | 日程]` 切换与时间线日程列表渲染，复用 `buildCalendarAgendaSections` 与日程卡片组件。
- [ ] 在自定义清单/任务/重要/全部的「日程」Tab 下通过底部快速添加栏新建日程，自动归属对应清单（重要视图带高优先级）并立即显示。
- [ ] `npm run verify -- --coverage` 全绿，双端 Release 实机 E2E 验证通过且截图无视觉瑕疵。
