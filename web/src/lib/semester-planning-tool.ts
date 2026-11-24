/** Provider-neutral tool description. Execution still uses the signed-in administrator's session. */
export const SEMESTER_PLANNING_TOOL = {
  name: "preview_semester_plan",
  description: "Propose rooms for up to 100 recurring course requests against the stored schedule. Returns a draft with reasons, conflicts and source warnings. Does not check live 25Live availability, create bookings, or change calendars.",
  method: "POST",
  path: "/api/planning/semester",
  readOnly: true,
  requiresAdmin: true,
  timeZone: "America/New_York",
  parameters: {
    type: "object",
    properties: {
      csv: {
        type: "string",
        maxLength: 100_000,
        description: "CSV with id,title,enrollment,days,start,end,startDate,endDate and optional preferredBuilding, excludedDates, term, classNumber, instructorId, preferredRoomIds and requiredFeatures. Pipe-separate room IDs and required features. Class Number must be scoped by term. Use pipe-separated YYYY-MM-DD dates in excludedDates to skip specific course meetings. The date range is inclusive and times are local to America/New_York. Each row is a new planning request.",
      },
    },
    required: ["csv"],
    additionalProperties: false,
  },
} as const;
