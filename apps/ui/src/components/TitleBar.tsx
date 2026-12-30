import type { Track } from "@looptone/core";
import { artistNames } from "../format";
import { inDesktopApp } from "../platform";

const invoke = (cmd: string) =>
  window.__TAURI_INTERNALS__?.invoke(cmd, { label: "main" }).catch(() => {});

/** Custom frameless title bar matching Melodelli's aesthetics (desktop app only). */
export function TitleBar({ track }: { track: Track | null }) {
  if (!inDesktopApp) return null;

  const title = track ? `${track.title} · ${artistNames(track)}` : "Melodelli";

  const btnStyle = {
    width: 44,
    height: "100%",
    border: "none",
    background: "transparent",
    color: "inherit",
    display: "grid",
    placeItems: "center",
    cursor: "pointer",
    opacity: 0.78,
    transition: "background 120ms ease, opacity 120ms ease",
  } as const;

  return (
    <header
      className="melodelli-titlebar"
      onMouseDown={(e) => {
        if (e.buttons === 1 && !(e.target as HTMLElement).closest("button")) {
          if (e.detail === 2) invoke("plugin:window|toggle_maximize");
          else invoke("plugin:window|start_dragging");
        }
      }}
      style={{
        height: 34,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        background: "var(--bg, #0E0B10)",
        borderBottom: "1px solid var(--border, rgba(255,255,255,0.06))",
        userSelect: "none",
        WebkitUserSelect: "none",
        fontSize: 12.5,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          paddingLeft: 12,
          minWidth: 0,
          pointerEvents: "none",
        }}
      >
        <svg width="16" height="16" viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient id="tb-grad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FF4E6B" />
              <stop offset="55%" stopColor="#C04BFF" />
              <stop offset="100%" stopColor="#5B8CFF" />
            </linearGradient>
          </defs>
          <rect width="100" height="100" rx="24" fill="#0E0B10" />
          <path
            d="M18 72 L18 32 C18 24, 28 22, 33 29 L50 53 L67 29 C72 22, 82 24, 82 32 L82 72"
            fill="none"
            stroke="url(#tb-grad)"
            strokeWidth="11"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="50" cy="72" r="5.5" fill="#FF4E6B" />
        </svg>
        <span
          style={{
            fontWeight: 600,
            opacity: 0.85,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            maxWidth: "60vw",
          }}
        >
          {title}
        </span>
      </div>

      <div style={{ display: "flex", height: "100%", alignItems: "stretch" }}>
        <button
          type="button"
          aria-label="Minimize"
          title="Minimize"
          style={btnStyle}
          onClick={() => invoke("plugin:window|minimize")}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "rgba(255,255,255,0.08)";
            e.currentTarget.style.opacity = "1";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
            e.currentTarget.style.opacity = "0.78";
          }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="1" y1="5" x2="9" y2="5" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Maximize"
          title="Maximize"
          style={btnStyle}
          onClick={() => invoke("plugin:window|toggle_maximize")}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "rgba(255,255,255,0.08)";
            e.currentTarget.style.opacity = "1";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
            e.currentTarget.style.opacity = "0.78";
          }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <rect
              x="1.5"
              y="1.5"
              width="7"
              height="7"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Close"
          title="Close"
          style={btnStyle}
          onClick={() => invoke("plugin:window|close")}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "#e11d48";
            e.currentTarget.style.color = "#fff";
            e.currentTarget.style.opacity = "1";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
            e.currentTarget.style.color = "inherit";
            e.currentTarget.style.opacity = "0.78";
          }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M1.5 1.5l7 7M8.5 1.5l-7 7"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </header>
  );
}
