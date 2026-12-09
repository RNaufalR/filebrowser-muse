import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import FileListing from "@/views/files/FileListing.vue";

/**
 * Large-directory pipeline benchmark (doc Phase 3, P0).
 *
 * There is no DOM in this environment (node test env, no jsdom /
 * @vue/test-utils), so a rendered-DOM benchmark is BLOCKED; what is
 * measured here is the listing *data pipeline* — the computeds that
 * filter, split and order items before render — driven through the
 * real FileListing setup with fixture directories of 100 / 1,000 /
 * 10,000 items. Rendered node count is bounded separately by the
 * progressive showLimit (asserted in the correctness checks: the
 * rendered groups never exceed showLimit entries).
 *
 * Timings are logged, not asserted (CI machines vary); correctness
 * is asserted. See docs/architecture/performance.md for the numbers
 * recorded in this environment.
 */

const harness = vi.hoisted(() => ({
  fileStore: {
    req: null as any,
    selected: [] as number[],
    selectedCount: 0,
    multiple: false,
    preselect: "",
    reload: false,
  },
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    user: { id: 1, viewMode: "list", perm: {}, dateFormat: false },
  }),
}));
vi.mock("@/stores/clipboard", () => ({
  useClipboardStore: () => ({ items: [], $patch: vi.fn() }),
}));
vi.mock("@/stores/file", () => ({
  useFileStore: () => harness.fileStore,
}));
vi.mock("@/stores/layout", () => ({
  useLayoutStore: () => ({
    currentPrompt: null,
    detailsOpen: false,
    loading: false,
    showHover: vi.fn(),
    closeHovers: vi.fn(),
    toggleDetails: vi.fn(),
  }),
}));
vi.mock("@/api", () => ({ users: { update: vi.fn() }, files: {} }));
vi.mock("@/router", () => ({ default: {} }));
vi.mock("@/i18n", () => ({ default: {} }));
vi.mock("@/utils/constants", () => ({ enableExec: false, enableThumbs: true }));
vi.mock("@/utils/upload", () => ({
  checkConflict: vi.fn(),
  scanFiles: vi.fn(),
  handleFiles: vi.fn(),
}));
vi.mock("@/utils/css", () => ({ default: vi.fn() }));
vi.mock("@/utils/buttons", () => ({
  default: { loading: vi.fn(), done: vi.fn(), success: vi.fn() },
}));
vi.mock("@/components/header/HeaderBar.vue", () => ({ default: {} }));
vi.mock("@/components/header/Action.vue", () => ({ default: {} }));
vi.mock("@/components/Search.vue", () => ({ default: {} }));
vi.mock("@/components/files/ListingItem.vue", () => ({ default: {} }));
vi.mock("@/components/files/DetailsPanel.vue", () => ({ default: {} }));
vi.mock("@/components/files/HomeDashboard.vue", () => ({ default: {} }));
vi.mock("@/components/ContextMenu.vue", () => ({ default: {} }));
vi.mock("vue-router", () => ({
  useRoute: () => ({ path: "/files/" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  onBeforeRouteUpdate: vi.fn(),
}));
vi.mock("vue-i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-i18n")>()),
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("pinia", async (importOriginal) => ({
  ...(await importOriginal<typeof import("pinia")>()),
  storeToRefs: () => ({ req: { value: harness.fileStore.req } }),
}));
vi.mock("vue", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue")>()),
  inject: () => vi.fn(),
  watch: vi.fn(),
  onMounted: vi.fn(),
  onBeforeUnmount: vi.fn(),
  useSSRContext: () => ({ modules: new Set<string>() }),
}));

function fixture(total: number) {
  const items = [];
  for (let i = 0; i < total; i++) {
    const isDir = i % 2 === 0;
    const name = isDir ? `dir-${i}` : `file-${i}.txt`;
    items.push({
      index: i,
      name,
      path: `/${name}`,
      url: `/files/${name}${isDir ? "/" : ""}`,
      size: isDir ? 0 : i * 10,
      modified: "2026-12-01T00:00:00Z",
      isDir,
      isSymlink: false,
      type: isDir ? "dir" : "text",
      extension: isDir ? "" : ".txt",
      mode: 0,
    });
  }
  return {
    path: "/",
    name: "",
    url: "/files/",
    isDir: true,
    items,
    numDirs: items.filter((i) => i.isDir).length,
    numFiles: items.filter((i) => !i.isDir).length,
    sorting: { by: "name", asc: true },
    size: 0,
    modified: "2026-12-01T00:00:00Z",
    index: 0,
    extension: "",
    mode: 0,
    isSymlink: false,
    type: "dir",
  };
}

function measurePipeline(total: number) {
  harness.fileStore.req = fixture(total);
  const bindings: any = (FileListing as any).setup({}, { expose: vi.fn() });
  const start = performance.now();
  const nav = bindings.navItems.value as unknown[];
  const dirs = bindings.dirs.value as unknown[];
  const files = bindings.files.value as unknown[];
  const merged = bindings.mergedItems.value as unknown[];
  const elapsed = performance.now() - start;

  console.log(
    `[bench] items=${total} pipeline=${elapsed.toFixed(2)}ms nav=${nav.length}`
  );
  return { nav, dirs, files, merged, elapsed };
}

describe("listing data pipeline (100 / 1k / 10k items)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    vi.stubGlobal("window", {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { getElementsByClassName: () => [] });
  });

  it.each([100, 1000, 10000])(
    "handles %i items with progressive render bounds",
    (total) => {
      const { nav, dirs, files, merged } = measurePipeline(total);
      // navigation order covers every item exactly once
      expect(nav).toHaveLength(total);
      // rendered groups are bounded by the progressive showLimit (50)
      expect(dirs.length).toBeLessThanOrEqual(50);
      expect(files.length).toBeLessThanOrEqual(50);
      expect(merged.length).toBeLessThanOrEqual(50);
      expect(dirs.length + files.length).toBeGreaterThan(0);
    }
  );
});
