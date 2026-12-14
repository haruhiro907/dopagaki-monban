// 出題・判定まわりのロジック（B: 学習ロジック・データ）
DG.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

DG.nextQuestion = () => {
  const pool = DG.wordPool();
  // 間違えた単語を優先して出し直す（簡易な間隔反復）
  let w;
  if (DG.state.review.length && Math.random() < 0.6) {
    const en = DG.state.review[Math.floor(Math.random() * DG.state.review.length)];
    w = pool.find(x => x.en === en);
  }
  w = w || pool[Math.floor(Math.random() * pool.length)];
  const wrong = DG.shuffle(pool.filter(x => x.en !== w.en)).slice(0, 3).map(x => x.ja);
  return { en: w.en, ja: w.ja, exEn: w.exEn, exJa: w.exJa, tip: w.tip, choices: DG.shuffle([w.ja, ...wrong]) };
};
