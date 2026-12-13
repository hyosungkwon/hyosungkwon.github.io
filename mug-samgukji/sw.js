// 성문 앞에서 서비스 워커: 같은 폴더 파일만 캐시해 오프라인 실행을 돕는다.
// 새 버전을 배포하면 CACHE_NAME을 올려 옛 캐시를 버린다.
const CACHE_NAME = 'mug-samgukji-v17';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icon.svg',
  './data/fortresses.json',
  './data/generals.json',
  './data/members.json',
  './data/troopTypes.json',
  './src/main.js',
  './src/ui.js',
  './src/state.js',
  './src/war.js',
  './src/hero.js',
  './src/economy.js',
  './src/combat.js',
  './src/data.js',
  './src/missions.js',
  './src/meta.js',
  './src/audio.js',
  './src/portraits.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// 캐시 우선, 없으면 네트워크에서 받아 캐시에 넣는다. 페이지 이동이
// 오프라인에서 실패하면 캐시된 첫 화면으로 돌려준다.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(event.request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => cached || caches.match('./index.html'));
      return cached || network;
    })
  );
});
