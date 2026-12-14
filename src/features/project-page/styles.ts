/**
 * The sheet of the project page helpers: only what their own nodes need.
 *
 * Every rule hangs on a class or a flag a helper adds (ft-pp-*, data-ft-*),
 * never on the Intra's bare markup: a helper that did not run leaves its part
 * of the page exactly as the Intra drew it. Colours are mixed from the text
 * colour, so the sheet reads the same on the light pages and under the dark
 * theme; --success-color and --fail-color come from the dark sheet when it is
 * on.
 *
 * This is not upstream's restyle of the projects pages (its css/ folder,
 * 64 KB), which this fork does not ship.
 */
import { css } from "../../core/dom/css.ts";

export const PROJECT_PAGE_CSS = css`
  /* chips: summary facts, skills, moulinette tests, evaluators */
  .ft-pp-fact,
  .ft-pp-skill,
  .ft-pp-test,
  .ft-pp-corrector {
    display: inline-flex;
    align-items: center;
    padding: 2px 10px;
    border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
    border-radius: 8px;
    background: color-mix(in srgb, currentColor 7%, transparent);
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.5;
    white-space: nowrap;
  }
  .project-summary-item:has(> .ft-pp-fact),
  p.skill-list[data-ft-skills],
  .ft-pp-tests-chips {
    display: flex !important;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }
  .ft-pp-test.is-ok,
  .ft-pp-corrector.is-success {
    color: var(--success-color, #5cb85c);
  }
  .ft-pp-fail-group,
  .ft-pp-corrector.is-danger {
    color: var(--fail-color, #d8636f);
  }

  /* moulinette results */
  .ft-pp-tests-group + * {
    margin-top: 10px;
  }
  .ft-pp-tests-title {
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    opacity: 0.75;
  }
  .ft-pp-tests-chips,
  .ft-pp-fail-group {
    margin-top: 5px;
  }
  .ft-pp-fail-group {
    padding: 7px 10px;
    border: 1px solid color-mix(in srgb, currentColor 40%, transparent);
    border-radius: 8px;
    background: color-mix(in srgb, currentColor 8%, transparent);
  }
  .ft-pp-fail-reason {
    font-size: 0.82rem;
    font-weight: 700;
  }
  .ft-pp-tests-original {
    font-size: 0.75rem;
  }
  .ft-pp-tests-original > summary {
    cursor: pointer;
    opacity: 0.75;
  }
  .ft-pp-tests-original > div {
    margin-top: 6px;
    font-family: monospace;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  /* evaluators in the team header */
  .team-header > div:has(> .ft-pp-correctors) {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .ft-pp-correctors {
    display: inline-flex;
    flex: 0 1 auto;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    max-width: 55%;
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
  }
  .ft-pp-corrector,
  .ft-pp-correctors + .team-mark {
    flex: none;
  }
  .ft-pp-corrector {
    gap: 6px;
    padding: 3px 9px 3px 3px;
    line-height: 1;
  }
  .ft-pp-corrector-pic {
    flex: none;
    width: 2.2rem;
    height: 2.2rem;
    border-radius: 6px;
    object-fit: cover;
  }
  .ft-pp-correctors.is-compact .ft-pp-corrector {
    padding: 0;
    border: 0;
    background: none;
  }
  .ft-pp-correctors.is-compact .ft-pp-corrector-note {
    display: none;
  }

  /* feedback rows */
  .correction-item > .corrected-item[data-ft-split] {
    display: block !important;
  }
  .ft-pp-eval-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 8px;
  }
  .ft-pp-eval-row > .correction-comment-item,
  .ft-pp-eval-row > .correction-comment-header {
    flex: 1 1 auto;
    min-width: 0;
    margin-top: 0;
  }
  .ft-pp-eval-row .bg-image-item,
  a.ft-pp-avatar-link {
    display: block;
    flex: none;
  }
  .ft-pp-eval-row .bg-image-item {
    min-width: 3rem;
    min-height: 3rem;
  }
  .ft-pp-feedback {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  }
  .ft-pp-grade-flag {
    font-weight: 600;
    text-transform: lowercase;
  }

  /* outstanding star */
  .ft-pp-star {
    margin-right: 4px;
  }
`;
