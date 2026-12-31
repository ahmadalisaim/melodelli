import type { SubsonicAlbumDetail, Track } from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  clearServerConfig,
  getServerAlbum,
  pingServer,
  saveServerConfig,
  searchServer,
} from "../api";
import { queries } from "../queries";

type Props = {
  onPlay: (tracks: readonly Track[], start: number) => void;
  notify: (message: string) => void;
};

export function ServerScreen({ onPlay, notify }: Props) {
  const qc = useQueryClient();
  const cfg = useQuery(queries.serverConfig());
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [openAlbum, setOpenAlbum] = useState<SubsonicAlbumDetail | null>(null);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<Track[] | null>(null);

  useEffect(() => {
    if (cfg.data) {
      setUrl(cfg.data.url);
      setUsername(cfg.data.username);
    }
  }, [cfg.data]);

  const configured = Boolean(cfg.data?.url && cfg.data?.username);
  const albums = useQuery({ ...queries.serverAlbums("newest"), enabled: configured });

  const save = async () => {
    try {
      await saveServerConfig({
        url,
        username,
        ...(password ? { password } : {}),
        hasPassword: Boolean(password || cfg.data?.hasPassword),
      });
      setPassword("");
      await qc.invalidateQueries({ queryKey: ["server-config"] });
      const res = await pingServer();
      setStatus(res.ok ? "Connected!" : "Ping failed");
      await qc.invalidateQueries({ queryKey: ["server-albums"] });
      notify("Personal server saved");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not connect");
    }
  };

  const disconnect = async () => {
    await clearServerConfig();
    setUrl("");
    setUsername("");
    setPassword("");
    setOpenAlbum(null);
    setSearchHits(null);
    setStatus(null);
    await qc.invalidateQueries({ queryKey: ["server-config"] });
    notify("Personal server removed");
  };

  const doSearch = async () => {
    if (!searchQ.trim()) {
      setSearchHits(null);
      return;
    }
    try {
      const res = await searchServer(searchQ.trim());
      setSearchHits(res.songs);
    } catch {
      notify("Search failed");
    }
  };

  return (
    <div className="screen" style={{ padding: "24px 28px 40px", display: "grid", gap: 24 }}>
      <header>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Personal Music Server</h1>
        <p style={{ margin: "4px 0 0", opacity: 0.7, fontSize: 14 }}>
          Connect Navidrome, Subsonic, OpenSubsonic, Gonic, or Ampache for bit-exact raw streaming
          &amp; synced lyrics
        </p>
      </header>

      <section
        style={{
          padding: 18,
          borderRadius: 14,
          border: "1px solid var(--border, rgba(255,255,255,0.12))",
          background: "var(--surface, rgba(255,255,255,0.04))",
          display: "grid",
          gap: 12,
          maxWidth: 540,
        }}
      >
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://music.example.com"
          style={{
            padding: "9px 12px",
            borderRadius: 10,
            border: "1px solid var(--border, rgba(255,255,255,0.14))",
            background: "transparent",
            color: "inherit",
          }}
        />
        <div style={{ display: "flex", gap: 10 }}>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username"
            style={{
              flex: 1,
              padding: "9px 12px",
              borderRadius: 10,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "transparent",
              color: "inherit",
            }}
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={cfg.data?.hasPassword ? "Password (saved)" : "Password"}
            style={{
              flex: 1,
              padding: "9px 12px",
              borderRadius: 10,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "transparent",
              color: "inherit",
            }}
          />
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button
            type="button"
            onClick={() => void save()}
            style={{
              padding: "8px 18px",
              borderRadius: 999,
              border: "none",
              background: "var(--fg, #fff)",
              color: "var(--bg, #111)",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Save &amp; test
          </button>
          {configured && (
            <button
              type="button"
              onClick={() => void disconnect()}
              style={{
                padding: "8px 14px",
                borderRadius: 999,
                border: "1px solid var(--border, rgba(255,255,255,0.14))",
                background: "transparent",
                color: "inherit",
                cursor: "pointer",
              }}
            >
              Disconnect
            </button>
          )}
          {status && <span style={{ fontSize: 13, opacity: 0.85 }}>{status}</span>}
        </div>
      </section>

      {configured && (
        <>
          <div style={{ display: "flex", gap: 10, maxWidth: 460 }}>
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void doSearch()}
              placeholder="Search songs on your server…"
              style={{
                flex: 1,
                padding: "8px 12px",
                borderRadius: 10,
                border: "1px solid var(--border, rgba(255,255,255,0.14))",
                background: "transparent",
                color: "inherit",
              }}
            />
            <button
              type="button"
              onClick={() => void doSearch()}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                border: "1px solid var(--border, rgba(255,255,255,0.14))",
                background: "transparent",
                color: "inherit",
                cursor: "pointer",
              }}
            >
              Search
            </button>
          </div>

          {searchHits && (
            <section style={{ display: "grid", gap: 6 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Search results</h2>
              {searchHits.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPlay(searchHits, i)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "8px 10px",
                    borderRadius: 10,
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{t.title}</span>
                  <span style={{ opacity: 0.65, fontSize: 12.5 }}>
                    {t.artists.map((a) => a.name).join(", ")}
                  </span>
                </button>
              ))}
            </section>
          )}

          {openAlbum && (
            <section
              style={{
                padding: 16,
                borderRadius: 14,
                border: "1px solid var(--border, rgba(255,255,255,0.12))",
                display: "grid",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>
                  {openAlbum.album.name} — {openAlbum.album.artist}
                </h2>
                <button
                  type="button"
                  onClick={() => setOpenAlbum(null)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                  }}
                >
                  Close
                </button>
              </div>
              {openAlbum.tracks.map((t, idx) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPlay(openAlbum.tracks, idx)}
                  style={{
                    display: "flex",
                    gap: 10,
                    padding: "7px 8px",
                    borderRadius: 8,
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ opacity: 0.5, width: 20 }}>{idx + 1}</span>
                  <span style={{ fontWeight: 550 }}>{t.title}</span>
                </button>
              ))}
            </section>
          )}

          <section style={{ display: "grid", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Albums on your server</h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                gap: 14,
              }}
            >
              {(albums.data ?? []).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={async () => {
                    try {
                      setOpenAlbum(await getServerAlbum(a.id));
                    } catch {
                      notify("Could not open album");
                    }
                  }}
                  style={{
                    padding: 0,
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                    display: "grid",
                    gap: 6,
                  }}
                >
                  {a.artworkUrl ? (
                    <img
                      src={a.artworkUrl}
                      alt=""
                      style={{
                        width: "100%",
                        aspectRatio: "1",
                        borderRadius: 10,
                        objectFit: "cover",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: "100%",
                        aspectRatio: "1",
                        borderRadius: 10,
                        background: "rgba(255,255,255,0.08)",
                      }}
                    />
                  )}
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{a.name}</span>
                  <span style={{ opacity: 0.65, fontSize: 12 }}>{a.artist}</span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
