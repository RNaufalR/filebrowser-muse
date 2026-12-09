<template>
  <div id="modal-background" @click="backgroundClick">
    <div
      ref="modalContainer"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      @keydown="containerKeydown"
    >
      <slot></slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";

const emit = defineEmits(["closed"]);

const modalContainer = ref<HTMLElement | null>(null);
let previouslyFocused: HTMLElement | null = null;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

onMounted(() => {
  previouslyFocused = document.activeElement as HTMLElement | null;
  const element = document.querySelector("#focus-prompt") as HTMLElement | null;
  if (element) {
    element.focus();
  } else if (modalContainer.value) {
    modalContainer.value.focus();
  }
  document.addEventListener("keydown", documentKeydown, true);
});

onUnmounted(() => {
  document.removeEventListener("keydown", documentKeydown, true);
  // Focus restoration: return focus to the element that opened the
  // dialog (doc Phase 2, §5.3) when it is still in the document.
  if (previouslyFocused && document.contains(previouslyFocused)) {
    previouslyFocused.focus();
  }
});

const backgroundClick = (event: Event) => {
  const target = event.target as HTMLElement;
  if (target.id == "modal-background") {
    emit("closed");
  }
};

const documentKeydown = (event: KeyboardEvent) => {
  if (event.key === "Escape") {
    event.stopImmediatePropagation();
    emit("closed");
  }
};

/* Focus trap: keep Tab / Shift+Tab cycling inside the dialog. */
const containerKeydown = (event: KeyboardEvent) => {
  if (event.key !== "Tab" || !modalContainer.value) return;
  const focusables = Array.from(
    modalContainer.value.querySelectorAll<HTMLElement>(FOCUSABLE)
  ).filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (focusables.length === 0) {
    event.preventDefault();
    modalContainer.value.focus();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
};
</script>

<style scoped>
#modal-background {
  position: fixed;
  inset: 0;
  background-color: #00000096;
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: var(--z-modal);
  animation: ease-in 150ms opacity-enter;
}

@keyframes opacity-enter {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}
</style>
