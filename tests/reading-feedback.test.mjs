import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {assets} from '../scripts/build-pages.mjs';

const source=await readFile('app/content.js','utf8');
const readerKey='inspiration:reader-v1';
const sample=collection=>({id:collection+'-1',collection,title:'Test article',source:'Publisher',
 url:'https://example.org/'+collection,version:'before',collectedAt:'2026-12-28T02:00:00Z'});
const article=sample('news');
function client(memory=new Map(),options={}){
 const events={};
 const storage={getItem:k=>memory.get(k)??null,removeItem:k=>memory.delete(k),
  setItem(k,v){if(options.fail)throw Error('Quota exceeded');memory.set(k,v)}};
 const context={window:{addEventListener:(type,fn)=>events[type]=fn,SummaryClient:{cached:options.cached||(()=>null),clear(){}}},
  document:{addEventListener(){},dispatchEvent(){}},Event,localStorage:storage};
 vm.runInNewContext(source,context);
 return {app:context.window.Content,events};
}
test('all five collections persist on this device, including long abstracts and both TLDR links',()=>{
 const memory=new Map(),{app}=client(memory);
 const items=['news','tools','medicine','tldr','bloggers'].map(sample);
 items[2].originalAbstract='Complete abstract. '.repeat(500);
 items[3].originalUrl='https://example.org/original';
 items[4].originalBlocks=[{parts:['PRIVATE']}];items[4].summary='UNVERIFIED';
 for(const item of items){
  assert.equal(app.remember(item.id,true,item,{from:'Title',text:item.title}),true);
  assert.equal(app.vote(item,'like'),true);
 }
 app.clear();
 const restored=client(memory).app;
 assert.equal(restored.saved.length,5);
 for(const item of items){
  const f=restored.feedback(item.id);
  assert.equal(f.bookmarked,true);
  assert.equal(f.clips[0].from,'Title');
  assert.equal(f.vote,'like');
 }
 const batch=restored.exportBookmarks([]);
 assert.equal(batch.total,5);
 assert.equal(batch.missingIds.length,0);
 assert.equal(batch.items[2].originalAbstract,items[2].originalAbstract);
 assert.equal(batch.items[3].originalUrl,items[3].originalUrl);
 assert.equal(batch.items[3].url,items[3].url);
 assert.doesNotMatch(memory.get(readerKey),/PRIVATE|UNVERIFIED/);
 assert.doesNotMatch(JSON.stringify(batch),/voteItem|events|votedAt/);
});
test('like, switch and undo are independent from bookmarks and from other stories',()=>{
 const memory=new Map(),{app}=client(memory),other=sample('tldr');
 assert.ok(app.vote(article,'like'));assert.equal(app.saved.length,0);
 assert.ok(app.remember(article.id,true,article));
 assert.ok(app.vote(other,'dislike'));
 assert.ok(app.vote(article,'dislike'));
 assert.equal(app.feedback(article.id).vote,'dislike');
 assert.ok(app.vote(article,'dislike'));
 const after=client(memory).app;
 assert.equal(after.feedback(article.id).vote,'neutral');
 assert.equal(after.feedback(article.id).bookmarked,true);
 assert.equal(after.feedback(other.id).vote,'dislike');
 assert.equal(after.feedback(other.id).bookmarked,false);
 const {events}=JSON.parse(memory.get(readerKey))[article.id];
 assert.deepEqual(events.map(x=>x.vote),['like','dislike','neutral']);
 assert.equal(events[0].replaces,null);
 assert.equal(events[1].replaces,events[0].eventId);
 assert.equal(events[2].replaces,events[1].eventId);
 assert.notEqual(events[2].eventId,events[1].eventId);
});
test('freeze displayed content despite a newer cache, deduplicate passages, keep them through removal',()=>{
 const memory=new Map([['inspiration:content-v1',JSON.stringify({schemaVersion:1,stories:[{...article,version:'later'}],tools:[],digests:{}})]]);
 const {app}=client(memory);
 const first={from:'Title',text:'A quotation',range:{private:'never store DOM'}};
 for(const clip of [first,first,{from:'Original',text:'A quotation'}])assert.ok(app.remember(article.id,true,article,clip));
 assert.equal(app.feedback(article.id).clips.length,2);
 assert.equal(app.saved[0].version,'before');
 assert.doesNotMatch(memory.get(readerKey),/never store DOM/);
 assert.ok(app.remember(article.id,false));
 assert.equal(app.bookmarks.length,0);
 assert.equal(app.exportBookmarks([article]).total,0);
 const next=client(memory).app;
 assert.ok(next.remember(article.id,true,{...article,version:'later',title:'Changed'}));
 const entry=next.exportBookmarks([]).items[0];
 assert.equal(entry.title,article.title);
 assert.equal(entry.clips.length,2);
 assert.notEqual(entry.clips[0].clipId,entry.clips[1].clipId);
 assert.equal(entry.clips[0].version,'before');
});
test('legacy bookmarks, totals and missing items survive edits, clearing keeps them, reset removes them',()=>{
 const memory=new Map([['inspiration:bookmarks',JSON.stringify([article.id,'missing'])],
  ['inspiration:saved-content-v1',JSON.stringify({[article.id]:article})]]);
 const {app}=client(memory);
 assert.ok(app.feedback(article.id).bookmarked);
 assert.ok(app.vote(article,'dislike'));
 app.clear();
 const next=client(memory).app,batch=next.exportBookmarks([]);
 assert.equal(batch.total,2);
 assert.deepEqual(Array.from(batch.missingIds),['missing']);
 assert.equal(batch.items.length,1);
 assert.equal(next.reset(),true);
 const clean=client(memory).app;
 assert.equal(clean.bookmarks.length,0);assert.equal(clean.feedback(article.id).vote,'neutral');
});
test('a storage failure leaves previous state intact and retry saves once',()=>{
 const options={},memory=new Map(),{app}=client(memory,options);
 assert.ok(app.vote(article,'like'));
 options.fail=true;
 const clip={from:'Original',text:'hello'};
 assert.equal(app.remember(article.id,true,article,clip),false);
 assert.equal(app.vote(article,'dislike'),false);
 assert.equal(app.feedback(article.id).vote,'like');
 assert.equal(app.feedback(article.id).bookmarked,false);
 assert.equal(app.feedback(article.id).clips.length,0);
 options.fail=false;
 assert.ok(app.remember(article.id,true,article,clip));
 assert.equal(client(memory).app.feedback(article.id).clips.length,1);
 for(const damaged of ['bad JSON','{"news-1":null}','{"news-1":{"clips":[null]}}']){
  memory.set(readerKey,damaged);
  const reopened=client(memory).app;
  assert.equal(reopened.bookmarks.length,0);
  assert.equal(reopened.vote(article,'dislike'),false);
  assert.equal(memory.get(readerKey),damaged);
 }
});
test('a second tab can update another item without dropping the first or changing cached text',()=>{
 const memory=new Map(),a=client(memory),b=client(memory),other=sample('bloggers');
 assert.ok(a.app.vote(article,'like'));
 assert.ok(b.app.remember(other.id,true,other));
 a.events.storage({key:readerKey});
 assert.equal(a.app.feedback(article.id).vote,'like');
 assert.equal(a.app.feedback(other.id).bookmarked,true);
});
test('capture the validated Summary client result and skip raw blog text',()=>{
 const memory=new Map(),item=sample('bloggers');
 item.fullSummary={summary:'wrong version'};
 item.body='PRIVATE';
 const {app}=client(memory,{cached:()=>({summary:'accepted',scope:'full'})});
 assert.ok(app.remember(item.id,true,item));
 assert.equal(app.exportBookmarks([]).items[0].fullSummary.summary,'accepted');
 assert.doesNotMatch(memory.get(readerKey),/PRIVATE|wrong version/);
});
test('public shell and offline cache include the reader, without review scripts or sample links',async()=>{
 const [html,sw,ui]=await Promise.all(['index.html','sw.js','reading-feedback.js'].map(file=>readFile('app/'+file,'utf8')));
 for(const file of ['reading-feedback.js','reading-feedback.css']){
  assert.ok(assets.includes(file));assert.ok(html.includes(file));assert.ok(sw.includes(file));
 }
 assert.ok(html.indexOf('reading-feedback.js')<html.indexOf('src="app.js"'));
 assert.doesNotMatch(ui,/original\.html|sampleData|obsidian:\/\/|postMessage|fetch\(|clipboard\.read/);
});
