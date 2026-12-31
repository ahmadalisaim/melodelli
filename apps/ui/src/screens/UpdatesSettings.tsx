import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  type AvailableUpdate,
  checkGithubUpdate,
  downloadGithubUpdate,
  getUpdateProgress,
  inAndroidApp,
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

/** Settings › Updates: uses the app's native toggle style for zero extra overhead. */
export function UpdatesSettings() {
  const about = useQuery(queries.about());
  const signedUpdate = useQuery(queries.appUpdate()).data;
  const [autoCheck, setAutoCheck] = useState(loadAutoCheckUpdates);
  const [autoDownload, setAutoDownload] = useState(loadAutoDownloadUpdates);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "latest" }
    | { kind: "available"; info: AvailableUpdate }
    | { kind: "downloading"; info: AvailableUpdate }
    | { kind: "ready"; info: AvailableUpdate }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const canUpdate = inDesktopApp || inAndroidApp;

  useEffect(() => {
    if (canUpdate) void setUpdatePrefs(autoCheck, autoDownload);
  }, [canUpdate, autoCheck, autoDownload]);

  useEffect(() => {
    if (!canUpdate) return;
    if (state.kind !== "downloading" && progress?.state !== "downloading") return;
    const timer = window.setInterval(() => {
      getUpdateProgress()
        .then((p) => p && setProgress(p))
        .catch(() => {});
    }, 300);
    return () => window.clearInterval(timer);
  }, [canUpdate, state.kind, progress?.state]);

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
    setState({ kind: "checking" });
    try {
      const found = await checkGithubUpdate();
      setState(found ? { kind: "available", info: found } : { kind: "latest" });
    } catch (e) {
      setState({
        kind: "error",
        message: typeof e === "string" ? e : "Could not check for updates.",
      });
    }
  };

  const downloadNow = async (info: AvailableUpdate) => {
    setState({ kind: "downloading", info });
    try {
      const p = await downloadGithubUpdate(info);
      if (p) setProgress(p);
      setState({ kind: "ready", info });
    } catch (e) {
      setState({ kind: "error", message: typeof e === "string" ? e : "Download failed." });
    }
  };

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
      : 0;

  const statusLine = signedUpdate
    ? `Version ${signedUpdate} is ready to install.`
    : state.kind === "checking"
      ? "Checking GitHub Releases…"
      : state.kind === "latest"
        ? "You have the latest version."
        : state.kind === "available"
          ? `Version ${state.info.version} is available.`
          : state.kind === "downloading" && progress
            ? progress.state === "verifying"
              ? "Verifying SHA-256 checksum…"
              : `Downloading ${fmtMb(progress.downloaded)} / ${fmtMb(progress.total)} (${pct}%) · ${(
                  progress.speedBps / (1024 * 1024)
                ).toFixed(1)} MB/s${progress.etaS > 0 ? ` · ${progress.etaS}s left` : ""}`
            : state.kind === "ready"
              ? `Version ${state.info.version} is ready${progress?.verified ? " (SHA-256 verified)" : ""}.`
              : state.kind === "error"
                ? state.message
                : about.data
                  ? `Current version ${about.data.version}`
                  : "Check for new versions";

  return (
    <>
      <div className="settings-row">
        <span className="track-text">
          <span className="sound-label">Check now</span>
          <span className={state.kind === "error" ? "settings-error" : "hint"}>{statusLine}</span>
          {state.kind === "downloading" && (
            <progress
              value={pct}
              max={100}
              style={{ width: "100%", maxWidth: 320, marginTop: 6 }}
            />
          )}
        </span>
        {signedUpdate ? (
          <button type="button" className="white-pill" onClick={restartToUpdate}>
            Restart now
          </button>
        ) : state.kind === "ready" ? (
          <button
            type="button"
            className="white-pill"
            onClick={() => void installGithubUpdate(state.info)}
          >
            Install
          </button>
        ) : state.kind === "available" ? (
          <button type="button" className="white-pill" onClick={() => void downloadNow(state.info)}>
            Download
          </button>
        ) : (
          <button
            type="button"
            className="ghost-btn done-btn"
            disabled={!canUpdate || state.kind === "checking" || state.kind === "downloading"}
            onClick={() => void checkNow()}
          >
            {state.kind === "checking"
              ? "Checking…"
              : state.kind === "downloading"
                ? `${pct}%`
                : "Check now"}
          </button>
        )}
      </div>

      <button
        type="button"
        className="autoplay-toggle settings-toggle"
        aria-pressed={autoCheck}
        onClick={toggleAutoCheck}
      >
        <span className="track-text">
          <span className="sound-label">Check for updates automatically</span>
          <span className="hint">At the start and every few hours</span>
        </span>
        <span className="switch" />
      </button>

      <button
        type="button"
        className="autoplay-toggle settings-toggle"
        aria-pressed={autoDownload}
        onClick={toggleAutoDownload}
      >
        <span className="track-text">
          <span className="sound-label">Download in the background</span>
          <span className="hint">You only have to choose Install</span>
        </span>
        <span className="switch" />
      </button>

      <p className="hint">Every file is checked before it is installed, and your library stays.</p>
    </>
  );
}
