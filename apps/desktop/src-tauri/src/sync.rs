use crate::{crypto, logging, msg, run_blocking};
use serde_json::{json, Value};
use std::sync::OnceLock;
use std::time::Duration;

static SYNC_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn client() -> Result<&'static reqwest::Client, String> {
    if let Some(c) = SYNC_CLIENT.get() {
        return Ok(c);
    }
    let built = reqwest::Client::builder()
        .timeout(Duration::from_secs(40))
        .build()
        .map_err(|e| {
            format!(
                "{}: {e}",
                msg("HTTP 客户端创建失败", "Failed to create HTTP client")
            )
        })?;
    Ok(SYNC_CLIENT.get_or_init(|| built))
}

#[tauri::command]
pub async fn webdav_test(url: String, username: String, password: String) -> Result<Value, String> {
    let body = r#"<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>"#;
    let res = client()?
        .request(
            reqwest::Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?,
            &url,
        )
        .basic_auth(&username, Some(&password))
        .header("Depth", "0")
        .header("Content-Type", "application/xml; charset=utf-8")
        .body(body)
        .send()
        .await
        .map_err(|e| {
            logging::warn(
                None,
                "rust.sync",
                &format!("webdav_test failed for {url}: {e}"),
            );
            format!("{}: {e}", msg("连接失败", "Connection failed"))
        })?;
    let status = res.status().as_u16();
    let server = res
        .headers()
        .get("server")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    Ok(json!({ "status": status, "server": server }))
}

#[tauri::command]
pub async fn webdav_download(
    url: String,
    username: String,
    password: String,
    if_none_match: Option<String>,
) -> Result<Option<Value>, String> {
    let mut req = client()?.get(&url).basic_auth(&username, Some(&password));
    if let Some(tag) = &if_none_match {
        req = req.header("If-None-Match", tag);
    }
    let res = req.send().await.map_err(|e| {
        logging::warn(
            None,
            "rust.sync",
            &format!("webdav_download failed for {url}: {e}"),
        );
        format!("{}: {e}", msg("下载失败", "Download failed"))
    })?;
    if res.status().as_u16() == 404 {
        return Ok(None);
    }
    if if_none_match.is_some() && res.status().as_u16() == 304 {
        return Ok(Some(
            json!({ "body": "", "etag": if_none_match, "notModified": true }),
        ));
    }
    if !res.status().is_success() {
        return Err(format!(
            "{}: HTTP {}",
            msg("下载失败", "Download failed"),
            res.status()
        ));
    }
    let etag = res
        .headers()
        .get("etag")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let body = res
        .text()
        .await
        .map_err(|e| format!("{}: {e}", msg("读取响应失败", "Failed to read response")))?;
    Ok(Some(json!({ "body": body, "etag": etag })))
}

#[tauri::command]
pub async fn webdav_upload(
    url: String,
    username: String,
    password: String,
    body: String,
    if_match: Option<String>,
    if_none_match: Option<bool>,
) -> Result<Value, String> {
    let mut req = client()?
        .put(&url)
        .basic_auth(&username, Some(&password))
        .header("Content-Type", "application/json; charset=utf-8");
    let use_if_none_match = if_none_match.unwrap_or(false);
    if use_if_none_match {
        req = req.header("If-None-Match", "*");
    } else if let Some(tag) = if_match {
        let trimmed = tag.trim();
        if !trimmed.is_empty()
            && trimmed != "\"\""
            && !trimmed.starts_with("W/")
            && !trimmed.starts_with("w/")
        {
            req = req.header("If-Match", trimmed);
        }
    }
    let res = req.body(body).send().await.map_err(|e| {
        logging::warn(
            None,
            "rust.sync",
            &format!("webdav_upload failed for {url}: {e}"),
        );
        format!("{}: {e}", msg("上传失败", "Upload failed"))
    })?;
    let status = res.status();
    if status.as_u16() == 412 {
        return Ok(json!({ "status": 412, "precondition": true }));
    }
    if use_if_none_match && matches!(status.as_u16(), 400 | 405 | 501) {
        return Ok(json!({
            "status": status.as_u16(),
            "precondition": false,
            "unsupportedPrecondition": true
        }));
    }
    if !status.is_success() {
        let code = status.as_u16();
        let hint = match code {
            401 => msg(
                "认证失败，请检查用户名与密码（坚果云需使用应用密码）",
                "Authentication failed. Check your username and password (use an app password if required).",
            ),
            403 => msg("无权限写入该目录", "No permission to write to this folder"),
            409 | 404 => msg(
                "目标目录不存在，请先在网盘中创建文件夹",
                "Target folder does not exist. Please create it on your server first.",
            ),
            _ => msg("上传失败", "Upload failed"),
        };
        return Err(format!("{hint} (HTTP {code})"));
    }
    let etag = res
        .headers()
        .get("etag")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    Ok(json!({ "status": status.as_u16(), "precondition": false, "etag": etag }))
}

#[tauri::command]
pub async fn webdav_mkcol(
    url: String,
    username: String,
    password: String,
) -> Result<Value, String> {
    let res = client()?
        .request(
            reqwest::Method::from_bytes(b"MKCOL").map_err(|e| e.to_string())?,
            &url,
        )
        .basic_auth(&username, Some(&password))
        .send()
        .await
        .map_err(|e| format!("{}: {e}", msg("创建目录失败", "Failed to create folder")))?;
    Ok(json!({ "status": res.status().as_u16() }))
}

#[tauri::command]
pub async fn webdav_upload_binary(
    url: String,
    username: String,
    password: String,
    base64: String,
    passphrase: Option<String>,
) -> Result<Value, String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    let bytes = run_blocking(move || {
        let bytes = STANDARD
            .decode(base64)
            .map_err(|e| format!("{}: {e}", msg("附件编码错误", "Attachment encoding error")))?;
        match passphrase {
            Some(p) => crypto::encrypt_bytes(&p, &bytes),
            None => Ok(bytes),
        }
    })
    .await?;
    let res = client()?
        .put(&url)
        .basic_auth(&username, Some(&password))
        .header("Content-Type", "application/octet-stream")
        .body(bytes)
        .send()
        .await
        .map_err(|e| {
            format!(
                "{}: {e}",
                msg("上传附件失败", "Failed to upload attachment")
            )
        })?;
    let status = res.status();
    if !status.is_success() {
        return Err(format!(
            "{}: HTTP {}",
            msg("上传附件失败", "Failed to upload attachment"),
            status.as_u16()
        ));
    }
    Ok(json!({ "status": status.as_u16() }))
}

#[tauri::command]
pub async fn webdav_download_binary(
    url: String,
    username: String,
    password: String,
    passphrases: Option<Vec<String>>,
) -> Result<Option<String>, String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    let res = client()?
        .get(&url)
        .basic_auth(&username, Some(&password))
        .send()
        .await
        .map_err(|e| {
            format!(
                "{}: {e}",
                msg("下载附件失败", "Failed to download attachment")
            )
        })?;
    if res.status().as_u16() == 404 {
        return Ok(None);
    }
    if !res.status().is_success() {
        return Err(format!(
            "{}: HTTP {}",
            msg("下载附件失败", "Failed to download attachment"),
            res.status().as_u16()
        ));
    }
    let bytes = res
        .bytes()
        .await
        .map_err(|e| format!("{}: {e}", msg("读取附件失败", "Failed to read attachment")))?;
    let passphrases = passphrases.unwrap_or_default();
    run_blocking(move || {
        if passphrases.is_empty() || !crypto::is_encrypted(&bytes) {
            return Ok(Some(STANDARD.encode(bytes)));
        }
        let mut last_err = String::new();
        for passphrase in &passphrases {
            match crypto::decrypt_bytes(passphrase, &bytes) {
                Ok(plain) => return Ok(Some(STANDARD.encode(plain))),
                Err(e) => last_err = e,
            }
        }
        Err(last_err)
    })
    .await
}

/// 列出目录内的文件，原样返回 multistatus XML，由 core 统一解析
#[tauri::command]
pub async fn webdav_propfind(
    url: String,
    username: String,
    password: String,
) -> Result<Value, String> {
    let body = r#"<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>"#;
    let res = client()?
        .request(
            reqwest::Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?,
            &url,
        )
        .basic_auth(&username, Some(&password))
        .header("Depth", "1")
        .header("Content-Type", "application/xml; charset=utf-8")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("{}: {e}", msg("连接失败", "Connection failed")))?;
    let status = res.status().as_u16();
    let body = res
        .text()
        .await
        .map_err(|e| format!("{}: {e}", msg("读取响应失败", "Failed to read response")))?;
    Ok(json!({ "status": status, "body": body }))
}

#[tauri::command]
pub async fn webdav_delete(
    url: String,
    username: String,
    password: String,
) -> Result<Value, String> {
    let res = client()?
        .delete(&url)
        .basic_auth(&username, Some(&password))
        .send()
        .await
        .map_err(|e| format!("{}: {e}", msg("连接失败", "Connection failed")))?;
    Ok(json!({ "status": res.status().as_u16() }))
}
