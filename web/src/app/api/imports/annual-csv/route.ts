import { requireAdmin } from "@/auth";
import { AnnualCsvAction, MAX_ANNUAL_JSON_BYTES } from "@/lib/annual-csv";
import { importAnnualCsv, previewAnnualCsv, recentAnnualCsvImports } from "@/services/annual-csv-import";
import { ServiceError } from "@/services/errors";

const headers={"Cache-Control":"no-store"};
const forbidden=()=>Response.json({error:"Scheduling staff sign-in is required to import annual CSV data."},{status:403,headers});
const failed=(error:unknown)=>Response.json({error:error instanceof ServiceError?error.message:"Annual CSV data could not be read or saved. Refresh the import history before retrying."},{status:error instanceof ServiceError?error.status:500,headers});

/** Bound an annual upload before JSON parsing, including bodies without Content-Length. */
async function readAnnualJson(request:Request):Promise<unknown>{
  if(request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase()!=="application/json") throw new ServiceError("Send the CSV review as application/json.",415);
  const length=Number(request.headers.get("Content-Length"));
  if(Number.isFinite(length)&&length>MAX_ANNUAL_JSON_BYTES) throw new ServiceError("Annual CSV request exceeds the 22 MB JSON limit.",413);
  const reader=request.body?.getReader();
  if(!reader) throw new ServiceError("Choose a CSV file before reviewing it.",400);
  try{
    const chunks:Uint8Array[]=[];let size=0;
    while(true){
      const {done,value}=await reader.read();if(done) break;
      size+=value.byteLength;
      if(size>MAX_ANNUAL_JSON_BYTES){await reader.cancel().catch(()=>{});throw new ServiceError("Annual CSV request exceeds the 22 MB JSON limit.",413);}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  }catch(error){if(error instanceof ServiceError) throw error;throw new ServiceError("The upload is not valid UTF-8 JSON. Save the file as UTF-8 CSV and try again.",400);}
  finally{reader.releaseLock();}
}

export async function GET(){
  try{if(!(await requireAdmin())) return forbidden();return Response.json(await recentAnnualCsvImports(),{headers});}
  catch(error){return failed(error);}
}
export async function POST(request:Request){
  try{
    const actor=await requireAdmin();if(!actor) return forbidden();
    const parsed=AnnualCsvAction.safeParse(await readAnnualJson(request));
    if(!parsed.success) throw new ServiceError("Choose a year and CSV file, then preview it before importing. Extra fields are not accepted.",400);
    if(parsed.data.action==="preview") return Response.json(await previewAnnualCsv(parsed.data),{headers});
    if(await requireAdmin()!==actor) return forbidden();
    return Response.json(await importAnnualCsv(parsed.data,actor),{headers});
  }catch(error){return failed(error);}
}
