(() => {
  const KEY = "dg";
  const APP = "dopagaki-monban";
  const $ = s => document.querySelector(s);

  const fmtMin = sec => {
    const m = Math.floor(sec / 60);
    return m < 60 ? `${m}分` : `${Math.floor(m / 60)}時間${m % 60}分`;
  };

  function render(state) {
    const usage = state.usage || {};
    const days = Object.keys(usage).sort();
    const total = days.reduce((a, d) => a + (usage[d] || 0), 0);
    $("#summary").textContent =
      `⭐ ${state.points || 0}pt　🔥 ${state.streak || 0}日連続　復習中の単語 ${Array.isArray(state.review) ? state.review.length : 0}語　合計利用時間 ${fmtMin(total)}`;
    $("#usage-body").innerHTML = days.length
      ? days.map(d => `<tr><td>${d}</td><td>${fmtMin(usage[d])}</td></tr>`).join("")
      : `<tr><td colspan="2">まだ記録がありません</td></tr>`;
  }

  function load() {
    chrome.storage.local.get(KEY, v => render((v && v[KEY]) || {}));
  }

  // 書き出したファイルの形をチェックする。別アプリのファイルや壊れたデータは受け付けない
  function validate(data) {
    if (!data || typeof data !== "object") return "ファイルの形が正しくありません";
    if (data.app !== APP) return "このアプリのファイルではありません";
    const s = data.state;
    if (!s || typeof s !== "object") return "記録が入っていません";
    if (s.points !== undefined && typeof s.points !== "number") return "ポイントの値が正しくありません";
    if (s.streak !== undefined && typeof s.streak !== "number") return "連続日数の値が正しくありません";
    if (s.review !== undefined && !Array.isArray(s.review)) return "復習リストの形が正しくありません";
    if (s.usage !== undefined) {
      if (typeof s.usage !== "object") return "利用時間の形が正しくありません";
      for (const [k, v] of Object.entries(s.usage)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || typeof v !== "number" || v < 0) return "利用時間の値が正しくありません";
      }
    }
    return null;
  }

  $("#export-btn").addEventListener("click", () => {
    chrome.storage.local.get(KEY, v => {
      const state = (v && v[KEY]) || {};
      const payload = { app: APP, version: 1, exportedAt: new Date().toISOString(), state };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `dopagaki-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      $("#status").textContent = "書き出しました。";
      $("#status").className = "ok";
    });
  });

  $("#import-file").addEventListener("change", ev => {
    const file = ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = JSON.parse(reader.result); } catch (e) {
        $("#status").textContent = "読み込めませんでした：JSONの形が正しくありません。";
        $("#status").className = "err"; return;
      }
      const err = validate(data);
      if (err) {
        $("#status").textContent = "読み込めませんでした：" + err;
        $("#status").className = "err"; return;
      }
      chrome.storage.local.set({ [KEY]: data.state }, () => {
        $("#status").textContent = "読み込みました。記録を復元しました。";
        $("#status").className = "ok";
        render(data.state);
      });
    };
    reader.readAsText(file);
    ev.target.value = "";
  });

  load();
})();
