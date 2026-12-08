<template>
  <div class="card floating">
    <div class="card-title">
      <h2>{{ $t("prompts.importUrl") }}</h2>
    </div>

    <div class="card-content">
      <p>{{ $t("prompts.importUrlMessage") }}</p>
      <input
        class="input input--block"
        type="url"
        v-model="remoteUrl"
        :placeholder="$t('prompts.importUrlPlaceholder')"
        :aria-label="$t('prompts.importUrl')"
      />
      <file-list
        @update:selected="(val: string) => (dest = val)"
        tabindex="1"
      />
    </div>

    <div class="card-action">
      <button
        class="button button--flat button--grey"
        @click="closeHovers"
        :aria-label="$t('buttons.cancel')"
        :title="$t('buttons.cancel')"
        tabindex="3"
      >
        {{ $t("buttons.cancel") }}
      </button>
      <button
        id="focus-prompt"
        class="button button--flat"
        @click="submit"
        :disabled="!valid || busy"
        :aria-label="$t('buttons.import')"
        :title="$t('buttons.import')"
        tabindex="2"
      >
        {{ $t("buttons.import") }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from "vue";
import { storeToRefs } from "pinia";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";
import FileList from "./FileList.vue";
import { files as api } from "@/api";
import { removePrefix } from "@/api/utils";
import buttons from "@/utils/buttons";

const $showError = inject<IToastError>("$showError")!;

const fileStore = useFileStore();
const layoutStore = useLayoutStore();
const { reload } = storeToRefs(fileStore);
const closeHovers = () => layoutStore.closeHovers();

const remoteUrl = ref("");
const dest = ref<string | null>(null);
const busy = ref(false);

const valid = computed(
  () => /^https?:\/\/.+/i.test(remoteUrl.value.trim()) && !!dest.value
);

async function submit(event: Event) {
  event.preventDefault();
  if (!valid.value || !dest.value) return;
  busy.value = true;
  buttons.loading("import");
  try {
    const destPath = decodeURIComponent(removePrefix(dest.value));
    await api.importFromUrl(remoteUrl.value.trim(), destPath);
    buttons.success("import");
    closeHovers();
    reload.value = true;
  } catch (e) {
    buttons.done("import");
    $showError(e as Error);
  } finally {
    busy.value = false;
  }
}
</script>
