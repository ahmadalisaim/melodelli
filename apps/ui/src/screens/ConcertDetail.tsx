import type { Track } from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import { queries } from "../queries";

type Props = {
  id: string;
  onPlay: (tracks: readonly Track[], start: number) => void;
};

function fmtSize(bytes: number): string {
  if (!bytes) return "";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ConcertDetailScreen({ id, onPlay }: Props) {
  const detail = useQuery(queries.concert(id));
  const tracks = detail.data?.tracks.map((t) => t.track) ?? [];

  return (
    <div className="screen" style={{ padding: "24px 28px 40px", display: "grid", gap: 24 }}>
      {detail.isPending && <p style={{ opacity: 0.65 }}>Loading concert…</p>}
      {detail.isError && <p style={{ color: "#f87171" }}>Could not load this concert.</p>}
      {detail.data && (
        <>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-end" }}>
            <img
              src={detail.data.summary.artworkUrl}
              alt=""
              width={180}
              height={180}
              style={{ borderRadius: 14, objectFit: "cover" }}
            />
            <div style={{ display: "grid", gap: 8, flex: 1, minWidth: 220 }}>
              <span style={{ fontSize: 12, opacity: 0.65, letterSpacing: 1 }}>
                INTERNET ARCHIVE • LOSSLESS
              </span>
              <h1 style={{ margin: 0, fontSize: 28 }}>{detail.data.summary.title}</h1>
              <p style={{ margin: 0, opacity: 0.75, fontSize: 14 }}>
                {[detail.data.summary.creator, detail.data.summary.venue, detail.data.summary.date]
                  .filter(Boolean)
                  .join(" • ")}
              </p>
              {tracks.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => onPlay(tracks, 0)}
                    style={{
                      padding: "9px 22px",
                      borderRadius: 999,
                      border: "none",
                      background: "var(--fg, #fff)",
                      color: "var(--bg, #111)",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Play concert
                  </button>
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "grid", gap: 4 }}>
            {detail.data.tracks.map((ct, idx) => (
              <button
                key={ct.track.id}
                type="button"
                onClick={() => onPlay(tracks, idx)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ width: 24, opacity: 0.5, fontSize: 13 }}>{idx + 1}</span>
                <span style={{ flex: 1, fontWeight: 550 }}>{ct.track.title}</span>
                <span style={{ opacity: 0.6, fontSize: 12 }}>{ct.format}</span>
                <span style={{ opacity: 0.5, fontSize: 12, width: 68, textAlign: "right" }}>
                  {fmtSize(ct.size)}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
