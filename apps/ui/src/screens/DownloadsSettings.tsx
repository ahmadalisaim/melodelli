import type { AudioQuality } from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { saveAppSettings } from "../api";
import { queries } from "../queries";

const SIMUL_KEY = "melodelli.simulDownloads";
const AUTO_DL_LIKED_KEY = "melodelli.downloadLiked";
const CACHE_SIZE_KEY = "melodelli.playbackCacheSize";

const QUALITIES: { id: AudioQuality; name: string }[] = [
  { id: "best", name: "Best" },
  { id: "balanced", name: "Balanced" },
  { id: "saver", name: "Data saver" },
];

const CACHE_SIZES = ["256 MB", "512 MB", "1 GB", "2 GB", "Unlimited"] as const;

function loadStr(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "1";
  } catch {
    return fallback;
  }
}

export function DownloadsSettings() {
  const qc = useQueryClient();
  const { data: settings } = useQuery(queries.appSettings());
  const { data: about } = useQuery(queries.about());
  const [simul, setSimul] = useState(() => loadStr(SIMUL_KEY, "2"));
  const [autoLiked, setAutoLiked] = useState(() => loadBool(AUTO_DL_LIKED_KEY, false));
  const [cacheSize, setCacheSize] = useState(() => loadStr(CACHE_SIZE_KEY, "1 GB"));
  const [msg, setMsg] = useState<string | null>(null);

  const curQuality: AudioQuality = settings?.quality ?? "best";

  const setQuality = async (quality: AudioQuality) => {
    const next = {
      region: settings?.region ?? "",
      quality,
      minimizeToTray: settings?.minimizeToTray ?? false,
    };
    await saveAppSettings(next);
    await qc.invalidateQueries({ queryKey: ["settings"] });
  };

  const changeSimul = (val: string) => {
    setSimul(val);
    try {
      localStorage.setItem(SIMUL_KEY, val);
    } catch {
      // ignore
    }
  };

  const toggleAutoLiked = () => {
    const next = !autoLiked;
    setAutoLiked(next);
    try {
      localStorage.setItem(AUTO_DL_LIKED_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
  };

  const changeCacheSize = (val: string) => {
    setCacheSize(val);
    try {
      localStorage.setItem(CACHE_SIZE_KEY, val);
    } catch {
      // ignore
    }
  };

  const onClearCache = async () => {
    try {
      if ("caches" in window) {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
      setMsg("Playback cache cleared.");
    } catch {
      setMsg("Could not clear playback cache.");
    }
  };

  return (
    <>
      <section className="sound-section" aria-labelledby="dl-quality-title">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <h3 id="dl-quality-title" className="sound-label">
            Quality of downloads
          </h3>
          <fieldset className="sound-chips" aria-labelledby="dl-quality-title">
            {QUALITIES.map((q) => (
              <button
                key={q.id}
                type="button"
                aria-pressed={curQuality === q.id}
                onClick={() => void setQuality(q.id)}
              >
                {q.name}
              </button>
            ))}
          </fieldset>
        </div>
      </section>

      <section className="sound-section" aria-labelledby="dl-loc-title">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <h3 id="dl-loc-title" className="sound-label">
              Download location
            </h3>
            <span className="hint">
              {about?.dataDir ? `${about.dataDir}\\downloads` : "Melodelli data folder"}
            </span>
          </span>
        </div>
      </section>

      <section className="sound-section" aria-labelledby="dl-simul-title">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <h3 id="dl-simul-title" className="sound-label">
              Simultaneous downloads
            </h3>
            <span className="hint">More is quicker on a fast line</span>
          </span>
          <select
            className="field"
            aria-labelledby="dl-simul-title"
            value={simul}
            onChange={(e) => changeSimul(e.target.value)}
            style={{ width: 88 }}
          >
            {["1", "2", "3", "4"].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="sound-section">
        <button
          type="button"
          className="autoplay-toggle settings-toggle"
          aria-pressed={autoLiked}
          onClick={toggleAutoLiked}
        >
          <span className="track-text">
            <span className="sound-label">Download liked songs</span>
            <span className="hint">Save songs you like for offline listening automatically</span>
          </span>
          <span className="switch" />
        </button>
      </section>

      <section className="sound-section" aria-labelledby="dl-cache-title">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <h3 id="dl-cache-title" className="sound-label">
              Playback cache size
            </h3>
            <span className="hint">Songs you heard play again without the network</span>
          </span>
          <select
            className="field"
            aria-labelledby="dl-cache-title"
            value={cacheSize}
            onChange={(e) => changeCacheSize(e.target.value)}
            style={{ width: 128 }}
          >
            {CACHE_SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            marginTop: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <span className="sound-label">Clear playback cache</span>
            <span className="hint">{msg ?? "Removes cached audio data from this device"}</span>
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: "7px 14px", borderRadius: 999, cursor: "pointer" }}
            onClick={() => void onClearCache()}
          >
            Clear cache
          </button>
        </div>
      </section>
    </>
  );
}
