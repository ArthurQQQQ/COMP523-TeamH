import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prepareAnnualCsv } from "@/lib/annual-csv";
const mocks=vi.hoisted(()=>({importer:vi.fn(),audit:vi.fn(),history:vi.fn()}));
vi.mock("./twentyfive-live-import",()=>({importTwentyFiveLiveClient:mocks.importer}));
vi.mock("@/lib/prisma",()=>({prisma:{accessAudit:{findMany:mocks.history}}}));
import { previewAnnualCsv, importAnnualCsv, recentAnnualCsvImports } from "./annual-csv-import";
const csv=readFileSync('public/annual-csv-example.csv','utf8');
const input={year:2026,filename:'annual.csv',csv};
const result=()=>({mode:'file',rooms:2,created:['COMP 790-998'],updated:[],unchanged:0,keptLocal:[],missing:[],bookings:{created:1,updated:0,unchanged:0,missing:0},notes:[],pruned:{meetings:0,bookings:0},errors:[]});
beforeEach(()=>{vi.resetAllMocks();mocks.history.mockResolvedValue([]);mocks.importer.mockImplementation(async (_client,_options,context)=>{await context.onImported({accessAudit:{create:mocks.audit}},result());return result();});});
describe('annual CSV persistence boundary',()=>{
  it('previews without a source adapter or database write',async()=>{
    expect(await previewAnnualCsv({action:'preview',...input})).toMatchObject({kind:'preview',summary:{courses:1,bookings:1,rows:3}});
    expect(mocks.importer).not.toHaveBeenCalled();expect(mocks.audit).not.toHaveBeenCalled();
  });
  it('imports only the reviewed digest using the file client and preserve-only options, with bounded provenance',async()=>{
    const digest=prepareAnnualCsv(input).digest;
    const response=await importAnnualCsv({action:'import',...input,previewDigest:digest},'scheduler@unc.edu');
    expect(response).toMatchObject({kind:'imported',digest,result:{created:1,updated:0,unchanged:0,keptLocal:0,bookings:{created:1,updated:0,unchanged:0}}});
    const [client,options,context]=mocks.importer.mock.calls[0];
    expect(client.mode).toBe('file');expect((await client.listReservations()).length).toBe(1);expect((await client.listEvents()).length).toBe(1);
    expect(options).toEqual({overwrite:false,prune:false});expect(context.calendarYear).toBe(2026);
    const data=mocks.audit.mock.calls[0][0].data;
    expect(data.actorEmail).toBe('scheduler@unc.edu');expect(data.action).toBe('ANNUAL_CSV_IMPORTED');
    expect(data.details).toMatchObject({year:2026,filename:'annual.csv',digest,summary:{rows:3}});
    expect(JSON.stringify(data.details)).not.toContain(csv);
  });
  it('rejects stale previews and forged extra fields before importing',async()=>{
    for(const bad of [{action:'import',...input,previewDigest:'0'.repeat(64)},{action:'import',...input,previewDigest:prepareAnnualCsv(input).digest,prune:true},{action:'import',...input,previewDigest:prepareAnnualCsv(input).digest,actorEmail:'forged@unc.edu'}]) await expect(importAnnualCsv(bad,'staff@unc.edu')).rejects.toMatchObject({status:400});
    expect(mocks.importer).not.toHaveBeenCalled();
  });
  it('routes an autodetected department table through its own source namespace and exact row provenance',async()=>{
    const file={year:2026,filename:'department.csv',csv:'Term,Class Number,Course Code,Section,Title,Date,Start,End,Room,Enrollment\n2026FA,00123,COMP 790,901,Fictional robotics,2026-11-02,09:00,09:50,FB009,20'};
    const prepared=prepareAnnualCsv(file);
    await importAnnualCsv({action:'import',...file,previewDigest:prepared.digest},'scheduler@unc.edu');
    const [client,,context]=mocks.importer.mock.calls[0];
    expect((await client.listReservations())[0]).toMatchObject({class_number:'00123',title:'Fictional robotics'});
    expect(context.sourceSystem).toBe('DEPARTMENT_TABLE');
    expect(context.sourceSnapshot).toMatchObject({kind:'department_table',filename:'department.csv',digest:prepared.digest,rowsByExternalId:{[prepared.data.reservations[0].reservation_id]:[2]}});
    expect(context.sourceSnapshot.importedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
    expect(mocks.audit.mock.calls[0][0].data.details).toMatchObject({sourceKind:'department_table',summary:{sourceKind:'department_table'}});
  });
  it('propagates an atomic provenance failure without exposing database details',async()=>{
    mocks.audit.mockRejectedValue(new Error('secret database location'));
    await expect(importAnnualCsv({action:'import',...input,previewDigest:prepareAnnualCsv(input).digest},'staff@unc.edu')).rejects.toMatchObject({status:409});
    try{await importAnnualCsv({action:'import',...input,previewDigest:prepareAnnualCsv(input).digest},'staff@unc.edu');}catch(error){expect(String(error)).not.toContain('secret database location');}
  });
  it('returns the latest 20 successful metadata records, never raw CSV',async()=>{
    const prepared=prepareAnnualCsv(input);
    mocks.history.mockResolvedValue([{id:'audit',actorEmail:'staff@unc.edu',createdAt:new Date('2026-11-26T12:00:00Z'),details:{year:2026,filename:'annual.csv',digest:prepared.digest,summary:prepared.summary}}]);
    const response=await recentAnnualCsvImports();
    expect(response).toMatchObject({limit:20,imports:[{id:'audit',year:2026,filename:'annual.csv',actorEmail:'staff@unc.edu',importedAt:'2026-11-26T12:00:00.000Z'}]});
    expect(mocks.history).toHaveBeenCalledWith(expect.objectContaining({where:{action:'ANNUAL_CSV_IMPORTED'},take:20}));
    expect(JSON.stringify(response)).not.toContain(csv);
  });
});
