import { render } from "lit-html";
import { unsafeHTML } from "lit-html/directives/unsafe-html.js";
import {
  ACTIVE_FILTERS,
  type ActiveFilter,
  type DialogState,
} from "./context";
import {
  filterActiveUsers,
  renderActiveList,
  sortActiveUsers,
  type ActiveSortMode,
} from "./render";
import { applyOccupancy } from "./occupancy";
import { seatCluster } from "./helpers";
import { t } from "../../../core/i18n/i18n.ts";
import SORT_AZ_SVG from "../../../assets/svg/sort-az.svg?raw";
import SORT_ZA_SVG from "../../../assets/svg/sort-za.svg?raw";
import CAL_DOWN_SVG from "../../../assets/svg/calendar-arrow-down.svg?raw";
import CAL_UP_SVG from "../../../assets/svg/calendar-arrow-up.svg?raw";

export function persistActiveSort(state: DialogState) {
  chrome.storage.local.set({
    MAP_ACTIVE_SORT: {
      mode: state.activeSortMode,
      nameDir: state.activeNameDir,
      sinceDir: state.activeSinceDir,
    },
  });
}

export function updateActiveSortControls(state: DialogState) {
  const { shadow, activeSortMode, activeNameDir, activeSinceDir, activeFilter } =
    state;
  const nameBtn = shadow.getElementById("sort-name");
  const sinceBtn = shadow.getElementById("sort-since");
  if (nameBtn) {
    const icon = nameBtn.querySelector<HTMLElement>(".sort-icon");
    if (icon) {
      render(
        unsafeHTML(
          (activeNameDir === "asc" ? SORT_AZ_SVG : SORT_ZA_SVG).replace(
            "<svg",
            '<svg width="14" height="14"',
          ),
        ),
        icon,
      );
    }
    nameBtn.style.opacity = activeSortMode === "name" ? "1" : "0.45";
    nameBtn.style.fontWeight = activeSortMode === "name" ? "700" : "";
    nameBtn.dataset.tip =
      activeSortMode === "name"
        ? activeNameDir === "asc"
          ? t("Name A → Z (click to invert)")
          : t("Name Z → A (click to invert)")
        : t("Sort by login");
    nameBtn.setAttribute("aria-label", nameBtn.dataset.tip);
    nameBtn.setAttribute("aria-pressed", String(activeSortMode === "name"));
  }
  if (sinceBtn) {
    const icon = sinceBtn.querySelector<HTMLElement>(".sort-icon");
    if (icon) {
      render(
        unsafeHTML(
          (activeSinceDir === "desc" ? CAL_DOWN_SVG : CAL_UP_SVG).replace(
            "<svg",
            '<svg width="14" height="14"',
          ),
        ),
        icon,
      );
    }
    sinceBtn.style.opacity = activeSortMode === "since" ? "1" : "0.45";
    sinceBtn.style.fontWeight = activeSortMode === "since" ? "700" : "";
    sinceBtn.dataset.tip =
      activeSortMode === "since"
        ? activeSinceDir === "desc"
          ? t("Newest first (click to invert)")
          : t("Oldest first (click to invert)")
        : t("Sort by connection time");
    sinceBtn.setAttribute("aria-label", sinceBtn.dataset.tip);
    sinceBtn.setAttribute("aria-pressed", String(activeSortMode === "since"));
  }
  for (const btn of shadow.querySelectorAll<HTMLElement>(
    "[data-active-filter]",
  )) {
    const on = btn.dataset.activeFilter === activeFilter;
    btn.setAttribute("aria-pressed", String(on));
    // 0.65, not the 0.45 of an unpressed sort icon: three of the four are
    // always unpressed, and they are words to read.
    btn.style.opacity = on ? "1" : "0.65";
    btn.style.fontWeight = on ? "700" : "";
  }
}

/**
 * The saved filter. Before the four filters there was a single "Wi-Fi only"
 * switch, saved as MAP_ACTIVE_WIFI: someone who left it on and has picked no
 * filter since still opens on Wi-Fi. That key is only read now.
 */
export async function loadActiveFilter(): Promise<ActiveFilter> {
  const saved = await chrome.storage.local.get([
    "MAP_ACTIVE_FILTER",
    "MAP_ACTIVE_WIFI",
  ]);
  return (
    ACTIVE_FILTERS.find((f) => f === saved.MAP_ACTIVE_FILTER) ??
    (saved.MAP_ACTIVE_WIFI === true ? "wifi" : "all")
  );
}

/**
 * A filter button was pressed: the choice is saved and the occupancy applied
 * again, not the list alone redrawn, because the tab's count and the
 * "{n} active" badge follow the filter too.
 */
export function setActiveFilter(state: DialogState, filter: ActiveFilter) {
  if (state.activeFilter === filter) return;
  state.activeFilter = filter;
  chrome.storage.local.set({ MAP_ACTIVE_FILTER: filter });
  updateActiveSortControls(state);
  if (state.occupancyCache) applyOccupancy(state, state.occupancyCache);
  else if (state.activeCluster.id === "active") renderActiveList(state);
}

/** The search box changed: the Active list shows the logins that contain it. */
export function setActiveQuery(state: DialogState, query: string) {
  state.activeQuery = query;
  if (state.activeCluster.id === "active") renderActiveList(state);
}

/**
 * The seat Enter in the search box opens: the search leaves exactly one
 * person and their seat is on a map. null otherwise (Wi-Fi, no map, or
 * several matches, where Enter does nothing).
 */
export function activeSearchTarget(state: DialogState): string | null {
  const users = filterActiveUsers(state.activeUsers, state.activeQuery);
  if (users.length !== 1) return null;
  const { host } = users[0];
  if (host.startsWith("wifi-")) return null;
  return seatCluster(state.clusters, host) ? host : null;
}

/**
 * A key in the search box. Enter on a search that leaves one person opens
 * their seat with `jump`. Escape empties a filled box and stops there; once
 * the box is empty it closes the dialog, as it does everywhere else in it.
 */
export function handleActiveSearchKey(
  state: DialogState,
  box: HTMLInputElement,
  e: KeyboardEvent,
  jump: (seat: string) => void,
) {
  // An input method's Enter or Escape belongs to the text being composed.
  if (e.isComposing) return;
  if (e.key === "Escape" && box.value) {
    e.preventDefault();
    e.stopPropagation();
    box.value = "";
    setActiveQuery(state, "");
  } else if (e.key === "Enter") {
    const seat = activeSearchTarget(state);
    if (seat) {
      e.preventDefault();
      jump(seat);
    }
  }
}

export function toggleActiveSort(state: DialogState, mode: ActiveSortMode) {
  const { activeCluster } = state;
  if (state.activeSortMode === mode) {
    if (mode === "name") {
      state.activeNameDir = state.activeNameDir === "asc" ? "desc" : "asc";
    } else {
      state.activeSinceDir = state.activeSinceDir === "desc" ? "asc" : "desc";
    }
  } else {
    state.activeSortMode = mode;
  }
  persistActiveSort(state);
  state.activeUsers = sortActiveUsers(
    state.activeUsers,
    state.activeSortMode,
    state.activeNameDir,
    state.activeSinceDir,
  );
  if (activeCluster.id === "active") renderActiveList(state);
  updateActiveSortControls(state);
}
