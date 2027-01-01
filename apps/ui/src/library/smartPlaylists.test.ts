import { afterEach, expect, test, vi } from "vitest";
import {
  deleteSmartPlaylist,
  getSmartPlaylistPage,
  listSmartPlaylists,
  normalizedDraft,
  type SmartDraft,
  SmartPlaylistError,
  saveSmartPlaylist,
} from "./smartPlaylists";

const draft: SmartDraft = {
  name: "  Evening mix  ",
  rule: { kind: "mostPlayed", days: 30, limit: 100 },
};
afterEach(() => vi.unstubAllGlobals());

test("normalizes name and enforces server rule limits", () => {
  expect(normalizedDraft(draft)).toEqual({ name: "Evening mix", rule: draft.rule });
  expect(() => normalizedDraft({ ...draft, name: "  " })).toThrow();
  expect(() => normalizedDraft({ ...draft, name: "x".repeat(201) })).toThrow();
  for (const limit of [24, 201, 30.5, NaN])
    expect(() => normalizedDraft({ ...draft, rule: { ...draft.rule, limit } })).toThrow();
});

test("definitions and pages use bounded paths and consume abort signals", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ tracks: [], nextOffset: null }));
  vi.stubGlobal("fetch", fetch);
  const controller = new AbortController();
  expect(await listSmartPlaylists(controller.signal)).toEqual([]);
  expect(await getSmartPlaylistPage("id/a", 50, controller.signal)).toEqual({
    tracks: [],
    nextOffset: null,
  });
  expect(fetch.mock.calls.map((c) => c[0])).toEqual([
    "/api/smart-playlists",
    "/api/smart-playlists/id%2Fa/tracks?offset=50&limit=50",
  ]);
  expect(fetch.mock.calls.every((c) => c[1].signal === controller.signal)).toBe(true);
  await expect(getSmartPlaylistPage("a", 201, controller.signal)).rejects.toThrow(
    "Invalid page offset",
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("invalid backwards pagination is rejected", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ tracks: [], nextOffset: 50 }));
  vi.stubGlobal("fetch", fetch);
  await expect(getSmartPlaylistPage("x", 50, new AbortController().signal)).rejects.toThrow(
    "Invalid smart playlist page",
  );
});

test("explicit create/edit/delete use only the intended definition endpoints", async () => {
  const saved = { ...normalizedDraft(draft), id: "a/b", createdAt: 1, updatedAt: 2 };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(saved))
    .mockResolvedValueOnce(Response.json(saved))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  await saveSmartPlaylist(draft);
  await saveSmartPlaylist(draft, "a/b");
  await deleteSmartPlaylist("a/b");
  expect(fetch.mock.calls.map((c) => [c[0], c[1].method])).toEqual([
    ["/api/smart-playlists", "POST"],
    ["/api/smart-playlists/a%2Fb", "PATCH"],
    ["/api/smart-playlists/a%2Fb", "DELETE"],
  ]);
  expect(JSON.parse(fetch.mock.calls[0]?.[1].body)).toEqual(normalizedDraft(draft));
});

test("server failure stays a typed error", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
  await expect(listSmartPlaylists(new AbortController().signal)).rejects.toBeInstanceOf(
    SmartPlaylistError,
  );
});
