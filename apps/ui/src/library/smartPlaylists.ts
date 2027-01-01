import type { Track } from "@melodelli/core";

export const SMART_DAYS = [7, 30, 90, 365] as const;
export type SmartDays = (typeof SMART_DAYS)[number];
export type SmartKind = "mostPlayed" | "recentlyAdded" | "forgottenFavorites";
export type SmartRule = { kind: SmartKind; days: SmartDays; limit: number };
export type SmartDraft = { name: string; rule: SmartRule };
export type SmartPlaylist = SmartDraft & { id: string; createdAt: number; updatedAt: number };
export type SmartPage = { tracks: Track[]; nextOffset: number | null };
export const SMART_PLAYLISTS_KEY = ["smart-playlists"] as const;
export const SMART_PAGE_SIZE = 50;
export const SMART_RULE_LABEL: Record<SmartKind, string> = {
  mostPlayed: "Most played",
  recentlyAdded: "Recently added",
  forgottenFavorites: "Forgotten favorites",
};
export const SMART_RULE_DESCRIPTION: Record<SmartKind, string> = {
  mostPlayed:
    "Songs you played most in this period, counting plays of at least 30 seconds or completed plays.",
  recentlyAdded: "Songs recently saved to likes, playlists, completed downloads or local files.",
  forgottenFavorites:
    "Older liked songs with no qualifying play in this period, including songs never played.",
};
export function ruleSummary(rule: SmartRule): string {
  const period =
    rule.kind === "forgottenFavorites" ? `No play in ${rule.days} days` : `Last ${rule.days} days`;
  return `${SMART_RULE_LABEL[rule.kind]} · ${period} · Up to ${rule.limit} songs`;
}
export function normalizedDraft(draft: SmartDraft): SmartDraft {
  const name = draft.name.trim();
  if (!name || name.length > 200) throw new Error("Enter a name between 1 and 200 characters.");
  if (!Object.hasOwn(SMART_RULE_LABEL, draft.rule.kind) || !SMART_DAYS.includes(draft.rule.days))
    throw new Error("Choose a supported rule and time period.");
  if (!Number.isInteger(draft.rule.limit) || draft.rule.limit < 25 || draft.rule.limit > 200)
    throw new Error("Choose a song limit between 25 and 200.");
  return { name, rule: { ...draft.rule } };
}
export class SmartPlaylistError extends Error {
  constructor(readonly status: number) {
    super(`Smart playlists request returned ${status}`);
  }
}
async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, options);
  if (!response.ok) throw new SmartPlaylistError(response.status);
  return response;
}
const BASE = "/api/smart-playlists";
const pathOf = (id: string) => `${BASE}/${encodeURIComponent(id)}`;
export async function listSmartPlaylists(signal: AbortSignal): Promise<SmartPlaylist[]> {
  return (await request(BASE, { signal })).json();
}
export async function saveSmartPlaylist(draft: SmartDraft, id?: string): Promise<SmartPlaylist> {
  return (
    await request(id ? pathOf(id) : BASE, {
      method: id ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(normalizedDraft(draft)),
    })
  ).json();
}
export async function deleteSmartPlaylist(id: string): Promise<void> {
  await request(pathOf(id), { method: "DELETE" });
}
export async function getSmartPlaylistPage(
  id: string,
  offset: number,
  signal: AbortSignal,
): Promise<SmartPage> {
  if (!Number.isInteger(offset) || offset < 0 || offset > 200)
    throw new Error("Invalid page offset.");
  const data = (await (
    await request(`${pathOf(id)}/tracks?offset=${offset}&limit=${SMART_PAGE_SIZE}`, { signal })
  ).json()) as SmartPage;
  if (
    !Array.isArray(data.tracks) ||
    data.tracks.length > SMART_PAGE_SIZE ||
    (data.nextOffset !== null &&
      (!Number.isInteger(data.nextOffset) || data.nextOffset <= offset || data.nextOffset > 200))
  )
    throw new Error("Invalid smart playlist page.");
  return data;
}
