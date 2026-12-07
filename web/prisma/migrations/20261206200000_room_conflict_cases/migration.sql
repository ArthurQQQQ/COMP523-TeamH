CREATE TYPE "RoomConflictCaseStatus" AS ENUM ('OPEN', 'RESOLVED');

CREATE TABLE "RoomConflictCase" (
    "id" TEXT NOT NULL,
    "submissionKey" UUID NOT NULL,
    "submissionDigest" CHAR(64) NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "reportSubject" TEXT NOT NULL,
    "reportIssue" TEXT NOT NULL,
    "requestedAction" TEXT NOT NULL,
    "note" VARCHAR(240),
    "room" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "term" TEXT,
    "meetingId" TEXT,
    "preferredRoomId" TEXT,
    "status" "RoomConflictCaseStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    "resolutionNote" VARCHAR(240),

    CONSTRAINT "RoomConflictCase_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RoomConflictCase_requestedBy_submissionKey_key" ON "RoomConflictCase"("requestedBy", "submissionKey");
CREATE INDEX "RoomConflictCase_requestedBy_createdAt_idx" ON "RoomConflictCase"("requestedBy", "createdAt");
CREATE INDEX "RoomConflictCase_status_createdAt_idx" ON "RoomConflictCase"("status", "createdAt");
CREATE INDEX "RoomConflictCase_meetingId_status_idx" ON "RoomConflictCase"("meetingId", "status");

ALTER TABLE "RoomConflictCase" ADD CONSTRAINT "RoomConflictCase_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RoomConflictCase" ADD CONSTRAINT "RoomConflictCase_preferredRoomId_fkey" FOREIGN KEY ("preferredRoomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;
