import {
  ACCENTS,
  type AppFontChoice,
  type BackgroundTintStyle,
  loadAccent,
  loadBackgroundTint,
  loadBackgroundTintStyle,
  loadFont,
  loadTheme,
  type Theme,
} from "./storage";

const FONT_STACKS: Record<AppFontChoice, string> = {
  figtree: '"Figtree Variable", system-ui, sans-serif',
  inter: '"Inter", system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Cascadia Mono", ui-monospace, SFMono-Regular, monospace',
};

/** styles.css picks its colours from data-theme. index.html sets the saved one before first paint. */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (theme === "black") {
    root.style.setProperty("--bg", "#000000");
    root.style.setProperty("--surface", "rgba(255,255,255,0.05)");
    root.style.setProperty("--surface-solid", "#09090b");
  } else {
    root.style.removeProperty("--bg");
    root.style.removeProperty("--surface");
    root.style.removeProperty("--surface-solid");
  }
}

/** Keep the accent's hue but remove its brightness/saturation from background tint strength.
 * The tiny tint percentage in CSS is then consistent for every chromatic accent. */
export function normalizeTintHue(color: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return "#808080";
  const rgb = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16));
  const min = Math.min(...rgb);
  const max = Math.max(...rgb);
  if (max === min) return "#808080";
  return `rgb(${rgb.map((v) => Math.round(((v - min) * 255) / (max - min))).join(" ")})`;
}

export function applyAccent(accentId: string): void {
  const found = ACCENTS.find((a) => a.id === accentId) ?? ACCENTS[0];
  document.documentElement.dataset.accent = found.id;
  document.documentElement.style.setProperty("--tint-hue", normalizeTintHue(found.color));
  if (found.id === "mono") {
    document.documentElement.style.removeProperty("--accent");
    document.documentElement.style.setProperty("--pink", "light-dark(#18181b, #f4f4f5)");
  } else {
    document.documentElement.style.setProperty("--accent", found.color);
    document.documentElement.style.setProperty("--pink", found.color);
  }
}

export function applyBackgroundTint(enabled: boolean): void {
  document.documentElement.dataset.backgroundTint = String(enabled);
}

export function applyBackgroundTintStyle(style: BackgroundTintStyle): void {
  document.documentElement.dataset.backgroundTintStyle = style === "classic" ? "classic" : "accent";
}

export function applyFont(font: AppFontChoice): void {
  document.documentElement.style.setProperty("font-family", FONT_STACKS[font]);
}

/** Another window changed the theme, such as the main window while the mini player is open. */
export function followThemeChanges(): void {
  applyTheme(loadTheme());
  applyAccent(loadAccent());
  applyBackgroundTint(loadBackgroundTint());
  applyBackgroundTintStyle(loadBackgroundTintStyle());
  applyFont(loadFont());
  addEventListener("storage", (event) => {
    if (
      event.key !== null &&
      ![
        "looptone.theme",
        "looptone.accent",
        "melodelli.backgroundTint",
        "melodelli.backgroundTintStyle",
        "looptone.font",
      ].includes(event.key)
    )
      return;
    applyTheme(loadTheme());
    applyAccent(loadAccent());
    applyBackgroundTint(loadBackgroundTint());
    applyBackgroundTintStyle(loadBackgroundTintStyle());
    applyFont(loadFont());
  });
}
