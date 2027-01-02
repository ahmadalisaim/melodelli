import { useEffect, useRef, useState } from "react";
import { inAndroidApp } from "../platform";
import { createAndroidPushClient } from "./androidClient";
import type { PushClient } from "./enrollment";
export const androidDeviceTest =
  import.meta.env.VITE_MELODELLI_FCM_ANDROID_DEVICE_TEST === "1" && inAndroidApp;
/** Debug validation artifact only. No account, storage of token, player or provider source is mounted. */
export function AndroidDevicePushTest() {
  const native = window.__TAURI_INTERNALS__;
  const client = useRef<PushClient | null>(null),
    token = useRef<string | null>(null);
  const [configured, setConfigured] = useState(false),
    [busy, setBusy] = useState(false),
    [registered, setRegistered] = useState(false),
    [status, setStatus] = useState(
      "Test enrollment is off. No permission or token request has been made.",
    );
  useEffect(() => {
    if (!androidDeviceTest || !native) return;
    let active = true;
    void createAndroidPushClient((command, args) => native.invoke(command, args))
      .then((c) => {
        if (active) {
          client.current = c;
          setConfigured(c.configured());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!androidDeviceTest) return null;
  const allow = async () => {
    if (!client.current || busy) return;
    setBusy(true);
    try {
      const permission = await client.current.requestPermission();
      setStatus(
        permission === "granted"
          ? "Permission granted. Register this device to continue."
          : permission === "default"
            ? "Respond to permission prompt, then choose Register."
            : "Permission denied or unavailable. No token requested.",
      );
    } catch {
      setStatus("Permission unavailable.");
    } finally {
      setBusy(false);
    }
  };
  const register = async () => {
    const c = client.current;
    if (!c || busy) return;
    setBusy(true);
    try {
      if ((await c.permission()) !== "granted") {
        setStatus("Allow Android notification permission before registration.");
        return;
      }
      const t = await c.getToken();
      if (!t || t.length > 4096) throw Error("No token");
      await c.setLocalConsent({ updates: true, news: true, service: true });
      token.current = t;
      setRegistered(true);
      setStatus(
        "This disposable test device is registered. Copy token directly to Firebase Console, never chat.",
      );
    } catch {
      await c.setLocalConsent(null).catch(() => {});
      await c.deleteToken().catch(() => {});
      setStatus("Test registration unavailable.");
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!native || !token.current) return;
    try {
      const r = await native.invoke("android_announcement", {
        args: { action: "copyTestToken", token: token.current },
      });
      if (!r || typeof r !== "object" || !("value" in r) || r.value !== true)
        throw Error("Clipboard unavailable");
      setStatus(
        "Copied test token to this phone clipboard. Paste directly into Firebase Console Send test message.",
      );
    } catch {
      setStatus("Clipboard unavailable.");
    }
  };
  const remove = async () => {
    const c = client.current;
    if (!c || busy) return;
    setBusy(true);
    try {
      await c.setLocalConsent(null);
      await c.deleteToken();
      token.current = null;
      setRegistered(false);
      setStatus("Test registration removed. You can close the app.");
    } catch {
      setStatus(
        "Display stopped locally; registration removal could not be confirmed. Retry cleanup.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <main
      style={{
        maxWidth: 540,
        margin: "auto",
        padding: "max(24px, env(safe-area-inset-top)) 20px 24px",
        display: "grid",
        gap: 16,
      }}
    >
      <img src="/favicon.svg" alt="" width={48} height={48} />
      <h1>Melodelli · Android push validation</h1>
      <p>
        This debug build is for one disposable phone test only. No account library or normal
        playback is connected.
      </p>
      <p role="status">{status}</p>
      <p>
        {configured
          ? "Firebase client and Google Play Services detected."
          : "Firebase or Google Play Services is unavailable."}
      </p>
      <button
        className="white-pill"
        type="button"
        disabled={!configured || busy || registered}
        onClick={() => void allow()}
      >
        Allow test notifications
      </button>
      <button
        className="white-pill"
        type="button"
        disabled={!configured || busy || registered}
        onClick={() => void register()}
      >
        Register test device
      </button>
      <button
        className="setting-btn"
        type="button"
        disabled={!registered || busy}
        onClick={() => void copy()}
      >
        Copy test token
      </button>
      <button
        className="setting-btn"
        type="button"
        disabled={!configured || busy}
        onClick={() => void remove()}
      >
        Remove test registration
      </button>
      <p>
        Background the app, then send one Firebase Console test to this token only. It verifies
        basic provider delivery, not secure account/inbox delivery. Remove registration after the
        test.
      </p>
    </main>
  );
}
