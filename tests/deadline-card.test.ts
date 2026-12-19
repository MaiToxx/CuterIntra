// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetConfigCache } from "../src/core/config.ts";
import {
  DEADLINE_ID,
  initDeadlineCard,
  readDeadline,
  resetDeadlineCard,
} from "../src/features/profile/cards/deadline.ts";

/** The Pace widget as Better Intra reads it: label and date four levels under the card's body. */
function widget(label: string, date: string, color = ""): HTMLElement {
  document.body.innerHTML = `
    <div id="root"><div><div><div id="top">
      <div id="block"><p>${label}</p><p style="color:${color}">${date}</p></div>
    </div></div></div><div id="ring"><svg></svg></div></div>`;
  return document.getElementById("block")!;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  Object.defineProperty(window, "location", {
    value: new URL("https://profile-v3.intra.42.fr/"),
    writable: true,
    configurable: true,
  });
  await chrome.storage.local.clear();
  resetConfigCache();
  resetDeadlineCard();
});

afterEach(() => {
  resetDeadlineCard();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("readDeadline", () => {
  const now = new Date(2026, 11, 14, 12).getTime();

  it("reads a day/month/year date and counts the days left", () => {
    const d = readDeadline(widget("Milestone deadline", "24/12/2026"), now);
    expect(d).toMatchObject({ label: "24/12/2026", daysLeft: 10, red: false, blackhole: false });
  });

  it("never counts below zero for a date that has passed", () => {
    expect(readDeadline(widget("Milestone deadline", "01/12/2026"), now)?.daysLeft).toBe(0);
  });

  it("tells a red date and a blackhole label", () => {
    const d = readDeadline(widget("Blackholed at", "3/1/2027", "rgb(234, 52, 35)"), now);
    expect(d).toMatchObject({ label: "3/1/2027", red: true, blackhole: true });
  });

  it("gives nothing without a date", () => {
    expect(readDeadline(widget("Milestone deadline", "soon"), now)).toBeNull();
  });
});

describe("initDeadlineCard", () => {
  it("does nothing while the setting is off (the default)", async () => {
    widget("Milestone deadline", "24/12/2099");
    await initDeadlineCard();
    await settle();
    expect(document.getElementById(DEADLINE_ID)).toBeNull();
    expect(document.getElementById("root")!.hasAttribute("data-ft-deadline")).toBe(false);
  });

  it("adds the card to the widget and hides the rest without removing it", async () => {
    await chrome.storage.local.set({ PROFILE_DEADLINE_CARD: true });
    resetConfigCache();
    widget("Milestone deadline", "24/12/2099");
    await initDeadlineCard();
    await settle();
    const card = document.getElementById(DEADLINE_ID)!;
    expect(card.parentElement!.parentElement!.id).toBe("root");
    expect(card.textContent).toContain("Milestone deadline");
    expect(card.textContent).toContain("24/12/2099");
    expect(card.textContent).toMatch(/\d+ days left/);
    expect(document.getElementById("root")!.hasAttribute("data-ft-deadline")).toBe(true);
    // the Intra's own nodes are still there for React
    expect(document.getElementById("block")).not.toBeNull();
    expect(document.getElementById("ring")).not.toBeNull();
    expect(document.getElementById("ft-deadline-style")!.textContent).toContain("display:none");
  });

  it("a widget React redraws gets its card back, with the date it shows now", async () => {
    await chrome.storage.local.set({ PROFILE_DEADLINE_CARD: true });
    resetConfigCache();
    // already in the page: drawn at once, inside the watcher's first run
    widget("Milestone deadline", "24/12/2099");
    await initDeadlineCard();
    await settle();
    expect(document.getElementById(DEADLINE_ID)!.textContent).toContain("24/12/2099");

    // React mounts a new widget (a cursus switch): the card went with the old one
    widget("Milestone deadline", "02/03/2100");
    await initDeadlineCard();
    await settle();
    expect(document.getElementById(DEADLINE_ID)!.textContent).toContain("02/03/2100");

    // the same widget writes another date in place
    document.querySelector("#block p:last-child")!.textContent = "05/05/2100";
    await initDeadlineCard();
    await settle();
    expect(document.querySelectorAll(`#${DEADLINE_ID}`)).toHaveLength(1);
    expect(document.getElementById(DEADLINE_ID)!.textContent).toContain("05/05/2100");
  });

  it("leaves the days out when the countdown is off, and is drawn once", async () => {
    await chrome.storage.local.set({ PROFILE_DEADLINE_CARD: true, PROFILE_DEADLINE_COUNTDOWN: false });
    resetConfigCache();
    widget("Blackholed at", "24/12/2099");
    await initDeadlineCard();
    await settle();
    await initDeadlineCard();
    await settle();
    expect(document.querySelectorAll(`#${DEADLINE_ID}`)).toHaveLength(1);
    const card = document.getElementById(DEADLINE_ID)!;
    expect(card.querySelector(".ft-dl-title")!.textContent).toBe("Blackhole");
    expect(card.querySelector(".ft-dl-left")).toBeNull();
    expect(card.querySelector<HTMLElement>(".ft-dl-date")!.title).toMatch(/days left/);
  });

  it("stays out of every page but the dashboard and a profile", async () => {
    await chrome.storage.local.set({ PROFILE_DEADLINE_CARD: true });
    resetConfigCache();
    widget("Milestone deadline", "24/12/2099");
    (window as unknown as { location: URL }).location = new URL("https://profile-v3.intra.42.fr/settings");
    await initDeadlineCard();
    await settle();
    expect(document.getElementById(DEADLINE_ID)).toBeNull();
    (window as unknown as { location: URL }).location = new URL("https://profile-v3.intra.42.fr/users/someone");
    await initDeadlineCard();
    await settle();
    expect(document.getElementById(DEADLINE_ID)).not.toBeNull();
  });

  it("stops looking on a page that has no widget", async () => {
    vi.useFakeTimers();
    await chrome.storage.local.set({ PROFILE_DEADLINE_CARD: true });
    resetConfigCache();
    document.body.innerHTML = "<p>Nothing here</p>";
    await initDeadlineCard();
    await vi.advanceTimersByTimeAsync(11_000);
    widget("Milestone deadline", "24/12/2099");
    await initDeadlineCard();
    await vi.advanceTimersByTimeAsync(500);
    expect(document.getElementById(DEADLINE_ID)).toBeNull();
  });
});
