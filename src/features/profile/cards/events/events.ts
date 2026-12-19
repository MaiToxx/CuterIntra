import { html, render } from "lit-html";
import { getConfig } from "../../../../core/config.ts";
import { adoptSharedStyles } from "../../../../core/styles/shared-styles.ts";
import { THEMES, getEffectiveTheme } from "../../../../core/theme/theme-manager.ts";

import { WORKER_URL } from "../../../../core/worker.ts";
import { t } from "../../../../core/i18n/i18n.ts";
import { eventKindLabel } from "../../../../core/intra/event-kinds.ts";
const DATA_BASE = `${WORKER_URL}/gh/data`;
const EVENT_TYPES_CACHE_KEY = "EVENT_TYPES_DATA";
const EVENT_TYPES_CACHE_TTL = 60 * 60 * 1000;

interface EventTypesData {
  event_types: Record<string, { display: string; keywords: string[] }>;
}

/** The read is awaited by the profile pass: it must not hang on a dead worker. */
const EVENT_TYPES_TIMEOUT_MS = 5_000;
/** After a failed read, the cached copy (or nothing) serves this long. */
const EVENT_TYPES_RETRY_MS = 60_000;
let eventTypesFailedAt = 0;

/**
 * The file as this code reads it, or null for anything else. It is kept for
 * an hour: one without `event_types` threw on every profile pass until then.
 */
function asEventTypes(raw: unknown): EventTypesData | null {
  const types = (raw as { event_types?: unknown } | null)?.event_types;
  if (!types || typeof types !== "object" || Array.isArray(types)) return null;
  const clean: EventTypesData["event_types"] = {};
  for (const [key, val] of Object.entries(types)) {
    if (!val || typeof val !== "object") continue;
    const { display, keywords } = val as { display?: unknown; keywords?: unknown };
    clean[key] = {
      display: typeof display === "string" ? display : key,
      keywords: Array.isArray(keywords) ? keywords.filter((k): k is string => typeof k === "string") : [],
    };
  }
  return { event_types: clean };
}

async function fetchEventTypesData(): Promise<EventTypesData | null> {
  let stale: EventTypesData | null = null;
  try {
    const cached = await chrome.storage.local.get(EVENT_TYPES_CACHE_KEY);
    const cachedData = cached[EVENT_TYPES_CACHE_KEY] as
      | { data: unknown; timestamp: number }
      | undefined;
    const cachedTypes = asEventTypes(cachedData?.data);
    if (
      cachedTypes &&
      Date.now() - Number(cachedData?.timestamp) < EVENT_TYPES_CACHE_TTL
    ) {
      return cachedTypes;
    }
    // An expired copy is better than no filter: it serves when the worker
    // fails, and while a failure is remembered (one request a minute at
    // most, not one per pass).
    stale = cachedTypes;
    if (Date.now() - eventTypesFailedAt < EVENT_TYPES_RETRY_MS) return stale;
    const res = await fetch(`${DATA_BASE}/event_types.json`, {
      signal: AbortSignal.timeout(EVENT_TYPES_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = asEventTypes(await res.json());
    if (!data) throw new Error("Not an event types file");
    await chrome.storage.local.set({
      [EVENT_TYPES_CACHE_KEY]: { data, timestamp: Date.now() },
    });
    return data;
  } catch {
    eventTypesFailedAt = Date.now();
    return stale;
  }
}

export async function fetchEventTypes(): Promise<
  { label: string; value: string }[]
> {
  const data = await fetchEventTypesData();
  if (!data) return [];
  return Object.entries(data.event_types).map(([key, val]) => ({
    label: val.display || key,
    value: key,
  }));
}

export async function loadEventTypeKeywords(): Promise<
  Record<string, string[]>
> {
  const data = await fetchEventTypesData();
  if (!data) return {};
  const map: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(data.event_types)) {
    map[key] = val.keywords;
  }
  return map;
}

let eventKeywordsCache: Record<string, string[]> | null = null;

async function getKeywords(): Promise<Record<string, string[]>> {
  if (eventKeywordsCache) return eventKeywordsCache;
  const keywords = await loadEventTypeKeywords();
  // an empty map is a failed read: asked again on the next pass
  if (Object.keys(keywords).length) eventKeywordsCache = keywords;
  return keywords;
}

export async function updateEventFilters() {
  const event_mode = (await getConfig("PROFILE_EVENT_TYPE_FILTER")) || "all";

  const eventCards = document.querySelectorAll(
    "div.relative.clear-both.m-1.border.rounded",
  );

  if (event_mode === "all") {
    eventCards.forEach((card) => {
      (card as HTMLElement).style.setProperty("display", "flex", "important");
    });
    return;
  }

  const keywords = await getKeywords();
  const matchKeywords = keywords[event_mode] ?? [event_mode];

  eventCards.forEach((card) => {
    const htmlCard = card as HTMLElement;
    const typeText =
      htmlCard.querySelector("b")?.textContent?.toLowerCase() || "";

    const typeMatch = matchKeywords.some((kw) => typeText.includes(kw));

    htmlCard.style.setProperty(
      "display",
      typeMatch ? "flex" : "none",
      "important",
    );
  });
}

function renderFilterSelectBar(
  eventOptions: Array<{ value: string; label: string }>,
  currentFilter: string,
  onEventChange: (value: string) => void,
): ReturnType<typeof html> {
  return html`
    <select
      class="select select-sm rounded-none tracking-wide text-xs bg-base-100 text-base-content min-w-40"
      @change="${(e: Event) =>
        onEventChange((e.target as HTMLSelectElement).value)}"
    >
      <option
        value="all"
        ?selected="${currentFilter === "all"}"
        class="bg-base-100 text-base-content"
      >
        ${t("Show All")}
      </option>

      ${eventOptions.map(
        (opt) => html`
          <option
            value="${opt.value}"
            ?selected="${currentFilter === opt.value}"
            class="bg-base-100 text-base-content"
          >
            ${eventKindLabel(opt.value, opt.label)}
          </option>
        `,
      )}
    </select>
  `;
}

export async function injectEventsSelect() {
  const agendaContainer =
    document.querySelector('a[href*="/events"]')?.parentElement;
  if (!agendaContainer || agendaContainer.dataset.filterInjected === "true")
    return;

  const eventOptions = await fetchEventTypes();
  if (eventOptions.length === 0) return;
  agendaContainer.dataset.filterInjected = "true";

  agendaContainer.style.setProperty("display", "flex", "important");
  agendaContainer.style.setProperty("flex-direction", "row", "important");
  agendaContainer.style.setProperty("align-items", "center", "important");
  agendaContainer.style.setProperty("gap", "12px", "important");

  const currentFilter = (await getConfig("PROFILE_EVENT_TYPE_FILTER")) || "all";

  const shadowHost = document.createElement("div");
  shadowHost.id = "events-shadow-host";
  shadowHost.style.setProperty("display", "inline-flex", "important");

  const shadowRoot = shadowHost.attachShadow({ mode: "open" });
  const effectiveTheme = await getEffectiveTheme();
  const presetKey = await getConfig("PROFILE_THEME_PRESET");
  const preset = THEMES[presetKey] ?? THEMES["dark"];
  const isLightPreset = !preset.dark && !!preset.light;
  const daisyTheme =
    presetKey !== "dark" && presetKey !== "light"
      ? presetKey
      : isLightPreset
        ? "light"
        : "dark";
  const isLight = daisyTheme === "light" || isLightPreset;
  const primaryHsl = preset.primary;
  const presetVars = isLight && preset.light ? preset.light : null;
  const base100 = presetVars
    ? `hsl(${presetVars.card})`
    : effectiveTheme === "light"
      ? "hsl(0 0% 100%)"
      : "hsl(225 17% 14%)";
  const baseContent = presetVars
    ? `hsl(${presetVars.foreground})`
    : effectiveTheme === "light"
      ? "hsl(0 0% 10%)"
      : "hsl(210 20% 98%)";
  adoptSharedStyles(
    shadowRoot,
    `select {
      background-color: var(--color-base-100) !important;
      color: var(--color-primary) !important;
      border-color: var(--color-primary) !important;
    }
    select > option {
      background-color: var(--color-base-100) !important;
      color: var(--color-base-content) !important;
    }`,
  );

  const wrapper = document.createElement("div");
  wrapper.id = "events-shadow-wrapper";
  wrapper.setAttribute("data-theme", daisyTheme);
  wrapper.style.setProperty(
    "--color-primary",
    `hsl(${primaryHsl})`,
    "important",
  );
  wrapper.style.setProperty("--color-base-100", base100, "important");
  wrapper.style.setProperty("--color-base-content", baseContent, "important");
  wrapper.style.setProperty("display", "flex", "important");
  wrapper.style.setProperty("flex-direction", "row", "important");
  wrapper.style.setProperty("align-items", "center", "important");

  const handleEventChange = async (value: string) => {
    await chrome.storage.local.set({ PROFILE_EVENT_TYPE_FILTER: value });
    updateEventFilters();
  };

  render(
    renderFilterSelectBar(eventOptions, currentFilter, handleEventChange),
    wrapper,
  );

  shadowRoot.appendChild(wrapper);
  agendaContainer.appendChild(shadowHost);
}
