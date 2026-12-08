<template>
  <li>
    <div
      class="file-tree__node"
      :class="{ 'file-tree__node--selected': selected === node.url }"
      role="button"
      tabindex="0"
      :aria-label="node.name"
      :aria-selected="selected === node.url"
      @click="emit('select', node.url)"
    >
      <button
        v-if="!loaded || children.length > 0"
        class="file-tree__toggle"
        :aria-label="expanded ? 'collapse' : 'expand'"
        @click.stop="toggleExpand"
      >
        <i class="material-icons">{{
          expanded ? "expand_more" : "chevron_right"
        }}</i>
      </button>
      <span v-else class="file-tree__toggle-spacer"></span>
      <i class="material-icons">folder</i>
      <span>{{ node.name }}</span>
      <i v-if="loading" class="material-icons file-tree__loading"
        >hourglass_empty</i
      >
    </div>
    <ul v-if="expanded && children.length > 0" class="file-tree__children">
      <file-tree-node
        v-for="child in children"
        :key="child.url"
        :node="child"
        :selected="selected"
        :exclude-paths="excludePaths"
        @select="emit('select', $event)"
      />
    </ul>
  </li>
</template>

<script setup lang="ts">
import { inject, ref } from "vue";
import { files } from "@/api";

interface TreeNode {
  name: string;
  url: string;
}

const props = withDefaults(
  defineProps<{
    node: TreeNode;
    selected?: string | null;
    excludePaths?: string[];
  }>(),
  { selected: null, excludePaths: () => [] }
);

const emit = defineEmits<{ (e: "select", url: string): void }>();

const $showError = inject<IToastError>("$showError")!;

/**
 * One folder in the Copy/Move destination tree. Children are loaded
 * lazily the first time the folder is expanded (one ordinary folder
 * listing per folder) and cached for the rest of the dialog session,
 * so opening the picker never walks the whole file system.
 */
const expanded = ref(false);
const children = ref<TreeNode[]>([]);
const loaded = ref(false);
const loading = ref(false);

function pathOf(nodeUrl: string): string {
  return (
    decodeURIComponent(nodeUrl.replace(/^\/files/, "").replace(/\/$/, "")) ||
    "/"
  );
}

function isExcluded(path: string): boolean {
  return props.excludePaths.some((p) => path === p || path.startsWith(p + "/"));
}

async function toggleExpand() {
  expanded.value = !expanded.value;
  if (!expanded.value || loaded.value || loading.value) return;
  loading.value = true;
  try {
    const data = await files.fetch(props.node.url);
    children.value = (data.items ?? [])
      .filter((item) => item.isDir && !isExcluded(pathOf(item.url)))
      .map((item) => ({ name: item.name, url: item.url }));
    loaded.value = true;
  } catch (e) {
    $showError(e as Error);
    expanded.value = false;
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.file-tree__children {
  list-style: none;
  padding-left: 1.1em;
  margin: 0.2em 0;
}

.file-tree__node {
  display: flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.3em 0.4em;
  border-radius: 0.3em;
  cursor: pointer;
  color: var(--textPrimary);
}

.file-tree__node:hover {
  background: var(--hover);
}

.file-tree__node--selected {
  background: var(--blue);
  color: white;
}

.file-tree__node .material-icons {
  font-size: 1.3em;
}

.file-tree__toggle {
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  color: inherit;
  display: flex;
}

.file-tree__toggle .material-icons {
  font-size: 1.2em;
}

.file-tree__toggle-spacer {
  width: 1.2em;
}

.file-tree__loading {
  font-size: 1em !important;
  opacity: 0.7;
}
</style>
