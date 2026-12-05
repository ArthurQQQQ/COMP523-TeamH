import { PrismaClient } from "@prisma/client";

// Explicitly fictional, repeatable examples for the local Agent demonstration.
// This script neither resets the database nor writes to a calendar or source service.
const term = "2027SP";
const marker = "comp523-agent-example-v1";
const examples = [
  { suffix: "A", section: "901", classNumber: "01111", email: "fairness-a-chromium@example.invalid" },
  { suffix: "B", section: "902", classNumber: "02222", email: "fairness-b-chromium@example.invalid" },
] as const;

class FixtureError extends Error {}

function demoDatabase(): string {
  const value = process.env.COMP523_DEMO_DATABASE_URL;
  if (!value) throw new FixtureError("Set COMP523_DEMO_DATABASE_URL explicitly; DATABASE_URL is never used as a fallback.");
  let url: URL;
  try { url = new URL(value); } catch { throw new FixtureError("The explicit demo database URL is invalid."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !url.pathname.endsWith("_demo")) {
    throw new FixtureError("Agent examples require a loopback PostgreSQL database whose name ends in _demo.");
  }
  return value;
}

async function main() {
  const db = new PrismaClient({ datasourceUrl: demoDatabase() });
  try {
    const courseIds = await db.$transaction(async (tx) => {
      const preferred = await tx.room.findUnique({ where: { name: "FB009" } });
      if (!preferred || preferred.category !== "Classroom" || preferred.capacity < 20) {
        throw new FixtureError("The fictional example needs an existing FB009 classroom with at least 20 recorded seats. Room data was not changed.");
      }
      const ownedIds = examples.map((example) => `${marker}:${term}:${example.section}`);
      const conflictingAlias = await tx.courseSourceIdentity.findFirst({
        where: { term, classNumber: { in: examples.map((example) => example.classNumber) }, courseId: { notIn: ownedIds } },
      });
      if (conflictingAlias) throw new FixtureError("A demonstration Class Number already belongs to an unrelated source alias; nothing was changed.");

      const created: Record<string, string> = {};
      for (const example of examples) {
        const courseId = `${marker}:${term}:${example.section}`;
        const meetingId = `${courseId}:meeting`;
        const title = `Fictional Agent Seminar ${example.suffix}`;
        const conflicts = await tx.course.findMany({
          where: { OR: [{ id: courseId }, { term, code: "COMP 790", section: example.section }, { term, classNumber: example.classNumber }] },
          include: { meetings: true, sourceIdentities: true },
        });
        if (conflicts.some((course) => course.id !== courseId || course.title !== title || course.sourceIdentities.length ||
          course.meetings.some((meeting) => meeting.id !== meetingId || meeting.externalId !== meetingId || meeting.source !== "LOCAL"))) {
          throw new FixtureError("A course or Class Number collides with records not owned by this fictional example; nothing was changed.");
        }
        const occupiedMeetingIdentity = await tx.meeting.findFirst({ where: { OR: [{ id: meetingId }, { externalId: meetingId }] } });
        if (occupiedMeetingIdentity && (occupiedMeetingIdentity.id !== meetingId || occupiedMeetingIdentity.courseId !== courseId || occupiedMeetingIdentity.source !== "LOCAL")) {
          throw new FixtureError("The demonstration meeting identity belongs to another record; nothing was changed.");
        }

        let profile = await tx.instructorProfile.findUnique({ where: { email: example.email } });
        if (!profile) {
          profile = await tx.instructorProfile.create({ data: {
            id: `${marker}:instructor:${example.suffix}`, email: example.email,
            name: `Fictional fairness ${example.suffix} chromium`, preferredRoomIds: [preferred.id], requiredFeatures: [],
            notes: `${marker}: fictional demonstration preferences, not university faculty observations.`,
          } });
        }
        const building = profile.preferredBuilding?.replace(/[^a-z]/gi, "").toUpperCase();
        if (profile.preferredRoomIds.length !== 1 || profile.preferredRoomIds[0] !== preferred.id || profile.requiredFeatures.length ||
          (building && !["FB", "BROOKS", "BROOKSBUILDING", "FREDBROOKS", "FREDBROOKSBUILDING"].includes(building))) {
          throw new FixtureError("The selected fictional instructor profile has different preferences. Existing profiles were not changed.");
        }
        if (example.suffix === "A") {
          const prior = await tx.assignmentHistory.findMany({ where: { instructorId: profile.id, term: "2025FA", classNumber: "00789" } });
          if (prior.some((fact) => fact.roomId !== preferred.id || fact.preferenceSatisfied !== false)) {
            throw new FixtureError("The fictional instructor's existing history differs from this example. Existing history was not changed.");
          }
          if (!prior.length) {
            await tx.assignmentHistory.create({ data: {
              id: `${marker}:history:A:2025FA:00789`, instructorId: profile.id, roomId: preferred.id,
              term: "2025FA", classNumber: "00789", identityKey: "class:00789",
              courseLabel: "Fictional Agent example: prior preference missed", preferenceSatisfied: false,
            } });
          }
        } else {
          const priorMisses = await tx.assignmentHistory.findMany({ where: { instructorId: profile.id, preferenceSatisfied: false } });
          if (priorMisses.some((fact) => {
            const match = /^(\d{4})(SP|SU|FA)$/.exec(fact.term);
            return match && Number(match[1]) * 3 + ["SP", "SU", "FA"].indexOf(match[2]) < 2027 * 3;
          })) {
            throw new FixtureError("The fictional second instructor already has prior missed preferences. Existing history was not changed.");
          }
        }

        const data = { term, code: "COMP 790", section: example.section, classNumber: example.classNumber, title,
          expectedEnrollment: 20, instructorId: profile.id, instructorName: profile.name };
        await tx.course.upsert({ where: { id: courseId }, create: { id: courseId, ...data }, update: data });
        const meeting = {
          courseId, roomId: null, days: ["MON" as const], startMinute: 540, endMinute: 590,
          startDate: new Date("2027-01-11T00:00:00Z"), endDate: new Date("2027-01-11T00:00:00Z"),
          meetingDates: ["2027-01-11"], excludedDates: [], source: "LOCAL" as const, externalId: meetingId,
        };
        await tx.meeting.upsert({ where: { id: meetingId }, create: { id: meetingId, ...meeting }, update: meeting });
        created[`fictionalSeminar${example.suffix}`] = courseId;
      }
      return created;
    }, { isolationLevel: "Serializable", timeout: 10_000 });
    console.log(JSON.stringify({ term, courseIds, expectedRoomBinding: { fictionalSeminarA: "FB009", fictionalSeminarB: "another eligible classroom (currently FB008)" } }));
  } finally { await db.$disconnect(); }
}

main().catch((error: unknown) => {
  console.error(error instanceof FixtureError ? error.message : "The fictional Agent examples could not be prepared. No partial transaction was committed.");
  process.exitCode = 1;
});
