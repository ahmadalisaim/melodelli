import { useState } from "react";
import { songCount } from "../format";
import { useDownloads } from "../library/useDownloads";
import { useLibrary } from "../library/useLibrary";
import { inAndroidApp } from "../platform";
import type { Route } from "../route";
import {
  FolderIcon,
  HomeIcon,
  LibraryIcon,
  Logo,
  PlusIcon,
  SettingsIcon,
  StatsIcon,
} from "./Icons";
import { DownloadedCover, LikedCover, PlaylistCover } from "./PlaylistCover";

const COLLAPSE_KEY = "melodelli.sidebarCollapsed";

type Props = { route: Route; onNavigate: (route: Route) => void };

export function Sidebar({ route, onNavigate }: Props) {
  const { state, createPlaylist, reload } = useLibrary();
  const downloaded = useDownloads().list.filter((d) => d.status.state === "done").length;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
  };

  const current = (name: Route["name"]) => (route.name === name ? "page" : undefined);
  const newPlaylist = async () => {
    const playlist = await createPlaylist();
    if (playlist) onNavigate({ name: "playlist", id: playlist.id, fresh: true });
  };

  const itemStyle = collapsed
    ? {
        justifyContent: "center" as const,
        padding: 0,
        width: 40,
        height: 40,
        margin: "0 auto",
        borderRadius: 10,
      }
    : undefined;

  return (
    <nav
      className={collapsed ? "sidebar sidebar-collapsed panel" : "sidebar panel"}
      aria-label="Main"
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        transition: "flex-basis 160ms ease, padding 160ms ease",
        overflow: "hidden",
      }}
    >
      {/* Top logo + collapse toggle */}
      <div
        className="sidebar-logo"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: collapsed ? "center" : "space-between",
          gap: 6,
          padding: collapsed ? "0 0 16px" : undefined,
          flexShrink: 0,
        }}
      >
        {!collapsed && (
          <button type="button" title="Home" onClick={() => onNavigate({ name: "home" })}>
            <Logo />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={toggleCollapsed}
          style={{ width: 32, height: 32, flexShrink: 0 }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <line x1="9" y1="4" x2="9" y2="20" />
          </svg>
        </button>
      </div>

      {/* Scrollable primary nav + playlists */}
      <div
        className="scroll"
        style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
      >
        <button
          type="button"
          className="nav"
          title="Home"
          style={itemStyle}
          aria-current={current("home")}
          onClick={() => onNavigate({ name: "home" })}
        >
          <HomeIcon />
          {!collapsed && "Home"}
        </button>
        <button
          type="button"
          className="nav"
          title="Explore"
          style={itemStyle}
          aria-current={current("explore")}
          onClick={() => onNavigate({ name: "explore" })}
        >
          <span aria-hidden="true" style={{ width: 20, textAlign: "center" }}>
            ✦
          </span>
          {!collapsed && "Explore"}
        </button>
        <button
          type="button"
          className="nav"
          title="Library"
          style={itemStyle}
          aria-current={current("library")}
          onClick={() => onNavigate({ name: "library" })}
        >
          <LibraryIcon />
          {!collapsed && "Library"}
        </button>
        <button
          type="button"
          className="nav"
          title="Radio"
          style={itemStyle}
          aria-current={current("radio")}
          onClick={() => onNavigate({ name: "radio" })}
        >
          <span aria-hidden="true" style={{ width: 20, textAlign: "center" }}>
            ◉
          </span>
          {!collapsed && "Radio"}
        </button>
        <button
          type="button"
          className="nav"
          title="Concerts"
          style={itemStyle}
          aria-current={current("concerts")}
          onClick={() => onNavigate({ name: "concerts" })}
        >
          <span aria-hidden="true" style={{ width: 20, textAlign: "center" }}>
            ♫
          </span>
          {!collapsed && "Concerts"}
        </button>
        <button
          type="button"
          className="nav"
          title="Server"
          style={itemStyle}
          aria-current={current("server")}
          onClick={() => onNavigate({ name: "server" })}
        >
          <span aria-hidden="true" style={{ width: 20, textAlign: "center" }}>
            ◈
          </span>
          {!collapsed && "Server"}
        </button>
        {!inAndroidApp && (
          <button
            type="button"
            className="nav"
            title="Local files"
            style={itemStyle}
            aria-current={current("local")}
            onClick={() => onNavigate({ name: "local" })}
          >
            <FolderIcon />
            {!collapsed && "Local files"}
          </button>
        )}
        <button
          type="button"
          className="nav"
          title="Stats"
          style={itemStyle}
          aria-current={current("stats")}
          onClick={() => onNavigate({ name: "stats", range: "month" })}
        >
          <StatsIcon />
          {!collapsed && "Stats"}
        </button>

        <hr className="sidebar-divider" />
        <div
          className="sidebar-head"
          style={collapsed ? { justifyContent: "center", padding: "4px 0" } : undefined}
        >
          {!collapsed && <h2 className="sidebar-title">Playlists</h2>}
          <button
            type="button"
            className="icon-btn sidebar-add"
            aria-label="New playlist"
            title="New playlist"
            onClick={newPlaylist}
          >
            <PlusIcon />
          </button>
        </div>
        {!collapsed && state.status === "error" && (
          <p className="sidebar-note">
            Couldn't load your library.{" "}
            <button type="button" className="link-btn" onClick={reload}>
              Try again
            </button>
          </p>
        )}
        <button
          type="button"
          className="nav nav-playlist"
          title="Liked songs"
          style={collapsed ? { justifyContent: "center", padding: "6px 0" } : undefined}
          aria-current={current("liked")}
          onClick={() => onNavigate({ name: "liked" })}
        >
          <LikedCover size={collapsed ? 36 : 44} />
          {!collapsed && (
            <span className="nav-text">
              <span className="nav-name ellipsis">Liked songs</span>
              <span className="nav-sub">{songCount(state.likes.length)}</span>
            </span>
          )}
        </button>
        <button
          type="button"
          className="nav nav-playlist"
          title="Downloaded"
          style={collapsed ? { justifyContent: "center", padding: "6px 0" } : undefined}
          aria-current={current("downloaded")}
          onClick={() => onNavigate({ name: "downloaded" })}
        >
          <DownloadedCover size={collapsed ? 36 : 44} />
          {!collapsed && (
            <span className="nav-text">
              <span className="nav-name ellipsis">Downloaded</span>
              <span className="nav-sub">{songCount(downloaded)} · plays offline</span>
            </span>
          )}
        </button>
        {state.playlists.map((p) => {
          const here = route.name === "playlist" && route.id === p.id;
          return (
            <button
              key={p.id}
              type="button"
              className="nav nav-playlist"
              title={p.name}
              style={collapsed ? { justifyContent: "center", padding: "6px 0" } : undefined}
              aria-current={here ? "page" : undefined}
              onClick={() => onNavigate({ name: "playlist", id: p.id })}
            >
              <PlaylistCover
                covers={p.covers}
                songs={p.trackIds.length}
                seed={p.id}
                size={collapsed ? 36 : 44}
              />
              {!collapsed && (
                <span className="nav-text">
                  <span className="nav-name ellipsis">{p.name}</span>
                  <span className="nav-sub">{songCount(p.trackIds.length)}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Pinned bottom section: Studio & Settings below Playlists */}
      <div
        style={{
          flexShrink: 0,
          borderTop: "1px solid var(--border, rgba(255,255,255,0.08))",
          paddingTop: 8,
          marginTop: 4,
          display: "grid",
          gap: 2,
        }}
      >
        <button
          type="button"
          className="nav"
          title="Studio"
          style={itemStyle}
          aria-current={current("studio")}
          onClick={() => onNavigate({ name: "studio" })}
        >
          <span aria-hidden="true" style={{ width: 20, textAlign: "center" }}>
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="18" x2="20" y2="18" />
              <circle cx="9" cy="6" r="2" fill="currentColor" />
              <circle cx="15" cy="12" r="2" fill="currentColor" />
              <circle cx="10" cy="18" r="2" fill="currentColor" />
            </svg>
          </span>
          {!collapsed && "Studio"}
        </button>
        <button
          type="button"
          className="nav"
          title="Settings"
          style={itemStyle}
          aria-current={current("settings")}
          onClick={() => onNavigate({ name: "settings" })}
        >
          <SettingsIcon />
          {!collapsed && "Settings"}
        </button>
      </div>
    </nav>
  );
}
