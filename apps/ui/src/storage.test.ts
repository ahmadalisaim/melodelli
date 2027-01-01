import { emptyQueue, playNow, setShuffle, type Track, type TrackId } from "@melodelli/core";
import { beforeEach, expect, test, vi } from "vitest";
import {
  loadAccent,
  loadBackgroundTint,
  loadBackgroundTintStyle,
  loadQueue,
  loadTheme,
  saveAccent,
  saveBackgroundTint,
  saveBackgroundTintStyle,
  saveQueue,
  saveTheme,
} from "./storage";

/** What Chromium lets one site keep, in characters. */
const ROOM = 5 * 1024 * 1024;

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > ROOM) throw new Error("QuotaExceededError");
      kept.set(key, value);
    },
  });
});

const songs = (count: number) =>
  Array.from(
    { length: count },
    (_, i): Track => ({
      id: String(i).padStart(11, "0") as TrackId,
      title: `Mock Song ${i}`,
      artists: [{ id: "UCmockmockmockmockmockmo", name: "Mock Artist" }],
      album: { id: "MPREmockmockmock", name: "Mock Album" },
      durationMs: 200_000,
      artworkUrl: `https://example.com/${"mock".repeat(20)}`,
      kind: "official-audio",
    }),
  );
const shuffled = setShuffle(emptyQueue, true);

test("a queue of thousands of songs comes back whole", () => {
  const saved = {
    queue: playNow(shuffled, songs(5000), 7),
    suggested: [[3, "Mock reason"]] as const,
  };
  saveQueue(saved);
  expect(loadQueue()).toEqual(saved);
});

test("a queue too big to store keeps its settings, and never brings back an older one", () => {
  saveQueue({ queue: playNow(emptyQueue, songs(3)), suggested: [] });
  saveQueue({ queue: playNow(shuffled, songs(50_000)), suggested: [] });
  expect(loadQueue()).toEqual({ queue: shuffled, suggested: [] });
});

test("background tint is off for old profiles without changing theme or accent", () => {
  saveTheme("light");
  saveAccent("teal");
  expect(loadBackgroundTint()).toBe(false);
  expect(loadTheme()).toBe("light");
  expect(loadAccent()).toBe("teal");
});

test("background tint round-trips and does not change other preferences", () => {
  saveTheme("black");
  saveAccent("amber");
  saveBackgroundTint(true);
  expect(loadBackgroundTint()).toBe(true);
  expect(loadTheme()).toBe("black");
  expect(loadAccent()).toBe("amber");
  saveBackgroundTint(false);
  expect(loadBackgroundTint()).toBe(false);
});

test("malformed tint and accent values fail safely", () => {
  localStorage.setItem("melodelli.backgroundTint", JSON.stringify("true"));
  localStorage.setItem("looptone.accent", JSON.stringify("unrecognized"));
  expect(loadBackgroundTint()).toBe(false);
  expect(loadAccent()).toBe("mono");
  localStorage.setItem("melodelli.backgroundTint", "{");
  expect(loadBackgroundTint()).toBe(false);
});

test("classic warm is an opt-in tint style, independently persisted", () => {
  saveAccent("teal");
  saveBackgroundTint(true);
  expect(loadBackgroundTintStyle()).toBe("accent");
  saveBackgroundTintStyle("classic");
  expect(loadBackgroundTintStyle()).toBe("classic");
  expect(loadAccent()).toBe("teal");
  expect(loadBackgroundTint()).toBe(true);
  saveBackgroundTint(false);
  expect(loadBackgroundTintStyle()).toBe("classic");
  localStorage.setItem("melodelli.backgroundTintStyle", JSON.stringify("invalid"));
  expect(loadBackgroundTintStyle()).toBe("accent");
});
