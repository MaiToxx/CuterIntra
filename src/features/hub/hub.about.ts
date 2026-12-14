import { html } from "lit-html";
import { until } from "lit-html/directives/until.js";
import { unsafeHTML } from "lit-html/directives/unsafe-html.js";
import { HUB_INFO } from "./hubSettings.data.ts";
import { openWhatsNew } from "./whats-new.ts";
import { intlLocale, msg, t } from "../../core/i18n/i18n.ts";
import { UPDATE_KEY, type UpdateInfo } from "../../core/update-check.ts";
import { WORKER_URL } from "../../core/worker.ts";
import { EGG_IDS, listFoundEggs } from "../eggs/eggs.ts";

import GITHUB_SVG from "../../assets/svg/github.svg?raw";
import HEART_SVG from "../../assets/svg/heart.svg?raw";
import ICON_SVG from "../../assets/svg/icon.svg?raw";
import ISSUES_SVG from "../../assets/svg/issues.svg?raw";
import PERSON_FOLLOW_SVG from "../../assets/svg/person-follow.svg?raw";
import PR_SVG from "../../assets/svg/pr.svg?raw";
import STAR_SVG from "../../assets/svg/star.svg?raw";

/**
 * The Chrome Web Store build, where Chrome installs updates itself: the
 * GitHub "Download" there pointed store users at a zip that loads as a
 * second copy with another id. The define comes from the build config;
 * `typeof` keeps a build or a test without it on the self-hosted path.
 */
declare const __STORE_BUILD__: boolean | undefined;
const STORE_BUILD =
  typeof __STORE_BUILD__ !== "undefined" && __STORE_BUILD__ === true;

const QUICK_LINKS = [
  {
    href: HUB_INFO.github,
    svg: GITHUB_SVG,
    label: msg("GitHub"),
    color: "bg-primary text-primary-content",
  },
  {
    href: HUB_INFO.issues,
    svg: ISSUES_SVG,
    label: msg("Issues"),
    color: "bg-secondary text-secondary-content",
  },
  {
    href: `${HUB_INFO.github}/pulls`,
    svg: PR_SVG,
    label: msg("PRs"),
    color: "bg-accent text-accent-content",
  },
  {
    href: HUB_INFO.upstream,
    svg: GITHUB_SVG,
    label: msg("Upstream"),
    color: "bg-neutral text-neutral-content",
  },
];

// This used to be a module-level fetch, i.e. a network request on every intra
// page load even when the hub was never opened. It is started the first time
// the About panel is rendered and memoised afterwards. Nothing here talks to
// api.github.com: a whole campus shares its 60 requests an hour, and the
// star and follower counts that used to be fetched on open were not worth
// starving the background's update check of them.
function lazy<T>(factory: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | null = null;
  return () => (promise ??= factory());
}

/** Newer release recorded by the background update check, if any. */
const getUpdateInfo = async (): Promise<UpdateInfo | null> => {
  try {
    const store = await chrome.storage.local.get(UPDATE_KEY);
    const info = store[UPDATE_KEY] as UpdateInfo | undefined;
    return info?.version && info.url ? info : null;
  } catch {
    return null;
  }
};

type Stats = {
  total: number;
  newToday: number;
  newLast30Days: number;
  newLast14Days: number;
  newLast7Days: number;
  countries: { country: string; count: number }[];
};

const getCommunityStats = lazy(() =>
  fetch(`${WORKER_URL}/api/v1/public/stats`, { signal: AbortSignal.timeout(15_000) })
    .then((r) => r.json())
    .then((d) => d as Stats)
    .catch(() => null),
);

function countryFlag(code: string): string {
  if (!code || code.length !== 2) return "🌍";
  const upper = code.toUpperCase();
  return String.fromCodePoint(
    ...[...upper].map((c) => 127397 + c.charCodeAt(0)),
  );
}

/**
 * Country names in the current language. Made on first use, not at module
 * level: module code runs before the language is known.
 */
let countryNames: Intl.DisplayNames | null | undefined;

function getCountryNames(): Intl.DisplayNames | null {
  if (countryNames === undefined) {
    try {
      countryNames = new Intl.DisplayNames([intlLocale("en")], { type: "region" });
    } catch {
      countryNames = null;
    }
  }
  return countryNames;
}

function countryName(code: string): string {
  if (!code || code.length !== 2) return t("Unknown");
  const names = getCountryNames();
  if (!names) return code;
  try {
    return names.of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
}

// Follow goes to this fork's author; the upstream author is credited under
// it, where his project and his Sponsors page are named as his.
// Every row wraps or stacks on a phone: in one line the egg counter, Star,
// three of the five community tiles and a quick link sat past the card's
// edge, reachable only by swiping the card sideways.
export function renderAboutPanel(
  { storeBuild = STORE_BUILD }: { storeBuild?: boolean } = {},
): ReturnType<typeof html> {
  return html`
    <div
      class="card bg-base-100 border border-base-300 shadow-sm w-full h-full overflow-hidden select-none"
    >
      <div
        class="card-body p-4 flex flex-col gap-4 text-base-content overflow-y-auto"
      >
        <!-- Hero -->
        <div class="flex flex-col gap-3 shrink-0">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-3 min-w-0">
              <div
                class="size-12 shrink-0 flex items-center justify-center"
                style="color: #00babc;"
              >
                ${unsafeHTML(ICON_SVG)}
              </div>
              <div class="flex flex-wrap items-center gap-2 min-w-0">
                <h1 class="text-2xl font-bold tracking-tight">
                  ${HUB_INFO.name}
                </h1>
                <a
                  href="${HUB_INFO.github}/releases"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn-sm font-bold transition-all hover:scale-105 active:scale-95"
                  aria-label="${t("Release notes (installed: v{version})", {
                    version: HUB_INFO.version,
                  })}"
                >
                  <span>v${HUB_INFO.version}</span>
                </a>
                <a
                  href="${HUB_INFO.privacy}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn-sm btn-ghost"
                  >${t("Privacy")}</a
                >
                <button type="button" class="btn btn-sm btn-ghost" @click="${() => void openWhatsNew()}">
                  ${t("What's new")}
                </button>
                ${until(
                  listFoundEggs().then(
                    (found) =>
                      html`<span
                        class="badge badge-sm badge-ghost"
                        title="${t(
                          "Easter eggs found. Hints: a famous cheat code, a barrel, a spoon, a stubborn gear, a late night, a Thursday, the answer, a spinning cat, and the same cat again.",
                        )}"
                        >🥚 ${found.length}/${EGG_IDS.length}</span
                      >`,
                  ),
                  "",
                )}
                <a
                  href="${HUB_INFO.github}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn-sm gap-1"
                >
                  <span
                    class="size-4 flex items-center justify-center fill-current"
                  >
                    ${unsafeHTML(STAR_SVG)}
                  </span>
                  <span>${t("Star")}</span>
                </a>
              </div>
            </div>
          </div>
          <p class="text-sm opacity-60 max-w-full">
            ${t(
              "UI and UX improvements for 42 Intra v3: logtime calendar, cluster map tools, custom profiles, shortcuts, friends widget, and more.",
            )}
          </p>
          ${until(
            getUpdateInfo().then((info) =>
              info && !storeBuild
                ? html`<div
                    class="alert alert-info rounded-xl flex items-center justify-between gap-3 py-2"
                  >
                    <span class="text-sm">
                      <strong>${t("Version {version}", { version: info.version })}</strong>
                      ${t("is available")}
                      <span class="opacity-70"
                        >${t("(installed: {version})", { version: HUB_INFO.version })}</span
                      >
                    </span>
                    <a
                      href="${info.url}"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="btn btn-sm btn-primary font-bold"
                      >${t("Download")}</a
                    >
                  </div>`
                : "",
            ),
            "",
          )}
        </div>

        <!-- Community -->
        <div class="flex flex-col gap-2 shrink-0">
          <div class="flex items-center gap-2">
            <h2 class="text-xs font-semibold uppercase tracking-widest">
              ${t("Community")}
            </h2>
            <div class="flex-1 h-px bg-base-300/40"></div>
          </div>
          ${until(
            getCommunityStats().then((s) =>
              s && s.total > 0
                ? html`
                    <div
                      class="flex flex-col gap-3 p-4 bg-base-200 rounded-xl border border-base-300"
                    >
                      <div
                        class="flex flex-wrap items-start justify-center sm:justify-between gap-4"
                      >
                        <div
                          class="flex flex-col items-center rounded-xl bg-base-100 px-6 py-3"
                          style="border: 2px solid #00babc"
                        >
                          <span
                            class="text-4xl font-bold font-mono leading-none"
                            >${s.total}</span
                          >
                          <span class="text-sm opacity-60 font-semibold"
                            >${t("users")}</span
                          >
                        </div>
                        <div
                          class="flex flex-wrap items-start justify-center sm:justify-end gap-3 sm:gap-6"
                        >
                          ${[
                            {
                              label: t("today"),
                              value: s.newToday ?? 0,
                              color: "#a78bfa",
                            },
                            {
                              label: t("in {n} days", { n: 7 }),
                              value: s.newLast7Days,
                              color: "#fb923c",
                            },
                            {
                              label: t("in {n} days", { n: 14 }),
                              value: s.newLast14Days,
                              color: "#4ade80",
                            },
                            {
                              label: t("in {n} days", { n: 30 }),
                              value: s.newLast30Days,
                              color: "#38bdf8",
                            },
                          ].map(
                            (w) => html`
                              <div
                                class="flex flex-col items-center rounded-xl bg-base-100 px-4 sm:px-6 py-3"
                                style="border: 2px solid ${w.color}"
                              >
                                <span
                                  class="text-3xl font-bold font-mono leading-none"
                                  >+${w.value}</span
                                >
                                <span
                                  class="text-sm text-center opacity-60 font-semibold"
                                  >${w.label}</span
                                >
                              </div>
                            `,
                          )}
                        </div>
                      </div>
                      ${s.countries.length > 0
                        ? html`
                            <div class="flex flex-wrap gap-1 justify-center">
                              ${s.countries.map(
                                (c) => html`
                                  <span
                                    class="badge badge-lg font-mono gap-2 px-4 py-4 bg-base-100"
                                    style="border: 2px solid var(--color-info)"
                                    data-tip="${countryName(c.country)}"
                                  >
                                    <span class="text-2xl"
                                      >${countryFlag(c.country)}</span
                                    >
                                    <span class="text-xl font-bold"
                                      >${c.count}</span
                                    >
                                  </span>
                                `,
                              )}
                            </div>
                          `
                        : ""}
                    </div>
                  `
                : "",
            ),
            html`<div class="loading loading-spinner loading-sm"></div>`,
          )}
        </div>

        <!-- Quick Links -->
        <div class="flex flex-col gap-2 shrink-0">
          <div class="flex items-center gap-2">
            <h2 class="text-xs font-semibold uppercase tracking-widest">
              ${t("Quick Links")}
            </h2>
            <div class="flex-1 h-px bg-base-300/40"></div>
          </div>
          <div class="join max-sm:join-vertical w-full">
            ${QUICK_LINKS.map(
              (link) => html`
                <a
                  href="${link.href}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="join-item btn btn-md flex-1 gap-2 border-none ${link.color} transition-all hover:scale-[1.02] active:scale-95"
                >
                  <span
                    class="size-5 flex items-center justify-center fill-current"
                  >
                    ${unsafeHTML(link.svg)}
                  </span>
                  <span class="text-sm font-semibold">${t(link.label)}</span>
                </a>
              `,
            )}
          </div>
        </div>

        <!-- Divider -->
        <div class="divider my-0 opacity-20 shrink-0"></div>

        <!-- Footer -->
        <div class="text-center mt-auto shrink-0">
          <p class="text-sm opacity-50 font-medium">
            ${t("Made for 42 Mulhouse · {license} License", { license: HUB_INFO.license })}
          </p>
          <p class="text-xs opacity-40 mt-1">
            ${t("An unofficial student project, not affiliated with or endorsed by 42.")}
          </p>
          <div class="flex justify-center gap-3 mt-2">
            <a
              href="${HUB_INFO.author}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-sm gap-1"
            >
              <span
                class="size-4 flex items-center justify-center fill-current"
              >
                ${unsafeHTML(PERSON_FOLLOW_SVG)}
              </span>
              <span>${t("Follow")}</span>
            </a>
          </div>
          <p class="text-xs opacity-60 mt-2 flex items-center justify-center gap-1 flex-wrap">
            ${t("Original project by")}
            <a
              class="underline"
              href="${HUB_INFO.upstream}"
              target="_blank"
              rel="noopener noreferrer"
              >${HUB_INFO.upstreamAuthor}</a
            >
            ·
            <a
              class="underline inline-flex items-center gap-1"
              href="https://github.com/sponsors/${HUB_INFO.upstreamAuthor}"
              target="_blank"
              rel="noopener noreferrer"
              ><span class="size-3 inline-flex fill-current" aria-hidden="true"
                >${unsafeHTML(HEART_SVG)}</span
              >${t("Sponsor {name}", { name: HUB_INFO.upstreamAuthor })}</a
            >
          </p>
        </div>
      </div>
    </div>
  `;
}
