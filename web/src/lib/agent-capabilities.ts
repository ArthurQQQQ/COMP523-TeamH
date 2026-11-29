/** Server-owned execution scope; never read this value from a request body. */
export type AgentCapability = "staff" | "faculty-read";
const facultyReadTools = new Set([
  "list_terms", "list_rooms", "room_statistics", "search_courses", "review_conflicts",
  "search_teaching_evidence", "query_room_availability", "ask_clarification",
]);
export function agentToolAllowed(capability: AgentCapability | undefined, tool: string): boolean {
  return capability !== "faculty-read" || facultyReadTools.has(tool);
}
