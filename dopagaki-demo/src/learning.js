// 出題・判定まわりのロジック（B: 学習ロジック・データ）
DG.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

DG.nextQuestion = () => {
  // 間違えた単語を優先して出し直す（簡易な間隔反復）
  let w;
  if (DG.state.review.length && Math.random() < 0.6) {
    const en = DG.state.review[Math.floor(Math.random() * DG.state.review.length)];
    w = DG.WORDS.find(x => x[0] === en);
  }
  w = w || DG.WORDS[Math.floor(Math.random() * DG.WORDS.length)];
  const wrong = DG.shuffle(DG.WORDS.filter(x => x[0] !== w[0])).slice(0, 3).map(x => x[1]);
  return { en: w[0], ja: w[1], choices: DG.shuffle([w[1], ...wrong]) };
};
