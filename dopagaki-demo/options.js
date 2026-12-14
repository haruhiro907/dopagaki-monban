(() => {
  const KEY = "dg";
  const APP = "dopagaki-monban";
  const $ = s => document.querySelector(s);

  const fmtMin = sec => {
    const m = Math.floor(sec / 60);
    return m < 60 ? `${m}分` : `${Math.floor(m / 60)}時間${m % 60}分`;
  };

  // ゲートの設定（問題数・難易度）。既定は need 3問・level 1。
  // level 1 が既定なのは、ペルソナが「少しだけ勉強が苦手な中1」で、
  // level 2（中1の基礎）のデータがまだ存在しないため。
  const DEFAULT_SETTINGS = { need: 3, level: 1 };
  function normalizeSettings(s) {
    const out = { need: DEFAULT_SETTINGS.need, level: DEFAULT_SETTINGS.level };
    if (s && typeof s === "object") {
      const need = Number(s.need);
      if ([1, 2, 3, 4, 5].includes(need)) out.need = need;
      const level = s.level === "all" ? "all" : Number(s.level);
      if (level === "all" || [1, 3, 5].includes(level)) out.level = level;
    }
    return out;
  }

  function render(state) {
    const usage = state.usage || {};
    const days = Object.keys(usage).sort();
    const total = days.reduce((a, d) => a + (usage[d] || 0), 0);
    $("#summary").textContent =
      `⭐ ${state.points || 0}pt　🔥 ${state.streak || 0}日連続　復習中の単語 ${Array.isArray(state.review) ? state.review.length : 0}語　合計利用時間 ${fmtMin(total)}`;
    $("#usage-body").innerHTML = days.length
      ? days.map(d => `<tr><td>${d}</td><td>${fmtMin(usage[d])}</td></tr>`).join("")
      : `<tr><td colspan="2">まだ記録がありません</td></tr>`;
    const st = normalizeSettings(state.settings);
    $("#need-sel").value = String(st.need);
    $("#level-sel").value = String(st.level);
  }

  function load() {
    chrome.storage.local.get(KEY, v => render((v && v[KEY]) || {}));
  }

  function saveSettings() {
    const settings = normalizeSettings({
      need: Number($("#need-sel").value),
      level: $("#level-sel").value === "all" ? "all" : Number($("#level-sel").value)
    });
    chrome.storage.local.get(KEY, v => {
      const state = (v && v[KEY]) || {};
      state.settings = settings;
      chrome.storage.local.set({ [KEY]: state }, () => {
        $("#settings-status").textContent = "設定を保存しました。";
        $("#settings-status").className = "ok";
      });
    });
  }

  $("#need-sel").addEventListener("change", saveSettings);
  $("#level-sel").addEventListener("change", saveSettings);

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
    if (s.settings !== undefined) {
      if (typeof s.settings !== "object") return "設定の形が正しくありません";
      if (s.settings.need !== undefined && ![1, 2, 3, 4, 5].includes(Number(s.settings.need))) return "問題数の値が正しくありません";
      const lv = s.settings.level;
      if (lv !== undefined && lv !== "all" && ![1, 3, 5].includes(Number(lv))) return "難易度の値が正しくありません";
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
