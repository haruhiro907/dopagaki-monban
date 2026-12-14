// ドパガキ門番：アプリのルール（B: 学習ロジック・データ）
//
// 【このファイルは2か所に同じものを置く予定】web/domain.js と dopagaki-demo/src/domain.js
//   拡張は dopagaki-demo フォルダの外のファイルを読めないため、コピーを置く。直すときは両方を同じように直すこと。
//   （2026-12-13：教科を問わない形に書き直したのは Web だけ。拡張のコピーはまだ古い版）
//
// 保存の方法（localStorage か DB か）や画面とは関係のない「このアプリの決まりごと」だけを置く。
// ここの関数は、受け取った値から結果を返すだけ。記録を書き換えない・保存しない・画面にさわらない。
// 時刻や乱数も引数で受け取れる（テストで自由に変えられるように）。
//
// ---- 問題の形（どの教科でも同じ） ----
// {
//   gate: "youtube",          // どのゲートの問題か（"youtube" / "instagram" / "tiktok"）
//   key: "accurate",          // 問題のID。記録と復習リストで使う。英単語は単語そのもの、
//                             //   数学は "math:<id>"、理科は "sci:<id>"、社会は "soc:<id>"
//   subject: "english",       // "english" / "math" / "science" / "social"
//   level: 3,                 // 1 / 3 / 5
//   unit: "",                 // 分野（数学・理科・社会）
//   prompt: "accurate",       // 問題文（英単語なら単語）
//   answer: "正確な",         // 正解の選択肢の文字
//   choices: ["…", "…", "…", "…"],  // 4択（正解を含む。並びはばらばら）
//   explanation: "",          // 解説（数学・理科・社会）
//   exampleEn: "", exampleJa: "", tip: "",  // 例文と豆知識（英単語）
//   fromReview: false         // 復習リストに入っている問題か（正解しても 0pt）
// }
(function () {
  const DG = window.DG = window.DG || {};

  const POINTS_PER_CORRECT = 10;
  const DAY_START_HOUR = 4;  // 1日の区切りは朝4時（夜更かし層向け。2026-12-03 #7）
  const REVIEW_RATE = 0.6;   // 復習リストの問題を優先して出す割合
  const RECENT_MINUTES = 10; // 残りの4割で、直前に出した問題を後回しにする時間
  const PICK_FROM = 5;       // 残りの4割で、優先順の上から何問の中から選ぶか（毎回同じ問題にならないように）

  const R = DG.rules = {
    POINTS_PER_CORRECT,
    REVIEW_RATE,
    RECENT_MINUTES,
    PICK_FROM,

    // ---- 日付 ----
    // その時刻が「何日」に入るか（"YYYY-MM-DD"）。端末の時刻（日本時間）で、朝4時より前は前の日
    dayKey(date) {
      const t = new Date((date || new Date()).getTime() - DAY_START_HOUR * 3600e3);
      const p = n => String(n).padStart(2, "0");
      return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
    },
    yesterdayKey(date) {
      return R.dayKey(new Date((date || new Date()).getTime() - 864e5));
    },

    // ---- 連続日数 ----
    // その日の最初の合格で +1。前の合格が昨日なら続き、空いていたら 1 から。今日すでに合格していれば変えない
    nextStreak(streak, lastDate, now) {
      const today = R.dayKey(now);
      if (lastDate === today) return { streak, lastDate, increased: false };
      const next = lastDate === R.yesterdayKey(now) ? streak + 1 : 1;
      return { streak: next, lastDate: today, increased: true };
    },
    // 今日のポイント・正解数を 0 に戻す必要があるか
    isNewDay(pointsDate, now) {
      return pointsDate !== R.dayKey(now);
    },

    // ---- 出題 ----
    // 出題候補（pool）から1問選ぶ。問題がなければ null
    //   6割（REVIEW_RATE）: 復習リストの問題（reviewKeys のうち pool にあるもの）から選ぶ
    //   残りの4割、または復習リストが空のとき: 問題ごとの記録（stats）を使って選ぶ（2026-12-03 #4）
    //     1. 復習リストの問題と、直前（RECENT_MINUTES 以内）に出した問題は外す（外すと何も残らないなら外さない）
    //     2. 苦手な問題（間違い＋わからない が 正解 より多い）を先に、その差が大きい順
    //     3. それ以外は、しばらく出ていない順（一度も出ていない問題がいちばん先）
    //     4. 並べた上から PICK_FROM 問の中からランダムに1問（同じ順位どうしの並びもランダム）
    //   stats: { key: { correct, wrong, gaveUp, lastShownAt } }。なければ全部「まだ出ていない」として扱う
    pickItem(pool, reviewKeys, random, stats, now) {
      const rnd = random || Math.random;
      if (!pool.length) return null;
      const inReview = new Set(reviewKeys);
      const reviewItems = pool.filter(x => inReview.has(x.key));
      const item = reviewItems.length && rnd() < REVIEW_RATE
        ? reviewItems[Math.floor(rnd() * reviewItems.length)]
        : R.pickByStats(pool, inReview, rnd, stats || {}, now || new Date());
      return { item, fromReview: inReview.has(item.key) };
    },

    // 苦手の度合い（0 より大きければ苦手）
    weakness(stat) {
      if (!stat) return 0;
      return (stat.wrong || 0) + (stat.gaveUp || 0) - (stat.correct || 0);
    },

    pickByStats(pool, inReview, rnd, stats, now) {
      const recent = new Date(now.getTime() - RECENT_MINUTES * 60e3).toISOString();
      const notReview = pool.filter(x => !inReview.has(x.key));
      let cand = notReview.length ? notReview : pool;
      const notRecent = cand.filter(x => !((stats[x.key] || {}).lastShownAt > recent));
      if (notRecent.length) cand = notRecent;
      // 同じ順位どうしの並びをばらばらにしてから並べる（sort は同じ順位の並びを変えない）
      cand = cand.map(x => ({ x, r: rnd() })).sort((a, b) => a.r - b.r).map(o => o.x);
      const w = x => Math.max(0, R.weakness(stats[x.key]));
      const last = x => (stats[x.key] || {}).lastShownAt || "";
      cand.sort((a, b) => (w(b) - w(a)) || (last(a) < last(b) ? -1 : last(a) > last(b) ? 1 : 0));
      const top = cand.slice(0, PICK_FROM);
      return top[Math.floor(rnd() * top.length)];
    },


    // ---- 判定とポイント ----
    isCorrect(question, choice) {
      return choice === question.answer;
    },
    // 正解1問 10pt。ただし、復習リストの問題の正解と、練習モード（合格後のやり直し）の正解は 0pt
    pointsFor(correct, fromReview, practice) {
      return correct && !fromReview && !practice ? POINTS_PER_CORRECT : 0;
    },

    // ---- 復習リストとハート ----
    // 復習リストは1つだけ（間違えた問題と、ハートを付けた問題が同じリストに入る）。新しい配列を返す
    //   不正解           → 入れる
    //   正解             → 外す。ただし、その問題を表示している間にハートを付けていたら外さない（「あとで復習」の意思を尊重）
    updateReview(review, key, correct, hearted) {
      if (!correct) return R.addReview(review, key);
      return hearted ? review.slice() : review.filter(x => x !== key);
    },
    addReview(review, key) {
      return review.includes(key) ? review.slice() : review.concat(key);
    },
    // ハートを押したとき：入っていれば外し、入っていなければ入れる
    toggleReview(review, key) {
      return review.includes(key)
        ? { review: review.filter(x => x !== key), inReview: false }
        : { review: review.concat(key), inReview: true };
    },
    // 「わからない（答えを見る）」：復習リストに入れる。正解・不正解には数えない
    giveUpReview(review, key) {
      return R.addReview(review, key);
    },

    // ---- 問題ごとの記録（2026-12-03 #4） ----
    // result は "correct" / "wrong" / "gaveUp"。{ correct, wrong, gaveUp, lastShownAt } を1回分進めたものを返す
    countItem(stat, result, now) {
      const s = stat || { correct: 0, wrong: 0, gaveUp: 0, lastShownAt: "" };
      return {
        correct: (s.correct || 0) + (result === "correct" ? 1 : 0),
        wrong: (s.wrong || 0) + (result === "wrong" ? 1 : 0),
        gaveUp: (s.gaveUp || 0) + (result === "gaveUp" ? 1 : 0),
        lastShownAt: (now || new Date()).toISOString()
      };
    },

    // ---- ゲート1回分の記録（2026-12-03 #5） ----
    newGate(gate, practice, now) {
      const t = now || new Date();
      return { gate, startedAt: t.toISOString(), finishedAt: "", seconds: null, day: R.dayKey(t), practice: !!practice, completed: false };
    },
    // 合格で閉じる。かかった秒数は小数1桁。放置で膨らまないよう1回5分（300秒）で打ち切る
    finishGate(record, now) {
      const t = now || new Date();
      const seconds = Math.min(300, Math.round((t.getTime() - Date.parse(record.startedAt)) / 100) / 10);
      return Object.assign({}, record, { finishedAt: t.toISOString(), seconds, completed: true });
    }
  };

  // 画面側（gate.js）が使っている名前でも同じルールを使えるようにする
  DG.dayKey = (d) => R.dayKey(d);
  DG.today = () => R.dayKey();
})();
