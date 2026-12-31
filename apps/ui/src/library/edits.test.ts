// The screen shows an edit before the server has it, so both must make the same one. edits.txt
// holds random edits and the list each one leaves. This holds the screen to it, and a test in
// apps/native/server/src/library.rs holds the server to it. After changing what an edit does, make
// the file again and run both: MAKE_EDITS=1 pnpm test apps/ui/src/library/edits.test.ts

import { readFileSync, writeFileSync } from "node:fs";
import type { PlaylistId, SavedTrack, TrackId } from "@melodelli/core";
import { expect, test } from "vitest";
import { initialLibrary, type LibraryState, libraryReducer, type PlaylistEdit } from "./state";

const FILE = new URL("edits.txt", import.meta.url);
const LIST = "mock-list" as PlaylistId;

const idOf = (n: number) => `video_${String(n).padStart(5, "0")}` as TrackId;
const numberOf = (id: TrackId) => Number(id.slice(6));
const saved = (n: number, addedAt: number): SavedTrack => ({
  track: {
    id: idOf(n),
    title: `Mock Song ${n}`,
    artists: [],
    durationMs: 1000,
    artworkUrl: "",
    kind: "official-audio",
  },
  addedAt,
});

/** The screen with these songs, top to bottom, in a playlist or in Liked songs. */
function open(where: string, songs: readonly number[]): LibraryState {
  const tracks = songs.map((n, i) => saved(n, songs.length - i));
  if (where === "liked") return libraryReducer(initialLibrary, { type: "likes", likes: tracks });
  const playlist = {
    id: LIST,
    name: "Mock List",
    trackIds: songs.map(idOf),
    durationMs: 0,
    covers: [],
    createdAt: 0,
    updatedAt: 0,
    tracks,
  };
  return libraryReducer(initialLibrary, { type: "playlist", playlist });
}

/** The songs on screen, top to bottom. */
function shown(s: LibraryState): number[] {
  const list = s.playlists[0];
  if (!list) return s.likes.map((l) => numberOf(l.track.id));
  // The library's list and the playlist's own screen show the same songs.
  expect(s.details.get(LIST)?.tracks.map((t) => t.track.id)).toEqual([...list.trackIds]);
  return list.trackIds.map(numberOf);
}

/** Make one edit, written as in edits.txt. `now` is later than every edit before it. */
function make(s: LibraryState, line: string, now: number): LibraryState {
  const [verb, ...words] = line.split(" ");
  const song = Number(words[0]);
  const trackId = idOf(song);
  const after = (word: string) => Number(words[words.indexOf(word) + 1]);
  const edit = (change: PlaylistEdit) =>
    libraryReducer(s, { type: "edit", id: LIST, edit: change });
  switch (verb) {
    case "like":
    case "undo": {
      // The server's answer: a song that is liked already keeps its date, and an undo restores it.
      const old = s.likePlaces.find((l) => l.track.id === trackId);
      const at = old && (verb === "undo" || !old.removed) ? old.addedAt : now;
      return libraryReducer(s, { type: "like", saved: saved(song, at) });
    }
    case "unlike":
      return libraryReducer(s, { type: "unlike", trackId });
    case "add": {
      const at = words.indexOf("at");
      const songs = (at < 0 ? words : words.slice(0, at)).map((n) => saved(Number(n), now));
      return edit({ kind: "add", tracks: songs, ...(at < 0 ? {} : { position: after("at") }) });
    }
    case "remove":
      return edit({ kind: "remove", position: after("at"), trackId });
    case "move":
      if (words.includes("from"))
        return edit({ kind: "move", from: after("from"), to: after("to"), trackId });
      return libraryReducer(s, {
        type: "moveLike",
        trackId,
        above: words.includes("above") ? idOf(after("above")) : null,
      });
    default:
      throw new Error(`Unknown edit: ${line}`);
  }
}

/** Random edits, each with the list the screen shows after it. */
function randomEdits(): string {
  let seed = 1;
  const roll = (sides: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % sides;
  };
  const lines = ["# Made by edits.test.ts, which says how."];
  for (let round = 0; round < 40; round++) {
    const where = round % 2 ? "liked" : "playlist";
    let s = open(where, [...Array(roll(8)).keys()].reverse());
    const write = (what: string) => lines.push([`${what}:`, ...shown(s)].join(" "));
    write(where);
    /** Liked songs that a move has given a place. */
    const placed = new Set<number>();
    for (let now = 100; now < 120; now++) {
      const songs = shown(s);
      let line: string;
      if (where === "playlist") {
        const at = roll(10);
        // Past the end it is a song that isn't there: both must leave the list as it is.
        const song = songs[at] ?? 99;
        const added = Array.from({ length: 1 + roll(3) }, () => roll(12)).join(" ");
        line = [
          `add ${added} at ${at}`,
          `add ${added}`,
          `remove ${song} at ${at}`,
          `move ${song} from ${at} to ${roll(10)}`,
        ][roll(4)] as string;
      } else {
        let song = roll(8);
        const verb = ["like", "unlike", "undo", "move"][roll(4)];
        if (verb === "undo") {
          // A song that was out of the list during its first move got no place from it, so an undo
          // puts it with the new songs, on top.
          const removed = s.likePlaces.filter((l) => l.removed).map((l) => numberOf(l.track.id));
          const back = removed.filter((n) => placed.size === 0 || placed.has(n));
          if (back.length === 0) continue;
          song = back[roll(back.length)] as number;
        }
        line = `${verb} ${song}`;
        if (verb === "move") {
          if (!songs.includes(song)) continue;
          const above = songs.filter((n) => n !== song)[roll(songs.length)];
          line += above === undefined ? " last" : ` above ${above}`;
          for (const n of songs) placed.add(n);
        }
      }
      s = make(s, line, now);
      write(line);
    }
  }
  return `${lines.join("\n")}\n`;
}

test("the edit on screen is the edit the server stores", () => {
  if (process.env.MAKE_EDITS) writeFileSync(FILE, randomEdits());
  let s = initialLibrary;
  const lines = readFileSync(FILE, "utf8").split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    if (line === "" || line.startsWith("#")) continue;
    const [what = "", list = ""] = line.split(":");
    const wanted = list.split(" ").filter(Boolean).map(Number);
    const opens = what === "liked" || what === "playlist";
    s = opens ? open(what, wanted) : make(s, what, 100 + i);
    expect(shown(s), `line ${i + 1}: ${line}`).toEqual(wanted);
  }
});
