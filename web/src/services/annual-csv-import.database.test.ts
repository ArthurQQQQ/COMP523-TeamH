import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { importAnnualCsv } from "./annual-csv-import";
import { prepareAnnualCsv } from "@/lib/annual-csv";
import { importTwentyFiveLiveClient } from "./twentyfive-live-import";

// The import transaction and audit are real; ordinary sync-status logging is verified separately.
vi.mock("./sync-runs",()=>({recordSync:(_system:unknown,work:()=>Promise<unknown>)=>work()}));
const enabled=process.env.RUN_ANNUAL_CSV_DB_TESTS==="1";
if(enabled){const url=new URL(process.env.DATABASE_URL??"postgresql://invalid/invalid");if(url.pathname!=="/comp523_agent_demo"||!["127.0.0.1","localhost","[::1]"].includes(url.hostname))throw new Error("Annual CSV database tests require the isolated loopback comp523_agent_demo database.");}

describe.skipIf(!enabled)("annual CSV real transactional persistence",()=>{
  const marker=randomUUID().replaceAll("-","").slice(0,12);
  const actor=`annual-csv-${marker}@example.invalid`;
  const section=String(parseInt(marker.slice(0,5),16)%1_000).padStart(3,"0");
  const classNumber=String(parseInt(marker.slice(0,7),16)).padStart(9,"0");
  const courseIds:string[]=[],bookingIds:string[]=[];
  const file=(year:number)=>({year,filename:`fictional-${year}-${marker}.csv`,csv:[
    'Event Name,Day,Setup,Event Start,Event End,Takedown,Location,Formal Name,Exp. Head Count,Reg. Head Count,Event Title,Event Type,Organization',
    `COMP 790 ${section} ${classNumber} 2${String(year).slice(-2)}9,8/17/${year},9:00 AM,9:00 AM,9:50 AM,9:50 AM,SN-FB009,Brooks,20,,Fictional annual ${marker},Class,Fictional fixture`,
    `Fictional annual workshop ${year} ${marker},8/17/${year},1:00 PM,1:00 PM,2:00 PM,2:00 PM,SN-SN011,Sitterson,15,,Fictional workshop,Meeting,Fictional fixture`,
  ].join('\n')});
  const save=async(year:number)=>{const input=file(year);return importAnnualCsv({action:'import',...input,previewDigest:prepareAnnualCsv(input).digest},actor);};
  afterAll(async()=>{
    if(courseIds.length)await prisma.course.deleteMany({where:{id:{in:courseIds}}});
    if(bookingIds.length)await prisma.roomReservation.deleteMany({where:{id:{in:bookingIds}}});
    await prisma.accessAudit.deleteMany({where:{actorEmail:actor}});
    await prisma.$disconnect();
  });
  it('re-imports without duplication while preserving prior years, their freshness and local edits',async()=>{
    await save(2037);
    const prior=await prisma.course.findUniqueOrThrow({where:{term_classNumber:{term:'2037FA',classNumber}},include:{meetings:true}});courseIds.push(prior.id);
    const priorBooking=await prisma.roomReservation.findFirstOrThrow({where:{title:`Fictional annual workshop 2037 ${marker}`}});bookingIds.push(priorBooking.id);
    const initial=await save(2038);expect(initial.result).toMatchObject({created:1,bookings:{created:1}});
    const current=await prisma.course.findUniqueOrThrow({where:{term_classNumber:{term:'2038FA',classNumber}},include:{meetings:true}});courseIds.push(current.id);
    const currentBooking=await prisma.roomReservation.findFirstOrThrow({where:{title:`Fictional annual workshop 2038 ${marker}`}});bookingIds.push(currentBooking.id);
    const repeated=await save(2038);expect(repeated.result).toMatchObject({created:0,updated:0,unchanged:1,bookings:{created:0,updated:0,unchanged:1}});
    expect(await prisma.meeting.count({where:{courseId:current.id}})).toBe(1);
    expect((await prisma.roomReservation.findUniqueOrThrow({where:{id:priorBooking.id}})).lastSyncedAt).toEqual(priorBooking.lastSyncedAt);
    expect((await prisma.meeting.findUniqueOrThrow({where:{id:prior.meetings[0].id}})).lastSyncedAt).toEqual(prior.meetings[0].lastSyncedAt);
    await prisma.course.update({where:{id:current.id},data:{title:'Fixture locally corrected title',expectedEnrollment:41}});
    await prisma.meeting.update({where:{id:current.meetings[0].id},data:{source:'LOCAL',startMinute:600,endMinute:650}});
    expect((await save(2038)).result.keptLocal).toBe(1);
    const preserved=await prisma.course.findUniqueOrThrow({where:{id:current.id},include:{meetings:true}});
    expect(preserved).toMatchObject({title:'Fixture locally corrected title',expectedEnrollment:41,meetings:[{id:current.meetings[0].id,source:'LOCAL',startMinute:600,endMinute:650}]});
    const audits=await prisma.accessAudit.findMany({where:{actorEmail:actor,action:'ANNUAL_CSV_IMPORTED'}});
    expect(audits).toHaveLength(4);expect(JSON.stringify(audits)).not.toContain(file(2038).csv);
  });
  it('keeps the maximum source enrollment across separate patterns of one persisted course',async()=>{
    const input=file(2040);
    input.csv=input.csv.replace(',20,,Fictional annual',',99,,Fictional annual')+`\nCOMP 790 ${section} ${classNumber} 2409,8/18/2040,11:00 AM,11:00 AM,11:50 AM,11:50 AM,SN-FB009,Brooks,20,,Fictional annual ${marker},Class,Fictional fixture`;
    await importAnnualCsv({action:'import',...input,previewDigest:prepareAnnualCsv(input).digest},actor);
    const course=await prisma.course.findUniqueOrThrow({where:{term_classNumber:{term:'2040FA',classNumber}},include:{meetings:true}});courseIds.push(course.id);
    const booking=await prisma.roomReservation.findFirstOrThrow({where:{title:`Fictional annual workshop 2040 ${marker}`}});bookingIds.push(booking.id);
    expect(course.expectedEnrollment).toBe(99);expect(course.meetings).toHaveLength(2);
  });
  it('rolls all course, booking and audit writes back when the transaction callback fails',async()=>{
    const input=file(2039),prepared=prepareAnnualCsv(input);
    const client={mode:'file' as const,listSpaces:async()=>prepared.data.spaces,listReservations:async()=>prepared.data.reservations,listEvents:async()=>prepared.data.events};
    await expect(importTwentyFiveLiveClient(client,{overwrite:false,prune:false},{calendarYear:2039,onImported:async(db)=>{
      await db.accessAudit.create({data:{actorEmail:actor,action:'FIXTURE_AUDIT_ROLLBACK',details:{fixture:marker}}});
      throw new Error('Fixture audit unavailable');
    }})).rejects.toThrow('Fixture audit unavailable');
    expect(await prisma.course.count({where:{term:'2039FA',classNumber}})).toBe(0);
    expect(await prisma.roomReservation.count({where:{title:`Fictional annual workshop 2039 ${marker}`}})).toBe(0);
    expect(await prisma.accessAudit.count({where:{actorEmail:actor,action:'FIXTURE_AUDIT_ROLLBACK'}})).toBe(0);
  });
});
