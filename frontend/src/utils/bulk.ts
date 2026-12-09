/**
 * Per-item outcome tracking for multi-file operations (doc Phase 3).
 *
 * Bulk copy/move/delete/rename used to be fired with Promise.all:
 * one failure rejected the whole call and the UI could only show a
 * generic error, even when most items had already succeeded — and
 * worse, nothing said *which* items failed. runBulk executes the
 * operations sequentially (deterministic, server-friendly) and
 * collects an explicit outcome for every item, so callers can report
 * partial success as partial.
 */

export interface BulkFailure<T> {
  item: T;
  error: unknown;
}

export interface BulkOutcome<T> {
  total: number;
  succeeded: T[];
  failed: BulkFailure<T>[];
}

export async function runBulk<T>(
  items: readonly T[],
  operation: (item: T) => Promise<unknown>
): Promise<BulkOutcome<T>> {
  const outcome: BulkOutcome<T> = {
    total: items.length,
    succeeded: [],
    failed: [],
  };
  for (const item of items) {
    try {
      await operation(item);
      outcome.succeeded.push(item);
    } catch (error) {
      outcome.failed.push({ item, error });
    }
  }
  return outcome;
}

export function isPartial<T>(outcome: BulkOutcome<T>): boolean {
  return outcome.succeeded.length > 0 && outcome.failed.length > 0;
}

export function isTotalFailure<T>(outcome: BulkOutcome<T>): boolean {
  return outcome.total > 0 && outcome.succeeded.length === 0;
}
