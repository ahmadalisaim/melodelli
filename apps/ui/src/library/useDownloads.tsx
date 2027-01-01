import type { Download, DownloadStatus, Track, TrackId } from "@melodelli/core";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getDownloads, postDownloads } from "../api";
import type { Notify } from "../player/usePlayer";
import { anyActive, queueLocally } from "./downloadState";
import { createMoves } from "./moves";
import { moveAbove } from "./order";
import { removeDownloads } from "./removeDownloads";
import { createStatusRead } from "./statusRead";
import { createWrites } from "./writes";

/**
 * How often the list is asked for while a download waits or runs. Short polling instead of a pushed
 * stream: no connection to hold open or to restore after a server restart, nothing extra in the dev
 * proxy, and no requests at all once every download is done.
 */
const POLL_MS = 1000;

const OFFLINE = "Check that the Melodelli server is running.";

export type Downloads = {
  /** The songs on their way, the latest request on top, then the saved ones in the user's order. */
  list: readonly Download[];
  statusOf: (id: TrackId) => DownloadStatus | null;
  /**
   * Queue songs. Songs already downloaded or on their way are left alone; failed ones try again.
   * `undo` brings removed songs back to their place in the list.
   */
  download: (tracks: readonly Track[], undo?: boolean) => void;
  /** Stop downloads, or delete downloaded files. */
  remove: (tracks: readonly Track[]) => void;
  /** Move a saved song. `tracks` is the saved songs as the user sees them. */
  move: (tracks: readonly Track[], from: number, to: number) => void;
};

const DownloadsContext = createContext<Downloads | null>(null);

export function useDownloads(): Downloads {
  const downloads = useContext(DownloadsContext);
  if (!downloads) throw new Error("useDownloads needs a DownloadsProvider");
  return downloads;
}

const quoted = (tracks: readonly Track[]) =>
  tracks.length === 1 ? `"${tracks[0]?.title}"` : `${tracks.length} songs`;

export function DownloadsProvider({ notify, children }: { notify: Notify; children: ReactNode }) {
  const [list, setList] = useState<readonly Download[]>([]);
  /** Answers arrive out of order: only one to a request newer than the last applied counts. */
  const mounted = useRef(false);
  const sent = useRef(0);
  const applied = useRef(0);

  const ask = useCallback((request: () => Promise<Download[]>, seq = ++sent.current) => {
    return request().then((answer) => {
      if (!mounted.current || seq <= applied.current) return;
      applied.current = seq;
      setList(answer);
    });
  }, []);
  const [writes] = useState(createWrites);
  const [statusRead] = useState(() =>
    createStatusRead((signal) =>
      ask(() =>
        writes
          .readAll(() => getDownloads(signal))
          .then((answer) => {
            signal.throwIfAborted();
            return answer;
          }),
      ),
    ),
  );
  const refresh = useCallback(() => statusRead.run(true), [statusRead]);

  useEffect(() => {
    mounted.current = true;
    statusRead.start();
    refresh();
    return () => {
      mounted.current = false;
      applied.current = ++sent.current;
      statusRead.stop();
    };
  }, [statusRead, refresh]);

  const active = anyActive(list);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => statusRead.run(), POLL_MS);
    return () => clearInterval(timer);
  }, [active, statusRead]);

  const download = useCallback(
    (tracks: readonly Track[], undo = false) => {
      if (tracks.length === 0) return;
      applied.current = ++sent.current;
      const sequence = ++sent.current;
      setList((current) => queueLocally(current, tracks, Date.now()));
      if (tracks.length > 1) notify(`Downloading ${quoted(tracks)}`);
      void writes
        .run("downloads", () => ask(() => postDownloads({ tracks: [...tracks], undo }), sequence))
        .then((result) => {
          if (!result.ok && mounted.current) {
            notify("Couldn't download " + quoted(tracks) + ". " + OFFLINE, "error");
            refresh();
          }
        });
    },
    [ask, refresh, notify, writes],
  );

  const remove = useCallback(
    (tracks: readonly Track[]) => {
      if (tracks.length === 0) return;
      const ids = new Set<TrackId>(tracks.map((t) => t.id));
      applied.current = ++sent.current;
      setList((current) => current.filter((d) => !ids.has(d.track.id)));
      notify(
        tracks.length === 1
          ? `Removed the download of ${quoted(tracks)}`
          : `Removed ${tracks.length} downloads`,
        "info",
        { label: "Undo", run: () => download(tracks, true) },
      );
      void writes
        .run("downloads", () => removeDownloads([...ids]))
        .then((result) => {
          if (!mounted.current) return;
          if (!result.ok)
            notify("Couldn't remove some or all of " + quoted(tracks) + ". " + OFFLINE, "error");
          refresh();
        });
    },
    [refresh, notify, download, writes],
  );

  const move = useMemo(
    () =>
      createMoves({
        list: "downloaded",
        writes,
        notify,
        show: (id, above) => {
          applied.current = ++sent.current;
          setList((shown) => moveAbove(shown, id, above));
        },
        reload: refresh,
      }),
    [writes, notify, refresh],
  );

  const byId = useMemo(() => new Map(list.map((d) => [d.track.id, d.status])), [list]);
  const value = useMemo(
    () => ({ list, statusOf: (id: TrackId) => byId.get(id) ?? null, download, remove, move }),
    [list, byId, download, remove, move],
  );
  return <DownloadsContext.Provider value={value}>{children}</DownloadsContext.Provider>;
}
