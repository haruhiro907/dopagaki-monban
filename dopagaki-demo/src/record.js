// 利用時間の記録とモード判定（B: 学習ロジック・データ）
DG.GATE_START = "2026-12-14"; // この日（朝4時区切り）からゲート有効。それまでは記録専用

// 1日の区切りは朝4時（夜更かし層向け）。利用時間の記録とモード判定はこの日付を使う
DG.dayKey = () => {
  const d = new Date(Date.now() - 4 * 3600 * 1000);
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// モード: "auto"（日付で自動） / "record"（記録専用） / "gate"（常に有効） / "demo"（毎回出す）
// 普段は auto のまま。手動で変えたいときは storage の dg.mode を書き換える
DG.currentMode = () => {
  const q = new URLSearchParams(location.search).get("dgmode"); // 動作確認用: ?dgmode=demo など
  if (q === "demo" || q === "gate" || q === "record") return q;
  if (DG.state.mode && DG.state.mode !== "auto") return DG.state.mode;
  return DG.dayKey() < DG.GATE_START ? "record" : "gate";
};

// 利用時間の記録: YouTubeのタブが表に出ていて、ウィンドウにフォーカスがある間だけ数える
DG.pendingSec = 0;
DG.flushUsage = () => {
  if (!DG.pendingSec) return;
  const k = DG.dayKey();
  DG.state.usage[k] = (DG.state.usage[k] || 0) + DG.pendingSec;
  DG.pendingSec = 0;
  DG.store.save();
};
DG.startRecording = () => {
  setInterval(() => {
    if (document.visibilityState === "visible" && document.hasFocus()) {
      DG.pendingSec += 5;
      if (DG.pendingSec >= 30) DG.flushUsage();
    }
  }, 5000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") DG.flushUsage(); });
  window.addEventListener("pagehide", DG.flushUsage);
};
