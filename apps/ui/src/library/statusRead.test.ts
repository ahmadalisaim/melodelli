import type { TrackId } from "@melodelli/core";
import { afterEach, expect, it, vi } from "vitest";
import {
  castConnect,
  castControl,
  castDisconnect,
  getCast,
  subscribeCast,
} from "../player/castStore";
import { removeDownloads } from "./removeDownloads";
import { createStatusRead } from "./statusRead";

const device = {
  id: "synthetic",
  name: "Synthetic mock",
  model: "test",
  address: "127.0.0.1",
  port: 1,
};
const status = { connected: true, device, state: "idle", positionMs: 0, durationMs: 0, volume: 1 };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("coalesces repeated status reads and only queues one explicit reconciliation", async () => {
  vi.useFakeTimers();
  const finish: (() => void)[] = [];
  const signals: AbortSignal[] = [];
  const read = createStatusRead(
    (signal) =>
      new Promise<void>((resolve) => {
        signals.push(signal);
        finish.push(resolve);
      }),
  );
  read.start();
  read.run();
  for (let second = 0; second < 60; second++) {
    await vi.advanceTimersByTimeAsync(1000);
    read.run();
  }
  expect(signals).toHaveLength(1);
  expect(signals[0]?.aborted).toBe(true);
  for (let i = 0; i < 10; i++) read.run(true);
  finish[0]?.();
  await Promise.resolve();
  expect(signals).toHaveLength(2);
  read.stop();
  expect(signals[1]?.aborted).toBe(true);
  finish[1]?.();
  await Promise.resolve();
  read.run();
  expect(signals).toHaveLength(2);
});

it("backs off failed status reads and resets after recovery", async () => {
  vi.useFakeTimers();
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("synthetic failure"))
    .mockResolvedValue(undefined);
  const read = createStatusRead(fetch);
  read.start();
  read.run();
  await Promise.resolve();
  read.run();
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2000);
  read.run();
  await Promise.resolve();
  read.run();
  expect(fetch).toHaveBeenCalledTimes(3);
  read.stop();
});

it("Cast keeps one status read in flight and ignores a late reply after disconnect", async () => {
  vi.useFakeTimers();
  let complete: ((response: Response) => void) | undefined;
  let signal: AbortSignal | undefined;
  let polls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/cast/connect") return Promise.resolve(Response.json(status));
      if (url === "/api/cast/disconnect")
        return Promise.resolve(new Response(null, { status: 204 }));
      expect(url).toBe("/api/cast/status");
      polls++;
      signal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        complete = resolve;
      });
    }),
  );
  const unsubscribe = subscribeCast(() => {});
  try {
    await castConnect(device);
    await vi.advanceTimersByTimeAsync(60000);
    expect(polls).toBe(1);
    expect(signal?.aborted).toBe(true);
    await castDisconnect();
    complete?.(Response.json(status));
    await vi.advanceTimersByTimeAsync(60000);
    expect(getCast().connected).toBe(false);
    expect(polls).toBe(1);
  } finally {
    unsubscribe();
  }
});

const ids = Array.from(
  { length: 10000 },
  (_, i) => ("mock_" + String(i).padStart(6, "0")) as TrackId,
);

it("removes 10000 exact ids in ten sequential requests, deduplicating repeats", async () => {
  const submitted: TrackId[] = [];
  let active = 0;
  let peak = 0;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe("/api/downloads");
    expect(init?.method).toBe("DELETE");
    const chunk = JSON.parse(String(init?.body)).ids as TrackId[];
    expect(chunk.length).toBeLessThanOrEqual(1000);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    submitted.push(...chunk);
    active--;
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetch);
  for (let round = 0; round < 3; round++) {
    await removeDownloads([...ids, ids[0] as TrackId]);
    expect(submitted.slice(round * ids.length)).toEqual(ids);
  }
  expect(fetch).toHaveBeenCalledTimes(30);
  expect(peak).toBe(1);
});

it("tries later chunks even if one fails and reports partial failure only after all settle", async () => {
  let calls = 0;
  const fetch = vi.fn(async () => new Response(null, { status: ++calls === 2 ? 503 : 204 }));
  vi.stubGlobal("fetch", fetch);
  await expect(removeDownloads(ids)).rejects.toMatchObject({ status: 503 });
  expect(calls).toBe(10);
});

it("backs off Cast failures and stops status polling when its final subscriber leaves", async () => {
  vi.useFakeTimers();
  let calls = 0;
  let lastSignal: AbortSignal | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/cast/connect") return Promise.resolve(Response.json(status));
      if (url === "/api/cast/disconnect")
        return Promise.resolve(new Response(null, { status: 204 }));
      expect(url).toBe("/api/cast/status");
      calls++;
      lastSignal = init?.signal ?? undefined;
      if (calls < 3) return Promise.resolve(new Response(null, { status: 503 }));
      return new Promise<Response>(() => {});
    }),
  );
  const unsubscribe = subscribeCast(() => {});
  try {
    await castConnect(device);
    await vi.advanceTimersByTimeAsync(1200);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(2399);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(4800);
    expect(calls).toBe(3);
    unsubscribe();
    expect(lastSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toBe(3);
  } finally {
    unsubscribe();
    await castDisconnect();
  }
});

it("falls back to at most eight concurrent idempotent deletes on older servers", async () => {
  let batch = 0;
  let active = 0;
  let peak = 0;
  const submitted: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/downloads") {
        batch++;
        return new Response(null, { status: 405 });
      }
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      submitted.push(url.split("/").at(-1) ?? "");
      active--;
      return new Response(null, { status: 204 });
    }),
  );
  const selected = ids.slice(0, 40);
  await removeDownloads(selected);
  expect(batch).toBe(1);
  expect(peak).toBe(8);
  expect(submitted).toEqual(selected);
});

it("ignores pre-command Cast status, preserving optimistic controls and resuming polling", async () => {
  vi.useFakeTimers();
  let endStatus: ((res: Response) => void) | undefined;
  let endCommand: ((res: Response) => void) | undefined;
  let polls = 0;
  let statusSignal: AbortSignal | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/cast/connect") return Promise.resolve(Response.json(status));
      if (url === "/api/cast/disconnect")
        return Promise.resolve(new Response(null, { status: 204 }));
      if (url === "/api/cast/control")
        return new Promise<Response>((resolve) => {
          endCommand = resolve;
        });
      expect(url).toBe("/api/cast/status");
      polls++;
      statusSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        endStatus = resolve;
      });
    }),
  );
  const unsubscribe = subscribeCast(() => {});
  try {
    await castConnect(device);
    await vi.advanceTimersByTimeAsync(1200);
    const command = castControl("play");
    expect(getCast().state).toBe("playing");
    expect(statusSignal?.aborted).toBe(true);
    endStatus?.(Response.json(status));
    await vi.advanceTimersByTimeAsync(60000);
    expect(polls).toBe(1);
    expect(getCast().state).toBe("playing");
    endCommand?.(Response.json({ ...status, state: "playing" }));
    await command;
    await vi.advanceTimersByTimeAsync(1200);
    expect(polls).toBe(2);
  } finally {
    unsubscribe();
    await castDisconnect();
  }
});
