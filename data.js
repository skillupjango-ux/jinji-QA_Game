// どの画面からも使う、小さな道具をまとめたファイル。
// 画面ごとの処理は index.js / quiz.js / dict.js / topic.js に分けてある。

// アプリの名前と、ひとこと。名前を変えたいときは、ここを直すだけで全部の画面に効く。
const アプリ名 = "パオタイムズ";   // 2026-12-30 決定（旧「人事の朝刊」）。asakan.js の 番組名 と同じにする
const アプリのひとこと = "大学と人事のニュースを、毎朝";

// 学習記録をどこに置くか。
//   "ファイル" … 自分のPCで動かすとき。data/users/自分.json に保存する（サーバーが書き込む）
//   "ブラウザ" … 公開したとき。見ている人のブラウザの中に保存する（人ごとに別々になる）
// 公開用のフォルダを作るときに、publish.py がこの1行を "ブラウザ" に書き換える。
const 記録の置き場 = "ブラウザ";

// 自分のPCで動かすときの、使う人の名前（ファイル名になる）
const 使う人 = "自分";

// はじめて開いた人の学習記録（公開したときに使う）
const はじめての記録 = {
  "使う人": "あなた",
  "レベル": 1,
  "累計ポイント": 0,
  "レベルの幅": 10,
  "次のレベルまで": 10,
  "連続日数": 0,
  "最後に解いた日": null,
  "最後に学んだ日": null,
  "ジャンル別レベル": { "労働": 1, "研修": 1, "採用": 1 },
  "間違えた問題": []
};

// JSONファイルを1つ読む。
// 住所は「いま開いているページから見た場所」で書く（先頭に / を付けない）。
// こうしておくと、自分のPCでも公開先でも同じ書き方で読める。
async function データを読む(パス) {
  const 返事 = await fetch(パス);
  if (!返事.ok) {
    throw new Error(パス + " が読めませんでした（" + 返事.status + "）");
  }
  return await 返事.json();
}

// その日の内容（全員共通）。いちばん新しい日の分を読む。
// まだ今日の分が作られていないときは、前の日の分が出る。
async function その日のデータを読む() {
  const 最新 = await データを読む("data/latest.json");
  const その日 = await データを読む("data/topics/" + 最新.日付 + ".json");
  その日.ひとつ前の日付 = 最新.ひとつ前の日付;   // 連続日数を数えるのに使う
  return その日;
}

// 連続日数を数える。今日の問題をはじめて解いた日も、復習した日も「学んだ日」として数える。
//   日 … 今出ている最新の回の日付／ひとつ前 … その前の回の日付（無ければ null）
// 同じ回のうちは何度やっても1日分。前の回も学んでいれば +1、飛ばしていたら 1 からやり直す。
// 数えたら true、すでに数えてあって変わらなければ false を返す。
function 学んだ日を数える(記録, 日, ひとつ前) {
  const 前に学んだ日 = 記録.最後に学んだ日 || 記録.最後に解いた日 || null;
  if (前に学んだ日 === 日) {
    return false;
  }
  const 続いている = 前に学んだ日 === ひとつ前 || ひとつ前 === null || ひとつ前 === undefined;
  記録.連続日数 = 続いている ? 記録.連続日数 + 1 : 1;
  記録.最後に学んだ日 = 日;
  return true;
}

// 辞典・問題・バックナンバーを積み上げ始める日（2027-01-01 に持ち主が決めた）。これより前の分は、集めない・出さない。
// ここが決めている場所。publish.py・app_build.py は、この 1 行を start_day.py で読む（変えるときはここだけ）
const 始まりの日 = "2027-01-01";

// 話題のまとめ（全員共通）。始まりの日より前の経緯は出さない（経緯が無くなった話題は一覧から外す）
async function まとめ一覧を読む() {
  const 全部 = await データを読む("data/summaries.json");
  const 絞った = [];
  全部.forEach(function (まとめ) {
    const 経緯 = (まとめ.経緯 || []).filter(function (出来事) {
      return 出来事.日付 >= 始まりの日;
    });
    if (経緯.length === 0) {
      return;
    }
    絞った.push(Object.assign({}, まとめ, { 経緯: 経緯, 収録件数: 経緯.length }));
  });
  return 絞った;
}

// ある話題の問題を、これまでの日の分から集める。
// その話題が出た日は「経緯」に書いてあるので、その日のファイルだけを読む。
async function 話題の問題を集める(まとめ) {
  const 日付たち = Array.from(new Set(まとめ.経緯.map(function (出来事) {
    return 出来事.日付;
  })));

  const 集めた問題 = [];
  for (const 日付 of 日付たち) {
    let その日 = null;
    try {
      その日 = await データを読む("data/topics/" + 日付 + ".json");
    } catch (エラー) {
      continue;   // その日のファイルが無いときは飛ばす
    }
    その日.問題.forEach(function (問題) {
      if (問題.まとめid === まとめ.id) {
        問題.出た日 = 日付;
        集めた問題.push(問題);
      }
    });
  }
  return 集めた問題;
}

// 過去の問題から、まだ出していないものを1問えらぶ。もう無ければ null。
// 内容のある日は、まとめの「経緯」に出てくる日付から分かる。
async function 過去の問題を1つ選ぶ(もう出した問題文) {
  const まとめ一覧 = await まとめ一覧を読む();
  const 日付の集まり = new Set();
  まとめ一覧.forEach(function (まとめ) {
    まとめ.経緯.forEach(function (出来事) {
      日付の集まり.add(出来事.日付);
    });
  });

  // 日付をでたらめな順に並べて、出せる問題がある日が見つかるまで順に見る
  const 日付たち = Array.from(日付の集まり).sort(function () {
    return Math.random() - 0.5;
  });
  for (const 日付 of 日付たち) {
    let その日 = null;
    try {
      その日 = await データを読む("data/topics/" + 日付 + ".json");
    } catch (エラー) {
      continue;
    }
    const 出せる問題 = その日.問題.filter(function (問題) {
      return !もう出した問題文.includes(問題.問題文);
    });
    if (出せる問題.length > 0) {
      const 問題 = 出せる問題[Math.floor(Math.random() * 出せる問題.length)];
      問題.出た日 = 日付;
      return 問題;
    }
  }
  return null;
}

// 学習記録（人ごと）を読む。
async function 学習記録を読む() {
  if (記録の置き場 === "ファイル") {
    return データを読む("data/users/" + encodeURIComponent(使う人) + ".json");
  }
  try {
    const 保存してあるもの = localStorage.getItem("学習記録");
    if (保存してあるもの !== null) {
      return JSON.parse(保存してあるもの);
    }
  } catch (エラー) {
    // ブラウザの設定で保存が使えないときは、はじめての記録で進める
  }
  return JSON.parse(JSON.stringify(はじめての記録));
}

// 学習記録（人ごと）を保存する。
async function 学習記録を保存する(記録) {
  if (記録の置き場 === "ファイル") {
    const 返事 = await fetch("api/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(記録)
    });
    if (!返事.ok) {
      throw new Error("学習記録を保存できませんでした（" + 返事.status + "）");
    }
    return;
  }
  try {
    localStorage.setItem("学習記録", JSON.stringify(記録));
  } catch (エラー) {
    throw new Error("このブラウザには記録を保存できませんでした（プライベートモードでは保存されません）");
  }
}

// タグ名とクラス名と文字から、画面の部品を1つ作る。
function 要素(タグ名, クラス名, 文字) {
  const 部品 = document.createElement(タグ名);
  if (クラス名) {
    部品.className = クラス名;
  }
  if (文字 !== undefined && 文字 !== null) {
    部品.textContent = 文字;
  }
  return 部品;
}

// 「出典：〇〇（官公庁）」の1行を作る。
function 出典の行(出典) {
  const 行 = 要素("p", "source");
  行.appendChild(document.createTextNode("出典："));
  const リンク = 要素("a", null, 出典.名前);
  リンク.href = 出典.url;
  // 出典は外のサイトなので、新しいタブで開く（アプリの画面を残しておくため）
  リンク.target = "_blank";
  リンク.rel = "noopener";
  行.appendChild(リンク);
  行.appendChild(document.createTextNode("（" + 出典.種類 + "）"));
  return 行;
}

// 複数行の文章を、改行で区切った1つの段落にする。
function 文章の段落(クラス名, 行たち) {
  const 段落 = 要素("p", クラス名);
  行たち.forEach(function (行, 番号) {
    if (番号 > 0) {
      段落.appendChild(document.createElement("br"));
    }
    段落.appendChild(document.createTextNode(行));
  });
  return 段落;
}

// "2026-11-10" を "2026年11月10日" にする。
function 日付を読みやすく(日付) {
  const 部分 = 日付.split("-");
  return Number(部分[0]) + "年" + Number(部分[1]) + "月" + Number(部分[2]) + "日";
}

// --- どの画面にも出す飾り（看板と、下のタブの絵） ---------------------------

// 絵（アイコン）の形。色や線の太さは style.css で決める。
const 看板の絵 = '<img src="img/zou.svg" alt="">';   // 記者帽のゾウ（パオタイムズのアイコンと同じ）

const タブの絵 = {
  "今日": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/>' +
          '<path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>',
  "問題": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>' +
          '<path d="M8 12.5l2.8 2.8L16 9.5"/></svg>',
  "辞典": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/>' +
          '<path d="M5 17a3 3 0 0 1 3-3h10"/></svg>',
  "音声": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/>' +
          '<path d="M4 15a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2zM20 15a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2z"/></svg>'
};

// ブラウザのタブに出る小さな絵。画像ファイルを置かずに、ここで形を書いている。
const タブに出る絵 = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<rect width="24" height="24" rx="6" fill="#1c3f6e"/>' +
  '<path d="M6 16.5a6 6 0 0 1 12 0z" fill="#f6b04a"/>' +
  '<path d="M4.5 19h15M12 5v2.5M6 9l1.6 1.6M18 9l-1.6 1.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>');

function 飾りを付ける() {
  if (document.body.hasAttribute("data-plain")) {
    return;   // 朝刊アプリの画面（asakan.html）は自前の見出しを持つので、看板・タブの絵を付けない
  }
  // 1. 画面のいちばん上に、アプリ名の看板を出す
  const 看板 = 要素("div", "brand");
  const リンク = 要素("a", "brand-link");
  リンク.href = "asakan.html";
  const 絵 = 要素("span", "brand-mark");
  絵.innerHTML = 看板の絵;
  const 文字 = 要素("span", "brand-text");
  文字.appendChild(要素("span", "brand-name", アプリ名));
  文字.appendChild(要素("span", "brand-tagline", アプリのひとこと));
  リンク.appendChild(絵);
  リンク.appendChild(文字);
  看板.appendChild(リンク);
  document.body.prepend(看板);

  // 2. ブラウザのタブの名前と絵
  document.title = document.title + "｜" + アプリ名;
  const 絵の指定 = document.createElement("link");
  絵の指定.rel = "icon";
  絵の指定.href = "icons/icon-192.png";
  document.head.appendChild(絵の指定);

  // 3. 自分のPCで開いたときだけ、下のタブに「音声」（バックナンバー）を足す。
  //    公開先には音声の画面が無いので、足さない
  const タブの並び = document.querySelector(".tabs");
  if (記録の置き場 === "ファイル" && タブの並び) {
    const もうある = Array.from(タブの並び.children).some(function (タブ) {
      return タブ.textContent.trim() === "音声";
    });
    if (!もうある) {
      const 音声のタブ = 要素("a", null, "音声");
      音声のタブ.href = "audio.html";
      タブの並び.appendChild(音声のタブ);
    }
  }

  // 4. 下のタブに絵を付ける
  document.querySelectorAll(".tabs a, .tabs .tab-current").forEach(function (タブ) {
    const 名前 = タブ.textContent.trim();
    if (タブの絵[名前]) {
      タブ.textContent = "";
      const 絵の場所 = 要素("span", "tab-icon");
      絵の場所.innerHTML = タブの絵[名前];
      タブ.appendChild(絵の場所);
      タブ.appendChild(要素("span", "tab-label", 名前));
    }
  });
}

飾りを付ける();

// 読み込みに失敗したとき、何が起きたかを画面に出す。
function 失敗を伝える(場所, エラー) {
  場所.textContent = "";
  場所.appendChild(要素("p", "error", "データを読み込めませんでした。" + エラー.message));
  if (記録の置き場 === "ファイル") {
    場所.appendChild(要素("p", "error", "HTMLファイルを直接ひらくと動きません。起動.bat から起動して、http://127.0.0.1:8000 をひらいてください。"));
  } else {
    場所.appendChild(要素("p", "error", "少し時間をおいて、ページを読み込み直してください。"));
  }
}
