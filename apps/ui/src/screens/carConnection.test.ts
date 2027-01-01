import { describe, expect, it } from "vitest";
import { parseCarConnection } from "./carConnection";

describe("Android car capability status", () => {
  it("does not claim unavailable bridges or malformed responses", () => {
    for (const raw of [
      undefined,
      null,
      {},
      "",
      "not JSON",
      "null",
      "[]",
      '{"available":false,"connected":true}',
    ]) {
      expect(parseCarConnection(raw)).toEqual({ state: "unavailable" });
    }
  });

  it("reports native connection and eligible local track count", () => {
    expect(parseCarConnection('{"available":true,"connected":true,"localTracks":4}')).toEqual({
      state: "available",
      ready: null,
      connected: true,
      localTracks: 4,
    });
    expect(parseCarConnection('{"available":true,"connected":false,"localTracks":0}')).toEqual({
      state: "available",
      ready: null,
      connected: false,
      localTracks: 0,
    });
  });

  it("reads player readiness independently from connection status", () => {
    expect(
      parseCarConnection('{"available":true,"connected":null,"ready":true,"localTracks":4}'),
    ).toEqual({
      state: "available",
      connected: null,
      ready: true,
      localTracks: 4,
    });
    expect(
      parseCarConnection('{"available":true,"connected":null,"ready":false,"localTracks":0}'),
    ).toEqual({
      state: "available",
      connected: null,
      ready: false,
      localTracks: 0,
    });
  });

  it("does not infer an unknown connection or invalid native track count", () => {
    expect(parseCarConnection('{"available":true,"connected":"true","localTracks":-1}')).toEqual({
      state: "available",
      ready: null,
      connected: null,
      localTracks: null,
    });
    expect(parseCarConnection('{"available":true}')).toEqual({
      state: "available",
      ready: null,
      connected: null,
      localTracks: null,
    });
  });
});
