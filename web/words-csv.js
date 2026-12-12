// ドパガキ門番：単語データの取り出し（CSV 版）（B: 学習ロジック・データ）
//
// 【このファイルは2か所に同じものを置いている】web/words-csv.js と dopagaki-demo/src/words-csv.js
//   中身はまったく同じ（拡張は dopagaki-demo フォルダの外のファイルを読めないため、コピーしている）。
//   直すときは両方を同じように直すこと。環境によって違うのは storage.js（保存先）だけ。
//
// 単語をどこから持ってくるかだけを受け持つ（リポジトリ）。learning.js は DG.wordRepo の2つの関数しか使わない。
//
//   await DG.wordRepo.load()        … 起動時に1回。単語データを用意する（失敗しても組み込みの24語で続ける）
//   DG.wordRepo.findByLevel(level)  … level（1 / 3 / 5、または "all"）の単語の配列を返す
//
// 1語の形（learning.js はこの形だけを前提にする）:
//   { en: "kitchen", ja: "台所", level: 1, exampleEn: "…", exampleJa: "…", tip: "…" }
//
// 【DB などに変えるとき】
//   このファイルの代わりに、同じ2つの関数を持つファイル（例: words-db.js）を作り、
//   読み込み先（Web版は index.html の <script>、拡張は manifest.json）を差し替える。learning.js は直さなくてよい。
//   DB なら findByLevel は「WHERE level = ?」で拾う形になる。
//   出題は待たずに行いたいので、load() で使う分を先に取ってきておき、findByLevel はすぐ返すこと。
//
// 【読み込み順】domain.js → storage.js → words-csv.js → learning.js
(function () {
  const DG = window.DG = window.DG || {};

  const CSV_PATH = "data/words.csv";
  // 拡張では拡張の中のファイルの URL に直す（manifest.json の web_accessible_resources に載せてある）。Web版はそのまま
  const csvUrl = () =>
    (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.getURL === "function")
      ? chrome.runtime.getURL(CSV_PATH) : CSV_PATH;
  const LEVELS = [1, 3, 5];

  // data/words.csv が読めなかったときに使う組み込みの24語
  const FALLBACK = [
    ["abandon","捨てる",1],["accurate","正確な",3],["achieve","達成する",1],["adopt","採用する",1],
    ["benefit","利益",1],["consider","よく考える",1],["decline","断る・減少",1],["efficient","効率的な",1],
    ["emphasize","強調する",1],["essential","不可欠な",1],["frequent","頻繁な",1],["generate","生み出す",1],
    ["hesitate","ためらう",1],["improve","改善する",1],["influence","影響",1],["maintain","維持する",1],
    ["negotiate","交渉する",1],["obtain","得る",1],["perform","実行する",1],["require","必要とする",1],
    ["reveal","明らかにする",1],["significant","重要な",1],["sustain","持続させる",1],["tend","傾向がある",1]
  ].map(([en, ja, level]) => ({ en, ja, level, exampleEn: "", exampleJa: "", tip: "" }));

  let words = FALLBACK.slice();

  // CSVパーサ（RFC 4180 相当）。ダブルクォートで囲まれた欄の中のカンマ・改行・"" に対応する。
  // 単純な split(",") は使わない（例文や tip にカンマが入るため）。
  function parseCSV(text) {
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

  // CSV 1行（7列: word,meaning_ja,pos,example_en,example_ja,level,tip）を1語に変換する。
  // 列が足りない・単語や意味が空の行は捨てる。
  function rowToWord(p) {
    if (!p || p.length < 7) return null;
    const en = (p[0] || "").trim(), ja = (p[1] || "").trim();
    if (!en || !ja) return null;
    const level = Number(p[5]);
    return { en, ja, level: LEVELS.includes(level) ? level : 1, exampleEn: p[3] || "", exampleJa: p[4] || "", tip: p[6] || "" };
  }

  DG.wordRepo = {
    async load() {
      try {
        if (typeof fetch !== "function") return;
        const res = await fetch(csvUrl());
        if (!res.ok) return;
        const rows = parseCSV(await res.text());
        if (!rows.length || rows[0][0] !== "word") return; // 見出しの行がない = 想定外のCSV
        const loaded = rows.slice(1).map(rowToWord).filter(Boolean);
        if (loaded.length >= 10) words = loaded;
      } catch (e) { /* 組み込みの24語で続ける（異常時は素通り、#15） */ }
    },
    findByLevel(level) {
      if (level === "all") return words.slice();
      return words.filter(w => w.level === level);
    }
  };

  // テスト用（CSV の読み方だけを確かめたいとき）
  DG.wordRepo._parseCSV = parseCSV;
})();
