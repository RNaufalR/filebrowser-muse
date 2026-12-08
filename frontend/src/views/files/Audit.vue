<template>
  <div>
    <header-bar showMenu showLogo>
      <title />
    </header-bar>

    <div class="audit-page">
      <h2>{{ t("audit.title") }}</h2>
      <p class="audit-page__subtitle">{{ t("audit.subtitle") }}</p>

      <p v-if="!isAdmin" class="message">
        <i class="material-icons">lock</i>
        <span>{{ t("audit.adminOnly") }}</span>
      </p>

      <template v-else>
        <div class="audit-page__actions">
          <button class="button button--flat" @click="load">
            <i class="material-icons">refresh</i>
            <span>{{ t("audit.refresh") }}</span>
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

        <p v-else-if="entries.length === 0" class="message">
          <i class="material-icons">receipt_long</i>
          <span>{{ t("audit.empty") }}</span>
        </p>

        <div v-else class="audit-table-wrap">
          <table class="audit-table">
            <thead>
              <tr>
                <th>{{ t("audit.time") }}</th>
                <th>{{ t("audit.user") }}</th>
                <th>{{ t("audit.action") }}</th>
                <th>{{ t("audit.path") }}</th>
                <th>{{ t("audit.status") }}</th>
                <th>{{ t("audit.ip") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(entry, i) in entries" :key="i">
                <td>
                  <time :datetime="entry.time">{{
                    formatTime(entry.time)
                  }}</time>
                </td>
                <td>{{ entry.user || "—" }}</td>
                <td>
                  <code>{{ entry.action }}</code>
                </td>
                <td class="audit-table__path">{{ entry.path }}</td>
                <td>{{ entry.status }}</td>
                <td>{{ entry.ip }}</td>
              </tr>
            </tbody>
          </table>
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
import { useAuthStore } from "@/stores/auth";

// The audit log lives in the server's config directory; in this
// deployment that directory is inside the served root.
const AUDIT_FILE_URL = "/files/cloudstorage/audit.log";
const MAX_ENTRIES = 500;

interface AuditEntry {
  time: string;
  user: string;
  action: string;
  path: string;
  status: number;
  ip: string;
}

const { t } = useI18n();
const authStore = useAuthStore();
const isAdmin = computed(() => authStore.user?.perm.admin ?? false);

const loading = ref(true);
const entries = ref<AuditEntry[]>([]);

const formatTime = (iso: string) => dayjs(iso).format("YYYY-MM-DD HH:mm:ss");

async function load() {
  if (!isAdmin.value) {
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const data = await api.fetch(AUDIT_FILE_URL);
    const text = data.content ?? "";
    entries.value = text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => {
        try {
          return JSON.parse(line) as AuditEntry;
        } catch {
          return null;
        }
      })
      .filter((e): e is AuditEntry => e !== null)
      .reverse()
      .slice(0, MAX_ENTRIES);
  } catch {
    entries.value = [];
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.audit-page {
  padding: 0 1em;
  animation: cloudvm-fade-in 0.25s ease;
}

.audit-page h2 {
  color: var(--textSecondary);
  margin-bottom: 0.2em;
}

.audit-page__subtitle {
  color: var(--textPrimary);
  margin-top: 0;
}

.audit-table-wrap {
  overflow-x: auto;
}

.audit-table {
  border-collapse: collapse;
  width: 100%;
  font-size: 0.9em;
}

.audit-table th,
.audit-table td {
  text-align: left;
  padding: 0.4em 0.6em;
  border-bottom: 1px solid var(--borderPrimary, #ddd);
  white-space: nowrap;
}

.audit-table__path {
  white-space: normal;
  word-break: break-all;
}
</style>
