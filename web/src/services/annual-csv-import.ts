import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AnnualCsvAction, prepareAnnualCsv, type AnnualCsvHistory, type AnnualCsvImported, type AnnualCsvPreview } from "@/lib/annual-csv";
import { importTwentyFiveLiveClient } from "./twentyfive-live-import";
import { ServiceError } from "./errors";

const count = z.number().int().nonnegative();
const Summary = z.object({ sourceKind:z.enum(["its_export","department_table"]).optional(), year:z.number().int().min(1900).max(2200), filename:z.string().min(1).max(255), rows:count, courses:count, bookings:count, rooms:count, terms:z.array(z.string().max(32)).max(100), from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), omittedRows:count, notes:z.array(z.string().max(500)).max(20) }).strict();
const AuditDetails = z.object({year:z.number().int(),filename:z.string(),digest:z.string().regex(/^[a-f0-9]{64}$/),summary:Summary}).passthrough();

export async function previewAnnualCsv(input: unknown): Promise<AnnualCsvPreview> {
  const parsed=AnnualCsvAction.safeParse(input);
  if(!parsed.success || parsed.data.action!=="preview") throw new ServiceError("Choose a calendar year, CSV filename and file contents for preview. Extra fields are not accepted.",400);
  const {year,filename,csv}=parsed.data;
  const {digest,summary}=prepareAnnualCsv({year,filename,csv});
  return {kind:"preview",digest,summary};
}

/** Actor and mutation authority come from the route's fresh verified workspace access. */
export async function importAnnualCsv(input: unknown, actorEmail: string): Promise<AnnualCsvImported> {
  if(!actorEmail.trim()) throw new ServiceError("Scheduling staff sign-in is required.",403);
  const parsed=AnnualCsvAction.safeParse(input);
  if(!parsed.success || parsed.data.action!=="import") throw new ServiceError("Review a valid CSV before confirming its import. Extra fields are not accepted.",400);
  const {year,filename,csv,previewDigest}=parsed.data;
  const {digest,summary,data,sourceRows}=prepareAnnualCsv({year,filename,csv});
  if(digest!==previewDigest) throw new ServiceError("The file, filename or year changed after preview. Preview the current file again before importing.",400);
  const client={
    mode:"file" as const,
    async listSpaces(){return data.spaces;},
    async listReservations(termCode?:string){return termCode ? data.reservations.filter((row)=>row.term_code===termCode) : data.reservations;},
    async listEvents(){return data.events;},
    async notes(){return summary.notes;},
  };
  const summarize=(value: Awaited<ReturnType<typeof importTwentyFiveLiveClient>>): AnnualCsvImported["result"] => ({
    created:value.created.length,updated:value.updated.length,unchanged:value.unchanged,keptLocal:value.keptLocal.length,
    bookings:{created:value.bookings.created,updated:value.bookings.updated,unchanged:value.bookings.unchanged},
    notes:value.notes.slice(0,20).map((note)=>note.length>500?`${note.slice(0,499)}…`:note),
  });
  try{
    const imported=await importTwentyFiveLiveClient(client,{overwrite:false,prune:false},{calendarYear:year,...(summary.sourceKind==="department_table"?{sourceSystem:"DEPARTMENT_TABLE" as const,sourceSnapshot:{kind:"department_table" as const,filename:summary.filename,digest,importedAt:new Date().toISOString(),rowsByExternalId:sourceRows!}}:{}),onImported:async(db,result)=>{
      await db.accessAudit.create({data:{actorEmail,action:"ANNUAL_CSV_IMPORTED",details:{year,filename:summary.filename,digest,sourceKind:summary.sourceKind??"its_export",summary:{...summary},result:{...summarize(result)}}}});
    }});
    return {kind:"imported",digest,summary,result:summarize(imported)};
  }catch{
    // A sync-status write may fail after commit. The atomic provenance record tells the operator
    // whether data was saved, so never claim a blanket rollback for every possible error here.
    throw new ServiceError("The CSV import could not be completed. Refresh the import history before retrying, and review any course identity conflicts with a scheduler.",409);
  }
}

export async function recentAnnualCsvImports(): Promise<AnnualCsvHistory> {
  const rows=await prisma.accessAudit.findMany({where:{action:"ANNUAL_CSV_IMPORTED"},orderBy:[{createdAt:"desc"},{id:"desc"}],take:20});
  const imports:AnnualCsvHistory["imports"]=[];
  for(const row of rows){
    const details=AuditDetails.safeParse(row.details);
    if(!details.success || details.data.year!==details.data.summary.year || details.data.filename!==details.data.summary.filename) continue;
    const {year,filename,digest,summary}=details.data;
    imports.push({id:row.id,year,filename,digest,summary,actorEmail:row.actorEmail,importedAt:row.createdAt.toISOString()});
  }
  return {imports,limit:20};
}
