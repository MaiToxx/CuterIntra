/**
 * Two ports from Better Intra (upstream), in the fork's own structure:
 *
 * - 1.10.0: a weekend without logtime no longer ends a streak, and the
 *   records badge opens a popover (four tiles, the days they cover). The
 *   streak used to stop at every Saturday: a student who comes Monday to
 *   Friday never saw more than 5.
 * - 1.11.8: a monthly goal at 99.5 % showed "100%" and the rainbow of a
 *   goal reached, half an hour before it was.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "lit-html";
import { computeRecords, type LogtimeRecords } from "../src/features/logtime/records";
import {
  renderContainer,
  renderHeaderContent,
  renderMonthCard,
} from "../src/features/logtime/render";
import { renderCompactMonthGroup } from "../src/features/logtime/compact";
import {
  RECORDS_POPOVER_ID,
  closeRecordsPopover,
} from "../src/features/logtime/records-popover";
import { goalProgress } from "../src/features/logtime/utils";
import { setLang } from "../src/core/i18n/i18n";
import type { LogtimeConfig } from "../src/features/logtime/types";

// Wednesday 23 September 2026, afternoon. Friday is the 18th, Monday the 21st.
const now = new Date(2026, 8, 23, 15, 0);
const at = (day: number, hour = 12) => new Date(2026, 8, day, hour);

afterEach(() => {
  closeRecordsPopover();
  document.body.replaceChildren();
  setLang("en");
});

describe("a streak and the weekend", () => {
  it("is not broken by a weekend without logtime, which is not counted either", () => {
    const stats = {
      "2026-09-17": "05:00:00", // Thu
      "2026-09-18": "05:00:00", // Fri
      "2026-09-19": "00:00:00", // Sat, a zero the Intra sends
      // Sunday the 20th: not in the payload at all
      "2026-09-21": "05:00:00", // Mon
      "2026-09-22": "05:00:00",
      "2026-09-23": "05:00:00",
    };
    expect(computeRecords(stats, now)).toMatchObject({
      currentStreak: 5,
      longestStreak: 5,
      streakStart: "2026-09-17",
    });
  });

  it("counts a weekend day that had logtime", () => {
    const stats = {
      "2026-09-18": "05:00:00", // Fri
      "2026-09-19": "02:00:00", // Sat
      "2026-09-21": "05:00:00", // Mon: only Sunday is skipped
      "2026-09-22": "05:00:00",
      "2026-09-23": "05:00:00",
    };
    expect(computeRecords(stats, now)).toMatchObject({ currentStreak: 5, longestStreak: 5 });
    // Sunday alone, between an empty Saturday and Monday
    const sunday = { "2026-09-18": "05:00:00", "2026-09-20": "01:00:00", "2026-09-21": "05:00:00" };
    expect(computeRecords(sunday, at(21))).toMatchObject({ currentStreak: 3, longestStreak: 3 });
  });

  it("is broken by a weekday without logtime", () => {
    const stats = {
      "2026-09-14": "05:00:00", // Mon
      "2026-09-15": "05:00:00",
      "2026-09-16": "05:00:00", // Wed
      // Thursday the 17th missed
      "2026-09-18": "05:00:00", // Fri
      "2026-09-21": "05:00:00", // Mon
      "2026-09-22": "05:00:00",
      "2026-09-23": "05:00:00",
    };
    expect(computeRecords(stats, now)).toMatchObject({
      currentStreak: 4,
      longestStreak: 4,
      streakStart: "2026-09-18",
    });
    // a missed Friday ends it too: the weekend after it forgives nothing
    const friday = { "2026-09-17": "05:00:00", "2026-09-21": "05:00:00" };
    expect(computeRecords(friday, at(21))).toMatchObject({ currentStreak: 1, longestStreak: 1 });
  });

  it("is still running on a weekend and on Monday morning, and over on Tuesday", () => {
    const stats = { "2026-09-17": "05:00:00", "2026-09-18": "05:00:00" }; // Thu, Fri
    for (const day of [19, 20, 21]) {
      expect(computeRecords(stats, at(day, 9))!.currentStreak).toBe(2);
    }
    expect(computeRecords(stats, at(22, 9))).toMatchObject({
      currentStreak: 0,
      streakStart: "",
      longestStreak: 2,
    });
  });

  // computeRecords() only looks at the gaps between days with logtime. The
  // rule written the long way, one calendar day at a time, must agree.
  it("agrees with the rule walked one day at a time, on 400 random calendars", () => {
    const key = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const weekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
    const walked = (active: Set<string>, today: Date) => {
      const days = [...active].sort();
      let longest = 0;
      let run = 0;
      for (const d = new Date(`${days[0]}T00:00:00`); key(d) <= days[days.length - 1]; d.setDate(d.getDate() + 1)) {
        if (active.has(key(d))) longest = Math.max(longest, ++run);
        else if (!weekend(d)) run = 0;
      }
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      if (!active.has(key(d))) d.setDate(d.getDate() - 1);
      let current = 0;
      for (; key(d) >= days[0]; d.setDate(d.getDate() - 1)) {
        if (active.has(key(d))) current++;
        else if (!weekend(d)) break;
      }
      return { currentStreak: current, longestStreak: longest };
    };

    let seed = 42;
    const random = () => (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
    for (let i = 0; i < 400; i++) {
      const density = 0.3 + random() * 0.65;
      const stats: Record<string, string> = {};
      // ten weeks from 20 July 2026 or later: some runs go past the end of
      // October, a DST change where the zone has one
      const first = new Date(2026, 6, 20 + Math.floor(random() * 40));
      for (let n = 0; n < 70; n++) {
        const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + n);
        if (random() < density) stats[key(d)] = "01:00:00";
      }
      if (Object.keys(stats).length === 0) continue;
      const today = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 60 + Math.floor(random() * 14), 10);
      const active = new Set(Object.keys(stats));
      expect(computeRecords(stats, today), `${JSON.stringify(Object.keys(stats))} on ${key(today)}`).toMatchObject(
        walked(active, today),
      );
    }
  });

  it("gives the days the records are computed over", () => {
    const stats = { "2024-04-17": "02:00:00", "2026-09-22": "00:00:00", "2026-09-21": "03:00:00" };
    expect(computeRecords(stats, now)!.range).toEqual({ from: "2024-04-17", to: "2026-09-21" });
  });
});

function makeConfig(over: Partial<LogtimeConfig> = {}): LogtimeConfig {
  return {
    show_tacos: false,
    show_goal: true,
    show_average: true,
    show_records: true,
    emoji: "🌮",
    divisor: 1,
    rate: 1,
    max_earnings: 0,
    goal_hours: 140,
    show_days_mode: "date",
    calendar_color: "#00bcba",
    labels_color: "#000000",
    rainbow_colors: "#f00, #0f0",
    disable_animations: false,
    calendar_view: "normal",
    ...over,
  } as LogtimeConfig;
}

const STATS = {
  "2026-09-18": "02:00:00", // Fri
  "2026-09-21": "03:00:00", // Mon
  "2026-09-22": "11:20:00",
  "2026-09-23": "01:00:00",
};

/** The widget as logtime.ts draws it: the header in its card, in the themed wrapper. */
function widget() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  const draw = (records: LogtimeRecords | null, recordsHidden = false) =>
    render(
      renderContainer(
        renderHeaderContent("23/09", {}, makeConfig(), "normal", vi.fn(), "#00bcba", "#fff", false, records, recordsHidden),
        [],
        "dark",
        makeConfig(),
      ),
      shadow,
    );
  draw(computeRecords(STATS, now));
  const badge = shadow.querySelector<HTMLButtonElement>(".lt-records-badge")!;
  const popover = () => shadow.getElementById(RECORDS_POPOVER_ID);
  return { shadow, draw, badge, popover };
}

const press = (target: EventTarget, type: string, init: EventInit & { key?: string } = {}) =>
  target.dispatchEvent(
    type === "keydown"
      ? new KeyboardEvent(type, { bubbles: true, composed: true, ...init })
      : new Event(type, { bubbles: true, composed: true, ...init }),
  );

const texts = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((el) =>
    [...el.querySelectorAll("span")].map((s) => s.textContent!.trim()).filter(Boolean),
  );

describe("the records popover", () => {
  it("opens from the badge, a button the keyboard reaches", () => {
    const { badge, popover } = widget();
    expect(badge.tagName).toBe("BUTTON");
    expect(badge.type).toBe("button");
    expect(badge.tabIndex).toBe(0);
    expect(badge.textContent!.trim()).toBe("🔥 4");
    expect(badge.getAttribute("aria-expanded")).toBe("false");
    expect(badge.getAttribute("aria-controls")).toBe(RECORDS_POPOVER_ID);
    expect(popover()).toBeNull();

    badge.click(); // what Enter and Space do on a button
    expect(popover()).toBeTruthy();
    expect(badge.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows four tiles and the days they cover", () => {
    const { badge, popover } = widget();
    badge.click();
    expect(texts(popover()!, ".grid > .card")).toEqual([
      ["Current streak", "4 days", "since 18/09"],
      ["Longest streak", "4 days"],
      ["Best day", "11h20", "22/09"],
      ["Best week", "15h20", "week of 21/09"],
    ]);
    // two lines, a <br> between them
    const footer = popover()!.querySelector("p")!;
    const lines = [...footer.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent!.trim())
      .filter(Boolean);
    expect(lines).toEqual(["Over the days shown", "18/09/2026 – 23/09/2026"]);
    expect(footer.querySelector("br")).toBeTruthy();
  });

  it("is drawn in the widget's theme, next to the card that would clip it", () => {
    const { shadow, badge, popover } = widget();
    badge.click();
    expect(popover()!.parentElement!.getAttribute("data-theme")).toBe("dark");
    expect(popover()!.closest(".lt-box-container")).toBeNull();
    // the header is measured by its own children: the popover is not one
    expect(shadow.querySelector(".lt-header")!.contains(popover())).toBe(false);
    expect(shadow.querySelector(".lt-active-badge")!.previousElementSibling).toBe(badge);
  });

  it("takes the badge's tooltip off while it shows the same records", () => {
    const { badge } = widget();
    const tip = badge.dataset.tipHtml!;
    expect(tip).toContain("Current streak: 4 days");
    badge.click();
    expect(badge.dataset.tipHtml).toBeUndefined();
    badge.click();
    expect(badge.dataset.tipHtml).toBe(tip);
  });

  it("closes on Escape", () => {
    const { badge, popover } = widget();
    badge.click();
    press(badge, "keydown", { key: "Enter" });
    expect(popover()).toBeTruthy();
    press(badge, "keydown", { key: "Escape" });
    expect(popover()).toBeNull();
    expect(badge.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on a press outside, not on one inside it or on the badge", () => {
    const { shadow, badge, popover } = widget();
    badge.click();
    press(popover()!.querySelector("span")!, "pointerdown");
    press(badge, "pointerdown");
    expect(popover()).toBeTruthy();
    press(shadow.querySelector(".lt-title")!, "pointerdown"); // elsewhere in the widget
    expect(popover()).toBeNull();

    badge.click();
    press(document.body, "pointerdown"); // elsewhere on the page
    expect(popover()).toBeNull();
    expect(badge.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on a second click, on Tab (which still moves the focus), and on a window resize", () => {
    const { badge, popover } = widget();
    badge.click();
    badge.click();
    expect(popover()).toBeNull();

    badge.click();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, composed: true, cancelable: true });
    badge.dispatchEvent(tab);
    expect(popover()).toBeNull();
    expect(tab.defaultPrevented).toBe(false);

    badge.click();
    window.dispatchEvent(new Event("resize"));
    expect(popover()).toBeNull();
  });

  it("listens to the page only while it is open", () => {
    const { badge } = widget();
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    badge.click();
    const added = add.mock.calls.map((c) => c[0]).sort();
    expect(added).toEqual(["keydown", "pointerdown"]);
    badge.click();
    expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(added);
    add.mockRestore();
    remove.mockRestore();
  });

  it("follows a new render, and leaves with the badge", () => {
    const { draw, badge, popover } = widget();
    badge.click();
    draw(computeRecords(STATS, now)); // the same records: nothing moves
    expect(popover()).toBeTruthy();
    expect(badge.getAttribute("aria-expanded")).toBe("true");
    expect(badge.dataset.tipHtml).toBeUndefined();

    draw(computeRecords({ ...STATS, "2026-09-17": "12:00:00" }, now));
    expect(texts(popover()!, ".grid > .card")[0]).toEqual(["Current streak", "5 days", "since 17/09"]);
    expect(texts(popover()!, ".grid > .card")[2]).toEqual(["Best day", "12h", "17/09"]);

    draw(computeRecords(STATS, now), true); // no room left in the header
    expect(popover()).toBeNull();

    draw(computeRecords(STATS, now));
    badge.click();
    expect(popover()).toBeTruthy();
    draw(null); // Show streak switched off
    expect(popover()).toBeNull();
  });

  it("says no streak without a start date", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    const old = computeRecords({ "2026-09-01": "04:00:00" }, now);
    render(
      renderContainer(
        renderHeaderContent("01/09", {}, makeConfig(), "normal", vi.fn(), "#00bcba", "#fff", false, old),
        [],
        "light",
        makeConfig(),
      ),
      shadow,
    );
    const badge = shadow.querySelector<HTMLButtonElement>(".lt-records-badge")!;
    expect(badge.textContent!.trim()).toBe("🏆");
    badge.click();
    const tiles = texts(shadow.getElementById(RECORDS_POPOVER_ID)!, ".grid > .card");
    expect(tiles[0]).toEqual(["Current streak", "0 days"]);
    expect(tiles[1]).toEqual(["Longest streak", "1 day"]);
  });

  it("speaks French", () => {
    setLang("fr");
    const { badge, popover } = widget();
    badge.click();
    expect(texts(popover()!, ".grid > .card")).toEqual([
      ["Série en cours", "4 jours", "depuis le 18/09"],
      ["Plus longue série", "4 jours"],
      ["Meilleure journée", "11h20", "22/09"],
      ["Meilleure semaine", "15h20", "semaine du 21/09"],
    ]);
    expect(popover()!.querySelector("p")!.textContent).toContain("Sur les jours affichés");
  });
});

describe("the monthly goal", () => {
  const H = 3600;

  it("is not 100 % before it is reached", () => {
    // 139h30 of 140h is 99.64 %: Math.round said 100
    expect(goalProgress(139 * H + 30 * 60, 140 * H)).toEqual({ percent: 99, met: false });
    // 99.5 % exactly, and the last minute
    expect(goalProgress(139.3 * H, 140 * H)).toEqual({ percent: 99, met: false });
    expect(goalProgress(140 * H - 60, 140 * H)).toEqual({ percent: 99, met: false });
  });

  it("is met at the goal, and keeps counting above it", () => {
    expect(goalProgress(140 * H, 140 * H)).toEqual({ percent: 100, met: true });
    expect(goalProgress(147 * H, 140 * H)).toEqual({ percent: 105, met: true });
  });

  it("rounds as before below 99.5 %, and no goal is 0 %", () => {
    expect(goalProgress(70 * H, 140 * H)).toEqual({ percent: 50, met: false });
    expect(goalProgress(0, 140 * H)).toEqual({ percent: 0, met: false });
    expect(goalProgress(10 * H, 0)).toEqual({ percent: 0, met: false });
    expect(goalProgress(10 * H, Number.NaN)).toEqual({ percent: 0, met: false });
  });

  /** A 31-day month at `hours` a day. */
  const august = (hours: number) =>
    Object.fromEntries(
      Array.from({ length: 31 }, (_, i) => [`2026-08-${String(i + 1).padStart(2, "0")}`, hours * H]),
    );

  const drawn = (tpl: unknown) => {
    const root = document.createElement("div");
    render(tpl as Parameters<typeof render>[0], root);
    return root;
  };

  const CARDS: [string, (data: Record<string, number>) => HTMLElement][] = [
    ["the month card", (data) => drawn(renderMonthCard("2026-08", data, false, makeConfig()))],
    [
      "the compact month",
      (data) => drawn(renderCompactMonthGroup([{ ym: "2026-08", data }], makeConfig())),
    ],
  ];

  for (const [name, card] of CARDS) {
    it(`${name} shows 99 % and no rainbow at 139h30 of 140h`, () => {
      const root = card(august(4.5)); // 31 x 4h30 = 139h30
      expect(root.textContent).toContain("139h30");
      expect(root.querySelector("b")!.textContent).toBe("99%");
      expect(root.querySelector(".badge-rainbow")).toBeNull();
      expect(root.querySelector(".liquid-fill-full")).toBeNull();
      expect(root.querySelector<HTMLElement>(".liquid-fill")!.style.width).toBe("99%");
    });

    it(`${name} shows 100 % and the rainbow once the goal is reached`, () => {
      const data = { ...august(4.5), "2026-08-31": 5 * H }; // 140h
      const root = card(data);
      expect(root.querySelector("b")!.textContent).toBe("100%");
      expect(root.querySelector(".badge-rainbow")).toBeTruthy();
      expect(root.querySelector<HTMLElement>(".liquid-fill-full")!.style.width).toBe("100%");
    });
  }
});
