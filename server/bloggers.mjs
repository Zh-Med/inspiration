import {canonical,hash,iso,latestDue,plain,windowFor} from './domain.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {bloggerSources} from './config.mjs';

const DAY=86400000;
const MAX_BYTES=4_000_000;
const newest=(a,b)=>b.publishedAt.localeCompare(a.publishedAt)||a.id.localeCompare(b.id);

// These feeds provide a teaser. Only fetch known public article paths.
function articlePage(url){
 const u=new URL(url);
 if(u.search||u.hash||u.username||u.password)return null;
 if(u.origin==='https://maggieappleton.com'&&/^\/[a-z0-9-]+$/.test(u.pathname))return u.href;
 if((u.origin==='https://www.jeffgeerling.com'&&/^\/blog\/\d{4}\/[\w-]+\/?$/.test(u.pathname))||
    (u.origin==='https://minimaxir.com'&&/^\/\d{4}\/\d{2}\/[\w-]+\/?$/.test(u.pathname)))return u.href.replace(/\/?$/,'/');
 return null;
}

// Node 22 may not use the Mac's HTTPS proxy. Retry only a connection timeout or reset,
// never an HTTP rejection. No curl config, cookies, redirects or arbitrary URLs.
async function retryConnection(url){
 if(!bloggerSources.some(feed=>feed.url===url)&&articlePage(url)!==url)throw Error('Unknown blogger source');
 const {stdout}=await promisify(execFile)('curl',['-q','--silent','--max-time','30',
  '--max-filesize',String(MAX_BYTES),'--user-agent','Inspiration/0.3 (personal read-only research radar)',
  '--write-out','%{http_code}',url],{maxBuffer:MAX_BYTES+3,timeout:32000});
 const status=stdout.slice(-3);
 if(status!=='200'){
  const error=Error('HTTP '+status);
  if(['403','429'].includes(status))error.retryAt=new Date(Date.now()+3600000).toISOString();
  throw error;
 }
 return {body:stdout.slice(0,-3)};
}

// Keep the same small allowlist when rebuilding from historical state.
function readingHint(hint){
 const {kind,text}=hint||{};
 if(!['description','headings'].includes(kind)||typeof text!=='string'||
    text.length<10||text.length>180||text.split(/\s+/).length>25||
    /[<>@\u0000-\u001f\ufffd]|https?:\/\//i.test(text))return {evidence:'title-only'};
 return {readingHint:{kind,text},evidence:'feed-preview'};
}

export function bloggerPost(row,feed,now){
 const url=canonical(row.url),publishedAt=iso(row.publishedAt),title=plain(row.title,500);
 if(!url||new URL(url).origin!==new URL(feed.url).origin||!title||!publishedAt||publishedAt>now||row.restricted)return null;
 return {id:'blog-'+hash(url),collection:'bloggers',category:'Bloggers',sourceId:feed.id,source:feed.name,
  title,english:title,url,publishedAt,sourceUpdatedAt:iso(row.updatedAt),collectedAt:now,firstSeenAt:now,
  ...readingHint(row.readingHint)};
}

async function readOriginal(post,row,old,source,parse,run){
 const markup=row.bodyMarkup||(post.sourceId==='blog-simon-entries'&&row.summaryMarkup);
 const page=articlePage(post.url);
 const setBody=async (html,kind)=>{
  if(!html||/class=["']paywall|paid subscribers only|this post is for (paying |paid )?subscribers|subscribe to (read|continue) (the |this )?(rest|full post)/i.test(html))return;
  const blocks=await parse(html,kind,post.url);
  if(!blocks.length)return;
  const last=blocks.at(-1).parts.map(p=>p.text||p).join('').trim();
  if(/^(read more|continue reading|read the full (article|post))\s*[→…]*$/i.test(last))return;
  post.originalBlocks=blocks;
  post.textSource=kind==='blog-page'?'page':'feed';
  post.evidence='author-commentary';
 };
 if(markup){
  try{await setBody(markup,'blog-feed-body')}
  catch{run.failures.push({source:post.id,error:'Cannot parse blog body'})}
 }else if(page){
  if(old?.textSource==='page'&&old.sourceUpdatedAt===post.sourceUpdatedAt&&old.title===post.title){
   post.originalBlocks=old.originalBlocks;post.textSource='page';post.evidence=old.evidence;
  }else{
   await source(post.id,page,html=>setBody(html,'blog-page'),{etag:null,lastModified:null,maxBytes:2_000_000},retryConnection);
  }
 }
}

// Coverage is a reconstruction from feed timestamps, not notification telemetry.
export function bloggerCoverage(posts,date,days=30){
 const end=Date.parse(windowFor(date).end),start=end-days*DAY;
 const counts=Array(days).fill(0);
 for(const item of posts){
  const slot=Math.floor((Date.parse(item.publishedAt)-start)/DAY);
  if(slot>=0&&slot<days)counts[slot]++;
 }
 const emptyDates=[];
 let gap=0,longestGap=0;
 counts.forEach((count,i)=>{
  gap=count?0:gap+1;
  longestGap=Math.max(longestGap,gap);
  if(!count)emptyDates.push(new Date(start+(i+1)*DAY).toISOString().slice(0,10));
 });
 return {days,through:date,articles:counts.reduce((a,b)=>a+b,0),activeDays:days-emptyDates.length,emptyDates,longestGap};
}

// Public Pages and history retain only link metadata and a bounded publisher hint.
export function bloggerLinks(shelf){
 if(!shelf)return shelf;
 return {...shelf,items:shelf.items.map(({id,collection,category,sourceId,source,title,english,url,
  publishedAt,sourceUpdatedAt,collectedAt,firstSeenAt,bodyHash,readingHint:hint})=>({
   id,collection,category,sourceId,source,title,english,url,publishedAt,sourceUpdatedAt,collectedAt,firstSeenAt,
   ...(bodyHash?{bodyHash}:{}),...readingHint(hint)
  }))};
}

export async function collectBloggers({state,run,now,config,source,parse,linksOnly=false}){
 const date=latestDue(now),end=windowFor(date).end;
 const previous=state.bloggers||{items:[]},fresh=new Map(),rowsById=new Map();
 // Keep this channel independent of event clustering and News source health.
 // Fetch an unconditional snapshot so a post past today's cutoff cannot be lost to a 304 tomorrow.
 const queue=[...config];
 async function worker(){
  while(queue.length){
   const feed=queue.shift();
   await source(feed.id,feed.url,async body=>{
    const rows=await parse(body,'bloggers');
    const posts=[];
    for(const row of rows){
     const post=bloggerPost(row,feed,now);
     if(!post)continue;
     posts.push(post);
     if(post.publishedAt<end){fresh.set(post.id,post);if(!linksOnly)rowsById.set(post.id,row)}
    }
    if(rows.length&&!posts.length&&!rows.every(r=>r.restricted))throw Error('No valid dated blog posts');
    run.sourceCounts[feed.id]={parsed:rows.length,accepted:posts.length,oldest:posts.sort(newest).at(-1)?.publishedAt||null};
    run.feeds++;
   },{etag:null,lastModified:null,maxBytes:MAX_BYTES,timeoutMs:30000},retryConnection);
  }
 }
 await Promise.all(Array.from({length:3},worker));
 // Keep cached entries on transient errors, but retire sources dropped from the roster.
 const active=new Set(config.map(feed=>feed.id));
 const pool=new Map(previous.items.filter(post=>active.has(post.sourceId)).map(post=>[post.id,post]));
 for(const [id,post] of fresh){
  const old=pool.get(id);
  if(old)post.firstSeenAt=old.firstSeenAt;
  pool.set(id,post);
 }
 const items=[...pool.values()].sort(newest).slice(0,10);
 for(const post of items){
  const row=rowsById.get(post.id);
  if(row)await readOriginal(post,row,previous.items.find(p=>p.id===post.id),source,parse,run);
 }
 const changed=items.length!==previous.items.length||items.some((p,i)=>{
  const old=previous.items[i];
  return p.id!==old?.id||p.title!==old.title||p.publishedAt!==old.publishedAt||
   p.textSource!==old.textSource||JSON.stringify(p.readingHint)!==JSON.stringify(old.readingHint)||
   JSON.stringify(p.originalBlocks)!==JSON.stringify(old.originalBlocks);
 });
 state.bloggers={checkedAt:now,hintVersion:1,updatedAt:changed?now:previous.updatedAt||null,items};
 for(const feed of config){
  const stat=run.sourceCounts[feed.id];
  if(stat)stat.selected=items.filter(p=>p.sourceId===feed.id).length;
 }
 run.bloggers={sources:config.length,healthy:config.filter(f=>run.sourceCounts[f.id]).length,
  selected:items.length,withOriginal:items.filter(p=>p.originalBlocks?.length).length,
  added:items.filter(p=>!previous.items.some(old=>old.id===p.id)).length,
  coverage:[30,60].map(days=>bloggerCoverage(fresh.values(),date,days))};
}
