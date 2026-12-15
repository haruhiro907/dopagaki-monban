// ドパガキ門番 Webアプリ版：保存と読み込み（B: 学習ロジック・データ）
//
// localStorage に入るデータの形と、その保存・読み込みだけを受け持つ。
// 記録をどう変えるかは learning.js、そのルールは domain.js。保存の方法を DB などに変えるときは、このファイルを差し替える。
//
// 【読み込み順】gate.js → domain.js → storage.js → data-csv.js → learning.js
//   gate.js の先頭が `window.DG = {}` で DG を作り直すため、gate.js より前に置くとここで作ったものが消える。
//   gate.js にある DG.state / DG.store / DG.settings / DG.loadSettings / DG.saveSettings は、ここで上書きされる。
//
// ---- キーは5つ ----
// どのページ（gate.js・instagram.js・tiktok.js・home.js）も、保存するときは自分が知っている項目だけで
// "dg" を丸ごと書き直す。なので "dg" には、どのページも知っている項目だけを置き、
// 新しく足した記録は、ほかのページがさわらない別のキーに置く（上書きで消えないように）。
//
// "dg"：画面に出す集計（今までのページと同じ形。名前と型は変えない）
// {
//   points: 120,                // 合計ポイント（全ゲート共通）
//   streak: 3,                  // 連続日数
//   lastDate: "2026-12-11",     // 最後に合格した日（朝4時区切り）
//   review: ["accurate", "math:m1-001", "sci:sc1-002"],  // 復習リスト（間違えた問題とハートを付けた問題。全ゲート共通）
//   todayPoints: 30, pointsDate: "2026-12-11", todayCount: 5,  // 今日のポイント・正解数と、それがいつの数字か
//   daily: { "2026-12-11": 5 }  // 日ごとの正解数（直近60日）
// }
//
// "dg-stats"：問題ごとの記録（2026-12-03 #4。問題の数で頭打ち。全教科で約1000問・約60KB）
// { version: 1, items: { "accurate": { correct: 2, wrong: 1, gaveUp: 0, lastShownAt: "…" }, "math:m1-001": {…} } }
//
// "dg-log"：ゲート1回ごとの記録（2026-12-03 #5。直近60日かつ最後の1000件だけ残す）
// { version: 1,
//   gates: [{ gate: "youtube", startedAt: "…", finishedAt: "…", seconds: 24.3, day: "2026-12-11",
//             practice: false, completed: true }],   // completed: 合格まで進んだか（途中でやめたら false のまま）
//   errors: 0 }                                       // 異常時に素通りした回数（#15）
//
// "dg-meta"：テスターの識別（初回起動時に作る。名前などとは結びつかないランダムなID）
// { version: 1, uid: "3f2a…", createdAt: "2026-12-11T…" }
//
// "dg-settings"：設定（問題数・難易度・テーマ・効果音・チュートリアル既読）。home.js などもこのキーを直接読んでいる
// { need: 3, level: "all", theme: "dark", sound: true, tutorialSeen: false, grade: "" }
//   grade はチュートリアルで選んだ学年（"elementary"/"junior"/"high"/"adult"。level とセットで保存する）
//   need は 1〜5、level は "all" か 1 / 3 / 5、theme は "dark"（初期値）か "light"、sound は効果音ON/OFF（初期値はON）
//
// 容量がいっぱいで保存に失敗したときは、ログの古いほうから半分ずつ消して空けてから保存し直す。
// 閲覧した動画の URL やタイトルは保存しない。
(function () {
  const DG = window.DG = window.DG || {};

  const KEY = "dg";
  const STATS_KEY = "dg-stats";
  const LOG_KEY = "dg-log";
  const META_KEY = "dg-meta";
  const SETTINGS_KEY = "dg-settings";
  const BROKEN_KEY = "dg-broken"; // 読めなかった "dg" の生データの退避先
  const APP = "dopagaki-monban";
  const VERSION = 1;
  const KEEP_DAYS = 60;   // daily とログを残す日数
  const GATES_MAX = 1000; // ログを残す件数
  const GATE_NAMES = ["youtube", "instagram", "tiktok"];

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

  function readJSON(key) {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch (e) { return { ok: false }; }
    if (!raw) return { ok: true, value: undefined };
    try { return { ok: true, value: JSON.parse(raw) }; } catch (e) { return { ok: false, raw }; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  // ---- データの形（どんな値が来ても、この形にそろえて返す。知らない項目は捨てる） ----
  DG.emptyState = () => ({
    points: 0, streak: 0, lastDate: "", review: [],
    todayPoints: 0, pointsDate: "", todayCount: 0, daily: {}
  });
  DG.normalizeState = (s) => {
    const out = DG.emptyState();
    if (!isObj(s)) return out;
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
    return out;
  };

  DG.emptyStats = () => ({ version: VERSION, items: {} });
  DG.normalizeStats = (s) => {
    const out = DG.emptyStats();
    if (!isObj(s) || !isObj(s.items)) return out;
    Object.keys(s.items).forEach(k => {
      const r = s.items[k];
      if (k !== "__proto__" && isObj(r)) {
        out.items[k] = { correct: num(r.correct, 0), wrong: num(r.wrong, 0), gaveUp: num(r.gaveUp, 0), lastShownAt: str(r.lastShownAt, "") };
      }
    });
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
        gate: GATE_NAMES.includes(g.gate) ? g.gate : (GATE_NAMES.includes(g.app) ? g.app : "youtube"), // 旧ログの app を gate として読む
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

  DG.normalizeMeta = (s) => ({
    version: VERSION,
    uid: isObj(s) ? str(s.uid, "") : "",
    createdAt: isObj(s) ? str(s.createdAt, "") : ""
  });

  // 旧形式 "basic"/"intermediate" が保存されていたら 1/3 に読み替える
  DG.normalizeSettings = (s) => {
    const out = { need: 3, level: "all", theme: "dark", sound: true, tutorialSeen: false, grade: "" };
    if (!isObj(s)) return out;
    if ([1, 2, 3, 4, 5].includes(Number(s.need))) out.need = Number(s.need);
    if (s.level === "basic") out.level = 1;
    else if (s.level === "intermediate") out.level = 3;
    else if (s.level === "all") out.level = "all";
    else if ([1, 3, 5].includes(Number(s.level))) out.level = Number(s.level);
    if (s.theme === "light") out.theme = "light";
    if (s.sound === false) out.sound = false;
    if (s.tutorialSeen === true) out.tutorialSeen = true;
    if (["elementary", "junior", "high", "adult"].includes(s.grade)) out.grade = s.grade;
    return out;
  };

  // ---- メモリ上の記録 ----
  DG.state = DG.emptyState();
  DG.stats = DG.emptyStats();
  // 画面側からの最小接続：問題ごとの記録（dg-stats）だけを数えて保存する。
  // ポイント・復習リストは画面側の既存処理が受け持つので、ここでは触らない（二重記録防止）
  DG.recordStat = (key, result) => {
    if (!key || !DG.rules || !DG.rules.countItem) return;
    if (!DG.stats || !DG.stats.items) DG.stats = DG.emptyStats();
    DG.stats.items[key] = DG.rules.countItem(DG.stats.items[key], result, new Date());
    if (DG.store && DG.store.saveStats) DG.store.saveStats();
  };
  // 復習優先（6割）で選ばれなかったときの出題：記録を使って苦手・未出題を優先する。
  // rows は配列、keyOf(row) が記録キー。記録層がなければ通常のランダムに落とす
  DG.pickByStatsRow = (rows, reviewKeys, keyOf) => {
    if (!rows.length) return null;
    if (!DG.rules || !DG.rules.pickByStats) return rows[Math.floor(Math.random() * rows.length)];
    const mapped = rows.map(row => ({ key: keyOf(row), row }));
    const picked = DG.rules.pickByStats(mapped, new Set(reviewKeys), Math.random,
      (DG.stats && DG.stats.items) || {}, new Date());
    return picked.row;
  };
  DG.logData = DG.emptyLog();
  DG.meta = DG.normalizeMeta();
  DG.settings = DG.normalizeSettings();

  // ログの古いほうから半分を消す。消すものがなければ false
  function dropOldLog() {
    const n = DG.logData.gates.length;
    if (!n) return false;
    DG.logData.gates = DG.logData.gates.slice(Math.ceil(n / 2));
    return true;
  }
  // 保存できるまで、ログを半分ずつ消して空けながらやり直す（ポイントなどを優先して守る）
  function writeWithRoom(key, value) {
    if (writeJSON(key, value)) return true;
    while (dropOldLog()) {
      writeJSON(LOG_KEY, DG.logData);
      if (writeJSON(key, value)) return true;
    }
    return false;
  }

  DG.store = {
    // "dg" を読んで形をそろえて返す（DG.state は変えない）。home.js などの読むだけの画面向け
    read() {
      const r = readJSON(KEY);
      if (!r.ok) {
        if (r.raw) { try { localStorage.setItem(BROKEN_KEY, r.raw); } catch (e) {} } // 壊れていたら退避
        return DG.emptyState();
      }
      return DG.normalizeState(r.value);
    },
    readStats() { const r = readJSON(STATS_KEY); return DG.normalizeStats(r.ok ? r.value : undefined); },
    readLog() { const r = readJSON(LOG_KEY); return DG.normalizeLog(r.ok ? r.value : undefined); },
    readMeta() { const r = readJSON(META_KEY); return DG.normalizeMeta(r.ok ? r.value : undefined); },

    // 起動時に1回呼ぶ。初回ならテスターIDを作って保存する
    load() {
      const raw = readJSON(KEY);
      DG.state = DG.store.read();
      DG.stats = DG.store.readStats();
      DG.logData = DG.store.readLog();
      DG.meta = DG.store.readMeta();
      migrateOldShape(raw.ok ? raw.value : undefined);
      if (!DG.meta.uid) {
        DG.meta.uid = newId();
        DG.meta.createdAt = now();
        writeWithRoom(META_KEY, DG.meta);
      }
      return DG.state;
    },
    save() { return writeWithRoom(KEY, DG.state); },
    saveStats() { return writeWithRoom(STATS_KEY, DG.stats); },
    saveLog() {
      DG.logData.gates = trimGates(DG.logData.gates);
      return writeWithRoom(LOG_KEY, DG.logData);
    }
  };

  // 12/12 版の storage.js は uid と words を "dg" の中に置いていた（どのページにもつないでいないので、
  // 実際に残っていることはまずないが、念のため）。見つけたら新しいキーに移す
  function migrateOldShape(old) {
    if (!isObj(old)) return;
    let moved = false;
    if (!DG.meta.uid && typeof old.uid === "string" && old.uid) {
      DG.meta.uid = old.uid; DG.meta.createdAt = str(old.createdAt, ""); writeWithRoom(META_KEY, DG.meta); moved = true;
    }
    if (isObj(old.words) && !Object.keys(DG.stats.items).length) {
      DG.stats = DG.normalizeStats({ items: old.words }); DG.store.saveStats(); moved = true;
    }
    if (moved) DG.store.save(); // "dg" を今の形（uid・words なし）で書き直す
  }

  // 設定（gate.js の DG.loadSettings / DG.saveSettings と同じ呼び方）
  DG.loadSettings = () => {
    const r = readJSON(SETTINGS_KEY);
    DG.settings = DG.normalizeSettings(r.ok ? r.value : undefined);
    return DG.settings;
  };
  DG.saveSettings = () => writeWithRoom(SETTINGS_KEY, DG.normalizeSettings(DG.settings));
  // learning.js が設定を読むときの入口（拡張版の storage.js にも同じ名前がある。置き場所の違いをここで吸収する）
  DG.getSettings = () => DG.normalizeSettings(DG.settings);

  // ---- 書き出し・読み込み（テスターのデータ回収とバックアップ） ----
  // 形は拡張版の options.js（app / version / exportedAt / state）にそろえ、ほかのキーを足した
  DG.exportData = () => ({
    app: APP, platform: "web", version: VERSION, exportedAt: now(),
    meta: DG.meta, state: DG.state, stats: DG.stats, log: DG.logData, settings: DG.loadSettings()
  });

  // JSON ファイルとして保存させる。ファイル名にテスターIDの先頭8文字を入れて、回収時に見分けやすくする
  DG.downloadExport = () => {
    const blob = new Blob([JSON.stringify(DG.exportData(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `dopagaki-web-${(DG.meta.uid || "noid").slice(0, 8)}-${DG.rules.dayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // 書き出したデータを取り込む。成功なら null、だめなら理由の文字列を返す
  // 拡張版の書き出しファイル（state だけ）や、12/12 版の形（state の中に uid・words）も取り込める
  DG.importData = (data) => {
    if (!isObj(data)) return "ファイルの形が正しくありません";
    if (data.app !== APP) return "このアプリのファイルではありません";
    if (!isObj(data.state)) return "記録が入っていません";
    if (typeof data.version === "number" && data.version > VERSION) return "新しい版のファイルです。アプリを更新してください";
    DG.state = DG.normalizeState(data.state);
    DG.stats = DG.normalizeStats(isObj(data.stats) ? data.stats : { items: data.state.words });
    DG.logData = DG.normalizeLog(data.log);
    const meta = DG.normalizeMeta(isObj(data.meta) ? data.meta : data.state);
    if (meta.uid) DG.meta = meta;
    if (!DG.meta.uid) { DG.meta.uid = newId(); DG.meta.createdAt = now(); }
    if (!DG.store.save()) return "保存できませんでした（容量が足りない可能性があります）";
    DG.store.saveStats();
    DG.store.saveLog();
    writeWithRoom(META_KEY, DG.meta);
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
