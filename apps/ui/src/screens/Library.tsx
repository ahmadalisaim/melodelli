import type { Track } from "@melodelli/core";
import { useState } from "react";
import { getPlaylist } from "../api";
import { FindBox } from "../components/FindBox";
import {
  DownloadIcon,
  FolderIcon,
  GridIcon,
  ListIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SettingsIcon,
  SortIcon,
} from "../components/Icons";
import { LikedCover, PlaylistCover } from "../components/PlaylistCover";
import { LoadError, Loading } from "../components/Status";
import { formatAgo, songCount } from "../format";
import {
  arrangeLibrary,
  type LibrarySort,
  NEXT_SORT,
  type Shelf,
  SORT_LABEL,
  shelfName,
} from "../library/arrange";
import { matchesName } from "../library/find";
import { ruleSummary, type SmartPlaylist } from "../library/smartPlaylists";
import { useLibrary } from "../library/useLibrary";
import { inAndroidApp } from "../platform";
import { usePaused } from "../player/nowPlaying";
import type { Notify, Player } from "../player/usePlayer";
import { useNavigation } from "../route";
import { type LibraryView, loadLibraryView, saveLibraryView } from "../storage";
import { type SmartLibraryControls, SmartPlaylists } from "./SmartPlaylists";
import "./library.css";

type Props = { player: Player; notify: Notify; active: boolean };

/** Liked songs and every playlist, as cards or as a list. */
export function LibraryScreen({ player, notify, active }: Props) {
  const library = useLibrary();
  const navigation = useNavigation();
  const { state } = library;
  const paused = usePaused(player.audio);
  const queuedIds = player.state.queue.items
    .filter((t) => !player.state.suggested.has(t))
    .map((t) => t.id);
  /** The queue holds this shelf's songs, in its order: its button pauses and resumes. */
  const queued = (shelf: Shelf) => {
    const ids =
      shelf.kind === "liked" ? state.likes.map((l) => l.track.id) : shelf.playlist.trackIds;
    return (
      ids.length > 0 && ids.length === queuedIds.length && ids.every((id, i) => id === queuedIds[i])
    );
  };
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<LibrarySort>("recent");
  const [view, setView] = useState<LibraryView>(loadLibraryView);
  const regularShelves = arrangeLibrary(state.playlists, state.likes, sort, query);
  const now = Date.now();

  const changeView = (next: LibraryView) => {
    setView(next);
    saveLibraryView(next);
  };

  const newPlaylist = async () => {
    const playlist = await library.createPlaylist();
    if (playlist) navigation.open({ name: "playlist", id: playlist.id, fresh: true });
  };

  const open = (shelf: Shelf) =>
    navigation.open(
      shelf.kind === "liked" ? { name: "liked" } : { name: "playlist", id: shelf.playlist.id },
    );

  const play = async (shelf: Shelf) => {
    if (queued(shelf)) return player.togglePlay();
    let tracks: Track[];
    if (shelf.kind === "liked") tracks = state.likes.map((l) => l.track);
    else {
      try {
        tracks = (await getPlaylist(shelf.playlist.id))?.tracks.map((t) => t.track) ?? [];
      } catch {
        notify(
          `Couldn't play ${shelf.playlist.name}. Check that the Melodelli server is running.`,
          "error",
        );
        return;
      }
    }
    if (tracks.length > 0) player.dispatch({ type: "playNow", tracks, start: 0, loop: true });
  };

  const songs = (shelf: Shelf) =>
    shelf.kind === "liked" ? shelf.songs : shelf.playlist.trackIds.length;
  const updated = (shelf: Shelf) =>
    shelf.kind === "liked" ? shelf.updatedAt : shelf.playlist.updatedAt;
  const cover = (shelf: Shelf, size?: number) =>
    shelf.kind === "liked" ? (
      <LikedCover radius={size ? 6 : 8} {...(size ? { size } : {})} />
    ) : (
      <PlaylistCover
        covers={shelf.playlist.covers}
        songs={shelf.playlist.trackIds.length}
        seed={shelf.playlist.id}
        radius={size ? 6 : 8}
        {...(size ? { size } : {})}
      />
    );

  type Entry = Shelf | { kind: "smart"; playlist: SmartPlaylist };
  const renderLibrary = (smart?: SmartLibraryControls) => {
    const shelves: Entry[] = [
      ...regularShelves,
      ...(smart?.items ?? [])
        .filter((p) => matchesName(p.name, query))
        .map((playlist): Entry => ({ kind: "smart", playlist })),
    ];
    shelves.sort((a, b) => {
      if (a.kind === "liked") return -1;
      if (b.kind === "liked") return 1;
      return sort === "name"
        ? a.playlist.name.localeCompare(b.playlist.name, undefined, {
            sensitivity: "base",
            numeric: true,
          })
        : b.playlist.updatedAt - a.playlist.updatedAt;
    });
    const newChoice = (event: React.MouseEvent<HTMLButtonElement>) => {
      if (smart) smart.choose(event.currentTarget);
      else void newPlaylist();
    };
    return (
      <>
        <div className="library-head">
          <h1 className="library-title">Library</h1>
          <button type="button" className="white-pill" onClick={newChoice}>
            <PlusIcon />
            New playlist
          </button>
        </div>

        {/* At phone width the sidebar is hidden: what only it led to is here. */}
        <nav className="library-more" aria-label="More in your library">
          <button
            type="button"
            className="chip-btn"
            onClick={() => navigation.open({ name: "downloaded" })}
          >
            <DownloadIcon />
            Downloaded
          </button>
          {!inAndroidApp && (
            <button
              type="button"
              className="chip-btn"
              onClick={() => navigation.open({ name: "local" })}
            >
              <FolderIcon />
              Local files
            </button>
          )}
          <button
            type="button"
            className="chip-btn"
            onClick={() => navigation.open({ name: "settings" })}
          >
            <SettingsIcon />
            Settings
          </button>
        </nav>

        <div className="library-tools">
          <FindBox id="find-in-library" label="Find in library" value={query} onChange={setQuery} />
          <span className="grow" />
          <button
            type="button"
            className="chip-btn"
            aria-label={`Sort by ${SORT_LABEL[sort]}. Change sort`}
            onClick={() => setSort(NEXT_SORT[sort])}
          >
            <SortIcon />
            {SORT_LABEL[sort]}
          </button>
          <fieldset className="view-toggle" aria-label="View">
            <button
              type="button"
              aria-label="Grid view"
              aria-pressed={view === "grid"}
              onClick={() => changeView("grid")}
            >
              <GridIcon />
            </button>
            <button
              type="button"
              aria-label="List view"
              aria-pressed={view === "list"}
              onClick={() => changeView("list")}
            >
              <ListIcon />
            </button>
          </fieldset>
        </div>

        {smart?.panel}

        {state.status === "loading" && <Loading />}
        {state.status === "error" && <LoadError what="your library" onRetry={library.reload} />}
        {state.status === "ready" && shelves.length === 0 && (
          <div className="status">
            <p className="status-title">Nothing in your library matches "{query.trim()}"</p>
            <p className="muted">Check the spelling, or make a new playlist.</p>
          </div>
        )}

        {state.status === "ready" && shelves.length > 0 && view === "grid" && (
          <div className="card-grid">
            {query.trim() === "" && (
              <button type="button" className="lib-new" onClick={newChoice}>
                <PlusIcon size={32} />
                New playlist
              </button>
            )}
            {shelves.map((shelf) => {
              if (shelf.kind === "smart") {
                const entry = shelf.playlist;
                return (
                  <div key={`smart-${entry.id}`} className="lib-card smart-library-card">
                    <button
                      type="button"
                      className="card lib-open"
                      aria-label={`Open ${entry.name}`}
                      aria-description="Smart playlist"
                      onClick={() => smart?.open(entry.id)}
                    >
                      <PlaylistCover covers={[]} songs={0} seed={entry.id} radius={8} />
                      <span className="smart-name">
                        <span className="card-title ellipsis">{entry.name}</span>
                        <span className="smart-name-indicator" aria-hidden="true">
                          &#10022;
                        </span>
                      </span>
                      <span
                        className="card-sub smart-shelf-summary"
                        title={ruleSummary(entry.rule)}
                      >
                        <strong className="smart-badge">Smart</strong> {ruleSummary(entry.rule)}
                      </span>
                    </button>
                  </div>
                );
              }
              const name = shelfName(shelf);
              const count = songs(shelf);
              const playing = queued(shelf) && !paused;
              return (
                <div
                  key={shelf.kind === "liked" ? "liked" : shelf.playlist.id}
                  className="lib-card"
                >
                  <button type="button" className="card lib-open" onClick={() => open(shelf)}>
                    {cover(shelf)}
                    <span className="card-title ellipsis">{name}</span>
                    <span className="card-sub ellipsis">Playlist · {songCount(count)}</span>
                  </button>
                  {count > 0 && (
                    <button
                      type="button"
                      className="lib-play"
                      aria-label={playing ? `Pause ${name}` : `Play ${name}`}
                      data-playing={playing || undefined}
                      onClick={() => play(shelf)}
                    >
                      {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {state.status === "ready" && shelves.length > 0 && view === "list" && (
          <div className="lib-table">
            <div className="lib-grid lib-head" aria-hidden="true">
              <span>Name</span>
              <span className="lib-meta">Type</span>
              <span className="lib-meta">Songs</span>
              <span className="lib-meta">Updated</span>
            </div>
            <ul className="lib-list">
              {shelves.map((shelf) => {
                if (shelf.kind === "smart") {
                  const entry = shelf.playlist;
                  return (
                    <li key={`smart-${entry.id}`} className="smart-library-row">
                      <button
                        type="button"
                        className="lib-grid lib-row"
                        aria-label={`Open ${entry.name}`}
                        aria-description="Smart playlist"
                        onClick={() => smart?.open(entry.id)}
                      >
                        <span className="song-title">
                          <PlaylistCover
                            covers={[]}
                            songs={0}
                            seed={entry.id}
                            size={44}
                            radius={6}
                          />
                          <span className="smart-row-text">
                            <span className="smart-name">
                              <span className="track-title ellipsis">{entry.name}</span>
                              <span className="smart-name-indicator" aria-hidden="true">
                                &#10022;
                              </span>
                            </span>
                            <span className="card-sub ellipsis" title={ruleSummary(entry.rule)}>
                              {ruleSummary(entry.rule)}
                            </span>
                          </span>
                        </span>
                        <span className="lib-meta">
                          <strong className="smart-badge">Smart</strong>
                        </span>
                        <span className="lib-meta">Up to {entry.rule.limit}</span>
                        <span className="lib-meta">{formatAgo(entry.updatedAt, now)}</span>
                      </button>
                    </li>
                  );
                }
                const at = updated(shelf);
                return (
                  <li key={shelf.kind === "liked" ? "liked" : shelf.playlist.id}>
                    <button type="button" className="lib-grid lib-row" onClick={() => open(shelf)}>
                      <span className="song-title">
                        {cover(shelf, 44)}
                        <span className="track-title ellipsis">{shelfName(shelf)}</span>
                      </span>
                      <span className="lib-meta">Playlist</span>
                      <span className="lib-meta">{songCount(songs(shelf))}</span>
                      <span className="lib-meta">{at === null ? "" : formatAgo(at, now)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </>
    );
  };
  return active ? (
    <SmartPlaylists
      player={player}
      notify={notify}
      normal={() => void newPlaylist()}
      render={renderLibrary}
    />
  ) : (
    renderLibrary()
  );
}
