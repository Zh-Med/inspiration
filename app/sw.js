const PREFIX='inspiration-shell-'+encodeURIComponent(new URL(self.registration.scope).pathname)+'-';
const SHELL=PREFIX+'v86';
const FILES=['./','index.html','style.css','reading-feedback.css','reading-feedback.js','app.js','provider-settings.js','summary-client.js','content.js','runtime-config.js','news-dates.js','calendar.js','collection-motion.js','sky-gpu.js','nebula.js','scene.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','paper-gold.webp','paper-blank-1.webp','paper-blank-2.webp','paper-blank-3.webp','paper-blank-4.webp','paper-blank-5.webp','paper-breath.webp'];
self.addEventListener('install',event=>event.waitUntil(caches.open(SHELL).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==SHELL).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||!request.url.startsWith(self.registration.scope))return;
 const relative=new URL(request.url).pathname.slice(new URL(self.registration.scope).pathname.length);
 if(relative.startsWith('api/')||relative.startsWith('data/'))return;
 // Installed links may retain a query. Reuse only the matching launch document.
 const page=relative===''||relative==='index.html'||relative==='ios.html';
 event.respondWith(fetch(request).catch(async()=>{
  const cached=await caches.match(request,{cacheName:SHELL,ignoreSearch:page});
  return cached||new Response('Offline. This item is not cached.',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}});
 }));
});
