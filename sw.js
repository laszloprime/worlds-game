// WORLDS service worker. Network-first for the game page and version.json so the
// existing NEW UPDATE banner still works when you're online. Cache fallback when offline.
const CACHE='worlds-c185b7d375b11cf5';
const PRECACHE=[
  './',
  './index.html',
  './version.json',
  './manifest.webmanifest',
  './music/boss.m4a',
  './music/void.m4a',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event=>{
  event.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    await Promise.all(PRECACHE.map(u=>{
      return c.add(new Request(u,{cache:'reload'})).catch(()=>{});
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});

function isVersionOrPage(url){
  const p=url.pathname||'';
  const name=p.split('/').pop();
  if(name==='version.json') return true;
  if(name==='' || name==='index.html' || name==='complete.html' || name==='worlds_game.html' || name==='worlds-offline.html') return true;
  if(url.searchParams && (url.searchParams.has('v')||url.searchParams.has('t'))) {
    if(name==='' || /\.html$/.test(name) || name==='version.json') return true;
  }
  return false;
}

self.addEventListener('fetch', event=>{
  const req=event.request;
  if(req.method!=='GET') return;
  let url;
  try{ url=new URL(req.url); }catch(e){ return; }
  if(url.origin!==self.location.origin) return;
  // never let the worker cache itself incorrectly
  if(/\/sw\.js$/.test(url.pathname)) return;

  const netFirst=req.mode==='navigate' || isVersionOrPage(url);

  event.respondWith((async()=>{
    if(netFirst){
      try{
        const fresh=await fetch(req,{cache:'no-store'});
        if(fresh && fresh.ok){
          const copy=fresh.clone();
          caches.open(CACHE).then(c=>c.put(req, copy)).catch(()=>{});
          // also store a clean index key so offline navigations to ./ still work
          if(req.mode==='navigate' || /index\.html$/.test(url.pathname) || url.pathname.endsWith('/')){
            caches.open(CACHE).then(c=>{
              c.put(new Request('./index.html'), fresh.clone()).catch(()=>{});
              c.put(new Request('./'), fresh.clone()).catch(()=>{});
            }).catch(()=>{});
          }
        }
        return fresh;
      }catch(e){
        const hit=await caches.match(req);
        if(hit) return hit;
        if(req.mode==='navigate'){
          return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
        }
        return Response.error();
      }
    }
    const hit=await caches.match(req);
    if(hit) return hit;
    try{
      const fresh=await fetch(req);
      if(fresh && fresh.ok){
        const copy=fresh.clone();
        caches.open(CACHE).then(c=>c.put(req, copy)).catch(()=>{});
      }
      return fresh;
    }catch(e){
      return hit || Response.error();
    }
  })());
});
