import {
  current,
  lengthMatches,
  otherUploads,
  swapQuery,
  type Track,
  type TrackKind,
  versionWords,
  videoIdOf,
} from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { AddToPlaylist } from "../components/AddToPlaylist";
import { CastButton, ControlsButton } from "../components/ControlsPopover";
import { Cover } from "../components/Cover";
import { DownloadButton, DownloadItem } from "../components/DownloadButton";
import {
  CastIcon,
  CheckIcon,
  ChevronDownIcon,
  HomeIcon,
  NoteIcon,
  QueueIcon,
  VolumeIcon,
} from "../components/Icons";
import { KaraokeButton } from "../components/Karaoke";
import { LikeButton } from "../components/LikeButton";
import { Menu } from "../components/Menu";
import { QueuePanel } from "../components/QueuePanel";
import { artistNames, formatDuration } from "../format";
import { castControl, useCast } from "../player/castStore";
import { useAudioState } from "../player/useAudioState";
import type { Player } from "../player/usePlayer";
import { queries } from "../queries";
import { LyricsPanel, LyricsStrip } from "./LyricsPanel";
import { SongVideo } from "./SongVideo";
import "./nowPlaying.css";

type Props = {
  player: Player;
  onClose: () => void;
  /** Desktop side tab sync: when the user toggles Queue in PlayerBar while Now Playing is open. */
  rightTab?: "lyrics" | "queue";
  onRightTab?: (tab: "lyrics" | "queue") => void;
  /** Mobile bottom-nav tab (rendered below PlayerBar in App.tsx). */
  mobileTab?: "song" | "lyrics" | "queue";
  onMobileTab?: (tab: "song" | "lyrics" | "queue") => void;
};

const LyricsTabIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" width={20} height={20} aria-hidden="true">
    <path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
    <path d="M7.5 9h9M7.5 12.5h5" />
  </svg>
);

/** The mobile 4-tab bar shown below the transport controls when Now Playing is open. */
const NP_TABS = ["home", "song", "lyrics", "queue"] as const;
type NpTab = (typeof NP_TABS)[number];

export function NowPlayingBottomNav({
  tab,
  onTab,
  onHome,
}: {
  tab: "song" | "lyrics" | "queue";
  onTab: (tab: "song" | "lyrics" | "queue") => void;
  onHome: () => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const indRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    offsetX: number;
    slotWidth: number;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const activeIdx = NP_TABS.indexOf(tab);

  useEffect(() => {
    const ind = indRef.current;
    if (!ind || dragRef.current?.moved) return;
    ind.style.transition = "";
    ind.style.transform = `translateX(${activeIdx * 100}%)`;
  }, [activeIdx]);

  const navigate = (target: NpTab) => {
    if (target === "home") onHome();
    else onTab(target);
  };

  const onNavPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const nav = navRef.current;
    const ind = indRef.current;
    if (!nav || !ind) return;
    const rect = nav.getBoundingClientRect();
    const innerWidth = Math.max(1, rect.width - 8);
    const slotWidth = innerWidth / NP_TABS.length;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      offsetX: activeIdx * slotWidth,
      slotWidth,
    };
    suppressClickRef.current = false;
  };

  const onNavPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const nav = navRef.current;
    const ind = indRef.current;
    if (!drag || !drag.active || e.pointerId !== drag.pointerId || !nav || !ind) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(dx) < 6) return;
      drag.moved = true;
      suppressClickRef.current = true;
      nav.setPointerCapture(e.pointerId);
      const rect = nav.getBoundingClientRect();
      const pointerInTrack = e.clientX - rect.left - 4;
      drag.offsetX = Math.max(
        0,
        Math.min(drag.slotWidth * (NP_TABS.length - 1), pointerInTrack - drag.slotWidth / 2),
      );
      drag.startX = e.clientX;
      nav.classList.add("np-nav-dragging");
      ind.style.transition = "none";
    }
    const nextDx = e.clientX - drag.startX;
    const maxLeft = drag.slotWidth * (NP_TABS.length - 1);
    const x = Math.max(0, Math.min(maxLeft, drag.offsetX + nextDx));
    ind.style.transform = `translateX(${x}px)`;
    const idx = Math.max(0, Math.min(NP_TABS.length - 1, Math.round(x / drag.slotWidth)));
    setHoverIdx((prev) => (prev === idx ? prev : idx));
  };

  const finishDrag = (e: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const drag = dragRef.current;
    const nav = navRef.current;
    const ind = indRef.current;
    if (!drag || !drag.active || e.pointerId !== drag.pointerId) return;
    const moved = drag.moved;
    const dx = e.clientX - drag.startX;
    const maxLeft = drag.slotWidth * (NP_TABS.length - 1);
    const x = Math.max(0, Math.min(maxLeft, drag.offsetX + dx));
    const targetIdx = Math.max(0, Math.min(NP_TABS.length - 1, Math.round(x / drag.slotWidth)));
    dragRef.current = null;
    if (nav) {
      nav.classList.remove("np-nav-dragging");
      if (moved && nav.hasPointerCapture(e.pointerId)) nav.releasePointerCapture(e.pointerId);
    }
    setHoverIdx(null);
    if (ind) {
      ind.style.transition = "";
      ind.style.transform = `translateX(${(commit && moved ? targetIdx : activeIdx) * 100}%)`;
    }
    if (commit && moved) {
      const target = NP_TABS[targetIdx];
      if (target && target !== tab) navigate(target);
    }
  };

  const clickTab = (target: NpTab) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    navigate(target);
  };

  const lit = (idx: number, name: NpTab) => (hoverIdx !== null ? hoverIdx === idx : tab === name);

  return (
    <nav
      ref={navRef}
      className="np-bottom-nav"
      aria-label="Now playing views"
      onPointerDown={onNavPointerDown}
      onPointerMove={onNavPointerMove}
      onPointerUp={(e) => finishDrag(e, true)}
      onPointerCancel={(e) => finishDrag(e, false)}
    >
      <span
        ref={indRef}
        className="np-nav-indicator"
        aria-hidden="true"
        style={{ transform: `translateX(${activeIdx * 100}%)` }}
      />
      <button
        type="button"
        className={`np-nav-tab${lit(0, "home") ? " active" : ""}`}
        aria-label="Home"
        onClick={() => clickTab("home")}
      >
        <HomeIcon />
      </button>
      <button
        type="button"
        className={`np-nav-tab${lit(1, "song") ? " active" : ""}`}
        aria-label="Song"
        aria-current={tab === "song" ? "page" : undefined}
        onClick={() => clickTab("song")}
      >
        <NoteIcon />
      </button>
      <button
        type="button"
        className={`np-nav-tab${lit(2, "lyrics") ? " active" : ""}`}
        aria-label="Lyrics"
        aria-current={tab === "lyrics" ? "page" : undefined}
        onClick={() => clickTab("lyrics")}
      >
        <LyricsTabIcon />
      </button>
      <button
        type="button"
        className={`np-nav-tab${lit(3, "queue") ? " active" : ""}`}
        aria-label="Up next"
        aria-current={tab === "queue" ? "page" : undefined}
        onClick={() => clickTab("queue")}
      >
        <QueueIcon />
      </button>
    </nav>
  );
}

/** The full-window view of the song that plays: big cover, its upload, its lyrics, and its queue. */
export function NowPlaying({
  player,
  onClose,
  rightTab = "lyrics",
  onRightTab,
  mobileTab: propMobileTab,
  onMobileTab,
}: Props) {
  const track = current(player.state.queue);
  const now = useAudioState(player.audio);
  const cast = useCast();
  const castVolPct = Math.round((cast.volume ?? 1) * 100);
  const tint = useCoverTint(track?.artworkUrl ?? "");
  // Share the album cover tint with .shell so the bottom controls and 4-tab bar blend seamlessly.
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".shell");
    if (!shell) return;
    if (tint) shell.style.setProperty("--np-tint", tint);
    return () => {
      shell.style.removeProperty("--np-tint");
    };
  }, [tint]);
  /** The video shows in place of the cover, for every song until it is turned off. */
  const [videoOn, setVideoOn] = useState(false);
  /** Visual stage modes: Cover, spinning Vinyl disc, or Orbit 64-band FFT spectrum. */
  const [stage, setStage] = useState<"cover" | "vinyl" | "orbit">("cover");
  const [castOpen, setCastOpen] = useState(false);
  const orbitRef = useRef<HTMLCanvasElement>(null);
  const streamInfo = useQuery({
    ...queries.streamInfo(track?.id ?? ""),
    enabled: Boolean(track?.id),
  });
  /** The song whose video failed to load, and why. Its cover stays. */
  const [videoFailed, setVideoFailed] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    if (stage !== "orbit") return;
    let raf = 0;
    const bins = new Uint8Array(new ArrayBuffer(64));
    const draw = () => {
      const c = orbitRef.current;
      if (c) {
        const ctx = c.getContext("2d");
        if (ctx) {
          const w = c.width;
          const h = c.height;
          const cx = w / 2;
          const cy = h / 2;
          const r = Math.min(w, h) * 0.34;
          ctx.clearRect(0, 0, w, h);
          const ok = player.audio.getFrequencyData(bins);
          for (let i = 0; i < bins.length; i++) {
            const v = ok ? (bins[i] ?? 0) / 255 : 0.08;
            const ang = (i / bins.length) * Math.PI * 2 - Math.PI / 2;
            const len = 6 + v * 36;
            const x1 = cx + Math.cos(ang) * r;
            const y1 = cy + Math.sin(ang) * r;
            const x2 = cx + Math.cos(ang) * (r + len);
            const y2 = cy + Math.sin(ang) * (r + len);
            ctx.strokeStyle = `rgba(255,255,255,${0.25 + v * 0.7})`;
            ctx.lineWidth = 3;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stage, player.audio]);

  /** On a phone: Song, Lyrics, or Up next. */
  const [ownMobileTab, setOwnMobileTab] = useState<"song" | "lyrics" | "queue">("song");
  const mobileTab = propMobileTab ?? ownMobileTab;
  const setMobileTab = onMobileTab ?? setOwnMobileTab;
  const lyricsFull = mobileTab === "lyrics";
  const queueFull = mobileTab === "queue";
  const setLyricsFull = (on: boolean) => setMobileTab(on ? "lyrics" : "song");
  const [ownRightTab, setOwnRightTab] = useState<"lyrics" | "queue">(rightTab);
  const activeRightTab = onRightTab ? rightTab : ownRightTab;
  const setActiveRightTab = (t: "lyrics" | "queue") => {
    if (onRightTab) onRightTab(t);
    else setOwnRightTab(t);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!track) return null;
  // A local file has no YouTube video, nor other uploads.
  const videoId = videoIdOf(track.id);
  const failed = videoOn && videoFailed?.id === track.id ? videoFailed.text : null;
  const failVideo = () =>
    setVideoFailed({
      id: track.id,
      text: navigator.onLine
        ? "Couldn't load this song's video."
        : "You're offline. The video needs the internet.",
    });
  return (
    <section
      className={lyricsFull ? "np np-lyrics-full" : queueFull ? "np np-queue-full" : "np"}
      aria-label="Now playing"
      style={tint ? ({ "--np-tint": tint } as CSSProperties) : undefined}
    >
      <button type="button" className="icon-btn np-close" aria-label="Close" onClick={onClose}>
        <ChevronDownIcon size={24} />
      </button>
      {lyricsFull && (
        <button type="button" className="np-back" onClick={() => setLyricsFull(false)}>
          <ChevronDownIcon size={24} />
          <span className="sr-only">Close the lyrics: </span>
          <Cover src={track.artworkUrl} seed={track.id} size={44} />
          <span className="track-text">
            <span className="track-title ellipsis">{track.title}</span>
            <span className="track-artist ellipsis">{artistNames(track)}</span>
          </span>
        </button>
      )}
      <div className="np-body">
        <div className="np-song">
          {videoOn && videoId && !failed ? (
            <SongVideo key={track.id} videoId={videoId} audio={player.audio} onFail={failVideo} />
          ) : stage === "vinyl" ? (
            <div
              style={{
                width: "min(340px, 78vw)",
                aspectRatio: "1",
                borderRadius: "50%",
                background:
                  "radial-gradient(circle, #111 0%, #111 18%, #222 19%, #111 22%, #242424 38%, #111 40%, #1f1f1f 68%, #0a0a0a 100%)",
                display: "grid",
                placeItems: "center",
                boxShadow: "0 20px 60px rgba(0,0,0,0.55)",
                animation: !now.paused ? "looptone-spin 14s linear infinite" : "none",
              }}
            >
              <div style={{ width: "44%", borderRadius: "50%", overflow: "hidden" }}>
                <Cover src={track.artworkUrl} seed={track.id} radius={999} />
              </div>
            </div>
          ) : stage === "orbit" ? (
            <div
              style={{
                position: "relative",
                width: "min(360px, 82vw)",
                aspectRatio: "1",
                display: "grid",
                placeItems: "center",
              }}
            >
              <canvas
                ref={orbitRef}
                width={360}
                height={360}
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
              />
              <div style={{ width: "54%", borderRadius: "50%", overflow: "hidden", zIndex: 1 }}>
                <Cover src={track.artworkUrl} seed={track.id} radius={999} />
              </div>
            </div>
          ) : (
            <Cover src={track.artworkUrl} seed={track.id} radius={12} />
          )}
          <div className="np-head">
            <div className="np-titles">
              <h1>{track.title}</h1>
              <span>{artistNames(track)}</span>
            </div>
            <span className="np-tools">
              <LikeButton track={track} />
              <DownloadButton track={track} />
              {/* A phone has no player bar: its karaoke button is here. */}
              <KaraokeButton track={track} />
            </span>
          </div>
          <div className="np-chips">
            {streamInfo.data && (
              <span
                className="np-chip"
                style={{ cursor: "default", fontWeight: 650 }}
                title={streamInfo.data.mimeType}
              >
                {streamInfo.data.lossless ? "LOSSLESS " : ""}
                {streamInfo.data.codec}
                {streamInfo.data.bitrateKbps > 0 ? ` · ${streamInfo.data.bitrateKbps}k` : ""}
              </span>
            )}
            <Menu
              label={`Appearance: ${stage === "cover" ? "Cover" : stage === "vinyl" ? "Vinyl" : "Orbit"}`}
              className="np-chip np-appearance"
              menuLabel="Appearance"
              width={200}
              icon={
                <>
                  <span className="np-chip-label">Appearance</span>
                  <span>{stage === "cover" ? "Cover" : stage === "vinyl" ? "Vinyl" : "Orbit"}</span>
                  <ChevronDownIcon size={16} />
                </>
              }
            >
              {(close) =>
                (["cover", "vinyl", "orbit"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="menuitemcheckbox"
                    className="menu-item"
                    aria-checked={!videoOn && stage === mode}
                    onClick={() => {
                      setVideoOn(false);
                      setStage(mode);
                      close();
                    }}
                  >
                    <span className="grow">
                      {mode === "cover" ? "Cover" : mode === "vinyl" ? "Vinyl" : "Orbit"}
                    </span>
                    {!videoOn && stage === mode && <CheckIcon size={16} />}
                  </button>
                ))
              }
            </Menu>

            {videoId && (
              <button
                type="button"
                className="np-chip"
                aria-pressed={videoOn}
                onClick={() => {
                  // Turning it on tries again after a failure.
                  if (!videoOn && navigator.onLine) setVideoFailed(null);
                  else if (!videoOn) failVideo();
                  setVideoOn(!videoOn);
                }}
              >
                <VideoIcon />
                Video
              </button>
            )}
            {videoId && (
              <UploadPicker
                key={track.id}
                track={track}
                onPick={(upload) => playUpload(player, upload)}
              />
            )}
          </div>
          <div className="np-action-pill" role="toolbar" aria-label="Song controls">
            <LikeButton track={track} />
            <DownloadButton track={track} />
            <KaraokeButton track={track} />
            <ControlsButton
              player={player}
              mini={null}
              lyricsOpen
              onToggleLyrics={onClose}
              onOpenCast={() => setCastOpen(true)}
            />
            <CastButton player={player} open={castOpen} onOpenChange={setCastOpen} />
            <AddToPlaylist
              track={track}
              more={(close) => <DownloadItem track={track} close={close} />}
            />
          </div>
          {cast.connected && cast.device && (
            <div className="cast-banner">
              <button type="button" className="cast-banner-head" onClick={() => setCastOpen(true)}>
                <CastIcon size={15} />
                <span className="ellipsis">Playing on {cast.device.name}</span>
              </button>
              <div className="ctrl-vol-bar cast-banner-vol">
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
          <style>{`@keyframes looptone-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
          {failed && <p className="np-video-note">{failed}</p>}
          <LyricsStrip
            trackId={track.id}
            positionMs={now.currentMs}
            onOpen={() => setLyricsFull(true)}
          />
        </div>
        <section
          className="np-lyrics"
          aria-label={activeRightTab === "queue" ? "Up next" : "Lyrics"}
        >
          <div className="np-right-tabs" role="tablist" aria-label="Now playing panel">
            <button
              type="button"
              role="tab"
              aria-selected={activeRightTab === "lyrics"}
              className={`np-right-tab${activeRightTab === "lyrics" ? " active" : ""}`}
              onClick={() => setActiveRightTab("lyrics")}
            >
              Lyrics
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeRightTab === "queue"}
              className={`np-right-tab${activeRightTab === "queue" ? " active" : ""}`}
              onClick={() => setActiveRightTab("queue")}
            >
              Up next
            </button>
          </div>
          {activeRightTab === "queue" ? (
            <QueuePanel player={player} onClose={() => setActiveRightTab("lyrics")} />
          ) : (
            <LyricsPanel
              key={track.id}
              trackId={track.id}
              positionMs={now.currentMs}
              onSeek={(ms) => {
                player.audio.currentTime = ms / 1000;
              }}
            />
          )}
        </section>
        {queueFull && (
          <section className="np-mobile-queue" aria-label="Up next">
            <QueuePanel player={player} onClose={() => setMobileTab("song")} />
          </section>
        )}
      </div>
      {!onMobileTab && (
        <NowPlayingBottomNav tab={mobileTab} onTab={setMobileTab} onHome={onClose} />
      )}
    </section>
  );
}

const KIND_NAME: Record<TrackKind, string> = {
  "official-audio": "Official audio",
  "official-lyric-video": "Official lyric video",
  "fan-lyric-video": "Lyric video",
  "music-video": "Music video",
  live: "Live version",
  "local-file": "Local file",
  radio: "Live radio",
  archive: "Lossless concert",
  server: "Personal server",
  podcast: "Podcast",
};

/** What the chip calls an upload: "Official audio", or the version it is ("Live version"). */
function uploadName(t: Track): string {
  const version = versionWords(t.title)[0];
  if (!version || t.kind !== "official-audio") return KIND_NAME[t.kind];
  return `${version[0]?.toUpperCase()}${version.slice(1)} version`;
}

/** How an upload compares with the one that plays. */
function uploadNote(t: Track, playing: Track): string {
  const length = formatDuration(t.durationMs);
  if (t === playing) return `Playing now · ${length}`;
  if (lengthMatches(t.durationMs, playing.durationMs)) return `Same length · ${length}`;
  return `${t.durationMs > playing.durationMs ? "Longer" : "Shorter"} · ${length}`;
}

/** The upload chip, and the list of the song's other uploads it opens. */
function UploadPicker({ track, onPick }: { track: Track; onPick: (upload: Track) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div className="np-upload" ref={box}>
      <button
        type="button"
        className="np-chip"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="np-chip-label">Playing</span>
        <span>{uploadName(track)}</span>
        <ChevronDownIcon size={16} />
      </button>
      {open && (
        <UploadList
          track={track}
          onPick={(upload) => {
            setOpen(false);
            if (upload !== track) onPick(upload);
          }}
        />
      )}
    </div>
  );
}

function UploadList({ track, onPick }: { track: Track; onPick: (upload: Track) => void }) {
  const load = useQuery(queries.search(swapQuery(track)));
  const others = load.data ? otherUploads(track, load.data.songs) : [];
  return (
    <div className="np-menu" role="listbox" aria-label="Choose an upload">
      {[track, ...others].map((t) => (
        <button
          key={t.id}
          type="button"
          role="option"
          aria-selected={t === track}
          className="np-option"
          onClick={() => onPick(t)}
        >
          <span className="np-option-text">
            <span className="np-option-name">{uploadName(t)}</span>
            <span className="np-option-note ellipsis">
              {uploadNote(t, track)}
              {t.album && t !== track ? ` · ${t.album.name}` : ""}
            </span>
          </span>
          {t === track && <CheckIcon />}
        </button>
      ))}
      {load.isPending && <p className="np-menu-note">Looking for other uploads…</p>}
      {load.isError && !load.data && (
        <p className="np-menu-note">
          Couldn't search YouTube.{" "}
          <button type="button" className="np-menu-retry" onClick={() => load.refetch()}>
            Try again
          </button>
        </p>
      )}
      {load.data && others.length === 0 && (
        <p className="np-menu-note">No other uploads of this song.</p>
      )}
    </div>
  );
}

/** Play `upload` in place of the song that plays, at the same spot in the queue. */
function playUpload(player: Player, upload: Track): void {
  const playing = current(player.state.queue);
  if (!playing) return;
  // The same recording at another upload picks up where the song is; another version starts over.
  const fromMs = lengthMatches(upload.durationMs, playing.durationMs)
    ? player.audio.currentTime * 1000
    : 0;
  player.dispatch({ type: "replaceCurrent", track: upload, fromMs });
}

/** A dark tint of the cover's main colour, or null until it is known or when it can't be read. */
function useCoverTint(src: string): string | null {
  const [tint, setTint] = useState<{ src: string; color: string } | null>(null);
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    // Reading pixels needs CORS. Artwork served without it leaves the plain background.
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      const color = averageColor(img);
      if (color) setTint({ src, color });
    };
    img.src = src;
    return () => {
      img.onload = null;
    };
  }, [src]);
  return tint?.src === src ? tint.color : null;
}

function averageColor(img: HTMLImageElement): string | null {
  const size = 16;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, size, size);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i] ?? 0;
    g += data[i + 1] ?? 0;
    b += data[i + 2] ?? 0;
  }
  const n = data.length / 4;
  const [h, s] = hueAndSaturation(r / n / 255, g / n / 255, b / n / 255);
  return `${Math.round(h)} ${Math.round(Math.min(s, 0.5) * 100)}%`;
}

/** HSL hue in degrees and saturation from 0 to 1. */
function hueAndSaturation(r: number, g: number, b: number): [number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return [0, 0];
  const l = (max + min) / 2;
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s];
}

const VideoIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" width={16} height={16} aria-hidden="true">
    <rect x="3" y="6" width="13" height="12" rx="2" />
    <path d="m16 10 5-3v10l-5-3" />
  </svg>
);
