import { getConfig } from "../../core/config.ts";
import { fetchCampusList, getCampusExits } from "./clusters.data.ts";
import {
  getEffectiveTheme,
  getIsLight,
} from "../../core/theme/theme-manager.ts";
import { bindTooltips } from "../../core/dom/tooltip.ts";
import { makeResizable } from "../../core/dom/resizable-dialog.ts";
import {
  ACTIVE_SORT_DEFAULT,
  setMapFriends,
  type ActiveSortMode,
} from "./map-dialog/render.ts";
import type { ActiveFilter, DialogState } from "./map-dialog/context.ts";
import {
  buildClusters,
  ensureClusterData,
  jumpToSeat,
  loadCluster,
  loadCampus,
  renderNoClusterData,
  updateZoom,
} from "./map-dialog/map-load.ts";
import {
  loadOccupancy,
  reapplyOccupancy,
  startOccupancyPoll,
  stopCountdown,
} from "./map-dialog/occupancy.ts";
import {
  handleActiveSearchKey,
  loadActiveFilter,
  setActiveFilter,
  setActiveQuery,
  toggleActiveSort,
} from "./map-dialog/active-sort.ts";
import { flashSeat } from "./map-dialog/glow.ts";
import { rerender } from "./map-dialog/tabs.ts";
import {
  startCampusClock,
  updateCampusTime,
  updateDefaultSelect,
} from "./map-dialog/header.ts";
import { findClusterForSeat } from "./map-dialog/helpers.ts";
import { t } from "../../core/i18n/i18n.ts";
import { dialogFrameClass } from "../../core/dom/dialog-frame.ts";

export {
  applyPseudoCluster,
  applyActivePresence,
  formatCampusClock,
  findClusterForSeat,
} from "./map-dialog/helpers.ts";

// The dialog is only appended after several awaits: without this guard a
// double-click opened two dialogs with two sets of timers.
let opening: Promise<void> | null = null;

export function openClusterDialog(opts?: { seatId?: string }): Promise<void> {
  if (document.getElementById("cluster-map-dialog")) return Promise.resolve();
  if (opening) return opening;
  opening = openClusterDialogImpl(opts).finally(() => {
    opening = null;
  });
  return opening;
}

async function openClusterDialogImpl(opts?: { seatId?: string }) {
  if (document.getElementById("cluster-map-dialog")) return;

  const detectedCampus = (await getConfig("CLUSTERS_CAMPUS")) || "";

  const [presetKeyRaw, defaultId, showMarkersVal] = await Promise.all([
    getConfig("PROFILE_THEME_PRESET"),
    getConfig("CLUSTERS_DEFAULT_ID"),
    getConfig("CLUSTERS_SHOW_MARKERS"),
  ]);
  const presetKey = (presetKeyRaw as string) || "dark";

  let activeSortMode: ActiveSortMode = ACTIVE_SORT_DEFAULT.mode;
  let activeNameDir: "asc" | "desc" = ACTIVE_SORT_DEFAULT.nameDir;
  let activeSinceDir: "asc" | "desc" = ACTIVE_SORT_DEFAULT.sinceDir;

  const savedActiveSort = (await chrome.storage.local.get(
    "MAP_ACTIVE_SORT",
  )) as {
    MAP_ACTIVE_SORT?: {
      mode?: "name" | "since";
      nameDir?: "asc" | "desc";
      sinceDir?: "asc" | "desc";
    };
  };
  const savedActiveSortData = savedActiveSort.MAP_ACTIVE_SORT;
  if (savedActiveSortData) {
    if (
      savedActiveSortData.mode === "name" ||
      savedActiveSortData.mode === "since"
    )
      activeSortMode = savedActiveSortData.mode;
    if (
      savedActiveSortData.nameDir === "asc" ||
      savedActiveSortData.nameDir === "desc"
    )
      activeNameDir = savedActiveSortData.nameDir;
    if (
      savedActiveSortData.sinceDir === "asc" ||
      savedActiveSortData.sinceDir === "desc"
    )
      activeSinceDir = savedActiveSortData.sinceDir;
  }

  const activeFilter = await loadActiveFilter();
  // Read at each opening: the list may have changed since the last one.
  setMapFriends(await getConfig("FRIENDS_LIST"));

  let campusOptions: { id: string; name: string; timezone?: string }[] = [];
  try {
    const manifest = await fetchCampusList();
    for (const c of manifest.campuses) {
      campusOptions.push({ id: c.id, name: c.name, timezone: c.timezone });
    }
    campusOptions.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  } catch {}
  // The detected campus as it is, even when the manifest does not list it
  // (meta.intra.42.fr still answers for it by id), or none: meta.intra.42.fr
  // then serves the viewer's own campus. It used to fall back to the first
  // option of the sorted list, which sent every undetected student to Abu
  // Dhabi. No id also means no campus file: getCampusExits("") would resolve
  // to whichever campus has a file first.
  const activeCampusId = detectedCampus;

  let clusters = await buildClusters(activeCampusId);
  const campusExits = activeCampusId
    ? ((await getCampusExits(activeCampusId)) ?? null)
    : null;

  const currentTheme =
    presetKey !== "dark" && presetKey !== "light"
      ? presetKey
      : await getEffectiveTheme();
  const targetSeat = opts?.seatId?.toLowerCase();
  const targetCluster = targetSeat
    ? findClusterForSeat(clusters, targetSeat)
    : undefined;
  let activeCluster = targetCluster ||
    (defaultId === "active"
      ? { id: "active", name: "Active" }
      : clusters.find((c) => c.id === defaultId)) ||
    clusters[0] || { id: "active", name: "Active" };

  const dialog = Object.assign(document.createElement("dialog"), {
    id: "cluster-map-dialog",
    className: dialogFrameClass(true),
  });
  dialog.setAttribute("aria-label", t("Cluster map"));
  Object.assign(dialog.style, {
    margin: "1.5rem auto auto auto",
    width: "min(1200px, calc(100dvw - 2rem))",
    height: "min(94dvh, 1400px)",
    borderRadius: "1rem",
    padding: "0",
    border: "none",
    background: "transparent",
  });

  const wrapper = document.createElement("div");
  wrapper.style.cssText =
    "display:flex;flex-direction:column;height:100%;overflow:hidden;";
  dialog.appendChild(wrapper);

  const shadow = wrapper.attachShadow({ mode: "closed" });

  const state: DialogState = {
    shadow,
    dialog,
    tabsState: {
      wired: new WeakSet(),
      overflowing: false,
      resizeObserver: null,
    },
    timers: { poll: null, clock: null, countdown: null },
    campusOptions,
    activeCampusId,
    detectedCampus,
    currentTheme,
    clusters,
    activeCluster,
    defaultId,
    campusExits,
    zoomLevel: 1.0,
    defaultZoomLevel: 1.0,
    showMarkers: showMarkersVal,
    seatPosCache: new Map(),
    svgViewBoxes: new Map(),
    parsedDocs: new Map(),
    loadId: 0,
    retryCount: 0,
    lastUpdated: 0,
    occupancyCache: null,
    wifiUsers: [],
    seatedUsers: [],
    activeUsers: [],
    flashingSeat: null,
    activeSortMode,
    activeNameDir,
    activeSinceDir,
    activeFilter,
    activeQuery: "",
  };

  let isMaximized = false;

  const applyMaximizeIcon = (maximized: boolean) => {
    const btn = shadow.getElementById("maximize-btn");
    if (btn) btn.classList.toggle("is-maximized", maximized);
  };

  const cleanupResize = makeResizable(dialog, {
    minWidth: 640,
    minHeight: 480,
    onResizeStart: () => {
      if (isMaximized) {
        isMaximized = false;
        dialog.style.margin = "1.5rem auto auto auto";
        const btn = shadow.getElementById("maximize-btn");
        if (btn) {
          applyMaximizeIcon(false);
          btn.dataset.tip = t("Maximize");
          btn.setAttribute("aria-label", t("Maximize"));
        }
      }
    },
  });

  bindTooltips(shadow, getIsLight);

  const abortController = new AbortController();

  // The occupancy poll, the campus clock and the countdown badge only run
  // while the dialog is open and the tab visible (tickWhileVisible); they
  // also clear themselves on pagehide.
  let stopPoll: (() => void) | null = null;
  let stopClock: (() => void) | null = null;

  const cleanup = () => {
    stopPoll?.();
    stopClock?.();
    stopCountdown(state);
    if (state.tabsState.resizeObserver) {
      state.tabsState.resizeObserver.disconnect();
      state.tabsState.resizeObserver = null;
    }
    abortController.abort();
  };

  let resizeObserver: ResizeObserver | null = null;

  dialog.addEventListener("close", () => {
    cleanup();
    if (resizeObserver) resizeObserver.disconnect();
    cleanupResize();
    dialog.remove();
  });

  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });

  shadow.addEventListener("click", (e) => {
    const path = e.composedPath();
    const campusMenu = shadow.getElementById(
      "campus-menu",
    ) as HTMLElement | null;
    const campusTrigger = shadow.getElementById(
      "campus-trigger",
    ) as HTMLElement | null;
    const settingsMenu = shadow.getElementById(
      "settings-menu",
    ) as HTMLElement | null;
    const settingsBtn = shadow.getElementById(
      "settings-btn",
    ) as HTMLElement | null;

    const campusOption = path.find(
      (el) => el instanceof HTMLElement && el.hasAttribute("data-campus-id"),
    ) as HTMLElement | undefined;
    if (campusOption && campusOption.dataset.campusId) {
      if (campusMenu) campusMenu.style.display = "none";
      if (settingsMenu) settingsMenu.style.display = "none";
      loadCampus(state, campusOption.dataset.campusId, abortController.signal);
      return;
    }
    if (campusTrigger && path.includes(campusTrigger)) {
      if (campusMenu) {
        campusMenu.style.display =
          campusMenu.style.display === "none" ? "block" : "none";
      }
      if (settingsMenu) settingsMenu.style.display = "none";
      return;
    }
    if (settingsBtn && path.includes(settingsBtn)) {
      if (settingsMenu) {
        settingsMenu.style.display =
          settingsMenu.style.display === "none" ? "block" : "none";
      }
      if (campusMenu) campusMenu.style.display = "none";
      return;
    }
    if (
      campusMenu &&
      campusMenu.style.display !== "none" &&
      !path.includes(campusMenu)
    ) {
      campusMenu.style.display = "none";
    }
    if (
      settingsMenu &&
      settingsMenu.style.display !== "none" &&
      !path.includes(settingsMenu)
    ) {
      settingsMenu.style.display = "none";
    }
    const seatBtn = path.find(
      (el) => el instanceof HTMLElement && el.hasAttribute("data-jump-seat"),
    ) as HTMLElement | undefined;
    if (seatBtn?.dataset.jumpSeat) {
      void jumpToSeat(state, seatBtn.dataset.jumpSeat, abortController.signal);
      return;
    }
    const btn = path.find(
      (el) => el instanceof HTMLElement && el.hasAttribute("data-cluster-id"),
    ) as HTMLElement | undefined;
    if (btn) {
      const id = btn.dataset.clusterId;
      const cluster = state.clusters.find((c) => c.id === id);
      if (cluster) loadCluster(state, cluster, abortController.signal);
      if (settingsMenu) settingsMenu.style.display = "none";
      const dd = btn.closest<HTMLDetailsElement>("details.dropdown");
      if (dd) dd.open = false;
      return;
    }
    const reloadBtn = path.find(
      (el) => el instanceof HTMLElement && el.id === "updated-badge",
    );
    if (reloadBtn) {
      loadOccupancy(state, abortController.signal);
      return;
    }
    const markersBtn = path.find(
      (el) => el instanceof HTMLElement && el.id === "markers-btn",
    );
    if (markersBtn) {
      state.showMarkers = !state.showMarkers;
      chrome.storage.local.set({ CLUSTERS_SHOW_MARKERS: state.showMarkers });
      const mBtn = shadow.getElementById("markers-btn");
      if (mBtn) {
        mBtn.setAttribute("aria-pressed", String(state.showMarkers));
        mBtn.classList.toggle("btn-accent", state.showMarkers);
        mBtn.classList.toggle("btn-ghost", !state.showMarkers);
        mBtn.style.borderColor = state.showMarkers ? "var(--color-accent)" : "";
        const stateEl = mBtn.lastElementChild as HTMLElement | null;
        if (stateEl) stateEl.textContent = t(state.showMarkers ? "ON" : "OFF");
      }
      const mapEl = shadow.getElementById("map-area");
      if (mapEl) {
        mapEl.querySelectorAll<SVGElement>(".custom-screen").forEach((el) => {
          el.style.display = state.showMarkers ? "" : "none";
        });
      }
      return;
    }
    const zoomIn = path.find(
      (el) => el instanceof HTMLElement && el.id === "zoom-in",
    );
    if (zoomIn) {
      state.zoomLevel = Math.min(3.0, state.zoomLevel + 0.1);
      updateZoom(state);
      return;
    }
    const zoomOut = path.find(
      (el) => el instanceof HTMLElement && el.id === "zoom-out",
    );
    if (zoomOut) {
      state.zoomLevel = Math.max(0.3, state.zoomLevel - 0.1);
      updateZoom(state);
      return;
    }
    const zoomReset = path.find(
      (el) => el instanceof HTMLElement && el.id === "zoom-reset",
    );
    if (zoomReset) {
      state.zoomLevel = state.defaultZoomLevel;
      updateZoom(state);
      return;
    }
    const sortName = path.find(
      (el) => el instanceof HTMLElement && el.id === "sort-name",
    );
    if (sortName) {
      toggleActiveSort(state, "name");
      return;
    }
    const sortSince = path.find(
      (el) => el instanceof HTMLElement && el.id === "sort-since",
    );
    if (sortSince) {
      toggleActiveSort(state, "since");
      return;
    }
    const filterBtn = path.find(
      (el) => el instanceof HTMLElement && el.dataset.activeFilter,
    ) as HTMLElement | undefined;
    if (filterBtn) {
      setActiveFilter(state, filterBtn.dataset.activeFilter as ActiveFilter);
      return;
    }
    const maximizeBtn = path.find(
      (el) => el instanceof HTMLElement && el.id === "maximize-btn",
    ) as HTMLElement | undefined;
    if (maximizeBtn) {
      isMaximized = !isMaximized;
      if (isMaximized) {
        dialog.dataset.prevWidth = dialog.style.width;
        dialog.dataset.prevHeight = dialog.style.height;
        dialog.dataset.prevMargin = dialog.style.margin;
        dialog.style.width = "calc(100dvw - 2rem)";
        dialog.style.height = "calc(100dvh - 2rem)";
        dialog.style.margin = "1rem auto";
      } else {
        dialog.style.width = dialog.dataset.prevWidth || "";
        dialog.style.height = dialog.dataset.prevHeight || "";
        dialog.style.margin = dialog.dataset.prevMargin || "";
      }
      maximizeBtn.dataset.tip = t(isMaximized ? "Restore size" : "Maximize");
      maximizeBtn.setAttribute("aria-label", maximizeBtn.dataset.tip);
      applyMaximizeIcon(isMaximized);
      return;
    }
    const closeBtn = path.find(
      (el) => el instanceof HTMLElement && el.id === "close-btn",
    );
    if (closeBtn) dialog.close();
    const inDropdown = path.some(
      (el) =>
        el instanceof HTMLElement &&
        el.tagName === "DETAILS" &&
        el.classList.contains("dropdown"),
    );
    const openDropdown = shadow.querySelector<HTMLDetailsElement>(
      "details.dropdown[open]",
    );
    if (openDropdown && !inDropdown) openDropdown.open = false;
  });

  const searchBox = (e: Event): HTMLInputElement | null => {
    const el = e.target;
    return el instanceof HTMLInputElement && el.id === "active-search"
      ? el
      : null;
  };
  // The shadow root is closed, so a page-wide key listener (the easter eggs)
  // sees keys typed in its fields (the search box, the default cluster
  // select) as typed on the page: the host says a field has focus instead.
  const isField = (el: EventTarget | null) =>
    el instanceof HTMLInputElement || el instanceof HTMLSelectElement;
  shadow.addEventListener("focusin", (e) => {
    if (isField(e.target)) wrapper.dataset.ftTyping = "";
  });
  shadow.addEventListener("focusout", (e) => {
    if (isField(e.target)) delete wrapper.dataset.ftTyping;
  });
  shadow.addEventListener("input", (e) => {
    const box = searchBox(e);
    if (box) setActiveQuery(state, box.value);
  });
  shadow.addEventListener("keydown", (e) => {
    const box = searchBox(e);
    if (!box) return;
    handleActiveSearchKey(state, box, e as KeyboardEvent, (seat) => {
      void jumpToSeat(state, seat, abortController.signal);
    });
  });

  shadow.addEventListener("change", (e) => {
    const select = (e.target as HTMLElement).closest(
      "#default-cluster-select",
    ) as HTMLSelectElement | null;
    if (select) {
      chrome.storage.local.set({ CLUSTERS_DEFAULT_ID: select.value });
    }
  });

  rerender(state);
  updateDefaultSelect(state);
  updateCampusTime(state);
  {
    const mapArea = shadow.getElementById("map-area");
    if (mapArea) {
      const spinnerContainer = document.createElement("div");
      spinnerContainer.className = "flex items-center justify-center p-12";
      const spinner = document.createElement("span");
      spinner.className = "loading loading-spinner loading-lg";
      spinnerContainer.appendChild(spinner);
      mapArea.replaceChildren(spinnerContainer);
    }
  }
  document.body.appendChild(dialog);
  dialog.showModal();
  // Nothing to load: say so (with the campus' name) instead of leaving the
  // spinner, and let the campus menu do the rest.
  if (!clusters.some((c) => c.svg)) {
    renderNoClusterData(state, activeCampusId);
    // The poll and the clock start anyway: the campus menu can switch to a
    // campus with maps, and loadCampus() does not start them. Occupancy used
    // to load once there, and the clock stayed frozen.
    stopPoll = startOccupancyPoll(state, abortController.signal);
    stopClock = startCampusClock(state);
    return;
  }
  await Promise.all([
    ensureClusterData(
      state,
      activeCluster,
      activeCampusId,
      abortController.signal,
    ),
    loadOccupancy(state, abortController.signal),
  ]);
  // The dialog may have been closed while loading: cleanup() already ran and
  // found no timers, so anything created below would leak for the page's life.
  if (abortController.signal.aborted) return;
  if (targetSeat) {
    await loadCluster(state, activeCluster, abortController.signal);
    if (abortController.signal.aborted) return;
    flashSeat(state, targetSeat);
  } else {
    loadCluster(state, activeCluster, abortController.signal);
  }
  stopPoll = startOccupancyPoll(state, abortController.signal);
  stopClock = startCampusClock(state);
  (async () => {
    const rest = state.clusters.filter(
      (c) => c.id !== state.activeCluster.id && c.svg,
    );
    for (const c of rest) {
      await ensureClusterData(state, c, activeCampusId, abortController.signal);
    }
    reapplyOccupancy(state);
  })();
  const mapAreaEl = shadow.getElementById("map-area");
  if (mapAreaEl) {
    let resizeScheduled = false;
    resizeObserver = new ResizeObserver(() => {
      if (resizeScheduled) return;
      resizeScheduled = true;
      requestAnimationFrame(() => {
        resizeScheduled = false;
        reapplyOccupancy(state);
      });
    });
    resizeObserver.observe(mapAreaEl);
  }
}
