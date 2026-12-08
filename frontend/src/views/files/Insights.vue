<template>
  <div>
    <header-bar showMenu showLogo>
      <title />
    </header-bar>

    <div class="insights-page">
      <h2>{{ t("insights.title") }}</h2>
      <p class="insights-page__subtitle">{{ t("insights.subtitle") }}</p>

      <div v-if="loading" class="message delayed">
        <div class="spinner">
          <div class="bounce1"></div>
          <div class="bounce2"></div>
          <div class="bounce3"></div>
        </div>
        <span>{{ t("files.loading") }}</span>
      </div>

      <p v-else-if="files.length === 0" class="message">
        <i class="material-icons">insights</i>
        <span>{{ t("insights.empty") }}</span>
      </p>

      <template v-else>
        <div class="insights-page__summary">
          <div class="insights-card">
            <p class="insights-card__label">{{ t("insights.totalFiles") }}</p>
            <p class="insights-card__value">{{ files.length }}</p>
          </div>
          <div class="insights-card">
            <p class="insights-card__label">{{ t("insights.totalSize") }}</p>
            <p class="insights-card__value">{{ filesize(totalSize) }}</p>
          </div>
        </div>

        <h3>{{ t("insights.largest") }}</h3>
        <div id="listing" class="file-icons list">
          <div>
            <router-link
              v-for="entry in largest"
              :key="'largest-' + entry.path"
              :to="`/files${entry.path}`"
              class="item"
            >
              <div><i class="material-icons">insert_drive_file</i></div>
              <div>
                <p class="name">{{ entry.path }}</p>
                <p class="size">{{ filesize(entry.size) }}</p>
                <p class="modified">
                  <time :datetime="entry.modified">{{
                    humanTime(entry.modified)
                  }}</time>
                </p>
              </div>
            </router-link>
          </div>
        </div>

        <h3>{{ t("insights.oldest") }}</h3>
        <div id="listing" class="file-icons list">
          <div>
            <router-link
              v-for="entry in oldest"
              :key="'oldest-' + entry.path"
              :to="`/files${entry.path}`"
              class="item"
            >
              <div><i class="material-icons">insert_drive_file</i></div>
              <div>
                <p class="name">{{ entry.path }}</p>
                <p class="size">{{ filesize(entry.size) }}</p>
                <p class="modified">
                  <time :datetime="entry.modified">{{
                    humanTime(entry.modified)
                  }}</time>
                </p>
              </div>
            </router-link>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import dayjs from "dayjs";
import HeaderBar from "@/components/header/HeaderBar.vue";
import { files as api } from "@/api";
import { filesize } from "@/utils";

const { t } = useI18n();

const loading = ref(true);
const entries = ref<RecursiveEntry[]>([]);

const humanTime = (modified: string) => dayjs(modified).fromNow();

const files = computed(() => entries.value.filter((e) => !e.isDir));
const totalSize = computed(() =>
  files.value.reduce((sum, e) => sum + e.size, 0)
);
const largest = computed(() =>
  [...files.value].sort((a, b) => b.size - a.size).slice(0, 20)
);
const oldest = computed(() =>
  [...files.value]
    .sort((a, b) => +new Date(a.modified) - +new Date(b.modified))
    .slice(0, 20)
);

onMounted(async () => {
  try {
    entries.value = await api.fetchAll("/files/");
  } catch {
    entries.value = [];
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.insights-page {
  padding: 0 1em;
  animation: cloudvm-fade-in 0.25s ease;
}

.insights-page h2 {
  color: var(--textSecondary);
  margin-bottom: 0.2em;
}

.insights-page h3 {
  color: var(--textSecondary);
  margin-top: 1.4em;
}

.insights-page__subtitle {
  color: var(--textPrimary);
  margin-top: 0;
}

.insights-page__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 1em;
}

.insights-card {
  border: 1px solid var(--borderPrimary);
  border-radius: 0.35em;
  background: var(--surfacePrimary);
  padding: 0.8em 1.2em;
  min-width: 12em;
}

.insights-card__label {
  color: var(--textPrimary);
  margin: 0;
  font-size: 0.9em;
}

.insights-card__value {
  color: var(--textSecondary);
  margin: 0.2em 0 0 0;
  font-size: 1.5em;
  font-weight: 600;
}

.insights-page .item {
  text-decoration: none;
}
</style>
