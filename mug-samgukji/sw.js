// 성문 앞에서 서비스 워커: 같은 폴더 파일만 캐시해 오프라인 실행을 돕는다.
// 새 버전을 배포하면 CACHE_NAME과 index.html의 ?v= 숫자를 함께 올린다.
//
// v19부터 코드 파일(HTML·CSS·JS·JSON)은 네트워크 우선이다. 이전의 캐시 우선
// 방식은 배포 후 첫 접속에서 옛 CSS를 그대로 보여줘 "고쳤는데 그대로"가 됐다.
// 네트워크 우선이면 온라인에서는 항상 최신 파일을 받고(ETag 재검증이라
// 안 바뀐 파일은 304로 가볍다), 오프라인에서만 캐시를 쓴다.
const CACHE_NAME = 'mug-samgukji-v41';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icon.svg',
  './assets/map.webp',
  './data/fortresses.json',
  './data/generals.json',
  './data/members.json',
  './data/troopTypes.json',
  './src/main.js',
  './src/ui.js',
  './src/state.js',
  './src/war.js',
  './src/ai-users.js',
  './src/hero.js',
  './src/economy.js',
  './src/combat.js',
  './src/data.js',
  './src/missions.js',
  './src/meta.js',
  './src/audio.js',
  './src/portraits.js',
  './src/text.js',
  './src/war-config.js',
  './src/ui-helpers.js',
  './src/ui-features.js',
  './src/traits.js',
  './src/strategy.js',
  './src/retention.js',
  './src/monetization.js',
  './src/multiplayer.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache: 'reload'로 HTTP 캐시(GitHub Pages max-age=600)를 우회해
      // 새 캐시에 옛 파일이 들어가지 않게 한다.
      .then((cache) => Promise.all(ASSETS.map((asset) =>
        fetch(new Request(asset, { cache: 'reload' }))
          .then((response) => {
            if (!response.ok) throw new Error(asset + ' ' + response.status);
            return cache.put(asset, response);
          }))))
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

// 코드 파일은 네트워크 우선(최신 보장), 그 외 정적 파일은 캐시 우선.
// 오프라인이면 캐시로 떨어지고, 페이지 이동은 캐시된 첫 화면으로 돌려준다.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const isCode = event.request.mode === 'navigate' ||
    /\.(?:html|css|js|json|webmanifest)$/.test(url.pathname) ||
    url.pathname.endsWith('/');
  if (isCode) {
    event.respondWith(
      // no-cache: HTTP 캐시를 쓰더라도 서버에 재검증해 옛 파일을 피한다.
      fetch(event.request, { cache: 'no-cache' }).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => caches.match(event.request, { ignoreSearch: true })
        .then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(event.request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
