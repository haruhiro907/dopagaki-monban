(() => {
  const WORDS = [
    ["abandon","捨てる"],["accurate","正確な"],["achieve","達成する"],["adopt","採用する"],
    ["benefit","利益"],["consider","よく考える"],["decline","断る・減少"],["efficient","効率的な"],
    ["emphasize","強調する"],["essential","不可欠な"],["frequent","頻繁な"],["generate","生み出す"],
    ["hesitate","ためらう"],["improve","改善する"],["influence","影響"],["maintain","維持する"],
    ["negotiate","交渉する"],["obtain","得る"],["perform","実行する"],["require","必要とする"],
    ["reveal","明らかにする"],["significant","重要な"],["sustain","持続させる"],["tend","傾向がある"]
  ];
  const NEED = 3;
  const GATE_START = "2026-12-09"; // この日（朝4時区切り）からゲート有効。それまでは記録専用
  const passed = new Set();
  let state = { points: 0, streak: 0, lastDate: "", review: [], usage: {}, mode: "auto" };

  const store = {
    load: () => new Promise(r => { try { chrome.storage.local.get("dg", v => { if (v && v.dg) state = Object.assign(state, v.dg); r(); }); } catch (e) { r(); } }),
    save: () => { try { chrome.storage.local.set({ dg: state }); } catch (e) {} }
  };
  const today = () => new Date().toISOString().slice(0, 10);
  // 1日の区切りは朝4時（夜更かし層向け）。利用時間の記録とモード判定はこの日付を使う
  const dayKey = () => {
    const d = new Date(Date.now() - 4 * 3600 * 1000);
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  // モード: "auto"（日付で自動） / "record"（記録専用） / "gate"（常に有効） / "demo"（毎回出す）
  // 普段は auto のまま。手動で変えたいときは storage の dg.mode を書き換える
  const currentMode = () => {
    const q = new URLSearchParams(location.search).get("dgmode"); // 動作確認用: ?dgmode=demo など
    if (q === "demo" || q === "gate" || q === "record") return q;
    if (state.mode && state.mode !== "auto") return state.mode;
    return dayKey() < GATE_START ? "record" : "gate";
  };
  // 利用時間の記録: YouTubeのタブが表に出ていて、ウィンドウにフォーカスがある間だけ数える
  let pendingSec = 0;
  const flushUsage = () => {
    if (!pendingSec) return;
    const k = dayKey();
    state.usage[k] = (state.usage[k] || 0) + pendingSec;
    pendingSec = 0;
    store.save();
  };
  setInterval(() => {
    if (document.visibilityState === "visible" && document.hasFocus()) {
      pendingSec += 5;
      if (pendingSec >= 30) flushUsage();
    }
  }, 5000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") flushUsage(); });
  window.addEventListener("pagehide", flushUsage);
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function nextQuestion() {
    // 間違えた単語を優先して出し直す（簡易な間隔反復）
    let w;
    if (state.review.length && Math.random() < 0.6) {
      const en = state.review[Math.floor(Math.random() * state.review.length)];
      w = WORDS.find(x => x[0] === en);
    }
    w = w || WORDS[Math.floor(Math.random() * WORDS.length)];
    const wrong = shuffle(WORDS.filter(x => x[0] !== w[0])).slice(0, 3).map(x => x[1]);
    return { en: w[0], ja: w[1], choices: shuffle([w[1], ...wrong]) };
  }

  function videoEl() { return document.querySelector("video"); }
  function keepPaused() { const v = videoEl(); if (v && !v.paused) v.pause(); }

  function showGate(id) {
    if (document.getElementById("dg-overlay")) return;
    let correct = 0, locked = false, q = nextQuestion();
    const ov = document.createElement("div");
    ov.id = "dg-overlay";
    ov.innerHTML = `<div id="dg-card">
      <span id="dg-badge">広告</span><span id="dg-sub">英単語クイズ・<b id="dg-n">1</b>/${NEED}</span>
      <div id="dg-word"></div><div id="dg-hint">意味を選んでください</div>
      <div id="dg-choices"></div>
      <div id="dg-stats"></div>
      <button id="dg-skip">あと${NEED}問</button>
      <div id="dg-bar"><i></i></div></div>`;
    document.body.appendChild(ov);
    const $ = s => ov.querySelector(s);
    const timer = setInterval(keepPaused, 300);
    keepPaused();

    function renderStats() { $("#dg-stats").textContent = `⭐ ${state.points}pt　🔥 ${state.streak}日連続`; }
    function render() {
      $("#dg-word").textContent = q.en;
      $("#dg-n").textContent = Math.min(correct + 1, NEED);
      $("#dg-bar i").style.width = (correct / NEED * 100) + "%";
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
        btn.classList.add("ok"); correct++; state.points += 10;
        state.review = state.review.filter(x => x !== q.en);
      } else {
        btn.classList.add("ng");
        [...ov.querySelectorAll(".dg-choice")].find(x => x.textContent === q.ja).classList.add("ok");
        if (!state.review.includes(q.en)) state.review.push(q.en);
      }
      store.save();
      setTimeout(() => {
        locked = false;
        if (correct >= NEED) return ready();
        $("#dg-skip").textContent = `あと${NEED - correct}問`;
        q = nextQuestion(); render();
      }, 700);
    }
    function ready() {
      $("#dg-bar i").style.width = "100%"; renderStats();
      const s = $("#dg-skip"); s.textContent = "広告をスキップ ▶"; s.classList.add("ready");
      s.onclick = () => {
        if (state.lastDate !== today()) {
          const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
          state.streak = state.lastDate === y ? state.streak + 1 : 1; state.lastDate = today();
          store.save();
        }
        passed.add(id); clearInterval(timer); ov.remove();
        const v = videoEl(); if (v) v.play();
      };
    }
    render();
  }

  function check() {
    const mode = currentMode();
    if (mode === "record") return; // 記録専用モードではゲートを出さない（記録は裏で続く）
    if (location.pathname !== "/watch") return;
    const id = new URLSearchParams(location.search).get("v");
    if (id && (mode === "demo" || !passed.has(id))) showGate(id);
  }

  store.load().then(() => {
    check();
    window.addEventListener("yt-navigate-finish", check);
    setInterval(check, 1000);
  });
})();
