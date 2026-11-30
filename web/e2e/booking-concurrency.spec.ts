import { test, expect, type APIRequestContext, type APIResponse } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

test.describe("atomic local occupancy decisions", () => {
  test.skip(process.env.RUN_BOOKING_CONCURRENCY !== "1", "Requires explicit fictional concurrency-fixture acceptance.");
  test.setTimeout(60_000);

  for (const scenario of ["create/create", "update/create", "assignment/create", "unassigned time/assignment", "adjacent slots", "different rooms"] as const) {
    test(`${scenario} serializes conflicting decisions without rejecting valid distinct slots`, async ({ playwright, baseURL }, info) => {
      // The dedicated config validates this again before loading any test.
      const source = new URL(process.env.COMP523_CONCURRENCY_DATABASE_URL!);
      expect(["127.0.0.1", "localhost", "[::1]"]).toContain(source.hostname);
      expect(source.port).toBe("55429"); expect(source.pathname.endsWith("_demo")).toBe(true);
      const origin = new URL(baseURL!).origin;
      const admin = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: origin } });
      const faculty = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: origin } });
      const database = new PrismaClient({ datasources: { db: { url: source.toString() } } });
      const marker = `Fictional concurrency ${randomUUID()}`;
      const roomIds: string[] = [], courseIds: string[] = [];
      const report: Record<string, unknown> = { marker, scenario };
      const date = "2035-04-09";
      const day = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][new Date(`${date}T00:00:00Z`).getUTCDay()] as "MON";
      const recorded = async (response: APIResponse) => ({ status: response.status(), body: await response.json() });
      async function login(client: APIRequestContext, account: "faculty" | "admin") {
        expect((await client.post("/api/demo/session", { data: { account } })).status()).toBe(200);
        const profile = await (await client.get("/api/account")).json();
        expect(profile).toMatchObject({ email: account === "faculty" ? "faculty@localhost.invalid" : "demo@localhost.invalid", role: account === "faculty" ? "FACULTY" : "ADMIN" });
      }
      try {
        await Promise.all([login(faculty, "faculty"), login(admin, "admin")]);
        const previewResponse = await admin.post("/api/planning/semester", { data: { csv: `id,title,enrollment,days,start,end,startDate,endDate\nguard,Fictional concurrency guard,1,M,06:00,06:10,${date},${date}` } });
        expect(previewResponse.ok()).toBe(true);
        const preview = await previewResponse.json();
        expect(preview.sources).toMatchObject({ googleCalendarMode: "mock", twentyFiveLiveMode: "mock" });
        for (const suffix of ["A", "B"]) {
          const room = await database.room.create({ data: { name: `${marker} ${suffix}`, capacity: 10, category: "Classroom" } });
          roomIds.push(room.id);
        }
        // Prove the HTTP server uses the explicitly selected fixture database.
        const initial = await (await admin.get("/api/schedule")).json();
        expect(initial.rooms.filter((room: { id: string }) => roomIds.includes(room.id))).toHaveLength(2);
        const booking = (suffix: string, roomId = roomIds[0], startMinute = 600, endMinute = 630) => ({ roomId, title: `${marker} ${suffix}`, startDate: date, startMinute, endMinute });
        let responses: { status: number; body: unknown }[];
        if (scenario === "create/create") {
          responses = await Promise.all([
            faculty.post("/api/bookings", { data: booking("faculty") }).then(recorded),
            admin.post("/api/bookings", { data: booking("admin") }).then(recorded),
          ]);
        } else if (scenario === "update/create") {
          const created = await recorded(await faculty.post("/api/bookings", { data: booking("original", roomIds[1], 540, 570) }));
          expect(created.status).toBe(200);
          const id = (created.body as { booking: { id: string } }).booking.id;
          responses = await Promise.all([
            faculty.patch(`/api/bookings/${id}`, { data: booking("moved") }).then(recorded),
            admin.post("/api/bookings", { data: booking("competing create") }).then(recorded),
          ]);
        } else if (scenario === "assignment/create" || scenario === "unassigned time/assignment") {
          const course = await database.course.create({ data: { term: "2035SP", code: `E2E${randomUUID().replaceAll("-", "").slice(0, 10)} 790`, section: "001", title: marker, expectedEnrollment: 5 } });
          courseIds.push(course.id);
          const meeting = await database.meeting.create({ data: { courseId: course.id, roomId: scenario === "assignment/create" ? roomIds[1] : null, startDate: new Date(date), endDate: new Date(date), days: [day], meetingDates: [date], startMinute: 600, endMinute: 630, source: "LOCAL" } });
          if (scenario === "unassigned time/assignment") {
            expect((await faculty.post("/api/bookings", { data: booking("new-time blocker", roomIds[0], 630, 660) })).status()).toBe(200);
            responses = await Promise.all([
              admin.patch(`/api/meetings/${meeting.id}`, { data: { roomId: roomIds[0] } }).then(recorded),
              admin.patch(`/api/meetings/${meeting.id}`, { data: { startMinute: 630, endMinute: 660 } }).then(recorded),
            ]);
          } else {
            responses = await Promise.all([
              admin.patch(`/api/meetings/${meeting.id}`, { data: { roomId: roomIds[0] } }).then(recorded),
              faculty.post("/api/bookings", { data: booking("competing course") }).then(recorded),
            ]);
          }
        } else {
          responses = await Promise.all([
            faculty.post("/api/bookings", { data: booking("first") }).then(recorded),
            admin.post("/api/bookings", { data: scenario === "adjacent slots" ? booking("second", roomIds[0], 630, 660) : booking("second", roomIds[1]) }).then(recorded),
          ]);
        }
        report.responses = responses;
        const snapshot = await (await admin.get("/api/schedule")).json();
        const fixtureBookings = snapshot.reservations.filter((row: { roomId: string }) => roomIds.includes(row.roomId));
        const fixtureMeetings = snapshot.meetings.filter((row: { courseId: string }) => courseIds.includes(row.courseId));
        const targetCount = fixtureBookings.filter((row: { roomId: string; startMinute: number }) => row.roomId === roomIds[0] && row.startMinute === 600).length + fixtureMeetings.filter((row: { roomId: string | null; startMinute: number }) => row.roomId === roomIds[0] && row.startMinute === 600).length;
        report.readback = { bookings: fixtureBookings, meetings: fixtureMeetings, targetCount };
        const ownedIds = [...fixtureBookings, ...fixtureMeetings].map((row: { id: string }) => row.id);
        const conflicts = snapshot.conflicts.filter((conflict: { meetingId: string; otherMeetingId: string }) => ownedIds.includes(conflict.meetingId) || ownedIds.includes(conflict.otherMeetingId));
        report.conflicts = conflicts;
        expect(responses.map((response) => response.status).sort()).toEqual(scenario === "adjacent slots" || scenario === "different rooms" ? [200, 200] : [200, 409]);
        expect(conflicts).toEqual([]);
        if (scenario !== "adjacent slots" && scenario !== "different rooms" && scenario !== "unassigned time/assignment") expect(targetCount).toBe(1);
        if (scenario === "unassigned time/assignment") expect(fixtureMeetings[0].roomId === null || fixtureMeetings[0].startMinute === 600).toBe(true);
      } finally {
        // Only rows in this test's uniquely named rooms/title namespace are touched.
        const rows = await database.roomReservation.findMany({ where: { roomId: { in: roomIds }, title: { startsWith: marker } }, include: { changes: true } });
        expect(rows.every((row) => row.source === "LOCAL" && ["faculty@localhost.invalid", "demo@localhost.invalid"].includes(row.createdBy ?? ""))).toBe(true);
        report.auditBeforeCleanup = rows;
        const active = rows.filter((row) => row.status === "ACTIVE").map((row) => row.id);
        if (active.length) report.cancellation = await recorded(await admin.post("/api/bookings/cancel", { data: { ids: active } }));
        await database.roomReservation.deleteMany({ where: { id: { in: rows.map((row) => row.id) }, title: { startsWith: marker } } });
        await database.course.deleteMany({ where: { id: { in: courseIds }, title: marker } });
        await database.room.deleteMany({ where: { id: { in: roomIds }, name: { startsWith: marker } } });
        report.cleaned = { bookings: await database.roomReservation.count({ where: { id: { in: rows.map((row) => row.id) } } }), rooms: await database.room.count({ where: { id: { in: roomIds } } }), courses: await database.course.count({ where: { id: { in: courseIds } } }) };
        expect(report.cleaned).toEqual({ bookings: 0, rooms: 0, courses: 0 });
        await info.attach("concurrency-and-audit.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
        await database.$disconnect(); await Promise.all([faculty.dispose(), admin.dispose()]);
      }
    });
  }
});
