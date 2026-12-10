// 保存（B: 学習ロジック・データ）
// chrome.storage.local のキー "dg" に学習記録をまとめて保存する
var DG = window.DG || (window.DG = {});

DG.state = { points: 0, streak: 0, lastDate: "", review: [], usage: {}, mode: "auto", settings: { need: 3, level: 1 } };

DG.store = {
  load: () => new Promise(r => { try { chrome.storage.local.get("dg", v => { if (v && v.dg) { DG.state = Object.assign(DG.state, v.dg); DG.state.settings = DG.normalizeSettings(DG.state.settings); } r(); }); } catch (e) { r(); } }),
  save: () => { try { chrome.storage.local.set({ dg: DG.state }); } catch (e) {} }
};

// 連続日数の計算用（UTC日付のまま。利用時間の朝4時区切りとは別）
DG.today = () => new Date().toISOString().slice(0, 10);
