/**
 * The popover of the records badge (render.ts): the records as four tiles and
 * the days they are computed over, opened by the badge, a button (a click,
 * Enter or Space). After Better Intra 1.10.0, which opens its own on hover
 * only, from a host of its own at the end of the page.
 *
 * This one is drawn in the widget's shadow root, so the widget's sheet and
 * theme apply, but next to the card rather than in it: the card clips what
 * overflows it. Nothing in it takes the focus, which stays on the badge.
 * Escape, Tab (the focus moves on, as it would without the popover), a press
 * anywhere else and a window resize close it.
 */
import { html, render } from "lit-html";
import { hideFloatingTooltip } from "../../core/dom/tooltip.ts";
import { t, tp } from "../../core/i18n/i18n.ts";
import { fmtDay, type LogtimeRecords } from "./records.ts";
import { fmtHours } from "./utils.ts";

/** Named by the badge's aria-controls. */
export const RECORDS_POPOVER_ID = "lt-records-pop";

let pop: HTMLElement | null = null;
let badge: HTMLElement | null = null;
/** The badge's tooltip, taken off while the popover shows the same records. */
let tip: string | undefined;

const days = (n: number) => tp(n, "{n} day", "{n} days");

function tile(label: string, value: string, sub = "") {
  return html`<div class="card bg-base-200">
    <div class="card-body p-2 gap-0.5 items-center text-center">
      <span class="text-[11px] opacity-60">${label}</span>
      <span class="font-bold tabular-nums">${value}</span>
      <span class="text-[11px] opacity-60">${sub}</span>
    </div>
  </div>`;
}

function content(r: LogtimeRecords) {
  const range = `${fmtDay(r.range.from, true)} – ${fmtDay(r.range.to, true)}`;
  return html`<div class="grid grid-cols-2 gap-2">
      ${tile(
        t("Current streak"),
        days(r.currentStreak),
        r.streakStart && t("since {date}", { date: fmtDay(r.streakStart) }),
      )}
      ${tile(t("Longest streak"), days(r.longestStreak))}
      ${tile(t("Best day"), fmtHours(r.bestDay.secs), fmtDay(r.bestDay.date))}
      ${tile(
        t("Best week"),
        fmtHours(r.bestWeek.secs),
        t("week of {date}", { date: fmtDay(r.bestWeek.monday) }),
      )}
    </div>
    <p class="text-[11px] opacity-60 text-center">
      ${t("Over the days shown")}<br />${range}
    </p>`;
}

/** Under the badge, its right edge on the badge's, kept inside the widget. */
function place(el: HTMLElement, anchor: HTMLElement, home: Element): void {
  const box = home.getBoundingClientRect();
  const at = anchor.getBoundingClientRect();
  const right = Math.min(at.right - box.left, box.width - 8);
  el.style.top = `${at.bottom - box.top + 6}px`;
  el.style.left = `${Math.max(8, right - el.offsetWidth)}px`;
}

/**
 * A key or a press anywhere on the page while the popover is open. Tab closes
 * it without being stopped: a focus that leaves for the browser's own bar
 * sends the page no focus event to close it on.
 */
function onPage(e: Event): void {
  if (e.type === "keydown") {
    const { key } = e as KeyboardEvent;
    if (key !== "Escape" && key !== "Tab") return;
  } else {
    const path = e.composedPath();
    if (path.includes(pop!) || path.includes(badge!)) return;
  }
  closeRecordsPopover();
}

const PAGE_EVENTS = ["keydown", "pointerdown"];

export function closeRecordsPopover(): void {
  if (!pop || !badge) return;
  for (const type of PAGE_EVENTS) document.removeEventListener(type, onPage, true);
  window.removeEventListener("resize", closeRecordsPopover);
  pop.remove();
  badge.setAttribute("aria-expanded", "false");
  // unless a render gave the badge a newer one meanwhile
  if (tip && !badge.dataset.tipHtml) badge.dataset.tipHtml = tip;
  pop = badge = null;
}

/** The badge's click: opens the popover under it, or closes the one it opened. */
export function toggleRecordsPopover(anchor: HTMLElement, records: LogtimeRecords): void {
  const wasOpen = badge === anchor;
  closeRecordsPopover();
  const home = anchor.closest("[data-theme]");
  if (wasOpen || !home) return;

  badge = anchor;
  pop = document.createElement("div");
  pop.id = RECORDS_POPOVER_ID;
  pop.className = "card bg-base-100 text-base-content p-3 gap-2 lt-records-pop";
  render(content(records), pop);
  home.append(pop);
  place(pop, anchor, home);
  anchor.setAttribute("aria-expanded", "true");

  tip = anchor.dataset.tipHtml;
  delete anchor.dataset.tipHtml;
  hideFloatingTooltip();

  for (const type of PAGE_EVENTS) document.addEventListener(type, onPage, true);
  window.addEventListener("resize", closeRecordsPopover);
}

/**
 * Called with the records of each header render: an open popover shows the
 * new ones, and closes with null (no records, or the badge out of the line).
 */
export function syncRecordsPopover(records: LogtimeRecords | null): void {
  if (!pop) return;
  if (records) render(content(records), pop);
  else closeRecordsPopover();
}
