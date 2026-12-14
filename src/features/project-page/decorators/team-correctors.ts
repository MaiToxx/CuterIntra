/**
 * Team cards: the evaluators' pictures, each with its mark, in the card's
 * header, so that a collapsed team already says who corrected it and how.
 * When the row is crowded, plain pictures (no marks).
 *
 * Ported from Better Intra 1.12.1 (MIT, nicopasla),
 * src/features/project-page/decorators/team-correctors.ts, selectors and
 * conditions kept as they are. Left out: its rebuilding and hiding of the
 * Intra's locked / closed / corrected dots, which only reads right with the
 * restyle sheet this fork does not ship. The login goes to data-tip, this
 * extension's tooltip (core/dom/tooltip.ts).
 *
 * Network: none of its own. A picture is the URL the page already shows as
 * that evaluator's background image; the moulinette's is a bundled SVG.
 */
import robotSvg from "../../../assets/svg/robot.svg?raw";
import robotBrokenSvg from "../../../assets/svg/robot-broken.svg?raw";
import { t } from "../../../core/i18n/i18n.ts";
import { el } from "../dom.ts";

const WRAP_CLASS = "ft-pp-correctors";

type Candidate = {
  login: string;
  image: string;
  note: string;
  danger: boolean;
  success: boolean;
};

/** When the full chips do not fit, drop to plain pictures (no mark). */
function fit(strip: HTMLElement): void {
  if (!strip.isConnected) return;
  strip.classList.remove("is-compact");

  // The natural width of every chip: scrollWidth can equal clientWidth when
  // the browser shrinks the flex line.
  const gap = parseFloat(getComputedStyle(strip).columnGap || "8") || 8;
  const needed = [...strip.children].reduce(
    (sum, child, index) => sum + child.getBoundingClientRect().width + (index ? gap : 0),
    0,
  );
  if (needed > strip.clientWidth + 1) strip.classList.add("is-compact");
}

let resizeBound = false;
function bindResize(): void {
  if (resizeBound) return;
  resizeBound = true;
  window.addEventListener("resize", () => {
    document.querySelectorAll<HTMLElement>(`.${WRAP_CLASS}`).forEach((strip) => fit(strip));
  });
}

function imageUrl(image: string): string {
  const match = image.match(/url\((["']?)([\s\S]*)\1\)/);
  return match ? match[2] : "";
}

const isSvg = (image: string): boolean => image.includes("data:image/svg");

const robots = new Map<string, string>();
/** The bundled robot as a CSS image, encoded once per page. */
function robotImage(svg: string): string {
  let image = robots.get(svg);
  if (!image) {
    image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    robots.set(svg, image);
  }
  return image;
}

export function decorateTeamCorrectors(): void {
  bindResize();

  for (const team of document.querySelectorAll<HTMLElement>(".team-item")) {
    const row = team
      .querySelector<HTMLElement>(".team-header")
      ?.querySelector<HTMLElement>(":scope > div");
    if (!row) continue;

    // Gather the evaluators, preferring the SVG avatar when the same login
    // has both a raster and the custom icon.
    const candidates = new Map<string, Candidate>();
    let moulinetteCount = 0;
    for (const corrected of team.querySelectorAll<HTMLElement>(".corrected-item")) {
      const avatar = corrected.querySelector<HTMLElement>(".bg-image-item");
      const image = avatar?.style.backgroundImage ?? "";
      const headerText = (corrected.querySelector(".corrected-header")?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const login = (
        avatar?.dataset.tooltipLogin ||
        avatar?.getAttribute("data-original-title") ||
        avatar?.getAttribute("title") ||
        ""
      ).trim();
      // A cancelled evaluation can lose the avatar and the login, so the
      // "moulinette" header counts too.
      const isMoulinette = /moulinette/i.test(login) || /moulinette/i.test(headerText);
      if (!image && !isMoulinette) continue;
      const key = isMoulinette ? `moulinette-${moulinetteCount++}` : login || image;
      const previous = candidates.get(key);
      if (previous && (isSvg(previous.image) || !isSvg(image))) continue;

      const markEl = corrected.querySelector<HTMLElement>(".corrected-header .pull-right");
      const danger =
        !!markEl && (markEl.classList.contains("text-danger") || !!markEl.querySelector(".text-danger"));

      // The moulinette always wears the bundled robot.
      let resolved = image;
      if (isMoulinette) {
        resolved = robotImage(danger ? robotBrokenSvg : robotSvg);
        if (avatar) {
          avatar.style.backgroundImage = resolved;
          avatar.style.backgroundColor = "transparent";
          avatar.style.backgroundSize = "contain";
          avatar.style.backgroundRepeat = "no-repeat";
          avatar.style.backgroundPosition = "center";
        }
      }

      candidates.set(key, {
        login: login || (isMoulinette ? "moulinette" : ""),
        image: resolved,
        note: markEl?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        danger,
        success:
          !!markEl &&
          (markEl.classList.contains("text-success") || !!markEl.querySelector(".text-success")),
      });
    }

    if (!candidates.size) continue;

    const key = [...candidates.values()].map((c) => `${c.login}:${c.note}`).join("|");
    const existing = row.querySelector<HTMLElement>(`.${WRAP_CLASS}`);

    // Same evaluators and marks: nothing to rebuild or measure again (checked
    // before any <img> exists, so an idle pass loads no picture). Window
    // resizes are the listener's.
    if (existing && existing.dataset.signature === key) continue;

    const strip = el("span", WRAP_CLASS);
    for (const candidate of candidates.values()) {
      const chip = el("span", "ft-pp-corrector");
      if (candidate.login) chip.dataset.tip = candidate.login;

      const picture = el("img", "ft-pp-corrector-pic");
      picture.alt = candidate.login || t("Evaluator");
      const src = imageUrl(candidate.image);
      if (src) picture.src = src;
      chip.append(picture);

      if (candidate.danger) chip.classList.add("is-danger");
      else if (candidate.success) chip.classList.add("is-success");

      if (candidate.note) chip.append(el("span", "ft-pp-corrector-note", candidate.note));
      strip.append(chip);
    }

    strip.dataset.signature = key;
    if (existing) existing.replaceWith(strip);
    else {
      const mark = row.querySelector(".team-mark");
      // insertBefore throws on a mark that is not the row's own child
      if (mark?.parentElement === row) row.insertBefore(strip, mark);
      else row.append(strip);
    }
    requestAnimationFrame(() => fit(strip));
  }
}
