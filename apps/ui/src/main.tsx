import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { enableDragScroll } from "./dragScroll";
import { MiniWindow } from "./mini/channel";
import { inAndroidApp } from "./platform";
import { queryClient } from "./queries";
import { followThemeChanges } from "./theme";
import "./styles.css";

const AndroidTest =
  import.meta.env.VITE_MELODELLI_FCM_ANDROID_DEVICE_TEST === "1" && inAndroidApp
    ? lazy(() =>
        import("./notifications/AndroidDevicePushTest").then((m) => ({
          default: m.AndroidDevicePushTest,
        })),
      )
    : null;

followThemeChanges();
enableDragScroll();

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
// The desktop app opens the mini player as a second window at /mini. It plays no music itself.
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {AndroidTest ? (
        <Suspense fallback={<div>Loading Android test.</div>}>
          <AndroidTest />
        </Suspense>
      ) : location.pathname === "/mini" ? (
        <MiniWindow />
      ) : (
        <App />
      )}
    </QueryClientProvider>
  </StrictMode>,
);
