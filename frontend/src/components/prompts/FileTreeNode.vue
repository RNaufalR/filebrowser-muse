<template>
  <li>
    <div
      class="file-tree__node"
      :class="{ 'file-tree__node--selected': selected === node.url }"
      role="button"
      tabindex="0"
      :aria-label="node.name"
      :aria-selected="selected === node.url"
      @click="$emit('select', node.url)"
    >
      <button
        v-if="node.children.length > 0"
        class="file-tree__toggle"
        :aria-label="expanded ? 'collapse' : 'expand'"
        @click.stop="expanded = !expanded"
      >
        <i class="material-icons">{{
          expanded ? "expand_more" : "chevron_right"
        }}</i>
      </button>
      <span v-else class="file-tree__toggle-spacer"></span>
      <i class="material-icons">folder</i>
      <span>{{ node.name }}</span>
    </div>
    <ul v-if="expanded && node.children.length > 0" class="file-tree__children">
      <file-tree-node
        v-for="child in node.children"
        :key="child.url"
        :node="child"
        :selected="selected"
        @select="$emit('select', $event)"
      />
    </ul>
  </li>
</template>

<script>
export default {
  name: "file-tree-node",
  props: {
    node: { type: Object, required: true },
    selected: { type: String, default: null },
  },
  emits: ["select"],
  data() {
    return { expanded: false };
  },
};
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
</style>
