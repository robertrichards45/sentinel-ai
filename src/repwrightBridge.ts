import {File,Paths} from 'expo-file-system';
import {repwrightStatus} from './repwrightCore';
import {getSettings,contextRevision} from './settings';
import {createTrainingStore} from './trainingImportStore';
export type {TrainingPreview} from './trainingImportStore';
const file=()=>new File(Paths.document,'repwright-summary.json');
const store=createTrainingStore({
 read:async()=>{const f=file();return f.exists?f.text():null;},
 write:async value=>{const f=file();if(!f.exists)f.create();await f.write(value);},
 clear:async()=>{const f=file();if(f.exists)f.delete();}
},contextRevision);
export const onTrainingImport=store.on;
export const readTrainingImport=store.read;
export const previewTrainingImport=store.preview;
export const saveTrainingImport=store.save;
export const clearTrainingImport=store.clear;
export async function importedRepwrightStatus(brief=false){
 try{
  const data=await readTrainingImport();
  if(data===null)return brief?'':'No BeyondRep summary imported. Export for Alice in BeyondRep, then import it from Files.';
  return repwrightStatus(data.summary,new Date(),getSettings().trainingBoundaryMinute);
 }catch{return 'The imported BeyondRep summary could not be read. Clear it explicitly before replacing it.';}
}
