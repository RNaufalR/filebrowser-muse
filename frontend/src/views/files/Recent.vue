<template>
  <div>
    <header-bar showMenu showLogo>
      <title />
    </header-bar>

    <div class="recent-page">
      <h2>{{ t("recent.title") }}</h2>
      <p class="recent-page__subtitle">{{ t("recent.subtitle") }}</p>

      <div v-if="loading" class="message delayed">
        <div class="spinner">
          <div class="bounce1"></div>
          <div class="bounce2"></div>
          <div class="bounce3"></div>
        </div>
        <span>{{ t("files.loading") }}</span>
      </div>

      <p v-else-if="entries.length === 0" class="message">
        <i class="material-icons">history</i>
        <span>{{ t("recent.empty") }}</span>
      </p>

      <div v-else id="listing" class="file-icons list">
        <div>
          <router-link
            v-for="entry in entries"
            :key="entry.path"
            :to="`/files${entry.path}${entry.isDir ? '/' : ''}`"
            class="item"
          >
            <div>
              <i class="material-icons">{{
                entry.isDir ? "folder" : "insert_drive_file"
              }}</i>
            </div>
            <div>
              <p class="name">{{ entry.path }}</p>
              <p class="size">{{ entry.isDir ? "—" : filesize(entry.size) }}</p>
              <p class="modified">
                <time :datetime="entry.modified">{{
                  humanTime(entry.modified)
                }}</time>
              </p>
            </div>
          </router-link>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import dayjs from "dayjs";
import HeaderBar from "@/components/header/HeaderBar.vue";
import { files as api } from "@/api";
import { filesize } from "@/utils";

const { t } = useI18n();

const loading = ref(true);
const entries = ref<RecursiveEntry[]>([]);

const humanTime = (modified: string) => dayjs(modified).fromNow();

onMounted(async () => {
  try {
    const all = await api.fetchAll("/files/");
    entries.value = all
      .sort((a, b) => +new Date(b.modified) - +new Date(a.modified))
      .slice(0, 100);
  } catch {
    entries.value = [];
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.recent-page {
  padding: 0 1em;
  animation: cloudvm-fade-in 0.25s ease;
}

.recent-page h2 {
  color: var(--textSecondary);
  margin-bottom: 0.2em;
}

.recent-page__subtitle {
  color: var(--textPrimary);
  margin-top: 0;
}

.recent-page .item {
  text-decoration: none;
}
</style>
