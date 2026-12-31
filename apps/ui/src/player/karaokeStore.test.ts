import type { KaraokeSetup, KaraokeVoices, Track, TrackId } from "@melodelli/core";
import { beforeEach, expect, test, vi } from "vitest";

/** The songs being made, in the order they started: a stand-in for karaoke/live.ts. */
type Made = {
  track: Track;
  heard: boolean;
  closed: boolean;
  listener: { onFile: (file: Blob) => void; onFailed: (reason: string) => void };
};
const lives: Made[] = [];

const part = { model: { state: "ready" as const }, songs: 0, bytes: 0 };
let setup: KaraokeSetup;

vi.mock("../karaoke/live", () => ({
  karaokeEngine: async () => "graphics card",
  karaokeUnsupported: async () => null,
  Live: class {
    heard = false;
    closed = false;
    clearFrom = undefined;
    constructor(
      readonly track: Track,
      readonly voices: KaraokeVoices,
      _engine: unknown,
      _spot: unknown,
      _seconds: number,
      _save: boolean,
      readonly listener: Made["listener"],
    ) {
      lives.push(this);
    }
    covers = () => false;
    make() {}
    close() {
      this.closed = true;
    }
  },
}));
vi.mock("../api", () => ({
  getKaraokeSetup: async () => setup,
  getKaraokeSongs: async (ids: TrackId[]) => Object.fromEntries(ids.map((id) => [id, []])),
}));
// The store asks for its setup in an effect: here that runs at once, with no React around it.
vi.mock("react", () => ({
  useEffect: (run: () => void) => run(),
  useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
}));

const track = (name: string): Track => ({
  id: name.padEnd(11, "_") as TrackId,
  title: name,
  artists: [{ id: "", name: "Mock Artist" }],
  durationMs: 200_000,
  artworkUrl: "",
  kind: "official-audio",
});
const [a, b] = [track("a"), track("b")];
const settle = () => new Promise((done) => setTimeout(done, 5));

let store: typeof import("./karaokeStore");
beforeEach(async () => {
  lives.length = 0;
  setup = { all: part, lead: { ...part, model: { state: "missing" } } };
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.resetModules();
  store = await import("./karaokeStore");
  store.useKaraoke();
  await settle();
});

test("karaoke goes off when another song starts", async () => {
  store.setKaraokeOn(a);
  await settle();
  // Playback of the same song goes on, such as after a pause.
  store.endKaraoke(a.id);
  expect(store.getKaraoke().on).toBe(a.id);

  store.endKaraoke(b.id);
  await settle();
  expect(store.getKaraoke().on).toBeNull();
  expect(lives.map((l) => l.track.title)).toEqual(["a"]);
});
