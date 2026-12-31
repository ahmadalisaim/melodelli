import { type Track, videoIdOf } from "@melodelli/core";
import { type ReactNode, useState } from "react";
import { artistNames } from "../format";
import { useLibrary } from "../library/useLibrary";
import { useQueueActions } from "../player/queueActions";
import { RadioItem } from "../player/radio";
import { useNavigation } from "../route";
import { Cover } from "./Cover";
import {
  AddCircleIcon,
  AddQueueIcon,
  AlbumIcon,
  CheckedIcon,
  CloseIcon,
  HeartIcon,
  MoreIcon,
  PersonIcon,
  PlaylistAddIcon,
  PlayNextIcon,
  PlusIcon,
  ShareIcon,
} from "./Icons";
import { Menu } from "./Menu";
import { LikedCover, PlaylistCover } from "./PlaylistCover";

/** A round check: pink and ticked when on, an empty ring when off. */
export const Check = ({ on }: { on: boolean }) =>
  on ? <CheckedIcon /> : <span className="check-off" aria-hidden="true" />;

/**
 * The + beside a song: a menu of the user's playlists to tick and untick, and "New playlist".
 * With `more`, it is the song's "⋯" action sheet: header with cover & subtitle, Like, Play next,
 * Add to queue, Add to a playlist, Start a station, Download, Go to album/artist, Share, etc.
 */
export function AddToPlaylist({
  track,
  more,
}: {
  track: Track;
  more?: (close: (refocus?: boolean) => void) => ReactNode;
}) {
  const library = useLibrary();
  const navigation = useNavigation();
  const queueActions = useQueueActions();
  const [showPlaylists, setShowPlaylists] = useState(false);
  const { playlists } = library.state;
  const inside = library.playlistsWith(track.id);
  const liked = library.isLiked(track.id);
  const firstArtist = track.artists[0];
  const subtitle = track.album?.name
    ? `${artistNames(track)} • ${track.album.name}`
    : artistNames(track);

  const share = (close: (refocus?: boolean) => void) => {
    const vid = videoIdOf(track.id);
    const text = vid
      ? `https://music.youtube.com/watch?v=${vid}`
      : `${track.title} — ${artistNames(track)}`;
    close(false);
    navigator.clipboard?.writeText(text).then(
      () => queueActions?.notify(`Copied link for "${track.title}"`),
      () => queueActions?.notify(text),
    );
  };

  return (
    <Menu
      label={
        more
          ? `More for ${track.title}`
          : inside.length > 0
            ? `${track.title} is in ${inside.map((p) => p.name).join(", ")}. Change playlists`
            : `Add ${track.title} to a playlist`
      }
      className={
        more ? "icon-btn row-more" : `icon-btn add-btn${inside.length > 0 ? " in-playlist" : ""}`
      }
      icon={more ? <MoreIcon /> : inside.length > 0 ? <CheckedIcon /> : <AddCircleIcon />}
      menuLabel={more ? track.title : `Add ${track.title} to a playlist`}
      width={more ? 310 : 280}
      align="end"
    >
      {(close) =>
        more ? (
          <div className="song-menu">
            <div className="song-menu-head">
              <Cover src={track.artworkUrl} seed={track.id} size={42} radius={6} />
              <div className="track-text grow">
                <span className="track-title ellipsis">{track.title}</span>
                <span className="track-artist ellipsis">{subtitle}</span>
              </div>
              <button
                type="button"
                className="ctrl-close"
                aria-label="Close menu"
                onClick={() => {
                  setShowPlaylists(false);
                  close();
                }}
              >
                <CloseIcon />
              </button>
            </div>
            <hr className="menu-divider" />
            {showPlaylists ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => setShowPlaylists(false)}
                >
                  <PlaylistAddIcon size={18} />
                  Back to song actions
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item menu-pick"
                  onClick={async () => {
                    setShowPlaylists(false);
                    close(false);
                    const playlist = await library.createPlaylist([track]);
                    if (playlist)
                      navigation.open({ name: "playlist", id: playlist.id, fresh: true });
                  }}
                >
                  <span className="menu-thumb">
                    <PlusIcon size={18} />
                  </span>
                  New playlist
                </button>
                {playlists.map((p) => {
                  const has = p.trackIds.includes(track.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={has}
                      className="menu-item menu-pick"
                      onClick={() =>
                        has
                          ? library.removeFromPlaylist(p.id, track)
                          : library.addToPlaylist(p.id, [track])
                      }
                    >
                      <PlaylistCover
                        covers={p.covers}
                        songs={p.trackIds.length}
                        seed={p.id}
                        size={32}
                        radius={4}
                      />
                      <span className="menu-name ellipsis">{p.name}</span>
                      <Check on={has} />
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={liked}
                  className="menu-item"
                  onClick={() => {
                    library.toggleLike(track);
                    close();
                  }}
                >
                  <HeartIcon filled={liked} size={18} />
                  {liked ? "Liked" : "Like"}
                </button>
                {queueActions && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        queueActions.playNext(track);
                        close();
                      }}
                    >
                      <PlayNextIcon size={18} />
                      Play next
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        queueActions.addToQueue(track);
                        close();
                      }}
                    >
                      <AddQueueIcon size={18} />
                      Add to Queued songs
                    </button>
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => setShowPlaylists(true)}
                >
                  <PlaylistAddIcon size={18} />
                  <span className="grow" style={{ textAlign: "left" }}>
                    Add to a playlist
                  </span>
                </button>
                {videoIdOf(track.id) && (
                  <RadioItem source={{ from: "song", track }} close={close} />
                )}
                {more(close)}
                {(track.album?.id || firstArtist?.id) && <hr className="menu-divider" />}
                {track.album?.id && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item menu-two-line"
                    onClick={() => {
                      close(false);
                      navigation.open({ name: "album", id: track.album?.id ?? "" });
                    }}
                  >
                    <AlbumIcon size={18} />
                    <span className="menu-stack">
                      <span>Go to the album</span>
                      <span className="muted ellipsis">{track.album.name}</span>
                    </span>
                  </button>
                )}
                {firstArtist?.id && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      close(false);
                      navigation.open({ name: "artist", id: firstArtist.id ?? "" });
                    }}
                  >
                    <PersonIcon size={18} />
                    <span className="ellipsis">Go to {firstArtist.name}</span>
                  </button>
                )}
                <hr className="menu-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => share(close)}
                >
                  <ShareIcon size={18} />
                  Share
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <span className="menu-title">Add to playlist</span>
            <button
              type="button"
              role="menuitem"
              className="menu-item menu-pick"
              onClick={async () => {
                close(false);
                const playlist = await library.createPlaylist([track]);
                if (playlist) navigation.open({ name: "playlist", id: playlist.id, fresh: true });
              }}
            >
              <span className="menu-thumb">
                <PlusIcon size={18} />
              </span>
              New playlist
            </button>
            <hr className="menu-divider" />
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={liked}
              className="menu-item menu-pick"
              onClick={() => library.toggleLike(track)}
            >
              <LikedCover size={32} radius={4} />
              <span className="menu-name ellipsis">Liked songs</span>
              <Check on={liked} />
            </button>
            {playlists.map((p) => {
              const has = p.trackIds.includes(track.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={has}
                  className="menu-item menu-pick"
                  onClick={() =>
                    has
                      ? library.removeFromPlaylist(p.id, track)
                      : library.addToPlaylist(p.id, [track])
                  }
                >
                  <PlaylistCover
                    covers={p.covers}
                    songs={p.trackIds.length}
                    seed={p.id}
                    size={32}
                    radius={4}
                  />
                  <span className="menu-name ellipsis">{p.name}</span>
                  <Check on={has} />
                </button>
              );
            })}
            {videoIdOf(track.id) && (
              <>
                <hr className="menu-divider" />
                <RadioItem source={{ from: "song", track }} close={close} />
              </>
            )}
            <button
              type="button"
              role="menuitem"
              className="menu-item menu-done"
              onClick={() => close()}
            >
              Done
            </button>
          </>
        )
      }
    </Menu>
  );
}
