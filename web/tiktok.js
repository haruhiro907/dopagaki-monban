// ドパガキ門番 TikTok版ゲート（縦型動画風・理科/社会4択・暗記→理解の2段構成）
// 1問ごとに縦スクロール（スナップ）の2画面を繰り返す:
//   1画面目「覚える」… 問題＋答え＋解説のカード（理科・社会データには用語＋説明の列が
//                        無く、解説に答えが含まれるため、この形で覚える）
//   2画面目「問題」  … 縦型動画UI（右レール・キャプション風問題文・選択肢2×2）
// タブ「おすすめ」＝通常出題（復習問題を優先的に混ぜる）、
//      「お気に入り」＝ハートを付けた問題だけ出題。
// YouTube版・Instagram版と記録・設定を共有する:
//   "dg"          … ポイント・連続日数・今日の正解数・日次記録（daily）・復習リスト
//   "dg-settings" … 問題数・難易度レベル
// 復習リストは英単語（単語そのもの）・数学（"math:<id>"）と混ざらないよう、
// 理科は "sci:<id>"、社会は "soc:<id>" で保存する。
// 合格後の遷移は shortcuts://run-shortcut?name=dg-pass&input=text&text=tiktok（2本構成。クールダウンはアプリ別）。
// 問題データは data/science.csv（160問）と data/social.csv（160問）を読む。
// 読めなければ組み込みリストにフォールバック。
// 保存・日付ルールは domain.js / storage.js を後から読み込んで上書きする（こちらが正。
// 2026-12-13 に feature/backend を取り込み）。ゲートの実測時間は dg-log に記録する。
(function () {
  const DG = window.DG = {};
  DG.DAILY_QUESTIONS = 20; // 「今日 ○/20問」の分母（gate.js / home.js と同じ）

  // 門番キャラ（他ゲートと共通。状態で切り替える）
  DG.GUARD = {
    question: "assets/monban-question.png", // 出題中
    correct: "assets/monban-correct.png",   // 正解！
    wrong: "assets/monban-wrong.png",       // 不正解
    pass: "assets/monban-pass.png"          // 合格（SNS解放）
  };

  // ---- 理科・社会データ ----
  // [key（復習キー "sci:<id>"/"soc:<id>"）, subjectLabel, level（1/3/5）, unit, q, choices[4], answerIndex(0-3), exp]
  DG.QUESTIONS_FALLBACK = [
    ["sci:sc1-002", "理科", 1, "植物の育ちと花のつくり", "アブラナの花で、花粉をつくる部分はどれ?", ["めしべ", "おしべ", "花びら", "がく"], 1, "花粉はおしべの先の「やく」でつくられます。めしべは花粉を受け取る部分です。"],
    ["soc:so1-001", "社会", 1, "日本の地理", "日本の都道府県のうち、面積がいちばん大きいのはどこでしょう。", ["岩手県", "長野県", "北海道", "新潟県"], 2, "北海道は日本全体の約5分の1の面積をもつ、いちばん大きな都道府県です。岩手県は本州でいちばん大きい県です。"],
    ["sci:sc3-001", "理科", 3, "光・音・力", "鏡に光を当てた。入射角が30°のとき、反射角は何度になる?", ["15°", "30°", "60°", "90°"], 1, "光の反射では、入射角と反射角は等しくなります(どちらも鏡の面に垂直な線から測ります)。"],
    ["soc:so3-001", "社会", 3, "歴史", "645年、中大兄皇子と中臣鎌足らが蘇我氏をたおして始めた政治改革を何というでしょう。", ["壬申の乱", "建武の新政", "大化の改新", "承久の乱"], 2, "645年の蘇我氏打倒をきっかけに、天皇中心の国づくりをめざす大化の改新が始まりました。壬申の乱は672年の皇位をめぐる争いです。"],
    ["sci:sc5-001", "理科", 5, "力学", "時速72 kmで走る電車の速さは、秒速何mか。", ["10 m/s", "20 m/s", "36 m/s", "72 m/s"], 1, "72 km/h=72000 m÷3600 s=20 m/sです。(km/hを3.6で割るとm/sになります)"],
    ["soc:so5-001", "社会", 5, "日本史", "701年に完成し、律令国家の基礎となった法典はどれでしょう。", ["養老律令", "近江令", "飛鳥浄御原令", "大宝律令"], 3, "大宝律令は、刑部親王や藤原不比等らが編纂し、701年に完成しました。養老律令は718年ごろにつくられ、のちに施行された法典です。"]
  ];
  DG.QUESTIONS = DG.QUESTIONS_FALLBACK.slice();

  // CSVパーサ（gate.js / instagram.js と同じ RFC 4180 相当）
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
  // subject（science/social）から復習キーの接頭辞と表示名を決める。
  DG.csvRowToQuestion = (p) => {
    if (!p || p.length < 11) return null;
    const id = (p[0] || "").trim(), subject = (p[1] || "").trim(), q = (p[4] || "").trim();
    const choices = [p[5], p[6], p[7], p[8]].map(x => (x || "").trim());
    const answer = Number(p[9]);
    if (!id || !q || choices.some(c => !c) || !(answer >= 1 && answer <= 4)) return null;
    const isScience = subject === "science";
    if (!isScience && subject !== "social") return null;
    const level = Number(p[2]);
    return [
      (isScience ? "sci:" : "soc:") + id,
      isScience ? "理科" : "社会",
      [1, 3, 5].includes(level) ? level : 1,
      (p[3] || "").trim(), q, choices, answer - 1, p[10] || ""
    ];
  };

  DG.loadQuestions = async () => {
    const loadOne = async (path) => {
      try {
        if (typeof fetch !== "function") return [];
        const res = await fetch(path);
        if (!res.ok) return [];
        const rows = DG.parseCSV(await res.text());
        if (!rows.length || rows[0][0] !== "id") return []; // ヘッダ行がない = 想定外のCSV
        return rows.slice(1).map(DG.csvRowToQuestion).filter(Boolean);
      } catch (e) { return []; }
    };
    const [science, social] = await Promise.all([
      loadOne("data/science.csv"), loadOne("data/social.csv")
    ]);
    const items = science.concat(social);
    if (items.length >= 10) DG.QUESTIONS = items;
  };

  // ---- 設定（問題数・難易度。他ゲート・ホームと共通） ----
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
  DG.levelPool = () => {
    if (DG.settings.level === "all") return DG.QUESTIONS;
    const pool = DG.QUESTIONS.filter(x => x[2] === DG.settings.level);
    return pool.length ? pool : DG.QUESTIONS;
  };

  // ---- 記録（他ゲートと同じ形: dgキー） ----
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

  // ---- お気に入り／復習リスト（理科・社会ぶんだけを扱う。英単語・数学のエントリには触らない） ----
  DG.isTtKey = (x) => typeof x === "string" && (x.startsWith("sci:") || x.startsWith("soc:"));
  DG.inReview = (key) => DG.state.review.includes(key);
  DG.addReview = (key) => { if (!DG.inReview(key)) DG.state.review.push(key); };
  DG.removeReview = (key) => { DG.state.review = DG.state.review.filter(x => x !== key); };
  // お気に入り問題（ハートを付けた理科・社会の問題。難易度設定では絞らない:
  // 自分で付けた問題が設定のせいで消えると分かりにくいため）
  DG.favorites = () => DG.QUESTIONS.filter(x => DG.inReview(x[0]));

  // ---- ヒント（2段階。instagram.js と同じ考え方） ----
  // 理科・社会CSVにはヒント列がなく、解説（exp）だけがある。exp の多くは答えを含むため、
  // 1段階目は考え方の一文（答えを含む文は汎用文に差し替え）、
  // 2段階目は exp 全文から答えの文字列を伏せたものを使う。
  DG.hintsFor = (item) => {
    const [, subject, , unit, , choices, answerIdx, exp] = item;
    const answer = choices[answerIdx];
    const first = (exp || "").split("。")[0];
    const stage1 = first && !first.includes(answer)
      ? first + "。"
      : `「${unit}」の問題だ。覚える画面で見たはずだぞ。思い出してみろ。`;
    const stage2 = exp ? exp.split(answer).join("？？？") : stage1;
    return [stage1, stage2];
  };

  // ---- 出題 ----
  // おすすめ: 難易度プールから、復習問題を優先的に混ぜる（他ゲートと同じ 60% 優先）
  // お気に入り: ハートを付けた問題だけから出す
  DG.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  DG.nextQuestion = (mode) => {
    let item, fromReview = false;
    if (mode === "fav") {
      const favs = DG.favorites();
      item = favs[Math.floor(Math.random() * favs.length)];
      fromReview = true; // お気に入り＝復習リストの問題なので再出題扱い（ポイント対象外）
    } else {
      const pool = DG.levelPool();
      const reviewKeys = DG.state.review.filter(DG.isTtKey);
      if (reviewKeys.length && Math.random() < 0.6) {
        const key = reviewKeys[Math.floor(Math.random() * reviewKeys.length)];
        item = pool.find(x => x[0] === key);
        if (item) fromReview = true;
      }
      item = item || DG.pickByStatsRow(pool, reviewKeys, x => x[0]); // 残り4割は記録で優先
      // プールから通常抽選でも、復習リストに入っている問題は「再出題」扱い（ポイント対象外）
      if (!fromReview && DG.inReview(item[0])) fromReview = true;
    }
    const choices = DG.shuffle(item[5].map((text, i) => ({ text, ok: i === item[6] })));
    return {
      item, key: item[0], subject: item[1], level: item[2], unit: item[3],
      q: item[4], answer: item[5][item[6]], exp: item[7], fromReview, choices
    };
  };

  // ---- ゲート画面 ----
  DG.start = () => {
    // 日が変わっていたら今日のポイント・問題数をリセット（gate.js と同じ）
    if (DG.state.pointsDate !== DG.today()) {
      DG.state.pointsDate = DG.today(); DG.state.todayPoints = 0; DG.state.todayCount = 0;
    }
    let correct = 0, locked = false, practice = false, passed = false;
    let mode = "rec"; // "rec"（おすすめ） / "fav"（お気に入り）
    let hintStage = 0, hearted = false; // この問題でハートを付けたか
    let q = DG.nextQuestion(mode);
    let advanceTimer = null;
    // 実測記録（dg-log。YouTube版 learning.js の beginGate/finishGate と同じ形）:
    // 覚える画面が出た時刻から合格まで。1回5分で打ち切りは domain.js の finishGate が行う
    let gateRecord = null;
    function beginRecord(asPractice) {
      gateRecord = DG.rules.newGate("tiktok", asPractice, new Date());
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
    const feed = $("#dg-tt-feed");

    function setGuard(kind) {
      $("#dg-tt-guard").src = DG.GUARD[kind];
      $("#dg-tt-mem-guard").src = DG.GUARD[kind];
    }
    function say(text) {
      const b = $("#dg-tt-bubble");
      b.textContent = text;
      b.classList.remove("dg-pop");
      void b.offsetWidth; // アニメーションを再生し直す
      b.classList.add("dg-pop");
    }
    function scrollFeed(toQuiz, smooth) {
      const top = toQuiz ? feed.clientHeight : 0;
      try {
        feed.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
      } catch (e) { feed.scrollTop = top; }
      updateDots();
    }
    function updateDots() {
      const onQuiz = feed.clientHeight > 0 && feed.scrollTop > feed.clientHeight / 2;
      $("#dg-tt-dot-1").classList.toggle("on", !onQuiz);
      $("#dg-tt-dot-2").classList.toggle("on", onQuiz);
    }
    feed.addEventListener("scroll", updateDots, { passive: true });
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


    function renderStatus() {
      $("#dg-tt-status").textContent = `正解 ${correct}/${need()}`;
    }
    function renderTabs() {
      const fav = $("#dg-tt-tab-fav"), rec = $("#dg-tt-tab-rec");
      fav.classList.toggle("active", mode === "fav");
      rec.classList.toggle("active", mode === "rec");
      fav.setAttribute("aria-selected", String(mode === "fav"));
      rec.setAttribute("aria-selected", String(mode === "rec"));
      const n = DG.favorites().length;
      $("#dg-tt-fav-count").textContent = n ? ` (${n})` : "";
    }
    function renderHeart() {
      const on = DG.inReview(q.key);
      [["#dg-tt-heart", "お気に入り（復習リスト）"], ["#dg-tt-mem-heart", "お気に入り（復習リスト）"]].forEach(([sel]) => {
        const h = $(sel);
        h.classList.toggle("on", on);
        h.setAttribute("aria-pressed", String(on));
        h.setAttribute("aria-label", on ? "お気に入り（復習リスト）から外す" : "お気に入り（復習リスト）に追加");
      });
      $("#dg-tt-mem-heart-label").textContent = on ? "お気に入りに入ってる" : "お気に入りに入れる";
      renderTabs(); // お気に入り件数も連動させる
    }
    // 長い問題文・選択肢がはみ出さないよう、文字数で字を小さくする
    function fitText(el, text, sizes) {
      el.textContent = text;
      const found = sizes.find(([n]) => text.length > n);
      // 小さい画面（iPhone SE等）では字の上限を下げて1画面に収める
      const cap = window.innerHeight <= 620 ? 18 : window.innerHeight <= 760 ? 20 : Infinity;
      el.style.fontSize = found ? Math.min(found[1], cap) + "px" : "";
    }
    function render() {
      locked = false; hintStage = 0; hearted = false;
      setGuard("question");
      // ヘッダーの教科チップとハッシュタグ
      $("#dg-tt-subject").textContent = mode === "fav" ? `${q.subject}・お気に入り` : q.subject;
      $("#dg-tt-tags").textContent = `#${q.subject} #${q.unit} #門番クイズ #開く前に${need()}問`;
      // 1画面目: 覚えるカード（問題＋答え＋解説）
      $("#dg-tt-mem-bubble").textContent = mode === "fav"
        ? "お気に入りの問題だ。覚えてるか？まず確認しろ"
        : "まずこれを覚えろ。覚えたら下に送れ";
      $("#dg-tt-mem-unit").textContent = `${q.subject}　LEVEL ${q.level}　${q.unit}`;
      fitText($("#dg-tt-mem-q"), q.q, [[60, 17], [40, 19], [24, 22]]);
      $("#dg-tt-mem-answer").textContent = q.answer;
      $("#dg-tt-mem-exp").textContent = q.exp || "";
      // 2画面目: 問題
      fitText($("#dg-tt-question"), q.q, [[60, 14], [40, 15]]);
      $("#dg-tt-exp").hidden = true;
      if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
      const nx0 = $("#dg-tt-next"); nx0.hidden = true; nx0.disabled = false; nx0.textContent = "次へ";
      const box = $("#dg-tt-choices"); box.innerHTML = ""; box.hidden = false;
      q.choices.forEach(c => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "dg-tt-choice";
        fitText(b, c.text, [[16, 14], [10, 16], [6, 18]]);
        b.onclick = () => answer(b, c);
        box.appendChild(b);
      });
      // 動画プログレスバー風の赤バーは問題ごとに満ち直す演出のみ（時間切れ不合格なし）
      const bar = $("#dg-tt-vprog-bar");
      bar.classList.remove("run"); void bar.offsetWidth; bar.classList.add("run");
      renderStatus();
      renderHeart();
      say(`あと${need() - correct}問で門が開くぞ！`);
      // 次の問題は覚える画面から（1問ごとに2画面を繰り返す）
      scrollFeed(false, false);
    }
    function showExp() {
      const ex = $("#dg-tt-exp");
      ex.textContent = q.exp || "";
      ex.hidden = !q.exp;
    }
    function markCorrectChoice() {
      [...document.querySelectorAll(".dg-tt-choice")].forEach((b, i) => {
        b.disabled = true;
        if (q.choices[i].ok) b.classList.add("ok");
      });
    }
    // 次の問題へ。お気に入りが空になったらおすすめに戻す
    function advance() {
      if (mode === "fav" && !DG.favorites().length) {
        mode = "rec";
        q = DG.nextQuestion(mode);
        render();
        say("お気に入りは全部覚えたな！おすすめに戻るぞ");
        return;
      }
      q = DG.nextQuestion(mode);
      render();
    }
    function answer(btn, c) {
      if (locked) return; locked = true;
      DG.recordStat(q.key, c.ok ? "correct" : "wrong"); // 問題ごとの記録（dg-stats）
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
        if (!hearted) DG.removeReview(q.key);
        setGuard("correct");
        say("正解！");
        showExp();
        DG.store.save(); renderStatus(); renderHeart();
        // 正解時はボタンなしで自動で次へ（最終問題なら合格へ）
        advanceTimer = setTimeout(() => {
          if (correct >= need()) return ready();
          advance();
        }, 1500);
      } else {
        btn.classList.add("ng"); setGuard("wrong");
        if (window.DGSound) window.DGSound.wrong(); // 不正解の効果音
        markCorrectChoice();
        DG.addReview(q.key);
        say(`ちがうぞ。正解は「${q.answer}」だ`);
        showExp();
        DG.store.save(); renderHeart();
        // 不正解時は解説を読ませて3秒待たせてから「次へ」を押せるようにする（連打対策）
        waitNext($("#dg-tt-next"), () => { advance(); });
      }
    }
    function ready() {
      passed = true;
      if (window.DGSound) window.DGSound.pass(); // 合格の効果音
      finishRecord(); // 実測時間を dg-log に記録
      setGuard("pass");
      renderStatus();
      $("#dg-tt-question").textContent = "合格！";
      $("#dg-tt-question").style.fontSize = "";
      $("#dg-tt-exp").hidden = true;
      $("#dg-tt-choices").hidden = true;
      $("#dg-tt-next").hidden = true;
      say(practice ? "練習モード合格だ！" : "門が開いたぞ！");
      const p = $("#dg-tt-pass");
      p.hidden = false;
      // 未設定の人も同じボタンで開ける。初回だけ開き方を聞いて覚える（pass-mode.js）
      const passOpts = {
        sns: "tiktok",
        url: "https://www.tiktok.com/",
        onOpen: () => {
          if (window.DGSound) window.DGSound.gateOpen(); // 門を開いてTikTokへ
          if (DG.state.lastDate !== DG.today()) {
            const y = DG.dayKey(new Date(Date.now() - 864e5));
            DG.state.streak = DG.state.lastDate === y ? DG.state.streak + 1 : 1;
            DG.state.lastDate = DG.today();
            DG.store.save();
          }
        }
      };
      p.onclick = () => window.DGPassMode.open(passOpts);
      const mc = $("#dg-tt-mode-change");
      mc.hidden = !window.DGPassMode.hasMode();
      mc.onclick = () => window.DGPassMode.change(passOpts);
      // 合格後の再挑戦はポイントなしの練習モード
      const pr = $("#dg-tt-practice"); pr.hidden = false;
      pr.onclick = () => { if (window.DGSound) window.DGSound.tap(); DG.restart(true); };
      scrollFeed(true, true); // 合格画面（問題画面）へ送る
    }
    DG.restart = (asPractice) => {
      if (window.DGSound) window.DGSound.bgmResume(); // 合格で止めた門BGMを戻す
      if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; }
      practice = !!asPractice; passed = false;
      correct = 0;
      $("#dg-tt-pass").hidden = true;
      $("#dg-tt-practice").hidden = true;
      $("#dg-tt-mode-change").hidden = true;
      if (mode === "fav" && !DG.favorites().length) mode = "rec";
      if (asPractice || !gateRecord || gateRecord.completed) beginRecord(!!asPractice);
      q = DG.nextQuestion(mode); render();
    };

    // タブ切替: おすすめ＝通常出題、お気に入り＝ハートを付けた問題だけ出題。
    // 正解数の進捗はそのまま引き継ぐ（門を開くまでの進み具合のため）。
    function switchMode(next) {
      if (passed || next === mode) return;
      if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; }
      if (next === "fav" && !DG.favorites().length) {
        $("#dg-tt-empty").hidden = false; // 空表示＋おすすめに戻る導線
        return;
      }
      $("#dg-tt-empty").hidden = true;
      mode = next;
      q = DG.nextQuestion(mode);
      render();
      if (mode === "fav") say("お気に入りから出題だ。覚えてるか？");
    }
    $("#dg-tt-tab-fav").onclick = () => { if (window.DGSound) window.DGSound.tap(); switchMode("fav"); };
    $("#dg-tt-tab-rec").onclick = () => { if (window.DGSound) window.DGSound.tap(); switchMode("rec"); };
    $("#dg-tt-empty-back").onclick = () => { if (window.DGSound) window.DGSound.tap(); $("#dg-tt-empty").hidden = true; };

    // 覚える画面の誘導ボタンでも問題画面へ送れる
    $("#dg-tt-scroll-btn").onclick = () => { if (window.DGSound) window.DGSound.tap(); scrollFeed(true, true); };

    // ハート＝お気に入り／復習リスト追加・解除トグル（覚える画面と右レールで連動）
    function toggleHeart() {
      if (window.DGSound) window.DGSound.tap();
      if (DG.inReview(q.key)) {
        DG.removeReview(q.key);
        hearted = false;
        say("お気に入りから外したぞ");
      } else {
        DG.addReview(q.key);
        hearted = true;
        say("お気に入りに入れたぞ！");
      }
      DG.store.save(); renderHeart();
      ["#dg-tt-heart", "#dg-tt-mem-heart"].forEach(sel => {
        const h = $(sel);
        h.classList.remove("pop"); void h.offsetWidth; h.classList.add("pop");
      });
    }
    $("#dg-tt-heart").onclick = toggleHeart;
    $("#dg-tt-mem-heart").onclick = toggleHeart;
    // コメント＝ヒント表示（2段階）
    $("#dg-tt-hint").onclick = () => {
      if (locked || passed) return;
      if (window.DGSound) window.DGSound.tap();
      const hints = DG.hintsFor(q.item);
      hintStage = Math.min(hintStage + 1, hints.length);
      say(hints[hintStage - 1]);
    };
    // シェア＝「わからない（答えを見る）」: 正解表示＋復習登録
    $("#dg-tt-answer").onclick = () => {
      if (locked || passed) return; locked = true;
      if (window.DGSound) window.DGSound.tap();
      markCorrectChoice();
      DG.recordStat(q.key, "gaveUp"); // 答えを見た記録
      DG.addReview(q.key);
      setGuard("wrong");
      say(`答えは「${q.answer}」だ。お気に入りに入れておいたぞ`);
      showExp();
      DG.store.save(); renderHeart();
      waitNext($("#dg-tt-next"), () => { advance(); });
    };

    beginRecord(false); // 覚える画面が表示された時刻から実測開始
    render();
  };

  // ---- 起動 ----
  DG.init = async () => {
    DG.loadSettings();
    DG.store.load();
    await DG.loadQuestions();
    DG.start();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", DG.init);
  } else {
    DG.init();
  }
})();
