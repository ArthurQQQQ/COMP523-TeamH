import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";

test("department table import reaches Calendar and Agent with honest provenance, idempotency and local-edit preservation", async ({ page, request, baseURL }, info) => {
  test.skip(process.env.RUN_DEPARTMENT_CSV_E2E !== "1", "Requires an explicitly isolated fictional table-import acceptance run.");
  test.setTimeout(90_000);
  const supplied=process.env.COMP523_E2E_DATABASE_URL;
  if (!supplied || !baseURL) throw new Error("Supply the explicit loopback full-core database and mock preview URL.");
  const source=new URL(supplied), server=new URL(baseURL);
  const loopback=["127.0.0.1","localhost","[::1]"];
  if (!loopback.includes(source.hostname) || source.port!=="55429" || !/^\/comp523_fullcore_[a-zA-Z0-9_]+_demo$/u.test(source.pathname) || server.protocol!=="http:" || !loopback.includes(server.hostname) || server.username || server.password) throw new Error("Department table acceptance requires the named disposable local database and preview.");
  const guard=await request.get('/api/demo-status');expect(guard.ok()).toBe(true);expect(await guard.json()).toEqual({demo:true});
  // This works with either fixed-admin mock mode or the explicit fictional account chooser.
  await request.post('/api/demo/session',{data:{account:'admin'},headers:{Origin:server.origin}});
  const profile=await (await request.get('/api/account')).json();expect(profile).toMatchObject({role:'ADMIN',email:'demo@localhost.invalid'});
  const db=new PrismaClient({datasources:{db:{url:supplied}}});
  const marker=randomUUID(), filename=`fictional-department-${marker}.csv`, title=`Fictional department table ${marker}`;
  const subject=[...randomBytes(5)].map((byte)=>String.fromCharCode(65+byte%26)).join('');
  const classNumber=`0${randomBytes(4).readUInt32BE().toString().padStart(10,'0')}`;
  const year=2038, term=`${year}FA`, date=`${year}-11-01`, bindingId=`department-binding-${marker}`;
  const csv=`Term,Class Number,Course Code,Section,Title,Date,Start,End,Room,Enrollment,Instructor\n${term},${classNumber},${subject} 790,901,${title},${date},09:00,09:50,FB009,20,Fictional Department Teacher\n${term},${classNumber},${subject} 790,901,${title},${date},09:00,09:50,FB009,20,Fictional Department Teacher`;
  let courseId:string|undefined;
  const report:Record<string,unknown>={marker,filename,classNumber};
  try {
    await db.room.create({data:{id:bindingId,name:`Fictional table binding ${marker}`,capacity:1}});
    const initial=await (await request.get('/api/schedule')).json();
    expect(initial.rooms.some((room:{id:string})=>room.id===bindingId)).toBe(true);
    await page.goto('/#courses');
    const chooser=page.getByRole('button',{name:'Continue as demo administrator',exact:true});
    if (await chooser.isVisible()) { await chooser.click(); await expect(page.getByRole('heading',{name:'Room calendar',exact:true})).toBeVisible(); await page.goto('/#courses'); }
    await page.getByText('Yearly CSV import',{exact:true}).click();
    const panel=page.getByLabel('Yearly CSV import workspace');
    await panel.getByLabel('CSV calendar year').fill(String(year));
    await panel.getByLabel('Annual CSV file').setInputFiles({name:filename,mimeType:'text/csv',buffer:Buffer.from(csv)});
    await panel.getByRole('button',{name:'Preview CSV',exact:true}).click();
    await expect(panel.getByLabel('Detected CSV format')).toHaveText('Department course table snapshot');
    await expect(panel.getByLabel('Annual CSV preview')).toContainText(date);
    await panel.getByRole('button',{name:'Import reviewed CSV',exact:true}).click();
    await expect(panel.getByRole('status')).toContainText('CSV imported');
    const snapshot=await (await request.get('/api/schedule')).json();
    const imported=snapshot.meetings.filter((meeting:{course:{term:string;classNumber:string}})=>meeting.course.term===term&&meeting.course.classNumber===classNumber);
    expect(imported).toHaveLength(1);courseId=imported[0].courseId;
    expect(imported[0]).toMatchObject({source:'DEPARTMENT_TABLE',meetingDates:[date],sourceImport:{kind:'department_table',filename,sourceRowNumbers:[2,3]}});
    expect(imported[0].sourceImport.digest).toMatch(/^[a-f0-9]{64}$/u);
    const agent=await request.post('/api/planning/assistant',{data:{action:'search',message:classNumber,term}});
    expect(agent.ok(),await agent.text()).toBe(true);
    const answer=await agent.json();
    expect(answer.courses.courses).toContainEqual(expect.objectContaining({id:courseId,classNumber,meetings:[expect.objectContaining({source:'DEPARTMENT_TABLE',sourceImport:expect.objectContaining({filename,sourceRowNumbers:[2,3]})})]}));
    report.agent=answer;report.imported=imported[0];
    // Date-scoped Calendar search reaches the actual imported occurrence without changing its data.
    await page.goto('/#schedule');await page.getByRole('searchbox',{name:'Find a room',exact:true}).fill(`FB009 on ${date}`);
    await page.getByRole('button',{name:'Done',exact:true}).click();
    await page.getByRole('button',{name:new RegExp(`${subject} 790-901`,'u')}).click();
    await expect(page.getByRole('dialog')).toContainText('Department table snapshot');
    await expect(page.getByRole('dialog')).toContainText(filename);
    await page.setViewportSize({width:375,height:812});
    await expect.poll(()=>page.getByRole('dialog').evaluate((element)=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
    await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
    const preview=await (await request.post('/api/imports/annual-csv',{data:{action:'preview',year,filename,csv}})).json();
    const second=await request.post('/api/imports/annual-csv',{data:{action:'import',year,filename,csv,previewDigest:preview.digest}});
    expect(second.ok(),await second.text()).toBe(true);expect((await second.json()).result).toMatchObject({created:0,unchanged:1});
    expect(await db.meeting.count({where:{courseId}})).toBe(1);
    const edited=await request.patch(`/api/meetings/${imported[0].id}`,{data:{roomId:null}});expect(edited.ok(),await edited.text()).toBe(true);
    const third=await request.post('/api/imports/annual-csv',{data:{action:'import',year,filename,csv,previewDigest:preview.digest}});
    expect(third.ok(),await third.text()).toBe(true);expect((await third.json()).result.keptLocal).toBe(1);
    expect(await db.meeting.findUnique({where:{id:imported[0].id}})).toMatchObject({source:'LOCAL',roomId:null});
  } finally {
    // Unique course identity and file marker bind cleanup to this test's own rows.
    await db.course.deleteMany({where:{term,classNumber,code:`${subject} 790`,title}});
    await db.accessAudit.deleteMany({where:{action:'ANNUAL_CSV_IMPORTED',details:{path:['filename'],equals:filename}}});
    await db.room.deleteMany({where:{id:bindingId,name:`Fictional table binding ${marker}`}});
    report.cleaned={courses:await db.course.count({where:{term,classNumber,code:`${subject} 790`}}),bindingRooms:await db.room.count({where:{id:bindingId}})};
    expect(report.cleaned).toEqual({courses:0,bindingRooms:0});
    await info.attach('department-csv-readback.json',{body:JSON.stringify(report,null,2),contentType:'application/json'});
    await db.$disconnect();
  }
});
