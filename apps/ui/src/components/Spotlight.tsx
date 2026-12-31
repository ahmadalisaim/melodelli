import type { SearchSuggestions } from "@melodelli/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { downloadTinyAsr, getSearchSuggestions, getTinyAsrStatus } from "../api";
import type { Route } from "../route";
import "./Spotlight.css";

const QUICK_PAGES: { label: string; route: Route; hint: string }[] = [
  { label: "Home", route: { name: "home" }, hint: "Your feed & picks" },
  { label: "Explore", route: { name: "explore" }, hint: "Trending, new releases & moods" },
  { label: "Live Radio", route: { name: "radio" }, hint: "50,000+ global stations" },
  { label: "Lossless Concerts", route: { name: "concerts" }, hint: "Internet Archive FLAC" },
  { label: "Audio Studio", route: { name: "studio" }, hint: "EQ, AutoEq & DSP moods" },
  { label: "Personal Server", route: { name: "server" }, hint: "Subsonic / Navidrome" },
  { label: "Library", route: { name: "library" }, hint: "Playlists & saved songs" },
  { label: "Settings", route: { name: "settings" }, hint: "Theme, region & backup" },
];

const EXTERNAL_URL_RE =
  /^https?:\/\/(?:open\.spotify\.com|music\.apple\.com|(?:www\.)?deezer\.com|tidal\.com|(?:www\.)?jiosaavn\.com|gaana\.com|(?:music\.)?youtube\.com|youtu\.be)\//i;

type VoiceMode = "off" | "prompt" | "downloading" | "listening" | "error";

type RecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechResultEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechResultEventLike = {
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
};

function getSpeechCtor(): (new () => RecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

type Props = {
  open: boolean;
  onClose: () => void;
  onSearch: (q: string) => void;
  onNavigate: (to: Route) => void;
};

const VOICE_SEARCH_KEY = "melodelli.voiceSearch";

function isVoiceSearchEnabled(): boolean {
  try {
    const raw = localStorage.getItem(VOICE_SEARCH_KEY);
    return raw === null ? true : raw === "1";
  } catch {
    return true;
  }
}

export function Spotlight({ open, onClose, onSearch, onNavigate }: Props) {
  const [text, setText] = useState("");
  const [sug, setSug] = useState<SearchSuggestions>({ queries: [], hits: [] });
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("off");
  const [voiceMsg, setVoiceMsg] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(isVoiceSearchEnabled);
  const inputRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<RecognitionLike | null>(null);

  useEffect(() => {
    const sync = () => setVoiceEnabled(isVoiceSearchEnabled());
    window.addEventListener("melodelli:voice-search-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("melodelli:voice-search-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const stopVoice = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      // ignore already-stopped recognition
    }
    recRef.current = null;
    setVoiceMode("off");
    setVoiceMsg("");
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 10);
    } else {
      stopVoice();
      setText("");
      setSug({ queries: [], hits: [] });
    }
  }, [open, stopVoice]);

  useEffect(() => {
    if (!open || voiceMode !== "off" || !text.trim() || EXTERNAL_URL_RE.test(text.trim())) {
      setSug({ queries: [], hits: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      getSearchSuggestions(text.trim())
        .then(setSug)
        .catch(() => {});
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, text, voiceMode]);

  const startListening = useCallback(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setVoiceMode("error");
      setVoiceMsg(
        "Voice pack is downloaded, but live microphone capture requires a browser/runtime with SpeechRecognition support.",
      );
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recRef.current = rec;
      setVoiceMode("listening");
      setVoiceMsg("Listening… speak a song, artist, or album");
      let finalTranscript = "";

      rec.onresult = (ev) => {
        let live = "";
        for (let i = 0; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          if (!item) continue;
          live += item[0].transcript;
          if (item.isFinal) finalTranscript = live.trim();
        }
        setText(live.trim());
      };
      rec.onerror = (ev) => {
        setVoiceMode("error");
        setVoiceMsg(
          ev.error === "not-allowed"
            ? "Microphone permission was denied."
            : "Could not hear anything. Try again.",
        );
      };
      rec.onend = () => {
        recRef.current = null;
        if (finalTranscript) {
          onSearch(finalTranscript);
          onClose();
        } else {
          setVoiceMode((cur) => (cur === "listening" ? "off" : cur));
        }
      };
      rec.start();
    } catch {
      setVoiceMode("error");
      setVoiceMsg("Could not start microphone.");
    }
  }, [onClose, onSearch]);

  const onVoiceButton = async () => {
    if (voiceMode !== "off") {
      stopVoice();
      return;
    }
    try {
      const st = await getTinyAsrStatus();
      if (st.state === "ready") {
        startListening();
      } else {
        setVoiceMode("prompt");
        setVoiceMsg("");
      }
    } catch {
      setVoiceMode("prompt");
      setVoiceMsg("");
    }
  };

  const onDownloadPack = async () => {
    setVoiceMode("downloading");
    setVoiceMsg("Downloading & verifying voice pack (32 MB)…");
    try {
      await downloadTinyAsr();
      startListening();
    } catch (err) {
      setVoiceMode("error");
      setVoiceMsg(err instanceof Error ? err.message : "Could not download the voice pack.");
    }
  };

  if (!open) return null;

  const trimmed = text.trim();
  const isUrl = EXTERNAL_URL_RE.test(trimmed);
  const ghost =
    !isUrl && trimmed
      ? sug.queries.find((q) => q.toLowerCase().startsWith(trimmed.toLowerCase()) && q !== trimmed)
      : undefined;

  const matchingPages = QUICK_PAGES.filter(
    (p) => !trimmed || p.label.toLowerCase().includes(trimmed.toLowerCase()),
  );

  const submit = (value = trimmed) => {
    if (!value) return;
    onSearch(value);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Spotlight search"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (voiceMode !== "off") stopVoice();
          else onClose();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(0,0,0,0.55)",
        backdropFilter: "blur(8px)",
        display: "grid",
        alignItems: "start",
        justifyItems: "center",
        paddingTop: "10vh",
      }}
    >
      <div
        role="document"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        style={{
          width: "min(640px, 92vw)",
          borderRadius: 20,
          border: "1px solid var(--border, rgba(255,255,255,0.16))",
          background: "var(--surface-solid, #18181b)",
          boxShadow: "0 24px 64px rgba(0,0,0,0.55)",
          overflow: "hidden",
          display: "grid",
        }}
      >
        <div
          style={{
            position: "relative",
            padding: "14px 18px",
            borderBottom: "1px solid var(--border, rgba(255,255,255,0.08))",
            display: "flex",
            alignItems: "center",
            gap: 12,
          }}
        >
          {voiceEnabled && (
            <button
              type="button"
              className="voice-ring"
              aria-label={voiceMode === "off" ? "Voice search" : "Cancel voice search"}
              title="Voice search"
              onClick={() => void onVoiceButton()}
            />
          )}
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (voiceMode !== "off") stopVoice();
                else if (text) setText("");
                else onClose();
              } else if (e.key === "Tab" && ghost) {
                e.preventDefault();
                setText(ghost);
              } else if (e.key === "Enter") {
                submit();
              }
            }}
            placeholder="Search songs, artists, albums or links"
            style={{
              width: "100%",
              background: "transparent",
              border: "none",
              outline: "none",
              color: "inherit",
              fontSize: 16,
            }}
          />
          {voiceMode !== "off" && (
            <button type="button" className="voice-esc-hint" onClick={stopVoice}>
              <span className="voice-esc-key">Esc</span>
              <span>cancel</span>
            </button>
          )}
        </div>

        {voiceMode !== "off" ? (
          <div style={{ padding: "42px 32px 38px", textAlign: "center" }}>
            <div
              className={`voice-ring-large${voiceMode === "listening" ? " voice-ring-listening" : ""}`}
              aria-hidden="true"
            />
            {voiceMode === "prompt" && (
              <>
                <h3 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 10px" }}>
                  Say it instead of typing it
                </h3>
                <p
                  style={{
                    fontSize: 13.5,
                    lineHeight: 1.55,
                    opacity: 0.72,
                    maxWidth: 420,
                    margin: "0 auto 24px",
                  }}
                >
                  A voice pack of 32 MB is needed once. It knows song names in English, Hindi and
                  Punjabi, English best. What you say stays on this computer.
                </p>
                <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
                  <button
                    type="button"
                    className="voice-cta-primary"
                    onClick={() => void onDownloadPack()}
                  >
                    <span aria-hidden="true">↓</span>
                    <span>Get it, 32 MB</span>
                  </button>
                  <button type="button" className="voice-cta-secondary" onClick={stopVoice}>
                    Not now
                  </button>
                </div>
              </>
            )}

            {voiceMode === "downloading" && (
              <>
                <h3 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 8px" }}>
                  Getting voice pack…
                </h3>
                <p style={{ fontSize: 13.5, opacity: 0.72, margin: "0 0 20px" }}>{voiceMsg}</p>
                <button type="button" className="voice-cta-secondary" onClick={stopVoice}>
                  Cancel
                </button>
              </>
            )}

            {voiceMode === "listening" && (
              <>
                <h3 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 8px" }}>Listening…</h3>
                <p style={{ fontSize: 13.5, opacity: 0.72, margin: "0 0 20px" }}>{voiceMsg}</p>
                <button type="button" className="voice-cta-secondary" onClick={stopVoice}>
                  Stop
                </button>
              </>
            )}

            {voiceMode === "error" && (
              <>
                <h3 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 8px" }}>
                  Voice search unavailable
                </h3>
                <p
                  style={{
                    fontSize: 13.5,
                    opacity: 0.72,
                    maxWidth: 420,
                    margin: "0 auto 20px",
                  }}
                >
                  {voiceMsg}
                </p>
                <button type="button" className="voice-cta-secondary" onClick={stopVoice}>
                  Back to search
                </button>
              </>
            )}
          </div>
        ) : (
          <div
            style={{ maxHeight: "55vh", overflowY: "auto", padding: 8, display: "grid", gap: 4 }}
          >
            {ghost && (
              <div style={{ fontSize: 12, opacity: 0.5, padding: "2px 12px 6px" }}>
                Tab to complete: {ghost}
              </div>
            )}

            {isUrl && (
              <button
                type="button"
                onClick={() => submit(trimmed)}
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "none",
                  background: "rgba(255,255,255,0.08)",
                  color: "inherit",
                  textAlign: "left",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                Open / import link: {trimmed}
              </button>
            )}

            {sug.queries.slice(0, 5).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => submit(q)}
                style={{
                  padding: "8px 12px",
                  borderRadius: 10,
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  textAlign: "left",
                  cursor: "pointer",
                  fontSize: 14,
                }}
              >
                {q}
              </button>
            ))}

            {matchingPages.slice(0, trimmed ? 4 : 8).map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  onNavigate(p.route);
                  onClose();
                }}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 12px",
                  borderRadius: 10,
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  textAlign: "left",
                  cursor: "pointer",
                  fontSize: 14,
                }}
              >
                <span style={{ fontWeight: 550 }}>{p.label}</span>
                <span style={{ opacity: 0.55, fontSize: 12 }}>{p.hint}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
