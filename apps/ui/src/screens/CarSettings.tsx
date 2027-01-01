import { useState } from "react";
import { CarIcon } from "../components/Icons";
import { inAndroidApp } from "../platform";

const CAR_BLUETOOTH_KEY = "melodelli.car.bluetooth";
const CAR_MANUAL_KEY = "melodelli.car.manual";
const CAR_RESUME_KEY = "melodelli.car.resume";
const CAR_SOUND_KEY = "melodelli.car.sound";

const SOUND_PROFILES = ["Same as usual", "Warm & Full", "Vocal Boost", "Bass Lift", "Flat"];

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val === "1";
  } catch {
    return fallback;
  }
}

function saveBool(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

function loadSound(): string {
  try {
    return localStorage.getItem(CAR_SOUND_KEY) ?? "Same as usual";
  } catch {
    return "Same as usual";
  }
}

function saveSound(value: string) {
  try {
    localStorage.setItem(CAR_SOUND_KEY, value);
  } catch {
    // ignore storage errors
  }
}

export function CarSettings() {
  const [bluetoothCar, setBluetoothCar] = useState(() => loadBool(CAR_BLUETOOTH_KEY, true));
  const [manualCar, setManualCar] = useState(() => loadBool(CAR_MANUAL_KEY, false));
  const [resumePlayback, setResumePlayback] = useState(() => loadBool(CAR_RESUME_KEY, true));
  const [carSound, setCarSound] = useState(loadSound);

  const toggleBluetooth = () => {
    const next = !bluetoothCar;
    setBluetoothCar(next);
    saveBool(CAR_BLUETOOTH_KEY, next);
  };

  const toggleManual = () => {
    const next = !manualCar;
    setManualCar(next);
    saveBool(CAR_MANUAL_KEY, next);
  };

  const toggleResume = () => {
    const next = !resumePlayback;
    setResumePlayback(next);
    saveBool(CAR_RESUME_KEY, next);
  };

  const pickSound = (profile: string) => {
    setCarSound(profile);
    saveSound(profile);
  };

  return (
    <>
      <section className="sound-section" aria-labelledby="car-mode-title">
        <h3 id="car-mode-title" className="sound-label">
          Car mode
        </h3>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "14px 16px",
            borderRadius: 12,
            background: "var(--surface)",
            border: "1px solid var(--line)",
            marginTop: 8,
          }}
        >
          <span
            style={{
              width: 38,
              height: 38,
              borderRadius: "50%",
              display: "grid",
              placeItems: "center",
              background: manualCar
                ? "color-mix(in srgb, var(--pink) 22%, transparent)"
                : "var(--hover)",
              color: manualCar ? "var(--pink)" : "var(--text)",
              flexShrink: 0,
            }}
          >
            <CarIcon />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 650, fontSize: 15 }}>
              {manualCar ? "Manual car mode active" : "No car detected"}
            </div>
            <div className="hint" style={{ marginTop: 2 }}>
              Android Auto connects automatically.
            </div>
          </div>
        </div>

        {inAndroidApp && (
          <button
            type="button"
            className="autoplay-toggle settings-toggle"
            aria-pressed={bluetoothCar}
            onClick={toggleBluetooth}
          >
            <span className="track-text">
              <span className="track-title">Detect Bluetooth car audio</span>
              <span className="hint">
                Only devices identified as car kits. Nearby devices access may be required.
              </span>
            </span>
            <span className="switch" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          className="autoplay-toggle settings-toggle"
          aria-pressed={manualCar}
          onClick={toggleManual}
        >
          <span className="track-text">
            <span className="track-title">Manual car mode</span>
            <span className="hint">Use car settings until switched off or the app restarts.</span>
          </span>
          <span className="switch" aria-hidden="true" />
        </button>
      </section>

      <section className="sound-section" aria-labelledby="car-playback-title">
        <h3 id="car-playback-title" className="sound-label">
          Playback
        </h3>
        <div style={{ marginTop: 8 }}>
          <div className="track-title" style={{ fontSize: 14, marginBottom: 4 }}>
            Sound in the car
          </div>
          <p className="hint" style={{ marginBottom: 10 }}>
            Switches with the car, and back when you leave.
          </p>
          <fieldset className="sound-chips" aria-label="Sound in the car">
            {SOUND_PROFILES.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={carSound === name}
                onClick={() => pickSound(name)}
              >
                {name}
              </button>
            ))}
          </fieldset>
        </div>

        <button
          type="button"
          className="autoplay-toggle settings-toggle"
          aria-pressed={resumePlayback}
          onClick={toggleResume}
          style={{ marginTop: 12 }}
        >
          <span className="track-text">
            <span className="track-title">Resume playback in the car</span>
            <span className="hint">Starts the last song when the car connects.</span>
          </span>
          <span className="switch" aria-hidden="true" />
        </button>
      </section>

      <section className="sound-section" aria-labelledby="android-auto-title">
        <h3 id="android-auto-title" className="sound-label">
          Android Auto
        </h3>
        <p className="hint" style={{ marginTop: 6, lineHeight: 1.55 }}>
          While parked, open Android Auto settings on your phone. Choose Customise launcher and
          select Melodelli. If your car only supports audio, use Bluetooth or manual car mode.
        </p>
      </section>
    </>
  );
}
