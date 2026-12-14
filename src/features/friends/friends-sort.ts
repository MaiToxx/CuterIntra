/**
 * Ordering and filtering of the friends list, and the sort buttons of the
 * panel header. The controller (friends.ui.ts) persists the chosen mode and
 * direction under FRIENDS_SORT_MODE / FRIENDS_SORT_DIR.
 */
import { html } from "lit-html";
import { unsafeHTML } from "lit-html/directives/unsafe-html.js";
import type { FriendData } from "./friends-types.ts";
import { svgIcon } from "./friends-format.ts";
import { msg, t } from "../../core/i18n/i18n.ts";
import SORT_AZ_SVG from "../../assets/svg/sort-az.svg?raw";
import SORT_ZA_SVG from "../../assets/svg/sort-za.svg?raw";
import STAR_SVG from "../../assets/svg/star-lucide.svg?raw";
import WALLET_SVG from "../../assets/svg/wallet.svg?raw";
import EVAL_SVG from "../../assets/svg/eval.svg?raw";
import CLOCK_SVG from "../../assets/svg/clock.svg?raw";

/**
 * FRIENDS_SORT_MODE is synced, so a build receives modes it does not know:
 * "recent" (last connected) reaches the builds from before it. Such a build
 * sorts by level and keeps the stored value (loadInitialData in
 * friends-widget-state.ts); so must this one with a mode added later.
 */
export type SortMode = "name" | "level" | "wallet" | "correction" | "recent";
export type SortDir = "asc" | "desc";

export const SORT_MODES: SortMode[] = [
  "name",
  "level",
  "wallet",
  "correction",
  "recent",
];

/** Direction a mode starts in when its button is pressed for the first time. */
const SORT_DEFAULTS: Record<SortMode, SortDir> = {
  name: "asc",
  level: "desc",
  wallet: "desc",
  correction: "desc",
  recent: "desc",
};

/** The name sort has two icons, see sortIcon(). */
const SORT_ICONS: Record<Exclude<SortMode, "name">, string> = {
  level: STAR_SVG,
  wallet: WALLET_SVG,
  correction: EVAL_SVG,
  // the file has no fill of its own (the cluster map colours it in CSS)
  recent: CLOCK_SVG.replace("<svg", '<svg fill="currentColor"'),
};

/**
 * A mode's icon. The name sort shows its direction, A-Z or Z-A: A-Z while
 * another mode is active, since that is what pressing it gives.
 */
function sortIcon(mode: SortMode, active: boolean, dir: SortDir): string {
  if (mode !== "name") return SORT_ICONS[mode];
  return active && dir === "desc" ? SORT_ZA_SVG : SORT_AZ_SVG;
}

/** Marked with msg(), translated with t() where shown. Wallet stays Wallet. */
const SORT_LABELS: Record<SortMode, string> = {
  name: msg("Name"),
  level: msg("Level"),
  wallet: "Wallet",
  correction: msg("Evaluation"),
  recent: msg("Last connected"),
};

/** The tooltip of a sort button: its label, and the direction when active. */
function sortTip(mode: SortMode, active: boolean, dir: SortDir): string {
  const label = t(SORT_LABELS[mode]);
  if (!active) return label;
  return dir === "asc"
    ? t("{label} (ascending)", { label })
    : t("{label} (descending)", { label });
}

/**
 * When a friend was last connected: now for one who is online, else the last
 * time a load saw them online, null when none did. An online friend's own
 * stamp is not used: it is the load before this one, or nothing yet.
 */
function lastConnected(friend: FriendData): number | null {
  return friend.isOnline ? Infinity : (friend.lastOnlineTimestamp ?? null);
}

export function sortFriends(
  friends: FriendData[],
  mode: SortMode,
  dir: SortDir = "desc",
): FriendData[] {
  const sorted = [...friends];
  const dirMul = dir === "desc" ? 1 : -1;
  switch (mode) {
    case "name":
      sorted.sort(
        (a, b) => a.login.localeCompare(b.login) * (dir === "desc" ? -1 : 1),
      );
      break;
    case "level":
      sorted.sort((a, b) => (b.level - a.level) * dirMul);
      break;
    case "wallet":
      sorted.sort((a, b) => (b.wallet - a.wallet) * dirMul);
      break;
    case "correction":
      sorted.sort((a, b) => (b.correctionPoints - a.correctionPoints) * dirMul);
      break;
    case "recent":
      // Never seen online stays last in both directions. Friends who tie
      // (everyone online, everyone never seen) are in A-Z order.
      sorted.sort((a, b) => {
        const at = lastConnected(a);
        const bt = lastConnected(b);
        if (at === bt) return a.login.localeCompare(b.login);
        if (at === null) return 1;
        if (bt === null) return -1;
        return (bt - at) * dirMul;
      });
      break;
  }
  return sorted;
}

/** What the list shows: online friends only when the filter is on, sorted. */
export function visibleFriends(
  friends: FriendData[],
  onlineOnly: boolean,
  mode: SortMode,
  dir: SortDir,
): FriendData[] {
  const visible = onlineOnly ? friends.filter((f) => f.isOnline) : friends;
  return sortFriends(visible, mode, dir);
}

/** The header's button group: pressing the active mode flips its direction. */
export function renderSortControl(
  current: SortMode,
  dir: SortDir,
  primaryColor: string,
  primaryContent: string,
  onChange: (mode: SortMode, dir: SortDir) => void,
) {
  return html`
    <div class="join join-horizontal" data-tip="${t("Sort by")}">
      ${SORT_MODES.map(
        (m) => html`
          <button
            type="button"
            class="btn btn-sm join-item px-0 w-8"
            style="height:1.875rem;${current === m
              ? `background-color:${primaryColor};border-color:${primaryColor};color:${primaryContent};`
              : ""}"
            data-tip="${sortTip(m, current === m, dir)}"
            aria-label="${sortTip(m, current === m, dir)}"
            @click="${() =>
              onChange(
                m,
                current === m
                  ? dir === "asc"
                    ? "desc"
                    : "asc"
                  : SORT_DEFAULTS[m],
              )}"
          >
            <span
              class="w-4 h-4 flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
              >${unsafeHTML(svgIcon(sortIcon(m, current === m, dir)))}</span
            >
          </button>
        `,
      )}
    </div>
  `;
}
