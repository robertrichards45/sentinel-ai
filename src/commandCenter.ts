import {assignments} from './assignments';
import {watchtower} from './watchtower';
import {pageWatch} from './pageWatch';
import {getSettings} from './settings';
import {commandCenter,commandCenterText,effectiveFocus} from './commandCenterCore';
export async function readCommandCenter(){
 const [a,w,p]=await Promise.all([assignments.list().catch(()=>null),watchtower.list().catch(()=>null),pageWatch.list().catch(()=>null)]);
 const now=new Date();return commandCenter({assignments:a,watch:w,pages:p},now,effectiveFocus(getSettings().dashboardFocus,now.getTime()));
}
export async function localReviewText(){return commandCenterText(await readCommandCenter());}
