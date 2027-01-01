import type { Track, TrackId } from "@melodelli/core";
import { QueriesObserver, QueryClient } from "@tanstack/react-query";
import { expect, test, vi } from "vitest";
import { madeForYouQueries, mixNotice, mixTracks } from "./madeForYou";

const t = (id: number) => ({ id: String(id) as TrackId }) as Track;
const ids = (lists: readonly (readonly Track[])[]) => mixTracks(lists).map((track) => track.id);

test("returns completed artist lists immediately and restores order when slow artists settle", () => {
  expect(ids([[t(1), t(3)], [], [t(2), t(4)]])).toEqual(["1", "2", "3", "4"]);
  expect(
    ids([
      [t(1), t(3)],
      [t(7), t(8)],
      [t(2), t(4)],
    ]),
  ).toEqual(["1", "7", "2", "3", "8", "4"]);
});

test("caps tracks and deduplicates in the original round-robin order", () => {
  expect(
    ids([
      [t(1), t(4), t(8), t(9)],
      [t(1), t(5), t(8)],
      [t(2), t(4)],
    ]),
  ).toEqual(["1", "2", "4", "5", "8"]);
  expect(mixTracks(Array.from({ length: 10 }, (_, i) => [t(i)])).length).toBe(8);
});

test("distinguishes partial loading, partial/all failure, recovery and fallback", () => {
  const base = { pending: false, failed: 0, total: 8, personal: true, fallback: false };
  expect(mixNotice({ ...base, pending: true })).toBe("More recommendations are loading.");
  expect(mixNotice({ ...base, failed: 1 })).toBe("Some recommendations couldn't load.");
  expect(mixNotice({ ...base, failed: 8, personal: false, fallback: true })).toBe(
    "Couldn't load your mix. Showing popular tracks instead.",
  );
  expect(mixNotice(base)).toBeUndefined();
});

test("eight parallel requests expose fast artists before the slow one, same final order (three paired trials)", async () => {
  vi.useFakeTimers();
  try {
    for (let trial = 0; trial < 3; trial++) {
      const artists = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
      const load = vi.fn(
        (id: string) =>
          new Promise<Track[]>((resolve) => {
            setTimeout(() => resolve([t(Number(id)), t(Number(id) + 10)]), id === "0" ? 1200 : 80);
          }),
      );
      let baseline: Track[] | undefined;
      const before = Promise.all(artists.slice(0, 8).map((a) => load(a.id))).then((lists) => {
        baseline = mixTracks(lists);
      });
      const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
      const observer = new QueriesObserver(client, madeForYouQueries(artists, load));
      const stop = observer.subscribe(() => {});
      const current = () =>
        mixTracks(observer.getCurrentResult().map((r) => (r.data as Track[] | undefined) ?? []));
      await vi.advanceTimersByTimeAsync(80);
      expect(baseline).toBeUndefined();
      expect(current()).toHaveLength(14);
      expect(load).toHaveBeenCalledTimes(16);
      await vi.advanceTimersByTimeAsync(1120);
      await before;
      expect(current()).toEqual(baseline);
      stop();
      client.clear();
    }
  } finally {
    vi.useRealTimers();
  }
});

test("partial and all failures remain errors, explicit retry only calls failed artists, old scope cannot appear", async () => {
  vi.useFakeTimers();
  try {
    const artists = [{ id: "1" }, { id: "2" }];
    let recovery = false;
    const load = vi.fn(
      (id: string) =>
        new Promise<Track[]>((resolve, reject) => {
          setTimeout(
            () => {
              if (id === "2" && !recovery) reject(Error("synthetic failure"));
              else resolve([t(Number(id))]);
            },
            id === "3" ? 1000 : 50,
          );
        }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
    const observer = new QueriesObserver(client, madeForYouQueries(artists, load));
    const stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(50);
    const results = observer.getCurrentResult();
    expect(results.map((r) => r.status)).toEqual(["success", "error"]);
    expect(load).toHaveBeenCalledTimes(2);
    recovery = true;
    const retry = results.filter((r) => r.isError).map((r) => r.refetch());
    await vi.advanceTimersByTimeAsync(50);
    await Promise.all(retry);
    expect(load.mock.calls.map((c) => c[0])).toEqual(["1", "2", "2"]);
    expect(observer.getCurrentResult().every((r) => r.isSuccess)).toBe(true);
    // Scope changes while artist 3 is still in flight.
    // QueriesObserver exposes an erased generic array for setQueries, unlike useQueries.
    const changeScope = (id: string) =>
      observer.setQueries(
        madeForYouQueries([{ id }], load) as unknown as Parameters<typeof observer.setQueries>[0],
      );
    changeScope("3");
    changeScope("4");
    await vi.advanceTimersByTimeAsync(1050);
    expect(observer.getCurrentResult().map((r) => r.data)).toEqual([[t(4)]]);
    recovery = false;
    changeScope("2");
    await vi.advanceTimersByTimeAsync(50);
    expect(observer.getCurrentResult().map((r) => r.status)).toEqual(["error"]);
    expect(observer.getCurrentResult().map((r) => r.data)).toEqual([undefined]);
    stop();
    client.clear();
  } finally {
    vi.useRealTimers();
  }
});

test("eight failed requests remain individual errors and are only retried explicitly after remount", async () => {
  vi.useFakeTimers();
  try {
    const artists = Array.from({ length: 8 }, (_, i) => ({ id: String(i) }));
    let recovery = false;
    const load = vi.fn(async (id: string) => {
      if (!recovery) throw Error("synthetic offline");
      return [t(Number(id))];
    });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
    const options = madeForYouQueries(artists, load);
    let observer = new QueriesObserver(client, options);
    let stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(observer.getCurrentResult().every((r) => r.isError && r.data === undefined)).toBe(true);
    expect(load).toHaveBeenCalledTimes(8);
    stop();
    observer = new QueriesObserver(client, options);
    stop = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(8);
    recovery = true;
    const retry = observer
      .getCurrentResult()
      .filter((r) => r.isError)
      .map((r) => r.refetch());
    await vi.advanceTimersByTimeAsync(0);
    await Promise.all(retry);
    expect(load).toHaveBeenCalledTimes(16);
    expect(observer.getCurrentResult().every((r) => r.isSuccess)).toBe(true);
    stop();
    client.clear();
  } finally {
    vi.useRealTimers();
  }
});
