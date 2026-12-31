import type { SearchSuggestions } from "@melodelli/core";
import { useEffect, useRef, useState } from "react";
import { getSearchSuggestions } from "../api";
import type { Route } from "../route";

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

type Props = {
  open: boolean;
  onClose: () => void;
  onSearch: (q: string) => void;
  onNavigate: (to: Route) => void;
};

export function Spotlight({ open, onClose, onSearch, onNavigate }: Props) {
  const [text, setText] = useState("");
  const [sug, setSug] = useState<SearchSuggestions>({ queries: [], hits: [] });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 10);
    } else {
      setText("");
      setSug({ queries: [], hits: [] });
    }
  }, [open]);

  useEffect(() => {
    if (!open || !text.trim() || EXTERNAL_URL_RE.test(text.trim())) {
      setSug({ queries: [], hits: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      getSearchSuggestions(text.trim())
        .then(setSug)
        .catch(() => {});
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, text]);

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
        if (e.key === "Escape") onClose();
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
          width: "min(620px, 92vw)",
          borderRadius: 18,
          border: "1px solid var(--border, rgba(255,255,255,0.16))",
          background: "var(--surface-solid, #18181b)",
          boxShadow: "0 24px 64px rgba(0,0,0,0.5)",
          overflow: "hidden",
          display: "grid",
        }}
      >
        <div
          style={{
            position: "relative",
            padding: "14px 18px",
            borderBottom: "1px solid var(--border, rgba(255,255,255,0.1))",
          }}
        >
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (text) setText("");
                else onClose();
              } else if (e.key === "Tab" && ghost) {
                e.preventDefault();
                setText(ghost);
              } else if (e.key === "Enter") {
                submit();
              }
            }}
            placeholder="Search songs, artists, radio, concerts, or paste a playlist link…"
            style={{
              width: "100%",
              background: "transparent",
              border: "none",
              outline: "none",
              color: "inherit",
              fontSize: 16,
            }}
          />
          {ghost && (
            <div
              style={{
                fontSize: 12,
                opacity: 0.5,
                marginTop: 4,
              }}
            >
              Tab to complete: {ghost}
            </div>
          )}
        </div>

        <div style={{ maxHeight: "55vh", overflowY: "auto", padding: 8, display: "grid", gap: 4 }}>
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
              🔍 {q}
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
      </div>
    </div>
  );
}
