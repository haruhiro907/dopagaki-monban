// ゲート画面の表示（A: 拡張・UI）
DG.passed = new Set();

DG.videoEl = () => document.querySelector("video");
DG.keepPaused = () => { const v = DG.videoEl(); if (v && !v.paused) v.pause(); };

DG.showGate = (id) => {
  if (document.getElementById("dg-overlay")) return;
  let correct = 0, locked = false, q = DG.nextQuestion();
  const ov = document.createElement("div");
  ov.id = "dg-overlay";
  ov.innerHTML = `<div id="dg-card">
    <span id="dg-badge">広告</span><span id="dg-sub">英単語クイズ・<b id="dg-n">1</b>/${DG.NEED}</span>
    <div id="dg-word"></div><div id="dg-hint">意味を選んでください</div>
    <div id="dg-choices"></div>
    <div id="dg-stats"></div>
    <button id="dg-skip">あと${DG.NEED}問</button>
    <div id="dg-bar"><i></i></div></div>`;
  document.body.appendChild(ov);
  const $ = s => ov.querySelector(s);
  const timer = setInterval(DG.keepPaused, 300);
  DG.keepPaused();

  function renderStats() { $("#dg-stats").textContent = `⭐ ${DG.state.points}pt　🔥 ${DG.state.streak}日連続`; }
  function render() {
    $("#dg-word").textContent = q.en;
    $("#dg-n").textContent = Math.min(correct + 1, DG.NEED);
    $("#dg-bar i").style.width = (correct / DG.NEED * 100) + "%";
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
      btn.classList.add("ok"); correct++; DG.state.points += 10;
      DG.state.review = DG.state.review.filter(x => x !== q.en);
    } else {
      btn.classList.add("ng");
      [...ov.querySelectorAll(".dg-choice")].find(x => x.textContent === q.ja).classList.add("ok");
      if (!DG.state.review.includes(q.en)) DG.state.review.push(q.en);
    }
    DG.store.save();
    setTimeout(() => {
      locked = false;
      if (correct >= DG.NEED) return ready();
      $("#dg-skip").textContent = `あと${DG.NEED - correct}問`;
      q = DG.nextQuestion(); render();
    }, 700);
  }
  function ready() {
    $("#dg-bar i").style.width = "100%"; renderStats();
    const s = $("#dg-skip"); s.textContent = "広告をスキップ ▶"; s.classList.add("ready");
    s.onclick = () => {
      if (DG.state.lastDate !== DG.today()) {
        const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
        DG.state.streak = DG.state.lastDate === y ? DG.state.streak + 1 : 1; DG.state.lastDate = DG.today();
        DG.store.save();
      }
      DG.passed.add(id); clearInterval(timer); ov.remove();
      const v = DG.videoEl(); if (v) v.play();
    };
  }
  render();
};
