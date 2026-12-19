/**
 * Two students, one browser: the school's computers are shared, and an Intra
 * sign-out leaves the extension signed in (or its settings behind).
 *
 * WHY: nothing compared the student of the page with the signed-in account.
 * B's events were uploaded to A's calendar feed, A's older logtime was drawn
 * on B's calendar, and B's first push after a sign-in published what A had
 * left here (bio, links, look, friends) under B's login.
 */
import { CLOUD_SYNC_KEYS } from "../../core/config.ts";
import { hashLogin } from "../../core/crypto.ts";
import { askDialog, showConfirmDialog } from "../../core/dom/confirm-dialog.ts";
import { pageIsAnotherStudents, waitForIntrapyToken } from "../../core/intra/intrapy.ts";
import { t } from "../../core/i18n/i18n.ts";

/** SHA-256 of the login whose settings this browser holds; stays after a sign-out. */
export const SETTINGS_OWNER_KEY = "CLOUD_SETTINGS_OWNER";

/**
 * What belongs to a student without being a synced setting: hand-typed TIGs,
 * caches about friends, consents, and what is still to send for them.
 * (The sync's own copies go with the sign-out, account.ts logoutCloud.)
 */
const PERSONAL_KEYS = [
  "CALENDAR_TIGS",
  "CALENDAR_EVENTS_HASH",
  "CLOUD_SYNC_ENABLED",
  "LAST_CLOUD_SYNC",
  "CLOUD_PULL_BACKUP",
  "CLOUD_SYNC_BASE",
  "CLOUD_SETTINGS_REV",
  "LOOK_PUBLISH_PENDING",
  "LOOK_DEFAULT_PUBLISHED",
  "PROFILE_LOOK_UNSENT",
  "PENDING_IMAGE_CLEANUP",
  "FRIENDS_DATA_CACHE",
  "FRIENDS_LAST_ONLINE",
  "FREEZE_CACHE",
  "FT_PROFILE_STATS_CACHE",
  "EGGS_FOUND",
  "SUBJECT_TRACKER_STATE",
  "SUBJECT_TRACKER_ENABLED",
  "SUBJECT_TRACKER_SEND_DATA",
];

/**
 * What never passes to another account, even when it keeps the settings: the
 * private calendar link (also in the copy "Undo last pull" puts back) and the
 * image deletions still to send, which would hit the new account's uploads.
 */
const NEVER_PASSED_ON = [
  "CALENDAR_SYNC_TOKEN",
  "CALENDAR_EVENTS_HASH",
  "CLOUD_PULL_BACKUP",
  "PENDING_IMAGE_CLEANUP",
];

const stored = async (key: string): Promise<unknown> => (await chrome.storage.local.get(key))[key];

/** Notes whose settings these are, unless it is known already. */
export async function rememberOwner(login: string | null): Promise<void> {
  if (login && !(await stored(SETTINGS_OWNER_KEY))) {
    await chrome.storage.local.set({ [SETTINGS_OWNER_KEY]: await hashLogin(login) });
  }
}

/** Whether this browser still holds the settings of an account other than `login`. */
export async function holdsAnotherAccount(login: string): Promise<boolean> {
  const owner = await stored(SETTINGS_OWNER_KEY);
  return typeof owner === "string" && owner !== (await hashLogin(login));
}

/**
 * After a sign-in, when the settings here are another account's: clear them,
 * or keep them for this one. Nothing is pushed before the answer (the caller
 * holds PENDING_SETTINGS_RESTORE), and closing the dialog is not an answer.
 */
export async function settleOwner(login: string): Promise<"same" | "cleared" | "kept" | "unanswered"> {
  if (!(await holdsAnotherAccount(login))) {
    await rememberOwner(login);
    return "same";
  }
  const fresh = await askDialog({
    title: t("Another account's settings"),
    message: t(
      "You signed in as {login}, but this browser holds the settings of another Cuter Intra account (friends, shortcuts, look, public profile). Clear them and start from yours? What that account never pushed to the cloud is lost. Kept, they become yours and can be published under your name.",
      { login },
    ),
    confirmLabel: t("Clear them"),
    cancelLabel: t("Keep them"),
  });
  if (fresh === null) return "unanswered";
  // Another tab may have answered while this dialog was open: what is here
  // now is this account's own.
  if (!(await holdsAnotherAccount(login))) return "same";
  await chrome.storage.local.remove(
    fresh ? [...CLOUD_SYNC_KEYS, ...PERSONAL_KEYS] : NEVER_PASSED_ON,
  );
  await chrome.storage.local.set({ [SETTINGS_OWNER_KEY]: await hashLogin(login) });
  return fresh ? "cleared" : "kept";
}

const WARNED_KEY = "ft_other_account_warned";

/**
 * On a page the Intra opened for someone else than the signed-in account:
 * says so, once per tab, and offers to sign the extension out.
 */
export async function warnOtherAccount(
  login: string | null,
  signOut: () => Promise<unknown>,
): Promise<void> {
  if (!login || location.hostname !== "profile-v3.intra.42.fr") return;
  if (!(await waitForIntrapyToken()) || !pageIsAnotherStudents(login)) return;
  try {
    if (sessionStorage.getItem(WARNED_KEY)) return;
    sessionStorage.setItem(WARNED_KEY, "1");
  } catch {
    return; // no session storage: better silent than asked on every page
  }
  const leave = await showConfirmDialog({
    title: t("Signed in as someone else"),
    message: t(
      "Cuter Intra is signed in as {login}, not as the student of this Intra session. Until that changes, nothing from this page is sent to that account.",
      { login },
    ),
    confirmLabel: t("Sign out of Cuter Intra"),
    cancelLabel: t("Not now"),
  });
  if (!leave) return;
  await signOut();
  location.reload();
}
