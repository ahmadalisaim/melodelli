import type { FeedCard, Track } from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import { getSong } from "../api";
import { queries } from "../queries";
import type { Route } from "../route";

type Props = {
  id: string;
  params?: string | undefined;
  title?: string | undefined;
  onPlay: (tracks: readonly Track[], start: number) => void;
  onNavigate: (to: Route) => void;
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
        // ignore
      }
    } else if (card.browseId) {
      onNavigate({ name: "listing", id: card.browseId, params: card.params, title: card.title });
    }
  };

  return (
    <div className="screen" style={{ padding: "24px 28px 40px", display: "grid", gap: 24 }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>
        {title || listing.data?.title || "Browse"}
      </h1>
      {listing.isPending && <p style={{ opacity: 0.65 }}>Loading…</p>}
      {listing.isError && <p style={{ color: "#f87171" }}>Could not load this page.</p>}
      {listing.data?.shelves.map((shelf) => (
        <section key={shelf.title} style={{ display: "grid", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>{shelf.title}</h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
              gap: 14,
            }}
          >
            {shelf.items.map((card) => (
              <button
                key={`${card.id}-${card.title}`}
                type="button"
                onClick={() => void openCard(card)}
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
                {card.artworkUrl && (
                  <img
                    src={card.artworkUrl}
                    alt=""
                    style={{
                      width: "100%",
                      aspectRatio: "1",
                      borderRadius: card.kind === "artist" ? "50%" : 10,
                      objectFit: "cover",
                    }}
                  />
                )}
                <span style={{ fontWeight: 600, fontSize: 13.5 }}>{card.title}</span>
                <span style={{ opacity: 0.65, fontSize: 12 }}>{card.subtitle}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {listing.data && listing.data.items.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
            gap: 14,
          }}
        >
          {listing.data.items.map((card) => (
            <button
              key={`${card.id}-${card.title}`}
              type="button"
              onClick={() => void openCard(card)}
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
              {card.artworkUrl && (
                <img
                  src={card.artworkUrl}
                  alt=""
                  style={{ width: "100%", aspectRatio: "1", borderRadius: 10, objectFit: "cover" }}
                />
              )}
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>{card.title}</span>
              <span style={{ opacity: 0.65, fontSize: 12 }}>{card.subtitle}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
