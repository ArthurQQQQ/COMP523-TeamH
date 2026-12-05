import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AgentAssistant from "./AgentAssistant";

describe("Agent query and planning UI permissions", () => {
  it("gives Faculty a query composer without allocation or CSV controls", () => {
    const html = renderToStaticMarkup(createElement(AgentAssistant, { canEdit: false, canUseAgent: true, canPlan: false }));
    expect(html).toContain('aria-label="Your request"');
    expect(html).toContain('value="search"');
    expect(html).toContain('value="history"');
    expect(html).not.toContain('value="plan"');
    expect(html).not.toContain('aria-label="Plan rooms"');
    expect(html).not.toContain('aria-label="Add course requests"');
    expect(html).not.toContain("Import new courses from CSV");
  });
  it("keeps staff planning and CSV controls available", () => {
    const html = renderToStaticMarkup(createElement(AgentAssistant, { canEdit: true }));
    expect(html).toContain('value="plan"');
    expect(html).toContain('aria-label="Plan rooms"');
    expect(html).toContain('aria-label="Add course requests"');
  });
  it("does not render a composer for an account without Agent access", () => {
    const html = renderToStaticMarkup(createElement(AgentAssistant, { canEdit: false, canUseAgent: false, canPlan: false }));
    expect(html).not.toContain('aria-label="Your request"');
    expect(html).not.toContain('value="plan"');
  });
});
