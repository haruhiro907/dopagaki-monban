// ドパガキ門番：アプリのルール（B: 学習ロジック・データ）
//
// 【このファイルは2か所に同じものを置いている】web/domain.js と dopagaki-demo/src/domain.js
//   中身はまったく同じ（拡張は dopagaki-demo フォルダの外のファイルを読めないため、コピーしている）。
//   直すときは両方を同じように直すこと。環境によって違うのは storage.js（保存先）だけ。
//
// 保存の方法（localStorage か DB か）や画面とは関係のない「このアプリの決まりごと」だけを置く。
// ここの関数は、受け取った値から結果を返すだけ。DG.state を書き換えない・保存しない・画面にさわらない。
// 時刻も引数で受け取る（テストで日付を自由に変えられるように）。
//
// 【読み込み順】domain.js → storage.js → words-csv.js → learning.js（Web版は gate.js の後、拡張は record.js などより前）
//   DG.dayKey / DG.today もここで定義する（日付のルールをここ1か所にまとめる。2026-12-03 #7）。
(function () {
  const DG = window.DG = window.DG || {};

  const POINTS_PER_CORRECT = 10;
  const DAY_START_HOUR = 4; // 1日の区切りは朝4時（夜更かし層向け。チーム決定）

  const R = DG.rules = {
    POINTS_PER_CORRECT,

    // ---- 日付 ----
    // その時刻が「何日」に入るか（"YYYY-MM-DD"）。朝4時より前は前の日として数える
    dayKey(date) {
      const t = new Date((date || new Date()).getTime() - DAY_START_HOUR * 3600e3);
      const p = n => String(n).padStart(2, "0");
      return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
    },
    // その時刻から見た「昨日」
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

    // 今日のポイント・正解数を 0 に戻す必要があるか（最後に数えた日が今日でなければ戻す）
    isNewDay(pointsDate, now) {
      return pointsDate !== R.dayKey(now);
    },

    // ---- 判定とポイント ----
    isCorrect(question, choice) {
      return choice === question.ja;
    },
    // 正解1問 10pt。ただし、復習中の単語（間違えたことがある単語）の正解と、練習モードの正解は 0pt
    pointsFor(correct, fromReview, practice) {
      return correct && !fromReview && !practice ? POINTS_PER_CORRECT : 0;
    },

    // ---- 復習リスト ----
    // 間違えたら入れる、正解したら外す（新しい配列を返す）
    updateReview(review, word, correct) {
      if (correct) return review.filter(x => x !== word);
      return review.includes(word) ? review.slice() : review.concat(word);
    },

    // ---- 単語ごとの記録（2026-12-03 #4） ----
    // { correct, wrong, lastShownAt } を1回分進めたものを返す。lastShownAt は最後に答えた時刻
    countWord(stat, correct, now) {
      const s = stat || { correct: 0, wrong: 0, lastShownAt: "" };
      return {
        correct: s.correct + (correct ? 1 : 0),
        wrong: s.wrong + (correct ? 0 : 1),
        lastShownAt: (now || new Date()).toISOString()
      };
    },

    // ---- ゲート1回分の記録（2026-12-03 #5） ----
    // app はどのSNSの門か（"youtube" / "instagram" / "tiktok"。2026-12-13 追加）
    newGate(practice, now, app) {
      const t = now || new Date();
      return { startedAt: t.toISOString(), finishedAt: "", seconds: null, day: R.dayKey(t), practice: !!practice, completed: false, app: app || "" };
    },
    // 合格で閉じる。かかった秒数は小数1桁。門を開いたまま放置した場合に備え、1回5分（300秒）で打ち切る
    finishGate(gate, now) {
      const t = now || new Date();
      const raw = Math.round((t.getTime() - Date.parse(gate.startedAt)) / 100) / 10;
      const seconds = Math.min(300, Math.max(0, raw));
      return Object.assign({}, gate, { finishedAt: t.toISOString(), seconds, completed: true });
    }
  };

  // 画面側（gate.js）が使っている名前でも同じルールを使えるようにする
  DG.dayKey = (d) => R.dayKey(d);
  DG.today = () => R.dayKey();
})();
