//! 把随软件打包的 MCP 服务和 `todo` 命令行放到数据目录，供 Claude Code 等工具用 `node` 直接启动。
//! 放在数据目录而不是安装目录：便携版只有一个 exe，AppImage 的挂载路径每次都变。

use std::fs;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

const SCRIPTS: [&str; 2] = ["mcp.mjs", "cli.mjs"];

fn agent_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("agent"))
        .map_err(|e| e.to_string())
}

/// 资源不存在时 Tauri 会返回 index.html，不能把它当脚本写出去
fn is_script(bytes: &[u8]) -> bool {
    bytes.starts_with(b"#!")
}

/// 内容相同时不写，避免打断正在启动的 MCP 进程
fn write_scripts(dir: &Path, scripts: &[(&str, Vec<u8>)]) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    for (name, content) in scripts {
        let path = dir.join(name);
        if fs::read(&path).is_ok_and(|current| current == *content) {
            continue;
        }
        let tmp = dir.join(format!("{name}.{}.tmp", std::process::id()));
        fs::write(&tmp, content)
            .and_then(|()| fs::rename(&tmp, &path))
            .map_err(|e| {
                let _ = fs::remove_file(&tmp);
                format!("{}: {e}", path.display())
            })?;
    }
    Ok(())
}

/// 返回脚本所在目录；开发模式下没有打包脚本时返回 None
fn install(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    let assets = app.asset_resolver();
    let mut scripts = Vec::new();
    for name in SCRIPTS {
        match assets.get(format!("agent/{name}")) {
            Some(asset) if is_script(&asset.bytes) => scripts.push((name, asset.bytes)),
            _ => return Ok(None),
        }
    }
    let dir = agent_dir(app)?;
    write_scripts(&dir, &scripts)?;
    Ok(Some(dir))
}

#[tauri::command]
pub async fn agent_scripts_dir(app: AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || install(&app))
        .await
        .map_err(|e| e.to_string())?
        .map(|dir| dir.map(|d| d.to_string_lossy().into_owned()))
        .inspect_err(|e| crate::logging::error(None, "rust.agent", e))
}

/// 用过 AI 接入的用户在软件更新后，脚本也跟着更新
pub fn refresh_on_startup(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !agent_dir(&app).is_ok_and(|dir| dir.join(SCRIPTS[0]).exists()) {
            return;
        }
        if let Err(e) = install(&app) {
            crate::logging::warn(Some(&app), "rust.agent", &e);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_fallback_is_not_a_script() {
        assert!(is_script(b"#!/usr/bin/env node\n"));
        assert!(!is_script(b"<!doctype html><html></html>"));
    }

    #[test]
    fn writes_updates_and_leaves_identical_scripts_alone() {
        let dir = std::env::temp_dir().join(format!("dolatodo-agent-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        write_scripts(&dir, &[("mcp.mjs", b"v1".to_vec())]).unwrap();
        let path = dir.join("mcp.mjs");
        let modified = fs::metadata(&path).unwrap().modified().unwrap();

        std::thread::sleep(std::time::Duration::from_millis(30));
        write_scripts(&dir, &[("mcp.mjs", b"v1".to_vec())]).unwrap();
        assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), modified);

        write_scripts(&dir, &[("mcp.mjs", b"v2".to_vec())]).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"v2");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }
}
