// ドパガキ門番：ユースケース（B: 学習ロジック・データ）
//
// 【このファイルは2か所に同じものを置いている】web/learning.js と dopagaki-demo/src/learning.js
//   中身はまったく同じ（拡張は dopagaki-demo フォルダの外のファイルを読めないため、コピーしている）。
//   直すときは両方を同じように直すこと。環境によって違うのは storage.js（保存先）だけ。
//
// 英単語ゲート（YouTube）で「何が起きたら、記録をどう変えるか」をまとめる。
//   ルール（ポイントは何点か、連続日数はどう数えるか など） … domain.js（DG.rules）
//   保存と読み込み、設定                                 … storage.js（DG.store / DG.getSettings。Web版と拡張で中身が違う）
//   単語データの取り出し                                 … words-csv.js（DG.wordRepo。DB に変えるときはここを差し替える）
//   表示                                                 … gate.js（Web版は web/gate.js、拡張は src/gate.js）
// 画面側は、ここにある関数を呼んで、返ってきた結果を表示するだけにする（2026-12-03 #14）。
//
// 【保存は commit() だけ】
//   各ユースケースは、記録（DG.state / DG.logData）を書き換えたあと、最後に commit() を1回だけ呼ぶ。
//   保存（DG.store）を呼ぶ場所はここ1つなので、「いつ保存されるか」はこのファイルを見れば分かる。
//
// 【読み込み順】domain.js → storage.js → words-csv.js → learning.js
//   Web版：gate.js の後に読み込む。gate.js にある DG.loadWords / DG.wordPool / DG.shuffle / DG.nextQuestion は
//          ここで上書きされる（こちらが正。出題の動きは gate.js と同じ）。
//   拡張：manifest.json で gate.js より前に読み込む（DG.need も、ここで定義する）。
//
// ---- 画面側からの呼び方 ----
//   ゲート開始           DG.beginGate({ practice })   … 日が変わっていたら今日の数を戻し、ゲート記録を始める
//   問題数               DG.need()                    … 1回のゲートで正解が必要な数（設定から）
//   問題を作る           const q = DG.nextQuestion()
//   回答したとき         const r = DG.answer(q, 選んだ答え, { practice })   → { correct, gained }
//   必要数を正解したとき DG.finishGate()              → { seconds }（ゲート記録を「合格」で閉じる）
//   スキップを押したとき DG.updateStreak()            → { streak, increased }
//   異常で素通りしたとき DG.reportError()
(function () {
  const DG = window.DG = window.DG || {};
  const R = DG.rules;

  // ---- 保存（このファイルで保存を呼ぶのはここだけ） ----
  // state: "dg"（ポイント・単語の記録など）を保存するか / log: "dg-log"（ゲート記録）を保存するか
  function commit(parts) {
    if (parts.state) DG.store.save();
    if (parts.log) DG.store.saveLog();
  }

  // 日が変わっていたら、今日のポイント・正解数を 0 に戻す。戻したら true
  function resetTodayIfNeeded(now) {
    if (!R.isNewDay(DG.state.pointsDate, now)) return false;
    DG.state.pointsDate = R.dayKey(now);
    DG.state.todayPoints = 0;
    DG.state.todayCount = 0;
    return true;
  }

  // ---- ユースケース：単語データを用意する ----
  // gate.js の DG.init が起動時に呼ぶ。どこから持ってくるかは DG.wordRepo（words-csv.js）に任せる
  DG.loadWords = () => DG.wordRepo.load();

  // 1回のゲートで正解が必要な数（設定の need）
  DG.need = () => DG.getSettings().need;

  // 難易度（設定の level）で絞った出題候補。絞った結果が空なら全単語を使う（空で落ちないため）
  DG.wordPool = () => {
    const level = DG.getSettings().level;
    const pool = DG.wordRepo.findByLevel(level);
    return pool.length ? pool : DG.wordRepo.findByLevel("all");
  };

  // ---- ユースケース：次の問題を出す ----
  DG.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // 復習リストの単語を6割の確率で優先し、誤答3つは同じ候補の中からランダムに選ぶ（保存はしない）
  DG.nextQuestion = () => {
    const pool = DG.wordPool();
    let w, fromReview = false;
    // 復習リストには数学（"math:<id>"）や理科・社会（"sci:…" / "soc:…"）も混ざるので、英単語（印なし）だけを見る
    const reviewWords = DG.state.review.filter(x => typeof x === "string" && !x.includes(":"));
    if (reviewWords.length && Math.random() < 0.6) {
      const en = reviewWords[Math.floor(Math.random() * reviewWords.length)];
      w = pool.find(x => x.en === en);
      if (w) fromReview = true;
    }
    w = w || pool[Math.floor(Math.random() * pool.length)];
    // 通常の抽選で選ばれても、復習リストに入っている単語は「再出題」扱い（ポイントなし）
    if (!fromReview && DG.state.review.includes(w.en)) fromReview = true;
    // 誤答は、正解と同じ意味の単語を除き、意味が重ならないように3つ選ぶ（「似ている」が2語あるなど）
    const wrong = [...new Set(DG.shuffle(pool.filter(x => x.ja !== w.ja)).map(x => x.ja))].slice(0, 3);
    // 画面側（gate.js）が使う問題の形。exEn / exJa の名前は gate.js に合わせている
    return { en: w.en, ja: w.ja, level: w.level, exEn: w.exampleEn, exJa: w.exampleJa, tip: w.tip, fromReview, choices: DG.shuffle([w.ja, ...wrong]) };
  };

  // ---- ユースケース：ゲートを始める ----
  // 最初の1回も、練習モードでやり直すときも呼ぶ。途中でやめたゲートは completed: false のまま残る
  let current = null; // 進行中のゲート記録

  DG.beginGate = (opts) => {
    const now = new Date();
    const reset = resetTodayIfNeeded(now);
    current = R.newGate(opts && opts.practice, now, opts && opts.app);
    DG.logData.gates.push(current);
    commit({ state: reset, log: true });
  };

  // ---- ユースケース：回答する ----
  // 判定して、ポイント・今日の数・復習リスト・単語の記録を更新する。画面側は返り値を見て表示を変えるだけ
  DG.answer = (q, choice, opts) => {
    const now = new Date();
    const practice = !!(opts && opts.practice);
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
    DG.state.review = R.updateReview(DG.state.review, q.en, correct);
    DG.state.words[q.en] = R.countWord(DG.state.words[q.en], correct, now);
    commit({ state: true });
    return { correct, gained };
  };

  // ---- ユースケース：合格する ----
  // 必要な数だけ正解したとき。ゲート記録を閉じて、かかった秒数を返す
  DG.finishGate = () => {
    const i = DG.logData.gates.indexOf(current); // 書き出しの取り込みなどで記録が入れ替わっていたら何もしない
    if (i < 0) { current = null; return { seconds: null }; }
    const done = R.finishGate(current, new Date());
    DG.logData.gates[i] = done;
    current = null;
    commit({ log: true });
    return { seconds: done.seconds };
  };

  // ---- ユースケース：連続日数を更新する ----
  // スキップ（SNSを開く）を押したとき。今日すでに合格していれば何もしない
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
