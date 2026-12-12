// ドパガキ門番 Webアプリ版：保存と記録（B: 学習ロジック・データ）
//
// localStorage に入るデータの形は、このファイルで決める。
// 画面側（gate.js / home.js）はこの形を読んで表示する。項目を増やしたい・変えたいときは、
// このファイルを直してチャットで共有する。
//
// 【読み込み順】index.html で gate.js の「後」に読み込むこと。
//   gate.js の先頭が `window.DG = {}` で DG を作り直すため、前に置くとここで作ったものが消える。
//   gate.js にある DG.state / DG.store / DG.settings / DG.loadSettings / DG.saveSettings は、
//   ここで上書きされる（こちらが正）。
//   gate.js の DG.init は DOMContentLoaded で動くので、後に置いても起動には間に合う。
//
// ---- キーは3つ。性質（増え方）が違うので分けている ----
//
// "dg"：利用者の記録（ほぼ一定の大きさ。最大でも数十KB）
// {
//   version: 1,                 // データの形の版。形を変えたら上げて、normalizeState で古い形を読み替える
//   uid: "3f2a…",               // テスターID。初回起動時にランダムに作る（名前などとは結びつかない）
//   createdAt: "2026-12-11T…",  // 初回起動の時刻（ISO 形式、UTC）
//
//   // 画面に出す集計（以前からある項目。home.js も読んでいるので、名前と型は変えない）
//   points: 120,                // 合計ポイント
//   streak: 3,                  // 連続日数
//   lastDate: "2026-12-11",     // 最後に合格した日（朝4時区切り）
//   review: ["accurate"],       // 間違えた単語（優先して出し直す）
//   todayPoints: 30,            // 今日のポイント
//   pointsDate: "2026-12-11",   // todayPoints / todayCount がいつの数字か
//   todayCount: 5,              // 今日の正解数
//   daily: { "2026-12-11": 5 }, // 日ごとの正解数（直近60日）
//
//   // 単語ごとの記録（2026-12-03 #4）。キーは英単語そのもの。単語の数で頭打ちになる
//   words: { accurate: { correct: 2, wrong: 1, lastShownAt: "2026-12-11T…" } }  // lastShownAt は最後に答えた時刻
// }
//
// "dg-log"：ログ（使うほど増える。直近60日かつ最後の1000件だけ残し、古いものから消す）
// {
//   version: 1,
//   gates: [                    // ゲート1回ごとの記録（2026-12-03 #5。古い順）
//     { startedAt: "…", finishedAt: "…", seconds: 24.3, day: "2026-12-11",
//       practice: false,          // 合格後の練習モードか
//       completed: true }         // 合格まで進んだか（途中でやめたら false のまま残る）
//   ],
//   errors: 0                   // 異常時に素通りした回数（#15）
// }
//
// "dg-settings"：設定（問題数・難易度）。home.js もこのキーを直接読んでいる
// { need: 3, level: "all" }     // need は 1〜5、level は "all" か 1 / 3 / 5
//
// 容量がいっぱいで保存に失敗したときは、ログの古いほうから半分ずつ消して空けてから保存し直す。
// ログより、ポイントや連続日数（消えると本人が損をする記録）を優先して守るため。
// 閲覧した動画の URL やタイトルは保存しない。
(function () {
  const DG = window.DG = window.DG || {};

  const KEY = "dg";
  const LOG_KEY = "dg-log";
  const SETTINGS_KEY = "dg-settings";
  const BROKEN_KEY = "dg-broken"; // 読めなかった "dg" の生データの退避先
  const APP = "dopagaki-monban";
  const VERSION = 1;
  const KEEP_DAYS = 60;   // daily とログを残す日数
  const GATES_MAX = 1000; // ログを残す件数

  DG.STATE_VERSION = VERSION;

  // ---- 小さな道具 ----
  const now = () => new Date().toISOString();
  const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
  const str = (v, d) => (typeof v === "string" ? v : d);
  const isDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k);

  // 1日の区切りは朝4時（チーム決定）。gate.js の DG.dayKey と同じ定義
  const dayKey = (d) => {
    const t = new Date((d || new Date()).getTime() - 4 * 3600e3);
    const p = n => String(n).padStart(2, "0");
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
  };
  // これより前の日付の daily とログは消す
  const keepLimit = () => dayKey(new Date(Date.now() - KEEP_DAYS * 864e5));

  function newId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    } catch (e) {}
    let s = "";
    for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s;
  }

  function readJSON(key) {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch (e) { return { ok: false }; }
    if (!raw) return { ok: true, value: undefined };
    try { return { ok: true, value: JSON.parse(raw) }; } catch (e) { return { ok: false, raw }; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  // ---- データの形：利用者の記録（"dg"） ----
  DG.emptyState = () => ({
    version: VERSION, uid: "", createdAt: "",
    points: 0, streak: 0, lastDate: "", review: [],
    todayPoints: 0, pointsDate: "", todayCount: 0, daily: {},
    words: {}
  });

  // どんな値が来ても、上の形にそろえて返す。読み込み・JSON取り込みの両方で使う。
  // 古いセーブデータ（uid や words が無い）もそのまま読める。知らない項目は捨てる。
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
    if (isObj(s.daily)) {
      const limit = keepLimit();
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
    return out;
  };

  // ---- データの形：ログ（"dg-log"） ----
  DG.emptyLog = () => ({ version: VERSION, gates: [], errors: 0 });

  function normalizeGate(g) {
    return {
      startedAt: g.startedAt,
      finishedAt: str(g.finishedAt, ""),
      seconds: num(g.seconds, null),
      day: str(g.day, ""),
      practice: g.practice === true,
      completed: g.completed === true
    };
  }

  // 直近60日かつ最後の1000件だけ残す（新しいほうを残し、古いほうから消す）
  function trimGates(gates) {
    const limit = keepLimit();
    return gates.filter(g => !g.day || g.day >= limit).slice(-GATES_MAX);
  }

  DG.normalizeLog = (s) => {
    const out = DG.emptyLog();
    if (!isObj(s)) return out;
    if (Array.isArray(s.gates)) {
      out.gates = trimGates(s.gates.filter(g => isObj(g) && typeof g.startedAt === "string").map(normalizeGate));
    }
    out.errors = num(s.errors, 0);
    return out;
  };

  // ---- データの形：設定（"dg-settings"） ----
  // 旧形式 "basic"/"intermediate" が保存されていたら 1/3 に読み替える（gate.js にあった処理と同じ）
  DG.normalizeSettings = (s) => {
    const out = { need: 3, level: "all" };
    if (!isObj(s)) return out;
    if ([1, 2, 3, 4, 5].includes(Number(s.need))) out.need = Number(s.need);
    if (s.level === "basic") out.level = 1;
    else if (s.level === "intermediate") out.level = 3;
    else if (s.level === "all") out.level = "all";
    else if ([1, 3, 5].includes(Number(s.level))) out.level = Number(s.level);
    return out;
  };

  // ---- 保存と読み込み ----
  DG.state = DG.emptyState();
  DG.logData = DG.emptyLog();
  DG.settings = DG.normalizeSettings({});

  // ログの古いほうから半分を消す。消すものがなければ false
  function dropOldLog() {
    const n = DG.logData.gates.length;
    if (!n) return false;
    DG.logData.gates = DG.logData.gates.slice(Math.ceil(n / 2));
    return true;
  }

  // 保存できるまで、ログを半分ずつ消して空けながらやり直す
  function writeWithRoom(key, value) {
    if (writeJSON(key, value)) return true;
    while (dropOldLog()) {
      writeJSON(LOG_KEY, DG.logData);
      if (writeJSON(key, value)) return true;
    }
    return false;
  }

  DG.store = {
    // localStorage から読んで、形をそろえて返す（DG.state は変えない）。home.js などの読むだけの画面向け
    read() {
      const r = readJSON(KEY);
      if (!r.ok) {
        // 壊れていて読めない。上書きで消える前に、生データを退避しておく
        if (r.raw) { try { localStorage.setItem(BROKEN_KEY, r.raw); } catch (e) {} }
        return DG.emptyState();
      }
      return DG.normalizeState(r.value);
    },
    readLog() {
      const r = readJSON(LOG_KEY);
      return DG.normalizeLog(r.ok ? r.value : undefined);
    },
    // 起動時に1回呼ぶ。初回ならテスターIDを作って保存する
    load() {
      DG.state = DG.store.read();
      DG.logData = DG.store.readLog();
      if (!DG.state.uid) {
        DG.state.uid = newId();
        DG.state.createdAt = now();
        DG.store.save();
      }
      return DG.state;
    },
    // 利用者の記録を保存する。容量が足りなければログを削って空ける。それでもだめなら false
    save() {
      return writeWithRoom(KEY, DG.state);
    },
    // ログを保存する。容量が足りなければ、古いログを削って入る分だけ残す
    saveLog() {
      DG.logData.gates = trimGates(DG.logData.gates);
      return writeWithRoom(LOG_KEY, DG.logData);
    }
  };

  // 設定（gate.js の DG.loadSettings / DG.saveSettings と同じ呼び方）
  DG.loadSettings = () => {
    const r = readJSON(SETTINGS_KEY);
    DG.settings = DG.normalizeSettings(r.ok ? r.value : undefined);
    return DG.settings;
  };
  DG.saveSettings = () => writeWithRoom(SETTINGS_KEY, DG.normalizeSettings(DG.settings));

  // ---- ゲート1回分の記録と、単語ごとの記録（#4・#5） ----
  // 画面側は、ゲート開始で begin、回答ごとに answer、合格で finish を呼ぶ。
  // finish を呼ばずに終わったゲート（途中でアプリを閉じた等）は completed: false のまま残る。
  let current = null; // 進行中のゲート（DG.logData.gates の最後の要素）

  DG.log = {
    begin(opts) {
      const g = {
        startedAt: now(), finishedAt: "", seconds: null, day: dayKey(),
        practice: !!(opts && opts.practice), completed: false
      };
      DG.logData.gates.push(g);
      current = g;
      DG.store.saveLog();
      return g;
    },
    // 回答1つ分。単語ごとの正解・不正解の回数を数える（"dg" に入る）
    answer(word, correct) {
      if (typeof word !== "string" || !word || word === "__proto__") return;
      const w = DG.state.words[word] || (DG.state.words[word] = { correct: 0, wrong: 0, lastShownAt: "" });
      if (correct) w.correct += 1; else w.wrong += 1;
      w.lastShownAt = now();
      DG.store.save();
    },
    finish() {
      if (!current) return null;
      const g = current;
      g.finishedAt = now();
      g.seconds = Math.round((Date.parse(g.finishedAt) - Date.parse(g.startedAt)) / 100) / 10;
      g.completed = true;
      current = null;
      DG.store.saveLog();
      return g;
    },
    // 異常時に素通りしたときに呼ぶ（#15）
    error() {
      DG.logData.errors += 1;
      DG.store.saveLog();
    }
  };

  // ---- 書き出し・読み込み（テスターのデータ回収とバックアップ） ----
  // 形は拡張版の options.js（app / version / exportedAt / state）にそろえ、platform・log・settings を足した
  DG.exportData = () => ({
    app: APP, platform: "web", version: VERSION, exportedAt: now(),
    state: DG.state, log: DG.logData, settings: DG.loadSettings()
  });

  // JSON ファイルとして保存させる。ファイル名にテスターIDの先頭8文字を入れて、回収時に見分けやすくする
  DG.downloadExport = () => {
    const blob = new Blob([JSON.stringify(DG.exportData(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `dopagaki-web-${(DG.state.uid || "noid").slice(0, 8)}-${dayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // 書き出したデータを取り込む。成功なら null、だめなら理由の文字列を返す（拡張版の validate と同じ流儀）
  // 拡張版の書き出しファイル（log・settings が無い）も取り込める
  DG.importData = (data) => {
    if (!isObj(data)) return "ファイルの形が正しくありません";
    if (data.app !== APP) return "このアプリのファイルではありません";
    if (!isObj(data.state)) return "記録が入っていません";
    if (typeof data.version === "number" && data.version > VERSION) return "新しい版のファイルです。アプリを更新してください";
    const next = DG.normalizeState(data.state);
    if (!next.uid) { next.uid = DG.state.uid || newId(); next.createdAt = next.createdAt || now(); }
    DG.state = next;
    DG.logData = DG.normalizeLog(data.log);
    current = null;
    if (!DG.store.save()) return "保存できませんでした（容量が足りない可能性があります）";
    DG.store.saveLog();
    if (isObj(data.settings)) {
      DG.settings = DG.normalizeSettings(data.settings);
      DG.saveSettings();
    }
    return null;
  };

  DG.importText = (text) => {
    let data;
    try { data = JSON.parse(text); } catch (e) { return "JSONの形が正しくありません"; }
    return DG.importData(data);
  };
})();
