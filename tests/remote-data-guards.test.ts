/**
 * Values that come from another student, the campus file or a page event,
 * where a missing check crashed a widget or built a link nobody meant.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { RAINBOW_PALETTES, resolveRainbowColors } from "../src/features/logtime/rainbow-presets";

describe("a published rainbow palette id", () => {
  it.each(["constructor", "__proto__", "toString", "nope", "", null])("%s falls back to the classic rainbow", (id) => {
    expect(resolveRainbowColors(id)).toBe(RAINBOW_PALETTES.rainbow.colors.join(", "));
  });
  it("a known id is used", () => {
    expect(resolveRainbowColors("ocean")).toBe(RAINBOW_PALETTES.ocean.colors.join(", "));
  });
});

const MANIFEST = { campuses: [{ id: "9", name: "Lyon" }] };
let file: unknown;
let asked: string[] = [];

beforeEach(async () => {
  vi.resetModules();
  await chrome.storage.local.clear();
  asked = [];
  await chrome.storage.local.set({ CAMPUS_MANIFEST_V2: { manifest: MANIFEST, timestamp: Date.now() } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify(url.endsWith("/campuses.json") ? MANIFEST : file));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("the campus file", () => {
  const badgeUrl = async (base: string, name = "BDE") => {
    file = { clusters: [], definitions: {}, badgeBaseUrl: base, badges: { BDE: "bde" } };
    await chrome.storage.local.set({ CLUSTERS_CAMPUS: "9" });
    const { getBadgeUrl } = await import("../src/features/profile/header/badges");
    return getBadgeUrl(name);
  };

  it("gives a badge an http(s) link only", async () => {
    expect(await badgeUrl("https://badges.example/{name}")).toBe("https://badges.example/bde");
    vi.resetModules();
    await chrome.storage.local.remove("CAMPUS_DATA_9");
    expect(await badgeUrl("javascript:alert('{name}')")).toBeNull();
  });

  it("a badge called like an Object method has no link", async () => {
    expect(await badgeUrl("https://badges.example/{name}", "constructor")).toBeNull();
  });

  it("without a cluster list gives an empty one, and junk is refused instead of stored", async () => {
    const { loadCampusData, clearCampusConfigCache } = await import("../src/features/campus/campus");
    file = { transcripts: [] };
    await expect(loadCampusData("9")).resolves.toMatchObject({ clusters: [], transcripts: [] });
    await clearCampusConfigCache("9");
    file = ["junk"];
    await expect(loadCampusData("9")).rejects.toThrow();
    expect((await chrome.storage.local.get("CAMPUS_DATA_9")).CAMPUS_DATA_9).toBeUndefined();
  });
});

describe("the campus announced by the page", () => {
  it("is stored when it is an id, ignored when it is a path or not a string", async () => {
    file = { clusters: [], definitions: {} };
    const { ensureCampusData } = await import("../src/features/campus/campus");
    await ensureCampusData().catch(() => {});
    const announce = async (detail: unknown) => {
      document.dispatchEvent(new CustomEvent("42_CAMPUS_DETECTED", { detail }));
      await new Promise((r) => setTimeout(r, 5));
      return (await chrome.storage.local.get("CLUSTERS_CAMPUS")).CLUSTERS_CAMPUS;
    };
    expect(await announce("../../api/v1/public/stats?")).toBeUndefined();
    expect(await announce({ toString: () => "9" })).toBeUndefined();
    expect(await announce("9")).toBe("9");
    expect(asked.some((u) => u.includes("stats"))).toBe(false);
  });
});
