// ドパガキ門番 Chrome拡張版：保存と読み込み（B: 学習ロジック・データ）
//
// chrome.storage.local に入るデータの形と、その保存・読み込みだけを受け持つ。
// 記録をどう変えるか（ポイント、連続日数、ゲート記録など）は learning.js、そのルールは domain.js。
// Web版（web/storage.js）とは保存先が違うので、このファイルだけは別物。ほかの3つ
// （domain.js / words-csv.js / learning.js）は Web版と同じ中身。
//
// 【読み込み順】manifest.json：domain.js → storage.js → words-csv.js → record.js → learning.js → gate.js → main.js
//
// ---- キーは2つ ----
//
// "dg"：利用者の記録（Web版の "dg" と同じ項目に、拡張だけの usage / mode / settings を足したもの）
// {
//   version: 1, uid: "3f2a…", createdAt: "2026-12-11T…",   // データの版、テスターID、初回起動の時刻
//   points: 120, streak: 3, lastDate: "2026-12-11",          // 合計ポイント、連続日数、最後に合格した日
//   review: ["accurate"],                                    // 間違えた単語（優先して出し直す）
//   todayPoints: 30, pointsDate: "2026-12-11", todayCount: 5, // 今日のポイント・正解数と、それがいつの数字か
//   daily: { "2026-12-11": 5 },                              // 日ごとの正解数（直近60日）
//   words: { accurate: { correct: 2, wrong: 1, lastShownAt: "…" } },  // 単語ごとの記録（2026-12-03 #4）
//   usage: { "2026-12-11": 1800 },                           // 日ごとの YouTube 利用時間（秒）。record.js が書く
//   mode: "auto",                                            // "auto" / "record" / "gate" / "demo"
//   settings: { need: 3, level: 1 }                          // 問題数（1〜5）と難易度（"all" / 1 / 3 / 5）
// }
//   options.js（設定・記録のページ）もこのキーを直接読み書きしているので、項目の名前と型は変えない。
//
// "dg-log"：ログ（Web版と同じ形。直近60日かつ最後の1000件だけ残す）
// { version: 1, gates: [{ startedAt, finishedAt, seconds, day, practice, completed }], errors: 0 }
//
// 閲覧した動画の URL やタイトルは保存しない。
var DG = window.DG || (window.DG = {});

(function () {
  const KEY = "dg";
  const LOG_KEY = "dg-log";
  const VERSION = 1;
  const KEEP_DAYS = 60;
  const GATES_MAX = 1000;
  const MODES = ["auto", "record", "gate", "demo"];

  DG.STATE_VERSION = VERSION;

  // ---- 小さな道具 ----
  const now = () => new Date().toISOString();
  const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
  const str = (v, d) => (typeof v === "string" ? v : d);
  const isDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k);
  const keepLimit = () => DG.rules.dayKey(new Date(Date.now() - KEEP_DAYS * 864e5));

  function newId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    } catch (e) {}
    let s = "";
    for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s;
  }

  // ---- 設定（問題数・難易度） ----
  // 既定は 3問・レベル1。レベル1なのは、ペルソナが「少しだけ勉強が苦手な中1」で、
  // レベル2（中1の基礎）のデータがまだないため（options.js と同じ既定）
  DG.DEFAULT_SETTINGS = { need: 3, level: 1 };
  DG.normalizeSettings = (s) => {
    const out = { need: DG.DEFAULT_SETTINGS.need, level: DG.DEFAULT_SETTINGS.level };
    if (isObj(s)) {
      const need = Number(s.need);
      if ([1, 2, 3, 4, 5].includes(need)) out.need = need;
      const level = s.level === "all" ? "all" : Number(s.level);
      if (level === "all" || [1, 3, 5].includes(level)) out.level = level;
    }
    return out;
  };
  // learning.js が設定を読むときの入口（Web版の storage.js にも同じ名前がある）
  DG.getSettings = () => DG.normalizeSettings(DG.state.settings);

  // ---- データの形 ----
  DG.emptyState = () => ({
    version: VERSION, uid: "", createdAt: "",
    points: 0, streak: 0, lastDate: "", review: [],
    todayPoints: 0, pointsDate: "", todayCount: 0, daily: {},
    words: {},
    usage: {}, mode: "auto", settings: DG.normalizeSettings({})
  });

  // どんな値が来ても上の形にそろえて返す。古いセーブデータ（uid や words が無い）もそのまま読める
  DG.normalizeState = (s) => {
    const out = DG.emptyState();
    if (!isObj(s)) return out;
    out.uid = str(s.uid, "");
    out.createdAt = str(s.createdAt, "");
    out.points = num(s.points, 0);
    out.streak = num(s.streak, 0);
    out.lastDate = str(s.lastDate, "");
    if (Array.isArray(s.review)) out.review = s.review.filter(x => typeof x === "string");
    out.todayPoints = num(s.todayPoints, 0);
    out.pointsDate = str(s.pointsDate, "");
    out.todayCount = num(s.todayCount, 0);
    const limit = keepLimit();
    if (isObj(s.daily)) {
      Object.keys(s.daily).forEach(k => {
        if (isDay(k) && k >= limit && typeof s.daily[k] === "number") out.daily[k] = s.daily[k];
      });
    }
    if (isObj(s.words)) {
      Object.keys(s.words).forEach(w => {
        const r = s.words[w];
        if (w !== "__proto__" && isObj(r)) out.words[w] = { correct: num(r.correct, 0), wrong: num(r.wrong, 0), lastShownAt: str(r.lastShownAt, "") };
      });
    }
    // 利用時間は検証の前後比較に使うので、日数では削らない
    if (isObj(s.usage)) {
      Object.keys(s.usage).forEach(k => {
        if (isDay(k) && typeof s.usage[k] === "number" && s.usage[k] >= 0) out.usage[k] = s.usage[k];
      });
    }
    if (MODES.includes(s.mode)) out.mode = s.mode;
    out.settings = DG.normalizeSettings(s.settings);
    return out;
  };

  DG.emptyLog = () => ({ version: VERSION, gates: [], errors: 0 });

  function trimGates(gates) {
    const limit = keepLimit();
    return gates.filter(g => !g.day || g.day >= limit).slice(-GATES_MAX);
  }

  DG.normalizeLog = (s) => {
    const out = DG.emptyLog();
    if (!isObj(s)) return out;
    if (Array.isArray(s.gates)) {
      out.gates = trimGates(s.gates.filter(g => isObj(g) && typeof g.startedAt === "string").map(g => ({
        startedAt: g.startedAt,
        finishedAt: str(g.finishedAt, ""),
        seconds: num(g.seconds, null),
        day: str(g.day, ""),
        practice: g.practice === true,
        completed: g.completed === true
      })));
    }
    out.errors = num(s.errors, 0);
    return out;
  };

  // ---- 保存と読み込み ----
  DG.state = DG.emptyState();
  DG.logData = DG.emptyLog();

  // chrome.storage.local への書き込み。成功したら true。拡張を更新した直後の古いページなどで失敗しても止めない
  function setItems(items) {
    return new Promise(resolve => {
      try {
        chrome.storage.local.set(items, () => resolve(!(chrome.runtime && chrome.runtime.lastError)));
      } catch (e) { resolve(false); }
    });
  }

  // 保存できなければ、ログの古いほうから半分ずつ消して空けてからやり直す（ポイントなどを優先して守る）
  async function writeWithRoom(items) {
    if (await setItems(items)) return true;
    while (DG.logData.gates.length) {
      DG.logData.gates = DG.logData.gates.slice(Math.ceil(DG.logData.gates.length / 2));
      await setItems({ [LOG_KEY]: DG.logData });
      if (await setItems(items)) return true;
    }
    return false;
  }

  DG.store = {
    // 起動時に1回呼ぶ（main.js）。初回ならテスターIDを作って保存する。読み終わったら解決する Promise
    load() {
      return new Promise(resolve => {
        try {
          chrome.storage.local.get([KEY, LOG_KEY], v => {
            DG.state = DG.normalizeState(v && v[KEY]);
            DG.logData = DG.normalizeLog(v && v[LOG_KEY]);
            if (!DG.state.uid) {
              DG.state.uid = newId();
              DG.state.createdAt = now();
              DG.store.save();
            }
            resolve(DG.state);
          });
        } catch (e) { resolve(DG.state); } // 読めなくてもゲートは動かす（異常時は素通り、#15）
      });
    },
    save() {
      return writeWithRoom({ [KEY]: DG.state });
    },
    saveLog() {
      DG.logData.gates = trimGates(DG.logData.gates);
      return writeWithRoom({ [LOG_KEY]: DG.logData });
    }
  };

  // 設定のページ（options.js）で設定を変えたら、開いている YouTube のページにもすぐ反映する。
  // こうしないと、このページが次に保存したときに、古い設定で上書きしてしまう
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[KEY] || !isObj(changes[KEY].newValue)) return;
      const next = changes[KEY].newValue;
      DG.state.settings = DG.normalizeSettings(next.settings);
      if (MODES.includes(next.mode)) DG.state.mode = next.mode;
    });
  } catch (e) {}

  // 【gate.js をつなぐまでの仮】拡張の gate.js は、連続日数を「DG.today()」と「UTC の昨日」で比べている。
  // DG.today だけを domain.js の朝4時区切りにすると食い違って、朝4〜9時の合格で連続日数が 1 に戻ってしまうので、
  // それまでは今までどおり UTC の日付のままにしておく。
  // gate.js が DG.updateStreak() を呼ぶ形になったら、この行を消す（朝4時区切りに切り替わる。2026-12-03 #7）。
  DG.today = () => new Date().toISOString().slice(0, 10);
})();
