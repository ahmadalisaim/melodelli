import type { Track } from "@melodelli/core";
import { artistNames } from "../format";
import { inDesktopApp } from "../platform";
import { BrandMark } from "./Icons";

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
      role="toolbar"
      aria-label="Window title bar"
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
        background: "transparent",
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
        <BrandMark size={16} />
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
