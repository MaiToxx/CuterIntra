import { describe, it, expect, beforeEach } from "vitest";
import { dialogFrameClass } from "../src/core/dom/dialog-frame";

describe("dialogFrameClass", () => {
  beforeEach(() => {
    document.getElementById("ft-dialog-frame-style")?.remove();
  });

  it("adds one stylesheet to the page, whatever the number of dialogs", () => {
    dialogFrameClass();
    dialogFrameClass(true);
    const sheets = document.querySelectorAll("#ft-dialog-frame-style");
    expect(sheets).toHaveLength(1);
    expect(sheets[0].textContent).toContain("dialog.ft-dialog-frame::backdrop");
    expect(sheets[0].textContent).toContain("background: transparent");
  });

  it("gives the cluster map the darker backdrop", () => {
    expect(dialogFrameClass()).toBe("ft-dialog-frame");
    expect(dialogFrameClass(true)).toBe("ft-dialog-frame ft-dialog-frame-darker");
  });

  it("no dialog of ours keeps a Tailwind class the page has no sheet for", async () => {
    const files = import.meta.glob("../src/**/*.ts", { query: "?raw", import: "default", eager: true });
    const offenders = Object.entries(files)
      .filter(([path, src]) => !path.endsWith("dialog-frame.ts") && /backdrop:bg-|className: "bg-transparent/.test(src as string))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
