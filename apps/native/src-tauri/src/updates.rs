//! The app's own updates. Supports both Tauri's signed updater (`latest.json`) and a direct
//! GitHub Releases updater with:
//! - Automatic background check on startup (toggleable)
//! - Optional background download (toggleable)
//! - Resumable HTTP Range downloads with live progress, speed, and ETA
//! - SHA-256 digest verification against GitHub's release asset metadata

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Write as _;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{async_runtime, AppHandle, Manager, Runtime, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

const GITHUB_LATEST_RELEASE: &str =
    "https://api.github.com/repos/ahmadalisaim/melodelli/releases/latest";

/// The app has better things to do in its first seconds.
const FIRST_LOOK: Duration = Duration::from_secs(20);
/// How long until the next look for a release, and after one that failed.
const NEXT_LOOK: Duration = Duration::from_secs(12 * 60 * 60);
const NEXT_TRY: Duration = Duration::from_secs(30 * 60);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AvailableUpdate {
    pub version: String,
    pub notes: String,
    pub download_url: String,
    pub asset_name: String,
    pub sha256: Option<String>,
    pub size: u64,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    /// "idle" | "checking" | "available" | "downloading" | "verifying" | "ready" | "error"
    pub state: String,
    pub version: String,
    pub downloaded: u64,
    pub total: u64,
    pub speed_bps: f64,
    pub eta_s: u64,
    pub verified: bool,
    pub message: String,
    pub installer_path: String,
}

/// A newer app, downloaded and checked (Tauri signed updater).
struct Ready {
    update: Update,
    bytes: Vec<u8>,
}

pub struct Updates {
    signed: Mutex<Option<Ready>>,
    progress: Mutex<UpdateProgress>,
    available: Mutex<Option<AvailableUpdate>>,
    auto_check: AtomicBool,
    auto_download: AtomicBool,
    downloading: AtomicBool,
}

impl Default for Updates {
    fn default() -> Self {
        Self {
            signed: Mutex::new(None),
            progress: Mutex::new(UpdateProgress { state: "idle".into(), ..Default::default() }),
            available: Mutex::new(None),
            auto_check: AtomicBool::new(true),
            auto_download: AtomicBool::new(false),
            downloading: AtomicBool::new(false),
        }
    }
}

impl Updates {
    fn ready(&self) -> std::sync::MutexGuard<'_, Option<Ready>> {
        self.signed.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn version(&self) -> Option<String> {
        self.ready().as_ref().map(|r| r.update.version.clone())
    }

    fn set_progress(&self, p: UpdateProgress) {
        *self.progress.lock().unwrap_or_else(PoisonError::into_inner) = p;
    }

    fn get_progress(&self) -> UpdateProgress {
        self.progress.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }
}

/// Look for a newer release in the background for as long as the app runs.
pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        thread::sleep(FIRST_LOOK);
        loop {
            let auto_check = app.state::<Updates>().auto_check.load(Ordering::Relaxed);
            let auto_download = app.state::<Updates>().auto_download.load(Ordering::Relaxed);
            if auto_check {
                let checked = async_runtime::block_on(fetch_latest(&app));
                match checked {
                    Ok(Some(info)) => {
                        *app.state::<Updates>()
                            .available
                            .lock()
                            .unwrap_or_else(PoisonError::into_inner) = Some(info.clone());
                        if auto_download {
                            let _ = async_runtime::block_on(download_resumable(&app, info));
                        } else {
                            app.state::<Updates>().set_progress(UpdateProgress {
                                state: "available".into(),
                                version: info.version,
                                total: info.size,
                                ..Default::default()
                            });
                        }
                    }
                    Ok(None) => {
                        let _ = async_runtime::block_on(look(&app));
                    }
                    Err(e) => {
                        eprintln!("Melodelli: could not check for updates: {e}");
                    }
                }
            }
            thread::sleep(if auto_check { NEXT_LOOK } else { NEXT_TRY });
        }
    });
}

/// Download a newer signed release, when there is one that isn't here yet.
async fn look<R: Runtime>(app: &AppHandle<R>) -> Result<(), Error> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    let updates = app.state::<Updates>();
    if updates.version().as_ref() != Some(&update.version) {
        let bytes = update.download(|_, _| {}, || {}).await?;
        *updates.ready() = Some(Ready { update, bytes });
    }
    Ok(())
}

/// Install the newer signed app, if one is ready.
pub fn install<R: Runtime>(app: &AppHandle<R>, then_restart: bool) {
    let ready = app.state::<Updates>().ready().take();
    if let Some(Ready { update, bytes }) = ready {
        if let Err(e) = update.restart_after_install(then_restart).install(bytes) {
            eprintln!("Can't install the newer Melodelli: {e}");
        }
    }
}

#[tauri::command]
pub fn ready_update(updates: State<'_, Updates>) -> Option<String> {
    updates.version()
}

#[tauri::command]
pub fn restart_to_update(app: AppHandle) {
    install(&app, true);
    app.restart();
}

#[tauri::command]
pub fn set_update_prefs(updates: State<'_, Updates>, auto_check: bool, auto_download: bool) {
    updates.auto_check.store(auto_check, Ordering::Relaxed);
    updates.auto_download.store(auto_download, Ordering::Relaxed);
}

#[tauri::command]
pub fn update_progress(updates: State<'_, Updates>) -> UpdateProgress {
    updates.get_progress()
}

/// Compare semver-like version strings (`0.3.3` > `0.3.2`).
fn is_newer(remote: &str, local: &str) -> bool {
    let parse = |s: &str| -> Vec<u32> {
        s.trim()
            .trim_start_matches(['v', 'V'])
            .split('.')
            .map(|p| p.parse::<u32>().unwrap_or(0))
            .collect()
    };
    let (r, l) = (parse(remote), parse(local));
    for i in 0..r.len().max(l.len()) {
        let rv = *r.get(i).unwrap_or(&0);
        let lv = *l.get(i).unwrap_or(&0);
        if rv != lv {
            return rv > lv;
        }
    }
    false
}

/// Query GitHub Releases API. Returns `Ok(None)` when up to date OR when GitHub answers 404
/// (e.g., private repository or no public release yet), so the UI cleanly shows "latest version".
async fn fetch_latest(app: &AppHandle) -> Result<Option<AvailableUpdate>, String> {
    let current = app.package_info().version.to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(GITHUB_LATEST_RELEASE)
        .header("user-agent", "Melodelli-Updater")
        .header("accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("GitHub answered {}", resp.status()));
    }
    let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let tag = body["tag_name"].as_str().unwrap_or_default();
    let remote_ver = tag.trim_start_matches(['v', 'V']).to_owned();
    if remote_ver.is_empty() || !is_newer(&remote_ver, &current) {
        return Ok(None);
    }
    let assets = body["assets"].as_array().map_or(&[][..], Vec::as_slice);
    let asset = assets.iter().find(|a| {
        let name = a["name"].as_str().unwrap_or_default().to_ascii_lowercase();
        name.ends_with(".exe") && name.contains("setup")
    });
    let Some(asset) = asset else {
        return Ok(None);
    };
    let download_url = asset["browser_download_url"].as_str().unwrap_or_default().to_owned();
    let asset_name = asset["name"].as_str().unwrap_or_default().to_owned();
    let size = asset["size"].as_u64().unwrap_or(0);
    let sha256 = asset["digest"]
        .as_str()
        .and_then(|d| d.strip_prefix("sha256:"))
        .map(|s| s.trim().to_ascii_lowercase());
    let notes = body["body"].as_str().unwrap_or_default().to_owned();
    Ok(Some(AvailableUpdate { version: remote_ver, notes, download_url, asset_name, sha256, size }))
}

fn sha256_file(path: &PathBuf) -> Result<String, String> {
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        hex.push_str(&format!("{b:02x}"));
    }
    Ok(hex)
}

/// Resumable HTTP Range downloader with live speed, ETA, and SHA-256 verification.
async fn download_resumable(app: &AppHandle, info: AvailableUpdate) -> Result<PathBuf, String> {
    if !info.download_url.starts_with("https://github.com/ahmadalisaim/melodelli/releases/") {
        return Err("Refusing unexpected update URL".into());
    }
    let updates = app.state::<Updates>();
    if updates.downloading.swap(true, Ordering::SeqCst) {
        return Err("Download already in progress".into());
    }

    let result = async {
        let final_path =
            std::env::temp_dir().join(format!("Melodelli-Setup-{}.exe", info.version));
        let part_path = std::env::temp_dir().join(format!("Melodelli-Setup-{}.exe.part", info.version));

        // If already downloaded & valid, reuse immediately.
        if final_path.is_file() {
            let valid = match &info.sha256 {
                Some(expected) => sha256_file(&final_path).ok().as_deref() == Some(expected.as_str()),
                None => true,
            };
            if valid {
                updates.set_progress(UpdateProgress {
                    state: "ready".into(),
                    version: info.version.clone(),
                    downloaded: info.size,
                    total: info.size,
                    verified: info.sha256.is_some(),
                    installer_path: final_path.display().to_string(),
                    ..Default::default()
                });
                return Ok(final_path);
            }
            let _ = std::fs::remove_file(&final_path);
        }

        let existing = std::fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(300))
            .build()
            .map_err(|e| e.to_string())?;
        let mut req = client.get(&info.download_url).header("user-agent", "Melodelli-Updater");
        if existing > 0 {
            req = req.header("range", format!("bytes={existing}-"));
        }
        let mut resp = req.send().await.map_err(|e| e.to_string())?;

        let (mut file, mut downloaded, total) = match resp.status().as_u16() {
            206 => {
                let f = std::fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&part_path)
                    .map_err(|e| e.to_string())?;
                let rem = resp.content_length().unwrap_or(0);
                (f, existing, info.size.max(existing + rem))
            }
            416 if existing > 0 => {
                let f = std::fs::OpenOptions::new()
                    .read(true)
                    .open(&part_path)
                    .map_err(|e| e.to_string())?;
                (f, existing, existing)
            }
            200 => {
                let f = std::fs::File::create(&part_path).map_err(|e| e.to_string())?;
                let tot = resp.content_length().unwrap_or(info.size);
                (f, 0u64, tot)
            }
            code => return Err(format!("Download failed: HTTP {code}")),
        };

        let started = Instant::now();
        let initial = downloaded;
        if resp.status().as_u16() != 416 {
            while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
                file.write_all(&chunk).map_err(|e| e.to_string())?;
                downloaded += chunk.len() as u64;
                let elapsed = started.elapsed().as_secs_f64().max(0.05);
                let speed = (downloaded.saturating_sub(initial)) as f64 / elapsed;
                let remaining = total.saturating_sub(downloaded);
                let eta_s = if speed > 1.0 { (remaining as f64 / speed).ceil() as u64 } else { 0 };
                updates.set_progress(UpdateProgress {
                    state: "downloading".into(),
                    version: info.version.clone(),
                    downloaded,
                    total,
                    speed_bps: speed,
                    eta_s,
                    ..Default::default()
                });
            }
            file.flush().map_err(|e| e.to_string())?;
        }
        drop(file);

        // SHA-256 verification before launching any installer.
        let mut verified = false;
        if let Some(expected) = &info.sha256 {
            updates.set_progress(UpdateProgress {
                state: "verifying".into(),
                version: info.version.clone(),
                downloaded,
                total,
                ..Default::default()
            });
            let actual = sha256_file(&part_path)?;
            if &actual != expected {
                let _ = std::fs::remove_file(&part_path);
                return Err(format!("SHA-256 mismatch (expected {expected}, got {actual})"));
            }
            verified = true;
        }

        std::fs::rename(&part_path, &final_path).map_err(|e| e.to_string())?;
        updates.set_progress(UpdateProgress {
            state: "ready".into(),
            version: info.version.clone(),
            downloaded,
            total: total.max(downloaded),
            verified,
            installer_path: final_path.display().to_string(),
            ..Default::default()
        });
        Ok(final_path)
    }
    .await;

    updates.downloading.store(false, Ordering::SeqCst);
    if let Err(ref msg) = result {
        updates.set_progress(UpdateProgress {
            state: "error".into(),
            version: info.version,
            message: msg.clone(),
            ..Default::default()
        });
    }
    result
}

#[tauri::command]
pub async fn check_github_update(app: AppHandle) -> Result<Option<AvailableUpdate>, String> {
    let found = fetch_latest(&app).await?;
    *app.state::<Updates>()
        .available
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = found.clone();
    Ok(found)
}

#[tauri::command]
pub async fn download_github_update(app: AppHandle, info: AvailableUpdate) -> Result<UpdateProgress, String> {
    let _ = download_resumable(&app, info).await?;
    Ok(app.state::<Updates>().get_progress())
}

#[tauri::command]
pub async fn install_github_update(
    app: AppHandle,
    download_url: String,
    version: Option<String>,
    sha256: Option<String>,
    size: Option<u64>,
) -> Result<(), String> {
    // Reuse an already verified installer if ready.
    let progress = app.state::<Updates>().get_progress();
    let installer = if progress.state == "ready" && !progress.installer_path.is_empty() {
        PathBuf::from(progress.installer_path)
    } else {
        let info = AvailableUpdate {
            version: version.unwrap_or_else(|| "latest".into()),
            notes: String::new(),
            download_url,
            asset_name: "Melodelli-Setup.exe".into(),
            sha256,
            size: size.unwrap_or(0),
        };
        download_resumable(&app, info).await?
    };

    #[cfg(windows)]
    {
        std::process::Command::new(&installer)
            .arg("/S")
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_handles_v_prefix_and_segments() {
        assert!(is_newer("v0.3.3", "0.3.2"));
        assert!(is_newer("0.4.0", "0.3.9"));
        assert!(!is_newer("0.3.2", "0.3.2"));
        assert!(!is_newer("v0.3.1", "0.3.2"));
    }
}
