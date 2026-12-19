// 要約図：トピックの頭に出す、ひと目で分かる図。
// 図の中身（言葉と数字）はその日のJSONに入っていて、ここはそれを形にするだけ。
//
// どの図も同じ枠で、まん中だけが「型」によって変わる。
//   上     … いまの段階（「審議会で議論中」「調査結果」など）
//   まん中 … 型ごとの図（下の5つ）
//   下     … 人事の目線（ひとこと）
//
// 型は5つ。どれにも合わない話は「なし」（上と下だけの、かんたんな形）。
//   対比 … 2〜3つのものを、棒の高さでくらべる（制度の考え方を見せる）
//   数字 … 調査結果などを、大きな数字と10個の点で見せる
//   流れ … だれが → 何を → 何のために、を矢印でつなぐ
//   比較 … 「これまで」と「これから」を左右に並べる（制度の改正）
//   年表 … 施行までの予定などを、時期の順に並べる

const 図のまん中の作り方 = {
  "対比": 対比の図,
  "数字": 数字の図,
  "流れ": 流れの図,
  "比較": 比較の図,
  "年表": 年表の図
};

// 図を1つ作る。図のデータが無いトピックでは null を返す（何も出さない）。
function 要約図を作る(図, 話題名) {
  if (!図 || !図.型) {
    return null;
  }
  const 枠 = 要素("div", "zu");

  const 上 = 要素("div", "zu-top");
  if (図.段階) {
    上.appendChild(要素("span", "zu-stage", 図.段階));
  }
  if (話題名) {
    上.appendChild(要素("span", "zu-theme", 話題名));
  }
  枠.appendChild(上);

  const 作り方 = 図のまん中の作り方[図.型];
  if (作り方) {
    枠.appendChild(作り方(図));
  }

  if (図.焦点 && 図.焦点.文) {
    const 焦点 = 要素("p", "zu-focus", 図.焦点.文);
    if (図.焦点.補足) {
      焦点.appendChild(要素("small", null, 図.焦点.補足));
    }
    枠.appendChild(焦点);
  }

  if (図.人事の目線) {
    const 下 = 要素("p", "zu-foot");
    下.appendChild(要素("b", null, "人事の目線"));
    下.appendChild(document.createTextNode(図.人事の目線));
    枠.appendChild(下);
  }
  return 枠;
}

// 対比：棒の高さでくらべる。大きさは 大・中・小 のどれか。
function 対比の図(図) {
  const かたまり = 要素("div", "zu-core");
  const 並び = 要素("div", "zu-bars");
  const 高さの目印 = { "大": "big", "中": "mid", "小": "small" };
  図.項目.forEach(function (項目) {
    const 一本 = 要素("div", "zu-bar " + (高さの目印[項目.大きさ] || "mid"));
    一本.appendChild(要素("i"));
    一本.appendChild(要素("strong", null, 項目.名前));
    if (項目.説明) {
      一本.appendChild(要素("span", null, 項目.説明));
    }
    並び.appendChild(一本);
  });
  かたまり.appendChild(並び);
  if (図.ひとこと) {
    かたまり.appendChild(要素("p", "zu-caption", 図.ひとこと));
  }
  return かたまり;
}

// 数字：大きな数字と、10個のうち何個かを塗った点。
function 数字の図(図) {
  const かたまり = 要素("div", "zu-core");
  const 並び = 要素("div", "zu-numbers");
  図.数字.forEach(function (件) {
    const 箱 = 要素("div", "zu-box");
    const 大きい字 = 要素("div", "zu-big");
    if (件.前) {
      大きい字.appendChild(要素("small", null, 件.前));
    }
    大きい字.appendChild(document.createTextNode(件.値));
    if (件.後) {
      大きい字.appendChild(要素("small", null, 件.後));
    }
    箱.appendChild(大きい字);
    箱.appendChild(要素("p", "zu-what", 件.説明));

    // 「10のうち7」のように割合で言える数字のときだけ、点を出す
    if (typeof 件.十のうち === "number") {
      const 点の列 = 要素("div", "zu-dots");
      for (let 番号 = 0; 番号 < 10; 番号 = 番号 + 1) {
        点の列.appendChild(要素("i", 番号 < 件.十のうち ? "on" : null));
      }
      箱.appendChild(点の列);
    }
    並び.appendChild(箱);
  });
  かたまり.appendChild(並び);
  if (図.もと) {
    かたまり.appendChild(要素("p", "zu-base", 図.もと));
  }
  return かたまり;
}

// 流れ：箱を矢印でつなぐ。最後の箱（行き着く先）だけ色を変える。
function 流れの図(図) {
  const 並び = 要素("div", "zu-core zu-flow");
  図.段.forEach(function (段, 番号) {
    if (番号 > 0) {
      並び.appendChild(要素("span", "zu-arrow"));
    }
    const 箱 = 要素("div", 番号 === 図.段.length - 1 ? "zu-box goal" : "zu-box");
    if (段.札) {
      箱.appendChild(要素("small", null, 段.札));
    }
    箱.appendChild(document.createTextNode(段.文));
    並び.appendChild(箱);
  });
  return 並び;
}

// 比較：これまで → これから。
function 比較の図(図) {
  const 並び = 要素("div", "zu-core zu-flow");
  並び.appendChild(比較の箱("これまで", 図.これまで, "zu-box"));
  並び.appendChild(要素("span", "zu-arrow"));
  並び.appendChild(比較の箱("これから", 図.これから, "zu-box goal"));
  return 並び;
}

function 比較の箱(札, 行たち, クラス名) {
  const 箱 = 要素("div", クラス名);
  箱.appendChild(要素("small", null, 札));
  行たち.forEach(function (行, 番号) {
    if (番号 > 0) {
      箱.appendChild(document.createElement("br"));
    }
    箱.appendChild(document.createTextNode(行));
  });
  return 箱;
}

// 年表：時期の順に並べる。「いま」の出来事に印を付ける。
function 年表の図(図) {
  const 並び = 要素("ol", "zu-core zu-timeline");
  図.出来事.forEach(function (出来事) {
    const 行 = 要素("li", 出来事.いま ? "now" : null);
    行.appendChild(要素("b", null, 出来事.時期));
    行.appendChild(要素("span", null, 出来事.内容));
    並び.appendChild(行);
  });
  return 並び;
}
