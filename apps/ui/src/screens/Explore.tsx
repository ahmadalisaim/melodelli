import type { FeedCard, Track } from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import { getSong } from "../api";
import { ConcertsIcon, DiscIcon, RadioIcon, RetryIcon, StudioIcon } from "../components/Icons";
import type { CurrentSong } from "../player/nowPlaying";
import { queries } from "../queries";
import type { Route } from "../route";

type Props = {
  nowPlaying: CurrentSong | null;
  onPlay: (tracks: readonly Track[], start: number) => void;
  onNavigate: (to: Route) => void;
};

export function ExploreScreen({ onPlay, onNavigate }: Props) {
  const explore = useQuery(queries.explore());

  const openCard = async (card: FeedCard) => {
    if (card.kind === "artist") {
      onNavigate({ name: "artist", id: card.id });
    } else if (card.kind === "album") {
      onNavigate({ name: "album", id: card.id });
    } else if (card.kind === "song" || card.kind === "video") {
      try {
        const song = await getSong(card.id);
        onPlay([song], 0);
      } catch {
        // ignore unplayable card
      }
    } else if (card.browseId) {
      onNavigate({ name: "listing", id: card.browseId, params: card.params, title: card.title });
    }
  };

  return (
    <div className="explore-screen">
      <header className="explore-header">
        <h1>Explore</h1>
        <button
          type="button"
          className="explore-refresh"
          aria-label="Refresh Explore"
          disabled={explore.isFetching}
          onClick={() => void explore.refetch()}
        >
          <RetryIcon />
        </button>
      </header>

      <section className="explore-features" aria-label="Explore sections">
        {[
          {
            title: "New releases",
            sub: "Albums and singles",
            icon: <DiscIcon size={18} />,
            action: () =>
              onNavigate({ name: "listing", id: "FEmusic_new_releases", title: "New releases" }),
          },
          {
            title: "Free FLAC music",
            sub: "Concerts and albums",
            icon: <ConcertsIcon />,
            action: () => onNavigate({ name: "concerts" }),
          },
          {
            title: "Radio",
            sub: "50,000 stations",
            icon: <RadioIcon size={18} />,
            action: () => onNavigate({ name: "radio" }),
          },
          {
            title: "Studio",
            sub: "Shape your sound",
            icon: <StudioIcon />,
            action: () => onNavigate({ name: "studio" }),
          },
        ].map((card) => (
          <button key={card.title} type="button" className="explore-feature" onClick={card.action}>
            <span className="explore-feature-icon" aria-hidden="true">
              {card.icon}
            </span>
            <span className="explore-feature-title ellipsis">{card.title}</span>
            <span className="explore-feature-sub ellipsis">{card.sub}</span>
          </button>
        ))}
      </section>

      {explore.isPending && <p className="explore-note">Loading Explore…</p>}
      {explore.isError && (
        <p className="explore-note explore-error">
          Could not reach YouTube Music for Explore right now.
        </p>
      )}

      {explore.data && (
        <>
          {explore.data.trending.length > 0 && (
            <section className="explore-section">
              <h2>Trending now</h2>
              <div className="explore-trending">
                {explore.data.trending.slice(0, 10).map((t, i) => (
                  <button
                    key={t.id}
                    type="button"
                    className="explore-track"
                    onClick={() => onPlay(explore.data.trending, i)}
                  >
                    <span className="explore-track-num">{i + 1}</span>
                    {t.artworkUrl && (
                      <img
                        src={t.artworkUrl}
                        alt=""
                        width={42}
                        height={42}
                        className="explore-track-img"
                      />
                    )}
                    <span className="explore-track-meta">
                      <span className="explore-track-title ellipsis">{t.title}</span>
                      <span className="explore-track-artist ellipsis">
                        {t.artists.map((a) => a.name).join(", ")}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {explore.data.newReleases.length > 0 && (
            <section className="explore-section">
              <h2>New albums &amp; singles</h2>
              <div className="explore-cards">
                {explore.data.newReleases.slice(0, 12).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="explore-card"
                    onClick={() => onNavigate({ name: "album", id: a.id })}
                  >
                    {a.artworkUrl && <img src={a.artworkUrl} alt="" className="explore-card-img" />}
                    <span className="explore-card-title">{a.title}</span>
                    <span className="explore-card-sub">{a.subtitle}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {explore.data.moods.map((section) => (
            <section key={section.title || "moods"} className="explore-section">
              <h2>{section.title || "Moods & genres"}</h2>
              <div className="explore-moods">
                {section.items.map((item) => (
                  <button
                    key={`${item.title}-${item.params}`}
                    type="button"
                    className="explore-mood"
                    onClick={() =>
                      onNavigate({
                        name: "listing",
                        id: "FEmusic_moods_and_genres_category",
                        params: item.params,
                        title: item.title,
                      })
                    }
                  >
                    <span
                      className="explore-mood-dot"
                      aria-hidden="true"
                      style={{ background: item.color ?? "var(--text-3)" }}
                    />
                    <span className="explore-mood-label ellipsis">{item.title}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}

          {explore.data.shelves.map((shelf) => (
            <section key={shelf.title} className="explore-section">
              <h2>{shelf.title}</h2>
              <div className="explore-cards">
                {shelf.items.slice(0, 12).map((card) => (
                  <button
                    key={`${card.id}-${card.title}`}
                    type="button"
                    className="explore-card"
                    onClick={() => void openCard(card)}
                  >
                    {card.artworkUrl && (
                      <img
                        src={card.artworkUrl}
                        alt=""
                        className="explore-card-img"
                        style={card.kind === "artist" ? { borderRadius: "50%" } : undefined}
                      />
                    )}
                    <span className="explore-card-title">{card.title}</span>
                    <span className="explore-card-sub">{card.subtitle}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
