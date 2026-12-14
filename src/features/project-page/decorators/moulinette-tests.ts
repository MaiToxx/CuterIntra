/**
 * Moulinette results arrive as one long `test_x: OK | test_y: Error…` span.
 * Shows the tests that passed as chips and the ones that failed grouped by
 * reason, so that a reason is written once; the untouched text stays under
 * "Original output".
 *
 * Ported from Better Intra 1.12.1 (MIT, nicopasla),
 * src/features/project-page/decorators/moulinette-tests.ts. Its selectors and
 * conditions are kept as they are: nothing else was seen working on the real
 * page. Differences: the span is replaced, not every child of the comment
 * (what the Intra put next to it stays), and the original text sits in a
 * <details>, which needs no listener.
 */
import { t, tp } from "../../../core/i18n/i18n.ts";
import { el } from "../dom.ts";

const WRAP_CLASS = "ft-pp-tests";

type Entry = { name: string; value: string };

function parse(text: string): Entry[] {
  return text
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const index = part.indexOf(":");
      return index === -1
        ? { name: part, value: "" }
        : { name: part.slice(0, index).trim(), value: part.slice(index + 1).trim() };
    });
}

function isPass(entry: Entry): boolean {
  const value = entry.value.trim();
  return (
    /(^|\s)OK$/i.test(value) ||
    /^\d+\s*\/\s*\d+\s+(correct\s+functions|functions?\s+correct)/i.test(value)
  );
}

function looksLikeResults(entries: Entry[]): boolean {
  return entries.some(
    (entry) =>
      /(^|\s)OK$/i.test(entry.value) ||
      /^KO\b/i.test(entry.value) ||
      /^\d+\s*\/\s*\d+/i.test(entry.value),
  );
}

const shortName = (name: string): string => name.replace(/^test_/, "");

function section(title: string): HTMLElement {
  const group = el("div", "ft-pp-tests-group");
  group.append(el("div", "ft-pp-tests-title", title));
  return group;
}

function passedSection(entries: Entry[]): HTMLElement {
  const group = section(tp(entries.length, "{n} test passed", "{n} tests passed"));
  const list = el("div", "ft-pp-tests-chips");
  for (const entry of entries) {
    const score = entry.value.match(/^\d+\s*\/\s*\d+/)?.[0];
    const name = shortName(entry.name);
    list.append(el("span", "ft-pp-test is-ok", score ? `${name} ${score}` : name));
  }
  group.append(list);
  return group;
}

function failedSection(entries: Entry[]): HTMLElement {
  const group = section(tp(entries.length, "{n} test failed", "{n} tests failed"));

  // Identical messages ("KO (Does not compile)") share one box, so the reason
  // is not repeated once per test.
  const byReason = new Map<string, string[]>();
  for (const entry of entries) {
    // "KO (Does not compile), KO (Does not compile)" is the same reason twice.
    const seen = new Set<string>();
    const unique = entry.value
      .split(",")
      .map((part) => part.trim())
      .filter((part) => {
        const key = part.toLowerCase();
        if (!part || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    const reason = unique.join(", ") || entry.value;
    const names = byReason.get(reason) ?? [];
    names.push(entry.name);
    byReason.set(reason, names);
  }

  for (const [reason, names] of byReason) {
    const box = el("div", "ft-pp-fail-group");
    const chips = el("div", "ft-pp-tests-chips");
    for (const name of names) chips.append(el("span", "ft-pp-test", shortName(name)));
    box.append(el("div", "ft-pp-fail-reason", `${reason} · ${names.length}`), chips);
    group.append(box);
  }
  return group;
}

export function decorateMoulinetteResults(): void {
  for (const comment of document.querySelectorAll<HTMLElement>(".correction-comment-item")) {
    if (comment.querySelector(`.${WRAP_CLASS}`)) continue;
    const span = comment.querySelector(":scope > span");
    if (!span) continue;

    const text = span.textContent?.trim() ?? "";
    const entries = parse(text);
    if (entries.length < 2 || !looksLikeResults(entries) || !text.includes("|")) continue;

    const passed = entries.filter(isPass);
    const failed = entries.filter((entry) => !isPass(entry) && entry.value !== "");

    const wrap = el("div", WRAP_CLASS);
    if (passed.length) wrap.append(passedSection(passed));
    if (failed.length) wrap.append(failedSection(failed));

    const original = el("details", "ft-pp-tests-original");
    original.append(el("summary", "", t("Original output")), el("div", "", text));
    wrap.append(original);

    span.replaceWith(wrap);
  }
}
