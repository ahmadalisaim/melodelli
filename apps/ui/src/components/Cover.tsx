import { useState } from "react";

/** Tiles for absent artwork, picked from the same muted set as the designs. */
const TILES = ["#1E3A5F", "#6D28D9", "#0F766E", "#9A3412", "#3F4F3A", "#8B5E3C", "#9D174D"];

function tileFor(seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) | 0;
  return TILES[Math.abs(hash) % TILES.length] as string;
}

/** Use at most two meaningful Unicode initials, never opaque provider IDs. */
export function coverInitials(title: string): string {
  const words = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const meaningful = words.filter((word) => !/^(a|an|the|and|of|to|in|at|through)$/i.test(word));
  return (meaningful.length ? meaningful : words)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toLocaleUpperCase() ?? "")
    .join("");
}

type Props = {
  src: string;
  /** Picks the tile colour when there is no artwork. */
  seed: string;
  /** Optional visible title used to distinguish synthetic fallback covers. */
  fallbackLabel?: string;
  /** Pixels. Without it the cover fills its container's width. */
  size?: number;
  radius?: number | string;
};

/** Album artwork, or a flat colour tile when there is none or it fails to load. */
export function Cover({ src, seed, fallbackLabel, size, radius = 6 }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  const className = size ? "cover" : "cover cover-fill";
  const style = size
    ? { width: size, height: size, borderRadius: radius }
    : { borderRadius: radius };
  if (!src || failed === src) {
    const initials = coverInitials(fallbackLabel ?? "");
    return (
      <span
        className={className}
        style={{ ...style, background: tileFor(seed), overflow: "hidden" }}
      >
        {fallbackLabel !== undefined && (
          <svg
            viewBox="0 0 64 64"
            width="100%"
            height="100%"
            style={{ display: "block" }}
            aria-hidden="true"
          >
            {initials ? (
              <text
                x="32"
                y="37"
                textAnchor="middle"
                fontSize="24"
                fontWeight="800"
                fill="white"
                opacity="0.88"
              >
                {initials}
              </text>
            ) : null}
            <path
              d={initials ? "M52 56v-9l7-1v7" : "M29 40V24l13-3v15"}
              fill="none"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.7"
            />
            {initials ? (
              <>
                <circle cx="49.5" cy="56" r="2.5" fill="white" opacity="0.7" />
                <circle cx="56.5" cy="53" r="2.5" fill="white" opacity="0.7" />
              </>
            ) : (
              <>
                <circle cx="24" cy="40" r="5" fill="white" opacity="0.7" />
                <circle cx="37" cy="36" r="5" fill="white" opacity="0.7" />
              </>
            )}
          </svg>
        )}
      </span>
    );
  }
  return (
    <img
      className={className}
      style={style}
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
    />
  );
}
