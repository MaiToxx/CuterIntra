/**
 * Project page helpers (setting PROJECT_PAGE_HELPERS, off by default): small
 * rearrangements of the old Rails pages of projects.intra.42.fr.
 *
 * Ported from the "decorators" of Better Intra 1.12.1 (MIT, nicopasla), which
 * ships them behind a beta cohort its worker decides. This fork has no
 * cohort: the opt-in is the setting, read on this device, and nothing here
 * asks a worker or the 42 API for anything. Every helper only reads the page
 * already loaded.
 *
 * Six of upstream's nine are here. Left out: registrations-stats (it only
 * tags a block for upstream's restyle sheet, which this fork does not ship),
 * and, for the size budget, chart-collapse (the statistics folded behind a
 * button) and team-users (the login next to each team member).
 *
 * Fail closed: a helper whose selector finds nothing does nothing, and one
 * that throws is switched off for the rest of the page without stopping the
 * others. With the setting off, nothing past the read of the setting runs.
 */
import { getConfig } from "../../core/config.ts";
import { watchDom } from "../../core/dom/dom-wait.ts";
import { decorateMoulinetteResults } from "./decorators/moulinette-tests.ts";
import {
  decorateOutstandingRatings,
  decorateSkillLists,
  decorateSummaryFacts,
} from "./decorators/small.ts";
import { decorateTeamCorrectors } from "./decorators/team-correctors.ts";
import { decorateTeamFeedback } from "./decorators/team-feedback.ts";
import { PROJECT_PAGE_CSS } from "./styles.ts";

export const PROJECT_PAGE_STYLE_ID = "ft-project-page-styles";

const PROJECTS_HOST = "projects.intra.42.fr";

/** The Intra redraws in bursts (Turbolinks, tooltips): one pass per burst. */
const REFRESH_DELAY_MS = 120;

/**
 * Each helper with the selector that says its page is there, in upstream's
 * order: the feedback rows are split before the moulinette text inside them
 * is replaced, and before the team header reads the marks.
 */
const HELPERS: readonly (readonly [gate: string, run: () => void])[] = [
  ["#project-show", decorateSummaryFacts],
  ["#project-show", decorateSkillLists],
  [".corrected-item", decorateTeamFeedback],
  [".correction-comment-item", decorateMoulinetteResults],
  [".scaleteam-list-item", decorateOutstandingRatings],
  [".team-item", decorateTeamCorrectors],
];

/** Helpers that threw on this page: not run again. */
const failed = new Set<() => void>();

function ensureStyle(): void {
  if (document.getElementById(PROJECT_PAGE_STYLE_ID)) return;
  const style = document.createElement("style");
  // "ft-": the stale-instance cleanup removes it after an add-on update.
  style.id = PROJECT_PAGE_STYLE_ID;
  style.textContent = PROJECT_PAGE_CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

/** One pass of every helper whose page is there. Safe to repeat. */
export function runProjectPageHelpers(): void {
  ensureStyle();
  for (const [gate, run] of HELPERS) {
    if (failed.has(run)) continue;
    try {
      if (document.querySelector(gate)) run();
    } catch (e) {
      failed.add(run);
      console.warn("Cuter Intra: a project page helper failed and is off for this page", e);
    }
  }
}

let stop: (() => void) | null = null;

function watch(): void {
  stop?.();
  // No deadline: Turbolinks swaps the body without a new page load. The
  // helpers' own writes cost one more pass, which finds nothing left to do.
  stop = watchDom(runProjectPageHelpers, { timeoutMs: 0, debounceMs: REFRESH_DELAY_MS });
}

/** Starts the helpers on a projects page when the setting is on. */
export async function initProjectPageHelpers(hostname: string = location.hostname): Promise<void> {
  if (hostname !== PROJECTS_HOST) return;
  if (!(await getConfig("PROJECT_PAGE_HELPERS"))) return;
  if (stop) return;
  watch();
  // watchDom stops on pagehide: pick it up when the bfcache brings the page back.
  addEventListener("pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted && stop) watch();
  });
}

/** Tests: stop watching and forget the helpers that failed. */
export function resetProjectPageHelpers(): void {
  stop?.();
  stop = null;
  failed.clear();
}
