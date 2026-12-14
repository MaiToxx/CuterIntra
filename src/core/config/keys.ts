/**
 * Which settings travel to the cloud: CLOUD_SYNC_KEYS for cloud sync as a
 * whole, VISUAL_CLOUD_KEYS for the profile look alone.
 *
 * A policy rather than a shape, hence apart from the defaults: a setting that
 * belongs to this device (the session, caches, found eggs) has a default but
 * no place here.
 */
import type { ConfigKey } from "./schema.ts";

/**
 * The profile look, in the two runs CLOUD_SYNC_KEYS has them: the images with
 * their fill and colour, then the avatar, the badges and the histories.
 * Written once: each list of 150 names costs its length in content.js.
 */
const VISUAL_IMAGE_KEYS = [
  "PROFILE_IMAGE_URL",
  "PROFILE_BANNER_URL",
  "PROFILE_BANNER_MODE",
  "PROFILE_BANNER_COLOR",
  "PROFILE_BACKGROUND_URL",
  "PROFILE_BACKGROUND_MODE",
  "PROFILE_BACKGROUND_COLOR",
] as const satisfies readonly ConfigKey[];
const VISUAL_AVATAR_KEYS = [
  "PROFILE_AVATAR_BG",
  "PROFILE_DECORATION",
  "PROFILE_AVATAR_POSITION_X",
  "PROFILE_AVATAR_POSITION_Y",
  "PROFILE_AVATAR_SCALE",
  "PROFILE_BADGE_BG",
  "PROFILE_BADGE_ORDER",
  "PROFILE_BADGE_WRAP",
  "PROFILE_IMAGE_HISTORY",
  "PROFILE_BANNER_HISTORY",
  "PROFILE_BACKGROUND_HISTORY",
] as const satisfies readonly ConfigKey[];

/**
 * The profile extras, published to other users (EXTRAS_KEYS in
 * features/profile/extras/extras.ts, where the rules about them are).
 */
export const PROFILE_PUB_KEYS = [
  "PROFILE_PUB_ENABLED",
  "PROFILE_PUB_BIO",
  "PROFILE_PUB_STATUS_EMOJI",
  "PROFILE_PUB_STATUS_TEXT",
  "PROFILE_PUB_PRONOUNS",
  "PROFILE_PUB_FLAIR",
  "PROFILE_PUB_GREETING",
  "PROFILE_PUB_LINK_GITHUB",
  "PROFILE_PUB_LINK_GITLAB",
  "PROFILE_PUB_LINK_LINKEDIN",
  "PROFILE_PUB_LINK_WEBSITE",
  "PROFILE_PUB_LINK_DISCORD",
  "PROFILE_PUB_NAME_STYLE",
  "PROFILE_PUB_NAME_COLOR",
  "PROFILE_PUB_NAME_COLOR_2",
  "PROFILE_PUB_NAME_FONT",
  "PROFILE_PUB_FRAME",
  "PROFILE_PUB_FRAME_COLOR",
  "PROFILE_PUB_FRAME_COLOR_2",
  "PROFILE_PUB_LEVEL_STYLE",
  "PROFILE_PUB_LEVEL_COLOR",
  "PROFILE_PUB_LEVEL_COLOR_2",
  "PROFILE_PUB_BANNER_GRADIENT",
  "PROFILE_PUB_BANNER_DIM",
  "PROFILE_PUB_BANNER_BLUR",
  "PROFILE_PUB_CARD_GLOW",
  "PROFILE_PUB_EFFECT",
  "PROFILE_PUB_EFFECT_INTENSITY",
  "PROFILE_PUB_EFFECT_TINT",
  "PROFILE_PUB_EFFECT_COLOR",
] as const satisfies readonly ConfigKey[];

/**
 * The lists joined in order. A call marked pure, not an array literal with
 * spreads: the bundler keeps such a literal in every bundle that imports this
 * module, even one that never reads the list (it cost background.js 1.3 KB
 * of its 14).
 */
const join = (...lists: readonly (readonly ConfigKey[])[]): ConfigKey[] => lists.flat();

/**
 * Uploaded by syncToCloud() and the only keys a pull writes back
 * (takeFromCloud() in features/account). A key left out never leaves this device.
 */
export const CLOUD_SYNC_KEYS: ConfigKey[] = /* @__PURE__ */ join(
  [
    "ACTIVE_SCRIPTS",
    "BETTER_INTRA_THEME",
    "DISABLE_ANIMATIONS",
    "LOGTIME_GOAL_HOURS",
    "LOGTIME_SHOW_AVERAGE",
    "LOGTIME_SHOW_GOAL",
    "LOGTIME_SHOW_RECORDS",
    "LOGTIME_SHOW_TACOS",
    "LOGTIME_EMOJI",
    "LOGTIME_EMOJI_DIVISOR",
    "LOGTIME_EMOJI_RATE",
    "LOGTIME_MAX_EARNINGS",
    "LOGTIME_SHOW_DAYS_MODE",
    "LOGTIME_CALENDAR_COLOR",
    "LOGTIME_LABELS_COLOR",
    "LOGTIME_RAINBOW_PALETTE",
    "LOGTIME_CALENDAR_VIEW",
    "CLUSTERS_SHOW_MARKERS",
    "CLUSTERS_DEFAULT_ID",
    "CLUSTERS_OPEN_NEW_TAB",
    "PROFILE_EVENT_TYPE_FILTER",
    "CLUSTERS_CAMPUS",
  ],
  VISUAL_IMAGE_KEYS,
  [
    "PROFILE_CARD_ORDER",
    "PROFILE_USE_CUSTOM_COLOR",
    "PROFILE_THEME_PRESET",
    "PROFILE_SHOW_MARKS",
    "PROFILE_SHOW_ROULETTE",
    "PROFILE_SHOW_ROULETTE_HISTORY",
    "PROFILE_SHOW_CAMPUS",
    "PROFILE_SHOW_BLACKHOLE",
    "PROFILE_DEADLINE_CARD",
    "PROFILE_DEADLINE_COUNTDOWN",
    "PROFILE_SHOW_EVENT_ATTENDEES",
    "PROFILE_MARKS_SORT_ORDER",
    "PROFILE_PROJECTS_SORT",
    "PROFILE_MARKS_SHOW_REAL_DATE",
    "PROFILE_SHOW_ACHIEVEMENTS",
    "PROFILE_SHOW_EVALUATIONS",
    "PROFILE_USE_MODERN_INFO_CARD",
    "PROFILE_LEVEL_NO_PADDING",
  ],
  VISUAL_AVATAR_KEYS,
  [
    "SHORTCUTS_LINKS",
    "SHORTCUTS_HIDE_IMPORTANT_LINKS",
    "SHORTCUTS_ALIGNMENT",
    "FRIENDS_LIST",
    "FRIENDS_SORT_MODE",
    "FRIENDS_SORT_DIR",
    "FRIENDS_ONLINE_ONLY",
    "SHOW_FRIENDS_WIDGET",
    "SHOW_CUSTOM_AVATARS_IN_FRIENDS",
    "CALENDAR_SYNC_TOKEN",
    "CALENDAR_EVENTS_HASH",
    "CALENDAR_ALL_CAMPUS_EVENTS",
    "CALENDAR_EVALUATIONS",
    "CALENDAR_SHOW_TIG",
    "ADVANCED_OPEN_LINKS_NEW_TAB",
    "EASTER_EGGS_ENABLED",
    "UI_LANGUAGE",
    "PERF_DEFER_OFFSCREEN",
    "PERF_LAZY_IMAGES",
    "PERF_PAUSE_HIDDEN",
    "PERF_PRECONNECT",
    "TRACKER_MODE",
    "PROJECT_PAGE_HELPERS",
    "CUSTOM_ACCENT_ENABLED",
    "CUSTOM_ACCENT_COLOR",
    "CUSTOM_FONT",
    "CUSTOM_FONT_FAMILY",
    "CUSTOM_FONT_SCALE",
    "CUSTOM_RADIUS",
    "CUSTOM_CSS",
    "CUSTOM_THEME_ENABLED",
    "CUSTOM_THEME_BG",
    "CUSTOM_THEME_CARD",
    "CUSTOM_THEME_TEXT",
    "CUSTOM_PAGE_BG_URL",
    "CUSTOM_PAGE_BG_DIM",
    "CUSTOM_CARD_OPACITY",
    "CUSTOM_AVATAR_SHAPE",
    "CUSTOM_PAGE_BG_PRESET",
    "CUSTOM_CARD_STYLE",
    "CUSTOM_SCROLLBAR",
    "CUSTOM_ACCENT_GRADIENT",
    "CUSTOM_ACCENT_COLOR_2",
    "CUSTOM_BG_ANIMATE",
    "CUSTOM_DENSITY",
    "CUSTOM_HIDE_FOOTER",
    "CUSTOM_CARD_BORDER_MODE",
    "CUSTOM_CARD_BORDER_COLOR",
    "CUSTOM_CARD_BORDER_WIDTH",
    "CUSTOM_CARD_GLOW",
    "CUSTOM_CARD_TITLE_MODE",
    "CUSTOM_CARD_TITLE_COLOR",
    "CUSTOM_CARDS",
    "CUSTOM_PRESETS",
    "CUSTOM_SHARE_LOOK",
    "CUSTOM_SHOW_OTHERS_LOOK",
    "PROFILE_SHOW_OTHERS_IMAGES",
  ],
  PROFILE_PUB_KEYS,
  [
    "PROFILE_SHOW_OTHERS_EXTRAS",
  ],
);

/**
 * The profile look (avatar, banner, background and their histories): the part
 * of the cloud copy the profile editor restores when it opens.
 */
export const VISUAL_CLOUD_KEYS: ConfigKey[] = /* @__PURE__ */ join(VISUAL_IMAGE_KEYS, VISUAL_AVATAR_KEYS);

/**
 * Settings that stay on this device on purpose. Every key of CONFIG_DEFAULT is
 * either here or in CLOUD_SYNC_KEYS (tests/config.test.ts checks it), so a new
 * setting cannot be left out of the cloud copy by accident.
 */
export const LOCAL_ONLY_KEYS: ConfigKey[] = [
  // the session itself, never copied between devices
  "CLOUD_TOKEN",
  "CLOUD_LOGIN",
  "CLOUD_AUTH_FAILED",
  "LAST_CLOUD_SYNC",
  // what this browser knows of the cloud copy, and what it still has to
  // publish: another browser has its own
  "CLOUD_SETTINGS_REV",
  "LOOK_PUBLISH_PENDING",
  "ACCOUNT",
  // Manual/Auto push is a policy of this device: a pull from another device
  // used to flip it silently
  "CLOUD_SYNC_ENABLED",
  // caches and per-browser progress
  "FRIENDS_DATA_CACHE",
  "EGGS_FOUND",
  "SUBJECT_TRACKER_STATE",
  // typed in by hand on this browser; only the calendar feed carries them
  "CALENDAR_TIGS",
  // consent given on this browser
  "SUBJECT_TRACKER_ENABLED",
  "SUBJECT_TRACKER_SEND_DATA",
  "SIGNIN_DISCLOSURE_ACCEPTED",
];
