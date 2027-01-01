import type { Track } from "@melodelli/core";
import { artistNames } from "../format";
import { guessOnRest } from "../player/guess";
import { type CurrentSong, isPlaying } from "../player/nowPlaying";
import { AddToPlaylist } from "./AddToPlaylist";
import { Cover } from "./Cover";
import { DownloadItem } from "./DownloadButton";
import { PauseIcon, PlayIcon } from "./Icons";

type Props = {
  track: Track;
  nowPlaying: CurrentSong | null;
  onPlay: () => void;
};

/** A wide song tile with play button and rich three-dots menu. */
export function TrackTile({ track, nowPlaying, onPlay }: Props) {
  const active = nowPlaying?.id === track.id;
  const playing = isPlaying(nowPlaying, track.id);
  return (
    <div className="tile-wrap" {...guessOnRest(track)}>
      <button
        type="button"
        className="tile"
        data-playing={playing || undefined}
        aria-label={`${playing ? "Pause" : "Play"} ${track.title} by ${artistNames(track)}`}
        onClick={onPlay}
      >
        <Cover
          src={track.artworkUrl}
          seed={track.id}
          fallbackLabel={track.title}
          size={64}
          radius={0}
        />
        <span className="track-text grow">
          <span className={`tile-title ellipsis${active ? " active" : ""}`}>{track.title}</span>
          <span className="track-artist ellipsis">{artistNames(track)}</span>
        </span>
        <span className="tile-play" aria-hidden="true">
          {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
        </span>
      </button>
      <span className="tile-more">
        <AddToPlaylist
          track={track}
          more={(close) => <DownloadItem track={track} close={close} />}
        />
      </span>
    </div>
  );
}
