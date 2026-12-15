// ドパガキ門番 Instagram版ゲート（Stories風・数学4択）
// YouTube版ゲート（index.html / gate.js）と記録・設定を共有する:
//   "dg"          … ポイント・連続日数・今日の正解数・日次記録（daily）・復習リスト
//   "dg-settings" … 問題数・難易度レベル
// 復習リストは英単語（単語そのもの）と混ざらないよう、数学は "math:<id>" で保存する。
// 合格後の遷移は shortcuts://run-shortcut?name=dg-pass&input=text&text=instagram（2本構成。クールダウンはアプリ別）。
// 問題データは data/math.csv（300問）を読む。読めなければ組み込みリストにフォールバック。
// 保存・日付ルールは domain.js / storage.js を後から読み込んで上書きする（こちらが正。
// 2026-12-13 に feature/backend を取り込み）。ゲートの実測時間は dg-log に記録する。
(function () {
  const DG = window.DG = {};
  DG.DAILY_QUESTIONS = 20; // 「今日 ○/20問」の分母（gate.js / home.js と同じ）
  DG.REVIEW_PREFIX = "math:"; // 復習リスト内での数学問題の接頭辞

  // 門番キャラ（YouTube版と共通。状態で切り替える）
  DG.GUARD = {
    question: "assets/monban-question.png", // 出題中
    correct: "assets/monban-correct.png",   // 正解！
    wrong: "assets/monban-wrong.png",       // 不正解
    pass: "assets/monban-pass.png"          // 合格（SNS解放）
  };

  // ---- 数学データ ----
  // [id, level（数字 1/3/5）, unit, q, choices[4], answerIndex(0-3), exp]
  DG.MATH_FALLBACK = [
    ["m1-001", 1, "足し算・引き算", "478 + 256 =", ["724", "734", "634", "744"], 1, "一の位から順に、くり上がりに気をつけて計算します。478 + 256 = 734 です。"],
    ["m1-011", 1, "わり算", "252 ÷ 6 =", ["36", "42", "46", "32"], 1, "6 × 42 = 252 なので、252 ÷ 6 = 42 です。"],
    ["m3-001", 3, "正負の数の計算", "(-3)² × (-2) - 12 ÷ (-4) =", ["15", "-15", "-21", "21"], 1, "累乗を先に計算します。(-3)² = 9 なので 9 × (-2) = -18、12 ÷ (-4) = -3 より、-18 - (-3) = -15 です。"],
    ["m3-002", 3, "正負の数の計算", "(-2/3) ÷ (4/9) × (-1/2) =", ["4/27", "3", "3/4", "-3/4"], 2, "割り算は逆数のかけ算に直し、左から計算します。(-2/3) × (9/4) = -3/2、さらに (-1/2) をかけて 3/4 です。"],
    ["m5-001", 5, "二次方程式", "x² + 2x - 15 = 0 を解け", ["x = -5, 3", "x = -3, 5", "x = 3, 5", "x = -3, -5"], 0, "(x - 3)(x + 5) = 0 と因数分解できるので x = 3, -5。かけて -15、足して 2 になる 2 数は 5 と -3 です。"]
  ];
  DG.MATH = DG.MATH_FALLBACK.slice();

  // CSVパーサ（gate.js と同じ RFC 4180 相当。選択肢・解説にカンマが入るため split は使わない）
  DG.parseCSV = (text) => {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    const pushField = () => { row.push(field); field = ""; };
    const pushRow = () => { pushField(); rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"') {
        if (field === "") inQuotes = true;
        else field += ch;
      } else if (ch === ",") pushField();
      else if (ch === "\r") { /* \n とセットで処理する */ }
      else if (ch === "\n") pushRow();
      else field += ch;
    }
    if (field !== "" || row.length) pushRow();
    return rows;
  };

  // CSV 1行（11列: id,subject,level,unit,q,c1,c2,c3,c4,answer,exp）を問題配列に変換する。
  DG.csvRowToMath = (p) => {
    if (!p || p.length < 11) return null;
    const id = (p[0] || "").trim(), q = (p[4] || "").trim();
    const choices = [p[5], p[6], p[7], p[8]].map(x => (x || "").trim());
    const answer = Number(p[9]);
    if (!id || !q || choices.some(c => !c) || !(answer >= 1 && answer <= 4)) return null;
    const level = Number(p[2]);
    return [id, [1, 3, 5].includes(level) ? level : 1, (p[3] || "").trim(), q, choices, answer - 1, p[10] || ""];
  };

  DG.loadMath = async () => {
    try {
      if (typeof fetch !== "function") return;
      const res = await fetch("data/math.csv");
      if (!res.ok) return;
      const rows = DG.parseCSV(await res.text());
      if (!rows.length || rows[0][0] !== "id") return; // ヘッダ行がない = 想定外のCSV
      const items = rows.slice(1).map(DG.csvRowToMath).filter(Boolean);
      if (items.length >= 10) DG.MATH = items;
    } catch (e) { /* フォールバックで続ける */ }
  };

  // ---- 設定（問題数・難易度。YouTube版・ホームと共通） ----
  DG.settings = { need: 3, level: "all", theme: "dark", sound: true, tutorialSeen: false };
  DG.loadSettings = () => {
    try {
      const s = JSON.parse(localStorage.getItem("dg-settings") || "{}");
      if ([1, 2, 3, 4, 5].includes(Number(s.need))) DG.settings.need = Number(s.need);
      if (s.level === "basic") DG.settings.level = 1;
      else if (s.level === "intermediate") DG.settings.level = 3;
      else if (s.level === "all" || [1, 3, 5].includes(Number(s.level))) DG.settings.level = s.level === "all" ? "all" : Number(s.level);
      if (s.theme === "light") DG.settings.theme = "light";
      if (s.sound === false) DG.settings.sound = false;
      if (s.tutorialSeen === true) DG.settings.tutorialSeen = true;
    } catch (e) {}
  };
  DG.mathPool = () => {
    if (DG.settings.level === "all") return DG.MATH;
    const pool = DG.MATH.filter(x => x[1] === DG.settings.level);
    return pool.length ? pool : DG.MATH;
  };

  // ---- 記録（YouTube版と同じ形: dgキー） ----
  DG.state = { points: 0, streak: 0, lastDate: "", review: [], todayPoints: 0, pointsDate: "", todayCount: 0, daily: {} };
  // 日付の区切りは04:00（gate.js の DG.dayKey と同じ定義）
  DG.dayKey = (d) => {
    const t = new Date((d || new Date()).getTime() - 4 * 3600e3);
    const p = n => String(n).padStart(2, "0");
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
  };
  DG.today = () => DG.dayKey();
  DG.store = {
    load() {
      try {
        const s = JSON.parse(localStorage.getItem("dg") || "{}");
        if (typeof s.points === "number") DG.state.points = s.points;
        if (typeof s.streak === "number") DG.state.streak = s.streak;
        if (typeof s.lastDate === "string") DG.state.lastDate = s.lastDate;
        if (Array.isArray(s.review)) DG.state.review = s.review;
        if (typeof s.todayPoints === "number") DG.state.todayPoints = s.todayPoints;
        if (typeof s.pointsDate === "string") DG.state.pointsDate = s.pointsDate;
        if (typeof s.todayCount === "number") DG.state.todayCount = s.todayCount;
        if (s.daily && typeof s.daily === "object" && !Array.isArray(s.daily)) {
          const limit = DG.dayKey(new Date(Date.now() - 60 * 864e5));
          DG.state.daily = {};
          Object.keys(s.daily).forEach(k => {
            if (k >= limit && typeof s.daily[k] === "number") DG.state.daily[k] = s.daily[k];
          });
        }
      } catch (e) {}
    },
    save() {
      try { localStorage.setItem("dg", JSON.stringify(DG.state)); } catch (e) {}
    }
  };

  // ---- 復習リスト（数学ぶんだけを扱う。英単語のエントリには触らない） ----
  DG.reviewKey = (id) => DG.REVIEW_PREFIX + id;
  DG.inReview = (id) => DG.state.review.includes(DG.reviewKey(id));
  DG.addReview = (id) => { if (!DG.inReview(id)) DG.state.review.push(DG.reviewKey(id)); };
  DG.removeReview = (id) => { DG.state.review = DG.state.review.filter(x => x !== DG.reviewKey(id)); };

  // ---- ヒント（2段階） ----
  // 数学CSVにはヒント列がなく、解説（exp）だけがある。exp は「考え方。計算過程と答え」の形なので、
  // 1段階目は考え方の一文（答えを含む文は分野の汎用文に差し替え）、
  // 2段階目は exp 全文から答えの文字列を伏せたものを使う。
  DG.hintsFor = (item) => {
    const [, , unit, , choices, answerIdx, exp] = item;
    const answer = choices[answerIdx];
    const first = (exp || "").split("。")[0];
    const stage1 = first && !first.includes(answer)
      ? first + "。"
      : `「${unit}」の問題だ。式を分解して、順番に計算してみろ。`;
    const stage2 = exp ? exp.split(answer).join("？？？") : stage1;
    return [stage1, stage2];
  };

  // ---- 出題（YouTube版と同じ考え方: 復習を優先して再出題） ----
  DG.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  DG.nextQuestion = () => {
    const pool = DG.mathPool();
    let item, fromReview = false;
    const reviewIds = DG.state.review
      .filter(x => typeof x === "string" && x.startsWith(DG.REVIEW_PREFIX))
      .map(x => x.slice(DG.REVIEW_PREFIX.length));
    if (reviewIds.length && Math.random() < 0.6) {
      const id = reviewIds[Math.floor(Math.random() * reviewIds.length)];
      item = pool.find(x => x[0] === id);
      if (item) fromReview = true;
    }
    item = item || DG.pickByStatsRow(pool, reviewIds.map(id => DG.reviewKey(id)), x => DG.reviewKey(x[0])); // 残り4割は記録で優先
    // プールから通常抽選でも、復習リストに入っている問題は「再出題」扱い（ポイント対象外）
    if (!fromReview && DG.inReview(item[0])) fromReview = true;
    const choices = DG.shuffle(item[4].map((text, i) => ({ text, ok: i === item[5] })));
    return { item, id: item[0], level: item[1], unit: item[2], q: item[3], answer: item[4][item[5]], exp: item[6], fromReview, choices };
  };

  // ---- ゲート画面 ----
  DG.start = () => {
    // 日が変わっていたら今日のポイント・問題数をリセット（gate.js と同じ）
    if (DG.state.pointsDate !== DG.today()) {
      DG.state.pointsDate = DG.today(); DG.state.todayPoints = 0; DG.state.todayCount = 0;
    }
    let correct = 0, locked = false, practice = false, passed = false;
    let hintStage = 0, hearted = false; // この問題でハートを付けたか
    let q = DG.nextQuestion();
    let advanceTimer = null;
    // 実測記録（dg-log。YouTube版 learning.js の beginGate/finishGate と同じ形）:
    // 門が出た時刻から合格まで。1回5分で打ち切りは domain.js の finishGate が行う
    let gateRecord = null;
    function beginRecord(asPractice) {
      gateRecord = DG.rules.newGate("instagram", asPractice, new Date());
      DG.logData.gates.push(gateRecord);
      DG.store.saveLog();
    }
    function finishRecord() {
      if (!gateRecord || gateRecord.completed) return;
      const i = DG.logData.gates.indexOf(gateRecord);
      if (i < 0) { gateRecord = null; return; }
      gateRecord = DG.rules.finishGate(gateRecord, new Date());
      DG.logData.gates[i] = gateRecord;
      DG.store.saveLog();
    }
    const $ = s => document.querySelector(s);
    const need = () => DG.settings.need;

    function setGuard(kind) { $("#dg-ig-guard").src = DG.GUARD[kind]; }
    // 不正解・答えを見た後は解説を読ませるため3秒間「次へ」を押せなくする（連打対策）
    let waitTimer = null;
    function waitNext(nx, onNext) {
      if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
      let left = 3;
      nx.hidden = false; nx.disabled = true;
      nx.textContent = `解説を読んでね（あと${left}秒）`;
      waitTimer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(waitTimer); waitTimer = null;
          nx.disabled = false; nx.textContent = "次へ";
        } else {
          nx.textContent = `解説を読んでね（あと${left}秒）`;
        }
      }, 1000);
      nx.onclick = () => {
        if (nx.disabled) return;
        if (window.DGSound) window.DGSound.tap();
        onNext();
      };
    }

    function say(text) {
      const b = $("#dg-ig-bubble");
      b.textContent = text;
      b.classList.remove("dg-pop");
      void b.offsetWidth; // アニメーションを再生し直す
      b.classList.add("dg-pop");
    }
    function renderSegments() {
      // Stories風の分割バー。現在の問題のバーはゆっくり満ちる演出のみで、時間切れ不合格はない
      const box = $("#dg-ig-segments"); box.innerHTML = "";
      for (let i = 0; i < need(); i++) {
        const seg = document.createElement("span");
        seg.className = "dg-ig-segment" + (i < correct ? " done" : i === correct && !passed ? " current" : "");
        seg.appendChild(document.createElement("i"));
        box.appendChild(seg);
      }
      $("#dg-ig-status").textContent = `正解 ${correct}/${need()}`;
    }
    function renderHeart() {
      const h = $("#dg-ig-heart");
      const on = DG.inReview(q.id);
      h.textContent = on ? "♥" : "♡";
      h.setAttribute("aria-pressed", String(on));
      h.setAttribute("aria-label", on ? "復習リストから外す" : "復習リストに追加");
      h.title = on ? "復習リストから外す" : "復習リストに追加";
    }
    // 長い問題文・選択肢がはみ出さないよう、文字数で字を小さくする
    function fitText(el, text, sizes) {
      el.textContent = text;
      const [limit, px] = sizes.find(([n]) => text.length > n) || [0, ""];
      // 小さい画面（iPhone SE等）では字の上限を下げて1画面に収める
      const cap = window.innerHeight <= 620 ? 34 : window.innerHeight <= 760 ? 38 : Infinity;
      el.style.fontSize = px ? Math.min(px, cap) + "px" : "";
      return limit;
    }
    function render() {
      locked = false; hintStage = 0; hearted = false;
      setGuard("question");
      $("#dg-ig-label").textContent = `数学　LEVEL ${q.level}　${q.unit}`;
      fitText($("#dg-ig-equation"), q.q, [[34, 26], [24, 34], [16, 44]]);
      $("#dg-ig-exp").hidden = true;
      if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
      const nx0 = $("#dg-ig-next"); nx0.hidden = true; nx0.disabled = false; nx0.textContent = "次へ";
      const box = $("#dg-ig-choices"); box.innerHTML = ""; box.hidden = false;
      q.choices.forEach(c => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "dg-ig-choice";
        fitText(b, c.text, [[14, 19], [8, 24]]);
        b.onclick = () => answer(b, c);
        box.appendChild(b);
      });
      renderSegments();
      renderHeart();
      say(`あと${need() - correct}問で門が開くぞ！`);
    }
    function showExp() {
      const ex = $("#dg-ig-exp");
      ex.textContent = q.exp || "";
      ex.hidden = !q.exp;
    }
    function markCorrectChoice() {
      [...document.querySelectorAll(".dg-ig-choice")].forEach((b, i) => {
        b.disabled = true;
        if (q.choices[i].ok) b.classList.add("ok");
      });
    }
    function answer(btn, c) {
      if (locked) return; locked = true;
      DG.recordStat(DG.reviewKey(q.id), c.ok ? "correct" : "wrong"); // 問題ごとの記録（dg-stats）
      if (c.ok) {
        btn.classList.add("ok", "pop"); correct++;
        if (window.DGSound) window.DGSound.correct(); // 正解の効果音
        DG.state.todayCount += 1;
        // 日次記録（ホーム画面の週間グラフ用）。練習モードの正解も学習量として数える
        const dk = DG.today();
        DG.state.daily[dk] = (DG.state.daily[dk] || 0) + 1;
        // ポイントは初回正解のみ。再出題での正解と練習モードは0pt
        if (!practice && !q.fromReview) {
          DG.state.points += 10; DG.state.todayPoints += 10;
          const f = document.createElement("span"); f.className = "dg-float"; f.textContent = "+10pt";
          btn.appendChild(f); setTimeout(() => f.remove(), 950);
        }
        // この問題でハートを付けた場合は「あとで復習」の意思を尊重して残す
        if (!hearted) DG.removeReview(q.id);
        setGuard("correct");
        say("正解！");
        showExp();
        DG.store.save(); renderSegments(); renderHeart();
        // 正解時はボタンなしで自動で次へ（最終問題なら合格へ）
        advanceTimer = setTimeout(() => {
          if (correct >= need()) return ready();
          q = DG.nextQuestion(); render();
        }, 1500);
      } else {
        btn.classList.add("ng"); setGuard("wrong");
        if (window.DGSound) window.DGSound.wrong(); // 不正解の効果音
        markCorrectChoice();
        DG.addReview(q.id);
        say(`ちがうぞ。正解は「${q.answer}」だ`);
        showExp();
        DG.store.save(); renderHeart();
        // 不正解時は解説を読ませて3秒待たせてから「次へ」を押せるようにする（連打対策）
        waitNext($("#dg-ig-next"), () => { q = DG.nextQuestion(); render(); });
      }
    }
    function ready() {
      passed = true;
      if (window.DGSound) window.DGSound.pass(); // 合格の効果音
      finishRecord(); // 実測時間を dg-log に記録
      setGuard("pass");
      renderSegments();
      $("#dg-ig-label").textContent = "数学";
      fitText($("#dg-ig-equation"), "合格！", []);
      $("#dg-ig-exp").hidden = true;
      $("#dg-ig-choices").hidden = true;
      $("#dg-ig-next").hidden = true;
      say(practice ? "練習モード合格だ！" : "門が開いたぞ！");
      const p = $("#dg-ig-pass");
      p.hidden = false;
      // 未設定の人も同じボタンで開ける。初回だけ開き方を聞いて覚える（pass-mode.js）
      const passOpts = {
        sns: "instagram",
        url: "https://www.instagram.com/",
        onOpen: () => {
          if (window.DGSound) window.DGSound.gateOpen(); // 門を開いてInstagramへ
          if (DG.state.lastDate !== DG.today()) {
            const y = DG.dayKey(new Date(Date.now() - 864e5));
            DG.state.streak = DG.state.lastDate === y ? DG.state.streak + 1 : 1;
            DG.state.lastDate = DG.today();
            DG.store.save();
          }
        }
      };
      p.onclick = () => window.DGPassMode.open(passOpts);
      const mc = $("#dg-ig-mode-change");
      mc.hidden = !window.DGPassMode.hasMode();
      mc.onclick = () => window.DGPassMode.change(passOpts);
      // 合格後の再挑戦はポイントなしの練習モード
      const pr = $("#dg-ig-practice"); pr.hidden = false;
      pr.onclick = () => { if (window.DGSound) window.DGSound.tap(); DG.restart(true); };
    }
    DG.restart = (asPractice) => {
      if (window.DGSound) window.DGSound.bgmResume(); // 合格で止めた門BGMを戻す
      if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; }
      practice = !!asPractice; passed = false;
      correct = 0;
      $("#dg-ig-pass").hidden = true;
      $("#dg-ig-practice").hidden = true;
      $("#dg-ig-mode-change").hidden = true;
      if (asPractice || !gateRecord || gateRecord.completed) beginRecord(!!asPractice);
      q = DG.nextQuestion(); render();
    };

    // ハート＝復習リスト追加/解除トグル
    $("#dg-ig-heart").onclick = () => {
      if (window.DGSound) window.DGSound.tap();
      const h = $("#dg-ig-heart");
      if (DG.inReview(q.id)) {
        DG.removeReview(q.id);
        hearted = false;
        say("復習リストから外したぞ");
      } else {
        DG.addReview(q.id);
        hearted = true;
        say("復習リストに入れたぞ！");
      }
      DG.store.save(); renderHeart();
      h.classList.remove("pop"); void h.offsetWidth; h.classList.add("pop");
    };
    // 「門番に返信…」欄タップ＝ヒント表示（2段階）
    $("#dg-ig-hint").onclick = () => {
      if (locked || passed) return;
      if (window.DGSound) window.DGSound.tap();
      const hints = DG.hintsFor(q.item);
      hintStage = Math.min(hintStage + 1, hints.length);
      say(hints[hintStage - 1]);
    };
    // 紙飛行機＝「わからない（答えを見る）」: 正解表示＋復習登録
    $("#dg-ig-send").onclick = () => {
      if (locked || passed) return; locked = true;
      if (window.DGSound) window.DGSound.tap();
      markCorrectChoice();
      DG.recordStat(DG.reviewKey(q.id), "gaveUp"); // 答えを見た記録
      DG.addReview(q.id);
      setGuard("wrong");
      say(`答えは「${q.answer}」だ。復習リストに入れておいたぞ`);
      showExp();
      DG.store.save(); renderHeart();
      waitNext($("#dg-ig-next"), () => { q = DG.nextQuestion(); render(); });
    };

    beginRecord(false); // 門が表示された時刻から実測開始
    render();
  };

  // ---- 起動 ----
  DG.init = async () => {
    DG.loadSettings();
    DG.store.load();
    await DG.loadMath();
    DG.start();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", DG.init);
  } else {
    DG.init();
  }
})();
