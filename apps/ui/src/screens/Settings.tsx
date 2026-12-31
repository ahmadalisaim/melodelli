import { type AudioQuality, REGIONS } from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type ReactNode, useState } from "react";
import { exportBackup, restoreBackup, saveAppSettings } from "../api";
import { InfoIcon, KaraokeIcon, SettingsIcon, SoundIcon } from "../components/Icons";
import { KaraokeSettings } from "../components/KaraokeSettings";
import { SoundSettings } from "../components/SoundSettings";
import { inAndroidApp, inDesktopApp, setMinimizeToTray } from "../platform";
import type { Player } from "../player/usePlayer";
import { queries } from "../queries";
import { type SettingsSection, useNavigation } from "../route";
import {
  ACCENTS,
  type AppFontChoice,
  loadAccent,
  loadFont,
  loadTheme,
  saveAccent,
  saveFont,
  saveTheme,
  type Theme,
} from "../storage";
import { applyAccent, applyFont, applyTheme } from "../theme";
import { AboutSettings } from "./AboutSettings";
import { IntegrationsSettings } from "./IntegrationsSettings";
import { UpdatesSettings } from "./UpdatesSettings";
import "./settings.css";

type Section = { id: SettingsSection; name: string; icon: ReactNode };

const ALL_SECTIONS: Section[] = [
  { id: "general", name: "General", icon: <SettingsIcon /> },
  { id: "sound", name: "Sound", icon: <SoundIcon /> },
  { id: "karaoke", name: "Karaoke", icon: <KaraokeIcon /> },
  {
    id: "updates",
    name: "Updates",
    icon: (
      <span aria-hidden="true" style={{ width: 20, textAlign: "center" }}>
        ↓
      </span>
    ),
  },
  { id: "about", name: "About", icon: <InfoIcon /> },
];
const SECTIONS = ALL_SECTIONS.filter((s) => !(inAndroidApp && s.id === "karaoke"));

/** Matches the phone layout in styles.css: one column, the dock at the bottom. */
const PHONE = "(max-width: 900px)";

type Props = { section: SettingsSection | undefined; player: Player };

/**
 * A list of sections beside the one open. On a phone the list is a screen of its own: a section
 * opens on top of it, and Back returns to the list.
 */
export function SettingsScreen({ section, player }: Props) {
  const navigation = useNavigation();
  const shown = section ?? SECTIONS[0]?.id ?? "general";
  const name = SECTIONS.find((s) => s.id === shown)?.name;

  const open = (id: SettingsSection) => {
    if (window.matchMedia(PHONE).matches) navigation.open({ name: "settings", section: id });
    else navigation.replace({ name: "settings", section: id });
  };

  return (
    <div className="settings" data-open={section ? "section" : "list"}>
      <nav className="settings-list" aria-label="Settings">
        <h1 className="library-title">Settings</h1>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className="nav settings-nav"
            aria-current={s.id === shown ? "page" : undefined}
            onClick={() => open(s.id)}
          >
            {s.icon}
            {s.name}
          </button>
        ))}
      </nav>
      <section className="settings-pane" aria-labelledby="settings-section-title">
        <h2 id="settings-section-title" className="settings-title">
          {name}
        </h2>
        <div className="settings-body">
          {shown === "general" && (
            <>
              <ThemeSetting />
              <AppearanceExtras />
              <RegionAndQualitySettings />
              <IntegrationsSettings />
              <BackupSettings />
              <AutoplaySetting player={player} />
            </>
          )}
          {shown === "sound" && <SoundSettings />}
          {shown === "karaoke" && <KaraokeSettings />}
          {shown === "updates" && <UpdatesSettings />}
          {shown === "about" && <AboutSettings />}
        </div>
      </section>
    </div>
  );
}

const THEMES: { id: Theme; name: string }[] = [
  { id: "dark", name: "Dark" },
  { id: "black", name: "Black (AMOLED)" },
  { id: "light", name: "Light" },
  { id: "system", name: "Match system" },
];

const FONTS: { id: AppFontChoice; name: string }[] = [
  { id: "figtree", name: "Figtree" },
  { id: "inter", name: "Inter" },
  { id: "system", name: "System" },
  { id: "serif", name: "Serif" },
  { id: "mono", name: "Mono" },
];

function AppearanceExtras() {
  const [accent, setAccent] = useState(loadAccent);
  const [font, setFont] = useState(loadFont);
  return (
    <>
      <section className="sound-section" aria-labelledby="accent-title">
        <h3 id="accent-title" className="sound-label">
          Accent color
        </h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              title={a.name}
              aria-pressed={accent === a.id}
              onClick={() => {
                setAccent(a.id);
                saveAccent(a.id);
                applyAccent(a.id);
              }}
              style={{
                width: 28,
                height: 28,
                borderRadius: "50%",
                background: a.color,
                border: accent === a.id ? "2px solid #fff" : "2px solid transparent",
                outline: accent === a.id ? "2px solid rgba(255,255,255,0.4)" : "none",
                cursor: "pointer",
              }}
            />
          ))}
        </div>
      </section>
      <section className="sound-section" aria-labelledby="font-title">
        <h3 id="font-title" className="sound-label">
          Font
        </h3>
        <fieldset className="sound-chips" aria-labelledby="font-title">
          {FONTS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={font === f.id}
              onClick={() => {
                setFont(f.id);
                saveFont(f.id);
                applyFont(f.id);
              }}
            >
              {f.name}
            </button>
          ))}
        </fieldset>
      </section>
    </>
  );
}

function RegionAndQualitySettings() {
  const qc = useQueryClient();
  const settings = useQuery(queries.appSettings());
  const data = settings.data;
  if (!data) return null;

  const update = async (patch: Partial<typeof data>) => {
    const next = { ...data, ...patch };
    qc.setQueryData(["app-settings"], next);
    await saveAppSettings(next);
    if (patch.minimizeToTray !== undefined) {
      await setMinimizeToTray(patch.minimizeToTray);
    }
  };

  return (
    <>
      <section className="sound-section" aria-labelledby="region-title">
        <h3 id="region-title" className="sound-label">
          Music region
        </h3>
        <select
          value={data.region}
          onChange={(e) => void update({ region: e.target.value })}
          style={{
            padding: "8px 12px",
            borderRadius: 10,
            border: "1px solid var(--border, rgba(255,255,255,0.14))",
            background: "var(--surface, #1f1f1f)",
            color: "inherit",
            maxWidth: 260,
          }}
        >
          {REGIONS.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name} ({r.code})
            </option>
          ))}
        </select>
        <p className="hint">Used for YouTube Music charts, Home shelves, and regional discovery.</p>
      </section>

      <section className="sound-section" aria-labelledby="quality-title">
        <h3 id="quality-title" className="sound-label">
          Streaming quality
        </h3>
        <fieldset className="sound-chips" aria-labelledby="quality-title">
          {(["best", "balanced", "saver"] as AudioQuality[]).map((q) => (
            <button
              key={q}
              type="button"
              aria-pressed={data.quality === q}
              onClick={() => void update({ quality: q })}
            >
              {q === "best"
                ? "Best (Opus/Hi-Res)"
                : q === "balanced"
                  ? "Balanced (~128k)"
                  : "Data saver"}
            </button>
          ))}
        </fieldset>
      </section>

      {inDesktopApp && (
        <button
          type="button"
          className="autoplay-toggle settings-toggle"
          aria-pressed={data.minimizeToTray}
          onClick={() => void update({ minimizeToTray: !data.minimizeToTray })}
        >
          <span className="track-text">
            <span className="sound-label">Minimize to system tray</span>
            <span className="hint">Keep music playing in the tray when closing the window</span>
          </span>
          <span className="switch" />
        </button>
      )}
    </>
  );
}

function BackupSettings() {
  const [msg, setMsg] = useState<string | null>(null);

  const onExport = async () => {
    try {
      const bundle = await exportBackup();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `looptone-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg("Backup exported.");
    } catch {
      setMsg("Could not export backup.");
    }
  };

  const onRestore = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await restoreBackup(parsed);
      setMsg(
        `Restored ${res.likesAdded} likes, ${res.playlistsAdded} playlists, ${res.radioAdded} radio stations.`,
      );
    } catch {
      setMsg("Invalid backup file.");
    } finally {
      e.target.value = "";
    }
  };

  return (
    <section className="sound-section" aria-labelledby="backup-title">
      <h3 id="backup-title" className="sound-label">
        Backup &amp; restore
      </h3>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="quiet-pill" onClick={() => void onExport()}>
          Export JSON backup
        </button>
        <label className="quiet-pill" style={{ cursor: "pointer" }}>
          Import backup (JSON)
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => void onRestore(e)}
            hidden
          />
        </label>
      </div>
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}

function ThemeSetting() {
  const [theme, setTheme] = useState(loadTheme);
  const pick = (next: Theme) => {
    setTheme(next);
    saveTheme(next);
    applyTheme(next);
  };
  return (
    <section className="sound-section" aria-labelledby="theme-title">
      <h3 id="theme-title" className="sound-label">
        Theme
      </h3>
      <fieldset className="sound-chips" aria-labelledby="theme-title">
        {THEMES.map((t) => (
          <button key={t.id} type="button" aria-pressed={theme === t.id} onClick={() => pick(t.id)}>
            {t.name}
          </button>
        ))}
      </fieldset>
      <p className="hint">Match system follows your device's light or dark setting.</p>
    </section>
  );
}

function AutoplaySetting({ player }: { player: Player }) {
  const autoplay = player.state.queue.autoplay;
  return (
    <button
      type="button"
      className="autoplay-toggle settings-toggle"
      aria-pressed={autoplay}
      onClick={() => player.dispatch({ type: "autoplay", on: !autoplay })}
    >
      <span className="track-text">
        <span className="sound-label">Autoplay</span>
        <span className="hint">Plays similar songs when your queue ends</span>
      </span>
      <span className="switch" />
    </button>
  );
}
