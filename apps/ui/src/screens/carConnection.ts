export type CarConnection =
  | { state: "checking" | "unavailable" }
  | {
      state: "available";
      connected: boolean | null;
      ready: boolean | null;
      localTracks: number | null;
    };

/** A missing or malformed response is never evidence of a working connection. */
export function parseCarConnection(raw: unknown): CarConnection {
  if (typeof raw !== "string") return { state: "unavailable" };
  try {
    const status: unknown = JSON.parse(raw);
    if (
      typeof status !== "object" ||
      status === null ||
      !("available" in status) ||
      status.available !== true
    ) {
      return { state: "unavailable" };
    }
    const connected =
      "connected" in status && typeof status.connected === "boolean" ? status.connected : null;
    const ready = "ready" in status && typeof status.ready === "boolean" ? status.ready : null;
    const localTracks =
      "localTracks" in status &&
      typeof status.localTracks === "number" &&
      Number.isSafeInteger(status.localTracks) &&
      status.localTracks >= 0
        ? status.localTracks
        : null;
    return { state: "available", connected, ready, localTracks };
  } catch {
    return { state: "unavailable" };
  }
}
