import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import WorkspaceShell from "./WorkspaceShell";

const props = {
  calendar: "CALENDAR_CONTENT", semester: "STAFF_PLAN_SENTINEL", courses: "ACCOUNT_CONTENT",
  assistant: "ASSISTANT_CONTENT", account: "ACCOUNT_MENU", sources: "SOURCE_DETAILS",
  roomCount: 13, courseCount: 17, unassignedCount: 0, demo: true,
};

describe("role-specific workspace rendering", () => {
  it("does not serialize planning controls into a faculty workspace", () => {
    const html = renderToStaticMarkup(createElement(WorkspaceShell, { ...props, role: "FACULTY", canPlan: false, canUseAgent: true }));
    expect(html).toContain('aria-label="Calendar"');
    expect(html).toContain('aria-label="Assistant"');
    expect(html).toContain("My account");
    expect(html).not.toContain('aria-label="Plan"');
    expect(html).not.toContain("STAFF_PLAN_SENTINEL");
    expect(html).not.toContain("Annual CSV, preferences, history");
  });

  it("does not serialize agent or account tools into a viewer workspace", () => {
    const html = renderToStaticMarkup(createElement(WorkspaceShell, { ...props, role: "VIEWER", canPlan: false, canUseAgent: false }));
    expect(html).toContain("CALENDAR_CONTENT");
    expect(html).not.toContain("STAFF_PLAN_SENTINEL");
    expect(html).not.toContain("ASSISTANT_CONTENT");
    expect(html).not.toContain("ACCOUNT_CONTENT");
    expect(html).not.toContain('aria-label="Assistant"');
    expect(html).not.toContain('aria-label="Plan"');
  });

  it("preserves scheduling and administration surfaces for staff", () => {
    const html = renderToStaticMarkup(createElement(WorkspaceShell, { ...props, role: "ADMIN", canPlan: true, canUseAgent: true }));
    expect(html).toContain('aria-label="Plan"');
    expect(html).toContain("STAFF_PLAN_SENTINEL");
    expect(html).toContain("Administration");
    expect(html).toContain("ACCOUNT_CONTENT");
    expect(html).toContain("ASSISTANT_CONTENT");
  });
});
