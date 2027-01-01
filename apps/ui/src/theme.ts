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

export function applyAccent(accentId: string): void {
  const found = ACCENTS.find((a) => a.id === accentId) ?? ACCENTS[0];
  document.documentElement.dataset.accent = found.id;
  document.documentElement.style.setProperty("--tint-accent", found.color);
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
