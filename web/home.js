// ドパガキ門番 ホーム画面（B+D案: キャラ主役＋持ち場カード）
// ゲート（index.html / gate.js）と同じ localStorage を読む:
//   "dg"          … ポイント・連続日数・日次記録（daily）など
//   "dg-settings" … 問題数・難易度（ここで変えた設定はゲート側にも反映される）
// ホーム側で書き換えるのは設定だけ。記録（dg）は読むだけにして壊さない。
(function () {
  const DAILY_QUESTIONS = 20; // 「今日 ○/20問」の分母（gate.js と同じ）
  const CHART_PLOT = 64; // 週間グラフの棒エリアの高さ（px）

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

  // ---- ポイント・連続記録（大きく表示） ----
  $("#dg-points-num").textContent = String(state.points);
  $("#dg-streak-num").textContent = String(state.streak);
  // 炎はGIFで燃える。動きを減らす設定の人には静止画にする
  const reducedMotion = typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  $("#dg-home-flame").src = reducedMotion ? "assets/flame.png" : "assets/flame.gif";

  // ---- 今日の進捗 ----
  $("#dg-home-today-text").textContent = `${todayCount}/${DAILY_QUESTIONS}問`;
  $("#dg-home-track i").style.width = Math.min(todayCount / DAILY_QUESTIONS * 100, 100) + "%";

  // ---- 門番のセリフ（タップで切り替わる。数字は実データ） ----
  const remaining = DAILY_QUESTIONS - todayCount;
  const messages = [
    remaining > 0 ? `あと${remaining}問で<br>今日の目標だ！` : "今日の目標クリアだ！<br>よくやった！",
    state.streak > 0 ? `連続${state.streak}日、<br>いい調子だ！` : "今日から連続記録を<br>始めるぞ！",
    "YouTubeを開く前に、<br>まず3問だ",
    "間違えた単語は<br>あとでまた出るぞ",
    todayCount > 0 ? `今日はもう<br>${todayCount}問やったな` : "今日はまだ<br>0問だぞ"
  ];
  const bubble = $("#dg-home-bubble");
  let msgIndex = 0;
  bubble.innerHTML = messages[0];
  $("#dg-home-guard-btn").addEventListener("click", () => {
    msgIndex = (msgIndex + 1) % messages.length;
    bubble.innerHTML = messages[msgIndex];
    bubble.classList.remove("dg-pop");
    void bubble.offsetWidth; // アニメーションを再生し直す
    bubble.classList.add("dg-pop");
  });

  // ---- 今週の学習グラフ（月曜はじまり） ----
  // 曜日の真上に棒を立て、数値は棒の直上。今日は橙色のみ（タグなし）、未来の曜日は棒なし。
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

  $("#dg-week-total").textContent = `今週 ${weekTotal}問`;
  const chart = $("#dg-week-chart");
  days.forEach(d => {
    const col = document.createElement("div");
    col.className = "dg-week-col" + (d.isToday ? " dg-today" : "") + (d.future ? " dg-future" : "");
    const val = document.createElement("div");
    val.className = "dg-week-val";
    val.textContent = d.future ? "" : String(d.value);
    const bar = document.createElement("div");
    bar.className = "dg-week-bar";
    bar.style.height = (d.future || d.value === 0 ? 0 : d.value / scale * CHART_PLOT) + "px";
    const lab = document.createElement("div");
    lab.className = "dg-week-label";
    lab.textContent = d.label;
    col.appendChild(val);
    col.appendChild(bar);
    col.appendChild(lab);
    chart.appendChild(col);
  });
  // 平均線（今週ここまでの平均。記録がまだ無い週は出さない）
  if (weekTotal > 0) {
    const line = $("#dg-week-avg");
    line.hidden = false;
    // 軸線は下から28px（曜日ラベル22px＋下padding6px）の位置にある
    line.style.bottom = (28 + avg / scale * CHART_PLOT) + "px";
    line.querySelector("span").textContent = `平均${parseFloat((Math.round(avg * 10) / 10).toFixed(1))}問`;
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
