import { type AudioQuality, REGIONS } from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { saveAppSettings } from "../api";
import { FindBox } from "../components/FindBox";
import {
  CarIcon,
  CloseIcon,
  DownloadIcon,
  InfoIcon,
  KaraokeIcon,
  LockIcon,
  ServerIcon,
  SettingsIcon,
  SoundIcon,
  UpdateIcon,
} from "../components/Icons";
import { KaraokeSettings } from "../components/KaraokeSettings";
import { Select } from "../components/Select";
import { SoundSettings } from "../components/SoundSettings";
import { inAndroidApp, inDesktopApp, setMinimizeToTray } from "../platform";
import type { Player } from "../player/usePlayer";
import { queries } from "../queries";
import { type SettingsSection, useNavigation } from "../route";
import {
  ACCENTS,
  type AppFontChoice,
  type BackgroundTintStyle,
  loadAccent,
  loadBackgroundTint,
  loadBackgroundTintStyle,
  loadFont,
  loadTheme,
  saveAccent,
  saveBackgroundTint,
  saveBackgroundTintStyle,
  saveFont,
  saveTheme,
  type Theme,
} from "../storage";
import {
  applyAccent,
  applyBackgroundTint,
  applyBackgroundTintStyle,
  applyFont,
  applyTheme,
} from "../theme";
import { AboutSettings } from "./AboutSettings";
import { BackupSettings } from "./BackupSettings";
import { DownloadsSettings } from "./DownloadsSettings";
import { IntegrationsSettings } from "./IntegrationsSettings";
import { MelodelliSettings } from "./MelodelliSettings";
import { NetworkSettings } from "./NetworkSettings";
import { matchesSetting } from "./settingsSearch";
import { UpdatesSettings } from "./UpdatesSettings";
import "./settings.css";

type Section = { id: SettingsSection; name: string; icon: ReactNode };

const ALL_SECTIONS: Section[] = [
  {
    id: "melodelli",
    name: "Melodelli",
    icon: <img className="settings-brand-icon" src="/favicon.svg" alt="" width={24} height={24} />,
  },
  { id: "general", name: "General", icon: <SettingsIcon /> },
  { id: "sound", name: "Sound", icon: <SoundIcon /> },
  { id: "car", name: "In the car", icon: <CarIcon /> },
  { id: "karaoke", name: "Karaoke", icon: <KaraokeIcon /> },
  { id: "downloads", name: "Downloads", icon: <DownloadIcon /> },
  { id: "network", name: "Network", icon: <ServerIcon /> },
  { id: "backup", name: "Backup and privacy", icon: <LockIcon /> },
  { id: "updates", name: "Updates", icon: <UpdateIcon /> },
  { id: "about", name: "About", icon: <InfoIcon /> },
];
const SECTIONS = ALL_SECTIONS.filter(
  (s) => !(inAndroidApp && s.id === "karaoke") && (inAndroidApp || s.id !== "car"),
);
const CarSettings = lazy(() =>
  import("./CarSettings").then(({ CarSettings }) => ({ default: CarSettings })),
);

/** Matches the phone layout in styles.css: one column, the dock at the bottom. */
const PHONE = "(max-width: 900px)";

type Props = { section: SettingsSection | undefined; player: Player };

/**
 * A list of sections beside the one open. On a phone the list is a screen of its own: a section
 * opens on top of it, and Back returns to the list.
 */
export function SettingsScreen({ section, player }: Props) {
  const navigation = useNavigation();
  const carUnavailable = section === "car" && !inAndroidApp;
  const availableSection = carUnavailable ? undefined : section;
  // The new brand entry is first in the navigation; General remains the initial settings pane.
  const shown = availableSection ?? "general";
  const [query, setQuery] = useState("");
  const [theme, setTheme] = useState(loadTheme);
  const search = useRef<HTMLDivElement>(null);
  const filtered = SECTIONS.filter((entry) =>
    matchesSetting(entry.id, entry.name, query, inDesktopApp),
  );
  const clear = () => {
    setQuery("");
    search.current?.querySelector("input")?.focus();
  };
  useEffect(() => {
    if (carUnavailable) navigation.replace({ name: "settings" });
  }, [carUnavailable, navigation]);
  const name = SECTIONS.find((s) => s.id === shown)?.name;

  const open = (id: SettingsSection) => {
    if (window.matchMedia(PHONE).matches) navigation.open({ name: "settings", section: id });
    else navigation.replace({ name: "settings", section: id });
  };

  return (
    <div className="settings" data-open={availableSection ? "section" : "list"}>
      <nav className="settings-list" aria-label="Settings">
        <h1 className="library-title">Settings</h1>
        <div className="settings-search" ref={search}>
          <FindBox id="find-settings" label="Search settings" value={query} onChange={setQuery} />
          {query && (
            <button
              type="button"
              className="settings-search-clear"
              aria-label="Clear settings search"
              onClick={clear}
            >
              <CloseIcon />
            </button>
          )}
        </div>
        <span className="sr-only" role="status">
          {query.trim() ? `${filtered.length} matching settings sections` : ""}
        </span>
        {query.trim() && filtered.length === 0 && (
          <p className="muted settings-no-results">No matching settings. Try another search.</p>
        )}
        {filtered.map((s) => (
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
              <ThemeSetting theme={theme} onThemeChange={setTheme} />
              <AppearanceExtras theme={theme} />
              <RegionAndQualitySettings />
              <IntegrationsSettings />
              <AutoplaySetting player={player} />
            </>
          )}
          {shown === "sound" && <SoundSettings />}
          {inAndroidApp && shown === "car" && (
            <Suspense
              fallback={
                <p role="status" className="hint">
                  Loading car settings…
                </p>
              }
            >
              <CarSettings />
            </Suspense>
          )}
          {shown === "karaoke" && <KaraokeSettings />}
          {shown === "downloads" && <DownloadsSettings />}
          {shown === "network" && <NetworkSettings />}
          {shown === "backup" && <BackupSettings />}
          {shown === "updates" && <UpdatesSettings />}
          {shown === "melodelli" && <MelodelliSettings onAbout={() => open("about")} />}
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

function AppearanceExtras({ theme }: { theme: Theme }) {
  const [accent, setAccent] = useState(loadAccent);
  const [font, setFont] = useState(loadFont);
  const [tint, setTint] = useState(loadBackgroundTint);
  const [tintStyle, setTintStyle] = useState(loadBackgroundTintStyle);
  const tintAvailable = theme === "dark" || theme === "system";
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
      <button
        type="button"
        className="autoplay-toggle settings-toggle background-tint-toggle"
        role="switch"
        aria-checked={tint}
        aria-labelledby="background-tint-title"
        aria-describedby="background-tint-hint"
        disabled={!tintAvailable}
        onClick={() => {
          const next = !tint;
          setTint(next);
          saveBackgroundTint(next);
          applyBackgroundTint(next);
        }}
      >
        <span className="track-text">
          <span id="background-tint-title" className="sound-label">
            Tint background with accent color
          </span>
          <span className="hint" id="background-tint-hint">
            {tintAvailable
              ? "Tint dark surfaces with your accent or choose the classic warm palette. Light and AMOLED stay unchanged."
              : "Available in Dark or Match system when the device is dark. Your preference is saved."}
          </span>
        </span>
        <span className="switch" aria-hidden="true" />
      </button>
      {tintAvailable && tint && (
        <section className="sound-section tint-style-setting" aria-labelledby="tint-style-title">
          <h3 id="tint-style-title" className="sound-label">
            Tint style
          </h3>
          <fieldset className="sound-chips" aria-labelledby="tint-style-title">
            {(
              [
                ["accent", "Follow accent"],
                ["classic", "Classic warm"],
              ] as const
            ).map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={tintStyle === id}
                onClick={() => {
                  const next: BackgroundTintStyle = id;
                  setTintStyle(next);
                  saveBackgroundTintStyle(next);
                  applyBackgroundTintStyle(next);
                }}
              >
                {label}
              </button>
            ))}
          </fieldset>
          <p className="hint">
            {tintStyle === "classic"
              ? "Original warm dark background. Your accent still colors controls."
              : "Dark surfaces follow your selected accent."}
          </p>
        </section>
      )}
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
        <Select
          value={data.region}
          ariaLabelledBy="region-title"
          width={240}
          options={REGIONS.map((r) => ({ value: r.code, label: `${r.name} (${r.code})` }))}
          onChange={(region) => void update({ region })}
        />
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

function ThemeSetting({
  theme,
  onThemeChange,
}: {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  const pick = (next: Theme) => {
    onThemeChange(next);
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
