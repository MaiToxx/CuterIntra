/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://profile-v3.intra.42.fr/" }
 *
 * Guards added after the audit of 2026-12-19: what another student's look
 * may load, data files and backups that are not what they claim, a friend
 * without a login, and a TIG the form accepted but the save dropped.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render } from "lit-html";
import { shownLookImages } from "../src/features/customize/customize.ts";
import { WORKER_URL } from "../src/core/worker.ts";
import { fetchEventTypes } from "../src/features/profile/cards/events/events.ts";
import { isValidStoredValue } from "../src/core/config/access.ts";
import { sanitizeBackup } from "../src/features/hub/backup.ts";
import { makeTig } from "../src/features/calendar/tig.ts";
import { renderFriendRow } from "../src/features/friends/friend-row.ts";
import { buildFriendFromIntra } from "../src/features/friends/friends-intra.ts";

beforeEach(async () => {
  await chrome.storage.local.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("another student's look with 'Load images from other sites' off", () => {
  const look = { CUSTOM_PAGE_BG_URL: "https://tracker.example/x.png?viewer=1", CUSTOM_CARD_OPACITY: 80 };

  it("drops a page background hosted elsewhere and keeps the rest", () => {
    expect(shownLookImages(look, false)).toEqual({ ...look, CUSTOM_PAGE_BG_URL: "" });
    expect(shownLookImages(look, true)).toBe(look);
  });

  it("keeps an upload or an Intra image", () => {
    for (const url of [`${WORKER_URL}/img/${"a".repeat(64)}/background`, "https://cdn.intra.42.fr/b.jpg"]) {
      expect(shownLookImages({ CUSTOM_PAGE_BG_URL: url }, false).CUSTOM_PAGE_BG_URL).toBe(url);
    }
    expect(
      shownLookImages({ CUSTOM_PAGE_BG_URL: "https://intra.42.fr.evil.example/b.jpg" }, false)
        .CUSTOM_PAGE_BG_URL,
    ).toBe("");
  });
});

describe("the event types file", () => {
  it("a cached file without event_types gives no filter instead of throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    await chrome.storage.local.set({ EVENT_TYPES_DATA: { data: { nope: 1 }, timestamp: Date.now() } });
    await expect(fetchEventTypes()).resolves.toEqual([]);
  });

  it("a worker answer that is not one is not cached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ event_types: [1, 2] }))));
    await expect(fetchEventTypes()).resolves.toEqual([]);
    expect((await chrome.storage.local.get("EVENT_TYPES_DATA")).EVENT_TYPES_DATA).toBeUndefined();
  });

  it("keeps the usable entries of a file and fixes the rest", async () => {
    await chrome.storage.local.set({
      EVENT_TYPES_DATA: {
        data: { event_types: { exam: { display: "Exam", keywords: ["exam", 4] }, odd: { keywords: "x" }, bad: null } },
        timestamp: Date.now(),
      },
    });
    await expect(fetchEventTypes()).resolves.toEqual([
      { label: "Exam", value: "exam" },
      { label: "odd", value: "odd" },
    ]);
  });
});

describe("stored values from a backup or the cloud", () => {
  it("are settings of this build, not keys every object has", () => {
    expect(isValidStoredValue("__proto__", {})).toBe(false);
    expect(isValidStoredValue("constructor", {})).toBe(false);
    expect(isValidStoredValue("toString", "x")).toBe(false);
  });

  it("a campus is an id, since it ends up in a worker URL", () => {
    expect(isValidStoredValue("CLUSTERS_CAMPUS", "")).toBe(true);
    expect(isValidStoredValue("CLUSTERS_CAMPUS", "21")).toBe(true);
    expect(isValidStoredValue("CLUSTERS_CAMPUS", "../admin")).toBe(false);
    expect(isValidStoredValue("CLUSTERS_CAMPUS", 21)).toBe(false);
  });

  it("a backup file with a __proto__ key pollutes nothing", () => {
    const out = sanitizeBackup(JSON.parse('{"__proto__":{"polluted":1},"CLUSTERS_CAMPUS":"a/b","FRIENDS_LIST":["x"]}'));
    expect(out).toEqual({ FRIENDS_LIST: ["x"] });
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("a TIG typed in the form", () => {
  const now = new Date(2026, 11, 19, 12).getTime();

  it("is refused at once when the save would drop it (over for 30 days)", () => {
    expect(makeTig("2026-10-01", "09:00", 2, "", 1, now)).toBeNull();
    expect(makeTig("2026-12-01", "09:00", 2, "", 1, now)).not.toBeNull();
  });
});

describe("a friend row", () => {
  const row = (login: string, seat: string) => {
    const friend = {
      ...buildFriendFromIntra(login, { displayname: "X" }, null, [], null),
      isOnline: true,
      lastSeen: seat,
    };
    const host = document.createElement("div");
    render(
      renderFriendRow(friend, {
        rank: -1,
        showCustomAvatars: false,
        deleteMode: false,
        selected: false,
        onAvatarToggle() {},
      }),
      host,
    );
    return host;
  };

  it("draws a friend with no login instead of throwing", () => {
    expect(() => row("", "e1r1p1")).not.toThrow();
  });

  it("keeps the seat inside the seat parameter of the map link", () => {
    const link = [...row("bob", "e1&x=1#y").querySelectorAll("a")].find((a) => a.href.includes("clusters"));
    expect(new URL(link!.href).searchParams.get("seat")).toBe("e1&x=1#y");
  });
});
