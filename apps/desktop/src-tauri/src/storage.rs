use crate::{is_zh, logging, msg, run_blocking};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

static DB_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static TMP_COUNTER: AtomicU64 = AtomicU64::new(1);

fn db_io_lock() -> &'static Mutex<()> {
    DB_IO_LOCK.get_or_init(|| Mutex::new(()))
}

pub fn wait_for_pending_io() {
    drop(db_io_lock().lock().unwrap_or_else(|e| e.into_inner()));
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadResult {
    db: Option<serde_json::Value>,
    path: String,
    warning: Option<String>,
    status: &'static str,
    corrupt_path: Option<String>,
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| {
        format!(
            "{}: {e}",
            msg("无法定位数据目录", "Failed to locate data directory")
        )
    })?;
    fs::create_dir_all(&dir).map_err(|e| {
        format!(
            "{}: {e}",
            msg("无法创建数据目录", "Failed to create data directory")
        )
    })?;
    Ok(dir)
}

fn is_valid_db_shape(value: &serde_json::Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    obj.get("lists").map(|v| v.is_array()).unwrap_or(false)
        && obj.get("tasks").map(|v| v.is_array()).unwrap_or(false)
}

fn quarantine_corrupt_file(dir: &Path, path: &Path, reason: &str) -> LoadResult {
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let corrupt = dir.join(format!("todo-data.corrupt-{stamp}-{seq}.json"));
    let _ = fs::copy(path, &corrupt);
    logging::error(
        None,
        "rust.storage",
        &format!(
            "Corrupt todo-data.json ({reason}); backed up to {}",
            corrupt.to_string_lossy()
        ),
    );
    let warning = if is_zh() {
        format!(
            "数据文件解析失败（{reason}），已备份到 {}。",
            corrupt.to_string_lossy()
        )
    } else {
        format!(
            "Failed to parse data file ({reason}). A backup was saved to {}.",
            corrupt.to_string_lossy()
        )
    };
    LoadResult {
        db: None,
        path: path.to_string_lossy().into_owned(),
        warning: Some(warning),
        status: "corrupt",
        corrupt_path: Some(corrupt.to_string_lossy().into_owned()),
    }
}

fn load_db_from_dir(dir: &Path) -> Result<LoadResult, String> {
    let path = dir.join("todo-data.json");
    match path.try_exists() {
        Ok(false) => {
            return Ok(LoadResult {
                db: None,
                path: path.to_string_lossy().into_owned(),
                warning: None,
                status: "not_found",
                corrupt_path: None,
            });
        }
        Ok(true) => {}
        Err(e) => {
            return Err(format!(
                "{}: {e}",
                msg("读取数据失败", "Failed to read data")
            ));
        }
    }
    let text = fs::read_to_string(&path)
        .map_err(|e| format!("{}: {e}", msg("读取数据失败", "Failed to read data")))?;
    match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(db) if is_valid_db_shape(&db) => Ok(LoadResult {
            db: Some(db),
            path: path.to_string_lossy().into_owned(),
            warning: None,
            status: "ok",
            corrupt_path: None,
        }),
        Ok(_) => Ok(quarantine_corrupt_file(
            dir,
            &path,
            msg(
                "数据结构无效（缺少 lists/tasks 数组）",
                "Invalid DB shape (missing lists/tasks arrays)",
            ),
        )),
        Err(err) => Ok(quarantine_corrupt_file(dir, &path, &err.to_string())),
    }
}

#[tauri::command]
pub async fn load_db(app: AppHandle) -> Result<LoadResult, String> {
    run_blocking(move || {
        let _guard = db_io_lock().lock().unwrap_or_else(|e| e.into_inner());
        load_db_from_dir(&data_dir(&app)?)
    })
    .await
}

/// 原子写入：先写唯一临时文件并 sync_all，再安全替换目标文件（Windows 失败时保留备份，不丢失原数据）。
fn write_atomic(path: &Path, content: &str) -> Result<(), String> {
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("todo-data.json");
    let tmp = path.with_file_name(format!("{file_name}.{pid}-{seq}.tmp"));

    {
        let mut file = fs::File::create(&tmp).map_err(|e| {
            format!(
                "{}: {e}",
                msg("写入临时文件失败", "Failed to write temp file")
            )
        })?;
        file.write_all(content.as_bytes()).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!(
                "{}: {e}",
                msg("写入临时文件失败", "Failed to write temp file")
            )
        })?;
        file.sync_all().map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!(
                "{}: {e}",
                msg("刷新临时文件失败", "Failed to sync temp file")
            )
        })?;
    }

    match fs::rename(&tmp, path) {
        Ok(()) => Ok(()),
        Err(_) => {
            // Windows 上 rename 不能直接覆盖已有文件：先移至备份，再替换，失败时回滚备份。
            let bak = path.with_file_name(format!("{file_name}.{pid}-{seq}.bak"));
            let backed_up = if path.exists() {
                fs::rename(path, &bak).is_ok()
            } else {
                false
            };
            match fs::rename(&tmp, path) {
                Ok(()) => {
                    if backed_up {
                        let _ = fs::remove_file(&bak);
                    }
                    Ok(())
                }
                Err(e) => {
                    if backed_up {
                        let _ = fs::rename(&bak, path);
                    }
                    let _ = fs::remove_file(&tmp);
                    Err(format!(
                        "{}: {e}",
                        msg("替换数据文件失败", "Failed to replace data file")
                    ))
                }
            }
        }
    }
}

fn daily_backup(dir: &Path, current: &Path) -> Result<(), String> {
    if !current.exists() {
        return Ok(());
    }
    let backups = dir.join("backups");
    fs::create_dir_all(&backups).map_err(|e| {
        format!(
            "{}: {e}",
            msg("创建备份目录失败", "Failed to create backup directory")
        )
    })?;
    let day = chrono::Local::now().format("%Y-%m-%d").to_string();
    let target = backups.join(format!("todo-{day}.json"));
    if !target.exists() {
        fs::copy(current, &target).map_err(|e| {
            format!(
                "{}: {e}",
                msg("创建每日备份失败", "Failed to create daily backup")
            )
        })?;
        prune_backups(&backups, 21);
    }
    Ok(())
}

fn is_daily_backup_filename(name: &str) -> bool {
    // 仅匹配 todo-YYYY-MM-DD.json，排除 pre-restore-*.json 等手动/恢复前保护快照
    let bytes = name.as_bytes();
    bytes.len() == 20
        && name.starts_with("todo-")
        && name.ends_with(".json")
        && bytes[5..9].iter().all(|b| b.is_ascii_digit())
        && bytes[9] == b'-'
        && bytes[10..12].iter().all(|b| b.is_ascii_digit())
        && bytes[12] == b'-'
        && bytes[13..15].iter().all(|b| b.is_ascii_digit())
}

fn prune_backups(dir: &Path, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(is_daily_backup_filename)
                .unwrap_or(false)
        })
        .collect();
    files.sort();
    if files.len() > keep {
        for old in &files[..files.len() - keep] {
            let _ = fs::remove_file(old);
        }
    }
}

fn create_pre_restore_snapshot_in_dir(
    dir: &Path,
    db: &serde_json::Value,
) -> Result<String, String> {
    let backups = dir.join("backups");
    fs::create_dir_all(&backups).map_err(|e| {
        format!(
            "{}: {e}",
            msg("创建备份目录失败", "Failed to create backup directory")
        )
    })?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let file_name = format!("pre-restore-{stamp}-{seq}.json");
    let target = backups.join(&file_name);
    let text = serde_json::to_string(db)
        .map_err(|e| format!("{}: {e}", msg("序列化失败", "Serialization failed")))?;
    write_atomic(&target, &text)?;
    Ok(file_name)
}

fn backup_raw_db_file_in_dir(dir: &Path) -> Result<Option<String>, String> {
    let path = dir.join("todo-data.json");
    match path.try_exists() {
        Ok(false) => return Ok(None),
        Ok(true) => {}
        Err(e) => {
            return Err(format!(
                "{}: {e}",
                msg("无法检查原数据文件", "Failed to inspect original data file")
            ));
        }
    }
    let backups = dir.join("backups");
    fs::create_dir_all(&backups).map_err(|e| {
        format!(
            "{}: {e}",
            msg("创建备份目录失败", "Failed to create backup directory")
        )
    })?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let file_name = format!("pre-restore-raw-{stamp}-{seq}.json");
    let target = backups.join(&file_name);
    fs::copy(&path, &target).map_err(|e| {
        format!(
            "{}: {e}",
            msg("另存原数据文件失败", "Failed to copy original data file")
        )
    })?;
    Ok(Some(file_name))
}

#[tauri::command]
pub fn backup_raw_db_file(app: AppHandle) -> Result<Option<String>, String> {
    let _guard = db_io_lock().lock().unwrap_or_else(|e| e.into_inner());
    let dir = data_dir(&app)?;
    backup_raw_db_file_in_dir(&dir)
}

#[tauri::command]
pub async fn create_pre_restore_snapshot(
    app: AppHandle,
    db: serde_json::Value,
) -> Result<String, String> {
    run_blocking(move || {
        let _guard = db_io_lock().lock().unwrap_or_else(|e| e.into_inner());
        create_pre_restore_snapshot_in_dir(&data_dir(&app)?, &db)
    })
    .await
}

#[tauri::command]
pub fn open_data_dir(app: AppHandle) -> Result<(), String> {
    let dir = data_dir(&app)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("{}: {e}", msg("打开目录失败", "Failed to open directory")))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("{}: {e}", msg("打开目录失败", "Failed to open directory")))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("{}: {e}", msg("打开目录失败", "Failed to open directory")))?;
    }
    Ok(())
}

/// 前端逐次等待保存完成再发下一次（store 的 persist 队列），所以换到别的线程也不会乱序；
/// 锁只保证与读取、快照互斥。
#[tauri::command]
pub async fn save_db(app: AppHandle, db: serde_json::Value) -> Result<(), String> {
    run_blocking(move || {
        let _guard = db_io_lock().lock().unwrap_or_else(|e| e.into_inner());
        let dir = data_dir(&app)?;
        let path = dir.join("todo-data.json");
        daily_backup(&dir, &path)?;
        let text = serde_json::to_string(&db)
            .map_err(|e| format!("{}: {e}", msg("序列化失败", "Serialization failed")))?;
        write_atomic(&path, &text)
    })
    .await
}

#[tauri::command]
pub fn data_dir_path(app: AppHandle) -> Result<String, String> {
    Ok(data_dir(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn export_data(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("{}: {e}", msg("导出失败", "Export failed")))
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub name: String,
    pub size: u64,
    pub modified_at: u64,
}

#[tauri::command]
pub fn list_backups(app: AppHandle) -> Result<Vec<BackupEntry>, String> {
    let dir = data_dir(&app)?.join("backups");
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut entries = Vec::new();
    let rd = fs::read_dir(&dir)
        .map_err(|e| format!("{}: {e}", msg("读取备份目录失败", "Failed to read backups")))?;
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".json") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let modified_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        entries.push(BackupEntry {
            name,
            size: meta.len(),
            modified_at,
        });
    }
    entries.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(entries)
}

fn validate_backup_name(name: &str) -> Result<&str, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || !trimmed.ends_with(".json")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
    {
        return Err(msg("无效的备份文件名", "Invalid backup filename").to_string());
    }
    Ok(trimmed)
}

fn delete_backup_in_dir(dir: &Path, name: &str) -> Result<(), String> {
    let trimmed = validate_backup_name(name)?;
    let path = dir.join("backups").join(trimmed);
    if !path.exists() {
        return Ok(());
    }
    fs::remove_file(&path).map_err(|e| {
        format!(
            "{}: {e}",
            msg("删除备份文件失败", "Failed to delete backup")
        )
    })
}

fn clear_backups_in_dir(dir: &Path) -> Result<usize, String> {
    let backups = dir.join("backups");
    if !backups.exists() {
        return Ok(0);
    }
    let rd = fs::read_dir(&backups)
        .map_err(|e| format!("{}: {e}", msg("读取备份目录失败", "Failed to read backups")))?;
    let mut removed = 0usize;
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".json") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        fs::remove_file(entry.path()).map_err(|e| {
            format!(
                "{}: {e}",
                msg("删除备份文件失败", "Failed to delete backup")
            )
        })?;
        removed += 1;
    }
    Ok(removed)
}

#[tauri::command]
pub fn read_backup(app: AppHandle, name: String) -> Result<String, String> {
    let trimmed = validate_backup_name(&name)?;
    let path = data_dir(&app)?.join("backups").join(trimmed);
    fs::read_to_string(&path)
        .map_err(|e| format!("{}: {e}", msg("读取备份文件失败", "Failed to read backup")))
}

#[tauri::command]
pub fn delete_backup(app: AppHandle, name: String) -> Result<(), String> {
    let dir = data_dir(&app)?;
    delete_backup_in_dir(&dir, &name)
}

#[tauri::command]
pub fn clear_backups(app: AppHandle) -> Result<usize, String> {
    let dir = data_dir(&app)?;
    clear_backups_in_dir(&dir)
}

#[tauri::command]
pub fn import_data(path: String) -> Result<String, String> {
    fs::read_to_string(&path)
        .map_err(|e| format!("{}: {e}", msg("读取失败", "Failed to read file")))
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentInfo {
    id: String,
    name: String,
    size: u64,
    mime: String,
    rel_path: String,
}

fn guess_mime(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        "json" => "application/json",
        "zip" => "application/zip",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub fn attachment_add(app: AppHandle, src_path: String) -> Result<AttachmentInfo, String> {
    let src = Path::new(&src_path);
    if !src.is_file() {
        return Err(msg("所选文件不存在", "Selected file does not exist").into());
    }
    let name = src
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".into());
    let id = uuid::Uuid::new_v4().to_string();
    let ext = src
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let rel_path = format!("attachments/{id}{ext}");
    let dir = data_dir(&app)?;
    let dest = dir.join(&rel_path);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            format!(
                "{}: {e}",
                msg("创建附件目录失败", "Failed to create attachments directory")
            )
        })?;
    }
    fs::copy(src, &dest)
        .map_err(|e| format!("{}: {e}", msg("复制附件失败", "Failed to copy attachment")))?;
    let size = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(AttachmentInfo {
        id,
        name: name.clone(),
        size,
        mime: guess_mime(&name).to_string(),
        rel_path,
    })
}

fn resolve_safe_attachment_path(dir: &Path, rel_path: &str) -> Result<PathBuf, String> {
    if rel_path.contains("..") || !rel_path.starts_with("attachments/") {
        return Err(msg("非法的附件路径", "Invalid attachment path").into());
    }
    let p = dir.join(rel_path);
    if !p.starts_with(dir.join("attachments")) {
        return Err(msg("非法的附件路径", "Invalid attachment path").into());
    }
    Ok(p)
}

fn safe_attachment_path(app: &AppHandle, rel_path: &str) -> Result<PathBuf, String> {
    let dir = data_dir(app)?;
    resolve_safe_attachment_path(&dir, rel_path)
}

#[tauri::command]
pub async fn attachment_save(
    app: AppHandle,
    rel_path: String,
    base64: String,
) -> Result<(), String> {
    run_blocking(move || attachment_save_blocking(&app, &rel_path, &base64)).await
}

fn attachment_save_blocking(app: &AppHandle, rel_path: &str, base64: &str) -> Result<(), String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    let p = safe_attachment_path(app, rel_path)?;
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = STANDARD.decode(base64).map_err(|e| {
        format!(
            "{}: {e}",
            msg("附件解码失败", "Failed to decode attachment")
        )
    })?;
    fs::write(&p, bytes)
        .map_err(|e| format!("{}: {e}", msg("保存附件失败", "Failed to save attachment")))
}

#[tauri::command]
pub async fn attachment_read(app: AppHandle, rel_path: String) -> Result<String, String> {
    run_blocking(move || attachment_read_blocking(&app, &rel_path)).await
}

fn attachment_read_blocking(app: &AppHandle, rel_path: &str) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    let p = safe_attachment_path(app, rel_path)?;
    let bytes = fs::read(p)
        .map_err(|e| format!("{}: {e}", msg("读取附件失败", "Failed to read attachment")))?;
    Ok(STANDARD.encode(bytes))
}

#[tauri::command]
pub fn attachment_exists(app: AppHandle, rel_path: String) -> Result<bool, String> {
    Ok(safe_attachment_path(&app, &rel_path)?.exists())
}

#[tauri::command]
pub fn attachment_delete(app: AppHandle, rel_path: String) -> Result<(), String> {
    let p = safe_attachment_path(&app, &rel_path)?;
    if p.exists() {
        fs::remove_file(p).map_err(|e| {
            format!(
                "{}: {e}",
                msg("删除附件失败", "Failed to delete attachment")
            )
        })?;
    }
    Ok(())
}

fn list_attachments_in_dir(dir: &Path) -> Result<Vec<String>, String> {
    let attachments = dir.join("attachments");
    if !attachments.try_exists().map_err(|e| e.to_string())? {
        return Ok(Vec::new());
    }
    let mut files = Vec::new();
    for entry in fs::read_dir(attachments).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if !entry.file_type().map_err(|e| e.to_string())?.is_file() {
            continue;
        }
        if let Some(name) = entry.file_name().to_str() {
            files.push(format!("attachments/{name}"));
        }
    }
    Ok(files)
}

/// 列出本机附件目录中的文件，供前端找出不再被引用的附件
#[tauri::command]
pub fn attachment_list(app: AppHandle) -> Result<Vec<String>, String> {
    list_attachments_in_dir(&data_dir(&app)?)
}

#[tauri::command]
pub fn attachment_reveal(app: AppHandle, rel_path: String) -> Result<(), String> {
    let p = safe_attachment_path(&app, &rel_path)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", p.to_string_lossy()))
            .spawn()
            .map_err(|e| {
                format!(
                    "{}: {e}",
                    msg("无法打开资源管理器", "Failed to open File Explorer")
                )
            })?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&p)
            .spawn()
            .map_err(|e| {
                format!(
                    "{}: {e}",
                    msg("无法在访达中显示文件", "Failed to reveal in Finder")
                )
            })?;
    }
    #[cfg(target_os = "linux")]
    {
        let target = p.parent().unwrap_or(&p);
        std::process::Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| {
                format!(
                    "{}: {e}",
                    msg("无法打开文件管理器", "Failed to open file manager")
                )
            })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("mht-storage-{tag}-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&path).expect("create temp test dir");
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn write_atomic_creates_and_replaces_without_leaving_temp_file() {
        let dir = TempDir::new("atomic");
        let target = dir.path().join("todo-data.json");

        write_atomic(&target, r#"{"v":1}"#).expect("initial write");
        assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":1}"#);
        assert!(!target.with_extension("json.tmp").exists());

        write_atomic(&target, r#"{"v":2}"#).expect("overwrite");
        assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":2}"#);
        assert!(!target.with_extension("json.tmp").exists());
    }

    #[test]
    fn load_db_handles_missing_valid_and_corrupt_files() {
        let dir = TempDir::new("load");

        // Missing file -> Ok(db: None, warning: None)
        let missing = load_db_from_dir(dir.path()).expect("missing load");
        assert!(missing.db.is_none());
        assert!(missing.warning.is_none());

        // Valid JSON -> Ok(db: Some(...))
        let path = dir.path().join("todo-data.json");
        fs::write(&path, r#"{"schemaVersion":1,"lists":[],"tasks":[]}"#).unwrap();
        let valid = load_db_from_dir(dir.path()).expect("valid load");
        assert_eq!(valid.db.unwrap()["schemaVersion"], 1);
        assert!(valid.warning.is_none());

        // Corrupt JSON -> preserves backup and returns warning
        fs::write(&path, "{not valid json").unwrap();
        let corrupt = load_db_from_dir(dir.path()).expect("corrupt load");
        assert!(corrupt.db.is_none());
        assert!(corrupt.warning.is_some());
        let backups: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("todo-data.corrupt-")
            })
            .collect();
        assert_eq!(backups.len(), 1);
        assert_eq!(
            fs::read_to_string(backups[0].path()).unwrap(),
            "{not valid json"
        );
    }

    #[test]
    fn daily_backup_creates_once_per_day_and_prunes_oldest_files() {
        let dir = TempDir::new("backup");
        let current = dir.path().join("todo-data.json");
        let backups = dir.path().join("backups");
        fs::create_dir_all(&backups).unwrap();

        // Seed 23 old backups; keep=21 should keep newest 21 after creating today's backup
        for day in 1..=23 {
            let name = format!("todo-2025-01-{day:02}.json");
            fs::write(backups.join(name), format!("{day}")).unwrap();
        }
        fs::write(&current, r#"{"fresh":true}"#).unwrap();

        daily_backup(dir.path(), &current).expect("daily backup");
        let remaining: Vec<String> = fs::read_dir(&backups)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(remaining.len(), 21);
        assert!(!remaining.contains(&"todo-2025-01-01.json".to_string()));
        assert!(!remaining.contains(&"todo-2025-01-02.json".to_string()));
        assert!(!remaining.contains(&"todo-2025-01-03.json".to_string()));

        // Calling daily_backup again on the same day must not overwrite today's snapshot
        fs::write(&current, r#"{"later":true}"#).unwrap();
        daily_backup(dir.path(), &current).expect("second daily backup");
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let today_backup = backups.join(format!("todo-{today}.json"));
        assert_eq!(
            fs::read_to_string(today_backup).unwrap(),
            r#"{"fresh":true}"#
        );
    }

    #[test]
    fn resolve_safe_attachment_path_blocks_traversal_and_invalid_prefixes() {
        let dir = TempDir::new("attach");

        let ok = resolve_safe_attachment_path(dir.path(), "attachments/abc-123.png")
            .expect("valid attachment path");
        assert!(ok.starts_with(dir.path().join("attachments")));

        for bad in [
            "../todo-data.json",
            "attachments/../todo-data.json",
            "attachments/sub/../../secret.txt",
            "attachments\\..\\todo-data.json",
            "todo-data.json",
            "/etc/passwd",
            "other/file.png",
        ] {
            assert!(
                resolve_safe_attachment_path(dir.path(), bad).is_err(),
                "expected path to be rejected: {bad}"
            );
        }
    }

    #[test]
    fn pre_restore_snapshot_is_excluded_from_daily_backup_pruning() {
        let dir = TempDir::new("pre_restore_prune");
        let backups = dir.path().join("backups");
        fs::create_dir_all(&backups).unwrap();

        let snap = create_pre_restore_snapshot_in_dir(dir.path(), &serde_json::json!({"ok": 1}))
            .expect("create snapshot");
        assert!(snap.starts_with("pre-restore-"));
        assert!(backups.join(&snap).exists());

        for day in 1..=25u32 {
            fs::write(backups.join(format!("todo-2026-01-{day:02}.json")), "{}").unwrap();
        }
        prune_backups(&backups, 21);

        // Pre-restore snapshot must survive pruning; daily backups pruned to 21
        assert!(backups.join(&snap).exists());
        let daily_remaining = fs::read_dir(&backups)
            .unwrap()
            .flatten()
            .filter(|e| {
                e.file_name()
                    .to_str()
                    .map(is_daily_backup_filename)
                    .unwrap_or(false)
            })
            .count();
        assert_eq!(daily_remaining, 21);
    }

    #[test]
    fn delete_and_clear_backups_reject_traversal_and_remove_json_files() {
        let dir = TempDir::new("backups_clean");
        let backups = dir.path().join("backups");
        fs::create_dir_all(&backups).unwrap();
        fs::write(backups.join("todo-2026-12-01.json"), "{}").unwrap();
        fs::write(backups.join("todo-2026-12-02.json"), "{}").unwrap();
        fs::write(backups.join("keep.txt"), "non-json").unwrap();

        assert!(delete_backup_in_dir(dir.path(), "../todo-data.json").is_err());
        assert!(delete_backup_in_dir(dir.path(), "keep.txt").is_err());

        delete_backup_in_dir(dir.path(), "todo-2026-12-01.json").unwrap();
        assert!(!backups.join("todo-2026-12-01.json").exists());
        assert!(backups.join("todo-2026-12-02.json").exists());

        let removed = clear_backups_in_dir(dir.path()).unwrap();
        assert_eq!(removed, 1);
        assert!(!backups.join("todo-2026-12-02.json").exists());
        assert!(backups.join("keep.txt").exists());
    }

    #[test]
    fn load_db_treats_invalid_json_shapes_as_corrupt_and_preserves_copy() {
        for raw in [
            "null",
            "{}",
            "[]",
            r#"{"lists":123,"tasks":[]}"#,
            r#"{"lists":[],"tasks":null}"#,
        ] {
            let dir = TempDir::new("invalid_shape");
            let path = dir.path().join("todo-data.json");
            fs::write(&path, raw).unwrap();
            let res =
                load_db_from_dir(dir.path()).expect("load should succeed with corrupt status");
            assert_eq!(res.status, "corrupt", "expected corrupt for payload: {raw}");
            assert!(res.db.is_none());
            let corrupt_path = res
                .corrupt_path
                .expect("corrupt copy path should be recorded");
            assert!(Path::new(&corrupt_path).exists());
            assert_eq!(fs::read_to_string(&corrupt_path).unwrap(), raw);
        }
    }

    #[test]
    fn list_attachments_returns_only_files_and_tolerates_missing_dir() {
        let dir = TempDir::new("list_attachments");
        assert!(list_attachments_in_dir(dir.path()).unwrap().is_empty());
        let attachments = dir.path().join("attachments");
        fs::create_dir_all(attachments.join("nested")).unwrap();
        fs::write(attachments.join("a.png"), "x").unwrap();
        assert_eq!(
            list_attachments_in_dir(dir.path()).unwrap(),
            vec!["attachments/a.png".to_string()]
        );
    }

    #[test]
    fn backup_raw_db_file_preserves_original_and_survives_daily_pruning() {
        let dir = TempDir::new("backup_raw_db");
        let path = dir.path().join("todo-data.json");
        let original = r#"{"lists":[],"tasks":[{"id":"t1"}]}"#;
        fs::write(&path, original).unwrap();

        let saved_name = backup_raw_db_file_in_dir(dir.path())
            .expect("backup raw db")
            .expect("should return filename when original exists");
        assert!(saved_name.starts_with("pre-restore-raw-"));
        let backups = dir.path().join("backups");
        assert_eq!(
            fs::read_to_string(backups.join(&saved_name)).unwrap(),
            original
        );

        for day in 1..=25u32 {
            fs::write(backups.join(format!("todo-2026-02-{day:02}.json")), "{}").unwrap();
        }
        prune_backups(&backups, 21);
        assert!(backups.join(&saved_name).exists());
    }

    #[test]
    fn guess_mime_maps_known_extensions_case_insensitively() {
        assert_eq!(guess_mime("photo.PNG"), "image/png");
        assert_eq!(guess_mime("pic.jpeg"), "image/jpeg");
        assert_eq!(guess_mime("report.PDF"), "application/pdf");
        assert_eq!(guess_mime("notes.md"), "text/plain");
        assert_eq!(guess_mime("archive.zip"), "application/zip");
        assert_eq!(guess_mime("unknown.xyz"), "application/octet-stream");
        assert_eq!(guess_mime("noext"), "application/octet-stream");
    }
}
