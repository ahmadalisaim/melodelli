import { current } from "@melodelli/core";
import { useEffect, useState } from "react";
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

/**
 * At phone width, in place of the sidebar and the player bar: the song playing, docked above four
 * tabs at the bottom, inside thumb reach. Hidden on wider screens by CSS.
 */
export function PhoneDock({ player, route, onNavigate, onOpenNowPlaying }: Props) {
  const [folded, setFolded] = useState(false);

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

  const tab = (name: "home" | "explore" | "search" | "library") =>
    (name === "library" ? IN_LIBRARY.has(route.name) : route.name === name) ? "page" : undefined;
  return (
    <div className={`dock${folded ? " dock-folded" : ""}`}>
      <MiniBar player={player} onOpen={onOpenNowPlaying} />
      <nav className="dock-tabs" aria-label="Main">
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("home")}
          onClick={() => onNavigate({ name: "home" })}
        >
          <HomeIcon />
          Home
        </button>
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("explore")}
          onClick={() => onNavigate({ name: "explore" })}
        >
          <ExploreIcon />
          Explore
        </button>
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("search")}
          onClick={() => onNavigate({ name: "search" })}
        >
          <SearchIcon />
          Search
        </button>
        <button
          type="button"
          className="dock-tab"
          aria-current={tab("library")}
          onClick={() => onNavigate({ name: "library" })}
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
