/**
 * The seat on a profile opens the cluster map on a click; it was reachable
 * with the mouse only (no tab stop, no role, no key).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const openClusterDialog = vi.fn();
vi.mock("../src/features/clusters/map-dialog.ts", () => ({ openClusterDialog }));
vi.mock("../src/features/clusters/clusters.data.ts", () => ({
  CLUSTERS: [],
  ensureCampusData: vi.fn(async () => {}),
}));

const { handleProfileRedirect } = await import("../src/features/profile/layout/highlight.ts");

beforeEach(() => {
  document.body.replaceChildren();
  openClusterDialog.mockClear();
});

const seat = () => {
  const el = document.createElement("span");
  el.className = "value";
  el.textContent = "k0r1p2-x";
  document.body.append(el);
  return el;
};

describe("the seat label of a profile", () => {
  it("is a named tab stop announced as a button", async () => {
    const el = seat();
    await handleProfileRedirect();
    expect(el.getAttribute("role")).toBe("button");
    expect(el.tabIndex).toBe(0);
    expect(el.getAttribute("aria-label")).toBe("View k0r1p2-x on cluster map");
  });

  it("opens the cluster map on Enter and Space, not on other keys", async () => {
    const el = seat();
    await handleProfileRedirect();
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(openClusterDialog).not.toHaveBeenCalled();
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    expect(openClusterDialog).toHaveBeenCalledTimes(2);
    expect(openClusterDialog).toHaveBeenCalledWith({ seatId: "k0r1p2-x" });
  });
});
