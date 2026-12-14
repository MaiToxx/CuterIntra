/**
 * The friends widget's "Last connected" sort and the A-Z / Z-A icons of the
 * name sort (both from upstream Better Intra 1.11), plus what a build does
 * with a FRIENDS_SORT_MODE it does not know: the setting is synced, so the
 * builds from before "recent" receive it, and this one will receive the
 * modes added after it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "lit-html";
import {
  SORT_MODES,
  renderSortControl,
  sortFriends,
  visibleFriends,
  type SortDir,
  type SortMode,
} from "../src/features/friends/friends-sort.ts";
import { renderWidget } from "../src/features/friends/friends-panel.ts";
import type { WidgetState } from "../src/features/friends/friends-widget-state.ts";
import type { FriendData } from "../src/features/friends/friends-types.ts";
import { isValidStoredValue } from "../src/core/config/access.ts";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 14, 12);

function friend(login: string, extra: Partial<FriendData> = {}): FriendData {
  return {
    login,
    displayName: login,
    avatar: null,
    customAvatar: null,
    level: 5,
    grade: "Member",
    isOnline: false,
    lastSeen: null,
    poolLabel: null,
    wallet: 0,
    correctionPoints: 0,
    lastOnlineTimestamp: null,
    ...extra,
  };
}

/**
 * In the saved order, which is none of the sorted ones. The two online
 * friends carry what a real load gives them: the stamp of the load before
 * (old), or none at all (seen online for the first time).
 */
const FRIENDS: FriendData[] = [
  friend("never-b"),
  friend("hour", { lastOnlineTimestamp: NOW - HOUR }),
  friend("online-z", { isOnline: true, lastSeen: "e1r1p1" }),
  friend("month", { lastOnlineTimestamp: NOW - 30 * 24 * HOUR }),
  friend("never-a"),
  friend("online-a", {
    isOnline: true,
    lastSeen: "e1r1p2",
    lastOnlineTimestamp: NOW - 90 * 24 * HOUR,
  }),
  friend("day", { lastOnlineTimestamp: NOW - 24 * HOUR }),
];

const logins = (list: FriendData[]) => list.map((f) => f.login);

describe("friends sorted by last connected", () => {
  it("puts who is online first, then the most recently seen, then never seen", () => {
    expect(logins(sortFriends(FRIENDS, "recent", "desc"))).toEqual([
      "online-a",
      "online-z",
      "hour",
      "day",
      "month",
      "never-a",
      "never-b",
    ]);
  });

  it("is the default direction of sortFriends, like the other numeric modes", () => {
    expect(logins(sortFriends(FRIENDS, "recent"))).toEqual(
      logins(sortFriends(FRIENDS, "recent", "desc")),
    );
  });

  it("ascending: longest away first, online after them, never seen still last", () => {
    expect(logins(sortFriends(FRIENDS, "recent", "asc"))).toEqual([
      "month",
      "day",
      "hour",
      "online-a",
      "online-z",
      "never-a",
      "never-b",
    ]);
  });

  it("does not rank an online friend by the old stamp it carries", () => {
    // online-a's stamp is three months old, yet it is connected right now
    const sorted = logins(sortFriends(FRIENDS, "recent", "desc"));
    expect(sorted.indexOf("online-a")).toBeLessThan(sorted.indexOf("hour"));
    // and online-z, never stamped, is not sent down with the never seen
    expect(sorted.indexOf("online-z")).toBeLessThan(sorted.indexOf("hour"));
  });

  it("reads a row without the field (an old cached row) as never seen", () => {
    const old = friend("old-row");
    delete (old as Partial<FriendData>).lastOnlineTimestamp;
    const list = [old, friend("hour", { lastOnlineTimestamp: NOW - HOUR })];
    expect(logins(sortFriends(list, "recent", "desc"))).toEqual(["hour", "old-row"]);
    expect(logins(sortFriends(list, "recent", "asc"))).toEqual(["hour", "old-row"]);
  });

  it("returns a new list and leaves the one it was given alone", () => {
    const before = logins(FRIENDS);
    const sorted = sortFriends(FRIENDS, "recent", "desc");
    expect(sorted).not.toBe(FRIENDS);
    expect(logins(FRIENDS)).toEqual(before);
  });

  it("with the online filter, lists the online friends A-Z in both directions", () => {
    expect(logins(visibleFriends(FRIENDS, true, "recent", "desc"))).toEqual([
      "online-a",
      "online-z",
    ]);
    expect(logins(visibleFriends(FRIENDS, true, "recent", "asc"))).toEqual([
      "online-a",
      "online-z",
    ]);
  });

  it("leaves the four older modes as they were", () => {
    const list = [
      friend("bob", { level: 3, wallet: 50, correctionPoints: 1 }),
      friend("alice", { level: 9, wallet: 10, correctionPoints: 4 }),
      friend("carol", { level: 6, wallet: 90, correctionPoints: 2 }),
    ];
    expect(logins(sortFriends(list, "name", "asc"))).toEqual(["alice", "bob", "carol"]);
    expect(logins(sortFriends(list, "name", "desc"))).toEqual(["carol", "bob", "alice"]);
    expect(logins(sortFriends(list, "level", "desc"))).toEqual(["alice", "carol", "bob"]);
    expect(logins(sortFriends(list, "wallet", "desc"))).toEqual(["carol", "bob", "alice"]);
    expect(logins(sortFriends(list, "correction", "asc"))).toEqual(["bob", "carol", "alice"]);
  });
});

/** The sort bar with a controller as small as the widget's: store and redraw. */
function mountSortBar(mode: SortMode, dir: SortDir) {
  const host = document.createElement("div");
  const state = { mode, dir };
  const changes: [SortMode, SortDir][] = [];
  const draw = () =>
    render(
      renderSortControl(state.mode, state.dir, "rgb(1, 2, 3)", "rgb(4, 5, 6)", (m, d) => {
        changes.push([m, d]);
        state.mode = m;
        state.dir = d;
        draw();
      }),
      host,
    );
  draw();
  const buttons = () => [...host.querySelectorAll<HTMLButtonElement>("button")];
  const button = (label: string) => {
    const found = buttons().find((b) => b.getAttribute("aria-label")!.startsWith(label));
    if (!found) throw new Error(`no sort button "${label}"`);
    return found;
  };
  return { host, state, changes, buttons, button };
}

const asset = (name: string) =>
  readFileSync(resolve(import.meta.dirname, "../src/assets/svg", name), "utf8");
/** The path data of an icon: what tells one drawing from another. */
const pathsOf = (svg: string) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
const drawn = (b: HTMLButtonElement) =>
  [...b.querySelectorAll("svg path")].map((p) => p.getAttribute("d"));

describe("friends sort bar", () => {
  it("has a fifth button, Last connected, after the four older ones", () => {
    const bar = mountSortBar("level", "desc");
    expect(SORT_MODES).toEqual(["name", "level", "wallet", "correction", "recent"]);
    expect(bar.buttons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "Name",
      "Level (descending)",
      "Wallet",
      "Evaluation",
      "Last connected",
    ]);
  });

  it("names every icon-only button, with the same text as its tooltip", () => {
    for (const b of mountSortBar("recent", "desc").buttons()) {
      expect(b.textContent!.trim()).toBe("");
      expect(b.querySelectorAll("svg")).toHaveLength(1);
      expect(b.getAttribute("aria-label")).toBeTruthy();
      expect(b.getAttribute("aria-label")).toBe(b.getAttribute("data-tip"));
    }
  });

  it("Last connected starts most recent first, then flips at each press", () => {
    const bar = mountSortBar("level", "desc");
    bar.button("Last connected").click();
    expect(bar.changes.at(-1)).toEqual(["recent", "desc"]);
    expect(bar.button("Last connected").getAttribute("aria-label")).toBe(
      "Last connected (descending)",
    );
    expect(logins(sortFriends(FRIENDS, bar.state.mode, bar.state.dir))[0]).toBe("online-a");

    bar.button("Last connected").click();
    expect(bar.changes.at(-1)).toEqual(["recent", "asc"]);
    expect(bar.button("Last connected").getAttribute("aria-label")).toBe(
      "Last connected (ascending)",
    );
    expect(logins(sortFriends(FRIENDS, bar.state.mode, bar.state.dir))[0]).toBe("month");

    bar.button("Last connected").click();
    expect(bar.changes.at(-1)).toEqual(["recent", "desc"]);
  });

  it("only the active button carries the highlight colours", () => {
    const bar = mountSortBar("recent", "desc");
    const lit = bar.buttons().filter((b) => b.style.backgroundColor === "rgb(1, 2, 3)");
    expect(lit).toEqual([bar.button("Last connected")]);
    expect(lit[0].style.color).toBe("rgb(4, 5, 6)");
  });

  it("the name sort shows A-Z, and Z-A once it is reversed", () => {
    const az = pathsOf(asset("sort-az.svg"));
    const za = pathsOf(asset("sort-za.svg"));
    expect(az).not.toEqual(za);

    // another mode is active: the icon says what a press gives
    const bar = mountSortBar("recent", "asc");
    expect(drawn(bar.button("Name"))).toEqual(az);

    bar.button("Name").click();
    expect(bar.changes.at(-1)).toEqual(["name", "asc"]);
    expect(bar.button("Name").getAttribute("aria-label")).toBe("Name (ascending)");
    expect(drawn(bar.button("Name"))).toEqual(az);

    bar.button("Name").click();
    expect(bar.changes.at(-1)).toEqual(["name", "desc"]);
    expect(bar.button("Name").getAttribute("aria-label")).toBe("Name (descending)");
    expect(drawn(bar.button("Name"))).toEqual(za);

    bar.button("Name").click();
    expect(bar.changes.at(-1)).toEqual(["name", "asc"]);
    expect(drawn(bar.button("Name"))).toEqual(az);
  });

  it("the other icons do not change with the direction", () => {
    const desc = mountSortBar("recent", "desc");
    const asc = mountSortBar("recent", "asc");
    for (const label of ["Level", "Wallet", "Evaluation", "Last connected"]) {
      expect(drawn(asc.button(label))).toEqual(drawn(desc.button(label)));
    }
  });

  it("draws the clock in the button's colour (clock.svg has no fill of its own)", () => {
    // friends-sort.ts adds the fill with a text replace, which fails silently
    expect(asset("clock.svg")).toMatch(/^<svg /);
    expect(asset("clock.svg")).not.toContain("fill=");
    const svg = mountSortBar("level", "desc").button("Last connected").querySelector("svg")!;
    expect(svg.getAttribute("fill")).toBe("currentColor");
    expect(svg.getAttribute("width")).toBe("16");
    expect(drawn(mountSortBar("level", "desc").button("Last connected"))).toEqual(
      pathsOf(asset("clock.svg")),
    );
  });
});

function widgetState(over: Partial<WidgetState> = {}): WidgetState {
  const noop = () => {};
  return {
    open: true,
    loading: false,
    loadError: false,
    friends: FRIENDS,
    detailed: true,
    sortBy: "recent",
    sortDir: "desc",
    onlineOnly: false,
    addInput: "",
    addLoading: false,
    addError: "",
    addPending: null,
    missingLogins: [],
    addOpen: false,
    lastFetch: null,
    theme: "dark",
    needsReconnect: false,
    notConnected: false,
    deleteMode: false,
    selected: [],
    showCustomAvatars: false,
    onToggle: noop,
    onRefresh: noop,
    onSortChange: noop,
    onToggleOnline: noop,
    onDeleteMode: noop,
    onToggleSelect: noop,
    onConfirmDelete: noop,
    onCancelDelete: noop,
    onInputChange: noop,
    onAdd: noop,
    onRetryAdd: noop,
    onCancelAdd: noop,
    onRemoveMissing: noop,
    onToggleAdd: noop,
    onConnect: noop,
    onAvatarToggle: noop,
    ...over,
  };
}

describe("friends panel sorted by last connected", () => {
  const rows = (host: HTMLElement) =>
    [...host.querySelectorAll(".list-row .text-primary")].map((e) => e.textContent!.trim());

  it("lists the rows in that order, and reverses them from the header button", () => {
    const host = document.createElement("div");
    const state = widgetState();
    state.onSortChange = (mode, dir) => {
      state.sortBy = mode;
      state.sortDir = dir;
      render(renderWidget(state), host);
    };
    render(renderWidget(state), host);
    expect(rows(host)).toEqual(logins(sortFriends(FRIENDS, "recent", "desc")));
    expect(rows(host)[0]).toBe("online-a");

    host
      .querySelector<HTMLButtonElement>('.friends-header button[aria-label^="Last connected"]')!
      .click();
    expect([state.sortBy, state.sortDir]).toEqual(["recent", "asc"]);
    expect(rows(host)).toEqual(logins(sortFriends(FRIENDS, "recent", "asc")));
    expect(rows(host)[0]).toBe("month");
  });
});

describe("a FRIENDS_SORT_MODE this build does not know", () => {
  /** loadInitialData() of a widget mounted on what storage holds now. */
  async function initial() {
    vi.resetModules();
    const { loadInitialData } = await import("../src/features/friends/friends-widget-state.ts");
    return loadInitialData();
  }

  beforeEach(async () => {
    await chrome.storage.local.clear();
  });

  it("starts on Level, highest first, when nothing is stored", async () => {
    const data = await initial();
    expect([data.sortBy, data.sortDir]).toEqual(["level", "desc"]);
  });

  it("starts on Last connected when that is what is stored", async () => {
    await chrome.storage.local.set({ FRIENDS_SORT_MODE: "recent", FRIENDS_SORT_DIR: "asc" });
    const data = await initial();
    expect([data.sortBy, data.sortDir]).toEqual(["recent", "asc"]);
  });

  it("falls back to Level, keeps the direction, and leaves storage as it is", async () => {
    // what a cloud pull stores: the shape check lets any string through,
    // which is how "recent" itself reaches the builds from before it
    expect(isValidStoredValue("FRIENDS_SORT_MODE", "recent")).toBe(true);
    expect(isValidStoredValue("FRIENDS_SORT_MODE", "seat")).toBe(true);
    await chrome.storage.local.set({ FRIENDS_SORT_MODE: "seat", FRIENDS_SORT_DIR: "asc" });
    const data = await initial();
    expect([data.sortBy, data.sortDir]).toEqual(["level", "asc"]);
    // not rewritten: the next push sends the newer build's choice back
    expect((await chrome.storage.local.get("FRIENDS_SORT_MODE")).FRIENDS_SORT_MODE).toBe("seat");
  });

  it.each([[""], [42], [null], [["recent"]], [{ mode: "recent" }], ["RECENT"]])(
    "falls back to Level for a damaged value (%j)",
    async (stored) => {
      await chrome.storage.local.set({ FRIENDS_SORT_MODE: stored });
      expect((await initial()).sortBy).toBe("level");
    },
  );

  it("an unknown direction is descending", async () => {
    await chrome.storage.local.set({ FRIENDS_SORT_MODE: "recent", FRIENDS_SORT_DIR: "sideways" });
    const data = await initial();
    expect([data.sortBy, data.sortDir]).toEqual(["recent", "desc"]);
  });

  it("the sort and the bar themselves take an unknown mode without throwing", () => {
    const unknown = "seat" as SortMode;
    // no order to apply: the list comes back as saved
    expect(logins(sortFriends(FRIENDS, unknown, "asc"))).toEqual(logins(FRIENDS));
    const bar = mountSortBar(unknown, "asc");
    expect(bar.buttons()).toHaveLength(5);
    expect(bar.buttons().filter((b) => b.style.backgroundColor !== "")).toEqual([]);
    expect(bar.buttons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "Name",
      "Level",
      "Wallet",
      "Evaluation",
      "Last connected",
    ]);
  });
});
