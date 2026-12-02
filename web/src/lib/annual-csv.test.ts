import { describe, expect, it } from "vitest";
import { prepareAnnualCsv, MAX_ANNUAL_CSV_BYTES } from "./annual-csv";

const headers = ['Event Name','Day','Setup','Event Start','Event End','Takedown','Location','Formal Name','Exp. Head Count','Reg. Head Count','Event Title','Event Type','Organization'];
const row = (changes: Record<string,string|undefined> = {}) => headers.map((key) => ({'Event Name':'COMP 790 991 99881 2269',Day:'8/17/2026',Setup:'9:00 AM','Event Start':'9:00 AM','Event End':'9:50 AM',Takedown:'9:50 AM',Location:'SN-FB009','Formal Name':'Brooks, Room 009','Exp. Head Count':'20','Reg. Head Count':'','Event Title':'FICTIONAL ANNUAL CSV TOPIC','Event Type':'Class',Organization:'Fictional test',...changes}[key] ?? ''));
const csv = (rows = [row()], columns = headers) => [columns,...rows].map((r) => r.map((cell) => /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"','""')}"` : cell).join(',')).join('\r\n');
const prepare = (text = csv(), year = 2026, filename = 'annual-2026.csv') => prepareAnnualCsv({year,filename,csv:text});

describe('strict annual ITS CSV input', () => {
  it('keeps complete ITS exports with extra Term columns on the existing format', () => {
    const result = prepare(csv([[...row(), '2026FA']], [...headers, 'Term']));
    expect(result.summary.sourceKind).toBe('its_export');
    expect(result.summary.courses).toBe(1);
    expect(result.data.reservations[0].class_number).toBe('99881');
  });
  it('previews exact occurrences, metadata and a digest without inventing complete coverage', () => {
    const result = prepare(csv([row(),row({Day:'8/19/2026'})]));
    expect(result.summary).toMatchObject({year:2026,filename:'annual-2026.csv',rows:2,courses:1,bookings:0,rooms:1,terms:['2026FA'],from:'2026-08-17',to:'2026-08-19',omittedRows:0});
    expect(result.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(result.data.reservations[0].meeting_dates).toEqual(['2026-08-17','2026-08-19']);
    expect(result.summary.notes.join(' ')).toMatch(/not.*coverage|does not.*coverage/i);
  });
  it('binds the digest to original contents, filename and selected year', () => {
    const a=prepare();
    expect(prepare(csv()+'\r\n').digest).not.toBe(a.digest);
    expect(prepare(csv(),2026,'revised.csv').digest).not.toBe(a.digest);
    expect(prepare().digest).toBe(a.digest);
  });
  it('rejects mismatched years even on omitted outside-room rows', () => {
    expect(() => prepare(csv([row(),row({Day:'8/17/2025',Location:'AR-0121'})]))).toThrow(/row 3.*2026/i);
  });
  it('validates all calendar dates, raw AM/PM times, occupancy bounds and integer counts before projection', () => {
    for(const change of [{Day:'2/30/2026'},{'Event Start':'13:00 PM'},{'Event Start':'00:00 AM'},{'Event End':'9:99 AM'},{Setup:'10:00 AM'},{Takedown:'9:30 AM'},{'Exp. Head Count':'-1'},{'Reg. Head Count':'20.5'},{'Event End':'8:00 AM'}]) expect(() => prepare(csv([row(change)]))).toThrow(/row 2/i);
  });
  it('rejects malformed CSV, row widths, duplicate headers and hidden controls', () => {
    for(const text of ['"unterminated',csv()+',extra',csv().replace('COMP 790','COMP "790'),csv([row()], [...headers.slice(0,-1),'Location']),csv().replace('Fictional test','Fictional\0test'),csv().replace('Fictional test','\ud800')]) expect(() => prepare(text)).toThrow();
  });
  it('accepts BOM, Unicode, quoted commas and multiline titles', () => {
    const result=prepare('\uFEFF'+csv([row({'Event Title':'Fictional "robotics", 中文\nTopic'})]));
    expect(result.data.reservations[0].title).toBe('Fictional "robotics", 中文\nTopic');
  });
  it('rejects empty files, unschedulable files, large input and non-basename filenames', () => {
    expect(() => prepare('')).toThrow();
    expect(() => prepare(csv([row({Location:'AR-0121'})]))).toThrow(/configured|schedule/i);
    expect(() => prepare('x'.repeat(MAX_ANNUAL_CSV_BYTES+1))).toThrow(/10 MB/i);
    for(const filename of ['../annual.csv','C:\\fakepath\\a.csv','a.json','x\n.csv']) expect(() => prepare(csv(),2026,filename)).toThrow(/filename/i);
  });
  it('rejects conflicting event identities instead of silently replacing another occupied interval', () => {
    const event=row({'Event Name':'Fictional workshop','Event Type':'Meeting'});
    const longer=row({'Event Name':'Fictional workshop','Event Type':'Meeting','Event End':'10:00 AM',Takedown:'10:00 AM'});
    expect(() => prepare(csv([event,longer]))).toThrow(/conflicting|duplicate/i);
  });
  it('maps verified spring codes and preserves distinct source summer sessions', () => {
    const result=prepare(csv([row({'Event Name':'COMP 790 991 99881 2262',Day:'1/12/2026'}),row({'Event Name':'COMP 790 992 99881 2263',Day:'5/18/2026'}),row({'Event Name':'COMP 790 993 99881 2264',Day:'6/22/2026'})]));
    expect(result.summary.terms).toEqual(['2026SP','2263','2264']);
    expect(result.data.reservations.map((r)=>r.term_code)).toEqual(['2026SP','2263','2264']);
    expect(result.summary.notes.join(' ')).toMatch(/summer|source term/i);
  });
  it('rejects conflicting course topics instead of merging different special topics', () => {
    expect(() => prepare(csv([row({'Event Title':'Robotics'}),row({Day:'8/19/2026','Event Title':'Vision'})]))).toThrow(/row 3.*title|row 3.*topic/i);
  });
  it('retains the maximum observed headcount across every occurrence', () => {
    const result=prepare(csv([row({'Exp. Head Count':'20'}),row({Day:'8/19/2026','Exp. Head Count':'45'})]));
    expect(result.data.reservations[0].expected_head_count).toBe(45);
  });
  it('rejects course setup buffers until they are represented as separate room-hold rows', () => {
    expect(() => prepare(csv([row({Setup:'8:30 AM',Takedown:'10:00 AM'})]))).toThrow(/row 2.*separate room-hold rows/i);
  });
  it('rejects slug-colliding non-course names even when their room hold times match', () => {
    for (const names of [['A-B','A B'],['机器人','视觉']]) expect(() => prepare(csv([row({'Event Name':names[0]}),row({'Event Name':names[1]})]))).toThrow(/conflicting duplicate event/i);
  });
  it('rejects more than 50,000 data rows before importing any rows', () => {
    expect(() => prepare(csv(Array.from({length:50_001},()=>row())))).toThrow(/50,000/);
  });
  it('counts omitted locations without making them available rooms', () => {
    const result=prepare(csv([row(),row({Location:''}),row({Location:'AR-0121'})]));
    expect(result.summary).toMatchObject({rows:3,omittedRows:2,rooms:1});
  });
});
