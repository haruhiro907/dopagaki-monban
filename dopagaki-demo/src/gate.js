// ゲート画面の表示（A: 拡張・UI）
DG.passed = new Set();
DG.DAILY_GOAL = 30; // 1日の目標ポイント（3問正解 = 30pt）

DG.videoEl = () => document.querySelector("video");
DG.keepPaused = () => { const v = DG.videoEl(); if (v && !v.paused) v.pause(); };

// 門番くんの顔（CSS/SVGのみ。表情はクラスで切り替える: happy / sad / cheer）
DG.MASCOT_SVG = `<svg viewBox="0 0 80 80" aria-hidden="true"><circle class="dg-face" cx="40" cy="42" r="32"/><circle class="dg-eye dg-eye-open" cx="28" cy="38" r="4"/><circle class="dg-eye dg-eye-open" cx="52" cy="38" r="4"/><path class="dg-eye dg-eye-happy" d="M23 38 Q28 31 33 38"/><path class="dg-eye dg-eye-happy" d="M47 38 Q52 31 57 38"/><path class="dg-mouth dg-mouth-neutral" d="M33 52 Q40 56 47 52"/><path class="dg-mouth dg-mouth-happy" d="M31 50 Q40 62 49 50"/><path class="dg-mouth dg-mouth-sad" d="M33 56 Q40 48 47 56"/><circle class="dg-cheek" cx="20" cy="49" r="4"/><circle class="dg-cheek" cx="60" cy="49" r="4"/></svg>`;

DG.showGate = (id) => {
  if (document.getElementById("dg-overlay")) return;
  // 旧セーブデータには無いフィールドの既定値
  if (typeof DG.state.todayPoints !== "number") DG.state.todayPoints = 0;
  if (typeof DG.state.pointsDate !== "string") DG.state.pointsDate = "";
  // 日が変わっていたら今日のポイントをリセット
  if (DG.state.pointsDate !== DG.today()) { DG.state.pointsDate = DG.today(); DG.state.todayPoints = 0; }
  let correct = 0, locked = false, q = DG.nextQuestion();
  const ov = document.createElement("div");
  ov.id = "dg-overlay";
  ov.innerHTML = `<div id="dg-card">
    <span id="dg-badge">広告</span><span id="dg-sub">英単語クイズ・<b id="dg-n">1</b>/${DG.need()}</span>
    <div id="dg-mascot" class="dg-mascot">${DG.MASCOT_SVG}</div>
    <div id="dg-word"></div><div id="dg-hint">意味を選んでください</div>
    <div id="dg-choices"></div>
    <div id="dg-goal"><span id="dg-goal-text"></span><div id="dg-goal-bar"><i></i></div></div>
    <div id="dg-stats"></div>
    <button id="dg-skip">あと${DG.need()}問</button>
    <div id="dg-bar"><i></i></div></div>`;
  document.body.appendChild(ov);
  const $ = s => ov.querySelector(s);
  const timer = setInterval(DG.keepPaused, 300);
  DG.keepPaused();

  function setMood(m) { $("#dg-mascot").className = "dg-mascot" + (m ? " " + m : ""); }
  function renderStats() {
    $("#dg-stats").innerHTML = `⭐ ${DG.state.points}pt　<span id="dg-flame">🔥</span> ${DG.state.streak}日連続`;
    const tp = DG.state.todayPoints || 0;
    $("#dg-goal-text").textContent = `⭐ 今日 ${tp}/${DG.DAILY_GOAL}pt`;
    $("#dg-goal-bar i").style.width = Math.min(tp / DG.DAILY_GOAL * 100, 100) + "%";
    $("#dg-goal").classList.toggle("done", tp >= DG.DAILY_GOAL);
  }
  function render() {
    setMood("");
    $("#dg-word").textContent = q.en;
    $("#dg-n").textContent = Math.min(correct + 1, DG.need());
    $("#dg-bar i").style.width = (correct / DG.need() * 100) + "%";
    const box = $("#dg-choices"); box.innerHTML = "";
    q.choices.forEach(c => {
      const b = document.createElement("button");
      b.className = "dg-choice"; b.textContent = c;
      b.onclick = () => answer(b, c);
      box.appendChild(b);
    });
    renderStats();
  }
  function answer(btn, c) {
    if (locked) return; locked = true;
    if (c === q.ja) {
      btn.classList.add("ok", "pop"); correct++; DG.state.points += 10; DG.state.todayPoints += 10;
      DG.state.review = DG.state.review.filter(x => x !== q.en);
      setMood("happy");
      const f = document.createElement("span"); f.className = "dg-float"; f.textContent = "+10pt";
      btn.appendChild(f); setTimeout(() => f.remove(), 950);
      const w = $("#dg-word"); w.classList.add("dg-bounce"); setTimeout(() => w.classList.remove("dg-bounce"), 500);
    } else {
      btn.classList.add("ng"); setMood("sad");
      [...ov.querySelectorAll(".dg-choice")].find(x => x.textContent === q.ja).classList.add("ok");
      if (!DG.state.review.includes(q.en)) DG.state.review.push(q.en);
    }
    DG.store.save(); renderStats(); // ポイント・今日の目標をすぐ反映する
    setTimeout(() => {
      locked = false;
      if (correct >= DG.need()) return ready();
      $("#dg-skip").textContent = `あと${DG.need() - correct}問`;
      q = DG.nextQuestion(); render();
    }, 700);
  }
  function ready() {
    $("#dg-bar i").style.width = "100%"; renderStats(); setMood("cheer");
    const fl = $("#dg-flame"); if (fl) fl.classList.add("dg-flame-pop"); // 合格時に炎がポップする（スキップ押下で画面が消えるため、見えるのはこの瞬間）
    const s = $("#dg-skip"); s.textContent = "広告をスキップ ▶"; s.classList.add("ready");
    s.onclick = () => {
      if (DG.state.lastDate !== DG.today()) {
        const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
        DG.state.streak = DG.state.lastDate === y ? DG.state.streak + 1 : 1; DG.state.lastDate = DG.today();
        DG.store.save();
        renderStats();
      }
      DG.passed.add(id); clearInterval(timer); ov.remove();
      const v = DG.videoEl(); if (v) v.play();
    };
  }
  render();
};
