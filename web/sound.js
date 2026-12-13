// ドパガキ門番：効果音とBGM（全ページ共通）
// 音源ファイルは使わず、Web Audio API の矩形波でドット絵らしいピコピコ音を合成する。
// ON/OFF は "dg-settings" の sound（true | false。初期値はON）。BGMも同じ設定に連動する。
// 設定の読み書きそのものは storage.js（DG.loadSettings / DG.saveSettings）が受け持ち、
// ここは鳴らす直前に保存値を見て判定するだけ（設定を変えたらすぐ反映される）。
// BGMはページ読み込み直後から開始を試みる。ブラウザの自動再生制限で
// AudioContext が suspended のままの場合は、最初のあらゆる操作
// （タップ・クリック・キー・スクロール等）で即再開する。
// BGMの曲種は script タグの data-bgm（"home" | "gate"）で指定する。
// gate.js 等が window.DG を作り直すため DG には置かず、window.DGSound に置く（theme.js と同じ）。
(function () {
  var ctx = null;
  var master = null;
  var bgmKind = (document.currentScript && document.currentScript.dataset)
    ? document.currentScript.dataset.bgm : null;

  function enabled() {
    try {
      var s = JSON.parse(localStorage.getItem("dg-settings") || "{}");
      return !s || s.sound !== false; // 明示的に false のときだけOFF（初期値はON）
    } catch (e) {
      return true;
    }
  }

  // AudioContext は読み込み直後から作って再開を試みる。自動再生制限のある
  // ブラウザでは suspended のままになるが、エラーにはせず、最初の操作で再開する。
  // 作れない環境では null を返し、音なしで続ける（エラーで止めない）。
  // attemptResume=false のときは再開を試みない（定期チェックから制限中に
  // resume() を連打してコンソール警告を量産しないため。再開は読み込み時と操作時だけ）。
  function ensureCtx(attemptResume) {
    try {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5; // 全体の音量（控えめに）
        master.connect(ctx.destination);
      }
      if (attemptResume !== false && ctx.state !== "running") {
        // resume() は制限下では reject されることがある。握りつぶして次の操作で再試行する
        var p = ctx.resume();
        if (p && p.catch) p.catch(function () { /* 自動再生制限中。操作時に再開する */ });
      }
      return ctx;
    } catch (e) {
      return null;
    }
  }

  // 1音。type は "square"（メロディ・効果音）か "sine"（ベース）。
  // at は AudioContext の絶対時刻。終わりは短く減衰させてプチッというノイズを防ぐ。
  // 戻り値は oscillator（BGM停止時に止めるため）。
  function noteAt(freq, at, dur, vol, type) {
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || "square";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(at);
    osc.stop(at + dur + 0.02);
    return osc;
  }

  // notes: [[周波数, 開始秒（相対）, 長さ秒], ...]
  function play(notes, vol) {
    if (!enabled()) return;
    if (!ensureCtx()) return;
    try {
      var base = ctx.currentTime;
      notes.forEach(function (n) { noteAt(n[0], base + n[1], n[2], vol); });
    } catch (e) { /* 鳴らせなくても画面の流れは止めない */ }
  }

  // ---- BGM ----
  // 4小節ループ。各小節は root（ベース）と mel（1拍ずつ4音のメロディ）。
  // ベースは小節頭でルートを2拍、3拍目で5度を2拍。
  var BGM = {
    // ホーム：少し高めで軽快
    home: {
      beat: 0.38,
      bars: [
        { root: 293.66, mel: [587.33, 739.99, 880, 739.99] },
        { root: 246.94, mel: [493.88, 587.33, 739.99, 587.33] },
        { root: 196, mel: [392, 493.88, 587.33, 493.88] },
        { root: 220, mel: [440, 554.37, 659.25, 554.37] }
      ]
    },
    // 門：行進風
    gate: {
      beat: 0.34,
      bars: [
        { root: 130.81, mel: [523.25, 523.25, 587.33, 523.25] },
        { root: 130.81, mel: [523.25, 523.25, 659.25, 587.33] },
        { root: 110, mel: [440, 440, 523.25, 440] },
        { root: 98, mel: [392, 392, 493.88, 587.33] }
      ]
    }
  };
  var bgmTrack = BGM[bgmKind] || null;
  var bgmHalted = false;  // 合格後は止める（練習モード再開で解除）
  var bgmPlaying = false;
  var bgmStep = 0;        // 0..15（4小節×4拍）
  var bgmNextAt = 0;      // 次の拍の絶対時刻
  var bgmNodes = [];      // 鳴っている／予約済みの oscillator（停止用）

  function bgmShouldPlay() {
    return !!bgmTrack && !bgmHalted && enabled() && !document.hidden;
  }

  function bgmScheduleStep(step, at) {
    var bar = bgmTrack.bars[Math.floor(step / 4)];
    var beatInBar = step % 4;
    var mel = bar.mel[beatInBar];
    if (mel) bgmNodes.push(noteAt(mel, at, bgmTrack.beat * 0.92, 0.04));
    if (beatInBar === 0) bgmNodes.push(noteAt(bar.root, at, bgmTrack.beat * 2, 0.07, "sine"));
    if (beatInBar === 2) bgmNodes.push(noteAt(bar.root * 1.5, at, bgmTrack.beat * 2, 0.05, "sine"));
  }

  function bgmStopNodes() {
    bgmNodes.forEach(function (osc) { try { osc.stop(); } catch (e) { /* 終了済み */ } });
    bgmNodes = [];
  }

  // 定期チェック：鳴らすべき状態なら先読み予約し、そうでなければ止める。
  // 設定ON/OFF・タブ表示・合格／再開のどれが変わっても、ここで追随する（重ならない）。
  function bgmTick() {
    if (!bgmTrack) return;
    if (!bgmShouldPlay()) {
      if (bgmPlaying) { bgmPlaying = false; bgmStopNodes(); }
      return;
    }
    if (!ensureCtx(false)) return;
    // 自動再生制限でまだ鳴らせない間は音を予約しない（再開時にまとめて鳴るのを防ぐ）。
    // 再開は読み込み時・操作時に試み、running になった次のチェックで頭から始まる。
    if (ctx.state !== "running") {
      if (bgmPlaying) { bgmPlaying = false; bgmStopNodes(); }
      return;
    }
    try {
      if (!bgmPlaying) {
        bgmPlaying = true;
        bgmStep = 0;
        bgmNextAt = ctx.currentTime + 0.05;
      }
      // 予約が過去に取り残されていたら現在時刻に寄せる（復帰直後など）
      if (bgmNextAt < ctx.currentTime) bgmNextAt = ctx.currentTime + 0.05;
      while (bgmNextAt < ctx.currentTime + 0.3) {
        bgmScheduleStep(bgmStep, bgmNextAt);
        bgmStep = (bgmStep + 1) % 16;
        bgmNextAt += bgmTrack.beat;
      }
      // 終わった oscillator を掃除する
      if (bgmNodes.length > 40) bgmNodes = bgmNodes.slice(-20);
    } catch (e) { /* 鳴らせなくても画面の流れは止めない */ }
  }
  if (bgmTrack) setInterval(bgmTick, 120);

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
    // 合格：門BGMを止めてファンファーレ（タタタッと刻んで上がる）
    pass: function () {
      bgmHalted = true;
      if (bgmPlaying) { bgmPlaying = false; bgmStopNodes(); }
      play([
        [523.25, 0, 0.12], [523.25, 0.12, 0.12], [523.25, 0.24, 0.12],
        [659.25, 0.36, 0.24], [784, 0.6, 0.24], [1046.5, 0.84, 0.7]
      ], 0.11);
    },
    // 練習モード等の再開時に門BGMを戻す
    bgmResume: function () {
      bgmHalted = false;
      bgmTick();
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

  // BGM開始を試みる。設定OFFのときは何もしない（AudioContextも作らない）。
  // 自動再生制限で鳴らせなくてもエラーにはならず、最初の操作で再開される。
  var lastScrollTryAt = 0;
  function tryStartBgm(ev) {
    if (!bgmTrack || !enabled()) return;
    if (ctx && ctx.state === "running" && bgmPlaying) return; // 既に鳴っている
    // スクロール系は連続発火するので間引く（タップ・キー等は即試みる）
    if (ev && (ev.type === "scroll" || ev.type === "wheel")) {
      var now = Date.now();
      if (now - lastScrollTryAt < 300) return;
      lastScrollTryAt = now;
    }
    if (!ensureCtx(false)) return;
    if (ctx.state === "running") { bgmTick(); return; }
    try {
      // resume() の完了が非同期なブラウザでも、鳴らせるようになったらすぐ始める
      var p = ctx.resume();
      if (p && p.then) p.then(bgmTick, function () { /* 制限中。次の操作で再開する */ });
      else bgmTick();
    } catch (e) { /* 鳴らせなくても画面の流れは止めない */ }
  }

  // ページ読み込み直後からBGM開始を試みる（タップなしで流す）。
  // 制限で止まっていた場合は、最初のあらゆる操作で即再開する。
  // 一度鳴り始めた後も、割り込み等で止まったら次の操作で戻れるよう聞き続ける
  // （鳴っている間はすぐ戻るので負担はない）。
  tryStartBgm();
  window.addEventListener("load", tryStartBgm);
  window.addEventListener("pageshow", tryStartBgm);
  ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "click",
   "keydown", "keyup", "wheel", "scroll"].forEach(function (type) {
    window.addEventListener(type, tryStartBgm, { passive: true, capture: true });
  });

  // タブ非表示で止め、戻ったら再開する
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) bgmTick();
    else tryStartBgm();
  });
})();
