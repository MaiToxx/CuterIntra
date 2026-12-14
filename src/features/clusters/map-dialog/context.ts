import type { OccupancyEntry, ActiveSortMode } from "./render";
import type { SeatPos } from "./crop";
import { getSvgSlug } from "./cache";
import type { ExitConfig } from "../../campus/campus.ts";
import { t } from "../../../core/i18n/i18n.ts";

export type {
  ExitConfig,
  ExitSign,
  ExitArrowDir,
} from "../../campus/campus.ts";

export interface ClusterInfo {
  id: string;
  name: string;
  svg?: string;
}

import { WORKER_URL as BASE_WORKER_URL } from "../../../core/worker.ts";
export const WORKER_URL = BASE_WORKER_URL;
export const CLUSTERS_JSON_URL = "https://meta.intra.42.fr/clusters.json";
export const POLL_INTERVAL = 60_000;
export const SEAT_TARGET_PX = 60;

/**
 * Who the Active tab lists: everyone connected, the people on a seat, the
 * people on Wi-Fi, or the viewer's friends. In the order of the buttons.
 */
export const ACTIVE_FILTERS = ["all", "seats", "wifi", "friends"] as const;
export type ActiveFilter = (typeof ACTIVE_FILTERS)[number];

export interface DialogTabsState {
  wired: WeakSet<Element>;
  overflowing: boolean;
  resizeObserver: ResizeObserver | null;
}

/**
 * Kept for the shape of DialogState. The poll, the clock and the countdown
 * now run through tickWhileVisible() (core/dom/dom-wait.ts), whose stop
 * functions live in map-dialog.ts and occupancy.ts: these handles stay null.
 */
export interface DialogTimers {
  poll: ReturnType<typeof setInterval> | null;
  clock: ReturnType<typeof setInterval> | null;
  countdown: ReturnType<typeof setInterval> | null;
}

export interface DialogState {
  shadow: ShadowRoot;
  dialog: HTMLDialogElement;
  tabsState: DialogTabsState;
  timers: DialogTimers;

  campusOptions: { id: string; name: string; timezone?: string }[];
  activeCampusId: string;
  detectedCampus: string;
  currentTheme: string;

  clusters: ClusterInfo[];
  activeCluster: ClusterInfo;
  defaultId: string;
  campusExits: ExitConfig | null;

  zoomLevel: number;
  defaultZoomLevel: number;
  showMarkers: boolean;

  seatPosCache: Map<string, Map<string, SeatPos>>;
  svgViewBoxes: Map<string, { w: number; h: number }>;
  parsedDocs: Map<string, Document>;
  loadId: number;
  retryCount: number;
  lastUpdated: number;

  occupancyCache: Map<string, OccupancyEntry> | null;
  wifiUsers: OccupancyEntry[];
  seatedUsers: OccupancyEntry[];
  activeUsers: OccupancyEntry[];
  flashingSeat: string | null;

  activeSortMode: ActiveSortMode;
  activeNameDir: "asc" | "desc";
  activeSinceDir: "asc" | "desc";
  activeFilter: ActiveFilter;
  /**
   * The Active tab's search box, applied on top of the filter; empty or
   * unset, the list shows everyone the filter keeps.
   */
  activeQuery?: string;
}

export const keyOf = (campusId: string, clusterId: string) =>
  `${campusId}:${clusterId}`;

export function clusterLabel(c: ClusterInfo): string {
  // The Active tab is not a cluster of the Intra: its name is a word.
  if (c.id === "active") return t("Active").toUpperCase();
  return (
    c.name.trim() ||
    (c.svg ? getSvgSlug(c.svg) : "") ||
    `Cluster ${c.id}`
  ).toUpperCase();
}
