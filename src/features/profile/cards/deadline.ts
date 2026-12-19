/**
 * The deadline in place of the Pace widget: the date in large type, with the
 * days left under it. Ported from Better Intra 1.9.0 ("V2 deadline style",
 * its src/features/profile/blackhole.ts), whose way of finding the widget is
 * kept as it is: the label and the date are the only parts of it seen on
 * the real Intra.
 *
 * Everything is read from the page: it works signed out and on the profile
 * of another student. The Intra's own widget is hidden, not removed (React
 * still owns it), so turning the setting off brings it back on the next load.
 */
import { getConfigMany } from "../../../core/config.ts";
import { watchDom } from "../../../core/dom/dom-wait.ts";
import { t, tp } from "../../../core/i18n/i18n.ts";

export const DEADLINE_ID = "ft-deadline";
const HOST_ID = "ft-deadline-host";
const STYLE_ID = "ft-deadline-style";
const ROOT_ATTR = "data-ft-deadline";
const DAY_MS = 24 * 60 * 60_000;

const STYLES = `
[${ROOT_ATTR}]{padding-bottom:0!important}
[${ROOT_ATTR}]>:not(#${HOST_ID}){display:none!important}
#${HOST_ID}{flex:1 1 0%;width:100%;display:flex;align-items:center;justify-content:center}
#${DEADLINE_ID}{display:flex;flex-direction:column;align-items:center;gap:.5rem;width:100%;text-align:center}
#${DEADLINE_ID} .ft-dl-title{font-size:1.05rem;font-weight:600}
#${DEADLINE_ID} .ft-dl-date{font-size:1.75rem;font-weight:700;line-height:1.1}
#${DEADLINE_ID} .ft-dl-left{font-size:1.25rem;font-weight:500;opacity:.7}
#${DEADLINE_ID}.ft-dl-red .ft-dl-title,#${DEADLINE_ID}.ft-dl-red .ft-dl-date{color:rgb(234,52,35)}
`;

export interface Deadline {
  /** The date as the Intra writes it: dd/mm/yyyy. */
  label: string;
  daysLeft: number;
  /** The Intra writes the last deadline of a milestone in red. */
  red: boolean;
  blackhole: boolean;
}

/** The Intra's widget: the block holding the label and its date, and the card's body. */
function findWidget(): { dateBlock: HTMLElement; root: HTMLElement } | null {
  if (!document.body) return null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const text = node.textContent || "";
      if (!/blackholed at|milestone deadline/i.test(text)) {
        return NodeFilter.FILTER_REJECT;
      }
      if (text.trim().length >= 40 || node.parentElement?.closest(`#${DEADLINE_ID}`)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const dateBlock = walker.nextNode()?.parentElement?.parentElement;
  const root = dateBlock?.parentElement?.parentElement?.parentElement?.parentElement;
  return dateBlock && root ? { dateBlock, root } : null;
}

function isRed(el: Element): boolean {
  const m = getComputedStyle(el).color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return false;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return r > 120 && r > g * 1.5 && r > b * 1.5;
}

/** The deadline a date block shows, or null when its date cannot be read. */
export function readDeadline(dateBlock: HTMLElement, now = Date.now()): Deadline | null {
  const dateEl = dateBlock.lastElementChild;
  const m = (dateEl?.textContent || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!dateEl || !m) return null;
  const at = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
  if (!Number.isFinite(at)) return null;
  return {
    label: m[0],
    daysLeft: Math.max(0, Math.ceil((at - now) / DAY_MS)),
    red: isRed(dateEl),
    blackhole: /blackholed/i.test(dateBlock.textContent || ""),
  };
}

function line(className: string, text: string): HTMLElement {
  const el = document.createElement("div");
  el.className = className;
  el.textContent = text;
  return el;
}

/** The Intra's date block the card was drawn from, and its text then. */
let drawnFrom: { block: HTMLElement; text: string } | null = null;

/** The card shows a date the Intra no longer does (a cursus switch, a redraw). */
function outdated(): boolean {
  return !!drawnFrom && (!drawnFrom.block.isConnected || drawnFrom.block.textContent !== drawnFrom.text);
}

function removeCard(): void {
  document.getElementById(HOST_ID)?.remove();
  document.querySelector(`[${ROOT_ATTR}]`)?.removeAttribute(ROOT_ATTR);
  drawnFrom = null;
}

function draw(countdown: boolean): boolean {
  if (document.getElementById(DEADLINE_ID)) return true;
  const widget = findWidget();
  const deadline = widget && readDeadline(widget.dateBlock);
  if (!widget || !deadline) return false;

  const left = tp(deadline.daysLeft, "{n} day left", "{n} days left");
  const card = document.createElement("div");
  card.id = DEADLINE_ID;
  if (deadline.red) card.className = "ft-dl-red";
  const title = deadline.blackhole
    ? t("Blackhole")
    : deadline.red
      ? t("Last milestone deadline")
      : t("Milestone deadline");
  const date = line("ft-dl-date", deadline.label);
  date.title = left;
  card.append(line("ft-dl-title", title), date);
  if (countdown) card.append(line("ft-dl-left", left));

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.append(card);
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLES;
    document.head.append(style);
  }
  widget.root.setAttribute(ROOT_ATTR, "");
  widget.root.append(host);
  drawnFrom = { block: widget.dateBlock, text: widget.dateBlock.textContent ?? "" };
  return true;
}

let stopWatch: (() => void) | null = null;
/** The page on which no widget turned up: not looked for again. */
let missedOn = "";

/**
 * Called on every pass of profile.ts. A widget React redraws gets its card
 * back on the dashboard; a page without the widget is searched for 10 s,
 * then left alone.
 */
export async function initDeadlineCard(): Promise<void> {
  if (location.hostname !== "profile-v3.intra.42.fr") return;
  if (location.pathname !== "/" && !location.pathname.startsWith("/users/")) return;
  if (document.getElementById(DEADLINE_ID) && !outdated()) return;
  if (stopWatch || missedOn === location.href) return;
  const cfg = await getConfigMany(["PROFILE_DEADLINE_CARD", "PROFILE_DEADLINE_COUNTDOWN"] as const);
  if (!cfg.PROFILE_DEADLINE_CARD || stopWatch) return;
  if (outdated()) removeCard();
  const page = location.href;
  let found = false;
  // A widget already there is drawn at once, and the watcher stops inside
  // watchDom(): its stop function, stored after, made every later pass
  // return early, and a widget React redrew never got its card back.
  let watching = true;
  const stop = watchDom(() => (found = draw(cfg.PROFILE_DEADLINE_COUNTDOWN)), {
    timeoutMs: 10_000,
    debounceMs: 100,
    onStop: () => {
      watching = false;
      stopWatch = null;
      if (!found) missedOn = page;
    },
  });
  if (watching) stopWatch = stop;
}

/** For tests: forget the page that had no widget and stop the watcher. */
export function resetDeadlineCard(): void {
  stopWatch?.();
  stopWatch = null;
  missedOn = "";
  drawnFrom = null;
}
