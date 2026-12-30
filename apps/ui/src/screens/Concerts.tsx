import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { queries } from "../queries";
import type { Route } from "../route";

const SHELVES = [
  ["loved", "Most loved"],
  ["fresh", "Fresh uploads"],
  ["classics", "Classics"],
  ["rated", "Top rated"],
] as const;

type Props = {
  onNavigate: (to: Route) => void;
};

export function ConcertsScreen({ onNavigate }: Props) {
  const [shelf, setShelf] = useState<string>("loved");
  const [search, setSearch] = useState("");
  const concerts = useQuery(queries.concerts(shelf, search));

  return (
    <div className="screen" style={{ padding: "24px 28px 40px", display: "grid", gap: 20 }}>
      <header>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Lossless Concerts</h1>
        <p style={{ margin: "4px 0 0", opacity: 0.7, fontSize: 14 }}>
          16-bit &amp; 24-bit FLAC live recordings from the Internet Archive
        </p>
      </header>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        {SHELVES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setShelf(id)}
            style={{
              padding: "7px 14px",
              borderRadius: 999,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: shelf === id ? "var(--fg, #fff)" : "transparent",
              color: shelf === id ? "var(--bg, #111)" : "inherit",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search artists or venues…"
          style={{
            flex: "1 1 220px",
            maxWidth: 340,
            padding: "8px 12px",
            borderRadius: 10,
            border: "1px solid var(--border, rgba(255,255,255,0.14))",
            background: "var(--surface, rgba(255,255,255,0.06))",
            color: "inherit",
          }}
        />
      </div>

      {concerts.isPending && <p style={{ opacity: 0.65 }}>Loading concerts…</p>}
      {concerts.isError && <p style={{ color: "#f87171" }}>Could not reach Internet Archive.</p>}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
          gap: 16,
        }}
      >
        {(concerts.data ?? []).map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onNavigate({ name: "concert", id: c.id })}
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
            <img
              src={c.artworkUrl}
              alt=""
              style={{
                width: "100%",
                aspectRatio: "1",
                borderRadius: 12,
                objectFit: "cover",
                background: "rgba(255,255,255,0.06)",
              }}
            />
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{c.title}</span>
            <span style={{ opacity: 0.65, fontSize: 12 }}>
              {[c.creator, c.date].filter(Boolean).join(" • ")}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
