import type { Track } from "@melodelli/core";
import { type DragEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { artistNames } from "../format";
import { type QueueEntry, queueView } from "../player/player";
import type { Player } from "../player/usePlayer";
import { Cover } from "./Cover";
import { useDrawnRows } from "./drawnRows";
import { CloseIcon, GripIcon, NotForMeIcon } from "./Icons";
import "./suggestions.css";
import "./queueWorkspace.css";

type Props = { player: Player; onClose: () => void };

/** Match the fixed row height, row margin and flex gap in styles.css. */
const ROW_HEIGHT = 60;
const ROW_MARGIN = 6;
const ROW_GAP = 4;
const ROW_PITCH = ROW_HEIGHT + ROW_MARGIN + ROW_GAP;

export function QueuePanel({ player, onClose }: Props) {
  const { state, dispatch } = player;
  const { now, fromYou, suggested } = useMemo(() => queueView(state), [state]);
  const autoplay = state.queue.autoplay;
  const rows = useRef<HTMLDivElement>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [dropAfter, setDropAfter] = useState(false);
  const draggingRow =
    dragIndex === null ? -1 : fromYou.findIndex((entry) => entry.index === dragIndex);
  const pieces = useDrawnRows(rows, fromYou.length, ROW_PITCH, [draggingRow]);

  const play = (entry: QueueEntry) => () => dispatch({ type: "jumpTo", index: entry.index });

  const onDragStart = (index: number) => (e: DragEvent<HTMLDivElement>) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(index));
  };

  const onDragOver = (index: number) => (e: DragEvent<HTMLDivElement>) => {
    if (dragIndex === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const r = e.currentTarget.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    if (overIndex !== index || dropAfter !== after) {
      setOverIndex(index);
      setDropAfter(after);
    }
  };

  const onDrop = (targetIndex: number) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== targetIndex) {
      let to = targetIndex;
      if (dropAfter && dragIndex > targetIndex) to = targetIndex + 1;
      else if (!dropAfter && dragIndex < targetIndex) to = targetIndex - 1;
      if (to !== dragIndex) {
        dispatch({ type: "move", from: dragIndex, to });
      }
    }
    setDragIndex(null);
    setOverIndex(null);
  };

  const onDragEnd = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  const rowClass = (index: number) => {
    if (dragIndex === index) return "qrow qrow-dragging";
    if (overIndex === index && dragIndex !== null && dragIndex !== index) {
      return dropAfter ? "qrow qrow-drop-after" : "qrow qrow-drop-before";
    }
    return "qrow";
  };

  return (
    <aside className="queue panel scroll" aria-labelledby="queue-heading">
      <div className="queue-head">
        <h2 id="queue-heading">Up next</h2>
        <button type="button" className="icon-btn" aria-label="Close queue" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>

      {now ? (
        <>
          <h3 className="queue-label">Now playing</h3>
          <div className="qrow qrow-now" aria-current="true">
            <span className="qrow-main">
              <TrackText track={now} active />
            </span>
          </div>
        </>
      ) : (
        <p className="queue-empty">
          <span>Nothing playing yet</span>
          <span className="muted">Search for a song to start.</span>
        </p>
      )}

      {fromYou.length > 0 && (
        <>
          <h3 className="queue-label">Next from you</h3>
          <div ref={rows} className="queue-rows">
            {pieces.map((piece) => {
              if ("gap" in piece) {
                const height = piece.gap * ROW_PITCH - ROW_GAP;
                return <div key={`gap ${piece.before}`} style={{ height }} />;
              }
              const entry = fromYou[piece.row] as QueueEntry;
              return (
                <Row
                  key={entry.index}
                  at={piece.row}
                  entry={entry}
                  className={rowClass(entry.index)}
                  onPlay={play(entry)}
                  onDragStart={onDragStart(entry.index)}
                  onDragOver={onDragOver(entry.index)}
                  onDrop={onDrop(entry.index)}
                  onDragEnd={onDragEnd}
                >
                  <button
                    type="button"
                    className="icon-btn row-action"
                    aria-label={`Remove ${entry.track.title} from the queue`}
                    onClick={() => dispatch({ type: "remove", index: entry.index })}
                  >
                    <CloseIcon />
                  </button>
                  <span className="qrow-grip" aria-hidden="true" title="Drag to reorder">
                    <GripIcon />
                  </span>
                </Row>
              );
            })}
          </div>
        </>
      )}

      <button
        type="button"
        className="autoplay-toggle"
        aria-pressed={autoplay}
        onClick={() => dispatch({ type: "autoplay", on: !autoplay })}
      >
        <span className="track-text">
          <span className="queue-label-text">Autoplay</span>
          <span className="hint">Similar songs when your queue ends</span>
        </span>
        <span className="switch" />
      </button>
      {autoplay &&
        suggested.map((entry) => (
          <Row
            key={entry.index}
            entry={entry}
            className={rowClass(entry.index)}
            onPlay={play(entry)}
            onDragStart={onDragStart(entry.index)}
            onDragOver={onDragOver(entry.index)}
            onDrop={onDrop(entry.index)}
            onDragEnd={onDragEnd}
          >
            <button
              type="button"
              className="icon-btn row-action"
              aria-label={`Not for me: ${entry.track.title}`}
              title="Not for me"
              onClick={() => player.notForMe(entry)}
            >
              <NotForMeIcon />
            </button>
            <span className="qrow-grip" aria-hidden="true" title="Drag to reorder">
              <GripIcon />
            </span>
          </Row>
        ))}
    </aside>
  );
}

function Row({
  entry,
  at,
  className,
  onPlay,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  children,
}: {
  entry: QueueEntry;
  at?: number;
  className: string;
  onPlay: () => void;
  onDragStart: (e: DragEvent<HTMLDivElement>) => void;
  onDragOver: (e: DragEvent<HTMLDivElement>) => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  children?: ReactNode;
}) {
  const { track } = entry;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: draggable queue row; its inner button handles click/keyboard playback
    <div
      className={className}
      data-row={at}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className="qrow-main"
        aria-label={`Play ${track.title} by ${artistNames(track)}`}
        onClick={onPlay}
      >
        <TrackText track={track} why={entry.why} />
      </button>
      {children}
    </div>
  );
}

type TextProps = { track: Track; active?: boolean; why?: string };

function TrackText({ track, active = false, why = "" }: TextProps) {
  const titleRef = useRef<HTMLSpanElement>(null);
  const [tooltip, setTooltip] = useState<{ left: number; top: number; above: boolean } | null>(
    null,
  );
  useEffect(() => {
    const title = titleRef.current;
    const trigger = title?.closest<HTMLElement>(".qrow-main");
    if (!title || !trigger) return;
    const desktop = window.matchMedia("(min-width: 901px)");
    const show = () => {
      if (!desktop.matches || title.scrollWidth <= title.clientWidth + 1) return;
      const rect = title.getBoundingClientRect();
      const above = window.innerHeight - rect.bottom < 130;
      setTooltip({
        left: Math.max(12, Math.min(rect.left, window.innerWidth - 322)),
        top: above ? rect.top - 8 : rect.bottom + 8,
        above,
      });
    };
    const hide = () => setTooltip(null);
    const adjustFocus = () => {
      if (active && desktop.matches && title.scrollWidth > title.clientWidth + 1)
        trigger.tabIndex = 0;
      else if (active) trigger.removeAttribute("tabindex");
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    adjustFocus();
    const observer = new ResizeObserver(adjustFocus);
    observer.observe(title);
    trigger.addEventListener("mouseenter", show);
    trigger.addEventListener("mouseleave", hide);
    trigger.addEventListener("focusin", show);
    trigger.addEventListener("focusout", hide);
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", onEscape);
    return () => {
      observer.disconnect();
      trigger.removeEventListener("mouseenter", show);
      trigger.removeEventListener("mouseleave", hide);
      trigger.removeEventListener("focusin", show);
      trigger.removeEventListener("focusout", hide);
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", onEscape);
      if (active) trigger.removeAttribute("tabindex");
    };
  }, [active]);

  return (
    <>
      <Cover src={track.artworkUrl} seed={track.id} size={44} radius={8} />
      <span className="track-text">
        <span ref={titleRef} className={`track-title ellipsis${active ? " active" : ""}`}>
          {track.title}
        </span>
        <span className="track-artist ellipsis">{artistNames(track)}</span>
        {why && <span className="why ellipsis">{why}</span>}
      </span>
      {tooltip &&
        createPortal(
          <span
            className="queue-title-tooltip"
            aria-hidden="true"
            style={{
              left: tooltip.left,
              top: tooltip.top,
              transform: tooltip.above ? "translateY(-100%)" : undefined,
            }}
          >
            {track.title}
            <small>{artistNames(track)}</small>
          </span>,
          document.body,
        )}
    </>
  );
}
