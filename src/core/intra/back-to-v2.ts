/**
 * Asks before the v3 shell's "back to v2" link is followed.
 *
 * That link (an undo arrow) turns the v3 early access off: one stray click
 * and the student is on the old profile, where Cuter Intra does nothing.
 *
 * Ported from Better Intra 1.11.0 (its src/features/back-to-v2.ts), whose way
 * of recognising the link is kept as it is, on every Intra host: the href and
 * the icon are the only parts seen on the real Intra. The "Switch to v3" link
 * of our v2 banner (main.ts) has the same href and no icon: it is not asked
 * about.
 */
import { showConfirmDialog } from "../dom/confirm-dialog.ts";
import { t } from "../i18n/i18n.ts";

export const BACK_TO_V2_HREF = "https://profile.intra.42.fr/v3_early_access";

/**
 * One listener on the document, in the capture phase: it sees the click
 * before the Intra's own handlers. `leave` is what a confirmed click does.
 */
export function initBackToV2Confirm(
  leave: (url: string) => void = (url) => location.assign(url),
): void {
  document.addEventListener(
    "click",
    (e) => {
      const anchor = (e.target as Element | null)?.closest?.<HTMLAnchorElement>(
        `a[href="${BACK_TO_V2_HREF}"]`,
      );
      if (!anchor?.querySelector(".lucide-undo2")) return;
      // A plain left click only: a new tab (middle click, a modifier key)
      // leaves this page as it is.
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      void showConfirmDialog({
        title: t("Switch back to v2?"),
        message: t(
          "This takes you back to the old v2 profile. Cuter Intra is designed for v3: its features do not show on v2.",
        ),
        confirmLabel: t("Switch to v2"),
        cancelLabel: t("Stay on v3"),
        danger: true,
      }).then((ok) => {
        if (ok) leave(anchor.href);
      });
    },
    true,
  );
}
