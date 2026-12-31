import type { RadioQuery, RadioStation, Track, TrackId } from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { removeRadioStation, saveRadioStation } from "../api";
import { queries } from "../queries";

type Tab = "world" | "lossless" | "mine";

type Props = {
  onPlay: (tracks: readonly Track[], start: number) => void;
  notify: (message: string) => void;
};

function stationToTrack(st: RadioStation): Track {
  return {
    id: `radio:${st.id}` as TrackId,
    title: st.name,
    artists: [
      {
        id: "",
        name: [st.country, st.codec && st.bitrate ? `${st.codec} ${st.bitrate}k` : st.codec]
          .filter(Boolean)
          .join(" • "),
      },
    ],
    durationMs: 0,
    artworkUrl: st.favicon.startsWith("http") ? st.favicon : "",
    kind: "radio",
  };
}

export function RadioScreen({ onPlay, notify }: Props) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("world");
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [order, setOrder] = useState<NonNullable<RadioQuery["order"]>>("clickcount");

  const radioQuery = useMemo<RadioQuery>(() => {
    const q: RadioQuery = { order, reverse: order !== "name", limit: 40 };
    if (name.trim()) q.name = name.trim();
    if (tag.trim()) q.tag = tag.trim();
    if (countryCode.trim()) q.countryCode = countryCode.trim();
    if (tab === "lossless") q.codec = "FLAC";
    return q;
  }, [name, tag, countryCode, tab, order]);

  const saved = useQuery(queries.radioSaved());
  const search = useQuery({ ...queries.radioSearch(radioQuery), enabled: tab !== "mine" });

  const savedIds = useMemo(() => new Set((saved.data ?? []).map((s) => s.id)), [saved.data]);
  const stations = tab === "mine" ? (saved.data ?? []) : (search.data ?? []);

  const toggleSave = async (st: RadioStation) => {
    try {
      if (savedIds.has(st.id)) {
        await removeRadioStation(st.id);
        notify(`Removed ${st.name}`);
      } else {
        await saveRadioStation(st);
        notify(`Saved ${st.name}`);
      }
      await qc.invalidateQueries({ queryKey: ["radio-saved"] });
    } catch {
      notify("Could not update saved stations");
    }
  };

  return (
    <div className="screen" style={{ padding: "24px 28px 40px", display: "grid", gap: 20 }}>
      <header>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Live Radio</h1>
        <p style={{ margin: "4px 0 0", opacity: 0.7, fontSize: 14 }}>
          50,000+ live stations worldwide via Radio Browser (including lossless FLAC streams)
        </p>
      </header>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        {(
          [
            ["world", "World"],
            ["lossless", "Lossless FLAC"],
            ["mine", `Mine (${saved.data?.length ?? 0})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            style={{
              padding: "7px 14px",
              borderRadius: 999,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: tab === key ? "var(--fg, #fff)" : "transparent",
              color: tab === key ? "var(--bg, #111)" : "inherit",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab !== "mine" && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Station name…"
            style={{
              flex: "1 1 180px",
              padding: "8px 12px",
              borderRadius: 10,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "var(--surface, rgba(255,255,255,0.06))",
              color: "inherit",
            }}
          />
          <input
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder="Genre/tag (jazz, ambient, news)…"
            style={{
              flex: "1 1 180px",
              padding: "8px 12px",
              borderRadius: 10,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "var(--surface, rgba(255,255,255,0.06))",
              color: "inherit",
            }}
          />
          <input
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value.toUpperCase().slice(0, 2))}
            placeholder="Country (US, GB, IN)"
            style={{
              width: 140,
              padding: "8px 12px",
              borderRadius: 10,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "var(--surface, rgba(255,255,255,0.06))",
              color: "inherit",
            }}
          />
          <select
            value={order}
            onChange={(e) => setOrder(e.target.value as NonNullable<RadioQuery["order"]>)}
            style={{
              padding: "8px 12px",
              borderRadius: 10,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "var(--surface, #1f1f1f)",
              color: "inherit",
            }}
          >
            <option value="clickcount">Most popular</option>
            <option value="clicktrend">Trending</option>
            <option value="votes">Top voted</option>
            <option value="name">Name (A-Z)</option>
          </select>
        </div>
      )}

      {tab !== "mine" && search.isPending && <p style={{ opacity: 0.65 }}>Finding stations…</p>}
      {tab !== "mine" && search.isError && (
        <p style={{ color: "#f87171" }}>Could not reach Radio Browser mirrors.</p>
      )}
      {stations.length === 0 && !search.isPending && (
        <p style={{ opacity: 0.65 }}>
          {tab === "mine" ? "No saved radio stations yet." : "No stations matched your filters."}
        </p>
      )}

      <div style={{ display: "grid", gap: 8 }}>
        {stations.map((st) => {
          const isSaved = savedIds.has(st.id);
          return (
            <div
              key={st.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid var(--border, rgba(255,255,255,0.1))",
                background: "var(--surface, rgba(255,255,255,0.04))",
              }}
            >
              {st.favicon ? (
                <img
                  src={st.favicon}
                  alt=""
                  width={42}
                  height={42}
                  style={{ borderRadius: 8, objectFit: "cover" }}
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 8,
                    background: "rgba(255,255,255,0.1)",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  FM
                </div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 14,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {st.name}
                </div>
                <div style={{ opacity: 0.65, fontSize: 12 }}>
                  {[
                    st.country || st.countryCode,
                    st.language,
                    st.codec && st.bitrate ? `${st.codec} ${st.bitrate} kbps` : st.codec,
                  ]
                    .filter(Boolean)
                    .join(" • ")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void toggleSave(st)}
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  border: "1px solid var(--border, rgba(255,255,255,0.14))",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  fontSize: 12.5,
                }}
              >
                {isSaved ? "Saved" : "Save"}
              </button>
              <button
                type="button"
                onClick={() => onPlay([stationToTrack(st)], 0)}
                style={{
                  padding: "6px 14px",
                  borderRadius: 999,
                  border: "none",
                  background: "var(--fg, #fff)",
                  color: "var(--bg, #111)",
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: 12.5,
                }}
              >
                Listen
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
