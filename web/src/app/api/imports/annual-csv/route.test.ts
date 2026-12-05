import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ANNUAL_JSON_BYTES } from "@/lib/annual-csv";
import { ServiceError } from "@/services/errors";
const mocks=vi.hoisted(()=>({auth:vi.fn(),preview:vi.fn(),save:vi.fn(),history:vi.fn()}));
vi.mock("@/auth",()=>({requireAdmin:mocks.auth}));
vi.mock("@/services/annual-csv-import",()=>({previewAnnualCsv:mocks.preview,importAnnualCsv:mocks.save,recentAnnualCsvImports:mocks.history}));
import { GET, POST } from "./route";
const body={action:'preview',year:2026,filename:'annual.csv',csv:'some CSV content'};
const request=(value:unknown)=>new Request('http://localhost/api/imports/annual-csv',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
beforeEach(()=>{vi.resetAllMocks();mocks.auth.mockResolvedValue('staff@unc.edu');mocks.preview.mockResolvedValue({kind:'preview',digest:'a'.repeat(64)});mocks.save.mockResolvedValue({kind:'imported'});mocks.history.mockResolvedValue({imports:[],limit:20});});
describe('private annual CSV API',()=>{
  it('checks permission before reading even an oversized or malformed upload',async()=>{
    mocks.auth.mockResolvedValue(null);
    const req=request(body);const read=vi.spyOn(req.body!,'getReader');
    expect((await POST(req)).status).toBe(403);expect(read).not.toHaveBeenCalled();
    expect((await GET()).status).toBe(403);expect(mocks.history).not.toHaveBeenCalled();
  });
  it('returns no-store previews and recent successful provenance',async()=>{
    const response=await POST(request(body));expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toMatchObject({kind:'preview'});expect(mocks.preview).toHaveBeenCalledWith(body);
    expect((await GET()).status).toBe(200);expect(mocks.history).toHaveBeenCalledOnce();
  });
  it('uses a fresh unchanged server actor immediately before mutation',async()=>{
    const value={...body,action:'import',previewDigest:'a'.repeat(64)};
    expect((await POST(request(value))).status).toBe(200);
    expect(mocks.auth).toHaveBeenCalledTimes(2);expect(mocks.save).toHaveBeenCalledWith(value,'staff@unc.edu');
    mocks.save.mockClear();mocks.auth.mockReset().mockResolvedValueOnce('staff@unc.edu').mockResolvedValueOnce(null);
    expect((await POST(request(value))).status).toBe(403);expect(mocks.save).not.toHaveBeenCalled();
  });
  it('rejects extra privilege, source-path and unreviewed import fields',async()=>{
    for(const value of [{...body,actorEmail:'forged@unc.edu'},{...body,prune:true},{...body,path:'/tmp/source.csv'},{...body,action:'import'},{...body,action:'preview',previewDigest:'a'.repeat(64)}]) expect((await POST(request(value))).status).toBe(400);
    expect(mocks.preview).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();
  });
  it('rejects oversize Content-Length and chunked bodies with the same bound',async()=>{
    const length=request(body);length.headers.set('Content-Length',String(MAX_ANNUAL_JSON_BYTES+1));expect((await POST(length)).status).toBe(413);
    const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(MAX_ANNUAL_JSON_BYTES+1));controller.close();}});
    const chunked=new Request('http://localhost/api/imports/annual-csv',{method:'POST',headers:{'Content-Type':'application/json'},body:stream,duplex:'half'} as RequestInit);
    expect((await POST(chunked)).status).toBe(413);expect(mocks.preview).not.toHaveBeenCalled();
  });
  it('rejects malformed UTF-8, JSON and incompatible content types without invoking import',async()=>{
    const utf8=new Request('http://localhost/api/imports/annual-csv',{method:'POST',headers:{'Content-Type':'application/json'},body:new Uint8Array([0xff])});
    expect((await POST(utf8)).status).toBe(400);
    expect((await POST(new Request('http://localhost/api/imports/annual-csv',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'}))).status).toBe(400);
    expect((await POST(new Request('http://localhost/api/imports/annual-csv',{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(body)}))).status).toBe(415);
    expect(mocks.preview).not.toHaveBeenCalled();
  });
  it('permits annual-sized JSON beyond the old 120 KB planning-body limit',async()=>{
    expect((await POST(request({...body,csv:'x'.repeat(130_000)}))).status).toBe(200);
    expect(mocks.preview).toHaveBeenCalledOnce();
  });
  it('preserves safe validation status and sanitizes unexpected failures',async()=>{
    mocks.preview.mockRejectedValue(new ServiceError('Row 2 date is invalid.',400));
    expect(await (await POST(request(body))).json()).toEqual({error:'Row 2 date is invalid.'});
    mocks.preview.mockRejectedValue(new Error('database credentials should stay private'));
    const response=await POST(request(body));expect(response.status).toBe(500);expect(await response.text()).not.toContain('database credentials');
  });
});
