// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import pkg from "../package.json";
import { compareVersions } from "../src/core/update-check.ts";
import {
  WHATS_NEW,
  WHATS_NEW_SEEN_KEY,
  featureRelease,
  markGearWhenNew,
  openWhatsNew,
  resetWhatsNewSeen,
  whatsNewPending,
} from "../src/features/hub/whats-new.ts";

const installed = featureRelease(pkg.version);

beforeEach(async () => {
  await chrome.storage.local.clear();
  // each test is a new page: what the last one read is gone
  resetWhatsNewSeen();
  document.body.innerHTML = "";
  // jsdom has no <dialog> methods
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

describe("the notes", () => {
  it("have an entry for the installed feature release, newest first, three at most", () => {
    // a release without notes would never show the dialog: add the entry with the version bump
    expect(compareVersions(`${WHATS_NEW[0].release}.0`, `${installed}.0`)).toBeGreaterThanOrEqual(0);
    expect(WHATS_NEW.length).toBeLessThanOrEqual(3);
    const releases = WHATS_NEW.map((entry) => entry.release);
    expect([...releases].sort((a, b) => compareVersions(`${b}.0`, `${a}.0`))).toEqual(releases);
    for (const entry of WHATS_NEW) {
      expect(entry.release).toMatch(/^\d+\.\d+$/);
      expect(entry.notes().length).toBeGreaterThan(0);
    }
  });

  it("ignore the patch number", () => {
    expect(featureRelease("1.26.3")).toBe("1.26");
  });
});

describe("pending", () => {
  it("is true until the installed feature release was opened", async () => {
    if (!WHATS_NEW.some((entry) => entry.release === installed)) return;
    expect(await whatsNewPending(pkg.version)).toBe(true);
    await chrome.storage.local.set({ [WHATS_NEW_SEEN_KEY]: "0.1" });
    resetWhatsNewSeen();
    expect(await whatsNewPending(pkg.version)).toBe(true);
    await chrome.storage.local.set({ [WHATS_NEW_SEEN_KEY]: installed });
    resetWhatsNewSeen();
    expect(await whatsNewPending(pkg.version)).toBe(false);
  });

  it("is read once per page, and follows the notes opened in another tab", async () => {
    if (!WHATS_NEW.some((entry) => entry.release === installed)) return;
    const storage = chrome.storage as unknown as { onChanged?: unknown };
    const listeners: ((changes: object, area: string) => void)[] = [];
    storage.onChanged = { addListener: (fn: (c: object, a: string) => void) => listeners.push(fn) };
    const get = vi.spyOn(chrome.storage.local, "get");
    try {
      expect(await whatsNewPending(pkg.version)).toBe(true);
      expect(await whatsNewPending(pkg.version)).toBe(true);
      expect(get).toHaveBeenCalledTimes(1);
      // another tab opened them: its write reaches this page as a change
      for (const fn of listeners) fn({ [WHATS_NEW_SEEN_KEY]: { newValue: installed } }, "local");
      expect(await whatsNewPending(pkg.version)).toBe(false);
      expect(get).toHaveBeenCalledTimes(1);
    } finally {
      get.mockRestore();
      delete storage.onChanged;
    }
  });
});

describe("the gear and the dialog", () => {
  const gear = () => {
    const a = document.createElement("a");
    a.id = "hub-gear-btn";
    document.body.append(a);
    return a;
  };

  it("puts one dot on the gear, and opening the notes removes it and remembers", async () => {
    if (!WHATS_NEW.some((entry) => entry.release === installed)) return;
    const a = gear();
    await markGearWhenNew(a, pkg.version);
    await markGearWhenNew(a, pkg.version);
    expect(a.querySelectorAll(".ft-new-dot")).toHaveLength(1);

    await openWhatsNew(pkg.version);
    const dialog = document.getElementById("ft-whats-new") as HTMLDialogElement;
    expect(dialog.hasAttribute("open")).toBe(true);
    const text = dialog.firstElementChild!.shadowRoot!.textContent!;
    for (const entry of WHATS_NEW) {
      expect(text).toContain(entry.release);
      for (const note of entry.notes()) expect(text).toContain(note);
    }
    expect(a.querySelector(".ft-new-dot")).toBeNull();
    expect((await chrome.storage.local.get(WHATS_NEW_SEEN_KEY))[WHATS_NEW_SEEN_KEY]).toBe(installed);
    expect(await whatsNewPending(pkg.version)).toBe(false);

    dialog.firstElementChild!.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    expect(document.getElementById("ft-whats-new")).toBeNull();
  });

  it("leaves the gear alone once the notes were read", async () => {
    await chrome.storage.local.set({ [WHATS_NEW_SEEN_KEY]: installed });
    const a = gear();
    await markGearWhenNew(a, pkg.version);
    expect(a.querySelector(".ft-new-dot")).toBeNull();
  });
});
