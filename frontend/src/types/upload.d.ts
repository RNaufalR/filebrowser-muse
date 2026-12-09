type Upload = {
  path: string;
  name: string;
  file: File | null;
  type: ResourceType;
  overwrite: boolean;
  totalBytes: number;
  sentBytes: number;
  rawProgress: {
    sentBytes: number;
  };
};

interface UploadEntry {
  name: string;
  size: number;
  isDir: boolean;
  fullPath?: string;
  to?: string;
  file?: File;
  overwrite?: boolean;
}

type UploadList = UploadEntry[];

/** Lifecycle states of one transfer in the unified queue (doc Phase 4). */
type TransferStatus =
  | "queued"
  | "preparing"
  | "uploading"
  | "paused"
  | "retrying"
  | "completed"
  | "failed"
  | "cancelled"
  | "needs-attention";

type TransferItemState = {
  id: string;
  path: string;
  name: string;
  type: ResourceType;
  /** Transport in use; null until the first attempt starts. */
  transport: "tus" | "resources" | null;
  overwrite: boolean;
  totalBytes: number;
  sentBytes: number;
  /** Bytes/sec from real progress samples; 0 when unknown. */
  speed: number;
  /** Seconds remaining; null when it cannot be computed honestly. */
  eta: number | null;
  status: TransferStatus;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
  attempts: number;
  /** Whether the File object is still available in this page session. */
  hasFile: boolean;
  fileSize: number;
  fileLastModified: number;
};
