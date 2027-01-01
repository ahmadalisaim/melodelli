import {
  type RadioQuery,
  type RadioStation,
  REGIONS,
  type Track,
  type TrackId,
} from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { removeRadioStation, saveRadioStation } from "../api";
import { HeartIcon, PlayIcon, SearchIcon } from "../components/Icons";
import { Select } from "../components/Select";
import { queries } from "../queries";

type Tab = "mine" | "near" | "lossless" | "world";

type Props = {
  onPlay: (tracks: readonly Track[], start: number) => void;
  notify: (message: string) => void;
};

const MOODS: { label: string; tag: string; color: string; short: string }[] = [
  { label: "Bollywood", tag: "bollywood", color: "#db2777", short: "BW" },
  { label: "News", tag: "news", color: "#2563eb", short: "NW" },
  { label: "Sports", tag: "sports", color: "#d97706", short: "SP" },
  { label: "Pop", tag: "pop", color: "#7c3aed", short: "PP" },
  { label: "Jazz", tag: "jazz", color: "#0891b2", short: "JZ" },
  { label: "Lo-fi", tag: "lofi", color: "#059669", short: "LF" },
  { label: "Rock", tag: "rock", color: "#dc2626", short: "RK" },
  { label: "Classical", tag: "classical", color: "#4f46e5", short: "CL" },
];

const CARD_TINTS = ["#1e3a8a", "#9a3412", "#6d28d9", "#0f766e", "#9d174d", "#3f6212", "#1e40af"];

function tintFor(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + (ch.codePointAt(0) ?? 0)) | 0;
  return CARD_TINTS[Math.abs(h) % CARD_TINTS.length] as string;
}

function monogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || "FM";
}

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

function StationLogo({ station, size = 44 }: { station: RadioStation; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (station.favicon?.startsWith("http") && !failed) {
    return (
      <img
        src={station.favicon}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="radio-logo-img"
        style={{ width: size, height: size }}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      className="radio-logo-fallback"
      style={{ width: size, height: size, background: tintFor(station.id || station.name) }}
    >
      {monogram(station.name)}
    </span>
  );
}

const REGION_BY_CODE = new Map<string, string>(REGIONS.map((r) => [r.code.toUpperCase(), r.name]));

const ORDER_OPTIONS: { value: NonNullable<RadioQuery["order"]>; label: string }[] = [
  { value: "clickcount", label: "Most popular" },
  { value: "clicktrend", label: "Trending" },
  { value: "votes", label: "Top voted" },
  { value: "name", label: "Name (A-Z)" },
];

export function RadioScreen({ onPlay, notify }: Props) {
  const qc = useQueryClient();
  const appSettings = useQuery(queries.appSettings());
  const defaultRegion = appSettings.data?.region?.toUpperCase() || "US";

  const [tab, setTab] = useState<Tab>("near");
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [customCountry, setCustomCountry] = useState<string | null>(null);
  const [countrySearch, setCountrySearch] = useState("");
  const [countryOpen, setCountryOpen] = useState(false);
  const [order, setOrder] = useState<NonNullable<RadioQuery["order"]>>("clickcount");
  const countryBoxRef = useRef<HTMLDivElement>(null);

  const activeCountryCode =
    tab === "near" ? (customCountry ?? defaultRegion) : (customCountry ?? "");
  const activeCountryName = activeCountryCode
    ? (REGION_BY_CODE.get(activeCountryCode.toUpperCase()) ?? activeCountryCode)
    : "All countries";

  useEffect(() => {
    if (!countryOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!countryBoxRef.current?.contains(e.target as Node)) setCountryOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [countryOpen]);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return REGIONS;
    return REGIONS.filter(
      (r) => r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q),
    );
  }, [countrySearch]);

  const radioQuery = useMemo<RadioQuery>(() => {
    const q: RadioQuery = { order, reverse: order !== "name", limit: 40 };
    if (name.trim()) q.name = name.trim();
    if (tag.trim()) q.tag = tag.trim();
    if (activeCountryCode) q.countryCode = activeCountryCode.toUpperCase();
    if (tab === "lossless") q.codec = "FLAC";
    return q;
  }, [name, tag, activeCountryCode, tab, order]);

  const popularQuery = useMemo<RadioQuery>(
    () => ({ order: "clickcount", reverse: true, limit: 12, countryCode: defaultRegion }),
    [defaultRegion],
  );

  const saved = useQuery(queries.radioSaved());
  const popular = useQuery(queries.radioSearch(popularQuery));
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

  const regionLabel = REGION_BY_CODE.get(defaultRegion) ?? defaultRegion;

  return (
    <div className="radio-screen">
      <header className="radio-header">
        <span className="radio-kicker">MOST PLAYED IN THE LAST 24 HOURS</span>
        <h1>Popular in {regionLabel}</h1>
      </header>

      {popular.data && popular.data.length > 0 && (
        <div className="radio-popular-rail">
          {popular.data.map((st) => (
            <button
              key={st.id}
              type="button"
              className="radio-pop-card"
              onClick={() => onPlay([stationToTrack(st)], 0)}
            >
              <div className="radio-pop-top" style={{ background: tintFor(st.id || st.name) }}>
                <span className="radio-pop-badge">{st.bitrate ? `${st.bitrate}k` : "LIVE"}</span>
                <StationLogo station={st} size={58} />
                <span className="radio-pop-play" aria-hidden="true">
                  <PlayIcon size={16} />
                </span>
              </div>
              <div className="radio-pop-foot">
                <span className="radio-pop-name ellipsis">{st.name}</span>
                <span className="radio-pop-sub ellipsis">
                  {[st.country || st.countryCode, st.language].filter(Boolean).join(" • ") ||
                    st.codec ||
                    "Radio"}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      <section className="explore-section">
        <h2>What are you in the mood for?</h2>
        <div className="radio-moods-rail">
          {MOODS.map((m) => {
            const active = tag.toLowerCase() === m.tag;
            return (
              <button
                key={m.tag}
                type="button"
                className={`radio-mood-card${active ? " radio-mood-active" : ""}`}
                onClick={() => {
                  setTag(active ? "" : m.tag);
                  if (tab === "mine") setTab("world");
                }}
              >
                <span className="radio-mood-icon" style={{ background: m.color }}>
                  {m.short}
                </span>
                <span className="radio-mood-label">{m.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="explore-section">
        <h2>{tab === "near" ? `More near ${regionLabel}` : "Stations"}</h2>
        <div className="radio-seg" role="tablist" aria-label="Radio sections">
          {(
            [
              ["mine", "Mine"],
              ["near", "Near you"],
              ["lossless", "Lossless"],
              ["world", "World"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={`radio-seg-btn${tab === key ? " active" : ""}`}
              onClick={() => {
                setTab(key);
                if (key === "world") setCustomCountry("");
                if (key === "near") setCustomCountry(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {tab !== "mine" && (
          <div className="radio-filters">
            <label className="radio-search-box">
              <SearchIcon size={16} />
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Search stations…"
              />
            </label>

            <div className="radio-country-picker" ref={countryBoxRef}>
              <input
                value={countryOpen ? countrySearch : activeCountryName}
                onFocus={() => {
                  setCountrySearch("");
                  setCountryOpen(true);
                }}
                onChange={(e) => {
                  setCountrySearch(e.target.value);
                  setCountryOpen(true);
                }}
                placeholder="Search country…"
                aria-label="Country"
              />
              {countryOpen && (
                <div className="radio-country-menu" role="listbox">
                  <button
                    type="button"
                    className={`radio-country-opt${!activeCountryCode ? " selected" : ""}`}
                    onClick={() => {
                      setCustomCountry("");
                      setCountryOpen(false);
                      if (tab === "near") setTab("world");
                    }}
                  >
                    All countries
                  </button>
                  {filteredCountries.map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      className={`radio-country-opt${activeCountryCode === r.code ? " selected" : ""}`}
                      onClick={() => {
                        setCustomCountry(r.code);
                        setCountryOpen(false);
                      }}
                    >
                      <span>{r.name}</span>
                      <span className="radio-country-code">{r.code}</span>
                    </button>
                  ))}
                  {filteredCountries.length === 0 && (
                    <div className="radio-country-empty">No matching country</div>
                  )}
                </div>
              )}
            </div>

            <Select
              value={order}
              ariaLabel="Sort stations"
              options={ORDER_OPTIONS}
              onChange={(val) => setOrder(val as NonNullable<RadioQuery["order"]>)}
              width={154}
            />
          </div>
        )}

        {tab !== "mine" && search.isPending && <p className="explore-note">Finding stations…</p>}
        {tab !== "mine" && search.isError && (
          <p className="explore-note explore-error">Could not reach Radio Browser mirrors.</p>
        )}
        {stations.length === 0 && !search.isPending && (
          <p className="explore-note">
            {tab === "mine" ? "No saved radio stations yet." : "No stations matched your filters."}
          </p>
        )}

        <div className="radio-list">
          {stations.map((st) => {
            const isSaved = savedIds.has(st.id);
            return (
              <div key={st.id} className="radio-row">
                <button
                  type="button"
                  className="radio-row-hit"
                  onClick={() => onPlay([stationToTrack(st)], 0)}
                >
                  <StationLogo station={st} size={46} />
                  <span className="radio-row-meta">
                    <span className="radio-row-name ellipsis">{st.name}</span>
                    <span className="radio-row-sub ellipsis">
                      {[
                        st.country || st.countryCode,
                        st.language,
                        st.codec && st.bitrate ? `${st.codec} ${st.bitrate}k` : st.codec,
                      ]
                        .filter(Boolean)
                        .join(" • ")}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className={`icon-btn radio-save-btn${isSaved ? " saved" : ""}`}
                  aria-label={isSaved ? `Remove ${st.name}` : `Save ${st.name}`}
                  onClick={() => void toggleSave(st)}
                >
                  <HeartIcon filled={isSaved} size={18} />
                </button>
                <button
                  type="button"
                  className="radio-play-btn"
                  aria-label={`Play ${st.name}`}
                  onClick={() => onPlay([stationToTrack(st)], 0)}
                >
                  <PlayIcon size={16} />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
