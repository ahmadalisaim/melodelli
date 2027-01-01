import { current, parseLocalId, type Queue, type Track } from "@melodelli/core";

/** A car can only address files indexed in the user's own library. */
export function carLocal(track: Track): boolean {
  return track.kind === "local-file" && parseLocalId(track.id) !== null;
}

export function carCatalog(tracks: readonly Track[]): Track[] {
  const seen = new Set<string>();
  return tracks.filter((track) => {
    if (!carLocal(track) || seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}

/** Do not resume or advance a mixed/provider queue from the exported car session. */
export function carQueue(q: Queue): boolean {
  return current(q) !== null && q.items.every(carLocal);
}

export type CarTransport = "play" | "pause" | "next" | "previous" | "seek" | "select";

declare global {
  interface Window {
    looptoneCarRefresh?: () => void;
    looptoneCarReport?: () => void;
    looptoneCarCommand?: (action: CarTransport, value: string) => void;
  }
}
