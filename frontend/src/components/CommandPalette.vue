<template>
  <base-modal @closed="close">
    <div class="card floating command-palette">
      <div class="command-palette__input-row">
        <i class="material-icons">search</i>
        <input
          id="focus-prompt"
          v-model="query"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          :aria-activedescendant="activeOptionId"
          :aria-label="t('palette.title')"
          :placeholder="t('palette.placeholder')"
          autocomplete="off"
          @keydown="inputKeydown"
        />
      </div>
      <ul
        id="palette-list"
        class="command-palette__list"
        role="listbox"
        :aria-label="t('palette.title')"
      >
        <li
          v-for="(command, index) in filtered"
          :id="`palette-option-${index}`"
          :key="command.id"
          role="option"
          :aria-selected="index === activeIndex"
          class="command-palette__item"
          :class="{ 'command-palette__item--active': index === activeIndex }"
          @click="runCommand(command)"
          @mousemove="activeIndex = index"
        >
          <i class="material-icons">{{ command.icon }}</i>
          <span class="command-palette__title">{{ command.title }}</span>
          <span class="command-palette__group">{{ t(command.group) }}</span>
        </li>
        <li v-if="filtered.length === 0" class="command-palette__empty">
          {{ t("palette.noResults") }}
        </li>
      </ul>
    </div>
  </base-modal>
</template>

<script setup lang="ts">
import { computed, inject, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { users } from "@/api";
import { useAuthStore } from "@/stores/auth";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";
import { usePreferencesStore } from "@/stores/preferences";
import {
  buildCommands,
  filterCommands,
  type PaletteCommand,
} from "@/utils/commands";
import BaseModal from "@/components/prompts/BaseModal.vue";

const { t } = useI18n();
const $showError = inject<IToastError>("$showError")!;
const route = useRoute();
const router = useRouter();

const authStore = useAuthStore();
const fileStore = useFileStore();
const layoutStore = useLayoutStore();
const prefs = usePreferencesStore();

const query = ref("");
const activeIndex = ref(0);

const commands = computed(() =>
  buildCommands(
    {
      route: route.path,
      isFilesView: route.path.startsWith("/files") && !!fileStore.req?.isDir,
      perm: authStore.user?.perm ?? {},
      folders: fileStore.req?.isDir
        ? fileStore.req.items
            .filter((item) => item.isDir)
            .map((item) => ({ name: item.name, url: item.url }))
        : [],
      favorites: prefs.favorites,
    },
    {
      push: (path) => router.push({ path }),
      showHover: (name) => layoutStore.showHover(name),
      refresh: () => {
        fileStore.reload = true;
      },
      toggleDetails: () => layoutStore.toggleDetails(),
      setViewMode: (mode) => {
        const data = { id: authStore.user?.id, viewMode: mode };
        users.update(data, ["viewMode"]).catch($showError);
        authStore.updateUser(data);
      },
      openFolder: (url) => router.push({ path: url }),
    },
    (key) => t(key)
  )
);

const filtered = computed(() => filterCommands(commands.value, query.value));

watch(filtered, () => {
  activeIndex.value = 0;
});

watch(activeIndex, (index) => {
  document
    .getElementById(`palette-option-${index}`)
    ?.scrollIntoView({ block: "nearest" });
});

const activeOptionId = computed(() =>
  filtered.value.length > 0 ? `palette-option-${activeIndex.value}` : undefined
);

const close = () => layoutStore.setPalette(false);

const runCommand = (command: PaletteCommand) => {
  close();
  command.run();
};

const inputKeydown = (event: KeyboardEvent) => {
  const count = filtered.value.length;
  switch (event.key) {
    case "ArrowDown":
      event.preventDefault();
      if (count > 0) activeIndex.value = (activeIndex.value + 1) % count;
      break;
    case "ArrowUp":
      event.preventDefault();
      if (count > 0)
        activeIndex.value = (activeIndex.value - 1 + count) % count;
      break;
    case "Enter": {
      event.preventDefault();
      const command = filtered.value[activeIndex.value];
      if (command) runCommand(command);
      break;
    }
  }
};
</script>

<style scoped>
.card.floating.command-palette {
  width: 34rem;
  max-width: 92vw;
  max-height: 80vh;
  padding: 0;
  overflow: hidden;
}

.command-palette__input-row {
  display: flex;
  align-items: center;
  gap: 0.5em;
  padding: 0.7em 1em;
  border-bottom: 1px solid var(--borderPrimary);
  color: var(--textPrimary);
}

.command-palette__input-row input {
  flex: 1;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--textSecondary);
  font-size: var(--text-base);
}

.command-palette__list {
  list-style: none;
  margin: 0;
  padding: 0.4em;
  max-height: 50vh;
  overflow-y: auto;
}

.command-palette__item {
  display: flex;
  align-items: center;
  gap: 0.6em;
  padding: 0.55em 0.6em;
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--textPrimary);
}

.command-palette__item--active {
  background: var(--hover);
  color: var(--textSecondary);
}

.command-palette__title {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.command-palette__group {
  font-size: var(--text-xs);
  color: var(--textPrimary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.command-palette__empty {
  padding: 1em;
  text-align: center;
  color: var(--textPrimary);
}
</style>
