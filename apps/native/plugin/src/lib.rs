//! What the server needs to know about the phone it runs on. The Kotlin side (android/, ServerPlugin
//! and YtDlp) unpacks the UI and yt-dlp, and says where they are.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use melodelli_server::{new_token, Config, Error, ExtraStreamResolver, Program, Source};
use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{async_runtime, AppHandle, Manager, Wry};

/// The Kotlin plugin, as registered in `plugin`.
struct ServerPlugin(PluginHandle<Wry>);

/// ServerPlugin.kt, folders.
#[derive(Deserialize)]
struct Folders {
    data: PathBuf,
    ui: PathBuf,
}

/// YtDlp.kt, prepare.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct YtDlp {
    path: String,
    first_args: Vec<String>,
    env: HashMap<String, String>,
}

/// ServerPlugin.kt, newPipeStream.
#[derive(Serialize)]
struct NewPipeArgs {
    id: String,
    kind: &'static str,
}

#[derive(Deserialize)]
struct NewPipeAnswer {
    url: String,
}

/// AndroidUpdater.kt, check / download / progress / install.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AvailableUpdate {
    pub version: String,
    pub notes: String,
    pub download_url: String,
    pub asset_name: String,
    pub sha256: Option<String>,
    pub size: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckAnswer {
    #[serde(default)]
    none: bool,
    #[serde(default)]
    version: String,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    download_url: String,
    #[serde(default)]
    asset_name: String,
    #[serde(default)]
    sha256: Option<String>,
    #[serde(default)]
    size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub state: String,
    pub version: String,
    pub downloaded: u64,
    pub total: u64,
    pub speed_bps: u64,
    pub eta_s: u64,
    pub verified: bool,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadArgs {
    download_url: String,
    version: String,
    sha256: Option<String>,
}

#[derive(Serialize)]
struct InstallArgs {
    version: String,
}

pub async fn check_update(app: &AppHandle) -> Result<Option<AvailableUpdate>, String> {
    let kotlin = app.state::<ServerPlugin>().0.clone();
    let ans: CheckAnswer = kotlin
        .run_mobile_plugin_async("checkUpdate", ())
        .await
        .map_err(|e| e.to_string())?;
    if ans.none {
        return Ok(None);
    }
    Ok(Some(AvailableUpdate {
        version: ans.version,
        notes: ans.notes,
        download_url: ans.download_url,
        asset_name: ans.asset_name,
        sha256: ans.sha256,
        size: ans.size,
    }))
}

pub async fn download_update(
    app: &AppHandle,
    info: AvailableUpdate,
) -> Result<UpdateProgress, String> {
    let kotlin = app.state::<ServerPlugin>().0.clone();
    kotlin
        .run_mobile_plugin_async(
            "downloadUpdate",
            DownloadArgs {
                download_url: info.download_url,
                version: info.version,
                sha256: info.sha256,
            },
        )
        .await
        .map_err(|e| e.to_string())
}

pub async fn update_progress(app: &AppHandle) -> Result<UpdateProgress, String> {
    let kotlin = app.state::<ServerPlugin>().0.clone();
    kotlin
        .run_mobile_plugin_async("updateProgress", ())
        .await
        .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
struct InstallAnswer {
    #[allow(dead_code)]
    started: Option<bool>,
}

pub async fn install_update(app: &AppHandle, version: String) -> Result<(), String> {
    let kotlin = app.state::<ServerPlugin>().0.clone();
    let _: InstallAnswer = kotlin
        .run_mobile_plugin_async("installUpdate", InstallArgs { version })
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidCastDevice {
    pub id: String,
    pub name: String,
    pub model: String,
    pub address: String,
    pub port: u16,
    pub screen: bool,
}

#[derive(Deserialize)]
struct CastDevicesAnswer {
    devices: Vec<AndroidCastDevice>,
}

pub async fn cast_devices(app: &AppHandle) -> Result<Vec<AndroidCastDevice>, String> {
    let kotlin = app.state::<ServerPlugin>().0.clone();
    let ans: CastDevicesAnswer = kotlin
        .run_mobile_plugin_async("castDevices", ())
        .await
        .map_err(|e| e.to_string())?;
    Ok(ans.devices)
}

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("looptone")
        .setup(|app, api| {
            let handle = api.register_android_plugin("app.looptone", "ServerPlugin")?;
            app.manage(ServerPlugin(handle));
            Ok(())
        })
        .build()
}

/// The server's settings on this phone. The error is a message for the user.
pub fn config(app: &AppHandle) -> Result<Config, String> {
    let kotlin = app.state::<ServerPlugin>().0.clone();
    let kotlin_np = kotlin.clone();
    let folders: Folders = kotlin
        .run_mobile_plugin("folders", ())
        .map_err(|e| format!("Looptone can't unpack its files: {e}"))?;
    // Unpacking and updating yt-dlp takes seconds, and most songs play without it.
    let yt_dlp = async_runtime::spawn(async move {
        let found: YtDlp = kotlin
            .run_mobile_plugin_async("ytDlp", ())
            .await
            .map_err(|e| Error::failed(format!("yt-dlp can't be unpacked: {e}")))?;
        Ok(Program {
            path: found.path.into(),
            first_args: found.first_args,
            env: found
                .env
                .into_iter()
                .map(|(name, value)| (name, value.into()))
                .collect(),
        })
    });
    let extra_resolver: ExtraStreamResolver = Arc::new(move |id, kind| {
        let kotlin = kotlin_np.clone();
        Box::pin(async move {
            let answer: NewPipeAnswer = kotlin
                .run_mobile_plugin_async("newPipeStream", NewPipeArgs { id, kind })
                .await
                .map_err(|e| Error::failed(format!("NewPipeExtractor failed: {e}")))?;
            Ok(answer.url)
        })
    });
    Ok(Config {
        data_dir: folders.data,
        ui_dir: folders.ui,
        // Any app on the phone can connect to 127.0.0.1.
        token: Some(new_token()),
        yt_dlp: Source::Given(Box::pin(async { yt_dlp.await? })),
        version: app.package_info().version.to_string(),
        extra_resolver: Some(extra_resolver),
    })
}

/// Dedicated announcement bridge. The default unconfigured build has no Firebase dependency.
pub async fn announcement(
    app: &AppHandle,
    args: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let kotlin = app.state::<ServerPlugin>().0.clone();
    kotlin
        .run_mobile_plugin_async("announcement", args)
        .await
        .map_err(|_| "Notification unavailable".to_string())
}
