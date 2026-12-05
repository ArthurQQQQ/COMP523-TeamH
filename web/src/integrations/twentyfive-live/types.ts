import type { OtherBuildingCourse } from "./export-file";

// Shapes are our best guess at 25Live's space/reservation data; adjust once we have real API access.

export interface TwentyFiveLiveSpace {
  space_id: number;
  space_name: string;
  formal_name?: string;
  building_name?: string;
  max_capacity: number;
}

export interface TwentyFiveLiveReservation {
  reservation_id: string;
  event_name: string;
  term_code: string;
  subject: string;
  catalog_number: string;
  section: string;
  class_number?: string;
  /** Cross-listed sections occupying this same teaching activity. */
  combined_sections?: { class_number: string; subject: string; catalog_number: string; section: string }[];
  title: string;
  instructor?: string;
  expected_head_count: number;
  space_id: number | null;
  meeting_pattern: { days: string; start_time: string; end_time: string };
  start_date: string;
  end_date: string;
  meeting_dates?: string[];
}

/** One date of a non-course booking (a meeting, workshop, exam…). */
export interface TwentyFiveLiveEvent {
  /** Stable per occurrence: the series, then "_YYYYMMDD". */
  external_id: string;
  space_id: number;
  name: string;
  description: string | null;
  organization: string | null;
  date: string;
  start_time: string;
  end_time: string;
}

export interface TwentyFiveLiveClient {
  mode: "mock" | "live" | "file";
  listSpaces(): Promise<TwentyFiveLiveSpace[]>;
  listReservations(termCode?: string): Promise<TwentyFiveLiveReservation[]>;
  /** Non-course bookings, when the source has them (the export file does; the mock doesn't). */
  listEvents?(): Promise<TwentyFiveLiveEvent[]>;
  /** Notes for the import report, such as rows that were left out. */
  notes?(): Promise<string[]>;
  /** Classes held outside Sitterson and Brooks, when the source has them (the export file does). */
  listOtherBuildingCourses?(): Promise<OtherBuildingCourse[]>;
}
