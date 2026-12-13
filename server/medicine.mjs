import {medicinePriority, specialty} from './medicine-priority.mjs';
import {latestDue, normalizeArticle, plain, validDay} from './domain.mjs';
import {limits} from './config.mjs';

// Query each specialty separately so the larger literature cannot crowd out the other.
const pageSize = 25;
const specialties = {
  digestive: ['gastrointestinal','gastric','intestinal','gut','Crohn','colitis','inflammatory bowel disease','hepatitis','hepatic','liver','cirrhosis','pancreatitis','biliary','esophageal','endoscopy'],
  cardiac: ['cardiac','heart failure','coronary','myocardial','cardiomyopathy','atrial fibrillation','atherosclerosis','hypertension','aortic stenosis','echocardiography']
};
const topics = ['pathophysiology','pathogenesis','mechanism','signaling','therapeutic target','drug discovery','drug development','inhibitor','agonist','antibody','placebo','phase II','phase III','endoscopy','cardiac imaging','fractional flow reserve'];
const terms = (field,words) => '('+words.map(word=>field+':"'+word+'"').join(' OR ')+')';
const startDate = now => new Date(Date.parse(latestDue(now))-(limits.lookbackDays-1)*86400000).toISOString().slice(0,10);

export function medicineSearches(now){
  return Object.entries(specialties).map(([area,words])=>{
    const query = ['SRC:MED','LANG:eng','HAS_ABSTRACT:y',`FIRST_PDATE:[${startDate(now)} TO ${latestDue(now)}]`,
      terms('TITLE',words),terms('TITLE_ABS',topics)].join(' AND ');
    const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
    url.search = new URLSearchParams({query,resultType:'core',format:'json',pageSize:String(pageSize)});
    return {id:'europepmc-'+area,area,url:url.href};
  });
}

// Europe PMC core records contain the indexed abstract, sometimes with inline
// markup. Strip only markup, preserving inequalities, paragraphs and all results.
function abstractText(value){
  if(typeof value!=='string'||value.length>64000)return '';
  return value.replace(/<\/?(?:h[1-6]|p|br|div)\b[^>]*>/gi,'\n')
    .replace(/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\/?>/gi,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
    .replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/[ \t]+/g,' ')
    .replace(/ *\n\s*/g,'\n').trim();
}

// Indexing can lag behind publication. Check the article's wording as well as its type.
const excludedTitle = /^(?:retract|correction|erratum|expression of concern)|\b(?:study protocol|protocol (?:for|of)|trial protocol|case reports?|(?:design|rationale) (?:and (?:design|rationale) )?of [^.!?]{0,120}\btrial)\b/i;

export function parseMedicine(body,search,now,{publicBuild=false}={}){
  const data = JSON.parse(body), rows = data?.resultList?.result;
  if(!Array.isArray(rows)||!Number.isInteger(data.hitCount)||(!rows.length&&data.hitCount>0))throw Error('Invalid Europe PMC search response');
  const papers = [];
  for(const row of rows.slice(0,pageSize)){
    if(row?.source!=='MED'||row.language!=='eng'||!/^\d+$/.test(row.id)||!validDay(row.firstPublicationDate))continue;
    const license=String(row.license||'').trim().toLowerCase().replace(/[-_]/g,' ');
    const authors=typeof row.authorString==='string'&&row.authorString.length<=4000?plain(row.authorString,4000):'';
    const attributed=!!authors&&['cc by','cc0','cc 0'].includes(license);
    if(publicBuild&&!attributed)continue;
    const publishedAt = row.firstPublicationDate;
    if(publishedAt<startDate(now)||publishedAt>latestDue(now))continue;
    const types = row.pubTypeList?.pubType;
    if(!Array.isArray(types)||types.some(t=>/retract|erratum|correction|expression of concern|preprint|editorial|comment|letter|case reports?/i.test(t)))continue;
    const title = row.title, excerpt = abstractText(row.abstractText);
    if(typeof title!=='string'||title.length>2000||!specialty(title)[search.area]||excludedTitle.test(title))continue;
    if(excerpt.length<150||/abstract truncated|no abstract available|\[truncated\]|\uFFFD|(?:…|\.\.\.)\s*$/i.test(excerpt))continue;
    const doi = row.doi;
    if(typeof doi!=='string'||!/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(doi))continue;
    const journal = plain(row.journalInfo?.journal?.title,200);
    if(!journal)continue;
    const source = {id:search.id,name:journal,collection:'medicine',evidence:'indexed-abstract',requireAbstract:true};
    const event = normalizeArticle({title,url:'https://doi.org/'+doi,publishedAt,excerpt,excerptKind:'abstract',abstractComplete:true},source,now);
    if(!event)continue;
    if(attributed){
      event.authors=authors;
      event.license=license==='cc by'?'CC BY':'CC0';
    }
    Object.assign(event,{collection:'medicine',contentKind:'paper',category:search.area==='digestive'?'消化内科':'心内科',
      articlePublishedAt:event.publishedAt,abstractComplete:true,excerptKind:'abstract',doi,pmid:row.id,
      indexUrl:'https://europepmc.org/article/MED/'+row.id,publicationTypes:types.map(t=>plain(t,100))});
    const {signals} = medicinePriority(event);
    if(signals.mechanism||signals.drug||signals.technique)papers.push(event);
  }
  return {hits:data.hitCount,parsed:rows.length,papers};
}
