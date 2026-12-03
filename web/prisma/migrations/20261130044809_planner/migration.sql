-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CHANGE_REQUESTED', 'IN_25LIVE');

-- AlterTable
ALTER TABLE "Meeting" ADD COLUMN     "live" JSONB,
ADD COLUMN     "planNote" TEXT,
ADD COLUMN     "planStatus" "PlanStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "requestedAt" TIMESTAMP(3);

-- Meetings imported from 25Live and not edited here match 25Live: record that version.
UPDATE "Meeting" m SET
  "planStatus" = 'IN_25LIVE',
  "live" = jsonb_build_object(
    'roomName', (SELECT r."name" FROM "Room" r WHERE r."id" = m."roomId"),
    'days', to_jsonb(m."days"),
    'startMinute', m."startMinute",
    'endMinute', m."endMinute",
    'startDate', to_char(m."startDate", 'YYYY-MM-DD'),
    'endDate', to_char(m."endDate", 'YYYY-MM-DD'))
WHERE m."source" = 'TWENTYFIVE_LIVE';

-- 25Live meetings already edited here: their 25Live version is filled in by the next import.
UPDATE "Meeting" SET "planStatus" = 'CONFIRMED' WHERE "source" = 'LOCAL' AND "externalId" IS NOT NULL;
