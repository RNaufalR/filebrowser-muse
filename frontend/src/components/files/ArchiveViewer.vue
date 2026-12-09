<template>
  <div class="archive-viewer">
    <div v-if="loading" class="archive-message">
      <i class="material-icons">inventory_2</i>
      <p>{{ $t("files.loading") }}</p>
    </div>
    <div v-else-if="error" class="archive-message">
      <i class="material-icons">error</i>
      <p>{{ $t("archive.loadFailed") }}</p>
      <p class="archive-detail">{{ error }}</p>
    </div>
    <template v-else-if="listing">
      <div class="archive-summary">
        <p>
          <strong>{{ $t("archive.title") }}</strong>
          — {{ $t("archive.entries", { count: listing.totalEntries }) }},
          {{ listing.totalFiles }} {{ $t("files.files") }},
          {{ listing.totalDirs }} {{ $t("files.folders") }}
        </p>
        <p>
          {{ $t("archive.totalSize") }}:
          {{ filesize(listing.totalUncompressed) }} ({{
            filesize(listing.totalCompressed)
          }}
          {{ $t("archive.compressed") }})
        </p>
        <p class="archive-note">{{ $t("archive.notExtracted") }}</p>
        <p v-if="listing.suspiciousRatio" class="archive-warning">
          <i class="material-icons">warning</i>
          {{ $t("archive.suspicious") }}
        </p>
        <p v-if="listing.truncated" class="archive-warning">
          <i class="material-icons">warning</i>
          {{ $t("archive.truncated", { count: listing.entries.length }) }}
        </p>
      </div>
      <div class="archive-list" @wheel.stop @touchmove.stop>
        <table class="archive-table">
          <thead>
            <tr>
              <th>{{ $t("files.name") }}</th>
              <th>{{ $t("files.size") }}</th>
              <th>{{ $t("archive.compressed") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in sortedEntries" :key="entry.name">
              <td class="archive-name">
                <i class="material-icons">{{
                  entry.isDir ? "folder" : "insert_drive_file"
                }}</i>
                <span>{{ entry.name }}</span>
                <span
                  v-if="entry.isSymlink"
                  class="archive-badge"
                  :title="$t('archive.symlinkEntry')"
                >
                  <i class="material-icons">link</i>
                  {{ $t("archive.symlinkEntry") }}
                </span>
                <span
                  v-if="entry.unsafePath"
                  class="archive-badge archive-badge--danger"
                  :title="$t('archive.unsafeEntry')"
                >
                  <i class="material-icons">warning</i>
                  {{ $t("archive.unsafeEntry") }}
                </span>
              </td>
              <td>
                {{ entry.isDir ? "—" : filesize(entry.uncompressedSize) }}
              </td>
              <td>{{ entry.isDir ? "—" : filesize(entry.compressedSize) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { files as api } from "@/api";
import { filesize } from "@/utils";
import { sortArchiveEntries, type ArchiveListing } from "@/utils/archive";

const props = defineProps<{ file: ResourceItem }>();

const loading = ref(true);
const error = ref("");
const listing = ref<ArchiveListing | null>(null);

const sortedEntries = computed(() =>
  listing.value ? sortArchiveEntries(listing.value.entries) : []
);

async function load() {
  loading.value = true;
  error.value = "";
  listing.value = null;
  try {
    listing.value = await api.fetchArchive(props.file);
  } catch (e: any) {
    error.value = e?.message ?? String(e);
  } finally {
    loading.value = false;
  }
}

watch(() => props.file.path, load, { immediate: true });
</script>

<style scoped>
.archive-viewer {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background-color: var(--surfacePrimary);
  color: var(--textSecondary);
  padding: 1rem;
  padding-top: 4em;
  box-sizing: border-box;
}

.archive-message {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 1rem;
  color: var(--textPrimary);
  text-align: center;
}

.archive-message i {
  font-size: 4rem;
  opacity: 0.5;
}

.archive-detail {
  font-size: 0.875rem;
  color: var(--textSecondary);
}

.archive-summary p {
  margin: 0.25rem 0;
}

.archive-note {
  font-size: 0.875rem;
}

.archive-warning {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--warning, #b26a00);
}

.archive-list {
  flex: 1;
  overflow: auto;
  margin-top: 0.5rem;
  background-color: var(--surfacePrimary);
  border-radius: 4px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}

.archive-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}

.archive-table thead {
  position: sticky;
  top: 0;
  background-color: var(--surfaceSecondary);
}

.archive-table th,
.archive-table td {
  padding: 0.625rem 1rem;
  text-align: left;
  border-bottom: 1px solid var(--borderPrimary);
  white-space: nowrap;
}

.archive-name {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.archive-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  padding: 0.1rem 0.4rem;
  border-radius: 4px;
  background-color: var(--surfaceSecondary);
}

.archive-badge--danger {
  color: var(--error, #b00020);
}

.archive-badge i {
  font-size: 0.9rem;
}
</style>
