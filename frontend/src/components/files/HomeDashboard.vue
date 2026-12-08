<template>
  <section class="home-dashboard" :aria-label="t('dashboard.title')">
    <div class="home-dashboard__cards">
      <div class="home-card">
        <i class="material-icons">storage</i>
        <div>
          <p class="home-card__label">{{ t("dashboard.storage") }}</p>
          <progress-bar :val="usedPercentage" size="small"></progress-bar>
          <p class="home-card__value">
            {{
              t("dashboard.storageFree", {
                free: prettyBytes(freeBytes),
                total: prettyBytes(totalBytes),
              })
            }}
          </p>
        </div>
      </div>
      <div class="home-card">
        <i class="material-icons">folder</i>
        <div>
          <p class="home-card__label">{{ t("dashboard.items") }}</p>
          <p class="home-card__value">
            {{ numDirs }} {{ t("files.folders") }} &middot; {{ numFiles }}
            {{ t("files.files") }}
          </p>
        </div>
      </div>
    </div>

    <div class="home-dashboard__lists">
      <div class="home-list">
        <h3>{{ t("dashboard.recent") }}</h3>
        <p v-if="recentItems.length === 0" class="home-list__empty">
          {{ t("dashboard.empty") }}
        </p>
        <router-link
          v-for="item in recentItems"
          :key="item.path"
          :to="item.url"
          class="home-list__row"
        >
          <i class="material-icons">{{
            item.isDir ? "folder" : "insert_drive_file"
          }}</i>
          <span class="home-list__name">{{ item.name }}</span>
          <span class="home-list__meta">{{ humanTime(item.modified) }}</span>
        </router-link>
      </div>
      <div class="home-list">
        <h3>{{ t("dashboard.largest") }}</h3>
        <p v-if="largestFiles.length === 0" class="home-list__empty">
          {{ t("dashboard.empty") }}
        </p>
        <router-link
          v-for="item in largestFiles"
          :key="item.path"
          :to="item.url"
          class="home-list__row"
        >
          <i class="material-icons">insert_drive_file</i>
          <span class="home-list__name">{{ item.name }}</span>
          <span class="home-list__meta">{{ filesize(item.size) }}</span>
        </router-link>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import dayjs from "dayjs";
import prettyBytes from "pretty-bytes";
import { files as api } from "@/api";
import { filesize } from "@/utils";
import ProgressBar from "@/components/ProgressBar.vue";

const props = defineProps<{
  items: ResourceItem[];
  numDirs: number;
  numFiles: number;
}>();

const { t } = useI18n();

const usedBytes = ref(0);
const totalBytes = ref(0);

const usedPercentage = computed(() =>
  totalBytes.value > 0
    ? Math.round((usedBytes.value / totalBytes.value) * 100)
    : 0
);
const freeBytes = computed(() =>
  Math.max(0, totalBytes.value - usedBytes.value)
);

const recentItems = computed(() =>
  [...props.items]
    .sort((a, b) => +new Date(b.modified) - +new Date(a.modified))
    .slice(0, 5)
);

const largestFiles = computed(() =>
  props.items
    .filter((item) => !item.isDir)
    .sort((a, b) => b.size - a.size)
    .slice(0, 5)
);

const humanTime = (modified: string) => dayjs(modified).fromNow();

onMounted(async () => {
  try {
    const usage = await api.usage("/files/", new AbortController().signal);
    usedBytes.value = usage.used;
    totalBytes.value = usage.total;
  } catch {
    // the sidebar already surfaces usage errors; the dashboard stays silent
  }
});
</script>

<style scoped>
.home-dashboard {
  margin: 0 0 1em 0;
  animation: cloudvm-fade-in 0.25s ease;
}

.home-dashboard__cards {
  display: flex;
  flex-wrap: wrap;
  gap: 1em;
}

.home-card {
  display: flex;
  gap: 0.75em;
  align-items: center;
  background: var(--surfacePrimary);
  border: 1px solid var(--borderPrimary);
  border-radius: 0.4em;
  padding: 0.9em 1.1em;
  min-width: 16em;
  flex: 1;
}

.home-card i {
  font-size: 2.2em;
  color: var(--blue);
}

.home-card__label {
  margin: 0;
  font-size: 0.85em;
  color: var(--textPrimary);
}

.home-card__value {
  margin: 0.25em 0 0 0;
  font-weight: 600;
  color: var(--textSecondary);
}

.home-dashboard__lists {
  display: flex;
  flex-wrap: wrap;
  gap: 1em;
  margin-top: 1em;
}

.home-list {
  flex: 1;
  min-width: 16em;
  background: var(--surfacePrimary);
  border: 1px solid var(--borderPrimary);
  border-radius: 0.4em;
  padding: 0.6em 1em 0.8em 1em;
}

.home-list h3 {
  margin: 0.3em 0 0.6em 0;
  font-size: 0.95em;
  color: var(--textSecondary);
}

.home-list__row {
  display: flex;
  align-items: center;
  gap: 0.5em;
  padding: 0.3em 0;
  color: var(--textPrimary);
  text-decoration: none;
}

.home-list__row:hover {
  color: var(--textSecondary);
}

.home-list__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.home-list__meta {
  font-size: 0.85em;
  opacity: 0.8;
}

.home-list__empty {
  color: var(--textPrimary);
  font-size: 0.9em;
}
</style>
