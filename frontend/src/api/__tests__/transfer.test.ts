import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Transfer driver tests (doc Phase 4). tus-js-client and XMLHttpRequest
 * are replaced with controllable fakes; the tests verify OUR driver
 * semantics: pause settles without termination, resume reuses the same
 * tus.Upload (so the client performs its HEAD offset check), cancel
 * terminates, retry classification, and the resources fallback honestly
 * lacking pause support.
 */

const fake = vi.hoisted(() => {
  // Several modules in the import chain read window.location at load
  // time; install the stub before any of them are evaluated.
  const win = { location: { protocol: "https:" } };
  (globalThis as Record<string, unknown>).window = win;

  class FakeDetailedError extends Error {
    originalResponse: {
      getStatus: () => number;
      getBody: () => string;
    } | null = null;
  }

  class FakeUpload {
    static instances: FakeUpload[] = [];
    options: Record<string, any>;
    abortCalls: (boolean | undefined)[] = [];
    startCalls = 0;

    constructor(
      public file: unknown,
      options: Record<string, any>
    ) {
      this.options = options;
      FakeUpload.instances.push(this);
    }

    start() {
      this.startCalls++;
    }

    abort(terminate?: boolean) {
      this.abortCalls.push(terminate);
    }
  }

  class FakeXHR {
    static instances: FakeXHR[] = [];
    upload: Record<string, unknown> = {};
    status = 200;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    aborted = false;
    sent = false;

    constructor() {
      FakeXHR.instances.push(this);
    }

    open() {}
    setRequestHeader() {}
    send() {
      this.sent = true;
    }
    abort() {
      this.aborted = true;
      this.onabort?.();
    }
  }

  return { FakeUpload, FakeXHR, FakeDetailedError, win };
});

vi.mock("tus-js-client", () => ({
  Upload: fake.FakeUpload,
  DetailedError: fake.FakeDetailedError,
  isSupported: true,
}));

vi.mock("@/utils/constants", () => ({
  baseURL: "",
  tusEndpoint: "/api/tus",
  tusSettings: { chunkSize: 1024, retryCount: 3 },
  origin: "http://test",
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ jwt: "token-123" }),
}));

// Cut the api/utils -> utils/auth -> api/index chain; the transfer code
// never calls renew/logout.
vi.mock("@/utils/auth", () => ({
  renew: vi.fn(),
  logout: vi.fn(),
}));

import {
  createFileTransfer,
  TransferError,
  TransferSignal,
} from "@/api/transfer";

const blob = () => new Blob(["hello"]);

function stubProtocol(protocol: string) {
  fake.win.location.protocol = protocol;
}

describe("tus transfer driver", () => {
  beforeEach(() => {
    fake.FakeUpload.instances = [];
    stubProtocol("https:");
  });

  it("forwards progress and resolves on success", async () => {
    const progress: number[] = [];
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      (n) => progress.push(n)
    );

    const done = driver.start();
    const upload = fake.FakeUpload.instances[0];
    upload.options.onProgress(42, 100);
    upload.options.onSuccess();

    await expect(done).resolves.toBeUndefined();
    expect(progress).toEqual([42]);
    expect(driver.transport).toBe("tus");
    expect(driver.supportsPause).toBe(true);
  });

  it("pause settles the attempt without terminating the upload", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    const attempt = driver.start();
    const upload = fake.FakeUpload.instances[0];

    driver.pause();

    await expect(attempt).rejects.toBeInstanceOf(TransferSignal);
    await expect(attempt).rejects.toMatchObject({ kind: "paused" });
    expect(upload.abortCalls).toEqual([undefined]);
  });

  it("resume reuses the same tus.Upload so the offset is re-verified", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    const first = driver.start();
    driver.pause();
    await expect(first).rejects.toMatchObject({ kind: "paused" });

    const second = driver.start();
    expect(fake.FakeUpload.instances).toHaveLength(1);
    expect(fake.FakeUpload.instances[0].startCalls).toBe(2);

    fake.FakeUpload.instances[0].options.onSuccess();
    await expect(second).resolves.toBeUndefined();
  });

  it("cancel terminates the server-side upload", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    const attempt = driver.start();
    const upload = fake.FakeUpload.instances[0];

    driver.cancel();

    await expect(attempt).rejects.toMatchObject({ kind: "cancelled" });
    expect(upload.abortCalls).toEqual([true]);
  });

  it("does not retry conflicts, auth or permission failures", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    void driver.start();
    const upload = fake.FakeUpload.instances[0];

    const errWith = (status: number) => {
      const err = new fake.FakeDetailedError("x");
      err.originalResponse = { getStatus: () => status, getBody: () => "" };
      return err;
    };

    expect(upload.options.onShouldRetry(errWith(409))).toBe(false);
    expect(upload.options.onShouldRetry(errWith(401))).toBe(false);
    expect(upload.options.onShouldRetry(errWith(403))).toBe(false);
    expect(upload.options.onShouldRetry(errWith(404))).toBe(false);
    expect(upload.options.onShouldRetry(errWith(503))).toBe(true);
    expect(upload.options.onShouldRetry(errWith(429))).toBe(true);

    const noResponse = new fake.FakeDetailedError("net");
    noResponse.originalResponse = null;
    expect(upload.options.onShouldRetry(noResponse)).toBe(true);
  });

  it("surfaces server errors with their status", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    const attempt = driver.start();
    const upload = fake.FakeUpload.instances[0];

    const err = new fake.FakeDetailedError("x");
    err.originalResponse = { getStatus: () => 500, getBody: () => "boom" };
    upload.options.onError(err);

    await expect(attempt).rejects.toBeInstanceOf(TransferError);
    await expect(attempt).rejects.toMatchObject({
      status: 500,
      message: "boom",
    });
  });
});

describe("resources transfer driver (fallback)", () => {
  beforeEach(() => {
    fake.FakeXHR.instances = [];
    vi.stubGlobal("XMLHttpRequest", fake.FakeXHR);
    // Non-HTTP(S) protocol forces the resources transport, like files.post.
    stubProtocol("file:");
  });

  // start() converts the blob before opening the request; wait for it.
  const sentRequest = async () => {
    await vi.waitFor(() => expect(fake.FakeXHR.instances.length).toBe(1));
    return fake.FakeXHR.instances[0];
  };

  it("has no pause support and resolves on HTTP 200", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    expect(driver.transport).toBe("resources");
    expect(driver.supportsPause).toBe(false);

    const done = driver.start();
    const xhr = await sentRequest();
    expect(xhr.sent).toBe(true);
    xhr.status = 200;
    xhr.onload!();

    await expect(done).resolves.toBeUndefined();
  });

  it("cancel aborts the request and settles as cancelled", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    const attempt = driver.start();
    await sentRequest();

    driver.cancel();

    await expect(attempt).rejects.toMatchObject({ kind: "cancelled" });
    expect(fake.FakeXHR.instances[0].aborted).toBe(true);
  });

  it("maps HTTP 409 to a conflict TransferError", async () => {
    const driver = await createFileTransfer(
      "/files/a.bin",
      blob(),
      false,
      () => {}
    );
    const attempt = driver.start();
    const xhr = await sentRequest();
    xhr.status = 409;
    xhr.onload!();

    await expect(attempt).rejects.toMatchObject({ status: 409 });
  });
});
