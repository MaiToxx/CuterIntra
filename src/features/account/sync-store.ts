/**
 * What the settings sync keeps in chrome.storage.local besides the settings.
 * Neither key is a setting: a push sends CLOUD_SYNC_KEYS and a Backup file
 * exports CONFIG_DEFAULT's keys, so neither leaves this browser; Sign out and
 * Wipe all data remove both (account.ts), and so does Reset all data.
 * Both hold synced settings only, image URLs included (never image data:
 * see profile/header/local-preview.ts).
 */
import { CLOUD_SYNC_KEYS } from "../../core/config.ts";
import { isValidStoredValue } from "../../core/config/access.ts";
import type { Settings } from "./sync-merge.ts";

/**
 * { rev, settings }: the synced settings as the cloud held them at revision
 * `rev`, written by each full push and each pull. It counts only while `rev`
 * is the revision this browser knows (CLOUD_SETTINGS_REV). At most what the
 * worker stores: 256 KB.
 */
export const SYNC_BASE_KEY = "CLOUD_SYNC_BASE";

/**
 * { at, settings }: this browser's synced settings as they were before the
 * last pull that replaced some of them, without the calendar link. One copy,
 * replaced by the next such pull, removed once put back.
 */
export const PULL_BACKUP_KEY = "CLOUD_PULL_BACKUP";

/** The synced settings among `settings`: all that either key may hold. */
export function syncedOnly(settings: Settings): Settings {
  const out: Settings = {};
  for (const key of CLOUD_SYNC_KEYS) {
    if (settings[key] !== undefined) out[key] = settings[key];
  }
  return out;
}

/**
 * What a pull backup holds of `settings`: the synced ones, less the calendar
 * link and the hash of its last upload, which a Backup file leaves out too.
 * Undo last pull must not bring back a link regenerated or revoked since.
 */
function backedUp(settings: Settings): Settings {
  const out = syncedOnly(settings);
  delete out.CALENDAR_SYNC_TOKEN;
  delete out.CALENDAR_EVENTS_HASH;
  return out;
}

/**
 * Keeps `settings` (this browser's, before a pull) for "Undo last pull".
 * Best effort: a browser short of storage still pulls, as it always did.
 */
export async function keepPullBackup(settings: Settings): Promise<void> {
  try {
    await chrome.storage.local.set({
      [PULL_BACKUP_KEY]: { at: Date.now(), settings: backedUp(settings) },
    });
  } catch {
    /* the pull goes on */
  }
}

interface PullBackup {
  at: number;
  settings: Settings;
}

async function pullBackup(): Promise<PullBackup | null> {
  const stored = (await chrome.storage.local.get(PULL_BACKUP_KEY))[PULL_BACKUP_KEY] as
    | Partial<PullBackup>
    | undefined;
  return stored && typeof stored.at === "number" && stored.settings && typeof stored.settings === "object"
    ? (stored as PullBackup)
    : null;
}

/** When the pull that left a backup was made (ms), or null without one. */
export async function pullBackupAt(): Promise<number | null> {
  return (await pullBackup())?.at ?? null;
}

/**
 * Puts back the settings the last pull replaced, then forgets the backup.
 * The cloud copy is not touched: the settings put back are pushed like any
 * other change. The caller reloads the page.
 * @returns false when there was nothing to put back.
 */
export async function undoLastPull(): Promise<boolean> {
  const backup = await pullBackup();
  if (!backup) return false;
  const values: Settings = {};
  for (const [key, value] of Object.entries(backedUp(backup.settings))) {
    if (isValidStoredValue(key, value)) values[key] = value;
  }
  await chrome.storage.local.set(values);
  await chrome.storage.local.remove(PULL_BACKUP_KEY);
  return true;
}
