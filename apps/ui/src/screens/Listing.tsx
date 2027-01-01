import type { FeedCard, Track } from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import { getSong } from "../api";
import { Cover } from "../components/Cover";
import { PlayIcon } from "../components/Icons";
import { queries } from "../queries";
import type { Route } from "../route";

type Props = {
  id: string;
  params?: string | undefined;
  title?: string | undefined;
  onPlay: (tracks: readonly Track[], start: number) => void;
  onNavigate: (to: Route) => void;
};

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const isSongShelf = (title: string, items: readonly FeedCard[]) => {
  const t = title.toLowerCase();
  if (t.includes("song") || t.includes("track") || t.includes("top")) return true;
  if (items.length === 0) return false;
  const songs = items.filter((c) => c.kind === "song" || c.kind === "video").length;
  return songs / items.length >= 0.7;
};

export function ListingScreen({ id, params, title, onPlay, onNavigate }: Props) {
  const listing = useQuery(queries.listing(id, params));

  const openCard = async (card: FeedCard) => {
    if (card.kind === "artist") onNavigate({ name: "artist", id: card.id });
    else if (card.kind === "album") onNavigate({ name: "album", id: card.id });
    else if (card.kind === "song" || card.kind === "video") {
      try {
        const song = await getSong(card.id);
        onPlay([song], 0);
      } catch {
        // ignore unplayable item
      }
    } else if (card.browseId) {
      onNavigate({ name: "listing", id: card.browseId, params: card.params, title: card.title });
    }
  };

  return (
    <div className="listing-screen">
      <h1 className="listing-title">{title || listing.data?.title || "Browse"}</h1>
      {listing.isPending && (
        <div className="listing-skeleton" role="status" aria-busy="true" aria-label="Loading">
          <div className="skel-line skel-heading" />
          <div className="listing-song-rail">
            {["sk-g1", "sk-g2"].map((gk) => (
              <div key={gk} className="listing-song-group">
                {["sk-1", "sk-2", "sk-3", "sk-4"].map((rk) => (
                  <div key={`${gk}-${rk}`} className="listing-song-row">
                    <span className="skel-block skel-art-sm" />
                    <span className="listing-song-meta" style={{ gap: 6 }}>
                      <span className="skel-line skel-w-70" />
                      <span className="skel-line skel-w-45" />
                    </span>
                    <span className="skel-block skel-play" />
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="skel-line skel-heading" style={{ width: 170 }} />
          <div className="listing-card-rail">
            {["sk-c1", "sk-c2", "sk-c3"].map((ck) => (
              <div key={ck} className="listing-card">
                <span className="listing-card-art skel-block" />
                <span className="skel-line skel-w-80" />
                <span className="skel-line skel-w-55" />
              </div>
            ))}
          </div>
        </div>
      )}
      {listing.isError && <p className="explore-note explore-error">Could not load this page.</p>}

      {listing.data?.shelves.map((shelf) => {
        if (isSongShelf(shelf.title, shelf.items)) {
          const groups = chunk(shelf.items, 4);
          return (
            <section key={shelf.title} className="explore-section">
              <h2>{shelf.title}</h2>
              <div className="listing-song-rail">
                {groups.map((group) => (
                  <div
                    key={group[0] ? `${shelf.title}-${group[0].id}-${group[0].title}` : shelf.title}
                    className="listing-song-group"
                  >
                    {group.map((card) => (
                      <div key={`${card.id}-${card.title}`} className="listing-song-row">
                        <button
                          type="button"
                          className="listing-song-hit"
                          onClick={() => void openCard(card)}
                        >
                          <Cover
                            src={card.artworkUrl}
                            seed={card.id || card.title}
                            size={46}
                            radius={10}
                          />
                          <span className="listing-song-meta">
                            <span className="listing-song-title ellipsis">{card.title}</span>
                            <span className="listing-song-sub ellipsis">{card.subtitle}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="listing-song-play"
                          aria-label={`Play ${card.title}`}
                          onClick={() => void openCard(card)}
                        >
                          <PlayIcon size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          );
        }

        return (
          <section key={shelf.title} className="explore-section">
            <h2>{shelf.title}</h2>
            <div className="listing-card-rail">
              {shelf.items.map((card) => (
                <button
                  key={`${card.id}-${card.title}`}
                  type="button"
                  className="listing-card"
                  onClick={() => void openCard(card)}
                >
                  <span
                    className="listing-card-art"
                    style={card.kind === "artist" ? { borderRadius: "50%" } : undefined}
                  >
                    <Cover
                      src={card.artworkUrl}
                      seed={card.id || card.title}
                      radius={card.kind === "artist" ? "50%" : 12}
                    />
                  </span>
                  <span className="explore-card-title">{card.title}</span>
                  <span className="explore-card-sub">{card.subtitle}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}

      {listing.data && listing.data.items.length > 0 && (
        <section className="explore-section">
          <div className="explore-cards">
            {listing.data.items.map((card) => (
              <button
                key={`${card.id}-${card.title}`}
                type="button"
                className="explore-card"
                onClick={() => void openCard(card)}
              >
                <Cover
                  src={card.artworkUrl}
                  seed={card.id || card.title}
                  radius={card.kind === "artist" ? "50%" : 10}
                />
                <span className="explore-card-title">{card.title}</span>
                <span className="explore-card-sub">{card.subtitle}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
