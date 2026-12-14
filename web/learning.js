// ドパガキ門番：ユースケース（B: 学習ロジック・データ）
//
// 【このファイルは2か所に同じものを置く予定】web/learning.js と dopagaki-demo/src/learning.js
//   （2026-12-13：教科を問わない形に書き直したのは Web だけ。拡張のコピーはまだ古い版）
//
// 「何が起きたら、記録をどう変えるか」をまとめる。
//   ルール（ポイント、連続日数、ハートと復習リスト など） … domain.js（DG.rules）
//   保存と読み込み、設定                                 … storage.js（DG.store / DG.getSettings）
//   問題データの取り出し                                 … data-csv.js（リポジトリ。DB に変えるときはここを差し替える）
//   表示                                                 … gate.js / instagram.js / tiktok.js
// 画面側は、ここにある関数を呼んで、返ってきた結果を表示するだけにする（2026-12-03 #14）。
//
// ---- 流れ ----
//   ゲートの種類ごとに違うのは「どの問題データを使うか」「どれが自分の復習か」「4択をどう作るか」
//   「どの機能（ハートなど）があるか」だけ（DG.GATES）。
//   そこから先の 出題 → 回答 → 合格 → 連続日数 は、どのゲートでも同じ関数を使う。
//
// 【保存は commit() だけ】各ユースケースは、記録を書き換えたあと、最後に commit() を1回だけ呼ぶ。
//
// ---- 画面側からの呼び方（gate は "youtube" / "instagram" / "tiktok"。省略すると "youtube"） ----
//   起動時               await DG.loadGateData(gate)                 （YouTube 版は DG.loadWords() でもよい）
//   ゲート開始           DG.beginGate({ gate, practice })
//   問題を作る           const q = DG.nextQuestion(gate, { reviewOnly })  … reviewOnly: 復習リストの問題だけ（TikTok の「お気に入り」）
//                          問題がなければ null（画面側は素通りさせる）
//   回答したとき         const r = DG.answer(q, 選んだ答えの文字, { practice, hearted })
//                          → { correct, gained, inReview }   hearted: この問題の表示中にハートを付けたか
//   ハートを押したとき   const r = DG.toggleReview(q)        → { inReview }
//   「わからない」       DG.giveUp(q)                         → { inReview: true }
//   使える機能か         DG.hasFeature(gate, "heart")        → true / false
//     ハート・わからない・reviewOnly は、そのゲートに機能がなければ何もしない（ハートや「わからない」は { ignored: true } を返す）
//   必要数を正解したとき DG.finishGate()                      → { seconds }
//   スキップを押したとき DG.updateStreak()                    → { streak, increased }
//   異常で素通りしたとき DG.reportError()
//   問題数               DG.need()
(function () {
  const DG = window.DG = window.DG || {};
  const R = DG.rules;

  // ---- 保存（このファイルで保存を呼ぶのはここだけ） ----
  // state: "dg"（ポイントなどの集計） / stats: "dg-stats"（問題ごとの記録） / log: "dg-log"（ゲート記録）
  function commit(parts) {
    if (parts.state) DG.store.save();
    if (parts.stats) DG.store.saveStats();
    if (parts.log) DG.store.saveLog();
  }

  function resetTodayIfNeeded(now) {
    if (!R.isNewDay(DG.state.pointsDate, now)) return false;
    DG.state.pointsDate = R.dayKey(now);
    DG.state.todayPoints = 0;
    DG.state.todayCount = 0;
    return true;
  }

  // ---- 4択の作り方 ----
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  DG.shuffle = shuffle;
  // 英単語：ほかの単語の意味から誤答を3つ。正解と同じ意味は除き、意味が重ならないようにする（「似ている」が2語あるなど）
  const choicesFromPool = (item, pool) =>
    shuffle([item.answer, ...[...new Set(shuffle(pool.filter(x => x.answer !== item.answer)).map(x => x.answer))].slice(0, 3)]);
  // 数学・理科・社会：データに入っている4つを並べ替える
  const choicesFromData = (item) => shuffle(item.choices);

  // ---- ゲートの種類（インターフェース） ----
  // どのゲートも、次の4つを持つ:
  //   repo         … 問題データのリポジトリ（load / findByLevel を持つもの）
  //   ownsKey(key) … 復習リストの中で、このゲートの問題かどうか（復習リストは全ゲートで1つを共有している）
  //   choices(item, pool) … 4択を作る
  //   features     … このゲートの画面にある機能
  //                    heart      … ハート（押すと復習リストに入れる／外す。表示中に押した問題は、正解しても外さない）
  //                    giveUp     … 「わからない（答えを見る）」
  //                    reviewOnly … 復習リストの問題だけを出すタブ（TikTok の「お気に入り」）
  // 新しいゲート（教科）を足すときは、ここに1つ足すだけでよい。
  DG.GATES = {
    youtube: {
      repo: () => DG.wordRepo,
      ownsKey: key => !key.includes(":"), // 英単語は印なし
      choices: choicesFromPool,
      features: { heart: true, giveUp: false, reviewOnly: false },  // 高評価＝復習に登録
      // gate.js（YouTube 版の画面）が使っている名前。画面が新しい名前（prompt / answer）に変わったら消してよい
      aliases: q => ({ en: q.prompt, ja: q.answer, exEn: q.exampleEn, exJa: q.exampleJa })
    },
    instagram: {
      repo: () => DG.mathRepo,
      ownsKey: key => key.startsWith("math:"),
      choices: choicesFromData,
      features: { heart: true, giveUp: true, reviewOnly: false }  // ハート、紙飛行機＝わからない
    },
    tiktok: {
      repo: () => DG.sciSocRepo,
      ownsKey: key => key.startsWith("sci:") || key.startsWith("soc:"),
      choices: choicesFromData,
      features: { heart: true, giveUp: true, reviewOnly: true }   // ハート、シェア＝わからない、お気に入りタブ
    }
  };
  const gateOf = (name) => DG.GATES[name] || DG.GATES.youtube;
  DG.hasFeature = (gate, feature) => !!gateOf(gate).features[feature];

  // ---- ユースケース：問題データを用意する ----
  DG.loadGateData = (gate) => gateOf(gate).repo().load();
  DG.loadWords = () => DG.loadGateData("youtube"); // YouTube 版の gate.js が起動時に呼んでいる名前

  DG.need = () => DG.getSettings().need;

  // 難易度（設定の level）で絞った出題候補。絞った結果が空なら全レベルを使う（空で落ちないため）
  DG.pool = (gate) => {
    const repo = gateOf(gate).repo();
    const pool = repo.findByLevel(DG.getSettings().level);
    return pool.length ? pool : repo.findByLevel("all");
  };
  DG.wordPool = () => DG.pool("youtube"); // gate.js が使っていた名前

  // ---- ユースケース：次の問題を出す（保存はしない） ----
  DG.nextQuestion = (gate, opts) => {
    const name = DG.GATES[gate] ? gate : "youtube";
    const g = gateOf(name);
    const myReview = DG.state.review.filter(k => typeof k === "string" && g.ownsKey(k));
    let pool = DG.pool(name);
    if (opts && opts.reviewOnly && g.features.reviewOnly) {
      // 復習リストの問題だけ。自分で入れた問題が難易度の設定で消えると分かりにくいので、全レベルから探す
      const inReview = new Set(myReview);
      pool = g.repo().findByLevel("all").filter(x => inReview.has(x.key));
    }
    const picked = R.pickItem(pool, myReview, Math.random, DG.stats.items, new Date()); // 問題ごとの記録も出題に使う
    if (!picked) return null;
    const { item, fromReview } = picked;
    const q = {
      gate: name, key: item.key, subject: item.subject, level: item.level, unit: item.unit || "",
      prompt: item.prompt, answer: item.answer, choices: g.choices(item, pool),
      explanation: item.explanation || "", exampleEn: item.exampleEn || "", exampleJa: item.exampleJa || "", tip: item.tip || "",
      fromReview
    };
    return g.aliases ? Object.assign(q, g.aliases(q)) : q;
  };

  // ---- ユースケース：ゲートを始める ----
  // 最初の1回も、練習モードでやり直すときも呼ぶ。途中でやめたゲートは completed: false のまま残る
  let current = null; // 進行中のゲート記録

  DG.beginGate = (opts) => {
    const now = new Date();
    const reset = resetTodayIfNeeded(now);
    const name = opts && DG.GATES[opts.gate] ? opts.gate : "youtube";
    current = R.newGate(name, opts && opts.practice, now);
    DG.logData.gates.push(current);
    commit({ state: reset, log: true });
  };

  // ---- ユースケース：回答する ----
  DG.answer = (q, choice, opts) => {
    const now = new Date();
    const practice = !!(opts && opts.practice);
    const hearted = !!(opts && opts.hearted) && DG.hasFeature(q.gate, "heart"); // ハートのないゲートでは無視
    const correct = R.isCorrect(q, choice);
    const gained = R.pointsFor(correct, q.fromReview, practice);
    resetTodayIfNeeded(now);
    if (correct) {
      // 今日の正解数と日ごとの正解数は、練習モードの正解も学習量として数える
      const today = R.dayKey(now);
      DG.state.todayCount += 1;
      DG.state.daily[today] = (DG.state.daily[today] || 0) + 1;
      DG.state.points += gained;
      DG.state.todayPoints += gained;
    }
    DG.state.review = R.updateReview(DG.state.review, q.key, correct, hearted);
    DG.stats.items[q.key] = R.countItem(DG.stats.items[q.key], correct ? "correct" : "wrong", now);
    commit({ state: true, stats: true });
    return { correct, gained, inReview: DG.state.review.includes(q.key) };
  };

  // ---- ユースケース：ハートを押す ----
  DG.toggleReview = (q) => {
    if (!DG.hasFeature(q.gate, "heart")) return { inReview: DG.state.review.includes(q.key), ignored: true };
    const r = R.toggleReview(DG.state.review, q.key);
    DG.state.review = r.review;
    commit({ state: true });
    return { inReview: r.inReview };
  };

  // ---- ユースケース：「わからない（答えを見る）」 ----
  // 復習リストに入れて、問題ごとの記録に「答えを見た」を数える。ポイントや今日の正解数は動かさない
  DG.giveUp = (q) => {
    if (!DG.hasFeature(q.gate, "giveUp")) return { inReview: DG.state.review.includes(q.key), ignored: true };
    DG.state.review = R.giveUpReview(DG.state.review, q.key);
    DG.stats.items[q.key] = R.countItem(DG.stats.items[q.key], "gaveUp", new Date());
    commit({ state: true, stats: true });
    return { inReview: true };
  };

  // ---- ユースケース：合格する ----
  DG.finishGate = () => {
    const i = DG.logData.gates.indexOf(current); // 取り込みなどで記録が入れ替わっていたら何もしない
    if (i < 0) { current = null; return { seconds: null }; }
    const done = R.finishGate(current, new Date());
    DG.logData.gates[i] = done;
    current = null;
    commit({ log: true });
    return { seconds: done.seconds };
  };

  // ---- ユースケース：連続日数を更新する（スキップ＝SNS を開くを押したとき） ----
  DG.updateStreak = () => {
    const r = R.nextStreak(DG.state.streak, DG.state.lastDate, new Date());
    if (r.increased) {
      DG.state.streak = r.streak;
      DG.state.lastDate = r.lastDate;
      commit({ state: true });
    }
    return { streak: r.streak, increased: r.increased };
  };

  // ---- ユースケース：異常で素通りした（#15） ----
  DG.reportError = () => {
    DG.logData.errors += 1;
    commit({ log: true });
  };
})();
