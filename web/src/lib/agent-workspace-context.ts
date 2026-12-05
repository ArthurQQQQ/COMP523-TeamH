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
