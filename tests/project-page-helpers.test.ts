/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://projects.intra.42.fr/projects/libft" }
 *
 * The project page helpers (src/features/project-page), ported from the
 * "decorators" of Better Intra 1.12.1. The fixtures are shaped like what
 * upstream's selectors expect: nothing here was checked on the real Intra.
 *
 * Three things are pinned: what each helper does to its markup, the off
 * switch (PROJECT_PAGE_HELPERS, off by default: nothing past the read of the
 * setting), and failing closed (a selector that finds nothing changes
 * nothing; a helper that throws stops neither the others nor the subject
 * tracker).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetConfigCache } from "../src/core/config.ts";
import { setLang } from "../src/core/i18n/i18n.ts";
import {
  PROJECT_PAGE_STYLE_ID,
  initProjectPageHelpers,
  resetProjectPageHelpers,
  runProjectPageHelpers,
} from "../src/features/project-page/index.ts";
import { initSubjectTracker } from "../src/features/subjects/tracker.ts";

const ALICE_PIC = "https://cdn.intra.42.fr/users/medium_alice.jpg";
const MOULINETTE_TEXT =
  "test_a: OK | test_b: KO (Does not compile), KO (Does not compile) | " +
  "test_c: KO (Does not compile) | test_d: 3 / 3 correct functions | test_e: Timeout";

/** The summary, skills, statistics and registrations of a project page. */
const PROJECT = `
  <div id="project-show">
    <div class="project-summary">
      <div class="project-summary-item" id="facts">Solo – about 120 hours – 2646 XP</div>
      <div class="project-summary-item" id="action"><a class="btn" href="/projects/libft/register">Register (120 hours, 2646 XP)</a></div>
      <div class="project-summary-item" id="plain">Subscribed</div>
    </div>
    <p class="skill-list" id="skills">Rigor<br>Algorithms &amp; AI<br> Imperative programming </p>
    <p class="skill-list" id="one-skill">Unix</p>
    <div id="stats"><div class="row" id="charts"><div id="project-chart-success"></div><div id="project-chart-marks"></div></div></div>
    <div class="projects_registrations_stats" id="registrations"><p>12 attempts</p><hr><p>by 9 distinct students</p></div>
  </div>`;

/** An evaluation by a student: header, comment, then the student's own feedback. */
const PEER_EVALUATION = `
  <div class="correction-item">
    <div class="corrected-item" id="peer">
      <div class="bg-image-item" data-tooltip-login="alice" style="background-image: url(${ALICE_PIC})"></div>
      <div class="corrected-item-text">
        <div class="corrected-header" id="peer-header"><b class="pull-right text-success"><span>100%</span></b>Evaluated by <a href="https://profile.intra.42.fr/users/alice">alice</a></div>
        <div class="correction-comment-item" id="peer-comment"><span>Clean code, well explained.</span></div>
        <div class="corrected-header" id="own-header">Your feedback</div>
        <div class="correction-comment-item" id="own-comment"><span>Thanks!</span></div>
      </div>
    </div>
  </div>`;

/** A failed evaluation by the moulinette, with a flag whose reason is a tooltip. */
const MOULINETTE_EVALUATION = `
  <div class="correction-item">
    <div class="corrected-item" id="moulinette">
      <div class="bg-image-item" data-tooltip-login="moulinette" style="background-image: url(https://cdn.intra.42.fr/users/medium_moulinette.jpg)"></div>
      <div class="corrected-item-text">
        <div class="corrected-header"><b class="pull-right text-danger"><span class="file-attention" title="incomplete_work"></span><span>0%</span></b>Evaluated by <span>moulinette</span></div>
        <div class="correction-comment-item" id="results"><span>${MOULINETTE_TEXT}</span></div>
      </div>
    </div>
  </div>`;

const TEAM = `
  <div class="team-item" id="team">
    <a class="team-header" href="#team"><div id="team-row"><span class="team-name">bob's group</span><span class="team-mark" id="team-mark"><small>50%</small></span></div></a>
    <div class="team-content">
      <div id="members">
        <div class="team-user-item" id="member-bob"><a href="#/users/bob"><div class="bg-image-item" data-tooltip-login="bob"></div></a><button type="button" id="bob-action">x</button></div>
        <div class="team-user-item" id="member-carol"><a href="#/users/carol"><div class="bg-image-item"></div></a></div>
      </div>
      ${PEER_EVALUATION}
      ${MOULINETTE_EVALUATION}
    </div>
  </div>`;

const FEEDBACKS = `
  <ul>
    <li class="scaleteam-list-item"><code class="rating" id="outstanding" data-positive="">Outstanding project</code></li>
    <li class="scaleteam-list-item"><code class="rating" id="ok">ok</code></li>
  </ul>`;

function mount(html: string): void {
  document.body.innerHTML = html;
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;
const texts = (selector: string): string[] =>
  [...document.querySelectorAll(selector)].map((n) => n.textContent ?? "");

const flush = async (times = 12) => {
  for (let i = 0; i < times; i++) await Promise.resolve();
};

async function turnOn(): Promise<void> {
  await chrome.storage.local.set({ PROJECT_PAGE_HELPERS: true });
  resetConfigCache();
}

beforeEach(async () => {
  await chrome.storage.local.clear();
  (chrome.storage as { onChanged?: unknown }).onChanged ??= {
    addListener: () => {},
    removeListener: () => {},
  };
  resetConfigCache();
  resetProjectPageHelpers();
  setLang("en");
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

afterEach(() => {
  resetProjectPageHelpers();
  window.dispatchEvent(new Event("pagehide"));
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("moulinette results", () => {
  beforeEach(() => {
    mount(MOULINETTE_EVALUATION);
    runProjectPageHelpers();
  });

  it("shows the passed tests as chips, without the test_ prefix, with their score", () => {
    const groups = document.querySelectorAll("#results .ft-pp-tests-group");
    expect(groups).toHaveLength(2);
    expect(groups[0].querySelector(".ft-pp-tests-title")!.textContent).toBe("2 tests passed");
    expect([...groups[0].querySelectorAll(".ft-pp-test.is-ok")].map((n) => n.textContent)).toEqual([
      "a",
      "d 3 / 3",
    ]);
  });

  it("groups the failures by reason, a repeated reason written once", () => {
    const failed = document.querySelectorAll("#results .ft-pp-tests-group")[1];
    expect(failed.querySelector(".ft-pp-tests-title")!.textContent).toBe("3 tests failed");
    const boxes = [...failed.querySelectorAll(".ft-pp-fail-group")];
    expect(boxes.map((b) => b.querySelector(".ft-pp-fail-reason")!.textContent)).toEqual([
      "KO (Does not compile) · 2",
      "Timeout · 1",
    ]);
    expect([...boxes[0].querySelectorAll(".ft-pp-test")].map((n) => n.textContent)).toEqual(["b", "c"]);
    expect([...boxes[1].querySelectorAll(".ft-pp-test")].map((n) => n.textContent)).toEqual(["e"]);
  });

  it("keeps the original text, folded, with no listener to lose", () => {
    const original = $<HTMLDetailsElement>("#results details.ft-pp-tests-original");
    expect(original.open).toBe(false);
    expect(original.querySelector("summary")!.textContent).toBe("Original output");
    expect(original.querySelector("div")!.textContent).toBe(MOULINETTE_TEXT);
  });

  it("is not done twice", () => {
    const once = document.body.innerHTML;
    runProjectPageHelpers();
    expect(document.body.innerHTML).toBe(once);
    expect(document.querySelectorAll(".ft-pp-tests")).toHaveLength(1);
  });

  it("speaks French, singular and plural", () => {
    setLang("fr");
    mount(`<div class="correction-comment-item"><span>test_a: OK | test_b: KO | test_c: KO</span></div>`);
    runProjectPageHelpers();
    expect(texts(".ft-pp-tests-title")).toEqual(["1 test réussi", "2 tests échoués"]);
    expect($("summary").textContent).toBe("Sortie d’origine");
  });

  it("leaves alone a comment that is not a list of results", () => {
    for (const comment of [
      "Clean code | well explained", // a pipe, but no OK / KO / score
      "test_a: OK", // one entry
      "All tests: OK, nothing to add", // no pipe
    ]) {
      const html = `<div class="correction-comment-item"><span>${comment}</span></div>`;
      mount(html);
      runProjectPageHelpers();
      expect(document.body.innerHTML).toBe(html);
    }
  });

  it("keeps what the Intra put next to the span", () => {
    mount(
      `<div class="correction-comment-item"><span>test_a: OK | test_b: KO</span><div class="correction-comment-body" id="body">flags</div></div>`,
    );
    runProjectPageHelpers();
    expect(document.querySelector(".ft-pp-tests")).not.toBeNull();
    expect($("#body").textContent).toBe("flags");
  });
});

describe("evaluators in the team header", () => {
  beforeEach(() => {
    mount(TEAM);
    runProjectPageHelpers();
  });

  it("adds one chip per evaluator before the team's mark", () => {
    const strip = $("#team-row > .ft-pp-correctors");
    expect(strip.nextElementSibling).toBe($("#team-mark"));
    expect(strip.querySelectorAll(".ft-pp-corrector")).toHaveLength(2);
  });

  it("shows a student with the picture the page already has, the mark and its colour", () => {
    const chip = $(".ft-pp-corrector");
    expect(chip.dataset.tip).toBe("alice");
    expect(chip.classList.contains("is-success")).toBe(true);
    const picture = chip.querySelector("img")!;
    expect(picture.getAttribute("src")).toBe(ALICE_PIC);
    expect(picture.alt).toBe("alice");
    expect(chip.querySelector(".ft-pp-corrector-note")!.textContent).toBe("100%");
  });

  it("shows the moulinette as the bundled robot, never its remote picture", () => {
    const chip = document.querySelectorAll<HTMLElement>(".ft-pp-corrector")[1];
    expect(chip.dataset.tip).toBe("moulinette");
    expect(chip.classList.contains("is-danger")).toBe(true);
    expect(chip.querySelector("img")!.getAttribute("src")).toMatch(/^data:image\/svg\+xml,/);
    // the flag's reason, moved into the mark by the feedback helper, is part of the note
    expect(chip.querySelector(".ft-pp-corrector-note")!.textContent).toBe("incomplete work 0%");
  });

  it("keeps the same strip while evaluators and marks are unchanged, and rebuilds it when a mark changes", () => {
    const strip = $(".ft-pp-correctors");
    runProjectPageHelpers();
    expect($(".ft-pp-correctors")).toBe(strip);

    $("#peer-header .pull-right span").textContent = "80%";
    runProjectPageHelpers();
    expect(document.querySelectorAll(".ft-pp-correctors")).toHaveLength(1);
    expect($(".ft-pp-correctors")).not.toBe(strip);
    expect($(".ft-pp-corrector-note").textContent).toBe("80%");
  });

  it("drops to plain pictures when the chips do not fit", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    mount(TEAM);
    runProjectPageHelpers();
    const strip = $(".ft-pp-correctors");
    for (const chip of strip.children) {
      (chip as HTMLElement).getBoundingClientRect = () => ({ width: 120 }) as DOMRect;
    }
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 100 });
    vi.runAllTimers();
    expect(strip.classList.contains("is-compact")).toBe(true);

    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 400 });
    window.dispatchEvent(new Event("resize"));
    expect(strip.classList.contains("is-compact")).toBe(false);
  });
});

describe("feedback rows", () => {
  beforeEach(() => {
    mount(TEAM);
    runProjectPageHelpers();
  });

  it("puts the header on its own line, then the picture and the comment on one row", () => {
    const peer = $("#peer");
    expect(peer.dataset.ftSplit).toBe("1");
    const [evaluation, feedback] = peer.children;
    expect(peer.children).toHaveLength(2);
    expect(evaluation.className).toBe("ft-pp-eval");
    expect(evaluation.firstElementChild).toBe($("#peer-header"));
    const row = evaluation.children[1];
    expect(row.className).toBe("ft-pp-eval-row");
    expect(row.querySelector(".bg-image-item")).not.toBeNull();
    expect(row.lastElementChild).toBe($("#peer-comment"));

    expect(feedback.className).toBe("ft-pp-feedback");
    expect([...feedback.children]).toEqual([$("#own-header"), $("#own-comment")]);
  });

  it("links the picture to the evaluator's profile, the link the page already has", () => {
    const link = $<HTMLAnchorElement>("#peer a.ft-pp-avatar-link");
    expect(link.href).toBe("https://profile.intra.42.fr/users/alice");
    expect(link.rel).toBe("noopener");
    expect(link.getAttribute("aria-label")).toBe("Open alice's profile");
    expect(link.firstElementChild!.classList.contains("bg-image-item")).toBe(true);
    // no profile link in the moulinette's header: its picture stays a picture
    expect(document.querySelector("#moulinette a.ft-pp-avatar-link")).toBeNull();
  });

  it("writes the reason of a flag next to the mark, and leaves the Intra's colour alone", () => {
    const badge = $("#moulinette .pull-right");
    expect(badge.querySelector(".file-attention")).toBeNull();
    expect(badge.querySelector(".ft-pp-grade-flag")!.textContent).toBe("incomplete work");
    expect(badge.textContent).toBe("incomplete work 0%");
    expect(badge.className).toBe("pull-right text-danger");
  });

  it("waits for a flag whose tooltip is not filled yet", () => {
    mount(MOULINETTE_EVALUATION.replace(' title="incomplete_work"', ""));
    runProjectPageHelpers();
    const flag = $("#moulinette .file-attention");
    expect(document.querySelector(".ft-pp-grade-flag")).toBeNull();
    // the Intra's tooltip script fills the attribute later
    flag.setAttribute("data-original-title", "cheat");
    runProjectPageHelpers();
    expect($(".ft-pp-grade-flag").textContent).toBe("cheat");
    expect(document.querySelector(".file-attention")).toBeNull();
  });

  it("keeps what it does not place, where upstream drops it", () => {
    mount(`
      <div class="correction-item"><div class="corrected-item" id="item">
        <div class="bg-image-item"></div>
        <div class="corrected-item-text">
          <div class="corrected-header">Evaluated by <a href="/users/dave">dave</a></div>
          <div class="correction-comment-item"><span>ok</span></div>
          <div class="team-subtitle" id="action"><a class="btn" href="/feedbacks/new">Feedback this evaluation</a></div>
        </div>
        <div id="extra">something else</div>
      </div></div>`);
    runProjectPageHelpers();
    expect($("#action").closest(".ft-pp-eval")).not.toBeNull();
    expect($("#extra").parentElement).toBe($("#item"));
    expect(document.querySelector(".ft-pp-feedback")).toBeNull();
  });

  it("is not done twice", () => {
    const once = document.body.innerHTML;
    runProjectPageHelpers();
    expect(document.body.innerHTML).toBe(once);
  });
});

describe("the small helpers", () => {
  it("turns the project's summary into chips, never an action", () => {
    mount(PROJECT);
    const action = $("#action").innerHTML;
    runProjectPageHelpers();
    expect(texts("#facts > .ft-pp-fact")).toEqual(["Solo", "about 120 hours", "2646 XP"]);
    expect($("#action").innerHTML).toBe(action);
    expect($("#plain").innerHTML).toBe("Subscribed");
  });

  it("turns the <br>-separated skills into chips, not a single word", () => {
    mount(PROJECT);
    runProjectPageHelpers();
    expect(texts("#skills > .ft-pp-skill")).toEqual(["Rigor", "Algorithms & AI", "Imperative programming"]);
    expect($("#skills").querySelector("br")).toBeNull();
    expect($("#one-skill").innerHTML).toBe("Unix");
  });

  it("adds a star to an outstanding rating only, once", () => {
    mount(FEEDBACKS);
    runProjectPageHelpers();
    runProjectPageHelpers();
    const stars = $("#outstanding").querySelectorAll(".ft-pp-star");
    expect(stars).toHaveLength(1);
    expect(stars[0].getAttribute("aria-hidden")).toBe("true");
    expect($("#outstanding").textContent).toBe("\u2b50Outstanding project");
    expect($("#ok").innerHTML).toBe("ok");
  });

  it("leaves the parts whose helper was not ported as the Intra drew them", () => {
    // upstream's chart-collapse, registrations-stats and team-users
    mount(PROJECT + TEAM);
    const before = ["#stats", "#registrations", "#members"].map((s) => $(s).outerHTML);
    runProjectPageHelpers();
    expect(["#stats", "#registrations", "#members"].map((s) => $(s).outerHTML)).toEqual(before);
    expect(document.querySelector("button")!.id).toBe("bob-action");
  });
});

describe("the off switch", () => {
  const everything = PROJECT + TEAM + FEEDBACKS;

  it("is off by default: no query, no observer, no sheet, the page untouched", async () => {
    mount(everything);
    const before = document.documentElement.outerHTML;
    const spies = [
      vi.spyOn(document, "querySelector"),
      vi.spyOn(document, "querySelectorAll"),
      vi.spyOn(document, "getElementById"),
      vi.spyOn(MutationObserver.prototype, "observe"),
      vi.spyOn(window, "addEventListener"),
    ];
    await initProjectPageHelpers();
    await flush();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it("stays off when the stored value says so", async () => {
    await chrome.storage.local.set({ PROJECT_PAGE_HELPERS: false });
    resetConfigCache();
    mount(everything);
    const before = document.documentElement.outerHTML;
    await initProjectPageHelpers();
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it("does not even read the setting on another Intra host", async () => {
    await turnOn();
    mount(everything);
    const before = document.documentElement.outerHTML;
    const read = vi.mocked(chrome.storage.local.get);
    read.mockClear();
    await initProjectPageHelpers("profile.intra.42.fr");
    await initProjectPageHelpers("projects.intra.42.fr.example.org");
    expect(read).not.toHaveBeenCalled();
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it("on, runs every helper and adds its one sheet", async () => {
    await turnOn();
    mount(everything);
    await initProjectPageHelpers();
    expect(document.querySelectorAll(`#${PROJECT_PAGE_STYLE_ID}`)).toHaveLength(1);
    for (const selector of [
      ".ft-pp-fact",
      ".ft-pp-skill",
      ".ft-pp-eval",
      ".ft-pp-tests",
      ".ft-pp-star",
      ".ft-pp-correctors",
    ]) {
      expect(document.querySelector(selector), selector).not.toBeNull();
    }
  });

  it("on, picks up what the Intra draws later, one pass per burst", async () => {
    vi.useFakeTimers();
    await turnOn();
    mount("<div id='late'></div>");
    await initProjectPageHelpers();
    $("#late").innerHTML = MOULINETTE_EVALUATION;
    await flush();
    expect(document.querySelector(".ft-pp-tests")).toBeNull();
    await vi.advanceTimersByTimeAsync(120);
    expect(document.querySelector(".ft-pp-tests")).not.toBeNull();
    // its own writes cost one more pass, then the page is quiet
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks the network for nothing", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const xhr = vi.spyOn(XMLHttpRequest.prototype, "open");
    await turnOn();
    mount(everything);
    await initProjectPageHelpers();
    await flush();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhr).not.toHaveBeenCalled();
    // the only URLs it writes are the ones the page had, or bundled data
    for (const img of document.querySelectorAll<HTMLImageElement>("img")) {
      expect(img.getAttribute("src")).toMatch(/^(data:image\/svg\+xml,|https:\/\/cdn\.intra\.42\.fr\/)/);
    }
  });
});

describe("failing closed", () => {
  it("changes nothing on a page with none of the selectors", () => {
    const html = `<div id="root"><p class="other">Solo – 2 hours – 10 XP</p><span>test_a: OK | test_b: KO</span></div>`;
    mount(html);
    runProjectPageHelpers();
    expect(document.body.innerHTML).toBe(html);
  });

  it("changes nothing when the markup is not the one a helper expects", () => {
    const html = [
      // a team with no header row, and an evaluation with no text column
      `<div class="team-item"><div class="team-content"><div class="correction-item"><div class="corrected-item"><div class="bg-image-item"></div></div></div></div></div>`,
      // a comment whose text is not in a direct span
      `<div class="correction-comment-item"><p><span>test_a: OK | test_b: KO</span></p></div>`,
      // a project page with an empty summary and no skills
      `<div id="project-show"><div class="project-summary-item"></div><p class="skill-list"></p></div>`,
      // a rating that is not outstanding
      `<ul><li class="scaleteam-list-item"><code class="rating">nice</code></li></ul>`,
    ].join("");
    mount(html);
    runProjectPageHelpers();
    expect(document.body.innerHTML).toBe(html);
  });

  it("a helper that throws is switched off, the others still run", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mount(PROJECT + TEAM + FEEDBACKS);
    // the moulinette helper reads this span's text: make that throw
    Object.defineProperty($("#results > span"), "textContent", {
      get() {
        throw new Error("boom");
      },
    });
    expect(() => runProjectPageHelpers()).not.toThrow();
    expect(document.querySelector(".ft-pp-tests")).toBeNull();
    // helpers before it and after it in the list did their part
    expect(document.querySelector(".ft-pp-eval")).not.toBeNull();
    expect(document.querySelector(".ft-pp-star")).not.toBeNull();
    expect(document.querySelector(".ft-pp-correctors")).not.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);

    // not tried again on the next pass
    runProjectPageHelpers();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a helper that throws stops neither the start-up nor the subject tracker", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await turnOn();
    await chrome.storage.local.set({
      SUBJECT_TRACKER_STATE: { libft: { lastUrl: "https://cdn.intra.42.fr/pdf/pdf/1/en.subject.pdf" } },
    });
    resetConfigCache();
    mount(`
      <div class="project-summary"><div class="project-attachments-list">
        <a href="https://cdn.intra.42.fr/pdf/pdf/900001/en.subject.pdf">subject</a>
      </div></div>
      ${TEAM}`);
    Object.defineProperty($("#team"), "querySelector", {
      value() {
        throw new Error("boom");
      },
    });
    // as main.ts starts them
    const tracker = initSubjectTracker();
    await expect(initProjectPageHelpers()).resolves.toBeUndefined();
    await tracker;
    expect(document.getElementById("ft-subject-update-host")).not.toBeNull();
    expect(document.querySelector(".ft-pp-correctors")).toBeNull();
    expect(document.querySelector(".ft-pp-tests")).not.toBeNull();
  });
});
