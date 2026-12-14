/**
 * Evaluations: the Intra ships the "Evaluated by" header and the comment in
 * one text column, so the header ends up indented beside the evaluator's
 * picture. This puts the header on the card's full width, the picture and the
 * evaluator's comment on one row under it, and the student's own feedback
 * below. The picture becomes a link to the evaluator's profile, and the
 * reason of a flag (a tooltip on an icon) is written next to the mark.
 *
 * Ported from Better Intra 1.12.1 (MIT, nicopasla),
 * src/features/project-page/decorators/team-feedback.ts, selectors and
 * conditions kept as they are. Differences: what the Intra put there and this
 * does not place stays on the page (upstream replaces every child of the
 * card), and the mark is not repainted green or red on a fixed 75 %: that is
 * the Intra's own call.
 */
import { t } from "../../../core/i18n/i18n.ts";
import { el } from "../dom.ts";

const AVATAR_LINK_CLASS = "ft-pp-avatar-link";

/** Wrap the evaluator's picture in a link to their profile. */
function linkAvatar(item: HTMLElement): void {
  const avatar = item.querySelector<HTMLElement>(".bg-image-item");
  if (!avatar || avatar.closest(`a.${AVATAR_LINK_CLASS}`)) return;
  const profile = item.querySelector<HTMLAnchorElement>('.corrected-header a[href*="/users/"]');
  if (!profile) return;

  const link = el("a", AVATAR_LINK_CLASS);
  link.href = profile.href;
  link.target = "_blank";
  link.rel = "noopener";
  const name = profile.textContent?.trim();
  if (name) link.setAttribute("aria-label", t("Open {name}'s profile", { name }));

  avatar.replaceWith(link);
  link.append(avatar);
}

/** The reason on the Intra's empty `.file-attention` span, once it has one. */
function takeFlagLabel(badge: HTMLElement): string | null {
  const flag = badge.querySelector<HTMLElement>(".file-attention");
  if (!flag) return null;
  const reason = flag.getAttribute("data-original-title") ?? flag.getAttribute("title") ?? "";
  const label = reason.replace(/_/g, " ").trim();
  // The Intra fills the tooltip attribute after the first pass: the span
  // stays until then, so that a later pass can still read the reason.
  if (!label) return null;
  flag.remove();
  return label;
}

/** "incomplete 0%": the flag's reason as text, before the percentage. */
function showFlagReason(item: HTMLElement): void {
  const badge = item
    .querySelector<HTMLElement>(".ft-pp-eval .corrected-header")
    ?.querySelector<HTMLElement>(".pull-right");
  if (!badge) return;

  // Once the flag span is consumed, later passes find no label and keep the
  // text already there.
  const label = takeFlagLabel(badge);
  if (!label) return;

  const existing = badge.querySelector(".ft-pp-grade-flag");
  if (existing) {
    existing.textContent = label;
    return;
  }
  const percent = [...badge.querySelectorAll<HTMLElement>(":scope > span")].at(-1);
  const text = el("span", "ft-pp-grade-flag", label);
  text.title = label;
  badge.insertBefore(text, percent ?? null);
  // A real space: the team header reads the mark as text ("incomplete 0%").
  text.after(" ");
}

export function decorateTeamFeedback(): void {
  for (const item of document.querySelectorAll<HTMLElement>(
    ".correction-item > .corrected-item",
  )) {
    if (!item.dataset.ftSplit) {
      const text = item.querySelector<HTMLElement>(":scope > .corrected-item-text");
      const headers = text?.querySelectorAll<HTMLElement>(":scope > .corrected-header");
      if (text && headers && headers.length) {
        const [firstHeader, ownHeader] = headers;
        const next = firstHeader.nextElementSibling;
        const firstComment = next === ownHeader ? null : next;
        const avatar = item.querySelector<HTMLElement>(":scope > .bg-image-item");

        // Everything from "Your feedback" onwards, below the row.
        let feedback: HTMLElement | null = null;
        if (ownHeader) {
          feedback = el("div", "ft-pp-feedback");
          let node: Element | null = ownHeader;
          while (node) {
            const following: Element | null = node.nextElementSibling;
            feedback.append(node);
            node = following;
          }
        }

        // Picture + the evaluator's comment on one row, under the header.
        const row = el("div", "ft-pp-eval-row");
        if (avatar) row.append(avatar);
        if (firstComment) row.append(firstComment);

        const evaluation = el("div", "ft-pp-eval");
        evaluation.append(firstHeader, row);
        // Anything else of the text column stays, in its own container.
        if (text.childElementCount) evaluation.append(text);
        else text.remove();

        item.prepend(evaluation);
        if (feedback) evaluation.after(feedback);
        item.dataset.ftSplit = "1";
      }
    }

    linkAvatar(item);
    showFlagReason(item);
  }
}
