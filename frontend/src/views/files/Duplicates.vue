<template>
  <div>
    <header-bar showMenu showLogo>
      <title />
    </header-bar>

    <div class="dup-page">
      <h2>{{ t("duplicates.title") }}</h2>
      <p class="dup-page__subtitle">
        {{ t("duplicates.subtitle", { folder: folderUrl }) }}
      </p>
      <p class="dup-page__warning">{{ t("duplicates.warning") }}</p>

      <div v-if="scanning" class="message delayed">
        <div class="spinner">
          <div class="bounce1"></div>
          <div class="bounce2"></div>
          <div class="bounce3"></div>
        </div>
        <span>{{ t("duplicates.scanning") }}</span>
      </div>

      <template v-else>
        <div class="dup-page__actions">
          <button
            v-if="candidateGroups.length > 0 && !verified"
            class="button button--flat"
            :disabled="verifying"
            @click="verifyAll"
          >
            <i class="material-icons">verified</i>
            <span>{{ t("duplicates.verifyAll") }}</span>
          </button>
          <span v-if="verifying" class="dup-page__progress">
            {{ t("duplicates.verifying", { done, total }) }}
            <button
              class="button button--flat button--red"
              @click="cancelled = true"
            >
              {{ t("buttons.cancel") }}
            </button>
          </span>
        </div>

        <p v-if="groups.length === 0" class="message">
          <i class="material-icons">content_copy</i>
          <span>{{ t("duplicates.empty") }}</span>
        </p>

        <div v-for="group in groups" :key="group.key" class="dup-group">
          <p class="dup-group__title">
            <strong>{{ group.name }}</strong> · {{ filesize(group.size) }}
            <span v-if="group.checksum" class="dup-badge dup-badge--ok">
              {{ t("duplicates.confirmed") }} ·
              {{ t("duplicates.wasted", { size: filesize(group.wasted) }) }}
            </span>
            <span v-else class="dup-badge">{{ t("duplicates.possible") }}</span>
          </p>
          <ul class="dup-group__files">
            <li v-for="f in group.files" :key="f.path">
              <router-link :to="`/files${f.path}`">{{ f.path }}</router-link>
            </li>
          </ul>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import HeaderBar from "@/components/header/HeaderBar.vue";
import { files as api } from "@/api";
import { filesize } from "@/utils";

/**
 * Duplicate finder (item 27). Candidates are files in the current
 * folder tree sharing name and size; because a recursive walk is
 * expensive on large roots, the scan is limited to the folder the
 * page was opened from. Candidates can be confirmed with the existing
 * checksum endpoint — only candidates are checksummed.
 */
interface DupGroup {
  key: string;
  name: string;
  size: number;
  files: RecursiveEntry[];
  checksum?: string;
  wasted: number;
}

const { t } = useI18n();
const route = useRoute();

const folderUrl = computed(() => {
  const q = route.query.path;
  return typeof q === "string" && q.startsWith("/files") ? q : "/files/";
});

const scanning = ref(true);
const verifying = ref(false);
const verified = ref(false);
const cancelled = ref(false);
const done = ref(0);
const total = ref(0);
const candidateGroups = ref<DupGroup[]>([]);
const confirmedGroups = ref<DupGroup[]>([]);

const groups = computed(() =>
  verified.value ? confirmedGroups.value : candidateGroups.value
);

async function scan() {
  scanning.value = true;
  try {
    const entries = await api.fetchAll(folderUrl.value);
    const byKey = new Map<string, RecursiveEntry[]>();
    for (const e of entries) {
      if (e.isDir) continue;
      const key = `${e.name}|${e.size}`;
      const list = byKey.get(key) ?? [];
      list.push(e);
      byKey.set(key, list);
    }
    candidateGroups.value = [...byKey.entries()]
      .filter(([, files]) => files.length > 1)
      .map(([key, files]) => ({
        key,
        name: files[0].name,
        size: files[0].size,
        files,
        wasted: 0,
      }))
      .sort((a, b) => b.size * b.files.length - a.size * a.files.length);
  } catch {
    candidateGroups.value = [];
  } finally {
    scanning.value = false;
  }
}

async function verifyAll() {
  verifying.value = true;
  cancelled.value = false;
  done.value = 0;
  total.value = candidateGroups.value.reduce((n, g) => n + g.files.length, 0);
  const byChecksum = new Map<string, DupGroup>();
  try {
    for (const group of candidateGroups.value) {
      for (const file of group.files) {
        if (cancelled.value) return;
        const checksum = await api.checksum(`/files${file.path}`, "md5");
        done.value++;
        const key = `${checksum}|${file.size}`;
        const existing = byChecksum.get(key);
        if (existing) existing.files.push(file);
        else
          byChecksum.set(key, {
            key,
            name: file.name,
            size: file.size,
            files: [file],
            checksum,
            wasted: 0,
          });
      }
    }
    confirmedGroups.value = [...byChecksum.values()]
      .filter((g) => g.files.length > 1)
      .map((g) => ({ ...g, wasted: g.size * (g.files.length - 1) }))
      .sort((a, b) => b.wasted - a.wasted);
    verified.value = true;
  } finally {
    verifying.value = false;
  }
}

onMounted(scan);
</script>

<style scoped>
.dup-page {
  padding: 0 1em;
  animation: cloudvm-fade-in 0.25s ease;
}

.dup-page h2 {
  color: var(--textSecondary);
  margin-bottom: 0.2em;
}

.dup-page__subtitle {
  color: var(--textPrimary);
  margin-top: 0;
}

.dup-page__warning {
  color: var(--textSecondary);
  font-size: 0.9em;
}

.dup-page__actions {
  display: flex;
  align-items: center;
  gap: 1em;
  margin: 0.5em 0 1em;
}

.dup-group {
  border: 1px solid var(--borderPrimary, #ddd);
  border-radius: 0.4em;
  padding: 0.6em 0.9em;
  margin-bottom: 0.8em;
}

.dup-group__title {
  margin: 0.2em 0;
}

.dup-group__files {
  margin: 0.3em 0;
  padding-left: 1.4em;
}

.dup-badge {
  background: rgba(127, 127, 127, 0.2);
  border-radius: 1em;
  padding: 0.1em 0.6em;
  font-size: 0.85em;
  margin-left: 0.5em;
}

.dup-badge--ok {
  background: rgba(67, 160, 71, 0.25);
}
</style>
