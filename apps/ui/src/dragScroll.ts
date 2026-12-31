/**
 * Enables touch-like click-and-drag scrolling with a mouse across scrollable containers.
 * Only activates for the primary mouse button and ignores form inputs / range sliders.
 */
export function enableDragScroll(): void {
  const THRESHOLD = 6;
  let active = false;
  let dragging = false;
  let suppressClick = false;
  let targetY: HTMLElement | null = null;
  let targetX: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  let startScrollLeft = 0;
  let startScrollTop = 0;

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

  window.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      const el = e.target as Element | null;
      if (ignoreTarget(el)) return;
      const sy = findScrollable(el, "y");
      const sx = findScrollable(el, "x");
      if (!sy && !sx) return;
      active = true;
      dragging = false;
      targetY = sy;
      targetX = sx;
      startX = e.clientX;
      startY = e.clientY;
      startScrollTop = sy?.scrollTop ?? 0;
      startScrollLeft = sx?.scrollLeft ?? 0;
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
      }
      if (!dragging) return;
      if (targetY) targetY.scrollTop = startScrollTop - dy;
      if (targetX) targetX.scrollLeft = startScrollLeft - dx;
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
    }
    active = false;
    dragging = false;
    targetY = null;
    targetX = null;
  };

  window.addEventListener("pointerup", end, { passive: true });
  window.addEventListener("pointercancel", end, { passive: true });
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
