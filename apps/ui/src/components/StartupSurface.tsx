import { Logo } from "./Icons";
import { TitleBar } from "./TitleBar";
import "./startupSurface.css";

/** While the initial taste request decides onboarding, show no user-specific content or controls. */
export function StartupSurface() {
  return (
    <div className="startup-frame">
      <TitleBar track={null} />
      <div className="startup-layout">
        <aside className="startup-rail">
          <Logo />
          <div className="startup-rail-lines" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
        </aside>
        <main className="startup-workspace">
          <div className="startup-search-placeholder" aria-hidden="true" />
          <div className="startup-message" role="status">
            <h1>Getting Melodelli ready</h1>
            <p>Checking your listening setup…</p>
          </div>
          <div className="startup-card-grid" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
        </main>
        <aside className="startup-side" aria-hidden="true">
          <div className="startup-side-heading" />
          <div className="startup-side-placeholder" />
          <div className="startup-side-placeholder" />
          <div className="startup-side-placeholder" />
        </aside>
      </div>
      <div className="startup-footer" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
