import { describe, expect, test } from "vitest";
import { matchesSetting } from "./settingsSearch";

describe("settings search", () => {
  test("matches names and option keywords case insensitively", () => {
    expect(matchesSetting("sound", "Sound", " EQUAlizer  bass ", true)).toBe(true);
    expect(matchesSetting("network", "Network", "DNS", true)).toBe(true);
    expect(matchesSetting("backup", "Backup and privacy", "restore history", true)).toBe(true);
  });
  test("unrelated and empty terms", () => {
    expect(matchesSetting("sound", "Sound", "xyzqq", true)).toBe(false);
    expect(matchesSetting("sound", "Sound", "  ", true)).toBe(true);
  });
  test("desktop-only tray term", () => {
    expect(matchesSetting("general", "General", "tray", true)).toBe(true);
    expect(matchesSetting("general", "General", "tray", false)).toBe(false);
  });
  test("identity and technical credits searchable separately", () => {
    expect(matchesSetting("melodelli", "Melodelli", "Ahmad Ali", true)).toBe(true);
    expect(matchesSetting("about", "About", "yt-dlp", true)).toBe(true);
    expect(matchesSetting("melodelli", "Melodelli", "yt-dlp", true)).toBe(false);
  });
});
