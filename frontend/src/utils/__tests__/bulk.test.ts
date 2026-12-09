import { describe, expect, it, vi } from "vitest";
import { isPartial, isTotalFailure, runBulk } from "@/utils/bulk";

/**
 * Bulk-operation outcome aggregation (doc Phase 3): partial failure
 * must be distinguishable from total success/failure, per item.
 */
describe("runBulk", () => {
  it("reports full success", async () => {
    const op = vi.fn(async () => undefined);
    const outcome = await runBulk(["a", "b", "c"], op);
    expect(outcome.total).toBe(3);
    expect(outcome.succeeded).toEqual(["a", "b", "c"]);
    expect(outcome.failed).toEqual([]);
    expect(isPartial(outcome)).toBe(false);
    expect(isTotalFailure(outcome)).toBe(false);
    expect(op).toHaveBeenCalledTimes(3);
  });

  it("collects per-item failures and keeps going (partial success)", async () => {
    const op = vi.fn(async (name: string) => {
      if (name === "b") throw new Error("409 conflict");
    });
    const outcome = await runBulk(["a", "b", "c"], op);
    expect(outcome.succeeded).toEqual(["a", "c"]);
    expect(outcome.failed).toHaveLength(1);
    expect(outcome.failed[0].item).toBe("b");
    expect((outcome.failed[0].error as Error).message).toBe("409 conflict");
    expect(isPartial(outcome)).toBe(true);
    expect(isTotalFailure(outcome)).toBe(false);
    // every item was attempted, including the ones after the failure
    expect(op).toHaveBeenCalledTimes(3);
  });

  it("distinguishes total failure", async () => {
    const outcome = await runBulk(["a", "b"], async () => {
      throw new Error("offline");
    });
    expect(outcome.succeeded).toEqual([]);
    expect(outcome.failed).toHaveLength(2);
    expect(isPartial(outcome)).toBe(false);
    expect(isTotalFailure(outcome)).toBe(true);
  });

  it("handles an empty selection without calling the operation", async () => {
    const op = vi.fn(async () => undefined);
    const outcome = await runBulk([], op);
    expect(outcome.total).toBe(0);
    expect(op).not.toHaveBeenCalled();
    expect(isPartial(outcome)).toBe(false);
    expect(isTotalFailure(outcome)).toBe(false);
  });
});
