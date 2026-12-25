(() => {
  const I18N = {
    en: {
      "nav.features": "Features",
      "nav.migration": "Migration",
      "nav.themes": "Wallpapers",
      "nav.ai": "AI & MCP",
      "nav.download": "Download",
      "nav.github": "GitHub",
      "hero.title": "DoLaToDo",
      "hero.subtitle":
        "Open-source, clean, and local-first — the natural next home for Microsoft To Do users.",
      "hero.downloadCta": "Download Free",
      "hero.githubCta": "Star on GitHub",
      "live.badge": "Live App · Try Clicking Around",
      "live.reset": "Reset",
      "live.fullscreen": "Full screen ↗",
      "mig.kicker": "One-Click Migration",
      "mig.title": "Seamless migration, without breaking your workflow",
      "mig.subtitle":
        "Authorize once with your Microsoft account, preview and select the lists to bring over, then import them locally — no retyping required.",
      "mig.point1": "Lists, steps, due dates, reminders, repeat rules, and notes are preserved in full",
      "mig.point2": "Preview and select lists before importing; re-imports deduplicate automatically",
      "mig.point3": "Connects directly from your machine to Microsoft — no third-party relay",
      "migSim.title": "Migrate from Microsoft To Do",
      "migSim.step1": "Configure",
      "migSim.step2": "Authorize",
      "migSim.step3": "Select",
      "migSim.step4": "Done",
      "migSim.clientId": "Microsoft Entra Application Client ID",
      "migSim.howToGet": "How to get a Client ID",
      "migSim.openPortal": "Open Azure Portal",
      "migSim.copyCode": "Copy code",
      "migSim.copied": "Copied",
      "migSim.enterCode": "Enter the code in your browser to finish sign-in...",
      "migSim.reopen": "Reopen",
      "migSim.deselectAll": "Deselect all",
      "migSim.l0": "Tasks",
      "migSim.l1": "🚀 Product Roadmap",
      "migSim.l2": "📋 Weekly Reviews",
      "migSim.l3": "📚 Reading & Notes",
      "migSim.l4": "🛒 Groceries",
      "migSim.doneTitle": "Import complete",
      "migSim.statLists": "New lists",
      "migSim.statTasks": "New tasks",
      "migSim.statSkipped": "Skipped",
      "migSim.prev": "← Back",
      "migSim.cancel": "Cancel",
      "migSim.signIn": "Sign in with Microsoft",
      "migSim.doneBtn": "Done",
      "themes.blue": "Curated wallpapers, or make it your own",
      "themes.dark": "Desktop and mobile, tailored to every list",
      "themes.cardTitle": "One cohesive look across PC & phone",
      "themes.subtitle":
        "Pick from 14 original vector wallpapers and 14 color themes, or upload any photo of your own. Changes and completed tasks stay in sync across desktop and mobile over WebDAV.",
      "themes.point1": "14 original wallpapers (desktop vector + portrait mobile) with smart contrast",
      "themes.point2": "14 color themes plus custom local photos — styled per list",
      "themes.point3": "Unified interface across desktop and mobile so switching devices feels natural",
      "wp.dawn": "Dawn",
      "wp.sea": "Sea",
      "wp.forest": "Forest",
      "wp.night": "Night",
      "wp.desert": "Dunes",
      "wp.aurora": "Aurora",
      "wp.city": "City",
      "wp.bloom": "Bloom",
      "wp.alpine": "Alpine",
      "wp.autumn": "Autumn",
      "wp.lake": "Lake",
      "wp.sakura": "Sakura",
      "wp.canyon": "Canyon",
      "wp.nebula": "Nebula",
      "ai.blue": "Work faster with AI",
      "ai.dark": "Let Claude Code & Cursor manage your tasks",
      "ai.kicker": "MCP & CLI",
      "ai.title": "One command to connect, auto-synced everywhere",
      "ai.subtitle":
        "Run <code>npx -y dolatodo-mcp</code> against your WebDAV folder. Ask your coding agent to add or break down tasks while desktop and phone stay in sync.",
      "ai.point1": "Supports stdio & HTTP MCP modes plus a standalone <code>todo</code> CLI",
      "ai.point2": "Deleting tasks or creating lists/groups asks for confirmation first",
      "ai.point3": "Copy a redacted config snippet right from app Settings",
      "ai.docsLink": "Read AI Bridge Docs →",
      "ai.copy": "Copy",
      "ai.copied": "Copied",
      "grid.blue": "Local-first, without compromises",
      "grid.dark": "Every detail built for real daily use",
      "f1.title": "Local-first storage",
      "f1.desc": "No account required, works offline. Tasks, attachments, and wallpapers stay on your device, with 21 days of automatic daily snapshots.",
      "f2.title": "Multi-device sync, always up to date",
      "f2.desc": "Use Jianguoyun, Nextcloud, Synology NAS, or any WebDAV server. Tasks sync automatically between desktop and mobile, with automatic conflict merging.",
      "f3.title": "Steps, reminders & repeat",
      "f3.desc": "Break tasks into subtasks, set due dates and native reminders, and repeat daily, weekly, on weekdays, monthly, or yearly.",
      "f4.title": "Native mobile experience",
      "f4.desc": "Native interactions on Android and iOS: swipe actions, wheel pickers for reminders and repeats, background sync, and dark mode.",
      "f5.title": "Shortcuts & CLI",
      "f5.desc": "Keyboard navigation and bulk actions on desktop, plus a standalone <code>todo</code> CLI for managing tasks from your terminal.",
      "f6.title": "Export anytime, own your data",
      "f6.desc": "Open data format with one-click JSON and CSV export — no lock-in, your tasks stay yours.",
      "dl.title": "Available on every major platform",
      "dl.dark": "Free, open source, ready out of the box",
      "dl.subtitle": "MIT licensed. Built from public source on GitHub Actions with SHA256 checksums.",
      "dl.win": "NSIS installer & portable ZIP",
      "dl.macArm": "Apple Silicon native .dmg",
      "dl.macIntel": "Intel x64 .dmg",
      "dl.linux": "Universal AppImage & .deb",
      "dl.android": "Standalone APK",
      "dl.ios": "Unsigned IPA (AltStore / Sideloadly)",
      "dl.get": "Download →",
      "dl.note":
        "No paid code-signing certs yet — allow via Windows SmartScreen or macOS Privacy & Security on first launch. Verify anytime with <code>SHA256SUMS.txt</code>.",
      "footer.mit": "MIT License · Independent open-source project",
      "footer.releases": "Releases",
      "footer.changelog": "Changelog",
      "footer.aiDocs": "MCP Docs",
      "os.windows": "Download for Windows",
      "os.macos": "Download for macOS",
      "os.linux": "Download for Linux",
      "os.android": "Download for Android",
      "os.ios": "Download for iOS",
    },
    zh: {
      "nav.features": "功能介绍",
      "nav.migration": "一键迁移",
      "nav.themes": "原创壁纸",
      "nav.ai": "AI 接入",
      "nav.download": "下载应用",
      "nav.github": "GitHub",
      "hero.title": "DoLaToDo",
      "hero.subtitle":
        "开源、简洁、安全的本地待办，Microsoft To Do 用户的下一站。",
      "hero.downloadCta": "立即下载",
      "hero.githubCta": "GitHub 点亮 Star",
      "live.badge": "真实界面 · 可直接点击体验",
      "live.reset": "重置",
      "live.fullscreen": "全屏 ↗",
      "mig.kicker": "一键迁移",
      "mig.title": "无缝迁移，工作流不中断",
      "mig.subtitle":
        "通过微软账号完成一次授权，预览并选择要迁移的清单，即可完整导入本地，无需重新录入。",
      "mig.point1": "清单、子步骤、截止日期、提醒、重复规则与备注完整保留",
      "mig.point2": "导入前可预览并自由勾选；重复导入自动去重，避免产生重复任务",
      "mig.point3": "本机直连微软接口，数据不经过任何第三方服务器",
      "migSim.title": "从微软 To Do 迁移",
      "migSim.step1": "配置",
      "migSim.step2": "授权",
      "migSim.step3": "选择",
      "migSim.step4": "完成",
      "migSim.clientId": "Microsoft Entra 应用客户端 ID",
      "migSim.howToGet": "如何获取客户端 ID",
      "migSim.openPortal": "打开 Azure Portal",
      "migSim.copyCode": "复制代码",
      "migSim.copied": "已复制",
      "migSim.enterCode": "请在浏览器输入代码完成登录...",
      "migSim.reopen": "重新打开",
      "migSim.deselectAll": "取消全选",
      "migSim.l0": "Tasks",
      "migSim.l1": "🚀 产品迭代",
      "migSim.l2": "📋 周会与评审",
      "migSim.l3": "📚 阅读与学习",
      "migSim.l4": "🛒 采购清单",
      "migSim.doneTitle": "导入完成",
      "migSim.statLists": "新建列表",
      "migSim.statTasks": "新建任务",
      "migSim.statSkipped": "跳过重复",
      "migSim.prev": "← 上一步",
      "migSim.cancel": "取消",
      "migSim.signIn": "登录微软账号",
      "migSim.doneBtn": "完成",
      "themes.blue": "精美壁纸，也能随心自定义",
      "themes.dark": "电脑与手机，每一页都赏心悦目",
      "themes.cardTitle": "双端一致的界面，按喜好自由换肤",
      "themes.subtitle":
        "内置 14 套原创矢量壁纸与 14 套纯色主题，也可以直接选一张自己的图片当背景。电脑上改好外观或勾掉任务，通过 WebDAV 同步到手机，两端始终保持一致体验。",
      "themes.point1": "14 套原创壁纸（桌面矢量 + 手机竖屏），浅深色自动适配",
      "themes.point2": "支持 14 套主题色与本地自定义图片，每个清单独立换肤",
      "themes.point3": "PC 与移动端统一界面语言，随时随地顺手接力",
      "wp.dawn": "破晓",
      "wp.sea": "海面",
      "wp.forest": "森林",
      "wp.night": "星夜",
      "wp.desert": "沙丘",
      "wp.aurora": "极光",
      "wp.city": "城市",
      "wp.bloom": "花园",
      "wp.alpine": "雪山",
      "wp.autumn": "秋林",
      "wp.lake": "湖光",
      "wp.sakura": "樱暮",
      "wp.canyon": "峡谷",
      "wp.nebula": "星云",
      "ai.blue": "AI 助你事半功倍",
      "ai.dark": "让 Claude Code 和 Cursor 帮你管待办",
      "ai.kicker": "MCP & CLI",
      "ai.title": "一行命令接入，双端自动同步",
      "ai.subtitle":
        "通过 <code>npx -y dolatodo-mcp</code> 读写同一份 WebDAV 数据，写代码时顺口让 AI 记下待办、拆解子步骤，电脑和手机随即同步更新。",
      "ai.point1": "支持 stdio 与 HTTP 两种 MCP 模式，附带独立 <code>todo</code> 命令行",
      "ai.point2": "删任务、新建列表或分组都会先确认，避免 AI 误操作",
      "ai.point3": "应用设置内直接生成脱敏配置，复制贴上就能用",
      "ai.docsLink": "查看 AI 接入文档 →",
      "ai.copy": "复制",
      "ai.copied": "已复制",
      "grid.blue": "本地优先，好用不妥协",
      "grid.dark": "日常用到的细节，全都准备好了",
      "f1.title": "本地优先存储",
      "f1.desc": "无需注册账号，离线也能打开。任务、附件与壁纸保存在本地，桌面端自动保留 21 天每日快照。",
      "f2.title": "多端同步，始终一致",
      "f2.desc": "支持坚果云、Nextcloud、群晖 NAS 等任意 WebDAV；任务在电脑与手机间自动同步，冲突自动合并，换设备也能接着用。",
      "f3.title": "子步骤、提醒与重复",
      "f3.desc": "把任务拆成子步骤，设置截止日期与系统提醒，支持按天、周、工作日、月、年重复。",
      "f4.title": "移动端原生体验",
      "f4.desc": "Android 与 iOS 原生交互：卡片左滑、滚轮选择提醒与重复周期、后台同步与深色模式。",
      "f5.title": "快捷键与命令行",
      "f5.desc": "桌面端支持键盘导航与批量操作，并提供独立 <code>todo</code> CLI，可直接在终端查看和添加任务。",
      "f6.title": "随时导出，数据属于你",
      "f6.desc": "开放的数据格式，可随时导出完整 JSON 或 CSV，不被平台锁定。",
      "dl.title": "支持所有主流平台",
      "dl.dark": "免费开源，开箱即用",
      "dl.subtitle": "MIT 开源免费。所有安装包均由 GitHub Actions 从公开源码构建，并附带 SHA256 校验文件。",
      "dl.win": "NSIS 安装包与绿色压缩包",
      "dl.macArm": "Apple Silicon 原生 .dmg",
      "dl.macIntel": "Intel 机型 x64 .dmg",
      "dl.linux": "通用 AppImage 与 .deb",
      "dl.android": "独立 APK 直接安装",
      "dl.ios": "未签名 IPA（AltStore / Sideloadly）",
      "dl.get": "立即下载 →",
      "dl.note":
        "个人开源项目暂未购买商业签名，首次打开在 Windows SmartScreen 或 macOS 隐私设置里放行即可，可用 <code>SHA256SUMS.txt</code> 核对文件。",
      "footer.mit": "MIT 开源 · 独立开源项目",
      "footer.releases": "历史版本",
      "footer.changelog": "更新日志",
      "footer.aiDocs": "MCP 文档",
      "os.windows": "下载 Windows 版",
      "os.macos": "下载 macOS 版",
      "os.linux": "下载 Linux 版",
      "os.android": "下载 Android 版",
      "os.ios": "下载 iOS 版",
    },
  };

  const CODE_SNIPPETS = {
    mcp: `{
  "mcpServers": {
    "dolatodo": {
      "command": "npx",
      "args": ["-y", "dolatodo-mcp"],
      "env": {
        "TODO_WEBDAV_URL": "https://dav.jianguoyun.com/dav/Todo",
        "TODO_WEBDAV_USER": "you@example.com",
        "TODO_WEBDAV_PASSWORD": "<YOUR_WEBDAV_APP_PASSWORD>",
        "TODO_AGENT_ID": "agent:claude-code"
      }
    }
  }
}`,
    cli: `# Install globally (registers \`todo\` and \`todo-mcp\`)
npm install -g dolatodo-mcp

export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'

todo tasks --myday --json
todo add "Review Q4 roadmap" --due tomorrow --importance high --myday
todo add "Call Mom" --remind-in 30m`,
  };

  let currentLang = (() => {
    try {
      const saved = localStorage.getItem("mht-site-lang");
      if (saved === "en" || saved === "zh") return saved;
    } catch {}
    return (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
  })();

  let currentCodeTab = "mcp";
  let currentWp = "alpine";
  let liveLoadedLang = null;

  function detectOS() {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("android")) return "android";
    if (/iphone|ipad|ipod/.test(ua)) return "ios";
    if (ua.includes("mac os") || ua.includes("macintosh")) return "macos";
    if (ua.includes("win")) return "windows";
    if (ua.includes("linux")) return "linux";
    return null;
  }

  function demoUrl(reset = false) {
    const langParam = currentLang === "zh" ? "zh" : "en";
    return `./demo/?lang=${langParam}${reset ? "&reset=1" : ""}`;
  }

  function updateLiveDemo(forceReset = false) {
    const iframe = document.getElementById("live-demo-frame");
    const fsLink = document.getElementById("live-fullscreen-link");
    if (fsLink) fsLink.setAttribute("href", demoUrl(false));
    if (!iframe) return;
    if (forceReset || liveLoadedLang !== currentLang) {
      iframe.src = demoUrl(forceReset);
      liveLoadedLang = currentLang;
    }
  }

  function applyLanguage(lang) {
    currentLang = lang;
    try {
      localStorage.setItem("mht-site-lang", lang);
    } catch {}
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title =
      lang === "zh"
        ? "DoLaToDo — 本地优先的跨平台待办"
        : "DoLaToDo — Local-First To-Do App";

    const dict = I18N[lang];
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (!key || !(key in dict)) return;
      if (dict[key].includes("<code>")) el.innerHTML = dict[key];
      else el.textContent = dict[key];
    });

    document.querySelectorAll("[data-href-en][data-href-zh]").forEach((el) => {
      const targetHref = el.getAttribute(lang === "zh" ? "data-href-zh" : "data-href-en");
      if (targetHref) el.setAttribute("href", targetHref);
    });

    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-lang") === lang);
    });

    const os = detectOS();
    const dlLabel = document.getElementById("primary-download-label");
    if (dlLabel && os && dict[`os.${os}`]) {
      dlLabel.textContent = dict[`os.${os}`];
    }

    applyWallpaperShots();
    requestAnimationFrame(centerActiveWallpaperTab);

    if (typeof refreshMigUI === "function") refreshMigUI();
    updateLiveDemo(false);
  }

  // Language switcher
  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const lang = btn.getAttribute("data-lang");
      if (lang === "en" || lang === "zh") applyLanguage(lang);
    });
  });

  // Mobile navigation menu
  const navToggle = document.getElementById("nav-toggle");
  const mobileMenu = document.getElementById("mobile-menu");
  const setMobileMenu = (open) => {
    if (!navToggle || !mobileMenu) return;
    mobileMenu.classList.toggle("open", open);
    navToggle.setAttribute("aria-expanded", String(open));
  };
  if (navToggle && mobileMenu) {
    navToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      setMobileMenu(!mobileMenu.classList.contains("open"));
    });
    mobileMenu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => setMobileMenu(false));
    });
    document.addEventListener("click", (e) => {
      if (!mobileMenu.classList.contains("open")) return;
      if (mobileMenu.contains(e.target) || navToggle.contains(e.target)) return;
      setMobileMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setMobileMenu(false);
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 640) setMobileMenu(false);
    });
  }

  // Reset interactive Hero demo
  const resetLiveBtn = document.getElementById("live-reset-btn");
  if (resetLiveBtn) {
    resetLiveBtn.addEventListener("click", () => {
      updateLiveDemo(true);
    });
  }

  // Real screenshots: PC captured from the web build, mobile captured over adb.
  // Each wallpaper preset has one pair per language under /screenshots/wallpapers/.
  function wallpaperShotSrc(preset, device) {
    const lang = currentLang === "en" ? "en" : "zh";
    return `./screenshots/wallpapers/${preset}-${lang}-${device}.webp`;
  }

  function applyWallpaperShots() {
    const pc = document.getElementById("wp-shot-pc");
    const mob = document.getElementById("wp-shot-mob");
    if (pc) pc.src = wallpaperShotSrc(currentWp, "pc");
    if (mob) mob.src = wallpaperShotSrc(currentWp, "mobile");
  }

  function preloadWallpaperShot(preset) {
    const pc = new Image();
    pc.src = wallpaperShotSrc(preset, "pc");
    const mob = new Image();
    mob.src = wallpaperShotSrc(preset, "mobile");
  }

  function centerActiveWallpaperTab() {
    const tabs = document.getElementById("wallpaper-picker");
    const active = tabs?.querySelector(".wp-tab.active");
    if (!tabs || !active) return;
    const box = tabs.getBoundingClientRect();
    const tab = active.getBoundingClientRect();
    const target = tabs.scrollLeft + (tab.left - box.left) - (tabs.clientWidth - tab.width) / 2;
    tabs.scrollTo({ left: Math.max(0, target), behavior: "auto" });
  }

  document.querySelectorAll(".wp-tab[data-wp]").forEach((tab) => {
    const preset = tab.getAttribute("data-wp") || "alpine";
    tab.addEventListener("click", () => {
      currentWp = preset;
      document.querySelectorAll(".wp-tab").forEach((t) => t.classList.toggle("active", t === tab));
      applyWallpaperShots();
      centerActiveWallpaperTab();
    });
    tab.addEventListener("mouseenter", () => preloadWallpaperShot(preset), { passive: true });
    tab.addEventListener("focus", () => preloadWallpaperShot(preset), { passive: true });
  });

  // Code tabs & Copy
  const codeBlock = document.querySelector("#ai-code-block code");
  document.querySelectorAll(".code-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      currentCodeTab = tab.getAttribute("data-code-tab") || "mcp";
      document.querySelectorAll(".code-tab").forEach((t) => t.classList.toggle("active", t === tab));
      if (codeBlock) codeBlock.textContent = CODE_SNIPPETS[currentCodeTab];
    });
  });

  const copyBtn = document.getElementById("copy-code-btn");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(CODE_SNIPPETS[currentCodeTab]);
        copyBtn.textContent = I18N[currentLang]["ai.copied"];
        setTimeout(() => {
          copyBtn.textContent = I18N[currentLang]["ai.copy"];
        }, 1800);
      } catch {}
    });
  }

  // Hydrate latest GitHub Release links dynamically
  fetch("https://api.github.com/repos/wayner6/DoLaToDo/releases/latest")
    .then((r) => (r.ok ? r.json() : null))
    .then((rel) => {
      if (!rel || !Array.isArray(rel.assets)) return;
      const badge = document.getElementById("release-badge");
      if (badge && rel.tag_name) badge.textContent = rel.tag_name;

      const findAsset = (re) => rel.assets.find((a) => re.test(a.name))?.browser_download_url;
      const map = {
        windows: findAsset(/_x64-setup\.exe$/i),
        "macos-arm": findAsset(/_aarch64\.dmg$/i),
        "macos-x64": findAsset(/_x64\.dmg$/i),
        linux: findAsset(/\.AppImage$/i),
        android: findAsset(/_android\.apk$/i),
        ios: findAsset(/_ios_unsigned\.ipa$/i),
      };

      document.querySelectorAll(".dl-card[data-platform]").forEach((card) => {
        const key = card.getAttribute("data-platform");
        if (key && map[key]) card.setAttribute("href", map[key]);
      });

      const os = detectOS();
      const primary = document.getElementById("primary-download");
      if (primary && os) {
        const direct =
          os === "windows"
            ? map.windows
            : os === "linux"
              ? map.linux
              : os === "android"
                ? map.android
                : os === "ios"
                  ? map.ios
                  : null;
        if (direct) primary.setAttribute("href", direct);
      }
    })
    .catch(() => {});

  // =========================================
  // NATIVE INTERACTIVE MIGRATION WIZARD DEMO
  // =========================================
  const HAND_OPEN_SVG = `<svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M11 3.5C11 2.4 11.9 1.5 13 1.5C14.1 1.5 15 2.4 15 3.5V12.2C15.5 11.7 16.2 11.4 17 11.4C18.1 11.4 19 12.2 19.1 13.2C19.6 12.7 20.3 12.4 21.1 12.4C22.2 12.4 23.1 13.2 23.2 14.3C23.7 14 24.3 13.8 25 13.8C26.2 13.8 27.1 14.8 27.1 16V20.8C27.1 25.3 23.8 28.8 19.3 28.8H14.8C12 28.8 9.6 27.2 8.2 24.7L5.1 19.1C4.5 18 4.8 16.6 5.8 15.9C6.8 15.2 8.2 15.5 9 16.5L11 19V3.5Z" fill="#FFFFFF" stroke="#111827" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M15 12.2V16.8M19.1 13.2V17.4M23.2 14.3V18" stroke="#111827" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;

  const HAND_CLICK_SVG = `<svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M11.2 7.2C11.2 5.9 12.2 4.9 13.4 4.9C14.6 4.9 15.5 5.9 15.5 7.2V13.2C16 12.7 16.7 12.4 17.5 12.4C18.6 12.4 19.4 13.2 19.6 14.2C20.1 13.7 20.8 13.4 21.5 13.4C22.6 13.4 23.4 14.2 23.6 15.2C24.1 14.9 24.6 14.8 25.2 14.8C26.4 14.8 27.3 15.7 27.3 16.9V21.2C27.3 25.5 24 28.8 19.6 28.8H15.2C12.4 28.8 10 27.3 8.6 24.9L5.6 19.6C5 18.5 5.3 17.2 6.3 16.5C7.3 15.9 8.6 16.2 9.4 17.1L11.2 19.3V7.2Z" fill="#FFFFFF" stroke="#111827" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12.2 9.4C13 9 13.9 9 14.6 9.4" stroke="#111827" stroke-width="1.45" stroke-linecap="round"/>
    <path d="M15.5 13.2V17.4M19.6 14.2V18M23.6 15.2V18.6" stroke="#111827" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;

  const CHECK_SMALL_SVG = `<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="2.2 6.2 4.8 8.8 9.8 3.5"/></svg>`;

  const migStage = document.getElementById("mig-stage");
  const migCursor = document.getElementById("mig-cursor");
  const migRipple = document.getElementById("mig-ripple");
  const migPrevBtn = document.getElementById("mig-prev-btn");
  const migCancelBtn = document.getElementById("mig-cancel-btn");
  const migPrimaryBtn = document.getElementById("mig-primary-btn");
  const migCopyBtn = document.getElementById("mig-copy-btn");
  const migCopyLabel = document.getElementById("mig-copy-label");
  const migSummary = document.getElementById("mig-summary-text");
  const migStatLists = document.getElementById("mig-stat-lists");
  const migStatTasks = document.getElementById("mig-stat-tasks");

  let migStep = 0;
  let migCopied = false;
  let migPausedUntil = 0;
  let migLoopToken = 0;
  let migVisible = true;
  let cursorPos = { x: 240, y: 200 };

  function getMigSelection() {
    const boxes = [...document.querySelectorAll('#mig-list-picker input[type="checkbox"]')];
    let selectedLists = 0;
    let customLists = 0;
    let totalTasks = 0;
    boxes.forEach((cb, i) => {
      if (cb.checked) {
        selectedLists += 1;
        if (i > 0) customLists += 1;
        totalTasks += Number(cb.getAttribute("data-count") || 0);
      }
    });
    return { selectedLists, totalLists: boxes.length, customLists, totalTasks };
  }

  function refreshMigUI() {
    if (!migStage) return;
    const dict = I18N[currentLang];
    const sel = getMigSelection();

    document.querySelectorAll(".mig-step").forEach((el) => {
      const idx = Number(el.getAttribute("data-mig-step"));
      const isDone = idx < migStep;
      const isActive = idx === migStep;
      el.classList.toggle("done", isDone);
      el.classList.toggle("active", isActive);
      const dot = el.querySelector(".mig-step-dot");
      if (dot) dot.innerHTML = isDone ? CHECK_SMALL_SVG : String(idx + 1);
    });

    document.querySelectorAll(".mig-panel").forEach((panel) => {
      panel.classList.toggle("active", Number(panel.getAttribute("data-mig-panel")) === migStep);
    });

    if (migSummary) {
      migSummary.textContent =
        currentLang === "zh"
          ? `已选 ${sel.selectedLists} / ${sel.totalLists} 个列表 · ${sel.totalTasks} 条任务`
          : `${sel.selectedLists} / ${sel.totalLists} lists · ${sel.totalTasks} tasks`;
    }

    if (migCopyLabel) {
      migCopyLabel.textContent = migCopied ? dict["migSim.copied"] : dict["migSim.copyCode"];
    }

    if (migStatLists) migStatLists.textContent = String(sel.customLists);
    if (migStatTasks) migStatTasks.textContent = String(sel.totalTasks);

    if (migPrevBtn && migCancelBtn && migPrimaryBtn) {
      if (migStep === 0) {
        migPrevBtn.style.display = "none";
        migCancelBtn.style.display = "";
        migPrimaryBtn.style.display = "";
        migPrimaryBtn.textContent = dict["migSim.signIn"];
      } else if (migStep === 1) {
        migPrevBtn.style.display = "none";
        migCancelBtn.style.display = "";
        migPrimaryBtn.style.display = "none";
      } else if (migStep === 2) {
        migPrevBtn.style.display = "";
        migCancelBtn.style.display = "none";
        migPrimaryBtn.style.display = "";
        migPrimaryBtn.textContent =
          currentLang === "zh"
            ? `导入所选 (${sel.totalTasks})`
            : `Import selected (${sel.totalTasks})`;
      } else {
        migPrevBtn.style.display = "none";
        migCancelBtn.style.display = "none";
        migPrimaryBtn.style.display = "";
        migPrimaryBtn.textContent = dict["migSim.doneBtn"];
      }
    }
  }

  function setMigStep(nextStep) {
    migStep = nextStep;
    if (migStep !== 1) migCopied = false;
    refreshMigUI();
  }

  function resetMigLists() {
    document.querySelectorAll('#mig-list-picker input[type="checkbox"]').forEach((cb) => {
      cb.checked = true;
    });
  }

  function moveCursorTo(targetEl, offsetX = 0, offsetY = 0) {
    if (!migStage || !migCursor || !targetEl) return null;
    const sr = migStage.getBoundingClientRect();
    const tr = targetEl.getBoundingClientRect();
    if (tr.width === 0 || tr.height === 0) return null;
    const x = Math.round(tr.left - sr.left + tr.width * 0.5 + offsetX);
    const y = Math.round(tr.top - sr.top + tr.height * 0.5 + offsetY);
    cursorPos = { x, y };
    migCursor.classList.remove("is-pressing");
    migCursor.innerHTML = HAND_OPEN_SVG;
    migCursor.style.opacity = "1";
    migCursor.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(0deg) scale(1)`;
    return cursorPos;
  }

  const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

  async function animateClick(targetEl, token, onClickAction, offsetX = 0, offsetY = 0) {
    if (token !== migLoopToken) return false;
    const pos = moveCursorTo(targetEl, offsetX, offsetY);
    if (!pos) return false;
    await waitMs(680);
    if (token !== migLoopToken) return false;

    targetEl.classList.add("is-hover");
    await waitMs(130);
    if (token !== migLoopToken) return false;

    // Bend finger + press button + fire blue ripple
    migCursor.classList.add("is-pressing");
    migCursor.innerHTML = HAND_CLICK_SVG;
    migCursor.style.transform = `translate3d(${pos.x}px, ${pos.y + 2}px, 0) rotate(-7deg) scale(0.95)`;
    targetEl.classList.add("is-pressed");

    if (migRipple) {
      migRipple.style.setProperty("--rx", `${pos.x}px`);
      migRipple.style.setProperty("--ry", `${pos.y}px`);
      migRipple.classList.remove("play");
      void migRipple.offsetWidth;
      migRipple.classList.add("play");
    }

    await waitMs(150);
    if (token !== migLoopToken) return false;

    if (onClickAction) onClickAction();
    targetEl.classList.remove("is-pressed");
    targetEl.classList.remove("is-hover");

    migCursor.classList.remove("is-pressing");
    migCursor.innerHTML = HAND_OPEN_SVG;
    migCursor.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) rotate(0deg) scale(1)`;
    return true;
  }

  async function runMigAutoplay() {
    if (!migStage || !migCursor) return;
    const token = ++migLoopToken;
    migCursor.innerHTML = HAND_OPEN_SVG;

    while (token === migLoopToken) {
      if (!migVisible || Date.now() < migPausedUntil) {
        if (migCursor) migCursor.style.opacity = "0";
        await waitMs(400);
        continue;
      }

      // Step 0: Configure -> click "Sign in with Microsoft"
      resetMigLists();
      setMigStep(0);
      await waitMs(900);
      if (token !== migLoopToken || Date.now() < migPausedUntil) continue;

      const ok1 = await animateClick(migPrimaryBtn, token, () => setMigStep(1));
      if (!ok1 || token !== migLoopToken || Date.now() < migPausedUntil) continue;

      // Step 1: Authorize -> click "Copy code"
      await waitMs(650);
      if (token !== migLoopToken || Date.now() < migPausedUntil) continue;
      const ok2 = await animateClick(migCopyBtn, token, () => {
        migCopied = true;
        refreshMigUI();
      });
      if (!ok2 || token !== migLoopToken || Date.now() < migPausedUntil) continue;

      // Wait briefly for simulated browser auth to complete -> Step 2: Select
      await waitMs(1250);
      if (token !== migLoopToken || Date.now() < migPausedUntil) continue;
      setMigStep(2);

      // Step 2: Uncheck "Groceries" row so counter updates live 40 -> 35
      await waitMs(800);
      if (token !== migLoopToken || Date.now() < migPausedUntil) continue;
      const rowToggle = document.getElementById("mig-row-toggle");
      const cbToggle = document.getElementById("mig-cb-toggle");
      const ok3 = await animateClick(
        rowToggle,
        token,
        () => {
          if (cbToggle) cbToggle.checked = false;
          refreshMigUI();
        },
        -80,
        0,
      );
      if (!ok3 || token !== migLoopToken || Date.now() < migPausedUntil) continue;

      // Click "Import selected (35)" -> Step 3: Done
      await waitMs(650);
      if (token !== migLoopToken || Date.now() < migPausedUntil) continue;
      const ok4 = await animateClick(migPrimaryBtn, token, () => setMigStep(3));
      if (!ok4 || token !== migLoopToken || Date.now() < migPausedUntil) continue;

      // Savor completion stats, then click "Done" to loop cleanly
      await waitMs(2200);
      if (token !== migLoopToken || Date.now() < migPausedUntil) continue;
      await animateClick(migPrimaryBtn, token, () => {
        resetMigLists();
        setMigStep(0);
      });
      await waitMs(600);
    }
  }

  function pauseMigAutoplay(ms = 6000) {
    migPausedUntil = Date.now() + ms;
    if (migCursor) migCursor.style.opacity = "0";
  }

  // Allow users to click steps, checkboxes, or buttons manually anytime
  if (migStage) {
    document.querySelectorAll(".mig-step").forEach((btn) => {
      btn.addEventListener("click", () => {
        pauseMigAutoplay();
        setMigStep(Number(btn.getAttribute("data-mig-step")));
      });
    });

    if (migCopyBtn) {
      migCopyBtn.addEventListener("click", () => {
        pauseMigAutoplay();
        migCopied = true;
        refreshMigUI();
      });
    }

    if (migPrevBtn) {
      migPrevBtn.addEventListener("click", () => {
        pauseMigAutoplay();
        setMigStep(0);
      });
    }

    if (migPrimaryBtn) {
      migPrimaryBtn.addEventListener("click", () => {
        pauseMigAutoplay();
        if (migStep === 0) setMigStep(1);
        else if (migStep === 2) setMigStep(3);
        else if (migStep === 3) {
          resetMigLists();
          setMigStep(0);
        }
      });
    }

    document.querySelectorAll('#mig-list-picker input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener("change", () => {
        pauseMigAutoplay();
        refreshMigUI();
      });
    });

    if ("IntersectionObserver" in window) {
      const obs = new IntersectionObserver(
        (entries) => {
          migVisible = entries.some((e) => e.isIntersecting);
        },
        { threshold: 0.25 },
      );
      obs.observe(migStage);
    }
  }

  applyLanguage(currentLang);
  runMigAutoplay();
})();
