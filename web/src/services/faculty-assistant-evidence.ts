import type { ConflictEvidenceSide, ConflictReview } from "@/lib/conflict-evidence";
import type { RoomAvailabilityEvidence } from "@/lib/room-availability";
import type { CourseSearchResult } from "@/lib/scheduling-records";
import { courseLabel } from "./labels";

const otherClass = "Another scheduled class";
const reservation = "Recorded reservation";

/** A visible calendar title is not necessarily suitable for disclosure in a faculty reply. */
export function facultyRoomAvailability(evidence: RoomAvailabilityEvidence): RoomAvailabilityEvidence {
  return {
    ...evidence,
    source: { ...evidence.source, name: "UNC 25Live", sha256: null, url: null },
    room: { ...evidence.room, sourceName: null, sourceSpaceId: null },
    conflicts: evidence.conflicts.map(({ date, startMinute, endMinute, eventStartMinute, eventEndMinute, visibility }, index) => ({
      date, startMinute, endMinute, eventStartMinute, eventEndMinute,
      visibility: visibility === "private" ? "private" : "unknown",
      id: `redacted-${index + 1}`,
      label: visibility === "private" ? "Private reservation" : "Undisclosed reservation",
      status: null,
      reference: null,
    })),
  };
}

/** Preserve the chosen course and when the room is blocked. No external event identifiers leave this boundary. */
export function facultyConflictReview(review: ConflictReview, selected?: CourseSearchResult["courses"][number]): ConflictReview {
  return {
    ...review,
    detailScope: "public",
    items: review.items.map((item, index) => {
      const id = `conflict-${index + 1}`;
      const [first, second] = item.sides;
      const sameRoom = first.roomId !== null && first.roomId === second.roomId;
      const project = (side: ConflictEvidenceSide, position: 1 | 2): ConflictEvidenceSide => {
        const requested = selected && side.kind === "course" && side.term === selected.term &&
          side.classNumber === selected.classNumber && side.label === courseLabel(selected);
        return {
          id: `${id}-block-${position}`,
          label: requested ? courseLabel(selected) : side.kind === "course" ? otherClass : reservation,
          kind: side.kind,
          source: side.source,
          externalId: null,
          roomId: side.roomId === null ? null : `${id}-room-${sameRoom ? 1 : position}`,
          roomName: side.roomName,
          startMinute: side.startMinute,
          endMinute: side.endMinute,
          term: requested ? selected.term : null,
          classNumber: requested ? selected.classNumber : null,
        };
      };
      return { ...item, id, sides: [project(first, 1), project(second, 2)] };
    }),
  };
}

export function facultyBlockLabel(label: string, language: "en" | "zh"): string {
  if (language === "en") return label;
  if (label === otherClass) return "另一门已排课程";
  if (label === reservation) return "已记录的预约";
  return label;
}

/** Course facts stay usable, but account-linked instructor data and internal source metadata stay with staff. */
export function facultyCourseSearch(result: CourseSearchResult): CourseSearchResult {
  if (!result.courses.length) return result;
  return {
    ...result,
    detailScope: "public",
    courses: result.courses.map(({ id, term, classNumber, code, section, title, enrollment, aliases, meetings }) => ({
      id, term, classNumber, code, section, title, enrollment, aliases,
      instructor: null,
      instructorId: null,
      meetings: meetings.map(({ room, days, startMinute, endMinute, from, to, source, exactDates, campusRoom }) => ({
        room, days, startMinute, endMinute, from, to, source, exactDates,
        ...(campusRoom ? { campusRoom } : {}),
      })),
    })),
  };
}
