import { current, type Track } from "@melodelli/core";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BackIcon } from "./components/Icons";
import { PhoneDock } from "./components/PhoneDock";
import { PlayerBar } from "./components/PlayerBar";
import { QueuePanel } from "./components/QueuePanel";
import { ResizableSidePane } from "./components/ResizableSidePane";
import { Sidebar } from "./components/Sidebar";
import { Spotlight } from "./components/Spotlight";
import { StartupSurface } from "./components/StartupSurface";
import { TitleBar } from "./components/TitleBar";
import { Toast, useToast } from "./components/Toast";
import { DownloadsProvider } from "./library/useDownloads";
import { LibraryProvider } from "./library/useLibrary";
import { MiniBroadcast } from "./mini/channel";
import { MiniPip, useMiniPlayer } from "./mini/useMiniPlayer";
import { inDesktopApp } from "./platform";
import { endAndroidSplash } from "./player/androidMedia";
import { type CurrentSong, usePaused } from "./player/nowPlaying";
import { type QueueActions, QueueActionsContext } from "./player/queueActions";
import { RadioContext } from "./player/radio";
import { useAudioState } from "./player/useAudioState";
import { usePlayer } from "./player/usePlayer";
import { queries } from "./queries";
import { type Navigation, NavigationContext, parseUrl, type Route, routeUrl } from "./route";
import { AlbumScreen } from "./screens/Album";
import { ArtistScreen } from "./screens/Artist";
import { ConcertDetailScreen } from "./screens/ConcertDetail";
import { ConcertsScreen } from "./screens/Concerts";
import { DownloadedScreen } from "./screens/Downloaded";
import { ExploreScreen } from "./screens/Explore";
import { HomeScreen } from "./screens/Home";
import { LibraryScreen } from "./screens/Library";
import { LikedScreen } from "./screens/Liked";
import { ListingScreen } from "./screens/Listing";
import { LocalFilesScreen } from "./screens/LocalFiles";
import { LyricsPanel } from "./screens/LyricsPanel";
import { NowPlaying, NowPlayingBottomNav } from "./screens/NowPlaying";
import { PlaylistScreen } from "./screens/Playlist";
import { RadioScreen } from "./screens/Radio";
import { type FocusRequest, SearchScreen } from "./screens/Search";
import { ServerScreen } from "./screens/Server";
import { SettingsScreen } from "./screens/Settings";
import { SmartPlaylists } from "./screens/SmartPlaylists";
import { StatsScreen } from "./screens/Stats";
import { StudioScreen } from "./screens/Studio";
import { FirstTaste, TasteScreen } from "./screens/Taste";

const HOME: Route = { name: "home" };

/** What the app keeps in each browser-history entry. */
type Entry = { depth: number };

const depthOf = (state: unknown): number => {
  const depth = (state as Partial<Entry> | null)?.depth;
  return typeof depth === "number" ? depth : 0;
};

/** The screen the address bar names; Home for a path that names none. */
const screenInUrl = () => parseUrl(location) ?? { route: HOME, query: "" };

/** Primary tabs stay mounted once visited so switching between them is instant and keeps state. */
type PrimaryTab = "home" | "explore" | "search" | "library";
const isPrimaryTab = (name: Route["name"]): name is PrimaryTab =>
  name === "home" || name === "explore" || name === "search" || name === "library";

/** Localizes timeupdate re-renders to the desktop sidebar lyrics panel only. */
function SideLyricsPanel({
  trackId,
  audio,
}: {
  trackId: Track["id"];
  audio: Parameters<typeof useAudioState>[0];
}) {
  const { currentMs } = useAudioState(audio);
  return (
    <div style={{ padding: 12 }}>
      <LyricsPanel
        key={trackId}
        trackId={trackId}
        positionMs={currentMs}
        onSeek={(ms) => {
          audio.currentTime = ms / 1000;
        }}
      />
    </div>
  );
}

export function App() {
  const [toast, notify, dismissToast] = useToast();
  // Null until the owner saved or skipped the first-launch picks. If the server is down, the app
  // goes on without asking: its screens say what is wrong.
  const taste = useQuery(queries.taste());
  // The pending UI is a neutral surface, not the actual library or a guessed onboarding state.
  // Once an initial attempt settles, a screen retrying the same query must not hide that
  // screen again. In particular, keep the normal error UI mounted after retry exhaustion.
  const shown = !taste.isPending || taste.isFetched;
  useEffect(() => {
    endAndroidSplash();
  }, []);
  const player = usePlayer(notify);
  const mini = useMiniPlayer(notify);
  const playingId = current(player.state.queue)?.id ?? null;
  const paused = usePaused(player.audio);
  const nowPlaying = useMemo<CurrentSong | null>(
    () => (playingId ? { id: playingId, paused } : null),
    [playingId, paused],
  );
  const [dockedQueueOpen, setDockedQueueOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [narrowDesktop, setNarrowDesktop] = useState(
    () => window.matchMedia("(min-width: 901px) and (max-width: 1100px)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(min-width: 901px) and (max-width: 1100px)");
    const update = () => {
      setNarrowDesktop(media.matches);
      setDrawerOpen(false);
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const queueOpen = narrowDesktop ? drawerOpen : dockedQueueOpen;
  const setQueueOpen = narrowDesktop ? setDrawerOpen : setDockedQueueOpen;
  const [queueWidth, setQueueWidth] = useState(320);
  const [sideTab, setSideTab] = useState<"queue" | "lyrics">("queue");
  const [npRightTab, setNpRightTab] = useState<"lyrics" | "queue">("lyrics");
  const [npMobileTab, setNpMobileTab] = useState<"song" | "lyrics" | "queue">("song");
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  /** Now Playing covers the screens until it is closed or the user goes to another screen. */
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const showNowPlaying = lyricsOpen && playingId !== null;
  const closeNowPlaying = useCallback(() => setLyricsOpen(false), []);

  /**
   * The screen comes from the URL, and the browser's history is the app's: its Back and Forward
   * move between screens. Each entry remembers its depth, the screens opened since the sidebar
   * last started over, so the app's own Back shows only where it leads to one of them.
   */
  const [opened] = useState(screenInUrl);
  const [route, setRoute] = useState(opened.route);
  const [depth, setDepth] = useState(() => depthOf(window.history.state));
  const [visitedTabs, setVisitedTabs] = useState<Set<PrimaryTab>>(() =>
    isPrimaryTab(opened.route.name) ? new Set([opened.route.name]) : new Set(["home"]),
  );
  const tabScroll = useRef<Partial<Record<PrimaryTab, number>>>({});
  const routeNow = useRef(route);
  routeNow.current = route;
  /** Kept here so that the search survives a visit to an artist or an album. */
  const [query, setQuery] = useState(opened.query);
  const queryNow = useRef(query);
  queryNow.current = query;
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isPrimaryTab(route.name)) return;
    const name = route.name;
    setVisitedTabs((prev) => (prev.has(name) ? prev : new Set(prev).add(name)));
  }, [route.name]);

  useLayoutEffect(() => {
    const el = main.current;
    if (!el) return;
    if (isPrimaryTab(route.name)) {
      el.scrollTo(0, tabScroll.current[route.name] ?? 0);
    } else {
      el.scrollTo(0, 0);
    }
  }, [route]);

  const go = useCallback((to: Route, depth: number, query = queryNow.current) => {
    if (isPrimaryTab(routeNow.current.name) && main.current) {
      tabScroll.current[routeNow.current.name] = main.current.scrollTop;
    }
    window.history.pushState({ depth } satisfies Entry, "", routeUrl(to, query));
    setRoute(to);
    setDepth(depth);
    setLyricsOpen(false);
  }, []);
  const back = useCallback(() => window.history.back(), []);
  /** Start a new history from the sidebar or the phone dock: the app's Back hides. */
  const startOver = useCallback(
    (to: Route) => {
      if (
        to.name === "home" &&
        routeNow.current.name === "home" &&
        !showNowPlaying &&
        main.current
      ) {
        tabScroll.current.home = 0;
        main.current.scrollTo({
          top: 0,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        });
        return;
      }
      go(to, 0);
    },
    [go, showNowPlaying],
  );
  const navigation = useMemo<Navigation>(
    () => ({
      open: (to) => go(to, depthOf(window.history.state) + 1),
      replace: (to) => {
        if (isPrimaryTab(routeNow.current.name) && main.current) {
          tabScroll.current[routeNow.current.name] = main.current.scrollTop;
        }
        window.history.replaceState(window.history.state, "", routeUrl(to, queryNow.current));
        setRoute(to);
      },
      forget: (id) => {
        if (location.pathname !== routeUrl({ name: "playlist", id })) return;
        if (depthOf(window.history.state) > 0) back();
        else startOver({ name: "library" });
      },
    }),
    [go, back, startOver],
  );
  const navigate = navigation.open;

  useEffect(() => {
    // A path that names no screen shows Home, so its URL says so too.
    window.history.replaceState(window.history.state, "", routeUrl(opened.route, opened.query));
    const onPop = (e: PopStateEvent) => {
      if (isPrimaryTab(routeNow.current.name) && main.current) {
        tabScroll.current[routeNow.current.name] = main.current.scrollTop;
      }
      const shown = screenInUrl();
      setRoute(shown.route);
      setDepth(depthOf(e.state));
      if (shown.route.name === "search") setQuery(shown.query);
      setLyricsOpen(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [opened]);

  // Typing in Search keeps its URL up to date, without an entry per key.
  useEffect(() => {
    if (route.name !== "search") return;
    const url = routeUrl(route, query);
    if (url !== location.pathname + location.search)
      window.history.replaceState(window.history.state, "", url);
  }, [route, query]);

  const [searchFocus, setSearchFocus] = useState<FocusRequest>({ selectAll: false });
  const openSearch = useCallback(
    (selectAll: boolean) => {
      if (location.pathname !== "/search")
        go({ name: "search" }, depthOf(window.history.state) + 1);
      else {
        setLyricsOpen(false);
        main.current?.scrollTo(0, 0);
      }
      setSearchFocus({ selectAll });
    },
    [go],
  );
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (mod && (e.key.toLowerCase() === "k" || e.key.toLowerCase() === "f")) {
        e.preventDefault();
        setSpotlightOpen((open) => !open);
        return;
      }
      if (!mod || typing) return;
      switch (e.key.toLowerCase()) {
        case "p":
          e.preventDefault();
          player.togglePlay();
          break;
        case "arrowright":
          e.preventDefault();
          player.dispatch({ type: "next" });
          break;
        case "arrowleft":
          e.preventDefault();
          player.previous();
          break;
        case "arrowup":
          e.preventDefault();
          player.audio.volume = Math.min(1, player.audio.volume + 0.05);
          break;
        case "arrowdown":
          e.preventDefault();
          player.audio.volume = Math.max(0, player.audio.volume - 0.05);
          break;
        case "l":
          e.preventDefault();
          setLyricsOpen((open) => !open);
          break;
        case "u":
          e.preventDefault();
          setQueueOpen(true);
          setSideTab("queue");
          break;
        case "s":
          e.preventDefault();
          player.dispatch({ type: "shuffle", on: !player.state.queue.shuffle });
          break;
        case "r": {
          e.preventDefault();
          const cur = player.state.queue.repeat;
          const next = cur === "off" ? "all" : cur === "all" ? "one" : "off";
          player.dispatch({ type: "repeat", repeat: next });
          break;
        }
        case "1":
          e.preventDefault();
          startOver({ name: "home" });
          break;
        case "2":
          e.preventDefault();
          startOver({ name: "explore" });
          break;
        case "3":
          e.preventDefault();
          startOver({ name: "library" });
          break;
        case "4":
          e.preventDefault();
          startOver({ name: "radio" });
          break;
        case "5":
          e.preventDefault();
          startOver({ name: "studio" });
          break;
        case "6":
          e.preventDefault();
          startOver({ name: "settings" });
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player, startOver, setQueueOpen, shown]);

  // Listen to Tauri desktop system tray events.
  useEffect(() => {
    if (!inDesktopApp) return;
    const tauri = window.__TAURI_INTERNALS__ as
      | {
          invoke: (cmd: string, args?: object) => Promise<unknown>;
          transformCallback?: (cb: () => void, once?: boolean) => number;
        }
      | undefined;
    if (!tauri?.transformCallback) return;
    let active = true;
    const unlistenIds: { event: string; id: number }[] = [];
    const listen = (event: string, fn: () => void) => {
      const handler = tauri.transformCallback?.(() => {
        if (active) fn();
      });
      if (handler === undefined) return;
      tauri
        .invoke("plugin:event|listen", { event, target: { kind: "Any" }, handler })
        .then((id) => {
          if (typeof id === "number") unlistenIds.push({ event, id });
        })
        .catch(() => {});
    };
    listen("tray:play-pause", () => player.togglePlay());
    listen("tray:next", () => player.dispatch({ type: "next" }));
    listen("tray:previous", () => player.previous());
    return () => {
      active = false;
      for (const item of unlistenIds) {
        tauri
          .invoke("plugin:event|unlisten", { event: item.event, eventId: item.id })
          .catch(() => {});
      }
    };
  }, [player]);

  const play = (tracks: readonly Track[], start: number) => player.play(tracks, start);
  const queueActions = useMemo<QueueActions>(
    () => ({
      playNext: (track) => {
        player.dispatch({ type: "playNext", track });
        notify(`Playing "${track.title}" next`);
      },
      addToQueue: (track) => {
        player.dispatch({ type: "append", tracks: [track] });
        notify(`Added "${track.title}" to queue`);
      },
      notify,
    }),
    [player, notify],
  );

  const screen = () => {
    switch (route.name) {
      case "home":
      case "explore":
      case "search":
      case "library":
        return null;
      case "listing":
        return (
          <ListingScreen
            key={`${route.id}-${route.params ?? ""}`}
            id={route.id}
            params={route.params}
            title={route.title}
            onPlay={play}
            onNavigate={navigate}
          />
        );
      case "radio":
        return <RadioScreen onPlay={play} notify={notify} />;
      case "concerts":
        return <ConcertsScreen onNavigate={navigate} />;
      case "concert":
        return <ConcertDetailScreen key={route.id} id={route.id} onPlay={play} />;
      case "studio":
        return <StudioScreen player={player} notify={notify} />;
      case "server":
        return <ServerScreen onPlay={play} notify={notify} />;
      case "artist":
        return (
          <ArtistScreen
            key={route.id}
            id={route.id}
            player={player}
            nowPlaying={nowPlaying}
            onPlay={play}
            onNavigate={navigate}
          />
        );
      case "album":
        return (
          <AlbumScreen
            key={route.id}
            id={route.id}
            player={player}
            nowPlaying={nowPlaying}
            onPlay={play}
          />
        );
      case "stats":
        return (
          <StatsScreen
            range={route.range}
            player={player}
            nowPlaying={nowPlaying}
            onNavigate={navigate}
          />
        );
      case "taste":
        return (
          <TasteScreen notify={notify} onDone={() => (depth > 0 ? back() : startOver(HOME))} />
        );
      case "settings":
        return <SettingsScreen section={route.section} player={player} />;
      case "liked":
        return <LikedScreen player={player} nowPlaying={nowPlaying} />;
      case "downloaded":
        return <DownloadedScreen player={player} nowPlaying={nowPlaying} />;
      case "local":
        return <LocalFilesScreen player={player} nowPlaying={nowPlaying} notify={notify} />;
      case "smart-playlist":
        return <SmartPlaylists key={route.id} id={route.id} player={player} notify={notify} />;
      case "playlist":
        return (
          <PlaylistScreen
            key={route.id}
            id={route.id}
            fresh={route.fresh === true}
            player={player}
            nowPlaying={nowPlaying}
          />
        );
    }
  };

  if (!shown) return <StartupSurface />;
  if (taste.data === null)
    return (
      <>
        <FirstTaste notify={notify} />
        <Toast message={toast} onDismiss={dismissToast} />
      </>
    );

  return (
    <LibraryProvider notify={notify}>
      <DownloadsProvider notify={notify}>
        <NavigationContext.Provider value={navigation}>
          <QueueActionsContext.Provider value={queueActions}>
            <RadioContext.Provider value={player.startRadio}>
              <div
                style={
                  inDesktopApp
                    ? {
                        display: "flex",
                        flexDirection: "column",
                        height: "100vh",
                        overflow: "hidden",
                      }
                    : undefined
                }
              >
                <TitleBar track={current(player.state.queue)} />
                <div
                  className={showNowPlaying ? "shell np-open" : "shell"}
                  style={inDesktopApp ? { flex: 1, minHeight: 0, height: "auto" } : undefined}
                >
                  <div className="np-stage">
                    <div
                      className={narrowDesktop ? "shell-body shell-body-drawer" : "shell-body"}
                      inert={showNowPlaying}
                    >
                      <Sidebar route={route} onNavigate={startOver} />
                      <main ref={main} className="main panel scroll">
                        {depth > 0 && (
                          <button type="button" className="back-btn" onClick={back}>
                            <BackIcon />
                            Back
                          </button>
                        )}
                        {visitedTabs.has("home") && (
                          <div
                            className={
                              route.name === "home" ? "tab-pane tab-pane-active" : "tab-pane"
                            }
                            aria-hidden={route.name !== "home"}
                          >
                            <HomeScreen
                              player={player}
                              nowPlaying={nowPlaying}
                              onPlay={play}
                              onNavigate={navigate}
                              onOpenSearch={() => openSearch(false)}
                            />
                          </div>
                        )}
                        {visitedTabs.has("explore") && (
                          <div
                            className={
                              route.name === "explore" ? "tab-pane tab-pane-active" : "tab-pane"
                            }
                            aria-hidden={route.name !== "explore"}
                          >
                            <ExploreScreen
                              nowPlaying={nowPlaying}
                              onPlay={play}
                              onNavigate={navigate}
                            />
                          </div>
                        )}
                        {visitedTabs.has("search") && (
                          <div
                            className={
                              route.name === "search" ? "tab-pane tab-pane-active" : "tab-pane"
                            }
                            aria-hidden={route.name !== "search"}
                          >
                            <SearchScreen
                              active={route.name === "search"}
                              query={query}
                              onQuery={setQuery}
                              focus={searchFocus}
                              nowPlaying={nowPlaying}
                              player={player}
                              onPlay={play}
                              onNavigate={navigate}
                              notify={notify}
                            />
                          </div>
                        )}
                        {visitedTabs.has("library") && (
                          <div
                            className={
                              route.name === "library" ? "tab-pane tab-pane-active" : "tab-pane"
                            }
                            aria-hidden={route.name !== "library"}
                          >
                            <LibraryScreen
                              player={player}
                              notify={notify}
                              active={route.name === "library"}
                            />
                          </div>
                        )}
                        {!isPrimaryTab(route.name) && (
                          <div
                            key={`${route.name}:${"id" in route ? route.id : ""}`}
                            className="screen-enter"
                          >
                            {screen()}
                          </div>
                        )}
                      </main>
                      {queueOpen && (
                        <ResizableSidePane
                          width={queueWidth}
                          onResize={setQueueWidth}
                          drawer={narrowDesktop}
                          onClose={() => setQueueOpen(false)}
                        >
                          <div
                            style={{
                              display: "flex",
                              gap: 6,
                              padding: "10px 12px 0",
                              borderBottom: "1px solid var(--border, rgba(255,255,255,0.08))",
                            }}
                          >
                            {(
                              [
                                ["queue", "Up next"],
                                ["lyrics", "Lyrics"],
                              ] as const
                            ).map(([tab, label]) => (
                              <button
                                key={tab}
                                type="button"
                                onClick={() => setSideTab(tab)}
                                style={{
                                  padding: "6px 12px 8px",
                                  border: "none",
                                  borderBottom:
                                    sideTab === tab
                                      ? "2px solid var(--fg, #fff)"
                                      : "2px solid transparent",
                                  background: "transparent",
                                  color: "inherit",
                                  fontWeight: sideTab === tab ? 650 : 450,
                                  opacity: sideTab === tab ? 1 : 0.65,
                                  cursor: "pointer",
                                  fontSize: 13,
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
                            {sideTab === "queue" || !playingId ? (
                              <QueuePanel player={player} onClose={() => setQueueOpen(false)} />
                            ) : (
                              <SideLyricsPanel trackId={playingId} audio={player.audio} />
                            )}
                          </div>
                        </ResizableSidePane>
                      )}
                    </div>
                    {showNowPlaying && (
                      <NowPlaying
                        player={player}
                        onClose={closeNowPlaying}
                        rightTab={npRightTab}
                        onRightTab={setNpRightTab}
                        mobileTab={npMobileTab}
                        onMobileTab={setNpMobileTab}
                      />
                    )}
                  </div>
                  {!showNowPlaying && (
                    <PhoneDock
                      player={player}
                      route={route}
                      onNavigate={startOver}
                      onOpenNowPlaying={() => setLyricsOpen(true)}
                    />
                  )}
                  <PlayerBar
                    player={player}
                    queueOpen={showNowPlaying ? npRightTab === "queue" : queueOpen}
                    onToggleQueue={() => {
                      if (showNowPlaying) {
                        setNpRightTab((t) => (t === "queue" ? "lyrics" : "queue"));
                      } else {
                        setQueueOpen((open) => !open);
                      }
                    }}
                    lyricsOpen={showNowPlaying}
                    onToggleLyrics={() => setLyricsOpen((open) => !open)}
                    mini={mini.control}
                  />
                  {showNowPlaying && (
                    <NowPlayingBottomNav
                      tab={npMobileTab}
                      onTab={setNpMobileTab}
                      onHome={closeNowPlaying}
                    />
                  )}
                  <Spotlight
                    open={spotlightOpen}
                    onClose={() => setSpotlightOpen(false)}
                    onNavigate={(to) => startOver(to)}
                    onSearch={(q) => {
                      setQuery(q);
                      go({ name: "search" }, depthOf(window.history.state) + 1, q);
                    }}
                  />
                  <Toast message={toast} onDismiss={dismissToast} />
                  {inDesktopApp && <MiniBroadcast player={player} />}
                  {mini.pip && <MiniPip player={player} target={mini.pip} />}
                </div>
              </div>
            </RadioContext.Provider>
          </QueueActionsContext.Provider>
        </NavigationContext.Provider>
      </DownloadsProvider>
    </LibraryProvider>
  );
}
