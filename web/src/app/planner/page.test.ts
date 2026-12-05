import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const services = vi.hoisted(() => ({
  access: vi.fn<() => Promise<{ role: string } | null>>(),
  terms: vi.fn(async () => ["2027SP"]), rows: vi.fn(async () => []), rooms: vi.fn(async () => []),
}));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: services.access }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: { children?: React.ReactNode; href: string }) => createElement("a", props, children) }));
vi.mock("@/lib/prisma", () => ({ prisma: { room: { findMany: services.rooms } } }));
vi.mock("@/services/plan-rows", () => ({ loadPlanRows: services.rows }));
vi.mock("@/services/planner", () => ({ planTerms: services.terms }));
vi.mock("@/components/Planner", () => ({ default: ({ canEdit }: { canEdit: boolean }) => createElement("div", { "data-can-edit": String(canEdit) }) }));
vi.mock("@/components/AgentAssistant", () => ({ default: ({ canPlan, contextTerm }: { canPlan: boolean; contextTerm?: string }) => createElement("div", { "data-agent-can-plan": String(canPlan), "data-context-term": contextTerm }) }));
import PlannerPage from "./page";

beforeEach(() => { vi.clearAllMocks(); services.access.mockResolvedValue({ role: "SCHEDULER" }); });

describe("term planner workspace access", () => {
  it("redirects before any schedule data is read when the current grant is absent", async () => {
    services.access.mockResolvedValue(null);
    await expect(PlannerPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/");
    expect(services.terms).not.toHaveBeenCalled();
    expect(services.rows).not.toHaveBeenCalled();
    expect(services.rooms).not.toHaveBeenCalled();
  });
  it("lets a current scheduler edit the existing planner and scopes the adjacent Agent to its term", async () => {
    const html = renderToStaticMarkup(await PlannerPage({ searchParams: Promise.resolve({ term: "2027SP" }) }));
    expect(html).toContain('data-can-edit="true"');
    expect(html).toContain('data-agent-can-plan="true"');
    expect(html).toContain('data-context-term="2027SP"');
    expect(html).toContain('href="#term-planner-agent"');
  });
  it("keeps faculty planning read-only while retaining their Agent; viewers get no Agent", async () => {
    services.access.mockResolvedValue({ role: "FACULTY" });
    const faculty = renderToStaticMarkup(await PlannerPage({ searchParams: Promise.resolve({}) }));
    expect(faculty).toContain('data-can-edit="false"');
    expect(faculty).toContain('data-agent-can-plan="false"');
    services.access.mockResolvedValue({ role: "VIEWER" });
    const viewer = renderToStaticMarkup(await PlannerPage({ searchParams: Promise.resolve({}) }));
    expect(viewer).not.toContain('data-agent-can-plan');
  });
});
