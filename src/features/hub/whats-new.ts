/**
 * "What's new": what the last feature releases added and where to find it,
 * shown once per feature release (1.26, not 1.26.1) when the settings are
 * opened, and from the About tab at any time. The idea comes from Better
 * Intra 1.11.0, which fetches its notes; these are in the bundle, so they
 * describe the installed version and need no network.
 *
 * At each feature release: add an entry at the top, drop the fourth, and add
 * the French to src/core/i18n/fr/whats-new.json (tests/whats-new.test.ts
 * fails while the installed version has no entry).
 */
import { html, render } from "lit-html";
import { t } from "../../core/i18n/i18n.ts";
import { sharedStylesLink } from "../../core/styles/shared-styles.ts";
import { getEffectiveTheme } from "../../core/theme/theme-manager.ts";
import { HUB_INFO } from "./hubSettings.data.ts";
import { dialogFrameClass } from "../../core/dom/dialog-frame.ts";

/** chrome.storage.local key (not a setting: never pushed, not in backups). */
export const WHATS_NEW_SEEN_KEY = "WHATS_NEW_SEEN";
const DIALOG_ID = "ft-whats-new";
const DOT_CLASS = "ft-new-dot";

/** "1.26.3" -> "1.26": patch releases do not ask to be read again. */
export const featureRelease = (version: string): string => version.split(".").slice(0, 2).join(".");

/** Newest first. The texts are read when the dialog is drawn, in its language. */
export const WHATS_NEW: readonly { release: string; notes: () => string[] }[] = [
  {
    release: "1.26",
    notes: () => [
      t("Logtime: a weekend off no longer breaks your streak. Click the streak badge for your records."),
      t("Friends can be sorted by last connection, and the cluster map's Active list filtered by seats, Wi-Fi or friends."),
      t("Deadline instead of Pace (Profile tab): the Intra's deadline in large type, on any profile, without an account."),
      t("Project page helpers (Extras tab, experimental): a readable moulinette output and your evaluators at a glance."),
      t("Settings sync: Compare shows what differs between this browser and the cloud, and Undo last pull is in the Advanced tab."),
      t("Your calendar link now carries each event's description."),
      t("The blackhole line under the Pace ring is gone: the date the 42 API gives is not the one that counts."),
    ],
  },
  {
    release: "1.25",
    notes: () => [
      t(
        "A + TIG button in the header of your logtime calendar opens the form that adds a TIG.",
      ),
    ],
  },
];

/**
 * The release whose notes were last opened, read once per page: the gear's
 * dot and every hub opening asked storage again (three reads a page).
 */
let seenRelease: Promise<unknown> | null = null;
let watchingSeen = false;

/** Another tab that opens the notes reaches this page through storage.onChanged. */
function watchSeen(): void {
  if (watchingSeen) return;
  watchingSeen = true;
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && WHATS_NEW_SEEN_KEY in changes) {
        seenRelease = Promise.resolve(changes[WHATS_NEW_SEEN_KEY].newValue);
      }
    });
  } catch {
    // no onChanged (the unit tests' mock): read once per page
  }
}

/** For the tests: forget what this page read. */
export function resetWhatsNewSeen(): void {
  seenRelease = null;
  watchingSeen = false;
}

/** True while the notes of the installed feature release were never opened. */
export async function whatsNewPending(version: string = HUB_INFO.version): Promise<boolean> {
  const current = featureRelease(version);
  if (!WHATS_NEW.some((entry) => entry.release === current)) return false;
  watchSeen();
  seenRelease ??= chrome.storage.local
    .get(WHATS_NEW_SEEN_KEY)
    .then((got) => got[WHATS_NEW_SEEN_KEY])
    .catch((e: unknown) => {
      seenRelease = null; // asked again next time
      throw e;
    });
  return (await seenRelease) !== current;
}

/** A dot on the settings gear until the notes are opened. */
export async function markGearWhenNew(
  gear: HTMLElement | null,
  version: string = HUB_INFO.version,
): Promise<void> {
  if (!gear || gear.querySelector(`.${DOT_CLASS}`) || !(await whatsNewPending(version))) return;
  if (gear.querySelector(`.${DOT_CLASS}`)) return;
  const dot = document.createElement("span");
  dot.className = DOT_CLASS;
  dot.style.cssText =
    "position:absolute;top:14px;left:calc(50% + 7px);width:8px;height:8px;border-radius:9999px;background:#00babc;";
  gear.style.position = "relative";
  gear.append(dot);
}

export async function openWhatsNew(version: string = HUB_INFO.version): Promise<void> {
  const theme = await getEffectiveTheme();
  document.getElementById(DIALOG_ID)?.remove();
  const dialog = document.createElement("dialog");
  dialog.id = DIALOG_ID;
  dialog.setAttribute("aria-label", t("What's new"));
  dialog.className = dialogFrameClass();
  dialog.style.cssText =
    "padding:0;border:none;border-radius:1rem;max-width:34rem;width:calc(100dvw - 2rem);";
  const host = document.createElement("div");
  const shadow = host.attachShadow({ mode: "open" });
  dialog.append(host);

  render(
    html`
      ${sharedStylesLink()}
      <div
        data-theme="${theme}"
        class="flex flex-col gap-4 rounded-2xl bg-base-100 p-5 text-base-content"
        style="max-height:min(80vh,40rem);"
      >
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-lg font-bold">${t("What's new")}</h2>
          <span class="badge badge-sm font-mono opacity-70">v${version}</span>
        </div>
        <div class="flex flex-col gap-4 overflow-y-auto">
          ${WHATS_NEW.map(
            (entry) => html`
              <section class="flex flex-col gap-2">
                <h3><span class="badge badge-primary badge-sm font-bold font-mono">${entry.release}</span></h3>
                <ul class="flex list-disc flex-col gap-1.5 pl-5 text-sm">
                  ${entry.notes().map((note) => html`<li>${note}</li>`)}
                </ul>
              </section>
            `,
          )}
        </div>
        <div class="flex items-center justify-between gap-2">
          <a
            class="text-sm underline"
            href="${HUB_INFO.github}/releases"
            target="_blank"
            rel="noopener noreferrer"
            >${t("All releases")}</a
          >
          <button class="btn btn-primary btn-sm" @click="${() => dialog.close()}">${t("Got it")}</button>
        </div>
      </div>
    `,
    shadow,
  );

  document.body.append(dialog);
  dialog.showModal();
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove());
  document.querySelectorAll(`.${DOT_CLASS}`).forEach((dot) => dot.remove());
  seenRelease = Promise.resolve(featureRelease(version));
  await chrome.storage.local.set({ [WHATS_NEW_SEEN_KEY]: featureRelease(version) });
}
