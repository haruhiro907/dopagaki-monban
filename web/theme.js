// ドパガキ門番：ライト／ダークテーマの適用（全ページ共通）
// <head> で読み込み、描画前に html[data-theme] を決める（ダーク→ライトのちらつき防止）。
// 保存先は "dg-settings" の theme（"dark" | "light"。初期値はダーク）。
// 設定の読み書きそのものは storage.js（DG.loadSettings / DG.saveSettings）が受け持ち、
// ここは「見た目への反映」だけをする。gate.js が window.DG を作り直すため DG には置かない。
(function () {
  var COLORS = { dark: "#0d0d14", light: "#fff6df" };

  function savedTheme() {
    try {
      var s = JSON.parse(localStorage.getItem("dg-settings") || "{}");
      return s && s.theme === "light" ? "light" : "dark";
    } catch (e) {
      return "dark";
    }
  }

  function apply(theme) {
    var t = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", COLORS[t]);
    return t;
  }

  apply(savedTheme());
  window.DGTheme = { apply: apply, saved: savedTheme };
})();
