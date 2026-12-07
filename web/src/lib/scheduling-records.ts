import type { DepartmentTableProvenance } from "./source-provenance";
import type { PreferredTimeWindow } from "./instructor-time-preferences";
import type { PlanDifference, PlanStatus } from "./plan";

export interface InstructorRecord {
  id: string;
  name: string;
  email: string | null;
  preferredRoomIds: string[];
  preferredBuilding: string | null;
  preferredTimeWindows?: PreferredTimeWindow[];
  requiredFeatures: string[];
  notes: string | null;
  uncStartDate?: string | null;
  affiliationSource?: string | null;
  affiliationConfirmedAt?: string | null;
  affiliationConfirmedBy?: string | null;
}

export interface RoomRecord {
  id: string;
  name: string;
  building: string | null;
  category: string | null;
  capacity: number;
  features: string[];
  location: string | null;
}

export interface RoomStatistics {
  generatedAt: string;
  totalRooms: number;
  buildings: { building: string; rooms: number; classrooms: number; recordedSeats: number; minSeats: number; maxSeats: number; missingFeatures: number; missingLocation: number }[];
  rooms: RoomRecord[];
  note: string;
}

export interface CourseSearchResult {
  query: string;
  detailScope?: "public";
  term: string | null;
  total: number;
  truncated: boolean;
  courses: {
    id: string; term: string; classNumber: string | null; code: string; section: string; title: string;
    instructor: string | null; instructorId: string | null; enrollment: number;
    aliases: { term: string; classNumber: string | null; code: string; section: string; source: string }[];
    meetings: { room: string | null; days: string[]; startMinute: number; endMinute: number; from: string; to: string; source: string; exactDates: number; sourceImport?: DepartmentTableProvenance | null;
      campusRoom?: string | null; planStatus?: PlanStatus; liveComparison?: "unrecorded" | "matches" | "differs"; liveDifferences?: PlanDifference[] }[];
  }[];
}
