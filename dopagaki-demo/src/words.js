// 単語データ（B: 学習ロジック・データ）
// まずは24語を直書き。将来的に data/words.csv（100語）の読み込みに置き換える
DG.WORDS = [
  ["abandon","捨てる"],["accurate","正確な"],["achieve","達成する"],["adopt","採用する"],
  ["benefit","利益"],["consider","よく考える"],["decline","断る・減少"],["efficient","効率的な"],
  ["emphasize","強調する"],["essential","不可欠な"],["frequent","頻繁な"],["generate","生み出す"],
  ["hesitate","ためらう"],["improve","改善する"],["influence","影響"],["maintain","維持する"],
  ["negotiate","交渉する"],["obtain","得る"],["perform","実行する"],["require","必要とする"],
  ["reveal","明らかにする"],["significant","重要な"],["sustain","持続させる"],["tend","傾向がある"]
];
DG.NEED = 3; // 1回のゲートで解く問題数
