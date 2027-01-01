import { isLocalId, type Track } from "@melodelli/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Cover } from "../components/Cover";
import { PlayIcon, PlusIcon, RetryIcon } from "../components/Icons";
import { PlaylistCover } from "../components/PlaylistCover";
import { artistNames, formatDuration } from "../format";
import {
  deleteSmartPlaylist,
  getSmartPlaylistPage,
  listSmartPlaylists,
  normalizedDraft,
  ruleSummary,
  SMART_DAYS,
  SMART_PLAYLISTS_KEY,
  SMART_RULE_DESCRIPTION,
  SMART_RULE_LABEL,
  type SmartDays,
  type SmartDraft,
  type SmartKind,
  type SmartPlaylist,
  SmartPlaylistError,
  saveSmartPlaylist,
} from "../library/smartPlaylists";
import type { Notify, Player } from "../player/usePlayer";
import { useNavigation } from "../route";
import "./smartPlaylists.css";

type Editor = { id: string | null; draft: SmartDraft };
type Results = {
  id: string;
  tracks: Track[];
  nextOffset: number | null;
  pending: boolean;
  error: string | null;
  failedOffset: number;
};
type Decision =
  | { kind: "edit"; id: string; draft: SmartDraft }
  | { kind: "delete"; playlist: SmartPlaylist };
const newDraft = (): SmartDraft => ({
  name: "",
  rule: { kind: "mostPlayed", days: 30, limit: 100 },
});

export type SmartLibraryControls = {
  items: SmartPlaylist[];
  choose: (trigger: HTMLElement) => void;
  open: (id: string) => void;
  panel: ReactNode;
};
export function SmartPlaylists({
  player,
  notify,
  normal,
  render,
  id: routeId,
}: {
  player: Player;
  notify: Notify;
  normal?: () => void;
  render?: (controls: SmartLibraryControls) => ReactNode;
  id?: string;
}) {
  const queryClient = useQueryClient();
  const navigation = useNavigation();
  const definitions = useQuery({
    queryKey: SMART_PLAYLISTS_KEY,
    queryFn: ({ signal }) => listSmartPlaylists(signal),
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [choice, setChoice] = useState(false);
  const choiceDialog = useRef<HTMLDialogElement>(null);
  const choiceFirst = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const editorForm = useRef<HTMLFormElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [revision, setRevision] = useState(0);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const resultRegion = useRef<HTMLElement>(null);
  const writing = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);

  useEffect(() => {
    const dialog = choiceDialog.current;
    if (!dialog) return;
    if (choice && !dialog.open) {
      dialog.showModal();
      choiceFirst.current?.focus();
    } else if (!choice && dialog.open) dialog.close();
  }, [choice]);
  const editorId = editor?.id ?? (editor ? "new" : null);
  useEffect(() => {
    if (editorId !== null) editorForm.current?.querySelector("input")?.focus();
  }, [editorId]);
  const restoreFocus = () => {
    if (trigger.current?.isConnected) trigger.current.focus();
  };
  const cancelChoice = () => {
    setChoice(false);
    choiceDialog.current?.close();
    restoreFocus();
  };
  const choose = (element: HTMLElement) => {
    trigger.current = element;
    setChoice(true);
  };
  const selected = definitions.data?.find((p) => p.id === routeId);
  const confirmedId =
    definitions.isFetchedAfterMount && definitions.isSuccess ? selected?.id : undefined;
  useEffect(() => {
    if (confirmedId) resultRegion.current?.focus();
  }, [confirmedId]);

  const closeResults = () => {
    controller.current?.abort();
    controller.current = null;
    setResults(null);
    restoreFocus();
  };
  const loadPage = useCallback(async (id: string, offset = 0) => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setResults((previous) => ({
      id,
      tracks: offset && previous?.id === id ? previous.tracks : [],
      nextOffset: null,
      pending: true,
      error: null,
      failedOffset: offset,
    }));
    try {
      const page = await getSmartPlaylistPage(id, offset, request.signal);
      if (request.signal.aborted || controller.current !== request || !mounted.current) return;
      setResults((previous) => {
        if (previous?.id !== id) return previous;
        const merged = offset ? [...previous.tracks, ...page.tracks] : page.tracks;
        const tracks = [...new Map(merged.map((track) => [track.id, track])).values()];
        return {
          id,
          tracks,
          nextOffset: page.nextOffset,
          pending: false,
          error: null,
          failedOffset: offset,
        };
      });
    } catch {
      if (request.signal.aborted || controller.current !== request || !mounted.current) return;
      setResults((previous) =>
        previous?.id === id
          ? { ...previous, pending: false, error: "Couldn't load the matching songs. Try again." }
          : previous,
      );
    }
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision requests fresh results after a successful rule edit
  useEffect(() => {
    if (confirmedId) void loadPage(confirmedId);
    return () => controller.current?.abort();
  }, [confirmedId, loadPage, revision]);

  const updateDefinition = async (draft: SmartDraft, id?: string) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setFormError(null);
    try {
      await queryClient.cancelQueries({ queryKey: SMART_PLAYLISTS_KEY, exact: true });
      const saved = await saveSmartPlaylist(draft, id);
      if (mounted.current) {
        await queryClient.cancelQueries({ queryKey: SMART_PLAYLISTS_KEY, exact: true });
      }
      if (mounted.current) {
        queryClient.setQueryData<SmartPlaylist[]>(SMART_PLAYLISTS_KEY, (old) =>
          id ? (old ?? []).map((p) => (p.id === id ? saved : p)) : [saved, ...(old ?? [])],
        );
      } else {
        void queryClient.invalidateQueries({ queryKey: SMART_PLAYLISTS_KEY, exact: true });
      }
      if (mounted.current) {
        if (id && routeId === id) setRevision((n) => n + 1);
        setEditor(null);
        restoreFocus();
      }
      notify(id ? "Smart playlist updated." : "Smart playlist created.");
    } catch {
      if (mounted.current) setFormError("Couldn't save the smart playlist. Try again.");
      else notify("Couldn't save the smart playlist.", "error");
    } finally {
      writing.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const remove = async (playlist: SmartPlaylist) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      await queryClient.cancelQueries({ queryKey: SMART_PLAYLISTS_KEY, exact: true });
      await deleteSmartPlaylist(playlist.id);
      if (mounted.current) {
        await queryClient.cancelQueries({ queryKey: SMART_PLAYLISTS_KEY, exact: true });
      }
      if (mounted.current) {
        queryClient.setQueryData<SmartPlaylist[]>(SMART_PLAYLISTS_KEY, (old) =>
          (old ?? []).filter((p) => p.id !== playlist.id),
        );
      } else {
        void queryClient.invalidateQueries({ queryKey: SMART_PLAYLISTS_KEY, exact: true });
      }
      if (mounted.current) {
        if (results?.id === playlist.id) closeResults();
        if (editor?.id === playlist.id) setEditor(null);
        if (routeId === playlist.id) navigation.replace({ name: "library" });
      }
      notify("Smart playlist deleted.");
    } catch {
      notify("Couldn't delete the smart playlist.", "error");
    } finally {
      writing.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || busy) return;
    try {
      const draft = normalizedDraft(editor.draft);
      if (editor.id) setDecision({ kind: "edit", id: editor.id, draft });
      else void updateDefinition(draft);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Check the form.");
    }
  };
  const changeDraft = (draft: SmartDraft) => {
    if (editor) setEditor({ ...editor, draft });
    setFormError(null);
  };
  const localTracks = results?.tracks.filter((track) => isLocalId(track.id)) ?? [];

  const open = (id: string) => navigation.open({ name: "smart-playlist", id });
  const edit = (playlist: SmartPlaylist) => {
    setEditor({ id: playlist.id, draft: { name: playlist.name, rule: { ...playlist.rule } } });
    setFormError(null);
  };
  const panel = (
    <>
      {definitions.isError && !choice && !editor && (
        <div className="smart-status" role="alert">
          <p>Smart playlists couldn't load. Normal playlists are unaffected.</p>
          <button
            type="button"
            className="chip-btn"
            disabled={definitions.isFetching}
            onClick={() => void definitions.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      {editor && (
        <form
          className={routeId ? "smart-editor smart-detail-editor" : "smart-editor"}
          ref={editorForm}
          aria-label={editor.id ? "Edit smart playlist" : "New smart playlist"}
          onSubmit={submit}
        >
          <h3>{editor.id ? "Edit smart playlist" : "New smart playlist"}</h3>
          <label>
            Name{" "}
            <input
              required
              maxLength={200}
              value={editor.draft.name}
              disabled={busy}
              onChange={(event) => changeDraft({ ...editor.draft, name: event.target.value })}
              placeholder="Evening favorites"
            />
          </label>
          <label>
            Rule{" "}
            <select
              value={editor.draft.rule.kind}
              disabled={busy}
              onChange={(event) =>
                changeDraft({
                  ...editor.draft,
                  rule: { ...editor.draft.rule, kind: event.target.value as SmartKind },
                })
              }
            >
              {Object.entries(SMART_RULE_LABEL).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p className="muted smart-rule-help">{SMART_RULE_DESCRIPTION[editor.draft.rule.kind]}</p>
          <div className="smart-fields">
            <label>
              Time period{" "}
              <select
                value={editor.draft.rule.days}
                disabled={busy}
                onChange={(event) =>
                  changeDraft({
                    ...editor.draft,
                    rule: { ...editor.draft.rule, days: Number(event.target.value) as SmartDays },
                  })
                }
              >
                {SMART_DAYS.map((days) => (
                  <option key={days} value={days}>
                    {days} days
                  </option>
                ))}
              </select>
            </label>
            <label>
              Maximum songs{" "}
              <input
                type="number"
                min={25}
                max={200}
                step={1}
                required
                value={Number.isNaN(editor.draft.rule.limit) ? "" : editor.draft.rule.limit}
                disabled={busy}
                onChange={(event) =>
                  changeDraft({
                    ...editor.draft,
                    rule: { ...editor.draft.rule, limit: event.target.valueAsNumber },
                  })
                }
              />
            </label>
          </div>
          {formError && (
            <p role="alert" className="smart-error">
              {formError}
            </p>
          )}
          <div className="smart-actions">
            <button
              type="button"
              className="chip-btn"
              disabled={busy}
              onClick={() => {
                setEditor(null);
                restoreFocus();
              }}
            >
              Cancel
            </button>
            <button type="submit" className="white-pill" disabled={busy}>
              {busy ? "Saving…" : editor.id ? "Save changes" : "Create smart playlist"}
            </button>
          </div>
        </form>
      )}
      {selected && confirmedId && results && (
        <section
          className="smart-results songs songs-compact"
          aria-label={`${selected.name} results`}
        >
          <h2 className="sr-only">Matching songs</h2>
          {results.pending && (
            <p role="status" className="muted">
              Loading matching songs…
            </p>
          )}
          {results.error && (
            <div className="smart-status" role="alert">
              <p>{results.error}</p>
              <button
                type="button"
                className="chip-btn"
                onClick={() => void loadPage(selected.id, results.failedOffset)}
              >
                Retry
              </button>
            </div>
          )}
          {!results.pending && !results.error && !results.tracks.length && (
            <p className="smart-empty muted">No songs match this rule yet.</p>
          )}
          {!!results.tracks.length && (
            <>
              <div className="smart-head">
                <p className="muted">
                  {results.tracks.length} songs shown
                  {results.nextOffset !== null ? " · More available" : ""}
                </p>
                {localTracks.length > 0 && (
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => player.play(localTracks, 0, true)}
                  >
                    <PlayIcon /> Play local shown songs
                  </button>
                )}
              </div>
              {localTracks.length < results.tracks.length && (
                <p className="muted smart-rule-help">
                  Nonlocal matches are shown as saved metadata. Local files can be played here.
                </p>
              )}
              <div className="song-grid song-head" aria-hidden="true">
                <span className="song-num">#</span>
                <span>Title</span>
                <span className="song-time">Time</span>
                <span />
              </div>
              <ol className="song-list smart-tracks">
                {results.tracks.map((track, index) => (
                  <li className="song-grid song-row smart-track" key={track.id}>
                    <span className="song-num">{index + 1}</span>
                    <span className="song-title">
                      <Cover
                        src=""
                        seed={track.id}
                        fallbackLabel={track.title}
                        size={40}
                        radius={4}
                      />
                      <span className="track-text">
                        <span className="track-title ellipsis" title={track.title}>
                          {track.title}
                        </span>
                        <span className="track-artist ellipsis">{artistNames(track)}</span>
                      </span>
                    </span>
                    <span className="song-time">{formatDuration(track.durationMs)}</span>
                    <span className="smart-result-tools">
                      {isLocalId(track.id) && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Play local ${track.title}`}
                          onClick={() => player.play([track], 0, true)}
                        >
                          <PlayIcon />
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
          {results.nextOffset !== null && !results.pending && !results.error && (
            <button
              type="button"
              className="chip-btn smart-load"
              onClick={() => void loadPage(selected.id, results.nextOffset ?? 0)}
            >
              Load more
            </button>
          )}
        </section>
      )}
      <ConfirmDialog
        open={decision !== null}
        title={decision?.kind === "delete" ? "Delete smart playlist?" : "Save updated rule?"}
        body={
          decision?.kind === "delete"
            ? `Delete “${decision.playlist.name}”? This removes the saved rule, not songs in your library.`
            : "Update this smart playlist definition? Songs and ordinary playlists stay unchanged."
        }
        confirmLabel={decision?.kind === "delete" ? "Delete smart playlist" : "Save changes"}
        onCancel={() => setDecision(null)}
        onConfirm={() => {
          const current = decision;
          setDecision(null);
          if (current?.kind === "edit") void updateDefinition(current.draft, current.id);
          if (current?.kind === "delete") void remove(current.playlist);
        }}
      />
    </>
  );
  if (routeId) {
    return (
      <>
        {definitions.isFetching && !selected && (
          <p role="status" className="muted">
            Loading smart playlist.
          </p>
        )}
        {!definitions.isFetching && definitions.isSuccess && !selected && (
          <div className="status">
            <h1 className="status-title">This smart playlist no longer exists.</h1>
            <p className="muted">It may have been deleted. Your other playlists are in Library.</p>
            <button
              type="button"
              className="chip-btn"
              onClick={() => navigation.replace({ name: "library" })}
            >
              Go to Library
            </button>
          </div>
        )}
        {selected && definitions.isSuccess && (
          <>
            <header className="detail-head smart-detail-head" ref={resultRegion} tabIndex={-1}>
              <PlaylistCover
                covers={[]}
                songs={results?.tracks.length ?? 0}
                seed={selected.id}
                size={208}
                radius={10}
              />
              <div className="detail-text">
                <span className="detail-kind smart-badge">Smart playlist</span>
                <h1 className="detail-title playlist-title smart-detail-title">
                  {selected.name}
                  <span className="smart-name-indicator" aria-hidden="true">
                    &#10022;
                  </span>
                </h1>
                <p className="muted">{ruleSummary(selected.rule)}</p>
              </div>
            </header>
            <div className="list-actions smart-page-actions">
              <button
                type="button"
                className="chip-btn"
                disabled={!confirmedId || !results || results.pending || busy}
                onClick={() => void loadPage(selected.id)}
              >
                <RetryIcon /> Refresh
              </button>
              <button
                type="button"
                className="chip-btn"
                disabled={!confirmedId || busy}
                aria-label={`Edit ${selected.name}`}
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  edit(selected);
                }}
              >
                Edit rule
              </button>
              <button
                type="button"
                className="chip-btn"
                disabled={!confirmedId || busy}
                aria-label={`Delete ${selected.name}`}
                onClick={() => setDecision({ kind: "delete", playlist: selected })}
              >
                Delete
              </button>
            </div>
          </>
        )}
        {panel}
      </>
    );
  }
  return (
    <>
      {render?.({ items: definitions.data ?? [], choose, open, panel })}
      <dialog
        ref={choiceDialog}
        className="dialog smart-choice"
        aria-labelledby="playlist-type-title"
        onCancel={(event) => {
          event.preventDefault();
          cancelChoice();
        }}
      >
        <h2 id="playlist-type-title" className="dialog-title">
          New playlist
        </h2>
        <p className="muted">Choose how songs are added.</p>
        <button
          ref={choiceFirst}
          type="button"
          className="smart-choice-option"
          onClick={() => {
            cancelChoice();
            normal?.();
          }}
        >
          <PlusIcon />
          <span>
            <strong>Normal playlist</strong>
            <small className="muted">Pick and organize songs yourself.</small>
          </span>
        </button>
        <button
          type="button"
          className="smart-choice-option"
          disabled={!definitions.isSuccess || busy}
          onClick={() => {
            setChoice(false);
            choiceDialog.current?.close();
            setEditor({ id: null, draft: newDraft() });
            setFormError(null);
          }}
        >
          <span className="smart-choice-star" aria-hidden="true">
            ✦
          </span>
          <span>
            <strong>Smart playlist</strong>
            <small className="muted">Use rules to find matching songs automatically.</small>
          </span>
        </button>
        {definitions.isPending && (
          <p className="muted" role="status">
            Loading smart playlist availability.
          </p>
        )}
        {definitions.isError && (
          <p className="muted" role="alert">
            {definitions.error instanceof SmartPlaylistError && definitions.error.status === 404
              ? "Smart playlists aren't available on this server version."
              : "Couldn't load smart playlists. Close this menu to retry."}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="ghost-btn" onClick={cancelChoice}>
            Cancel
          </button>
        </div>
      </dialog>
    </>
  );
}
