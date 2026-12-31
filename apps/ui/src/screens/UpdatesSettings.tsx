import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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

/** Visual pill toggle switch matching the desired Settings design. */
function Switch({
  checked,
  label,
  hint,
  onToggle,
}: {
  checked: boolean;
  label: string;
  hint: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        width: "100%",
        padding: "14px 16px",
        border: "none",
        background: "transparent",
        color: "inherit",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span style={{ display: "grid", gap: 2 }}>
        <span style={{ fontWeight: 600, fontSize: 14.5 }}>{label}</span>
        <span style={{ opacity: 0.65, fontSize: 12.5 }}>{hint}</span>
      </span>
      <span
        aria-hidden="true"
        style={{
          position: "relative",
          width: 48,
          height: 28,
          borderRadius: 999,
          flexShrink: 0,
          background: checked ? "var(--accent, #b0269c)" : "rgba(255,255,255,0.18)",
          transition: "background 160ms ease",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 3,
            left: checked ? 23 : 3,
            width: 22,
            height: 22,
            borderRadius: "50%",
            background: "#fff",
            display: "grid",
            placeItems: "center",
            color: checked ? "var(--accent, #b0269c)" : "transparent",
            fontSize: 13,
            fontWeight: 800,
            transition: "left 160ms ease",
          }}
        >
          ✓
        </span>
      </span>
    </button>
  );
}

/** Settings › Updates: version status, manual check, and automatic update/download toggles. */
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

  useEffect(() => {
    if (inDesktopApp) void setUpdatePrefs(autoCheck, autoDownload);
  }, [autoCheck, autoDownload]);

  useEffect(() => {
    if (!inDesktopApp) return;
    if (state.kind !== "downloading" && progress?.state !== "downloading") return;
    const timer = window.setInterval(() => {
      getUpdateProgress()
        .then((p) => p && setProgress(p))
        .catch(() => {});
    }, 300);
    return () => window.clearInterval(timer);
  }, [state.kind, progress?.state]);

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
      setState({ kind: "error", message: typeof e === "string" ? e : "Could not check for updates." });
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
                  progress.speedBps /
                  (1024 * 1024)
                ).toFixed(1)} MB/s${progress.etaS > 0 ? ` · ${progress.etaS}s left` : ""}`
            : state.kind === "ready"
              ? `Version ${state.info.version} is ready${progress?.verified ? " (SHA-256 verified)" : ""}.`
              : state.kind === "error"
                ? state.message
                : about.data
                  ? `Current version ${about.data.version}`
                  : "Check for new versions";

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p className="hint" style={{ margin: 0 }}>
        Version and automatic updates
      </p>

      <div
        style={{
          borderRadius: 16,
          border: "1px solid var(--border, rgba(255,255,255,0.12))",
          background: "var(--surface, rgba(255,255,255,0.04))",
          overflow: "hidden",
        }}
      >
        {/* Check now row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 14,
            padding: "14px 16px",
            borderBottom: "1px solid var(--border, rgba(255,255,255,0.08))",
          }}
        >
          <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
            <span style={{ fontWeight: 600, fontSize: 14.5 }}>Check now</span>
            <span
              style={{
                fontSize: 12.5,
                color: state.kind === "error" ? "#f87171" : undefined,
                opacity: state.kind === "error" ? 1 : 0.65,
              }}
            >
              {statusLine}
            </span>
            {state.kind === "downloading" && (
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
                    background: "var(--accent, #b0269c)",
                    transition: "width 200ms linear",
                  }}
                />
              </div>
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
            <button
              type="button"
              className="white-pill"
              onClick={() => void downloadNow(state.info)}
            >
              Download
            </button>
          ) : (
            <button
              type="button"
              className="ghost-btn done-btn"
              disabled={!inDesktopApp || state.kind === "checking" || state.kind === "downloading"}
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

        {/* Auto-check toggle */}
        <div style={{ borderBottom: "1px solid var(--border, rgba(255,255,255,0.08))" }}>
          <Switch
            checked={autoCheck}
            label="Check for updates automatically"
            hint="At the start and every few hours"
            onToggle={toggleAutoCheck}
          />
        </div>

        {/* Auto-download toggle */}
        <Switch
          checked={autoDownload}
          label="Download in the background"
          hint="You only have to choose Install"
          onToggle={toggleAutoDownload}
        />
      </div>

      <p className="hint" style={{ margin: 0 }}>
        Every file is checked before it is installed, and your library stays.
      </p>
    </div>
  );
}
