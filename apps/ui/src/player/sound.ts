// The sound settings and the pure decisions of the sound engine: when the next song starts, and
// how much to turn a song up or down.

import type { ParametricBand } from "@melodelli/core";

/** The equalizer's bands, in Hz. The first is a low shelf, the last a high shelf. */
export const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const MAX_EQ_DB = 12;
export const MAX_CROSSFADE_S = 12;

/** Built-in 10-band graphic EQ presets. */
export const PRESETS = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Studio: [1, 1, 0, 0, -1, 0, 1, 2, 2, 1],
  Bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  Bollywood: [4, 3, 1, 0, 1, 2, 3, 2, 3, 4],
  Vocal: [-3, -2, -1, 1, 3, 4, 3, 1, 0, -1],
  "Hip-hop": [6, 5, 2, 1, -1, -1, 1, 2, 3, 3],
  Rock: [4, 3, 1, -1, -1, 1, 2, 3, 4, 4],
  Electronic: [5, 4, 1, 0, -2, 0, 1, 2, 4, 5],
  Classical: [3, 2, 1, 0, 0, 0, 1, 2, 3, 4],
  "Late night": [-2, 1, 2, 1, 0, 0, -1, -2, -3, -4],
  Laptop: [-4, -1, 2, 3, 2, 1, 2, 3, 2, 0],
} as const satisfies Record<string, readonly number[]>;

export type Preset = keyof typeof PRESETS;

export const MOODS = [
  "original",
  "slowed",
  "nightcore",
  "8d",
  "sing",
  "concert",
  "vinyl",
  "club",
] as const;
export type Mood = (typeof MOODS)[number];

export type SoundSettings = {
  /** 0 plays songs back to back with no gap. */
  readonly crossfadeS: number;
  readonly normalize: boolean;
  /** Gain of each band in dB. */
  readonly eq: readonly number[];
  /** Up to 12 parametric EQ bands (from AutoEq or Equalizer APO .txt import). */
  readonly parametric: readonly ParametricBand[];
  readonly parametricPreampDb: number;
  /** Tone & space dials (-1..1 or 0..1). */
  readonly bass: number;
  readonly clarity: number;
  readonly warmth: number;
  readonly room: number;
  readonly balance: number;
  readonly mono: boolean;
  readonly mood: Mood;
  readonly speed: number;
  readonly preservePitch: boolean;
  /** Temporary A/B bypass (Hold to Compare) or Master/Pure lossless bypass. */
  readonly bypass: boolean;
};

export const defaultSound: SoundSettings = {
  crossfadeS: 0,
  normalize: true,
  eq: PRESETS.Flat,
  parametric: [],
  parametricPreampDb: 0,
  bass: 0,
  clarity: 0,
  warmth: 0,
  room: 0,
  balance: 0,
  mono: false,
  mood: "original",
  speed: 1,
  preservePitch: true,
  bypass: false,
};

/** The preset these gains match, or null for the listener's own curve. */
export function presetOf(eq: readonly number[]): Preset | null {
  const names = Object.keys(PRESETS) as Preset[];
  return names.find((name) => PRESETS[name].every((db, i) => db === eq[i])) ?? null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Stored settings can be old or hand-edited: keep what is valid, default the rest. */
export function parseSound(value: unknown): SoundSettings {
  const v = (value ?? {}) as Partial<Record<keyof SoundSettings, unknown>>;
  const eq = v.eq;
  const num = (x: unknown, lo: number, hi: number, fallback: number) =>
    typeof x === "number" && Number.isFinite(x) ? clamp(x, lo, hi) : fallback;
  const parametric = Array.isArray(v.parametric)
    ? (v.parametric as ParametricBand[])
        .slice(0, 12)
        .filter(
          (b) =>
            b &&
            typeof b.freq === "number" &&
            typeof b.gain === "number" &&
            typeof b.q === "number",
        )
    : [];
  const mood = MOODS.includes(v.mood as Mood) ? (v.mood as Mood) : "original";
  return {
    crossfadeS: num(v.crossfadeS, 0, MAX_CROSSFADE_S, 0),
    normalize: typeof v.normalize === "boolean" ? v.normalize : true,
    eq:
      Array.isArray(eq) && eq.length === BANDS.length && eq.every((db) => typeof db === "number")
        ? eq.map((db: number) => clamp(db, -MAX_EQ_DB, MAX_EQ_DB))
        : PRESETS.Flat,
    parametric,
    parametricPreampDb: num(v.parametricPreampDb, -18, 6, 0),
    bass: num(v.bass, 0, 1, 0),
    clarity: num(v.clarity, 0, 1, 0),
    warmth: num(v.warmth, 0, 1, 0),
    room: num(v.room, 0, 1, 0),
    balance: num(v.balance, -1, 1, 0),
    mono: typeof v.mono === "boolean" ? v.mono : false,
    mood,
    speed: num(v.speed, 0.5, 2.0, 1),
    preservePitch: typeof v.preservePitch === "boolean" ? v.preservePitch : true,
    bypass: false,
  };
}

/** Parse Equalizer APO / AutoEq ParametricEQ.txt content directly in the browser. */
export function parseApoEq(text: string): { preampDb: number; bands: ParametricBand[] } {
  let preampDb = 0;
  const bands: ParametricBand[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("Preamp:")) {
      const m = line.match(/(-?\d+(?:\.\d+)?)\s*dB/i);
      if (m) preampDb = Number(m[1]);
      continue;
    }
    if (!line.startsWith("Filter") || !line.includes(" ON ")) continue;
    const tokens = line.split(/\s+/);
    const onIdx = tokens.indexOf("ON");
    const code = tokens[onIdx + 1] ?? "";
    const kind =
      code === "PK" || code === "PEQ"
        ? "peaking"
        : code === "LS" || code === "LSC"
          ? "lowshelf"
          : code === "HS" || code === "HSC"
            ? "highshelf"
            : code === "LP" || code === "LPQ"
              ? "lowpass"
              : code === "HP" || code === "HPQ"
                ? "highpass"
                : null;
    if (!kind) continue;
    const numAfter = (key: string) => {
      const idx = tokens.indexOf(key);
      return idx >= 0 ? Number(tokens[idx + 1]) : NaN;
    };
    const freq = numAfter("Fc");
    if (!Number.isFinite(freq)) continue;
    const gain = Number.isFinite(numAfter("Gain")) ? numAfter("Gain") : 0;
    const q = Number.isFinite(numAfter("Q")) ? numAfter("Q") : Math.SQRT1_2;
    bands.push({ kind, freq, gain, q });
    if (bands.length >= 12) break;
  }
  return { preampDb, bands };
}

export type Sleep =
  | { readonly kind: "off" }
  /** Pause at the time `at`, picked as `minutes` from then. */
  | { readonly kind: "at"; readonly at: number; readonly minutes: number }
  | { readonly kind: "endOfSong" };

/** The sleep timer fades the sound out over this long before it pauses. */
export const SLEEP_FADE_S = 10;

/** Normalization turns a song up by at most this much: more would clip quiet songs with loud peaks. */
export const MAX_BOOST_DB = 3;
const MAX_CUT_DB = 24;

/**
 * The gain that brings a song to YouTube's reference level. `loudnessDb` is how far above that
 * level YouTube measured the song. Unknown loudness, as for local files, plays as it is.
 */
export function normalizationGain(loudnessDb: number | null): number {
  if (loudnessDb === null || !Number.isFinite(loudnessDb)) return 1;
  return 10 ** (clamp(-loudnessDb, -MAX_CUT_DB, MAX_BOOST_DB) / 20);
}

/** Start loading the next song this long before it is due to start. */
export const PRELOAD_S = 20;
/**
 * With no crossfade the next song starts this long before the current one ends, which covers the
 * time an audio element takes to start. A gap is heard; a few ms of overlap with a song's last,
 * quiet samples is not.
 */
export const GAPLESS_LEAD_S = 0.05;
/** Within this long of the start, a timer starts the next song: time updates come only every ~250 ms. */
export const SCHEDULE_S = 1;

export type Transition =
  | { readonly kind: "wait" }
  | { readonly kind: "preload" }
  /** Start the next song in `inS` seconds, fading the two songs across `fadeS` seconds. */
  | { readonly kind: "start"; readonly inS: number; readonly fadeS: number };

/** What to do about the next song when the current one is at `positionS` of `durationS`. */
export function transition(positionS: number, durationS: number, crossfadeS: number): Transition {
  if (!Number.isFinite(durationS) || durationS <= 0) return { kind: "wait" };
  const remaining = Math.max(0, durationS - positionS);
  // A crossfade never takes more than half of a song, so a short song is still heard on its own.
  const fadeS = Math.min(crossfadeS, durationS / 2);
  const untilStart = remaining - (fadeS > 0 ? fadeS : GAPLESS_LEAD_S);
  if (untilStart > PRELOAD_S) return { kind: "wait" };
  if (untilStart > SCHEDULE_S) return { kind: "preload" };
  return { kind: "start", inS: Math.max(0, untilStart), fadeS: Math.min(fadeS, remaining) };
}
