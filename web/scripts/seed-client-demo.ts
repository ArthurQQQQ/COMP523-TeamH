import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { prisma } from "../src/lib/prisma";
import { pullReservationsFromCalendar } from "../src/services/google-calendar-sync";
import { importFrom25Live } from "../src/services/twentyfive-live-import";
import { clientDemoEnvironment } from "./demo-db.mjs";

async function seed() {
  const environment = clientDemoEnvironment();
  if (!Object.entries(environment).every(([name, value]) => process.env[name] === value)) {
    throw new Error("Run this seed with npm run setup or npm run demo:reset.");
  }
  // Only an empty workspace may receive a setup receipt for destructive demo reset. Also
  // check records that can exist independently of a schedule or a room.
  const select = { id: true } as const;
  const existing = await Promise.all([
    prisma.room.findFirst({ select }), prisma.course.findFirst({ select }), prisma.instructorProfile.findFirst({ select }),
    prisma.workspaceUnit.findFirst({ select }), prisma.emailAccessGrant.findFirst({ select }), prisma.accessAudit.findFirst({ select }),
    prisma.historicalCourseEvidence.findFirst({ select }), prisma.roomConflictCase.findFirst({ select }), prisma.syncRun.findFirst({ select }),
    prisma.changeLog.findFirst({ select }), prisma.samlTransientState.findFirst({ select: { key: true } }),
  ]);
  if (existing.some(Boolean)) {
    console.log("The demo database already contains workspace data. Kept the existing rows.");
    return;
  }
  const pulled = await pullReservationsFromCalendar();
  const imported = await importFrom25Live();
  await mkdir(environment.MOCK_DATA_DIR, { recursive: true });
  await writeFile(join(environment.MOCK_DATA_DIR, "seeded-by-setup"), "Created from the fictional fixtures by npm run setup.\n");
  console.log(`Seeded ${pulled.rooms.rooms.length} demo rooms, ${pulled.reservations} room reservations and ${imported.created.length} course meetings.`);
}

seed().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
