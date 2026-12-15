// ドパガキ門番 合格後の開き方（YouTube / Instagram / TikTok 共通）
// 合格ボタンは1つだけ。初めて押したときだけ「開き方を教えてね」シートで
// ショートカット設定の有無を聞いて localStorage "dg-pass-mode" に覚える。
// 次からは同じボタン1つで、設定済みは dg-pass 経由（合格時刻を記録してから
// アプリを開く。30分クールダウンが効く）、未設定は通常リンクで直接開く。
// 「開き方を変更」からいつでも選び直せる（選ぶとその開き方で開く）。
(function () {
  const KEY = "dg-pass-mode";
  let sheet = null;
  let pending = null; // シートで選んだあとに開くための {sns, url, onOpen}

  function getMode() {
    try {
      const m = localStorage.getItem(KEY);
      return m === "set" || m === "unset" ? m : "";
    } catch (e) { return ""; }
  }
  function saveMode(mode) {
    try { localStorage.setItem(KEY, mode); } catch (e) {}
  }

  function navigate(mode, opts) {
    // 連続日数の更新など、開く前にやることは呼び出し側に任せる
    if (opts.onOpen) opts.onOpen(mode);
    location.href = mode === "set"
      ? "shortcuts://run-shortcut?name=dg-pass&input=text&text=" + opts.sns
      : opts.url;
  }

  function ensureSheet() {
    if (sheet) return sheet;
    sheet = document.createElement("div");
    sheet.className = "dg-pass-sheet";
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-labelledby", "dg-pass-sheet-title");
    sheet.hidden = true;
    sheet.innerHTML =
      '<h2 id="dg-pass-sheet-title">開き方を教えてね</h2>' +
      "<p>ショートカットを設定してる？選んだ開き方を覚えるから、次からは同じボタン1つで開けるよ。あとから変更もできるよ。</p>" +
      '<div class="dg-pass-sheet-row">' +
      '<button type="button" class="dg-pass-mode-set">設定してる</button>' +
      '<button type="button" class="dg-pass-mode-unset">設定してない</button>' +
      "</div>";
    document.body.appendChild(sheet);
    sheet.querySelector(".dg-pass-mode-set").onclick = () => choose("set");
    sheet.querySelector(".dg-pass-mode-unset").onclick = () => choose("unset");
    return sheet;
  }

  function choose(mode) {
    if (window.DGSound) window.DGSound.tap();
    saveMode(mode);
    ensureSheet().hidden = true;
    const opts = pending;
    pending = null;
    if (opts) navigate(mode, opts);
  }

  function ask(opts) {
    pending = opts;
    ensureSheet().hidden = false;
  }

  window.DGPassMode = {
    // 覚えた開き方があればそのまま開き、無ければシートで聞いてから開く
    open(opts) {
      const mode = getMode();
      if (mode) navigate(mode, opts);
      else ask(opts);
    },
    // 開き方の選び直し（選んだ開き方でそのまま開く）
    change(opts) { ask(opts); },
    hasMode() { return !!getMode(); }
  };
})();
