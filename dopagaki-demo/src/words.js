// 単語データ（B: 学習ロジック・データ）
// data/words.csv はリポジトリ直下 data/words.csv のバンドルコピー。
// 元のCSVが更新されたら、このコピーも差し替えること。
// 形式: word,meaning_ja,pos,example_en,example_ja,level,tip（7列、level は数字 1/3/5）

// フォールバック用の24語。CSVの読み込みに失敗したときだけ使う（fail-open: ゲートは止めない）。
// level は全て 1（デフォルトの難易度でも出題できるようにする）。
DG.WORDS_FALLBACK = [
  { en: "abandon", ja: "捨てる", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "accurate", ja: "正確な", level: 3, exEn: "", exJa: "", tip: "" },
  { en: "achieve", ja: "達成する", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "adopt", ja: "採用する", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "benefit", ja: "利益", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "consider", ja: "よく考える", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "decline", ja: "断る・減少", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "efficient", ja: "効率的な", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "emphasize", ja: "強調する", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "essential", ja: "不可欠な", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "frequent", ja: "頻繁な", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "generate", ja: "生み出す", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "hesitate", ja: "ためらう", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "improve", ja: "改善する", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "influence", ja: "影響", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "maintain", ja: "維持する", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "negotiate", ja: "交渉する", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "obtain", ja: "得る", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "perform", ja: "実行する", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "require", ja: "必要とする", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "reveal", ja: "明らかにする", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "significant", ja: "重要な", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "sustain", ja: "持続させる", level: 1, exEn: "", exJa: "", tip: "" },
  { en: "tend", ja: "傾向がある", level: 1, exEn: "", exJa: "", tip: "" }
];
DG.WORDS = DG.WORDS_FALLBACK.slice();
DG.WORDS_FROM_CSV = false;

// CSVパーサ（RFC 4180 相当）。ダブルクォートで囲まれたフィールド内のカンマ・改行・"" に対応する。
// naive な split(",") は使わない（tip や例文にカンマが入るため）。
DG.parseCSV = (text) => {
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
};

// CSV 1行（7列）を単語オブジェクトに変換する。列が足りない・word/意味が空の行は捨てる。
DG.csvRowToWord = (p) => {
  if (!p || p.length < 7) return null;
  const en = (p[0] || "").trim(), ja = (p[1] || "").trim();
  if (!en || !ja) return null;
  const level = Number(p[5]);
  return { en, ja, level: [1, 3, 5].includes(level) ? level : 1, exEn: p[3] || "", exJa: p[4] || "", tip: p[6] || "" };
};

DG.loadWords = async () => {
  try {
    if (typeof fetch !== "function") return false;
    const url = chrome.runtime.getURL("data/words.csv");
    const res = await fetch(url);
    if (!res.ok) return false;
    const rows = DG.parseCSV(await res.text());
    if (!rows.length || rows[0][0] !== "word") return false; // ヘッダ行がない = 想定外のCSV
    const words = rows.slice(1).map(DG.csvRowToWord).filter(Boolean);
    if (words.length < 10) return false;
    DG.WORDS = words;
    DG.WORDS_FROM_CSV = true;
    return true;
  } catch (e) { return false; } // 失敗時はフォールバックの24語のまま
};

// ---- 設定（問題数・難易度） ----
// DG.state.settings に保存する。need: 1〜5（既定 3）、level: "all" | 1 | 3 | 5（既定 1）。
// 既定が 1 なのは、ペルソナが「少しだけ勉強が苦手な中1」で、level 2（中1の基礎）の
// データがまだ存在しないため。level 1 は中1でも無理なく解ける基本語になっている。
DG.DEFAULT_SETTINGS = { need: 3, level: 1 };
DG.normalizeSettings = (s) => {
  const out = { need: DG.DEFAULT_SETTINGS.need, level: DG.DEFAULT_SETTINGS.level };
  if (s && typeof s === "object") {
    const need = Number(s.need);
    if ([1, 2, 3, 4, 5].includes(need)) out.need = need;
    const level = s.level === "all" ? "all" : Number(s.level);
    if (level === "all" || [1, 3, 5].includes(level)) out.level = level;
  }
  return out;
};

// 1回のゲートで解く問題数（設定から。旧 DG.NEED 定数の置き換え）
DG.need = () => DG.normalizeSettings(DG.state.settings).need;

// 難易度で絞った出題プール。絞り込み結果が空なら全単語にフォールバックする（空プールで落ちないため）。
DG.wordPool = () => {
  const level = DG.normalizeSettings(DG.state.settings).level;
  if (level === "all") return DG.WORDS;
  const pool = DG.WORDS.filter(w => w.level === level);
  return pool.length ? pool : DG.WORDS;
};
