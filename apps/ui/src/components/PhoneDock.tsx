import { current } from "@melodelli/core";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { artistNames } from "../format";
import { useCast } from "../player/castStore";
import { useAudioState } from "../player/useAudioState";
import type { Player } from "../player/usePlayer";
import type { Route } from "../route";
import { Cover } from "./Cover";
import {
  ExploreIcon,
  HomeIcon,
  LibraryIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  SearchIcon,
} from "./Icons";
import { LikeButton } from "./LikeButton";

/** Screens the Library tab leads to: it stays lit on each. */
const IN_LIBRARY = new Set<Route["name"]>([
  "library",
  "liked",
  "downloaded",
  "local",
  "playlist",
  "radio",
  "concerts",
  "concert",
  "studio",
  "server",
  "stats",
  "settings",
]);

type Props = {
  player: Player;
  route: Route;
  onNavigate: (route: Route) => void;
  onOpenNowPlaying: () => void;
};

const DOCK_TABS = ["home", "explore", "search", "library"] as const;
type DockTab = (typeof DOCK_TABS)[number];

/**
 * At phone width, in place of the sidebar and the player bar: the song playing, docked above four
 * tabs at the bottom, inside thumb reach. Hidden on wider screens by CSS.
 */
export function PhoneDock({ player, route, onNavigate, onOpenNowPlaying }: Props) {
  const [folded, setFolded] = useState(false);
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

  // Unfold whenever the user navigates to a new screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: route.name intentionally triggers unfold
  useEffect(() => {
    setFolded(false);
  }, [route.name]);

  useEffect(() => {
    const main = document.querySelector<HTMLElement>(".main");
    if (!main) return;
    let lastY = main.scrollTop;
    let accum = 0;
    let lockUntil = 0;
    const onScroll = () => {
      const now = performance.now();
      const y = main.scrollTop;
      const dy = y - lastY;
      lastY = y;
      if (y <= 16) {
        accum = 0;
        setFolded(false);
        return;
      }
      // Ignore overscroll/bounce at the very bottom so fast flings can never oscillate the pill.
      const maxScroll = Math.max(0, main.scrollHeight - main.clientHeight);
      if (maxScroll > 0 && y >= maxScroll - 28) {
        accum = 0;
        return;
      }
      if (now < lockUntil) {
        accum = 0;
        return;
      }
      if (Math.sign(dy) !== Math.sign(accum)) accum = 0;
      accum += dy;
      if (accum > 32) {
        accum = 0;
        lockUntil = now + 320;
        setFolded(true);
      } else if (accum < -22) {
        accum = 0;
        lockUntil = now + 320;
        setFolded(false);
      }
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, []);

  // Chromium can resize the layout viewport for the keyboard. In browsers that only
  // resize the visual viewport, use its height while editing instead. Ignore pinch zoom.
  useEffect(() => {
    const viewport = window.visualViewport;
    const shell = document.querySelector<HTMLElement>(".shell");
    if (!viewport || !shell) return;
    const update = () => {
      const editing = document.activeElement?.matches(
        'input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="password"], input[type="url"], input[type="tel"], textarea, [contenteditable="true"]',
      );
      if (
        editing &&
        viewport.scale === 1 &&
        viewport.height < window.innerHeight - 80
      ) {
        shell.style.setProperty("--mobile-visual-height", `${Math.round(viewport.height)}px`);
      } else {
        shell.style.removeProperty("--mobile-visual-height");
      }
    };
    viewport.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      shell.style.removeProperty("--mobile-visual-height");
    };
  }, []);

  const activeTab: DockTab = IN_LIBRARY.has(route.name)
    ? "library"
    : route.name === "explore" || route.name === "search"
      ? route.name
      : "home";
  const activeIdx = DOCK_TABS.indexOf(activeTab);

  // Keep the indicator aligned whenever activeIdx changes or drag ends.
  useEffect(() => {
    const ind = indRef.current;
    if (!ind || dragRef.current?.moved) return;
    ind.style.transition = "";
    ind.style.transform = `translateX(${activeIdx * 100}%)`;
  }, [activeIdx]);

  const onNavPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const nav = navRef.current;
    const ind = indRef.current;
    if (!nav || !ind) return;
    const rect = nav.getBoundingClientRect();
    const innerWidth = Math.max(1, rect.width - 8);
    const slotWidth = innerWidth / DOCK_TABS.length;
    const currentLeft = activeIdx * slotWidth;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      offsetX: currentLeft,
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
      // Anchor indicator under the finger if user started away from the active tab.
      const rect = nav.getBoundingClientRect();
      const pointerInTrack = e.clientX - rect.left - 4;
      drag.offsetX = Math.max(
        0,
        Math.min(drag.slotWidth * (DOCK_TABS.length - 1), pointerInTrack - drag.slotWidth / 2),
      );
      drag.startX = e.clientX;
      nav.classList.add("dock-dragging");
      ind.style.transition = "none";
    }
    const nextDx = e.clientX - drag.startX;
    const maxLeft = drag.slotWidth * (DOCK_TABS.length - 1);
    const x = Math.max(0, Math.min(maxLeft, drag.offsetX + nextDx));
    ind.style.transform = `translateX(${x}px)`;
    const idx = Math.max(0, Math.min(DOCK_TABS.length - 1, Math.round(x / drag.slotWidth)));
    setHoverIdx((prev) => (prev === idx ? prev : idx));
  };

  const finishDrag = (e: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const drag = dragRef.current;
    const nav = navRef.current;
    const ind = indRef.current;
    if (!drag || !drag.active || e.pointerId !== drag.pointerId) return;
    const moved = drag.moved;
    const dx = e.clientX - drag.startX;
    const maxLeft = drag.slotWidth * (DOCK_TABS.length - 1);
    const x = Math.max(0, Math.min(maxLeft, drag.offsetX + dx));
    const targetIdx = Math.max(0, Math.min(DOCK_TABS.length - 1, Math.round(x / drag.slotWidth)));
    dragRef.current = null;
    if (nav) {
      nav.classList.remove("dock-dragging");
      if (moved && nav.hasPointerCapture(e.pointerId)) nav.releasePointerCapture(e.pointerId);
    }
    setHoverIdx(null);
    if (ind) {
      ind.style.transition = "";
      ind.style.transform = `translateX(${(commit && moved ? targetIdx : activeIdx) * 100}%)`;
    }
    if (commit && moved) {
      const targetTab = DOCK_TABS[targetIdx];
      if (targetTab && targetTab !== activeTab) onNavigate({ name: targetTab });
    }
  };

  const tab = (name: DockTab) => (activeTab === name ? "page" : undefined);
  const clickTab = (name: DockTab) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onNavigate({ name });
  };
  const lit = (idx: number, name: DockTab) =>
    hoverIdx !== null ? hoverIdx === idx : activeTab === name;

  return (
    <div className={`dock${folded ? " dock-folded" : ""}`}>
      <MiniBar player={player} onOpen={onOpenNowPlaying} />
      <nav
        ref={navRef}
        className="dock-tabs"
        aria-label="Main"
        onPointerDown={onNavPointerDown}
        onPointerMove={onNavPointerMove}
        onPointerUp={(e) => finishDrag(e, true)}
        onPointerCancel={(e) => finishDrag(e, false)}
      >
        <span
          ref={indRef}
          className="dock-indicator"
          aria-hidden="true"
          style={{ transform: `translateX(${activeIdx * 100}%)` }}
        />
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("home")}
          data-lit={lit(0, "home") || undefined}
          onClick={() => clickTab("home")}
        >
          <HomeIcon />
          Home
        </button>
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("explore")}
          data-lit={lit(1, "explore") || undefined}
          onClick={() => clickTab("explore")}
        >
          <ExploreIcon />
          Explore
        </button>
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("search")}
          data-lit={lit(2, "search") || undefined}
          onClick={() => clickTab("search")}
        >
          <SearchIcon />
          Search
        </button>
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("library")}
          data-lit={lit(3, "library") || undefined}
          onClick={() => clickTab("library")}
        >
          <LibraryIcon />
          Library
        </button>
      </nav>
    </div>
  );
}

/** The song playing, with round progress ring cover, like, play, and next. */
function MiniBar({ player, onOpen }: { player: Player; onOpen: () => void }) {
  const { state, dispatch, audio, togglePlay } = player;
  const track = current(state.queue);
  const now = useAudioState(audio);
  const cast = useCast();
  if (!track) return null;
  const paused = cast.connected ? cast.state !== "playing" : now.paused;
  const positionMs = cast.connected ? cast.positionMs : now.currentMs;
  const durationMs = (cast.connected ? cast.durationMs : 0) || now.durationMs || track.durationMs;
  const progress = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
  return (
    <div className="dock-player" style={{ "--p": progress } as React.CSSProperties}>
      <button type="button" className="dock-song" onClick={onOpen}>
        <span className="sr-only">Open Now Playing: </span>
        <span className="dock-cover-ring">
          <Cover src={track.artworkUrl} seed={track.id} size={36} radius="50%" />
        </span>
        <span className="track-text">
          <span className="track-title ellipsis">{track.title}</span>
          <span className="track-artist ellipsis">{artistNames(track)}</span>
        </span>
      </button>
      <span className="dock-like">
        <LikeButton track={track} />
      </span>
      <button
        type="button"
        className="icon-btn dock-btn dock-play"
        aria-label={paused ? "Play" : "Pause"}
        aria-busy={!cast.connected && now.loading}
        onClick={togglePlay}
      >
        {paused ? <PlayIcon size={21} /> : <PauseIcon size={21} />}
      </button>
      <button
        type="button"
        className="icon-btn dock-btn dock-next"
        aria-label="Next"
        onClick={() => dispatch({ type: "next" })}
      >
        <NextIcon />
      </button>
    </div>
  );
}
