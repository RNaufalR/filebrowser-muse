<template>
  <errors v-if="error" :errorCode="error.status" />
  <div class="row" v-else>
    <div class="column">
      <div class="card">
        <div class="card-title">
          <h2>{{ t("overview.title") }}</h2>
          <button
            class="button"
            @click="load"
            :disabled="loading"
            :aria-label="t('overview.refresh')"
          >
            <i class="material-icons">refresh</i>
            <span>{{ t("overview.refresh") }}</span>
          </button>
        </div>
        <div class="card-content" v-if="loading && !overview">
          <p class="overview-note">{{ t("overview.loading") }}</p>
        </div>
        <div class="card-content" v-else-if="overview">
          <p class="overview-note">{{ t("overview.snapshotNote") }}</p>
          <dl class="overview-list">
            <div>
              <dt>{{ t("overview.version") }}</dt>
              <dd>{{ overview.version }} ({{ overview.commit }})</dd>
            </div>
            <div>
              <dt>{{ t("overview.startedAt") }}</dt>
              <dd>{{ formatDate(overview.startedAt) }}</dd>
            </div>
            <div>
              <dt>{{ t("overview.uptime") }}</dt>
              <dd>{{ formatUptime(overview.uptimeSeconds) }}</dd>
            </div>
            <div>
              <dt>{{ t("overview.health") }}</dt>
              <dd>
                <span
                  class="overview-health"
                  :data-tone="healthTone(overview.health.status)"
                >
                  {{
                    t(
                      `overview.healthStatus.${healthTone(overview.health.status)}`
                    )
                  }}
                </span>
                <ul class="overview-checks">
                  <li v-for="check in overview.health.checks" :key="check.name">
                    {{ t(`overview.check.${check.name}`) }}:
                    {{ t(`overview.checkStatus.${check.status}`) }}
                  </li>
                </ul>
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <template v-if="overview">
        <div class="card">
          <div class="card-title">
            <h2>{{ t("overview.usersAndShares") }}</h2>
          </div>
          <div class="card-content">
            <dl class="overview-list">
              <div>
                <dt>{{ t("overview.usersTotal") }}</dt>
                <dd>{{ overview.users.total }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.sharesTotal") }}</dt>
                <dd>{{ overview.shares.total }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.sharesActive") }}</dt>
                <dd>{{ overview.shares.active }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.sharesExpiringSoon") }}</dt>
                <dd>{{ overview.shares.expiringSoon }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.sharesPasswordProtected") }}</dt>
                <dd>{{ overview.shares.passwordProtected }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.sharesExhausted") }}</dt>
                <dd>{{ overview.shares.exhausted }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.sharesExpired") }}</dt>
                <dd>{{ overview.shares.expired }}</dd>
              </div>
            </dl>
          </div>
        </div>

        <div class="card">
          <div class="card-title">
            <h2>{{ t("overview.storage") }}</h2>
          </div>
          <div class="card-content">
            <dl class="overview-list">
              <div>
                <dt>{{ t("overview.provider") }}</dt>
                <dd>{{ overview.provider.name }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.capabilities") }}</dt>
                <dd>
                  {{
                    enabledCapabilities(overview.provider.capabilities).join(
                      ", "
                    ) || t("overview.notAvailable")
                  }}
                </dd>
              </div>
              <div>
                <dt>{{ t("overview.diskRootVolume") }}</dt>
                <dd v-if="overview.disk">
                  {{ filesize(overview.disk.used) }} /
                  {{ filesize(overview.disk.total) }}
                  <span v-if="diskPercent !== null">({{ diskPercent }}%)</span>
                </dd>
                <dd v-else class="overview-unavailable">
                  {{ t("overview.notAvailable") }}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <div class="card">
          <div class="card-title">
            <h2>{{ t("overview.runtimeMetrics") }}</h2>
          </div>
          <div class="card-content">
            <p class="overview-note">
              {{
                t("overview.metricsSince", {
                  time: formatDate(overview.metrics.startedAt),
                })
              }}
            </p>
            <dl class="overview-list">
              <div v-for="cls in statusClasses" :key="cls">
                <dt>{{ t("overview.requests", { cls }) }}</dt>
                <dd>{{ classCount(overview.metrics.requestsByClass, cls) }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.authFailures") }}</dt>
                <dd>{{ overview.metrics.authFailures }}</dd>
              </div>
              <div>
                <dt>{{ t("overview.rateLimitRejections") }}</dt>
                <dd>{{ overview.metrics.rateLimitRejections }}</dd>
              </div>
            </dl>
          </div>
        </div>

        <div class="card">
          <div class="card-title">
            <h2>{{ t("overview.securityEvents") }}</h2>
          </div>
          <div class="card-content">
            <template v-if="overview.security">
              <p class="overview-note">
                {{
                  t("overview.securityWindow", {
                    entries: overview.security.windowEntries,
                    limit: overview.security.windowLimit,
                  })
                }}
              </p>
              <dl class="overview-list">
                <div>
                  <dt>{{ t("overview.loginFailures") }}</dt>
                  <dd>{{ overview.security.loginFailures }}</dd>
                </div>
                <div>
                  <dt>{{ t("overview.loginRateLimited") }}</dt>
                  <dd>{{ overview.security.loginRateLimited }}</dd>
                </div>
                <div>
                  <dt>{{ t("overview.shareAccesses") }}</dt>
                  <dd>{{ overview.security.shareAccesses }}</dd>
                </div>
                <div>
                  <dt>{{ t("overview.shareAccessFailures") }}</dt>
                  <dd>{{ overview.security.shareAccessFailures }}</dd>
                </div>
                <div>
                  <dt>{{ t("overview.shareDownloads") }}</dt>
                  <dd>{{ overview.security.shareDownloads }}</dd>
                </div>
                <div>
                  <dt>{{ t("overview.sharesCreatedDeleted") }}</dt>
                  <dd>
                    {{ overview.security.sharesCreated }} /
                    {{ overview.security.sharesDeleted }}
                  </dd>
                </div>
                <div v-if="overview.security.lastEventAt">
                  <dt>{{ t("overview.lastEventAt") }}</dt>
                  <dd>{{ formatDate(overview.security.lastEventAt) }}</dd>
                </div>
              </dl>
            </template>
            <p class="overview-unavailable" v-else>
              {{ t("overview.notAvailable") }}
            </p>
          </div>
        </div>

        <div class="card" v-if="overview.unavailable.length > 0">
          <div class="card-title">
            <h2>{{ t("overview.unavailableTitle") }}</h2>
          </div>
          <div class="card-content">
            <ul class="overview-unavailable-list">
              <li v-for="name in overview.unavailable" :key="name">
                {{ t(`overview.unavailableMetric.${name}`) }} —
                {{ t("overview.notAvailable") }}
              </li>
            </ul>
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
import Errors from "@/views/Errors.vue";
import { getOverview, type AdminOverview } from "@/api/admin";
import { StatusError } from "@/api/utils";
import { filesize } from "@/utils";
import {
  classCount,
  enabledCapabilities,
  formatUptime,
  healthTone,
  percentUsed,
} from "@/utils/overview";

const { t } = useI18n();

const overview = ref<AdminOverview | null>(null);
const error = ref<StatusError | null>(null);
const loading = ref(false);
const statusClasses = ["2xx", "3xx", "4xx", "5xx"];

const diskPercent = computed(() =>
  overview.value?.disk
    ? percentUsed(overview.value.disk.used, overview.value.disk.total)
    : null
);

function formatDate(iso: string): string {
  return dayjs(iso).format("YYYY-MM-DD HH:mm:ss");
}

async function load() {
  loading.value = true;
  error.value = null;
  try {
    overview.value = await getOverview();
  } catch (e) {
    if (e instanceof StatusError) {
      error.value = e;
    } else {
      error.value = new StatusError("unknown", 500);
    }
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.overview-note {
  color: var(--textSecondary);
  font-size: var(--text-sm);
}

.overview-list {
  display: grid;
  gap: 0.5rem;
  margin: 0;
}

.overview-list > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 1px solid var(--dividerPrimary);
  padding-bottom: 0.5rem;
}

.overview-list dt {
  color: var(--textSecondary);
}

.overview-list dd {
  margin: 0;
  color: var(--textPrimary);
  text-align: right;
  overflow-wrap: anywhere;
}

.overview-checks {
  margin: 0.25rem 0 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  color: var(--textSecondary);
}

.overview-health[data-tone="ok"] {
  color: var(--color-success);
}

.overview-health[data-tone="degraded"] {
  color: var(--color-error);
}

.overview-health[data-tone="unknown"] {
  color: var(--color-warning);
}

.overview-unavailable,
.overview-unavailable-list {
  color: var(--textSecondary);
}

.overview-unavailable-list {
  margin: 0;
  padding-left: 1.25rem;
}
</style>
