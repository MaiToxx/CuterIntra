/**
 * No stray text selection when an Intra dialog closes.
 *
 * The Intra closes its dialogs on press: the mousedown lands on the backdrop,
 * the dialog unmounts, and the mouseup lands on the page behind it. Chromium
 * then extends a selection between the two points, which can highlight the
 * whole page as Ctrl+A would.
 *
 * Ported from Better Intra 1.11.15 (its src/utils/selection-guard.ts) with
 * the same conditions: a press that starts outside a visible dialog cancels
 * `selectstart` until it ends, and what got selected anyway is dropped on
 * release. `mousedown` itself is left alone, so the Intra's dismiss logic
 * sees the press as it always did. Text inside a dialog stays selectable,
 * and so does the page while no dialog shows.
 *
 * Our own dialogs are modal <dialog>s: a press on their backdrop targets the
 * dialog itself, which counts as inside, so they never arm the guard.
 */
const DIALOG_SELECTOR = '[role="dialog"], dialog[open], [aria-modal="true"]';

let started = false;
/** The press in progress began outside a visible dialog. */
let armed = false;

/** The Intra keeps closed modals in the DOM: only one that shows counts. */
function hasVisibleDialog(): boolean {
  for (const node of document.querySelectorAll(DIALOG_SELECTOR)) {
    if (node.getAttribute("aria-hidden") === "true") continue;
    const style = getComputedStyle(node);
    if (style.display !== "none" && style.visibility !== "hidden") return true;
  }
  return false;
}

/** Installs the three listeners, once per page. */
export function initSelectionGuard(): void {
  if (started) return;
  started = true;
  const on = (type: string, handler: (event: Event) => void) =>
    document.addEventListener(type, handler, true);

  on("mousedown", (event) => {
    // Inside means in the dialog's own content: its backdrop is outside,
    // even when both share a portal wrapper.
    const target = event.target as Element | null;
    armed = !target?.closest?.(DIALOG_SELECTOR) && hasVisibleDialog();
  });
  on("selectstart", (event) => {
    if (armed) event.preventDefault();
  });
  on("mouseup", () => {
    if (!armed) return;
    armed = false;
    // Some engines start a small range before `selectstart` is cancelled.
    getSelection()?.removeAllRanges();
  });
}
