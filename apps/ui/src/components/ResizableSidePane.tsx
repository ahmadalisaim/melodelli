import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { CloseIcon } from "./Icons";
import "./queueWorkspace.css";

const MIN_WIDTH = 240;
const MAX_WIDTH = 560;
// Reserve the main panel and its vertical scrollbar.
const MIN_MAIN_WIDTH = 376;
const STEP = 16;

export function ResizableSidePane({
  width,
  onResize,
  children,
  drawer,
  onClose,
}: {
  width: number;
  onResize: (width: number) => void;
  children: ReactNode;
  drawer: boolean;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const [maximum, setMaximum] = useState(MAX_WIDTH);

  useLayoutEffect(() => {
    const shell = panel.current?.parentElement;
    const sidebar = shell?.querySelector(".sidebar");
    if (!shell || !sidebar) return;
    const measure = () => {
      if (!panel.current?.getClientRects().length) return;
      const gap = Number.parseFloat(getComputedStyle(shell).columnGap) || 0;
      const available = shell.clientWidth - sidebar.getBoundingClientRect().width - 2 * gap;
      setMaximum(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(available - MIN_MAIN_WIDTH))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    observer.observe(sidebar);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (drawer) closeButton.current?.focus();
  }, [drawer]);

  const closeDrawer = () => {
    onClose();
    document.querySelector<HTMLElement>('button[aria-label="Queue"]')?.focus();
  };

  if (drawer) {
    return (
      <div className="side-pane-layout queue-drawer" ref={panel}>
        <aside className="side-pane panel" id="desktop-side-pane" aria-label="Queue drawer">
          <button
            className="icon-btn queue-drawer-close"
            type="button"
            ref={closeButton}
            aria-label="Close queue drawer"
            onClick={closeDrawer}
          >
            <CloseIcon />
          </button>
          {children}
        </aside>
      </div>
    );
  }

  const clamp = (value: number) => Math.min(maximum, Math.max(MIN_WIDTH, Math.round(value)));
  const actual = clamp(width);

  return (
    <div className="side-pane-layout" ref={panel} style={{ width: actual }}>
      {/* biome-ignore lint/a11y/useSemanticElements: This is a focusable, adjustable ARIA window splitter, not a thematic break. */}
      <div
        className="side-pane-resize"
        role="separator"
        tabIndex={0}
        aria-label="Resize Up next and Lyrics panel"
        aria-controls="desktop-side-pane"
        aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={maximum}
        aria-valuenow={actual}
        aria-valuetext={`${actual} pixels`}
        title="Drag to resize, or use Left/Right arrow keys"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointerId: event.pointerId, x: event.clientX, width: actual };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start || start.pointerId !== event.pointerId) return;
          onResize(clamp(start.width + start.x - event.clientX));
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(event) => {
          let next: number;
          switch (event.key) {
            case "ArrowLeft":
              next = actual + STEP;
              break;
            case "ArrowRight":
              next = actual - STEP;
              break;
            case "Home":
              next = MIN_WIDTH;
              break;
            case "End":
              next = maximum;
              break;
            default:
              return;
          }
          event.preventDefault();
          onResize(clamp(next));
        }}
      />
      <aside className="side-pane panel" id="desktop-side-pane">
        {children}
      </aside>
    </div>
  );
}
