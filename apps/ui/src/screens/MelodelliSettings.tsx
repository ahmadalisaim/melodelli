import { useQuery } from "@tanstack/react-query";
import { InfoIcon } from "../components/Icons";
import { queries } from "../queries";
import "./melodelliSettings.css";

/** Brand and contributor identity, separate from the technical About screen. */
export function MelodelliSettings({ onAbout }: { onAbout: () => void }) {
  const about = useQuery(queries.about());
  return (
    <div className="melodelli-identity">
      <section className="melodelli-identity-card melodelli-brand-card" aria-label="App identity">
        <img src="/favicon.svg" alt="" width={96} height={96} />
        <h3>Melodelli</h3>
        <p className="muted" role="status">
          {about.data
            ? `Version ${about.data.version}`
            : about.isError
              ? "Version unavailable"
              : "Checking version…"}
        </p>
      </section>
      <section
        className="melodelli-identity-card melodelli-credit-card"
        aria-label="Design and development"
      >
        <p className="muted">Designed and developed by</p>
        <h3>Ahmad Ali Saim</h3>
      </section>
      <button type="button" className="melodelli-technical-link" onClick={onAbout}>
        <InfoIcon />
        <span>
          <strong>Technical details and license</strong>
          <small className="muted">Library folder, media helper and AGPL-3.0</small>
        </span>
        <span className="melodelli-chevron" aria-hidden="true">
          ›
        </span>
      </button>
      <p className="muted melodelli-identity-footer">© 2027 Ahmad Ali Saim</p>
    </div>
  );
}
