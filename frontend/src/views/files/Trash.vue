<template>
  <div>
    <header-bar showMenu showLogo>
      <title />
    </header-bar>

    <div class="trash-page">
      <h2>{{ t("trash.title") }}</h2>
      <p class="trash-page__subtitle">{{ t("trash.subtitle") }}</p>

      <div v-if="rows.length > 0" class="trash-page__actions">
        <button class="button button--flat button--red" @click="emptyTrash">
          <i class="material-icons">delete_forever</i>
          <span>{{ t("trash.emptyTrash") }}</span>
        </button>
      </div>

      <div v-if="loading" class="message delayed">
        <div class="spinner">
          <div class="bounce1"></div>
          <div class="bounce2"></div>
          <div class="bounce3"></div>
        </div>
        <span>{{ t("files.loading") }}</span>
      </div>

      <p v-else-if="rows.length === 0" class="message">
        <i class="material-icons">delete_outline</i>
        <span>{{ t("trash.empty") }}</span>
      </p>

      <div v-else id="listing" class="file-icons list">
        <div>
          <div v-for="row in rows" :key="row.entryName" class="item trash-row">
            <div>
              <i class="material-icons">{{
                row.isDir ? "folder" : "insert_drive_file"
              }}</i>
            </div>
            <div class="trash-row__main">
              <p class="name">{{ row.itemName }}</p>
              <p class="trash-row__meta">
                {{ t("trash.originalLocation") }}:
                <code>{{ row.originalPath }}</code>
              </p>
              <p class="trash-row__meta">
                {{ t("trash.deletedAt") }}:
                <time :datetime="new Date(row.deletedAt).toISOString()">{{
                  humanTime(row.deletedAt)
                }}</time>
                <template v-if="!row.isDir">
                  · {{ filesize(row.size) }}</template
                >
              </p>
            </div>
            <div class="trash-row__buttons">
              <button
                class="button button--flat"
                :disabled="busy"
                @click="restore(row)"
              >
                <i class="material-icons">restore_from_trash</i>
                <span>{{ t("trash.restore") }}</span>
              </button>
              <button
                class="button button--flat button--red"
                :disabled="busy"
                @click="deletePermanently(row)"
              >
                <i class="material-icons">delete_forever</i>
                <span>{{ t("trash.deletePermanently") }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { inject, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import dayjs from "dayjs";
import HeaderBar from "@/components/header/HeaderBar.vue";
import { files as api } from "@/api";
import { filesize } from "@/utils";
import {
  TRASH_URL,
  ensureParentDirs,
  ensureTrash,
  parseEntryName,
} from "@/utils/trash";

const { t } = useI18n();
const $showError = inject<IToastError>("$showError")!;

interface TrashRow {
  entryName: string;
  entryUrl: string;
  innerUrl: string;
  itemName: string;
  isDir: boolean;
  size: number;
  originalPath: string;
  deletedAt: number;
}

const loading = ref(true);
const busy = ref(false);
const rows = ref<TrashRow[]>([]);

const humanTime = (ms: number) => dayjs(ms).fromNow();

function encodeSegments(path: string): string {
  return path
    .split("/")
    .map((s) => encodeURIComponent(s))
    .join("/");
}

async function load() {
  loading.value = true;
  try {
    await ensureTrash();
    const data = await api.fetch(TRASH_URL);
    const result: TrashRow[] = [];
    for (const entry of data.items ?? []) {
      if (!entry.isDir) continue;
      const info = parseEntryName(entry.name);
      if (!info) continue;
      try {
        const inner = await api.fetch(entry.url);
        const item = (inner.items ?? [])[0];
        if (!item) continue;
        result.push({
          entryName: entry.name,
          entryUrl: entry.url,
          innerUrl: item.url,
          itemName: item.name,
          isDir: item.isDir,
          size: item.size,
          originalPath: info.originalPath,
          deletedAt: info.deletedAt,
        });
      } catch {
        // entry without readable content — skip it
      }
    }
    rows.value = result.sort((a, b) => b.deletedAt - a.deletedAt);
  } catch {
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function restore(row: TrashRow) {
  busy.value = true;
  try {
    await ensureParentDirs(row.originalPath);
    await api.move([
      { from: row.innerUrl, to: `/files${encodeSegments(row.originalPath)}` },
    ]);
    await api.remove(row.entryUrl);
    await load();
  } catch (e) {
    $showError(e as Error);
  } finally {
    busy.value = false;
  }
}

async function deletePermanently(row: TrashRow) {
  if (!window.confirm(t("trash.confirmDelete", { name: row.itemName }))) return;
  busy.value = true;
  try {
    await api.remove(row.entryUrl);
    await load();
  } catch (e) {
    $showError(e as Error);
  } finally {
    busy.value = false;
  }
}

async function emptyTrash() {
  if (!window.confirm(t("trash.confirmEmpty"))) return;
  busy.value = true;
  try {
    await api.remove(TRASH_URL);
    await ensureTrash();
    await load();
  } catch (e) {
    $showError(e as Error);
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.trash-page {
  padding: 0 1em;
  animation: cloudvm-fade-in 0.25s ease;
}

.trash-page h2 {
  color: var(--textSecondary);
  margin-bottom: 0.2em;
}

.trash-page__subtitle {
  color: var(--textPrimary);
  margin-top: 0;
}

.trash-page__actions {
  margin: 0.5em 0 1em;
}

.trash-row {
  display: flex;
  align-items: center;
  gap: 0.5em;
}

.trash-row__main {
  flex: 1;
  min-width: 0;
}

.trash-row__meta {
  color: var(--textSecondary);
  font-size: 0.85em;
  margin: 0.1em 0;
}

.trash-row__buttons {
  display: flex;
  gap: 0.25em;
  flex-wrap: wrap;
}
</style>
