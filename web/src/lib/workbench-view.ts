export type WorkbenchView = "calendar" | "semester" | "courses" | "assistant";

export function shouldHandleWorkspaceClick(event: {
  button: number; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; defaultPrevented: boolean;
}): boolean {
  return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.defaultPrevented;
}

/** Preserve links shared from the original all-in-one page. */
export function workbenchView(hash: string): WorkbenchView {
  if (!hash) return "assistant";
  if (hash === "#semester-planning") return "semester";
  if (hash === "#courses") return "courses";
  if (hash === "#assistant") return "assistant";
  return "calendar";
}
