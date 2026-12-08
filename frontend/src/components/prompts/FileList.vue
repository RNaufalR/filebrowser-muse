<template>
  <div>
    <ul class="file-tree">
      <li>
        <div
          class="file-tree__node"
          :class="{ 'file-tree__node--selected': selected === rootUrl }"
          role="button"
          tabindex="0"
          :aria-label="'/'"
          :aria-selected="selected === rootUrl"
          @click="select(rootUrl)"
        >
          <i class="material-icons">folder</i>
          <span>/</span>
          <i v-if="rootLoading" class="material-icons file-tree__loading"
            >hourglass_empty</i
          >
        </div>
        <ul v-if="tree.length > 0" class="file-tree__children">
          <file-tree-node
            v-for="node in tree"
            :key="node.url"
            :node="node"
            :selected="selected"
            :exclude-paths="excludedPaths"
            @select="select"
          />
        </ul>
      </li>
    </ul>

    <p>
      {{ $t("prompts.currentlyNavigating") }} <code>{{ nav }}</code
      >.
    </p>
  </div>
</template>

<script>
import { mapState, mapActions } from "pinia";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";

import { files } from "@/api";
import { TRASH_DIR_NAME } from "@/utils/trash";
import FileTreeNode from "./FileTreeNode.vue";

/**
 * Folder picker for the Copy/Move dialogs (item 47). Expandable tree,
 * but folders are loaded lazily: only the top level is fetched when
 * the dialog opens and each folder's children are fetched on demand
 * when the folder is expanded. The previous implementation built the
 * whole tree from the recursive listing endpoint, which collapsed on
 * large roots (hundreds of thousands of entries).
 */
export default {
  name: "file-list",
  props: {
    exclude: {
      type: Array,
      default: () => [],
    },
  },
  components: { FileTreeNode },
  data: function () {
    return {
      tree: [],
      selected: null,
      rootUrl: "/files/",
      rootLoading: false,
    };
  },
  inject: ["$showError"],
  computed: {
    ...mapState(useFileStore, ["req"]),
    nav() {
      return decodeURIComponent(this.selected || this.rootUrl);
    },
    // Decoded server paths of the folders that must not be offered as
    // destinations (the folders being moved, and everything in them)
    excludedPaths() {
      return (this.exclude ?? []).map((u) =>
        decodeURIComponent(u.replace(/^\/files/, "").replace(/\/$/, ""))
      );
    },
  },
  mounted() {
    // Default destination: the folder the dialog was opened from
    this.selected = this.req?.url ?? this.rootUrl;
    this.$emit("update:selected", this.selected);
    this.loadRoot();
  },
  methods: {
    ...mapActions(useLayoutStore, ["showHover"]),
    pathOf(nodeUrl) {
      return (
        decodeURIComponent(
          nodeUrl.replace(/^\/files/, "").replace(/\/$/, "")
        ) || "/"
      );
    },
    isExcluded(path) {
      return this.excludedPaths.some(
        (p) => path === p || path.startsWith(p + "/")
      );
    },
    toNodes(data) {
      return (data.items ?? [])
        .filter(
          (item) =>
            item.isDir &&
            item.name !== TRASH_DIR_NAME &&
            !this.isExcluded(this.pathOf(item.url))
        )
        .map((item) => ({ name: item.name, url: item.url }));
    },
    loadRoot: async function () {
      this.rootLoading = true;
      try {
        const data = await files.fetch(this.rootUrl);
        this.tree = this.toNodes(data);
      } catch (e) {
        this.$showError(e);
      } finally {
        this.rootLoading = false;
      }
    },
    select: function (nodeUrl) {
      this.selected = nodeUrl;
      this.$emit("update:selected", nodeUrl);
    },
    createDir: function () {
      this.showHover({
        prompt: "newDir",
        action: null,
        confirm: () => {
          this.loadRoot();
        },
        props: {
          redirect: false,
          base: this.selected === this.$route.path ? null : this.selected,
        },
      });
    },
  },
};
</script>

<style scoped>
.file-tree,
.file-tree__children {
  list-style: none;
  padding-left: 1.1em;
  margin: 0.2em 0;
}

.file-tree {
  padding-left: 0;
  max-height: 16em;
  overflow-y: auto;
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

.file-tree__loading {
  font-size: 1em !important;
  opacity: 0.7;
}
</style>
