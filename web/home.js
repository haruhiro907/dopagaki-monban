// ドパガキ門番 ホーム画面（MVP）
// ゲート（index.html / gate.js）と同じ localStorage を読む:
//   "dg"          … ポイント・連続日数・日次記録（daily）など
//   "dg-settings" … 問題数・難易度（ここで変えた設定はゲート側にも反映される）
// ホーム側で書き換えるのは設定だけ。記録（dg）は読むだけにして壊さない。
(function () {
  const DAILY_QUESTIONS = 20; // 「今日 ○/20問」の分母（gate.js と同じ）

  // 日付の区切りは04:00（gate.js の DG.dayKey と同じ定義）
  function dayKey(d) {
    const t = new Date((d || new Date()).getTime() - 4 * 3600e3);
    const p = n => String(n).padStart(2, "0");
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
  }
  function keyToDate(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(key, n) {
    const d = keyToDate(key);
    d.setDate(d.getDate() + n);
    const p = x => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // ---- 記録・設定の読み込み（旧セーブデータでも落ちない既定値つき） ----
  const state = { points: 0, streak: 0, todayCount: 0, pointsDate: "", daily: {} };
  try {
    const s = JSON.parse(localStorage.getItem("dg") || "{}");
    if (typeof s.points === "number") state.points = s.points;
    if (typeof s.streak === "number") state.streak = s.streak;
    if (typeof s.todayCount === "number") state.todayCount = s.todayCount;
    if (typeof s.pointsDate === "string") state.pointsDate = s.pointsDate;
    if (s.daily && typeof s.daily === "object" && !Array.isArray(s.daily)) state.daily = s.daily;
  } catch (e) {}

  const settings = { need: 3, level: "all" };
  try {
    const s = JSON.parse(localStorage.getItem("dg-settings") || "{}");
    if ([1, 2, 3, 4, 5].includes(Number(s.need))) settings.need = Number(s.need);
    if (s.level === "basic") settings.level = 1;
    else if (s.level === "intermediate") settings.level = 3;
    else if (s.level === "all" || [1, 3, 5].includes(Number(s.level))) settings.level = s.level === "all" ? "all" : Number(s.level);
  } catch (e) {}

  const today = dayKey();
  // 今日の正解数は日次記録を正とする（記録が無い旧データでは todayCount で補う）
  const todayCount = typeof state.daily[today] === "number"
    ? state.daily[today]
    : (state.pointsDate === today ? state.todayCount : 0);

  const $ = s => document.querySelector(s);

  // ---- ヘッダー ----
  $("#dg-points").textContent = `${state.points}pt`;
  $("#dg-streak").textContent = `${state.streak}日連続`;

  // ---- 今日の進捗 ----
  $("#dg-home-today-text").textContent = `今日 ${todayCount}/${DAILY_QUESTIONS}問`;
  $("#dg-home-track i").style.width = Math.min(todayCount / DAILY_QUESTIONS * 100, 100) + "%";
  $("#dg-home-today-sub").textContent =
    todayCount >= DAILY_QUESTIONS ? "今日の目標クリア！すごい！"
    : todayCount > 0 ? `あと${DAILY_QUESTIONS - todayCount}問で今日の目標クリア`
    : "まだ今日のクイズをしていないよ";

  // ---- 今週の学習グラフ（月曜はじまり） ----
  const dow = keyToDate(today).getDay(); // 0=日 … 6=土
  const monday = addDays(today, -((dow + 6) % 7));
  const labels = ["月", "火", "水", "木", "金", "土", "日"];
  const days = labels.map((label, i) => {
    const key = addDays(monday, i);
    const future = key > today;
    const value = future ? null : (key === today ? todayCount : (typeof state.daily[key] === "number" ? state.daily[key] : 0));
    return { key, label, future, value, isToday: key === today };
  });
  const elapsed = days.filter(d => !d.future);
  const weekTotal = elapsed.reduce((a, d) => a + d.value, 0);
  const avg = elapsed.length ? weekTotal / elapsed.length : 0;
  const scale = Math.max(DAILY_QUESTIONS, ...elapsed.map(d => d.value), 1);

  $("#dg-week-total").textContent = `合計 ${weekTotal}問`;
  const chart = $("#dg-week-chart");
  days.forEach(d => {
    const col = document.createElement("div");
    col.className = "dg-week-col" + (d.isToday ? " dg-today" : "") + (d.future ? " dg-future" : "");
    const val = document.createElement("div");
    val.className = "dg-week-val";
    val.textContent = d.future ? "" : String(d.value);
    const barWrap = document.createElement("div");
    barWrap.className = "dg-week-barwrap";
    const bar = document.createElement("div");
    bar.className = "dg-week-bar";
    // 0問の日も小さな棒で見せる（未来の曜日は棒なし）
    bar.style.height = d.future ? "0%" : Math.max(d.value / scale * 100, 3) + "%";
    barWrap.appendChild(bar);
    const lab = document.createElement("div");
    lab.className = "dg-week-label";
    lab.textContent = d.label;
    if (d.isToday) {
      const tag = document.createElement("span");
      tag.className = "dg-week-todaytag";
      tag.textContent = "今日";
      lab.appendChild(tag);
    }
    col.appendChild(val);
    col.appendChild(barWrap);
    col.appendChild(lab);
    chart.appendChild(col);
  });
  // 平均線（今週ここまでの平均。記録がまだ無い週は出さない）
  if (weekTotal > 0) {
    const line = $("#dg-week-avg");
    line.hidden = false;
    // 棒エリア（全体から上padding8px・数値20px・曜日ラベル20pxを除いた部分）に対する位置
    line.style.bottom = `calc(20px + (100% - 48px) * ${avg / scale})`;
  }

  // ---- 設定（ゲート側と共通） ----
  const needSel = document.getElementById("dg-need");
  const levelSel = document.getElementById("dg-level");
  needSel.value = String(settings.need);
  levelSel.value = settings.level;
  function saveSettings() {
    try { localStorage.setItem("dg-settings", JSON.stringify(settings)); } catch (e) {}
  }
  needSel.onchange = () => { settings.need = Number(needSel.value); saveSettings(); };
  levelSel.onchange = () => { settings.level = levelSel.value === "all" ? "all" : Number(levelSel.value); saveSettings(); };
})();
