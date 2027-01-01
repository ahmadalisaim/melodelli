import {
  currentLine,
  hasIndicOrUrduScript,
  type LyricLine,
  type Lyrics,
  type TrackId,
  toHinglish,
} from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { translateLyrics } from "../api";
import { ChevronDownIcon, InfoIcon, NoteIcon, RetryIcon } from "../components/Icons";
import { queries } from "../queries";
import {
  type LyricsScriptChoice,
  loadLyricsOffset,
  loadLyricsScale,
  loadLyricsScript,
  saveLyricsOffset,
  saveLyricsScale,
  saveLyricsScript,
} from "../storage";
import "./lyricsFeedback.css";

/** After the user scrolls the lyrics, they stay where the user put them for this long. */
const HOLD_SCROLL_MS = 4000;

/** What to say when a song has no words to show. */
const NO_WORDS = {
  instrumental: "Instrumental",
  none: "No lyrics for this song yet",
  offline: "Lyrics need a connection",
};

type Props = {
  trackId: TrackId;
  /** Where the song is now. */
  positionMs: number;
  onSeek: (ms: number) => void;
};

/** The right half of Now Playing: the song's lyrics, or a message that says why there are none. */
export function LyricsPanel({ trackId, positionMs, onSeek }: Props) {
  const query = useQuery(queries.lyrics(trackId));
  const lyrics: Lyrics | null = query.data ?? null;

  if (query.isError && (!lyrics || lyrics.kind === "none" || lyrics.kind === "offline")) {
    return (
      <Message
        icon={<RetryIcon />}
        title="Could not load lyrics"
        action={
          <button
            type="button"
            className="lyrics-retry"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RetryIcon />
            {query.isFetching ? "Trying again..." : "Retry"}
          </button>
        }
      >
        The lyrics request failed. Check your connection and try again.
      </Message>
    );
  }
  if (!lyrics) return <p className="np-finding">Finding the lyrics.</p>;
  switch (lyrics.kind) {
    case "synced":
      return <SyncedLyrics lines={lyrics.lines} positionMs={positionMs} onSeek={onSeek} />;
    case "plain":
      return (
        <>
          <span className="np-note">
            <InfoIcon size={16} />
            These lyrics aren't synced to the song.
          </span>
          <div className="np-plain scroll">
            {lyrics.lines.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines repeat, and never move.
              <p key={i}>{line || " "}</p>
            ))}
          </div>
          <span className="np-credit">Lyrics from LRCLIB</span>
        </>
      );
    case "instrumental":
      return (
        <Message icon={<NoteIcon size={28} />} title={NO_WORDS.instrumental}>
          No words in this one. Just listen.
        </Message>
      );
    case "none":
      return (
        <Message icon={<NoLyricsIcon />} title={NO_WORDS.none}>
          Melodelli hasn’t found lyrics for this song. We’ll check again next time.
        </Message>
      );
    case "offline":
      return (
        <Message
          icon={<OfflineIcon />}
          title={NO_WORDS.offline}
          action={
            <button
              type="button"
              className="lyrics-retry"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RetryIcon />
              {query.isFetching ? "Trying again…" : "Retry"}
            </button>
          }
        >
          You are offline. Try again when you have a connection.
        </Message>
      );
  }
}

/**
 * On a phone, under the song: the line sung now and the next one. Pressing them opens the lyrics.
 * Without words to show, a quiet note says why.
 */
export function LyricsStrip({
  trackId,
  positionMs,
  onOpen,
}: {
  trackId: TrackId;
  positionMs: number;
  onOpen: () => void;
}) {
  const query = useQuery(queries.lyrics(trackId));
  const lyrics: Lyrics | null = query.data ?? null;

  if (query.isError && (!lyrics || lyrics.kind === "none" || lyrics.kind === "offline"))
    return (
      <button type="button" className="np-strip np-strip-note lyrics-strip-error" onClick={onOpen}>
        Could not load lyrics. Open to retry.
      </button>
    );
  if (!lyrics) return <p className="np-strip np-strip-note">Finding the lyrics.</p>;
  if (lyrics.kind !== "synced" && lyrics.kind !== "plain")
    return <p className="np-strip np-strip-note">{NO_WORDS[lyrics.kind]}</p>;

  const synced = lyrics.kind === "synced";
  // Before the first line, and where a line has no words, there is only music.
  const at = synced ? currentLine(lyrics.lines, positionMs) : 0;
  const [first, second] = synced
    ? [at, at + 1].map((i) => (i < lyrics.lines.length ? lyrics.lines[i]?.text || "♪" : ""))
    : lyrics.lines.filter(Boolean);
  return (
    <button type="button" className="np-strip" onClick={onOpen}>
      <span className="sr-only">Open the lyrics: </span>
      {/* A new key for each line, so it slides in. */}
      <span key={at} className="np-strip-words">
        {/* Words that aren't synced are never lit: nobody knows if they are being sung. */}
        <span className={synced ? "np-strip-now" : "np-strip-next ellipsis"}>{first}</span>
        <span className="np-strip-next ellipsis">{second}</span>
      </span>
      <ChevronDownIcon size={24} />
    </button>
  );
}

function centre(list: HTMLElement, at: number, behavior: ScrollBehavior): void {
  const line = list.children[Math.max(0, at)] as HTMLElement | undefined;
  if (!line) return;
  const top = line.offsetTop - list.clientHeight / 2 + line.clientHeight / 2;
  list.scrollTo({ top, behavior });
}

function SyncedLyrics({
  lines,
  positionMs,
  onSeek,
}: {
  lines: readonly LyricLine[];
  positionMs: number;
  onSeek: (ms: number) => void;
}) {
  const [offsetMs, setOffsetMs] = useState(loadLyricsOffset);
  const [scale, setScale] = useState(loadLyricsScale);
  const [script, setScript] = useState<LyricsScriptChoice>(loadLyricsScript);
  const [showTranslated, setShowTranslated] = useState(false);
  const [translatedLines, setTranslatedLines] = useState<string[] | null>(null);
  const [translating, setTranslating] = useState(false);
  const adjustedMs = positionMs + offsetMs;
  const now = currentLine(lines, adjustedMs);
  const box = useRef<HTMLDivElement>(null);
  const userScrolledAt = useRef(0);
  const hasNonLatin = lines.some((l) => hasIndicOrUrduScript(l.text));

  const onToggleTranslate = async () => {
    if (showTranslated) {
      setShowTranslated(false);
      return;
    }
    if (translatedLines && translatedLines.length === lines.length) {
      setShowTranslated(true);
      return;
    }
    setTranslating(true);
    try {
      const target = (() => {
        try {
          return localStorage.getItem("melodelli.translateLang") || "en";
        } catch {
          return "en";
        }
      })();
      const joined = lines.map((l) => l.text.trim() || " ").join("\n");
      const res = await translateLyrics(joined, target);
      setTranslatedLines(res.translated.split("\n"));
      setShowTranslated(true);
    } catch {
      setShowTranslated(false);
    } finally {
      setTranslating(false);
    }
  };

  const changeOffset = (delta: number) => {
    const next = Math.max(-1500, Math.min(1500, offsetMs + delta));
    setOffsetMs(next);
    saveLyricsOffset(next);
  };
  const changeScale = (delta: number) => {
    const next = Math.max(0.7, Math.min(1.5, Math.round((scale + delta) * 10) / 10));
    setScale(next);
    saveLyricsScale(next);
  };
  const changeScript = (next: LyricsScriptChoice) => {
    setScript(next);
    saveLyricsScript(next);
  };

  // Keep the current line in the middle, unless the user is reading elsewhere.
  useEffect(() => {
    const list = box.current;
    if (!list || Date.now() - userScrolledAt.current < HOLD_SCROLL_MS) return;
    centre(list, now, "smooth");
  }, [now]);

  // The lyrics open at the current line, and stay on it when the phone turns.
  const nowRef = useRef(now);
  nowRef.current = now;
  useEffect(() => {
    const list = box.current;
    if (!list) return;
    const recentre = (behavior: ScrollBehavior) => {
      if (Date.now() - userScrolledAt.current >= HOLD_SCROLL_MS)
        centre(list, nowRef.current, behavior);
    };
    const sized = new ResizeObserver(() => {
      // Closed on a phone: they open at the current line, wherever the user had scrolled to.
      if (list.clientHeight === 0) userScrolledAt.current = 0;
      else recentre("instant");
    });
    // Lines grow and shrink over a moment, which moves the current one off the middle.
    const onGrown = (e: TransitionEvent) => {
      if (e.propertyName === "font-size") recentre("smooth");
    };
    sized.observe(list);
    list.addEventListener("transitionend", onGrown);
    return () => {
      sized.disconnect();
      list.removeEventListener("transitionend", onGrown);
    };
  }, []);

  useEffect(() => {
    const list = box.current;
    if (!list) return;
    const hold = () => {
      userScrolledAt.current = Date.now();
    };
    const events = ["wheel", "touchmove", "keydown"];
    for (const name of events) list.addEventListener(name, hold, { passive: true });
    return () => {
      for (const name of events) list.removeEventListener(name, hold);
    };
  }, []);

  const miniBtn = {
    padding: "2px 8px",
    borderRadius: 999,
    border: "1px solid rgba(255,255,255,0.16)",
    background: "transparent",
    color: "inherit",
    fontSize: 11,
    cursor: "pointer",
  };

  return (
    <>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
          alignItems: "center",
          padding: "0 0 8px",
          opacity: 0.85,
          fontSize: 11,
        }}
      >
        <button type="button" style={miniBtn} onClick={() => changeOffset(-100)} title="Earlier">
          -100ms
        </button>
        <span>{offsetMs >= 0 ? `+${offsetMs}` : offsetMs}ms</span>
        <button type="button" style={miniBtn} onClick={() => changeOffset(100)} title="Later">
          +100ms
        </button>
        <button type="button" style={miniBtn} onClick={() => changeScale(-0.1)}>
          A-
        </button>
        <span>{Math.round(scale * 100)}%</span>
        <button type="button" style={miniBtn} onClick={() => changeScale(0.1)}>
          A+
        </button>
        <button
          type="button"
          onClick={() => void onToggleTranslate()}
          aria-pressed={showTranslated}
          aria-label="Translate lyrics"
          title={translating ? "Translating…" : "Translate lyrics"}
          disabled={translating}
          style={{
            ...miniBtn,
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            background: showTranslated ? "rgba(255,255,255,0.9)" : "transparent",
            color: showTranslated ? "#111" : "inherit",
          }}
        >
          <TranslateIcon />
          <span>{translating ? "…" : "Translate"}</span>
        </button>
        {hasNonLatin &&
          (["own", "hinglish", "both"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => changeScript(mode)}
              style={{
                ...miniBtn,
                background: script === mode ? "rgba(255,255,255,0.9)" : "transparent",
                color: script === mode ? "#111" : "inherit",
              }}
            >
              {mode === "own" ? "Original" : mode === "hinglish" ? "Hinglish" : "Both"}
            </button>
          ))}
      </div>
      <div ref={box} className="np-synced scroll" style={{ fontSize: `${scale * 100}%` }}>
        {lines.map((line, i) => {
          const isCurrent = i === now;
          const roman = hasNonLatin ? toHinglish(line.text) : line.text;
          const display = script === "hinglish" ? roman : line.text || "♪";
          return (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: lines repeat, and never move.
              key={i}
              type="button"
              className={`np-line${isCurrent ? " np-now" : i < now ? " np-past" : ""}`}
              aria-current={isCurrent}
              onClick={() => {
                userScrolledAt.current = 0;
                onSeek(line.ms);
              }}
            >
              {line.words && line.words.length > 0 && script === "own"
                ? line.words.map((w) => (
                    <span
                      key={`${w.ms}-${w.text}`}
                      style={{
                        opacity: !isCurrent ? 1 : adjustedMs >= w.ms ? 1 : 0.48,
                        transition: "opacity 120ms linear",
                      }}
                    >
                      {w.text}{" "}
                    </span>
                  ))
                : display}
              {script === "both" && hasNonLatin && roman !== line.text && (
                <div style={{ fontSize: "0.72em", opacity: 0.65, fontWeight: 400 }}>{roman}</div>
              )}
              {showTranslated &&
                translatedLines?.[i] &&
                translatedLines[i]?.trim().toLowerCase() !== line.text.trim().toLowerCase() && (
                  <div style={{ fontSize: "0.74em", opacity: 0.72, fontWeight: 400 }}>
                    {translatedLines[i]}
                  </div>
                )}
            </button>
          );
        })}
      </div>
      <span className="np-credit">Lyrics · Click a line to jump to it</span>
    </>
  );
}

function Message({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children: string;
  action?: ReactNode;
}) {
  return (
    <div className="np-message lyrics-message">
      <span className="np-message-icon">{icon}</span>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

const TranslateIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width={14}
    height={14}
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m5 8 6 6" />
    <path d="m4 14 6-6 2-3" />
    <path d="M2 5h12" />
    <path d="M7 2h1" />
    <path d="m22 22-5-10-5 10" />
    <path d="M14 18h6" />
  </svg>
);

const NoLyricsIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" width={28} height={28} aria-hidden="true">
    <path d="M4 6h16M4 12h10M4 18h7" />
    <path d="m15 15 6 6M21 15l-6 6" />
  </svg>
);

const OfflineIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" width={28} height={28} aria-hidden="true">
    <path d="M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.5a10 10 0 0 1 5.2-2.7M16.8 10.9A10 10 0 0 1 19 12.5M8.5 16.1a5 5 0 0 1 7 0M12 20h.01M3 3l18 18" />
  </svg>
);
