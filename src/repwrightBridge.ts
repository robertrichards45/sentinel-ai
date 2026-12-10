import { readJsonStrict } from './storage';
import { parseRepwright,repwrightStatus } from './repwrightCore';
export async function importedRepwrightStatus(brief=false){
  try{
    const data=await readJsonStrict<unknown>('repwright-summary.json',null);
    if(data===null)return brief?'':'No RepWright summary imported. Export for Alice in RepWright, then import it from Files.';
    return repwrightStatus(parseRepwright(JSON.stringify(data)).summary);
  }catch{return 'The imported RepWright summary could not be read. Import a fresh file.';}
}
