-- Historical observations have no foreign keys to present-day course, room or instructor records.
CREATE TYPE "HistoricalEvidenceKind" AS ENUM ('published_course_schedule', 'historical_planning_draft');
CREATE TYPE "HistoricalEvidenceReviewStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');
CREATE TABLE "HistoricalCourseEvidence" (
    "id" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "courseCode" TEXT,
    "courseAliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "courseCodeRaw" TEXT,
    "section" TEXT NOT NULL,
    "classNumber" TEXT,
    "title" TEXT NOT NULL,
    "instructorName" TEXT,
    "instructorNameNormalized" TEXT,
    "roomRaw" TEXT,
    "roomName" TEXT,
    "scheduleRaw" TEXT,
    "notes" TEXT,
    "evidenceKind" "HistoricalEvidenceKind" NOT NULL,
    "reviewStatus" "HistoricalEvidenceReviewStatus" NOT NULL DEFAULT 'PENDING',
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "sourceRow" INTEGER NOT NULL,
    "retrievedAt" TIMESTAMP(3) NOT NULL,
    "rawEvidence" JSONB NOT NULL,
    "importedBy" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    CONSTRAINT "HistoricalCourseEvidence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HistoricalCourseEvidence_sourceUrl_sourceHash_sourceRow_key" ON "HistoricalCourseEvidence"("sourceUrl", "sourceHash", "sourceRow");
CREATE INDEX "HistoricalCourseEvidence_term_courseCode_idx" ON "HistoricalCourseEvidence"("term", "courseCode");
CREATE INDEX "HistoricalCourseEvidence_instructorNameNormalized_term_idx" ON "HistoricalCourseEvidence"("instructorNameNormalized", "term");
CREATE INDEX "HistoricalCourseEvidence_reviewStatus_idx" ON "HistoricalCourseEvidence"("reviewStatus");
