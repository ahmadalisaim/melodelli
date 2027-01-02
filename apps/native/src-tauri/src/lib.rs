// The Looptone app: a window that shows the UI of a Looptone server, which is a part of the app
// (apps/native/server). What only Android needs is in the plugin in apps/native/plugin.

#[cfg(desktop)]
mod updates;

#[cfg(desktop)]
use melodelli_server::{Config, Program, Source};
use tauri::{
    async_runtime, AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
#[cfg(mobile)]
use tauri_plugin_looptone::{config, plugin};
#[cfg(desktop)]
use {
    std::fs::{self, File},
    std::sync::atomic::{AtomicBool, Ordering},
    tauri::{
        menu::{MenuBuilder, MenuItemBuilder},
        tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
        Emitter, LogicalSize, State,
    },
};

/// Whether closing the main window hides it to the system tray instead of exiting.
#[cfg(desktop)]
#[derive(Default)]
struct TraySettings {
    minimize_to_tray: AtomicBool,
    quitting: AtomicBool,
}

/// The Looptone server the app runs. Every window loads its pages from `url`, so the page and
/// /stream share one origin and Web Audio can hear the music (Phase 0, spike 2).
struct Server {
    url: Url,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    use_fast_graphics_card();
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Updates::default())
        .manage(TraySettings::default())
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                if let Ok(url) = webview.url() {
                    if url.scheme() == "http" || url.scheme() == "data" {
                        if let Some(window) = webview.app_handle().get_webview_window("main") {
                            let _ = window.show();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_mini_player,
            resize_mini_player,
            pick_folder,
            set_minimize_to_tray,
            updates::ready_update,
            updates::restart_to_update,
            updates::check_github_update,
            updates::download_github_update,
            updates::install_github_update,
            updates::update_progress,
            updates::set_update_prefs
        ]);
    #[cfg(mobile)]
    let builder = builder.plugin(plugin()).invoke_handler(tauri::generate_handler![
        android_check_github_update,
        android_download_github_update,
        android_install_github_update,
        android_update_progress,
        android_set_update_prefs,
        android_cast_devices,
        android_announcement
    ]);
    builder
        .setup(|app| {
            let port = std::env::var("MELODELLI_PORT")
                .ok()
                .and_then(|p| p.parse().ok())
                .unwrap_or(melodelli_server::PORT);
            let url = Url::parse(&format!("http://127.0.0.1:{port}/"))?;
            app.manage(Server { url });
            #[cfg(desktop)]
            show_server(app.handle(), port);
            #[cfg(desktop)]
            if let Err(e) = setup_tray(app.handle()) {
                eprintln!("Looptone: could not set up system tray: {e}");
            }
            // A build of the owner's own, in development, stays as it is.
            #[cfg(desktop)]
            if !cfg!(debug_assertions) {
                updates::watch(app.handle().clone());
            }
            // After an install or an update the phone unpacks the UI first, which can take a second.
            #[cfg(mobile)]
            {
                let handle = app.handle().clone();
                std::thread::spawn(move || show_server(&handle, port));
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let tray = window.app_handle().state::<TraySettings>();
                    if tray.minimize_to_tray.load(Ordering::Relaxed)
                        && !tray.quitting.load(Ordering::Relaxed)
                    {
                        api.prevent_close();
                        let _ = window.hide();
                        return;
                    }
                }
            }
            // The main window plays the music, so closing it quits the app, mini player included.
            if window.label() == "main" && matches!(event, WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .build(tauri::generate_context!())
        .expect("error while starting the Looptone app")
        .run(|_app, _event| {
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = _event {
                updates::install(_app, false);
            }
        });
}

/// On a laptop with two graphics cards, WebView2 runs on the slow one, which also draws the screen.
/// Karaoke's model keeps that one so busy that every window stutters, and Windows ignores the page's
/// own wish for the fast one (WebGPU's `powerPreference`). WebView2 adds this variable to the
/// arguments each window gives it, so it must be set before the first window opens.
#[cfg(windows)]
fn use_fast_graphics_card() {
    const ARGUMENTS: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
    let given = std::env::var(ARGUMENTS).unwrap_or_default();
    std::env::set_var(ARGUMENTS, format!("{given} --force_high_performance_gpu"));
}

/// Start the server and show its page in the main window, or why it can't start.
fn show_server(app: &AppHandle, port: u16) {
    let page = start_server(app, port).unwrap_or_else(|message| error_page(&message));
    if let Err(e) = show(app, page) {
        eprintln!("Looptone: can't show the main window's page: {e}");
    }
}

#[cfg(desktop)]
fn show(app: &AppHandle, page: Url) -> tauri::Result<()> {
    match app.get_webview_window("main") {
        Some(main) => main.navigate(page),
        None => Ok(()),
    }
}

/// A phone's main window opens on `page` itself (tauri.android.conf.json makes none before it).
/// Android loads a window's first page late, so one shown until the server is ready could replace
/// the server's page and stay. The Back button could return to it too. The phone
/// keeps its splash screen until `page` says that it shows (Splash.kt).
#[cfg(mobile)]
fn show(app: &AppHandle, page: Url) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(page)).build()?;
    Ok(())
}

/// Open the mini player, or bring it forward if it is already open. The UI calls this through
/// `window.__TAURI_INTERNALS__.invoke("open_mini_player")`; capabilities/default.json allows it.
/// Async, because creating a window from a synchronous command deadlocks on Windows.
#[cfg(desktop)]
#[tauri::command]
async fn open_mini_player(app: AppHandle, server: State<'_, Server>) -> Result<(), String> {
    let url = server.url.join("mini").map_err(|e| e.to_string())?;
    let handle = app.clone();
    // Create / show the window on the main thread for reliable WebView2 behavior on Windows.
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    app.run_on_main_thread(move || {
        let res = (|| -> Result<(), String> {
            if let Some(mini) = handle.get_webview_window("mini") {
                mini.unminimize().map_err(|e| e.to_string())?;
                mini.show().map_err(|e| e.to_string())?;
                mini.set_focus().map_err(|e| e.to_string())?;
                return Ok(());
            }
            const MINI_W: f64 = 380.0;
            const MINI_H: f64 = 112.0;
            let mut builder = WebviewWindowBuilder::new(&handle, "mini", WebviewUrl::External(url))
                .title("Melodelli")
                .inner_size(MINI_W, MINI_H)
                .min_inner_size(320.0, 96.0)
                .resizable(true)
                .maximizable(false)
                .always_on_top(true)
                .visible(true)
                .focused(true)
                .disable_drag_drop_handler();

            // Place the mini player in the bottom-right corner of the same monitor as the main window.
            let positioned = handle
                .get_webview_window("main")
                .and_then(|m| m.current_monitor().ok().flatten())
                .map(|mon| {
                    let scale = mon.scale_factor();
                    let pos = mon.position();
                    let size = mon.size();
                    let mon_x = pos.x as f64 / scale;
                    let mon_y = pos.y as f64 / scale;
                    let mon_w = size.width as f64 / scale;
                    let mon_h = size.height as f64 / scale;
                    let x = (mon_x + mon_w - MINI_W - 20.0).max(mon_x);
                    let y = (mon_y + mon_h - MINI_H - 64.0).max(mon_y);
                    (x, y)
                });
            if let Some((x, y)) = positioned {
                builder = builder.position(x, y);
            } else {
                builder = builder.center();
            }

            let win = builder.build().map_err(|e| {
                eprintln!("Melodelli: failed to build mini player window: {e}");
                e.to_string()
            })?;
            let _ = win.show();
            let _ = win.set_focus();
            Ok(())
        })();
        let _ = tx.send(res);
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}

/// Cycle or set the floating mini-player shape (`strip`, `card`, `square`, `lyrics`) matching 1-wave.
#[cfg(desktop)]
#[tauri::command]
async fn resize_mini_player(app: AppHandle, shape: String) -> Result<(), String> {
    let Some(mini) = app.get_webview_window("mini") else {
        return Ok(());
    };
    let (w, h) = match shape.as_str() {
        "card" => (440.0, 210.0),
        "square" => (340.0, 340.0),
        "lyrics" => (360.0, 560.0),
        _ => (380.0, 96.0),
    };
    mini.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())
}

/// Toggle whether closing the main window hides to system tray.
#[cfg(desktop)]
#[tauri::command]
fn set_minimize_to_tray(tray: State<'_, TraySettings>, enabled: bool) {
    tray.minimize_to_tray.store(enabled, Ordering::Relaxed);
}

/// Open a native OS folder picker dialog and return the chosen folder path, or None if cancelled.
#[cfg(desktop)]
#[tauri::command]
async fn pick_folder() -> Result<Option<String>, String> {
    async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'Choose a music folder for Melodelli'
$dlg.ShowNewFolderButton = $true
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.Write($dlg.SelectedPath)
}
"#;
            let out = std::process::Command::new("powershell")
                .args(["-NoProfile", "-STA", "-Command", script])
                .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
                .output()
                .map_err(|e| e.to_string())?;
            let path = String::from_utf8_lossy(&out.stdout).trim().to_owned();
            Ok((!path.is_empty()).then_some(path))
        }
        #[cfg(target_os = "macos")]
        {
            let out = std::process::Command::new("osascript")
                .args(["-e", "POSIX path of (choose folder with prompt \"Choose a music folder for Looptone\")"])
                .output()
                .map_err(|e| e.to_string())?;
            let path = String::from_utf8_lossy(&out.stdout).trim().to_owned();
            Ok((out.status.success() && !path.is_empty()).then_some(path))
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let out = std::process::Command::new("zenity")
                .args(["--file-selection", "--directory", "--title=Choose a music folder"])
                .output()
                .map_err(|e| e.to_string())?;
            let path = String::from_utf8_lossy(&out.stdout).trim().to_owned();
            Ok((out.status.success() && !path.is_empty()).then_some(path))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Set up the desktop system tray icon and menu matching 1-wave.
#[cfg(desktop)]
fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItemBuilder::with_id("open", "Open Melodelli").build(app)?;
    let mini = MenuItemBuilder::with_id("mini", "Mini Player").build(app)?;
    let play = MenuItemBuilder::with_id("play", "Play / Pause").build(app)?;
    let next = MenuItemBuilder::with_id("next", "Next").build(app)?;
    let prev = MenuItemBuilder::with_id("prev", "Previous").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&open, &mini])
        .separator()
        .items(&[&play, &next, &prev])
        .separator()
        .item(&quit)
        .build()?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Melodelli")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "mini" => {
                let handle = app.clone();
                async_runtime::spawn(async move {
                    let _ = open_mini_player(handle.clone(), handle.state::<Server>()).await;
                });
            }
            "play" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.emit("tray:play-pause", ());
                }
            }
            "next" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.emit("tray:next", ());
                }
            }
            "prev" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.emit("tray:previous", ());
                }
            }
            "quit" => {
                app.state::<TraySettings>().quitting.store(true, Ordering::Relaxed);
                app.exit(0);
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
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let _tray = builder.build(app)?;
    Ok(())
}

/// Start the server inside the app. Returns the page to show: the server's address, with its secret
/// key on a phone. The error is a message for the user.
fn start_server(app: &AppHandle, port: u16) -> Result<Url, String> {
    let listener = melodelli_server::listen(port).map_err(|_| {
        format!(
            "Port {port} is already in use, so Looptone can't start its server.\n\n\
             Close the program that uses it (a Looptone server run from source?) \
             or set MELODELLI_PORT to another port."
        )
    })?;
    #[cfg(desktop)]
    keep_log(app)?;
    let config = config(app)?;
    let mut page = app.state::<Server>().url.clone();
    if let Some(token) = &config.token {
        page.query_pairs_mut().append_pair("token", token);
    }
    let server = async_runtime::block_on(melodelli_server::Server::open(listener, config))
        .map_err(|e| format!("The Looptone server can't start: {}", e.message()))?;
    async_runtime::spawn(async {
        if let Err(e) = server.run().await {
            eprintln!("The Looptone server stopped: {}", e.message());
        }
    });
    Ok(page)
}

/// The server's settings on a computer.
#[cfg(desktop)]
fn config(app: &AppHandle) -> Result<Config, String> {
    let resources = app.path().resource_dir().map_err(|e| e.to_string())?;
    Ok(Config {
        data_dir: melodelli_server::data_dir(),
        ui_dir: resources.join("ui"),
        token: None,
        yt_dlp: yt_dlp(),
        version: app.package_info().version.to_string(),
        extra_resolver: None,
    })
}

/// The server downloads yt-dlp and keeps it up to date, unless the owner names one of their own.
#[cfg(desktop)]
fn yt_dlp() -> Source {
    match std::env::var_os("MELODELLI_YTDLP") {
        Some(_) => Source::Given(Box::pin(async { Ok(Program::from_env()) })),
        None => Source::Own,
    }
}

/// Keep what the app and its server print in a file. A program with a window has nowhere else to
/// print. On a phone it goes to Android's own log.
#[cfg(desktop)]
fn keep_log(app: &AppHandle) -> Result<(), String> {
    let folder = app.path().app_log_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let log = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(folder.join("server.log"))
        .map_err(|e| e.to_string())?;
    print_to(log);
    Ok(())
}

#[cfg(all(desktop, windows))]
fn print_to(log: File) {
    use std::os::windows::io::IntoRawHandle;
    use windows_sys::Win32::System::Console::{SetStdHandle, STD_ERROR_HANDLE};
    // SAFETY: a plain Win32 call on an open file that is never closed.
    unsafe { SetStdHandle(STD_ERROR_HANDLE, log.into_raw_handle()) };
}

#[cfg(all(desktop, unix))]
fn print_to(log: File) {
    use std::os::fd::AsRawFd;
    // SAFETY: a plain system call on two open files.
    unsafe { libc::dup2(log.as_raw_fd(), libc::STDERR_FILENO) };
}

#[cfg(mobile)]
#[tauri::command]
async fn android_cast_devices(
    app: AppHandle,
) -> Result<Vec<tauri_plugin_looptone::AndroidCastDevice>, String> {
    tauri_plugin_looptone::cast_devices(&app).await
}

#[cfg(mobile)]
#[tauri::command(rename = "check_github_update")]
async fn android_check_github_update(
    app: AppHandle,
) -> Result<Option<tauri_plugin_looptone::AvailableUpdate>, String> {
    tauri_plugin_looptone::check_update(&app).await
}

#[cfg(mobile)]
#[tauri::command(rename = "download_github_update")]
async fn android_download_github_update(
    app: AppHandle,
    info: tauri_plugin_looptone::AvailableUpdate,
) -> Result<tauri_plugin_looptone::UpdateProgress, String> {
    tauri_plugin_looptone::download_update(&app, info).await
}

#[cfg(mobile)]
#[tauri::command(rename = "update_progress")]
async fn android_update_progress(
    app: AppHandle,
) -> Result<tauri_plugin_looptone::UpdateProgress, String> {
    tauri_plugin_looptone::update_progress(&app).await
}

#[cfg(mobile)]
#[tauri::command(rename = "install_github_update")]
async fn android_install_github_update(app: AppHandle, version: String) -> Result<(), String> {
    tauri_plugin_looptone::install_update(&app, version).await
}

#[cfg(mobile)]
#[tauri::command(rename = "set_update_prefs")]
fn android_set_update_prefs(_auto_check: bool, _auto_download: bool) {}

/// A page that shows `message`. A data URL, so it shows even before the bundled page has loaded.
/// Its script ends the phone's splash screen, as the UI does (apps/ui/src/player/androidMedia.ts).
fn error_page(message: &str) -> Url {
    let html = format!(
        "<!doctype html><meta charset=utf-8><title>Looptone</title>\
         <body style=\"margin:0;height:100vh;display:grid;place-items:center;background:#000;\
         color:#bbb;font:15px system-ui,sans-serif\"><p style=\"max-width:36em;padding:0 2em;\
         line-height:1.5;white-space:pre-wrap\">{}</p>\
         <script>window.LooptoneAndroid?.shown()</script>",
        escape_html(message)
    );
    let mut encoded = String::from("data:text/html;charset=utf-8,");
    for byte in html.bytes() {
        if byte.is_ascii_alphanumeric() {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    Url::parse(&encoded).expect("a percent-encoded data URL parses")
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

#[cfg(mobile)]
#[tauri::command]
async fn android_announcement(
    app: AppHandle,
    window: tauri::WebviewWindow,
    args: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Notification unavailable".into());
    }
    let action = args.get("action").and_then(|v| v.as_str()).unwrap_or("");
    if !matches!(
        action,
        "configured"
            | "permission"
            | "requestPermission"
            | "getToken"
            | "deleteToken"
            | "setConsent"
            | "consumeTap"
            | "copyTestToken"
    ) {
        return Err("Notification unavailable".into());
    }
    tauri_plugin_looptone::announcement(&app, args).await
}
