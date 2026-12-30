import type { YtDlpStatus } from "@looptone/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { updateYtDlp } from "../api";
import {
  type AvailableUpdate,
  checkGithubUpdate,
  inDesktopApp,
  installGithubUpdate,
  restartToUpdate,
} from "../platform";
import { queries } from "../queries";

/** Settings › About: the version, automatic updates, library folder, yt-dlp, and the license. */
export function AboutSettings() {
  const about = useQuery(queries.about());
  const update = useQuery(queries.appUpdate()).data;
  const [ghState, setGhState] = useState<
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "latest" }
    | { kind: "available"; info: AvailableUpdate }
    | { kind: "installing" }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const checkNow = async () => {
    setGhState({ kind: "checking" });
    try {
      const found = await checkGithubUpdate();
      setGhState(found ? { kind: "available", info: found } : { kind: "latest" });
    } catch (e) {
      setGhState({
        kind: "error",
        message: typeof e === "string" ? e : "Could not check GitHub Releases.",
      });
    }
  };

  const installNow = async (info: AvailableUpdate) => {
    setGhState({ kind: "installing" });
    try {
      await installGithubUpdate(info.downloadUrl);
    } catch (e) {
      setGhState({
        kind: "error",
        message: typeof e === "string" ? e : "Update failed.",
      });
    }
  };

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
            <span className="hint">You are on the latest version.</span>
          )}
          {ghState.kind === "available" && (
            <span className="hint">Version {ghState.info.version} is available!</span>
          )}
          {ghState.kind === "installing" && (
            <span className="hint">Downloading and installing update…</span>
          )}
          {ghState.kind === "error" && (
            <span className="settings-error" role="alert">
              {ghState.message}
            </span>
          )}
        </span>
        {update ? (
          <button type="button" className="ghost-btn done-btn" onClick={restartToUpdate}>
            Restart now
          </button>
        ) : inDesktopApp && ghState.kind === "available" ? (
          <button
            type="button"
            className="white-pill"
            onClick={() => void installNow(ghState.info)}
          >
            Update to {ghState.info.version}
          </button>
        ) : inDesktopApp ? (
          <button
            type="button"
            className="ghost-btn done-btn"
            disabled={ghState.kind === "checking" || ghState.kind === "installing"}
            onClick={() => void checkNow()}
          >
            {ghState.kind === "checking" ? "Checking…" : "Check for updates"}
          </button>
        ) : null}
      </div>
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
