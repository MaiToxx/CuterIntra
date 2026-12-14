/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://profile-v3.intra.42.fr/" }
 *
 * Four small things ported from Better Intra (upstream):
 *  1. "Hide leading zero on level" (1.10.0): the profile card's "07" reads "7";
 *  2. a confirmation before the v3 shell's "back to v2" link (1.11.0);
 *  3. the selection guard (1.11.15): no stray selection when an Intra dialog
 *     closes on press;
 *  4. the Pace ring reads a negative day count as negative (1.11.2).
 * Each keeps upstream's conditions (element, text, link), which are the only
 * ones seen on the real Intra: the cases below pin them.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// What the profile card's styling pass starts besides the level: not under test.
vi.mock("../src/features/profile/header/personal-info.ts", () => ({
  initShortcutButtons: async () => {},
  initFriendBadge: async () => {},
}));
vi.mock("../src/features/campus/campus-flags.ts", async (original) => ({
  ...(await original<typeof import("../src/features/campus/campus-flags.ts")>()),
  injectCampusFlag: () => {},
}));

import { CONFIG_DEFAULT } from "../src/core/config.ts";
import { CLOUD_SYNC_KEYS, LOCAL_ONLY_KEYS } from "../src/core/config/keys.ts";
import { showConfirmDialog } from "../src/core/dom/confirm-dialog.ts";
import { initSelectionGuard } from "../src/core/dom/selection-guard.ts";
import { setLang, t } from "../src/core/i18n/i18n.ts";
import { BACK_TO_V2_HREF, initBackToV2Confirm } from "../src/core/intra/back-to-v2.ts";
import { isLiveKey } from "../src/features/hub/hubSettings.data.ts";
import { PROFILE_SETTINGS } from "../src/features/hub/settings/profile.ts";
import { initPace } from "../src/features/profile/cards/pace.ts";
import {
  initProfileCardStyling,
  watchLevelPadding,
} from "../src/features/profile/header/profile-card.ts";

const root = (file: string) => path.resolve(__dirname, "..", file);
const MAIN = readFileSync(root("src/main.ts"), "utf8").replace(/\r\n/g, "\n");
/** MutationObserver callbacks and the promises behind a click. */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

beforeAll(() => {
  // jsdom has <dialog> but neither showModal() nor close().
  const proto = HTMLDialogElement.prototype as unknown as {
    showModal: () => void;
    close: () => void;
  };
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
  document.body.replaceChildren();
  document.head.replaceChildren();
  getSelection()?.removeAllRanges();
  setLang("en");
  await (chrome.storage.local.clear as () => Promise<void>)();
});

// ---------------------------------------------------------------------------
// 1. Hide leading zero on level
// ---------------------------------------------------------------------------

const FIGURE_SPACE = "\u2007";
const TRIM_ATTR = "data-ft-level-trim";

/** The v3 profile card as profile-card.ts finds it, with its level number. */
function mountProfileCard(...level: string[]): { card: HTMLElement; h1: HTMLElement } {
  const card = document.createElement("div");
  const header = document.createElement("div");
  header.className = "flex flex-col lg:flex-row";
  const login = document.createElement("p");
  login.className = "text-sm";
  login.textContent = "student";
  header.appendChild(login);
  const levelRow = document.createElement("div");
  levelRow.className = "px-8 flex flex-row";
  const h1 = document.createElement("h1");
  h1.className = "text-4xl";
  h1.append(...level);
  levelRow.appendChild(h1);
  card.append(header, levelRow);
  document.body.appendChild(card);
  return { card, h1 };
}

const levelOn = () => chrome.storage.local.set({ PROFILE_LEVEL_NO_PADDING: true });

describe("hide leading zero on level", () => {
  it("is a synced Profile toggle, off by default, applied after a reload", () => {
    expect(CONFIG_DEFAULT.PROFILE_LEVEL_NO_PADDING).toBe(false);
    expect(CLOUD_SYNC_KEYS).toContain("PROFILE_LEVEL_NO_PADDING");
    expect(LOCAL_ONLY_KEYS).not.toContain("PROFILE_LEVEL_NO_PADDING");
    const def = PROFILE_SETTINGS.find((d) => d.key === "PROFILE_LEVEL_NO_PADDING")!;
    expect(def).toMatchObject({ feature: "profile", kind: "toggle", defaultValue: false });
    expect(def.label).toBe("Hide leading zero on level");
    expect(isLiveKey("PROFILE_LEVEL_NO_PADDING")).toBe(false);
  });

  it("leaves the level alone while the setting is off", async () => {
    const { card, h1 } = mountProfileCard("07");
    await watchLevelPadding(card);
    h1.firstChild!.nodeValue = "03";
    await flush();
    expect(h1.textContent).toBe("03");
    expect(h1.hasAttribute(TRIM_ATTR)).toBe(false);
  });

  it('shows "07" as "7": a figure space keeps the width, the attribute carries the look', async () => {
    await levelOn();
    const { card, h1 } = mountProfileCard("07");
    const node = h1.firstChild;
    await watchLevelPadding(card);
    expect(h1.textContent).toBe(`${FIGURE_SPACE}7`);
    expect(h1.hasAttribute(TRIM_ATTR)).toBe(true);
    // React's own text node, edited in place
    expect(h1.firstChild).toBe(node);
  });

  it("only touches a zero followed by one digit (upstream's rule)", async () => {
    await levelOn();
    for (const [shown, expected, trimmed] of [
      ["00", `${FIGURE_SPACE}0`, true],
      [" 09 ", `${FIGURE_SPACE}9`, true],
      ["10", "10", false],
      ["7", "7", false],
      ["007", "007", false],
      ["07.42", "07.42", false],
      ["", "", false],
    ] as const) {
      const { card, h1 } = mountProfileCard(shown);
      await watchLevelPadding(card);
      expect(h1.textContent, shown).toBe(expected);
      expect(h1.hasAttribute(TRIM_ATTR), shown).toBe(trimmed);
    }
  });

  it("follows the level React writes later (a cursus switch)", async () => {
    await levelOn();
    const { card, h1 } = mountProfileCard("07");
    await watchLevelPadding(card);

    h1.firstChild!.nodeValue = "12";
    await flush();
    expect(h1.textContent).toBe("12");
    expect(h1.hasAttribute(TRIM_ATTR)).toBe(false);

    h1.firstChild!.nodeValue = "03";
    await flush();
    expect(h1.textContent).toBe(`${FIGURE_SPACE}3`);
    expect(h1.hasAttribute(TRIM_ATTR)).toBe(true);

    // a replaced text node (textContent) is seen too
    h1.textContent = "05";
    await flush();
    expect(h1.textContent).toBe(`${FIGURE_SPACE}5`);
  });

  it("costs no profile pass: the watcher of profile.ts sees no child change", async () => {
    await levelOn();
    const { card, h1 } = mountProfileCard("07");
    const records: MutationRecord[] = [];
    const pass = new MutationObserver((r) => records.push(...r));
    pass.observe(document.body, { childList: true, subtree: true }); // as profile.ts does
    await watchLevelPadding(card);
    await flush();
    pass.disconnect();
    expect(h1.textContent).toBe(`${FIGURE_SPACE}7`);
    expect(records).toEqual([]);
  });

  it("falls back to textContent when the number is not one text node", async () => {
    await levelOn();
    const { card, h1 } = mountProfileCard("0", "7");
    await watchLevelPadding(card);
    expect(h1.textContent).toBe(`${FIGURE_SPACE}7`);
    expect(h1.hasAttribute(TRIM_ATTR)).toBe(true);
  });

  it("keeps the look of a level an earlier instance already trimmed", async () => {
    await levelOn();
    const { card, h1 } = mountProfileCard(`${FIGURE_SPACE}4`);
    await watchLevelPadding(card);
    expect(h1.textContent).toBe(`${FIGURE_SPACE}4`);
    expect(h1.hasAttribute(TRIM_ATTR)).toBe(true);
  });

  it("is started by the profile card's styling pass, whose sheet centres the digit", async () => {
    await chrome.storage.local.set({
      PROFILE_LEVEL_NO_PADDING: true,
      PROFILE_USE_MODERN_INFO_CARD: false,
    });
    const { h1 } = mountProfileCard("07");
    await initProfileCardStyling();
    expect(h1.textContent).toBe(`${FIGURE_SPACE}7`);
    const sheet = document.getElementById("ft-profile-card-styles")!.textContent!;
    expect(sheet).toMatch(
      /h1\.text-4xl\[data-ft-level-trim\]\s*\{\s*transform: translateX\(-0\.65ch\) scale\(1\.3\);/,
    );
    expect(sheet).toMatch(/:has\(h1\[data-ft-level-trim\]\)\s*\{\s*padding-left: 0\.5rem !important;/);
    // a second pass on the same card watches nothing twice
    await initProfileCardStyling();
    h1.firstChild!.nodeValue = "02";
    await flush();
    expect(h1.textContent).toBe(`${FIGURE_SPACE}2`);
  });
});

// ---------------------------------------------------------------------------
// 2. Confirm before switching back to v2
// ---------------------------------------------------------------------------

const confirmDialog = () => document.getElementById("ft-confirm-dialog") as HTMLDialogElement | null;
const dialogRoot = () => (confirmDialog()!.firstElementChild as HTMLElement).shadowRoot!;
const dialogButton = (label: string) =>
  [...dialogRoot().querySelectorAll("button")].find((b) => b.textContent!.trim() === label)!;

/**
 * A link as the v3 shell draws it. `reached` counts the clicks that get to
 * the link itself, where the Intra's own handler sits; it also stops jsdom
 * from trying to navigate.
 */
function mountLink(href: string, icon: string | null): { link: HTMLAnchorElement; target: Element; reached: () => number } {
  const link = document.createElement("a");
  link.href = href;
  let target: Element = link;
  if (icon) {
    target = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    target.setAttribute("class", `lucide ${icon}`);
    link.appendChild(target);
  } else link.textContent = "Switch to v3";
  let count = 0;
  link.addEventListener("click", (e) => {
    count++;
    e.preventDefault();
  });
  document.body.appendChild(link);
  return { link, target, reached: () => count };
}

const click = (target: Element, init: MouseEventInit = {}) =>
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));

describe("back to v2", () => {
  const leave = vi.fn();
  beforeAll(() => initBackToV2Confirm(leave));
  beforeEach(() => leave.mockClear());

  it("asks first, and keeps the click from the Intra's own handler", () => {
    const { target, reached } = mountLink(BACK_TO_V2_HREF, "lucide-undo2");
    // dispatchEvent answers false when the click was cancelled
    expect(click(target)).toBe(false);
    expect(reached()).toBe(0);
    expect(confirmDialog()).not.toBeNull();
    expect(confirmDialog()!.getAttribute("aria-label")).toBe("Switch back to v2?");
    expect(dialogRoot().querySelector("h3")!.textContent).toBe("Switch back to v2?");
    expect(dialogRoot().textContent).toContain("Cuter Intra is designed for v3");
    expect(leave).not.toHaveBeenCalled();
    // staying is the plain button, leaving the red one
    expect(dialogButton("Stay on v3").className).toContain("btn-ghost");
    expect(dialogButton("Switch to v2").className).toContain("btn-error");
    confirmDialog()!.close();
  });

  it("stays on v3 on Stay, on Escape and on a click outside", async () => {
    const { target } = mountLink(BACK_TO_V2_HREF, "lucide-undo2");
    click(target);
    dialogButton("Stay on v3").click();
    await flush();
    expect(confirmDialog()).toBeNull();

    click(target);
    confirmDialog()!.close(); // what Escape does
    await flush();
    expect(confirmDialog()).toBeNull();

    click(target);
    click(confirmDialog()!); // the backdrop
    await flush();
    expect(confirmDialog()).toBeNull();
    expect(leave).not.toHaveBeenCalled();
  });

  it("follows the link once confirmed", async () => {
    const { target } = mountLink(BACK_TO_V2_HREF, "lucide-undo2");
    click(target);
    dialogButton("Switch to v2").click();
    await flush();
    expect(leave).toHaveBeenCalledTimes(1);
    expect(leave).toHaveBeenCalledWith(BACK_TO_V2_HREF);
    expect(confirmDialog()).toBeNull();
  });

  it("speaks French", () => {
    setLang("fr");
    const { target } = mountLink(BACK_TO_V2_HREF, "lucide-undo2");
    click(target);
    expect(dialogRoot().querySelector("h3")!.textContent).toBe("Revenir à la v2\u00a0?");
    expect(dialogButton("Rester sur la v3")).toBeDefined();
    expect(dialogButton("Revenir à la v2")).toBeDefined();
    confirmDialog()!.close();
  });

  it("leaves every other link alone: same address without the icon, the icon on another address", () => {
    // our own v2 banner: "Switch to v3" has the same href
    const banner = mountLink(BACK_TO_V2_HREF, null);
    click(banner.target);
    expect(banner.reached()).toBe(1);
    const other = mountLink("https://profile-v3.intra.42.fr/users/someone", "lucide-undo2");
    click(other.target);
    expect(other.reached()).toBe(1);
    const otherIcon = mountLink(BACK_TO_V2_HREF, "lucide-arrow-left");
    click(otherIcon.target);
    expect(otherIcon.reached()).toBe(1);
    expect(confirmDialog()).toBeNull();
  });

  it("only takes a plain left click", () => {
    const { target, reached } = mountLink(BACK_TO_V2_HREF, "lucide-undo2");
    const others: MouseEventInit[] = [
      { button: 1 },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
    ];
    for (const init of others) click(target, init);
    expect(reached()).toBe(others.length);

    // a click something else already cancelled
    const cancel = (e: Event) => e.preventDefault();
    window.addEventListener("click", cancel, true);
    click(target);
    window.removeEventListener("click", cancel, true);
    expect(reached()).toBe(others.length + 1);
    expect(confirmDialog()).toBeNull();
  });

  it("is started by main.ts for every host, outside the feature switches", () => {
    const call = MAIN.indexOf("initBackToV2Confirm();");
    expect(call).toBeGreaterThan(MAIN.indexOf("const waitForIntra"));
    expect(call).toBeLessThan(MAIN.indexOf("for (const scriptId of activeScripts)"));
    // a statement of its own, with no host test in front: the link is what it looks for
    expect(MAIN.slice(MAIN.lastIndexOf("\n", call), call).trim()).toBe("");
  });
});

describe("the confirm dialog, as account.ts uses it", () => {
  it("keeps its heading and its colours without the new options", () => {
    void showConfirmDialog({ message: "Restore?", confirmLabel: "Restore" });
    expect(confirmDialog()!.getAttribute("aria-label")).toBe("Restore cloud settings");
    expect(dialogRoot().querySelector("h3")!.textContent).toBe("Restore cloud settings");
    expect(dialogButton("Cancel").className).toContain("btn-error");
    expect(dialogButton("Restore").className).toContain("btn-success");
    confirmDialog()!.close();
  });
});

// ---------------------------------------------------------------------------
// 3. Selection guard
// ---------------------------------------------------------------------------

/**
 * One press that starts on `from` and ends on the page; says whether the
 * selection the browser would start meanwhile was cancelled.
 */
function press(from: Element, init: MouseEventInit = {}): boolean {
  from.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true, ...init }));
  const start = new Event("selectstart", { bubbles: true, cancelable: true });
  document.body.dispatchEvent(start);
  document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  return start.defaultPrevented;
}

function el(tag: string, attrs: Record<string, string> = {}, parent: Node = document.body): HTMLElement {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  parent.appendChild(node);
  return node;
}

function selectPage(): void {
  const range = document.createRange();
  range.selectNodeContents(document.body);
  getSelection()!.addRange(range);
}

describe("selection guard", () => {
  beforeAll(() => {
    initSelectionGuard();
    initSelectionGuard(); // once per page, however often it is asked
  });

  it("cancels the selection a press outside an open dialog would start", () => {
    const open: Record<string, string>[] = [{ role: "dialog" }, { "aria-modal": "true" }];
    for (const attrs of open) {
      document.body.replaceChildren();
      el("div", attrs);
      expect(press(el("p")), JSON.stringify(attrs)).toBe(true);
    }
  });

  it("counts the backdrop as outside, even in the dialog's portal wrapper", () => {
    const portal = el("div");
    el("div", { role: "dialog" }, portal);
    expect(press(el("div", {}, portal))).toBe(true);
  });

  it("lets text inside the dialog be selected", () => {
    const dialog = el("div", { role: "dialog" });
    expect(press(el("p", {}, dialog))).toBe(false);
  });

  it("does nothing while no dialog is open", () => {
    expect(press(el("p"))).toBe(false);
  });

  it("ignores the modals the Intra keeps in the page, hidden", () => {
    const hidden: Record<string, string>[] = [
      { role: "dialog", style: "display: none" },
      { role: "dialog", style: "visibility: hidden" },
      { role: "dialog", "aria-hidden": "true" },
    ];
    for (const attrs of hidden) {
      document.body.replaceChildren();
      el("div", attrs);
      expect(press(el("p")), JSON.stringify(attrs)).toBe(false);
    }
  });

  it("drops what was selected anyway when the press ends, and only then", () => {
    const page = el("p");
    page.textContent = "behind the dialog";
    selectPage();
    press(page); // no dialog: the reader's selection is theirs
    expect(getSelection()!.rangeCount).toBe(1);

    el("div", { role: "dialog" });
    press(page);
    expect(getSelection()!.rangeCount).toBe(0);
  });

  it("is over with the press: a later selection is not cancelled", () => {
    el("div", { role: "dialog" });
    expect(press(el("p"))).toBe(true);
    const later = new Event("selectstart", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it("never arms on our own modal dialogs: backdrop and shadow content are inside", () => {
    const dialog = el("dialog", { open: "" });
    const host = el("div", {}, dialog);
    const inner = document.createElement("p");
    host.attachShadow({ mode: "open" }).appendChild(inner);
    expect(press(dialog)).toBe(false); // a press on a modal's backdrop targets the dialog
    expect(press(inner)).toBe(false);
    // the dialog does count as open: only where the press starts kept the guard off
    expect(press(el("p"))).toBe(true);
  });

  it("is installed by main.ts at start-up, before the page features", () => {
    const call = MAIN.indexOf("\ninitSelectionGuard();");
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(MAIN.indexOf("async function runBetterIntra"));
  });
});

// ---------------------------------------------------------------------------
// 4. Pace ring: a negative day count
// ---------------------------------------------------------------------------

const SVG_NS = "http://www.w3.org/2000/svg";
const CIRCUMFERENCE = 100;

/** The Intra's Pace card: the days ring, four bars and their four labels. */
function mountPace(count: string, total: string) {
  const row = el("div", { class: "flex flex-row items-center" });
  const ring = el("div", { class: "w-2/5" }, row);
  const title = el("p", {}, ring);
  title.textContent = "Elapsed time";
  const svg = document.createElementNS(SVG_NS, "svg");
  const arc = document.createElementNS(SVG_NS, "path");
  arc.setAttribute("stroke-dasharray", String(CIRCUMFERENCE));
  arc.setAttribute("stroke-dashoffset", "as the Intra drew it");
  const countText = document.createElementNS(SVG_NS, "text");
  countText.textContent = count;
  const totalText = document.createElementNS(SVG_NS, "text");
  totalText.textContent = total;
  svg.append(arc, countText, totalText);
  ring.appendChild(svg);

  const column = el("div", {}, row);
  const bars = el("div", { class: "flex flex-wrap-reverse" }, column);
  const labels = el("div", { class: "h-8 flex" }, column);
  for (let i = 0; i < 4; i++) {
    el("div", { class: "rounded-3xl" }, bars);
    el("div", {}, labels);
  }

  // the logtime payload is what makes pace.ts look at the card
  initPace();
  document.dispatchEvent(new CustomEvent("42_LOGTIME_DATA", { detail: {} }));
  return {
    toggle: () => svg.dispatchEvent(new MouseEvent("click", { bubbles: true })),
    read: () => ({
      title: title.textContent,
      count: countText.textContent,
      total: totalText.textContent,
      offset: arc.getAttribute("stroke-dashoffset"),
      clickable: svg.style.cursor === "pointer",
    }),
  };
}

describe("pace ring", () => {
  it("toggles elapsed and left for an ordinary count", () => {
    const ring = mountPace("120 days", "On 365");
    expect(ring.read().clickable).toBe(true);
    ring.toggle();
    expect(ring.read()).toMatchObject({ title: "Time left", count: "245 days", total: "Of 365" });
    expect(Number(ring.read().offset)).toBeCloseTo(CIRCUMFERENCE * (245 / 365));
    ring.toggle();
    expect(ring.read()).toMatchObject({ title: "Elapsed time", count: "120 days", total: "Of 365" });
    // the same arc in both views: the days already spent
    expect(Number(ring.read().offset)).toBeCloseTo(CIRCUMFERENCE * (1 - 120 / 365));
  });

  it("reads a negative count as negative, and then leaves the Intra's ring as it is", () => {
    // Before: "-12" was read as 12, and a click wrote "353 days" left.
    const ring = mountPace("-12 days", "On 365");
    const native = ring.read();
    expect(native.clickable).toBe(false);
    ring.toggle();
    ring.toggle();
    expect(ring.read()).toEqual(native);
    expect(native).toMatchObject({
      title: "Elapsed time",
      count: "-12 days",
      total: "On 365",
      offset: "as the Intra drew it",
    });
  });

  it("draws a full ring, never a negative offset, once the total is passed", () => {
    const ring = mountPace("400 days", "On 365");
    ring.toggle();
    expect(ring.read()).toMatchObject({ title: "Time left", count: "0 days", offset: "0" });
    ring.toggle();
    // Before: 100 * (1 - 400 / 365), a negative offset.
    expect(ring.read()).toMatchObject({ title: "Elapsed time", count: "400 days", offset: "0" });
  });

  it("keeps the singular and the first and last day", () => {
    const first = mountPace("0 days", "On 365");
    first.toggle();
    expect(first.read()).toMatchObject({ count: "365 days", offset: String(CIRCUMFERENCE) });
    document.body.replaceChildren();
    const last = mountPace("364 days", "On 365");
    last.toggle();
    expect(last.read().count).toBe("1 day");
  });
});

// ---------------------------------------------------------------------------
// The French of these four
// ---------------------------------------------------------------------------

describe("upstream-small.json", () => {
  const catalog = JSON.parse(
    readFileSync(root("src/core/i18n/fr/upstream-small.json"), "utf8"),
  ) as Record<string, string>;

  it("follows the French style: U+00A0 before : ; ! ? and inside « », the apostrophe ’", () => {
    for (const [english, french] of Object.entries(catalog)) {
      expect(french, english).not.toMatch(/(^|[^\u00a0])[:;!?»]|«([^\u00a0]|$)/);
      expect(french, english).not.toContain("'");
    }
  });

  it("is what t() answers in French", () => {
    setLang("fr");
    expect(t("Stay on v3")).toBe(catalog["Stay on v3"]);
    expect(t("Hide leading zero on level")).toBe("Masquer le zéro devant le niveau");
  });
});
