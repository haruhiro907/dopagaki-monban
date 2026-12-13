// ドパガキ門番 ホーム画面（B+D案: キャラ主役＋持ち場カード）
// 記録・設定は保存層（domain.js / storage.js）経由で読む（2026-12-13 に feature/backend を取り込み）:
//   DG.store.read()    … ポイント・連続日数・日次記録（daily）など（"dg"）
//   DG.store.readLog() … ゲート1回ごとの実測記録（"dg-log"）
//   DG.loadSettings()  … 問題数・難易度（"dg-settings"。ここで変えた設定はゲート側にも反映される）
// ホーム側で書き換えるのは設定だけ。記録は読むだけにして壊さない。
(function () {
  const DG = window.DG;
  const DAILY_QUESTIONS = 20; // 「今日 ○/20問」の分母（gate.js と同じ）
  const CHART_PLOT = 64; // 週間グラフの棒エリアの高さ（px）

  // 日付の区切りは04:00（domain.js の DG.dayKey）
  const dayKey = DG.dayKey;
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

  // ---- 記録・設定の読み込み（保存層経由。旧セーブデータでも落ちない） ----
  const state = DG.store.read();
  const settings = DG.loadSettings();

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
    if (window.DGSound) window.DGSound.tap();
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

  // ---- 門番と勉強した時間（実測。dg-log の合格記録から集計） ----
  // 練習モードの合格は除く。1回あたりの上限（5分）は記録時に domain.js が適用済み
  const gates = DG.store.readLog().gates.filter(g =>
    g.completed && !g.practice && typeof g.seconds === "number");
  const sumStudy = (list) => ({
    passes: list.length,
    seconds: list.reduce((a, g) => a + g.seconds, 0)
  });
  const studyToday = sumStudy(gates.filter(g => g.day === today));
  const studyWeek = sumStudy(gates.filter(g => g.day >= monday && g.day <= today));
  // 秒数を「○秒」「○分」「○分○秒」に整える
  function formatSeconds(sec) {
    const s = Math.round(sec);
    if (s < 60) return `${s}秒`;
    const m = Math.floor(s / 60), r = s % 60;
    return r ? `${m}分${r}秒` : `${m}分`;
  }
  $("#dg-study-today").textContent = formatSeconds(studyToday.seconds);
  $("#dg-study-passes").textContent = String(studyToday.passes);
  $("#dg-study-questions").textContent = String(todayCount);
  $("#dg-study-avg").textContent = studyToday.passes
    ? String(Math.round(studyToday.seconds / studyToday.passes)) : "—";
  $("#dg-study-week-time").textContent = formatSeconds(studyWeek.seconds);
  $("#dg-study-week-detail").textContent = `門${studyWeek.passes}回・${weekTotal}問`;

  // ---- 設定（ゲート側と共通） ----
  const needSel = document.getElementById("dg-need");
  const levelSel = document.getElementById("dg-level");
  needSel.value = String(settings.need);
  levelSel.value = settings.level;
  function saveSettings() {
    DG.saveSettings(); // DG.settings は settings と同じオブジェクト
  }
  needSel.onchange = () => { settings.need = Number(needSel.value); saveSettings(); };
  levelSel.onchange = () => { settings.level = levelSel.value === "all" ? "all" : Number(levelSel.value); saveSettings(); };

  // ---- 表示テーマ（ライト／ダーク。全ページ共通。反映は theme.js） ----
  const themeSel = document.getElementById("dg-theme");
  if (themeSel) {
    themeSel.value = settings.theme === "light" ? "light" : "dark";
    themeSel.onchange = () => {
      settings.theme = themeSel.value === "light" ? "light" : "dark";
      saveSettings();
      if (window.DGTheme) window.DGTheme.apply(settings.theme);
    };
  }

  // ---- 効果音（ON/OFF。全ページ共通。鳴らすのは sound.js） ----
  const soundSel = document.getElementById("dg-sound");
  if (soundSel) {
    soundSel.value = settings.sound === false ? "off" : "on";
    soundSel.onchange = () => {
      settings.sound = soundSel.value !== "off";
      saveSettings();
      if (settings.sound && window.DGSound) window.DGSound.correct(); // ONにしたとき試し鳴らし
    };
  }

  // ---- チュートリアル（ホーム初回表示時だけ。設定から再表示できる） ----
  // 最後まで見るかスキップしたら tutorialSeen を保存して、次からは出さない。
  const TUTORIAL_STEPS = [
    {
      img: "assets/monban-normal.png",
      title: '<img class="dg-tutorial-logo" src="assets/title-logo.png" alt="ドパガキ門番">とは？',
      body: "SNSを開く前に、門番が立ちはだかる。<br>クイズに答えて門を開けないと、先に進めないぞ。"
    },
    {
      img: "assets/monban-question.png",
      title: "門は3つある",
      body: '<div class="dg-tutorial-gates">' +
        '<div><span>YouTube</span><span class="dg-subj">英単語</span></div>' +
        '<div><span>Instagram</span><span class="dg-subj">数学</span></div>' +
        '<div><span>TikTok</span><span class="dg-subj">理科・社会</span></div></div>'
    },
    {
      img: "assets/monban-correct.png",
      title: "3問正解で通過！",
      body: "クイズに3問正解すると門が開いて、SNSを開ける。<br>合格から30分間は門が出ないぞ。"
    },
    {
      img: "assets/monban-pass.png",
      title: "ホームで記録が見える",
      body: "門番と勉強した時間、ポイント、連続記録は<br>このホームで確認できる。毎日積み上げよう！"
    }
  ];
  const tutorial = document.getElementById("dg-tutorial");
  if (tutorial) {
    const tGuard = document.getElementById("dg-tutorial-guard");
    const tLabel = document.getElementById("dg-tutorial-step-label");
    const tTitle = document.getElementById("dg-tutorial-title");
    const tBody = document.getElementById("dg-tutorial-body");
    const tDots = document.getElementById("dg-tutorial-dots");
    const tSkip = document.getElementById("dg-tutorial-skip");
    const tNext = document.getElementById("dg-tutorial-next");
    let tIndex = 0;
    TUTORIAL_STEPS.forEach(() => tDots.appendChild(document.createElement("i")));
    const renderStep = () => {
      const step = TUTORIAL_STEPS[tIndex];
      tGuard.src = step.img;
      tLabel.textContent = `${tIndex + 1} / ${TUTORIAL_STEPS.length}`;
      tTitle.innerHTML = step.title;
      tBody.innerHTML = step.body;
      Array.prototype.forEach.call(tDots.children, (dot, i) => {
        dot.className = i === tIndex ? "on" : "";
      });
      tNext.textContent = tIndex === TUTORIAL_STEPS.length - 1 ? "はじめる！" : "次へ";
    };
    const closeTutorial = () => {
      tutorial.hidden = true;
      document.documentElement.style.overflow = "";
      if (!settings.tutorialSeen) {
        settings.tutorialSeen = true;
        saveSettings();
      }
    };
    const openTutorial = () => {
      tIndex = 0;
      renderStep();
      tutorial.hidden = false;
      document.documentElement.style.overflow = "hidden";
      /* 「次へ」だけ自動フォーカスすると輪郭が出て「スキップ」と見た目が揃わないため付けない */
    };
    tNext.addEventListener("click", () => {
      if (window.DGSound) window.DGSound.tap();
      if (tIndex < TUTORIAL_STEPS.length - 1) { tIndex++; renderStep(); }
      else closeTutorial();
    });
    tSkip.addEventListener("click", () => {
      if (window.DGSound) window.DGSound.tap();
      closeTutorial();
    });
    document.addEventListener("keydown", (e) => {
      if (!tutorial.hidden && e.key === "Escape") closeTutorial();
    });
    const reopen = document.getElementById("dg-tutorial-open");
    if (reopen) reopen.addEventListener("click", () => {
      if (window.DGSound) window.DGSound.tap();
      const panel = document.getElementById("dg-settings");
      if (panel) panel.removeAttribute("open");
      openTutorial();
    });
    if (!settings.tutorialSeen) openTutorial();
  }

  // ---- 操作音（設定ギア・門を開く） ----
  const settingsPanel = document.getElementById("dg-settings");
  if (settingsPanel) {
    settingsPanel.addEventListener("toggle", () => {
      if (settingsPanel.open && window.DGSound) window.DGSound.tap(); // 設定を開くときだけ
    });
  }
  document.querySelectorAll(".dg-plat-start").forEach((a) => {
    a.addEventListener("click", (e) => {
      if (!window.DGSound || !window.DGSound.enabled()) return; // OFF時は即遷移
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      // 遷移で音が途切れないよう、鳴らしてから少し待って門へ進む
      e.preventDefault();
      window.DGSound.gateOpen();
      const href = a.getAttribute("href");
      setTimeout(() => { location.href = href; }, 320);
    });
  });
})();
