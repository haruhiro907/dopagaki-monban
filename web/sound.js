// ドパガキ門番：効果音（正解・不正解・合格・ボタン・門を開く。全ページ共通）
// 音源ファイルは使わず、Web Audio API の矩形波でドット絵らしいピコピコ音を合成する。
// ON/OFF は "dg-settings" の sound（true | false。初期値はON）。
// 設定の読み書きそのものは storage.js（DG.loadSettings / DG.saveSettings）が受け持ち、
// ここは鳴らす直前に保存値を見て判定するだけ（設定を変えたらすぐ反映される）。
// gate.js 等が window.DG を作り直すため DG には置かず、window.DGSound に置く（theme.js と同じ）。
(function () {
  var ctx = null;
  var master = null;

  function enabled() {
    try {
      var s = JSON.parse(localStorage.getItem("dg-settings") || "{}");
      return !s || s.sound !== false; // 明示的に false のときだけOFF（初期値はON）
    } catch (e) {
      return true;
    }
  }

  // AudioContext はユーザー操作（タップ）の流れの中で作る／再開する（iOS対策）。
  // 作れない環境では null を返し、音なしで続ける（エラーで止めない）。
  function ensureCtx() {
    try {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5; // 全体の音量（控えめに）
        master.connect(ctx.destination);
      }
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    } catch (e) {
      return null;
    }
  }

  // 矩形波1音。startAt 秒後から dur 秒鳴らす。終わりは短く減衰させてプチッというノイズを防ぐ
  function tone(freq, startAt, dur, vol) {
    var t = ctx.currentTime + startAt;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // notes: [[周波数, 開始秒, 長さ秒], ...]
  function play(notes, vol) {
    if (!enabled()) return;
    if (!ensureCtx()) return;
    try {
      notes.forEach(function (n) { tone(n[0], n[1], n[2], vol); });
    } catch (e) { /* 鳴らせなくても画面の流れは止めない */ }
  }

  window.DGSound = {
    enabled: enabled,
    // 正解：ピロン（高めの2音が上がる）
    correct: function () {
      play([[1318.5, 0, 0.08], [1760, 0.07, 0.16]], 0.12);
    },
    // 不正解：ブブー（低めの2音が下がる）
    wrong: function () {
      play([[220, 0, 0.14], [174.6, 0.13, 0.22]], 0.1);
    },
    // 合格：ファンファーレ風（ド・ミ・ソ・ドと上がって最後を伸ばす）
    pass: function () {
      play([
        [523.3, 0, 0.1], [659.3, 0.09, 0.1], [784, 0.18, 0.1],
        [1046.5, 0.27, 0.32], [1318.5, 0.27, 0.32]
      ], 0.11);
    },
    // ボタン：短いピコッ（設定・次へ・チュートリアル等の操作音）
    tap: function () {
      play([[987.8, 0, 0.06]], 0.08);
    },
    // 門を開く：少し長めの上昇音（ソ・ド・ミ・ソと上がって門が開く感じ）
    gateOpen: function () {
      play([
        [392, 0, 0.1], [523.3, 0.09, 0.1], [659.3, 0.18, 0.1],
        [784, 0.27, 0.28]
      ], 0.11);
    }
  };

  // 最初のタップで AudioContext を温めておく（合格音は正解タップの1.5秒後に鳴るため）
  document.addEventListener("pointerdown", function () {
    if (enabled()) ensureCtx();
  }, { passive: true });
})();
