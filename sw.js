const CACHE_NAME = 'carbroker-cache-v15';
const APP_SHELL = ['./car-broker.html', './app.js', './cloud.js', './manifest.json', './icon-192.png', './icon-512.png', './logo.png', './logo-round.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(()=>{})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if(event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // never intercept Firebase / Google API traffic
  if(url.hostname.endsWith('googleapis.com') || url.hostname.endsWith('firebaseio.com') || url.hostname.endsWith('google.com') || url.hostname.endsWith('firebaseapp.com')) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(()=>{});
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
