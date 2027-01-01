import { current } from "@melodelli/core";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { MiniPlayerControl } from "../mini/useMiniPlayer";
import {
  type CastDevice,
  castConnect,
  castControl,
  castDisconnect,
  castLoad,
  useCast,
} from "../player/castStore";
import { setSleep, setSound, useSleep, useSound } from "../player/soundStore";
import { useAudioState } from "../player/useAudioState";
import type { Player } from "../player/usePlayer";
import { useNavigation } from "../route";
import {
  CastIcon,
  CheckIcon,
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

function useSheetMode(): boolean {
  const [sheet, setSheet] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 760px)").matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const onChange = () => setSheet(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return sheet;
}

/** Smooth touch/pointer swipe-down-to-dismiss gesture for mobile bottom sheets. */
function useSheetSwipe(onClose: () => void, enabled: boolean) {
  const [dragY, setDragY] = useState(0);
  const dragging = useRef(false);
  const startY = useRef(0);
  const startT = useRef(0);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!enabled) return;
    dragging.current = true;
    startY.current = e.clientY;
    startT.current = performance.now();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragging.current) return;
    const dy = Math.max(0, e.clientY - startY.current);
    setDragY(dy);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    const dy = Math.max(0, e.clientY - startY.current);
    const dt = Math.max(1, performance.now() - startT.current);
    if (dy > 76 || (dy > 32 && dy / dt > 0.45)) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };
  return {
    dragY,
    isDragging: dragging.current,
    handleProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}

function sleepLabel(sleep: ReturnType<typeof useSleep>): string {
  if (sleep.kind === "off") return "Off";
  if (sleep.kind === "endOfSong") return "End of song";
  const mins = Math.max(1, Math.ceil((sleep.at - Date.now()) / 60_000));
  return `${mins} min`;
}

const TvIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" width={20} height={20} aria-hidden="true">
    <rect x="3" y="5" width="18" height="12" rx="2" />
    <path d="M8 21h8M12 17v4" />
  </svg>
);

const LaptopIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" width={20} height={20} aria-hidden="true">
    <rect x="4" y="5" width="16" height="11" rx="2" />
    <path d="M2 19h20" />
  </svg>
);

/** A sliders button that opens the full Controls panel / bottom sheet. */
export function ControlsButton({ player, mini, lyricsOpen, onToggleLyrics, onOpenCast }: Props) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; bottom: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isSheet = useSheetMode();
  const swipe = useSheetSwipe(() => setOpen(false), isSheet);
  const sound = useSound();
  const sleep = useSleep();
  const nav = useNavigation();
  const now = useAudioState(player.audio);
  const cast = useCast();
  const track = current(player.state.queue);
  const volume = cast.connected ? cast.volume : now.muted ? 0 : now.volume;
  const volPct = Math.round(volume * 100);
  const autoplay = player.state.queue.autoplay;

  useLayoutEffect(() => {
    if (!open || isSheet || !buttonRef.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
    const bottom = Math.max(8, window.innerHeight - r.top + 10);
    setPlace({ left, bottom });
  }, [open, isSheet]);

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
    if (cast.connected) {
      void castControl("volume", { volume: clamped });
    } else {
      player.audio.volume = clamped;
      player.audio.muted = clamped === 0;
    }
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
          <>
            {isSheet && (
              <div className="sheet-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
            )}
            <div
              ref={panelRef}
              className={`ctrl-popover${isSheet ? " ctrl-sheet" : ""}`}
              role="dialog"
              aria-label="Playback controls"
              style={
                isSheet
                  ? swipe.dragY > 0
                    ? { transform: `translateY(${swipe.dragY}px)`, transition: "none" }
                    : undefined
                  : (place ?? { left: 8, bottom: 80, visibility: "hidden" })
              }
            >
              {isSheet && (
                <div className="sheet-grab" {...swipe.handleProps}>
                  <span className="sheet-pill" />
                </div>
              )}
              <div className="ctrl-head" {...(isSheet ? swipe.handleProps : {})}>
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
                  className={`ctrl-tile${cast.connected ? " active" : ""}`}
                  onClick={() => {
                    setOpen(false);
                    onOpenCast();
                  }}
                >
                  <CastIcon size={18} />
                  <span className="ctrl-tile-title">Play on</span>
                  <span className="ctrl-tile-sub ellipsis">
                    {cast.connected && cast.device ? cast.device.name : "This device"}
                  </span>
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
                    <input
                      type="range"
                      className="ctrl-vol-range"
                      aria-label="Volume"
                      min={0}
                      max={100}
                      step={1}
                      value={volPct}
                      onChange={(e) => setVol(Number(e.target.value) / 100)}
                    />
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
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

/** Cast picker button / bottom sheet backed by Melodelli's live background mDNS scanner. */
export function CastButton({
  player,
  open,
  onOpenChange,
}: {
  player: Player;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const cast = useCast();
  const [devices, setDevices] = useState<CastDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const selectedId = cast.connected && cast.device ? cast.device.id : "local";
  const castVolPct = Math.round((cast.volume ?? 1) * 100);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; bottom: number } | null>(null);
  const isSheet = useSheetMode();
  const swipe = useSheetSwipe(() => onOpenChange(false), isSheet);

  const scan = useCallback(async () => {
    setScanning(true);
    setStatus(null);
    const merged = new Map<string, CastDevice>();
    try {
      const tauri = (
        window as unknown as {
          __TAURI_INTERNALS__?: {
            invoke: (cmd: string, args?: object) => Promise<CastDevice[]>;
          };
        }
      ).__TAURI_INTERNALS__;
      const [httpRes, androidList] = await Promise.allSettled([
        fetch("/api/cast/devices").then((r) => (r.ok ? (r.json() as Promise<CastDevice[]>) : [])),
        tauri ? tauri.invoke("android_cast_devices") : Promise.resolve([]),
      ]);
      if (httpRes.status === "fulfilled") {
        for (const d of httpRes.value) merged.set(d.id, d);
      }
      if (androidList.status === "fulfilled" && Array.isArray(androidList.value)) {
        for (const d of androidList.value) merged.set(d.id, d);
      }
      const list = [...merged.values()].sort((a, b) =>
        a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
      );
      setDevices(list);
      if (list.length === 0) {
        setStatus("No nearby Cast devices answered yet. Make sure they are on the same Wi-Fi.");
      }
    } catch {
      setStatus("Could not scan the local network right now.");
    } finally {
      setScanning(false);
    }
  }, []);

  useLayoutEffect(() => {
    if (!open || isSheet || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
    const bottom = Math.max(8, window.innerHeight - r.top + 10);
    setPlace({ left, bottom });
  }, [open, isSheet]);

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

  const connectDevice = async (d: CastDevice) => {
    setScanning(true);
    setStatus(`Connecting to ${d.name}…`);
    try {
      await castConnect(d);
      const track = current(player.state.queue);
      if (track) {
        setStatus(`Sending "${track.title}" to ${d.name}…`);
        await castLoad(track, Math.round(player.audio.currentTime * 1000));
        player.audio.pause();
        setStatus(`Playing on ${d.name}`);
      } else {
        setStatus(`Connected to ${d.name}`);
      }
    } catch (e) {
      await castDisconnect();
      setStatus(e instanceof Error ? e.message : `Couldn't connect to ${d.name}.`);
    } finally {
      setScanning(false);
    }
  };

  const disconnectLocal = async () => {
    setStatus(null);
    await castDisconnect();
  };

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
        className={`icon-btn${cast.connected ? " active" : ""}`}
        aria-label="Play on another device"
        aria-expanded={open}
        aria-pressed={cast.connected}
        title={
          cast.connected && cast.device ? `Playing on ${cast.device.name}` : "Cast to nearby device"
        }
        onClick={() => onOpenChange(!open)}
      >
        <CastIcon />
      </button>
      {open &&
        createPortal(
          <>
            {isSheet && (
              <div
                className="sheet-backdrop"
                aria-hidden="true"
                onClick={() => onOpenChange(false)}
              />
            )}
            <div
              ref={panelRef}
              className={`ctrl-popover${isSheet ? " ctrl-sheet" : ""}`}
              role="dialog"
              aria-label="Play on"
              style={
                isSheet
                  ? swipe.dragY > 0
                    ? { transform: `translateY(${swipe.dragY}px)`, transition: "none" }
                    : undefined
                  : { width: 340, ...(place ?? { left: 8, bottom: 80, visibility: "hidden" }) }
              }
            >
              {isSheet && (
                <div className="sheet-grab" {...swipe.handleProps}>
                  <span className="sheet-pill" />
                </div>
              )}
              <div className="ctrl-head" {...(isSheet ? swipe.handleProps : {})}>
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

              <div className="cast-list">
                <button
                  type="button"
                  className={`cast-row${selectedId === "local" ? " active" : ""}`}
                  onClick={disconnectLocal}
                >
                  <span className="cast-ic">
                    <LaptopIcon />
                  </span>
                  <span className="cast-text">
                    <span className="cast-name">This computer</span>
                    <span className="cast-sub">
                      {current(player.state.queue) ? "Playing here" : "Ready"}
                    </span>
                  </span>
                  {selectedId === "local" && <CheckIcon size={18} />}
                </button>

                {devices.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`cast-row${selectedId === d.id ? " active" : ""}`}
                    disabled={scanning}
                    onClick={() => void connectDevice(d)}
                  >
                    <span className="cast-ic">
                      <TvIcon />
                    </span>
                    <span className="cast-text">
                      <span className="cast-name ellipsis">{d.name}</span>
                      <span className="cast-sub ellipsis">{d.model || d.address}</span>
                    </span>
                    {selectedId === d.id && <CheckIcon size={18} />}
                  </button>
                ))}
              </div>

              {cast.connected && cast.device && (
                <div className="ctrl-card">
                  <div className="ctrl-card-head">
                    <span className="ellipsis">Volume of {cast.device.name}</span>
                    <span className="muted">{castVolPct}%</span>
                  </div>
                  <div className="ctrl-vol-bar">
                    <div className="ctrl-vol-fill" style={{ width: `${castVolPct}%` }} />
                    <span className="ctrl-vol-label">
                      <VolumeIcon muted={castVolPct === 0} />
                      <span>{castVolPct}%</span>
                    </span>
                    <input
                      type="range"
                      className="ctrl-vol-range"
                      aria-label={`Volume of ${cast.device.name}`}
                      min={0}
                      max={100}
                      step={1}
                      value={castVolPct}
                      onChange={(e) =>
                        void castControl("volume", { volume: Number(e.target.value) / 100 })
                      }
                    />
                  </div>
                </div>
              )}

              {scanning && devices.length === 0 && (
                <p className="muted" style={{ fontSize: 12, padding: "0 4px" }}>
                  Looking for nearby devices…
                </p>
              )}
              {status && (
                <p className="muted" style={{ fontSize: 12, lineHeight: 1.4, padding: "0 4px" }}>
                  {status}
                </p>
              )}

              <div className="cast-footer">
                <button type="button" className="ctrl-pill" disabled={scanning} onClick={scan}>
                  {scanning ? "Scanning…" : "Rescan"}
                </button>
                <button type="button" className="ctrl-pill" onClick={copyWebUrl}>
                  Copy web link
                </button>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
