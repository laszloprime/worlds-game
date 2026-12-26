// WORLDS service worker (v149: reliable offline + Home Screen launch).
// Online: network-first for the game page and version.json so the NEW UPDATE banner still works.
// Offline / slow network: navigations (./, ./index.html, ?source=pwa, ?v=...) are served from the cached ./index.html.
const CACHE='worlds-80f47f4c6d704e13';
const PRECACHE=[
  './',
  './index.html',
  './complete.html',
  './version.json',
  './manifest.webmanifest',
  './music/boss.m4a',
  './music/void.m4a',
  './music/glubbb_hai.mp3',
  './music/glubbb_hai2.mp3',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './level-glubbb/',
  './level-glubbb/index.html',
  './level-glubbb/version.json'
];
const NET_TIMEOUT=4000;

self.addEventListener('install', event=>{
  event.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    // the game page itself must be cached, otherwise fail the install and retry next time
    await c.add(new Request('./index.html',{cache:'reload'}));
    try{ const r=await c.match('./index.html'); if(r) await c.put('./', r.clone()); }catch(e){}
    await Promise.all(PRECACHE.map(u=>{
      if(u==='./index.html'||u==='./') return null;
      return c.add(new Request(u,{cache:'reload'})).catch(()=>{});
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith('worlds-')&&k!==CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});

function scopeUrl(rel){ return new URL(rel, self.registration.scope).href; }

function pageKeyFor(url){
  const scopePath=new URL(self.registration.scope).pathname;
  const rel=url.pathname.startsWith(scopePath)?url.pathname.slice(scopePath.length):url.pathname.replace(/^\//,'');
  if(rel==='complete.html') return './complete.html';
  if(rel==='level-glubbb' || rel==='level-glubbb/' || rel==='level-glubbb/index.html') return './level-glubbb/index.html';
  return './index.html';
}

async function matchAny(keys){
  for(const k of keys){
    try{ const hit=await caches.match(scopeUrl(k),{ignoreSearch:true}); if(hit) return hit; }catch(e){}
  }
  return null;
}

async function cachedPage(req, url){
  const key=pageKeyFor(url);
  const order=key==='./index.html'?['./index.html','./']:[key, key.replace(/index\.html$/,''), './index.html','./'];
  const hit=await matchAny(order);
  if(hit) return hit;
  try{ const h=await caches.match(req,{ignoreSearch:true}); if(h) return h; }catch(e){}
  return null;
}

function fetchWithTimeout(req, ms){
  return new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(new Error('timeout')), ms);
    fetch(req,{cache:'no-store'}).then(r=>{ clearTimeout(t); resolve(r); }, e=>{ clearTimeout(t); reject(e); });
  });
}

async function storePage(req, url, fresh){
  try{
    const c=await caches.open(CACHE);
    const key=pageKeyFor(url);
    await c.put(scopeUrl(key), fresh.clone());
    if(key==='./index.html') await c.put(scopeUrl('./'), fresh.clone());
    if(key==='./level-glubbb/index.html') await c.put(scopeUrl('./level-glubbb/'), fresh.clone());
  }catch(e){}
}

// audio / video: serve byte ranges from the cached full file (Safari asks with Range: bytes=0-)
async function ranged(req, hit){
  const range=req.headers.get('range');
  if(!range || hit.status!==200) return hit;
  const m=/bytes=(\d*)-(\d*)/.exec(range);
  if(!m) return hit;
  const buf=await hit.clone().arrayBuffer();
  const size=buf.byteLength;
  let start=m[1]===''?null:parseInt(m[1],10), end=m[2]===''?null:parseInt(m[2],10);
  if(start===null){ start=Math.max(0,size-(end||0)); end=size-1; }
  if(end===null||end>=size) end=size-1;
  if(start>=size) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  const body=buf.slice(start,end+1);
  const h=new Headers(hit.headers);
  h.set('Content-Range','bytes '+start+'-'+end+'/'+size);
  h.set('Content-Length',String(body.byteLength));
  h.set('Accept-Ranges','bytes');
  return new Response(body,{status:206,statusText:'Partial Content',headers:h});
}

self.addEventListener('fetch', event=>{
  const req=event.request;
  if(req.method!=='GET') return;
  let url;
  try{ url=new URL(req.url); }catch(e){ return; }
  if(url.origin!==self.location.origin) return;
  if(/\/sw\.js$/.test(url.pathname)) return;

  const name=url.pathname.split('/').pop();
  const isNav=req.mode==='navigate' || (req.headers.get('accept')||'').includes('text/html') && /\.html$/.test(name);
  const isVersion=name==='version.json';
  const isMedia=/\.(m4a|mp3|ogg|wav)$/.test(name);

  event.respondWith((async()=>{
    if(isNav){
      try{
        const fresh=await fetchWithTimeout(req, NET_TIMEOUT);
        if(fresh && fresh.ok && !fresh.redirected){ storePage(req, url, fresh); return fresh; }
        if(fresh && fresh.ok){ storePage(req, url, fresh); return fresh; }
        const hit=await cachedPage(req, url);
        return hit || fresh;
      }catch(e){
        const hit=await cachedPage(req, url);
        return hit || Response.error();
      }
    }
    if(isVersion){
      try{
        const fresh=await fetchWithTimeout(req, NET_TIMEOUT);
        if(fresh && fresh.ok){
          const copy=fresh.clone();
          caches.open(CACHE).then(c=>c.put(scopeUrl(url.pathname.includes('/level-glubbb/')?'./level-glubbb/version.json':'./version.json'), copy)).catch(()=>{});
          return fresh;
        }
      }catch(e){}
      const hit=await matchAny(url.pathname.includes('/level-glubbb/')?['./level-glubbb/version.json','./version.json']:['./version.json']);
      // offline: answer quietly with the cached build id (same build, so no false update banner)
      return hit || new Response('{}',{status:200,headers:{'Content-Type':'application/json'}});
    }
    let hit=null;
    try{ hit=await caches.match(req,{ignoreSearch:true}); }catch(e){}
    if(hit) return isMedia ? ranged(req, hit) : hit;
    try{
      const fresh=await fetch(req);
      if(fresh && fresh.ok && fresh.status===200){
        const copy=fresh.clone();
        caches.open(CACHE).then(c=>c.put(req, copy)).catch(()=>{});
      }
      return fresh;
    }catch(e){
      return Response.error();
    }
  })());
});
