import { describe, expect, it } from "vitest";
import { shouldHandleWorkspaceClick, workbenchView } from "./workbench-view";

describe("workspace deep links", () => {
  it.each([
    ["", "assistant"], ["#workspace", "calendar"], ["#schedule", "calendar"],
    ["#semester-planning", "semester"], ["#courses", "courses"], ["#assistant", "assistant"],
    ["#unrecognized", "calendar"],
  ])("maps %s to the task surface %s", (hash, expected) => {
    expect(workbenchView(hash)).toBe(expected);
  });
});

describe("workspace browser link behavior", () => {
  const click = { button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, defaultPrevented: false };
  it("handles an ordinary primary click in the current workspace", () => expect(shouldHandleWorkspaceClick(click)).toBe(true));
  it.each(["altKey", "ctrlKey", "metaKey", "shiftKey"])("preserves the browser action when %s is held", (key) => {
    expect(shouldHandleWorkspaceClick({ ...click, [key]: true })).toBe(false);
  });
  it("does not handle a middle click", () => expect(shouldHandleWorkspaceClick({ ...click, button: 1 })).toBe(false));
  it("does not replace another handler's prevented action", () => expect(shouldHandleWorkspaceClick({ ...click, defaultPrevented: true })).toBe(false));
});
