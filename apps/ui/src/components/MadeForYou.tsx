import type { Track } from "@melodelli/core";
import { useRef } from "react";
import { artistNames } from "../format";
import { type CurrentSong, isPlaying } from "../player/nowPlaying";
import { AddToPlaylist } from "./AddToPlaylist";
import { Cover } from "./Cover";
import { DownloadItem } from "./DownloadButton";
import { BackIcon, ChevronRightIcon, PauseIcon, PlayIcon } from "./Icons";

type Props = {
  tracks: readonly Track[];
  nowPlaying: CurrentSong | null;
  onPlay: (tracks: readonly Track[], start: number) => void;
  notice?: string | undefined;
  onRetry?: (() => void) | undefined;
};

const PER_CARD = 4;

/** Groups tracks into rounded cards of 4, scrolled horizontally with touch/drag or desktop arrows. */
export function MadeForYou({ tracks, nowPlaying, onPlay, notice, onRetry }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const groups: Track[][] = [];
  for (let i = 0; i < tracks.length; i += PER_CARD) {
    groups.push(tracks.slice(i, i + PER_CARD));
  }
  if (!groups.length && !notice) return null;

  const nudge = (dir: -1 | 1) => {
    const el = scroller.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>(".made-card");
    const step = (card?.offsetWidth ?? 320) + 14;
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  return (
    <section className="section" aria-labelledby="made-for-you">
      <div className="section-row">
        <h2 id="made-for-you" className="section-title">
          Made for you
        </h2>
        {groups.length > 1 && (
          <div className="carousel-arrows">
            <button
              type="button"
              className="carousel-arrow"
              aria-label="Scroll Made for you left"
              onClick={() => nudge(-1)}
            >
              <BackIcon />
            </button>
            <button
              type="button"
              className="carousel-arrow"
              aria-label="Scroll Made for you right"
              onClick={() => nudge(1)}
            >
              <ChevronRightIcon />
            </button>
          </div>
        )}
      </div>
      {notice && (
        <div className="section-row">
          <p className="muted" role="status">
            {notice}
          </p>
          {onRetry && (
            <button type="button" className="pill-btn" onClick={onRetry}>
              Retry mix
            </button>
          )}
        </div>
      )}
      <div ref={scroller} className="made-row">
        {groups.map((group, gi) => (
          <div key={group[0]?.id ?? gi} className="made-card">
            {group.map((track, ti) => {
              const index = gi * PER_CARD + ti;
              const active = nowPlaying?.id === track.id;
              const playing = isPlaying(nowPlaying, track.id);
              const subtitle = track.album?.name
                ? `${artistNames(track)} • ${track.album.name}`
                : artistNames(track);
              return (
                <div key={track.id} className="made-song">
                  <button
                    type="button"
                    className="made-song-main"
                    onClick={() => onPlay(tracks, index)}
                  >
                    <Cover
                      src={track.artworkUrl}
                      seed={track.id}
                      fallbackLabel={track.title}
                      size={44}
                      radius={8}
                    />
                    <span className="track-text grow">
                      <span className={`track-title ellipsis${active ? " active" : ""}`}>
                        {track.title}
                      </span>
                      <span className="track-artist ellipsis">{subtitle}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="made-play-btn"
                    aria-label={`${playing ? "Pause" : "Play"} ${track.title}`}
                    onClick={() => onPlay(tracks, index)}
                  >
                    {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
                  </button>
                  <AddToPlaylist
                    track={track}
                    more={(close) => <DownloadItem track={track} close={close} />}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
