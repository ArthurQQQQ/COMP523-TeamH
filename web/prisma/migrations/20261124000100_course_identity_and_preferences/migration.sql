ALTER TABLE "Room" ADD COLUMN "features" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "location" TEXT;

ALTER TABLE "Course" ADD COLUMN "classNumber" TEXT,
ADD COLUMN "instructorId" TEXT;

ALTER TABLE "Meeting" ADD COLUMN "meetingDates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "excludedDates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "InstructorProfile" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT,
  "preferredRoomIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "preferredBuilding" TEXT,
  "requiredFeatures" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "notes" TEXT,
  CONSTRAINT "InstructorProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CourseSourceIdentity" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "meetingId" TEXT,
  "system" "ExternalSystem" NOT NULL,
  "externalId" TEXT NOT NULL,
  "term" TEXT NOT NULL,
  "classNumber" TEXT,
  "code" TEXT NOT NULL,
  "section" TEXT NOT NULL,
  CONSTRAINT "CourseSourceIdentity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssignmentHistory" (
  "id" TEXT NOT NULL,
  "instructorId" TEXT NOT NULL,
  "term" TEXT NOT NULL,
  "classNumber" TEXT,
  "courseLabel" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "preferenceSatisfied" BOOLEAN,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssignmentHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InstructorProfile_email_key" ON "InstructorProfile"("email");
CREATE UNIQUE INDEX "Course_term_classNumber_key" ON "Course"("term", "classNumber");
CREATE UNIQUE INDEX "CourseSourceIdentity_system_externalId_key" ON "CourseSourceIdentity"("system", "externalId");
CREATE INDEX "CourseSourceIdentity_term_classNumber_idx" ON "CourseSourceIdentity"("term", "classNumber");
CREATE INDEX "AssignmentHistory_instructorId_term_idx" ON "AssignmentHistory"("instructorId", "term");

ALTER TABLE "Course" ADD CONSTRAINT "Course_instructorId_fkey"
FOREIGN KEY ("instructorId") REFERENCES "InstructorProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseSourceIdentity" ADD CONSTRAINT "CourseSourceIdentity_courseId_fkey"
FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseSourceIdentity" ADD CONSTRAINT "CourseSourceIdentity_meetingId_fkey"
FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssignmentHistory" ADD CONSTRAINT "AssignmentHistory_instructorId_fkey"
FOREIGN KEY ("instructorId") REFERENCES "InstructorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssignmentHistory" ADD CONSTRAINT "AssignmentHistory_roomId_fkey"
FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
