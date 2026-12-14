/**
 * Your blackhole date under the Pace ring of your own dashboard.
 *
 * A student on the Pace system still has a blackhole date, but the Intra
 * shows the Pace in its place. The date comes from the worker's 42
 * application (GET /api/v1/private/blackhole, announced by /features as
 * `blackhole`): signed in only, your own login only, one field. The last
 * answer serves six hours from chrome.storage.local (BLACKHOLE_CACHE, not a
 * setting: never pushed, not in backups).
 */
import { getConfig } from "../../../core/config.ts";
import { intlLocale, t, tp } from "../../../core/i18n/i18n.ts";
import { workerFetch } from "../../../core/worker.ts";
import { DEADLINE_ID } from "./deadline.ts";
import { ownSession } from "./evaluations-api.ts";

const LINE_ID = "ft-blackhole";
const CACHE_KEY = "BLACKHOLE_CACHE";
const CACHE_MS = 6 * 60 * 60_000;
/** A failed read is tried again after this long, not on every pass. */
const RETRY_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;

let read: { at: number; date: Promise<string | null | undefined> } | null = null;

/** The ISO date, null for a student without one, undefined when unknown. */
async function fetchBlackhole(): Promise<string | null | undefined> {
  const session = await ownSession(undefined, "blackhole");
  if (!session) return undefined;
  const login = session.login.toLowerCase();
  const stored = (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY] as
    | { login?: unknown; at?: unknown; date?: unknown }
    | undefined;
  if (
    stored?.login === login &&
    typeof stored.at === "number" &&
    Date.now() - stored.at < CACHE_MS &&
    (stored.date === null || typeof stored.date === "string")
  ) {
    return stored.date;
  }
  const res = await workerFetch(`/api/v1/private/blackhole?user=${encodeURIComponent(login)}`, {
    auth: session,
    timeoutMs: 15_000,
  });
  const raw = (res.json as { blackholedAt?: unknown } | null)?.blackholedAt;
  if (!res.ok || (raw !== null && typeof raw !== "string")) return undefined;
  const date = raw !== null && Number.isFinite(Date.parse(raw)) ? raw : null;
  await chrome.storage.local.set({ [CACHE_KEY]: { login, at: Date.now(), date } });
  return date;
}

/** Whole days from now to `iso`, the last partial day counted. */
export const daysUntil = (iso: string, now = Date.now()): number =>
  Math.ceil((Date.parse(iso) - now) / DAY_MS);

/**
 * Adds the line under the Pace ring. Called on every pass of profile.ts: a
 * ring React redraws gets its line back, and nothing is asked twice.
 */
export async function initBlackhole(): Promise<void> {
  if (location.hostname !== "profile-v3.intra.42.fr" || location.pathname !== "/") return;
  const ring = () =>
    document
      .querySelector(".flex.flex-wrap-reverse")
      ?.closest(".flex.flex-row.items-center")
      ?.querySelector<HTMLElement>(".w-2\\/5") ?? null;
  if (!ring() || document.getElementById(LINE_ID)) return;
  if (!(await getConfig("PROFILE_SHOW_BLACKHOLE"))) return;
  if (!read || (read.at !== Infinity && Date.now() - read.at >= RETRY_MS)) {
    const entry = { at: Date.now(), date: fetchBlackhole().catch(() => undefined) };
    read = entry;
    void entry.date.then((date) => {
      if (date !== undefined) entry.at = Infinity;
    });
  }
  const date = await read.date;
  // the deadline card hides the ring: the line goes into the card
  const host = document.getElementById(DEADLINE_ID) ?? ring();
  if (!date || !host || document.getElementById(LINE_ID)) return;
  const days = daysUntil(date);
  if (days < 0) return;

  const line = document.createElement("p");
  line.id = LINE_ID;
  line.style.cssText = "margin-top:4px;text-align:center;font-size:11px;font-weight:600;opacity:.8;";
  line.textContent = tp(days, "Blackhole in {n} day", "Blackhole in {n} days");
  line.title = t("Blackhole on {date}", {
    date: new Date(date).toLocaleDateString(intlLocale("en-GB"), {
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  });
  host.appendChild(line);
}
