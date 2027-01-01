import type { Track } from "@melodelli/core";
import { queryOptions } from "@tanstack/react-query";

/** Preserve round-robin artist rank and de-duplicate even while some lists are still pending. */
export function mixTracks(lists: readonly (readonly Track[])[]): Track[] {
  const seen = new Set<string>();
  const mixed: Track[] = [];
  for (let rank = 0; rank < 3; rank++) {
    for (const list of lists.slice(0, 8)) {
      const track = list[rank];
      if (track && !seen.has(track.id)) {
        seen.add(track.id);
        mixed.push(track);
      }
    }
  }
  return mixed;
}

export function mixNotice({
  pending,
  failed,
  total,
  personal,
  fallback,
}: {
  pending: boolean;
  failed: number;
  total: number;
  personal: boolean;
  fallback: boolean;
}): string | undefined {
  const suffix = fallback ? " Showing popular tracks instead." : "";
  if (pending) return personal ? "More recommendations are loading." : "Loading your mix…" + suffix;
  if (failed === 0) return undefined;
  if (failed === total) return "Couldn't load your mix." + suffix;
  return personal
    ? "Some recommendations couldn't load."
    : "Couldn't load some recommendations." + suffix;
}

/** Full ordered artist ids define scope, so a late answer from another mix never leaks into this one. */
export function madeForYouQueries(
  artists: readonly { id: string }[],
  load: (id: string) => Promise<readonly Track[]>,
) {
  const scope = artists.map((a) => a.id);
  return artists.slice(0, 8).map((a, index) =>
    queryOptions({
      queryKey: ["made-for-you", scope, index, a.id],
      queryFn: async () => (await load(a.id)).slice(0, 3),
      // One attempt per artist, as before; errors stay errors until explicitly retried.
      retry: false,
      retryOnMount: false,
      refetchOnReconnect: false,
    }),
  );
}
