/** The current planner term is a visible starting scope, never hidden authority. */
export function workspaceTermPrefix(term: string | undefined): string {
  return term && /^\d{4}(SP|SU|FA|S1|S2)$/u.test(term) ? `Workspace term: ${term}.\n` : "";
}

export function withWorkspaceTerm(message: string, term: string | undefined, hasHistory = false): string {
  const request = message.trim();
  // Follow-ups inherit their actual conversation. An explicit user term takes precedence over the page.
  const explicitTerm = /\b\d{4}\s*(?:SP|SU|FA|S1|S2)\b|\b(?:spring|fall|autumn|summer(?:\s+[I12]+)?)\s*\d{4}\b|\b\d{4}\s*(?:spring|fall|autumn|summer)\b|\d{4}\s*年?\s*(?:春|夏|秋)(?:季|学期)?/iu.test(request);
  return request && !hasHistory && !explicitTerm ? `${workspaceTermPrefix(term)}${request}` : request;
}

export type StarterCourse = { code: string; section: string; term: string; hasConflict: boolean };

type StarterPrompt =
  | { action: "chat" | "conflicts" | "rooms"; text: string }
  | { action: "search" | "course-conflict"; text: string; query: string; term: string };

/** Suggest one action from already loaded records and the tools available to this account. */
export function agentStarterPrompt(mode: "model" | "tools", course?: StarterCourse, planningTerm?: string, canRequestReview = false): StarterPrompt {
  if (mode === "model" && planningTerm && workspaceTermPrefix(planningTerm)) {
    return { action: "chat", text: `Draft a balanced room plan for ${planningTerm}. Keep class times.` };
  }
  if (course) {
    const section = `${course.code}-${course.section}`;
    if (course.hasConflict && mode === "model") {
      return { action: "chat", text: `Explain ${section}'s room conflict in ${course.term}. Find same-time rooms.` };
    }
    if (course.hasConflict && canRequestReview && /^\d{1,4}$/u.test(course.section)) {
      return { action: "course-conflict", text: `Check ${section}'s room conflict in ${course.term}.`, query: section, term: course.term };
    }
    if (course.hasConflict) return { action: "conflicts", text: "Review recorded room conflicts." };
    const text = `Where and when is ${section} in ${course.term}?`;
    if (mode === "model") return { action: "chat", text };
    return { action: "search", text, query: /^\d{1,4}$/u.test(course.section) ? section : course.code, term: course.term };
  }
  return { action: "rooms", text: "Show recorded room capacities and equipment." };
}
