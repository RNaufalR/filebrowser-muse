import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

/**
 * Unified transfer queue tests (doc Phase 4). The transport layer is
 * replaced with controllable fake drivers; the tests verify the store's
 * state machine: lifecycle, scheduling, pause/resume slot handling,
 * bounded retry with backoff, error classification (401/409 are not
 * retried blindly), partial batch outcomes, metadata-only persistence
 * and the reload recovery flow.
 */

const h = vi.hoisted(() => {
  class TransferSignal extends Error {
    constructor(public kind: "paused" | "cancelled") {
      super(kind);
    }
  }

  class TransferError extends Error {
    constructor(
      message: string,
      public status: number
    ) {
      super(message);
    }
  }

  class FakeDriver {
    static all: FakeDriver[] = [];
    transport: "tus" | "resources";
    supportsPause: boolean;
    startCalls = 0;
    pauseCalls = 0;
    cancelCalls = 0;
    private resolveFn: (() => void) | null = null;
    private rejectFn: ((e: Error) => void) | null = null;

    constructor(transport: "tus" | "resources" = "tus") {
      this.transport = transport;
      this.supportsPause = transport === "tus";
      FakeDriver.all.push(this);
    }

    start(): Promise<void> {
      this.startCalls++;
      return new Promise<void>((resolve, reject) => {
        this.resolveFn = resolve;
        this.rejectFn = reject;
      });
    }

    succeed() {
      this.resolveFn?.();
    }

    fail(err: Error) {
      this.rejectFn?.(err);
    }

    pause() {
      this.pauseCalls++;
      // Mirror the real drivers: resources pause is a no-op; tus pause
      // settles the current attempt as paused.
      if (!this.supportsPause) return;
      this.rejectFn?.(new TransferSignal("paused"));
    }

    cancel() {
      this.cancelCalls++;
      this.rejectFn?.(new TransferSignal("cancelled"));
    }
  }

  let nextTransport: "tus" | "resources" = "tus";

  const createFileTransfer = vi.fn(async () => new FakeDriver(nextTransport));

  const fileStore = { reload: false };
  const listeners = new Map<string, Set<() => void>>();

  return {
    FakeDriver,
    TransferSignal,
    TransferError,
    createFileTransfer,
    fileStore,
    listeners,
    get nextTransport() {
      return nextTransport;
    },
    set nextTransport(v: "tus" | "resources") {
      nextTransport = v;
    },
  };
});

vi.mock("@/api/transfer", () => ({
  createFileTransfer: h.createFileTransfer,
  TransferError: h.TransferError,
  TransferSignal: h.TransferSignal,
}));

vi.mock("@/api", () => ({
  files: { post: vi.fn(async () => {}) },
}));

vi.mock("@/stores/file", () => ({
  useFileStore: () => h.fileStore,
}));

vi.mock("@/utils/buttons", () => ({
  default: { loading: vi.fn(), success: vi.fn(), done: vi.fn() },
}));

vi.mock("@/i18n", () => ({
  default: { global: { t: (key: string) => key } },
}));

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

const storage = new MemoryStorage();
const STORAGE_KEY = "cloudvm.transfers.v1";

import { useUploadStore } from "@/stores/upload";

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function freshStore() {
  setActivePinia(createPinia());
  return useUploadStore();
}

function enqueue(
  store: ReturnType<typeof freshStore>,
  name: string,
  size = 100
) {
  const file = new File(["x".repeat(size)], name, { lastModified: 111 });
  store.upload(`/files/${name}`, name, file, false, "blob");
  return store.items[store.items.length - 1];
}

describe("upload store — unified transfer queue", () => {
  beforeEach(() => {
    storage.clear();
    h.FakeDriver.all = [];
    h.createFileTransfer.mockClear();
    h.nextTransport = "tus";
    h.fileStore.reload = false;
    h.listeners.clear();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", {
      addEventListener: (type: string, fn: () => void) => {
        if (!h.listeners.has(type)) h.listeners.set(type, new Set());
        h.listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: () => void) => {
        h.listeners.get(type)?.delete(fn);
      },
    });
  });

  const fire = (type: string) => {
    for (const fn of h.listeners.get(type) ?? []) fn();
  };

  it("runs the full lifecycle queued -> uploading -> completed", async () => {
    const store = freshStore();
    const item = enqueue(store, "a.bin");
    await flush();

    expect(item.status).toBe("uploading");
    expect(item.transport).toBe("tus");
    expect(item.startedAt).not.toBeNull();

    h.FakeDriver.all[0].succeed();
    await flush();

    expect(item.status).toBe("completed");
    expect(item.sentBytes).toBe(item.totalBytes);
    expect(item.finishedAt).not.toBeNull();
    expect(h.fileStore.reload).toBe(true);
  });

  it("schedules at most UPLOADS_LIMIT items and starts queued ones as slots free", async () => {
    const store = freshStore();
    const items = Array.from({ length: 7 }, (_, i) =>
      enqueue(store, `f${i}.bin`)
    );
    await flush();

    expect(items.filter((i) => i.status === "uploading")).toHaveLength(5);
    expect(items.filter((i) => i.status === "queued")).toHaveLength(2);

    h.FakeDriver.all[0].succeed();
    await flush();

    expect(items[5].status).toBe("uploading");
  });

  it("cancel aborts the driver, frees the slot and cleans up", async () => {
    const store = freshStore();
    const items = Array.from({ length: 6 }, (_, i) =>
      enqueue(store, `f${i}.bin`)
    );
    await flush();

    store.cancelItem(items[0].id);
    await flush();

    expect(h.FakeDriver.all[0].cancelCalls).toBe(1);
    expect(items[0].status).toBe("cancelled");
    expect(items[5].status).toBe("uploading");
  });

  it("pause frees the slot; resume restarts the same driver", async () => {
    const store = freshStore();
    const items = Array.from({ length: 6 }, (_, i) =>
      enqueue(store, `f${i}.bin`)
    );
    await flush();

    store.pauseItem(items[0].id);
    await flush();

    expect(items[0].status).toBe("paused");
    expect(items[5].status).toBe("uploading");

    h.FakeDriver.all[5].succeed();
    await flush();
    store.resumeItem(items[0].id);
    await flush();

    expect(items[0].status).toBe("uploading");
    expect(h.FakeDriver.all[0].startCalls).toBe(2);
  });

  it("resources items cannot pause (driver pause is a no-op)", async () => {
    h.nextTransport = "resources";
    const store = freshStore();
    const item = enqueue(store, "a.bin");
    await flush();

    expect(item.transport).toBe("resources");
    store.pauseItem(item.id);
    await flush();

    expect(item.status).toBe("uploading");
  });

  it("retries retryable errors with bounded exponential backoff, then fails", async () => {
    vi.useFakeTimers();
    try {
      const store = freshStore();
      const item = enqueue(store, "a.bin");
      await flush();
      const driver = h.FakeDriver.all[0];

      driver.fail(new h.TransferError("boom", 503));
      await flush();
      expect(item.status).toBe("retrying");

      await vi.advanceTimersByTimeAsync(1000);
      await flush();
      expect(driver.startCalls).toBe(2);

      driver.fail(new h.TransferError("boom", 503));
      await flush();
      await vi.advanceTimersByTimeAsync(2000);
      await flush();
      expect(driver.startCalls).toBe(3);

      driver.fail(new h.TransferError("boom", 503));
      await flush();
      await vi.advanceTimersByTimeAsync(4000);
      await flush();
      expect(driver.startCalls).toBe(4);

      driver.fail(new h.TransferError("boom", 503));
      await flush();
      expect(item.status).toBe("failed");
      expect(item.error).toBe("boom");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not retry an expired session; it asks for attention", async () => {
    vi.useFakeTimers();
    try {
      const store = freshStore();
      const item = enqueue(store, "a.bin");
      await flush();
      const driver = h.FakeDriver.all[0];

      driver.fail(new h.TransferError("unauthorized", 401));
      await flush();

      expect(item.status).toBe("needs-attention");
      expect(item.error).toBe("transfers.sessionExpired");

      await vi.advanceTimersByTimeAsync(60000);
      await flush();
      expect(driver.startCalls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a duplicate-created conflict as needs-attention, not success", async () => {
    const store = freshStore();
    const first = enqueue(store, "dup.bin");
    const second = enqueue(store, "dup.bin");
    await flush();

    h.FakeDriver.all[0].succeed();
    await flush();
    h.FakeDriver.all[1].fail(new h.TransferError("409", 409));
    await flush();

    expect(first.status).toBe("completed");
    expect(second.status).toBe("needs-attention");
    expect(second.error).toBe("transfers.conflict");
  });

  it("reports partial batch outcomes per item, never as total success", async () => {
    const store = freshStore();
    const a = enqueue(store, "a.bin");
    const b = enqueue(store, "b.bin");
    const c = enqueue(store, "c.bin");
    await flush();

    h.FakeDriver.all[0].succeed();
    h.FakeDriver.all[1].fail(new h.TransferError("bad request", 400));
    h.FakeDriver.all[2].succeed();
    await flush();

    expect([a.status, b.status, c.status]).toEqual([
      "completed",
      "failed",
      "completed",
    ]);
    expect(b.error).toBe("bad request");
  });

  it("persists metadata only — no credentials anywhere in storage", async () => {
    const store = freshStore();
    const item = enqueue(store, "a.bin");
    await flush();
    h.FakeDriver.all[0].succeed();
    await flush();

    const raw = storage.getItem(STORAGE_KEY)!;
    expect(raw).toContain('"completed"');
    expect(raw).not.toMatch(/jwt|token|password|authorization/i);

    const parsed = JSON.parse(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBe(item.id);
    expect(Object.keys(parsed[0])).not.toContain("file");
  });

  it("reload recovery: interrupted items need attention and a matching reselect", async () => {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: "old-1",
          path: "/files/big.iso",
          name: "big.iso",
          type: "blob",
          transport: "tus",
          overwrite: false,
          totalBytes: 3,
          sentBytes: 1,
          status: "uploading",
          startedAt: 1,
          finishedAt: null,
          error: null,
          fileSize: 3,
          fileLastModified: 222,
        },
      ])
    );

    const store = freshStore();
    const item = store.items[0];
    expect(item.status).toBe("needs-attention");
    expect(item.hasFile).toBe(false);
    expect(item.error).toBe("transfers.interrupted");

    const wrong = new File(["xyz"], "big.iso", { lastModified: 999 });
    expect(store.reselectFile(item.id, wrong)).toBe(false);
    expect(item.status).toBe("needs-attention");

    const right = new File(["xyz"], "big.iso", { lastModified: 222 });
    expect(store.reselectFile(item.id, right)).toBe(true);
    await flush();
    expect(item.status).toBe("uploading");
  });

  it("pauses TUS items when the network goes offline and resumes when online", async () => {
    const store = freshStore();
    const item = enqueue(store, "a.bin");
    await flush();
    const driver = h.FakeDriver.all[0];

    fire("offline");
    await flush();
    expect(driver.pauseCalls).toBe(1);
    expect(item.status).toBe("paused");

    fire("online");
    await flush();
    expect(item.status).toBe("uploading");
    expect(driver.startCalls).toBe(2);
  });

  it("clearHistory removes terminal items and persists the removal", async () => {
    const store = freshStore();
    const item = enqueue(store, "a.bin");
    await flush();
    h.FakeDriver.all[0].succeed();
    await flush();
    expect(store.items).toHaveLength(1);

    store.clearHistory();
    expect(store.items).toHaveLength(0);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toHaveLength(0);
    void item;
  });
});
