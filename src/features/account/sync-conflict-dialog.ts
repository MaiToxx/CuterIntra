/**
 * The review of a settings conflict: which settings differ between this
 * browser and the cloud copy, under the names the hub gives them, and the
 * student's choice between Pull and Push anyway.
 *
 * A push the worker refused used to offer that choice blind. With a copy of
 * the last sync (account.ts), only the settings changed on both sides are
 * listed and the rest is merged whatever the choice; without one, every
 * setting that differs is listed and the two buttons do what they always did.
 *
 * Content script only: the names come from the hub's definitions, which the
 * toolbar popup does not carry (it asks the Intra tab to open this instead,
 * see popup-bridge.ts). The idea comes from Better Intra 1.12.
 */
import { html, nothing, render } from "lit-html";
import { VISUAL_CLOUD_KEYS } from "../../core/config.ts";
import { msg, t, tp } from "../../core/i18n/i18n.ts";
import { sharedStylesLink } from "../../core/styles/shared-styles.ts";
import { getEffectiveTheme } from "../../core/theme/theme-manager.ts";
import {
  FEATURE_DEFS,
  HUB_SETTING_DEFS,
  type HubSettingDef,
} from "../hub/hubSettings.data.ts";
import {
  diffWithCloud,
  settleWithCloud,
  type CloudDiff,
  type PushResult,
} from "./account.ts";
import { dialogFrameClass } from "../../core/dom/dialog-frame.ts";

const DIALOG_ID = "ft-sync-conflict";

interface SettingName {
  /** English, as the hub's definitions write it: shown through t(). */
  label: string;
  /** The hub tab that holds the setting; "" when the label says enough. */
  tab: string;
  /** The card keyed by the setting: its options name the values of a list. */
  def?: HubSettingDef;
}

/** Synced settings no hub card is keyed by, under the card that sets them. */
const UNKEYED: Record<string, string> = {
  FRIENDS_LIST: msg("Friends list"),
  ACTIVE_SCRIPTS: msg("Enabled features"),
  CUSTOM_CARDS: msg("Per-card colours"),
  CUSTOM_PRESETS: msg("Presets & sharing"),
};

let names: Map<string, SettingName> | undefined;

/**
 * The name the hub gives a setting: the label of the card keyed by it, or of
 * the feature switch it is the value of (Extras). The settings the hub edits
 * through a panel of its own get that panel's name, the others a common one:
 * never the raw key.
 */
export function settingName(key: string): SettingName {
  if (!names) {
    names = new Map();
    for (const { id, name: tab } of FEATURE_DEFS) {
      for (const def of HUB_SETTING_DEFS[id]) {
        if (def.key) {
          // a card without a label (the shortcuts) is its whole tab
          names.set(def.key, def.label ? { label: def.label, tab, def } : { label: tab, tab: "" });
          continue;
        }
        // feature cards: each option's value is the setting it switches
        for (const { value, label, subToggle } of def.options ?? []) {
          if (value && label) names.set(value, { label, tab });
          if (subToggle) names.set(subToggle.value, { label: subToggle.label, tab });
        }
      }
    }
  }
  return (
    names.get(key) ?? {
      label:
        UNKEYED[key] ??
        (VISUAL_CLOUD_KEYS.includes(key as never)
          ? msg("Avatar, banner and background")
          : key.startsWith("CALENDAR_")
            ? msg("Calendar Sync")
            : msg("Other settings")),
      tab: "",
    }
  );
}

/**
 * A value short enough to read in a line; "" for one that is not. A text
 * only for a setting the hub has a card for: the others are links and
 * tokens (an image, the calendar link), nothing to read or to show.
 */
function show(value: unknown, def?: HubSettingDef): string {
  if (typeof value === "boolean") return t(value ? "ON" : "OFF");
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return tp(value.length, "{n} item", "{n} items");
  if (typeof value !== "string" || !def) return "";
  if (!value) return t("Empty");
  // a choice, by the label the hub shows for it (names stay as written)
  const option = def.options?.find((o) => o.value === value)?.label;
  if (option) return def.translateOptions === false ? option : t(option);
  return value.length > 30 ? `${value.slice(0, 30)}…` : value;
}

export interface ConflictRow {
  label: string;
  tab: string;
  /** "This browser: …, cloud: …", for a row that stands for one setting. */
  values: string;
}

/**
 * The settings in conflict as the dialog lists them: one row per name, in
 * the order of the settings. Several settings under one name (the profile
 * visuals) make one row, without values.
 */
export function conflictRows(diff: CloudDiff): ConflictRow[] {
  const rows = new Map<string, ConflictRow>();
  for (const key of diff.merge.conflicts) {
    const { label, tab, def } = settingName(key);
    const id = tab + label;
    const row = rows.get(id);
    if (row) {
      row.values = "";
      continue;
    }
    const local = show(diff.local[key], def);
    const cloud = show(diff.cloud[key], def);
    rows.set(id, {
      label: t(label),
      tab: tab && t(tab),
      values:
        local && cloud ? t("This browser: {local}, cloud: {cloud}", { local, cloud }) : "",
    });
  }
  return [...rows.values()];
}

export type ConflictChoice = "pull" | "push" | "cancel";

/**
 * Lists the settings in conflict and asks. Cancel has the focus, and Escape
 * or a click outside the box is Cancel too: nothing is written on either
 * side without a click on one of the two other buttons. The list can take
 * the focus: a long one scrolls, and must scroll from the keyboard.
 */
export async function showSyncConflictDialog(diff: CloudDiff): Promise<ConflictChoice> {
  const theme = await getEffectiveTheme();
  // an earlier one still open answers Cancel
  (document.getElementById(DIALOG_ID) as HTMLDialogElement | null)?.close();
  const title = t("Settings changed in two places");
  const dialog = document.createElement("dialog");
  dialog.id = DIALOG_ID;
  dialog.setAttribute("aria-label", title);
  dialog.className = dialogFrameClass();
  dialog.style.cssText =
    "padding:0;border:none;border-radius:1rem;max-width:34rem;width:calc(100dvw - 2rem);";
  const host = document.createElement("div");
  const shadow = host.attachShadow({ mode: "open" });
  dialog.append(host);

  let choice: ConflictChoice = "cancel";
  const button = (picked: ConflictChoice, look: string, label: string) =>
    html`<button
      type="button"
      class="btn btn-sm ${look}"
      data-choice="${picked}"
      @click="${() => {
        choice = picked;
        dialog.close();
      }}"
    >
      ${label}
    </button>`;
  render(
    html`
      ${sharedStylesLink()}
      <div
        data-theme="${theme}"
        class="flex flex-col gap-3 rounded-2xl bg-base-100 p-5 text-base-content"
        style="max-height:min(80vh,40rem);"
      >
        <h2 class="text-lg font-bold">${title}</h2>
        <p class="text-sm" id="ft-sync-what">
          ${diff.hasBase
            ? t("Changed on this browser and on another one since the last sync:")
            : t("Different on this browser and in your cloud copy:")}
        </p>
        <ul
          class="flex flex-col gap-1.5 overflow-y-auto text-sm"
          tabindex="0"
          aria-labelledby="ft-sync-what"
        >
          ${conflictRows(diff).map(
            (row) => html`
              <li>
                <span class="font-semibold">${row.label}</span>
                ${row.tab ? html`<span class="badge badge-sm opacity-70">${row.tab}</span>` : nothing}
                ${row.values ? html`<div class="text-xs opacity-70">${row.values}</div>` : nothing}
              </li>
            `,
          )}
        </ul>
        <p class="text-xs opacity-70">
          ${diff.hasBase
            ? t(
                "Pull takes the cloud's values for these, Push anyway keeps this browser's. The settings changed on one side only are merged either way.",
              )
            : t(
                "Pull replaces this browser's settings with the cloud copy, Push anyway replaces the cloud copy with this browser's settings.",
              )}
          ${t("Pull keeps a backup first: Undo last pull, in the Advanced tab.")}
        </p>
        <div class="flex flex-wrap justify-end gap-2">
          ${button("cancel", "btn-ghost", t("Cancel"))}
          ${button("push", "btn-warning font-bold", t("Push anyway"))}
          ${button("pull", "btn-info font-bold", t("Pull"))}
        </div>
      </div>
    `,
    shadow,
  );

  return new Promise((resolve) => {
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(choice);
    });
    document.body.append(dialog);
    dialog.showModal();
    shadow.querySelector<HTMLElement>('[data-choice="cancel"]')?.focus();
  });
}

/** How a review ended: the push's result, or what settleWithCloud() adds to it. */
export type ReviewResult = PushResult | "applied" | "cancelled";

/**
 * After a push refused as a conflict: reads the cloud copy, asks when
 * settings are in conflict, and settles on the answer (settleWithCloud).
 * Nothing is in conflict when the other browser changed other settings, or
 * the same ones to the same values: that is merged without a question.
 * @param onRead Called once the cloud copy is read, before any question:
 *   the popup closes on it and leaves the dialog to the page.
 * @returns "applied": settings of this browser changed, reload the page.
 */
export async function reviewCloudConflict(onRead?: () => void): Promise<ReviewResult> {
  const diff = await diffWithCloud();
  if (typeof diff === "string") return diff;
  onRead?.();
  const choice = diff.merge.conflicts.length ? await showSyncConflictDialog(diff) : "push";
  return choice === "cancel" ? "cancelled" : settleWithCloud(diff, choice);
}
