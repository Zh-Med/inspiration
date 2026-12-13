import {latestDue,hash} from './domain.mjs';
import {medicinePriority,specialty} from './medicine-priority.mjs';
import {retiredSourceIds,limits} from './config.mjs';

export function weekStart(date){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10)}
const fingerprint=(kind,item)=>kind==='tools'?hash(item.id+'\n'+(item.pushedAt||'')):hash(item.id+'\n'+item.version+'\n'+item.fingerprint);
// Persist picks, rather than taking a changing top-N slice on every refresh.
// Recommendation dates never replace publishers' original publication dates.
// A cover blurb or a legacy clipped abstract is not a paper abstract.
export function eligibleReading(e){
 if(!e)return false;
 const paper=e.coverConfirmed||e.contentKind==='journal-cover'||e.contentKind==='paper'||e.evidence==='preprint'||e.excerptKind==='abstract'||e.doi;
 return !paper||(e.abstractComplete===true&&e.excerptKind==='abstract'&&typeof e.excerpt==='string'&&!!e.excerpt.trim()&&!/(?:…|\.\.\.)$|\uFFFD/.test(e.excerpt.trim()));
}
// Prefer a different specialty for the second slot only when scores are close.
function chooseMedicine(events,date,slots,selected){
 const ranked=events.map(event=>({event,score:medicinePriority(event,date).score}))
   .sort((a,b)=>b.score-a.score||b.event.publishedAt.localeCompare(a.event.publishedAt)||a.event.id.localeCompare(b.event.id));
 const picks=[];
 while(ranked.length&&picks.length<slots){
  const first=selected[0]||picks[0];
  const fields=specialty(first?.title||'');
  const other=fields.digestive===fields.cardiac?null:fields.digestive?'cardiac':'digestive';
  const index=other?ranked.findIndex(r=>r.score>=ranked[0].score-3&&specialty(r.event.title)[other]):0;
  picks.push(ranked.splice(Math.max(index,0),1)[0].event);
 }
 return picks;
}
export function selectEditions(state,now){
 const date=latestDue(now),week=weekStart(date);
 const editorial=state.editorial??={editions:{},seen:{}};
 const edition=editorial.editions[date]??={date,selectedAt:now,tools:[],medicine:[]};
 edition.medicine=edition.medicine.filter(p=>eligibleReading(state.events[p.id]));
 for(const kind of ['tools','medicine']){
  const weekly=Object.values(editorial.editions).filter(e=>e.date>=week&&e.date<=date).flatMap(e=>e[kind]);
  const daysLeft=7-Math.round((Date.parse(date)-Date.parse(week))/86400000);
  const dailyLimit=Math.min(2,Math.ceil((10-weekly.length+edition[kind].length)/daysLeft));
  const slots=Math.max(0,Math.min(dailyLimit-edition[kind].length,10-weekly.length));
  const earliest = Date.parse(date)-(limits.lookbackDays-1)*86400000;
  if(!slots)continue;
  const unseen=item=>!weekly.some(p=>p.id===item.id)&&editorial.seen[kind+':'+item.id]!==fingerprint(kind,item);
  const chosen=kind==='tools'
    ? Object.values(state.tools).filter(t=>t.scoring.total>=30&&t.firstSeenAt<=now&&unseen(t))
      .sort((a,b)=>b.scoring.total-a.scoring.total||a.id.localeCompare(b.id)).slice(0,slots)
    : chooseMedicine(Object.values(state.events).filter(e=>e.collection==='medicine'&&eligibleReading(e)&&e.evidence!=='title-only'
        &&!retiredSourceIds.includes(e.sourceId)&&e.publishedAt<=now&&(e.coverConfirmed||Date.parse(e.publishedAt)>=earliest)&&unseen(e)),
        date,slots,edition.medicine.map(p=>state.events[p.id]));
  for(const item of chosen){const pick={id:item.id,fingerprint:fingerprint(kind,item),recommendedOn:date};edition[kind].push(pick);editorial.seen[kind+':'+item.id]=pick.fingerprint}
 }
 return editorial;
}
export function editionView(state,now){
 // Read-only exports of older stores get the same deterministic initial picks.
 const editorial=state.editorial||selectEditions({...state},now);
 const date=latestDue(now),week=weekStart(date),editions=Object.values(editorial.editions).filter(e=>e.date>=week&&e.date<=date).sort((a,b)=>b.date.localeCompare(a.date));
 const picks=kind=>editions.flatMap(e=>e[kind]).filter(p=>kind==='tools'||eligibleReading(state.events[p.id]));
 return {date,weekStart:week,timeZone:'Asia/Shanghai',tools:picks('tools'),medicine:picks('medicine'),today:{tools:editorial.editions[date]?.tools.length||0,medicine:editorial.editions[date]?.medicine.filter(p=>eligibleReading(state.events[p.id])).length||0},limits:{weekly:10,daily:2,newsDaily:5,tldrDaily:10}};
}
