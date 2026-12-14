/**
 * The three-way merge behind the settings sync (src/features/account/
 * sync-merge.ts): which settings differ between this browser and the cloud
 * copy, and which of them are real conflicts once the last synced state says
 * who changed what.
 */
import { describe, it, expect } from "vitest";
import { mergeSettings, sameValue } from "../src/features/account/sync-merge.ts";

const none = { take: [], keep: [], conflicts: [] };

describe("sameValue", () => {
  it("compares plain values strictly", () => {
    expect(sameValue(1, 1)).toBe(true);
    expect(sameValue("a", "a")).toBe(true);
    expect(sameValue(null, null)).toBe(true);
    expect(sameValue(1, "1")).toBe(false);
    expect(sameValue(0, false)).toBe(false);
    expect(sameValue("", null)).toBe(false);
    expect(sameValue(null, {})).toBe(false);
    expect(sameValue(undefined, null)).toBe(false);
  });

  it("compares lists item by item, in their order", () => {
    expect(sameValue(["bob", "eve"], ["bob", "eve"])).toBe(true);
    expect(sameValue(["bob", "eve"], ["eve", "bob"])).toBe(false);
    expect(sameValue(["bob"], ["bob", "eve"])).toBe(false);
    expect(sameValue([], [])).toBe(true);
    // a list is not the object with the same indexes
    expect(sameValue(["a"], { 0: "a" })).toBe(false);
  });

  it("compares objects key by key, whatever the order of the keys", () => {
    expect(sameValue({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameValue({ a: 1, b: 2 }, { a: 1, c: 2 })).toBe(false);
    // JSON drops a key that holds undefined: both spell the same value
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  });

  it("goes as deep as the value does (shortcuts, presets)", () => {
    const links = [{ name: "Intra", url: "https://intra.42.fr" }];
    expect(sameValue(links, [{ url: "https://intra.42.fr", name: "Intra" }])).toBe(true);
    expect(sameValue(links, [{ name: "Intra", url: "https://intra.42.fr/" }])).toBe(false);
  });
});

describe("mergeSettings with the last synced state", () => {
  const base = { GOAL: 140, THEME: "dark", FRIENDS: ["bob"] };

  it("nothing differs: nothing to do", () => {
    expect(mergeSettings(base, { ...base }, { ...base })).toEqual(none);
  });

  it("changed only on this browser: kept, to be pushed", () => {
    expect(mergeSettings(base, { ...base, GOAL: 150 }, { ...base })).toEqual({
      ...none,
      keep: ["GOAL"],
    });
  });

  it("changed only in the cloud: taken", () => {
    expect(mergeSettings(base, { ...base }, { ...base, THEME: "light" })).toEqual({
      ...none,
      take: ["THEME"],
    });
  });

  it("changed on both sides to the same value: not a difference", () => {
    expect(
      mergeSettings(base, { ...base, GOAL: 150 }, { ...base, GOAL: 150 }),
    ).toEqual(none);
  });

  it("changed on both sides to different values: a conflict, and only that setting", () => {
    expect(
      mergeSettings(
        base,
        { GOAL: 150, THEME: "dark", FRIENDS: ["bob", "eve"] },
        { GOAL: 160, THEME: "light", FRIENDS: ["bob"] },
      ),
    ).toEqual({ take: ["THEME"], keep: ["FRIENDS"], conflicts: ["GOAL"] });
  });

  it("lists and objects are compared by value, not by identity or key order", () => {
    const structured = { LINKS: [{ name: "a", url: "u" }], CARDS: { x: 1, y: 2 } };
    const local = { LINKS: [{ url: "u", name: "a" }], CARDS: { y: 2, x: 1 } };
    const cloud = { LINKS: [{ name: "a", url: "u" }], CARDS: { x: 1, y: 3 } };
    // LINKS is the same list; CARDS changed in the cloud only
    expect(mergeSettings(structured, local, cloud)).toEqual({ ...none, take: ["CARDS"] });
    // a friend added here, another one there: the two lists differ
    expect(
      mergeSettings({ F: ["bob"] }, { F: ["bob", "eve"] }, { F: ["bob", "dan"] }),
    ).toEqual({ ...none, conflicts: ["F"] });
    // the same friends in another order is a change too: the order is the setting
    expect(mergeSettings({ F: ["a", "b"] }, { F: ["a", "b"] }, { F: ["b", "a"] })).toEqual({
      ...none,
      take: ["F"],
    });
  });

  it("a setting the cloud does not hold is never a difference: a push adds it", () => {
    expect(mergeSettings(base, { ...base, NEW: true }, { ...base })).toEqual(none);
    expect(mergeSettings({ ...base, GONE: 1 }, { ...base, GONE: 2 }, { ...base })).toEqual(none);
    expect(mergeSettings(base, { ...base, U: 1 }, { ...base, U: undefined })).toEqual(none);
  });

  it("a setting this browser does not hold is taken from the cloud", () => {
    expect(mergeSettings(base, { ...base }, { ...base, NEW: true })).toEqual({
      ...none,
      take: ["NEW"],
    });
  });

  it("a setting the last synced state does not hold: a conflict when both sides differ", () => {
    // nothing says who changed it
    expect(mergeSettings(base, { ...base, NEW: 1 }, { ...base, NEW: 2 })).toEqual({
      ...none,
      conflicts: ["NEW"],
    });
    expect(mergeSettings(base, { ...base, NEW: 1 }, { ...base, NEW: 1 })).toEqual(none);
  });

  it("null is a value: a setting emptied on one side only is that side's change", () => {
    const b = { ACCOUNT: { id: 1 } };
    expect(mergeSettings(b, { ACCOUNT: null }, { ACCOUNT: { id: 1 } })).toEqual({
      ...none,
      keep: ["ACCOUNT"],
    });
    expect(mergeSettings(b, { ACCOUNT: { id: 1 } }, { ACCOUNT: null })).toEqual({
      ...none,
      take: ["ACCOUNT"],
    });
  });

  it("looks only at the keys it is given", () => {
    expect(
      mergeSettings(base, { ...base, GOAL: 1, THEME: "x" }, { ...base, GOAL: 2, THEME: "y" }, ["GOAL"]),
    ).toEqual({ ...none, conflicts: ["GOAL"] });
  });

  it("changes nothing in what it is given", () => {
    const local = { ...base, GOAL: 150 };
    const cloud = { ...base, THEME: "light" };
    const copies = JSON.stringify([base, local, cloud]);
    mergeSettings(base, local, cloud);
    expect(JSON.stringify([base, local, cloud])).toBe(copies);
  });
});

describe("mergeSettings without a last synced state", () => {
  it("every setting that differs is a conflict: nothing says who changed it", () => {
    expect(
      mergeSettings(null, { GOAL: 150, THEME: "dark", SAME: 1 }, { GOAL: 140, THEME: "light", SAME: 1 }),
    ).toEqual({ ...none, conflicts: ["GOAL", "THEME"] });
  });

  it("still ignores what the cloud does not hold, and takes what only it holds", () => {
    expect(mergeSettings(null, { ONLY_HERE: 1 }, { ONLY_THERE: 2 })).toEqual({
      ...none,
      take: ["ONLY_THERE"],
    });
  });
});
