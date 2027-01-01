// What the UI keeps in localStorage: this device's preferences, its queue and its resume spot. The
// library and the listening history live on the server. Stored values can be missing, old or hand-edited,
// so every read checks the shape and falls back.
import { emptyQueue, type LastPlay, parseQueue, parseTrack, type Queue } from "@melodelli/core";

const KEY = {
  resume: "looptone.resume",
  queue: "looptone.queue",
  volume: "looptone.volume",
  libraryView: "looptone.libraryView",
  // index.html reads this too, to set the theme before the first paint.
  theme: "looptone.theme",
  accent: "looptone.accent",
  backgroundTint: "melodelli.backgroundTint",
  backgroundTintStyle: "melodelli.backgroundTintStyle",
  font: "looptone.font",
  lyricsOffset: "looptone.lyricsOffset",
  lyricsScale: "looptone.lyricsScale",
  lyricsScript: "looptone.lyricsScript",
  autoCheckUpdates: "melodelli.autoCheckUpdates",
  autoDownloadUpdates: "melodelli.autoDownloadUpdates",
} as const;

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** False when storage is full or blocked: the app still works, it just forgets. */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadVolume(): number {
  const value = read(KEY.volume);
  return typeof value === "number" && value >= 0 && value <= 1 ? value : 1;
}

export function saveVolume(volume: number): void {
  write(KEY.volume, volume);
}

export type LibraryView = "grid" | "list";

export const loadLibraryView = (): LibraryView =>
  read(KEY.libraryView) === "list" ? "list" : "grid";
export function saveLibraryView(view: LibraryView): void {
  write(KEY.libraryView, view);
}

/** "system" follows the device's light or dark setting. Dark until the owner picks. */
export type Theme = "dark" | "black" | "light" | "system";

export function loadTheme(): Theme {
  const value = read(KEY.theme);
  return value === "light" || value === "system" || value === "black" ? value : "dark";
}

export function saveTheme(theme: Theme): void {
  write(KEY.theme, theme);
}

export const ACCENTS = [
  { id: "mono", name: "Monochrome", color: "#ffffff" },
  { id: "rose", name: "Rose", color: "#f43f5e" },
  { id: "coral", name: "Coral", color: "#fb7185" },
  { id: "amber", name: "Amber", color: "#f59e0b" },
  { id: "emerald", name: "Emerald", color: "#10b981" },
  { id: "teal", name: "Teal", color: "#14b8a6" },
  { id: "sky", name: "Sky", color: "#38bdf8" },
  { id: "indigo", name: "Indigo", color: "#6366f1" },
  { id: "violet", name: "Violet", color: "#a855f7" },
  { id: "pink", name: "Pink", color: "#ec4899" },
] as const;

export const loadAccent = (): string => {
  const v = read(KEY.accent);
  return typeof v === "string" && ACCENTS.some((a) => a.id === v) ? v : "mono";
};
export const saveAccent = (accent: string): void => {
  write(KEY.accent, accent);
};

/** Off for existing and fresh installs; only used by the normal Dark theme. */
export const loadBackgroundTint = (): boolean => read(KEY.backgroundTint) === true;
export const saveBackgroundTint = (enabled: boolean): void => {
  write(KEY.backgroundTint, enabled);
};

export type BackgroundTintStyle = "accent" | "classic";
export const loadBackgroundTintStyle = (): BackgroundTintStyle =>
  read(KEY.backgroundTintStyle) === "classic" ? "classic" : "accent";
export const saveBackgroundTintStyle = (style: BackgroundTintStyle): void => {
  write(KEY.backgroundTintStyle, style);
};

export type AppFontChoice = "figtree" | "inter" | "system" | "serif" | "mono";
export const loadFont = (): AppFontChoice => {
  const v = read(KEY.font);
  return v === "inter" || v === "system" || v === "serif" || v === "mono" ? v : "figtree";
};
export const saveFont = (font: AppFontChoice): void => {
  write(KEY.font, font);
};

export const loadLyricsOffset = (): number => {
  const v = read(KEY.lyricsOffset);
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-1500, Math.min(1500, v)) : 0;
};
export const saveLyricsOffset = (ms: number): void => {
  write(KEY.lyricsOffset, ms);
};

export const loadLyricsScale = (): number => {
  const v = read(KEY.lyricsScale);
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0.7, Math.min(1.5, v)) : 1;
};
export const saveLyricsScale = (scale: number): void => {
  write(KEY.lyricsScale, scale);
};

export type LyricsScriptChoice = "own" | "hinglish" | "both";
export const loadLyricsScript = (): LyricsScriptChoice => {
  const v = read(KEY.lyricsScript);
  return v === "hinglish" || v === "both" ? v : "own";
};
export const saveLyricsScript = (script: LyricsScriptChoice): void => {
  write(KEY.lyricsScript, script);
};

export const loadAutoCheckUpdates = (): boolean => {
  const v = read(KEY.autoCheckUpdates);
  return typeof v === "boolean" ? v : true;
};
export const saveAutoCheckUpdates = (enabled: boolean): void => {
  write(KEY.autoCheckUpdates, enabled);
};

export const loadAutoDownloadUpdates = (): boolean => {
  const v = read(KEY.autoDownloadUpdates);
  return typeof v === "boolean" ? v : false;
};
export const saveAutoDownloadUpdates = (enabled: boolean): void => {
  write(KEY.autoDownloadUpdates, enabled);
};

/** Where this device stopped: saved every few seconds while a song plays, so it survives a crash. */
export function loadResume(): LastPlay | null {
  const value = read(KEY.resume) as Partial<LastPlay> | null;
  const track = parseTrack(value?.track);
  if (!track || typeof value?.playedAt !== "number" || typeof value.positionMs !== "number")
    return null;
  return { track, playedAt: value.playedAt, positionMs: value.positionMs };
}

export function saveResume(resume: LastPlay): void {
  write(KEY.resume, resume);
}

/** `suggested`: which of the queue's items were suggestions, by index, and why each is there. */
export type SavedQueue = {
  readonly queue: Queue;
  readonly suggested: readonly (readonly [index: number, why: string])[];
};

/** The queue this device had last time, with its shuffle, repeat and autoplay settings. */
export function loadQueue(): SavedQueue | null {
  const value = read(KEY.queue) as Partial<SavedQueue> | null;
  const queue = parseQueue(value?.queue);
  if (!queue) return null;
  const suggested = Array.isArray(value?.suggested) ? value.suggested : [];
  return {
    queue,
    suggested: suggested.filter(
      (s) => Array.isArray(s) && queue.items[s[0]] !== undefined && typeof s[1] === "string",
    ),
  };
}

export function saveQueue(saved: SavedQueue): void {
  if (write(KEY.queue, saved)) return;
  // Too many songs to fit: keep the settings, rather than an older queue.
  const { items, order, position, loop } = emptyQueue;
  write(KEY.queue, { queue: { ...saved.queue, items, order, position, loop }, suggested: [] });
}
