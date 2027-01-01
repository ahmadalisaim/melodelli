import { emptyQueue, playNow, type Track } from "@melodelli/core";
import { describe, expect, it } from "vitest";
import { carCatalog, carLocal, carQueue } from "./carMedia";

const local = {
  id: "local:0123456789abcdef",
  kind: "local-file",
  title: "Test audio",
  artists: [],
  durationMs: 1000,
  artworkUrl: "",
} as unknown as Track;
const second = { ...local, id: "local:1234567890abcdef" } as unknown as Track;
const provider = { ...local, id: "abcdefghijk", kind: "official-audio" } as unknown as Track;
const spoof = { ...provider, kind: "local-file" } as unknown as Track;
const malformed = { ...local, id: "local:nonhex" } as unknown as Track;
const radio = { ...local, id: "radio:test", kind: "radio" } as unknown as Track;

describe("Android Auto local-only bridge", () => {
  it("admits only strict local file ids and matching kind", () => {
    expect(carLocal(local)).toBe(true);
    for (const track of [
      provider,
      spoof,
      malformed,
      radio,
      { ...local, kind: "server" } as unknown as Track,
    ])
      expect(carLocal(track)).toBe(false);
  });

  it("filters and deduplicates indexed metadata in its own order", () => {
    expect(carCatalog([provider, local, spoof, second, local, radio, malformed])).toEqual([
      local,
      second,
    ]);
  });

  it("blocks mixed queues even if the current item is local", () => {
    expect(carQueue(emptyQueue)).toBe(false);
    expect(carQueue(playNow(emptyQueue, [local, second]))).toBe(true);
    expect(carQueue(playNow(emptyQueue, [local, provider]))).toBe(false);
    expect(carQueue(playNow(emptyQueue, [provider, local], 1))).toBe(false);
    expect(carQueue(playNow(emptyQueue, [local, spoof]))).toBe(false);
  });
});
