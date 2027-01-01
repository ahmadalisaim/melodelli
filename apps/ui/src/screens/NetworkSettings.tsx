import { useState } from "react";
import { resolveDoh } from "../api";
import { useNavigation } from "../route";

type DnsProvider = "system" | "cloudflare" | "google";

const DNS_KEY = "melodelli.dnsProvider";
const PROXY_KEY = "melodelli.proxyUrl";

const DNS_OPTIONS: { id: DnsProvider; name: string }[] = [
  { id: "system", name: "System" },
  { id: "cloudflare", name: "Cloudflare" },
  { id: "google", name: "Google" },
];

function loadDns(): DnsProvider {
  try {
    const val = localStorage.getItem(DNS_KEY);
    return val === "cloudflare" || val === "google" ? val : "system";
  } catch {
    return "system";
  }
}

function loadProxy(): string {
  try {
    return localStorage.getItem(PROXY_KEY) ?? "";
  } catch {
    return "";
  }
}

export function NetworkSettings() {
  const navigation = useNavigation();
  const [dns, setDns] = useState<DnsProvider>(loadDns);
  const [proxy, setProxy] = useState<string>(loadProxy);
  const [dohMsg, setDohMsg] = useState<string | null>(null);
  const [proxyMsg, setProxyMsg] = useState<string | null>(null);

  const pickDns = (next: DnsProvider) => {
    setDns(next);
    try {
      localStorage.setItem(DNS_KEY, next);
    } catch {
      // ignore
    }
    setDohMsg(null);
  };

  const onTestDns = async () => {
    if (dns === "system") {
      setDohMsg("Using device default system DNS.");
      return;
    }
    setDohMsg(`Testing ${dns === "cloudflare" ? "Cloudflare" : "Google"} DoH…`);
    try {
      const res = await resolveDoh("www.youtube.com", "A");
      const first = res.addresses[0] ?? "no records";
      const provider = res.provider.includes("cloudflare") ? "Cloudflare" : "Google";
      setDohMsg(`Resolved via ${provider}: ${first}`);
    } catch {
      setDohMsg("DNS-over-HTTPS check failed.");
    }
  };

  const onSaveProxy = () => {
    const trimmed = proxy.trim();
    try {
      if (trimmed) localStorage.setItem(PROXY_KEY, trimmed);
      else localStorage.removeItem(PROXY_KEY);
      setProxyMsg(trimmed ? "Proxy saved." : "Proxy turned off.");
    } catch {
      setProxyMsg("Could not save proxy setting.");
    }
  };

  return (
    <>
      <section className="sound-section" aria-labelledby="dns-title">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span className="track-text">
            <h3 id="dns-title" className="sound-label">
              DNS
            </h3>
            <span className="hint">
              Applies to new lookups. DoH shares public hostnames with the selected provider. Local
              names use device DNS.
            </span>
          </span>
          <fieldset className="sound-chips" aria-labelledby="dns-title">
            {DNS_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={dns === opt.id}
                onClick={() => pickDns(opt.id)}
              >
                {opt.name}
              </button>
            ))}
          </fieldset>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10 }}>
          <button type="button" className="setting-btn" onClick={() => void onTestDns()}>
            Test DNS
          </button>
          {dohMsg && <span className="hint">{dohMsg}</span>}
        </div>
      </section>

      <section className="sound-section" aria-labelledby="proxy-title">
        <h3 id="proxy-title" className="sound-label">
          Proxy
        </h3>
        <p className="hint">{proxy.trim() ? `Active: ${proxy.trim()}` : "Off"}</p>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="text"
            className="setting-input"
            placeholder="http://127.0.0.1:7890"
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
          />
          <button type="button" className="setting-btn" onClick={onSaveProxy}>
            {proxy.trim() ? "Save proxy" : "Turn off"}
          </button>
        </div>
        {proxyMsg && <p className="hint">{proxyMsg}</p>}
      </section>

      <section className="sound-section" aria-labelledby="server-title">
        <div className="settings-row" style={{ borderTop: 0, padding: 0 }}>
          <span className="track-text">
            <h3 id="server-title" className="sound-label">
              Personal server
            </h3>
            <span className="hint">Connect Navidrome or any Subsonic server for lossless play</span>
          </span>
          <button
            type="button"
            className="setting-btn"
            onClick={() => navigation.open({ name: "server" })}
          >
            Configure
          </button>
        </div>
      </section>
    </>
  );
}
