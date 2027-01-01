import type { ReactNode } from "react";

// Icons from the screen designs. All are decorative: the button around each one carries the label.

function Stroke({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {children}
    </svg>
  );
}

function Fill({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      {children}
    </svg>
  );
}

type Size = { size?: number };

export const HomeIcon = () => (
  <Stroke>
    <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
  </Stroke>
);

export const SearchIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Stroke>
);

export const CloseIcon = () => (
  <Stroke>
    <path d="M6 6l12 12M18 6 6 18" />
  </Stroke>
);

export const ChevronDownIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="m6 9 6 6 6-6" />
  </Stroke>
);

export const BackIcon = () => (
  <Stroke>
    <path d="M15 5l-7 7 7 7" />
  </Stroke>
);

export const LockIcon = () => (
  <Stroke size={16}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Stroke>
);

export const ShuffleIcon = () => (
  <Stroke>
    <path d="M16 4h4v4M4 20 20 4M20 16v4h-4M14.5 14.5 20 20M4 4l5 5" />
  </Stroke>
);

export const RepeatIcon = () => (
  <Stroke>
    <path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />
  </Stroke>
);

export const QueueIcon = () => (
  <Stroke>
    <path d="M4 6h16M4 12h16M4 18h10" />
  </Stroke>
);

export const VolumeIcon = ({ muted }: { muted: boolean }) => (
  <Stroke>
    <path d="M11 5 6 9H3v6h3l5 4z" />
    {muted ? (
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    ) : (
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    )}
  </Stroke>
);

export const PlayIcon = ({ size = 18 }: Size) => (
  <Fill size={size}>
    <path d="M7 4.5v15l13-7.5z" />
  </Fill>
);

export const PauseIcon = ({ size = 18 }: Size) => (
  <Fill size={size}>
    <rect x="6" y="4.5" width="4" height="15" rx="1" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" />
  </Fill>
);

export const PreviousIcon = () => (
  <Fill>
    <path d="M18 5v14L8 12z" />
    <rect x="5" y="5" width="2.4" height="14" rx="1" />
  </Fill>
);

export const NextIcon = () => (
  <Fill>
    <path d="M6 5v14l10-7z" />
    <rect x="16.6" y="5" width="2.4" height="14" rx="1" />
  </Fill>
);

const HEART =
  "M12 20.5s-7.5-4.6-9.3-9.2C1.6 8.3 3.6 5 6.9 5c2 0 3.3 1 5.1 3 1.8-2 3.1-3 5.1-3 3.3 0 5.3 3.3 4.2 6.3-1.8 4.6-9.3 9.2-9.3 9.2z";

export const HeartIcon = ({ filled = false, size }: { filled?: boolean } & Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d={HEART} fill={filled ? "currentColor" : "none"} />
  </Stroke>
);

export const LibraryIcon = () => (
  <Stroke>
    <path d="M5 4v16M10 4v16M14.5 5l4.5 15" />
  </Stroke>
);

export const PlusIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M12 5v14M5 12h14" />
  </Stroke>
);

export const PenIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="m13.5 6.5 4 4" />
  </Stroke>
);

export const TrashIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Stroke>
);

/** Start a radio: a dot with waves on both sides. */
export const RadioIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="12" r="2" />
    <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
  </Stroke>
);

/** "Not for me": a circle with a line through it. */
export const NotForMeIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.6 5.6 12.8 12.8" />
  </Stroke>
);

export const MoreIcon = () => (
  <Fill size={24}>
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </Fill>
);

export const GripIcon = () => (
  <Fill size={18}>
    <circle cx="9" cy="6" r="1.6" />
    <circle cx="15" cy="6" r="1.6" />
    <circle cx="9" cy="12" r="1.6" />
    <circle cx="15" cy="12" r="1.6" />
    <circle cx="9" cy="18" r="1.6" />
    <circle cx="15" cy="18" r="1.6" />
  </Fill>
);

/** Remove from a playlist: a minus in a circle. */
export const RemoveIcon = () => (
  <Stroke>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12h8" />
  </Stroke>
);

/** Add to a playlist: a plus in a circle. */
export const AddCircleIcon = () => (
  <Stroke>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 8v8M8 12h8" />
  </Stroke>
);

/** In a playlist: a pink circle with a black check. */
export const CheckedIcon = () => (
  <svg viewBox="0 0 24 24" width={20} height={20} aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="var(--pink)" />
    <path
      d="m7.5 12.5 3 3 6-6.5"
      fill="none"
      stroke="#000000"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Download: an arrow into a tray. */
export const DownloadIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </Stroke>
);

/** Download a whole list: an arrow down in a circle. */
export const DownloadCircleIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v8M8.5 12.5 12 16l3.5-3.5" />
  </Stroke>
);

/** Downloaded: a check in a circle. */
export const DownloadedIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12 3 3 5-6" />
  </Stroke>
);

/** Try again: a circling arrow. */
export const RetryIcon = () => (
  <Stroke>
    <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />
  </Stroke>
);

/** Local files: a folder. */
export const FolderIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Stroke>
);

export const CheckIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="m5 12 5 5 9-10" />
  </Stroke>
);

export const InfoIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16h.01" />
  </Stroke>
);

export const LinkIcon = () => (
  <Stroke>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Stroke>
);

export const NoteIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M9 18V5l11-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="17" cy="16" r="3" />
  </Stroke>
);

/** Karaoke: a handheld microphone. */
export const KaraokeIcon = () => (
  <Stroke>
    <circle cx="15" cy="9" r="5" />
    <path d="M11.5 12.5 4.6 18.3a1.5 1.5 0 0 0 2.1 2.1l5.8-6.9M12.5 6.5l5 5" />
  </Stroke>
);

export const GridIcon = () => (
  <Stroke size={18}>
    <rect x="4" y="4" width="7" height="7" rx="1" />
    <rect x="13" y="4" width="7" height="7" rx="1" />
    <rect x="4" y="13" width="7" height="7" rx="1" />
    <rect x="13" y="13" width="7" height="7" rx="1" />
  </Stroke>
);

export const ListIcon = () => (
  <Stroke size={18}>
    <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
  </Stroke>
);

/** Settings › Sound: three sliders. */
export const SoundIcon = () => (
  <Stroke>
    <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
    <circle cx="15" cy="6" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="18" r="2" />
  </Stroke>
);

/** Stats: three bars. */
export const StatsIcon = () => (
  <Stroke>
    <path d="M5 20v-7M12 20V4M19 20v-11" />
  </Stroke>
);

/** Settings: a gear. */
export const SettingsIcon = () => (
  <Stroke>
    <path d="M10.3 4.3c.4-1.8 2.9-1.8 3.4 0a1.7 1.7 0 0 0 2.5 1.1c1.6-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1 2.5c1.8.4 1.8 2.9 0 3.4a1.7 1.7 0 0 0-1 2.5c.9 1.6-.8 3.3-2.4 2.4a1.7 1.7 0 0 0-2.5 1c-.5 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.6-1c-1.5.9-3.3-.8-2.3-2.4a1.7 1.7 0 0 0-1.1-2.5c-1.7-.5-1.7-3 0-3.4a1.7 1.7 0 0 0 1.1-2.6c-1-1.5.8-3.3 2.3-2.3 1 .6 2.3 0 2.6-1.1z" />
    <circle cx="12" cy="12" r="3" />
  </Stroke>
);

export const SortIcon = () => (
  <Stroke size={18}>
    <path d="M4 7h11M4 12h8M4 17h5M18 6v12M15 15l3 3 3-3" />
  </Stroke>
);

export const ExploreIcon = () => (
  <Stroke>
    <circle cx="12" cy="12" r="9" />
    <polygon points="16.2 7.8 14.1 14.1 7.8 16.2 9.9 9.9" />
  </Stroke>
);

export const ConcertsIcon = () => (
  <Stroke>
    <path d="M9 18V6l11-2v12" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </Stroke>
);

export const ServerIcon = () => (
  <Stroke>
    <rect x="4" y="4" width="16" height="6" rx="2" />
    <rect x="4" y="14" width="16" height="6" rx="2" />
    <path d="M8 7h.01M8 17h.01" />
  </Stroke>
);

export const CarIcon = () => (
  <Stroke>
    <path d="M5 17H3v-5l2-5h14l2 5v5h-2" />
    <path d="M5 17a2 2 0 1 0 4 0m6 0a2 2 0 1 0 4 0" />
    <path d="M9 17h6M3 12h18" />
  </Stroke>
);

export const StudioIcon = () => (
  <Stroke>
    <line x1="4" y1="6" x2="20" y2="6" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="18" x2="20" y2="18" />
    <circle cx="9" cy="6" r="2" />
    <circle cx="15" cy="12" r="2" />
    <circle cx="10" cy="18" r="2" />
  </Stroke>
);

export const SidebarToggleIcon = () => (
  <Stroke>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <line x1="9" y1="4" x2="9" y2="20" />
  </Stroke>
);

export const UpdateIcon = () => (
  <Stroke>
    <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
    <path d="M5 19h14" />
  </Stroke>
);

export const CastIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
    <line x1="2" y1="20" x2="2.01" y2="20" />
  </Stroke>
);

export const MoonIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </Stroke>
);

export const InfinityIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M18.2 8c2.1 0 3.8 1.8 3.8 4s-1.7 4-3.8 4c-2.5 0-4.2-2.5-6.2-4-2-1.5-3.7-4-6.2-4C3.7 8 2 9.8 2 12s1.7 4 3.8 4c2.5 0 4.2-2.5 6.2-4 2-1.5 3.7-4 6.2-4z" />
  </Stroke>
);

export const ChevronRightIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="m9 18 6-6-6-6" />
  </Stroke>
);

export const ShareIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M12 3v12M8 7l4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </Stroke>
);

export const PlayNextIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M4 6h12M4 12h8M4 18h6" />
    <path d="m14 14 6 3.5-6 3.5z" fill="currentColor" />
  </Stroke>
);

export const AddQueueIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M4 6h16M4 12h10M4 18h10M18 12v6M15 15h6" />
  </Stroke>
);

export const AlbumIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.5" />
  </Stroke>
);

export const PersonIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
  </Stroke>
);

export const PlaylistAddIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <path d="M4 6h12M4 12h12M4 18h7M18 13v8M14 17h8" />
  </Stroke>
);

export const PipIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <rect x="12" y="12" width="6" height="4" rx="1" />
  </Stroke>
);

export const DiscIcon = ({ size }: Size) => (
  <Stroke {...(size ? { size } : {})}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v3M12 18v3" />
  </Stroke>
);

export function Logo() {
  return (
    <span className="logo">
      {/* The Melodelli app icon, matching public/favicon.svg. */}
      <svg width="28" height="28" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient id="melodelli-logo-bg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF557D" />
            <stop offset="52%" stopColor="#D61F9E" />
            <stop offset="100%" stopColor="#7613A6" />
          </linearGradient>
        </defs>
        <rect width="100" height="100" rx="24" fill="url(#melodelli-logo-bg)" />
        <ellipse cx="24" cy="67" rx="10.5" ry="7.8" transform="rotate(-22 24 67)" fill="#FFFFFF" />
        <path
          d="M32 64 L32 28 C32 22, 39 20, 43 25 L54 44 L67 25 C71 20, 78 22, 78 28 L78 58"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="10"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <g stroke="#FFFFFF" strokeWidth="3.6" strokeLinecap="round">
          <line x1="45" y1="63" x2="45" y2="68" />
          <line x1="51" y1="58" x2="51" y2="73" />
          <line x1="57" y1="61" x2="57" y2="70" />
          <line x1="63" y1="63" x2="63" y2="68" />
        </g>
      </svg>
      Melodelli
    </span>
  );
}
