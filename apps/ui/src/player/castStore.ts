import type { Track } from "@melodelli/core";
import { useSyncExternalStore } from "react";

export type CastDevice = {
  id: string;
  name: string;
  model: string;
  address: string;
  port: number;
  screen?: boolean;
};

export type CastStatus = {
  connected: boolean;
  device: CastDevice | null;
  state: string;
  positionMs: number;
  durationMs: number;
  volume: number;
};

const IDLE: CastStatus = {
  connected: false,
  device: null,
  state: "idle",
  positionMs: 0,
  durationMs: 0,
  volume: 1,
};

let currentStatus: CastStatus = IDLE;
const listeners = new Set<() => void>();
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let polling: AbortController | null = null;
let failures = 0;
let epoch = 0;
let commands = 0;
const POLL_MS = 1200;
const POLL_TIMEOUT_MS = 10000;
const MAX_BACKOFF_MS = 15000;

function emit(next: CastStatus) {
  currentStatus = next;
  for (const fn of listeners) fn();
  syncPolling();
}

function cancelPolling() {
  if (pollTimer !== null) clearTimeout(pollTimer);
  pollTimer = null;
  polling?.abort();
  polling = null;
}

function invalidateStatus() {
  epoch++;
  commands = 0;
  cancelPolling();
  failures = 0;
}

/** A status answer from before a command must not overwrite its optimistic result. */
function beginStatusCommand() {
  const started = epoch;
  commands++;
  cancelPolling();
  return () => {
    if (started === epoch) {
      commands--;
      syncPolling();
    }
  };
}

function syncPolling() {
  if (!currentStatus.connected || listeners.size === 0) {
    cancelPolling();
    return;
  }
  if (commands > 0 || pollTimer !== null || polling) return;
  const delay = Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** failures);
  pollTimer = setTimeout(() => {
    pollTimer = null;
    const controller = new AbortController();
    const issued = epoch;
    polling = controller;
    const timeout = setTimeout(() => controller.abort(), POLL_TIMEOUT_MS);
    const valid = () => polling === controller && issued === epoch;
    void (async () => {
      try {
        const response = await fetch("/api/cast/status", { signal: controller.signal });
        if (!response.ok) throw new Error("Status unavailable");
        const status = (await response.json()) as CastStatus;
        if (valid() && !controller.signal.aborted) {
          failures = 0;
          emit(status);
        } else if (valid()) failures = Math.min(4, failures + 1);
      } catch {
        if (valid()) failures = Math.min(4, failures + 1);
      } finally {
        clearTimeout(timeout);
        if (valid()) {
          polling = null;
          syncPolling();
        }
      }
    })();
  }, delay);
}

export const getCast = (): CastStatus => currentStatus;

export function subscribeCast(fn: () => void): () => void {
  listeners.add(fn);
  syncPolling();
  return () => {
    listeners.delete(fn);
    syncPolling();
  };
}

export const useCast = (): CastStatus => useSyncExternalStore(subscribeCast, getCast);

export async function castConnect(device: CastDevice): Promise<CastStatus> {
  invalidateStatus();
  const issued = epoch;
  const finish = beginStatusCommand();
  try {
    const res = await fetch("/api/cast/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(device),
    });
    if (!res.ok) {
      const msg = await res.text();
      throw new Error(msg || `HTTP ${res.status}`);
    }
    const st = (await res.json()) as CastStatus;
    if (issued === epoch) emit(st);
    return st;
  } finally {
    finish();
  }
}

export async function castLoad(track: Track, positionMs = 0): Promise<CastStatus> {
  const issued = epoch;
  const finish = beginStatusCommand();
  try {
    const res = await fetch("/api/cast/load", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trackId: track.id,
        title: track.title,
        artist: track.artists.map((a) => a.name).join(", "),
        album: track.album?.name ?? "",
        artworkUrl: track.artworkUrl,
        positionMs: Math.round(positionMs),
      }),
    });
    if (!res.ok) {
      const msg = await res.text();
      throw new Error(msg || `HTTP ${res.status}`);
    }
    const st = (await res.json()) as CastStatus;
    if (issued === epoch) emit(st);
    return st;
  } finally {
    finish();
  }
}

export async function castControl(
  action: "play" | "pause" | "seek" | "volume" | "stop",
  opts?: { positionMs?: number; volume?: number },
): Promise<void> {
  const issued = epoch;
  const finish = beginStatusCommand();
  try {
    // Optimistically update local status so UI buttons respond immediately.
    if (currentStatus.connected) {
      const next = { ...currentStatus };
      if (action === "play") next.state = "playing";
      else if (action === "pause") next.state = "paused";
      else if (action === "seek" && opts?.positionMs !== undefined)
        next.positionMs = opts.positionMs;
      else if (action === "volume" && opts?.volume !== undefined) next.volume = opts.volume;
      emit(next);
    }
    const res = await fetch("/api/cast/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...opts }),
    });
    if (res.ok) {
      const st = (await res.json()) as CastStatus;
      if (issued === epoch) emit(st);
    }
  } finally {
    finish();
  }
}

export async function castDisconnect(): Promise<void> {
  invalidateStatus();
  emit(IDLE);
  await fetch("/api/cast/disconnect", { method: "POST" }).catch(() => {});
}
