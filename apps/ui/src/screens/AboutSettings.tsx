import type { YtDlpStatus } from "@looptone/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { updateYtDlp } from "../api";
import {
  type AvailableUpdate,
  checkGithubUpdate,
  downloadGithubUpdate,
  getUpdateProgress,
  inDesktopApp,
  installGithubUpdate,
  restartToUpdate,
  setUpdatePrefs,
  type UpdateProgress,
} from "../platform";
import { queries } from "../queries";
import {
  loadAutoCheckUpdates,
  loadAutoDownloadUpdates,
  saveAutoCheckUpdates,
  saveAutoDownloadUpdates,
} from "../storage";

function fmtMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Settings › About: version, auto-update toggles, live download progress, library folder, yt-dlp, and license. */
export function AboutSettings() {
  const about = useQuery(queries.about());
  const update = useQuery(queries.appUpdate()).data;
  const [autoCheck, setAutoCheck] = useState(loadAutoCheckUpdates);
  const [autoDownload, setAutoDownload] = useState(loadAutoDownloadUpdates);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [ghState, setGhState] = useState<
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "latest" }
    | { kind: "available"; info: AvailableUpdate }
    | { kind: "downloading"; info: AvailableUpdate }
    | { kind: "ready"; info: AvailableUpdate }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  // Sync saved preferences to the desktop updater on mount.
  useEffect(() => {
    if (inDesktopApp) void setUpdatePrefs(autoCheck, autoDownload);
  }, [autoCheck, autoDownload]);

  // Poll live download progress (speed / ETA / bytes) while downloading or verifying.
  useEffect(() => {
    if (!inDesktopApp) return;
    if (ghState.kind !== "downloading" && progress?.state !== "downloading") return;
    const timer = window.setInterval(() => {
      getUpdateProgress()
        .then((p) => {
          if (p) setProgress(p);
        })
        .catch(() => {});
    }, 300);
    return () => window.clearInterval(timer);
  }, [ghState.kind, progress?.state]);

  const toggleAutoCheck = () => {
    const next = !autoCheck;
    setAutoCheck(next);
    saveAutoCheckUpdates(next);
    void setUpdatePrefs(next, autoDownload);
  };

  const toggleAutoDownload = () => {
    const next = !autoDownload;
    setAutoDownload(next);
    saveAutoDownloadUpdates(next);
    void setUpdatePrefs(autoCheck, next);
  };

  const checkNow = async () => {
    setGhState({ kind: "checking" });
    try {
      const found = await checkGithubUpdate();
      setGhState(found ? { kind: "available", info: found } : { kind: "latest" });
    } catch (e) {
      setGhState({
        kind: "error",
        message: typeof e === "string" ? e : "Could not check for updates.",
      });
    }
  };

  const downloadNow = async (info: AvailableUpdate) => {
    setGhState({ kind: "downloading", info });
    try {
      const p = await downloadGithubUpdate(info);
      if (p) setProgress(p);
      setGhState({ kind: "ready", info });
    } catch (e) {
      setGhState({
        kind: "error",
        message: typeof e === "string" ? e : "Download failed.",
      });
    }
  };

  const installNow = async (info: AvailableUpdate) => {
    try {
      await installGithubUpdate(info);
    } catch (e) {
      setGhState({
        kind: "error",
        message: typeof e === "string" ? e : "Install failed.",
      });
    }
  };

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
      : 0;

  return (
    <>
      <div className="settings-row">
        <span className="track-text">
          <span className="sound-label">Melodelli</span>
          <span className="hint">
            {about.data ? `Version ${about.data.version}` : about.isError ? "Version unknown" : "…"}
          </span>
          {update && (
            <span className="hint">
              Version {update} is ready. It installs when you close Melodelli.
            </span>
          )}
          {ghState.kind === "latest" && (
            <span className="hint">You have the latest version.</span>
          )}
          {ghState.kind === "available" && (
            <span className="hint">Version {ghState.info.version} is available!</span>
          )}
          {ghState.kind === "downloading" && progress && (
            <span className="hint">
              {progress.state === "verifying"
                ? "Verifying SHA-256 checksum…"
                : `Downloading ${fmtMb(progress.downloaded)} / ${fmtMb(progress.total)} (${pct}%) · ${(
                    progress.speedBps /
                    (1024 * 1024)
                  ).toFixed(1)} MB/s${progress.etaS > 0 ? ` · ${progress.etaS}s left` : ""}`}
            </span>
          )}
          {ghState.kind === "ready" && (
            <span className="hint">
              Version {ghState.info.version} is downloaded
              {progress?.verified ? " and SHA-256 verified" : ""}. Ready to install.
            </span>
          )}
          {ghState.kind === "error" && (
            <span className="settings-error" role="alert">
              {ghState.message}
            </span>
          )}
          {ghState.kind === "downloading" && (
            <div
              style={{
                marginTop: 6,
                height: 6,
                width: "100%",
                maxWidth: 320,
                borderRadius: 999,
                background: "rgba(255,255,255,0.12)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${pct}%`,
                  background: "var(--accent, #ff557d)",
                  transition: "width 200ms linear",
                }}
              />
            </div>
          )}
        </span>
        {update ? (
          <button type="button" className="ghost-btn done-btn" onClick={restartToUpdate}>
            Restart now
          </button>
        ) : inDesktopApp && ghState.kind === "ready" ? (
          <button
            type="button"
            className="white-pill"
            onClick={() => void installNow(ghState.info)}
          >
            Install &amp; restart
          </button>
        ) : inDesktopApp && ghState.kind === "available" ? (
          <button
            type="button"
            className="white-pill"
            onClick={() => void downloadNow(ghState.info)}
          >
            Download {ghState.info.version}
          </button>
        ) : inDesktopApp ? (
          <button
            type="button"
            className="ghost-btn done-btn"
            disabled={ghState.kind === "checking" || ghState.kind === "downloading"}
            onClick={() => void checkNow()}
          >
            {ghState.kind === "checking"
              ? "Checking…"
              : ghState.kind === "downloading"
                ? `${pct}%`
                : "Check for updates"}
          </button>
        ) : null}
      </div>

      {inDesktopApp && (
        <>
          <button
            type="button"
            className="autoplay-toggle settings-toggle"
            aria-pressed={autoCheck}
            onClick={toggleAutoCheck}
          >
            <span className="track-text">
              <span className="sound-label">Check for updates automatically</span>
              <span className="hint">Look for new Melodelli releases when the app starts</span>
            </span>
          </button>
          <button
            type="button"
            className="autoplay-toggle settings-toggle"
            aria-pressed={autoDownload}
            onClick={toggleAutoDownload}
          >
            <span className="track-text">
              <span className="sound-label">Download updates in background</span>
              <span className="hint">
                Automatically download &amp; verify new updates so they are ready to install
              </span>
            </span>
          </button>
        </>
      )}

      <div className="settings-row">
        <span className="track-text">
          <span className="sound-label">Library folder</span>
          <span className="settings-path">{about.data?.dataDir ?? "…"}</span>
          <span className="hint">Your likes, playlists, history and downloads are kept here.</span>
        </span>
      </div>
      <YtDlpRow />
      <div className="settings-row">
        <span className="track-text">
          <span className="sound-label">License</span>
          <span className="hint">Melodelli is free software under the AGPL-3.0 license.</span>
        </span>
      </div>
    </>
  );
}

type Update = { state: "idle" } | { state: "running" } | { state: "failed"; message: string };

/**
 * yt-dlp is the backup for finding and playing songs, and YouTube changes break old copies. The
 * desktop app keeps its own up to date; the owner's can be updated here.
 */
function YtDlpRow() {
  const client = useQueryClient();
  const status = useQuery(queries.ytDlp());
  const [update, setUpdate] = useState<Update>({ state: "idle" });
  const [updatedTo, setUpdatedTo] = useState<string | null>(null);

  const run = async () => {
    setUpdate({ state: "running" });
    try {
      const result = await updateYtDlp();
      client.setQueryData<YtDlpStatus>(queries.ytDlp().queryKey, result.status);
      if (result.ok) {
        setUpdate({ state: "idle" });
        setUpdatedTo(result.status.version);
      } else setUpdate({ state: "failed", message: result.message });
    } catch {
      setUpdate({ state: "failed", message: "Couldn't reach the Looptone server." });
    }
  };

  const s = status.data;
  const line = !s
    ? status.isError
      ? "Couldn't check yt-dlp."
      : "Checking…"
    : !s.version
      ? s.managed
        ? "Not here yet. Looptone downloads it by itself."
        : "yt-dlp isn't installed, so some songs can't play. Install it, then restart Looptone."
      : updatedTo && updatedTo === s.version
        ? `Updated to version ${s.version}.`
        : s.outdated
          ? s.latest
            ? `Version ${s.version}. Version ${s.latest} is out.`
            : `Version ${s.version} is over 90 days old.`
          : `Version ${s.version}, up to date.`;

  return (
    <div className="settings-row">
      <span className="track-text">
        <span className="sound-label">yt-dlp</span>
        <span className="hint">{line}</span>
        <span className="hint">
          {s?.managed
            ? "The backup for finding and playing songs. It updates by itself."
            : "The backup for finding and playing songs. YouTube changes often, so keep it up to date."}
        </span>
        {update.state === "failed" && (
          <span className="settings-error" role="alert">
            Couldn't update: {update.message}
          </span>
        )}
      </span>
      {s?.version && s.outdated && (
        <button
          type="button"
          className="ghost-btn done-btn"
          aria-busy={update.state === "running"}
          onClick={update.state === "running" ? undefined : run}
        >
          {update.state === "running" ? "Updating…" : "Update"}
        </button>
      )}
    </div>
  );
}
