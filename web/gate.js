// ドパガキ門番 Webアプリ版（iOS向けゲート画面）
// 拡張版 src/ のクイズの仕組み（words・learning・gate）を移植したもの。
// 違い: chrome.storage.local → localStorage、YouTubeへの割り込み → 独立した画面、
// 合格後の遷移 → shortcuts://run-shortcut?name=dg-pass&input=text&text=youtube（2本構成。SNS名を引数で渡す）。
// 単語データは data/words.csv（300語）を読む。読めなければ24語の組み込みリストにフォールバック。
// 見た目は捨てHTMLで確定したデザイン（DotGothic16＋レトロゲーム風＋門番キャラ）を反映。
// 保存・ルール・出題は domain.js / storage.js / data-csv.js / learning.js を後から読み込んで
// 上書きする（こちらが正。2026-12-13 に feature/backend を取り込み）。
// ゲートの実測時間は learning.js の DG.beginGate / DG.finishGate で dg-log に記録する。
(function () {
  const DG = window.DG = {};
  DG.DAILY_GOAL = 30; // 1日の目標ポイント（3問正解 = 30pt）
  DG.DAILY_QUESTIONS = 20; // 学習バーの「今日 ○/20問」の分母

  // 門番キャラ（assets/ の切り出し画像。状態で切り替える）
  DG.GUARD = {
    question: "assets/monban-question.png", // 出題中
    correct: "assets/monban-correct.png",   // 正解！
    wrong: "assets/monban-wrong.png",       // 不正解
    pass: "assets/monban-pass.png"          // 合格（SNS解放）
  };

  // ヘッダーのアイコン（スター＝ポイント表示、炎＝連続日数表示）。
  // 炎は普段は静止画PNGで、合格した瞬間だけGIFに差し替えて燃えるアニメーションにする。
  DG.FLAME = {
    still: "assets/flame.png", // 普段の炎（静止画）
    anim: "assets/flame.gif"   // 合格時の炎（アニメーション）
  };
  // 動きを減らす設定の人には合格時も静止画のままにする
  DG.reducedMotion = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- 単語データ ----
  // [en, ja, level（数字 1/3/5）, example_en, example_ja, tip]
  DG.WORDS_FALLBACK = [
    ["abandon","捨てる",1,"",""],["accurate","正確な",3,"",""],["achieve","達成する",1,"",""],["adopt","採用する",1,"",""],
    ["benefit","利益",1,"",""],["consider","よく考える",1,"",""],["decline","断る・減少",1,"",""],["efficient","効率的な",1,"",""],
    ["emphasize","強調する",1,"",""],["essential","不可欠な",1,"",""],["frequent","頻繁な",1,"",""],["generate","生み出す",1,"",""],
    ["hesitate","ためらう",1,"",""],["improve","改善する",1,"",""],["influence","影響",1,"",""],["maintain","維持する",1,"",""],
    ["negotiate","交渉する",1,"",""],["obtain","得る",1,"",""],["perform","実行する",1,"",""],["require","必要とする",1,"",""],
    ["reveal","明らかにする",1,"",""],["significant","重要な",1,"",""],["sustain","持続させる",1,"",""],["tend","傾向がある",1,"",""]
  ];
  DG.WORDS = DG.WORDS_FALLBACK.slice();

  // CSVパーサ（RFC 4180 相当）。ダブルクォートで囲まれたフィールド内のカンマ・改行・"" に対応する。
  // naive な split(",") は使わない（tip や例文にカンマが入るため）。
  DG.parseCSV = (text) => {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    const pushField = () => { row.push(field); field = ""; };
    const pushRow = () => { pushField(); rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } // "" は " 1文字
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
    if (field !== "" || row.length) pushRow(); // 最終行（末尾に改行がない場合）
    return rows;
  };

  // CSV 1行（7列: word,meaning_ja,pos,example_en,example_ja,level,tip）を単語配列に変換する。
  // 列が足りない・word/意味が空の行は捨てる。
  DG.csvRowToWord = (p) => {
    if (!p || p.length < 7) return null;
    const en = (p[0] || "").trim(), ja = (p[1] || "").trim();
    if (!en || !ja) return null;
    const level = Number(p[5]);
    return [en, ja, [1, 3, 5].includes(level) ? level : 1, p[3] || "", p[4] || "", p[6] || ""];
  };

  DG.loadWords = async () => {
    try {
      if (typeof fetch !== "function") return;
      const res = await fetch("data/words.csv");
      if (!res.ok) return;
      const rows = DG.parseCSV(await res.text());
      if (!rows.length || rows[0][0] !== "word") return; // ヘッダ行がない = 想定外のCSV
      const words = rows.slice(1).map(DG.csvRowToWord).filter(Boolean);
      if (words.length >= 10) DG.WORDS = words;
    } catch (e) { /* フォールバックの24語で続ける */ }
  };

  // ---- 設定（問題数・難易度） ----
  // level は "all" | 1 | 3 | 5。旧形式 "basic"/"intermediate" が保存されていたら 1/3 に読み替える。
  DG.settings = { need: 3, level: "all", theme: "dark", sound: true, tutorialSeen: false, grade: "" };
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
      if (["elementary", "junior", "high", "adult"].includes(s.grade)) DG.settings.grade = s.grade;
    } catch (e) {}
  };
  DG.saveSettings = () => {
    try { localStorage.setItem("dg-settings", JSON.stringify(DG.settings)); } catch (e) {}
  };
  // 難易度で絞った出題プール。絞り込み結果が空なら全単語にフォールバックする（空プールで落ちないため）。
  DG.wordPool = () => {
    if (DG.settings.level === "all") return DG.WORDS;
    const pool = DG.WORDS.filter(x => x[2] === DG.settings.level);
    return pool.length ? pool : DG.WORDS;
  };

  // ---- 記録（拡張版と同じ形: dgキー） ----
  // daily は日次記録（"YYYY-MM-DD" → その日の正解数）。ホーム画面の週間グラフ用。
  DG.state = { points: 0, streak: 0, lastDate: "", review: [], todayPoints: 0, pointsDate: "", todayCount: 0, daily: {} };
  // 日付の区切りは04:00（チーム決定。拡張版の dayKey と同じ考え方）。
  // 連続日数・今日のカウント・日次記録で日付の定義を揃えるため、ここに一本化する。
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
        // 旧セーブデータには無いフィールドの既定値
        if (typeof s.todayPoints === "number") DG.state.todayPoints = s.todayPoints;
        if (typeof s.pointsDate === "string") DG.state.pointsDate = s.pointsDate;
        if (typeof s.todayCount === "number") DG.state.todayCount = s.todayCount;
        if (s.daily && typeof s.daily === "object" && !Array.isArray(s.daily)) {
          // 数値のエントリだけ残し、古すぎる記録（60日より前）は落とす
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

  // ---- ヒントの伏せ字化 ----
  // 例文ヒント: 例文中の出題単語（活用形含む）を ＿＿＿ に置き換える。
  DG.maskExample = (exEn, en) => {
    if (!exEn || !en) return exEn || "";
    const esc = en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return exEn.replace(new RegExp(esc + "\\w*", "gi"), "＿＿＿");
  };
  // TIPの伏せ版: 末尾の「→ ○○」（結論の意味）を隠し、本文中の答え（和訳）も伏せる。
  // データ形式は変えず、表示時にだけ生成する。回答後の解説では全文を使う。
  DG.maskTip = (tip, ja) => {
    if (!tip) return "";
    let head = tip, tail = "";
    const i = tip.lastIndexOf("→");
    if (i >= 0) { head = tip.slice(0, i + 1); tail = " ？？？"; }
    (ja || "").split("・").forEach(p => {
      if (p) head = head.split(p).join("？？？");
    });
    return head + tail;
  };

  // ---- 出題・判定（拡張版 src/learning.js と同じ考え方） ----
  DG.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  DG.nextQuestion = () => {
    const pool = DG.wordPool();
    let w, fromReview = false;
    // 復習リストには数学（"math:<id>"。Instagram版）も混ざるので、英単語ぶんだけを見る
    const reviewWords = DG.state.review.filter(x => typeof x === "string" && !x.includes(":"));
    if (reviewWords.length && Math.random() < 0.6) {
      const en = reviewWords[Math.floor(Math.random() * reviewWords.length)];
      w = pool.find(x => x[0] === en);
      if (w) fromReview = true;
    }
    w = w || DG.pickByStatsRow(pool, reviewWords, x => x[0]); // 残り4割は記録で苦手・未出題を優先
    // プールから通常抽選でも、復習リストに入っている単語は「再出題」扱い（ポイント対象外）
    if (!fromReview && DG.state.review.includes(w[0])) fromReview = true;
    const wrong = DG.shuffle(pool.filter(x => x[0] !== w[0])).slice(0, 3).map(x => x[1]);
    return { en: w[0], ja: w[1], level: w[2], exEn: w[3], exJa: w[4], tip: w[5], fromReview, choices: DG.shuffle([w[1], ...wrong]) };
  };

  // ---- お気に入り（復習リストとは別。単語だけを別キーに保存する） ----
  DG.favorites = [];
  DG.loadFavorites = () => {
    try {
      const a = JSON.parse(localStorage.getItem("dg-favorites") || "[]");
      DG.favorites = Array.isArray(a) ? a.filter(x => typeof x === "string") : [];
    } catch (e) { DG.favorites = []; }
    return DG.favorites;
  };
  DG.saveFavorites = () => {
    try { localStorage.setItem("dg-favorites", JSON.stringify(DG.favorites)); } catch (e) {}
  };
  // 全単語の一覧（data-csv.js の wordRepo が正。無ければ gate.js の組み込みリスト）
  DG.allWords = () => {
    if (DG.wordRepo && typeof DG.wordRepo.findByLevel === "function") {
      return DG.wordRepo.findByLevel("all").map(x => ({
        en: x.key, ja: x.answer, level: x.level, exEn: x.exampleEn, exJa: x.exampleJa, tip: x.tip
      }));
    }
    return DG.WORDS.map(w => ({ en: w[0], ja: w[1], level: w[2], exEn: w[3], exJa: w[4], tip: w[5] }));
  };
  // 指定した単語で1問作る（お気に入りから出題用。ポイント対象外にするため fromReview 扱い）
  DG.questionFor = (en) => {
    const all = DG.allWords();
    const w = all.find(x => x.en === en);
    if (!w) return null;
    const wrong = [...new Set(DG.shuffle(all.filter(x => x.en !== w.en && x.ja !== w.ja)).map(x => x.ja))].slice(0, 3);
    return { en: w.en, ja: w.ja, level: w.level, exEn: w.exEn, exJa: w.exJa, tip: w.tip, fromReview: true, choices: DG.shuffle([w.ja, ...wrong]) };
  };

  // ---- ゲート画面 ----
  DG.start = () => {
    // 日が変わっていたら今日のポイント・問題数をリセット
    if (DG.state.pointsDate !== DG.today()) {
      DG.state.pointsDate = DG.today(); DG.state.todayPoints = 0; DG.state.todayCount = 0;
    }
    let correct = 0, locked = false, answered = false, practice = false, passed = false;
    let hearted = false; // この問題の表示中に高評価（復習に登録）を付けたか
    let favQueue = null; // お気に入りから出題中の単語キュー（null = 通常出題）
    let exampleShown = true; // 例文ヒントの表示状態（再生ボタンで開閉）
    DG.loadFavorites();
    const pickQuestion = () => {
      if (favQueue && favQueue.length) {
        const en = favQueue.shift();
        favQueue.push(en); // 合格まで回せるよう末尾に戻す
        const fq = DG.questionFor(en);
        if (fq) return fq;
      }
      return DG.nextQuestion();
    };
    let q = pickQuestion();
    let advanceTimer = null;
    let waitTimer = null; // 不正解後の3秒待ち（連打対策）
    // 赤い再生ゲージ: 正解数ではなく時間経過で進む（約30秒で95%、合格で100%）
    let gaugeElapsed = 0, gaugeLast = 0, gaugeRAF = null, gaugeDone = false;
    function tickGauge(now) {
      if (gaugeDone) return;
      // タブが隠れている間は進めない（rAFが止まるぶんを大きな差分で進めない）
      gaugeElapsed += Math.min(now - gaugeLast, 100);
      gaugeLast = now;
      let pct = Math.min(gaugeElapsed / 30000, 1) * 95;
      if (DG.reducedMotion()) pct = Math.floor(pct); // 動きを減らす設定では1%刻み
      $("#dg-bar i").style.width = pct + "%";
      if (pct < 95) gaugeRAF = requestAnimationFrame(tickGauge);
    }
    function startGauge() {
      gaugeDone = false; gaugeElapsed = 0; gaugeLast = performance.now();
      if (gaugeRAF) cancelAnimationFrame(gaugeRAF);
      $("#dg-bar i").style.width = "0%";
      gaugeRAF = requestAnimationFrame(tickGauge);
    }
    function finishGauge() {
      gaugeDone = true;
      if (gaugeRAF) { cancelAnimationFrame(gaugeRAF); gaugeRAF = null; }
      $("#dg-bar i").style.width = "100%";
    }
    // 実測記録（dg-log）: 門が出た時刻から合格まで。設定変更でのやり直しでは記録を増やさない
    let recordOpen = false;
    function beginRecord(asPractice) {
      DG.beginGate({ gate: "youtube", practice: asPractice });
      recordOpen = true;
    }
    const $ = s => document.querySelector(s);
    const need = () => DG.settings.need;

    function setGuard(kind) { $("#dg-guard").src = DG.GUARD[kind]; }
    function currentTip() { return answered ? q.tip : DG.maskTip(q.tip, q.ja); }

    function renderStats() {
      $("#dg-points").textContent = `${DG.state.points}pt`;
      $("#dg-streak").textContent = `${DG.state.streak}日連続`;
      // 炎は合格画面の表示中だけGIF（燃える）。通常状態に戻ったら静止画に戻す。
      // prefers-reduced-motion の場合は合格時も静止画のまま。
      const flame = $("#dg-flame");
      const want = (passed && !DG.reducedMotion()) ? DG.FLAME.anim : DG.FLAME.still;
      if (flame.getAttribute("src") !== want) flame.src = want;
    }
    function renderStudyBar() {
      // 動画タイトル行＋情報行（視聴回数・レベル・正解数・今日の問数。全部実データ）
      // 視聴回数＝この問題の出題回数（dg-stats の correct+wrong+gaveUp）
      const lv = DG.settings.level === "all" ? q.level : DG.settings.level;
      $("#dg-yt-title").textContent = `${q.en} の意味は？`;
      const n = DG.state.todayCount || 0;
      const st = (DG.stats && DG.stats.items && DG.stats.items[q.en]) || {};
      const views = (st.correct || 0) + (st.wrong || 0) + (st.gaveUp || 0);
      const viewsLabel = views === 0 ? "はじめての視聴" : `${views}回視聴`;
      $("#dg-yt-meta").innerHTML =
        `<span class="dg-yt-views">▶${viewsLabel}</span>・レベル${lv}・正解<b>${correct}/${need()}</b>　今日<b>${n}/${DG.DAILY_QUESTIONS}問</b>`;
    }
    function renderFav() {
      const on = DG.favorites.includes(q.en);
      const b = $("#dg-fav-btn");
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = on ? "★ 登録済み" : "★ お気に入り";
      $("#dg-fav-count").textContent = `お気に入り ${DG.favorites.length}語`;
    }
    function renderFavList() {
      const box = $("#dg-fav-list");
      box.innerHTML = "";
      if (!DG.favorites.length) {
        box.textContent = "まだないよ。「★ お気に入り」で追加できるよ。";
        return;
      }
      const all = DG.allWords();
      DG.favorites.forEach(en => {
        const w = all.find(x => x.en === en);
        const row = document.createElement("div");
        row.className = "dg-fav-row";
        const label = document.createElement("span");
        label.textContent = w ? `${en} ＝ ${w.ja}` : en;
        const del = document.createElement("button");
        del.type = "button"; del.className = "dg-fav-del"; del.textContent = "外す";
        del.onclick = () => {
          DG.favorites = DG.favorites.filter(x => x !== en);
          DG.saveFavorites(); renderFav(); renderFavList();
        };
        row.appendChild(label); row.appendChild(del); box.appendChild(row);
      });
    }
    // 不正解後は解説を読ませるため3秒間「次へ」を押せなくする（連打対策）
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
    // 長い単語（population など）が途中で改行されないよう、文字数で字を小さくする
    function fitWord(el, text) {
      el.textContent = text;
      // 小さい画面（iPhone SE等）では一段小さくして1画面に収める
      const small = window.innerHeight <= 620;
      if (text.length > 8) { el.style.fontSize = small ? "24px" : "27px"; el.style.letterSpacing = ".07em"; }
      else if (text.length > 6) { el.style.fontSize = small ? "28px" : "33px"; el.style.letterSpacing = ".09em"; }
      else { el.style.fontSize = ""; el.style.letterSpacing = ""; }
    }
    // 高評価ボタンの点灯状態（復習リストに入っている単語は黄色）
    function renderLike() {
      const on = DG.state.review.includes(q.en);
      const b = $("#dg-like");
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = on ? "👍 登録済み" : "👍 復習";
    }
    const THUMB_COLORS = ["#ffd23f", "#2ee66b", "#4fc3ff", "#ff8a5c"];
    function render() {
      answered = false;
      hearted = false;
      if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
      renderLike();
      renderFav();
      setGuard("question");
      // プレイヤー（広告面）: 単語＋例文ヒント（答えは伏せ字。再生ボタンで開閉）
      $("#dg-word").hidden = false;
      fitWord($("#dg-word"), q.en);
      const hint = $("#dg-adhint");
      hint.hidden = !exampleShown;
      // 長い例文は字を小さくして、門番キャラや再生ボタンにかぶらないようにする
      hint.classList.toggle("long", ((q.exEn || "") + (q.exJa || "")).length > 55);
      hint.innerHTML = "";
      if (q.exEn) {
        const enLine = document.createElement("span");
        enLine.textContent = DG.maskExample(q.exEn, q.en);
        hint.appendChild(enLine);
      }
      if (q.exJa) {
        const jaLine = document.createElement("small");
        let masked = q.exJa;
        (q.ja || "").split("・").forEach(part => { if (part) masked = masked.split(part).join("＿＿＿"); });
        jaLine.textContent = masked;
        hint.appendChild(jaLine);
      }
      $("#dg-explain").hidden = true;
      $("#dg-play").hidden = false;
      $("#dg-play-label").hidden = false;
      $("#dg-play").textContent = exampleShown ? "⏸" : "▶";
      $("#dg-play").setAttribute("aria-pressed", exampleShown ? "true" : "false");
      $("#dg-feedback").textContent = "";
      const nx = $("#dg-next"); nx.hidden = true; nx.disabled = false; nx.textContent = "次へ";
      // 関連動画リスト風の選択肢（サムネイル風枠 A/B/C/D＋真ん中に大きな文字）
      const box = $("#dg-choices"); box.innerHTML = "";
      q.choices.forEach((c, i) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "dg-choice"; b.dataset.choice = c;
        const thumb = document.createElement("span");
        thumb.className = "dg-thumb";
        thumb.style.background = `linear-gradient(135deg, ${THUMB_COLORS[i % 4]} 0%, ${THUMB_COLORS[i % 4]} 55%, #1d1d3d 160%)`;
        const tplay = document.createElement("span");
        tplay.className = "dg-thumb-play"; tplay.textContent = "▶";
        const tletter = document.createElement("span");
        tletter.className = "dg-thumb-letter"; tletter.textContent = "ABCD"[i] || "";
        thumb.appendChild(tplay); thumb.appendChild(tletter);
        const ct = document.createElement("span");
        ct.className = "dg-choice-text"; ct.textContent = c;
        b.appendChild(thumb); b.appendChild(ct);
        b.onclick = () => answer(b, c);
        box.appendChild(b);
      });
      renderStats();
      renderStudyBar();
    }
    function showExplain() {
      // 回答後はプレイヤーが解説表示に切り替わる（意味・例文・和訳・TIP全文）
      $("#dg-word").hidden = true;
      $("#dg-adhint").hidden = true;
      const ex = $("#dg-explain"); ex.hidden = false;
      $("#dg-ex-word").textContent = q.en;
      $("#dg-ex-mean").textContent = q.ja;
      $("#dg-ex-en").textContent = q.exEn || "";
      $("#dg-ex-ja").textContent = q.exJa || "";
      $("#dg-play").hidden = true;
      $("#dg-play-label").hidden = true;
      const tipBtn = $("#dg-ex-tip");
      tipBtn.querySelector(".dg-tip-label").textContent = q.tip || "";
      tipBtn.style.display = q.tip ? "" : "none";
    }
    // 回答したら選択肢を全部無効化する（遷移中の二重押し・合格後の再押し防止）
    function disableChoices() {
      document.querySelectorAll(".dg-choice").forEach(x => { x.disabled = true; });
    }
    function answer(btn, c) {
      if (locked || passed) return; locked = true; answered = true;
      disableChoices();
      DG.recordStat(q.en, c === q.ja ? "correct" : "wrong"); // 問題ごとの記録（dg-stats）
      if (c === q.ja) {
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
        // 高評価を付けた単語は、正解しても復習リストに残す（ハートと同じ挙動）
        if (!hearted) DG.state.review = DG.state.review.filter(x => x !== q.en);
        renderLike();
        setGuard("correct");
        const w = $("#dg-word"); w.classList.add("dg-bounce"); setTimeout(() => w.classList.remove("dg-bounce"), 500);
        $("#dg-feedback").textContent = "正解！";
        showExplain();
        DG.store.save(); renderStats(); renderStudyBar();
        // 正解時はボタンなしで自動で次へ（最終問題なら合格へ）
        advanceTimer = setTimeout(() => {
          // 合格時はロックを解かない（解くと合格画面で選択肢が再度押せてしまう）
          if (correct >= need()) return ready();
          locked = false;
          q = pickQuestion(); render();
        }, 1500);
      } else {
        btn.classList.add("ng"); setGuard("wrong");
        if (window.DGSound) window.DGSound.wrong(); // 不正解の効果音
        [...document.querySelectorAll(".dg-choice")].find(x => x.dataset.choice === q.ja).classList.add("ok");
        if (!DG.state.review.includes(q.en)) DG.state.review.push(q.en);
        renderLike();
        $("#dg-feedback").textContent = `不正解… 正解は「${q.ja}」`;
        showExplain();
        DG.store.save(); renderStats(); renderStudyBar();
        // 不正解時は解説を読ませて3秒待たせてから「次へ」を押せるようにする（連打対策）
        waitNext($("#dg-next"), () => { locked = false; q = pickQuestion(); render(); });
      }
    }
    function ready() {
      passed = true;
      locked = true; // 合格後は選択肢を押せないままにする（練習モード開始で解除）
      disableChoices();
      if (window.DGSound) window.DGSound.pass(); // 合格の効果音
      DG.finishGate(); // 実測時間を dg-log に記録（1回5分で打ち切り）
      recordOpen = false;
      finishGauge();
      renderStats();
      setGuard("pass");
      // プレイヤーは合格表示に
      $("#dg-explain").hidden = true;
      const w = $("#dg-word"); w.hidden = false; fitWord(w, "合格！");
      const hint = $("#dg-adhint"); hint.hidden = false;
      hint.textContent = practice ? "練習モード合格！そのままYouTubeを開けます" : "ゲートが開きました";
      renderStudyBar();
      $("#dg-play").hidden = true;
      $("#dg-play-label").hidden = true;
      $("#dg-feedback").textContent = "";
      $("#dg-next").hidden = true;
      const s = $("#dg-skip");
      s.hidden = false; s.textContent = "広告をスキップ ▶";
      // 未設定の人も同じボタンで開ける。初回だけ開き方を聞いて覚える（pass-mode.js）
      const passOpts = {
        sns: "youtube",
        url: "https://www.youtube.com/",
        onOpen: () => {
          if (window.DGSound) window.DGSound.gateOpen(); // 門を開いてYouTubeへ
          if (DG.state.lastDate !== DG.today()) {
            const y = DG.dayKey(new Date(Date.now() - 864e5));
            DG.state.streak = DG.state.lastDate === y ? DG.state.streak + 1 : 1;
            DG.state.lastDate = DG.today();
            DG.store.save();
            renderStats();
          }
        }
      };
      s.onclick = () => window.DGPassMode.open(passOpts);
      const mc = $("#dg-mode-change");
      mc.hidden = !window.DGPassMode.hasMode();
      mc.onclick = () => window.DGPassMode.change(passOpts);
      // 合格後の再挑戦はポイントなしの練習モード
      const p = $("#dg-practice"); p.hidden = false;
      p.onclick = () => { if (window.DGSound) window.DGSound.tap(); DG.restart(true); };
    }
    DG.restart = (asPractice) => {
      if (window.DGSound) window.DGSound.bgmResume(); // 合格で止めた門BGMを戻す
      if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; }
      practice = !!asPractice; passed = false;
      correct = 0; locked = false;
      if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
      $("#dg-skip").hidden = true;
      $("#dg-practice").hidden = true;
      $("#dg-mode-change").hidden = true;
      startGauge();
      // 練習モードの開始時と、合格後の設定変更時は新しい記録を始める。
      // 出題中の設定変更では記録を続け、未完了ログを量産しない
      if (asPractice || !recordOpen) beginRecord(!!asPractice);
      q = pickQuestion(); render();
    };
    // TIP拡大ポップアップ（アイコンなし）。回答前は伏せ版、回答後は全文
    function openTip() {
      const tip = currentTip();
      if (!tip) return;
      if (window.DGSound) window.DGSound.tap();
      $("#dg-tip-word").textContent = q.en;
      $("#dg-tip-text").textContent = tip;
      $("#dg-tip-modal").hidden = false;
    }
    // 高評価＝復習リスト追加/解除トグル（出題中・回答後・練習モードでも押せる）
    $("#dg-like").onclick = () => {
      if (window.DGSound) window.DGSound.tap();
      if (DG.state.review.includes(q.en)) {
        DG.state.review = DG.state.review.filter(x => x !== q.en);
        hearted = false;
      } else {
        DG.state.review.push(q.en);
        hearted = true;
      }
      DG.store.save(); renderLike();
      const b = $("#dg-like");
      b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
    };
    $("#dg-ex-tip").onclick = openTip;
    // 再生ボタン＝例文ヒントの開閉
    $("#dg-play").onclick = () => {
      if (window.DGSound) window.DGSound.tap();
      exampleShown = !exampleShown;
      $("#dg-adhint").hidden = !exampleShown;
      $("#dg-play").textContent = exampleShown ? "⏸" : "▶";
      $("#dg-play").setAttribute("aria-pressed", exampleShown ? "true" : "false");
    };
    // 登録ボタン＝お気に入り登録／解除（復習リストとは別）
    $("#dg-fav-btn").onclick = () => {
      if (window.DGSound) window.DGSound.tap();
      if (DG.favorites.includes(q.en)) DG.favorites = DG.favorites.filter(x => x !== q.en);
      else DG.favorites.push(q.en);
      DG.saveFavorites(); renderFav(); renderFavList();
    };
    // お気に入り一覧の開閉と、お気に入りから出題
    $("#dg-fav-list-btn").onclick = () => {
      if (window.DGSound) window.DGSound.tap();
      renderFavList();
      $("#dg-fav-overlay").hidden = false;
    };
    $("#dg-fav-close").onclick = () => { if (window.DGSound) window.DGSound.tap(); $("#dg-fav-overlay").hidden = true; };
    $("#dg-fav-overlay").addEventListener("click", (e) => {
      if (e.target.id === "dg-fav-overlay") e.currentTarget.hidden = true;
    });
    $("#dg-fav-quiz").onclick = () => {
      const usable = DG.favorites.filter(en => DG.allWords().some(x => x.en === en));
      if (!usable.length) {
        $("#dg-fav-list").textContent = "まだないよ。先に「★ お気に入り」で登録してね。";
        return;
      }
      if (window.DGSound) window.DGSound.tap();
      favQueue = DG.shuffle(usable);
      $("#dg-fav-overlay").hidden = true;
      DG.restart(false);
      $("#dg-feedback").textContent = "お気に入りから出題中だよ！";
    };
    $("#dg-tip-close").onclick = () => { if (window.DGSound) window.DGSound.tap(); $("#dg-tip-modal").hidden = true; };
    $("#dg-tip-modal").addEventListener("click", (e) => {
      if (e.target.id === "dg-tip-modal") e.currentTarget.hidden = true;
    });
    beginRecord(false); // 門が表示された時刻から実測開始
    render();
    startGauge();
  };

  // ---- 起動 ----
  DG.init = async () => {
    DG.loadSettings();
    DG.store.load();
    await DG.loadWords();
    const needSel = document.getElementById("dg-need");
    const levelSel = document.getElementById("dg-level");
    needSel.value = String(DG.settings.need);
    levelSel.value = DG.settings.level;
    needSel.onchange = () => { DG.settings.need = Number(needSel.value); DG.saveSettings(); DG.restart(); };
    levelSel.onchange = () => { DG.settings.level = levelSel.value === "all" ? "all" : Number(levelSel.value); DG.settings.grade = ""; DG.saveSettings(); DG.restart(); };
    const themeSel = document.getElementById("dg-theme");
    if (themeSel) {
      themeSel.value = DG.settings.theme === "light" ? "light" : "dark";
      themeSel.onchange = () => {
        DG.settings.theme = themeSel.value === "light" ? "light" : "dark";
        DG.saveSettings();
        if (window.DGTheme) window.DGTheme.apply(DG.settings.theme);
      };
    }
    const soundSel = document.getElementById("dg-sound");
    if (soundSel) {
      soundSel.value = DG.settings.sound === false ? "off" : "on";
      soundSel.onchange = () => {
        DG.settings.sound = soundSel.value !== "off";
        DG.saveSettings();
        if (DG.settings.sound && window.DGSound) window.DGSound.correct(); // ONにしたとき試し鳴らし
      };
    }
    const settingsPanel = document.getElementById("dg-settings");
    if (settingsPanel) {
      settingsPanel.addEventListener("toggle", () => {
        if (settingsPanel.open && window.DGSound) window.DGSound.tap(); // 設定を開くときだけ
      });
    }
    DG.start();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", DG.init);
  } else {
    DG.init();
  }
})();
