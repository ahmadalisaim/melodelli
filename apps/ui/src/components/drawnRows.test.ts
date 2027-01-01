import * as fc from "fast-check";
import { expect, test } from "vitest";
import { piecesOf, rowsNear, visibleRange } from "./drawnRows";

const PITCH = 56;

test("every row on the screen is drawn, wherever a list is scrolled to", () => {
  fc.assert(
    fc.property(
      fc.nat(20_000),
      fc.integer({ min: -2_000, max: 1_200_000 }),
      fc.integer({ min: 1, max: 3_000 }),
      (count, top, height) => {
        const near = rowsNear(top, top + height, PITCH);
        const drawn = new Set(
          piecesOf(count, near, []).flatMap((p) => ("row" in p ? [p.row] : [])),
        );
        for (let row = Math.max(0, Math.floor(top / PITCH)); row < count; row++) {
          if (row * PITCH >= top + height) break;
          expect(drawn.has(row)).toBe(true);
        }
        // And few others, however long the list.
        expect(drawn.size).toBeLessThanOrEqual(height / PITCH + 62);
      },
    ),
  );
});

test("rows and gaps add up to the whole list, in order, each row once", () => {
  fc.assert(
    fc.property(
      fc.nat(2_000),
      fc.nat(2_000),
      fc.nat(200),
      fc.array(fc.integer({ min: -1, max: 2_100 }), { maxLength: 3 }),
      (count, from, length, keep) => {
        let at = 0;
        for (const piece of piecesOf(count, { from, to: from + length }, keep)) {
          if ("row" in piece) {
            expect(piece.row).toBe(at);
            at++;
          } else {
            expect(piece.gap).toBeGreaterThan(0);
            at += piece.gap;
            expect(piece.before).toBe(at);
          }
        }
        expect(at).toBe(count);
        const rows = piecesOf(count, { from, to: from + length }, keep).flatMap((p) =>
          "row" in p ? [p.row] : [],
        );
        for (const row of keep) expect(rows.includes(row)).toBe(row >= 0 && row < count);
      },
    ),
  );
});

test("a natural-height queue inside a bounded scrolling pane draws only visible rows", () => {
  const count = 50_000;
  const pitch = 70;
  const scroll = 25_000 * pitch;
  const listTop = 120 - scroll;
  const range = visibleRange(listTop, { top: 0, bottom: 800 }, [
    { top: listTop - 60, bottom: listTop + count * pitch },
    { top: 56, bottom: 720 },
  ]);
  const pieces = piecesOf(count, rowsNear(range.top, range.bottom, pitch), [0, 100]);
  const drawn = pieces.flatMap((piece) => ("row" in piece ? [piece.row] : []));
  expect(drawn).toContain(25_000);
  expect(drawn).toContain(0);
  expect(drawn).toContain(100);
  expect(drawn.length).toBeLessThan(80);
  expect(pieces.reduce((sum, p) => sum + ("row" in p ? 1 : p.gap), 0)).toBe(count);
});

test("clips to the screen even when no scroll ancestor is bounded, and handles hidden lists", () => {
  expect(visibleRange(100, { top: 0, bottom: 800 }, [{ top: 20, bottom: 3_300_000 }])).toEqual({
    top: -80,
    bottom: 700,
  });
  expect(visibleRange(0, { top: 0, bottom: 800 }, [{ top: 0, bottom: 0 }])).toEqual({
    top: 0,
    bottom: 0,
  });
});
