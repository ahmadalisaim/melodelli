import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

type Place = { left: number; top?: number; bottom?: number; maxHeight: number };

type Props = {
  /** The button's accessible name. */
  label: string;
  className: string;
  /** What the button shows. */
  icon: ReactNode;
  /** The menu's accessible name. */
  menuLabel: string;
  width: number;
  /** Line the menu up with the button's left edge, or its right edge. */
  align?: "start" | "end";
  /** For a screen that must put focus back on the button later, after a dialog. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** Gets `close`; pass false when the item moves focus somewhere itself. */
  children: (close: (refocus?: boolean) => void) => ReactNode;
};

const GAP = 6;
const EDGE = 8;
/** What the arrow keys move between. Left and Right move a slider. */
const ITEMS = '[role="menuitem"], [role="menuitemcheckbox"], input[type="range"]';

/**
 * A button that opens a small menu of actions. Arrow keys, Home and End move between items,
 * Escape or Tab closes and returns focus to the button, a click outside closes. The menu is
 * placed on the page body, so a scrolling panel never cuts it off and a draggable row never drags
 * it, and opens upwards when there is no room below.
 */
export function Menu(props: Props) {
  const { label, className, icon, menuLabel, width, align = "start", children } = props;
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [isSheet, setIsSheet] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 760px)").matches : false,
  );
  const [dragY, setDragY] = useState(0);
  const dragging = useRef(false);
  const startY = useRef(0);
  const startT = useRef(0);
  const ownButton = useRef<HTMLButtonElement>(null);
  const button = props.buttonRef ?? ownButton;
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const onChange = () => setIsSheet(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const close = (refocus = true) => {
    setOpen(false);
    setPlace(null);
    setDragY(0);
    if (refocus) button.current?.focus();
  };

  const onGrabDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!isSheet) return;
    dragging.current = true;
    startY.current = e.clientY;
    startT.current = performance.now();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onGrabMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragging.current) return;
    setDragY(Math.max(0, e.clientY - startY.current));
  };
  const onGrabUp = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    const dy = Math.max(0, e.clientY - startY.current);
    const dt = Math.max(1, performance.now() - startT.current);
    if (dy > 76 || (dy > 32 && dy / dt > 0.45)) close(false);
    else setDragY(0);
  };

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const left = Math.min(
      Math.max(EDGE, align === "end" ? r.right - width : r.left),
      window.innerWidth - width - EDGE,
    );
    const below = window.innerHeight - r.bottom - GAP - EDGE;
    const above = r.top - GAP - EDGE;
    const wanted = menu.current?.scrollHeight ?? 0;
    setPlace(
      below >= Math.min(wanted, 320) || below >= above
        ? { left, top: r.bottom + GAP, maxHeight: below }
        : { left, bottom: window.innerHeight - r.top + GAP, maxHeight: above },
    );
  }, [open, align, width, button]);

  // Only once it is placed: until then the menu is hidden, and what is hidden can't take the focus.
  const placed = place !== null;
  useEffect(() => {
    if (placed) menu.current?.querySelector<HTMLElement>(ITEMS)?.focus();
  }, [placed]);

  // `close` only sets state and reads refs, so the listeners need not change with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (menu.current?.contains(target) || button.current?.contains(target));
    const onPointer = (e: PointerEvent) => {
      if (!inside(e.target)) close(false);
    };
    const onScroll = (e: Event) => {
      if (!inside(e.target)) close(false);
    };
    const onResize = () => close(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      items[(i + items.length) % items.length]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          if (open) close(false);
          else setOpen(true);
        }}
      >
        {icon}
      </button>
      {open &&
        createPortal(
          <>
            {isSheet && (
              <div
                className="sheet-backdrop"
                aria-hidden="true"
                onClick={() => close(false)}
              />
            )}
            <div
              ref={menu}
              id={id}
              role="menu"
              aria-label={menuLabel}
              className={`menu scroll${isSheet ? " menu-sheet" : ""}`}
              style={
                isSheet
                  ? dragY > 0
                    ? { transform: `translateY(${dragY}px)`, transition: "none" }
                    : undefined
                  : {
                      width,
                      ...(place ?? { left: 0, top: 0, visibility: "hidden" }),
                    }
              }
              onKeyDown={onKeyDown}
            >
              {isSheet && (
                <div
                  className="sheet-grab"
                  onPointerDown={onGrabDown}
                  onPointerMove={onGrabMove}
                  onPointerUp={onGrabUp}
                  onPointerCancel={onGrabUp}
                >
                  <span className="sheet-pill" />
                </div>
              )}
              {children(close)}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
