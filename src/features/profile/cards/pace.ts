import { getMondayWeekStart } from "../../logtime/heatmap.ts";
import { watchDom } from "../../../core/dom/dom-wait.ts";
import { t, tp } from "../../../core/i18n/i18n.ts";

let paceData: Record<string, string> | null = null;
let stopPaceWatch: (() => void) | undefined;
let paceInitialized = false;
/**
 * The bars' tooltip texts, rewritten by every updatePaceBars(). The hover
 * handlers are bound once per bar and read this, so a later payload (a page
 * refetch) shows its own hours instead of the first ones.
 */
let tipTexts: string[] = [];

function getWeekKey(date: Date): string {
  const d = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const year = d.getUTCFullYear();
  const week = Math.ceil(
    ((d.getTime() - new Date(Date.UTC(year, 0, 1)).getTime()) / 86400000 + 1) /
      7,
  );
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function parseTimeToMin(timeStr: string): number {
  const [h, m, s] = timeStr.split(":").map(Number);
  return h * 60 + m + Math.round(s / 60);
}

function formatDuration(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? t("{h}h {m}m", { h, m }) : t("{h}h", { h });
}

/**
 * The number in "123 days" or "On 365", with its sign: "-12 days" was read
 * as 12 (fixed upstream in Better Intra 1.11.2).
 */
function parseDays(el: SVGTextElement): number {
  const m = el.textContent?.match(/-?\d+/);
  return m ? parseInt(m[0], 10) : 0;
}

function applyDaysView(
  titleEl: HTMLElement,
  countText: SVGTextElement,
  totalText: SVGTextElement,
  path: SVGPathElement | null,
  elapsed: number,
  total: number,
  circumference: number,
  timeLeft: boolean,
) {
  const remaining = Math.max(0, total - elapsed);
  if (timeLeft) {
    titleEl.textContent = t("Time left");
    countText.textContent = tp(remaining, "{n} day", "{n} days");
  } else {
    titleEl.textContent = t("Elapsed time");
    countText.textContent = tp(elapsed, "{n} day", "{n} days");
  }
  totalText.textContent = t("Of {total}", { total });
  // The same arc in both views, the share of the days already spent, and a
  // full ring past the total: the elapsed view's offset went below zero
  // there, which draws the arc with a hole at its start.
  path?.setAttribute("stroke-dashoffset", String(circumference * (remaining / total)));
}

function setupDaysToggle(barsContainer: HTMLElement) {
  const row = barsContainer.closest<HTMLElement>(".flex.flex-row.items-center");
  if (!row || row.dataset.ftDaysToggle === "true") return;
  row.dataset.ftDaysToggle = "true";

  const ringSection = row.querySelector<HTMLElement>(".w-2\\/5");
  if (!ringSection) return;

  const svg = ringSection.querySelector("svg");
  const titleEl = ringSection.querySelector("p");
  const texts = svg?.querySelectorAll("text");
  if (!svg || !titleEl || !texts || texts.length < 2) return;

  const countText = texts[0];
  const totalText = texts[1];
  const path = svg.querySelector<SVGPathElement>("path");
  const circumference = parseFloat(
    path?.getAttribute("stroke-dasharray") || "0",
  );
  const originalElapsed = parseDays(countText);
  const totalDays = parseDays(totalText);
  // The Intra can show a negative count. What it stands for could not be
  // checked on a real page, so no "time left" is worked out from it: the
  // ring and its texts stay as the Intra drew them. (Upstream draws a full
  // ring and writes total minus count, more days left than the total.)
  if (totalDays <= 0 || originalElapsed < 0 || !circumference) return;

  let showTimeLeft = false;

  svg.style.cursor = "pointer";
  svg.addEventListener("click", () => {
    showTimeLeft = !showTimeLeft;
    applyDaysView(
      titleEl,
      countText,
      totalText,
      path,
      originalElapsed,
      totalDays,
      circumference,
      showTimeLeft,
    );
  });
}

/**
 * Draws the week labels and hour tooltips once the Intra has drawn the four
 * bars, watching the page for about 5 s. It used to look every animation
 * frame, and a first wait that ran out stopped every later payload too.
 */
function updatePaceBars() {
  if (!paceData) return;
  stopPaceWatch?.();
  stopPaceWatch = watchDom(drawPaceBars, { timeoutMs: 5000 });
}

/** true once drawn (or with nothing to draw), false while the bars are missing. */
function drawPaceBars(): boolean {
  if (!paceData) return true;

  const barsContainer = document.querySelector<HTMLElement>(
    ".flex.flex-wrap-reverse",
  );
  if (!barsContainer) {
    return false;
  }

  const bars = barsContainer.querySelectorAll<HTMLElement>(".rounded-3xl");
  if (bars.length !== 4) {
    return false;
  }

  const labelsContainer =
    barsContainer.parentElement?.querySelector<HTMLElement>(".h-8.flex");
  if (!labelsContainer) {
    return false;
  }

  const labelEls = labelsContainer.querySelectorAll(":scope > div");
  if (labelEls.length !== 4) {
    return false;
  }

  setupDaysToggle(barsContainer);

  const currentMonday = getMondayWeekStart(new Date());

  const weeks: string[] = [];
  for (let i = 3; i >= 0; i--) {
    const d = new Date(currentMonday);
    d.setDate(d.getDate() - i * 7);
    weeks.push(getWeekKey(d));
  }

  const weekTotals: Record<string, number> = {};
  for (const [dateStr, timeStr] of Object.entries(paceData)) {
    const date = new Date(dateStr + "T00:00:00");
    const wk = getWeekKey(date);
    weekTotals[wk] = (weekTotals[wk] || 0) + parseTimeToMin(timeStr);
  }

  const maxY = 60;
  const weekMins: number[] = [];
  const mainColor =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--legacy-main")
      .trim() || "hsl(180, 100%, 37%)";
  for (let i = 0; i < 4; i++) {
    const totalMin = weekTotals[weeks[i]] || 0;
    weekMins.push(totalMin);
    const percent = Math.min((totalMin / 60 / maxY) * 100, 100);
    bars[i].style.height = `${percent}%`;
    bars[i].style.backgroundColor = mainColor;
    bars[i].classList.add("bg-legacy-main");
    labelEls[i].textContent =
      i === 3
        ? t("This week")
        : // "2026-W38" shows as W38 (S38 in French: semaine)
          t("W{week}", { week: weeks[i].replace(/^\d+-W/, "") });
  }

  tipTexts = weekMins.map((m) => formatDuration(m).toUpperCase());
  for (let i = 0; i < 4; i++) {
    if (bars[i].dataset.ftPaceListener === "true") continue;
    bars[i].dataset.ftPaceListener = "true";
    let pollId: number | undefined;
    bars[i].addEventListener("mouseenter", () => {
      let attempts = 0;
      const poll = () => {
        attempts++;
        const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
        if (!tip) {
          if (attempts < 50) pollId = requestAnimationFrame(poll);
          return;
        }
        const outer = tip.closest<HTMLElement>('[class*="z-50"]');
        if (!outer) {
          if (attempts < 50) pollId = requestAnimationFrame(poll);
          return;
        }
        if (outer.textContent?.trim() === tipTexts[i]) return;
        outer.childNodes.forEach((n) => {
          if (n.nodeType === Node.TEXT_NODE) n.textContent = ` ${tipTexts[i]} `;
        });
        tip.textContent = tipTexts[i];
      };
      poll();
    });
    bars[i].addEventListener("mouseleave", () => {
      if (pollId) cancelAnimationFrame(pollId);
    });
  }
  return true;
}

/**
 * The logtime payload is caught from import time, not from initPace().
 *
 * WHY: hook.js dispatches the /locations_stats payload once and replays it
 * only on 42_LOGTIME_REQUEST, which logtime.ts sends at the end of its own
 * init, before any profile pass can have run initPace() (a pass waits for the
 * profile card, a debounce, a frame and the visuals step). A payload that
 * landed before initPace() was lost to the pace card for the whole visit, so
 * the week labels, hour tooltips and ring toggle came and went from one reload
 * to the next. content.js runs at document_start, so this listener exists
 * before the page's own fetch; it only keeps the payload until initPace().
 * Asking the hook for another replay instead would make logtime.ts render and
 * fetch its events a second time.
 */
if (location.hostname === "profile-v3.intra.42.fr") {
  document.addEventListener("42_LOGTIME_DATA", (event: Event) => {
    const detail = (event as CustomEvent<Record<string, string>>).detail;
    if (!detail || typeof detail !== "object") return;
    paceData = detail;
    if (paceInitialized) updatePaceBars();
  });
}

export function initPace() {
  if (paceInitialized) return;
  if (location.hostname !== "profile-v3.intra.42.fr") return;
  if (location.pathname !== "/" && !location.pathname.startsWith("/users/"))
    return;
  paceInitialized = true;

  if (paceData) updatePaceBars();
}
