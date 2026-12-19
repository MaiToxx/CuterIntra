/**
 * The review of a settings conflict, from the refused push to the storage:
 *  - the dialog (src/features/account/sync-conflict-dialog.ts): the settings
 *    that differ under their hub names, three explicit buttons, Cancel by
 *    default, usable from the keyboard;
 *  - what account.ts does around it: a browser without a copy of the last
 *    sync behaves as before (Pull or Push anyway, now with the list), one
 *    with it merges what only one side changed and asks only about the rest;
 *  - the two storage keys the sync keeps (sync-store.ts): the copy of the
 *    last sync and the backup made before a pull, never pushed, never
 *    exported, gone with the session.
 *
 * The worker is played by `cloud` below, with the real one's rules: a POST
 * naming a revision older than the stored one is a 409 and writes nothing,
 * a POST merges its keys into the record, a no-op keeps the revision.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";

vi.mock("../src/core/crypto.ts", () => ({
  hashLogin: vi.fn(async (login: string) => `hashed-${login}`),
}));
const restoreQuestion = vi.hoisted(() => ({ answer: vi.fn(async () => false) }));
vi.mock("../src/core/dom/confirm-dialog.ts", () => ({
  showConfirmDialog: restoreQuestion.answer,
}));
vi.mock("../src/core/intra/intrapy.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core/intra/intrapy.ts")>()),
  waitForIntrapyToken: async () => "Bearer intra-jwt",
  getStoredIntrapyToken: () => null,
  isJwtExpired: () => false,
}));

import { render } from "lit-html";
import { CLOUD_SYNC_KEYS, CONFIG_DEFAULT } from "../src/core/config.ts";
import { setLang } from "../src/core/i18n/i18n.ts";
import {
  PUSH_FAILURE_KEY,
  diffWithCloud,
  getPushFailure,
  logoutCloud,
  maybePromptRestore,
  pullSettings,
  pushPartial,
  pushSettings,
  syncToCloud,
  wipeAllCloudData,
  type CloudDiff,
} from "../src/features/account/account.ts";
import { createHandlers } from "../src/features/account/handlers.ts";
import {
  REVIEW_SYNC_MESSAGE,
  answerPopupMessage,
} from "../src/features/account/popup-bridge.ts";
import { createInitialState } from "../src/features/account/state.ts";
import {
  conflictRows,
  reviewCloudConflict,
  settingName,
  showSyncConflictDialog,
} from "../src/features/account/sync-conflict-dialog.ts";
import {
  PULL_BACKUP_KEY,
  SYNC_BASE_KEY,
  pullBackupAt,
  undoLastPull,
} from "../src/features/account/sync-store.ts";
import { exportableSettings } from "../src/features/hub/backup.ts";
import { renderAction, undoPull } from "../src/features/hub/controls/actions.ts";
import { HUB_SETTING_DEFS } from "../src/features/hub/hubSettings.data.ts";

// ---------------------------------------------------------------------------
// the worker
// ---------------------------------------------------------------------------

type Call = { method: string; search: string; body: any };
const calls: Call[] = [];
const cloud = { settings: {} as Record<string, unknown>, rev: 0 };
/** No answer from the server, for the requests of these methods. */
let down: string[] = [];
/** Runs once, when the next GET is answered: another browser pushing meanwhile. */
let afterNextGet: (() => void) | null = null;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function worker(call: Call): Response {
  if (call.method === "GET") {
    const meta = { activeSessions: 1, discordId: null, rev: cloud.rev };
    const answer = call.search.includes("fields=meta")
      ? json(meta)
      : json({ settings: cloud.settings, ...meta });
    afterNextGet?.();
    afterNextGet = null;
    return answer;
  }
  if (call.method === "POST") {
    const { settings, baseRev } = call.body as { settings: Record<string, unknown>; baseRev?: number };
    if (typeof baseRev === "number" && cloud.rev > baseRev) {
      return json({ error: "conflict", message: "Settings changed in another browser", rev: cloud.rev }, 409);
    }
    const next = { ...cloud.settings, ...settings };
    if (JSON.stringify(next) !== JSON.stringify(cloud.settings)) {
      cloud.settings = next;
      cloud.rev += 1;
    }
    return typeof baseRev === "number" ? json({ ok: true, rev: cloud.rev }) : new Response("Saved");
  }
  return new Response("Session removed");
}

/** Another browser pushes these settings: the cloud copy moves on. */
function otherBrowserPushes(settings: Record<string, unknown>) {
  cloud.settings = { ...cloud.settings, ...settings };
  cloud.rev += 10;
}

const posts = () => calls.filter((c) => c.method === "POST");
const gets = () => calls.filter((c) => c.method === "GET");
const stored = async (key: string) => (await chrome.storage.local.get(key))[key];
const edit = (settings: Record<string, unknown>) => chrome.storage.local.set(settings);

/** This browser and the cloud hold the same settings, and this browser knows it. */
async function synced(settings: Record<string, unknown> = {}) {
  await edit(settings);
  await expect(pushSettings()).resolves.toBe("ok");
  calls.length = 0;
}

// ---------------------------------------------------------------------------
// the dialog
// ---------------------------------------------------------------------------

const box = () => document.getElementById("ft-sync-conflict") as HTMLDialogElement | null;
const root = () => box()!.firstElementChild!.shadowRoot!;
const button = (choice: "pull" | "push" | "cancel") =>
  root().querySelector<HTMLButtonElement>(`[data-choice="${choice}"]`)!;
const text = (el: Element) => el.textContent!.replace(/\s+/g, " ").trim();
const listed = () => [...root().querySelectorAll("li")].map(text);
const opened = () => vi.waitFor(() => expect(box()?.hasAttribute("open")).toBe(true));

/** A diff as diffWithCloud() gives it, for the dialog alone. */
function diffOf(
  conflicts: Record<string, [local: unknown, cloud: unknown]>,
  hasBase = false,
): CloudDiff {
  const local: Record<string, unknown> = {};
  const theirs: Record<string, unknown> = {};
  for (const [key, [mine, other]] of Object.entries(conflicts)) {
    local[key] = mine;
    theirs[key] = other;
  }
  return {
    cloud: theirs,
    rev: 5,
    local,
    hasBase,
    merge: { take: [], keep: [], conflicts: Object.keys(conflicts) },
  };
}

const reload = vi.fn();
const realLocation = window.location;

beforeAll(() => {
  // jsdom has <dialog> but neither showModal() nor close()
  const proto = HTMLDialogElement.prototype as unknown as { showModal: () => void; close: () => void };
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(async () => {
  calls.length = 0;
  cloud.settings = {};
  cloud.rev = 0;
  down = [];
  afterNextGet = null;
  reload.mockClear();
  restoreQuestion.answer.mockReset();
  restoreQuestion.answer.mockResolvedValue(false);
  box()?.remove();
  setLang("en");
  await chrome.storage.local.clear();
  await chrome.storage.local.set({ CLOUD_TOKEN: "sess", CLOUD_LOGIN: "alice" });
  (globalThis as any).chrome.tabs = { query: vi.fn(async () => []), sendMessage: vi.fn() };
  (globalThis as any).fetch = vi.fn(async (raw: string, init: RequestInit = {}) => {
    const url = new URL(raw);
    const call: Call = {
      method: init.method ?? "GET",
      search: url.search,
      body: typeof init.body === "string" ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    if (down.includes(call.method)) throw new TypeError("Failed to fetch");
    return worker(call);
  });
  Object.defineProperty(window, "location", {
    value: { href: realLocation.href, hostname: "profile-v3.intra.42.fr", protocol: "https:", reload },
    configurable: true,
  });
});

afterEach(() => {
  Object.defineProperty(window, "location", { value: realLocation, configurable: true });
});

describe("the name of a setting", () => {
  it("is the label of its hub card, with the tab it is on", () => {
    expect(settingName("LOGTIME_GOAL_HOURS")).toMatchObject({ label: "Monthly goal", tab: "Logtime" });
    expect(settingName("CUSTOM_CSS")).toMatchObject({ label: "Custom CSS", tab: "Customize" });
    expect(settingName("PROFILE_MARKS_SORT_ORDER")).toMatchObject({
      label: "Marks sort order",
      tab: "Profile",
    });
  });

  it("is the label of its switch for a feature of the Extras tab, sub-switches included", () => {
    expect(settingName("PROFILE_SHOW_ROULETTE")).toMatchObject({ label: "Thursday Roulette", tab: "Extras" });
    expect(settingName("PROFILE_SHOW_ROULETTE_HISTORY")).toMatchObject({
      label: "Show roulette history",
      tab: "Extras",
    });
    expect(settingName("SHOW_FRIENDS_WIDGET")).toMatchObject({ label: "Friends widget" });
  });

  it("is the tab's name for a card without a label, the panel's for what a panel edits", () => {
    expect(settingName("SHORTCUTS_LINKS")).toEqual({ label: "Shortcuts", tab: "" });
    expect(settingName("FRIENDS_LIST").label).toBe("Friends list");
    expect(settingName("ACTIVE_SCRIPTS").label).toBe("Enabled features");
    expect(settingName("CUSTOM_PRESETS").label).toBe("Presets & sharing");
    expect(settingName("CUSTOM_CARDS").label).toBe("Per-card colours");
    expect(settingName("PROFILE_BANNER_URL").label).toBe("Avatar, banner and background");
    expect(settingName("PROFILE_IMAGE_HISTORY").label).toBe("Avatar, banner and background");
    expect(settingName("CALENDAR_SYNC_TOKEN").label).toBe("Calendar Sync");
    expect(settingName("LOGTIME_CALENDAR_VIEW").label).toBe("Other settings");
  });

  it("is never the raw key, for any synced setting", () => {
    const raw = CLOUD_SYNC_KEYS.filter((key) => {
      const { label } = settingName(key);
      return !label || label === key || /^[A-Z0-9_]+$/.test(label);
    });
    expect(raw).toEqual([]);
  });

  it("the panel names taken from the hub are still labels of the hub", () => {
    // a card renamed in the hub must be renamed in the dialog's list too
    const labels = new Set(Object.values(HUB_SETTING_DEFS).flatMap((defs) => defs.map((d) => d.label)));
    for (const key of ["CUSTOM_PRESETS", "CUSTOM_CARDS", "CALENDAR_SYNC_TOKEN"]) {
      expect(labels.has(settingName(key).label), key).toBe(true);
    }
  });
});

describe("the rows of the list", () => {
  it("say both values when a row is one setting with values short enough to read", () => {
    const rows = conflictRows(
      diffOf({
        LOGTIME_GOAL_HOURS: [150, 160],
        LOGTIME_SHOW_GOAL: [true, false],
        PROFILE_MARKS_SORT_ORDER: ["newest_first", "oldest_first"],
        FRIENDS_LIST: [["bob"], ["bob", "eve", "dan"]],
        PROFILE_PUB_BIO: ["", "hello"],
        CUSTOM_CSS: ["a".repeat(31), "b"],
      }),
    );
    expect(rows.map((r) => [r.label, r.tab, r.values])).toEqual([
      ["Monthly goal", "Logtime", "This browser: 150, cloud: 160"],
      ["Show goal", "Logtime", "This browser: ON, cloud: OFF"],
      // a choice by the label the hub shows for it, not by its stored value
      ["Marks sort order", "Profile", "This browser: Newest first, cloud: Oldest first"],
      ["Friends list", "", "This browser: 1 item, cloud: 3 items"],
      ["Bio", "Profile", "This browser: Empty, cloud: hello"],
      ["Custom CSS", "Customize", `This browser: ${"a".repeat(30)}…, cloud: b`],
    ]);
  });

  it("make one row, without values, of the settings that share a name", () => {
    const rows = conflictRows(
      diffOf({
        PROFILE_IMAGE_URL: ["https://a/1.png", "https://a/2.png"],
        PROFILE_BANNER_MODE: ["fill", "fit"],
        PROFILE_IMAGE_HISTORY: [["https://a/1.png"], ["https://a/2.png"]],
        LOGTIME_GOAL_HOURS: [1, 2],
      }),
    );
    expect(rows).toEqual([
      { label: "Avatar, banner and background", tab: "", values: "" },
      { label: "Monthly goal", tab: "Logtime", values: "This browser: 1, cloud: 2" },
    ]);
  });

  it("say no value for what does not read in a line (an object)", () => {
    expect(conflictRows(diffOf({ CUSTOM_CARDS: [{ a: 1 }, { a: 2 }] }))).toEqual([
      { label: "Per-card colours", tab: "", values: "" },
    ]);
  });

  it("never show a link or a token: a text only for a setting with a card in the hub", () => {
    const rows = conflictRows(
      diffOf({
        CALENDAR_SYNC_TOKEN: ["tok-mine", "tok-theirs"],
        PROFILE_IMAGE_URL: ["https://a/1.png", "https://a/2.png"],
      }),
    );
    expect(rows).toEqual([
      { label: "Calendar Sync", tab: "", values: "" },
      { label: "Avatar, banner and background", tab: "", values: "" },
    ]);
  });

  it("are in French when Cuter Intra is", () => {
    setLang("fr");
    const [row] = conflictRows(diffOf({ LOGTIME_SHOW_GOAL: [true, false] }));
    expect(row.label).not.toBe("Show goal");
    expect(row.values).toBe("Ce navigateur : OUI, cloud : NON");
  });
});

describe("the dialog", () => {
  const two = () => diffOf({ LOGTIME_GOAL_HOURS: [150, 160], FRIENDS_LIST: [["bob"], ["eve"]] });

  it("lists the settings by name, never by key, and says what the buttons do", async () => {
    const answer = showSyncConflictDialog(two());
    await opened();
    expect(box()!.getAttribute("aria-label")).toBe("Settings changed in two places");
    expect(text(root().querySelector("h2")!)).toBe("Settings changed in two places");
    expect(listed()).toEqual([
      "Monthly goal Logtime This browser: 150, cloud: 160",
      "Friends list This browser: 1 item, cloud: 1 item",
    ]);
    const all = text(root().querySelector("[data-theme]")!);
    expect(all).not.toMatch(/LOGTIME_GOAL_HOURS|FRIENDS_LIST/);
    expect(all).toContain("Different on this browser and in your cloud copy:");
    expect(all).toContain("Pull replaces this browser's settings with the cloud copy");
    expect(all).toContain("Undo last pull");
    button("cancel").click();
    await expect(answer).resolves.toBe("cancel");
  });

  it("with a copy of the last sync, says that only these were changed on both sides", async () => {
    const answer = showSyncConflictDialog(diffOf({ LOGTIME_GOAL_HOURS: [150, 160] }, true));
    await opened();
    const all = text(root().querySelector("[data-theme]")!);
    expect(all).toContain("Changed on this browser and on another one since the last sync:");
    expect(all).toContain("The settings changed on one side only are merged either way.");
    box()!.close();
    await answer;
  });

  it("offers three real buttons, Cancel first and focused: nothing destructive by default", async () => {
    const answer = showSyncConflictDialog(two());
    await opened();
    const buttons = [...root().querySelectorAll("button")];
    expect(buttons.map(text)).toEqual(["Cancel", "Push anyway", "Pull"]);
    // <button type="button">: in the tab order, Enter and Space activate them
    expect(buttons.every((b) => b.tagName === "BUTTON" && b.type === "button" && !b.disabled)).toBe(true);
    expect(buttons.every((b) => b.tabIndex === 0)).toBe(true);
    expect(root().activeElement).toBe(button("cancel"));
    // no emoji, no icon standing for a word
    expect(buttons.map(text).join("")).toMatch(/^[A-Za-z ]+$/);
    // the list scrolls when it is long: it can take the focus, under a name
    const list = root().querySelector("ul")!;
    expect(list.tabIndex).toBe(0);
    expect(root().getElementById(list.getAttribute("aria-labelledby")!)).not.toBeNull();
    button("cancel").click();
    await answer;
  });

  it("answers with the button clicked, and leaves the page", async () => {
    for (const choice of ["pull", "push", "cancel"] as const) {
      const answer = showSyncConflictDialog(two());
      await opened();
      button(choice).click();
      await expect(answer).resolves.toBe(choice);
      expect(box()).toBeNull();
    }
  });

  it("Escape and a click outside the box are Cancel; a click inside is nothing", async () => {
    let answer = showSyncConflictDialog(two());
    await opened();
    // what Escape does to a modal dialog
    box()!.close();
    await expect(answer).resolves.toBe("cancel");

    answer = showSyncConflictDialog(two());
    await opened();
    let settled = false;
    void answer.then(() => (settled = true));
    root().querySelector("ul")!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(false);
    box()!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect(answer).resolves.toBe("cancel");
  });

  it("a second review closes the first as cancelled instead of leaving it unanswered", async () => {
    const first = showSyncConflictDialog(two());
    await opened();
    const second = showSyncConflictDialog(diffOf({ LOGTIME_GOAL_HOURS: [1, 2] }));
    await expect(first).resolves.toBe("cancel");
    await vi.waitFor(() => expect(listed()).toHaveLength(1));
    button("pull").click();
    await expect(second).resolves.toBe("pull");
  });
});

describe("a refused push on a browser with no copy of the last sync (every install updating)", () => {
  /** This browser knows revision 1; another one pushed since. */
  async function inConflict() {
    cloud.settings = { LOGTIME_GOAL_HOURS: 140, FRIENDS_LIST: ["bob"] };
    cloud.rev = 1;
    await edit({ CLOUD_SETTINGS_REV: 1, LOGTIME_GOAL_HOURS: 150, PROFILE_PUB_BIO: "mine" });
    otherBrowserPushes({ LOGTIME_GOAL_HOURS: 160, FRIENDS_LIST: ["bob", "eve"] });
  }

  it("is refused as before: one POST, no other request, nothing written anywhere", async () => {
    await inConflict();
    const before = JSON.stringify(cloud);
    await expect(pushSettings()).resolves.toBe("conflict");
    expect(calls.map((c) => c.method)).toEqual(["POST"]);
    expect(JSON.stringify(cloud)).toBe(before);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("CLOUD_SETTINGS_REV")).toBe(1);
    expect(await stored(SYNC_BASE_KEY)).toBeUndefined();
    await expect(getPushFailure()).resolves.toMatchObject({ reason: "conflict" });
    // and the automatic pushes wait for the student, as before
    await expect(syncToCloud()).resolves.toBe(false);
    expect(posts()).toHaveLength(1);
  });

  it("the review lists every setting that differs; Cancel writes nothing on either side", async () => {
    await inConflict();
    await pushSettings();
    calls.length = 0;
    const before = JSON.stringify(cloud);
    const result = reviewCloudConflict();
    await opened();
    expect(listed()).toEqual([
      "Monthly goal Logtime This browser: 150, cloud: 160",
      "Friends list This browser: 0 items, cloud: 2 items",
    ]);
    // the cloud does not hold the bio: a pull leaves it, a push adds it, no difference to list
    expect(listed().join()).not.toMatch(/Bio/);
    button("cancel").click();
    await expect(result).resolves.toBe("cancelled");
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
    expect(JSON.stringify(cloud)).toBe(before);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("FRIENDS_LIST")).toBeUndefined();
    expect(await stored("CLOUD_SETTINGS_REV")).toBe(1);
    expect(await stored(PULL_BACKUP_KEY)).toBeUndefined();
    await expect(getPushFailure()).resolves.toMatchObject({ reason: "conflict" });
  });

  it("Pull does what Pull did: the cloud copy replaces this browser's, nothing is pushed", async () => {
    await inConflict();
    await pushSettings();
    calls.length = 0;
    const before = JSON.stringify(cloud);
    const result = reviewCloudConflict();
    await opened();
    button("pull").click();
    await expect(result).resolves.toBe("applied");
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
    expect(JSON.stringify(cloud)).toBe(before);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(160);
    expect(await stored("FRIENDS_LIST")).toEqual(["bob", "eve"]);
    // what the cloud does not hold stays, as a pull always left it
    expect(await stored("PROFILE_PUB_BIO")).toBe("mine");
    expect(await stored("CLOUD_SETTINGS_REV")).toBe(cloud.rev);
    await expect(getPushFailure()).resolves.toBeNull();
    // and this time what it replaced is kept
    expect((await stored(PULL_BACKUP_KEY)).settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, FRIENDS_LIST: [] });
  });

  it("Push anyway does what Push anyway did: this browser's settings replace the cloud's", async () => {
    await inConflict();
    await pushSettings();
    calls.length = 0;
    const result = reviewCloudConflict();
    await opened();
    button("push").click();
    await expect(result).resolves.toBe("ok");
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, FRIENDS_LIST: [], PROFILE_PUB_BIO: "mine" });
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("CLOUD_SETTINGS_REV")).toBe(cloud.rev);
    expect(await stored(PULL_BACKUP_KEY)).toBeUndefined();
    await expect(getPushFailure()).resolves.toBeNull();
    // over the revision just read, not without a check
    expect(posts()).toHaveLength(1);
    expect(posts()[0].body.baseRev).toBe(11);
  });

  it("Push anyway never overwrites a third push made while the dialog was open", async () => {
    await inConflict();
    await pushSettings();
    const result = reviewCloudConflict();
    await opened();
    otherBrowserPushes({ LOGTIME_GOAL_HOURS: 170 });
    button("push").click();
    // the same setting changed again: a new conflict, and the cloud keeps its value
    await expect(result).resolves.toBe("conflict");
    expect(cloud.settings.LOGTIME_GOAL_HOURS).toBe(170);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    await expect(getPushFailure()).resolves.toMatchObject({ reason: "conflict" });
  });

  it("nothing differs after all: settled without a question", async () => {
    cloud.settings = { LOGTIME_GOAL_HOURS: 150 };
    cloud.rev = 9;
    await edit({ CLOUD_SETTINGS_REV: 1, LOGTIME_GOAL_HOURS: 150 });
    await expect(pushSettings()).resolves.toBe("conflict");
    await expect(reviewCloudConflict()).resolves.toBe("ok");
    expect(box()).toBeNull();
    await expect(getPushFailure()).resolves.toBeNull();
    expect(cloud.settings.LOGTIME_GOAL_HOURS).toBe(150);
  });

  it("no answer from the server: says so, asks nothing, writes nothing", async () => {
    await inConflict();
    await pushSettings();
    down = ["GET"];
    const onRead = vi.fn();
    await expect(reviewCloudConflict(onRead)).resolves.toBe("network");
    expect(onRead).not.toHaveBeenCalled();
    expect(box()).toBeNull();
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    await expect(getPushFailure()).resolves.toMatchObject({ reason: "conflict" });
  });
});

describe("a refused push on a browser that has the copy of the last sync", () => {
  it("the other browser changed other settings: both sets of changes are kept, without a question", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140, PROFILE_PUB_BIO: "old" });
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    otherBrowserPushes({ PROFILE_PUB_BIO: "new", FRIENDS_LIST: ["eve"] });

    await expect(pushSettings()).resolves.toBe("ok");
    // refused, the cloud copy read, pushed again over the revision just read
    expect(calls.map((c) => c.method)).toEqual(["POST", "GET", "POST"]);
    expect(posts()[1].body.baseRev).toBe(11);
    expect(posts()[1].body.settings).toMatchObject({
      LOGTIME_GOAL_HOURS: 150,
      PROFILE_PUB_BIO: "new",
      FRIENDS_LIST: ["eve"],
    });
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, PROFILE_PUB_BIO: "new", FRIENDS_LIST: ["eve"] });
    expect(await stored("PROFILE_PUB_BIO")).toBe("new");
    expect(await stored("FRIENDS_LIST")).toEqual(["eve"]);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("CLOUD_SETTINGS_REV")).toBe(cloud.rev);
    await expect(getPushFailure()).resolves.toBeNull();
    expect(box()).toBeNull();
    // only settings this browser had not touched were replaced: no pull backup
    expect(await stored(PULL_BACKUP_KEY)).toBeUndefined();
  });

  it("the same setting changed to the same value on both sides is not a conflict", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140 });
    await edit({ LOGTIME_GOAL_HOURS: 150, FRIENDS_LIST: ["bob"] });
    otherBrowserPushes({ LOGTIME_GOAL_HOURS: 150 });
    await expect(syncToCloud()).resolves.toBe(true);
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, FRIENDS_LIST: ["bob"] });
  });

  it("a setting changed on both sides to different values: nothing is pushed, nothing is taken", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140, PROFILE_PUB_BIO: "old" });
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    otherBrowserPushes({ LOGTIME_GOAL_HOURS: 160, PROFILE_PUB_BIO: "new" });
    const before = JSON.stringify(cloud);

    await expect(pushSettings()).resolves.toBe("conflict");
    expect(calls.map((c) => c.method)).toEqual(["POST", "GET"]);
    expect(JSON.stringify(cloud)).toBe(before);
    // not even the bio only the cloud changed: all or nothing until the student chooses
    expect(await stored("PROFILE_PUB_BIO")).toBe("old");
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("CLOUD_SETTINGS_REV")).toBe(1);
    await expect(getPushFailure()).resolves.toMatchObject({ reason: "conflict" });
    // the automatic pushes stop there too
    await expect(syncToCloud()).resolves.toBe(false);
    expect(posts()).toHaveLength(1);
  });

  async function realConflict() {
    await synced({ LOGTIME_GOAL_HOURS: 140, PROFILE_PUB_BIO: "old", LOGTIME_SHOW_GOAL: true });
    await edit({ LOGTIME_GOAL_HOURS: 150, LOGTIME_SHOW_GOAL: false });
    otherBrowserPushes({ LOGTIME_GOAL_HOURS: 160, PROFILE_PUB_BIO: "new" });
    await expect(pushSettings()).resolves.toBe("conflict");
    calls.length = 0;
  }

  it("the review lists only the setting changed on both sides", async () => {
    await realConflict();
    const result = reviewCloudConflict();
    await opened();
    expect(listed()).toEqual(["Monthly goal Logtime This browser: 150, cloud: 160"]);
    expect(text(root().querySelector("[data-theme]")!)).toContain("since the last sync");
    button("cancel").click();
    await expect(result).resolves.toBe("cancelled");
    expect(await stored("PROFILE_PUB_BIO")).toBe("old");
    expect(posts()).toHaveLength(0);
  });

  it("Pull takes the cloud's value for it, and still merges the rest both ways", async () => {
    await realConflict();
    const result = reviewCloudConflict();
    await opened();
    button("pull").click();
    await expect(result).resolves.toBe("applied");
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(160);
    expect(await stored("PROFILE_PUB_BIO")).toBe("new");
    // what only this browser changed stays, and is pushed
    expect(await stored("LOGTIME_SHOW_GOAL")).toBe(false);
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 160, PROFILE_PUB_BIO: "new", LOGTIME_SHOW_GOAL: false });
    expect(posts()).toHaveLength(1);
    expect(posts()[0].body.baseRev).toBe(11);
    expect(await stored("CLOUD_SETTINGS_REV")).toBe(cloud.rev);
    await expect(getPushFailure()).resolves.toBeNull();
    expect((await stored(PULL_BACKUP_KEY)).settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, PROFILE_PUB_BIO: "old" });
  });

  it("Push anyway keeps this browser's value for it, and still merges the rest both ways", async () => {
    await realConflict();
    const result = reviewCloudConflict();
    await opened();
    button("push").click();
    // the bio came from the cloud: the page needs a reload
    await expect(result).resolves.toBe("applied");
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("PROFILE_PUB_BIO")).toBe("new");
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, PROFILE_PUB_BIO: "new", LOGTIME_SHOW_GOAL: false });
    expect(posts()).toHaveLength(1);
    expect(posts()[0].body.baseRev).toBe(11);
    await expect(getPushFailure()).resolves.toBeNull();
    // nothing of this browser's was replaced by a choice: no pull backup
    expect(await stored(PULL_BACKUP_KEY)).toBeUndefined();
  });

  it("after either answer the next change pushes without a conflict", async () => {
    await realConflict();
    const result = reviewCloudConflict();
    await opened();
    button("push").click();
    await result;
    calls.length = 0;
    await edit({ LOGTIME_GOAL_HOURS: 155 });
    await expect(syncToCloud()).resolves.toBe(true);
    expect(calls.map((c) => c.method)).toEqual(["POST"]);
    expect(cloud.settings.LOGTIME_GOAL_HOURS).toBe(155);
  });

  it("a third browser pushing during the merge is a conflict, not an overwrite", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140 });
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    otherBrowserPushes({ PROFILE_PUB_BIO: "new" });
    // lands between the read of the cloud copy and the second POST
    afterNextGet = () => otherBrowserPushes({ PROFILE_PUB_BIO: "newer" });
    await expect(pushSettings()).resolves.toBe("conflict");
    expect(cloud.settings.PROFILE_PUB_BIO).toBe("newer");
    expect(cloud.settings.LOGTIME_GOAL_HOURS).toBe(140);
    // the next push merges again from where it stands
    await expect(pushSettings()).resolves.toBe("ok");
    expect(cloud.settings).toMatchObject({ PROFILE_PUB_BIO: "newer", LOGTIME_GOAL_HOURS: 150 });
    expect(await stored("PROFILE_PUB_BIO")).toBe("newer");
  });

  it("the cloud copy cannot be read: the conflict stands, as without the copy", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140 });
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    otherBrowserPushes({ PROFILE_PUB_BIO: "new" });
    down = ["GET"];
    await expect(pushSettings()).resolves.toBe("conflict");
    expect(posts()).toHaveLength(1);
    expect(await stored("PROFILE_PUB_BIO")).toBeUndefined();
  });

  it("the hash of the calendar each browser last uploaded is never a conflict", async () => {
    await synced({ CALENDAR_EVENTS_HASH: "h0", LOGTIME_GOAL_HOURS: 140 });
    await edit({ CALENDAR_EVENTS_HASH: "mine" });
    otherBrowserPushes({ CALENDAR_EVENTS_HASH: "theirs", LOGTIME_GOAL_HOURS: 160 });
    await expect(pushSettings()).resolves.toBe("ok");
    expect(box()).toBeNull();
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(160);
    expect(await stored("CALENDAR_EVENTS_HASH")).toBe("mine");
    expect(cloud.settings.CALENDAR_EVENTS_HASH).toBe("mine");
  });

  it("a malformed value in the cloud copy is not taken, and this browser's replaces it", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140 });
    await edit({ PROFILE_PUB_BIO: "mine" });
    otherBrowserPushes({ LOGTIME_GOAL_HOURS: "a lot" });
    await expect(pushSettings()).resolves.toBe("ok");
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(140);
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 140, PROFILE_PUB_BIO: "mine" });
  });

  it("a setting the copy does not hold yet counts from its default", async () => {
    // the copy comes from a pull of a cloud copy written by an older build,
    // which knew nothing of PROFILE_PUB_BIO
    cloud.settings = { LOGTIME_GOAL_HOURS: 140 };
    cloud.rev = 3;
    await pullSettings();
    expect((await stored(SYNC_BASE_KEY)).settings).toEqual({ LOGTIME_GOAL_HOURS: 140 });
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    // the other browser updated and pushed a bio: only it changed that setting
    otherBrowserPushes({ PROFILE_PUB_BIO: "theirs" });
    await expect(pushSettings()).resolves.toBe("ok");
    expect(await stored("PROFILE_PUB_BIO")).toBe("theirs");
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, PROFILE_PUB_BIO: "theirs" });
  });

  it("a copy kept for another revision is no copy: back to Pull or Push anyway", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140 });
    // another tab moved the revision without this copy following
    await edit({ CLOUD_SETTINGS_REV: 0, LOGTIME_GOAL_HOURS: 150 });
    otherBrowserPushes({ PROFILE_PUB_BIO: "new" });
    await expect(pushSettings()).resolves.toBe("conflict");
    expect(calls.map((c) => c.method)).toEqual(["POST"]);
    const diff = (await diffWithCloud()) as CloudDiff;
    expect(diff.hasBase).toBe(false);
    expect(diff.merge.conflicts).toEqual(["LOGTIME_GOAL_HOURS", "PROFILE_PUB_BIO"]);
  });
});

describe("the copy of the last sync", () => {
  const base = () => stored(SYNC_BASE_KEY) as Promise<{ rev: number; settings: Record<string, unknown> }>;

  it("is written by a full push: what was sent, under the revision answered", async () => {
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    await pushSettings();
    const copy = await base();
    expect(copy.rev).toBe(cloud.rev);
    expect(copy.rev).toBe(await stored("CLOUD_SETTINGS_REV"));
    expect(copy.settings).toEqual(posts()[0].body.settings);
    expect(Object.keys(copy.settings).sort()).toEqual([...CLOUD_SYNC_KEYS].sort());
    // the session never goes in, nor anything else that is not synced
    expect(JSON.stringify(copy)).not.toContain("sess");
    expect(copy.settings).not.toHaveProperty("CLOUD_SETTINGS_REV");
  });

  it("is written by a pull: the cloud copy, its synced settings only", async () => {
    cloud.settings = { LOGTIME_GOAL_HOURS: 160, CLOUD_TOKEN: "x", UNKNOWN_KEY: 1 };
    cloud.rev = 42;
    await pullSettings();
    expect(await base()).toEqual({ rev: 42, settings: { LOGTIME_GOAL_HOURS: 160 } });
    expect(await stored("CLOUD_TOKEN")).toBe("sess");
  });

  it("follows a push of a few keys, so that the next conflict still merges", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140 });
    await expect(pushPartial({ PROFILE_PUB_BIO: "hi" })).resolves.toBe("ok");
    const copy = await base();
    expect(copy.rev).toBe(cloud.rev);
    expect(copy.settings).toMatchObject({ PROFILE_PUB_BIO: "hi", LOGTIME_GOAL_HOURS: 140 });
    await edit({ PROFILE_PUB_BIO: "hi", LOGTIME_GOAL_HOURS: 150 });
    otherBrowserPushes({ FRIENDS_LIST: ["eve"] });
    await expect(pushSettings()).resolves.toBe("ok");
    expect(await stored("FRIENDS_LIST")).toEqual(["eve"]);
  });

  it("a push of a few keys refused as a conflict leaves it and the revision alone", async () => {
    await synced({ LOGTIME_GOAL_HOURS: 140 });
    const before = await base();
    otherBrowserPushes({ FRIENDS_LIST: ["eve"] });
    await expect(pushPartial({ PROFILE_PUB_BIO: "hi" })).resolves.toBe("ok");
    expect(await base()).toEqual(before);
    // the next full push still sees what the other browser changed, and merges it
    await edit({ PROFILE_PUB_BIO: "hi" });
    await expect(pushSettings()).resolves.toBe("ok");
    expect(await stored("FRIENDS_LIST")).toEqual(["eve"]);
  });

  it("is never pushed and never in a Backup file, like the backup made before a pull", async () => {
    cloud.settings = { LOGTIME_GOAL_HOURS: 160 };
    cloud.rev = 4;
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    await pullSettings();
    await pushSettings();
    const all = (await chrome.storage.local.get(null)) as Record<string, unknown>;
    expect(all).toHaveProperty(SYNC_BASE_KEY);
    expect(all).toHaveProperty(PULL_BACKUP_KEY);
    for (const key of [SYNC_BASE_KEY, PULL_BACKUP_KEY]) {
      expect(key in CONFIG_DEFAULT).toBe(false);
      expect(CLOUD_SYNC_KEYS as string[]).not.toContain(key);
      expect(posts()[0].body.settings).not.toHaveProperty(key);
      expect(cloud.settings).not.toHaveProperty(key);
      expect(exportableSettings(all)).not.toHaveProperty(key);
    }
  });

  it("goes with the session: Sign out and Wipe all data remove both keys", async () => {
    const both = { [SYNC_BASE_KEY]: { rev: 1, settings: {} }, [PULL_BACKUP_KEY]: { at: 1, settings: {} } };
    await edit(both);
    await logoutCloud();
    expect(await chrome.storage.local.get([SYNC_BASE_KEY, PULL_BACKUP_KEY])).toEqual({});
    await edit({ CLOUD_TOKEN: "sess", CLOUD_LOGIN: "alice", ...both });
    await expect(wipeAllCloudData()).resolves.toBe(true);
    expect(await chrome.storage.local.get([SYNC_BASE_KEY, PULL_BACKUP_KEY])).toEqual({});
  });

  it("declining 'Restore your settings?' leaves none: the next push asks, it does not merge", async () => {
    cloud.settings = { FRIENDS_LIST: ["bob"] };
    cloud.rev = 77;
    await edit({ PENDING_SETTINGS_RESTORE: true, [SYNC_BASE_KEY]: { rev: 0, settings: {} } });
    restoreQuestion.answer.mockResolvedValueOnce(false);
    await maybePromptRestore();
    expect(await stored(SYNC_BASE_KEY)).toBeUndefined();
    calls.length = 0;
    await expect(pushSettings()).resolves.toBe("conflict");
    expect(calls.map((c) => c.method)).toEqual(["POST"]);
    expect(cloud.settings).toEqual({ FRIENDS_LIST: ["bob"] });
  });

  it("stays small: a few KB for a browser on its defaults", async () => {
    await pushSettings();
    const bytes = JSON.stringify(await base()).length;
    expect(bytes).toBeGreaterThan(1000);
    expect(bytes).toBeLessThan(8 * 1024);
  });
});

describe("the backup made before a pull", () => {
  it("keeps this browser's synced settings, and Undo last pull puts them back", async () => {
    cloud.settings = { LOGTIME_GOAL_HOURS: 160, FRIENDS_LIST: ["eve"] };
    cloud.rev = 4;
    await edit({ LOGTIME_GOAL_HOURS: 150, FRIENDS_LIST: ["bob"] });
    const before = Date.now();
    await pullSettings();
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(160);
    const backup = await stored(PULL_BACKUP_KEY);
    expect(backup.at).toBeGreaterThanOrEqual(before);
    expect(await pullBackupAt()).toBe(backup.at);
    // the synced settings a Backup file would hold too: all but the calendar link
    const kept = CLOUD_SYNC_KEYS.filter((key) => key in exportableSettings({ [key]: 1 }));
    expect(Object.keys(backup.settings).sort()).toEqual([...kept].sort());
    expect(kept).toHaveLength(CLOUD_SYNC_KEYS.length - 2);
    expect(JSON.stringify(backup)).not.toContain("sess");

    await expect(undoLastPull()).resolves.toBe(true);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("FRIENDS_LIST")).toEqual(["bob"]);
    // once: the backup is gone, and the cloud copy was not touched
    expect(await stored(PULL_BACKUP_KEY)).toBeUndefined();
    expect(await pullBackupAt()).toBeNull();
    await expect(undoLastPull()).resolves.toBe(false);
    expect(cloud.settings.LOGTIME_GOAL_HOURS).toBe(160);
    expect(posts()).toHaveLength(0);
    // what was put back is this browser's change again: the next push sends it
    await expect(pushSettings()).resolves.toBe("ok");
    expect(cloud.settings).toMatchObject({ LOGTIME_GOAL_HOURS: 150, FRIENDS_LIST: ["bob"] });
  });

  it("never brings back a calendar link: one regenerated since the pull stays", async () => {
    cloud.settings = { LOGTIME_GOAL_HOURS: 160, CALENDAR_SYNC_TOKEN: "link-cloud" };
    cloud.rev = 4;
    await edit({ LOGTIME_GOAL_HOURS: 150, CALENDAR_SYNC_TOKEN: "link-old", CALENDAR_EVENTS_HASH: "h-old" });
    await pullSettings();
    expect(await stored("CALENDAR_SYNC_TOKEN")).toBe("link-cloud");
    expect(JSON.stringify(await stored(PULL_BACKUP_KEY))).not.toMatch(/link-old|h-old/);
    await edit({ CALENDAR_SYNC_TOKEN: "link-new", CALENDAR_EVENTS_HASH: "h-new" });
    // nor from a backup that would hold one
    const backup = await stored(PULL_BACKUP_KEY);
    await edit({ [PULL_BACKUP_KEY]: { ...backup, settings: { ...backup.settings, CALENDAR_SYNC_TOKEN: "link-old" } } });
    await expect(undoLastPull()).resolves.toBe(true);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("CALENDAR_SYNC_TOKEN")).toBe("link-new");
    expect(await stored("CALENDAR_EVENTS_HASH")).toBe("h-new");
  });

  it("a pull that replaces nothing keeps the backup of the pull before", async () => {
    cloud.settings = { LOGTIME_GOAL_HOURS: 160 };
    cloud.rev = 4;
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    await pullSettings();
    const first = await stored(PULL_BACKUP_KEY);
    await pullSettings();
    expect(await stored(PULL_BACKUP_KEY)).toEqual(first);
    expect(first.settings.LOGTIME_GOAL_HOURS).toBe(150);
  });

  it("is made by 'Restore your settings?' after a sign-in too", async () => {
    cloud.settings = { FRIENDS_LIST: ["bob"] };
    cloud.rev = 77;
    await edit({ PENDING_SETTINGS_RESTORE: true, FRIENDS_LIST: ["mine"] });
    restoreQuestion.answer.mockResolvedValueOnce(true);
    await maybePromptRestore();
    expect(await stored("FRIENDS_LIST")).toEqual(["bob"]);
    expect((await stored(PULL_BACKUP_KEY)).settings.FRIENDS_LIST).toEqual(["mine"]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("puts back synced settings only, and nothing getConfig could not read", async () => {
    await edit({
      LOGTIME_GOAL_HOURS: 150,
      [PULL_BACKUP_KEY]: {
        at: 5,
        settings: { LOGTIME_GOAL_HOURS: "a lot", FRIENDS_LIST: ["bob"], CLOUD_TOKEN: "stolen", NOPE: 1 },
      },
    });
    await expect(undoLastPull()).resolves.toBe(true);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored("FRIENDS_LIST")).toEqual(["bob"]);
    expect(await stored("CLOUD_TOKEN")).toBe("sess");
    expect(await stored("NOPE")).toBeUndefined();
  });

  it("a pull still goes through on a browser that cannot store the backup", async () => {
    cloud.settings = { LOGTIME_GOAL_HOURS: 160 };
    cloud.rev = 4;
    await edit({ LOGTIME_GOAL_HOURS: 150 });
    const set = chrome.storage.local.set as unknown as ReturnType<typeof vi.fn>;
    const real = set.getMockImplementation()!;
    set.mockImplementation(async (items: Record<string, unknown>) => {
      if (PULL_BACKUP_KEY in items) throw new Error("QUOTA_BYTES quota exceeded");
      return real(items);
    });
    try {
      const result = await pullSettings();
      expect(result.ok).toBe(true);
      expect(await stored("LOGTIME_GOAL_HOURS")).toBe(160);
      expect(await stored(PULL_BACKUP_KEY)).toBeUndefined();
    } finally {
      set.mockImplementation(real);
    }
  });
});

describe("Undo last pull in the hub (Advanced, Backup & Restore)", () => {
  const backupDef = HUB_SETTING_DEFS.advanced.find(
    (d) => (d as { actionType?: string }).actionType === "backup",
  )!;
  async function card() {
    const host = document.createElement("div");
    render(renderAction(backupDef), host);
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    return [...host.querySelectorAll("button")].map(text);
  }

  it("shows only while a pull left a backup", async () => {
    expect(await card()).toEqual(["Export", "Import"]);
    await edit({ [PULL_BACKUP_KEY]: { at: Date.UTC(2026, 11, 14, 10, 0), settings: {} } });
    expect(await card()).toEqual(["Export", "Import", "Undo last pull"]);
  });

  it("asks first, saying when the pull was, then puts back and reloads", async () => {
    const at = Date.UTC(2026, 11, 14, 10, 0);
    await edit({ LOGTIME_GOAL_HOURS: 160, [PULL_BACKUP_KEY]: { at, settings: { LOGTIME_GOAL_HOURS: 150 } } });
    const ask = vi.fn(() => false);
    await undoPull(at, ask);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toMatch(/^Put back the settings this browser had before the pull of .*2026.*\? The current ones are replaced\.$/);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(160);
    expect(reload).not.toHaveBeenCalled();

    ask.mockReturnValue(true);
    await undoPull(at, ask);
    expect(await stored("LOGTIME_GOAL_HOURS")).toBe(150);
    expect(await stored(PULL_BACKUP_KEY)).toBeUndefined();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("from the toolbar popup", () => {
  it("the page answers once the cloud copy is read, and only once", async () => {
    const reply = vi.fn();
    let read!: () => void;
    let end!: () => void;
    const reviewSync = vi.fn(
      (onRead: () => void) =>
        new Promise<void>((resolve) => {
          read = onRead;
          end = resolve;
        }),
    );
    expect(answerPopupMessage({ type: REVIEW_SYNC_MESSAGE }, reply, { openHub: vi.fn(), reviewSync })).toBe(true);
    expect(reply).not.toHaveBeenCalled();
    read();
    expect(reply).toHaveBeenCalledWith({ ok: true });
    end();
    await new Promise((r) => setTimeout(r, 0));
    expect(reply).toHaveBeenCalledTimes(1);
  });

  it("the page answers no when the review ends without having read it", async () => {
    const reply = vi.fn();
    const failed = vi.fn(async () => "network");
    answerPopupMessage({ type: REVIEW_SYNC_MESSAGE }, reply, { openHub: vi.fn(), reviewSync: failed });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith({ ok: false }));
    const thrown = vi.fn(async () => {
      throw new Error("boom");
    });
    answerPopupMessage({ type: REVIEW_SYNC_MESSAGE }, reply, { openHub: vi.fn(), reviewSync: thrown });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
    expect(reply).toHaveBeenLastCalledWith({ ok: false });
  });

  it("a page that cannot review leaves the message alone", () => {
    const reply = vi.fn();
    expect(answerPopupMessage({ type: REVIEW_SYNC_MESSAGE }, reply, { openHub: vi.fn() })).toBeUndefined();
    expect(reply).not.toHaveBeenCalled();
  });

  /** The popup after a push refused as a conflict, on its second click. */
  async function popupInConflict() {
    cloud.settings = { LOGTIME_GOAL_HOURS: 160 };
    cloud.rev = 9;
    await edit({ CLOUD_SETTINGS_REV: 1, LOGTIME_GOAL_HOURS: 150 });
    const state = createInitialState();
    state.login = "alice";
    state.token = "sess";
    const handlers = createHandlers(state, () => {});
    await handlers.handlePush();
    expect(state.buttons.push.text).toBe("Sync Failed");
    state.pushFailure = await getPushFailure();
    state.buttons.push.loading = false;
    calls.length = 0;
    return { state, handlers };
  }

  it("the second Push hands the review to the Intra tab and closes, without pushing", async () => {
    const { handlers } = await popupInConflict();
    const tabs = (globalThis as any).chrome.tabs;
    tabs.query.mockResolvedValue([{ id: 7 }]);
    tabs.sendMessage.mockResolvedValue({ ok: true });
    const ask = vi.fn(() => true);
    (globalThis as any).confirm = ask;
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    await handlers.handlePush();
    expect(tabs.sendMessage).toHaveBeenCalledWith(7, { type: REVIEW_SYNC_MESSAGE });
    expect(close).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(cloud.settings.LOGTIME_GOAL_HOURS).toBe(160);
    close.mockRestore();
  });

  it("away from an Intra tab it asks as before, and only 'yes' pushes over the cloud copy", async () => {
    const { state, handlers } = await popupInConflict();
    const tabs = (globalThis as any).chrome.tabs;
    tabs.query.mockResolvedValue([{ id: 7 }]);
    tabs.sendMessage.mockRejectedValue(new Error("Receiving end does not exist."));
    const ask = vi.fn(() => false);
    (globalThis as any).confirm = ask;
    await handlers.handlePush();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
    expect(state.buttons.push.loading).toBeFalsy();

    // a page that read nothing (no answer from the server) answers no: same question
    tabs.sendMessage.mockResolvedValue({ ok: false });
    ask.mockReturnValue(true);
    await handlers.handlePush();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(posts()[0].body).not.toHaveProperty("baseRev");
    expect(cloud.settings.LOGTIME_GOAL_HOURS).toBe(150);
    expect(state.buttons.push.text).toBe("Synced!");
  });
});
