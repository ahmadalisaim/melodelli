import { useEffect, useState } from "react";
import { CarIcon } from "../components/Icons";
import { inAndroidApp } from "../platform";
import { type CarConnection, parseCarConnection } from "./carConnection";
import "./carSettings.css";

const SOUND_PROFILES = ["Same as usual", "Warm & Full", "Vocal Boost", "Bass Lift", "Flat"];

function readCarConnection(): CarConnection {
  if (!inAndroidApp) return { state: "unavailable" };
  try {
    const bridge: unknown = window.LooptoneAndroid;
    if (
      typeof bridge === "object" &&
      bridge !== null &&
      "carStatus" in bridge &&
      typeof bridge.carStatus === "function"
    ) {
      return parseCarConnection(bridge.carStatus());
    }
  } catch {
    // Older Android builds and unavailable bridge calls are not car connections.
  }
  return { state: "unavailable" };
}

function useCarConnection(): CarConnection {
  const [connection, setConnection] = useState<CarConnection>({ state: "checking" });
  useEffect(() => {
    if (!inAndroidApp) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const refresh = () => setConnection(readCarConnection());
    const updateVisibility = () => {
      stop();
      if (document.visibilityState === "hidden") return;
      refresh();
      timer = setInterval(refresh, 2000);
    };
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);
  return connection;
}

/** Android car capabilities are reported by the native bridge, not by stored UI toggles. */
export function CarSettings() {
  const connection = useCarConnection();
  if (!inAndroidApp) return null;
  const available = connection.state === "available";
  const connected = available && connection.connected === true;
  const status =
    connection.state === "checking"
      ? "Checking Android Auto…"
      : !available
        ? "Android Auto unavailable"
        : connected
          ? "Android Auto connected"
          : connection.connected === false
            ? "Android Auto not connected"
            : "Android Auto local-file support (preview)";
  const explanation =
    connection.state === "checking"
      ? "Waiting for the Android app to report its car capabilities."
      : !available
        ? "This Android build does not report a working car integration."
        : connection.connected === null
          ? "Android Auto media service detected. This build cannot reliably report whether a car is connected."
          : "Status reported by the Android app. Only indexed local library items are supported.";

  return (
    <div className="car-settings">
      <section className="sound-section" aria-labelledby="car-mode-title">
        <h3 id="car-mode-title" className="sound-label">
          Car mode
        </h3>
        <div className="car-status" role="status">
          <span className="car-status-icon" data-connected={connected || undefined}>
            <CarIcon />
          </span>
          <div className="car-status-text">
            <div className="car-status-title">{status}</div>
            <p className="hint">{explanation}</p>
            {available && connection.ready !== null && (
              <p className="hint">
                {connection.ready
                  ? "The phone app’s player is ready."
                  : "Open Melodelli on your phone to make the player ready."}
              </p>
            )}
            {available && connection.localTracks !== null && (
              <p className="hint">
                {connection.localTracks === 0
                  ? "No indexed files loaded by the car browser yet."
                  : `${connection.localTracks} indexed local ${connection.localTracks === 1 ? "track" : "tracks"}.`}
              </p>
            )}
          </div>
        </div>

        <button type="button" className="autoplay-toggle settings-toggle" disabled>
          <span className="track-text">
            <span className="track-title">Detect Bluetooth car audio</span>
            <span className="hint">
              Automatic Bluetooth car detection is not supported in this build.
            </span>
          </span>
          <span className="switch" aria-hidden="true" />
        </button>
        <button type="button" className="autoplay-toggle settings-toggle" disabled>
          <span className="track-text">
            <span className="track-title">Manual car mode</span>
            <span className="hint">Manual car mode is not supported in this build.</span>
          </span>
          <span className="switch" aria-hidden="true" />
        </button>
      </section>

      <section className="sound-section" aria-labelledby="car-playback-title">
        <h3 id="car-playback-title" className="sound-label">
          Playback
        </h3>
        <div className="car-profile">
          <div className="track-title">Sound in the car</div>
          <p className="hint">
            Automatic car sound profiles and restoring your usual sound are not supported in this
            build.
          </p>
          <fieldset className="sound-chips" aria-label="Sound in the car" disabled>
            {SOUND_PROFILES.map((name) => (
              <button key={name} type="button">
                {name}
              </button>
            ))}
          </fieldset>
        </div>
        <button type="button" className="autoplay-toggle settings-toggle" disabled>
          <span className="track-text">
            <span className="track-title">Resume playback in the car</span>
            <span className="hint">
              Automatic resume on car connection is not supported in this build.
            </span>
          </span>
          <span className="switch" aria-hidden="true" />
        </button>
      </section>

      <section className="sound-section" aria-labelledby="android-auto-title">
        <h3 id="android-auto-title" className="sound-label">
          Android Auto
        </h3>
        <p className="hint car-auto-help">
          {available
            ? "While parked, check the Android Auto launcher on your phone. Melodelli must be open and its player ready for supported local-library controls to work. A car or official head-unit simulator is needed to verify the connection."
            : "Android Auto launcher and playback support are unavailable. Car settings alone do not enable Android Auto."}
        </p>
      </section>
    </div>
  );
}
