<template>
  <div v-show="active" @click="closeHovers" class="overlay"></div>
  <nav :class="{ active }">
    <template v-if="isLoggedIn">
      <button @click="toAccountSettings" class="action">
        <i class="material-icons">person</i>
        <span>{{ user.username }}</span>
      </button>
      <button
        class="action"
        @click="toRoot"
        :aria-label="$t('sidebar.myFiles')"
        :title="$t('sidebar.myFiles')"
      >
        <i class="material-icons">folder</i>
        <span>{{ $t("sidebar.myFiles") }}</span>
      </button>
      <button
        class="action"
        @click="toRecent"
        :aria-label="$t('sidebar.recent')"
        :title="$t('sidebar.recent')"
      >
        <i class="material-icons">history</i>
        <span>{{ $t("sidebar.recent") }}</span>
      </button>
      <button
        class="action"
        @click="toSearch"
        :aria-label="$t('sidebar.search')"
        :title="$t('sidebar.search')"
      >
        <i class="material-icons">search</i>
        <span>{{ $t("sidebar.search") }}</span>
      </button>
      <button
        class="action"
        @click="toInsights"
        :aria-label="$t('sidebar.insights')"
        :title="$t('sidebar.insights')"
      >
        <i class="material-icons">insights</i>
        <span>{{ $t("sidebar.insights") }}</span>
      </button>
      <button
        class="action"
        @click="toTrash"
        :aria-label="$t('sidebar.trash')"
        :title="$t('sidebar.trash')"
      >
        <i class="material-icons">delete_outline</i>
        <span>{{ $t("sidebar.trash") }}</span>
      </button>
      <button
        v-if="user.perm.admin"
        class="action"
        @click="toAudit"
        :aria-label="$t('sidebar.audit')"
        :title="$t('sidebar.audit')"
      >
        <i class="material-icons">receipt_long</i>
        <span>{{ $t("sidebar.audit") }}</span>
      </button>
      <button
        class="action"
        @click="toDuplicates"
        :aria-label="$t('sidebar.duplicates')"
        :title="$t('sidebar.duplicates')"
      >
        <i class="material-icons">content_copy</i>
        <span>{{ $t("sidebar.duplicates") }}</span>
      </button>

      <div v-if="favorites.length > 0" class="sidebar-favorites">
        <p class="sidebar-favorites__title">{{ $t("sidebar.favorites") }}</p>
        <button
          v-for="fav in favorites"
          :key="fav"
          class="action"
          @click="toFavorite(fav)"
          :title="fav"
        >
          <i class="material-icons">star</i>
          <span>{{ fav.split("/").filter(Boolean).pop() || fav }}</span>
        </button>
      </div>

      <div v-if="user.perm.create">
        <button
          @click="showHover('newDir')"
          class="action"
          :aria-label="$t('sidebar.newFolder')"
          :title="$t('sidebar.newFolder')"
        >
          <i class="material-icons">create_new_folder</i>
          <span>{{ $t("sidebar.newFolder") }}</span>
        </button>

        <button
          @click="showHover('newFile')"
          class="action"
          :aria-label="$t('sidebar.newFile')"
          :title="$t('sidebar.newFile')"
        >
          <i class="material-icons">note_add</i>
          <span>{{ $t("sidebar.newFile") }}</span>
        </button>

        <button
          @click="showHover('importUrl')"
          class="action"
          :aria-label="$t('sidebar.importUrl')"
          :title="$t('sidebar.importUrl')"
        >
          <i class="material-icons">cloud_download</i>
          <span>{{ $t("sidebar.importUrl") }}</span>
        </button>
      </div>

      <div v-if="user.perm.admin">
        <button
          class="action"
          @click="toGlobalSettings"
          :aria-label="$t('sidebar.settings')"
          :title="$t('sidebar.settings')"
        >
          <i class="material-icons">settings_applications</i>
          <span>{{ $t("sidebar.settings") }}</span>
        </button>
      </div>
      <button
        v-if="canLogout"
        @click="logout"
        class="action"
        id="logout"
        :aria-label="$t('sidebar.logout')"
        :title="$t('sidebar.logout')"
      >
        <i class="material-icons">exit_to_app</i>
        <span>{{ $t("sidebar.logout") }}</span>
      </button>
    </template>
    <template v-else>
      <router-link
        v-if="!hideLoginButton"
        class="action"
        to="/login"
        :aria-label="$t('sidebar.login')"
        :title="$t('sidebar.login')"
      >
        <i class="material-icons">exit_to_app</i>
        <span>{{ $t("sidebar.login") }}</span>
      </router-link>

      <router-link
        v-if="signup"
        class="action"
        to="/login"
        :aria-label="$t('sidebar.signup')"
        :title="$t('sidebar.signup')"
      >
        <i class="material-icons">person_add</i>
        <span>{{ $t("sidebar.signup") }}</span>
      </router-link>
    </template>

    <div
      class="credits"
      v-if="isFiles && !disableUsedPercentage"
      style="width: 90%; margin: 2em 2.5em 3em 2.5em"
    >
      <progress-bar :val="usage.usedPercentage" size="small"></progress-bar>
      <br />
      {{ $t("sidebar.diskUsed", { used: usage.used, total: usage.total }) }}
    </div>

    <p class="credits">
      <span>
        <span v-if="disableExternal">{{ appName }}</span>
        <a
          v-else
          rel="noopener noreferrer"
          target="_blank"
          href="https://github.com/filebrowser/filebrowser"
          >{{ appName }}</a
        >
        <span> {{ " " }} {{ version }}</span>
      </span>
      <span>
        <a @click="help">{{ $t("sidebar.help") }}</a>
      </span>
    </p>
  </nav>
</template>

<script>
import { reactive } from "vue";
import { mapActions, mapState } from "pinia";
import { useAuthStore } from "@/stores/auth";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";
import { usePreferencesStore } from "@/stores/preferences";

import * as auth from "@/utils/auth";
import {
  name as appName,
  version,
  signup,
  hideLoginButton,
  disableExternal,
  disableUsedPercentage,
  noAuth,
  logoutPage,
  loginPage,
} from "@/utils/constants";
import { files as api } from "@/api";
import ProgressBar from "@/components/ProgressBar.vue";
import prettyBytes from "pretty-bytes";

const USAGE_DEFAULT = { used: "0 B", total: "0 B", usedPercentage: 0 };

export default {
  name: "sidebar",
  setup() {
    const usage = reactive(USAGE_DEFAULT);
    return { usage, usageAbortController: new AbortController() };
  },
  components: {
    ProgressBar,
  },
  inject: ["$showError"],
  computed: {
    ...mapState(useAuthStore, ["user", "isLoggedIn"]),
    ...mapState(useFileStore, ["isFiles", "reload"]),
    ...mapState(useLayoutStore, ["currentPromptName"]),
    ...mapState(usePreferencesStore, ["favorites"]),
    appName: () => appName,
    active() {
      return this.currentPromptName === "sidebar";
    },
    signup: () => signup,
    hideLoginButton: () => hideLoginButton,
    version: () => version,
    disableExternal: () => disableExternal,
    disableUsedPercentage: () => disableUsedPercentage,
    canLogout: () => !noAuth && (loginPage || logoutPage !== "/login"),
  },
  methods: {
    ...mapActions(useLayoutStore, ["closeHovers", "showHover"]),
    abortOngoingFetchUsage() {
      this.usageAbortController.abort();
    },
    async fetchUsage() {
      const path = this.$route.path.endsWith("/")
        ? this.$route.path
        : this.$route.path + "/";
      let usageStats = USAGE_DEFAULT;
      if (this.disableUsedPercentage) {
        return Object.assign(this.usage, usageStats);
      }
      try {
        this.abortOngoingFetchUsage();
        this.usageAbortController = new AbortController();
        const usage = await api.usage(path, this.usageAbortController.signal);
        usageStats = {
          used: prettyBytes(usage.used, { binary: true }),
          total: prettyBytes(usage.total, { binary: true }),
          usedPercentage: Math.round((usage.used / usage.total) * 100),
        };
      } finally {
        return Object.assign(this.usage, usageStats);
      }
    },
    toRoot() {
      this.$router.push({ path: "/files" });
      this.closeHovers();
    },
    toRecent() {
      this.$router.push({ path: "/recent" });
      this.closeHovers();
    },
    toSearch() {
      this.$router.push({ path: "/search" });
      this.closeHovers();
    },
    toInsights() {
      this.$router.push({ path: "/insights" });
      this.closeHovers();
    },
    toTrash() {
      this.$router.push({ path: "/trash" });
      this.closeHovers();
    },
    toAudit() {
      this.$router.push({ path: "/audit" });
      this.closeHovers();
    },
    toDuplicates() {
      const current = this.$route.path;
      const path = current.startsWith("/files") ? current : "/files/";
      this.$router.push({ path: "/duplicates", query: { path } });
      this.closeHovers();
    },
    toFavorite(fav) {
      this.$router.push({ path: fav });
      this.closeHovers();
    },
    toAccountSettings() {
      this.$router.push({ path: "/settings/profile" });
      this.closeHovers();
    },
    toGlobalSettings() {
      this.$router.push({ path: "/settings/global" });
      this.closeHovers();
    },
    help() {
      this.showHover("help");
    },
    logout: auth.logout,
  },
  watch: {
    $route: {
      handler(to) {
        if (to.path.includes("/files")) {
          this.fetchUsage();
        }
      },
      immediate: true,
    },
  },
  unmounted() {
    this.abortOngoingFetchUsage();
  },
};
</script>

<style scoped>
.sidebar-favorites__title {
  margin: 0.8em 1em 0.2em 1em;
  font-size: 0.8em;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  opacity: 0.75;
}
</style>
