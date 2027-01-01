import type { SettingsSection } from "../route";

/** Search navigation metadata only; never loads the sections or their queries. */
const TERMS: Record<SettingsSection, string> = {
  melodelli: "app identity brand logo version designer developer Ahmad Ali Saim copyright",
  general:
    "appearance theme dark light black amoled system accent color tint background surface purple classic warm font language region audio quality integrations sponsorblock skip segments lyrics translation ListenBrainz scrobble voice search TinyASR autoplay",
  sound:
    "audio crossfade fade playback volume normalization even out volume equalizer EQ presets bass treble sleep timer",
  car: "car driving bluetooth car mode playback sound android auto connection vehicle",
  karaoke: "karaoke vocals instrumental song separation models offline created tracks clear",
  downloads:
    "download audio quality format location folder simultaneous liked songs playback cache clear storage",
  network: "network dns proxy server address connection internet remote port",
  backup: "backup privacy data save restore export import listening history clear library",
  updates: "update check now automatically background download latest release version",
  about:
    "about support technical details license AGPL Looptone contributors open source media helper yt-dlp version library folder data directory",
};

export function matchesSetting(
  id: SettingsSection,
  title: string,
  query: string,
  desktop: boolean,
) {
  const tokens = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const terms =
    `${title} ${TERMS[id]}${id === "general" && desktop ? " minimize system tray" : ""}`.toLocaleLowerCase();
  return tokens.every((token) => terms.includes(token));
}
