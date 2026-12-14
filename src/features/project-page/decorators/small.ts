/**
 * Three small helpers of the project pages: each one shows again, as chips or
 * with a star, a text the page already holds. None of them asks the network
 * for anything.
 *
 * Ported from Better Intra 1.12.1 (MIT, nicopasla),
 * src/features/project-page/decorators/{summary-facts,skill-chips,
 * outstanding-star}.ts, selectors and conditions kept as they are.
 *
 * Not ported, see index.ts: chart-collapse, team-users, registrations-stats.
 */
import { el } from "../dom.ts";

/** Fills `target` with one chip per text, in place of what it held. */
function chips(target: HTMLElement, className: string, texts: readonly string[]): void {
  target.replaceChildren(...texts.map((text) => el("span", className, text)));
}

/**
 * "Solo – about 120 hours – 2646 XP" as chips. The Intra ships that summary
 * as one text node, so the split has to happen in the DOM.
 */
export function decorateSummaryFacts(): void {
  for (const item of document.querySelectorAll<HTMLElement>(".project-summary-item")) {
    if (item.querySelector(".ft-pp-fact")) continue;
    // Actions (links, forms) and anything interactive are left alone.
    if (item.querySelector("a, button, form, input, textarea, select")) continue;
    const text = (item.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!/XP/i.test(text) || !/(hours|days)/i.test(text)) continue;
    const parts = text
      .split(/\s*[–—-]\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length < 2) continue;
    chips(item, "ft-pp-fact", parts);
  }
}

/**
 * Keywords and skills: the Intra ships them as a paragraph of <br>-separated
 * words. One chip per word.
 */
export function decorateSkillLists(): void {
  for (const list of document.querySelectorAll<HTMLElement>("p.skill-list")) {
    if (list.dataset.ftSkills) continue;

    const parts: string[] = [];
    let buffer = "";
    for (const node of list.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && (node as Element).tagName === "BR") {
        parts.push(buffer);
        buffer = "";
        continue;
      }
      buffer += node.textContent ?? "";
    }
    parts.push(buffer);

    const values = parts.map((part) => part.trim()).filter(Boolean);
    if (values.length < 2) continue;

    chips(list, "ft-pp-skill", values);
    list.dataset.ftSkills = "1";
  }
}

/** A star in the badge of an "outstanding" rating (the feedbacks list). */
export function decorateOutstandingRatings(): void {
  for (const rating of document.querySelectorAll<HTMLElement>(
    ".scaleteam-list-item code.rating",
  )) {
    if (rating.dataset.ftStar === "1") continue;
    const text = (rating.textContent ?? "").trim().toLowerCase();
    if (!text.startsWith("outstanding")) continue;
    rating.dataset.ftStar = "1";
    const star = el("span", "ft-pp-star", "\u2b50");
    star.setAttribute("aria-hidden", "true");
    rating.prepend(star);
  }
}
