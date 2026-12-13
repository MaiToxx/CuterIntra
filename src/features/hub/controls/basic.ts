/**
 * The plain controls of the settings hub, one per simple setting kind:
 * toggle, number, select, colour, radio group, url, text, textarea and
 * emoji. Each shows the stored value and saves on change; setting.ts draws
 * the card around it. The text control also checks public profile links as
 * they are typed.
 *
 * Each control takes its accessible name from the label of its card and its
 * description from the card's text (aria-labelledby / aria-describedby, ids
 * from settingIds(def)): the label is a sibling <span>, not a <label>.
 */
import { html, nothing } from "lit-html";
import { unsafeHTML } from "lit-html/directives/unsafe-html.js";
import LINK_SVG from "../../../assets/svg/link.svg?raw";
import { CLUSTERS } from "../../campus/campus.ts";
import type { LinkKind } from "../../profile/extras/extras.ts";
import { normalizeLink } from "../../profile/extras/extras-sanitize.ts";
import { msg, t } from "../../../core/i18n/i18n.ts";
import { eventKindLabel } from "../../../core/intra/event-kinds.ts";
import type { HubSettingDef } from "../hubSettings.data.ts";
import {
  optionLabel,
  saveSetting,
  settingIds,
  type LiveOptions,
} from "./context.ts";

/**
 * Only the shapes normalizeLink() accepts are published: say so live.
 * Translated where shown (module code runs before the language is known).
 */
const LINK_HINTS: Record<string, string> = {
  github: msg("Not recognised. Use your user name, or the URL of your GitHub profile."),
  gitlab: msg("Not recognised. Use your user name, or the URL of your GitLab profile."),
  linkedin: msg("Not recognised. Use your public identifier, or the URL of your profile."),
  website: msg("Not recognised. Use a full https address, e.g. https://example.com."),
  discord: msg("Not recognised. Use your Discord handle, e.g. student or student#0001."),
};

/**
 * The placeholder of a def, translated: the defs mark the ones that are
 * words with msg(); colours, emojis and code examples come back as written.
 */
function placeholderOf(def: HubSettingDef, fallback = ""): string {
  return def.placeholder ? t(def.placeholder) : fallback;
}

function linkFieldIsValid(kind: LinkKind, value: string): boolean {
  return value.trim() === "" || normalizeLink(kind, value) !== null;
}

/**
 * aria-describedby of a control: the setting's description, plus the link
 * hint while it shows. Only while it shows: a reference to a hidden element
 * is still read, so a valid link would be announced as "Not recognised".
 */
function describedBy(def: HubSettingDef, withHint = false): string | typeof nothing {
  const ids = settingIds(def);
  const refs = [ids.desc, withHint ? ids.hint : undefined].filter(Boolean);
  return refs.length ? refs.join(" ") : nothing;
}

/** Shows or hides the hint under a link field as the user types. */
function checkLinkField(def: HubSettingDef) {
  return (e: Event) => {
    const input = e.target as HTMLInputElement;
    const ok = linkFieldIsValid(def.linkKind!, input.value);
    input.classList.toggle("input-error", !ok);
    // Set here rather than by a re-render: lit keeps what the template gave
    // until its own value changes, and this template is drawn once.
    input.setAttribute("aria-invalid", String(!ok));
    const refs = describedBy(def, !ok);
    if (refs === nothing) input.removeAttribute("aria-describedby");
    else input.setAttribute("aria-describedby", refs);
    const hint = input.parentElement?.querySelector<HTMLElement>("[data-link-hint]");
    if (hint) hint.hidden = ok;
  };
}

/**
 * <input type="number"> gives a string, and min/max/step are only hints to
 * the browser: a cleared field, a pasted word or 5000 in a "30-100" field
 * all reach the change event. A blank or non-finite value falls back to the
 * default (the logtime renderer divides by the goal and the emoji value), and
 * the rest is clamped to the def's range, so a number key never holds a
 * string or a value the description rules out.
 */
export function normalizeNumber(def: HubSettingDef, raw: string): number {
  let n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) n = Number(def.defaultValue);
  if (def.min !== undefined) n = Math.max(def.min, n);
  if (def.max !== undefined) n = Math.min(def.max, n);
  return n;
}

/**
 * The control template is drawn once, so the corrected value is written back
 * into the field by hand: the user sees what was stored.
 */
function saveNumber(def: HubSettingDef) {
  return (e: Event) => {
    const input = e.target as HTMLInputElement;
    const n = normalizeNumber(def, input.value);
    input.value = String(n);
    saveSetting(def.key!, n);
  };
}

/**
 * PROFILE_EVENT_TYPE_FILTER offers the fetched event types after "Show All".
 * Their names come from the data files, in English: the known types are
 * shown in the hub's language (eventKindLabel), a type added later as
 * written. The values stay the data's ids, which the saved filter holds.
 */
function eventTypeChoices(live: LiveOptions) {
  return [
    { label: t("Show All"), value: "all" },
    ...live.eventTypes.map((c) => ({ label: eventKindLabel(c.value, c.label), value: c.value })),
  ];
}

/** The options of a def, their labels as the hub shows them. */
function defChoices(def: HubSettingDef) {
  return (def.options ?? []).map((o) => ({
    label: optionLabel(def, o.label),
    value: o.value,
  }));
}

export function renderToggle(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
) {
  return html`<input
    type="checkbox"
    class="toggle toggle-lg toggle-accent"
    data-setting-key="${def.key}"
    aria-labelledby="${settingIds(def).label}"
    aria-describedby="${describedBy(def)}"
    ?checked="${Boolean(value)}"
    ?disabled="${!enabled}"
    @change="${(e: Event) =>
      saveSetting(def.key!, (e.target as HTMLInputElement).checked)}"
  />`;
}

export function renderNumber(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
) {
  const showEuroSuffix =
    def.key === "LOGTIME_EMOJI_RATE" ||
    def.key === "LOGTIME_EMOJI_DIVISOR" ||
    def.key === "LOGTIME_MAX_EARNINGS";

  return showEuroSuffix
    ? html`<label
        class="input input-accent w-24 flex items-center gap-1"
      >
        <input
          type="number"
          class="w-full"
          min="${def.min ?? nothing}"
          max="${def.max ?? nothing}"
          step="${def.step ?? nothing}"
          .value="${String(value)}"
          data-setting-key="${def.key}"
          aria-labelledby="${settingIds(def).label}"
          aria-describedby="${describedBy(def)}"
          ?disabled="${!enabled}"
          @change="${saveNumber(def)}"
        />
        <span class="opacity-70">€</span>
      </label>`
    : html`<input
        type="number"
        class="input input-accent w-24"
        min="${def.min ?? nothing}"
        max="${def.max ?? nothing}"
        step="${def.step ?? nothing}"
        .value="${String(value)}"
        data-setting-key="${def.key}"
        aria-labelledby="${settingIds(def).label}"
        aria-describedby="${describedBy(def)}"
        ?disabled="${!enabled}"
        @change="${saveNumber(def)}"
      />`;
}

export function renderSelect(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
  live: LiveOptions,
) {
  const options =
    def.key === "CLUSTERS_CAMPUS" && live.campuses.length > 0
      ? live.campuses
      : def.key === "PROFILE_EVENT_TYPE_FILTER" && live.eventTypes.length > 0
        ? eventTypeChoices(live)
        : def.key === "CLUSTERS_DEFAULT_ID" && CLUSTERS.length > 0
          ? CLUSTERS.map((c) => ({
              label: c.name.toUpperCase(),
              value: c.id,
            }))
          : defChoices(def);
  // Wider where the card has room (the whole card on a phone, 15 rem on a
  // wide screen): at 11 rem the longer French options were cut ("Par défaut
  // du navigateur", the scrollbar's default; "Couleur personnalisée"). A
  // fixed width, not w-auto: some lists are data (campuses, clusters, event
  // types) and could squeeze the label.
  return html`<select
    class="select select-accent w-44 max-sm:w-full lg:w-60 max-w-full"
    data-setting-key="${def.key}"
    aria-labelledby="${settingIds(def).label}"
    aria-describedby="${describedBy(def)}"
    ?disabled="${!enabled}"
    @change="${(e: Event) =>
      saveSetting(def.key!, (e.target as HTMLSelectElement).value)}"
    @mousedown="${(e: Event) => e.stopPropagation()}"
    @click="${(e: Event) => e.stopPropagation()}"
  >
    ${options.map(
      (o) =>
        html`<option
          value="${o.value}"
          ?selected="${String(o.value) === String(value)}"
        >
          ${o.label}
        </option>`,
    )}
  </select>`;
}

export function renderColor(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
) {
  return html`<input
    type="color"
    class="input input-accent p-1 w-20 h-10"
    .value="${String(value)}"
    data-setting-key="${def.key}"
    aria-labelledby="${settingIds(def).label}"
    aria-describedby="${describedBy(def)}"
    ?disabled="${!enabled}"
    @change="${(e: Event) =>
      saveSetting(def.key!, (e.target as HTMLInputElement).value)}"
  />`;
}

export function renderRadioGroup(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
  live: LiveOptions,
) {
  const options =
    def.key === "PROFILE_EVENT_TYPE_FILTER" && live.eventTypes.length > 0
      ? eventTypeChoices(live)
      : defChoices(def);
  // Each radio is named by its own option (aria-label is also what daisyUI
  // shows on the button); the group carries the setting's label. A join
  // never wraps: where it cannot fit, the buttons stack instead. On a phone
  // one line spilled past the card's left edge, out of scroll's reach. A
  // long list (the event types: seven from the data files, about 660 px in
  // French) still ran past the card's right edge up to about 900 px, so it
  // stays stacked, beside its label, until lg.
  const joinClass =
    options.length > 4
      ? "join max-lg:join-vertical max-sm:w-full"
      : "join max-sm:join-vertical max-sm:w-full";
  return html`<div
    class="${joinClass}"
    role="radiogroup"
    aria-labelledby="${settingIds(def).label}"
    aria-describedby="${describedBy(def)}"
  >
    ${options.map(
      (o) =>
        html`<input
          type="radio"
          name="${def.key}"
          class="join-item btn btn-outline border-base-content/20"
          aria-label="${o.label}"
          value="${o.value}"
          ?checked="${o.value === value}"
          data-setting-key="${def.key}"
          ?disabled="${!enabled}"
          @change="${(e: Event) =>
            saveSetting(
              def.key!,
              (e.target as HTMLInputElement).value,
            )}"
        />`,
    )}
  </div>`;
}

export function renderUrl(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
) {
  return html`<div class="w-full">
    <label
      class="input input-accent validator flex items-center gap-2 w-full"
    >
      <span
        class="h-[1em] opacity-50 flex items-center justify-center"
        aria-hidden="true"
        >${unsafeHTML(LINK_SVG)}</span
      >
      <input
        type="url"
        placeholder="${placeholderOf(def)}"
        .value="${String(value)}"
        data-setting-key="${def.key}"
        aria-labelledby="${settingIds(def).label}"
        aria-describedby="${describedBy(def)}"
        ?disabled="${!enabled}"
        pattern="^(https?://)?.*"
        class="grow"
        @change="${(e: Event) =>
          saveSetting(def.key!, (e.target as HTMLInputElement).value)}"
      />
    </label>
  </div>`;
}

export function renderText(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
) {
  // fullWidth: renderSetting stacks the label over a w-full wrapper,
  // the input only has to fill it. `nothing` drops the attribute, a
  // def without maxLength keeps an unlimited input.
  const ids = settingIds(def);
  const valid = def.linkKind
    ? linkFieldIsValid(def.linkKind, String(value || ""))
    : true;
  const input = html`<input
    type="text"
    class="input input-accent ${def.fullWidth ? "w-full" : "w-60"}"
    placeholder="${placeholderOf(def)}"
    maxlength="${def.maxLength ?? nothing}"
    .value="${String(value || "")}"
    data-setting-key="${def.key}"
    aria-labelledby="${ids.label}"
    aria-describedby="${describedBy(def, !valid)}"
    aria-invalid="${def.linkKind ? String(!valid) : nothing}"
    ?disabled="${!enabled}"
    @input="${def.linkKind ? checkLinkField(def) : nothing}"
    @change="${(e: Event) =>
      saveSetting(def.key!, (e.target as HTMLInputElement).value)}"
  />`;
  if (!def.linkKind) return input;
  // A link the sanitizer cannot read is dropped silently everywhere
  // else: say so while it is being typed.
  return html`<div
    class="flex flex-col gap-1 ${def.fullWidth ? "w-full" : ""}"
  >
    ${input}
    <span
      data-link-hint
      id="${ids.hint}"
      class="text-xs text-error leading-tight"
      ?hidden="${valid}"
      >${t(LINK_HINTS[def.linkKind] ?? "")}</span
    >
  </div>`;
}

export function renderTextarea(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
) {
  return html`<textarea
    class="textarea textarea-accent w-full font-mono text-xs leading-snug"
    rows="8"
    spellcheck="false"
    placeholder="${placeholderOf(def)}"
    .value="${String(value || "")}"
    data-setting-key="${def.key}"
    aria-labelledby="${settingIds(def).label}"
    aria-describedby="${describedBy(def)}"
    ?disabled="${!enabled}"
    @change="${(e: Event) =>
      saveSetting(def.key!, (e.target as HTMLTextAreaElement).value)}"
  ></textarea>`;
}

export function renderEmoji(
  def: HubSettingDef,
  value: unknown,
  enabled: boolean,
) {
  return html`<input
    type="text"
    class="input input-accent w-30 text-center text-xl"
    placeholder="${placeholderOf(def, "🐝")}"
    maxlength="${def.maxLength ?? 6}"
    .value="${String(value || "")}"
    data-setting-key="${def.key}"
    aria-labelledby="${settingIds(def).label}"
    aria-describedby="${describedBy(def)}"
    ?disabled="${!enabled}"
    @change="${(e: Event) =>
      saveSetting(def.key!, (e.target as HTMLInputElement).value)}"
  />`;
}
