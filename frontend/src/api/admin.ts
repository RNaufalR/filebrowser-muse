import { fetchJSON } from "./utils";

/**
 * Types for GET /api/admin/overview (doc Phase 8). Every field maps
 * to a metric defined in docs/architecture/metrics.md. Fields the
 * backend cannot observe are null (disk, security) or named in
 * `unavailable` — never fabricated numbers.
 */

export interface OverviewCapabilities {
  SeekableFiles: boolean;
  AtomicRename: boolean;
  Symlinks: boolean;
  SymlinkGuard: boolean;
  NativeCopy: boolean;
  ModeBits: boolean;
  DiskUsage: boolean;
  NativeVersioning: boolean;
  RealPaths: boolean;
}

export interface OverviewHealthCheck {
  name: string;
  status: "ok" | "error" | "unknown";
}

export interface OverviewSecurity {
  windowEntries: number;
  windowLimit: number;
  lastEventAt?: string;
  loginFailures: number;
  loginRateLimited: number;
  shareAccesses: number;
  shareAccessFailures: number;
  shareDownloads: number;
  sharesCreated: number;
  sharesDeleted: number;
}

export interface AdminOverview {
  version: string;
  commit: string;
  startedAt: string;
  uptimeSeconds: number;
  users: { total: number };
  shares: {
    total: number;
    active: number;
    expiringSoon: number;
    passwordProtected: number;
    exhausted: number;
    expired: number;
  };
  disk: { total: number; used: number } | null;
  provider: { name: string; capabilities: OverviewCapabilities };
  health: { status: string; checks: OverviewHealthCheck[] };
  metrics: {
    startedAt: string;
    requestsByClass: Record<string, number>;
    authFailures: number;
    rateLimitRejections: number;
  };
  security: OverviewSecurity | null;
  unavailable: string[];
}

export async function getOverview(): Promise<AdminOverview> {
  return fetchJSON<AdminOverview>("/api/admin/overview");
}
