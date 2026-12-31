// パオタイムズ（旧 ゾウさんの毎日朝刊）の service worker。
// ・今日の分（data\ の中）は、いつも新しく取りに行く。ためこまない（古い朝刊を出さない）
// ・画面（html・js・css・アイコン）は、ネットがあれば新しいものを取り、取れないときだけ前に取ったものを出す
// ・動画・音声（video\・audio\）はためこまない（大きいので。ブラウザの普通の読みこみに任せる）
// ・通知（Web Push）の受け口もここに書く（2026-12-30。zou-push-sw.js は作らないことにした。二重に出ないよう 1 か所だけ）
const 版 = "zou-shell-v16";
const 画面 = ["asakan.html", "asakan.js", "asakan.css", "data.js", "manifest.webmanifest",
              "img/zou.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];


self.addEventListener("install", e => {
  e.waitUntil(caches.open(版).then(c => Promise.allSettled(画面.map(u => c.add(new Request(u, { cache: "reload" }))))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== 版).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  const 道 = u.pathname;
  if (/\/(video|audio)\//.test(道) || /\.(mp4|m4a)$/.test(道)) return;          // 動画・音声は触らない
  if (/\/data\//.test(道) || /push-config\.json$/.test(道)) {                    // 今日の分・索引は、いつも新しく
    e.respondWith(fetch(r, { cache: "no-store" }));
    return;
  }
  e.respondWith(fetch(r, { cache: "no-cache" }).then(res => {
    if (res.ok) { const 写し = res.clone(); caches.open(版).then(c => c.put(r, 写し)); }
    return res;
  }).catch(() => caches.match(r, { ignoreSearch: true })));
});
// 通知を受ける：send_push.py が送る {"title","body","url"} を出す。形がおかしくても、必ず 1 通は出す（iPhone は出さないと購読を切る）
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  const 題 = String(d.title || "パオタイムズ").slice(0, 60);
  const 文 = String(d.body || "今日の朝刊ができました。").slice(0, 120);
  let 行き先 = "asakan.html?src=push";
  try { const u = new URL(d.url || 行き先, self.registration.scope); if (u.origin === location.origin) 行き先 = u.href; } catch (_) { /* 既定のまま */ }
  e.waitUntil(self.registration.showNotification(題, { body: 文, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: 行き先 }, tag: "zou-daily" }));
});
// 通知のタップ：今日の朝刊のホームを開く（開いていれば、そこへ）
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const 行き先 = new URL((e.notification.data && e.notification.data.url) || "asakan.html?src=push", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(ws => {
    for (const w of ws) { if ("focus" in w) { w.navigate && w.navigate(行き先); return w.focus(); } }
    return self.clients.openWindow(行き先);
  }));
});
