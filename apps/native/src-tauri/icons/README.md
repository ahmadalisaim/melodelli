# Melodelli Pulse M app assets

- Master scalable tile: `../../../ui/public/favicon.svg` (also the web/PWA favicon).
- Android adaptive sources and generator manifest: `android-source/` (foreground, background, monochrome).
- Generated assets in this directory: Windows/installer/tray ICO and PNG, macOS ICNS, iOS PNG, Android launcher/adaptive PNG and XML.
- App wordmark/titlebar: `../../../ui/src/components/Icons.tsx` (`BrandMark`). Startup vectors are inline in the app HTML and Android splash resources so they work before the UI loads.

From `apps/native`, use the installed Tauri CLI to regenerate into a separate temporary directory, then copy the generated platform files back into this `icons` directory. Keep the SVG source manifest and platform resource XML intact.

```powershell
node node_modules/@tauri-apps/cli/tauri.js icon src-tauri/icons/android-source/icon.json -o "$env:TEMP\melodelli-icons"
```

The platform PNGs and ICO/ICNS are generated outputs; edit the scalable SVG source, not individual raster files. The adaptive foreground is padded for Android's central safe zone.
