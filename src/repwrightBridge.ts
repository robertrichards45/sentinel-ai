import { readJsonStrict } from './storage';
import { parseRepwright,repwrightStatus } from './repwrightCore';
export async function importedRepwrightStatus(brief=false){
  try{
    const data=await readJsonStrict<unknown>('repwright-summary.json',null);
    if(data===null)return brief?'':'No BeyondRep summary imported. Export for Alice in BeyondRep, then import it from Files.';
    return repwrightStatus(parseRepwright(JSON.stringify(data)).summary);
  }catch{return 'The imported BeyondRep summary could not be read. Import a fresh file.';}
}
