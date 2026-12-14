/**
 * What differs between this browser's settings and the cloud copy, and who
 * changed it. Pure: no storage, no network (account.ts feeds it).
 *
 * A push the worker refuses (409) only says that another browser pushed
 * since this one last synced. With the settings as they were at that last
 * sync (`base`), each setting that differs falls in one of three cases:
 *  - only the cloud changed it: its value is taken, nobody loses anything;
 *  - only this browser changed it: its value is kept, and pushed;
 *  - both changed it, to different values: a conflict, the student chooses.
 * Without `base` (a browser that has not synced since it got this code)
 * nothing says who changed what: every setting that differs is a conflict.
 *
 * The idea comes from Better Intra 1.12 (merge.ts); values are compared here
 * as values, not as text, and a setting the cloud does not hold is never a
 * difference: a push adds it, a pull leaves it alone.
 */
export type Settings = Record<string, unknown>;

export interface Merge {
  /** Changed in the cloud only (or missing here): the cloud's value is taken. */
  take: string[];
  /** Changed here only: this browser's value stays, the next push sends it. */
  keep: string[];
  /** Changed on both sides to different values, or nothing says by whom. */
  conflicts: string[];
}

/**
 * The same value: lists item by item in their order, objects key by key
 * whatever the order of the keys. A key holding undefined counts as absent.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Settings;
  const right = b as Settings;
  const keys = (o: Settings) => Object.keys(o).filter((k) => o[k] !== undefined);
  const mine = keys(left);
  return (
    mine.length === keys(right).length && mine.every((k) => sameValue(left[k], right[k]))
  );
}

/**
 * Sorts the settings that differ between `local` and `cloud`, by what `base`
 * (both sides at the last sync, null when unknown) says of each.
 * @param keys The settings to look at; those of both sides when left out.
 */
export function mergeSettings(
  base: Settings | null,
  local: Settings,
  cloud: Settings,
  keys: readonly string[] = Object.keys({ ...local, ...cloud }),
): Merge {
  const merge: Merge = { take: [], keep: [], conflicts: [] };
  for (const key of keys) {
    const mine = local[key];
    const theirs = cloud[key];
    if (theirs === undefined || sameValue(mine, theirs)) continue;
    const was = base?.[key];
    if (mine === undefined || (was !== undefined && sameValue(mine, was))) merge.take.push(key);
    else if (was !== undefined && sameValue(theirs, was)) merge.keep.push(key);
    else merge.conflicts.push(key);
  }
  return merge;
}
