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
        </div>
        <ul v-if="tree.length > 0" class="file-tree__children">
          <file-tree-node
            v-for="node in tree"
            :key="node.url"
            :node="node"
            :selected="selected"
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

import url from "@/utils/url";
import { files } from "@/api";
import FileTreeNode from "./FileTreeNode.vue";

/**
 * Folder picker for the Copy/Move dialogs (item 47). Previously a flat
 * list navigated folder by folder; now a full expandable tree built
 * once from the recursive listing endpoint, so any destination is at
 * most two clicks away.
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
    };
  },
  inject: ["$showError"],
  computed: {
    ...mapState(useFileStore, ["req"]),
    nav() {
      return decodeURIComponent(this.selected || this.rootUrl);
    },
  },
  mounted() {
    // Default destination: the folder the dialog was opened from
    this.selected = this.req?.url ?? this.rootUrl;
    this.$emit("update:selected", this.selected);
    this.loadTree();
  },
  methods: {
    ...mapActions(useLayoutStore, ["showHover"]),
    loadTree: async function () {
      try {
        const entries = await files.fetchAll(this.rootUrl);
        // Excluded folders (e.g. the folders being moved) disappear
        // together with everything inside them
        const excludedPaths = (this.exclude ?? []).map((u) =>
          decodeURIComponent(u.replace(/^\/files/, "").replace(/\/$/, ""))
        );
        const isExcluded = (path) =>
          excludedPaths.some((p) => path === p || path.startsWith(p + "/"));
        const nodes = new Map();
        const roots = [];

        const dirs = entries
          .filter((e) => e.isDir && !isExcluded(e.path))
          .sort((a, b) => a.path.localeCompare(b.path));

        for (const entry of dirs) {
          const nodeUrl = `/files${url.encodePath(entry.path)}/`;
          const node = { name: entry.name, url: nodeUrl, children: [] };
          nodes.set(entry.path, node);
          const parentPath =
            entry.path.substring(0, entry.path.lastIndexOf("/")) || "/";
          const parent = nodes.get(parentPath);
          if (parent) parent.children.push(node);
          else roots.push(node);
        }
        this.tree = roots;
      } catch (e) {
        this.$showError(e);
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
          this.loadTree();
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
</style>
