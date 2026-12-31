import { current } from "@melodelli/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MiniPlayerControl } from "../mini/useMiniPlayer";
import { setSleep, setSound, useSleep, useSound } from "../player/soundStore";
import { useAudioState } from "../player/useAudioState";
import type { Player } from "../player/usePlayer";
import { useNavigation } from "../route";
import {
  CastIcon,
  CloseIcon,
  DiscIcon,
  InfinityIcon,
  MoonIcon,
  PipIcon,
  RadioIcon,
  StudioIcon,
  VolumeIcon,
} from "./Icons";
import { sliderFill } from "./SeekBar";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const SLEEP_STEPS = [
  { label: "Off", sleep: { kind: "off" as const } },
  { label: "15 min", minutes: 15 },
  { label: "30 min", minutes: 30 },
  { label: "45 min", minutes: 45 },
  { label: "60 min", minutes: 60 },
  { label: "End of song", sleep: { kind: "endOfSong" as const } },
] as const;

type Props = {
  player: Player;
  mini: MiniPlayerControl | null;
  lyricsOpen: boolean;
  onToggleLyrics: () => void;
  onOpenCast: () => void;
};

function sleepLabel(sleep: ReturnType<typeof useSleep>): string {
  if (sleep.kind === "off") return "Off";
  if (sleep.kind === "endOfSong") return "End of song";
  const mins = Math.max(1, Math.ceil((sleep.at - Date.now()) / 60_000));
  return `${mins} min`;
}

/** A sliders button that opens the full Controls panel (Play on, Sleep, Endless, Studio, Speed, Volume). */
export function ControlsButton({ player, mini, lyricsOpen, onToggleLyrics, onOpenCast }: Props) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; bottom: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const sound = useSound();
  const sleep = useSleep();
  const nav = useNavigation();
  const now = useAudioState(player.audio);
  const track = current(player.state.queue);
  const volume = now.muted ? 0 : now.volume;
  const volPct = Math.round(volume * 100);
  const autoplay = player.state.queue.autoplay;

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
    const bottom = Math.max(8, window.innerHeight - r.top + 10);
    setPlace({ left, bottom });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const cycleSleep = () => {
    if (sleep.kind === "off") {
      setSleep({ kind: "at", at: Date.now() + 15 * 60_000, minutes: 15 });
    } else if (sleep.kind === "endOfSong") {
      setSleep({ kind: "off" });
    } else {
      const minsLeft = (sleep.at - Date.now()) / 60_000;
      const next = minsLeft <= 20 ? 30 : minsLeft <= 35 ? 45 : minsLeft <= 50 ? 60 : null;
      if (next) setSleep({ kind: "at", at: Date.now() + next * 60_000, minutes: next });
      else setSleep({ kind: "endOfSong" });
    }
  };

  const setVol = (v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    player.audio.volume = clamped;
    player.audio.muted = clamped === 0;
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="icon-btn"
        aria-label="Controls"
        aria-expanded={open}
        title="Controls"
        onClick={() => setOpen((o) => !o)}
      >
        <StudioIcon />
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="ctrl-popover"
            role="dialog"
            aria-label="Playback controls"
            style={place ?? { left: 8, bottom: 80, visibility: "hidden" }}
          >
            <div className="ctrl-head">
              <h3>Controls</h3>
              <button
                type="button"
                className="ctrl-close"
                aria-label="Close controls"
                onClick={() => setOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>

            <div className="ctrl-grid">
              <button
                type="button"
                className="ctrl-tile"
                onClick={() => {
                  setOpen(false);
                  onOpenCast();
                }}
              >
                <CastIcon size={18} />
                <span className="ctrl-tile-title">Play on</span>
                <span className="ctrl-tile-sub">This computer</span>
              </button>
              <button
                type="button"
                className={`ctrl-tile${sleep.kind !== "off" ? " active" : ""}`}
                onClick={cycleSleep}
                title={`Cycles: ${SLEEP_STEPS.map((s) => s.label).join(" → ")}`}
              >
                <MoonIcon size={18} />
                <span className="ctrl-tile-title">Sleep timer</span>
                <span className="ctrl-tile-sub">{sleepLabel(sleep)}</span>
              </button>
              <button
                type="button"
                className={`ctrl-tile${autoplay ? " active" : ""}`}
                aria-pressed={autoplay}
                onClick={() => player.dispatch({ type: "autoplay", on: !autoplay })}
              >
                <InfinityIcon size={18} />
                <span className="ctrl-tile-title">Endless</span>
                <span className="ctrl-tile-sub">{autoplay ? "Similar songs follow" : "Off"}</span>
              </button>
              <button
                type="button"
                className="ctrl-tile"
                onClick={() => {
                  setOpen(false);
                  nav.open({ name: "studio" });
                }}
              >
                <StudioIcon />
                <span className="ctrl-tile-title">Studio</span>
                <span className="ctrl-tile-sub">
                  {sound.mood === "original" ? "As recorded" : sound.mood}
                </span>
              </button>
              <button
                type="button"
                className={`ctrl-tile${lyricsOpen ? " active" : ""}`}
                disabled={!track}
                onClick={() => {
                  setOpen(false);
                  onToggleLyrics();
                }}
              >
                <DiscIcon size={18} />
                <span className="ctrl-tile-title">View</span>
                <span className="ctrl-tile-sub">{lyricsOpen ? "Playing" : "Record"}</span>
              </button>
              <button
                type="button"
                className="ctrl-tile"
                disabled={!track}
                onClick={() => {
                  if (!track) return;
                  setOpen(false);
                  player.startRadio({ from: "song", track });
                }}
              >
                <RadioIcon size={18} />
                <span className="ctrl-tile-title">Station</span>
                <span className="ctrl-tile-sub">Like this song</span>
              </button>
              {mini && (
                <button
                  type="button"
                  className={`ctrl-tile${mini.open ? " active" : ""}`}
                  onClick={() => {
                    setOpen(false);
                    mini.toggle();
                  }}
                >
                  <PipIcon size={18} />
                  <span className="ctrl-tile-title">Small player</span>
                  <span className="ctrl-tile-sub">Over other apps</span>
                </button>
              )}
            </div>

            <div className="ctrl-card">
              <div className="ctrl-card-head">
                <span>Playback speed</span>
                <span className="muted">
                  {sound.speed === 1
                    ? "Normal"
                    : `${sound.speed.toFixed(2).replace(/\.?0+$/, "")}×`}
                </span>
              </div>
              <input
                type="range"
                className="slider"
                aria-label="Playback speed"
                min={0.5}
                max={2}
                step={0.05}
                value={sound.speed}
                style={sliderFill((sound.speed - 0.5) / 1.5)}
                onChange={(e) => setSound({ speed: Number(e.target.value) })}
              />
              <div className="ctrl-pills">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`ctrl-pill${Math.abs(sound.speed - s) < 0.01 ? " active" : ""}`}
                    onClick={() => setSound({ speed: s })}
                  >
                    {s}×
                  </button>
                ))}
              </div>
            </div>

            <div className="ctrl-card">
              <div className="ctrl-card-head">
                <span>Volume</span>
                <span className="muted">Changes Melodelli only.</span>
              </div>
              <div className="ctrl-vol-row">
                <button
                  type="button"
                  className="ctrl-round"
                  aria-label="Decrease volume"
                  onClick={() => setVol(volume - 0.1)}
                >
                  −
                </button>
                <div className="ctrl-vol-bar">
                  <div className="ctrl-vol-fill" style={{ width: `${volPct}%` }} />
                  <span className="ctrl-vol-label">
                    <VolumeIcon muted={volPct === 0} />
                    <span>{volPct}%</span>
                  </span>
                </div>
                <button
                  type="button"
                  className="ctrl-round"
                  aria-label="Increase volume"
                  onClick={() => setVol(volume + 0.1)}
                >
                  +
                </button>
              </div>
              <div className="ctrl-pills">
                {(
                  [
                    ["Mute", 0],
                    ["Night", 0.25],
                    ["Half", 0.5],
                    ["Full", 1],
                  ] as const
                ).map(([label, val]) => (
                  <button
                    key={label}
                    type="button"
                    className={`ctrl-pill${Math.abs(volume - val) < 0.03 ? " active" : ""}`}
                    onClick={() => setVol(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

type CastDevice = {
  id: string;
  name: string;
  model: string;
  address: string;
  port: number;
};

/** Cast picker button: scans LAN for Chromecasts via `/api/cast/devices`, plus browser picker when available. */
export function CastButton({
  player,
  open,
  onOpenChange,
}: {
  player: Player;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [devices, setDevices] = useState<CastDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; bottom: number } | null>(null);

  const scan = useCallback(async () => {
    setScanning(true);
    setStatus(null);
    try {
      const res = await fetch("/api/cast/devices");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = (await res.json()) as CastDevice[];
      setDevices(list);
      if (list.length === 0) {
        setStatus(
          "No Chromecast or Google TV devices answered on this Wi-Fi yet. Make sure they are powered on and on the same network.",
        );
      }
    } catch {
      setStatus("Could not scan the local network right now.");
    } finally {
      setScanning(false);
    }
  }, []);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = Math.min(310, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
    const bottom = Math.max(8, window.innerHeight - r.top + 10);
    setPlace({ left, bottom });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void scan();
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      onOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange, scan]);

  const copyWebUrl = () => {
    navigator.clipboard?.writeText(location.origin).then(
      () => setStatus(`Copied ${location.origin} — open it on any device on your Wi-Fi.`),
      () => setStatus(`Open ${location.origin} on your device.`),
    );
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="icon-btn"
        aria-label="Play on another device"
        aria-expanded={open}
        title="Cast to nearby device"
        onClick={() => onOpenChange(!open)}
      >
        <CastIcon />
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="ctrl-popover"
            role="dialog"
            aria-label="Cast to a device"
            style={{ width: 310, ...(place ?? { left: 8, bottom: 80, visibility: "hidden" }) }}
          >
            <div className="ctrl-head">
              <h3>Play on</h3>
              <button
                type="button"
                className="ctrl-close"
                aria-label="Close cast menu"
                onClick={() => onOpenChange(false)}
              >
                <CloseIcon />
              </button>
            </div>
            <div className="ctrl-card" style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <CastIcon size={18} />
                <div>
                  <div style={{ fontWeight: 650, fontSize: 14 }}>This device</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {current(player.state.queue) ? "Active output" : "Nothing playing"}
                  </div>
                </div>
              </div>
              {devices.length > 0 && (
                <div style={{ display: "grid", gap: 6, marginTop: 2 }}>
                  {devices.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className="ctrl-tile"
                      style={{ width: "100%", flexDirection: "row", alignItems: "center", gap: 10 }}
                      onClick={() =>
                        setStatus(
                          `Found ${d.name} (${d.address}:${d.port}). Direct Cast media streaming is coming next — for now copy the web link to play from its browser.`,
                        )
                      }
                    >
                      <CastIcon size={16} />
                      <div style={{ minWidth: 0 }}>
                        <div className="ctrl-tile-title ellipsis" style={{ marginTop: 0 }}>
                          {d.name}
                        </div>
                        <div className="ctrl-tile-sub ellipsis">
                          {d.model} · {d.address}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="ctrl-action-btn" disabled={scanning} onClick={scan}>
                {scanning ? "Scanning Wi-Fi…" : "Scan for nearby devices"}
              </button>
              <button type="button" className="ctrl-action-btn ghost" onClick={copyWebUrl}>
                Copy web player link
              </button>
              {status && (
                <p className="muted" style={{ fontSize: 12, lineHeight: 1.4 }}>
                  {status}
                </p>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
