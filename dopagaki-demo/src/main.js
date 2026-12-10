// 入口：モード判定と起動
DG.check = () => {
  const mode = DG.currentMode();
  if (mode === "record") return; // 記録専用モードではゲートを出さない（記録は裏で続く）
  if (location.pathname !== "/watch") return;
  const id = new URLSearchParams(location.search).get("v");
  if (id && (mode === "demo" || !DG.passed.has(id))) DG.showGate(id);
};

DG.store.load().then(async () => {
  DG.startRecording(); // 記録は単語データの読み込みを待たない
  await DG.loadWords(); // 失敗してもフォールバックの24語でゲートは動く
  DG.check();
  window.addEventListener("yt-navigate-finish", DG.check);
  setInterval(DG.check, 1000);
});
