// Every read the screens make, with its cache key and how long its answer stays fresh. A screen
// visited again shows the cached answer at once; past its fresh time it is asked again quietly.
import type { Language, RadioQuery, SearchKind, StatsRange } from "@melodelli/core";
import { QueryClient, queryOptions } from "@tanstack/react-query";
import {
  browseConcerts,
  getAbout,
  getAlbum,
  getAppSettings,
  getArtist,
  getCharts,
  getConcertDetail,
  getExploreFeed,
  getFavouriteArtists,
  getHomeFeed,
  getImportPreview,
  getLastPlay,
  getListing,
  getLyrics,
  getRecent,
  getSavedRadio,
  getServerAlbum,
  getServerAlbums,
  getServerConfig,
  getSong,
  getStats,
  getStatsDay,
  getStreamInfo,
  getSuggestedArtists,
  getTaste,
  getYtDlpStatus,
  HttpError,
  LinkFailed,
  search,
  searchRadio,
  searchTabbed,
} from "./api";
import { readyUpdate } from "./platform";

const MINUTE = 60_000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // YouTube answers: charts, artists, albums and searches change slowly.
      staleTime: 5 * MINUTE,
      gcTime: 30 * MINUTE,
      // One more try for a hiccup. A refusal (a bad id, a private playlist) won't change.
      retry: (failures, error) =>
        failures < 1 &&
        !(error instanceof LinkFailed) &&
        !(error instanceof HttpError && error.status < 500),
      // A desktop window gains focus all the time: that alone should not ask YouTube again.
      refetchOnWindowFocus: false,
    },
  },
});

/** The owner's own listening changes with every song, so it is always asked again on a visit. */
const LIVE = { staleTime: 0 };

export const queries = {
  charts: () => queryOptions({ queryKey: ["charts"], queryFn: getCharts }),
  artist: (id: string) => queryOptions({ queryKey: ["artist", id], queryFn: () => getArtist(id) }),
  album: (id: string) => queryOptions({ queryKey: ["album", id], queryFn: () => getAlbum(id) }),
  search: (query: string) =>
    queryOptions({ queryKey: ["search", query], queryFn: () => search(query) }),
  /** The song of a pasted song link. */
  song: (videoId: string) =>
    queryOptions({ queryKey: ["song", videoId], queryFn: () => getSong(videoId) }),
  /** What importing a pasted playlist would save. Reading it can take several seconds. */
  importPreview: (listId: string) =>
    queryOptions({ queryKey: ["import-preview", listId], queryFn: () => getImportPreview(listId) }),
  /** The server keeps found lyrics, so asking again is cheap, and an "offline" answer heals. */
  lyrics: (trackId: string) =>
    queryOptions({
      queryKey: ["lyrics", trackId],
      queryFn: () => getLyrics(trackId),
      ...LIVE,
      retry: false,
    }),
  stats: (range: StatsRange) =>
    queryOptions({ queryKey: ["stats", range], queryFn: () => getStats(range), ...LIVE }),
  /** Home's artists: changes as the owner plays. */
  favouriteArtists: () =>
    queryOptions({ queryKey: ["favourite-artists"], queryFn: getFavouriteArtists, ...LIVE }),
  /** Personal mix built round-robin from the top songs of the owner's favourite artists. */
  madeForYou: (artists: readonly { id: string; name: string }[]) =>
    queryOptions({
      queryKey: ["made-for-you", artists.map((a) => a.id).join(",")],
      enabled: artists.length > 0,
      queryFn: async () => {
        const subset = artists.slice(0, 8);
        const lists = await Promise.all(
          subset.map(async (a) => {
            try {
              const info = await getArtist(a.id);
              return info.topSongs.slice(0, 3);
            } catch {
              return [];
            }
          }),
        );
        const seen = new Set<string>();
        const mixed: import("@melodelli/core").Track[] = [];
        for (let i = 0; i < 3; i++) {
          for (const list of lists) {
            const track = list[i];
            if (track && !seen.has(track.id)) {
              seen.add(track.id);
              mixed.push(track);
            }
          }
        }
        return mixed;
      },
    }),
  statsDay: (day: string) =>
    queryOptions({ queryKey: ["stats-day", day], queryFn: () => getStatsDay(day), ...LIVE }),
  recent: (limit: number) =>
    queryOptions({ queryKey: ["recent", limit], queryFn: () => getRecent(limit), ...LIVE }),
  lastPlay: () => queryOptions({ queryKey: ["last-play"], queryFn: getLastPlay, ...LIVE }),
  /** Changes only when the owner saves new picks, which updates this cache itself. */
  taste: () => queryOptions({ queryKey: ["taste"], queryFn: getTaste, staleTime: Infinity }),
  about: () => queryOptions({ queryKey: ["about"], queryFn: getAbout, staleTime: Infinity }),
  /** The newer Looptone that installs when the desktop app closes: it may have come just now. */
  appUpdate: () => queryOptions({ queryKey: ["app-update"], queryFn: readyUpdate, ...LIVE }),
  /** Asked again on each visit to About: an update may have happened outside the app. */
  ytDlp: () => queryOptions({ queryKey: ["yt-dlp"], queryFn: getYtDlpStatus, ...LIVE }),
  suggestedArtists: (languages: readonly Language[]) =>
    queryOptions({
      queryKey: ["suggested-artists", [...languages].sort()],
      queryFn: () => getSuggestedArtists(languages),
    }),
  // 1-wave extended queries
  homeFeed: (params?: string) =>
    queryOptions({ queryKey: ["home-feed", params ?? ""], queryFn: () => getHomeFeed(params) }),
  explore: () => queryOptions({ queryKey: ["explore"], queryFn: getExploreFeed }),
  listing: (id: string, params?: string) =>
    queryOptions({
      queryKey: ["listing", id, params ?? ""],
      queryFn: () => getListing(id, params),
    }),
  searchTabbed: (q: string, kind: SearchKind) =>
    queryOptions({ queryKey: ["search-tabbed", q, kind], queryFn: () => searchTabbed(q, kind) }),
  radioSearch: (query: RadioQuery) =>
    queryOptions({ queryKey: ["radio-search", query], queryFn: () => searchRadio(query) }),
  radioSaved: () => queryOptions({ queryKey: ["radio-saved"], queryFn: getSavedRadio, ...LIVE }),
  concerts: (shelf: string, q?: string, page = 1) =>
    queryOptions({
      queryKey: ["concerts", shelf, q ?? "", page],
      queryFn: () => browseConcerts(shelf, q, page),
    }),
  concert: (id: string) =>
    queryOptions({ queryKey: ["concert", id], queryFn: () => getConcertDetail(id) }),
  serverConfig: () =>
    queryOptions({ queryKey: ["server-config"], queryFn: getServerConfig, ...LIVE }),
  serverAlbums: (kind = "newest") =>
    queryOptions({ queryKey: ["server-albums", kind], queryFn: () => getServerAlbums(kind) }),
  serverAlbum: (id: string) =>
    queryOptions({ queryKey: ["server-album", id], queryFn: () => getServerAlbum(id) }),
  streamInfo: (id: string) =>
    queryOptions({
      queryKey: ["stream-info", id],
      queryFn: () => getStreamInfo(id as import("@melodelli/core").TrackId),
    }),
  appSettings: () =>
    queryOptions({ queryKey: ["app-settings"], queryFn: getAppSettings, staleTime: Infinity }),
};
