// List virtualization: a long list draws only the rows near the screen, with gaps as tall as the
// rows left out, so the scroll bar and every position stay as if all were there.
import { type RefObject, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";

/** Lists up to this long draw every row. */
export const DRAW_ALL = 100;
/** Rows drawn past each edge of the screen, so a quick scroll meets no gap. */
const SPARE = 20;
/** The drawn rows change once per this many rows scrolled. */
const STEP = 10;

/** Drawn: the rows from `from` up to but not including `to`, and the row that has focus. */
type Near = { from: number; to: number; focused: number };

/** The rows to draw when the screen shows the list from `top` to `bottom`, in px from its start. */
export function rowsNear(top: number, bottom: number, pitch: number): { from: number; to: number } {
  const from = Math.floor((top / pitch - SPARE) / STEP) * STEP;
  const to = Math.ceil((bottom / pitch + SPARE) / STEP) * STEP;
  return { from: Math.max(0, from), to: Math.max(0, to) };
}

/** What a list of `count` rows draws, top to bottom: a row's index, or a gap of so many rows. */
export type Piece = { row: number } | { gap: number; before: number };

export function piecesOf(
  count: number,
  near: { from: number; to: number },
  keep: readonly number[],
): Piece[] {
  const rows = new Set<number>();
  for (let row = near.from; row < Math.min(near.to, count); row++) rows.add(row);
  for (const row of keep) if (row >= 0 && row < count) rows.add(row);
  const pieces: Piece[] = [];
  let next = 0;
  const gapUpTo = (row: number) => {
    if (row > next) pieces.push({ gap: row - next, before: row });
  };
  for (const row of [...rows].sort((a, b) => a - b)) {
    gapUpTo(row);
    pieces.push({ row });
    next = row + 1;
  }
  gapUpTo(count);
  return pieces;
}

/** The visible portion of a list is the intersection of all clipping ancestors and the viewport.
 * A natural-height nested scroll box can be millions of pixels tall: it is not the viewport.
 */
export function visibleRange(
  listTop: number,
  viewport: { top: number; bottom: number },
  clips: readonly { top: number; bottom: number }[],
): { top: number; bottom: number } {
  let { top, bottom } = viewport;
  for (const clip of clips) {
    top = Math.max(top, clip.top);
    bottom = Math.min(bottom, clip.bottom);
  }
  if (bottom <= top) return { top: 0, bottom: 0 };
  return { top: top - listTop, bottom: bottom - listTop };
}

function clippingAncestors(list: HTMLElement): HTMLElement[] {
  const ancestors: HTMLElement[] = [];
  for (
    let parent = list.parentElement;
    parent && parent !== document.body;
    parent = parent.parentElement
  ) {
    if (getComputedStyle(parent).overflowY !== "visible") ancestors.push(parent);
  }
  return ancestors;
}

/**
 * The pieces of a list to draw now. Each row is `pitch` px from the next, and carries its index in
 * `data-row`. The row with focus stays drawn wherever the list scrolls to, as do those in `keep`.
 */
export function useDrawnRows(
  list: RefObject<HTMLElement | null>,
  count: number,
  pitch: number,
  keep: readonly number[] = [],
): Piece[] {
  const [near, setNear] = useState<Near>({ from: 0, to: 2 * SPARE, focused: -1 });
  const long = count > DRAW_ALL;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new count may mean a new place
  useLayoutEffect(() => {
    if (!long || !list.current) return;
    const ancestors = clippingAncestors(list.current);
    const look = () => {
      if (!list.current) return;
      const clips = ancestors.map((parent) => {
        const top = parent.getBoundingClientRect().top + parent.clientTop;
        return { top, bottom: top + parent.clientHeight };
      });
      const range = visibleRange(
        list.current.getBoundingClientRect().top,
        { top: 0, bottom: window.innerHeight },
        clips,
      );
      const rows = rowsNear(range.top, range.bottom, pitch);
      const active = document.activeElement?.closest<HTMLElement>("[data-row]");
      const focused = active && list.current.contains(active) ? Number(active.dataset.row) : -1;
      setNear((old) =>
        old.from === rows.from && old.to === rows.to && old.focused === focused
          ? old
          : { ...rows, focused },
      );
    };
    look();
    // Drawn in the same frame as the scroll that asked for them.
    const onScroll = () => flushSync(look);
    const resized = new ResizeObserver(look);
    for (const parent of ancestors) {
      parent.addEventListener("scroll", onScroll, { passive: true });
      resized.observe(parent);
    }
    window.addEventListener("resize", look);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      for (const parent of ancestors) parent.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", look);
      window.removeEventListener("scroll", onScroll);
      resized.disconnect();
    };
  }, [list, long, pitch, count]);

  return long
    ? piecesOf(count, near, [near.focused, ...keep])
    : piecesOf(count, { from: 0, to: count }, []);
}
