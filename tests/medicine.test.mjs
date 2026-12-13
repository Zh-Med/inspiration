import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {medicineSearches,parseMedicine} from '../server/medicine.mjs';
import {medicinePriority} from '../server/medicine-priority.mjs';
import {classify} from '../server/domain.mjs';
import {selectNews} from '../server/news-priority.mjs';
import {mergeArticle,collect} from '../server/pipeline.mjs';
import {contentView} from '../server/api.mjs';
import {emptyState,readState} from '../server/store.mjs';

const now='2026-12-13T01:00:00.000Z';
const [gi,heart]=medicineSearches(now);
const response=(...rows)=>JSON.stringify({hitCount:rows.length,resultList:{result:rows}});
const abstractText='<h4>Background</h4>We examined the pathophysiology of disease and evaluated a therapeutic target. '+
  'Results in the study group were compared with controls. '.repeat(15)+'P &lt; 0.05. Final paragraph.';
const paper={id:'12345',source:'MED',doi:'10.1234/example',firstPublicationDate:'2026-12-03',language:'eng',
  journalInfo:{journal:{title:'Example journal'}},pubTypeList:{pubType:['Journal Article']},title:'Intestinal barrier integrity in colitis',abstractText};
const cardiac={...paper,title:'Drug development for heart failure',id:'23456',doi:'10.1234/heart'};

test('specialty searches are distinct, bounded to the due Beijing date, and require no AI term',()=>{
  assert.equal(medicineSearches('2026-12-12T23:59:59Z')[0].url.includes('2026-12-13'),false);
  for(const [source,topic] of [[gi,'colitis'],[heart,'coronary']]){
    const params=new URL(source.url).searchParams,query=params.get('query');
    assert.equal(params.get('resultType'),'core');
    assert.ok(query.includes('FIRST_PDATE:[2026-11-14 TO 2026-12-13]'));
    for(const term of [topic,'drug development','pathophysiology','HAS_ABSTRACT:y'])assert.ok(query.includes(term));
    assert.doesNotMatch(query,/\bAI\b/i);
  }
  assert.equal(classify('Crohn’s disease').category,'消化内科');
  assert.equal(classify('Coronary flow reserve').category,'心内科');
  assert.equal(classify('AI agents with a gut feeling').collection,'news');
});

test('indexed papers require matching topics, intact abstracts, reliable identities and valid dates',()=>{
  const invalid=[{source:'PPR'},{firstPublicationDate:'2026-12-14'},{firstPublicationDate:'2026-11-13'},
    {firstPublicationDate:'2026-11-31'},{doi:''},{language:'deu'},{abstractText:''},{abstractText:abstractText+'…'},
    {abstractText:abstractText+' [truncated]'},{abstractText:'Background observations only. '.repeat(12),title:'Liver disease'},
    {pubTypeList:{pubType:['Retracted Publication']}},{title:'Study protocol for liver disease'},{title:'Colitis: Design of a randomized trial'},{title:'Gastric disease: a case report'},cardiac];
  const {papers}=parseMedicine(response(...invalid.map(changes=>({...paper,...changes})),paper),gi,now);
  assert.equal(papers.length,1);
  assert.equal(papers[0].excerpt,abstractText.replace('<h4>Background</h4>','Background\n').replace('&lt;','<'));
  assert.equal(papers[0].title,paper.title);
  assert.equal(parseMedicine(response(),heart,now).papers.length,0);
  assert.throws(()=>parseMedicine('{}',heart,now),/Invalid Europe PMC/);
});

test('public index intake checks license and attribution while local research keeps the wider set',()=>{
  const records=response(paper,{...paper,id:'12346',license:'cc by'},
    {...paper,id:'12347',license:'cc by-nc',authorString:'Research Group'},
    {...paper,id:'12348',license:'CC-BY',authorString:'Research Group'});
  assert.equal(parseMedicine(records,gi,now).papers.length,4);
  const {papers}=parseMedicine(records,gi,now,{publicBuild:true});
  assert.deepEqual(papers.map(p=>[p.pmid,p.authors,p.license]),[['12348','Research Group','CC BY']]);
});

test('ranking rewards mechanism and drug research once, independent of corporate launches',()=>{
  const drug={title:cardiac.title,excerpt:'Phase II trial',abstractComplete:true};
  const mechanism={title:'Pathophysiology of gastric disease',abstractComplete:true};
  const release={title:'Introducing a clinical AI model',evidence:'official-claim'};
  const score=e=>medicinePriority(e).score;
  assert.ok(score(mechanism)>score(release));
  assert.ok(score(drug)>score(release));
  assert.equal(score(drug),score({...drug,excerpt:drug.excerpt.repeat(30)}));
  assert.ok(score({...drug,excerpt:'The mechanism of action.'})>score(drug));
  assert.ok(score({title:'Coronary flow reserve'})>score({title:'Coronary disease',excerpt:'Measured coronary flow reserve.'}));
});

test('same DOI merges across journals and indexes, distinct DOIs with matching titles stay separate',()=>{
  const s=emptyState(),event=parseMedicine(response(paper),gi,now).papers[0];
  mergeArticle(s,event);
  mergeArticle(s,{...event,id:'other',title:'Other formatting',url:'https://example.org/paper',doi:paper.doi.toUpperCase()});
  assert.equal(s.events[event.id].evidenceSources.length,2);
  mergeArticle(s,{...event,id:'third',url:'https://example.org/new',doi:paper.doi+'2'});
  assert.equal(Object.keys(s.events).length,2);
});

test('full run selects and exports papers, retries and partial failures preserve picks without polluting News',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'medicine-'));
  try{
    const extra={...paper,title:'Liver disease',id:'9876',doi:'10.1234/other',abstractText:'This study concerns a signaling mechanism. '.repeat(6)};
    const args={now,dir,feedConfig:[],medicineConfig:[gi,heart],searchConfig:[],enrich:false,
      request:async url=>({body:url===gi.url?response(paper,extra):response(cardiac)})};
    const run=await collect(args);
    assert.equal(run.newEvents,2);
    assert.deepEqual(run.sourceCounts[gi.id],{hits:2,parsed:2,accepted:2,selected:1});
    assert.equal((await collect(args)).newEvents,0);
    const partial=await collect({...args,request:async url=>url===gi.url?{body:'{}'}:args.request(url)});
    assert.equal(partial.failures.length,1);
    const state=await readState(dir),view=contentView(state,now);
    assert.equal(Object.keys(state.events).length,2);
    assert.equal(view.stories.length,2);
    assert.deepEqual(Object.keys(view.digests),[]);
    for(const event of view.stories){
      assert.equal(event.contentKind,'paper');
      assert.equal(event.evidence,'indexed-abstract');
      assert.equal(event.url,'https://doi.org/'+event.doi);
      assert.match(event.originalAbstract,/Final paragraph\.$/);
      assert.ok(event.indexUrl.endsWith(event.pmid));
    }
    const next=await collect({...args,now:'2026-12-14T01:00:00.000Z'});
    assert.equal(next.newEvents,1);
    assert.equal(contentView(await readState(dir),next.startedAt).stories[0].doi,extra.doi);
  }finally{await rm(dir,{recursive:true,force:true})}
});

test('News uses concrete evidence from excerpts, keeping original wording and major events',()=>{
  const events=['AI funding round','An interactive demo','Introducing a new model'].map((title,i)=>({
    id:String(i),sourceId:'source',title,collection:'news',evidence:i===2?'official-claim':'media-report',publishedAt:now}));
  events[1].title='A weekend experiment';
  events[1].excerpt='We tested an open-source prototype.';
  assert.deepEqual(selectNews(events,2).map(e=>e.title),['Introducing a new model','A weekend experiment']);
});

test('close scores allow breadth, a weak second specialty does not displace a stronger paper',()=>{
  const viewFor=other=>{
    const state=emptyState();
    const repeat={...paper,doi:'10.1234/second',id:'321',title:'Intestinal barrier integrity in Crohn’s disease'};
    for(const event of [...parseMedicine(response(paper,repeat),gi,now).papers,...parseMedicine(response(other),heart,now).papers])mergeArticle(state,event);
    return contentView(state,now).stories.map(e=>e.category);
  };
  assert.deepEqual(viewFor({...cardiac,firstPublicationDate:'2026-11-30'}),['消化内科','心内科']);
  assert.deepEqual(viewFor({...cardiac,title:'Heart failure',abstractText:'Observations on signaling in a small sample. '.repeat(5)}),['消化内科','消化内科']);
});
