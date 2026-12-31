import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  downloadTinyAsr,
  getListenBrainzStatus,
  getTinyAsrStatus,
  removeTinyAsr,
  resolveDoh,
  saveListenBrainzToken,
} from "../api";

const SPONSORBLOCK_KEY = "melodelli.sponsorblock";
const TRANSLATE_LANG_KEY = "melodelli.translateLang";
const VOICE_SEARCH_KEY = "melodelli.voiceSearch";

const TRANSLATE_LANGS: { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "hi", label: "Hindi" },
  { code: "ur", label: "Urdu" },
  { code: "ar", label: "Arabic" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh", label: "Chinese" },
];

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "1";
  } catch {
    return fallback;
  }
}

function loadString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function IntegrationsSettings() {
  const qc = useQueryClient();
  const [sponsorBlock, setSponsorBlock] = useState(() => loadBool(SPONSORBLOCK_KEY, true));
  const [voiceSearch, setVoiceSearch] = useState(() => loadBool(VOICE_SEARCH_KEY, true));
  const [translateLang, setTranslateLang] = useState(() => loadString(TRANSLATE_LANG_KEY, "en"));
  const [tokenInput, setTokenInput] = useState("");
  const [lbMsg, setLbMsg] = useState<string | null>(null);
  const [dohMsg, setDohMsg] = useState<string | null>(null);
  const [tinyMsg, setTinyMsg] = useState<string | null>(null);
  const [busyTiny, setBusyTiny] = useState(false);

  const lbQuery = useQuery({
    queryKey: ["listenbrainz"],
    queryFn: getListenBrainzStatus,
    staleTime: 30_000,
  });

  const tinyQuery = useQuery({
    queryKey: ["tinyasr"],
    queryFn: getTinyAsrStatus,
    refetchInterval: (q) => (q.state.data?.state === "downloading" ? 1500 : false),
  });

  const toggleSponsorBlock = () => {
    const next = !sponsorBlock;
    setSponsorBlock(next);
    try {
      localStorage.setItem(SPONSORBLOCK_KEY, next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  };

  const toggleVoiceSearch = () => {
    const next = !voiceSearch;
    setVoiceSearch(next);
    try {
      localStorage.setItem(VOICE_SEARCH_KEY, next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new Event("melodelli:voice-search-changed"));
  };

  const changeTranslateLang = (code: string) => {
    setTranslateLang(code);
    try {
      localStorage.setItem(TRANSLATE_LANG_KEY, code);
    } catch {
      // ignore storage errors
    }
  };

  const onSaveListenBrainz = async () => {
    setLbMsg(null);
    try {
      await saveListenBrainzToken(tokenInput.trim());
      setTokenInput("");
      await qc.invalidateQueries({ queryKey: ["listenbrainz"] });
      setLbMsg(tokenInput.trim() ? "ListenBrainz token saved." : "ListenBrainz token cleared.");
    } catch {
      setLbMsg("Could not save ListenBrainz token.");
    }
  };

  const onTestDoh = async () => {
    setDohMsg("Checking DNS-over-HTTPS…");
    try {
      const res = await resolveDoh("www.youtube.com", "A");
      const first = res.addresses[0] ?? "no records";
      const provider = res.provider.includes("cloudflare") ? "Cloudflare" : "Google";
      setDohMsg(`Resolved via ${provider}: ${first}`);
    } catch {
      setDohMsg("DNS-over-HTTPS check failed.");
    }
  };

  const onDownloadTinyAsr = async () => {
    setBusyTiny(true);
    setTinyMsg(null);
    try {
      await downloadTinyAsr();
      await qc.invalidateQueries({ queryKey: ["tinyasr"] });
      setTinyMsg("TinyASR model downloaded and verified.");
    } catch (err) {
      setTinyMsg(err instanceof Error ? err.message : "Could not download TinyASR model.");
    } finally {
      setBusyTiny(false);
    }
  };

  const onRemoveTinyAsr = async () => {
    setBusyTiny(true);
    setTinyMsg(null);
    try {
      await removeTinyAsr();
      await qc.invalidateQueries({ queryKey: ["tinyasr"] });
      setTinyMsg("TinyASR model removed.");
    } catch {
      setTinyMsg("Could not remove TinyASR model.");
    } finally {
      setBusyTiny(false);
    }
  };

  const lb = lbQuery.data;
  const tiny = tinyQuery.data;
  const isDownloading = busyTiny || tiny?.state === "downloading";

  return (
    <>
      <section className="sound-section" aria-labelledby="sponsorblock-title">
        <button
          type="button"
          className="autoplay-toggle settings-toggle"
          aria-pressed={sponsorBlock}
          onClick={toggleSponsorBlock}
        >
          <span className="track-text">
            <span id="sponsorblock-title" className="sound-label">
              SponsorBlock skip segments
            </span>
            <span className="hint">Skip intros, outros, and non-music sections on YouTube</span>
          </span>
          <span className="switch" />
        </button>
      </section>

      <section className="sound-section" aria-labelledby="translate-title">
        <h3 id="translate-title" className="sound-label">
          Lyrics translation language
        </h3>
        <select
          className="field"
          aria-labelledby="translate-title"
          value={translateLang}
          onChange={(e) => changeTranslateLang(e.target.value)}
          style={{ maxWidth: 220 }}
        >
          {TRANSLATE_LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
        <p className="hint">Used when translating lyrics via Google Translate.</p>
      </section>

      <section className="sound-section" aria-labelledby="listenbrainz-title">
        <h3 id="listenbrainz-title" className="sound-label">
          ListenBrainz scrobbling
        </h3>
        <p className="hint">
          {lb?.configured
            ? lb.user_name
              ? `Connected as ${lb.user_name}.`
              : "Token saved (could not verify username right now)."
            : "Add your ListenBrainz user token to scrobble plays."}
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="password"
            className="field"
            placeholder="ListenBrainz user token"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            style={{ minWidth: 220, flex: "1 1 220px", maxWidth: 320 }}
          />
          <button type="button" className="quiet-pill" onClick={() => void onSaveListenBrainz()}>
            {tokenInput.trim() ? "Save token" : "Clear token"}
          </button>
        </div>
        {lbMsg && <p className="hint">{lbMsg}</p>}
      </section>

      <section className="sound-section" aria-labelledby="doh-title">
        <h3 id="doh-title" className="sound-label">
          Network (DNS-over-HTTPS)
        </h3>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="quiet-pill" onClick={() => void onTestDoh()}>
            Test DoH resolver
          </button>
          <span className="hint">Cloudflare → Google fallback</span>
        </div>
        {dohMsg && <p className="hint">{dohMsg}</p>}
      </section>

      <section className="sound-section" aria-labelledby="tinyasr-title">
        <button
          type="button"
          className="autoplay-toggle settings-toggle"
          aria-pressed={voiceSearch}
          onClick={toggleVoiceSearch}
          style={{ marginBottom: 12 }}
        >
          <span className="track-text">
            <span className="sound-label">Voice search</span>
            <span className="hint">Show the voice search button in Spotlight search</span>
          </span>
          <span className="switch" />
        </button>
        <h3 id="tinyasr-title" className="sound-label">
          TinyASR offline voice model
        </h3>
        <p className="hint">
          Optional speech recognition model (~{formatMb(tiny?.total_bytes ?? 33_782_460)}, SHA-256
          verified) stored in your Melodelli data folder.
        </p>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {tiny?.state === "ready" ? (
            <>
              <span className="hint">Ready ({formatMb(tiny.bytes)})</span>
              <button
                type="button"
                className="quiet-pill"
                disabled={isDownloading}
                onClick={() => void onRemoveTinyAsr()}
              >
                Remove model
              </button>
            </>
          ) : (
            <button
              type="button"
              className="quiet-pill"
              disabled={isDownloading}
              onClick={() => void onDownloadTinyAsr()}
            >
              {isDownloading ? "Downloading…" : "Download TinyASR model"}
            </button>
          )}
        </div>
        {tiny?.error && <p className="hint">{tiny.error}</p>}
        {tinyMsg && <p className="hint">{tinyMsg}</p>}
      </section>
    </>
  );
}
