ALTER TABLE "Room" ADD COLUMN "metadataOverrides" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "AssignmentHistory" ADD COLUMN "identityKey" TEXT;

CREATE UNIQUE INDEX "AssignmentHistory_instructorId_term_identityKey_key"
ON "AssignmentHistory"("instructorId", "term", "identityKey");
