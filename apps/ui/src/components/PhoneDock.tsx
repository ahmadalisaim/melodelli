import { current } from "@melodelli/core";
import { useEffect, useState } from "react";
import { artistNames } from "../format";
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

  useEffect(() => {
    const main = document.querySelector<HTMLElement>(".main");
    if (!main) return;
    let lastY = main.scrollTop;
    let accum = 0;
    const onScroll = () => {
      const y = main.scrollTop;
      const dy = y - lastY;
      lastY = y;
      if (y <= 16) {
        accum = 0;
        setFolded(false);
        return;
      }
      if (Math.sign(dy) !== Math.sign(accum)) accum = 0;
      accum += dy;
      if (accum > 28) setFolded(true);
      else if (accum < -18) setFolded(false);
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

/** The song playing, with play and next. Tapping the song opens Now Playing. */
function MiniBar({ player, onOpen }: { player: Player; onOpen: () => void }) {
  const { state, dispatch, audio, togglePlay } = player;
  const track = current(state.queue);
  const now = useAudioState(audio);
  if (!track) return null;
  const durationMs = now.durationMs || track.durationMs;
  const progress = durationMs > 0 ? Math.min(1, now.currentMs / durationMs) : 0;
  return (
    <div className="dock-player">
      <span className="dock-progress" style={{ transform: `scaleX(${progress})` }} />
      <button type="button" className="dock-song" onClick={onOpen}>
        <span className="sr-only">Open Now Playing: </span>
        <Cover src={track.artworkUrl} seed={track.id} size={40} />
        <span className="track-text">
          <span className="track-title ellipsis">{track.title}</span>
          <span className="track-artist ellipsis">{artistNames(track)}</span>
        </span>
      </button>
      <button
        type="button"
        className="icon-btn dock-btn"
        aria-label={now.paused ? "Play" : "Pause"}
        aria-busy={now.loading}
        onClick={togglePlay}
      >
        {now.paused ? <PlayIcon size={22} /> : <PauseIcon size={22} />}
      </button>
      <button
        type="button"
        className="icon-btn dock-btn"
        aria-label="Next"
        onClick={() => dispatch({ type: "next" })}
      >
        <NextIcon />
      </button>
    </div>
  );
}
