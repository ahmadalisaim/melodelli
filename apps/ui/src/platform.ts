// Where the page runs: in a browser, in the desktop app, or in the Android app. Both apps are Tauri
// apps, which put __TAURI_INTERNALS__ on the window; Android's webview says Android in its name.

// Not in TypeScript's DOM types.
declare global {
  interface Window {
    /** Present inside the Looptone desktop and Android apps. */
    __TAURI_INTERNALS__?: { invoke: (command: string, args?: object) => Promise<unknown> };
  }
}

const inApp = "__TAURI_INTERNALS__" in window;

/**
 * Inside the Android app. A phone has no mini player window, no file manager to show a file in,
 * no folders of music the app can scan, and karaoke isn't tried there yet.
 */
export const inAndroidApp = inApp && /Android/i.test(navigator.userAgent);

/** Inside the desktop app, where the mini player is a window of its own that the app opens. */
export const inDesktopApp = inApp && !inAndroidApp;

/** The newer Looptone the desktop app installs when it closes, or null when there is none. */
export async function readyUpdate(): Promise<string | null> {
  if (!inDesktopApp) return null;
  return ((await window.__TAURI_INTERNALS__?.invoke("ready_update")) as string | null) ?? null;
}

/** Install that newer Looptone now, and open it. */
export const restartToUpdate = () => window.__TAURI_INTERNALS__?.invoke("restart_to_update");

/** Open the native OS folder picker dialog inside the desktop app. Returns null if cancelled. */
export async function pickFolderNative(): Promise<string | null> {
  if (!inDesktopApp) return null;
  try {
    return ((await window.__TAURI_INTERNALS__?.invoke("pick_folder")) as string | null) ?? null;
  } catch {
    return null;
  }
}

export type MiniShape = "strip" | "card" | "square" | "lyrics";

/** Resize the floating desktop mini-player to one of 1-wave's compact shapes. */
export async function resizeMiniPlayer(shape: MiniShape): Promise<void> {
  if (!inDesktopApp) return;
  try {
    await window.__TAURI_INTERNALS__?.invoke("resize_mini_player", { shape });
  } catch {
    // ignore
  }
}

/** Sync the minimize-to-tray preference to the Tauri desktop shell. */
export async function setMinimizeToTray(enabled: boolean): Promise<void> {
  if (!inDesktopApp) return;
  try {
    await window.__TAURI_INTERNALS__?.invoke("set_minimize_to_tray", { enabled });
  } catch {
    // ignore
  }
}

export type AvailableUpdate = {
  version: string;
  notes: string;
  downloadUrl: string;
  assetName: string;
  sha256?: string | null;
  size: number;
};

export type UpdateProgress = {
  state: "idle" | "checking" | "available" | "downloading" | "verifying" | "ready" | "error";
  version: string;
  downloaded: number;
  total: number;
  speedBps: number;
  etaS: number;
  verified: boolean;
  message: string;
  installerPath: string;
};

/** Check GitHub Releases for a newer Melodelli installer or APK. */
export async function checkGithubUpdate(): Promise<AvailableUpdate | null> {
  if (!inDesktopApp && !inAndroidApp) return null;
  return (
    ((await window.__TAURI_INTERNALS__?.invoke("check_github_update")) as AvailableUpdate | null) ??
    null
  );
}

/** Resumable download with SHA-256 verification. */
export async function downloadGithubUpdate(info: AvailableUpdate): Promise<UpdateProgress | null> {
  if (!inDesktopApp && !inAndroidApp) return null;
  return (
    ((await window.__TAURI_INTERNALS__?.invoke("download_github_update", {
      info,
    })) as UpdateProgress | null) ?? null
  );
}

/** Poll current background update download progress (speed, ETA, bytes). */
export async function getUpdateProgress(): Promise<UpdateProgress | null> {
  if (!inDesktopApp && !inAndroidApp) return null;
  return (
    ((await window.__TAURI_INTERNALS__?.invoke("update_progress")) as UpdateProgress | null) ?? null
  );
}

/** Sync auto-check & auto-download preferences to the updater. */
export async function setUpdatePrefs(autoCheck: boolean, autoDownload: boolean): Promise<void> {
  if (!inDesktopApp && !inAndroidApp) return;
  try {
    await window.__TAURI_INTERNALS__?.invoke("set_update_prefs", { autoCheck, autoDownload });
  } catch {
    // ignore
  }
}

/** Download (if needed) and launch the latest Melodelli installer or Android APK updater. */
export async function installGithubUpdate(info: AvailableUpdate): Promise<void> {
  if (!inDesktopApp && !inAndroidApp) return;
  await window.__TAURI_INTERNALS__?.invoke("install_github_update", {
    downloadUrl: info.downloadUrl,
    version: info.version,
    sha256: info.sha256 ?? null,
    size: info.size,
  });
}
