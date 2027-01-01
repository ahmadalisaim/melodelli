import type { ExploreFeed, FeedCard, FeedShelf } from "@melodelli/core";

const TITLE = "New albums & singles";
const PER_SOURCE_LIMIT = 12;

/** Match only this exact heading, tolerating case, spacing and the ampersand spelling. */
const isReleaseHeading = (title: string) =>
  title
    .toLowerCase()
    .replace(/\s*&\s*/g, " and ")
    .trim()
    .replace(/\s+/g, " ") === "new albums and singles";

/** Preserve every previously visible unique card across the duplicate sources. */
function uniqueCards(cards: readonly FeedCard[]): FeedCard[] {
  const seen = new Set<string>();
  return cards.filter((card) => {
    if (!card.id) return true;
    const key = JSON.stringify([card.kind, card.id]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function exploreReleaseSections(feed: Pick<ExploreFeed, "newReleases" | "shelves">): {
  featured: FeedCard[];
  shelves: FeedShelf[];
} {
  const featured = feed.newReleases
    .slice(0, PER_SOURCE_LIMIT)
    .map((album): FeedCard => ({ ...album, kind: "album" }));
  const matching = feed.shelves.filter((s) => isReleaseHeading(s.title));
  if (!matching.length) {
    return {
      featured: uniqueCards(featured),
      shelves: feed.shelves.map((s) => ({ ...s, items: s.items.slice(0, PER_SOURCE_LIMIT) })),
    };
  }
  const combined = uniqueCards([
    ...featured,
    ...matching.flatMap((s) => s.items.slice(0, PER_SOURCE_LIMIT)),
  ]);
  let placed = featured.length > 0;
  const shelves = feed.shelves.flatMap((s) => {
    if (!isReleaseHeading(s.title)) return [{ ...s, items: s.items.slice(0, PER_SOURCE_LIMIT) }];
    if (placed) return [];
    placed = true;
    return [{ ...s, title: TITLE, items: combined }];
  });
  return { featured: featured.length ? combined : [], shelves };
}
