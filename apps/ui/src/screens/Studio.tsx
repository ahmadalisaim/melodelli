import type { AutoEqHeadphone, CustomSoundPreset } from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { getAutoEqCurve, saveAppSettings, searchAutoEq } from "../api";
import {
  BANDS,
  MAX_EQ_DB,
  MOODS,
  type Mood,
  PRESETS,
  type Preset,
  parseApoEq,
  presetOf,
  type SoundSettings,
} from "../player/sound";
import { setSound, useSound } from "../player/soundStore";
import type { Player } from "../player/usePlayer";
import { queries } from "../queries";

const MOOD_LABELS: Record<Mood, string> = {
  original: "Original",
  slowed: "Slowed",
  nightcore: "Nightcore",
  "8d": "8D Audio",
  sing: "Sing (Vocal Cut)",
  concert: "Concert Hall",
  vinyl: "Vinyl Warm",
  club: "Club Bass",
};

const fmtHz = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

type Props = {
  player: Player;
  notify: (message: string) => void;
};

export function StudioScreen({ player, notify }: Props) {
  const qc = useQueryClient();
  const sound = useSound();
  const settings = useQuery(queries.appSettings());
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Undo / redo history for graphic EQ + tone/space tweaks.
  const [undoStack, setUndoStack] = useState<SoundSettings[]>([]);
  const [redoStack, setRedoStack] = useState<SoundSettings[]>([]);
  const [presetName, setPresetName] = useState("");
  const [eqQuery, setEqQuery] = useState("");
  const [eqHits, setEqHits] = useState<AutoEqHeadphone[]>([]);
  const [eqLoading, setEqLoading] = useState(false);

  const commit = (change: Partial<SoundSettings>) => {
    setUndoStack((prev) => [...prev.slice(-39), sound]);
    setRedoStack([]);
    setSound(change);
  };

  const undo = () => {
    const last = undoStack.at(-1);
    if (!last) return;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, sound]);
    setSound(last);
  };

  const redo = () => {
    const next = redoStack.at(-1);
    if (!next) return;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, sound]);
    setSound(next);
  };

  // Live 64-band FFT spectrum visualizer behind the EQ.
  useEffect(() => {
    let raf = 0;
    const bins = new Uint8Array(new ArrayBuffer(64));
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);
          const hasData = player.audio.getFrequencyData(bins);
          const barW = w / bins.length;
          for (let i = 0; i < bins.length; i++) {
            const v = hasData ? (bins[i] ?? 0) / 255 : 0.04;
            const barH = Math.max(2, v * h * 0.9);
            ctx.fillStyle = `rgba(255,255,255,${0.08 + v * 0.28})`;
            ctx.fillRect(i * barW + 1, h - barH, Math.max(1, barW - 2), barH);
          }
          // Draw active EQ curve overlay.
          ctx.beginPath();
          ctx.strokeStyle = "rgba(255,255,255,0.85)";
          ctx.lineWidth = 2;
          sound.eq.forEach((db, idx) => {
            const x = ((idx + 0.5) / sound.eq.length) * w;
            const y = h / 2 - (db / MAX_EQ_DB) * (h * 0.42);
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [player.audio, sound.eq]);

  const activePreset = presetOf(sound.eq);

  const saveCustomPreset = async () => {
    const name = presetName.trim();
    if (!name || !settings.data) return;
    const preset: CustomSoundPreset = {
      id: `custom-${Date.now()}`,
      name,
      gains: [...sound.eq],
      bass: sound.bass,
      clarity: sound.clarity,
      warmth: sound.warmth,
      room: sound.room,
    };
    const next = {
      ...settings.data,
      customEqPresets: [...(settings.data.customEqPresets ?? []), preset],
    };
    await saveAppSettings(next);
    qc.setQueryData(["app-settings"], next);
    setPresetName("");
    notify(`Saved "${name}"`);
  };

  const applyCustomPreset = (p: CustomSoundPreset) => {
    commit({
      eq: p.gains.slice(0, BANDS.length),
      bass: p.bass ?? 0,
      clarity: p.clarity ?? 0,
      warmth: p.warmth ?? 0,
      room: p.room ?? 0,
    });
  };

  const deleteCustomPreset = async (id: string) => {
    if (!settings.data) return;
    const next = {
      ...settings.data,
      customEqPresets: (settings.data.customEqPresets ?? []).filter((p) => p.id !== id),
    };
    await saveAppSettings(next);
    qc.setQueryData(["app-settings"], next);
  };

  const doAutoEqSearch = async () => {
    if (!eqQuery.trim()) return;
    setEqLoading(true);
    try {
      setEqHits(await searchAutoEq(eqQuery.trim()));
    } catch {
      notify("Could not load AutoEq database");
    } finally {
      setEqLoading(false);
    }
  };

  const applyAutoEq = async (hp: AutoEqHeadphone) => {
    try {
      const curve = await getAutoEqCurve(hp.path, hp.name);
      commit({
        parametric: curve.bands.slice(0, 12),
        parametricPreampDb: curve.preampDb,
      });
      notify(`Applied AutoEq: ${hp.name}`);
    } catch {
      notify("Could not load that headphone profile");
    }
  };

  const onApoFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseApoEq(text);
    if (parsed.bands.length === 0) {
      notify("No Equalizer APO filter bands found in that file");
      return;
    }
    commit({ parametric: parsed.bands, parametricPreampDb: parsed.preampDb });
    notify(`Loaded ${parsed.bands.length} parametric bands`);
    e.target.value = "";
  };

  const chipStyle = (active: boolean) => ({
    padding: "6px 12px",
    borderRadius: 999,
    border: "1px solid var(--border, rgba(255,255,255,0.14))",
    background: active ? "var(--fg, #fff)" : "transparent",
    color: active ? "var(--bg, #111)" : "inherit",
    fontSize: 12.5,
    fontWeight: 600,
    cursor: "pointer",
  });

  return (
    <div className="screen" style={{ padding: "24px 28px 48px", display: "grid", gap: 26 }}>
      <header
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Audio Studio</h1>
          <p style={{ margin: "4px 0 0", opacity: 0.7, fontSize: 14 }}>
            10-band graphic EQ, AutoEq headphone corrections, tone &amp; space DSP, and moods
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={undo}
            disabled={undoStack.length === 0}
            style={chipStyle(false)}
          >
            Undo
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={redoStack.length === 0}
            style={chipStyle(false)}
          >
            Redo
          </button>
          <button
            type="button"
            onPointerDown={() => setSound({ bypass: true })}
            onPointerUp={() => setSound({ bypass: false })}
            onPointerLeave={() => sound.bypass && setSound({ bypass: false })}
            style={chipStyle(sound.bypass)}
          >
            {sound.bypass ? "Bypassing…" : "Hold to compare"}
          </button>
        </div>
      </header>

      {/* Graphic EQ + FFT Scope */}
      <section
        style={{
          padding: 18,
          borderRadius: 16,
          border: "1px solid var(--border, rgba(255,255,255,0.12))",
          background: "var(--surface, rgba(255,255,255,0.04))",
          display: "grid",
          gap: 16,
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {(Object.keys(PRESETS) as Preset[]).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => commit({ eq: PRESETS[name] })}
              style={chipStyle(activePreset === name)}
            >
              {name}
            </button>
          ))}
        </div>

        <canvas
          ref={canvasRef}
          width={640}
          height={120}
          style={{
            width: "100%",
            height: 120,
            borderRadius: 12,
            background: "rgba(0,0,0,0.35)",
            display: "block",
          }}
        />

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(10, minmax(0, 1fr))",
            gap: 8,
            alignItems: "center",
          }}
        >
          {BANDS.map((hz, i) => (
            <label
              key={hz}
              style={{
                display: "grid",
                justifyItems: "center",
                gap: 6,
                fontSize: 11.5,
                opacity: 0.9,
              }}
            >
              <span style={{ opacity: 0.7 }}>
                {(sound.eq[i] ?? 0) > 0 ? "+" : ""}
                {sound.eq[i] ?? 0}
              </span>
              <input
                type="range"
                min={-MAX_EQ_DB}
                max={MAX_EQ_DB}
                step={0.5}
                value={sound.eq[i] ?? 0}
                onChange={(e) => {
                  const next = [...sound.eq];
                  next[i] = Number(e.target.value);
                  commit({ eq: next });
                }}
                style={{
                  writingMode: "vertical-lr",
                  direction: "rtl",
                  height: 110,
                  cursor: "pointer",
                }}
              />
              <span>{fmtHz(hz)}</span>
            </label>
          ))}
        </div>

        {/* Custom "My Sounds" presets */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <input
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Save current curve as…"
            style={{
              padding: "6px 12px",
              borderRadius: 999,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "transparent",
              color: "inherit",
              fontSize: 12.5,
            }}
          />
          <button type="button" onClick={() => void saveCustomPreset()} style={chipStyle(false)}>
            Save preset
          </button>
          {(settings.data?.customEqPresets ?? []).map((p) => (
            <span key={p.id} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
              <button type="button" onClick={() => applyCustomPreset(p)} style={chipStyle(false)}>
                {p.name}
              </button>
              <button
                type="button"
                onClick={() => void deleteCustomPreset(p.id)}
                title="Delete preset"
                style={{
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  opacity: 0.6,
                  cursor: "pointer",
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </section>

      {/* Moods / Remixes */}
      <section style={{ display: "grid", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Moods &amp; remixes</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {MOODS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => commit({ mood: m })}
              style={chipStyle(sound.mood === m)}
            >
              {MOOD_LABELS[m]}
            </button>
          ))}
        </div>
      </section>

      {/* Tone, Space, Speed & Output */}
      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 14,
          padding: 18,
          borderRadius: 16,
          border: "1px solid var(--border, rgba(255,255,255,0.12))",
          background: "var(--surface, rgba(255,255,255,0.04))",
        }}
      >
        {(
          [
            ["Bass boost", "bass", 0, 1, 0.02],
            ["Clarity", "clarity", 0, 1, 0.02],
            ["Warmth (tube)", "warmth", 0, 1, 0.02],
            ["Room reverb", "room", 0, 1, 0.02],
            ["L/R balance", "balance", -1, 1, 0.05],
            ["Speed", "speed", 0.5, 2.0, 0.05],
          ] as const
        ).map(([label, key, min, max, step]) => (
          <label key={key} style={{ display: "grid", gap: 6, fontSize: 13 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>{label}</span>
              <span style={{ opacity: 0.65 }}>
                {key === "speed"
                  ? `${sound[key].toFixed(2)}×`
                  : key === "balance"
                    ? sound[key].toFixed(2)
                    : `${Math.round(sound[key] * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={sound[key]}
              onChange={(e) => commit({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5 }}>
          <input
            type="checkbox"
            checked={sound.mono}
            onChange={(e) => commit({ mono: e.target.checked })}
          />
          Mono mixdown
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5 }}>
          <input
            type="checkbox"
            checked={sound.preservePitch}
            onChange={(e) => commit({ preservePitch: e.target.checked })}
          />
          Preserve pitch with speed
        </label>
      </section>

      {/* Parametric EQ + AutoEq Headphone Picker */}
      <section
        style={{
          padding: 18,
          borderRadius: 16,
          border: "1px solid var(--border, rgba(255,255,255,0.12))",
          background: "var(--surface, rgba(255,255,255,0.04))",
          display: "grid",
          gap: 14,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Parametric EQ &amp; AutoEq Headphones</h2>
            <p style={{ margin: "2px 0 0", opacity: 0.65, fontSize: 12.5 }}>
              Search 8,800+ measured headphones or import an Equalizer APO .txt file
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ ...chipStyle(false), display: "inline-block" }}>
              Import .txt
              <input type="file" accept=".txt" onChange={(e) => void onApoFile(e)} hidden />
            </label>
            {sound.parametric.length > 0 && (
              <button
                type="button"
                onClick={() => commit({ parametric: [], parametricPreampDb: 0 })}
                style={chipStyle(false)}
              >
                Clear ({sound.parametric.length})
              </button>
            )}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={eqQuery}
            onChange={(e) => setEqQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void doAutoEqSearch()}
            placeholder="Search headphones (e.g. Sony WH-1000XM4, HD 600, AirPods Pro)…"
            style={{
              flex: 1,
              padding: "8px 12px",
              borderRadius: 10,
              border: "1px solid var(--border, rgba(255,255,255,0.14))",
              background: "transparent",
              color: "inherit",
            }}
          />
          <button
            type="button"
            onClick={() => void doAutoEqSearch()}
            disabled={eqLoading}
            style={chipStyle(true)}
          >
            {eqLoading ? "Searching…" : "Search"}
          </button>
        </div>

        {eqHits.length > 0 && (
          <div style={{ display: "grid", gap: 4, maxHeight: 220, overflowY: "auto" }}>
            {eqHits.map((hp) => (
              <button
                key={`${hp.path}-${hp.name}`}
                type="button"
                onClick={() => void applyAutoEq(hp)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "7px 10px",
                  borderRadius: 8,
                  border: "none",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ fontWeight: 550, fontSize: 13.5 }}>{hp.name}</span>
                <span style={{ opacity: 0.6, fontSize: 12 }}>{hp.source}</span>
              </button>
            ))}
          </div>
        )}

        {sound.parametric.length > 0 && (
          <div style={{ fontSize: 12, opacity: 0.75, display: "flex", flexWrap: "wrap", gap: 6 }}>
            {sound.parametric.map((b) => (
              <span
                key={`${b.kind}-${b.freq}-${b.gain}-${b.q}`}
                style={{
                  padding: "3px 8px",
                  borderRadius: 6,
                  background: "rgba(255,255,255,0.08)",
                }}
              >
                {b.kind.toUpperCase()} {Math.round(b.freq)}Hz {b.gain >= 0 ? "+" : ""}
                {b.gain.toFixed(1)}dB Q{b.q.toFixed(2)}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
