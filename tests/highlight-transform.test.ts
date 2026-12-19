/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://meta.intra.42.fr/clusters?seat=e1r1p1" }
 *
 * A highlighted seat is scaled in its own coordinates. The highlight used to
 * replace a rotated seat's own transform, and clearing it removed that
 * transform for good: the seat stayed unrotated until a reload.
 */
import { describe, it, expect, vi } from "vitest";

describe("seat highlight", () => {
  it("keeps the seat's own transform, and puts it back when cleared", async () => {
    document.body.innerHTML =
      '<svg><rect id="e1r1p1" x="0" y="0" width="20" height="20" transform="rotate(90 10 10)"/></svg>';
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    const { highlightSeatFromURL } = await import("../src/features/profile/layout/highlight.ts");
    const seat = document.getElementById("e1r1p1")!;
    await vi.waitFor(() => expect(seat.getAttribute("data-highlighted")).toBe("true"));
    expect(seat.getAttribute("transform")).toMatch(/^rotate\(90 10 10\) translate\(/);

    window.history.replaceState({}, "", "/clusters");
    highlightSeatFromURL();
    expect(seat.getAttribute("transform")).toBe("rotate(90 10 10)");
    expect(seat.hasAttribute("data-highlighted")).toBe(false);
    vi.unstubAllGlobals();
  });
});
