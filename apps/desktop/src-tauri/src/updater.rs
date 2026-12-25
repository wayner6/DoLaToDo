use crate::{logging, msg};
use futures_util::stream::{FuturesUnordered, StreamExt};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const LATEST_RELEASE_URL: &str = "https://api.github.com/repos/wayner6/DoLaToDo/releases/latest";

/// 更新文件必须来自本项目的发布页；版本信息可能经过加速源，不能相信其中的任意 GitHub 地址
const RELEASE_DOWNLOAD_PREFIX: &str = "https://github.com/wayner6/dolatodo/releases/download/";
const TEXT_FETCH_TIMEOUT: Duration = Duration::from_secs(12);
/// 各来源先传完这么多数据的获胜，既比延迟也比速度
const RACE_BYTES: usize = 256 * 1024;

const ALLOWED_DOWNLOAD_HOSTS: &[&str] = &[
    "github.com",
    "api.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimePlatformInfo {
    pub os: String,
    pub arch: String,
    pub install_kind: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSource {
    pub asset_url: String,
    pub checksums_url: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUpdateRequest {
    /// 同一个文件的各个来源（Gitee、GitHub、加速源）
    pub sources: Vec<UpdateSource>,
    pub file_name: String,
    pub launch_installer: bool,
    #[serde(default)]
    pub mirror_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUpdateResult {
    pub path: String,
    pub sha256: String,
    pub verified: bool,
    pub launched: bool,
    /// 校验文件只能从加速源取得、又没有签名可验：不自动安装
    pub untrusted_source: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgressPayload {
    downloaded: u64,
    total: u64,
    stage: &'static str,
}

fn extract_mirror_host(mirror_url: Option<&str>) -> Result<Option<String>, String> {
    let raw = match mirror_url {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ => return Ok(None),
    };
    let parsed = reqwest::Url::parse(raw)
        .map_err(|_| msg("无效的更新加速源地址", "Invalid update mirror URL").to_string())?;
    if parsed.scheme() != "https" {
        return Err(msg(
            "更新加速源必须使用 HTTPS",
            "Update mirror URL must use HTTPS",
        )
        .to_string());
    }
    let host = parsed
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .filter(|h| !h.is_empty())
        .ok_or_else(|| msg("无效的更新加速源域名", "Invalid update mirror host").to_string())?;
    Ok(Some(host))
}

/// 下载大文件时不限总时长，只要还在传就继续；30 秒没有数据才算断开
fn build_http_client(extra_host: Option<String>) -> Result<reqwest::Client, String> {
    let policy = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= 5 {
            return attempt.error("too many redirects");
        }
        if validate_github_url_with_mirror(attempt.url().as_str(), extra_host.as_deref()).is_err() {
            return attempt.error("refusing redirect to untrusted host");
        }
        attempt.follow()
    });
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .redirect(policy)
        .user_agent(format!(
            "DoLaToDo/{} ({}; {})",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS,
            std::env::consts::ARCH
        ))
        .build()
        .map_err(|e| format!("{}: {e}", msg("初始化网络客户端失败", "HTTP client error")))
}

fn validate_github_url_with_mirror(
    raw: &str,
    extra_host: Option<&str>,
) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw)
        .map_err(|_| msg("无效的更新下载地址", "Invalid update download URL").to_string())?;
    if url.scheme() != "https" {
        return Err(msg("更新地址必须使用 HTTPS", "Update URL must use HTTPS").to_string());
    }
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    let allowed = ALLOWED_DOWNLOAD_HOSTS.iter().any(|h| *h == host)
        || host == "gitee.com"
        || host.ends_with(".gitee.com")
        || extra_host.map(|h| h == host).unwrap_or(false);
    if !allowed {
        return Err(msg(
            "拒绝从不受信任的域名下载更新",
            "Refusing to download update from an untrusted host",
        )
        .to_string());
    }
    Ok(url)
}

#[cfg_attr(not(test), allow(dead_code))]
fn validate_github_url(raw: &str) -> Result<reqwest::Url, String> {
    validate_github_url_with_mirror(raw, None)
}

fn sanitize_asset_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.starts_with('.')
    {
        return Err(msg("无效的安装包文件名", "Invalid update asset filename").to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
    {
        return Err(msg(
            "文件名包含非法字符",
            "Filename contains unsupported characters",
        )
        .to_string());
    }
    Ok(trimmed.to_string())
}

fn parse_sha256_for_asset(sums_content: &str, asset_name: &str) -> Option<String> {
    for raw_line in sums_content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.splitn(2, char::is_whitespace);
        let hash = parts.next()?.trim();
        let rest = parts.next()?.trim().trim_start_matches('*');
        if hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()) && rest == asset_name {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

/// 随程序内置的签名公钥；文件里还没有填公钥时返回 None
fn update_public_key() -> Option<&'static str> {
    include_str!("../update-public-key.txt")
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && !line.starts_with('#') && !line.contains("comment:"))
}

fn verify_checksums_signature(public_key: &str, sums: &str, signature: &str) -> Result<(), String> {
    let key = minisign_verify::PublicKey::from_base64(public_key).map_err(|e| e.to_string())?;
    let sig = minisign_verify::Signature::decode(signature).map_err(|e| e.to_string())?;
    key.verify(sums.as_bytes(), &sig, false)
        .map_err(|e| e.to_string())
}

/// 只放安装包的 Gitee 仓库（与前端共用同一份配置），留空时返回 None
fn gitee_repo() -> Option<String> {
    let raw: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../packages/core/src/sync/giteeRepo.json"
    ))
    .ok()?;
    let part = |key: &str| raw[key].as_str().filter(|s| !s.is_empty());
    Some(format!("{}/{}", part("owner")?, part("repo")?))
}

/// 更新文件必须来自本项目在 GitHub 或 Gitee 的发布页（允许套加速源前缀）。返回是否直连 GitHub
fn check_release_origin(
    raw: &str,
    mirror_url: Option<&str>,
    gitee_repo: Option<&str>,
) -> Result<bool, String> {
    let unmirrored = strip_mirror_prefix(raw, mirror_url);
    let url = validate_github_url(unmirrored.as_deref().unwrap_or(raw))?;
    let url = url.as_str().to_ascii_lowercase();
    if url.starts_with(RELEASE_DOWNLOAD_PREFIX) {
        return Ok(unmirrored.is_none());
    }
    let from_gitee = gitee_repo.is_some_and(|repo| {
        url.starts_with(
            &format!("https://gitee.com/{repo}/releases/download/").to_ascii_lowercase(),
        )
    });
    if from_gitee && unmirrored.is_none() {
        return Ok(false);
    }
    Err(msg(
        "更新地址不属于 DoLaToDo 的发布页，已拒绝下载",
        "Update URL is not from the DoLaToDo release page",
    )
    .to_string())
}

fn version_triple(raw: &str) -> Option<[u64; 3]> {
    let core = raw.split(['-', '+']).next()?;
    let mut parts = core.split('.').map(|p| p.parse::<u64>().ok());
    let triple = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(triple)
}

/// 旧版本的安装包同样带有效校验值，须防止被人用来降级
fn is_downgrade(asset_name: &str, current: &str) -> bool {
    let asset = asset_name.split('_').find_map(version_triple);
    match (asset, version_triple(current)) {
        (Some(asset), Some(current)) => asset < current,
        _ => true,
    }
}

async fn fetch_text(client: &reqwest::Client, url: &str) -> Result<String, String> {
    let resp = client
        .get(url)
        .timeout(TEXT_FETCH_TIMEOUT)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    resp.text().await.map_err(|e| e.to_string())
}

/// 依次尝试各来源的校验文件。有公钥时只认签名有效的，来源不重要；
/// 没有公钥时应把直连 GitHub 的排在最前。返回内容和采用的来源序号
async fn fetch_checksums(
    client: &reqwest::Client,
    urls: &[String],
    public_key: Option<&str>,
) -> Result<(String, usize), String> {
    let mut last_err = String::new();
    for (index, url) in urls.iter().enumerate() {
        let attempt = async {
            let sums = fetch_text(client, url).await?;
            if let Some(key) = public_key {
                let signature = fetch_text(client, &format!("{url}.minisig")).await?;
                verify_checksums_signature(key, &sums, &signature)?;
            }
            Ok::<_, String>(sums)
        };
        match attempt.await {
            Ok(sums) => return Ok((sums, index)),
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

struct RaceWinner {
    index: usize,
    resp: reqwest::Response,
    head: Vec<u8>,
}

/// 同时向各来源请求，最先传完开头一段的继续下载，其余连接随即断开
async fn race_sources(client: &reqwest::Client, urls: &[String]) -> Result<RaceWinner, String> {
    let mut attempts: FuturesUnordered<_> = urls
        .iter()
        .enumerate()
        .map(|(index, url)| async move {
            let mut resp = client.get(url).send().await.map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                return Err(format!("HTTP {}", resp.status().as_u16()));
            }
            // 登录页、验证页也是 200，不能当成安装包
            let is_page = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.starts_with("text/html"));
            if is_page {
                return Err("unexpected web page".to_string());
            }
            let mut head = Vec::new();
            while head.len() < RACE_BYTES {
                match resp.chunk().await.map_err(|e| e.to_string())? {
                    Some(chunk) => head.extend_from_slice(&chunk),
                    None => break,
                }
            }
            Ok(RaceWinner { index, resp, head })
        })
        .collect();
    let mut last_err = String::from("no source");
    while let Some(result) = attempts.next().await {
        match result {
            Ok(winner) => return Ok(winner),
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

/// 用最快的来源下载到 `tmp_path`；中途断开就换剩下的来源重来。返回 SHA-256 和采用的来源序号
async fn download_fastest(
    client: &reqwest::Client,
    urls: &[String],
    tmp_path: &Path,
    mut on_progress: impl FnMut(u64, u64),
) -> Result<(String, usize), String> {
    let mut remaining: Vec<(usize, String)> = urls.iter().cloned().enumerate().collect();
    loop {
        let candidates: Vec<String> = remaining.iter().map(|(_, url)| url.clone()).collect();
        let RaceWinner {
            index,
            mut resp,
            head,
        } = race_sources(client, &candidates).await?;
        let (source, _) = remaining.remove(index);

        let write_err = |e: std::io::Error| {
            let _ = fs::remove_file(tmp_path);
            format!("{}: {e}", msg("写入文件失败", "Failed to write file"))
        };
        let total = resp.content_length().unwrap_or(0);
        let mut file = File::create(tmp_path).map_err(write_err)?;
        let mut hasher = Sha256::new();
        file.write_all(&head).map_err(write_err)?;
        hasher.update(&head);
        let mut downloaded = head.len() as u64;
        on_progress(downloaded, total);
        let interrupted = loop {
            match resp.chunk().await {
                Ok(Some(chunk)) => {
                    file.write_all(&chunk).map_err(write_err)?;
                    hasher.update(&chunk);
                    downloaded += chunk.len() as u64;
                    on_progress(downloaded, total);
                }
                Ok(None) => break None,
                Err(e) => break Some(e.to_string()),
            }
        };
        file.flush().map_err(write_err)?;
        drop(file);
        match interrupted {
            None => return Ok((encode_hex_lower(&hasher.finalize()), source)),
            Some(e) if remaining.is_empty() => {
                let _ = fs::remove_file(tmp_path);
                return Err(e);
            }
            Some(_) => {}
        }
    }
}

fn encode_hex_lower(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(out, "{b:02x}");
    }
    out
}

fn detect_install_kind() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                if dir.join("uninstall.exe").exists() {
                    return "installer";
                }
            }
        }
        return "portable";
    }
    #[cfg(target_os = "macos")]
    {
        return "dmg";
    }
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("APPIMAGE").is_some() {
            return "appimage";
        }
        return "deb";
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        "installer"
    }
}

fn reveal_path(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", path.to_string_lossy()))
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
            .arg(path)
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
        let target = path.parent().unwrap_or(path);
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

#[tauri::command]
pub fn get_runtime_platform() -> RuntimePlatformInfo {
    let os = match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "macos",
        _ => "linux",
    };
    let arch = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        _ => "x64",
    };
    RuntimePlatformInfo {
        os: os.to_string(),
        arch: arch.to_string(),
        install_kind: detect_install_kind().to_string(),
    }
}

#[tauri::command]
pub async fn check_gitee_release() -> Result<serde_json::Value, String> {
    let repo = gitee_repo().ok_or("Gitee is not configured")?;
    let url = format!("https://gitee.com/api/v5/repos/{repo}/releases/latest");
    let text = fetch_text(&build_http_client(None)?, &url).await?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_latest_release(mirror_url: Option<String>) -> Result<serde_json::Value, String> {
    let mirror_host = extract_mirror_host(mirror_url.as_deref())?;
    let client = build_http_client(mirror_host)?;

    // 优先走内置加速源（带边缘缓存，国内无需等待直连超时），失败时自动回退直连 GitHub API
    let mirror_base = mirror_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let resp = if let Some(base) = mirror_base {
        let normalized = if base.ends_with('/') {
            base.to_string()
        } else {
            format!("{base}/")
        };
        let proxied_url = format!("{normalized}{LATEST_RELEASE_URL}");
        match client
            .get(&proxied_url)
            .header("Accept", "application/vnd.github+json")
            .timeout(Duration::from_secs(15))
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            _ => client
                .get(LATEST_RELEASE_URL)
                .header("Accept", "application/vnd.github+json")
                .timeout(Duration::from_secs(15))
                .send()
                .await
                .map_err(|e| {
                    format!(
                        "{}: {e}",
                        msg("无法连接 GitHub 检查更新", "Failed to reach GitHub")
                    )
                })?,
        }
    } else {
        client
            .get(LATEST_RELEASE_URL)
            .header("Accept", "application/vnd.github+json")
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| {
                format!(
                    "{}: {e}",
                    msg("无法连接 GitHub 检查更新", "Failed to reach GitHub")
                )
            })?
    };

    if !resp.status().is_success() {
        return Err(format!(
            "{} (HTTP {})",
            msg("GitHub 接口返回异常", "GitHub API error"),
            resp.status().as_u16()
        ));
    }

    resp.json::<serde_json::Value>().await.map_err(|e| {
        format!(
            "{}: {e}",
            msg("解析版本信息失败", "Failed to parse release JSON")
        )
    })
}

fn strip_mirror_prefix(raw: &str, mirror_url: Option<&str>) -> Option<String> {
    let base = mirror_url?.trim();
    if base.is_empty() {
        return None;
    }
    let normalized = if base.ends_with('/') {
        base.to_string()
    } else {
        format!("{base}/")
    };
    raw.strip_prefix(&normalized)
        .filter(|rest| rest.starts_with("https://"))
        .map(str::to_string)
}

#[tauri::command]
pub async fn download_update_asset(
    app: AppHandle,
    req: DownloadUpdateRequest,
) -> Result<DownloadUpdateResult, String> {
    let mirror_host = extract_mirror_host(req.mirror_url.as_deref())?;
    let safe_name = sanitize_asset_name(&req.file_name)?;
    let gitee_repo = gitee_repo();
    let origin =
        |url: &str| check_release_origin(url, req.mirror_url.as_deref(), gitee_repo.as_deref());
    let mut asset_urls = Vec::new();
    // 直连 GitHub 的排在前面：没有签名可验时，只有它能证明校验值没被改过
    let mut checksums_urls = Vec::new();
    let mut direct_checksums = 0;
    for source in &req.sources {
        origin(&source.asset_url)?;
        asset_urls.push(source.asset_url.clone());
        if let Some(url) = &source.checksums_url {
            if origin(url)? {
                checksums_urls.insert(direct_checksums, url.clone());
                direct_checksums += 1;
            } else {
                checksums_urls.push(url.clone());
            }
        }
    }
    if is_downgrade(&safe_name, env!("CARGO_PKG_VERSION")) {
        return Err(msg(
            "安装包版本低于当前版本，已拒绝下载",
            "Refusing to download an older version",
        )
        .to_string());
    }
    let public_key = update_public_key();
    if public_key.is_some() && checksums_urls.is_empty() {
        return Err(msg(
            "该版本没有提供签名校验文件，已拒绝下载",
            "This release has no signed checksums; refusing to download",
        )
        .to_string());
    }

    let updates_dir: PathBuf = std::env::temp_dir().join("macrohard-todo-updates");
    fs::create_dir_all(&updates_dir).map_err(|e| {
        format!(
            "{}: {e}",
            msg("创建临时目录失败", "Failed to create temp directory")
        )
    })?;
    let dest_path = updates_dir.join(&safe_name);
    let tmp_path = updates_dir.join(format!("{safe_name}.part"));

    let client = build_http_client(mirror_host)?;
    let emit_progress = |downloaded: u64, total: u64, stage: &'static str| {
        let _ = app.emit(
            "update:download-progress",
            DownloadProgressPayload {
                downloaded,
                total,
                stage,
            },
        );
    };
    let mut last_emit: Option<std::time::Instant> = None;
    let mut downloaded = 0;
    let (actual_sha, source) = download_fastest(&client, &asset_urls, &tmp_path, |done, total| {
        downloaded = done;
        if last_emit.is_none_or(|at| at.elapsed() >= Duration::from_millis(100)) || done == total {
            last_emit = Some(std::time::Instant::now());
            emit_progress(done, total, "downloading");
        }
    })
    .await
    .map_err(|e| {
        format!(
            "{}: {e}",
            msg("下载安装包失败", "Failed to download update")
        )
    })?;
    logging::info(
        Some(&app),
        "rust.updater",
        &format!("Downloaded {safe_name} from {}", asset_urls[source]),
    );

    let mut verified = false;
    let mut untrusted_source = false;

    if !checksums_urls.is_empty() {
        emit_progress(downloaded, downloaded, "verifying");
        if public_key.is_some() {
            // 刚才最快的来源最可能马上连通
            if let Some(url) = &req.sources[source].checksums_url {
                checksums_urls.retain(|u| u != url);
                checksums_urls.insert(0, url.clone());
            }
        }
        let (sums_text, sums_source) = fetch_checksums(&client, &checksums_urls, public_key)
            .await
            .map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                logging::error(
                    Some(&app),
                    "rust.updater",
                    &format!("No valid checksums for {safe_name}: {e}"),
                );
                format!(
                    "{}: {e}",
                    msg(
                        "没有取得有效的更新校验文件，已删除下载的安装包",
                        "Could not get valid update checksums; downloaded file was removed"
                    )
                )
            })?;
        untrusted_source = public_key.is_none() && sums_source >= direct_checksums;
        let Some(expected_sha) = parse_sha256_for_asset(&sums_text, &safe_name) else {
            let _ = fs::remove_file(&tmp_path);
            return Err(msg(
                "SHA256SUMS.txt 中未找到该安装包的校验值",
                "Expected SHA-256 entry was not found in SHA256SUMS.txt",
            )
            .to_string());
        };
        if actual_sha != expected_sha {
            let _ = fs::remove_file(&tmp_path);
            logging::error(
                Some(&app),
                "rust.updater",
                &format!(
                    "SHA-256 mismatch for {safe_name}: expected {expected_sha}, got {actual_sha}"
                ),
            );
            return Err(msg(
                "安装包 SHA-256 校验不匹配，已中止并删除下载文件",
                "SHA-256 checksum mismatch; downloaded file was removed",
            )
            .to_string());
        }
        verified = true;
    }

    if dest_path.exists() {
        let _ = fs::remove_file(&dest_path);
    }
    fs::rename(&tmp_path, &dest_path).map_err(|e| {
        format!(
            "{}: {e}",
            msg("保存安装包失败", "Failed to finalize update file")
        )
    })?;

    logging::info(
        Some(&app),
        "rust.updater",
        &format!("Update asset ready: {safe_name} (verified={verified})"),
    );

    let mut launched = false;
    #[cfg(target_os = "windows")]
    if req.launch_installer
        && verified
        && !untrusted_source
        && safe_name.to_ascii_lowercase().ends_with(".exe")
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let current_exe = std::env::current_exe().ok();
        let desktop_shortcut = app
            .path()
            .desktop_dir()
            .ok()
            .map(|d| d.join("DoLaToDo.lnk"));
        let had_desktop_shortcut = desktop_shortcut
            .as_ref()
            .map(|p| p.exists())
            .unwrap_or(false);
        let installer_str = dest_path.to_string_lossy();
        let mut script = format!(
            "@echo off\r\nping 127.0.0.1 -n 3 >nul\r\nstart \"\" /wait \"{installer_str}\" /S\r\n"
        );
        // 若更新前桌面不存在快捷方式（安装时未勾选或已手动删除），静默安装后自动清理 NSIS 默认新建的桌面图标
        if !had_desktop_shortcut {
            if let Some(shortcut) = desktop_shortcut {
                let shortcut_str = shortcut.to_string_lossy();
                script.push_str(&format!(
                    "if exist \"{shortcut_str}\" del /f /q \"{shortcut_str}\"\r\n"
                ));
            }
        }
        if let Some(exe) = current_exe {
            let exe_str = exe.to_string_lossy();
            script.push_str(&format!("start \"\" \"{exe_str}\"\r\n"));
        }
        script.push_str("del \"%~f0\"\r\n");
        let batch_path = updates_dir.join("run-update.cmd");
        fs::write(&batch_path, script).map_err(|e| {
            format!(
                "{}: {e}",
                msg("写入更新脚本失败", "Failed to write update script")
            )
        })?;
        std::process::Command::new("cmd.exe")
            .args(["/C", &batch_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| {
                format!(
                    "{}: {e}",
                    msg("启动静默更新失败", "Failed to launch silent updater")
                )
            })?;
        launched = true;
        let app_handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(450));
            app_handle.exit(0);
        });
    }

    if !launched {
        reveal_path(&dest_path)?;
    }

    Ok(DownloadUpdateResult {
        path: dest_path.to_string_lossy().to_string(),
        sha256: actual_sha,
        verified,
        launched,
        untrusted_source,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // 一次性密钥生成的测试数据，私钥没有保存，与正式发布用的密钥无关
    const TEST_PUBLIC_KEY: &str = "RWQDB4xfnTT8q7aTDHvscEHcUaqMdAj4D/XxCL/HQEJ7KSiTdfNCYhdN";
    const TEST_SIGNATURE: &str = concat!(
        "untrusted comment: test\n",
        "RUQDB4xfnTT8qzcsJ4ZCSx4Ygd3ULb63FqD/OxKx0NTVwC0ub+jcsAZ7jR7mFuUIheLeFXus0tgweL3niSLYY9gU9ywSFOxmZQg=\n",
        "trusted comment: test vector\n",
        "biylPXjC7thYPfk0dg4It/MPIxqa/ztI5cVByU5o/ihMJw+83Lm9D0/4EZ7MvSWsApCdshqpb9kmxTJrWzu/CQ==\n",
    );

    #[test]
    fn signed_checksums_reject_any_change() {
        let sums = format!("{}  DoLaToDo_9.9.9_x64-setup.exe\n", "a".repeat(64));
        assert!(verify_checksums_signature(TEST_PUBLIC_KEY, &sums, TEST_SIGNATURE).is_ok());
        let tampered = sums.replacen('a', "b", 1);
        assert!(verify_checksums_signature(TEST_PUBLIC_KEY, &tampered, TEST_SIGNATURE).is_err());
        assert!(verify_checksums_signature(TEST_PUBLIC_KEY, &sums, "").is_err());
        assert!(verify_checksums_signature("not a key", &sums, TEST_SIGNATURE).is_err());
    }

    #[test]
    fn embedded_public_key_is_empty_or_valid() {
        if let Some(key) = update_public_key() {
            minisign_verify::PublicKey::from_base64(key).expect("valid minisign public key");
        }
    }

    #[test]
    fn update_urls_must_belong_to_this_project() {
        let ok = "https://github.com/wayner6/DoLaToDo/releases/download/v9.9.9/SHA256SUMS.txt";
        let gitee = "https://gitee.com/me/dolatodo/releases/download/v9.9.9/SHA256SUMS.txt";
        let mirror = "https://mirror.example/";
        let check = |url: &str| check_release_origin(url, Some(mirror), Some("me/DoLaToDo"));
        // 只有直连 GitHub 才算可信来源
        assert_eq!(check(ok), Ok(true));
        assert_eq!(check(&format!("{mirror}{ok}")), Ok(false));
        assert_eq!(check(gitee), Ok(false));
        assert!(check_release_origin(gitee, None, None).is_err());
        for bad in [
            "https://github.com/someone/DoLaToDo/releases/download/v9.9.9/SHA256SUMS.txt",
            "https://github.com/wayner6/DoLaToDo/releases/download/../../../../someone/x/a.exe",
            "https://gitee.com/someone/dolatodo/releases/download/v9.9.9/SHA256SUMS.txt",
            "https://gitee.com/me/dolatodo/releases/download/../../../../someone/x/a.exe",
            "https://foruda.gitee.com/attach_file/1/a.exe",
            "https://mirror.example/other/SHA256SUMS.txt",
        ] {
            assert!(check(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn gitee_repo_config_is_empty_or_valid() {
        let raw = include_str!("../../../../packages/core/src/sync/giteeRepo.json");
        let config: serde_json::Value = serde_json::from_str(raw).expect("valid JSON");
        let parts = ["owner", "repo"].map(|k| config[k].as_str().expect("string"));
        assert!(parts
            .concat()
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')));
        assert_eq!(
            parts[0].is_empty(),
            parts[1].is_empty(),
            "both or neither must be set"
        );
    }

    /// 只回应一次请求的本地服务器。`delay` 后才开始传；`cut` 表示声明的长度比实际发送的多
    fn serve(body: Vec<u8>, status: &str, delay: u64, cut: bool) -> String {
        use std::io::Read;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let status = status.to_string();
        std::thread::spawn(move || {
            for stream in listener.incoming().take(2) {
                let mut stream = stream.unwrap();
                let mut request = [0u8; 2048];
                let size = stream.read(&mut request).unwrap_or(0);
                let body = if String::from_utf8_lossy(&request[..size]).contains(".minisig") {
                    TEST_SIGNATURE.as_bytes()
                } else {
                    &body
                };
                let length = body.len() + if cut { 1000 } else { 0 };
                let head = format!(
                    "HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n"
                );
                std::thread::sleep(Duration::from_millis(delay));
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(body);
            }
        });
        format!("http://{addr}/file")
    }

    fn test_client() -> reqwest::Client {
        reqwest::Client::builder().no_proxy().build().unwrap()
    }

    #[test]
    fn downloads_from_the_fastest_working_source() {
        let body: Vec<u8> = (0..RACE_BYTES * 2).map(|i| (i % 251) as u8).collect();
        let sha = encode_hex_lower(&Sha256::digest(&body));
        let path = std::env::temp_dir().join(format!("dolatodo-race-{}", std::process::id()));
        let run = |urls: Vec<String>| {
            tauri::async_runtime::block_on(download_fastest(
                &test_client(),
                &urls,
                &path,
                |_, _| {},
            ))
        };

        let missing = serve(b"no".to_vec(), "404 Not Found", 0, false);
        let slow = serve(body.clone(), "200 OK", 1500, false);
        let fast = serve(body.clone(), "200 OK", 50, false);
        assert_eq!(run(vec![missing, slow, fast]), Ok((sha.clone(), 2)));

        // 最快的来源中途断开时，换下一个来源从头下载
        let broken = serve(body[..RACE_BYTES + 10].to_vec(), "200 OK", 0, true);
        let backup = serve(body.clone(), "200 OK", 300, false);
        assert_eq!(run(vec![broken, backup]), Ok((sha, 1)));
        assert_eq!(fs::read(&path).unwrap(), body);

        let broken = serve(body[..RACE_BYTES + 10].to_vec(), "200 OK", 0, true);
        assert!(run(vec![broken]).is_err());
        assert!(!path.exists(), "partial file must be removed");
    }

    #[test]
    fn checksums_from_a_tampered_source_are_skipped() {
        let sums = format!("{}  DoLaToDo_9.9.9_x64-setup.exe\n", "a".repeat(64));
        // 签名文件都是真的，只有第一个来源的校验值被改过
        let tampered = || serve(sums.replacen('a', "b", 1).into_bytes(), "200 OK", 0, false);
        let plain = || serve(sums.clone().into_bytes(), "200 OK", 0, false);
        let fetch = |urls: Vec<String>, key: Option<&str>| {
            tauri::async_runtime::block_on(fetch_checksums(&test_client(), &urls, key))
        };
        assert!(fetch(vec![tampered()], Some(TEST_PUBLIC_KEY)).is_err());
        assert_eq!(
            fetch(vec![tampered(), plain()], Some(TEST_PUBLIC_KEY)),
            Ok((sums.clone(), 1))
        );
        let missing = serve(Vec::new(), "404 Not Found", 0, false);
        assert_eq!(fetch(vec![missing, plain()], None), Ok((sums.clone(), 1)));
    }

    #[test]
    fn older_or_unversioned_installers_are_refused() {
        assert!(!is_downgrade("DoLaToDo_0.8.0_x64-setup.exe", "0.7.6"));
        assert!(!is_downgrade(
            "DoLaToDo_0.7.10_windows_x64_portable.zip",
            "0.7.6"
        ));
        assert!(!is_downgrade("DoLaToDo_0.8.0-beta.1_amd64.deb", "0.7.6"));
        assert!(is_downgrade("DoLaToDo_0.7.5_x64-setup.exe", "0.7.6"));
        assert!(is_downgrade("setup.exe", "0.7.6"));
    }

    #[test]
    fn validates_github_download_urls_only() {
        assert!(validate_github_url(
            "https://github.com/wayner6/DoLaToDo/releases/download/v0.5.0/app.exe"
        )
        .is_ok());
        assert!(validate_github_url(
            "https://objects.githubusercontent.com/github-production-release-asset/123"
        )
        .is_ok());
        assert!(validate_github_url("http://github.com/wayner6/DoLaToDo").is_err());
        assert!(validate_github_url("https://evil.example.com/app.exe").is_err());
        assert!(validate_github_url("not-a-url").is_err());
    }

    #[test]
    fn sanitizes_asset_filenames() {
        assert_eq!(
            sanitize_asset_name("MacroHard.Todo_0.3.0_x64-setup.exe").unwrap(),
            "MacroHard.Todo_0.3.0_x64-setup.exe"
        );
        assert!(sanitize_asset_name("../evil.exe").is_err());
        assert!(sanitize_asset_name("sub/app.exe").is_err());
        assert!(sanitize_asset_name("sub\\app.exe").is_err());
        assert!(sanitize_asset_name(".hidden").is_err());
        assert!(sanitize_asset_name("").is_err());
    }

    #[test]
    fn parses_sha256sums_and_hashes_bytes() {
        let digest = encode_hex_lower(&Sha256::digest(b"hello"));
        assert_eq!(
            digest,
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        );
        let sums = format!(
            "# sha256\n{digest}  MacroHard.Todo_0.3.0_x64-setup.exe\n{} *other.zip\n",
            "A".repeat(64)
        );
        assert_eq!(
            parse_sha256_for_asset(&sums, "MacroHard.Todo_0.3.0_x64-setup.exe").as_deref(),
            Some(digest.as_str())
        );
        assert_eq!(
            parse_sha256_for_asset(&sums, "other.zip").as_deref(),
            Some("a".repeat(64).as_str())
        );
        assert!(parse_sha256_for_asset(&sums, "missing.exe").is_none());
    }
}
