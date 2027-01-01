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
let pollTimer: number | null = null;

function emit(next: CastStatus) {
  currentStatus = next;
  for (const fn of listeners) fn();
  syncPolling();
}

function syncPolling() {
  if (currentStatus.connected && pollTimer === null) {
    pollTimer = window.setInterval(() => {
      fetch("/api/cast/status")
        .then((r) => (r.ok ? (r.json() as Promise<CastStatus>) : null))
        .then((st) => {
          if (st) emit(st);
        })
        .catch(() => {});
    }, 1200);
  } else if (!currentStatus.connected && pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

export const getCast = (): CastStatus => currentStatus;

export function subscribeCast(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const useCast = (): CastStatus => useSyncExternalStore(subscribeCast, getCast);

export async function castConnect(device: CastDevice): Promise<CastStatus> {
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
  emit(st);
  return st;
}

export async function castLoad(track: Track, positionMs = 0): Promise<CastStatus> {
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
  emit(st);
  return st;
}

export async function castControl(
  action: "play" | "pause" | "seek" | "volume" | "stop",
  opts?: { positionMs?: number; volume?: number },
): Promise<void> {
  // Optimistically update local status so UI buttons respond immediately.
  if (currentStatus.connected) {
    const next = { ...currentStatus };
    if (action === "play") next.state = "playing";
    else if (action === "pause") next.state = "paused";
    else if (action === "seek" && opts?.positionMs !== undefined) next.positionMs = opts.positionMs;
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
    emit(st);
  }
}

export async function castDisconnect(): Promise<void> {
  emit(IDLE);
  await fetch("/api/cast/disconnect", { method: "POST" }).catch(() => {});
}
