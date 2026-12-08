<template>
  <div>
    <header-bar showMenu showLogo>
      <title />
    </header-bar>

    <div class="search-page">
      <h2>{{ t("searchPage.title") }}</h2>
      <p class="search-page__subtitle">{{ t("searchPage.subtitle") }}</p>

      <form class="search-page__form" @submit.prevent="submit">
        <input
          class="input input--block"
          type="text"
          v-model.trim="query"
          :placeholder="t('searchPage.placeholder')"
          :aria-label="t('searchPage.title')"
        />
        <button class="button button--flat button--blue" type="submit">
          {{ t("buttons.search") }}
        </button>
      </form>

      <div v-if="history.length > 0" class="search-page__history">
        <span>{{ t("search.history") }}</span>
        <button
          v-for="h in history"
          :key="h"
          class="chip"
          @click="applyHistory(h)"
        >
          {{ h }}
        </button>
        <button class="chip chip--ghost" @click="clearHistory">
          {{ t("search.clearHistory") }}
        </button>
      </div>

      <div class="search-page__filters">
        <label>
          {{ t("searchPage.type") }}
          <select v-model="typeFilter" class="input">
            <option value="all">{{ t("searchPage.allTypes") }}</option>
            <option value="folder">{{ t("buttons.folder") }}</option>
            <option value="image">{{ t("filters.image") }}</option>
            <option value="video">{{ t("filters.video") }}</option>
            <option value="audio">{{ t("filters.audio") }}</option>
            <option value="document">{{ t("filters.document") }}</option>
            <option value="archive">{{ t("filters.archive") }}</option>
            <option value="code">{{ t("filters.code") }}</option>
          </select>
        </label>
        <label>
          {{ t("searchPage.size") }}
          <select v-model="sizeFilter" class="input">
            <option value="any">{{ t("searchPage.anySize") }}</option>
            <option value="lt1">{{ t("searchPage.lt1") }}</option>
            <option value="b1to10">{{ t("searchPage.b1to10") }}</option>
            <option value="b10to100">{{ t("searchPage.b10to100") }}</option>
            <option value="gt100">{{ t("searchPage.gt100") }}</option>
          </select>
        </label>
        <label>
          {{ t("searchPage.modified") }}
          <select v-model="dateFilter" class="input">
            <option value="any">{{ t("searchPage.anyTime") }}</option>
            <option value="last7">{{ t("searchPage.last7") }}</option>
            <option value="last30">{{ t("searchPage.last30") }}</option>
            <option value="lastYear">{{ t("searchPage.lastYear") }}</option>
            <option value="olderYear">{{ t("searchPage.olderYear") }}</option>
          </select>
        </label>
      </div>

      <div v-if="loading" class="message delayed">
        <div class="spinner">
          <div class="bounce1"></div>
          <div class="bounce2"></div>
          <div class="bounce3"></div>
        </div>
        <span>{{ t("files.loading") }}</span>
      </div>

      <template v-else>
        <p class="search-page__count">
          {{ t("searchPage.results", { count: results.length }) }}
        </p>
        <p v-if="results.length === 0" class="message">
          <i class="material-icons">search_off</i>
          <span>{{ t("searchPage.noResults") }}</span>
        </p>
        <div v-else id="listing" class="file-icons list">
          <div>
            <router-link
              v-for="entry in results"
              :key="entry.path"
              :to="`/files${entry.path}${entry.isDir ? '/' : ''}`"
              class="item"
            >
              <div>
                <img
                  v-if="categoryOf(entry) === 'image'"
                  :src="thumbUrl(entry)"
                  :alt="entry.name"
                  loading="lazy"
                />
                <i v-else class="material-icons">{{
                  entry.isDir ? "folder" : "insert_drive_file"
                }}</i>
              </div>
              <div>
                <p class="name">{{ entry.path }}</p>
                <p class="size">
                  {{ entry.isDir ? "—" : filesize(entry.size) }}
                </p>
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
import { useRoute } from "vue-router";
import dayjs from "dayjs";
import HeaderBar from "@/components/header/HeaderBar.vue";
import { files as api } from "@/api";
import { filesize } from "@/utils";
import { categoryOf } from "@/utils/fileTypes";
import type { TypeFilter } from "@/stores/preferences";
import {
  clearSearchHistory,
  loadSearchHistory,
  rememberSearch,
} from "@/utils/searchHistory";

const { t } = useI18n();
const route = useRoute();

const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;

const loading = ref(true);
const entries = ref<RecursiveEntry[]>([]);
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const history = ref<string[]>(loadSearchHistory());
const typeFilter = ref<TypeFilter>("all");
const sizeFilter = ref("any");
const dateFilter = ref("any");

const humanTime = (modified: string) => dayjs(modified).fromNow();

const thumbUrl = (entry: RecursiveEntry) =>
  api.getPreviewURL(
    { path: entry.path, modified: entry.modified } as Resource,
    "thumb"
  );

const matchesSize = (entry: RecursiveEntry) => {
  if (entry.isDir || sizeFilter.value === "any") return true;
  switch (sizeFilter.value) {
    case "lt1":
      return entry.size < MB;
    case "b1to10":
      return entry.size >= MB && entry.size < 10 * MB;
    case "b10to100":
      return entry.size >= 10 * MB && entry.size < 100 * MB;
    case "gt100":
      return entry.size >= 100 * MB;
    default:
      return true;
  }
};

const matchesDate = (entry: RecursiveEntry) => {
  if (dateFilter.value === "any") return true;
  const age = Date.now() - +new Date(entry.modified);
  switch (dateFilter.value) {
    case "last7":
      return age <= 7 * DAY;
    case "last30":
      return age <= 30 * DAY;
    case "lastYear":
      return age <= 365 * DAY;
    case "olderYear":
      return age > 365 * DAY;
    default:
      return true;
  }
};

const results = computed(() => {
  const q = query.value.toLowerCase();
  return entries.value
    .filter((entry) => {
      if (q && !entry.name.toLowerCase().includes(q)) return false;
      if (typeFilter.value !== "all") {
        const category = categoryOf({
          isDir: entry.isDir,
          name: entry.name,
        });
        if (category !== typeFilter.value) return false;
      }
      return matchesSize(entry) && matchesDate(entry);
    })
    .slice(0, 200);
});

const submit = () => {
  history.value = rememberSearch(query.value);
};

const applyHistory = (value: string) => {
  query.value = value;
  history.value = rememberSearch(value);
};

const clearHistory = () => {
  clearSearchHistory();
  history.value = [];
};

onMounted(async () => {
  if (query.value) history.value = rememberSearch(query.value);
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
.search-page {
  padding: 0 1em;
  animation: cloudvm-fade-in 0.25s ease;
}

.search-page h2 {
  color: var(--textSecondary);
  margin-bottom: 0.2em;
}

.search-page__subtitle {
  color: var(--textPrimary);
  margin-top: 0;
}

.search-page__form {
  display: flex;
  gap: 0.6em;
  max-width: 44em;
}

.search-page__history {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4em;
  margin-top: 0.8em;
  color: var(--textPrimary);
}

.chip {
  border: 1px solid var(--borderPrimary);
  background: var(--surfacePrimary);
  color: var(--textPrimary);
  border-radius: 999px;
  padding: 0.3em 0.85em;
  cursor: pointer;
  font-size: 0.88em;
}

.chip--ghost {
  border-style: dashed;
}

.search-page__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 1em;
  margin-top: 1em;
  color: var(--textPrimary);
}

.search-page__filters label {
  display: flex;
  align-items: center;
  gap: 0.4em;
}

.search-page__count {
  color: var(--textPrimary);
}

.search-page .item {
  text-decoration: none;
}
</style>
