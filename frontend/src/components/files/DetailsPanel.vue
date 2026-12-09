<template>
  <aside
    class="details-panel"
    role="complementary"
    :aria-label="t('details.title')"
  >
    <div class="details-panel__header">
      <h2>{{ t("details.title") }}</h2>
      <button
        class="details-panel__close"
        @click="close"
        :aria-label="t('buttons.close')"
        :title="t('buttons.close')"
      >
        <i class="material-icons">close</i>
      </button>
    </div>

    <!-- multiple selection: aggregate summary -->
    <template v-if="mode === 'multi'">
      <p class="details-panel__name">
        {{ t("details.itemsSelected", { count: selectedItems.length }) }}
      </p>
      <dl class="details-panel__rows">
        <div v-if="filesTotal !== null">
          <dt>{{ t("prompts.size") }}</dt>
          <dd>{{ filesize(filesTotal) }}</dd>
        </div>
      </dl>
    </template>

    <!-- single item, or the current folder when nothing is selected -->
    <template v-else-if="target">
      <img
        v-if="target.type === 'image' && !target.isDir"
        class="details-panel__thumb"
        :src="thumbUrl"
        :alt="target.name"
        loading="lazy"
      />
      <p class="details-panel__name break-word">{{ target.name || "/" }}</p>

      <dl class="details-panel__rows">
        <div>
          <dt>{{ t("files.type") }}</dt>
          <dd>
            {{ itemTypeLabel(target) }}
            <span v-if="target.isSymlink">({{ t("details.symlink") }})</span>
          </dd>
        </div>
        <div v-if="extension">
          <dt>{{ t("details.extension") }}</dt>
          <dd>{{ extension }}</dd>
        </div>
        <div>
          <dt>
            {{ target.isDir ? t("details.folderSize") : t("prompts.size") }}
          </dt>
          <dd v-if="!target.isDir">{{ filesize(target.size) }}</dd>
          <dd v-else-if="folderSizeStatus === 'done'">
            {{ filesize(folderSize ?? 0) }}
          </dd>
          <dd v-else-if="folderSizeStatus === 'error'">—</dd>
          <dd v-else>{{ t("details.calculating") }}</dd>
        </div>
        <div v-if="mode === 'folder' && req">
          <dt>{{ t("prompts.numberFiles") }}</dt>
          <dd>{{ req.numFiles }}</dd>
        </div>
        <div v-if="mode === 'folder' && req">
          <dt>{{ t("prompts.numberDirs") }}</dt>
          <dd>{{ req.numDirs }}</dd>
        </div>
        <div>
          <dt>{{ t("details.location") }}</dt>
          <dd class="break-word">{{ location }}</dd>
        </div>
        <div>
          <dt>{{ t("prompts.fullPath") }}</dt>
          <dd class="break-word">
            <code>{{ fullPath }}</code>
            <button
              class="details-panel__copy"
              @click="copyPath"
              :aria-label="t('prompts.copyPath')"
              :title="t('prompts.copyPath')"
            >
              <i class="material-icons">content_paste</i>
            </button>
          </dd>
        </div>
        <div>
          <dt>{{ t("prompts.lastModified") }}</dt>
          <dd :title="modTimeAbsolute">{{ humanTime }}</dd>
        </div>
      </dl>

      <button
        class="button button--flat details-panel__fav"
        @click="toggleFavorite"
        :aria-pressed="isFavorite"
      >
        <i class="material-icons">{{ isFavorite ? "star" : "star_border" }}</i>
        {{ isFavorite ? t("buttons.unfavorite") : t("buttons.favorite") }}
      </button>
    </template>
  </aside>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useI18n } from "vue-i18n";
import dayjs from "dayjs";
import { files as api } from "@/api";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";
import { usePreferencesStore } from "@/stores/preferences";
import { filesize } from "@/utils";
import { copy } from "@/utils/clipboard";
import { removePrefix } from "@/api/utils";
import { cachedFolderSize, fetchFolderSize } from "@/utils/folderSizes";
import { extensionOf, itemTypeLabel, parentPathOf } from "@/utils/itemDetails";

const { t } = useI18n();
const $showError = inject<IToastError>("$showError")!;
const $showSuccess = inject<IToastSuccess>("$showSuccess")!;

const fileStore = useFileStore();
const layoutStore = useLayoutStore();
const prefs = usePreferencesStore();
const { req, selected } = storeToRefs(fileStore);

const selectedItems = computed<ResourceItem[]>(() =>
  req.value
    ? selected.value.map((index) => req.value!.items[index]).filter(Boolean)
    : []
);

const mode = computed<"multi" | "item" | "folder">(() => {
  if (selectedItems.value.length > 1) return "multi";
  if (selectedItems.value.length === 1) return "item";
  return "folder";
});

/** The single item shown, or the current folder itself. */
const target = computed<Resource | ResourceItem | null>(() => {
  if (mode.value === "item") return selectedItems.value[0];
  if (mode.value === "folder") return req.value;
  return null;
});

const filesTotal = computed(() => {
  const files = selectedItems.value.filter((item) => !item.isDir);
  if (files.length === 0) return null;
  return files.reduce((sum, item) => sum + item.size, 0);
});

const extension = computed(() =>
  target.value && !target.value.isDir ? extensionOf(target.value.name) : ""
);

const fullPath = computed(() =>
  target.value ? decodeURIComponent(removePrefix(target.value.url)) : ""
);

const location = computed(() =>
  target.value ? parentPathOf(target.value.path) : "/"
);

const humanTime = computed(() =>
  target.value ? dayjs(target.value.modified).fromNow() : ""
);

const modTimeAbsolute = computed(() =>
  target.value
    ? new Date(Date.parse(target.value.modified)).toLocaleString()
    : ""
);

const thumbUrl = computed(() =>
  target.value && target.value.type === "image"
    ? api.getPreviewURL(target.value as Resource, "thumb")
    : ""
);

const isFavorite = computed(() =>
  target.value ? prefs.isFavorite(target.value.url) : false
);

const toggleFavorite = () => {
  if (target.value) prefs.toggleFavorite(target.value.url);
};

const copyPath = () => {
  copy({ text: fullPath.value }).then(
    () => $showSuccess(t("success.linkCopied")),
    (e) => $showError(e)
  );
};

// Folder size (item 15 data): asynchronous, session-cached by
// utils/folderSizes — opening the panel never starts a fresh
// recursive scan of its own, it reuses the shared cache/inflight.
const folderSize = ref<number | undefined>(undefined);
const folderSizeStatus = ref<"idle" | "loading" | "done" | "error">("idle");

watch(
  () => (target.value?.isDir ? target.value.url : undefined),
  (url) => {
    if (!url) {
      folderSizeStatus.value = "idle";
      folderSize.value = undefined;
      return;
    }
    const cached = cachedFolderSize(url);
    if (cached !== undefined) {
      folderSize.value = cached;
      folderSizeStatus.value = "done";
      return;
    }
    folderSizeStatus.value = "loading";
    folderSize.value = undefined;
    fetchFolderSize(url)
      .then((size) => {
        if (target.value?.url === url) {
          folderSize.value = size;
          folderSizeStatus.value = "done";
        }
      })
      .catch(() => {
        if (target.value?.url === url) folderSizeStatus.value = "error";
      });
  },
  { immediate: true }
);

const close = () => layoutStore.setDetails(false);

/* Escape closes the panel (and returns focus to its toggle) without
   also clearing the listing selection: this capture-phase listener
   runs before FileListing's bubble-phase key handler. */
const keydown = (event: KeyboardEvent) => {
  if (event.key !== "Escape") return;
  if (layoutStore.currentPrompt !== null) return; // dialogs own Escape
  event.stopPropagation();
  close();
  document.getElementById("details-toggle")?.focus();
};

onMounted(() => {
  window.addEventListener("keydown", keydown, true);
});

onUnmounted(() => {
  window.removeEventListener("keydown", keydown, true);
});
</script>

<style scoped>
.details-panel {
  flex: 0 0 19rem;
  width: 19rem;
  align-self: flex-start;
  position: sticky;
  top: 4.5rem;
  max-height: calc(100vh - 5.5rem);
  overflow-y: auto;
  margin-left: 1em;
  padding: 1em;
  border: 1px solid var(--borderPrimary);
  border-radius: var(--radius-md);
  background: var(--surfacePrimary);
  color: var(--textPrimary);
  box-shadow: var(--shadow-1);
}

.details-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5em;
}

.details-panel__header h2 {
  margin: 0;
  font-size: var(--text-lg);
  color: var(--textSecondary);
}

.details-panel__close {
  border: 0;
  background: transparent;
  color: var(--textPrimary);
  cursor: pointer;
  padding: 0.3em;
  display: inline-flex;
}

.details-panel__thumb {
  max-width: 100%;
  border-radius: var(--radius-sm);
  margin-bottom: 0.6em;
}

.details-panel__name {
  font-weight: var(--font-weight-medium);
  color: var(--textSecondary);
  margin: 0.2em 0 0.6em 0;
}

.details-panel__rows {
  margin: 0;
}

.details-panel__rows > div {
  display: flex;
  justify-content: space-between;
  gap: 1em;
  padding: 0.35em 0;
  border-top: 1px solid var(--borderPrimary);
}

.details-panel__rows dt {
  color: var(--textPrimary);
}

.details-panel__rows dd {
  margin: 0;
  text-align: right;
  color: var(--textSecondary);
}

.details-panel__copy {
  border: 0;
  background: transparent;
  color: var(--textPrimary);
  cursor: pointer;
  padding: 0.1em;
  vertical-align: middle;
}

.details-panel__copy .material-icons {
  font-size: 1em;
}

.details-panel__fav {
  margin-top: 0.8em;
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
}

.break-word {
  word-break: break-all;
}

/* Mobile: the panel becomes a right-hand sheet over the content. */
@media (max-width: 736px) {
  .details-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(86vw, 20rem);
    max-height: none;
    margin-left: 0;
    border-radius: 0;
    z-index: var(--z-dropdown);
    box-shadow: var(--shadow-3);
  }
}
</style>
