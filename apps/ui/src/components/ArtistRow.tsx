import type { ArtistSummary } from "@melodelli/core";
import { Cover } from "./Cover";

/** Horizontally scrollable row of compact circular artist photos with accent rings. */
export function ArtistRow({
  artists,
  onOpen,
}: {
  artists: readonly ArtistSummary[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="artist-row">
      {artists.map((artist) => (
        <button
          key={artist.id}
          type="button"
          className="artist-tile"
          onClick={() => onOpen(artist.id)}
        >
          <span className="artist-ring">
            <Cover src={artist.artworkUrl} seed={artist.id} size={74} radius="50%" />
          </span>
          <span className="artist-name ellipsis">{artist.name}</span>
        </button>
      ))}
    </div>
  );
}
