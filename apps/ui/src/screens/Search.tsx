import {
  type Artist,
  type ArtistSummary,
  type ExternalImportPreview,
  parseYoutubeLink,
  problemText,
  type SearchKind,
  type SearchResults,
  type Track,
  type YoutubeLink,
} from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { getExternalImportPreview, linkProblem, postPlaylist } from "../api";
import { ArtistRow } from "../components/ArtistRow";
import { Cover } from "../components/Cover";
import { CloseIcon, SearchIcon } from "../components/Icons";
import { LinkNote } from "../components/LinkNote";
import { ListPlayButton } from "../components/ListActions";
import { PlayButton } from "../components/PlayButton";
import { searchFailure } from "../components/Status";
import { TrackList } from "../components/TrackList";
import { artistNames } from "../format";
import { useGuess } from "../player/guess";
import { type CurrentSong, isPlaying } from "../player/nowPlaying";
import type { Notify, Player } from "../player/usePlayer";
import { queries } from "../queries";
import type { Route } from "../route";
import { useSearchResults } from "../useSearchResults";
import { enterAction, SONGS_SHOWN } from "./enter";
import { ImportCard } from "./ImportCard";

const ARTISTS_SHOWN = 6;

/** A request to focus the search box. A new object each time, so the same request twice still runs. */
export type FocusRequest = { selectAll: boolean };

type Props = {
  active?: boolean;
  query: string;
  onQuery: (query: string) => void;
  focus: FocusRequest;
  nowPlaying: CurrentSong | null;
  player: Player;
  /** Play a list from a song, or pause or resume it when it is the song loaded. */
  onPlay: (tracks: readonly Track[], start: number) => void;
  onNavigate: (route: Route) => void;
  notify: Notify;
};

const EXTERNAL_SERVICE_RE =
  /^https?:\/\/(?:open\.spotify\.com|music\.apple\.com|(?:www\.)?deezer\.com|tidal\.com|(?:www\.)?jiosaavn\.com|gaana\.com)\//i;

const SEARCH_TABS: readonly { id: SearchKind; label: string }[] = [
  { id: "all", label: "All" },
  { id: "songs", label: "Songs" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "playlists", label: "Playlists" },
  { id: "videos", label: "Videos" },
];

export function SearchScreen(props: Props) {
  const {
    active = true,
    query,
    onQuery,
    focus,
    nowPlaying,
    player,
    onPlay,
    onNavigate,
    notify,
  } = props;
  const input = useRef<HTMLInputElement>(null);
  const trimmed = query.trim();
  const link = parseYoutubeLink(trimmed);
  const isExternalUrl = !link && EXTERNAL_SERVICE_RE.test(trimmed);
  const [tab, setTab] = useState<SearchKind>("all");
  const { data: results, fresh, error } = useSearchResults(link || isExternalUrl ? "" : trimmed);
  const tabbed = useQuery({
    ...queries.searchTabbed(trimmed, tab),
    enabled: Boolean(trimmed && !link && !isExternalUrl && tab !== "all"),
  });
  const songs = results?.songs.slice(0, SONGS_SHOWN) ?? [];
  const artists = results?.artists.slice(0, ARTISTS_SHOWN) ?? [];
  const topArtist = results?.topArtist ?? null;
  // The top artist's page: its top songs are what the card's Play button and Enter play.
  const topArtistPage = useQuery({ ...queries.artist(topArtist?.id ?? ""), enabled: !!topArtist });
  const client = useQueryClient();

  useEffect(() => {
    if (!active) return;
    const el = input.current;
    if (!el) return;
    el.focus();
    if (focus.selectAll) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [active, focus]);

  const playList = (list: readonly Track[], start: number) => {
    const track = list[start];
    if (!track) return;
    // The song loaded already pauses or resumes, which needs no word.
    if (track.id !== nowPlaying?.id) notify(`Playing ${track.title}`);
    onPlay(list, start);
  };

  /** Enter and Shift+Enter. Waits for the results when Enter comes before they arrive. */
  const act = async (shift: boolean) => {
    if (!trimmed || link?.kind === "refused" || link?.kind === "playlist") return;
    let data: SearchResults;
    let artist: Artist | null = null;
    try {
      data =
        link?.kind === "song"
          ? {
              songs: [await client.fetchQuery(queries.song(link.videoId))],
              artists: [],
              topArtist: null,
            }
          : await client.fetchQuery(queries.search(trimmed));
      if (data.topArtist) artist = await client.fetchQuery(queries.artist(data.topArtist.id));
    } catch (e) {
      notify(link ? problemText(linkProblem(e)) : searchFailure(e), "error");
      return;
    }
    const enter = enterAction(data, shift, nowPlaying !== null, artist);
    if (!enter) return;
    player.dispatch(enter.action);
    notify(enter.message);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void act(e.shiftKey);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onQuery("");
    }
  };

  return (
    <>
      <div className="search-box">
        <label htmlFor="search" className="sr-only">
          Search songs and artists
        </label>
        <SearchIcon />
        <input
          ref={input}
          id="search"
          type="search"
          className="search-input"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="Search or paste a YouTube, Spotify, Apple, Deezer, Tidal, JioSaavn or Gaana link"
          aria-keyshortcuts="Control+K"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {query && (
          <button
            type="button"
            className="icon-btn search-clear"
            aria-label="Clear search"
            onClick={() => {
              onQuery("");
              input.current?.focus();
            }}
          >
            <CloseIcon />
          </button>
        )}
      </div>

      {!trimmed ? (
        <p className="muted">
          Find a song<span className="enter-hint">, then press Enter to play it</span>.
        </p>
      ) : isExternalUrl ? (
        <ExternalImportCard
          url={trimmed}
          notify={notify}
          onImported={(id) => onNavigate({ name: "playlist", id })}
        />
      ) : link?.kind === "playlist" ? (
        <ImportCard
          listId={link.listId}
          notify={notify}
          onCancel={() => {
            onQuery("");
            input.current?.focus();
          }}
        />
      ) : link?.kind === "refused" ? (
        <LinkNote problem={link.reason} />
      ) : link?.kind === "song" ? (
        <SongFromLink
          link={link}
          nowPlaying={nowPlaying}
          onPlay={(track) => playList([track], 0)}
        />
      ) : (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
            {SEARCH_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  padding: "6px 13px",
                  borderRadius: 999,
                  border: "1px solid var(--border, rgba(255,255,255,0.14))",
                  background: tab === t.id ? "var(--fg, #fff)" : "transparent",
                  color: tab === t.id ? "var(--bg, #111)" : "inherit",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab !== "all" ? (
            <TabbedResultsView
              kind={tab}
              data={tabbed.data}
              loading={tabbed.isPending}
              error={tabbed.isError}
              nowPlaying={nowPlaying}
              onPlay={playList}
              onNavigate={onNavigate}
            />
          ) : error && !fresh ? (
            <p className="status-title" role="alert">
              {searchFailure(error)}
            </p>
          ) : !results ? (
            <p className="muted" role="status">
              Searching…
            </p>
          ) : (
            <div className={fresh ? "results" : "results stale"}>
              {songs.length === 0 && !topArtist ? (
                fresh && (
                  <div className="status">
                    <p className="status-title">No songs match "{trimmed}"</p>
                    <p className="muted">Check the spelling, or try the artist's name.</p>
                  </div>
                )
              ) : (
                <div className="results-top">
                  {topArtist ? (
                    <TopResult
                      cover={
                        <Cover
                          src={topArtist.artworkUrl}
                          seed={topArtist.id}
                          size={96}
                          radius="50%"
                        />
                      }
                      title={topArtist.name}
                      subtitle="Artist"
                      hint="to play their top songs"
                      onOpen={() => onNavigate({ name: "artist", id: topArtist.id })}
                      play={
                        <ListPlayButton
                          player={player}
                          tracks={topArtistPage.data?.topSongs ?? []}
                          name={topArtist.name}
                        />
                      }
                    />
                  ) : (
                    <SongTopResult
                      track={songs[0] as Track}
                      playing={isPlaying(nowPlaying, (songs[0] as Track).id)}
                      onPlay={() => playList(songs, 0)}
                    />
                  )}
                  {songs.length > 0 && (
                    <section className="section results-songs" aria-labelledby="songs-heading">
                      <h2 id="songs-heading" className="section-title">
                        Songs
                      </h2>
                      <TrackList
                        tracks={songs}
                        nowPlaying={nowPlaying}
                        highlightFirst={!topArtist}
                        onPlay={(i) => playList(songs, i)}
                      />
                    </section>
                  )}
                </div>
              )}
              {artists.length > 0 && (
                <Artists artists={artists} onOpen={(id) => onNavigate({ name: "artist", id })} />
              )}
            </div>
          )}
        </>
      )}

      <p className="key-hints">
        <span>
          <kbd className="key">Enter</kbd> Play
        </span>
        <span>
          <kbd className="key">Shift Enter</kbd> Add to queue
        </span>
        <span>
          <kbd className="key">Esc</kbd> Clear
        </span>
        <span>
          <kbd className="key">Ctrl V</kbd> Paste a YouTube playlist link to import it
        </span>
      </p>
    </>
  );
}

/** A pasted song link: that one song, with Play, Like and Add to playlist. */
function SongFromLink({
  link,
  nowPlaying,
  onPlay,
}: {
  link: Extract<YoutubeLink, { kind: "song" }>;
  nowPlaying: CurrentSong | null;
  onPlay: (track: Track) => void;
}) {
  const song = useQuery(queries.song(link.videoId));
  return (
    <div className="results">
      {link.refused && <LinkNote problem={link.refused} />}
      {song.isError && !song.data ? (
        <LinkNote problem={linkProblem(song.error)} onRetry={() => song.refetch()} />
      ) : !song.data ? (
        <p className="muted" role="status">
          Finding the song…
        </p>
      ) : (
        <div className="results-top">
          <SongTopResult
            heading="Song from your link"
            track={song.data}
            playing={isPlaying(nowPlaying, song.data.id)}
            onPlay={() => onPlay(song.data)}
          />
          <section className="section results-songs" aria-labelledby="songs-heading">
            <h2 id="songs-heading" className="section-title">
              Songs
            </h2>
            <TrackList
              tracks={[song.data]}
              nowPlaying={nowPlaying}
              highlightFirst
              onPlay={() => onPlay(song.data)}
            />
          </section>
        </div>
      )}
    </div>
  );
}

function SongTopResult({
  heading,
  track,
  playing,
  onPlay,
}: {
  heading?: string;
  track: Track;
  playing: boolean;
  onPlay: () => void;
}) {
  useGuess(track);
  return (
    <TopResult
      {...(heading ? { heading } : {})}
      cover={<Cover src={track.artworkUrl} seed={track.id} size={96} radius={8} />}
      title={track.title}
      subtitle={`Song · ${artistNames(track)}`}
      hint="to play it"
      play={
        <PlayButton
          label={playing ? `Pause ${track.title}` : `Play ${track.title}`}
          playing={playing}
          onClick={onPlay}
        />
      }
    />
  );
}

/** The big card beside the songs: what Enter plays. With `onOpen` the whole card opens it. */
function TopResult({
  heading = "Top result",
  cover,
  title,
  subtitle,
  hint,
  play,
  onOpen,
}: {
  heading?: string;
  cover: ReactNode;
  title: string;
  subtitle: string;
  hint: string;
  play: ReactNode;
  onOpen?: () => void;
}) {
  const text = (
    <>
      <span className="top-title">{title}</span>
      <span className="muted">{subtitle}</span>
    </>
  );
  return (
    <section className="section results-best" aria-labelledby="top-heading">
      <h2 id="top-heading" className="section-title">
        {heading}
      </h2>
      <div className="top-card">
        {cover}
        <div className="top-card-row">
          {onOpen ? (
            <button type="button" className="track-text top-card-open" onClick={onOpen}>
              {text}
            </button>
          ) : (
            <span className="track-text">{text}</span>
          )}
          {play}
        </div>
      </div>
      <span className="hint enter-hint">
        Press <kbd className="key key-strong">Enter</kbd> {hint}
      </span>
    </section>
  );
}

function Artists({
  artists,
  onOpen,
}: {
  artists: readonly ArtistSummary[];
  onOpen: (id: string) => void;
}) {
  return (
    <section className="section" aria-labelledby="artists-heading">
      <h2 id="artists-heading" className="section-title">
        Artists
      </h2>
      <ArtistRow artists={artists} onOpen={onOpen} />
    </section>
  );
}

function ExternalImportCard({
  url,
  notify,
  onImported,
}: {
  url: string;
  notify: Notify;
  onImported: (id: import("@melodelli/core").PlaylistId) => void;
}) {
  const [preview, setPreview] = useState<ExternalImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setPreview(null);
    setError(null);
    getExternalImportPreview(url)
      .then((res) => active && setPreview(res))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not read playlist"));
    return () => {
      active = false;
    };
  }, [url]);

  if (error)
    return (
      <p className="status-title" role="alert">
        {error}
      </p>
    );
  if (!preview) return <p className="muted">Reading playlist and matching songs…</p>;

  const save = async () => {
    setSaving(true);
    try {
      const made = await postPlaylist({ name: preview.name, tracks: preview.tracks });
      notify(`Imported ${preview.tracks.length} songs into "${made.name}"`);
      onImported(made.id);
    } catch {
      notify("Could not save playlist", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        padding: 18,
        borderRadius: 14,
        border: "1px solid var(--border, rgba(255,255,255,0.12))",
        background: "var(--surface, rgba(255,255,255,0.04))",
        display: "grid",
        gap: 12,
      }}
    >
      <div>
        <div style={{ fontSize: 12, opacity: 0.65, textTransform: "uppercase" }}>
          {preview.source} playlist import
        </div>
        <h2 style={{ margin: "2px 0 0", fontSize: 20 }}>{preview.name}</h2>
        <p style={{ margin: "4px 0 0", opacity: 0.7, fontSize: 13 }}>
          Matched {preview.tracks.length} songs
          {preview.unmatched.length > 0 ? ` · ${preview.unmatched.length} unmatched` : ""}
        </p>
      </div>
      <div>
        <button
          type="button"
          className="white-pill"
          disabled={saving || preview.tracks.length === 0}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : `Save playlist (${preview.tracks.length})`}
        </button>
      </div>
    </div>
  );
}

function TabbedResultsView({
  kind,
  data,
  loading,
  error,
  nowPlaying,
  onPlay,
  onNavigate,
}: {
  kind: SearchKind;
  data: import("@melodelli/core").TabbedSearchResults | undefined;
  loading: boolean;
  error: boolean;
  nowPlaying: CurrentSong | null;
  onPlay: (tracks: readonly Track[], start: number) => void;
  onNavigate: (to: Route) => void;
}) {
  if (loading) return <p className="muted">Searching…</p>;
  if (error || !data) return <p className="status-title">Could not load search results.</p>;

  if (kind === "songs") {
    return (
      <TrackList
        tracks={data.songs}
        nowPlaying={nowPlaying}
        onPlay={(i) => onPlay(data.songs, i)}
      />
    );
  }
  if (kind === "videos") {
    return (
      <TrackList
        tracks={data.videos}
        nowPlaying={nowPlaying}
        onPlay={(i) => onPlay(data.videos, i)}
      />
    );
  }
  if (kind === "artists") {
    return <ArtistRow artists={data.artists} onOpen={(id) => onNavigate({ name: "artist", id })} />;
  }
  if (kind === "albums") {
    return (
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
          gap: 14,
        }}
      >
        {data.albums.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => onNavigate({ name: "album", id: a.id })}
            style={{
              padding: 0,
              border: "none",
              background: "transparent",
              color: "inherit",
              textAlign: "left",
              cursor: "pointer",
              display: "grid",
              gap: 6,
            }}
          >
            {a.artworkUrl && (
              <img
                src={a.artworkUrl}
                alt=""
                style={{ width: "100%", aspectRatio: "1", borderRadius: 10, objectFit: "cover" }}
              />
            )}
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{a.title}</span>
            <span style={{ opacity: 0.65, fontSize: 12 }}>{a.subtitle}</span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
        gap: 14,
      }}
    >
      {data.playlists.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() =>
            p.browseId && onNavigate({ name: "listing", id: p.browseId, title: p.title })
          }
          style={{
            padding: 0,
            border: "none",
            background: "transparent",
            color: "inherit",
            textAlign: "left",
            cursor: "pointer",
            display: "grid",
            gap: 6,
          }}
        >
          {p.artworkUrl && (
            <img
              src={p.artworkUrl}
              alt=""
              style={{ width: "100%", aspectRatio: "1", borderRadius: 10, objectFit: "cover" }}
            />
          )}
          <span style={{ fontWeight: 600, fontSize: 13.5 }}>{p.title}</span>
          <span style={{ opacity: 0.65, fontSize: 12 }}>{p.subtitle}</span>
        </button>
      ))}
    </div>
  );
}
