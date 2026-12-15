// ドパガキ門番 ホーム画面（B+D案: キャラ主役＋持ち場カード）
// 記録・設定は保存層（domain.js / storage.js）経由で読む（2026-12-13 に feature/backend を取り込み）:
//   DG.store.read()    … ポイント・連続日数・日次記録（daily）など（"dg"）
//   DG.store.readLog() … ゲート1回ごとの実測記録（"dg-log"）
//   DG.loadSettings()  … 問題数・難易度（"dg-settings"。ここで変えた設定はゲート側にも反映される）
// ホーム側で書き換えるのは設定だけ。記録は読むだけにして壊さない。
(function () {
  const DG = window.DG;
  const DAILY_QUESTIONS = 20; // 「今日 ○/20問」の分母（gate.js と同じ）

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
  // セリフの最後に黒い下三角を付けて、タップで次へ進むことを示す
  const renderMessage = () => {
    bubble.innerHTML = messages[msgIndex] +
      '<span class="dg-bubble-next" aria-hidden="true">▼</span>';
  };
  renderMessage();
  const nextMessage = () => {
    if (window.DGSound) window.DGSound.tap();
    msgIndex = (msgIndex + 1) % messages.length;
    renderMessage();
    bubble.classList.remove("dg-pop");
    void bubble.offsetWidth; // アニメーションを再生し直す
    bubble.classList.add("dg-pop");
  };
  // キャラをタップしても、吹き出しをタップしても次のセリフへ
  $("#dg-home-guard-btn").addEventListener("click", nextMessage);
  bubble.addEventListener("click", nextMessage);

  // ---- 門番と勉強した時間（実測。dg-log の合格記録から集計） ----
  // 練習モードの合格は除く。1回あたりの上限（5分）は記録時に domain.js が適用済み
  const gates = DG.store.readLog().gates.filter(g =>
    g.completed && !g.practice && typeof g.seconds === "number");
  const sumStudy = (list) => ({
    passes: list.length,
    seconds: list.reduce((a, g) => a + g.seconds, 0)
  });
  // 秒数を「○秒」「○分」「○分○秒」に整える
  function formatSeconds(sec) {
    const s = Math.round(sec);
    if (s < 60) return `${s}秒`;
    const m = Math.floor(s / 60), r = s % 60;
    return r ? `${m}分${r}秒` : `${m}分`;
  }
  // グラフの棒の上に出す短い時間表記（分:秒）
  function formatClock(sec) {
    const s = Math.round(sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  // ---- 今週の学習グラフ（月曜はじまり。B案 目標ライン型＋問題数／時間切替） ----
  const dow = keyToDate(today).getDay(); // 0=日 … 6=土
  const monday = addDays(today, -((dow + 6) % 7));
  const labels = ["月", "火", "水", "木", "金", "土", "日"];
  const days = labels.map((label, i) => {
    const key = addDays(monday, i);
    const future = key > today;
    const questions = future ? null
      : (key === today ? todayCount : (typeof state.daily[key] === "number" ? state.daily[key] : 0));
    const seconds = future ? null
      : gates.filter(g => g.day === key).reduce((a, g) => a + g.seconds, 0);
    return { key, label, future, questions, seconds, isToday: key === today };
  });
  const elapsed = days.filter(d => !d.future);
  const weekTotal = elapsed.reduce((a, d) => a + d.questions, 0);
  const weekSeconds = elapsed.reduce((a, d) => a + d.seconds, 0);

  // 勉強時間カード（今日・今週）
  const studyToday = sumStudy(gates.filter(g => g.day === today));
  const studyWeek = sumStudy(gates.filter(g => g.day >= monday && g.day <= today));
  $("#dg-study-today").textContent = formatSeconds(studyToday.seconds);
  $("#dg-study-passes").textContent = String(studyToday.passes);
  $("#dg-study-questions").textContent = String(todayCount);
  $("#dg-study-avg").textContent = studyToday.passes
    ? String(Math.round(studyToday.seconds / studyToday.passes)) : "—";
  $("#dg-study-week-time").textContent = formatSeconds(studyWeek.seconds);
  $("#dg-study-week-detail").textContent = `門${studyWeek.passes}回・${weekTotal}問`;

  const chart = $("#dg-week-chart");
  const goalLine = $("#dg-week-goal");
  const weekTag = $("#dg-week-tag");
  function renderWeek(mode) {
    const isTime = mode === "time";
    chart.querySelectorAll(".dg-week-col").forEach(el => el.remove());
    // 問題数は目標ラインの上に余白が残るスケール、時間は最大値＋余白
    const maxVal = Math.max(0, ...elapsed.map(d => isTime ? d.seconds : d.questions));
    const scale = isTime ? Math.max(maxVal * 1.15, 60) : Math.max(DAILY_QUESTIONS * 1.2, maxVal);
    days.forEach(d => {
      const value = isTime ? d.seconds : d.questions;
      const col = document.createElement("div");
      col.className = "dg-week-col" + (d.isToday ? " dg-today" : "") + (d.future ? " dg-future" : "");
      const val = document.createElement("div");
      val.className = "dg-week-val" + (isTime ? " dg-week-val-time" : "");
      val.textContent = d.future ? "" : (isTime ? formatClock(value) : String(value));
      const plot = document.createElement("div");
      plot.className = "dg-week-plot";
      if (d.future) {
        const track = document.createElement("div");
        track.className = "dg-week-track";
        plot.appendChild(track);
      } else {
        const bar = document.createElement("div");
        bar.className = "dg-week-bar"
          + (!isTime && value >= DAILY_QUESTIONS ? " dg-done" : "")
          + (value > 0 ? " dg-has" : "");
        bar.style.height = (value / scale * 100) + "%";
        plot.appendChild(bar);
      }
      const lab = document.createElement("div");
      lab.className = "dg-week-label";
      lab.textContent = d.isToday ? `${d.label}・今日` : d.label;
      col.appendChild(val);
      col.appendChild(plot);
      col.appendChild(lab);
      chart.appendChild(col);
    });
    // 目標ラインと「あと○問！」タグは問題数表示のときだけ
    goalLine.hidden = isTime;
    weekTag.hidden = isTime;
    if (!isTime) {
      goalLine.style.setProperty("--dg-goal-ratio", String(DAILY_QUESTIONS / scale));
      const todayIndex = days.findIndex(d => d.isToday);
      weekTag.textContent = remaining > 0 ? `あと${remaining}問！` : "目標クリア！";
      weekTag.style.left = `calc(8px + (100% - 16px) * ${(todayIndex + 0.5) / 7})`;
      weekTag.style.transform = todayIndex === 0 ? "translateX(-18%)"
        : todayIndex === 6 ? "translateX(-82%)" : "translateX(-50%)";
    }
    const avgQ = elapsed.length ? weekTotal / elapsed.length : 0;
    const avgS = elapsed.length ? weekSeconds / elapsed.length : 0;
    $("#dg-week-total").textContent = isTime
      ? `今週 ${formatSeconds(weekSeconds)}・平均${formatSeconds(avgS)}`
      : `今週 ${weekTotal}問・平均${parseFloat((Math.round(avgQ * 10) / 10).toFixed(1))}問`;
    $("#dg-week-legend").innerHTML = isTime
      ? '<span class="dg-week-sw dg-week-sw-today"></span>今日（途中）　時間は分:秒'
      : '<span class="dg-week-sw dg-week-sw-done"></span>目標達成　<span class="dg-week-sw dg-week-sw-undone"></span>未達　斜線=今日（途中）';
    const tabQ = $("#dg-week-tab-q"), tabT = $("#dg-week-tab-t");
    tabQ.classList.toggle("on", !isTime);
    tabT.classList.toggle("on", isTime);
    tabQ.setAttribute("aria-selected", String(!isTime));
    tabT.setAttribute("aria-selected", String(isTime));
  }
  renderWeek("questions");
  $("#dg-week-tab-q").addEventListener("click", () => {
    if (window.DGSound) window.DGSound.tap();
    renderWeek("questions");
  });
  $("#dg-week-tab-t").addEventListener("click", () => {
    if (window.DGSound) window.DGSound.tap();
    renderWeek("time");
  });

  // ---- 設定（ゲート側と共通） ----
  const needSel = document.getElementById("dg-need");
  const levelSel = document.getElementById("dg-level");
  needSel.value = String(settings.need);
  levelSel.value = settings.level;
  function saveSettings() {
    DG.saveSettings(); // DG.settings は settings と同じオブジェクト
  }
  needSel.onchange = () => { settings.need = Number(needSel.value); saveSettings(); };
  levelSel.onchange = () => { settings.level = levelSel.value === "all" ? "all" : Number(levelSel.value); settings.grade = ""; saveSettings(); };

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
  // 前の形（中央モーダル・門番が中央上）のまま、最初に学年選択（案A行リスト型）を足して全5画面。
  // ボタンは最初だけ「スキップ＋次へ」、最後だけ「はじめる！」、他は「戻る＋次へ」。
  // 最後まで見るかスキップしたら tutorialSeen を保存して、次からは出さない。
  const GRADE_OPTIONS = [
    { grade: "elementary", name: "小学生", level: 1, color: "#2ee66b", desc: "小学レベルからスタート" },
    { grade: "junior", name: "中学生", level: 3, color: "#ffd23f", desc: "中学レベルからスタート" },
    { grade: "high", name: "高校生", level: 5, color: "#ff8a3d", desc: "高校レベルからスタート" },
    { grade: "adult", name: "それ以上", level: 5, color: "#e62117", desc: "高校レベルで腕だめし" }
  ];
  const TUTORIAL_STEPS = [
    {
      img: "assets/monban-normal.png",
      title: "まず学年を教えてね",
      sub: "問題のレベルが決まるよ。設定でも変えられるよ。",
      grade: true
    },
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
    const tNote = document.getElementById("dg-tutorial-note");
    const tDots = document.getElementById("dg-tutorial-dots");
    const tSkip = document.getElementById("dg-tutorial-skip");
    const tNext = document.getElementById("dg-tutorial-next");
    let tIndex = 0;
    let selectedGrade = GRADE_OPTIONS.find(o => o.grade === settings.grade) || null;
    TUTORIAL_STEPS.forEach(() => tDots.appendChild(document.createElement("i")));
    const renderStep = () => {
      const step = TUTORIAL_STEPS[tIndex];
      tGuard.src = step.img;
      tLabel.textContent = `${tIndex + 1} / ${TUTORIAL_STEPS.length}`;
      tTitle.innerHTML = step.title;
      tBody.innerHTML = "";
      tNote.textContent = "";
      if (step.grade) {
        if (step.sub) {
          const sub = document.createElement("div");
          sub.className = "dg-tutorial-sub";
          sub.textContent = step.sub;
          tBody.appendChild(sub);
        }
        const grades = document.createElement("div");
        grades.className = "dg-grades";
        GRADE_OPTIONS.forEach(o => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "dg-grade" + (selectedGrade && selectedGrade.grade === o.grade ? " sel" : "");
          b.setAttribute("aria-pressed", selectedGrade && selectedGrade.grade === o.grade ? "true" : "false");
          b.innerHTML =
            `<span class="dg-grade-badge" style="background:${o.color}">レベル<b>${o.level}</b></span>` +
            `<span class="dg-grade-name">${o.name}<span class="dg-grade-desc">${o.desc}</span></span>` +
            `<span class="dg-grade-check">✔</span>`;
          b.addEventListener("click", () => {
            if (window.DGSound) window.DGSound.tap();
            selectedGrade = o;
            renderStep();
          });
          grades.appendChild(b);
        });
        tBody.appendChild(grades);
        tNote.textContent = selectedGrade
          ? `${selectedGrade.name} → レベル${selectedGrade.level} でスタート！`
          : "えらぶと「次へ」が押せるよ（スキップはレベル3）";
        tNext.disabled = !selectedGrade;
      } else {
        tBody.innerHTML = step.body;
        tNote.textContent = selectedGrade
          ? `${selectedGrade.name}・レベル${selectedGrade.level} で出題するよ`
          : "";
        tNext.disabled = false;
      }
      Array.prototype.forEach.call(tDots.children, (dot, i) => {
        dot.className = i === tIndex ? "on" : "";
      });
      // ボタン：最初だけ「スキップ＋次へ」、最後だけ「はじめる！」、他は「戻る＋次へ」
      const isFirst = tIndex === 0, isLast = tIndex === TUTORIAL_STEPS.length - 1;
      tSkip.hidden = isLast;
      tSkip.textContent = isFirst ? "スキップ" : "戻る";
      tNext.textContent = isLast ? "はじめる！" : "次へ";
    };
    const applyGrade = () => {
      if (!selectedGrade) return;
      settings.grade = selectedGrade.grade;
      settings.level = selectedGrade.level;
      levelSel.value = String(selectedGrade.level);
      saveSettings();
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
      selectedGrade = GRADE_OPTIONS.find(o => o.grade === settings.grade) || null;
      renderStep();
      tutorial.hidden = false;
      document.documentElement.style.overflow = "hidden";
    };
    tNext.addEventListener("click", () => {
      if (tNext.disabled) return;
      if (window.DGSound) window.DGSound.tap();
      if (TUTORIAL_STEPS[tIndex].grade) applyGrade();
      if (tIndex < TUTORIAL_STEPS.length - 1) { tIndex++; renderStep(); }
      else closeTutorial();
    });
    tSkip.addEventListener("click", () => {
      if (window.DGSound) window.DGSound.tap();
      if (tIndex > 0) { tIndex--; renderStep(); return; } // 2画面目以降は「戻る」
      // 最初の画面の「スキップ」: 選んでいればその学年、未選択なら中学レベル（レベル3）で始める
      if (selectedGrade) applyGrade();
      else if (!settings.grade) {
        selectedGrade = GRADE_OPTIONS[1];
        applyGrade();
      }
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
