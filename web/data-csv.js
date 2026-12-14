// ドパガキ門番：問題データの取り出し（CSV 版）（B: 学習ロジック・データ）
//
// 問題データをどこから持ってくるかだけを受け持つ（リポジトリ）。DB などに変えるときは、このファイルを差し替える。
// learning.js は、どのリポジトリにも同じ2つの関数しか使わない:
//
//   await repo.load()          … 起動時に1回。データを用意する
//   repo.findByLevel(level)    … level（1 / 3 / 5、または "all"）の問題のもとの配列を返す
//
// リポジトリは3つ:
//   DG.wordRepo    … 英単語（data/words.csv）。YouTube 版。読めなければ組み込みの24語
//   DG.mathRepo    … 数学（data/math.csv）。Instagram 版
//   DG.sciSocRepo  … 理科と社会（data/science.csv・data/social.csv）。TikTok 版
//   数学・理科・社会は読めなければ空（learning.js の出題が null を返すので、画面側は素通りさせる。#15）
//
// 返す1件の形（domain.js の「問題の形」から、4択の並びと fromReview を除いたもの）:
//   英単語     { key: "kitchen", subject: "english", level: 1, unit: "", prompt: "kitchen", answer: "台所",
//               explanation: "", exampleEn: "…", exampleJa: "…", tip: "…" }
//   数学など   { key: "math:m1-001", subject: "math", level: 1, unit: "足し算・引き算", prompt: "478 + 256 =",
//               choices: ["724","734","634","744"], answer: "734", explanation: "…", exampleEn: "", exampleJa: "", tip: "" }
//   key の印（"math:" / "sci:" / "soc:"）は、今の instagram.js・tiktok.js が復習リストで使っている形に合わせてある。
//
// 【DB に変えるとき】同じ3つのリポジトリ（load / findByLevel）を持つファイル（例: data-db.js）を作り、読み込み先を差し替える。
//   learning.js は直さなくてよい。出題は待たずに行いたいので、load() で使う分を先に取ってきておくこと。
//
// 【読み込み順】domain.js → storage.js → data-csv.js → learning.js
(function () {
  const DG = window.DG = window.DG || {};
  const LEVELS = [1, 3, 5];

  // ======== CSV の読み方（英単語と、数学・理科・社会で共通） ========

  // CSVパーサ（RFC 4180 相当）。ダブルクォートで囲まれた欄の中のカンマ・改行・"" に対応する。
  // 単純な split(",") は使わない（解説や tip にカンマが入るため）。
  function parse(text) {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    const pushField = () => { row.push(field); field = ""; };
    const pushRow = () => { pushField(); rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } // "" は " 1文字
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"') {
        if (field === "") inQuotes = true;
        else field += ch;
      } else if (ch === ",") pushField();
      else if (ch === "\r") { /* \n とセットで処理する */ }
      else if (ch === "\n") pushRow();
      else field += ch;
    }
    if (field !== "" || row.length) pushRow(); // 最終行（末尾に改行がない場合）
    return rows;
  }

  // 拡張では拡張の中のファイルの URL に直す（manifest.json の web_accessible_resources に載せる）。Web版はそのまま
  function url(path) {
    return (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.getURL === "function")
      ? chrome.runtime.getURL(path) : path;
  }

  // CSV を読んで、見出しの行（1列目が firstHeader）を確かめ、データの行を返す。読めなければ null
  async function fetchRows(path, firstHeader) {
    try {
      if (typeof fetch !== "function") return null;
      const res = await fetch(url(path));
      if (!res.ok) return null;
      const rows = parse(await res.text());
      if (!rows.length || rows[0][0] !== firstHeader) return null; // 見出しが違う = 想定外のCSV
      return rows.slice(1);
    } catch (e) { return null; }
  }


  // ======== 英単語（YouTube 版） ========

  const toItem = (en, ja, level, exampleEn, exampleJa, tip) =>
    ({ key: en, subject: "english", level, unit: "", prompt: en, answer: ja, explanation: "", exampleEn, exampleJa, tip });

  // data/words.csv が読めなかったときに使う組み込みの24語
  const FALLBACK = [
    ["abandon","捨てる",1],["accurate","正確な",3],["achieve","達成する",1],["adopt","採用する",1],
    ["benefit","利益",1],["consider","よく考える",1],["decline","断る・減少",1],["efficient","効率的な",1],
    ["emphasize","強調する",1],["essential","不可欠な",1],["frequent","頻繁な",1],["generate","生み出す",1],
    ["hesitate","ためらう",1],["improve","改善する",1],["influence","影響",1],["maintain","維持する",1],
    ["negotiate","交渉する",1],["obtain","得る",1],["perform","実行する",1],["require","必要とする",1],
    ["reveal","明らかにする",1],["significant","重要な",1],["sustain","持続させる",1],["tend","傾向がある",1]
  ].map(([en, ja, level]) => toItem(en, ja, level, "", "", ""));

  // CSV 1行（7列: word,meaning_ja,pos,example_en,example_ja,level,tip）を1件に変換する。列が足りない・空の行は捨てる
  function wordRowToItem(p) {
    if (!p || p.length < 7) return null;
    const en = (p[0] || "").trim(), ja = (p[1] || "").trim();
    if (!en || !ja) return null;
    const level = Number(p[5]);
    return toItem(en, ja, LEVELS.includes(level) ? level : 1, p[3] || "", p[4] || "", p[6] || "");
  }

  let items = FALLBACK.slice();

  DG.wordRepo = {
    async load() {
      const rows = await fetchRows("data/words.csv", "word");
      if (!rows) return; // 組み込みの24語で続ける（異常時は素通り、#15）
      const loaded = rows.map(wordRowToItem).filter(Boolean);
      if (loaded.length >= 10) items = loaded;
    },
    findByLevel(level) {
      return level === "all" ? items.slice() : items.filter(x => x.level === level);
    }
  };

  // ======== 数学・理科・社会（Instagram 版・TikTok 版） ========
  // 3つの CSV は同じ11列の形: id,subject,level,unit,q,c1,c2,c3,c4,answer,exp（answer は正解の選択肢の番号 1〜4）
  const PREFIX = { math: "math:", science: "sci:", social: "soc:" };

  function questionRowToItem(p) {
    if (!p || p.length < 11) return null;
    const [id, subject, levelText, unit, q, c1, c2, c3, c4, answerText, exp] = p.map(x => (x || "").trim());
    const choices = [c1, c2, c3, c4];
    const answerIndex = Number(answerText) - 1;
    const level = Number(levelText);
    if (!id || !PREFIX[subject] || !q || !LEVELS.includes(level)) return null;
    if (choices.some(c => !c) || new Set(choices).size !== 4 || !(answerIndex >= 0 && answerIndex <= 3)) return null;
    return {
      key: PREFIX[subject] + id, subject, level, unit, prompt: q,
      choices, answer: choices[answerIndex], explanation: exp,
      exampleEn: "", exampleJa: "", tip: ""
    };
  }

  // paths の CSV をすべて読んで1つのリポジトリにする
  DG.makeQuestionRepo = (paths) => {
    let items = [];
    return {
      async load() {
        const all = [];
        for (const path of paths) {
          const rows = await fetchRows(path, "id");
          if (rows) all.push(...rows.map(questionRowToItem).filter(Boolean));
        }
        items = all;
      },
      findByLevel(level) {
        return level === "all" ? items.slice() : items.filter(x => x.level === level);
      }
    };
  };

  DG.mathRepo = DG.makeQuestionRepo(["data/math.csv"]);
  DG.sciSocRepo = DG.makeQuestionRepo(["data/science.csv", "data/social.csv"]);
})();
