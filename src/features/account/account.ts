import {
  BetterIntraConfig,
  getConfig,
  CLOUD_SYNC_KEYS,
  CONFIG_DEFAULT,
} from "../../core/config.ts";
import type { VisualUrls } from "../profile/header/visuals-types.ts";
import { mergeSettings, sameValue, type Merge, type Settings } from "./sync-merge.ts";
import {
  PULL_BACKUP_KEY,
  SYNC_BASE_KEY,
  keepPullBackup,
  syncedOnly,
} from "./sync-store.ts";
import { hashLogin } from "../../core/crypto.ts";
import { showConfirmDialog } from "../../core/dom/confirm-dialog.ts";
import { AUTH_FLOW_TTL_MS, markAuthFlowPending } from "./auth-callback.ts";
import { sanitizeVisualUrls } from "../profile/header/visuals-sanitize.ts";
import { isValidStoredValue } from "../../core/config/access.ts";
import { t } from "../../core/i18n/i18n.ts";

export { hashLogin };

import {
  WORKER_URL,
  WORKER_HOST,
  AUTH_MODE,
  markAuthFailed,
  workerErrorText,
  workerFetch,
  type WorkerCredentials,
  type WorkerResult,
} from "../../core/worker.ts";
import {
  loginWithIntraSession,
  requestIntraLoginFromActiveTab,
  type IntraLoginResult,
} from "./intra-login.ts";
import { confirmSignInDisclosure } from "./signin-disclosure.ts";
import {
  SETTINGS_OWNER_KEY,
  holdsAnotherAccount,
  rememberOwner,
  settleOwner,
} from "./account-switch.ts";
import { pageIsAnotherStudents } from "../../core/intra/intrapy.ts";

const PRIVATE_SETTINGS = "/api/v1/private/settings";

/** Where the popup keeps the session count it last saw, for its first paint. */
export const LAST_SESSIONS_KEY = "CLOUD_LAST_SESSIONS";

/** The cloud revision this browser's settings last matched (a local-only setting). */
const REV_KEY = "CLOUD_SETTINGS_REV";

/** publish.ts's look changes not published yet (a local-only setting). */
const LOOK_PENDING_KEY = "LOOK_PUBLISH_PENDING";

/** The session pair of this browser, or null when it is signed out. */
export async function cloudCredentials(): Promise<WorkerCredentials | null> {
  const login = await getCloudLogin();
  const token = await getConfig("CLOUD_TOKEN");
  if (!login || !token) return null;
  return { login, token };
}

/**
 * Why a call to a private route failed. "auth" covers the 401 (flagged by
 * workerFetch) and the 404 the worker answers once the record is gone (Wipe
 * from another device): the token pair is kept, since a KV read right after
 * a sign-in can transiently miss the record too, but the popup, the hub and
 * the friends widget must offer "Sign in again" rather than call it "Offline".
 */
async function privateFailure(res: WorkerResult): Promise<CloudFailure> {
  if (res.status === 404) await markAuthFailed();
  if (res.status === 401 || res.status === 404) return "auth";
  if (res.status === 0) return "network";
  // By code first (the worker's JSON error bodies): these three share their
  // statuses with other causes (409, 503) and each needs its own answer.
  if (res.error === "conflict") return "conflict";
  if (res.error === "daily_write_budget") return "daily-limit";
  if (res.error === "kv_busy") return "kv-busy";
  // The worker's write limiter (10 a minute per login, shared with sign-in,
  // calendar sync and image upload): nothing wrong with the connection.
  if (res.status === 429) return "busy";
  // A value over 64 KB or a record over 256 KB: retrying cannot help until the
  // custom CSS or the saved presets shrink.
  if (res.status === 413) return "too-large";
  return "rejected";
}

export async function clearAuthFailed(): Promise<void> {
  await chrome.storage.local.remove("CLOUD_AUTH_FAILED");
}

/** How a sign-in ended. `cancelled`: the user declined the sign-in notice. */
export interface LoginOutcome extends IntraLoginResult {
  cancelled?: boolean;
}

export interface LoginOptions {
  /**
   * Show a failure where the button is instead of in alert(). Callers that
   * pass nothing keep the alert, so none of them loses its error message.
   */
  onFailure?: (message: string) => void;
}

/**
 * The intra-mode sign-in running in this context. A second click on any
 * sign-in button (or two buttons at once) joins it instead of opening a
 * second notice and a second worker session.
 */
let intraLoginInFlight: Promise<LoginOutcome> | null = null;

async function runIntraLogin(
  isExtension: boolean,
  onSuccess: (() => void | Promise<void>) | undefined,
  options: LoginOptions,
): Promise<LoginOutcome> {
  // Nothing leaves the page before the notice was accepted on this browser.
  if (!(await confirmSignInDisclosure())) return { ok: false, cancelled: true };
  const result = isExtension
    ? await requestIntraLoginFromActiveTab()
    : await loginWithIntraSession();
  if (!result.ok) {
    const message = result.error || t("Unknown error.");
    if (options.onFailure) options.onFailure(message);
    else alert(`${t("Cuter Intra sign-in failed.")}\n${message}`);
    return result;
  }
  if (onSuccess) await onSuccess();
  else window.location.reload();
  return result;
}

/**
 * Signs in to the Cuter Intra server. In intra mode (this deployment) it
 * shows the sign-in notice once per browser, then sends the page's Intra
 * token (see intra-login.ts); in oauth mode it opens the worker's 42 OAuth
 * window and listens for its answer.
 * @param onSuccess Optional callback to run after a successful login.
 * @returns How an intra-mode sign-in ended; undefined in oauth mode, where
 *   the outcome arrives later through the auth window.
 */
export async function loginWith42(
  onSuccess?: () => void | Promise<void>,
  options: LoginOptions = {},
): Promise<LoginOutcome | undefined> {
  const extensionFakeCallback = window.location.href;
  const authUrl = `${WORKER_URL}/login?redirect_uri=${encodeURIComponent(extensionFakeCallback)}`;

  const WORKER_ORIGIN = new URL(WORKER_URL).origin;
  const isExtension =
    window.location.protocol === "chrome-extension:" ||
    window.location.protocol === "moz-extension:";

  if (AUTH_MODE === "intra") {
    // Self-hosted worker without a 42 OAuth application: sign in with the
    // Intra session token, straight from the page (or via the active Intra
    // tab when called from the toolbar popup). No popup window at all.
    if (!intraLoginInFlight) {
      intraLoginInFlight = runIntraLogin(isExtension, onSuccess, options).finally(
        () => {
          intraLoginInFlight = null;
        },
      );
    }
    return intraLoginInFlight;
  }

  if (isExtension) {
    // Toolbar popup. The browser destroys this popup as soon as the auth
    // window takes focus, so: (1) the "login in progress" marker must be
    // fully written BEFORE the window opens, otherwise the write can be lost
    // with the popup and the callback page refuses the login; (2) nothing
    // here can act as an opener. The content script on the worker's callback
    // page (auth-callback.js) finishes the login, the background reloads the
    // Intra tabs when CLOUD_TOKEN changes, and popup.ts closes itself.
    await markAuthFlowPending("cloud");
    try {
      await chrome.windows.create({
        url: authUrl,
        type: "popup",
        width: 600,
        height: 700,
        focused: true,
      });
    } catch {
      window.open(authUrl, "_blank");
    }
    return;
  }

  // In-page (hub) login: this page survives, so it also receives the worker's
  // postMessage through the opener path below.
  // Marker started before, awaited after window.open(): an await in between
  // would leave the click's transient activation and get the popup blocked.
  const marked = markAuthFlowPending("cloud");

  const popup = window.open(
    authUrl,
    "42 Authentication",
    "width=600,height=700",
  );

  await marked;
  if (!popup) {
    alert(t("Popup blocked! Please allow popups for this site."));
    return;
  }

  // Everything below exists for this one login attempt: `stopWaiting` takes
  // it all down (message listener, close poll, deadline, pagehide hook) the
  // moment the attempt succeeds, the window closes, the flow expires or the
  // page goes away - whichever comes first, and only once.
  let pollInterval: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let waiting = true;
  const stopWaiting = () => {
    if (!waiting) return;
    waiting = false;
    window.removeEventListener("message", messageListener);
    window.removeEventListener("pagehide", stopWaiting);
    if (pollInterval !== undefined) clearInterval(pollInterval);
    if (deadline !== undefined) clearTimeout(deadline);
  };

  const messageListener = async (event: MessageEvent) => {
    if (
      event.origin !== WORKER_ORIGIN &&
      event.origin !== "https://profile.intra.42.fr" &&
      event.origin !== "https://profile-v3.intra.42.fr"
    )
      return;

    if (event.data && event.data.type === "42_AUTH_SUCCESS") {
      const { token, login } = event.data;

      if (token && login) {
        // Claimed before the storage write: the close poll must not see the
        // window go away meanwhile and finish the same login a second time.
        stopWaiting();
        await chrome.storage.local.set({
          CLOUD_TOKEN: token,
          CLOUD_LOGIN: login,
          PENDING_SETTINGS_RESTORE: true,
        });

        popup.close();
        if (onSuccess) {
          await onSuccess();
        } else {
          window.location.reload();
        }
      }
    }
  };

  window.addEventListener("message", messageListener);
  window.addEventListener("pagehide", stopWaiting);

  // Fallback when the postMessage never arrives (e.g. the auth window was
  // closed by the callback content script): once the window is gone, check
  // whether the login was stored and finish the same way. A closing window
  // fires no event its opener can hear, hence the poll.
  pollInterval = setInterval(async () => {
    if (!popup.closed) return;
    stopWaiting();
    await new Promise((r) => setTimeout(r, 300));
    const savedLogin = await getCloudLogin();
    const savedToken = await getConfig("CLOUD_TOKEN");
    if (savedLogin && savedToken) {
      if (onSuccess) await onSuccess();
      else window.location.reload();
    }
  }, 500);

  // A window left open forever used to keep the poll running for the life of
  // the page. The callback page stops honouring this flow after
  // AUTH_FLOW_TTL_MS (auth-callback.ts), so there is nothing to wait for
  // past that point either.
  deadline = setTimeout(stopWaiting, AUTH_FLOW_TTL_MS);
}

/**
 * Retrieves the stored 42 login from local storage.
 * @returns A promise that resolves to the login string or null if not found.
 */
export async function getCloudLogin(): Promise<string | null> {
  return (await getConfig("CLOUD_LOGIN")) || null;
}

export type PrivateSettingsResult =
  | {
      ok: true;
      settings: Partial<BetterIntraConfig>;
      activeSessions: number;
      /** The cloud copy's revision; null from a worker without revisions. */
      rev: number | null;
    }
  | { ok: false; reason: CloudFailure };

/** The `rev` of a worker answer, when it carries one. */
function revIn(res: WorkerResult): number | null {
  const rev = (res.json as { rev?: unknown } | null)?.rev;
  return typeof rev === "number" && Number.isFinite(rev) ? rev : null;
}

/**
 * The revision this browser's settings last matched; 0 when never known.
 * A GET answering a higher one (fetchPrivateSettings().rev) means another
 * browser pushed since.
 */
export async function knownRev(): Promise<number> {
  return (await revIfKnown()) ?? 0;
}

/** The revision this browser knows, or null when it never learnt one. */
async function revIfKnown(): Promise<number | null> {
  const rev = (await chrome.storage.local.get(REV_KEY))[REV_KEY];
  return typeof rev === "number" && Number.isFinite(rev) ? rev : null;
}

/**
 * Remembers `rev` after this browser pushed or pulled. `exact` (a pull) takes
 * it as is: the settings are now that copy. Otherwise the higher of the two
 * wins: another tab may have stored a newer one meanwhile, and going back to
 * an older revision would make this browser's next push refuse itself.
 */
async function rememberRev(
  rev: number,
  exact = false,
  cloud?: Settings | null,
): Promise<void> {
  const next = exact ? rev : Math.max(rev, await knownRev());
  await chrome.storage.local.set({
    [REV_KEY]: next,
    // `cloud`: the synced settings the cloud holds at `rev`, kept with it for
    // the next conflict (SYNC_BASE_KEY). In the same write as the revision,
    // and only for the revision kept: another tab's newer one has its own.
    ...(cloud && next === rev
      ? { [SYNC_BASE_KEY]: { rev, settings: syncedOnly(cloud) } }
      : {}),
  });
}

/**
 * The synced settings as the cloud held them when this browser last pushed
 * or pulled, or null when it has no copy for the revision it knows (it has
 * not synced since it got this code, another tab moved the revision, the
 * student declined "Restore your settings?"). A setting the copy does not
 * hold did not exist then: every browser read its default.
 */
async function syncBase(): Promise<Settings | null> {
  const store = await chrome.storage.local.get([REV_KEY, SYNC_BASE_KEY]);
  const base = store[SYNC_BASE_KEY] as { rev?: unknown; settings?: unknown } | undefined;
  if (!base || typeof base.rev !== "number" || base.rev !== store[REV_KEY]) return null;
  if (!base.settings || typeof base.settings !== "object") return null;
  return { ...CONFIG_DEFAULT, ...(base.settings as Settings) };
}

/** This browser's synced settings, as a push sends them. */
async function localSyncSettings(): Promise<Settings> {
  const settings: Settings = {};
  for (const key of CLOUD_SYNC_KEYS) settings[key] = await getConfig(key);
  return settings;
}

/**
 * Writes the cloud's values of `keys` over this browser's, with the cloud's
 * revision and the copy of what it holds (SYNC_BASE_KEY) in the same write:
 * one storage event, by which the hub tells a sync from an edit. Only synced
 * settings are written (the callers pass keys of CLOUD_SYNC_KEYS), never one
 * the cloud does not hold, nor a malformed value (another build, a
 * hand-edited push): a backup import refuses those too, and getConfig would
 * throw on them.
 * @param backup An explicit pull: what it replaces is first kept under
 *   PULL_BACKUP_KEY (not when it replaces nothing: the last backup stays).
 * @returns Whether a setting of this browser changed.
 */
async function takeFromCloud(
  cloud: Settings,
  rev: number | null,
  keys: readonly string[],
  backup = false,
): Promise<boolean> {
  const local = await localSyncSettings();
  const values: Settings = {};
  for (const key of keys) {
    const value = cloud[key];
    if (value === undefined || !isValidStoredValue(key, value)) continue;
    if (!sameValue(local[key], value)) values[key] = value;
  }
  const changed = Object.keys(values).length > 0;
  if (backup && changed) await keepPullBackup(local);
  if (rev !== null) {
    values[REV_KEY] = rev;
    values[SYNC_BASE_KEY] = { rev, settings: syncedOnly(cloud) };
  }
  if (changed || rev !== null) await chrome.storage.local.set(values);
  return changed;
}

/** Whether two times (ms) fall on the same UTC day: the worker's write budget is per UTC day. */
function sameUtcDay(a: number, b: number): boolean {
  return Math.floor(a / 86_400_000) === Math.floor(b / 86_400_000);
}

/**
 * GET the private settings document. With `meta`, only its metadata
 * (activeSessions, discordId...), without the settings blob: the popup opens
 * on it, and a user's custom CSS, presets and image histories are several KB
 * it has no use for. An older worker knows no `fields` and answers the whole
 * document, which serves just as well; a 404 there is retried without the
 * filter before it is taken for a missing record.
 */
export async function fetchPrivateSettings(
  options: { meta?: boolean } = {},
): Promise<PrivateSettingsResult> {
  const auth = await cloudCredentials();
  if (!auth) return { ok: false, reason: "auth" };

  let res = await workerFetch(
    options.meta ? `${PRIVATE_SETTINGS}?fields=meta` : PRIVATE_SETTINGS,
    { auth },
  );
  if (options.meta && res.status === 404) {
    res = await workerFetch(PRIVATE_SETTINGS, { auth });
  }
  if (!res.ok) {
    const reason = await privateFailure(res);
    if (reason !== "auth") {
      console.error(
        "[fetchPrivateSettings] failed:",
        res.status,
        res.message ?? res.text,
      );
    }
    return { ok: false, reason };
  }
  const data = (res.json ?? {}) as Record<string, unknown>;
  const settings =
    data.settings && typeof data.settings === "object"
      ? (data.settings as Partial<BetterIntraConfig>)
      : {};
  return {
    ok: true,
    settings,
    activeSessions: Number(data.activeSessions ?? 0),
    rev: revIn(res),
  };
}

/** The session count the popup last saw, or null when it never did. */
export async function getLastKnownSessions(): Promise<number | null> {
  try {
    const store = await chrome.storage.local.get(LAST_SESSIONS_KEY);
    const value = store[LAST_SESSIONS_KEY];
    return typeof value === "number" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Asks the worker how many sessions the account has and remembers the answer
 * for the popup's next first paint.
 * @returns The count, or null when the worker did not answer (or refused).
 */
export async function refreshSessionCount(): Promise<number | null> {
  const result = await fetchPrivateSettings({ meta: true });
  if (!result.ok) return null;
  await chrome.storage.local.set({
    [LAST_SESSIONS_KEY]: result.activeSessions,
  });
  return result.activeSessions;
}

/**
 * Tests the connection to the worker by fetching the number of active sessions.
 * @returns A promise that resolves to the number of active sessions, or 0 on failure.
 */
export async function testCloudConnection(): Promise<number> {
  return (await refreshSessionCount()) ?? 0;
}

/**
 * Why a private call failed: "auth" the session is gone (CLOUD_AUTH_FAILED is
 * set, the UI offers to sign in again); "network" no answer in time; "busy"
 * the worker's rate limit (429); "too-large" a value or the record is over the
 * worker's size limits (413); "conflict" another browser pushed since this one
 * last pulled or pushed (409, nothing written: Pull, or push without the
 * check); "daily-limit" the server's writes of the day are spent (503
 * daily_write_budget, nothing can succeed before 00:00 UTC); "kv-busy" a
 * write refused twice for KV's one-a-second limit (503 kv_busy, seconds);
 * "rejected" any other worker error.
 */
export type CloudFailure =
  | "auth"
  | "network"
  | "busy"
  | "too-large"
  | "conflict"
  | "daily-limit"
  | "kv-busy"
  | "other-account"
  | "rejected";
export type PushResult = "ok" | CloudFailure;

/**
 * chrome.storage.local key, not a setting: why the last push failed, until a
 * push succeeds. Friends, the public profile, the look and auto push all push
 * without waiting for the answer, so their failures used to vanish into the
 * console while other devices and visitors kept the stale copy. The popup
 * shows it; the hub can too.
 */
export const PUSH_FAILURE_KEY = "CLOUD_PUSH_FAILURE";

export interface PushFailure {
  /**
   * "auth" is left to CLOUD_AUTH_FAILED and its sign-in prompt, and
   * "other-account" to the question of account-switch.ts.
   */
  reason: Exclude<CloudFailure, "auth" | "other-account">;
  /**
   * The worker's own words (e.g. "Invalid settings payload"). For a
   * too_large answer, its key and limit instead ("CUSTOM_CSS > 64 KB", "Ko"
   * in French), which read in both languages where the worker's English did
   * not.
   */
  detail: string;
  at: number;
}

const PUSH_FAILURE_REASONS: ReadonlySet<string> = new Set([
  "network",
  "busy",
  "too-large",
  "conflict",
  "daily-limit",
  "kv-busy",
  "rejected",
]);

async function recordPushFailure(
  reason: CloudFailure,
  res: WorkerResult,
): Promise<void> {
  if (reason === "auth" || reason === "other-account") return;
  const { key, max } = (res.json ?? {}) as { key?: unknown; max?: unknown };
  const failure: PushFailure = {
    reason,
    detail:
      res.error === "too_large" && typeof max === "number"
        ? // the unit is a word too: "Ko" in French
          t("{key} > {size} KB", {
            key: typeof key === "string" ? key.slice(0, 64) : "",
            size: Math.round(max / 1024),
          }).trim()
        : (res.message ?? res.text ?? "").trim().slice(0, 200),
    at: Date.now(),
  };
  try {
    await chrome.storage.local.set({ [PUSH_FAILURE_KEY]: failure });
  } catch {
    /* the push result still reaches the caller */
  }
}

async function clearPushFailure(): Promise<void> {
  try {
    await chrome.storage.local.remove(PUSH_FAILURE_KEY);
  } catch {
    /* best effort */
  }
}

/**
 * Why the last push failed, or null when the last one went through (or it
 * was the day's limit of an earlier UTC day).
 */
export async function getPushFailure(): Promise<PushFailure | null> {
  try {
    const value = (await chrome.storage.local.get(PUSH_FAILURE_KEY))[
      PUSH_FAILURE_KEY
    ] as Partial<PushFailure> | undefined;
    if (!value || typeof value !== "object") return null;
    if (!PUSH_FAILURE_REASONS.has(String(value.reason))) return null;
    const at = typeof value.at === "number" ? value.at : 0;
    // The day's limit ends at 00:00 UTC: yesterday's no longer holds pushes
    // back, and the popup must not say "used up for today" the next morning.
    if (value.reason === "daily-limit" && !sameUtcDay(at, Date.now())) return null;
    return {
      reason: value.reason as PushFailure["reason"],
      detail: typeof value.detail === "string" ? value.detail : "",
      at,
    };
  } catch {
    return null;
  }
}

/**
 * One sentence for a failed cloud call, the same in the popup and the hub.
 * `detail` is PushFailure's (the worker's words, or a too_large answer's
 * "CUSTOM_CSS > 64 KB").
 */
export function describeCloudFailure(
  reason: CloudFailure,
  detail = "",
): string {
  const said = detail.trim();
  switch (reason) {
    case "conflict":
      return t(
        "Another browser changed your cloud settings: Pull them, or push again to replace them.",
      );
    case "daily-limit":
      return workerErrorText({ error: "daily_write_budget" })!;
    case "kv-busy":
      return workerErrorText({ error: "kv_busy" })!;
    case "auth":
      return t("Your session expired: sign in again.");
    case "other-account":
      return t(
        "This browser holds another account's settings: open your Intra profile and choose what to do with them first.",
      );
    case "network":
      return t(
        "The Cuter Intra server ({host}) did not answer. Your settings are kept on this browser.",
        { host: WORKER_HOST },
      );
    case "busy":
      return t("Too many pushes in a short time. Wait a minute, then push again.");
    case "too-large":
      return said
        ? t(
            "Too large for the cloud ({detail}). Shorten your custom CSS or delete saved presets, then push again.",
            { detail: said },
          )
        : t(
            "Too large for the cloud. Shorten your custom CSS or delete saved presets, then push again.",
          );
    default:
      return said
        ? t("The server refused the push: {detail}", { detail: said })
        : t("The server refused the push.");
  }
}

/**
 * The settings POSTs of this page, one after the other. Each one reads the
 * revision when its turn comes: two at once (the hub's push and a friend
 * added, a full push and the look's few keys) sent the same baseRev, and the
 * second was refused as a conflict with the first.
 */
let settingsPosts: Promise<unknown> = Promise.resolve();

function oneAtATime<T>(run: () => Promise<T>): Promise<T> {
  const next = settingsPosts.then(run, run);
  settingsPosts = next.catch(() => {});
  return next;
}

export interface PushOptions {
  /**
   * "Push anyway": no baseRev, so the worker writes over what another browser
   * pushed. Only on the user's explicit choice after a conflict.
   */
  force?: boolean;
}

/**
 * Gathers all local settings (except cloud credentials) and pushes them to the cloud.
 * The reason of a failure other than "auth" is also kept under
 * PUSH_FAILURE_KEY until a push succeeds.
 *
 * It names the revision this browser last pulled or pushed (baseRev): every
 * key is sent, defaults included, so a browser that never saw another one's
 * push would put back its friends list, avatar and custom CSS. The worker
 * answers 409 ("conflict") and writes nothing when the stored revision is
 * newer. A worker without revisions ignores it and answers "Saved".
 *
 * A browser that never learnt a revision (updated from 1.17.1 or older) has
 * nothing to compare with: it pushes
 * without baseRev, as before revisions existed, and adopts the revision of
 * that write. Sending 0 made the first push of every student after the
 * update a conflict, and stopped their automatic pushes until they chose.
 * Declining "Restore your settings?" is the one case that stores 0 on
 * purpose: this browser holds defaults and the cloud a backup.
 */
export function pushSettings(options: PushOptions = {}): Promise<PushResult> {
  return oneAtATime(() => pushEverything(!!options.force));
}

async function pushEverything(force: boolean): Promise<PushResult> {
  const auth = await cloudCredentials();
  if (!auth) return "auth";
  if (await holdsAnotherAccount(auth.login)) return "other-account";

  let settings = await localSyncSettings();

  let baseRev = force ? null : await revIfKnown();
  const post = () =>
    workerFetch(PRIVATE_SETTINGS, {
      method: "POST",
      body: baseRev === null ? { settings } : { settings, baseRev },
      auth,
    });
  let res = await post();
  if (res.error === "conflict" && baseRev !== null) {
    // Another tab of this browser pushed while this push was out (two hubs
    // open, each answering the same change): it stored its revision, and it
    // sent these same settings, so there is nothing of another browser to
    // lose. Once, with the revision it left.
    const now = await revIfKnown();
    if (now !== null && now > baseRev) {
      baseRev = now;
      res = await post();
    }
  }
  // Another browser pushed. When it and this one changed different settings
  // since the last sync, its changes are taken and the push goes again, once,
  // over the revision just read: nothing is lost on either side. A setting
  // changed on both sides, or no copy of the last sync, and the conflict
  // stands: nothing is written anywhere until the student chooses.
  if (res.error === "conflict" && baseRev !== null && (await mergeFromCloud())) {
    settings = await localSyncSettings();
    baseRev = await revIfKnown();
    res = await post();
  }
  if (res.ok) {
    await chrome.storage.local.set({ LAST_CLOUD_SYNC: Date.now() });
    const rev = revIn(res);
    // A no-op answers the stored revision, which may be older than baseRev
    // (this browser's last write, read back stale): never step back.
    // Either way the cloud now holds `settings`: kept for the next conflict.
    if (rev !== null) await rememberRev(Math.max(rev, baseRev ?? 0), false, settings);
    else if (baseRev === null) {
      // Without baseRev the worker answers the text "Saved", no revision:
      // ask for it, or the next push would be refused over this very write.
      const meta = await fetchPrivateSettings({ meta: true });
      if (meta.ok && meta.rev !== null) await rememberRev(meta.rev, false, settings);
    }
    await clearPushFailure();
    return "ok";
  }
  // Recorded, and shown by the popup and the hub footer: not logged as an
  // error (a 429 after a burst of edits filled the extension's error list).
  const reason = await privateFailure(res);
  await recordPushFailure(reason, res);
  return reason;
}

/**
 * Pushes a few keys this browser just changed (the profile visuals, the
 * published look, the emptied calendar link); the worker merges them into
 * the record. Failures are recorded, never cleared: these keys fitting says
 * nothing about the full push.
 *
 * baseRev is sent so that the answer carries the new revision: without it,
 * this browser's next full push would be refused over its own write. On a
 * conflict the keys are sent again without it, since they were changed here
 * and win as they always did, but that revision is not adopted: the next
 * full push must still see what the other browser changed.
 */
export function pushPartial(settings: Record<string, unknown>): Promise<PushResult> {
  return oneAtATime(async () => {
    const auth = await cloudCredentials();
    if (!auth) return "auth";
    if (await holdsAnotherAccount(auth.login)) return "other-account";
    const baseRev = await knownRev();
    let res = await workerFetch(PRIVATE_SETTINGS, {
      method: "POST",
      auth,
      body: { settings, baseRev },
    });
    if (res.error === "conflict") {
      res = await workerFetch(PRIVATE_SETTINGS, { method: "POST", auth, body: { settings } });
    } else {
      const rev = revIn(res);
      if (res.ok && rev !== null) {
        // the copy of the last sync follows the revision: the cloud now holds
        // these keys too (read before the revision moves, it counts for it)
        const base = await syncBase();
        await rememberRev(Math.max(rev, baseRev), false, base && { ...base, ...settings });
      }
    }
    if (res.ok) return "ok";
    const reason = await privateFailure(res);
    await recordPushFailure(reason, res);
    return reason;
  });
}

/** What diffWithCloud() read and found. */
export interface CloudDiff {
  /** The cloud copy and its revision. */
  cloud: Settings;
  rev: number | null;
  /** This browser's synced settings. */
  local: Settings;
  /**
   * False when this browser has no copy of the last sync: nothing says who
   * changed what, and every setting that differs is in `merge.conflicts`.
   */
  hasBase: boolean;
  merge: Merge;
}

/**
 * Reads the cloud copy and sorts what differs from this browser's settings
 * (sync-merge.ts): one GET, nothing written.
 */
export async function diffWithCloud(): Promise<CloudDiff | CloudFailure> {
  const result = await fetchPrivateSettings();
  if (!result.ok) return result.reason;
  const base = await syncBase();
  const local = await localSyncSettings();
  const cloud = result.settings as Settings;
  const merge = mergeSettings(base, local, cloud, CLOUD_SYNC_KEYS);
  // The hash of the calendar this browser last uploaded (calendar-sync.ts)
  // is each browser's own bookkeeping, not a choice: this browser's stays.
  merge.conflicts = merge.conflicts.filter((key) => key !== "CALENDAR_EVENTS_HASH");
  return { cloud, rev: result.rev, local, hasBase: base !== null, merge };
}

/**
 * After a refused push: takes the cloud's changes when none of them is on a
 * setting this browser changed too. Never without a copy of the last sync:
 * a browser that has none behaves as it always did.
 * @returns Whether the push can go again.
 */
async function mergeFromCloud(): Promise<boolean> {
  if (!(await syncBase())) return false;
  const diff = await diffWithCloud();
  if (typeof diff === "string" || diff.rev === null || diff.merge.conflicts.length) return false;
  await takeFromCloud(diff.cloud, diff.rev, diff.merge.take);
  return true;
}

/**
 * Settles what diffWithCloud() found, on the student's choice for the
 * settings in conflict: "pull" takes the cloud's values (this browser's
 * settings are first kept under PULL_BACKUP_KEY), "push" keeps this
 * browser's and sends them. With a copy of the last sync, the settings only
 * the cloud changed are taken either way and those only this browser changed
 * are pushed either way; without one, "pull" takes the whole cloud copy and
 * "push" sends every setting, as Pull and Push anyway always did.
 *
 * The push names the revision just read instead of going without a check: a
 * third browser pushing meanwhile is a new conflict, not an overwrite.
 * @returns "applied" when it went through and settings of this browser
 *   changed (the caller reloads the page), else how the push went.
 */
export async function settleWithCloud(
  diff: CloudDiff,
  choice: "pull" | "push",
): Promise<PushResult | "applied"> {
  const { merge } = diff;
  const pull = choice === "pull";
  const keys = !pull
    ? merge.take
    : diff.hasBase
      ? [...merge.take, ...merge.conflicts]
      : CLOUD_SYNC_KEYS;
  const applied = await takeFromCloud(diff.cloud, diff.rev, keys, pull);
  await settleConflict();
  // after a pull there is something to send only when this browser changed
  // settings the cloud did not
  const result = pull && !merge.keep.length ? "ok" : await pushSettings();
  return result === "ok" && applied ? "applied" : result;
}

/**
 * pushSettings() as a boolean, for the callers that only need to know whether
 * it went through. It stays a boolean on purpose: a string reason would be
 * truthy in their `if (await syncToCloud())`. Use pushSettings() for the
 * reason, and getPushFailure() for the worker's words.
 * @returns A promise that resolves to true on success, false on failure.
 */
export async function syncToCloud(): Promise<boolean> {
  // The automatic pushes (a friend added, the look republished...) wait for
  // the answer to "Restore your settings?": until then this browser holds
  // defaults, and a push replaces the cloud copy key by key. The Push
  // buttons call pushSettings() and stay the user's call.
  if ((await chrome.storage.local.get(RESTORE_PENDING_KEY))[RESTORE_PENDING_KEY]) {
    return false;
  }
  // Another student's Intra session on this browser: what they do here is not
  // this account's (account-switch.ts tells them).
  const login = await getCloudLogin();
  if (login && pageIsAnotherStudents(login)) return false;
  // After a conflict every full push is refused the same way until the user
  // pulls or pushes anyway; after the daily limit, until 00:00 UTC (the
  // failure is not read back after that). Asking again on every friend
  // added would only spend the worker's requests.
  const reason = (await getPushFailure())?.reason;
  if (reason === "conflict" || reason === "daily-limit") return false;
  // One automatic push at a time. Two friends added in a row, or a friend
  // and the look together, sent one whole push each, and the worker's write
  // limit (10 a minute per login, shared with uploads and sign-in) answered
  // 429. A request made while a push is out is served by one more push after
  // it, which reads the settings as they are by then.
  if (pushInFlight) {
    pushAgain = true;
    return pushInFlight;
  }
  pushInFlight = (async () => {
    let result: PushResult;
    do {
      pushAgain = false;
      result = await pushSettings();
    } while (pushAgain && result === "ok");
    // No retry for a conflict (only the user can choose between Pull and
    // Push anyway) nor for the daily limit (nothing succeeds before 00:00
    // UTC): both stay recorded for the popup and the hub.
    if (result === "busy") retryAfterLimit(LIMIT_RETRY_MS);
    else if (result === "kv-busy") retryAfterLimit(KV_BUSY_RETRY_MS);
    else if (retryTimer && result === "ok") {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    return result === "ok";
  })().finally(() => {
    pushInFlight = null;
  });
  return pushInFlight;
}

/** The automatic push in flight, and whether a request came in meanwhile. */
let pushInFlight: Promise<boolean> | null = null;
let pushAgain = false;
/** After a 429 ("retry in a minute"), one more try once the minute is over. */
const LIMIT_RETRY_MS = 65_000;
/** After a kv_busy 503 (Retry-After: 2, the worker already waited once). */
const KV_BUSY_RETRY_MS = 5_000;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function retryAfterLimit(wait: number): void {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void syncToCloud();
  }, wait);
}

/**
 * A specialized sync function to quickly update only the user's visual settings.
 * @param visuals An object containing URLs and modes for profile visuals.
 */
export async function syncMyVisuals(visuals: {
  avatar: string;
  banner: string;
  bannerMode?: string;
  bannerColor?: string;
  background: string;
  backgroundMode?: string;
  backgroundColor?: string;
  avatarBg?: string;
  decoration?: string;
  avatarPosX?: number;
  avatarPosY?: number;
  avatarScale?: number;
  badgeBg?: string;
}): Promise<boolean> {
  if (!(await cloudCredentials())) return true;

  const result = await pushPartial({
    PROFILE_IMAGE_URL: visuals.avatar,
    PROFILE_BANNER_URL: visuals.banner,
    PROFILE_BANNER_MODE: visuals.bannerMode || "fill",
    PROFILE_BANNER_COLOR: visuals.bannerColor || "",
    PROFILE_BACKGROUND_URL: visuals.background,
    PROFILE_BACKGROUND_MODE: visuals.backgroundMode || "fill",
    PROFILE_BACKGROUND_COLOR: visuals.backgroundColor || "",
    PROFILE_AVATAR_BG: visuals.avatarBg || "transparent",
    PROFILE_DECORATION: visuals.decoration || "none",
    PROFILE_AVATAR_POSITION_X: visuals.avatarPosX ?? 50,
    PROFILE_AVATAR_POSITION_Y: visuals.avatarPosY ?? 50,
    PROFILE_AVATAR_SCALE: visuals.avatarScale ?? 100,
    PROFILE_BADGE_BG: visuals.badgeBg || "",
    PROFILE_IMAGE_HISTORY: await getConfig("PROFILE_IMAGE_HISTORY"),
    PROFILE_BANNER_HISTORY: await getConfig("PROFILE_BANNER_HISTORY"),
    PROFILE_BACKGROUND_HISTORY: await getConfig(
      "PROFILE_BACKGROUND_HISTORY",
    ),
  });
  // Recorded by pushPartial when it fails, never cleared when it succeeds:
  // these few visual keys fitting says nothing about the full push.
  if (result !== "ok") console.error("Cloud Quick Sync Error:", result);
  // false: the look is stored here only (the editor says so and sends it
  // again). Nothing to send when signed out, which is not a failure.
  return result === "ok";
}

/**
 * After Stop sharing: empties the calendar link in the cloud copy of the
 * settings, and only that. The synced CALENDAR_SYNC_TOKEN names a revoked
 * link, which a browser restoring the copy would offer as current. A whole
 * push would upload every setting of a student who chose Manual push, on the
 * click meant to take data off the server; the worker merges these two keys
 * into the record and writes nothing when the copy never held a link. Best
 * effort: a stale copy only shows a dead link until that browser's next
 * upload, which the worker answers 410 (calendar-sync.ts).
 */
export async function forgetCloudCalendarLink(): Promise<void> {
  if (!(await cloudCredentials())) return;
  await pushPartial({ CALENDAR_SYNC_TOKEN: "", CALENDAR_EVENTS_HASH: "" });
}

/**
 * Fetches the public visual settings for a given user login.
 * @param login The target user's 42 login.
 * @returns A promise that resolves to the user's visual settings, or null on failure.
 */
export async function fetchUserVisuals(
  login: string,
): Promise<VisualUrls | null> {
  try {
    const hashedTarget = await hashLogin(login);
    const response = await workerFetch(
      `/api/v1/public/visuals?login=${encodeURIComponent(hashedTarget)}`,
      { timeoutMs: 8_000 },
    );
    if (!response.ok || !response.json) return null;
    const data = response.json as Record<string, unknown>;

    // Another user's values: validate them once here so that every consumer
    // (cache, comparisons, applyImgs) sees the same sanitised object.
    return sanitizeVisualUrls({
      avatar: String(data.avatar || ""),
      banner: String(data.banner || ""),
      bannerMode: String(data.bannerMode || "fill"),
      bannerColor: String(data.bannerColor || ""),
      background: String(data.background || ""),
      backgroundMode: String(data.backgroundMode || "fill"),
      backgroundColor: String(data.backgroundColor || ""),
      avatarBg: String(data.avatarBg || "transparent"),
      decoration: String(data.decoration || "none"),
      avatarPosX: Number(data.avatarPosX ?? 50),
      avatarPosY: Number(data.avatarPosY ?? 50),
      avatarScale: Number(data.avatarScale ?? 100),
      badgeBg: String(data.badgeBg || ""),
      theme: (data.theme as { profileColor?: string }) || null,
      logtime: (data.logtime as Record<string, unknown>) || null,
      look: (data.look as Record<string, unknown>) || null,
      extras: (data.extras as Record<string, unknown>) || null,
    });
  } catch (error) {
    console.error(error);
    return null;
  }
}

/**
 * Fetches the current user's settings from the cloud.
 * @returns A promise that resolves to a partial config object, or null on failure.
 */
export async function fetchMySettings(): Promise<Partial<BetterIntraConfig> | null> {
  const result = await fetchPrivateSettings();
  return result.ok ? result.settings : null;
}

/** Whether a cloud document holds anything worth restoring. */
export function hasCloudData(settings: Partial<BetterIntraConfig>): boolean {
  return Object.entries(settings).some(
    ([k, v]) =>
      k !== "CLOUD_TOKEN" && k !== "CLOUD_LOGIN" && v != null && v !== "",
  );
}

/**
 * Logs the user out by deleting the current session from the worker and clearing local credentials.
 * @returns A promise that resolves to true on success.
 */
export async function logoutCloud(): Promise<boolean> {
  // The settings stay: the next account to sign in here must know they are
  // not its own (account-switch.ts).
  await rememberOwner(await getCloudLogin());
  const auth = await cloudCredentials();
  if (auth) {
    const res = await workerFetch(PRIVATE_SETTINGS, { method: "DELETE", auth });
    if (!res.ok) {
      console.error("Failed to notify worker of logout", res.status, res.text);
    }
  }

  await chrome.storage.local.remove([
    "CLOUD_TOKEN",
    "CLOUD_LOGIN",
    "CLOUD_AUTH_FAILED",
    // the next student to sign in here has not read the notice
    "SIGNIN_DISCLOSURE_ACCEPTED",
    LAST_SESSIONS_KEY,
    PUSH_FAILURE_KEY,
    REV_KEY,
    LOOK_PENDING_KEY,
    // the copies of the synced settings the sync keeps (sync-store.ts): the
    // settings themselves stay, as before, but not a second copy of them
    SYNC_BASE_KEY,
    PULL_BACKUP_KEY,
  ]);
  return true;
}

/**
 * Sends a request to the worker to wipe all cloud data associated with the user's account.
 * @returns A promise that resolves to true on success, false on failure.
 */
export async function wipeAllCloudData(): Promise<boolean> {
  const auth = await cloudCredentials();
  if (!auth) return false;

  const response = await workerFetch(`${PRIVATE_SETTINGS}?all=true`, {
    method: "DELETE",
    auth,
    timeoutMs: 20_000,
  });
  if (response.ok) {
    await rememberOwner(auth.login);
    // The worker revoked every calendar link: forget ours too, or the
    // panel keeps showing (and the next push re-uploads) a dead one.
    await chrome.storage.local.remove([
      "CLOUD_TOKEN",
      "CLOUD_LOGIN",
      "CLOUD_AUTH_FAILED",
      "SIGNIN_DISCLOSURE_ACCEPTED",
      LAST_SESSIONS_KEY,
      PUSH_FAILURE_KEY,
      REV_KEY,
      LOOK_PENDING_KEY,
      SYNC_BASE_KEY,
      PULL_BACKUP_KEY,
      "CALENDAR_SYNC_TOKEN",
      "CALENDAR_EVENTS_HASH",
      // upload-cleanup.ts's deletes still to do: the wipe deleted every
      // upload, and after a new sign-in they could take down an image
      // uploaded since from another browser
      "PENDING_IMAGE_CLEANUP",
      "PROFILE_LOOK_UNSENT",
    ]);
    return true;
  }
  console.error("Wipe cloud data failed:", response.status, response.text);
  return false;
}

/**
 * Pull: replaces this browser's synced settings with the cloud copy (when it
 * holds anything) and takes its revision, so the next push is no longer
 * refused as a conflict. The caller reloads the page. A conflict recorded
 * for the popup and the hub is settled by it. The settings it replaces are
 * kept first (PULL_BACKUP_KEY, "Undo last pull" in the hub).
 */
export async function pullSettings(): Promise<PrivateSettingsResult> {
  const result = await fetchPrivateSettings();
  if (!result.ok) return result;
  const some = hasCloudData(result.settings);
  if (some) await clearAuthFailed();
  await takeFromCloud(result.settings as Settings, result.rev, some ? CLOUD_SYNC_KEYS : [], true);
  if (some) await chrome.storage.local.set({ LAST_CLOUD_SYNC: Date.now() });
  await settleConflict();
  return result;
}

/** Forgets a recorded conflict: this browser now holds the cloud's revision. */
async function settleConflict(): Promise<void> {
  if ((await getPushFailure())?.reason === "conflict") await clearPushFailure();
}

/** Set by a fresh sign-in, cleared once "Restore your settings?" is answered. */
const RESTORE_PENDING_KEY = "PENDING_SETTINGS_RESTORE";

/**
 * Prompts the user to restore their cloud settings after a fresh 42 connect.
 * Triggered by the PENDING_SETTINGS_RESTORE flag, which stays until the
 * question is answered (or there is nothing to restore): syncToCloud() holds
 * the automatic pushes meanwhile. It used to be removed before the backup
 * was even read, so a push could overwrite the backup under the dialog.
 */
export async function maybePromptRestore(): Promise<void> {
  // Signed out, there is nothing to ask nor to note: no storage read on every
  // page (the login comes from the settings snapshot). A flag left without a
  // session is set again by the next sign-in.
  const login = await getCloudLogin();
  if (!login) return;
  const stored = (await chrome.storage.local.get([
    RESTORE_PENDING_KEY,
    SETTINGS_OWNER_KEY,
  ])) as Record<string, unknown>;
  if (!stored[RESTORE_PENDING_KEY]) {
    // An account signed in before this was kept: noted now, so that the next
    // sign-in can tell whether it is the same one.
    if (!stored[SETTINGS_OWNER_KEY]) await rememberOwner(login);
    return;
  }

  if (!(await getConfig("CLOUD_TOKEN"))) {
    await chrome.storage.local.remove(RESTORE_PENDING_KEY);
    return;
  }

  // First whose settings these are. Before the read: a push waits for the
  // pending flag, so an unanswered question publishes nothing.
  const owner = await settleOwner(login);
  if (owner === "unanswered") return;
  // Another tab answered while this one waited, and went on to the restore
  // question: asking it here too would only show a dialog that does nothing.
  const pending = (await chrome.storage.local.get(RESTORE_PENDING_KEY)) as Record<string, unknown>;
  if (!pending[RESTORE_PENDING_KEY]) return;

  // No answer from the server: asked again on the next page.
  const cloud = await fetchPrivateSettings();
  if (!cloud.ok) return;
  const { settings, rev } = cloud;
  // Whatever the answer, the revision is settled below (taken, or forgotten
  // so that the next push asks): a conflict recorded before this sign-in
  // (a Reconnect after a 401 keeps it) held the automatic pushes for good.
  await settleConflict();

  // Nothing to restore, or restored: this browser now holds what the cloud
  // does as far as a conflict goes. Cancel sets the revision to 0 (the one
  // stored may even be another login's, from before this sign-in): older than
  // any cloud copy, so the next full push is refused and asks (Pull, or Push
  // anyway) instead of replacing the backup with this browser's defaults.
  // Removing it made that push go without baseRev, which the worker accepts.
  if (!hasCloudData(settings)) {
    if (rev !== null) await rememberRev(rev, true, settings as Settings);
    await chrome.storage.local.remove(RESTORE_PENDING_KEY);
    // the page still shows what was just cleared
    if (owner === "cleared") window.location.reload();
    return;
  }
  // "Start from yours" has answered this one already.
  const restore =
    owner === "cleared" ||
    (await showConfirmDialog({
      message: t("Cloud backup of {login} found. Restore your settings?", { login }),
      confirmLabel: t("Restore"),
      cancelLabel: t("Cancel"),
    }));
  // The sign-in reloads every profile tab and each one asks. Once a tab has
  // answered, the others' dialogs are stale: a late Cancel there set the
  // revision to 0 after a Restore (a false conflict on the next push), and a
  // late Restore put this tab's old copy over what was changed since.
  const still = (await chrome.storage.local.get(RESTORE_PENDING_KEY)) as Record<string, unknown>;
  if (!still[RESTORE_PENDING_KEY]) return;
  await chrome.storage.local.remove(RESTORE_PENDING_KEY);
  if (restore) {
    // a pull like the Pull button's: what this browser held is kept first
    // (not after a clear: "Undo last pull" would have nothing to bring back)
    await takeFromCloud(settings as Settings, rev, CLOUD_SYNC_KEYS, owner !== "cleared");
    window.location.reload();
  } else {
    await chrome.storage.local.set({ [REV_KEY]: 0 });
    // no copy of a last sync either: the push that asks compares nothing
    await chrome.storage.local.remove(SYNC_BASE_KEY);
  }
}
