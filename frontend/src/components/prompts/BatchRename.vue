<template>
  <div class="card floating">
    <div class="card-title">
      <h2>{{ $t("prompts.batchRename") }}</h2>
    </div>

    <div class="card-content">
      <p>
        {{ $t("prompts.batchRenameMessage", { count: selectedCount }) }}
      </p>

      <div class="batch-rename__row">
        <label>{{ $t("prompts.find") }}</label>
        <input class="input input--block" type="text" v-model="find" />
      </div>
      <div class="batch-rename__row">
        <label>{{ $t("prompts.replaceWith") }}</label>
        <input class="input input--block" type="text" v-model="replace" />
      </div>
      <div class="batch-rename__row">
        <label>{{ $t("prompts.prefix") }}</label>
        <input class="input input--block" type="text" v-model="prefix" />
      </div>
      <div class="batch-rename__row">
        <label>{{ $t("prompts.suffix") }}</label>
        <input class="input input--block" type="text" v-model="suffix" />
      </div>

      <p>
        <strong>{{ $t("prompts.preview") }}</strong>
      </p>
      <ul class="batch-rename__preview">
        <li v-for="row in previewRows" :key="row.from">
          <code>{{ row.oldName }}</code>
          <i class="material-icons">arrow_forward</i>
          <code v-if="row.changed">{{ row.newName }}</code>
          <em v-else>{{ $t("prompts.noChange") }}</em>
        </li>
      </ul>

      <p v-if="error" class="batch-rename__error">{{ error }}</p>
    </div>

    <div class="card-action">
      <button
        class="button button--flat button--grey"
        @click="closeHovers"
        :aria-label="$t('buttons.cancel')"
        :title="$t('buttons.cancel')"
      >
        {{ $t("buttons.cancel") }}
      </button>
      <button
        id="focus-prompt"
        @click="applyRename"
        class="button button--flat"
        type="submit"
        :aria-label="$t('buttons.batchRename')"
        :title="$t('buttons.batchRename')"
        :disabled="!hasChanges || submitting"
      >
        {{ $t("buttons.batchRename") }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from "vue";
import { storeToRefs } from "pinia";
import { useI18n } from "vue-i18n";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";
import { files as api } from "@/api";
import { runBulk } from "@/utils/bulk";

const $showError = inject<IToastError>("$showError")!;
const { t } = useI18n();

const fileStore = useFileStore();
const layoutStore = useLayoutStore();
const { req, selected, selectedCount } = storeToRefs(fileStore);

const find = ref("");
const replace = ref("");
const prefix = ref("");
const suffix = ref("");
const error = ref("");
const submitting = ref(false);

const selectedItems = computed(() =>
  req.value ? selected.value.map((i) => req.value!.items[i]) : []
);

const transform = (name: string, isDir: boolean): string => {
  let stem = name;
  let ext = "";
  if (!isDir) {
    const dot = name.lastIndexOf(".");
    if (dot > 0) {
      stem = name.slice(0, dot);
      ext = name.slice(dot);
    }
  }
  if (find.value) {
    stem = stem.split(find.value).join(replace.value);
  }
  return prefix.value + stem + suffix.value + ext;
};

interface PreviewRow {
  from: string;
  oldName: string;
  newName: string;
  changed: boolean;
}

const previewRows = computed<PreviewRow[]>(() =>
  selectedItems.value.map((item) => {
    const newName = transform(item.name, item.isDir);
    return {
      from: item.url,
      oldName: item.name,
      newName,
      changed: newName !== item.name && newName !== "",
    };
  })
);

const hasChanges = computed(() => previewRows.value.some((r) => r.changed));

const applyRename = async () => {
  submitting.value = true;
  error.value = "";
  try {
    const changed = previewRows.value.filter((row) => row.changed);
    const outcome = await runBulk(changed, async (row) => {
      const from = row.from.endsWith("/") ? row.from.slice(0, -1) : row.from;
      const base = from.substring(0, from.lastIndexOf("/") + 1);
      await api.move([
        { from: row.from, to: base + encodeURIComponent(row.newName) },
      ]);
    });
    fileStore.reload = true;
    if (outcome.failed.length === 0) {
      layoutStore.closeHovers();
    } else {
      // Partial success is reported as partial, with the failed names
      error.value = t("prompts.bulkPartial", {
        done: outcome.succeeded.length,
        total: outcome.total,
        names: outcome.failed.map((f) => f.item.oldName).join(", "),
      });
      $showError(new Error(error.value));
    }
  } finally {
    submitting.value = false;
  }
};

const closeHovers = () => layoutStore.closeHovers();
</script>

<style scoped>
.batch-rename__row {
  display: flex;
  align-items: center;
  gap: 0.8em;
  margin-bottom: 0.5em;
}

.batch-rename__row label {
  min-width: 7em;
}

.batch-rename__preview {
  list-style: none;
  padding: 0;
  max-height: 12em;
  overflow-y: auto;
}

.batch-rename__preview li {
  display: flex;
  align-items: center;
  gap: 0.5em;
  padding: 0.2em 0;
}

.batch-rename__preview .material-icons {
  font-size: 1.1em;
}

.batch-rename__error {
  color: var(--red);
}
</style>
