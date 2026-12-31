import { useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, useState } from "react";
import { clearListeningHistory, exportBackup, restoreBackup } from "../api";

export function BackupSettings() {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onClearHistory = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await clearListeningHistory();
      await qc.invalidateQueries({ queryKey: ["stats"] });
      setMsg("Listening history cleared. Likes and playlists were kept.");
    } catch {
      setMsg("Could not clear listening history.");
    } finally {
      setBusy(false);
    }
  };

  const onExport = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const bundle = await exportBackup();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `melodelli-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg("Backup saved.");
    } catch {
      setMsg("Could not save backup.");
    } finally {
      setBusy(false);
    }
  };

  const onRestore = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const parsed = JSON.parse(await file.text());
      const res = await restoreBackup(parsed);
      setMsg(
        `Restored ${res.likesAdded} likes, ${res.playlistsAdded} playlists, and ${res.radioAdded} radio stations.`,
      );
    } catch {
      setMsg("Invalid backup file.");
    } finally {
      e.target.value = "";
      setBusy(false);
    }
  };

  const pillStyle = {
    padding: "7px 14px",
    borderRadius: 999,
    cursor: "pointer",
    flexShrink: 0,
  };

  return (
    <>
      <section className="sound-section">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <span className="sound-label">Clear listening history</span>
            <span className="hint">
              Reset recommendations and statistics. Keep likes and playlists.
            </span>
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={pillStyle}
            disabled={busy}
            onClick={() => void onClearHistory()}
          >
            Clear history
          </button>
        </div>
      </section>

      <section className="sound-section">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <span className="sound-label">Save a backup</span>
            <span className="hint">Likes, playlists, listening and settings in one file</span>
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={pillStyle}
            disabled={busy}
            onClick={() => void onExport()}
          >
            Save backup
          </button>
        </div>
      </section>

      <section className="sound-section">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <span className="sound-label">Restore a backup</span>
            <span className="hint">Adds to what is here and removes nothing</span>
          </span>
          <label className="btn-secondary" style={pillStyle}>
            Restore backup
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => void onRestore(e)}
              hidden
            />
          </label>
        </div>
      </section>

      {msg && <p className="hint">{msg}</p>}
    </>
  );
}
