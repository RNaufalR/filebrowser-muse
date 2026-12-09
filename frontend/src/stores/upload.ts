import { defineStore } from "pinia";
import { useFileStore } from "./file";
import { files as api } from "@/api";
import i18n from "@/i18n";
import buttons from "@/utils/buttons";
import { computed, markRaw, ref } from "vue";
import {
  createFileTransfer,
  TransferError,
  TransferSignal,
  type TransferDriver,
} from "@/api/transfer";
import {
  computeEta,
  computeSpeed,
  trimSamples,
  type SpeedSample,
} from "@/utils/transferProgress";

// TODO: make this into a user setting
const UPLOADS_LIMIT = 5;

/** Automatic retries per item after the transport's own retries give up. */
const MAX_AUTO_RETRIES = 3;
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 30000;

/** Terminal entries kept in the persisted history. */
const HISTORY_LIMIT = 50;

const STORAGE_KEY = "cloudvm.transfers.v1";

const TERMINAL: ReadonlySet<TransferStatus> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

const beforeUnload = (event: Event) => {
  event.preventDefault();
};

interface PersistedTransfer {
  id: string;
  path: string;
  name: string;
  type: ResourceType;
  transport: "tus" | "resources" | null;
  overwrite: boolean;
  totalBytes: number;
  sentBytes: number;
  status: TransferStatus;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
  fileSize: number;
  fileLastModified: number;
}

export const useUploadStore = defineStore("upload", () => {
  // Errors are reported per item in the queue panel (doc Phase 4)
  // instead of transient toasts, so a failure stays visible until the
  // user retries or dismisses it.

  //
  // STATE
  //

  const items = ref<TransferItemState[]>(restoreItems());
  const totalBytes = ref<number>(0);
  const sentBytes = ref<number>(0);

  // Non-reactive per-transfer runtime data. File objects and drivers are
  // never reactive state and never persisted.
  const files = new Map<string, File>();
  const drivers = new Map<string, TransferDriver>();
  const rawProgress = new Map<string, { sentBytes: number }>();
  const samples = new Map<string, SpeedSample[]>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

  let progressInterval: ReturnType<typeof setInterval> | null = null;
  let idSequence = 0;
  let guardInstalled = false;

  //
  // GETTERS
  //

  const activeItems = computed(() =>
    items.value.filter(
      (i) => i.status === "preparing" || i.status === "uploading"
    )
  );

  /** Compatibility view for components written against the old store. */
  const activeUploads = computed(() => new Set(activeItems.value));

  const pendingUploadCount = computed(
    () =>
      items.value.filter(
        (i) =>
          i.status === "queued" ||
          i.status === "preparing" ||
          i.status === "uploading" ||
          i.status === "retrying"
      ).length
  );

  const hasActiveTransfers = computed(() => pendingUploadCount.value > 0);

  //
  // ACTIONS — enqueue
  //

  const upload = (
    path: string,
    name: string,
    file: File | null,
    overwrite: boolean,
    type: ResourceType
  ) => {
    if (totalBytes.value === 0 && !hasActiveTransfers.value) {
      buttons.loading("upload");
    }
    installGuard();

    const item: TransferItemState = {
      id: `t${Date.now().toString(36)}-${++idSequence}`,
      path,
      name,
      type,
      transport: null,
      overwrite,
      totalBytes: file?.size ?? 0,
      sentBytes: 0,
      speed: 0,
      eta: null,
      status: "queued",
      startedAt: null,
      finishedAt: null,
      error: null,
      attempts: 0,
      hasFile: file !== null,
      fileSize: file?.size ?? 0,
      fileLastModified: file?.lastModified ?? 0,
    };

    if (file) files.set(item.id, file);
    rawProgress.set(item.id, markRaw({ sentBytes: 0 }));
    samples.set(item.id, []);

    totalBytes.value += item.totalBytes || 1;
    items.value.push(item);
    persist();
    processQueue();
  };

  //
  // ACTIONS — per-item controls
  //

  const pauseItem = (id: string) => {
    const item = find(id);
    if (!item || item.status !== "uploading") return;

    const driver = drivers.get(id);
    if (!driver || !driver.supportsPause) return;
    driver.pause();
  };

  const resumeItem = (id: string) => {
    const item = find(id);
    if (!item) return;
    if (item.status !== "paused" && item.status !== "needs-attention") return;
    if (!item.hasFile) return; // the panel runs the reselect flow instead

    item.attempts = 0;
    item.error = null;
    item.status = "queued";
    persist();
    processQueue();
  };

  const cancelItem = (id: string) => {
    const item = find(id);
    if (!item || TERMINAL.has(item.status)) return;

    clearRetry(id);

    if (item.status === "uploading") {
      const driver = drivers.get(id);
      if (driver) {
        driver.cancel(); // the attempt rejection performs the transition
        return;
      }
    }

    if (item.status === "preparing") {
      // May or may not have a driver yet; runItem re-checks the status
      // after driver creation and will not start a cancelled item.
      drivers.get(id)?.cancel();
      finishCancelled(item);
      return;
    }

    if (item.status === "paused") {
      // Terminate the server-side session as well; the attempt promise is
      // already settled, so transition directly.
      drivers.get(id)?.cancel();
    }

    finishCancelled(item);
  };

  const retryItem = (id: string) => {
    const item = find(id);
    if (!item || item.status !== "failed" || !item.hasFile) return;

    item.attempts = 0;
    item.error = null;
    item.status = "queued";
    persist();
    processQueue();
  };

  const dismissItem = (id: string) => {
    const item = find(id);
    if (!item) return;
    if (!TERMINAL.has(item.status) && item.status !== "needs-attention") {
      return;
    }

    // An attention-needed TUS item may still own a server-side session;
    // dismissing it terminates that session rather than orphaning it.
    if (item.transport === "tus") drivers.get(id)?.cancel();
    cleanup(id);
    items.value = items.value.filter((i) => i.id !== id);
    persist();
    checkDrain();
  };

  const clearHistory = () => {
    for (const item of items.value) {
      if (TERMINAL.has(item.status)) cleanup(item.id);
    }
    items.value = items.value.filter((i) => !TERMINAL.has(i.status));
    persist();
    checkDrain();
  };

  /**
   * Recovery after a reload: the user re-selects the file for an item
   * whose File object is gone. The selection is accepted only when name,
   * size and modification time match the persisted metadata; the
   * transfer then restarts from byte zero (the old server session does
   * not survive a reload).
   */
  const reselectFile = (id: string, file: File): boolean => {
    const item = find(id);
    if (!item || item.hasFile) return false;

    if (
      file.name !== item.name ||
      file.size !== item.fileSize ||
      file.lastModified !== item.fileLastModified
    ) {
      return false;
    }

    files.set(id, file);
    item.hasFile = true;
    item.attempts = 0;
    item.error = null;
    item.sentBytes = 0;
    rawProgress.set(id, markRaw({ sentBytes: 0 }));
    item.status = "queued";
    persist();
    processQueue();
    return true;
  };

  /** Global abort kept for compatibility: cancels every live transfer. */
  const abort = () => {
    for (const item of items.value) {
      if (!TERMINAL.has(item.status)) cancelItem(item.id);
    }
  };

  //
  // SCHEDULER
  //

  const find = (id: string) => items.value.find((i) => i.id === id);

  const slotCount = () =>
    items.value.filter(
      (i) => i.status === "preparing" || i.status === "uploading"
    ).length;

  const processQueue = () => {
    startSyncTimer();
    while (slotCount() < UPLOADS_LIMIT) {
      const next = items.value.find((i) => i.status === "queued");
      if (!next) break;
      void runItem(next);
    }
    checkDrain();
  };

  const runItem = async (item: TransferItemState) => {
    item.status = "preparing";
    item.error = null;
    persist();

    if (item.type === "dir") {
      // The status is mutated from outside this async function (cancel),
      // which the compiler's narrowing cannot see across the await.
      const isCancelled = () => (item.status as TransferStatus) === "cancelled";
      try {
        await api.post(item.path);
        if (isCancelled()) return;
        finishCompleted(item);
      } catch (err) {
        if (isCancelled()) return;
        finishFailed(item, err instanceof Error ? err.message : "", 0, false);
      }
      return;
    }

    const file = files.get(item.id);
    if (!file) {
      item.status = "needs-attention";
      item.error = i18n.global.t("transfers.fileUnavailable");
      persist();
      processQueue();
      return;
    }

    let driver = drivers.get(item.id);
    if (!driver) {
      try {
        driver = await createFileTransfer(
          item.path,
          file,
          item.overwrite,
          (loaded) => {
            const raw = rawProgress.get(item.id);
            if (raw) raw.sentBytes = loaded;
          }
        );
      } catch (err) {
        finishFailed(item, err instanceof Error ? err.message : "", 0, false);
        return;
      }
      drivers.set(item.id, markRaw(driver));
      item.transport = driver.transport;
    }

    // Cancelled while the driver was being created.
    if (item.status !== "preparing") {
      cleanup(item.id);
      return;
    }

    item.status = "uploading";
    item.startedAt ??= Date.now();
    item.attempts++;
    samples.set(item.id, []); // speed is measured per attempt
    persist();

    try {
      await driver.start();
      finishCompleted(item);
    } catch (err) {
      if (err instanceof TransferSignal) {
        if (err.kind === "paused") {
          item.status = "paused";
          item.speed = 0;
          item.eta = null;
          persist();
          processQueue();
        } else {
          finishCancelled(item);
        }
        return;
      }

      const status = err instanceof TransferError ? err.status : 0;
      const message = err instanceof Error ? err.message : "";
      handleFailure(item, message, status);
    }
  };

  const handleFailure = (
    item: TransferItemState,
    message: string,
    status: number
  ) => {
    // A session that expired mid-transfer needs the user, not a retry.
    if (status === 401) {
      item.status = "needs-attention";
      item.error = i18n.global.t("transfers.sessionExpired");
      persist();
      processQueue();
      checkDrain();
      return;
    }

    // A conflict the preflight did not catch (e.g. a duplicate created
    // meanwhile) likewise needs an explicit decision.
    if (status === 409) {
      item.status = "needs-attention";
      item.error = i18n.global.t("transfers.conflict");
      persist();
      processQueue();
      checkDrain();
      return;
    }

    const retryable =
      status === 0 || status === 408 || status === 429 || status >= 500;
    finishFailed(item, message, status, retryable);
  };

  const finishFailed = (
    item: TransferItemState,
    message: string,
    status: number,
    retryable: boolean
  ) => {
    creditPartial(item);

    if (retryable && item.attempts <= MAX_AUTO_RETRIES) {
      item.status = "retrying";
      item.error = message || null;
      persist();

      const delay = Math.min(
        RETRY_BASE_MS * 2 ** (item.attempts - 1),
        RETRY_MAX_MS
      );
      retryTimers.set(
        item.id,
        setTimeout(() => {
          retryTimers.delete(item.id);
          if (item.status !== "retrying") return;
          item.status = "queued";
          persist();
          processQueue();
        }, delay)
      );
      processQueue();
      checkDrain();
      return;
    }

    item.status = "failed";
    item.error = message || null;
    item.finishedAt = Date.now();
    item.speed = 0;
    item.eta = null;
    // Keep a TUS driver: a manual retry resumes the same server-side
    // upload instead of re-POSTing against the existing partial file.
    if (item.transport !== "tus") drivers.delete(item.id);
    persist();
    processQueue();
    checkDrain();
  };

  const finishCompleted = (item: TransferItemState) => {
    sentBytes.value += item.totalBytes - item.sentBytes;
    item.sentBytes = item.totalBytes;
    item.status = "completed";
    item.finishedAt = Date.now();
    item.speed = 0;
    item.eta = null;
    drivers.delete(item.id);
    persist();

    const fileStore = useFileStore();
    fileStore.reload = true;

    processQueue();
    checkDrain();
  };

  const finishCancelled = (item: TransferItemState) => {
    creditPartial(item);
    // Drop the bytes that will never arrive from the aggregate total.
    totalBytes.value -= item.totalBytes - item.sentBytes;

    item.status = "cancelled";
    item.finishedAt = Date.now();
    item.speed = 0;
    item.eta = null;
    cleanup(item.id);
    persist();
    processQueue();
    checkDrain();
  };

  /** Credit the bytes that actually reached the server to the aggregate. */
  const creditPartial = (item: TransferItemState) => {
    const raw = rawProgress.get(item.id);
    const reached = raw ? raw.sentBytes : item.sentBytes;
    sentBytes.value += reached - item.sentBytes;
    item.sentBytes = reached;
  };

  const cleanup = (id: string) => {
    clearRetry(id);
    drivers.delete(id);
    files.delete(id);
    rawProgress.delete(id);
    samples.delete(id);
  };

  const clearRetry = (id: string) => {
    const timer = retryTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      retryTimers.delete(id);
    }
  };

  //
  // PROGRESS SYNC (throttled; raw byte counts live outside reactivity)
  //

  const startSyncTimer = () => {
    if (progressInterval !== null) return;
    if (typeof setInterval === "undefined") return;

    progressInterval = setInterval(syncState, 1000);
  };

  const syncState = () => {
    let anyActive = false;
    const now = Date.now();

    for (const item of items.value) {
      if (item.status !== "uploading") continue;
      anyActive = true;

      const raw = rawProgress.get(item.id);
      if (!raw) continue;

      sentBytes.value += raw.sentBytes - item.sentBytes;
      item.sentBytes = raw.sentBytes;

      const list = samples.get(item.id) ?? [];
      list.push({ bytes: raw.sentBytes, time: now });
      samples.set(item.id, trimSamples(list));

      item.speed = computeSpeed(samples.get(item.id)!);
      item.eta = computeEta(item.totalBytes, item.sentBytes, item.speed);
    }

    if (!anyActive && progressInterval !== null) {
      clearInterval(progressInterval);
      progressInterval = null;
    }
  };

  //
  // DRAIN / LIFECYCLE GUARDS
  //

  const checkDrain = () => {
    const busy = items.value.some(
      (i) =>
        i.status === "queued" ||
        i.status === "preparing" ||
        i.status === "uploading" ||
        i.status === "retrying"
    );
    if (busy) return;

    // Paused or attention-needed items keep the batch (and its aggregate
    // counters and unload guard) open; they can still be resumed.
    const anyOpen = items.value.some((i) => !TERMINAL.has(i.status));
    if (anyOpen) return;

    removeGuard();

    if (totalBytes.value > 0) {
      buttons.success("upload");
      notifyCompleted();
    }
    totalBytes.value = 0;
    sentBytes.value = 0;
  };

  const notifyCompleted = () => {
    const completed = items.value.filter(
      (i) => i.status === "completed"
    ).length;
    if (
      completed > 0 &&
      typeof document !== "undefined" &&
      document.hidden &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      try {
        new Notification(i18n.global.t("upload.completed"), {
          body: i18n.global.t("upload.completedBody", { count: completed }),
        });
      } catch {
        // notifications may still be blocked by the OS/browser
      }
    }
  };

  const installGuard = () => {
    if (guardInstalled || typeof window === "undefined") return;
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    guardInstalled = true;
  };

  const removeGuard = () => {
    if (!guardInstalled || typeof window === "undefined") return;
    window.removeEventListener("beforeunload", beforeUnload);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("online", onOnline);
    guardInstalled = false;
  };

  // While offline, TUS items pause themselves through failed requests;
  // mark them clearly and resume network-paused items when back online.
  const networkPaused = new Set<string>();

  const onOffline = () => {
    for (const item of items.value) {
      if (item.status === "uploading" && item.transport === "tus") {
        networkPaused.add(item.id);
        drivers.get(item.id)?.pause();
      }
    }
  };

  const onOnline = () => {
    for (const id of networkPaused) {
      const item = find(id);
      if (item && item.status === "paused") resumeItem(id);
    }
    networkPaused.clear();
  };

  //
  // PERSISTENCE — metadata only, never credentials or file contents
  //

  function persist() {
    if (typeof localStorage === "undefined") return;

    const terminal = items.value.filter((i) => TERMINAL.has(i.status));
    const open = items.value.filter((i) => !TERMINAL.has(i.status));
    const kept = [...open, ...terminal.slice(-HISTORY_LIMIT)];

    const data: PersistedTransfer[] = kept.map((i) => ({
      id: i.id,
      path: i.path,
      name: i.name,
      type: i.type,
      transport: i.transport,
      overwrite: i.overwrite,
      totalBytes: i.totalBytes,
      sentBytes: i.sentBytes,
      status: i.status,
      startedAt: i.startedAt,
      finishedAt: i.finishedAt,
      error: i.error,
      fileSize: i.fileSize,
      fileLastModified: i.fileLastModified,
    }));

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Storage full/blocked: the live queue keeps working in memory.
    }
  }

  function restoreItems(): TransferItemState[] {
    if (typeof localStorage === "undefined") return [];

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];

      const parsed = JSON.parse(raw) as PersistedTransfer[];
      if (!Array.isArray(parsed)) return [];

      return parsed.map((p) => {
        const wasOpen = !TERMINAL.has(p.status);
        return {
          id: p.id,
          path: p.path,
          name: p.name,
          type: p.type,
          transport: p.transport,
          overwrite: p.overwrite,
          totalBytes: p.totalBytes,
          sentBytes: wasOpen ? 0 : p.sentBytes,
          speed: 0,
          eta: null,
          status: wasOpen ? ("needs-attention" as TransferStatus) : p.status,
          startedAt: p.startedAt,
          finishedAt: p.finishedAt,
          error: wasOpen ? i18n.global.t("transfers.interrupted") : p.error,
          attempts: 0,
          hasFile: false,
          fileSize: p.fileSize,
          fileLastModified: p.fileLastModified,
        };
      });
    } catch {
      return [];
    }
  }

  return {
    // STATE
    items,
    activeUploads,
    totalBytes,
    sentBytes,

    // ACTIONS
    upload,
    abort,
    pauseItem,
    resumeItem,
    cancelItem,
    retryItem,
    dismissItem,
    clearHistory,
    reselectFile,

    // GETTERS
    pendingUploadCount,
    hasActiveTransfers,
  };
});
