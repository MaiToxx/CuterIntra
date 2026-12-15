/**
 * The frame of our modal <dialog>s: a transparent box (the content inside
 * draws its own card) over a dimmed page.
 *
 * The dialogs live in the Intra's own document, not in a shadow root, so the
 * Tailwind classes they carried ("bg-transparent backdrop:bg-black/50") had no
 * stylesheet there and did nothing: the browser's white dialog background and
 * its faint default backdrop showed instead. One small sheet in the page's
 * <head>, added on first use, gives them both.
 */
const STYLE_ID = "ft-dialog-frame-style";
const FRAME_CLASS = "ft-dialog-frame";
const DARKER_CLASS = "ft-dialog-frame-darker";

const FRAME_CSS = [
  `dialog.${FRAME_CLASS} { background: transparent; }`,
  `dialog.${FRAME_CLASS}::backdrop { background: rgba(0, 0, 0, 0.5); }`,
  `dialog.${FRAME_CLASS}.${DARKER_CLASS}::backdrop { background: rgba(0, 0, 0, 0.6); }`,
].join("\n");

function ensureFrameStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = FRAME_CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

/**
 * The class list for a dialog's frame, its stylesheet added to the page if it
 * is not there yet. `darker` dims the page a little more (the cluster map).
 */
export function dialogFrameClass(darker = false): string {
  ensureFrameStyle();
  return darker ? `${FRAME_CLASS} ${DARKER_CLASS}` : FRAME_CLASS;
}
