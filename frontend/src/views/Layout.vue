<template>
  <div>
    <div v-if="uploadStore.totalBytes" class="progress">
      <div
        v-bind:style="{
          width: sentPercent + '%',
        }"
      ></div>
    </div>
    <sidebar></sidebar>
    <main>
      <router-view></router-view>
      <shell
        v-if="
          enableExec && authStore.isLoggedIn && authStore.user?.perm.execute
        "
      />
    </main>
    <prompts></prompts>
    <upload-files></upload-files>
    <command-palette v-if="layoutStore.paletteOpen"></command-palette>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "@/stores/auth";
import { useLayoutStore } from "@/stores/layout";
import { useFileStore } from "@/stores/file";
import { useUploadStore } from "@/stores/upload";
import Sidebar from "@/components/Sidebar.vue";
import Prompts from "@/components/prompts/Prompts.vue";
import Shell from "@/components/Shell.vue";
import UploadFiles from "@/components/prompts/UploadFiles.vue";
import CommandPalette from "@/components/CommandPalette.vue";
import { enableExec } from "@/utils/constants";
import { computed, onMounted, onUnmounted, watch } from "vue";
import { useRoute } from "vue-router";

const layoutStore = useLayoutStore();
const authStore = useAuthStore();
const fileStore = useFileStore();
const uploadStore = useUploadStore();
const route = useRoute();

const sentPercent = computed(() =>
  ((uploadStore.sentBytes / uploadStore.totalBytes) * 100).toFixed(2)
);

watch(route, () => {
  fileStore.selected = [];
  fileStore.multiple = false;
  if (layoutStore.currentPromptName !== "success") {
    layoutStore.closeHovers();
  }
});

/* Command palette (doc Phase 3): Ctrl/Cmd+K. Not opened while a
   dialog prompt is up (dialogs own the keyboard), and never inside
   the Ace editor, whose key handling must not be overridden. */
const paletteKeydown = (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() !== "k") return;
  const target = event.target as HTMLElement | null;
  if (target?.closest(".ace_editor")) return;
  if (!authStore.isLoggedIn) return;
  if (layoutStore.currentPrompt !== null || layoutStore.paletteOpen) return;
  event.preventDefault();
  layoutStore.setPalette(true);
};

onMounted(() => {
  window.addEventListener("keydown", paletteKeydown);
});

onUnmounted(() => {
  window.removeEventListener("keydown", paletteKeydown);
});
</script>
