import type { AlbumSummary, FeedCard, FeedShelf } from "@melodelli/core";
import { expect, test } from "vitest";
import { exploreReleaseSections } from "./exploreReleaseSections";

const album = (id: string, title = "Same title"): AlbumSummary => ({
  id,
  title,
  subtitle: "Synthetic",
  artworkUrl: "",
});
const card = (id: string, kind: FeedCard["kind"] = "album", title = "Same title"): FeedCard => ({
  ...album(id, title),
  kind,
});
const shelf = (title: string, items: FeedCard[]): FeedShelf => ({ title, items });

test("merges only equivalent release headings, deduplicates kind/id and keeps different ids and kinds", () => {
  const result = exploreReleaseSections({
    newReleases: [album("a"), album("b")],
    shelves: [
      shelf(" NEW   ALBUMS and SINGLES ", [card("a"), card("c"), card("a", "video")]),
      shelf("New albums&singles", [card("d"), card("c")]),
      shelf("New albums for you", [card("a")]),
      shelf("Moods", [card("b")]),
    ],
  });
  expect(result.featured.map((c) => [c.kind, c.id])).toEqual([
    ["album", "a"],
    ["album", "b"],
    ["album", "c"],
    ["video", "a"],
    ["album", "d"],
  ]);
  expect(result.shelves.map((s) => s.title)).toEqual(["New albums for you", "Moods"]);
});

test("previously visible unique cards from both 12-card sources remain visible", () => {
  const list = Array.from({ length: 15 }, (_, i) => album("a" + i));
  const next = Array.from({ length: 15 }, (_, i) => card("b" + i));
  const result = exploreReleaseSections({
    newReleases: list,
    shelves: [shelf("New albums & singles", next), shelf("Distinct", next)],
  });
  expect(result.featured).toHaveLength(24);
  expect(result.shelves[0]?.items).toHaveLength(12);
});

test("no explicit release list: equivalent shelves coalesce where the first appeared", () => {
  const result = exploreReleaseSections({
    newReleases: [],
    shelves: [
      shelf("Before", [card("x")]),
      shelf("new albums and singles", [card("a")]),
      shelf("Between", [card("x")]),
      shelf("New albums & singles", [card("a"), card("b")]),
    ],
  });
  expect(result.featured).toEqual([]);
  expect(result.shelves.map((s) => s.title)).toEqual(["Before", "New albums & singles", "Between"]);
  expect(result.shelves[1]?.items.map((c) => c.id)).toEqual(["a", "b"]);
});
