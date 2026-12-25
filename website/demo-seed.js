(() => {
  const LS_KEY = "dolatodo-db";
  const SEEDED_LANG_KEY = "mht-web-demo-lang";

  const params = new URLSearchParams(window.location.search);
  const reqLang = params.get("lang");
  const forceReset = params.get("reset") === "1";

  const lang =
    reqLang === "zh" || reqLang === "zh-CN"
      ? "zh-CN"
      : reqLang === "en"
        ? "en"
        : (navigator.language || "").toLowerCase().startsWith("zh")
          ? "zh-CN"
          : "en";

  const existing = localStorage.getItem(LS_KEY);
  const prevSeedLang = localStorage.getItem(SEEDED_LANG_KEY);
  // Seed when empty, explicitly reset, or switching demo language before user edits
  if (existing && !forceReset && (!reqLang || prevSeedLang === lang)) {
    return;
  }

  function isoOffset(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const isZh = lang === "zh-CN";
  const now = Date.now();
  const yesterdayTs = now - 86400_000;
  const today = isoOffset(0);
  const yesterday = isoOffset(-1);
  const tomorrow = isoOffset(1);
  const in3Days = isoOffset(3);
  const reminderToday = new Date();
  reminderToday.setHours(16, 30, 0, 0);
  const deviceId = "web-demo";

  const db = {
    schemaVersion: 1,
    deviceId,
    groups: [
      {
        id: "grp_work",
        name: isZh ? "工作项目" : "Work & Projects",
        order: 0,
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
      },
      {
        id: "grp_life",
        name: isZh ? "生活与个人" : "Personal & Life",
        order: 1,
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
      },
    ],
    lists: [
      {
        id: "list_default",
        name: isZh ? "任务" : "Tasks",
        order: 0,
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
      },
      {
        id: "list_product",
        name: isZh ? "🚀 产品迭代" : "🚀 Roadmap",
        groupId: "grp_work",
        order: 0,
        theme: { preset: "aurora" },
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
      },
      {
        id: "list_reviews",
        name: isZh ? "📋 周会与评审" : "📋 Reviews",
        groupId: "grp_work",
        order: 1,
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
      },
      {
        id: "list_reading",
        name: isZh ? "📚 阅读与学习" : "📚 Reading",
        groupId: "grp_life",
        order: 0,
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
      },
      {
        id: "list_shopping",
        name: isZh ? "🛒 采购清单" : "🛒 Groceries",
        groupId: "grp_life",
        order: 1,
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
      },
    ],
    tasks: [
      {
        id: "task_try",
        kind: "todo",
        listId: "list_product",
        title: isZh
          ? "👋 欢迎试玩 DoLaToDo v0.3（点我展开右侧详情）"
          : "👋 Try DoLaToDo v0.3 live (click to open details)",
        notes: isZh
          ? "### v0.3.0 亮点速览\n- **待办与日程分家**：待办按天管理，日程支持起止时间段与跨天\n- **月/周日历视图**：内置中国农历、法定节假日与调休角标\n- **Markdown 备注**：支持标题、列表、代码块与安全链接\n\n点击右上角 `⋯` 切换 14 套原创矢量壁纸，或在左侧切换 **日历** 与 **明天** 视图。"
          : "### What's new in v0.3.0\n- **Todos vs Events**: date-only todos alongside timed & multi-day calendar events\n- **Month / Week Calendar**: drag to reschedule with lunar & holiday badges\n- **Markdown Notes**: headings, lists, inline code, and safe links\n\nClick `…` to try all 14 vector wallpapers, or explore **Calendar** and **Tomorrow** on the left.",
        completed: false,
        createdAt: yesterdayTs,
        updatedAt: now - 600_000,
        updatedBy: deviceId,
        dueDate: today,
        reminderAt: reminderToday.getTime(),
        importance: "high",
        myDay: today,
        tags: isZh ? ["试玩", "开源"] : ["demo", "open-source"],
        steps: [
          {
            id: "s1",
            title: isZh ? "点击右侧「⋯」体验 14 套原创矢量壁纸" : "Click '…' to try 14 original SVG wallpapers",
            completed: true,
            order: 0,
            updatedAt: yesterdayTs,
          },
          {
            id: "s2",
            title: isZh ? "切换到左侧「日历」查看月视图与周时间轴" : "Open Calendar to explore Month & Week timelines",
            completed: false,
            order: 1,
            updatedAt: yesterdayTs,
          },
          {
            id: "s3",
            title: isZh ? "打开左上角头像 → 设置，体验暗色模式与 AI 引导" : "Open Settings to try Dark Mode & AI MCP guide",
            completed: false,
            order: 2,
            updatedAt: yesterdayTs,
          },
        ],
        order: 0,
      },
      {
        id: "event_sync",
        kind: "event",
        listId: "list_reviews",
        title: isZh ? "产品架构与体验评审会" : "Product & UX Architecture Review",
        notes: isZh
          ? "议题：\n1. 桌面悬浮小组件与 Android 桌面小组件联动\n2. 移动端 Fluent 2 抽屉与完成音效反馈"
          : "Agenda:\n1. Desktop floating widget & Android home widgets\n2. Mobile Fluent 2 sheets & completion chimes",
        completed: false,
        createdAt: yesterdayTs,
        updatedAt: now - 900_000,
        updatedBy: deviceId,
        startDate: today,
        startTime: "14:00",
        dueDate: today,
        dueTime: "15:30",
        isAllDay: false,
        importance: "normal",
        tags: isZh ? ["会议"] : ["meeting"],
        steps: [],
        order: 1,
      },
      {
        id: "event_sprint",
        kind: "event",
        listId: "list_product",
        title: isZh ? "v0.3.0 发版冲刺周" : "v0.3.0 Release Sprint",
        completed: false,
        createdAt: yesterdayTs,
        updatedAt: now - 1200_000,
        updatedBy: deviceId,
        startDate: today,
        dueDate: in3Days,
        isAllDay: true,
        importance: "normal",
        tags: isZh ? ["里程碑"] : ["milestone"],
        steps: [],
        order: 2,
      },
      {
        id: "task_review",
        kind: "todo",
        listId: "list_reviews",
        title: isZh ? "每日站会同步进展（法定工作日重复）" : "Daily standup check-in (workdays)",
        completed: false,
        createdAt: yesterdayTs,
        updatedAt: now - 3600_000,
        updatedBy: deviceId,
        dueDate: today,
        importance: "normal",
        myDay: today,
        recurrence: isZh
          ? { freq: "cn_workday", interval: 1 }
          : { freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
        steps: [
          {
            id: "sr1",
            title: isZh ? "汇总 WebDAV 实体级 LWW 合并方案" : "Document WebDAV entity-level LWW merge",
            completed: true,
            order: 0,
            updatedAt: yesterdayTs,
          },
          {
            id: "sr2",
            title: isZh ? "复核双端小组件快照同步" : "Verify desktop & mobile widget snapshots",
            completed: false,
            order: 1,
            updatedAt: yesterdayTs,
          },
        ],
        order: 3,
      },
      {
        id: "task_mcp",
        kind: "todo",
        listId: "list_product",
        title: isZh ? "配置 Claude Code MCP 连接我的待办" : "Connect Claude Code via MCP Bridge",
        notes: isZh
          ? "运行 `npx -y dolatodo-mcp` 即可通过 WebDAV 协同维护任务。"
          : "Run `npx -y dolatodo-mcp` to manage tasks over WebDAV.",
        completed: false,
        createdAt: yesterdayTs,
        updatedAt: now - 1800_000,
        updatedBy: deviceId,
        dueDate: tomorrow,
        importance: "high",
        myDay: today,
        steps: [],
        order: 4,
      },
      {
        id: "task_book",
        kind: "todo",
        listId: "list_reading",
        title: isZh
          ? "阅读《Designing Data-Intensive Applications》第 5 章"
          : "Read Designing Data-Intensive Applications Ch. 5",
        completed: false,
        createdAt: yesterdayTs,
        updatedAt: now - 5400_000,
        updatedBy: deviceId,
        dueDate: in3Days,
        importance: "normal",
        myDay: today,
        steps: [],
        order: 5,
      },
      {
        id: "task_done",
        kind: "todo",
        listId: "list_product",
        title: isZh ? "从 Microsoft To Do 一键迁移历史清单" : "One-click migrate lists from Microsoft To Do",
        completed: true,
        completedAt: now - 7200_000,
        createdAt: yesterdayTs,
        updatedAt: now - 7200_000,
        updatedBy: deviceId,
        importance: "normal",
        myDay: today,
        steps: [],
        order: 6,
      },
      {
        id: "task_overdue",
        kind: "todo",
        listId: "list_shopping",
        title: isZh ? "补充手冲咖啡豆与燕麦奶" : "Restock pour-over coffee beans & oat milk",
        completed: false,
        createdAt: yesterdayTs - 86400_000,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
        dueDate: yesterday,
        importance: "normal",
        steps: [],
        order: 7,
      },
      {
        id: "task_tomorrow",
        kind: "todo",
        listId: "list_product",
        title: isZh ? "整理明天「我的一天」优先事项" : "Plan priorities for Tomorrow's My Day",
        completed: false,
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        updatedBy: deviceId,
        dueDate: tomorrow,
        myDay: tomorrow,
        importance: "high",
        steps: [],
        order: 8,
      },
    ],
    shared: {
      profile: {
        value: { name: "DoLaToDo", subtitle: isZh ? "在线交互演示" : "Interactive Web Demo" },
        updatedAt: now,
        updatedBy: deviceId,
      },
      mydayTheme: {
        value: { preset: "alpine" },
        updatedAt: now,
        updatedBy: deviceId,
      },
    },
    settings: {
      theme: "light",
      language: lang,
      confirmBeforeDelete: true,
      playCompletionSound: true,
      hapticsEnabled: true,
      addTasksOnTop: true,
      moveStarredToTop: true,
      weekStartsOn: 1,
      smartListVisibility: {
        tomorrow: true,
        important: true,
        planned: true,
        calendar: true,
        all: true,
        completed: true,
      },
      autoHideEmptySmartLists: false,
      showDueTodayInMyDay: false,
      myDayRollover: "prompt",
      showOverdueInMyDay: false,
      reminderEnabled: true,
      appBadgeMode: "myday",
      autoPurgeCompletedDays: 0,
      webdavUrl: isZh
        ? "https://dav.jianguoyun.com/dav/DoLaToDo"
        : "https://dav.example.com/dav/DoLaToDo",
      webdavUser: "alex@example.com",
      webdavEncrypt: false,
      sidebarWidth: 244,
    },
  };

  try {
    localStorage.setItem(LS_KEY, JSON.stringify(db));
    localStorage.setItem("mht-device-id", deviceId);
    localStorage.setItem(SEEDED_LANG_KEY, lang);
  } catch {}
})();
