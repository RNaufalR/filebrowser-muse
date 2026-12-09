<template>
  <div
    v-if="uploadStore.items.length > 0"
    class="upload-files"
    v-bind:class="{ closed: !open }"
  >
    <div class="card floating">
      <div class="card-title">
        <h2>{{ $t("transfers.title") }}</h2>
        <div v-if="uploadStore.totalBytes > 0" class="upload-info">
          <div class="upload-speed">{{ speedText }}/s</div>
          <div class="upload-eta">
            {{ formattedETA }} {{ $t("transfers.remaining") }}
          </div>
          <div class="upload-percentage">{{ sentPercent }}%</div>
          <div class="upload-fraction">
            {{ sentMbytes }} /
            {{ totalMbytes }}
          </div>
        </div>
        <button
          v-if="notificationsSupported && notificationPermission === 'default'"
          class="action"
          @click="enableNotifications"
          :aria-label="$t('buttons.enableNotifications')"
          :title="$t('buttons.enableNotifications')"
        >
          <i class="material-icons">notifications</i>
        </button>
        <button
          v-if="hasTerminal"
          class="action"
          @click="uploadStore.clearHistory()"
          :aria-label="$t('transfers.clearHistory')"
          :title="$t('transfers.clearHistory')"
        >
          <i class="material-icons">delete_sweep</i>
        </button>
        <button
          v-if="uploadStore.hasActiveTransfers"
          class="action"
          @click="abortAll"
          :aria-label="$t('transfers.cancel')"
          :title="$t('transfers.cancel')"
        >
          <i class="material-icons">cancel</i>
        </button>
        <button
          class="action"
          @click="toggle"
          aria-label="Toggle file upload list"
          title="Toggle file upload list"
        >
          <i class="material-icons">{{
            open ? "keyboard_arrow_down" : "keyboard_arrow_up"
          }}</i>
        </button>
      </div>

      <div class="card-content file-icons">
        <div
          class="file"
          v-for="item in uploadStore.items"
          :key="item.id"
          :data-dir="item.type === 'dir'"
          :data-type="item.type"
        >
          <div class="file-name">
            <i class="material-icons"></i>
            <span class="file-name-text">{{ item.name }}</span>
            <span class="file-status">
              {{ $t(`transfers.status.${item.status}`) }}
            </span>
          </div>

          <div
            class="file-progress"
            role="progressbar"
            :aria-label="item.name"
            :aria-valuemin="0"
            :aria-valuemax="100"
            :aria-valuenow="percent(item) ?? undefined"
            :aria-valuetext="$t(`transfers.status.${item.status}`)"
          >
            <div
              v-bind:style="{
                width: (percent(item) ?? 0) + '%',
              }"
            ></div>
          </div>

          <div class="file-meta">
            <span v-if="percent(item) !== null" class="file-percent">
              {{ percent(item)!.toFixed(0) }}%
            </span>
            <span v-if="item.status === 'uploading' && item.speed > 0">
              {{ speedOf(item) }}/s
              <template v-if="item.eta !== null">
                · {{ formatDuration(item.eta) }}
                {{ $t("transfers.remaining") }}
              </template>
            </span>
          </div>

          <p v-if="item.error" class="file-error">{{ item.error }}</p>
          <p v-if="mismatch[item.id]" class="file-error">
            {{ $t("transfers.reselectMismatch") }}
          </p>
          <p
            v-if="
              item.transport === 'resources' &&
              (item.status === 'uploading' || item.status === 'queued')
            "
            class="file-note"
          >
            {{ $t("transfers.fallbackNoPause") }}
          </p>

          <div class="file-actions">
            <button
              v-if="item.status === 'uploading' && item.transport === 'tus'"
              class="action"
              @click="uploadStore.pauseItem(item.id)"
              :aria-label="$t('transfers.pause')"
              :title="$t('transfers.pause')"
            >
              <i class="material-icons">pause</i>
            </button>
            <button
              v-if="item.status === 'paused'"
              class="action"
              @click="uploadStore.resumeItem(item.id)"
              :aria-label="$t('transfers.resume')"
              :title="$t('transfers.resume')"
            >
              <i class="material-icons">play_arrow</i>
            </button>
            <button
              v-if="item.status === 'failed' && item.hasFile"
              class="action"
              @click="uploadStore.retryItem(item.id)"
              :aria-label="$t('transfers.retry')"
              :title="$t('transfers.retry')"
            >
              <i class="material-icons">replay</i>
            </button>
            <button
              v-if="item.status === 'needs-attention' && item.hasFile"
              class="action"
              @click="uploadStore.resumeItem(item.id)"
              :aria-label="$t('transfers.resume')"
              :title="$t('transfers.resume')"
            >
              <i class="material-icons">play_arrow</i>
            </button>
            <label
              v-if="item.status === 'needs-attention' && !item.hasFile"
              class="action reselect"
              :aria-label="$t('transfers.reselect')"
              :title="$t('transfers.reselect')"
              tabindex="0"
            >
              <i class="material-icons">attach_file</i>
              <input
                type="file"
                hidden
                @change="(e) => onReselect(item.id, e)"
              />
            </label>
            <button
              v-if="isCancellable(item.status)"
              class="action"
              @click="uploadStore.cancelItem(item.id)"
              :aria-label="$t('transfers.cancel')"
              :title="$t('transfers.cancel')"
            >
              <i class="material-icons">cancel</i>
            </button>
            <button
              v-if="isDismissible(item.status)"
              class="action"
              @click="uploadStore.dismissItem(item.id)"
              :aria-label="$t('transfers.dismiss')"
              :title="$t('transfers.dismiss')"
            >
              <i class="material-icons">close</i>
            </button>
          </div>
        </div>
      </div>
    </div>

    <div class="sr-only" aria-live="polite">{{ announcement }}</div>
  </div>
</template>

<script setup lang="ts">
import { useFileStore } from "@/stores/file";
import { useUploadStore } from "@/stores/upload";
import { storeToRefs } from "pinia";
import { computed, ref, watch } from "vue";
import buttons from "@/utils/buttons";
import { useI18n } from "vue-i18n";
import { partial } from "filesize";
import { computePercent } from "@/utils/transferProgress";

const { t } = useI18n({});

const open = ref<boolean>(true);
const speed = ref<number>(0);
const eta = ref<number>(Infinity);
const mismatch = ref<Record<string, boolean>>({});
const announcement = ref("");

const fileStore = useFileStore();
const uploadStore = useUploadStore();

const { sentBytes, totalBytes } = storeToRefs(uploadStore);

const byteToMbyte = partial({ exponent: 2 });
const byteToKbyte = partial({ exponent: 1 });

const sentPercent = computed(() =>
  uploadStore.totalBytes > 0
    ? ((uploadStore.sentBytes / uploadStore.totalBytes) * 100).toFixed(2)
    : "0.00"
);

const sentMbytes = computed(() => byteToMbyte(uploadStore.sentBytes));
const totalMbytes = computed(() => byteToMbyte(uploadStore.totalBytes));

const hasTerminal = computed(() =>
  uploadStore.items.some((i) =>
    ["completed", "failed", "cancelled"].includes(i.status)
  )
);

const percent = (item: TransferItemState) =>
  computePercent(item.totalBytes, item.sentBytes);

const formatBytes = (bytes: number) => {
  if (bytes < 1024 * 1024) {
    return `${parseFloat(byteToKbyte(bytes)).toFixed(2)} KB`;
  }
  return `${parseFloat(byteToMbyte(bytes)).toFixed(2)} MB`;
};

const speedText = computed(() => formatBytes(speed.value));
const speedOf = (item: TransferItemState) => formatBytes(item.speed);

const formatDuration = (totalSeconds: number) => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.round(totalSeconds % 60);
  return `${hours.toString().padStart(2, "0")}:${minutes
    .toString()
    .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
};

const formattedETA = computed(() => {
  if (!eta.value || eta.value === Infinity) {
    return "--:--:--";
  }
  return formatDuration(eta.value);
});

const isCancellable = (status: TransferStatus) =>
  ["queued", "preparing", "uploading", "paused", "retrying"].includes(status);

const isDismissible = (status: TransferStatus) =>
  ["completed", "failed", "cancelled", "needs-attention"].includes(status);

const onReselect = (id: string, event: Event) => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  mismatch.value[id] = !uploadStore.reselectFile(id, file);
  input.value = "";
};

// Aggregate speed/ETA for the panel header, from real byte deltas only.
let lastSpeedUpdate = 0;
let lastSpeedBytes = 0;

watch(sentBytes, (now) => {
  const tNow = Date.now();
  if (lastSpeedUpdate === 0) {
    lastSpeedUpdate = tNow;
    lastSpeedBytes = now;
    return;
  }

  const elapsed = (tNow - lastSpeedUpdate) / 1000;
  if (elapsed < 0.5) return;

  const current = (now - lastSpeedBytes) / elapsed;
  speed.value = speed.value === 0 ? current : current * 0.3 + speed.value * 0.7;
  lastSpeedUpdate = tNow;
  lastSpeedBytes = now;

  const remaining = uploadStore.totalBytes - uploadStore.sentBytes;
  eta.value =
    speed.value > 0 && remaining > 0 ? remaining / speed.value : Infinity;
});

watch(totalBytes, (now, old) => {
  if (old === 0 && now > 0) {
    lastSpeedUpdate = Date.now();
    lastSpeedBytes = uploadStore.sentBytes;
    speed.value = 0;
    eta.value = Infinity;
  }
});

// Screen-reader announcements: terminal transitions only, one at a time,
// so progress ticks never flood assistive technology.
const knownStatuses = new Map<string, TransferStatus>();
watch(
  () => uploadStore.items.map((i) => `${i.id}:${i.status}`),
  (keys) => {
    for (const key of keys) {
      const [id, status] = key.split(":") as [string, TransferStatus];
      const previous = knownStatuses.get(id);
      knownStatuses.set(id, status);
      if (previous === status) continue;

      const item = uploadStore.items.find((i) => i.id === id);
      if (!item) continue;
      if (status === "completed") {
        announcement.value = t("transfers.announceCompleted", {
          name: item.name,
        });
      } else if (status === "failed") {
        announcement.value = t("transfers.announceFailed", {
          name: item.name,
        });
      } else if (status === "needs-attention") {
        announcement.value = t("transfers.announceNeedsAttention", {
          name: item.name,
        });
      }
    }
  }
);

const notificationsSupported = "Notification" in window;
const notificationPermission = ref(
  notificationsSupported ? Notification.permission : "denied"
);

const enableNotifications = async () => {
  if (!notificationsSupported) return;
  notificationPermission.value = await Notification.requestPermission();
};

const toggle = () => {
  open.value = !open.value;
};

const abortAll = () => {
  if (confirm(t("upload.abortUpload"))) {
    buttons.done("upload");
    uploadStore.abort();
    fileStore.reload = true;
  }
};
</script>

<style scoped>
.upload-info {
  min-width: 19ch;
  width: auto;
  text-align: left;
}

.file {
  position: relative;
}

.file-name {
  display: flex;
  align-items: baseline;
  gap: 0.5em;
}

.file-name-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-status {
  font-size: 0.85em;
  color: var(--textSecondary);
  white-space: nowrap;
}

.file-meta {
  display: flex;
  gap: 0.75em;
  font-size: 0.9em;
  color: var(--textSecondary);
  min-height: 1.2em;
}

.file-percent {
  min-width: 3.2em;
  text-align: right;
}

.file-error {
  color: var(--color-error-text);
  font-size: 0.9em;
  margin: 0.25em 0;
}

.file-note {
  color: var(--textSecondary);
  font-size: 0.85em;
  margin: 0.25em 0;
}

.file-actions {
  display: flex;
  gap: 0.25em;
  margin-top: 0.25em;
}

.file-actions .reselect {
  cursor: pointer;
  display: inline-flex;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
