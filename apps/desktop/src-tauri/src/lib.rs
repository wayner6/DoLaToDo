mod agent;
mod crypto;
mod graph;
mod logging;
mod secret;
mod storage;
mod sync;
mod updater;

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

static IS_ZH: AtomicBool = AtomicBool::new(false);
/// 拖动吸附时 `set_position` 会再次触发 Moved 事件，用该标记防重入。
static WIDGET_SNAP_GUARD: AtomicBool = AtomicBool::new(false);

pub(crate) fn is_zh() -> bool {
    IS_ZH.load(Ordering::Relaxed)
}

pub(crate) fn msg(zh: &'static str, en: &'static str) -> &'static str {
    if is_zh() {
        zh
    } else {
        en
    }
}

/// 读写磁盘、派生密钥等耗时操作放到阻塞线程池，不占用界面主线程
pub(crate) async fn run_blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("{}: {e}", msg("后台任务失败", "Background task failed")))?
}

#[cfg(target_os = "windows")]
fn detect_windows_locale() -> Option<String> {
    const MUI_LANGUAGE_NAME: u32 = 0x8;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserPreferredUILanguages(
            dw_flags: u32,
            pul_num_languages: *mut u32,
            pwsz_languages_buffer: *mut u16,
            pcch_languages_buffer: *mut u32,
        ) -> i32;
        fn GetUserDefaultLocaleName(lp_locale_name: *mut u16, cch_locale_name: i32) -> i32;
    }

    unsafe {
        let mut num_langs: u32 = 0;
        let mut buf_len: u32 = 0;
        if GetUserPreferredUILanguages(
            MUI_LANGUAGE_NAME,
            &mut num_langs,
            std::ptr::null_mut(),
            &mut buf_len,
        ) != 0
            && buf_len > 1
        {
            let mut buf = vec![0u16; buf_len as usize];
            if GetUserPreferredUILanguages(
                MUI_LANGUAGE_NAME,
                &mut num_langs,
                buf.as_mut_ptr(),
                &mut buf_len,
            ) != 0
            {
                let first_len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                let tag = String::from_utf16_lossy(&buf[..first_len])
                    .trim()
                    .to_string();
                if !tag.is_empty() {
                    return Some(tag);
                }
            }
        }

        let mut buf = [0u16; 85];
        let written = GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32);
        if written > 1 {
            let len = (written as usize - 1).min(buf.len());
            let tag = String::from_utf16_lossy(&buf[..len]).trim().to_string();
            if !tag.is_empty() {
                return Some(tag);
            }
        }
    }
    None
}

fn detect_os_locale() -> Option<String> {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG", "LANGUAGE"] {
        if let Ok(raw) = std::env::var(key) {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let first = trimmed.split(':').next().unwrap_or(trimmed).trim();
            if first.is_empty() {
                continue;
            }
            let base = first.split(['.', '@']).next().unwrap_or(first).trim();
            if base.eq_ignore_ascii_case("c") || base.eq_ignore_ascii_case("posix") {
                return Some("en".to_string());
            }
            return Some(base.replace('_', "-"));
        }
    }
    #[cfg(target_os = "windows")]
    if let Some(win_loc) = detect_windows_locale() {
        return Some(win_loc);
    }
    None
}

struct TrayMenuItems {
    open: MenuItem<tauri::Wry>,
    quick: MenuItem<tauri::Wry>,
    widget: MenuItem<tauri::Wry>,
    click_through: CheckMenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

fn tray_labels(
    zh: bool,
) -> (
    &'static str,
    &'static str,
    &'static str,
    &'static str,
    &'static str,
) {
    if zh {
        (
            "打开主界面",
            "快速添加",
            "桌面小组件",
            "小组件鼠标穿透",
            "退出",
        )
    } else {
        (
            "Open DoLaToDo",
            "Quick Add",
            "Desktop Widget",
            "Widget click-through",
            "Quit",
        )
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct WidgetWindowOptions {
    x: Option<f64>,
    y: Option<f64>,
    width: Option<f64>,
    height: Option<f64>,
    pin_mode: Option<String>,
    locked: Option<bool>,
    #[allow(dead_code)]
    opacity: Option<f64>,
    click_through: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WidgetBoundsPayload {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn sanitize_widget_size(width: Option<f64>, height: Option<f64>) -> (f64, f64) {
    let w = width
        .filter(|v| v.is_finite())
        .unwrap_or(320.0)
        .clamp(240.0, 800.0);
    let h = height
        .filter(|v| v.is_finite())
        .unwrap_or(440.0)
        .clamp(120.0, 1000.0);
    (w, h)
}

/// 显示器工作区（逻辑像素）
#[derive(Debug, Clone, Copy, PartialEq)]
struct WorkArea {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl WorkArea {
    fn contains(&self, x: f64, y: f64, width: f64, height: f64) -> bool {
        x >= self.x
            && y >= self.y
            && x + width <= self.x + self.width
            && y + height <= self.y + self.height
    }

    fn overlap(&self, x: f64, y: f64, width: f64, height: f64) -> f64 {
        let ox = (x + width).min(self.x + self.width) - x.max(self.x);
        let oy = (y + height).min(self.y + self.height) - y.max(self.y);
        ox.max(0.0) * oy.max(0.0)
    }
}

/// 将窗口位置夹取到某个显示器工作区内：
/// 1. 已完整落在某个工作区 → 原样返回；
/// 2. 否则选重叠面积最大的工作区，夹取到其边界内；
/// 3. 无可用工作区（如显示器信息读取失败）→ 原样返回。
fn clamp_widget_position(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    work_areas: &[WorkArea],
) -> (f64, f64) {
    if !x.is_finite() || !y.is_finite() || work_areas.is_empty() {
        return (x, y);
    }
    for area in work_areas {
        if area.contains(x, y, width, height) {
            return (x, y);
        }
    }
    let mut best = &work_areas[0];
    let mut best_overlap = -1.0;
    for area in work_areas {
        let overlap = area.overlap(x, y, width, height);
        if overlap > best_overlap {
            best_overlap = overlap;
            best = area;
        }
    }
    let clamped_x = x.min(best.x + best.width - width).max(best.x);
    let clamped_y = y.min(best.y + best.height - height).max(best.y);
    (clamped_x, clamped_y)
}

/// 距离工作区边缘 threshold 像素内时吸附到边缘。
fn snap_widget_position(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    area: &WorkArea,
    threshold: f64,
) -> (f64, f64) {
    let mut next_x = x;
    let mut next_y = y;
    if (x - area.x).abs() <= threshold {
        next_x = area.x;
    } else if ((area.x + area.width) - (x + width)).abs() <= threshold {
        next_x = area.x + area.width - width;
    }
    if (y - area.y).abs() <= threshold {
        next_y = area.y;
    } else if ((area.y + area.height) - (y + height)).abs() <= threshold {
        next_y = area.y + area.height - height;
    }
    (next_x, next_y)
}

fn monitor_work_areas(monitors: &[tauri::Monitor]) -> Vec<WorkArea> {
    monitors
        .iter()
        .map(|monitor| {
            let scale = monitor.scale_factor();
            let area = monitor.work_area();
            let safe_scale = if scale.is_finite() && scale > 0.0 {
                scale
            } else {
                1.0
            };
            WorkArea {
                x: area.position.x as f64 / safe_scale,
                y: area.position.y as f64 / safe_scale,
                width: area.size.width as f64 / safe_scale,
                height: area.size.height as f64 / safe_scale,
            }
        })
        .collect()
}

#[cfg(windows)]
fn apply_windows_desktop_pin(window: &tauri::WebviewWindow, pin_to_desktop: bool) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    const GWL_EXSTYLE: i32 = -20;
    const GWLP_HWNDPARENT: i32 = -8;
    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
    const WS_EX_APPWINDOW: isize = 0x0004_0000;
    const HWND_BOTTOM: isize = 1;
    const HWND_NOTOPMOST: isize = -2;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(lp_class_name: *const u16, lp_window_name: *const u16) -> isize;
        fn FindWindowExW(
            hwnd_parent: isize,
            hwnd_child_after: isize,
            lpsz_class: *const u16,
            lpsz_window: *const u16,
        ) -> isize;
        fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, n_index: i32, dw_new_long: isize) -> isize;
        fn SetWindowPos(
            hwnd: isize,
            hwnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    let Ok(raw_hwnd) = window.hwnd() else {
        return;
    };
    let hwnd = raw_hwnd.0 as isize;

    unsafe {
        // 标记为工具窗：始终不出现在 Alt+Tab 与任务栏中
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let next_ex = (ex_style | WS_EX_TOOLWINDOW) & !WS_EX_APPWINDOW;
        if next_ex != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next_ex);
        }

        if pin_to_desktop {
            // 寻找承载 SHELLDLL_DefView 的桌面宿主（兼容 Win10 WorkerW 与 Win11 24H2 Progman）
            let progman_cls = wide("Progman");
            let defview_cls = wide("SHELLDLL_DefView");
            let worker_cls = wide("WorkerW");
            let progman = FindWindowW(progman_cls.as_ptr(), std::ptr::null());
            let mut desktop_owner = progman;

            if progman != 0
                && FindWindowExW(progman, 0, defview_cls.as_ptr(), std::ptr::null()) == 0
            {
                let mut worker = FindWindowExW(0, 0, worker_cls.as_ptr(), std::ptr::null());
                while worker != 0 {
                    if FindWindowExW(worker, 0, defview_cls.as_ptr(), std::ptr::null()) != 0 {
                        desktop_owner = worker;
                        break;
                    }
                    worker = FindWindowExW(0, worker, worker_cls.as_ptr(), std::ptr::null());
                }
            }

            if desktop_owner != 0 {
                SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, desktop_owner);
            }
            SetWindowPos(
                hwnd,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        } else {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
            SetWindowPos(
                hwnd,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

fn apply_widget_options(window: &tauri::WebviewWindow, opts: &WidgetWindowOptions) {
    if let (Some(width), Some(height)) = (opts.width, opts.height) {
        let (w, h) = sanitize_widget_size(Some(width), Some(height));
        let current = window.inner_size().ok().and_then(|size| {
            window
                .scale_factor()
                .ok()
                .map(|scale| size.to_logical::<f64>(scale))
        });
        let changed = current
            .map(|size| (size.width - w).abs() > 1.0 || (size.height - h).abs() > 1.0)
            .unwrap_or(true);
        if changed {
            let _ = window.set_size(LogicalSize::new(w, h));
        }
    }
    if let Some(pin) = opts.pin_mode.as_deref() {
        let on_top = pin == "top";
        let on_bottom = pin == "bottom";
        #[cfg(windows)]
        apply_windows_desktop_pin(window, on_bottom);
        let _ = window.set_always_on_top(on_top);
        let _ = window.set_always_on_bottom(on_bottom);
    }
    if let Some(locked) = opts.locked {
        let _ = window.set_resizable(!locked);
    }
    let _ = window.set_shadow(false);
    if let Some(click_through) = opts.click_through {
        let _ = window.set_ignore_cursor_events(click_through);
    }
}

fn sync_widget_click_through_menu(app: &tauri::AppHandle, click_through: bool) {
    if let Some(items) = app.try_state::<TrayMenuItems>() {
        let _ = items.click_through.set_checked(click_through);
    }
}

#[tauri::command]
async fn open_widget_window(
    app: tauri::AppHandle,
    options: Option<WidgetWindowOptions>,
) -> Result<(), String> {
    let opts = options.unwrap_or_default();
    if let Some(existing) = app.get_webview_window("widget") {
        apply_widget_options(&existing, &opts);
        if let Some(click_through) = opts.click_through {
            sync_widget_click_through_menu(&app, click_through);
        }
        let _ = existing.show();
        let _ = existing.unminimize();
        return Ok(());
    }

    let (w, h) = sanitize_widget_size(opts.width, opts.height);
    let pin = opts.pin_mode.as_deref().unwrap_or("normal");
    let locked = opts.locked.unwrap_or(false);

    let mut builder = WebviewWindowBuilder::new(
        &app,
        "widget",
        WebviewUrl::App("index.html?window=widget".into()),
    )
    .title("DoLaToDo Widget")
    .inner_size(w, h)
    .min_inner_size(240.0, 120.0)
    .decorations(false)
    .transparent(true)
    .skip_taskbar(true)
    .resizable(!locked)
    .always_on_top(pin == "top")
    .always_on_bottom(pin == "bottom")
    .shadow(false);

    if let (Some(x), Some(y)) = (
        opts.x.filter(|v| v.is_finite()),
        opts.y.filter(|v| v.is_finite()),
    ) {
        let work_areas = app
            .available_monitors()
            .map(|monitors| monitor_work_areas(&monitors))
            .unwrap_or_default();
        let (cx, cy) = clamp_widget_position(x, y, w, h, &work_areas);
        builder = builder.position(cx, cy);
    }

    let win = builder.build().map_err(|err| err.to_string())?;
    #[cfg(windows)]
    apply_windows_desktop_pin(&win, pin == "bottom");
    apply_widget_options(&win, &opts);
    if let Some(click_through) = opts.click_through {
        sync_widget_click_through_menu(&app, click_through);
    }
    let _ = win.show();
    Ok(())
}

#[tauri::command]
async fn close_widget_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("widget") {
        existing.close().map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn set_widget_window_options(
    app: tauri::AppHandle,
    options: WidgetWindowOptions,
) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("widget") {
        apply_widget_options(&existing, &options);
    }
    if let Some(click_through) = options.click_through {
        sync_widget_click_through_menu(&app, click_through);
    }
    Ok(())
}

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) {
    show_main(&app);
}

#[tauri::command]
fn get_system_locale() -> Option<String> {
    detect_os_locale()
}

#[tauri::command]
fn set_tray_language(app: tauri::AppHandle, locale: String) -> Result<(), String> {
    let zh = locale.to_ascii_lowercase().starts_with("zh");
    IS_ZH.store(zh, Ordering::Relaxed);
    if let Some(items) = app.try_state::<TrayMenuItems>() {
        let (open_lbl, quick_lbl, widget_lbl, click_through_lbl, quit_lbl) = tray_labels(zh);
        let _ = items.open.set_text(open_lbl);
        let _ = items.quick.set_text(quick_lbl);
        let _ = items.widget.set_text(widget_lbl);
        let _ = items.click_through.set_text(click_through_lbl);
        let _ = items.quit.set_text(quit_lbl);
    }
    Ok(())
}

#[tauri::command]
fn set_app_badge(
    #[allow(unused_variables)] app: tauri::AppHandle,
    #[allow(unused_variables)] count: u32,
) {
    // 桌面端仅在 macOS 上支持原生程序坞（Dock）角标；Windows / Linux 不显示应用图标角标。
    #[cfg(target_os = "macos")]
    {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_badge_count(if count > 0 { Some(count as i64) } else { None });
        }
        if let Some(tray) = app.tray_by_id("main-tray") {
            let tip = if count > 0 {
                format!("DoLaToDo ({count})")
            } else {
                "DoLaToDo".to_string()
            };
            let _ = tray.set_tooltip(Some(tip));
        }
    }
}

#[cfg(windows)]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(hwnd: isize, attr: u32, pv: *const std::ffi::c_void, cb: u32) -> i32;
}

/// 让 Windows 11 原生标题栏使用与侧栏一致的颜色。
/// COLORREF 的字节序是 0x00BBGGRR。
#[cfg(windows)]
fn apply_caption_theme(window: &tauri::WebviewWindow, dark: bool) {
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_ROUND: u32 = 2;
    const DWMWA_CAPTION_COLOR: u32 = 35;
    const DWMWA_TEXT_COLOR: u32 = 36;
    let (caption, text): (u32, u32) = if dark {
        (0x0023_2425, 0x00F3_F2F1) // #252423 / #F3F2F1
    } else {
        (0x00F3_F3F3, 0x0020_2020) // #F3F3F3 / #202020
    };
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd.0 as isize,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &DWMWCP_ROUND as *const u32 as *const std::ffi::c_void,
                4,
            );
            let _ = DwmSetWindowAttribute(
                hwnd.0 as isize,
                DWMWA_CAPTION_COLOR,
                &caption as *const u32 as *const std::ffi::c_void,
                4,
            );
            let _ = DwmSetWindowAttribute(
                hwnd.0 as isize,
                DWMWA_TEXT_COLOR,
                &text as *const u32 as *const std::ffi::c_void,
                4,
            );
        }
    }
}

#[tauri::command]
fn set_titlebar_theme(window: tauri::WebviewWindow, dark: bool) {
    #[cfg(windows)]
    apply_caption_theme(&window, dark);
    #[cfg(not(windows))]
    {
        let _ = (window, dark);
    }
}

/// 将启动期非致命告警或崩溃信息写入统一轮转日志 `logs/app.log`。
/// Release 版在 Windows 上关闭了控制台子系统，保留落盘日志便于排查现场问题。
fn log_startup_issue(app: Option<&tauri::AppHandle>, message: &str) {
    logging::warn(app, "rust.startup", message);
}

fn setup_tray(app: &tauri::App, init_zh: bool) -> Result<(), Box<dyn std::error::Error>> {
    let (open_lbl, quick_lbl, widget_lbl, click_through_lbl, quit_lbl) = tray_labels(init_zh);
    let open = MenuItem::with_id(app, "open", open_lbl, true, None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", quick_lbl, true, None::<&str>)?;
    let widget = MenuItem::with_id(app, "widget", widget_lbl, true, None::<&str>)?;
    let click_through = CheckMenuItem::with_id(
        app,
        "widget-clickthrough",
        click_through_lbl,
        true,
        false,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", quit_lbl, true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quick, &widget, &click_through, &quit])?;
    let icon = app.default_window_icon().cloned().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::NotFound,
            msg("缺少窗口图标", "Missing window icon"),
        )
    })?;
    let tray = TrayIconBuilder::with_id("main-tray")
        .icon(icon)
        .tooltip("DoLaToDo")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "quick" => {
                show_main(app);
                let _ = app.emit("global-quick-add", ());
            }
            "widget" => {
                let _ = app.emit_to("main", "toggle-desktop-widget", ());
            }
            "widget-clickthrough" => {
                let _ = app.emit_to("main", "toggle-widget-clickthrough", ());
            }
            "quit" => {
                if app.get_webview_window("main").is_some() {
                    if let Some(main) = app.get_webview_window("main") {
                        let _ = main.hide();
                    }
                    let _ = app.emit_to("main", "app:before-quit", ());
                    let handle = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(QUIT_FLUSH_LIMIT);
                        exit_after_io(&handle);
                    });
                } else {
                    exit_after_io(app);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    app.manage(TrayMenuItems {
        open,
        quick,
        widget,
        click_through,
        quit,
    });
    app.manage(tray);
    Ok(())
}

static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);
/// 退出时等待前端落盘并推送未同步编辑的上限；前端完成后会提前调用 confirm_quit
const QUIT_FLUSH_LIMIT: std::time::Duration = std::time::Duration::from_millis(5500);

#[tauri::command]
fn set_close_behavior(quit_on_close: bool) {
    CLOSE_TO_TRAY.store(!quit_on_close, Ordering::Relaxed);
}

#[tauri::command]
fn hide_main_window(app: tauri::AppHandle) {
    if app.tray_by_id("main-tray").is_some() {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.hide();
        }
    }
}

#[tauri::command]
fn confirm_quit(app: tauri::AppHandle) {
    exit_after_io(&app);
}

/// 保存在后台线程进行，退出前等正在写的那一次落盘
fn exit_after_io(app: &tauri::AppHandle) {
    storage::wait_for_pending_io();
    app.exit(0);
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let first_arg = std::env::args().nth(1);
    match first_arg.as_deref() {
        Some(agent::pipe::MCP_ARG) => return agent::pipe::run(&context.config().identifier),
        Some(agent::pipe::LAUNCH_ARG) => return agent::pipe::launch(),
        _ => {}
    }
    let background = first_arg.as_deref() == Some(agent::BACKGROUND_ARG);
    logging::install_panic_hook();

    if let Err(err) = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !args.iter().any(|arg| arg == agent::BACKGROUND_ARG) {
                show_main(app);
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![agent::BACKGROUND_ARG]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(agent::AgentState::default())
        .setup(move |app| {
            if let Ok(dir) = app.path().app_data_dir() {
                logging::set_app_dir(dir);
            }

            let init_zh = detect_os_locale()
                .map(|l| l.to_ascii_lowercase().starts_with("zh"))
                .unwrap_or(false);
            IS_ZH.store(init_zh, Ordering::Relaxed);

            // 托盘与全局快捷键均属于增强能力，注册失败（如快捷键被 QQ 等软件占用）
            // 仅记录日志并降级，不能阻断主窗口启动。
            if let Err(err) = setup_tray(app, init_zh) {
                log_startup_issue(
                    Some(app.handle()),
                    &format!("Failed to initialize system tray: {err}"),
                );
            }

            let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyT);
            if let Err(err) = app
                .global_shortcut()
                .on_shortcut(shortcut, |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        show_main(app);
                        let _ = app.emit("global-quick-add", ());
                    }
                })
            {
                log_startup_issue(
                    Some(app.handle()),
                    &format!(
                        "Failed to register global shortcut Ctrl+Alt+T (may be occupied by another app): {err}"
                    ),
                );
            }

            let widget_shortcut =
                Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyW);
            if let Err(err) = app.global_shortcut().on_shortcut(
                widget_shortcut,
                |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = app.emit_to("main", "toggle-desktop-widget", ());
                    }
                },
            ) {
                log_startup_issue(
                    Some(app.handle()),
                    &format!(
                        "Failed to register global shortcut Ctrl+Alt+W (may be occupied by another app): {err}"
                    ),
                );
            }

            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                apply_caption_theme(&window, false);
            }

            // 没有托盘时隐藏了就再也打不开，所以照常显示
            if !background || app.tray_by_id("main-tray").is_none() {
                show_main(app.handle());
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            if label == "main" {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        let app_handle = window.app_handle();
                        let close_to_tray = CLOSE_TO_TRAY.load(Ordering::Relaxed);
                        if close_to_tray && app_handle.tray_by_id("main-tray").is_some() {
                            api.prevent_close();
                            let _ = window.hide();
                        } else {
                            // 直接退出前通知前端完成防抖落盘，防止最后一次编辑丢失
                            api.prevent_close();
                            if let Some(widget) = app_handle.get_webview_window("widget") {
                                let _ = widget.close();
                            }
                            let _ = window.hide();
                            let _ = app_handle.emit_to("main", "app:before-quit", ());
                            let handle = app_handle.clone();
                            std::thread::spawn(move || {
                                std::thread::sleep(QUIT_FLUSH_LIMIT);
                                exit_after_io(&handle);
                            });
                        }
                    }
                    _ => {}
                }
            } else if label == "widget" {
                match event {
                    tauri::WindowEvent::Moved(position) => {
                        if let (Ok(scale), Ok(size)) =
                            (window.scale_factor(), window.inner_size())
                        {
                            let lp = position.to_logical::<f64>(scale);
                            let ls = size.to_logical::<f64>(scale);
                            let mut report_x = lp.x;
                            let mut report_y = lp.y;
                            if !WIDGET_SNAP_GUARD.swap(true, Ordering::Relaxed) {
                                if let Ok(Some(monitor)) = window.current_monitor() {
                                    let areas = monitor_work_areas(&[monitor]);
                                    if let Some(area) = areas.first() {
                                        let (nx, ny) = snap_widget_position(
                                            lp.x,
                                            lp.y,
                                            ls.width,
                                            ls.height,
                                            area,
                                            12.0,
                                        );
                                        if (nx - lp.x).abs() > 0.5
                                            || (ny - lp.y).abs() > 0.5
                                        {
                                            report_x = nx;
                                            report_y = ny;
                                            let _ = window.set_position(
                                                tauri::LogicalPosition::new(nx, ny),
                                            );
                                        }
                                    }
                                }
                                WIDGET_SNAP_GUARD.store(false, Ordering::Relaxed);
                            }
                            let _ = window.app_handle().emit_to(
                                "main",
                                "widget:bounds",
                                WidgetBoundsPayload {
                                    x: report_x,
                                    y: report_y,
                                    width: ls.width,
                                    height: ls.height,
                                },
                            );
                        }
                    }
                    tauri::WindowEvent::Resized(_) => {
                        if let (Ok(scale), Ok(pos), Ok(size)) = (
                            window.scale_factor(),
                            window.outer_position(),
                            window.inner_size(),
                        ) {
                            let lp = pos.to_logical::<f64>(scale);
                            let ls = size.to_logical::<f64>(scale);
                            let _ = window.app_handle().emit_to(
                                "main",
                                "widget:bounds",
                                WidgetBoundsPayload {
                                    x: lp.x,
                                    y: lp.y,
                                    width: ls.width,
                                    height: ls.height,
                                },
                            );
                        }
                    }
                    tauri::WindowEvent::Destroyed => {
                        let _ = window.app_handle().emit_to("main", "widget:closed", ());
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_titlebar_theme,
            get_system_locale,
            set_tray_language,
            set_app_badge,
            open_widget_window,
            close_widget_window,
            set_widget_window_options,
            show_main_window,
            logging::log_write,
            logging::log_file_path,
            agent::agent_attach,
            agent::agent_set_enabled,
            agent::agent_send,
            agent::agent_status,
            storage::load_db,
            storage::save_db,
            storage::data_dir_path,
            storage::export_data,
            storage::import_data,
            storage::list_backups,
            storage::read_backup,
            storage::delete_backup,
            storage::clear_backups,
            storage::create_pre_restore_snapshot,
            storage::backup_raw_db_file,
            storage::open_data_dir,
            storage::attachment_add,
            storage::attachment_save,
            storage::attachment_read,
            storage::attachment_exists,
            storage::attachment_delete,
            storage::attachment_list,
            storage::attachment_reveal,
            secret::secret_set,
            secret::secret_get,
            secret::secret_delete,
            crypto::crypto_encrypt,
            crypto::crypto_decrypt,
            sync::webdav_test,
            sync::webdav_download,
            sync::webdav_upload,
            sync::webdav_mkcol,
            sync::webdav_upload_binary,
            sync::webdav_download_binary,
            sync::webdav_propfind,
            sync::webdav_delete,
            graph::graph_device_start,
            graph::graph_poll_token,
            graph::graph_refresh,
            graph::graph_list_lists,
            graph::graph_list_tasks,
            updater::get_runtime_platform,
            updater::check_latest_release,
            updater::check_gitee_release,
            updater::download_update_asset,
            confirm_quit,
            set_close_behavior,
            hide_main_window,
        ])
        .run(context)
    {
        logging::error(None, "rust.runtime", &format!("Fatal runtime error: {err}"));
        panic!("error while running DoLaToDo: {err}");
    }
}

#[cfg(test)]
mod widget_tests {
    use super::*;

    #[test]
    fn sanitize_widget_size_clamps_and_defaults() {
        assert_eq!(sanitize_widget_size(None, None), (320.0, 440.0));
        assert_eq!(
            sanitize_widget_size(Some(100.0), Some(80.0)),
            (240.0, 120.0)
        );
        assert_eq!(
            sanitize_widget_size(Some(2000.0), Some(3000.0)),
            (800.0, 1000.0)
        );
        assert_eq!(
            sanitize_widget_size(Some(f64::NAN), Some(480.0)),
            (320.0, 480.0)
        );
    }

    #[test]
    fn tray_labels_include_localized_widget_entry() {
        assert_eq!(tray_labels(true).2, "桌面小组件");
        assert_eq!(tray_labels(false).2, "Desktop Widget");
        assert_eq!(tray_labels(true).3, "小组件鼠标穿透");
        assert_eq!(tray_labels(false).3, "Widget click-through");
    }

    fn work_area(x: f64, y: f64, width: f64, height: f64) -> WorkArea {
        WorkArea {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn clamp_widget_position_keeps_visible_positions() {
        let areas = vec![work_area(0.0, 0.0, 1920.0, 1040.0)];
        assert_eq!(
            clamp_widget_position(100.0, 120.0, 320.0, 440.0, &areas),
            (100.0, 120.0)
        );
    }

    #[test]
    fn clamp_widget_position_pulls_offscreen_windows_back() {
        let areas = vec![work_area(0.0, 0.0, 1920.0, 1040.0)];
        assert_eq!(
            clamp_widget_position(5000.0, 3000.0, 320.0, 440.0, &areas),
            (1600.0, 600.0)
        );
        assert_eq!(
            clamp_widget_position(-400.0, -200.0, 320.0, 440.0, &areas),
            (0.0, 0.0)
        );
    }

    #[test]
    fn clamp_widget_position_prefers_overlapping_monitor() {
        let areas = vec![
            work_area(0.0, 0.0, 1920.0, 1040.0),
            work_area(1920.0, 0.0, 1920.0, 1040.0),
        ];
        assert_eq!(
            clamp_widget_position(2500.0, 200.0, 320.0, 440.0, &areas),
            (2500.0, 200.0)
        );
        assert_eq!(
            clamp_widget_position(3800.0, 200.0, 320.0, 440.0, &areas),
            (3520.0, 200.0)
        );
    }

    #[test]
    fn snap_widget_position_attaches_to_nearby_edges() {
        let area = work_area(0.0, 0.0, 1920.0, 1040.0);
        assert_eq!(
            snap_widget_position(8.0, 100.0, 320.0, 440.0, &area, 12.0),
            (0.0, 100.0)
        );
        assert_eq!(
            snap_widget_position(1593.0, 594.0, 320.0, 440.0, &area, 12.0),
            (1600.0, 600.0)
        );
        assert_eq!(
            snap_widget_position(200.0, 200.0, 320.0, 440.0, &area, 12.0),
            (200.0, 200.0)
        );
    }
}
