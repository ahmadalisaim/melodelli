import type { FeedCard, Track } from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import { getSong } from "../api";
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
    <div
      className="screen"
      style={{ padding: "4px 0 32px", display: "grid", gap: 24, minWidth: 0 }}
    >
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Explore</h1>
          <p style={{ margin: "4px 0 0", opacity: 0.7, fontSize: 14 }}>
            New releases, lossless live concerts, live radio, moods &amp; genres
          </p>
        </div>
      </header>

      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(135px, 100%), 1fr))",
          gap: 10,
          width: "100%",
          minWidth: 0,
        }}
      >
        {[
          {
            title: "New releases",
            sub: "Fresh albums & singles",
            action: () =>
              onNavigate({ name: "listing", id: "FEmusic_new_releases", title: "New releases" }),
          },
          {
            title: "Lossless concerts",
            sub: "Internet Archive FLAC",
            action: () => onNavigate({ name: "concerts" }),
          },
          {
            title: "Live radio",
            sub: "50,000+ global stations",
            action: () => onNavigate({ name: "radio" }),
          },
          {
            title: "Audio Studio",
            sub: "EQ, AutoEq & DSP moods",
            action: () => onNavigate({ name: "studio" }),
          },
        ].map((card) => (
          <button
            key={card.title}
            type="button"
            onClick={card.action}
            style={{
              textAlign: "left",
              padding: "16px 18px",
              borderRadius: 14,
              border: "1px solid var(--border, rgba(255,255,255,0.12))",
              background: "var(--surface, rgba(255,255,255,0.06))",
              color: "inherit",
              cursor: "pointer",
              display: "grid",
              gap: 4,
              minWidth: 0,
            }}
          >
            <span style={{ fontWeight: 650, fontSize: 15 }}>{card.title}</span>
            <span style={{ opacity: 0.65, fontSize: 12.5 }}>{card.sub}</span>
          </button>
        ))}
      </section>

      {explore.isPending && <p style={{ opacity: 0.65 }}>Loading Explore…</p>}
      {explore.isError && (
        <p style={{ color: "#f87171" }}>Could not reach YouTube Music for Explore right now.</p>
      )}

      {explore.data && (
        <>
          {explore.data.trending.length > 0 && (
            <section style={{ display: "grid", gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>Trending now</h2>
              <div style={{ display: "grid", gap: 4 }}>
                {explore.data.trending.slice(0, 10).map((t, i) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onPlay(explore.data.trending, i)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: "transparent",
                      color: "inherit",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span style={{ width: 22, opacity: 0.5, fontSize: 13 }}>{i + 1}</span>
                    {t.artworkUrl && (
                      <img
                        src={t.artworkUrl}
                        alt=""
                        width={42}
                        height={42}
                        style={{ borderRadius: 6, objectFit: "cover" }}
                      />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 14,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {t.title}
                      </div>
                      <div style={{ opacity: 0.65, fontSize: 12.5 }}>
                        {t.artists.map((a) => a.name).join(", ")}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {explore.data.newReleases.length > 0 && (
            <section style={{ display: "grid", gap: 12, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>New albums &amp; singles</h2>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(min(130px, 45%), 1fr))",
                  gap: 14,
                  width: "100%",
                  minWidth: 0,
                }}
              >
                {explore.data.newReleases.slice(0, 12).map((a) => (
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
                      minWidth: 0,
                    }}
                  >
                    {a.artworkUrl && (
                      <img
                        src={a.artworkUrl}
                        alt=""
                        style={{
                          width: "100%",
                          aspectRatio: "1",
                          borderRadius: 10,
                          objectFit: "cover",
                        }}
                      />
                    )}
                    <span style={{ fontWeight: 600, fontSize: 13.5 }}>{a.title}</span>
                    <span style={{ opacity: 0.65, fontSize: 12 }}>{a.subtitle}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {explore.data.moods.map((section) => (
            <section
              key={section.title || "moods"}
              style={{ display: "grid", gap: 12, minWidth: 0 }}
            >
              <h2 style={{ margin: 0, fontSize: 20 }}>{section.title || "Moods & genres"}</h2>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(min(130px, 45%), 1fr))",
                  gap: 10,
                  width: "100%",
                  minWidth: 0,
                }}
              >
                {section.items.map((item) => (
                  <button
                    key={`${item.title}-${item.params}`}
                    type="button"
                    onClick={() =>
                      onNavigate({
                        name: "listing",
                        id: "FEmusic_moods_and_genres_category",
                        params: item.params,
                        title: item.title,
                      })
                    }
                    style={{
                      padding: "12px 14px",
                      borderRadius: 10,
                      border: "1px solid var(--border, rgba(255,255,255,0.1))",
                      borderLeft: `4px solid ${item.color ?? "var(--accent, #888)"}`,
                      background: "var(--surface, rgba(255,255,255,0.05))",
                      color: "inherit",
                      fontWeight: 600,
                      fontSize: 13.5,
                      textAlign: "left",
                      cursor: "pointer",
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            </section>
          ))}

          {explore.data.shelves.map((shelf) => (
            <section key={shelf.title} style={{ display: "grid", gap: 12, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>{shelf.title}</h2>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(min(130px, 45%), 1fr))",
                  gap: 14,
                  width: "100%",
                  minWidth: 0,
                }}
              >
                {shelf.items.slice(0, 12).map((card) => (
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
                      minWidth: 0,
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
        </>
      )}
    </div>
  );
}
