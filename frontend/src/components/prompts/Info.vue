<template>
  <div class="card floating">
    <div class="card-title">
      <h2>{{ $t("prompts.fileInfo") }}</h2>
    </div>

    <div class="card-content">
      <p v-if="selected.length > 1">
        {{ $t("prompts.filesSelected", { count: selected.length }) }}
      </p>

      <p class="break-word" v-if="selected.length < 2">
        <strong>{{ $t("prompts.displayName") }}</strong> {{ name }}
      </p>

      <p class="break-word" v-if="selected.length < 2">
        <strong>{{ $t("prompts.fullPath") }}:</strong>
        <code>{{ fullPath }}</code>
        <button
          class="action"
          @click="copyPath"
          :aria-label="$t('prompts.copyPath')"
          :title="$t('prompts.copyPath')"
        >
          <i class="material-icons">content_paste</i>
        </button>
      </p>

      <p v-if="selected.length < 2">
        <strong>{{ $t("files.type") }}:</strong> {{ itemType }}
      </p>

      <div v-if="selected.length < 2" class="info-tags">
        <p>
          <strong>{{ $t("prompts.tags") }}:</strong>
        </p>
        <input
          class="input input--block"
          v-model="tagsInput"
          :placeholder="$t('prompts.tagsPlaceholder')"
          @change="saveTags"
        />
        <div class="info-tags__colors">
          <button
            v-for="(hex, key) in TAG_COLORS"
            :key="key"
            class="tag-swatch"
            :class="{ 'tag-swatch--active': tagColor === key }"
            :style="{ background: hex }"
            :aria-label="key"
            :title="key"
            @click="setColor(key)"
          ></button>
          <button
            class="tag-swatch tag-swatch--none"
            :aria-label="$t('prompts.noColor')"
            :title="$t('prompts.noColor')"
            @click="setColor('')"
          >
            ×
          </button>
        </div>
      </div>

      <p v-if="!dir || selected.length > 1">
        <strong>{{ $t("prompts.size") }}:</strong>
        <span id="content_length"></span> {{ humanSize }}
      </p>

      <div v-if="resolution">
        <strong>{{ $t("prompts.resolution") }}:</strong>
        {{ resolution.width }} x {{ resolution.height }}
      </div>

      <p v-if="selected.length < 2" :title="modTime">
        <strong>{{ $t("prompts.lastModified") }}:</strong> {{ humanTime }}
      </p>

      <template v-if="dir && selected.length === 0">
        <p>
          <strong>{{ $t("prompts.numberFiles") }}:</strong> {{ req?.numFiles }}
        </p>
        <p>
          <strong>{{ $t("prompts.numberDirs") }}:</strong> {{ req?.numDirs }}
        </p>
      </template>

      <template v-if="!dir">
        <p>
          <strong>MD5: </strong
          ><code
            ><a
              @click="checksum($event, 'md5')"
              @keypress.enter="checksum($event, 'md5')"
              tabindex="2"
              >{{ $t("prompts.show") }}</a
            ></code
          >
        </p>
        <p>
          <strong>SHA1: </strong
          ><code
            ><a
              @click="checksum($event, 'sha1')"
              @keypress.enter="checksum($event, 'sha1')"
              tabindex="3"
              >{{ $t("prompts.show") }}</a
            ></code
          >
        </p>
        <p>
          <strong>SHA256: </strong
          ><code
            ><a
              @click="checksum($event, 'sha256')"
              @keypress.enter="checksum($event, 'sha256')"
              tabindex="4"
              >{{ $t("prompts.show") }}</a
            ></code
          >
        </p>
      </template>
    </div>

    <div class="card-action">
      <button
        id="focus-prompt"
        type="submit"
        @click="closeHovers"
        class="button button--flat"
        :aria-label="$t('buttons.ok')"
        :title="$t('buttons.ok')"
      >
        {{ $t("buttons.ok") }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from "vue";
import { storeToRefs } from "pinia";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";
import { TAG_COLORS, usePreferencesStore } from "@/stores/preferences";
import { filesize } from "@/utils";
import dayjs from "dayjs";
import { files as api } from "@/api";
import { copy } from "@/utils/clipboard";
import { removePrefix } from "@/api/utils";

const $showError = inject<IToastError>("$showError")!;
const $showSuccess = inject<IToastSuccess>("$showSuccess")!;

const route = useRoute();
const { t } = useI18n();
const fileStore = useFileStore();
const layoutStore = useLayoutStore();
const prefs = usePreferencesStore();
const { req, selected, selectedCount, isListing } = storeToRefs(fileStore);

const closeHovers = () => layoutStore.closeHovers();

const humanSize = computed(() => {
  if (selectedCount.value === 0 || !isListing.value) {
    return filesize(req.value!.size);
  }
  let sum = 0;
  for (const index of selected.value) {
    sum += req.value!.items[index].size;
  }
  return filesize(sum);
});

const humanTime = computed(() => {
  if (selectedCount.value === 0) {
    return dayjs(req.value!.modified).fromNow();
  }
  return dayjs(req.value!.items[selected.value[0]].modified).fromNow();
});

const modTime = computed(() => {
  if (selectedCount.value === 0) {
    return new Date(Date.parse(req.value!.modified)).toLocaleString();
  }
  return new Date(
    Date.parse(req.value!.items[selected.value[0]].modified)
  ).toLocaleString();
});

const name = computed(() =>
  selectedCount.value === 0
    ? req.value!.name
    : req.value!.items[selected.value[0]].name
);

const fullPath = computed(() => {
  const url =
    selectedCount.value === 0
      ? req.value!.url
      : req.value!.items[selected.value[0]].url;
  return decodeURIComponent(removePrefix(url || route.path));
});

const itemType = computed(() => {
  const item = (
    selectedCount.value === 0
      ? req.value
      : req.value!.items[selected.value[0]]
  )!;
  if (item.isDir) return "Folder";
  const ext = item.extension || "";
  return ext ? ext.replace(".", "").toUpperCase() : item.type;
});

const dir = computed(
  () =>
    selectedCount.value > 1 ||
    (selectedCount.value === 0
      ? req.value!.isDir
      : req.value!.items[selected.value[0]].isDir)
);

const resolution = computed(() => {
  if (!req.value) return null;
  if (selectedCount.value === 1) {
    const selectedItem = req.value.items[selected.value[0]];
    if (selectedItem && selectedItem.type === "image") {
      return (
        selectedItem as unknown as {
          resolution?: { width: number; height: number };
        }
      ).resolution;
    }
  } else if (req.value && req.value.type === "image") {
    return (
      req.value as unknown as {
        resolution?: { width: number; height: number };
      }
    ).resolution;
  }
  return null;
});

// Tags & colour label for this item (item 50), stored client-side
const existing = prefs.tagFor(fullPath.value);
const tagsInput = ref(existing ? existing.tags.join(", ") : "");
const tagColor = ref(existing ? existing.color : "");

function saveTags() {
  const tags = tagsInput.value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  prefs.setItemTag(fullPath.value, { tags, color: tagColor.value });
}

function setColor(key: string) {
  tagColor.value = key;
  saveTags();
}

function copyPath() {
  copy({ text: fullPath.value }).then(
    () => $showSuccess(t("success.linkCopied")),
    (e) => $showError(e)
  );
}

async function checksum(event: Event, algo: ChecksumAlg) {
  event.preventDefault();
  const link = selectedCount.value
    ? req.value!.items[selected.value[0]].url
    : route.path;
  try {
    const hash = await api.checksum(link, algo);
    (event.target as HTMLElement).textContent = hash;
  } catch (e) {
    $showError(e as Error);
  }
}
</script>

<style scoped>
.info-tags {
  margin: 0.5em 0;
}

.info-tags__colors {
  display: flex;
  gap: 0.4em;
  margin-top: 0.5em;
}

.tag-swatch {
  width: 1.6em;
  height: 1.6em;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}

.tag-swatch--active {
  border-color: var(--textPrimary);
}

.tag-swatch--none {
  background: transparent;
  color: var(--textSecondary);
  border-color: var(--borderPrimary, #ccc);
}
</style>
