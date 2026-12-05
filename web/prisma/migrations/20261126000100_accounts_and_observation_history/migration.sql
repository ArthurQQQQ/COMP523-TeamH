-- CreateEnum
CREATE TYPE "WorkspaceRole" AS ENUM ('VIEWER', 'FACULTY', 'SCHEDULER', 'ADMIN');

-- AlterTable
ALTER TABLE "InstructorProfile" ADD COLUMN     "affiliationConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "affiliationConfirmedBy" TEXT,
ADD COLUMN     "affiliationSource" TEXT,
ADD COLUMN     "uncStartDate" DATE;

-- AlterTable
ALTER TABLE "AssignmentHistory" ADD COLUMN     "courseCode" TEXT,
ADD COLUMN     "courseTopic" TEXT,
ADD COLUMN     "evidenceSource" TEXT,
ADD COLUMN     "verified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedBy" TEXT;

-- CreateTable
CREATE TABLE "WorkspaceUnit" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "school" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailAccessGrant" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "WorkspaceRole" NOT NULL,
    "unitId" TEXT,
    "instructorId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "provider" TEXT,
    "providerSubject" TEXT,
    "providerTenantId" TEXT,
    "firstSignedInAt" TIMESTAMP(3),
    "lastSignedInAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessAudit" (
    "id" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetEmail" TEXT,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomEvaluation" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "instructorId" TEXT,
    "term" TEXT,
    "observedOn" DATE NOT NULL,
    "overall" INTEGER NOT NULL,
    "equipment" INTEGER,
    "acoustics" INTEGER,
    "layout" INTEGER,
    "accessibility" INTEGER,
    "comment" TEXT,
    "source" TEXT NOT NULL,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "recordedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersedesId" TEXT,

    CONSTRAINT "RoomEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailAccessGrant_email_key" ON "EmailAccessGrant"("email");

-- CreateIndex
CREATE UNIQUE INDEX "EmailAccessGrant_provider_providerSubject_providerTenantId_key" ON "EmailAccessGrant"("provider", "providerSubject", "providerTenantId");

-- CreateIndex
CREATE UNIQUE INDEX "RoomEvaluation_supersedesId_key" ON "RoomEvaluation"("supersedesId");

-- CreateIndex
CREATE INDEX "RoomEvaluation_roomId_observedOn_idx" ON "RoomEvaluation"("roomId", "observedOn");

-- AddForeignKey
ALTER TABLE "EmailAccessGrant" ADD CONSTRAINT "EmailAccessGrant_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "WorkspaceUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailAccessGrant" ADD CONSTRAINT "EmailAccessGrant_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "InstructorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomEvaluation" ADD CONSTRAINT "RoomEvaluation_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomEvaluation" ADD CONSTRAINT "RoomEvaluation_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "InstructorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomEvaluation" ADD CONSTRAINT "RoomEvaluation_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "RoomEvaluation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep imported/administrative observations within the same range as API validation.
ALTER TABLE "RoomEvaluation" ADD CONSTRAINT "RoomEvaluation_rating_range" CHECK (
  "overall" BETWEEN 1 AND 5 AND
  ("equipment" IS NULL OR "equipment" BETWEEN 1 AND 5) AND
  ("acoustics" IS NULL OR "acoustics" BETWEEN 1 AND 5) AND
  ("layout" IS NULL OR "layout" BETWEEN 1 AND 5) AND
  ("accessibility" IS NULL OR "accessibility" BETWEEN 1 AND 5)
);
ALTER TABLE "RoomEvaluation" ADD CONSTRAINT "RoomEvaluation_source_required" CHECK (length(trim("source")) > 0);

