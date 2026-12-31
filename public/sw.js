self.addEventListener("install",e=>e.waitUntil(self.skipWaiting()))
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>new Response('<body style="background:#0c1014;color:white;font:18px system-ui;padding:40px">Codex Remote is offline. <a style="color:#69efba" href="/">Retry</a></body>',{headers:{'Content-Type':'text/html'}})))
})
