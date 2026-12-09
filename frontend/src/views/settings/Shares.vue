<template>
  <errors v-if="error" :errorCode="error.status" />
  <div class="row" v-else-if="!layoutStore.loading">
    <div class="column">
      <div class="card">
        <div class="card-title">
          <h2>{{ t("settings.shareManagement") }}</h2>
        </div>

        <div class="card-content full" v-if="links.length > 0">
          <div class="share-summary">
            <div class="share-stat">
              <span class="share-stat-value">{{ summary.active }}</span>
              <span class="share-stat-label">{{
                t("settings.sharesActive")
              }}</span>
            </div>
            <div class="share-stat">
              <span class="share-stat-value">{{ summary.expiringSoon }}</span>
              <span class="share-stat-label">{{
                t("settings.sharesExpiringSoon")
              }}</span>
            </div>
            <div class="share-stat">
              <span class="share-stat-value">{{
                summary.passwordProtected
              }}</span>
              <span class="share-stat-label">{{
                t("settings.sharesProtected")
              }}</span>
            </div>
            <div class="share-stat">
              <span class="share-stat-value">{{ summary.exhausted }}</span>
              <span class="share-stat-label">{{
                t("settings.sharesExhausted")
              }}</span>
            </div>
          </div>

          <div class="share-bulk" v-if="selected.size > 0">
            <button class="button button--red" @click="revokeSelected">
              {{ t("settings.revokeSelected") }} ({{ selected.size }})
            </button>
          </div>

          <table>
            <tr>
              <th class="small">
                <input
                  type="checkbox"
                  :checked="allSelected"
                  @change="toggleAll"
                  :aria-label="t('settings.revokeSelected')"
                />
              </th>
              <th>{{ t("settings.path") }}</th>
              <th>{{ t("settings.shareCreated") }}</th>
              <th>{{ t("settings.shareExpires") }}</th>
              <th>{{ t("settings.shareStatus") }}</th>
              <th>{{ t("settings.sharePassword") }}</th>
              <th>{{ t("settings.shareDownloads") }}</th>
              <th v-if="authStore.user?.perm.admin">
                {{ t("settings.username") }}
              </th>
              <th></th>
              <th></th>
            </tr>

            <tr v-for="link in links" :key="link.hash">
              <td class="small">
                <input
                  type="checkbox"
                  :checked="selected.has(link.hash)"
                  @change="toggleOne(link.hash)"
                />
              </td>
              <td>
                <a :href="buildLink(link)" target="_blank">{{ link.path }}</a>
              </td>
              <td>
                <template v-if="link.created">{{
                  humanAbsolute(link.created)
                }}</template>
                <template v-else>—</template>
              </td>
              <td>
                <template v-if="link.expire !== 0">
                  {{ humanAbsolute(link.expire) }} ({{
                    humanTime(link.expire)
                  }})
                </template>
                <template v-else>{{ t("permanent") }}</template>
              </td>
              <td>
                <span
                  class="share-chip"
                  :class="`share-chip--${statusOf(link)}`"
                  >{{
                    t(`settings.shareStatus${statusKey(statusOf(link))}`)
                  }}</span
                >
              </td>
              <td>
                <i class="material-icons" v-if="link.hasPassword">lock</i>
                <template v-else>—</template>
              </td>
              <td>
                {{ link.downloads ?? 0 }} /
                <template v-if="(link.maxDownloads ?? 0) > 0">{{
                  link.maxDownloads
                }}</template>
                <template v-else>∞</template>
              </td>
              <td v-if="authStore.user?.perm.admin">{{ link.username }}</td>
              <td class="small">
                <button
                  class="action"
                  @click="deleteLink($event, link)"
                  :aria-label="t('buttons.delete')"
                  :title="t('buttons.delete')"
                >
                  <i class="material-icons">delete</i>
                </button>
              </td>
              <td class="small">
                <button
                  class="action copy-clipboard"
                  :aria-label="t('buttons.copyToClipboard')"
                  :title="t('buttons.copyToClipboard')"
                  @click="copyToClipboard(buildLink(link))"
                >
                  <i class="material-icons">content_paste</i>
                </button>
              </td>
            </tr>
          </table>
        </div>
        <h2 class="message" v-else>
          <i class="material-icons">sentiment_dissatisfied</i>
          <span>{{ t("files.lonely") }}</span>
        </h2>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "@/stores/auth";
import { useLayoutStore } from "@/stores/layout";
import { share as api, users } from "@/api";
import dayjs from "dayjs";
import Errors from "@/views/Errors.vue";
import { computed, inject, ref, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { StatusError } from "@/api/utils";
import { copy } from "@/utils/clipboard";
import { runBulk } from "@/utils/bulk";
import {
  shareStatus,
  summarizeShares,
  type ShareStatus,
} from "@/utils/shareStatus";

const $showError = inject<IToastError>("$showError")!;
const $showSuccess = inject<IToastSuccess>("$showSuccess")!;
const { t } = useI18n();

const layoutStore = useLayoutStore();
const authStore = useAuthStore();

const error = ref<StatusError | null>(null);
const links = ref<Share[]>([]);
const selected = ref<Set<string>>(new Set());
// Statuses are computed against the moment the page loaded, using the
// server-issued unix timestamps returned by the API.
const nowSeconds = ref(Math.floor(Date.now() / 1000));

const summary = computed(() => summarizeShares(links.value, nowSeconds.value));
const allSelected = computed(
  () => links.value.length > 0 && selected.value.size === links.value.length
);
const statusOf = (link: Share) => shareStatus(link, nowSeconds.value);
const statusKey = (s: ShareStatus) =>
  s === "active"
    ? "Active"
    : s === "expiring"
      ? "Expiring"
      : s === "exhausted"
        ? "Exhausted"
        : "Expired";

onMounted(async () => {
  layoutStore.loading = true;

  try {
    const newLinks = await api.list();
    if (authStore.user?.perm.admin) {
      const userMap = new Map<number, string>();
      for (const user of await users.getAll())
        userMap.set(user.id, user.username);
      for (const link of newLinks) {
        if (link.userID && userMap.has(link.userID))
          link.username = userMap.get(link.userID);
      }
    }
    links.value = newLinks;
  } catch (err) {
    if (err instanceof Error) {
      error.value = err;
    }
  } finally {
    layoutStore.loading = false;
  }
});

const copyToClipboard = (text: string) => {
  copy({ text }).then(
    () => {
      $showSuccess(t("success.linkCopied"));
    },
    () => {
      copy({ text }, { permission: true }).then(
        () => {
          $showSuccess(t("success.linkCopied"));
        },
        (e) => {
          $showError(e);
        }
      );
    }
  );
};

const toggleOne = (hash: string) => {
  const next = new Set(selected.value);
  if (next.has(hash)) {
    next.delete(hash);
  } else {
    next.add(hash);
  }
  selected.value = next;
};

const toggleAll = () => {
  selected.value = allSelected.value
    ? new Set()
    : new Set(links.value.map((l) => l.hash));
};

const applyOutcome = (
  outcome: Awaited<ReturnType<typeof runBulk<Share>>>,
  successMessage: string
) => {
  const doneHashes = new Set(outcome.succeeded.map((l) => l.hash));
  links.value = links.value.filter((l) => !doneHashes.has(l.hash));
  selected.value = new Set(
    [...selected.value].filter((h) => !doneHashes.has(h))
  );
  if (outcome.failed.length === 0) {
    $showSuccess(successMessage);
  } else {
    // Partial success is reported as partial, naming the shares that
    // could not be revoked.
    $showError(
      new Error(
        t("prompts.bulkPartial", {
          done: outcome.succeeded.length,
          total: outcome.total,
          names: outcome.failed.map((f) => f.item.path).join(", "),
        })
      )
    );
  }
};

const deleteLink = async (event: Event, link: Share) => {
  event.preventDefault();

  layoutStore.showHover({
    prompt: "share-delete",
    confirm: async () => {
      layoutStore.closeHovers();
      const outcome = await runBulk([link], (l) => api.remove(l.hash));
      applyOutcome(outcome, t("settings.shareDeleted"));
    },
  });
};

const revokeSelected = () => {
  const targets = links.value.filter((l) => selected.value.has(l.hash));
  if (targets.length === 0) return;

  layoutStore.showHover({
    prompt: "share-delete",
    confirm: async () => {
      layoutStore.closeHovers();
      const outcome = await runBulk(targets, (l) => api.remove(l.hash));
      applyOutcome(outcome, t("success.sharesRevoked"));
    },
  });
};

const humanTime = (time: number) => {
  return dayjs(time * 1000).fromNow();
};

const humanAbsolute = (time: number) => {
  return dayjs(time * 1000).format("YYYY-MM-DD HH:mm");
};

const buildLink = (share: Share) => {
  return api.getShareURL(share);
};
</script>

<style scoped>
.share-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 1em;
  margin-bottom: 1em;
}

.share-stat {
  display: flex;
  flex-direction: column;
  padding: 0.6em 1em;
  border: 1px solid var(--borderPrimary);
  border-radius: 0.4em;
  min-width: 8em;
}

.share-stat-value {
  font-size: var(--text-xl);
  font-weight: 500;
  color: var(--textSecondary);
}

.share-stat-label {
  font-size: var(--text-xs);
  color: var(--textPrimary);
}

.share-bulk {
  margin-bottom: 1em;
}

.share-chip {
  padding: 0.15em 0.6em;
  border-radius: 1em;
  border: 1px solid var(--borderSecondary);
  font-size: var(--text-xs);
  white-space: nowrap;
}

.share-chip--active {
  color: var(--color-success);
}

.share-chip--expiring {
  color: var(--color-warning);
}

.share-chip--exhausted,
.share-chip--expired {
  color: var(--color-error-text);
}
</style>
