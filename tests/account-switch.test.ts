/**
 * Two students on one browser (the school's computers are shared). Nothing
 * of the first account may reach the second one's, and what the second does
 * on the Intra may not reach the first one's account.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const dialog = vi.hoisted(() => ({
  ask: vi.fn<(o: { title?: string }) => Promise<boolean | null>>(async () => null),
  confirm: vi.fn<(o: { message: string }) => Promise<boolean>>(async () => false),
}));
vi.mock("../src/core/dom/confirm-dialog.ts", () => ({
  askDialog: dialog.ask,
  showConfirmDialog: dialog.confirm,
}));

import {
  getCloudLogin,
  logoutCloud,
  maybePromptRestore,
  pushPartial,
  pushSettings,
  syncToCloud,
} from "../src/features/account/account.ts";
import { SETTINGS_OWNER_KEY, warnOtherAccount } from "../src/features/account/account-switch.ts";
import { syncCalendarIcs } from "../src/features/calendar/calendar-sync.ts";
import { pageIsAnotherStudents } from "../src/core/intra/intrapy.ts";
import { hashLogin } from "../src/core/crypto.ts";
import { uploadProfileImage } from "../src/features/profile/header/image-upload.ts";
import { ownSession } from "../src/features/profile/cards/evaluations-api.ts";

const posts: { url: string; body: any }[] = [];
let cloudSettings: Record<string, unknown>;

/** The page's Intra session, as hook.js stores it. */
function intraSession(claims: Record<string, unknown> | string | null): void {
  if (claims === null) return sessionStorage.removeItem("ft_intrapy_token");
  const b64 = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const exp = Math.floor(Date.now() / 1000) + 600;
  sessionStorage.setItem(
    "ft_intrapy_token",
    typeof claims === "string" ? claims : `Bearer ${b64({ alg: "RS256" })}.${b64({ exp, ...claims })}.c2ln`,
  );
}

const stored = async (key: string) => (await chrome.storage.local.get(key))[key];

beforeEach(async () => {
  posts.length = 0;
  cloudSettings = {};
  dialog.ask.mockReset().mockResolvedValue(null);
  dialog.confirm.mockReset().mockResolvedValue(false);
  sessionStorage.clear();
  await chrome.storage.local.clear();
  (globalThis as any).fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === "POST") {
      posts.push({ url: String(url), body: JSON.parse(String(init.body)) });
      return new Response("Saved", { status: 200 });
    }
    return new Response(JSON.stringify({ settings: cloudSettings, rev: 4 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
});

/** Alice used this browser and signed out; Bob has just signed in. */
async function bobAfterAlice(): Promise<void> {
  await chrome.storage.local.set({
    CLOUD_TOKEN: "a-session",
    CLOUD_LOGIN: "alice",
    FRIENDS_LIST: ["carol"],
    PROFILE_PUB_BIO: "I am Alice",
    CALENDAR_SYNC_TOKEN: "alice-feed",
    CALENDAR_TIGS: [{ id: "x" }],
  });
  await logoutCloud();
  await chrome.storage.local.set({
    CLOUD_TOKEN: "b-session",
    CLOUD_LOGIN: "bob",
    PENDING_SETTINGS_RESTORE: true,
  });
}

describe("a sign-in on a browser that holds another account's settings", () => {
  it("publishes nothing of the previous account before the question is answered", async () => {
    await bobAfterAlice();
    await maybePromptRestore();
    expect(dialog.ask).toHaveBeenCalledTimes(1);
    // closed without an answer: asked again, and not even the Push button sends it
    expect(await stored("PENDING_SETTINGS_RESTORE")).toBe(true);
    await expect(syncToCloud()).resolves.toBe(false);
    await expect(pushSettings()).resolves.toBe("other-account");
    await expect(pushPartial({ PROFILE_PUB_BIO: "I am Alice" })).resolves.toBe("other-account");
    expect(posts).toHaveLength(0);
    expect(await stored("FRIENDS_LIST")).toEqual(["carol"]);
  });

  it("clears them, and the next push holds nothing of the previous account", async () => {
    await bobAfterAlice();
    dialog.ask.mockResolvedValue(true);
    await maybePromptRestore();
    for (const key of ["FRIENDS_LIST", "PROFILE_PUB_BIO", "CALENDAR_SYNC_TOKEN", "CALENDAR_TIGS"]) {
      expect(await stored(key), key).toBeUndefined();
    }
    expect(await stored(SETTINGS_OWNER_KEY)).toBe(await hashLogin("bob"));
    await expect(pushSettings()).resolves.toBe("ok");
    expect(JSON.stringify(posts)).not.toMatch(/carol|Alice|alice-feed/);
  });

  it("after a clear, takes the new account's own copy without a second question", async () => {
    await bobAfterAlice();
    cloudSettings = { FRIENDS_LIST: ["dave"] };
    dialog.ask.mockResolvedValue(true);
    await maybePromptRestore();
    expect(dialog.confirm).not.toHaveBeenCalled();
    expect(await stored("FRIENDS_LIST")).toEqual(["dave"]);
    expect(await stored("CLOUD_PULL_BACKUP")).toBeUndefined();
  });

  it("keeps them on request, but never the private calendar link", async () => {
    await bobAfterAlice();
    dialog.ask.mockResolvedValue(false);
    await maybePromptRestore();
    expect(await stored("FRIENDS_LIST")).toEqual(["carol"]);
    expect(await stored("CALENDAR_SYNC_TOKEN")).toBeUndefined();
    await expect(pushSettings()).resolves.toBe("ok");
  });

  it("asks nothing when the same student comes back, whatever the case", async () => {
    await bobAfterAlice();
    await chrome.storage.local.set({ CLOUD_LOGIN: "Alice" });
    await maybePromptRestore();
    expect(dialog.ask).not.toHaveBeenCalled();
    expect(await stored("FRIENDS_LIST")).toEqual(["carol"]);
  });

  it("notices a Reconnect as someone else, for an account signed in before the update", async () => {
    await chrome.storage.local.set({ CLOUD_TOKEN: "a", CLOUD_LOGIN: "alice", FRIENDS_LIST: ["carol"] });
    await maybePromptRestore(); // an ordinary page of Alice's
    await chrome.storage.local.set({ CLOUD_TOKEN: "b", CLOUD_LOGIN: "bob", PENDING_SETTINGS_RESTORE: true });
    await maybePromptRestore();
    expect(dialog.ask).toHaveBeenCalledTimes(1);
  });

  it("asks nothing more once another tab has answered both questions", async () => {
    await bobAfterAlice();
    cloudSettings = { PROFILE_PUB_BIO: "I am Bob" };
    // this tab's dialog stays open while another tab answers, then restores
    dialog.ask.mockImplementation(async () => {
      await chrome.storage.local.set({ [SETTINGS_OWNER_KEY]: await hashLogin("bob") });
      await chrome.storage.local.remove("PENDING_SETTINGS_RESTORE");
      return false;
    });
    await maybePromptRestore();
    expect(dialog.confirm).not.toHaveBeenCalled();
    expect(await stored("PROFILE_PUB_BIO")).toBe("I am Alice");
  });

  it("a first sign-in takes the settings made before it", async () => {
    await chrome.storage.local.set({
      CLOUD_TOKEN: "a",
      CLOUD_LOGIN: "alice",
      FRIENDS_LIST: ["carol"],
      PENDING_SETTINGS_RESTORE: true,
    });
    await maybePromptRestore();
    expect(dialog.ask).not.toHaveBeenCalled();
    expect(await stored(SETTINGS_OWNER_KEY)).toBe(await hashLogin("alice"));
  });
});

describe("the Intra session of another student than the signed-in account", () => {
  const event = { id: 1, name: "Exam", start: "2026-12-20T08:00:00Z", end: "2026-12-20T10:00:00Z" } as any;

  beforeEach(async () => {
    await chrome.storage.local.set({
      CLOUD_TOKEN: "a-session",
      CLOUD_LOGIN: "alice",
      CALENDAR_SYNC_TOKEN: "alice-feed",
    });
  });

  it("reads whose page it is, and takes not knowing for no mismatch", () => {
    intraSession({ preferred_username: "bob" });
    expect(pageIsAnotherStudents("alice")).toBe(true);
    intraSession({ preferred_username: "Alice" });
    expect(pageIsAnotherStudents("alice")).toBe(false);
    intraSession({ login: "bob" });
    expect(pageIsAnotherStudents("alice")).toBe(true);
    for (const unknown of [null, "Bearer opaque", {}, { preferred_username: 12 }]) {
      intraSession(unknown as any);
      expect(pageIsAnotherStudents("alice")).toBe(false);
    }
  });

  it("uploads none of their events to the signed-in account's feed, and pushes nothing by itself", async () => {
    intraSession({ preferred_username: "bob" });
    await syncCalendarIcs([event]);
    await expect(syncToCloud()).resolves.toBe(false);
    expect(posts).toHaveLength(0);
    intraSession({ preferred_username: "alice" });
    await syncCalendarIcs([event]);
    expect(posts).toHaveLength(1);
  });

  it("uploads no picture to the signed-in account, and reads none of its 42 data", async () => {
    intraSession({ preferred_username: "bob" });
    const image = new File([new Uint8Array(16)], "me.png", { type: "image/png" });
    const upload = await uploadProfileImage("avatar", image);
    expect(upload.ok).toBe(false);
    expect(upload.ok === false && upload.error).toContain("alice");
    await expect(ownSession(undefined, "coalitions")).resolves.toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("says so once per tab, and only there signs out on request", async () => {
    vi.stubGlobal("location", { hostname: "profile-v3.intra.42.fr", pathname: "/", reload: vi.fn() });
    try {
      const signOut = vi.fn(async () => true);
      intraSession({ preferred_username: "alice" });
      await warnOtherAccount(await getCloudLogin(), signOut);
      expect(dialog.confirm).not.toHaveBeenCalled();
      intraSession({ preferred_username: "bob" });
      await warnOtherAccount(await getCloudLogin(), signOut);
      await warnOtherAccount(await getCloudLogin(), signOut);
      expect(dialog.confirm).toHaveBeenCalledTimes(1);
      expect(signOut).not.toHaveBeenCalled();
      sessionStorage.removeItem("ft_other_account_warned");
      dialog.confirm.mockResolvedValue(true);
      await warnOtherAccount(await getCloudLogin(), signOut);
      expect(signOut).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
