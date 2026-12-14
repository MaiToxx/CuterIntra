/**
 * The cluster map's Active list has four filters, All / Seats / Wi-Fi /
 * Friends (from upstream Better Intra 1.12.0), where it had one "Wi-Fi only"
 * switch. A filter decides who is listed and counted; the search box narrows
 * that list further, friends still come first, and the switch an older build
 * saved (MAP_ACTIVE_WIFI) still opens the list on Wi-Fi.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { nothing } from "lit-html";

const config = vi.hoisted(() => ({ friends: [] as string[] }));

vi.mock("../src/core/styles/shared-styles.ts", () => ({
  sharedStylesLink: () => nothing,
  adoptSharedStyles: () => {},
}));
vi.mock("../src/core/theme/theme-manager.ts", () => ({
  getEffectiveTheme: async () => "dark",
  getIsLight: () => false,
  onThemeChange: () => () => {},
}));
vi.mock("../src/core/dom/resizable-dialog.ts", () => ({
  makeResizable: () => () => {},
}));
vi.mock("../src/core/config.ts", () => ({
  getConfig: async (key: string) => {
    if (key === "CLUSTERS_CAMPUS") return "48";
    if (key === "CLUSTERS_DEFAULT_ID") return "active";
    if (key === "CLUSTERS_SHOW_MARKERS") return false;
    if (key === "PROFILE_THEME_PRESET") return "dark";
    if (key === "FRIENDS_LIST") return config.friends;
    return undefined;
  },
}));
vi.mock("../src/features/clusters/clusters.data.ts", () => ({
  fetchCampusList: async () => ({ campuses: [{ id: "48", name: "Mulhouse" }] }),
  getClusterData: async () => ({ clusters: [{ id: "e1", name: "e1" }] }),
  getCampusExits: async () => undefined,
  hasMarkerDefinitions: () => false,
  SCREENS: {},
  CLUSTERS: [],
}));

const { openClusterDialog } = await import("../src/features/clusters/map-dialog.ts");
const { applyOccupancy } = await import("../src/features/clusters/map-dialog/occupancy.ts");
const { ACTIVE_SORT_DEFAULT, pickActiveUsers, setMapFriends } = await import(
  "../src/features/clusters/map-dialog/render.ts"
);
const { activeSearchTarget, loadActiveFilter, setActiveFilter, setActiveQuery, toggleActiveSort } =
  await import("../src/features/clusters/map-dialog/active-sort.ts");
const { ACTIVE_FILTERS } = await import("../src/features/clusters/map-dialog/context.ts");
const { setLang } = await import("../src/core/i18n/i18n.ts");

type DialogState = import("../src/features/clusters/map-dialog/context.ts").DialogState;
type ActiveFilter = import("../src/features/clusters/map-dialog/context.ts").ActiveFilter;
type OccupancyEntry = import("../src/features/clusters/map-dialog/render.ts").OccupancyEntry;

function state(filter: ActiveFilter = "all"): DialogState {
  const dialog = document.createElement("dialog");
  const host = document.createElement("div");
  dialog.appendChild(host);
  document.body.appendChild(dialog);
  const shadow = host.attachShadow({ mode: "open" });
  for (const id of ["map-area", "totals-badge", "active-search-status"]) {
    const el = document.createElement("div");
    el.id = id;
    shadow.appendChild(el);
  }
  const tab = document.createElement("button");
  tab.dataset.clusterId = "active";
  shadow.appendChild(tab);
  for (const key of ACTIVE_FILTERS) {
    const btn = document.createElement("button");
    btn.dataset.activeFilter = key;
    shadow.appendChild(btn);
  }
  return {
    shadow,
    dialog,
    tabsState: { wired: new WeakSet(), overflowing: false, resizeObserver: null },
    timers: { poll: null, clock: null, countdown: null },
    campusOptions: [{ id: "1", name: "Paris", timezone: "Europe/Paris" }],
    activeCampusId: "1",
    detectedCampus: "1",
    currentTheme: "dark",
    // e1 has a map; e2 is listed by the campus file but has none
    clusters: [
      { id: "e1", name: "e1", svg: "https://cdn.intra.42.fr/cluster/image/1/e1.svg" },
      { id: "e2", name: "e2" },
    ],
    activeCluster: { id: "active", name: "Active" },
    defaultId: "e1",
    campusExits: null,
    zoomLevel: 1,
    defaultZoomLevel: 1,
    showMarkers: false,
    seatPosCache: new Map(),
    svgViewBoxes: new Map(),
    parsedDocs: new Map(),
    loadId: 0,
    retryCount: 0,
    lastUpdated: Date.now(),
    occupancyCache: null,
    wifiUsers: [],
    seatedUsers: [],
    activeUsers: [],
    flashingSeat: null,
    activeSortMode: ACTIVE_SORT_DEFAULT.mode,
    activeNameDir: ACTIVE_SORT_DEFAULT.nameDir,
    activeSinceDir: ACTIVE_SORT_DEFAULT.sinceDir,
    activeFilter: filter,
    activeQuery: "",
  };
}

const entry = (login: string, host: string, hour: string): [string, OccupancyEntry] => [
  host,
  { host, login, cdn_uri: "", begin_at: `2026-09-24T${hour}:00:00Z`, end_at: null },
];

/** Three people on a seat, two on Wi-Fi; dave and zed are the friends. */
const occupancy = () =>
  new Map([
    entry("alice", "e1r1s1", "08"),
    entry("bob", "wifi-12ab", "09"),
    entry("carol", "e1r1s2", "07"),
    entry("dave", "wifi-77cd", "10"),
    entry("zed", "e2r3s4", "06"),
  ]);

/** What loadOccupancy() does with an answer of the 60 s poll. */
function poll(s: DialogState, answer: Map<string, OccupancyEntry>): void {
  s.occupancyCache = answer;
  applyOccupancy(s, answer);
}

function loaded(filter: ActiveFilter = "all"): DialogState {
  const s = state(filter);
  poll(s, occupancy());
  return s;
}

const mapArea = (s: DialogState) => s.shadow.getElementById("map-area")!;
/** The logins the list shows, without the friends' star. */
const shown = (s: DialogState) =>
  [...mapArea(s).querySelectorAll(".active-card-login")].map((el) =>
    el.textContent!.replace("★ ", ""),
  );
const starred = (s: DialogState) =>
  [...mapArea(s).querySelectorAll<HTMLElement>(".active-card[data-friend]")].map((card) =>
    card.querySelector(".active-card-login")!.textContent!.replace("★ ", ""),
  );
const pressed = (root: ShadowRoot) =>
  [...root.querySelectorAll<HTMLElement>("[data-active-filter]")]
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.dataset.activeFilter);

beforeEach(async () => {
  await chrome.storage.local.clear();
  document.body.replaceChildren();
  config.friends = [];
  // the list is case-blind, as FRIENDS_LIST is typed by hand
  setMapFriends(["Dave", "zed"]);
});

afterEach(() => {
  setMapFriends([]);
});

describe("each filter of the Active list", () => {
  it("All lists everyone, friends first", () => {
    const s = loaded("all");
    expect(shown(s)).toEqual(["dave", "zed", "alice", "bob", "carol"]);
    expect(starred(s)).toEqual(["dave", "zed"]);
  });

  it("Seats lists the people on a seat, mapped or not, friends first", () => {
    const s = loaded("seats");
    expect(shown(s)).toEqual(["zed", "alice", "carol"]);
    expect(mapArea(s).textContent).not.toContain("Wi-Fi");
  });

  it("Wi-Fi lists the people on Wi-Fi, friends first", () => {
    const s = loaded("wifi");
    expect(shown(s)).toEqual(["dave", "bob"]);
    expect([...mapArea(s).querySelectorAll(".seat-chip")].map((c) => c.textContent)).toEqual([
      "Wi-Fi",
      "Wi-Fi",
    ]);
  });

  it("Friends lists the friends, on a seat or on Wi-Fi", () => {
    const s = loaded("friends");
    expect(shown(s)).toEqual(["dave", "zed"]);
    expect(starred(s)).toEqual(["dave", "zed"]);
  });

  it("keeps friends first under every sort", () => {
    const s = loaded("all");
    toggleActiveSort(s, "name"); // Z → A
    expect(shown(s)).toEqual(["zed", "dave", "carol", "bob", "alice"]);
    toggleActiveSort(s, "since"); // newest first
    expect(shown(s)).toEqual(["dave", "zed", "bob", "alice", "carol"]);
    setActiveFilter(s, "seats");
    expect(shown(s)).toEqual(["zed", "alice", "carol"]);
    toggleActiveSort(s, "since"); // oldest first
    expect(shown(s)).toEqual(["zed", "carol", "alice"]);
  });

  it("an unknown filter lists everyone", () => {
    const s = loaded();
    s.activeFilter = "nope" as ActiveFilter;
    expect(pickActiveUsers(s)).toHaveLength(5);
  });
});

describe("choosing a filter", () => {
  it("redraws the list, the tab's count and the active badge at once", () => {
    const s = loaded();
    const badge = s.shadow.getElementById("totals-badge")!;
    const tab = s.shadow.querySelector("[data-cluster-id='active']")!;
    expect(badge.textContent).toBe("5 active");
    setActiveFilter(s, "seats");
    expect(shown(s)).toEqual(["zed", "alice", "carol"]);
    expect(badge.textContent).toBe("3 active");
    expect(tab.textContent).toBe("ACTIVE3");
    setActiveFilter(s, "all");
    expect(badge.textContent).toBe("5 active");
    expect(tab.textContent).toBe("ACTIVE5");
  });

  it("presses its button and releases the others", () => {
    const s = loaded();
    setActiveFilter(s, "friends");
    expect(pressed(s.shadow)).toEqual(["friends"]);
    setActiveFilter(s, "wifi");
    expect(pressed(s.shadow)).toEqual(["wifi"]);
  });

  it("is saved, and survives the 60 s poll", async () => {
    const s = loaded();
    setActiveFilter(s, "wifi");
    expect(await chrome.storage.local.get(["MAP_ACTIVE_FILTER", "MAP_ACTIVE_WIFI"])).toEqual({
      MAP_ACTIVE_FILTER: "wifi",
      MAP_ACTIVE_WIFI: undefined,
    });
    poll(s, new Map([...occupancy(), entry("erin", "wifi-99ef", "11")]));
    expect(shown(s)).toEqual(["dave", "bob", "erin"]);
    expect(pressed(s.shadow)).toEqual(["wifi"]);
  });

  it("does nothing when it is the one already shown", () => {
    const s = loaded("seats");
    const before = mapArea(s).firstElementChild;
    vi.mocked(chrome.storage.local.set).mockClear();
    setActiveFilter(s, "seats");
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    expect(mapArea(s).firstElementChild).toBe(before);
  });

  it("keeps the Active tab when it leaves nobody, and says why", () => {
    setMapFriends([]);
    const s = loaded();
    setActiveFilter(s, "friends");
    expect(s.activeUsers).toEqual([]);
    expect(s.clusters.some((c) => c.id === "active")).toBe(true);
    expect(mapArea(s).textContent).toBe("No friends online");
    poll(s, new Map([entry("bob", "wifi-12ab", "09")]));
    setActiveFilter(s, "seats");
    expect(mapArea(s).textContent).toBe("No one on a seat right now");
    poll(s, new Map([entry("alice", "e1r1s1", "08")]));
    setActiveFilter(s, "wifi");
    expect(mapArea(s).textContent).toBe("No one on Wi-Fi right now");
    expect(s.clusters.some((c) => c.id === "active")).toBe(true);
  });

  it("names the filter before the first occupancy arrived too", () => {
    const s = state();
    setActiveFilter(s, "seats");
    expect(mapArea(s).textContent).toBe("No one on a seat right now");
    setActiveFilter(s, "all");
    expect(mapArea(s).textContent).toBe("No one connected");
  });
});

describe("the search box and the filter together", () => {
  it("searches among the people the filter keeps", () => {
    const s = loaded("seats");
    setActiveQuery(s, "A");
    expect(shown(s)).toEqual(["alice", "carol"]);
    // dave has an "a" too, on Wi-Fi
    setActiveFilter(s, "all");
    expect(shown(s)).toEqual(["dave", "alice", "carol"]);
  });

  it("keeps the search when the filter changes, friends still first", () => {
    const s = loaded();
    setActiveQuery(s, "e");
    expect(shown(s)).toEqual(["dave", "zed", "alice"]);
    setActiveFilter(s, "wifi");
    expect(shown(s)).toEqual(["dave"]);
    setActiveFilter(s, "seats");
    expect(shown(s)).toEqual(["zed", "alice"]);
    expect(s.shadow.getElementById("active-search-status")!.textContent).toBe("2 matches");
    // the tab and the badge count the filter's people, not the search's
    expect(s.shadow.getElementById("totals-badge")!.textContent).toBe("3 active");
    setActiveQuery(s, "");
    expect(shown(s)).toEqual(["zed", "alice", "carol"]);
  });

  it("tells a search without a match from a filter that leaves nobody", () => {
    const s = loaded("wifi");
    setActiveQuery(s, "alice"); // on a seat
    expect(mapArea(s).textContent).toBe("No login matches “alice”");
    setMapFriends([]);
    setActiveFilter(s, "friends");
    expect(mapArea(s).textContent).toBe("No friends online");
  });

  it("Enter opens the single match of the filtered list only", () => {
    const s = loaded("seats");
    setActiveQuery(s, "alice");
    expect(activeSearchTarget(s)).toBe("e1r1s1");
    setActiveFilter(s, "wifi");
    expect(activeSearchTarget(s)).toBeNull();
    setActiveFilter(s, "friends");
    setActiveQuery(s, "zed"); // a friend on a seat that is on no map
    expect(activeSearchTarget(s)).toBeNull();
  });
});

describe("the saved filter", () => {
  it("is All until one is chosen", async () => {
    expect(await loadActiveFilter()).toBe("all");
  });

  it("is the one chosen last", async () => {
    for (const filter of ACTIVE_FILTERS) {
      await chrome.storage.local.set({ MAP_ACTIVE_FILTER: filter });
      expect(await loadActiveFilter()).toBe(filter);
    }
  });

  it("is Wi-Fi for someone who left the older Wi-Fi only switch on", async () => {
    await chrome.storage.local.set({ MAP_ACTIVE_WIFI: true });
    expect(await loadActiveFilter()).toBe("wifi");
    await chrome.storage.local.set({ MAP_ACTIVE_WIFI: false });
    expect(await loadActiveFilter()).toBe("all");
  });

  it("lets a choice made since win over the older switch", async () => {
    await chrome.storage.local.set({ MAP_ACTIVE_WIFI: true, MAP_ACTIVE_FILTER: "all" });
    expect(await loadActiveFilter()).toBe("all");
  });

  it("ignores a value it does not know", async () => {
    await chrome.storage.local.set({ MAP_ACTIVE_FILTER: "everyone", MAP_ACTIVE_WIFI: "yes" });
    expect(await loadActiveFilter()).toBe("all");
    await chrome.storage.local.set({ MAP_ACTIVE_FILTER: 3, MAP_ACTIVE_WIFI: true });
    expect(await loadActiveFilter()).toBe("wifi");
  });
});

describe("the filter buttons in the map dialog", () => {
  const since = "2026-09-24T08:00:00Z";
  const OCCUPANCY = {
    1: { host: "e1r1s1", login: "alice", cdn_uri: "", begin_at: since, end_at: null },
    2: { host: "wifi-12ab", login: "bob", cdn_uri: "", begin_at: since, end_at: null },
    3: { host: "e1r1s2", login: "carol", cdn_uri: "", begin_at: since, end_at: null },
  };
  const SVG_URL = "https://cdn.intra.42.fr/cluster/image/1/e1.svg";
  const MAP_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect id="e1r1s1" x="0" y="0" width="10" height="10"/><rect id="e1r1s2" x="20" y="0" width="10" height="10"/></svg>';
  const CAMPUS_PAGE = `<div class="tab-pane" id="cluster-e1"><div class="map-container" data-image="${SVG_URL}"></div></div>`;

  let shadowRoots: ShadowRoot[] = [];
  const realAttach = Element.prototype.attachShadow;

  beforeEach(() => {
    config.friends = ["carol"];
    shadowRoots = [];
    // The dialog's root is closed: keep a handle to look inside it.
    Element.prototype.attachShadow = function (init) {
      const root = realAttach.call(this, init);
      shadowRoots.push(root);
      return root;
    };
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    Element.prototype.scrollIntoView ??= () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      window.setTimeout(() => cb(0), 0),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/campus/48/clusters.json")) return Response.json(OCCUPANCY);
        if (url.includes("/campus/48/clusters")) return new Response(CAMPUS_PAGE);
        if (url.includes("/api/v1/cluster/svg")) return new Response(MAP_SVG);
        return new Response("", { status: 404 });
      }),
    );
  });

  afterEach(() => {
    document.getElementById("cluster-map-dialog")?.remove();
    Element.prototype.attachShadow = realAttach;
    vi.unstubAllGlobals();
    setLang("en");
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
  }

  async function open() {
    void openClusterDialog();
    await settle();
    const shadow = shadowRoots.find((r) => r.getElementById("map-area"))!;
    const group = shadow.getElementById("active-filter")!;
    const buttons = [...group.querySelectorAll<HTMLButtonElement>("button")];
    const button = (filter: ActiveFilter) => buttons.find((b) => b.dataset.activeFilter === filter)!;
    const logins = () =>
      [...shadow.querySelectorAll(".active-card-login")].map((el) => el.textContent);
    return { shadow, group, buttons, button, logins };
  }

  it("are four named buttons in a named group, the active one pressed", async () => {
    const { shadow, group, buttons, logins } = await open();
    expect(group.getAttribute("role")).toBe("group");
    expect(group.getAttribute("aria-label")).toBe("Show");
    expect(group.closest("#active-sort")).not.toBeNull();
    expect(buttons.map((b) => b.textContent)).toEqual(["All", "Seats", "Wi-Fi", "Friends"]);
    expect(buttons.every((b) => b.type === "button")).toBe(true);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
      "false",
    ]);
    expect(logins()).toEqual(["★ carol", "alice", "bob"]);
    // the old single switch is gone
    expect(shadow.getElementById("active-wifi-toggle")).toBeNull();
  });

  it("filter the list on a click, with the search box still applied", async () => {
    const { shadow, button, logins } = await open();
    button("seats").click();
    expect(pressed(shadow)).toEqual(["seats"]);
    expect(logins()).toEqual(["★ carol", "alice"]);
    button("wifi").click();
    expect(logins()).toEqual(["bob"]);
    button("friends").click();
    expect(logins()).toEqual(["★ carol"]);

    const box = shadow.getElementById("active-search") as HTMLInputElement;
    box.value = "ali";
    box.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    expect(shadow.getElementById("map-area")!.textContent).toBe("No login matches “ali”");
    button("all").click();
    expect(logins()).toEqual(["alice"]);
    expect(box.value).toBe("ali");
    expect(pressed(shadow)).toEqual(["all"]);
    expect((await chrome.storage.local.get("MAP_ACTIVE_FILTER")).MAP_ACTIVE_FILTER).toBe("all");
  });

  it("open on the filter chosen last time", async () => {
    await chrome.storage.local.set({ MAP_ACTIVE_FILTER: "seats" });
    const { shadow, logins } = await open();
    expect(pressed(shadow)).toEqual(["seats"]);
    expect(logins()).toEqual(["★ carol", "alice"]);
  });

  it("open on Wi-Fi for someone who had the older Wi-Fi only switch on", async () => {
    await chrome.storage.local.set({ MAP_ACTIVE_WIFI: true });
    const { shadow, logins } = await open();
    expect(pressed(shadow)).toEqual(["wifi"]);
    expect(logins()).toEqual(["bob"]);
  });

  it("are in French in French", async () => {
    setLang("fr");
    config.friends = [];
    const { group, buttons, button, shadow } = await open();
    expect(group.getAttribute("aria-label")).toBe("Afficher");
    expect(buttons.map((b) => b.textContent)).toEqual(["Tous", "Postes", "Wi-Fi", "Amis"]);
    button("friends").click();
    expect(shadow.getElementById("map-area")!.textContent).toBe("Aucun ami en ligne");
  });
});
