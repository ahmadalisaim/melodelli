/**
 * Enables touch-like click-and-drag scrolling with momentum/inertia across scrollable containers.
 * Only activates for the primary mouse button and ignores form inputs / range sliders.
 */
export function enableDragScroll(): void {
  const THRESHOLD = 6;
  const MIN_FLING_V = 0.08; // px / ms
  const STOP_V = 0.02; // px / ms
  const FRICTION = 0.94; // per 16ms frame

  let active = false;
  let dragging = false;
  let suppressClick = false;
  let lockedAxis: "x" | "y" | null = null;
  let targetY: HTMLElement | null = null;
  let targetX: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let startScrollLeft = 0;
  let startScrollTop = 0;
  let samples: { t: number; x: number; y: number }[] = [];
  let rafId = 0;

  const stopFling = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const isScrollableY = (el: HTMLElement) => {
    const oy = getComputedStyle(el).overflowY;
    return (oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 2;
  };
  const isScrollableX = (el: HTMLElement) => {
    const ox = getComputedStyle(el).overflowX;
    return (ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2;
  };

  const findScrollable = (from: Element | null, axis: "x" | "y"): HTMLElement | null => {
    let cur = from;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (cur instanceof HTMLElement) {
        if (axis === "y" && isScrollableY(cur)) return cur;
        if (axis === "x" && isScrollableX(cur)) return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const ignoreTarget = (el: Element | null): boolean => {
    if (!el) return true;
    return Boolean(
      el.closest('input, textarea, select, [contenteditable="true"], [data-no-drag-scroll]'),
    );
  };

  const startFling = (elX: HTMLElement | null, elY: HTMLElement | null, vx: number, vy: number) => {
    let velX = vx;
    let velY = vy;
    let prevT = performance.now();
    const step = (now: number) => {
      const dt = Math.min(32, Math.max(1, now - prevT));
      prevT = now;
      const decay = FRICTION ** (dt / 16);
      let moved = false;

      if (elX && Math.abs(velX) > STOP_V) {
        const before = elX.scrollLeft;
        elX.scrollLeft -= velX * dt;
        if (elX.scrollLeft !== before) moved = true;
        else velX = 0;
        velX *= decay;
      } else {
        velX = 0;
      }

      if (elY && Math.abs(velY) > STOP_V) {
        const before = elY.scrollTop;
        elY.scrollTop -= velY * dt;
        if (elY.scrollTop !== before) moved = true;
        else velY = 0;
        velY *= decay;
      } else {
        velY = 0;
      }

      if (moved && (Math.abs(velX) > STOP_V || Math.abs(velY) > STOP_V)) {
        rafId = requestAnimationFrame(step);
      } else {
        rafId = 0;
      }
    };
    rafId = requestAnimationFrame(step);
  };

  window.addEventListener(
    "pointerdown",
    (e) => {
      stopFling();
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      const el = e.target as Element | null;
      if (ignoreTarget(el)) return;
      const sy = findScrollable(el, "y");
      const sx = findScrollable(el, "x");
      if (!sy && !sx) return;
      active = true;
      dragging = false;
      lockedAxis = null;
      targetY = sy;
      targetX = sx;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
      startScrollTop = sy?.scrollTop ?? 0;
      startScrollLeft = sx?.scrollLeft ?? 0;
      samples = [{ t: performance.now(), x: e.clientX, y: e.clientY }];
    },
    { passive: true },
  );

  window.addEventListener(
    "pointermove",
    (e) => {
      if (!active) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) > THRESHOLD) {
        dragging = true;
        document.body.style.userSelect = "none";
        if (targetX && targetY) {
          lockedAxis = Math.abs(dx) >= Math.abs(dy) * 1.1 ? "x" : "y";
        } else {
          lockedAxis = targetX ? "x" : "y";
        }
      }
      if (!dragging) return;
      lastX = e.clientX;
      lastY = e.clientY;
      const now = performance.now();
      samples.push({ t: now, x: lastX, y: lastY });
      const cutoff = now - 100;
      while (samples.length > 2 && (samples[0]?.t ?? 0) < cutoff) samples.shift();

      if (targetX && lockedAxis !== "y") targetX.scrollLeft = startScrollLeft - dx;
      if (targetY && lockedAxis !== "x") targetY.scrollTop = startScrollTop - dy;
    },
    { passive: true },
  );

  const end = () => {
    if (!active) return;
    if (dragging) {
      suppressClick = true;
      window.setTimeout(() => {
        suppressClick = false;
      }, 60);
      document.body.style.userSelect = "";

      const now = performance.now();
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (first && last && last.t - first.t >= 8 && now - last.t < 80) {
        const dt = last.t - first.t;
        const vx = lockedAxis === "y" ? 0 : (last.x - first.x) / dt;
        const vy = lockedAxis === "x" ? 0 : (last.y - first.y) / dt;
        if (Math.hypot(vx, vy) > MIN_FLING_V) {
          // Slightly boost feel to match native mobile touch fling deceleration.
          startFling(
            lockedAxis === "y" ? null : targetX,
            lockedAxis === "x" ? null : targetY,
            vx * 1.15,
            vy * 1.15,
          );
        }
      }
    }
    active = false;
    dragging = false;
    lockedAxis = null;
    targetY = null;
    targetX = null;
    samples = [];
  };

  window.addEventListener("pointerup", end, { passive: true });
  window.addEventListener("pointercancel", end, { passive: true });
  window.addEventListener("wheel", stopFling, { passive: true });
  window.addEventListener("blur", end);

  window.addEventListener(
    "click",
    (e) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
      }
    },
    { capture: true },
  );
}
