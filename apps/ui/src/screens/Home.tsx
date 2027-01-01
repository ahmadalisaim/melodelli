import type { Track } from "@melodelli/core";
import { useQueries, useQuery } from "@tanstack/react-query";
import { AlbumCard } from "../components/AlbumCard";
import { ArtistRow } from "../components/ArtistRow";
import { SearchIcon, SettingsIcon, StatsIcon } from "../components/Icons";
import { MadeForYou } from "../components/MadeForYou";
import { ResumeCard } from "../components/ResumeCard";
import { LoadError, Loading } from "../components/Status";
import { TrackTile } from "../components/TrackTile";
import { greeting } from "../format";
import { mixNotice, mixTracks } from "../library/madeForYou";
import type { CurrentSong } from "../player/nowPlaying";
import type { Player } from "../player/usePlayer";
import { queries } from "../queries";
import type { Route } from "../route";
import { languageNames } from "./Taste";

const POPULAR_SHOWN = 6;
const RECENT_SHOWN = 6;
const RELEASES_SHOWN = 12;

type Props = {
  player: Player;
  nowPlaying: CurrentSong | null;
  onPlay: (tracks: readonly Track[], start: number) => void;
  onNavigate: (route: Route) => void;
  onOpenSearch: () => void;
};

export function HomeScreen({ player, nowPlaying, onPlay, onNavigate, onOpenSearch }: Props) {
  const charts = useQuery(queries.charts());
  const taste = useQuery(queries.taste());
  // Loaded each time Home opens, so it includes what played since. If the server is down, the
  // charts below already say so.
  const recent = useQuery(queries.recent(RECENT_SHOWN));
  // The artists played most, then those picked on "Artists you like". Read from this computer, so
  // it shows at once and needs no YouTube.
  const artists = useQuery(queries.favouriteArtists());
  const madeForYou = useQueries({ queries: queries.madeForYou(artists.data ?? []) });
  const personalTracks = mixTracks(madeForYou.map((result) => result.data ?? []));
  const madeTracks = personalTracks.length ? personalTracks : (charts.data?.trending ?? []);
  const failed = madeForYou.filter((result) => result.isError && !result.isFetching);
  const notice = mixNotice({
    pending: madeForYou.some((result) => result.isPending || result.isFetching),
    failed: failed.length,
    total: madeForYou.length,
    personal: personalTracks.length > 0,
    fallback: madeTracks.length > 0 && personalTracks.length === 0,
  });
  const retryMix = failed.length
    ? () => {
        for (const result of failed) void result.refetch();
      }
    : undefined;
  const artistFailed = artists.isError && !artists.data && !artists.isFetching;
  const artistNotice = !artists.data
    ? artistFailed
      ? "Couldn't load your favourite artists." +
        (madeTracks.length ? " Showing popular tracks instead." : "")
      : artists.isFetching && madeTracks.length
        ? "Loading your favourite artists. Showing popular tracks instead."
        : undefined
    : undefined;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <button
          type="button"
          className="search-link"
          style={{ flex: 1, minWidth: 0 }}
          aria-keyshortcuts="Control+K"
          onClick={onOpenSearch}
        >
          <SearchIcon />
          <span className="grow">What do you want to play?</span>
          <kbd className="key">Ctrl K</kbd>
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 0, flexShrink: 0 }}>
          <button
            type="button"
            className="icon-btn"
            aria-label="Stats"
            title="Stats"
            onClick={() => onNavigate({ name: "stats", range: "month" })}
            style={{ width: 34, height: 36 }}
          >
            <StatsIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Settings"
            title="Settings"
            onClick={() => onNavigate({ name: "settings" })}
            style={{ width: 34, height: 36 }}
          >
            <SettingsIcon />
          </button>
        </div>
      </div>

      <section className="section" aria-labelledby="greeting">
        <h1 id="greeting" className="greeting">
          {greeting(new Date().getHours())}
        </h1>
        <ResumeCard player={player} />
      </section>

      {recent.data && recent.data.length > 0 && (
        <section className="section" aria-labelledby="jump-back">
          <h2 id="jump-back" className="section-title">
            Jump back in
          </h2>
          <div className="tile-grid">
            {recent.data.map((track, i) => (
              <TrackTile
                key={track.id}
                track={track}
                nowPlaying={nowPlaying}
                onPlay={() => onPlay(recent.data, i)}
              />
            ))}
          </div>
        </section>
      )}

      {artists.data && artists.data.length > 0 && (
        <section className="section" aria-labelledby="your-artists">
          <div className="section-row">
            <h2 id="your-artists" className="section-title">
              Your artists
            </h2>
            <button
              type="button"
              className="pill-btn"
              onClick={() => onNavigate({ name: "taste" })}
            >
              Edit
            </button>
          </div>
          <ArtistRow artists={artists.data} onOpen={(id) => onNavigate({ name: "artist", id })} />
        </section>
      )}

      {(madeTracks.length > 0 || notice || artistNotice) && (
        <MadeForYou
          tracks={madeTracks}
          nowPlaying={nowPlaying}
          onPlay={onPlay}
          notice={artistNotice ?? notice}
          onRetry={artistFailed ? () => void artists.refetch() : retryMix}
        />
      )}

      {charts.isPending && <Loading />}
      {charts.isError && !charts.data && (
        <LoadError what="what is popular" error={charts.error} onRetry={() => charts.refetch()} />
      )}
      {charts.data && charts.data.trending.length > 0 && (
        <section className="section" aria-labelledby="popular">
          <div className="section-row">
            <h2 id="popular" className="section-title">
              Popular right now
            </h2>
            <span className="section-note">
              {taste.data?.languages.length ? `${languageNames(taste.data.languages)} · ` : ""}
              <button
                type="button"
                className="link-btn"
                onClick={() => onNavigate({ name: "taste" })}
              >
                {taste.data?.languages.length ? "Change" : "Pick your languages"}
              </button>
            </span>
          </div>
          <div className="tile-grid">
            {charts.data.trending.slice(0, POPULAR_SHOWN).map((track, i) => (
              <TrackTile
                key={track.id}
                track={track}
                nowPlaying={nowPlaying}
                onPlay={() => onPlay(charts.data.trending, i)}
              />
            ))}
          </div>
        </section>
      )}
      {charts.data && charts.data.newReleases.length > 0 && (
        <section className="section" aria-labelledby="releases">
          <h2 id="releases" className="section-title">
            New releases
          </h2>
          <div className="card-grid">
            {charts.data.newReleases.slice(0, RELEASES_SHOWN).map((album) => (
              <AlbumCard
                key={album.id}
                album={album}
                onOpen={() => onNavigate({ name: "album", id: album.id })}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
