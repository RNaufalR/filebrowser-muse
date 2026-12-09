<template>
  <div class="image-meta" v-if="file">
    <span class="image-meta__item">
      <strong>{{ $t("imageMeta.format") }}:</strong> {{ formatLabel }}
    </span>
    <span class="image-meta__item">
      <strong>{{ $t("files.size") }}:</strong> {{ filesize(file.size) }}
    </span>
    <span class="image-meta__item" v-if="dimensions">
      <strong>{{ $t("imageMeta.dimensions") }}:</strong>
      {{ dimensions.width }} × {{ dimensions.height }}
    </span>
    <template v-if="exif">
      <span class="image-meta__item" v-if="camera">
        <strong>{{ $t("imageMeta.camera") }}:</strong> {{ camera }}
      </span>
      <span class="image-meta__item" v-if="exif.dateTime">
        <strong>{{ $t("imageMeta.takenAt") }}:</strong> {{ exif.dateTime }}
      </span>
      <span class="image-meta__item" v-if="exif.orientation">
        <strong>{{ $t("imageMeta.orientation") }}:</strong>
        {{ exif.orientation }}
      </span>
      <span class="image-meta__item image-meta__badge" v-if="exif.hasGPS">
        <i class="material-icons">location_on</i>
        {{ $t("imageMeta.hasLocation") }}
      </span>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { files as api } from "@/api";
import { fetchURL } from "@/api/utils";
import { filesize } from "@/utils";
import { itemTypeLabel } from "@/utils/itemDetails";
import { parseExif, type ExifInfo } from "@/utils/exif";

// Above this size we skip the extra metadata loads entirely; the
// preview itself already had to fetch a (resized) variant.
const META_MAX_SIZE = 64 * 1024 * 1024;
// EXIF data lives in the first APP1 segment; 256 KiB of headroom is
// generous and keeps the ranged request tiny.
const EXIF_RANGE_BYTES = 256 * 1024;

const props = defineProps<{ file: ResourceItem }>();

const dimensions = ref<{ width: number; height: number } | null>(null);
const exif = ref<ExifInfo | null>(null);

const formatLabel = computed(() => itemTypeLabel(props.file));
const camera = computed(() => {
  const parts = [exif.value?.make, exif.value?.model].filter(Boolean);
  // Models often repeat the make ("Canon Canon EOS"); keep both only
  // when the model does not already start with the make.
  if (
    parts.length === 2 &&
    exif.value?.model?.toLowerCase().startsWith(exif.value.make!.toLowerCase())
  ) {
    return exif.value.model;
  }
  return parts.join(" ");
});

onMounted(async () => {
  if (props.file.size > META_MAX_SIZE) return;

  // Natural dimensions from the full file (the on-screen preview may
  // be a resized variant). Loaded via Image() so the browser cache
  // serves the bytes the viewer already needs for full-size mode.
  const img = new Image();
  img.onload = () => {
    dimensions.value = {
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  };
  img.src = api.getDownloadURL(props.file, true);

  const ext = props.file.extension.toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") {
    try {
      const res = await fetchURL(`/api/raw${props.file.path}?inline=true`, {
        headers: { Range: `bytes=0-${EXIF_RANGE_BYTES - 1}` },
      });
      exif.value = parseExif(await res.arrayBuffer());
    } catch {
      exif.value = null;
    }
  }
});
</script>

<style scoped>
.image-meta {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.5rem;
  align-items: center;
  padding: 0.5rem 1rem;
  background-color: var(--surfacePrimary);
  color: var(--textSecondary);
  font-size: 0.8125rem;
  border-top: 1px solid var(--borderPrimary);
  z-index: 5;
}

.image-meta__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.image-meta__badge i {
  font-size: 1rem;
}
</style>
