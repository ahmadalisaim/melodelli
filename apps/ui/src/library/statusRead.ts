const TIMEOUT_MS = 10000;
const BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15000;

/** Coalesce reads while polling. Explicit reconciliation can queue one fresh read after the current one. */
export function createStatusRead(read: (signal: AbortSignal) => Promise<void>) {
  let enabled = false;
  let current: AbortController | null = null;
  let trailing = false;
  let failures = 0;
  let nextAllowed = 0;

  function run(force = false): void {
    if (!enabled) return;
    if (current) {
      if (force) trailing = true;
      return;
    }
    if (!force && Date.now() < nextAllowed) return;
    const controller = new AbortController();
    current = controller;
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    void (async () => {
      try {
        await read(controller.signal);
        if (current === controller && !controller.signal.aborted) {
          failures = 0;
          nextAllowed = 0;
        }
      } catch {
        if (current === controller) {
          failures = Math.min(failures + 1, 4);
          nextAllowed = Date.now() + Math.min(MAX_BACKOFF_MS, BACKOFF_MS * 2 ** failures);
        }
      } finally {
        clearTimeout(timeout);
        if (current === controller) {
          current = null;
          if (trailing) {
            trailing = false;
            run(true);
          }
        }
      }
    })();
  }
  return {
    run,
    start() {
      enabled = true;
    },
    stop() {
      enabled = false;
      trailing = false;
      current?.abort();
      current = null;
    },
  };
}
