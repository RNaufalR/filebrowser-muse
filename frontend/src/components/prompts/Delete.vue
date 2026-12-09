<template>
  <div class="card floating">
    <div class="card-content">
      <p v-if="!this.isListing">
        {{ $t("prompts.deleteMessageSingle") }}
      </p>
      <p v-else-if="selectedCount === 1 && selectedItems.length === 1">
        {{ $t("prompts.deleteMessageNamed", { name: selectedItems[0].name }) }}
      </p>
      <p v-else>
        {{ $t("prompts.deleteMessageMultiple", { count: selectedCount }) }}
      </p>
      <ul v-if="isListing && selectedItems.length > 1" class="delete-list">
        <li v-for="item in selectedItems.slice(0, 5)" :key="item.name">
          {{ item.name }}
        </li>
        <li v-if="selectedItems.length > 5">
          &hellip; (+{{ selectedItems.length - 5 }})
        </li>
      </ul>
      <p v-if="isListing && totalSize > 0" class="delete-summary">
        {{ $t("prompts.deleteMessageSummary", { size: humanSize }) }}
      </p>
      <p v-if="!inTrash" class="delete-note">
        {{ $t("prompts.deleteToTrashNote") }}
      </p>
      <p v-else class="delete-note delete-note--permanent">
        {{ $t("prompts.deletePermanentNote") }}
      </p>
    </div>
    <div class="card-action">
      <button
        @click="closeHovers"
        class="button button--flat button--grey"
        :aria-label="$t('buttons.cancel')"
        :title="$t('buttons.cancel')"
        tabindex="2"
      >
        {{ $t("buttons.cancel") }}
      </button>
      <button
        id="focus-prompt"
        @click="submit"
        class="button button--flat button--red"
        :aria-label="$t('buttons.delete')"
        :title="$t('buttons.delete')"
        tabindex="1"
      >
        {{ $t("buttons.delete") }}
      </button>
    </div>
  </div>
</template>

<script>
import { mapActions, mapState, mapWritableState } from "pinia";
import { files as api } from "@/api";
import { removePrefix } from "@/api/utils";
import { isTrashPath, moveToTrash } from "@/utils/trash";
import { runBulk } from "@/utils/bulk";
import buttons from "@/utils/buttons";
import { filesize } from "@/utils";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";

export default {
  name: "delete",
  inject: ["$showError"],
  computed: {
    ...mapState(useFileStore, [
      "isListing",
      "selectedCount",
      "req",
      "selected",
    ]),
    ...mapState(useLayoutStore, ["currentPrompt"]),
    ...mapWritableState(useFileStore, ["reload", "preselect"]),
    selectedItems() {
      if (!this.req) return [];
      return this.selected
        .map((index) => this.req.items[index])
        .filter(Boolean);
    },
    totalSize() {
      return this.selectedItems.reduce(
        (sum, item) => sum + (item.isDir ? 0 : item.size),
        0
      );
    },
    humanSize() {
      return filesize(this.totalSize);
    },
    inTrash() {
      if (this.isListing) return isTrashPath(this.req?.path ?? "");
      return isTrashPath(decodeURIComponent(removePrefix(this.$route.path)));
    },
  },
  methods: {
    ...mapActions(useLayoutStore, ["closeHovers"]),
    submit: async function () {
      buttons.loading("delete");

      try {
        if (!this.isListing) {
          const path = decodeURIComponent(removePrefix(this.$route.path));
          if (isTrashPath(path)) {
            await api.remove(this.$route.path);
          } else {
            await moveToTrash({
              url: this.$route.path,
              name: path.split("/").filter(Boolean).pop() ?? path,
              path,
            });
          }
          buttons.success("delete");

          this.currentPrompt?.confirm();
          this.closeHovers();
          return;
        }

        this.closeHovers();

        if (this.selectedCount === 0) {
          return;
        }

        const targets = this.selected
          .map((index) => this.req.items[index])
          .filter(Boolean);

        const outcome = await runBulk(targets, (item) =>
          isTrashPath(item.path) ? api.remove(item.url) : moveToTrash(item)
        );

        const nearbyItem =
          this.req.items[Math.max(0, Math.min(this.selected) - 1)];

        this.preselect = nearbyItem?.path;

        this.reload = true;

        if (outcome.failed.length === 0) {
          buttons.success("delete");
        } else {
          // Report exactly which items failed; never claim full success
          buttons.done("delete");
          this.$showError(
            new Error(
              this.$t("prompts.bulkPartial", {
                done: outcome.succeeded.length,
                total: outcome.total,
                names: outcome.failed.map((f) => f.item.name).join(", "),
              })
            )
          );
        }
      } catch (e) {
        buttons.done("delete");
        this.$showError(e);
        if (this.isListing) this.reload = true;
      }
    },
  },
};
</script>

<style scoped>
.delete-list {
  margin: 0.4em 0;
  padding-left: 1.4em;
}

.delete-summary {
  font-weight: 600;
}

.delete-note {
  color: var(--textSecondary);
}

.delete-note--permanent {
  color: var(--red);
  font-weight: 600;
}
</style>
