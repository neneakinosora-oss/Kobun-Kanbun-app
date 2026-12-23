const CACHE='koten-v2';
const files=['/','/index.html','/style.css','/app.js','/study.js','/icons.js','/history.js','/firebase-sync.js',
  '/manifest.webmanifest','/assets/kobun.webp','/assets/kanbun.webp',
  '/assets/icon.svg','/assets/icon-192.png','/assets/icon-512.png',
  '/data/kobun.json','/data/syntax.json','/data/kanji.json'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(files))));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys()) if(k.startsWith('koten-') && k!==CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==location.origin||!files.includes(url.pathname)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    try{
      const res=await fetch(event.request,{signal:AbortSignal.timeout(5000)});
      if(res.ok){await cache.put(url.pathname,res.clone());return res}
      return (await cache.match(url.pathname))||res;
    }catch{return (await cache.match(url.pathname))||Response.error()}
  })());
});
