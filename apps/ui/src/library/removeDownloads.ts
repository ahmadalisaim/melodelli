import type { TrackId } from "@melodelli/core";
import { deleteDownload, deleteDownloads, HttpError } from "../api";

const BATCH_SIZE = 1000;
const LEGACY_CONCURRENCY = 8;

/** Continue through every selected id, including after a failed chunk. Reconcile only once settled. */
export async function removeDownloads(ids: readonly TrackId[]): Promise<void> {
  const unique = [...new Set(ids)];
  let error: unknown;
  let failed = false;
  let legacy = false;
  for (let at = 0; at < unique.length; at += BATCH_SIZE) {
    const chunk = unique.slice(at, at + BATCH_SIZE);
    if (!legacy) {
      try {
        await deleteDownloads(chunk);
        continue;
      } catch (reason) {
        if (reason instanceof HttpError && (reason.status === 404 || reason.status === 405)) {
          legacy = true;
        } else {
          failed = true;
          error = reason;
          continue;
        }
      }
    }
    // Older servers only understand single-id deletion. Keep that path bounded as well.
    for (let index = 0; index < chunk.length; index += LEGACY_CONCURRENCY) {
      const results = await Promise.allSettled(
        chunk.slice(index, index + LEGACY_CONCURRENCY).map(deleteDownload),
      );
      for (const result of results) {
        if (result.status === "rejected") {
          failed = true;
          error = result.reason;
        }
      }
    }
  }
  if (failed) throw error;
}
