import * as tus from "tus-js-client";
import { baseURL } from "@/utils/constants";
import { useAuthStore } from "@/stores/auth";
import { removePrefix } from "@/api/utils";
import {
  computeRetryDelays,
  shouldRetryTusError,
  tusTarget,
  useTus,
} from "@/api/tus";

/**
 * Per-transfer transport drivers (doc Phase 4 — transfer manager).
 *
 * The upload store drives every file through one of these. A driver owns
 * exactly one transfer attempt lifecycle: `start()` returns a promise that
 * settles when the current attempt succeeds, fails, is paused or is
 * cancelled. Pause/resume exist only where the transport truly supports
 * them:
 *
 *  - TUS: pause = `abort()` without termination (the server keeps the
 *    partial file and its registration), resume = `start()` again, which
 *    makes tus-js-client verify the offset with a HEAD request against
 *    the server before sending more bytes.
 *  - Resources (XHR POST fallback): a single request; there is no offset
 *    to resume from, so `supportsPause` is false and a retry always
 *    restarts the file from byte zero.
 */

export type TransferTransport = "tus" | "resources";

/** Rejection used to settle an attempt that the user paused or cancelled. */
export class TransferSignal extends Error {
  readonly kind: "paused" | "cancelled";

  constructor(kind: "paused" | "cancelled") {
    super(kind === "paused" ? "Transfer paused" : "Transfer cancelled");
    this.kind = kind;
  }
}

/** A failure reported by a transport, with its HTTP status when known. */
export class TransferError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface TransferDriver {
  readonly transport: TransferTransport;
  readonly supportsPause: boolean;
  start(): Promise<void>;
  pause(): void;
  cancel(): void;
}

type ProgressCallback = (loaded: number) => void;

interface Attempt {
  resolve: () => void;
  reject: (err: Error) => void;
}

function errorStatus(error: Error | tus.DetailedError): number {
  return error instanceof tus.DetailedError && error.originalResponse
    ? error.originalResponse.getStatus()
    : 0;
}

function errorMessage(error: Error | tus.DetailedError): string {
  if (error instanceof tus.DetailedError) {
    return error.originalResponse === null
      ? "000 No connection"
      : error.originalResponse.getBody() || error.message;
  }

  return error.message || "Upload failed";
}

class TusTransferDriver implements TransferDriver {
  readonly transport = "tus" as const;
  readonly supportsPause = true;

  private upload: tus.Upload | null = null;
  private attempt: Attempt | null = null;
  private pauseRequested = false;
  private cancelRequested = false;

  constructor(
    private filePath: string,
    private content: Blob,
    private overwrite: boolean,
    private onProgress: ProgressCallback
  ) {}

  private ensureUpload(): tus.Upload {
    if (this.upload) return this.upload;

    const authStore = useAuthStore();
    const target = tusTarget(this.filePath, this.overwrite);

    this.upload = new tus.Upload(this.content, {
      endpoint: target.endpoint,
      chunkSize: target.settings.chunkSize,
      retryDelays: computeRetryDelays(target.settings),
      parallelUploads: 1,
      // Fingerprint storage stays OFF deliberately: a stored fingerprint
      // would let the client look up a previous upload URL after a page
      // reload, but the server-side registration is an in-memory cache
      // with a 3-minute TTL that deletes the partial file on expiry, so
      // a recovered URL is almost always dead — and upload URLs must not
      // linger in browser storage. Resume is supported within the page
      // session through the live Upload object instead.
      storeFingerprintForResuming: false,
      headers: {
        "X-Auth": authStore.jwt,
      },
      onShouldRetry: (err) => shouldRetryTusError(errorStatus(err)),
      onProgress: (bytesUploaded) => this.onProgress(bytesUploaded),
      onSuccess: () => this.settle(null),
      onError: (error) => {
        if (this.cancelRequested) {
          this.settle(new TransferSignal("cancelled"));
        } else if (this.pauseRequested) {
          this.settle(new TransferSignal("paused"));
        } else {
          this.settle(
            new TransferError(errorMessage(error), errorStatus(error))
          );
        }
      },
    });

    return this.upload;
  }

  private settle(err: Error | null) {
    const attempt = this.attempt;
    this.attempt = null;
    if (!attempt) return;

    if (err) {
      attempt.reject(err);
    } else {
      attempt.resolve();
    }
  }

  start(): Promise<void> {
    if (this.attempt) {
      return Promise.reject(new Error("Transfer already running"));
    }

    this.pauseRequested = false;
    this.cancelRequested = false;

    const upload = this.ensureUpload();
    // Refresh the token: the one captured at creation may have been
    // renewed while this transfer sat paused in the queue.
    const authStore = useAuthStore();
    if (upload.options.headers) {
      (upload.options.headers as Record<string, string>)["X-Auth"] =
        authStore.jwt;
    }

    return new Promise<void>((resolve, reject) => {
      this.attempt = { resolve, reject };
      upload.start();
    });
  }

  pause(): void {
    if (!this.upload || !this.attempt) return;

    this.pauseRequested = true;
    // abort() without termination: the server keeps the partial file and
    // its upload registration, so a later start() resumes via HEAD.
    this.upload.abort();
    this.settle(new TransferSignal("paused"));
  }

  cancel(): void {
    this.cancelRequested = true;
    if (this.upload) {
      // abort(true) terminates the upload: the client sends DELETE and
      // the server removes the partial file. If the user lacks delete
      // permission the DELETE can fail; the server then removes the
      // partial file when its registration expires (3-minute TTL).
      this.upload.abort(true);
    }
    this.settle(new TransferSignal("cancelled"));
  }
}

class ResourcesTransferDriver implements TransferDriver {
  readonly transport = "resources" as const;
  readonly supportsPause = false;

  private request: XMLHttpRequest | null = null;
  private attempt: Attempt | null = null;
  private cancelRequested = false;

  constructor(
    private url: string,
    private content: Blob,
    private overwrite: boolean,
    private onProgress: ProgressCallback
  ) {}

  private settle(err: Error | null) {
    const attempt = this.attempt;
    this.attempt = null;
    this.request = null;
    if (!attempt) return;

    if (err) {
      attempt.reject(err);
    } else {
      attempt.resolve();
    }
  }

  async start(): Promise<void> {
    if (this.attempt) {
      throw new Error("Transfer already running");
    }

    this.cancelRequested = false;

    // The non-HTTP(S) path in the resources API reads the blob into an
    // ArrayBuffer first (a platform quirk); mirror that behaviour.
    let body: BodyInit = this.content;
    if (!["http:", "https:"].includes(window.location.protocol)) {
      body = await new Response(this.content).arrayBuffer();
    }

    const authStore = useAuthStore();
    const url = removePrefix(this.url);

    return new Promise<void>((resolve, reject) => {
      this.attempt = { resolve, reject };

      const request = new XMLHttpRequest();
      this.request = request;
      request.open(
        "POST",
        `${baseURL}/api/resources${url}?override=${this.overwrite}`,
        true
      );
      request.setRequestHeader("X-Auth", authStore.jwt);
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) this.onProgress(event.loaded);
      };
      request.onload = () => {
        if (this.cancelRequested) {
          this.settle(new TransferSignal("cancelled"));
        } else if (request.status === 200) {
          this.settle(null);
        } else if (request.status === 409) {
          this.settle(new TransferError("409", 409));
        } else {
          this.settle(new TransferError(request.responseText, request.status));
        }
      };
      request.onerror = () => {
        this.settle(
          this.cancelRequested
            ? new TransferSignal("cancelled")
            : new TransferError("001 Connection aborted", 0)
        );
      };
      request.onabort = () => {
        this.settle(new TransferSignal("cancelled"));
      };
      request.send(body);
    });
  }

  pause(): void {
    // The resources transport is a single POST with no resumable offset;
    // pausing is not offered for it (the UI hides the control).
  }

  cancel(): void {
    this.cancelRequested = true;
    if (this.request) {
      this.request.abort();
    }
    this.settle(new TransferSignal("cancelled"));
  }
}

/**
 * Create the driver for one file, choosing the transport exactly like
 * `files.post` does: TUS when supported and applicable, resources
 * otherwise.
 */
export async function createFileTransfer(
  url: string,
  content: Blob,
  overwrite: boolean,
  onProgress: ProgressCallback
): Promise<TransferDriver> {
  const resourcesOnly =
    !["http:", "https:"].includes(window.location.protocol) ||
    !(await useTus(content));

  return resourcesOnly
    ? new ResourcesTransferDriver(url, content, overwrite, onProgress)
    : new TusTransferDriver(url, content, overwrite, onProgress);
}
