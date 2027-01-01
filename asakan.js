// パオタイムズ（旧 ゾウさんの毎日朝刊。アプリの画面）。
// 読むもの：data/choukan/today.json（最新）・日付.json（バックナンバー）・index.json（一覧）。形は docs/アプリの形_毎日朝刊.md。
// 画面：ホーム → 動画（無い日・文字で読むときはスライド）→ おわりの一覧 → 4択（quiz.html）。
// 声と動画は today.json の video.url / audio.url があれば流す。無ければスライドの字幕だけで動く。
"use strict";

const Q = new URLSearchParams(location.search);
const app = document.getElementById("app");
const ctaBox = document.getElementById("cta");
const 番組名 = "パオタイムズ";   // 名前を変えるときは、ここと manifest.webmanifest・asakan.html・choukan_build.py の「題名」・send_push.py の「番組名」
const 名前 = { hana: "ハナちゃん", pao: "パオやん" };
const 再利用の注意 = "音声・動画の再利用はできません。";

const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// 言葉の切れ目だけで折る
const wbr = s => esc(s).replace(/([ぁ-ん])(?=[一-龥ァ-ヶ0-9A-Za-z「（])|([、。」）])(?=[^、。」）\s<&])/g, "$&<wbr>").replace(/か<wbr>月/g, "か月")
  // 「2027年4月」「73.0％」のような数と単位のかたまりは、途中で折らない（2026-12-31。吹き出しで「2027年／4月」と折れた）
  .replace(/(?<![A-Za-z])\d[\d.,]*(?:年度|年|か月|月|日|万円|円|万人|人|ポイント|倍|割|％|%)(?:\d[\d.,]*(?:年度|年|か月|月|日|％|%))*/g, '<span class="nb">$&</span>');
const pad = n => String(n).padStart(2, "0");
const 保存 = {
  読む(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } },
  書く(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 容量いっぱい・プライベート閲覧では何もしない */ } },
};
const 今日の日付 = () => { const n = new Date(); return n.getFullYear() + "-" + pad(n.getMonth() + 1) + "-" + pad(n.getDate()); };
const 曜日 = "日月火水木金土";
const 短い日付 = (s) => { const [y, m, d] = s.split("-").map(Number); return m + "/" + d + "（" + 曜日[new Date(y, m - 1, d).getDay()] + "）"; };
const 日付の言い方 = (s) => { const [y, m, d] = s.split("-").map(Number); return m + "月" + d + "日"; };

const 標準モード = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

let D = null;          // 開いている朝刊
let 索引 = [];
let 記録 = null;
let 今日 = false;      // 開いている朝刊が今日の分か
let 最新の日 = "";
let 止める道具 = [];   // 画面を離れるときに止めるもの（タイマー・動画）

async function 読む(パス) {
  const r = await fetch(パス, { cache: "no-store" });
  if (!r.ok) throw new Error(パス + "（" + r.status + "）");
  return r.json();
}

// ------------------------------------------------------------------ 起動
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
起動();

async function 起動() {
  const 指定 = Q.get("d");
  try {
    const [今, 索] = await Promise.all([
      読む("data/choukan/today.json"),
      読む("data/choukan/index.json").then(j => (j.items || []).filter(x => x.date >= 始まりの日)).catch(() => []),   // 始まりの日（data.js）より前のバックナンバーは出さない
    ]);
    索引 = 索;
    最新の日 = 今.date;
    D = (指定 && 指定 !== 今.date) ? await 読む("data/choukan/" + 指定 + ".json") : 今;
  } catch (e) {
    app.innerHTML = '<div class="top"><img src="img/zou.svg" alt=""><div><b>' + 番組名 + '</b></div></div>' +
      '<div class="banner">朝刊を取りにいけませんでした。電波のよいところで、もう一度ひらいてください。<br><button id="again">もう一度</button></div>';
    document.getElementById("again").onclick = () => location.reload();
    ctaを作る(false);
    return;
  }
  今日 = D.date === 今日の日付();
  await 動画の一覧を見る();
  try { 記録 = await 学習記録を読む(); } catch (_) { 記録 = null; }
  ctaを作る(true);
  // 通知のタップ（?src=push）は、いつでも今日の朝刊のホームから
  if (Q.get("resume") === "1" && 位置を読む().i > 0) { 再生する("slides", 位置を読む(), false); return; }
  // 深いリンク（試し・通知・ブックマーク用）：?view=list|end|slides|video
  const 見 = Q.get("view");
  if (見 === "list") { 一覧を出す(); return; }
  if (見 === "end") { おわりを出す(); return; }
  if (見 === "slides") { スライドを出す(Number(Q.get("i")) || 0, "", Number(Q.get("l")) || 0, Q.get("pause") === "1"); return; }
  if (見 === "voice") { スライドを出す(Number(Q.get("i")) || 0, "", 0, false, true); return; }
  ホームを出す();
}

// 動画の一覧（data/video_index.json。publish_video.py が書く）。その日の分があれば、そこの URL で流す。
// 無い日・一覧が無い（404）ときは today.json のまま（公開先では「動画なし」＝スライドの字幕だけ）
async function 動画の一覧を見る() {
  D.video = D.video || {}; D.audio = D.audio || { cues: [] };
  let 一覧 = null;
  try { 一覧 = await 読む("data/video_index.json"); } catch (_) { return; }
  const 日 = 一覧 && 一覧.days && 一覧.days[D.date];
  if (!日 || !日.url) return;
  // 声（混ぜ終えた m4a）を流して、スライドを時刻表に合わせる。mp4 は流さない（2026-12-30、持ち主の希望）
  const 声 = 日.audio || (日.kind === "audio" ? 日.url : null);
  if (声) { D.audio.url = 声; if (日.audioSeconds) D.seconds = 日.audioSeconds; }
}

// 長さの言い方：動画があれば実際の長さ（10秒きざみ）、無ければ読む時間の目安
function 長さの言い方() {
  const s = Number(D.seconds) || 0;
  if (!s || !声あり()) return "約" + D.minutes + "分";
  const r = Math.round(s / 10) * 10, m = Math.floor(r / 60), x = r % 60;
  return "約" + (m ? m + "分" : "") + (x ? x + "秒" : "");
}

function ctaを作る(ok) {
  const date = D && D.date !== 最新の日 ? "&date=" + D.date : "";
  const n = D ? D.quiz.n : 3;
  ctaBox.innerHTML = ok ? '<a id="quiz" href="quiz.html?from=asa' + date + '">今すぐ4択<small>｜' + n + '問</small></a>'
                        : '<a id="quiz" href="quiz.html?from=asa">今すぐ4択<small>｜3問</small></a>';
}
function ctaに戻るを足す(fn) {
  const a = document.createElement("a"); a.href = "#"; a.className = "back"; a.textContent = "‹ 戻る";
  a.onclick = e => { e.preventDefault(); fn(); };
  ctaBox.prepend(a);
}

// ------------------------------------------------------------------ 位置・4択の記録
function 位置を読む() { return (保存.読む("zou_pos", {})[D.date]) || { i: 0, t: 0, mode: "auto" }; }
function 位置を書く(p) { const m = 保存.読む("zou_pos", {}); m[D.date] = Object.assign(位置を読む(), p); 保存.書く("zou_pos", m); }
function 四択の記録(日) { return (保存.読む("zou_quizdone", {}))[日] || null; }

function 止める() { 止める道具.forEach(f => { try { f(); } catch (_) { /* 止められなくても先へ */ } }); 止める道具 = []; }

// ------------------------------------------------------------------ ホーム
function 朝刊の呼び名() {
  if (D.date === 今日の日付()) return "今日の朝刊";
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (D.date === y.getFullYear() + "-" + pad(y.getMonth() + 1) + "-" + pad(y.getDate())) return "きのうの朝刊";
  return 日付の言い方(D.date) + "の朝刊";
}
const 動画あり = () => !!(D.video && D.video.url);

function ホームを出す() {
  止める(); document.title = 番組名;
  ctaを作る(true);
  const 前 = D.slides.find(s => s.p === "f"), 後 = D.slides.find(s => s.p === "b");
  const 位 = 位置を読む();
  const 途中 = 位.i > 0 && 位.i < D.slides.length && !位.done;
  const 連続 = 記録 && 記録.連続日数 > 0 ? '<span class="chip">連続 ' + 記録.連続日数 + '日</span>' : "";
  let h = '<div class="top"><img src="img/zou.svg" alt=""><div><b>' + 番組名 + '</b><span>' + esc(D.dateLabel) + '</span></div>' + 連続 + '</div>';
  h += お知らせ();
  if (今日) h += 設定カード();
  if (!今日 && 最新の日) h += '<p class="note"><a href="asakan.html">‹ 今日の朝刊にもどる</a></p>';
  h += '<div class="hero"><div class="hd"><b>' + 朝刊の呼び名() + '</b><span>大学' + D.counts.univ + '本・人事' + D.counts.jinji + '本｜' + 長さの言い方() + '</span></div>';
  if (D.note) h += '<p class="note">' + esc(D.note) + '</p>';
  if (前) h += '<div class="band u"><span class="lb u">大学</span><br>' + wbr(前.ttl) + '</div>';
  if (後) h += '<div class="band j"><span class="lb j">人事</span><br>' + wbr(後.ttl) + '</div>';
  if (!前 && !後) h += '<div class="empty">この日の朝刊は、まだ届いていません。</div>';
  if (D.slides.length) {
    if (途中) {
      h += '<button class="btn p" id="go">続きから見る（' + (位.i + 1) + ' / ' + D.slides.length + '）</button><button class="btn g" id="again">はじめから</button>';
    } else {
      h += '<button class="btn p" id="go">▶ ' + (今日 ? "今日の" : "") + '朝刊を見る</button>';
    }
    if (声あり()) h += '<div class="credit in-hero">' + クレジット() + '</div><button class="btn t" id="text">声なしで読む</button>';
  }
  h += '</div>';
  h += '<div class="sec"><b>バックナンバー</b><button id="all">ぜんぶ見る ›</button></div><div id="peek"></div>';
  h += 通知をやめる欄();
  app.innerHTML = h;
  索引を出す(document.getElementById("peek"), 5);
  const q = id => document.getElementById(id);
  if (q("go")) q("go").onclick = () => 再生する("slides", 途中 ? 位 : { i: 0, t: 0 });
  if (q("again")) q("again").onclick = () => { 位置を書く({ i: 0, t: 0, mode: "voice" }); 再生する("slides", { i: 0, t: 0 }); };
  if (q("text")) q("text").onclick = () => 再生する("slides", 途中 ? 位 : { i: 0, t: 0 }, false);
  q("all").onclick = 一覧を出す;
  設定を調べる();
  window.scrollTo(0, 0);
}

function 索引を出す(場所, 件数, 元 = 索引.filter(x => x.date !== D.date)) {
  const 行 = 元.slice(0, 件数);
  if (!行.length) { 場所.innerHTML = '<div class="empty">バックナンバーは、あしたから増えていきます。</div>'; return; }
  場所.innerHTML = 行.map(x => {
    const r = 四択の記録(x.date);
    const 札 = r ? '<span class="q1 ok">4択 済み ' + r.ok + '/' + r.n + '</span>' : '<span class="q1 no">4択 まだ</span>';
    const 日 = x.date === 今日の日付() ? "今日" : "";
    return '<a class="bn" href="asakan.html?d=' + x.date + '"><div class="d">' + 短い日付(x.date) + (日 ? '<small>' + 日 + '</small>' : '') + '</div>' +
      (x.univ ? '<div class="t u"><span class="lb u">大学</span>' + wbr(x.univ) + '</div>' : '') +
      (x.jinji ? '<div class="t j"><span class="lb j">人事</span>' + wbr(x.jinji) + '</div>' : '') + 札 + '</a>';
  }).join("");
}

function 一覧を出す() {
  止める(); document.title = "バックナンバー";
  let h = '<div class="ph"><h1>バックナンバー</h1><p>日付をおすと、その日の朝刊（動画）と4択を開けます</p></div>' +
    '<div class="leg"><span class="lb u">大学</span><span>前半のニュース</span><span class="lb j">人事</span><span>後半の人事の話</span></div><div id="all"></div>';
  app.innerHTML = h;
  const 月ごと = {};
  索引.forEach(x => { const m = x.date.slice(0, 7); (月ごと[m] = 月ごと[m] || []).push(x); });
  const 場所 = document.getElementById("all");
  場所.innerHTML = "";
  Object.keys(月ごと).sort().reverse().forEach(m => {
    const 見出し = document.createElement("div"); 見出し.className = "mon"; 見出し.textContent = m.slice(0, 4) + "年" + Number(m.slice(5)) + "月";
    const 箱 = document.createElement("div"); 場所.appendChild(見出し); 場所.appendChild(箱);
    索引を出す(箱, 999, 月ごと[m]);
  });
  if (!索引.length) 場所.innerHTML = '<div class="empty">バックナンバーは、あしたから増えていきます。</div>';
  ctaに戻るを足す(ホームを出す);
  window.scrollTo(0, 0);
}

// ------------------------------------------------------------------ お知らせ・初回設定
function お知らせ() {
  let h = "";
  if (!今日 && D.date === 最新の日) {
    h += '<div class="banner">今日の朝刊は、まだ届いていません。いちばん新しい ' + 日付の言い方(D.date) + ' の朝刊を出しています。</div>';
  }
  if (D.status === "empty") h += '<div class="banner">この日の朝刊は、作れなかったようです。</div>';
  return h + '<div id="lapse"></div>';
}

function 設定カード() {
  const 強制 = Q.get("setup");
  const 設定済み = 保存.読む("zou_push", "") === "on";
  const あとで = 保存.読む("zou_later", "") === 今日の日付();
  const もう出さない = 保存.読む("zou_nohome", "") === "1";
  if (強制 === "safari" || (!強制 && !標準モード && iOS && !もう出さない)) {
    return '<div class="card" id="homecard"><button class="cardx" id="nohome" aria-label="この案内を閉じる">×</button><h2>ホーム画面に置くと、<br>毎朝アイコンからすぐ開けます</h2><p class="lead">最初の1回だけ。30秒で終わります。</p>' +
      '<div class="step"><em>1</em><span>画面の下の <span class="share">↑</span>（共有マーク）をおす</span></div>' +
      '<div class="step"><em>2</em><span>「ホーム画面に追加」をえらぶ</span></div>' +
      '<div class="step"><em>3</em><span>ホーム画面に出たゾウのアイコンを開く</span></div>' +
      '<p class="fine">朝刊は毎朝7時ごろにできます。<br>このままでも、朝刊と4択は読めます。</p><button class="btn t" id="nohome2">もう出さない</button></div>';
  }
  // 受け口の場所が空のあいだは、?setup=home のときだけ出す（友達には出さない）。受け口ができたら、これまでの出し方
  if (強制 === "home" || (!強制 && 受け口の型.test(受け口) && 標準モード && !設定済み && !あとで)) {
    return '<div class="card" id="setup"><h2>毎朝の通知をオンにしますか</h2><p class="lead">新しい朝刊ができたら、ロック画面でお知らせします。</p>' +
      '<button class="btn p" id="pushon">通知をオンにする</button><button class="btn t" id="later">あとで</button>' +
      '<p class="fine" id="pushmsg">「許可しますか」と聞かれたら「許可」をえらんでください。</p>' +
      (受け口の型.test(受け口) ? '<p class="fine">通知の宛先（端末ごとの記号）を、Cloudflare（アメリカの会社）の保管場所に預けます。名前やメールは預けません。やめるときは「通知をやめる」。</p>' : "") + '</div>';
  }
  return "";
}

// 受け口（Cloudflare の Worker）の場所。Worker を作ったあと、ここに https://pao-push.名前.workers.dev を書く（公開してよい）。
// send_push.py の「受け口の場所」と同じもの。空のあいだは「通知の準備中です」と出る
const 受け口 = "";
const 受け口の型 = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;

function エラー(code) { const e = new Error(code); e.code = code; return e; }

async function 宛先の印(endpoint) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return Array.from(b.slice(0, 6)).map(x => x.toString(16).padStart(2, "0")).join("");
}

// 受け口の呼び出し（公開の道だけ。合言葉は持たない）。成功なら true。失敗は code つきで投げる
async function 受け口を呼ぶ(道, 本) {
  if (!受け口の型.test(受け口)) throw エラー("prep");
  let r;
  try {
    r = await fetch(受け口 + 道, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(本),
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  } catch (_) { throw エラー("net"); }
  if (r.ok) return true;
  throw エラー(r.status === 409 ? "conflict" : r.status === 429 ? "daily" : r.status === 503 ? "full" : r.status === 400 ? "bad" : "net");
}

// 宛先を預ける。同じ宛先がもう預けてあれば、受け口は何も書かない・数えない（だから開くたびに送ってよい）。
// 預けられたときだけ、この端末に「オン」と「預けた宛先の印」を残す
async function 預ける(sub) {
  const j = sub.toJSON ? sub.toJSON() : sub;
  if (!j || !j.endpoint || !j.keys) throw エラー("bad");
  await 受け口を呼ぶ("/subscribe", { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } });
  保存.書く("zou_push", "on");
  保存.書く("zou_stored", await 宛先の印(j.endpoint));
}

function 公開鍵を変える(b64) {
  const p = "=".repeat((4 - b64.length % 4) % 4), s = (b64 + p).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(s); const u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i); return u;
}

// 「通知をオンにする」：許可 → 購読 → 受け口へ預ける。だめなら（鍵ちがいで断られたとき）1 回だけ、購読を作り直して預け直す
// 受け口の場所が空のあいだは、これまでどおり（購読を作り、宛先の文字を返す。呼んだ側がコピー画面を出す）。受け口があるときは何も返さない
async function 通知を登録する() {
  const 受け口あり = 受け口の型.test(受け口);
  let 設定 = null;
  try { 設定 = await 読む("push-config.json"); } catch (_) { /* まだ無い */ }
  if (!設定 || !設定.publicKey) throw エラー("prep");
  if (!("Notification" in window) || !("PushManager" in window)) throw エラー("unsupported");
  if ((await Notification.requestPermission()) !== "granted") throw エラー("denied");
  const reg = await navigator.serviceWorker.ready;
  const 作る = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: 公開鍵を変える(設定.publicKey) });
  let sub = (await reg.pushManager.getSubscription()) || (await 作る());
  if (!受け口あり) { 保存.書く("zou_push", "on"); return sub.toJSON(); }
  try {
    await 預ける(sub);
  } catch (e) {
    if (e.code !== "conflict") throw e;
    try { await sub.unsubscribe(); sub = await 作る(); await 預ける(sub); } catch (_) { throw エラー("conflict"); }
  }
}

function 失敗の言葉(code) {
  return code === "prep" ? "通知の準備中です。もう少しお待ちください。"
    : code === "denied" ? "通知が許可されませんでした。iPhone の「設定」→「通知」→「" + 番組名 + "」で、許可してください。"
    : code === "unsupported" ? "この端末では通知を使えません（iPhone は、ホーム画面から開いたときだけ使えます）。"
    : code === "conflict" ? "預け直せませんでした。しばらくして、もう一度おしてください。"
    : code === "daily" ? "きょうの受け付けはいっぱいです。あしたもう一度おしてください。"
    : code === "full" ? "いまは受け付けを止めています。"
    : code === "bad" ? "この端末の宛先は、使えない形でした（iPhone 以外は、まだ使えません）。"
    : "預けられませんでした。ネットにつないで、しばらくして、もう一度おしてください。";
}

// 受け口ができる前の、これまでの画面：登録できたら、購読情報のコピー画面を出す（PC の毎朝のタスクに渡すための文字）
function 購読情報を出す(情報) {
  const 文 = JSON.stringify(情報);
  const 場所 = document.getElementById("setup") || document.getElementById("lapse");
  if (!場所) return;
  場所.className = "card";
  場所.innerHTML = '<h2>通知をオンにしました</h2><p class="lead">下の文字をコピーして、PC のメモ帳で、通知の鍵ファイルの PUSH_SUBSCRIPTION= の行に、自分で貼ってください（ほかの人や AI には渡さないでください）。これで、毎朝の通知がこの iPhone に届きます。</p>' +
    '<textarea class="copy" id="subtxt" readonly></textarea><button class="btn p" id="copy">コピーする</button><button class="btn t" id="done">とじる</button>' +
    '<p class="fine">この文字は、この iPhone だけの宛先です。ほかの人には見せないでください。</p>';
  const t = document.getElementById("subtxt"); t.value = 文;
  document.getElementById("copy").onclick = async () => {
    try { await navigator.clipboard.writeText(文); document.getElementById("copy").textContent = "コピーしました"; }
    catch (_) { t.select(); document.execCommand && document.execCommand("copy"); document.getElementById("copy").textContent = "コピーしました（できていなければ、文字を長押しでコピー）"; }
  };
  document.getElementById("done").onclick = ホームを出す;
}

function 通知をやめる欄() {
  if (!受け口の型.test(受け口) || !今日 || !標準モード || 保存.読む("zou_push", "") !== "on") return "";
  return '<div class="fine" id="pushoffbox"><button class="btn t" id="pushoff">通知をやめる</button><span id="pushoffmsg"></span></div>';
}

function 設定を調べる() {
  // ホーム画面に置く案内を閉じる（次からは出さない。この端末だけ）
  ["nohome", "nohome2"].forEach(id => { const b = document.getElementById(id); if (b) b.onclick = () => { 保存.書く("zou_nohome", "1"); const c = document.getElementById("homecard"); if (c) c.remove(); }; });
  const 押す = document.getElementById("pushon");
  if (押す) {
    document.getElementById("later").onclick = () => { 保存.書く("zou_later", 今日の日付()); ホームを出す(); };
    押す.onclick = async () => {
      const 文 = document.getElementById("pushmsg");
      押す.disabled = true;
      try {
        const 情報 = await 通知を登録する();
        if (情報) { 購読情報を出す(情報); return; }
        const 場所 = document.getElementById("setup");
        if (場所) { 場所.innerHTML = '<h2>通知をオンにしました</h2><p class="lead">毎朝、新しい朝刊ができたら、ロック画面でお知らせします。</p><button class="btn t" id="done">とじる</button>'; document.getElementById("done").onclick = ホームを出す; }
      } catch (e) {
        押す.disabled = false;
        文.textContent = 失敗の言葉(e.code);
      }
    };
  }
  const やめる = document.getElementById("pushoff");
  if (やめる) {
    やめる.onclick = async () => {
      const 文 = document.getElementById("pushoffmsg");
      やめる.disabled = true;
      try {
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if (sub) {
          const j = sub.toJSON();
          await 受け口を呼ぶ("/unsubscribe", { endpoint: j.endpoint, keys: { auth: j.keys.auth } });   // 預け先から先に消す。だめなら、切らずにそのまま
          await sub.unsubscribe();
        }
        保存.書く("zou_push", ""); 保存.書く("zou_stored", "");
        ホームを出す();
      } catch (e) {
        やめる.disabled = false;
        文.textContent = " 預け先から消せませんでした。ネットにつないで、もう一度おしてください。";
      }
    };
  }
  // 開くたびに、今の購読を預け直す（iOS が購読を入れ替えたときも、預け先が空になったときも、押し直さなくてよい）
  if (標準モード && navigator.serviceWorker && "PushManager" in window) {
    navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).then(async sub => {
      const 場所 = document.getElementById("lapse");
      if (sub) {
        const 前の印 = 保存.読む("zou_stored", "");
        try {
          await 預ける(sub);
          const s = document.getElementById("setup"); if (s) s.remove();
        } catch (e) {
          if (e.code === "prep") { 保存.書く("zou_push", "on"); const s = document.getElementById("setup"); if (s) s.remove(); return; }   // 受け口ができる前。これまでどおり
          if (場所 && 前の印 !== await 宛先の印(sub.endpoint)) {
            場所.innerHTML = '<div class="banner">通知の宛先を預けられていません。<br>' + esc(失敗の言葉(e.code)) + '<br><button id="relink">もう一度オンにする</button></div>';
            document.getElementById("relink").onclick = async () => {
              try { const 情報 = await 通知を登録する(); if (情報) 購読情報を出す(情報); else 場所.textContent = "通知をオンにしました。"; } catch (e2) { 場所.textContent = 失敗の言葉(e2.code); }
            };
          }
        }
        return;
      }
      if (保存.読む("zou_push", "") === "on" && 場所) {
        場所.innerHTML = '<div class="banner">通知が切れています。朝刊の知らせが届かないかもしれません。<br><button id="relink">もう一度オンにする</button></div>';
        document.getElementById("relink").onclick = async () => {
          try { const 情報 = await 通知を登録する(); if (情報) 購読情報を出す(情報); else 場所.textContent = "通知をオンにしました。"; } catch (e) { 場所.textContent = 失敗の言葉(e.code); }
        };
      }
    }).catch(() => {});
  }
}

// ------------------------------------------------------------------ 再生
function クレジット(短い) {
  return '<span><b>声</b>：VOICEVOX:WhiteCUL、VOICEVOX:玄野武宏</span><span><b>BGM</b>：「長靴でお出かけ」（甘茶の音楽工房）</span><span><b>効果音</b>：ゾウの鳴き声（効果音ラボ）</span><span>' + 再利用の注意 + '</span>';
}

// 再生：声があれば声つきのスライド（モーショングラフィック）。mp4 の再生画面（動画を出す）は使わない（ファイルの作りは残す）
function 再生する(モード, 位, 声を使う = 声あり()) {
  止める();
  if (!D.slides.length) { ホームを出す(); return; }
  スライドを出す((位 && 位.i) || 0, "", 0, false, 声を使う && 声あり());
}

// ---- 動画
function 動画を出す(位) {
  const 章 = [];
  (D.audio.cues || []).forEach(c => { if (!章.some(x => x.slide === c.slide) && c.slide < D.slides.length) 章.push({ slide: c.slide, t: c.t }); });
  ctaに戻るを足す(ホームを出す);
  app.innerHTML = '<div class="vp"><div class="vbar"><button class="x" id="home" aria-label="ホームへ">×</button><span class="badge u" id="bd">朝刊</span><span class="c" id="cn"></span></div>' +
    '<div class="vwrap" id="vw"><video id="v" playsinline webkit-playsinline preload="metadata" controlslist="nodownload noremoteplayback" disablepictureinpicture disableremoteplayback></video><button class="tapz" id="tz" aria-label="再生・一時停止"></button><span class="big-play"></span></div>' +
    '<div class="chs" id="chs"></div>' +
    '<div class="ctl"><button id="prev" aria-label="前の話題">◀</button><button class="pp" id="pp" aria-label="再生・一時停止">▶</button><button id="next" aria-label="次の話題">▶</button><span class="time" id="tm">00:00</span></div>' +
    '<div class="credit">' + クレジット() + '</div><p class="note" style="margin-top:8px"><button class="btn t" id="txt" style="margin:0;display:inline;width:auto">スライドで読む</button></p></div>';
  const v = document.getElementById("v"), vw = document.getElementById("vw");
  v.src = D.video.url; if (D.video.poster) v.poster = D.video.poster;
  v.oncontextmenu = e => e.preventDefault();
  const mm = t => pad(Math.floor(t / 60)) + ":" + pad(Math.floor(t % 60));
  const chs = document.getElementById("chs");
  章.forEach((c, k) => { const b = document.createElement("button"); b.className = D.slides[c.slide].p === "f" ? "u" : "j"; b.setAttribute("aria-label", (k + 1) + "番目の話題へ"); b.innerHTML = "<i></i>"; b.onclick = () => { v.currentTime = c.t; v.play(); }; chs.appendChild(b); });
  const 今の章 = t => { let k = 0; 章.forEach((c, i) => { if (c.t <= t + 0.05) k = i; }); return k; };
  const 更新 = () => {
    const t = v.currentTime, d = v.duration || 0, k = 今の章(t);
    document.getElementById("tm").textContent = mm(t) + " / " + mm(d);
    if (章.length) {
      const s = D.slides[章[k].slide];
      const bd = document.getElementById("bd"); bd.className = "badge " + (s.p === "f" ? "u" : "j"); bd.textContent = s.p === "f" ? "前半・大学" : "後半・人事";
      document.getElementById("cn").textContent = (k + 1) + " / " + 章.length;
      [...chs.children].forEach((b, i) => { const 終 = i + 1 < 章.length ? 章[i + 1].t : d; b.firstChild.style.setProperty("--f", (i < k ? 100 : i > k ? 0 : Math.min(100, (t - 章[i].t) / Math.max(1, 終 - 章[i].t) * 100)) + "%"); });
    } else { document.getElementById("cn").textContent = ""; }
    位置を書く({ i: 章.length ? 章[k].slide : 0, t: t, mode: "video" });
  };
  const 切替 = () => v.paused ? v.play() : v.pause();
  document.getElementById("tz").onclick = 切替; document.getElementById("pp").onclick = 切替;
  v.onplay = () => { vw.classList.add("playing"); document.getElementById("pp").textContent = "⏸"; };
  v.onpause = () => { vw.classList.remove("playing"); document.getElementById("pp").textContent = "▶"; };
  v.ontimeupdate = 更新; v.onloadedmetadata = () => { if (位 && 位.t > 1 && 位.mode === "video") v.currentTime = 位.t; 更新(); };
  v.onended = () => { 位置を書く({ i: D.slides.length, done: true }); おわりを出す(); };
  v.onerror = () => { 止める(); スライドを出す(位 ? 位.i : 0, "動画を読みこめなかったので、スライドで出しています。"); };
  document.getElementById("prev").onclick = () => { const k = 今の章(v.currentTime); const t = v.currentTime - (章[k] ? 章[k].t : 0); v.currentTime = 章.length ? (t > 3 || k === 0 ? 章[k].t : 章[k - 1].t) : 0; };
  document.getElementById("next").onclick = () => { const k = 今の章(v.currentTime); if (k + 1 < 章.length) v.currentTime = 章[k + 1].t; else { v.pause(); 位置を書く({ i: D.slides.length, done: true }); おわりを出す(); } };
  document.getElementById("home").onclick = ホームを出す;
  document.getElementById("txt").onclick = () => { const t = v.currentTime; 止める(); スライドを出す(章.length ? 章[今の章(t)].slide : 0); };
  止める道具.push(() => { v.pause(); v.removeAttribute("src"); v.load(); });
  v.play().catch(() => {});   // 押して開いた直後なので、ふつうは再生される。だめなら大きな再生ボタンのまま
}

// ---- スライド（モーショングラフィック）。声（m4a）があれば、声の時刻表（audio.cues）に合わせて進める。
// 声が無い・読めないときだけ、字幕の長さで自動にめくる（前からの動き）。
// cues の slide は 0 始まり（app_build.py が直したもの）。スライドの枚数以上の番号は「おわり」の字幕。
function 声の章() {
  const 章 = [], 数 = {};
  const N = D.slides.length;
  (D.audio && D.audio.cues || []).slice().sort((a, b) => a.t - b.t).forEach(c => {
    const i = Math.min(c.slide, N);
    const l = 数[i] = (数[i] == null ? 0 : 数[i] + 1);
    章.push({ t: c.t, i: i, l: l, who: c.who, text: c.text });
  });
  return 章;
}
const 声あり = () => !!(D.audio && D.audio.url && D.audio.cues && D.audio.cues.length);

function スライドを出す(番号, 知らせ, 開始行 = 0, 最初から止める = false, 声を使う = false) {
  const S = D.slides, N = S.length;
  ctaを作る(true);
  let i = Math.max(0, Math.min(N - 1, 番号)), l = Math.max(0, 開始行), タイマー = null, 止めている = 最初から止める, 押し中 = false, 数える = null;
  let 声 = null, 章 = [], 引き継ぐ = false, 見張り = null;
  app.innerHTML = '<div class="sl f" id="sl"><div class="bg bgf"></div><div class="bg bgb"></div><div class="in">' +
    '<div class="segs" id="sg"></div><div class="pbar"><button class="x" id="home" aria-label="ホームへ">×</button><span class="badge" id="bd"></span><span class="c" id="cn"></span></div>' +
    '<div id="area" class="area"><div class="mid" id="mid"><span class="tag" id="tg"></span><h2 id="tt"></h2><div class="stage" id="stg"></div><div class="numcard"><div class="big" id="bg"></div><div class="bignote" id="bn"></div></div></div>' +
    '<div class="bubbles" id="bb" aria-live="polite"></div><a class="rd" id="rd" target="_blank" rel="noopener"></a></div><div class="flip" id="fp" aria-hidden="true"><i class="fl"></i><img class="fz" src="img/zou.svg" alt=""></div>' +
    '<div class="ctl"><button id="prev" aria-label="前へ">◀</button><button class="pp" id="pp" aria-label="止める・動かす" style="width:46px;height:46px;background:rgba(255,255,255,.65);color:inherit;border:0">⏸</button><button id="next" aria-label="次へ">▶</button><span class="time" id="tm"></span></div>' +
    '<div class="hint" id="ht">右タップで次へ ・ 左で戻る ・ 長押しで止める</div>' +
    '<div class="crline"><button class="crbtn" id="crb" aria-expanded="false">クレジット ▾</button><p class="credit sl-credit hidden" id="cr"></p></div></div></div>';
  const sl = document.getElementById("sl"), $ = id => document.getElementById(id);
  const 行の長さ = t => Math.max(2200, t.length * 150 + 1200);
  const 数を数える = (el, 文) => {
    const m = 文.match(/^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/);
    if (!m || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.innerHTML = 整える(文); return; }
    const 終 = parseFloat(m[2].replace(/,/g, "")), 小数 = (m[2].split(".")[1] || "").length, 始 = performance.now();
    cancelAnimationFrame(数える);
    const 歩 = now => {
      const r = Math.min(1, (now - 始) / 900), v = 終 * (1 - Math.pow(1 - r, 3));
      el.innerHTML = 整える(m[1] + v.toLocaleString("en-US", { minimumFractionDigits: 小数, maximumFractionDigits: 小数, useGrouping: m[2].includes(",") }) + m[3]);
      if (r < 1) 数える = requestAnimationFrame(歩);
    };
    数える = requestAnimationFrame(歩);
  };
  const 整える = 文 => esc(文).replace(/(\d[\d,.]*)(年4月|億円増|億円|万円|兆円|等級以上|人|％|%|件|社|倍|年度|カ月|か月|校|日|年)/, (_, a, b) => a + "<small>" + b + "</small>");
  const mm = t => Math.floor(t / 60) + ":" + pad(Math.floor(t % 60));
  // 今の声の位置で、どの枚のどの行か
  const 今の章 = t => { let k = -1; for (let x = 0; x < 章.length; x++) { if (章[x].t <= t + 0.05) k = x; else break; } return k; };
  // 見出し・数字・吹き出しが画面の高さに収まるよう、長いときは字を小さくする（上が切れないように）
  // 話題の中のどの吹き出しでも収まる大きさを、話題の頭で1回だけ決める（吹き出しが替わっても見出しが上下しない）
  const 吹き出し = 行 => '<div class="bb ' + (行.who === "pao" ? "p" : "h") + '"><span class="nm">' + 名前[行.who] + '</span><span class="tx">' + wbr(行.text) + '</span>' + (行.who === "pao" ? '<img src="img/zou.svg" alt="">' : "") + '</div>';
  // 吹き出しは 2 つ：下が今の声、上に 1 つ前のせりふを小さく残す（2026-12-31。途中から見ても掛け合いに見える）。
  // 1 つ前は同じ話題の中だけ。読み上げ支援には、新しい行だけ知らせる（古い方は aria-hidden）。
  const 古い吹き出し = 行 => '<div class="bb old ' + (行.who === "pao" ? "p" : "h") + '" aria-hidden="true"><span class="nm">' + 名前[行.who] + '</span><span class="tx">' + wbr(行.text) + '</span>' + (行.who === "pao" ? '<img src="img/zou.svg" alt="">' : "") + '</div>';
  // 字の大きさ（fit）は、話題の中でいちばん長い吹き出し 1 つが収まる大きさで、話題の頭に 1 回だけ決める（見出しが上下しない）。
  // 1 つ前のせりふは、その行で収まるときだけ出す。収まらなければ、字を小さくするより先に、1 つ前を消す。
  function 収める() {
    if (!sl.isConnected) return;
    const a = $("area"), bb = $("bb"), 元 = bb.innerHTML;
    const 行々 = S[i].lines.concat(章.filter(c => c.i === i).map(c => ({ who: c.who, text: c.text })));
    const 入る = () => { for (const x of 行々) { bb.innerHTML = 吹き出し(x); if (a.scrollHeight > a.clientHeight + 1) return false; } return true; };
    a.classList.remove("fit1", "fit2", "fit3");
    for (const k of ["fit1", "fit2", "fit3"]) { if (入る()) break; a.classList.add(k); }
    bb.innerHTML = 元;
    if (bb.dataset.k) 今の組();
  }
  const 今の組 = () => {   // 今の行の吹き出しを組む（1 つ前が入るときだけ上に付ける）
    const s = S[i], a = $("area"), bb = $("bb"), k = Math.max(0, Math.min(l, s.lines.length - 1));
    bb.innerHTML = 吹き出し(s.lines[k]);
    if (k > 0) {
      bb.innerHTML = 古い吹き出し(s.lines[k - 1]) + 吹き出し(s.lines[k]);
      if (a.scrollHeight > a.clientHeight + 1) bb.innerHTML = 吹き出し(s.lines[k]);
    }
  };
  // ---- 動き（2026-12-30 夜）：問いかけ・キーワード（B）・数字（A）・パオやんの反応（C）・元の記事ボタン
  // どれも「その枚の中の秒」から画面の状態を決める。声があれば声の時刻、声なしなら字幕の長さで進む時計（経過）から。
  // 素材は today.json の slides[].ask・key・num・react（app_build.py）。無い話題は、今までの大きな数字の見せ方のまま。
  const 控えめ = matchMedia("(prefers-reduced-motion: reduce)").matches;   // 「動きを減らす」：動きは出さず、状態だけ切りかえる
  const clamp = x => Math.max(0, Math.min(1, x)), ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
  let 計画 = null, 経過 = 0, 札の状態 = "", 最初の描画 = true, 前の枚 = -1, 動き見張り = null, 前の時計 = 0, 舞台 = {};
  function 計画を作る() {
    const s = S[i]; let 行 = [], 始 = 0, 終 = 0;
    if (声) {
      const cs = 章.filter(c => c.i === i);
      if (cs.length) {
        始 = i === 0 ? 0 : cs[0].t;
        const 次 = 章.find(c => c.i > i);
        const 末 = 次 ? 次.t : ((声.duration && isFinite(声.duration)) ? 声.duration : cs[cs.length - 1].t + 6);
        行 = cs.map((c, k) => ({ s: c.t - 始, e: (k + 1 < cs.length ? cs[k + 1].t : 末) - 始, text: c.text, who: c.who }));
        終 = 末 - 始;
      }
    }
    const 声の計画 = 行.length > 0;
    if (!声の計画) { let t = 0; 行 = s.lines.map(x => { const d = 行の長さ(x.text) / 1000; const r = { s: t, e: t + d, text: x.text, who: x.who }; t += d; return r; }); 終 = t; }
    const 要 = 行.find(x => x.who === "hana" && x.text.length >= 25) || 行[0] || { s: 0, e: 3 };
    // 声がその言葉に来たあたり（行の中の文字の位置から見積もる）
    const 当たり = hit => { if (!hit) return null; for (const x of 行) { const k = x.text.indexOf(hit); if (k >= 0) return x.s + k / Math.max(1, x.text.length) * (x.e - x.s) * 0.9 - 0.15; } return null; };
    const 行頭 = hit => { if (!hit) return null; for (const x of 行) { if (x.text.indexOf(hit) >= 0) return x.s; } return null; };   // その言葉の入った行の頭の秒
    const hit = (s.key && (s.key.hit || s.key.word)) || (s.num && (s.num.hit || "")) || (s.pair && s.pair.rows[0] && s.pair.rows[0].hit) || (s.qa && s.qa.hitQ) || (s.steps && s.steps.items[0] && s.steps.items[0].hit) || "";
    const 当 = s.pair ? (() => { const v = s.pair.rows.map(r => 当たり(r.hit)).filter(x => x != null); return v.length ? Math.min(...v) : null; })() : 当たり(hit);   // 2 段の比べは、早く話されるほうの段で計画を作る
    return { i: i, 声: 声の計画, 始: 始, 行: 行, 終: 終, 当たり: 当たり, 行頭: 行頭, 問始: 要.s, 問終: Math.max(要.s + 4.8, Math.min(当 == null ? 0 : 当 + 0.3, 要.s + 16)), 当: 当 == null ? 要.s + 2 : Math.max(0, 当) };
  }
  function 局所() {
    if (!計画) return 0;
    if (声 && 計画.声) return 声.currentTime - 計画.始;
    const L = 計画.行[Math.min(l, 計画.行.length - 1)] || { s: 0, e: 1 };
    return L.s + Math.min(経過 / 1000, L.e - L.s);
  }
  function 舞台を作る(s) {
    const st = $("stg"); 舞台 = {};
    if (s.key) {
      const k = s.key;
      st.className = "stage kw";
      st.innerHTML = '<div class="kwp" id="kp">' + wbr(k.pre || "") + '</div><div class="kwl"><span class="kww" id="kw">' + wbr(k.word) + '</span></div><div class="kwq" id="kq">' + wbr(k.post || "") + '</div>';
    } else if (s.pair) {   // 2 段の比べ：枠は先に見え、声がその言葉に来た所で 1 段ずつ中身が入る（動くのは move の段だけ）
      const p = s.pair;
      st.className = "stage pair";
      // 強い段（白い札と下線）：move の段。どちらにも無ければ下の段、2 つとも付いていたら下だけ。link が change のときだけ、2 段の間に丸い下向き矢印
      const 強 = p.rows[1] && p.rows[1].move ? 1 : (p.rows[0] && p.rows[0].move ? 0 : p.rows.length - 1);
      const 字数 = x => Array.from(String(x || "")).length;
      const 矢 = '<i class="pa" id="pa" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14m-6-6 6 6 6-6"/></svg></i>';
      舞台.強 = 強; 舞台.矢 = p.link === "change";
      st.innerHTML = (p.label && p.label !== s.tag ? '<div class="nlb">' + wbr(p.label) + '</div>' : "") + p.rows.map((r, k) => {
        const 長 = k === 強 ? 字数(r.text) >= 10 : 字数(r.text) >= 12;
        return '<div class="pr' + (k === 強 ? " mv" : "") + '" id="pr' + k + '"><span class="pc' + (字数(r.cap) >= 6 ? " c6" : "") + '">' + esc(r.cap) + '</span><span class="pt' + (長 ? " s" : "") + '"><span class="u">' + wbr(r.text) + '</span></span>' + (k === 1 && 舞台.矢 ? 矢 : "") + '</div>';
      }).join("");
    } else if (s.qa) {   // 問いと答え：問いの枠だけ先に出し、答えは隠す。答えの言葉で判が押される
      const q = s.qa;
      st.className = "stage qa";
      st.innerHTML = (q.label && q.label !== s.tag ? '<div class="nlb" id="ql">' + wbr(q.label) + '</div>' : "") + '<div class="qq" id="qq"><b>Q</b><span>' + wbr(q.q) + '</span></div><div class="qs" id="qs"><span class="qm" id="qm">？</span><span class="qt" id="qt">' + wbr(q.a) + '</span></div>';
    } else if (s.steps) {   // 流れ：2〜3 段。声に合わせて 1 段ずつ出る
      const t = s.steps;
      st.className = "stage steps";
      st.innerHTML = (t.label && t.label !== s.tag ? '<div class="nlb">' + wbr(t.label) + '</div>' : "") + t.items.map((x, k) => '<div class="sp" id="sp' + k + '"><em>' + (k + 1) + '</em><span>' + wbr(x.text) + '</span></div>').join("");
    } else if (s.num) {
      const n = s.num, 単位 = esc(n.unit || "");
      st.className = "stage num k-" + n.kind;
      const 札 = '<div class="nlb">' + wbr(n.label || "") + '</div>';
      const 桁 = x => (String(x).split(".")[1] || "").length, 小数 = Math.max(桁(n.from), 桁(n.to));   // 73.0 のように、小数の桁をそろえて見せる
      const 整形 = v => Number(v).toLocaleString("en-US", { minimumFractionDigits: 小数, maximumFractionDigits: 小数 });
      舞台.整形 = 整形;
      if (n.kind === "count") st.innerHTML = 札 + '<div class="nv"><small class="fr">' + 整形(n.from || 0) + '→</small><b id="nv">' + 整形(n.from || 0) + '</b><small>' + 単位 + '</small></div>';
      else if (n.kind === "plain") st.innerHTML = 札 + '<div class="nv pl" id="nvw"><b>' + 整える(n.value || "") + '</b></div>';
      else if (n.kind === "dots") st.innerHTML = 札 + '<div class="nv"><b id="nv">0</b><small>' + 単位 + '</small></div><div class="dots" id="dt">' + "<b></b>".repeat(Math.min(300, n.to)) + '</div>';
      else if (n.kind === "cal") st.innerHTML = 札 + '<div class="cal"><div class="cy">' + esc(n.year) + '年</div><div class="cm"><em id="cq">？</em><span id="cf"><b>' + esc(n.month) + '</b><small>月</small></span></div></div>';
      else st.innerHTML = "";
    } else { st.className = "stage"; st.innerHTML = ""; return; }
    if (s.react === "surprise") st.insertAdjacentHTML("beforeend", '<img class="pop" id="pp2" src="img/zou.svg" alt=""><span class="star" id="sr">!</span>');
    舞台 = { kp: $("kp"), kw: $("kw"), kq: $("kq"), nv: $("nv"), nvw: $("nvw"), dt: $("dt"), cq: $("cq"), cf: $("cf"), pop: $("pp2"), sr: $("sr"), 点: 0, 整形: 舞台.整形, 強: 舞台.強, 矢: $("pa"),
      行: [...st.querySelectorAll(".pr")], 段: [...st.querySelectorAll(".sp")], qq: $("qq"), qs: $("qs"), qm: $("qm"), qt: $("qt"), ql: $("ql") };
    if (舞台.dt) 舞台.dots = [...舞台.dt.children];
  }
  function 元の記事を用意する(s) {
    const a = $("rd");
    if (/^https?:\/\//.test(s.url || "")) { a.href = s.url; a.innerHTML = '<b>元の記事を読む</b><span>' + esc(s.source || "") + ' ›</span>'; a.classList.remove("hidden"); }
    else { a.removeAttribute("href"); a.classList.add("hidden"); }
    a.classList.remove("on");
  }
  function めくる() {   // 話題の変わり目：パオやんが紙をめくる
    if (控えめ || Q.get("at") != null) return;
    const f = $("fp"); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
  }
  function 動かす() {
    if (!sl.isConnected) return;
    if (!計画 || 計画.i !== i || 計画.声 !== !!(声 && 章.some(c => c.i === i))) 計画 = 計画を作る();
    const s = S[i], P = 計画, t = 局所(), Th = P.当;
    // 上の札：問いかけがあれば、その話題のあいだ出し続ける（答えは言い切らない。パオやんの聞き返しと同じ向き）。無い話題は話題名
    const 問う = !!s.ask;
    if ((問う ? "a" : "t") !== 札の状態) { 札の状態 = 問う ? "a" : "t"; const g = $("tg"); g.className = "tag" + (問う ? " ask" : ""); g.textContent = 問う ? s.ask : (s.tag || ""); }
    const e = 控えめ ? (x => x >= 1 ? 1 : 0) : ease;   // 動きを減らす端末では、途中を作らず切りかえるだけ
    if (s.key) {   // B：言葉。声がその言葉に来たあたりで大きく出て、下線が引かれる
      const r = e((t - Th) / 0.7);
      舞台.kp.style.opacity = e((t - Math.min(P.問始, Th - 1.0)) / 0.6);
      const 弾 = 控えめ ? 1 : 0.86 + 0.14 * r + 0.13 * Math.sin(Math.PI * clamp((t - Th) / 0.7));   // 出るとき 1 回だけ弾む（行き過ぎて戻る）
      舞台.kw.style.opacity = r; 舞台.kw.style.transform = 控えめ ? "" : "translateY(" + 12 * (1 - r) + "px) scale(" + 弾 + ")";
      舞台.kw.style.setProperty("--ul", 100 * e((t - Th - 0.35) / 0.8) + "%");
      舞台.kq.style.opacity = e((t - Th - 0.9) / 0.6);
    } else if (s.num) {   // A：数字や年月
      const n = s.num, u = e((t - Th) / 1.0);   // はじめは from を出して止め、声が hit の言葉に来た所から約1秒で数える（2027-01-01）
      if (n.kind === "count") 舞台.nv.textContent = 舞台.整形((n.from || 0) + (n.to - (n.from || 0)) * u);   // 小数の桁もそろえる（73.0 が 73 にならない）
      else if (n.kind === "plain") {   // 数え上げない数字：声がその言葉に来た所で、下から浮いて出る
        const f = e((t - Th) / 0.6);
        舞台.nvw.style.opacity = f; 舞台.nvw.style.transform = 控えめ ? "" : "translateY(" + 10 * (1 - f) + "px) scale(" + (0.95 + 0.05 * f) + ")";
      } else if (n.kind === "dots") {
        const c = Math.round(n.to * u); 舞台.nv.textContent = c;
        if (c !== 舞台.点) { 舞台.dots.forEach((d, k) => { d.className = k < c ? "on" : ""; }); 舞台.点 = c; }
      } else if (n.kind === "cal") {
        const f = e((t - Th) / 0.8);
        舞台.cq.style.opacity = 1 - clamp(f * 4);
        舞台.cf.style.opacity = f; 舞台.cf.style.transform = 控えめ ? "" : "perspective(450px) rotateX(" + (-85 * (1 - f)) + "deg)";
      }
    } else if (s.pair) {   // 2 段の比べ：声がその段の言葉に来た所で、その段の中身が入る（上から順の決まりは無い。話す順に出し、並びはそのまま）。強い段は下線が引かれ、change のときは 2 段そろったあと矢印が出る
      const 生 = s.pair.rows.map(r => P.当たり(r.hit));
      const 時 = 生.map(v => v == null ? null : Math.max(0, v));
      if (時[0] == null && 時[1] == null) { 時[0] = Th; 時[1] = Th + 1.8; }
      else if (時[0] == null) 時[0] = 時[1] + 1.8;
      else if (時[1] == null) 時[1] = 時[0] + 1.8;
      if (Math.abs(時[0] - 時[1]) < 0.6) { if (時[0] <= 時[1]) 時[1] = 時[0] + 0.6; else 時[0] = 時[1] + 0.6; }
      s.pair.rows.forEach((r, k) => {
        const T = 時[k];
        const el = 舞台.行[k]; if (!el) return;
        const x = e((t - T) / 0.5);
        el.style.setProperty("--o", x);
        el.classList.toggle("ent", x > 0.3);
        el.style.transform = 控えめ ? "" : "translateY(" + 8 * (1 - x) + "px)";
        if (k === 舞台.強) el.style.setProperty("--ul", 100 * e((t - T - 0.35) / 0.6) + "%");
      });
      if (舞台.矢) { const a = e((t - Math.max(時[0], 時[1]) - 0.3) / 0.25); 舞台.矢.style.opacity = a; 舞台.矢.style.transform = 控えめ ? "" : "scale(" + (0.6 + 0.4 * a) + ")"; }
    } else if (s.qa) {   // 問いと答え：問いの言葉で枠が出て、答えの言葉で判が押される
      const q = s.qa, Tq = P.当たり(q.hitQ) == null ? Th : Math.max(0, P.当たり(q.hitQ)), Ta0 = P.行頭(q.hitA), Ta = Math.max(Ta0 == null ? Tq + 2.5 : Math.max(0, Ta0), Tq + 1.2);   // 判は、答えの入った行の頭に合わせる（字幕は行の頭で全部出るので、判が遅れると先に読めてしまう）
      const a = e((t - Tq) / 0.5), b = 控えめ ? (t >= Ta ? 1 : 0) : clamp((t - Ta) / 0.4);
      if (舞台.ql) 舞台.ql.style.opacity = 1;
      舞台.qq.style.opacity = a; 舞台.qq.style.transform = 控えめ ? "" : "translateY(" + 8 * (1 - a) + "px)";
      舞台.qs.style.setProperty("--o", a);
      舞台.qm.style.opacity = a * (1 - b);
      舞台.qt.style.opacity = b ? clamp(b * 3) : 0;
      舞台.qt.style.transform = 控えめ ? "" : "scale(" + (1 + 0.8 * (1 - ease(b))) + ") rotate(" + (-4 * ease(b)) + "deg)";   // 大きい所から、ぽんと押される
      舞台.qs.classList.toggle("done", b >= 1);
    } else if (s.steps) {   // 流れ：1 段ずつ。段の言葉に来た所で出る
      let 前 = -9;
      s.steps.items.forEach((x, k) => {
        const T = Math.max(P.当たり(x.hit) == null ? Th + k * 1.8 : Math.max(0, P.当たり(x.hit)), 前 + 0.8); 前 = T;
        const el = 舞台.段[k]; if (!el) return;
        const f = e((t - T) / 0.45);
        el.style.setProperty("--o", f); el.style.transform = 控えめ ? "" : "translateY(" + 10 * (1 - f) + "px)";
      });
    }
    if (舞台.pop) {   // C：意外な数字で、パオやんがびっくり
      const q = 控えめ ? (t >= Th + 1.1 && t < Th + 2.6 ? 1 : 0) : Math.sin(Math.PI * clamp((t - (Th + 1.1)) / 1.5));
      舞台.pop.style.opacity = clamp(q * 3); 舞台.pop.style.transform = 控えめ ? "" : "translateY(" + (-14 * q) + "px) rotate(" + (-8 * q) + "deg) scale(" + (1 + 0.1 * q) + ")";
      舞台.sr.style.opacity = clamp(q * 2); 舞台.sr.style.transform = 控えめ ? "" : "scale(" + (0.6 + 0.5 * q) + ") rotate(14deg)";
    }
    // 話題の終わり：出典つきの「元の記事を読む」を光らせる
    const rd = $("rd"); if (rd) rd.classList.toggle("on", t >= Math.max(P.問終, P.終 - 6));
  }
  const 動きを回す = now => {
    if (!sl.isConnected) return;
    if (前の時計 && !声 && !止めている && !押し中) 経過 += Math.min(100, now - 前の時計);
    前の時計 = now; 動かす(); 動き見張り = requestAnimationFrame(動きを回す);
  };

  function 描く(再描画) {
    const s = S[i];
    sl.className = "sl " + s.p;
    $("bd").textContent = s.p === "f" ? "前半・大学" : "後半・人事"; $("cn").textContent = (i + 1) + " / " + N;
    let 進み = Math.round((l + 1) / s.lines.length * 100);
    if (声) {   // 声のときは、その枚の中の時間の進みで棒を伸ばす
      const 始 = (章.find(c => c.i === i) || { t: 0 }).t, 次 = 章.find(c => c.i > i), 終 = 次 ? 次.t : (声.duration || 始 + 1);
      進み = Math.max(0, Math.min(100, (声.currentTime - 始) / Math.max(0.5, 終 - 始) * 100));
    }
    $("sg").innerHTML = S.map((_, k) => '<i style="--f:' + (k < i ? 100 : k === i ? 進み : 0) + '%"></i>').join("");
    if (再描画) {
      $("tt").innerHTML = wbr(s.ttl);
      札の状態 = ""; 計画 = null; 舞台を作る(s);
      const 舞台あり = !!(s.key || s.num || s.pair || s.qa || s.steps);   // 動きの素材があれば、大きな数字の所を舞台に置きかえる
      $("mid").classList.toggle("stg-on", 舞台あり);
      $("mid").classList.toggle("calm", !舞台あり && !s.big);   // 何も無い話題：見出しの下に細い線が静かに伸びるだけ（plain）
      if (s.big && !舞台あり) 数を数える($("bg"), s.big); else { cancelAnimationFrame(数える); $("bg").innerHTML = ""; }
      $("bn").innerHTML = s.big && s.bigNote && !舞台あり ? wbr(s.bigNote) : "";
      元の記事を用意する(s);
      if (!最初の描画 && 前の枚 !== i) めくる();
      前の枚 = i; 最初の描画 = false;
    }
    const 行 = s.lines[Math.min(l, s.lines.length - 1)];
    const 前の吹き出し = $("bb").dataset.k, 今 = i + ":" + l;
    if (再描画 || 前の吹き出し !== 今) {
      $("bb").dataset.k = 今; 経過 = 0;
      今の組();
      if (再描画) { 収める(); requestAnimationFrame(収める); }   // 収まる大きさを決めたあと、吹き出しを組み直す（1 つ前を出せるかは、ここで決まる）。大きな数字は次の 1 コマで文字が入るので、もう 1 回測る
    } else if (再描画) 収める();
    位置を書く({ i: i, t: 声 ? 声.currentTime : 0, mode: 声 ? "voice" : "slides" });
    動かす();
  }
  // ---- 声なし（字幕の長さでめくる）
  function 次の行() {
    if (声) { 声で次(); return; }
    if (l + 1 < S[i].lines.length) { l++; 描く(false); 待つ(); } else 次へ();
  }
  function 次へ() { if (i + 1 >= N) { 位置を書く({ i: N, done: true }); おわりを出す(); return; } i++; l = 0; 描く(true); 待つ(); }
  function 前へ() {
    if (声) { 声で前(); return; }
    clearTimeout(タイマー); if (l > 0) { l--; 描く(false); } else if (i > 0) { i--; l = 0; 描く(true); } else 描く(true); 待つ();
  }
  function 待つ() { clearTimeout(タイマー); if (声 || 止めている || 押し中) return; タイマー = setTimeout(次の行, 行の長さ(S[i].lines[l].text)); }
  // ---- 声あり（声の位置に合わせる）
  function 声に合わせる() {
    if (!声) return;
    const k = 今の章(声.currentTime);
    const c = k >= 0 ? 章[k] : { i: 0, l: 0 };
    if (c.i >= N) {
      // おわりの画面へ声ごと引き継ぐ。スライド側の見張りと ended は外す（残ると、おわりの画面を作り直して声を止めてしまう）
      引き継ぐ = true; const 渡す = 声; 声 = null; cancelAnimationFrame(見張り);
      渡す.onended = null; 渡す.onplay = null; 渡す.onpause = null;
      位置を書く({ i: N, done: true }); おわりを出す(渡す, 章); return;
    }
    const 枚が変わる = c.i !== i;
    i = c.i; l = c.l;
    描く(枚が変わる);
    $("tm").textContent = mm(声.currentTime) + " / " + mm(声.duration || 0);
  }
  function 声で次() { const k = 今の章(声.currentTime); if (k + 1 < 章.length) 声.currentTime = 章[k + 1].t; else 声.currentTime = 声.duration || 声.currentTime; 声に合わせる(); }
  function 声で前() {
    const k = 今の章(声.currentTime);
    if (k < 0) { 声.currentTime = 0; 声に合わせる(); return; }
    声.currentTime = (声.currentTime - 章[k].t > 1.5 || k === 0) ? 章[k].t : 章[k - 1].t; 声に合わせる();
  }
  function 枚へ(向き) {   // ◀ ▶ のボタンは、話題（枚）ごとに動く
    if (!声) { 向き > 0 ? (clearTimeout(タイマー), 次へ()) : 前へ(); return; }
    const 目当て = 向き > 0 ? i + 1 : (声.currentTime - ((章.find(c => c.i === i) || { t: 0 }).t) > 2 ? i : i - 1);
    const c = 章.find(x => x.i === Math.max(0, 目当て));
    声.currentTime = c ? c.t : (声.duration || 0);
    声に合わせる();
  }
  function 声なしに戻る(文) {
    if (声) { try { 声.pause(); } catch (_) { /* もう止まっている */ } }
    声 = null; cancelAnimationFrame(見張り);
    $("tm").textContent = ""; $("cr").textContent = "声・BGM・効果音は、読みこめなかったので字幕だけで流しています。" + 再利用の注意;
    if (文) { $("ht").textContent = 文; $("ht").classList.remove("gone"); }
    止まりを直す(); 待つ();
  }
  const 止まりを直す = () => { const 止 = 声 ? 声.paused : 止めている; $("pp").textContent = 止 ? "▶" : "⏸"; };
  $("pp").onclick = () => {
    if (声) { 声.paused ? 声.play().catch(() => {}) : 声.pause(); return; }
    止めている = !止めている; 止まりを直す(); 止めている ? clearTimeout(タイマー) : 待つ();
  };
  $("prev").onclick = () => 枚へ(-1); $("next").onclick = () => 枚へ(1);
  $("home").onclick = ホームを出す;
  // 右タップで次・左で戻る・長押しで止まる
  let 長押し = null, 長押しした = false, 押す前に流れていた = false;
  const area = $("area");
  area.addEventListener("pointerdown", () => {
    長押しした = false;
    長押し = setTimeout(() => {
      長押しした = true; 押し中 = true; clearTimeout(タイマー);
      if (声) { 押す前に流れていた = !声.paused; 声.pause(); }
      const h = document.createElement("div"); h.className = "held"; h.id = "held"; h.textContent = "止めています"; sl.appendChild(h);
    }, 380);
  });
  const 離す = e => {
    clearTimeout(長押し);
    if (長押しした) { 押し中 = false; const h = $("held"); if (h) h.remove(); if (声 && 押す前に流れていた) 声.play().catch(() => {}); 待つ(); 長押しした = false; return; }
    if (e.type !== "pointerup") return;
    const r = area.getBoundingClientRect();
    if ((e.clientX - r.left) < r.width * 0.35) 前へ(); else { clearTimeout(タイマー); 次の行(); }
  };
  area.addEventListener("pointerup", 離す); area.addEventListener("pointercancel", 離す); area.addEventListener("pointerleave", e => { if (長押しした) 離す(e); });
  const キー = e => { if (e.key === "ArrowRight") { clearTimeout(タイマー); 次の行(); } else if (e.key === "ArrowLeft") 前へ(); else if (e.key === " ") { e.preventDefault(); $("pp").click(); } };
  document.addEventListener("keydown", キー);
  止める道具.push(() => {
    clearTimeout(タイマー); clearTimeout(長押し); cancelAnimationFrame(数える); cancelAnimationFrame(見張り); cancelAnimationFrame(動き見張り); document.removeEventListener("keydown", キー);
    if (声 && !引き継ぐ) { 声.pause(); }
  });
  if (知らせ) $("ht").textContent = 知らせ;
  const 説明を消す = setTimeout(() => { const h = $("ht"); if (h) h.classList.add("gone"); }, 知らせ ? 7000 : 4000);
  止める道具.push(() => clearTimeout(説明を消す));
  $("crb").onclick = e => { e.stopPropagation(); const 開く = $("cr").classList.toggle("hidden") === false; $("crb").setAttribute("aria-expanded", 開く); $("crb").textContent = 開く ? "クレジット ▴" : "クレジット ▾"; 収める(); };
  window.addEventListener("resize", 収める); 止める道具.push(() => window.removeEventListener("resize", 収める));
  l = Math.min(l, S[i].lines.length - 1);
  // 元の記事ボタン：押してもスライドは進まない（タップ・長押しの受けから外す）。開くときは声を止める（戻ってきたところから続けられる）
  ["pointerdown", "pointerup", "pointercancel", "click"].forEach(ev => $("rd").addEventListener(ev, e => e.stopPropagation()));
  $("rd").addEventListener("click", () => { if (声 && !声.paused) 声.pause(); });
  動き見張り = requestAnimationFrame(動きを回す);

  // 声を使う：タップの中で再生を始める（iPhone は、タップの外からは鳴らせない）
  if (声を使う && 声あり()) {
    章 = 声の章();
    声 = new Audio();
    声.preload = "auto"; 声.setAttribute("playsinline", ""); 声.src = D.audio.url;
    $("cr").innerHTML = クレジット();
    $("ht").textContent = "右タップで次へ ・ 左で戻る ・ 長押しで止める（声も動きます）";
    const 試し = Q.get("at") != null ? Number(Q.get("at")) : null;   // 試し用：?view=voice&at=秒 で、その秒に止めて見せる
    const 始め = 試し != null ? 試し : (() => { const c = 章.find(x => x.i === i); return 位置を読む().mode === "voice" && 位置を読む().t > 1 && 番号 > 0 ? 位置を読む().t : (c ? (i === 0 ? 0 : c.t) : 0); })();
    try { 声.currentTime = 始め; } catch (_) { /* 読みこみ前は、読めてから合わせる */ }
    声.addEventListener("loadedmetadata", () => { if (Math.abs(声.currentTime - 始め) > 1) 声.currentTime = 始め; 声に合わせる(); }, { once: true });
    声.onplay = 止まりを直す; 声.onpause = 止まりを直す;
    声.onended = () => { 位置を書く({ i: N, done: true }); 引き継ぐ = false; おわりを出す(); };
    声.onerror = () => 声なしに戻る("声を読みこめなかったので、字幕だけで流しています。");
    const 回す = () => { if (!声) return; if (!声.paused) 声に合わせる(); if (声) 見張り = requestAnimationFrame(回す); };
    見張り = requestAnimationFrame(回す);
    描く(true);
    $("tm").textContent = "0:00";
    if (試し != null) { 声.addEventListener("loadedmetadata", () => { 声.currentTime = 試し; 声に合わせる(); }, { once: true }); 声.addEventListener("seeked", 声に合わせる); 声.load(); 止まりを直す(); return; }
    声.play().then(止まりを直す).catch(() => { 止まりを直す(); $("ht").textContent = "▶ をおすと、声つきで流れます"; $("ht").classList.remove("gone"); });
    return;
  }
  $("cr").innerHTML = クレジット();   // 声なしで読むときも、開けばクレジットが見える
  止まりを直す(); 描く(true); 待つ();
}

// ---- おわりの一覧（声が続いていれば、おさらいの字幕を声に合わせて出す）
function おわりを出す(声, 章) {
  止める(); ctaを作る(true);
  const S = D.slides, N = S.length;
  const 終 = (D.end.lines && D.end.lines[0]) || { who: "pao", text: "ほな、ちょっと考えてみてな。" };
  const 吹き出し = 行 => '<div class="bb ' + (行.who === "pao" ? "p" : "h") + '"><span class="nm">' + 名前[行.who] + '</span><br>' + wbr(行.text) + (行.who === "pao" ? '<img src="img/zou.svg" alt="">' : "") + '</div>';
  app.innerHTML = '<div class="sl end"><div class="in"><div class="endhd"><button class="x" id="home" aria-label="ホームへ">×</button><h2>以上、' + N + 'つの話題でした</h2></div>' +
    '<div class="endlist" id="el"></div>' +
    '<div class="bubbles" id="eb">' + 吹き出し(終) + '</div>' +
    '<div class="endbtns" id="eg"><button class="btn g" id="again">もう一度、朝刊を見る</button></div></div></div>';
  document.getElementById("el").innerHTML = S.map((s, k) => '<div class="erow ' + (s.p === "f" ? "u" : "j") + '"><button class="band ' + (s.p === "f" ? "u" : "j") + '" data-k="' + k + '"><span class="lb ' + (s.p === "f" ? "u" : "j") + '">' + (s.p === "f" ? "大学" : "人事") + '</span> ' + wbr(s.ttl || s.full) + '</button>' +
    (/^https?:\/\//.test(s.url || "") ? '<a class="ego" href="' + esc(s.url) + '" target="_blank" rel="noopener" aria-label="元の記事を読む：' + esc(s.source || "") + '">記事<b>›</b></a>' : "") + '</div>').join("");
  document.getElementById("el").querySelectorAll("button").forEach(b => b.onclick = () => 再生する("slides", { i: Number(b.dataset.k), t: 0 }, true));
  document.getElementById("home").onclick = ホームを出す;
  document.getElementById("again").onclick = () => { 位置を書く({ i: 0, t: 0, done: false, mode: "voice" }); 再生する("slides", { i: 0, t: 0 }, true); };
  // 声が終わったら（または声なしで来たら）、「4択」と「もう一度」を目立たせる
  const 目立たせる = () => {
    const g = document.getElementById("eg"); if (!g) return;
    g.classList.add("done");
    document.getElementById("again").className = "btn p";
    const q = document.getElementById("quiz"); if (q) q.classList.add("glow");
  };
  if (声 && !声.ended && 章) {
    // 声の残り（おさらいの1問など）を、吹き出しで流す。効果音（パオーン）は字幕にしない
    const 残り = 章.filter(c => c.i >= N && !/^パオーン/.test(c.text));
    let 前 = "", 見張り = null;
    const 回す = () => {
      let c = null; 残り.forEach(x => { if (x.t <= 声.currentTime + 0.05) c = x; });
      const k = c ? c.t + c.text : "";
      if (c && k !== 前) { 前 = k; document.getElementById("eb").innerHTML = 吹き出し({ who: c.who === "pao" || c.who === "パオやん" ? "pao" : "hana", text: c.text }); }
      見張り = requestAnimationFrame(回す);
    };
    見張り = requestAnimationFrame(回す);
    声.onended = () => { cancelAnimationFrame(見張り); 目立たせる(); };
    止める道具.push(() => { cancelAnimationFrame(見張り); 声.onended = null; 声.pause(); });
  } else {
    目立たせる();
  }
}
