/* 和平单词 · FCE 吃鸡版  (vanilla JS, 无依赖)
   学单词 → 团队竞技 → 经典排位 → 舔空投 → 零花钱 */
(function () {
  'use strict';

  var PW = window.PW;
  var MAPS = PW.maps;
  var UNITS = [];
  var BY_ID = {};
  var WORD_BY_ID = {};
  MAPS.forEach(function (m) {
    m.units.forEach(function (u) {
      u.map = m;
      UNITS.push(u);
      BY_ID[u.id] = u;
      u.words.forEach(function (w) { WORD_BY_ID[w.id] = w; });
    });
  });
  var TOTAL = PW.total;
  var KEY = 'peaceword.v1';
  var REWARD_EVERY = 5;   // 每 N 个战区吃鸡 → 一张券
  var REWARD_AMT = 5;     // 券面额（元）

  // ------------------------------------------------------------------ 工具
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function fmtTime(t) {
    var d = new Date(t), p = pad2;
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtNum(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  // ------------------------------------------------------------------ 存档
  function defaults() {
    return {
      name: '珈恒', rp: 0, coins: 0,
      prog: {}, wrong: {}, days: {}, badges: {}, flags: {},
      tickets: [], goal: null, reads: {}, team: {},
      rate: 1, sfx: true, music: true, pin: '8888', best: {}, supplies: [], gdif: 2, games: {}, cur: ''
    };
  }
  var S;
  function load() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (o && typeof o === 'object') {
        var d = defaults();
        for (var k in d) if (o[k] === undefined) o[k] = d[k];
        return o;
      }
    } catch (e) {}
    return defaults();
  }
  S = load();
  // THINK 进度：默认「正在学」= THINK 3 Unit 1（可在单元页的「📍 设为在学」改）
  if (!S.cur || !BY_ID[S.cur]) S.cur = BY_ID['t3u1'] ? 't3u1' : UNITS[0].id;
  // 老存档兼容：已吃鸡但还没开的战区 → 补一个空投箱
  (function migrateSupplies() {
    S.supplies = S.supplies || [];
    var have = {};
    S.supplies.forEach(function (x) { have[x.unitId] = 1; });
    UNITS.forEach(function (u) {
      var pr = S.prog && S.prog[u.id];
      if (pr && pr.pass && !pr.rewarded && !have[u.id]) {
        S.supplies.push({ id: 'sp-m' + u.no, unitId: u.id, unitNo: u.no, unitName: u.name, coupon: !!pr.coupon && !pr.couponPaid, t: Date.now() });
      }
    });
  })();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

  function prog(u) {
    var k = u.id;
    if (!S.prog[k]) S.prog[k] = { learned: 0, pass: false, stars: 0, best: 0, tries: 0, rewarded: false };
    return S.prog[k];
  }
  function passedCount() { var n = 0; UNITS.forEach(function (u) { if (S.prog[u.id] && S.prog[u.id].pass) n++; }); return n; }
  function learnedTotal() { var n = 0; UNITS.forEach(function (u) { var p = S.prog[u.id]; if (p) n += Math.min(p.learned || 0, u.words.length); }); return n; }
  function totalStars() { var n = 0; UNITS.forEach(function (u) { var p = S.prog[u.id]; if (p) n += p.stars || 0; }); return n; }
  function UL(m) { return (m && m.ulab) || '战区'; }
  function curUnit() { return BY_ID[S.cur] || null; }
  // 从「正在学」的单元开始往后找第一个没吃鸡的；到结尾再从头找
  function nextUnit() {
    var ci = 0;
    for (var i = 0; i < UNITS.length; i++) if (UNITS[i].id === S.cur) { ci = i; break; }
    for (var k = 0; k < UNITS.length; k++) {
      var u = UNITS[(ci + k) % UNITS.length];
      var p = S.prog[u.id];
      if (!p || !p.pass) return u;
    }
    return null;
  }
  function nextAfter(u) { var i = UNITS.indexOf(u); return i >= 0 && i + 1 < UNITS.length ? UNITS[i + 1] : null; }
  function accuracy() {
    var t = 0, c = 0;
    Object.keys(S.days).forEach(function (k) { t += S.days[k].t || 0; c += S.days[k].c || 0; });
    return t ? Math.round(c / t * 100) : 0;
  }
  function balance() { var n = 0; S.tickets.forEach(function (t) { if (t.status === 'paid') n += t.amt || 0; }); return n; }
  function pendingTickets() { return S.tickets.filter(function (t) { return t.status === 'pending'; }); }

  // ------------------------------------------------------------------ 打卡 / 错词
  function logDay(words, quizzes) {
    var k = dayKey();
    if (!S.days[k]) S.days[k] = { w: 0, q: 0, t: 0, c: 0 };
    S.days[k].w = (S.days[k].w || 0) + (words || 0);
    S.days[k].q = (S.days[k].q || 0) + (quizzes || 0);
    save();
  }
  function todayWords() { var t = S.days[dayKey()]; return t ? (t.w || 0) : 0; }
  function streak() {
    var n = 0, d = new Date();
    if (!S.days[dayKey(d)]) d.setDate(d.getDate() - 1);
    while (S.days[dayKey(d)] && n < 400) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function addWrong(uid, w) {
    if (!w) return;
    var k = w.id;
    if (!S.wrong[k]) S.wrong[k] = { c: 0, u: uid };
    S.wrong[k].c++;
    save();
  }
  function hitWrong(w) {
    if (!w) return;
    var k = w.id;
    if (S.wrong[k]) { S.wrong[k].c--; if (S.wrong[k].c <= 0) delete S.wrong[k]; save(); }
  }
  function wrongList() {
    var out = [];
    Object.keys(S.wrong).forEach(function (k) {
      var rec = S.wrong[k], w = WORD_BY_ID[k];
      if (!w) return;
      var u = BY_ID[rec.u] || null;
      if (!u) { u = null; for (var i = 0; i < UNITS.length; i++) if (UNITS[i].words.indexOf(w) >= 0) { u = UNITS[i]; break; } }
      if (u) out.push({ w: w, u: u, c: rec.c });
    });
    out.sort(function (x, y) { return y.c - x.c; });
    return out;
  }
  function wrongCount() { return Object.keys(S.wrong).length; }

  // ------------------------------------------------------------------ 段位
  var TIERS = [
    { n: '热血青铜', e: '🥉', c: '#c08a5a' },
    { n: '不屈白银', e: '🥈', c: '#c3ccd6' },
    { n: '英勇黄金', e: '🥇', c: '#f2c14e' },
    { n: '坚韧铂金', e: '💠', c: '#6fd6d0' },
    { n: '不朽钻石', e: '💎', c: '#67b7ff' },
    { n: '荣耀皇冠', e: '👑', c: '#c58bff' },
    { n: '超级王牌', e: '🦅', c: '#ffb14d' },
    { n: '无敌战神', e: '🔱', c: '#ff6a55' }
  ];
  var ROMAN = ['V', 'IV', 'III', 'II', 'I'];
  function rankOf(rp) {
    rp = Math.max(0, rp | 0);
    var per = 300, ti = Math.min(7, Math.floor(rp / per));
    var within = Math.min(per, rp - ti * per);
    var subIdx = Math.min(4, Math.floor(within / 60));
    if (ti === 7) subIdx = 4;
    var T = TIERS[ti];
    var sub = ti <= 5 ? ROMAN[subIdx] : (ti === 6 ? '★' + (subIdx + 1) : '');
    return {
      ti: ti, subIdx: subIdx, pos: ti * 5 + subIdx,
      n: T.n, e: T.e, c: T.c, sub: sub,
      pct: ti === 7 ? 100 : Math.round(within / per * 100),
      nextAt: ti === 7 ? 2400 : (ti + 1) * per
    };
  }
  function rankLabel(r) { return r.n + (r.sub ? ' ' + r.sub : ''); }

  // ------------------------------------------------------------------ 成就
  var BADGES = [
    { id: 'first', icon: '🍗', name: '首次吃鸡', desc: '通过任意一个战区' },
    { id: 'perfect', icon: '💯', name: '十全十美', desc: '排位 10 题全对' },
    { id: 'streak3', icon: '🔥', name: '连续签到 3 天', desc: '连续 3 天来战场' },
    { id: 'w100', icon: '🎯', name: '百词斩', desc: '累计学过 100 个词' },
    { id: 'star30', icon: '⭐', name: '神枪手', desc: '累计拿到 30 颗星' },
    { id: 'boss', icon: '⚔️', name: '巅峰王者', desc: '巅峰赛 20 题答对 16+' },
    { id: 'rich', icon: '💰', name: '小富翁', desc: '存钱罐攒到 10 元' },
    { id: 'gold', icon: '🥇', name: '黄金战士', desc: '段位达到 英勇黄金' },
    { id: 'w1000', icon: '🏆', name: '千词王', desc: '累计学过 1000 个词' }
  ];
  function badgeById(id) { for (var i = 0; i < BADGES.length; i++) if (BADGES[i].id === id) return BADGES[i]; return null; }
  function checkBadges() {
    var got = [];
    function unlock(id) { if (!S.badges[id]) { S.badges[id] = Date.now(); got.push(id); } }
    if (passedCount() > 0) unlock('first');
    if (S.flags && S.flags.perfect) unlock('perfect');
    if (streak() >= 3) unlock('streak3');
    var lt = learnedTotal();
    if (lt >= 100) unlock('w100');
    if (lt >= 1000) unlock('w1000');
    if (totalStars() >= 30) unlock('star30');
    if (S.flags && S.flags.boss) unlock('boss');
    if (balance() >= 10) unlock('rich');
    if (rankOf(S.rp).ti >= 2) unlock('gold');
    if (got.length) save();
    return got;
  }

  // ------------------------------------------------------------------ 队友（每个战区一位）
  var TEAM = [
    { id: 'mama', name: '妈妈', img: 'img/mama.jpg',
      say: ['这一局妈妈当你的队友，咱们一起冲！', '读错了没关系，再大声读一遍。', '每天 10 分钟，毒圈都追不上你。', '单词一个一个拿下，稳！'],
      pass: ['太棒了！妈妈为你骄傲 🌟', '吃鸡啦！这一局配合得真好！'],
      fail: ['没关系，妈妈陪你再来一局。', '就差一点点，下次一定行。'] },
    { id: 'dad', name: '爸爸', img: 'img/dad.jpg',
      say: ['爸爸当你的队友，放心冲！', '遇到不会的词别慌，先听一遍读音。', '把这一战区拿下来，爸爸给你竖大拇指 👍', '每天一点，最后都是你的装备。'],
      pass: ['好样的！这一局打得漂亮 👍', '吃鸡！爸爸就知道你行。'],
      fail: ['没事，落地成盒也是经验，再来一局。', '错的词看一眼，下一局就是你的。'] },
    { id: 'yeye', name: '爷爷', img: 'img/yeye.jpg',
      say: ['单词要一个一个过，急不得。', '谁都是从不会到会的，慢慢来。', '认真读，读出声，记得牢。', '把这一战区拿下，爷爷给你点赞。'],
      pass: ['好！有出息，爷爷给你竖大拇指 👍', '干得漂亮，这一局吃得漂亮！'],
      fail: ['别急，慢慢来，爷爷相信你。', '错了不要紧，记牢就是收获。'] },
    { id: 'nainai', name: '奶奶', img: 'img/nainai.jpg',
      say: ['乖孙，读得真好听，奶奶爱听。', '慢慢读，奶奶在这儿陪着你。', '背会一个是一个，不着急。', '奶奶给你加油，你肯定行。'],
      pass: ['真棒！奶奶晚上给你做好吃的 🍲', '我的乖孙最厉害了！'],
      fail: ['没事没事，明天再来，奶奶等着你。', '累了就歇会儿，奶奶不催你。'] },
    { id: 'laolao', name: '姥姥', img: 'img/laolao.jpg',
      say: ['姥姥给你加油，一个一个来。', '读得响一点儿，姥姥听着高兴。', '学习要扎实，这一战区别落下。', '你认真的样子最好看。'],
      pass: ['真棒！姥姥喜欢你这样的劲头 🌺', '过关啦，姥姥给你鼓掌！'],
      fail: ['不要紧，姥姥陪你再学一遍。', '再来一次，姥姥相信你。'] },
    { id: 'laoye', name: '姥爷（好朋友的）', img: 'img/laoye.jpg',
      say: ['姥爷听说了，你学得很好，继续加油！', '学习不怕慢，就怕站，你已经在走了。', '每天进步一点点，就是了不起。', '背单词就像走路，一步一个脚印。'],
      pass: ['好孩子，真不简单，姥爷为你高兴 👍', '吃鸡啦，姥爷替你开心！'],
      fail: ['别气馁，姥爷看好你。', '再来一次，你可以的。'] },
    { id: 'meimei', name: '妹妹 珈妮', img: 'img/jiani.jpg',
      say: ['哥，加油！我在旁边给你喊 666！', '哥哥最厉害了，带带我！', '你背单词，我也去背，比比谁快 😝', '哥，吃鸡了记得告诉我！'],
      pass: ['哇！哥你吃鸡了！太强了吧！', '哥哥好厉害，我以后也要背 FCE！'],
      fail: ['哥别难过，下一局肯定吃鸡！', '哥哥加油，我给你加油打气 💪'] }
  ];
  function mateOf(u) {
    var base = TEAM[(u.no - 1) % TEAM.length];
    var o = (S.team || {})[base.id] || {};
    return { id: base.id, name: o.name || base.name, img: o.img || base.img, say: base.say, pass: base.pass, fail: base.fail };
  }
  function mateCard(m, kind, fixed, style) {
    var arr = kind === 'pass' ? m.pass : kind === 'fail' ? m.fail : m.say;
    var line = fixed || arr[Math.floor(Date.now() / 86400000) % arr.length];
    var ic = kind === 'pass' ? '👍' : kind === 'fail' ? '💪' : '🎧';
    return '<div class="dadcard" style="' + (style || '') + '">' +
      '<div class="dw"><img src="' + m.img + '" alt=""><span class="th">' + ic + '</span></div>' +
      '<div class="grow"><div class="t">' + esc(m.name) + ' · 你的队友</div><div class="s">' + esc(line) + '</div></div></div>';
  }
  function dadCard() {
    return '<div class="dadcard"><div class="dw"><img src="img/dad.jpg" alt="爸爸"><span class="th">👍</span></div>' +
      '<div class="grow"><div class="t">爸爸给你竖了个大拇指！</div>' +
      '<div class="s">' + esc(S.name || '珈恒') + ' 真厉害，这一局吃鸡啦 🎉</div></div></div>';
  }

  // ------------------------------------------------------------------ 朗读（有道真人发音 + 系统 TTS 兜底）
  var voices = [];
  var hasTTS = ('speechSynthesis' in window);
  function loadVoices() {
    if (!hasTTS) return;
    try { voices = speechSynthesis.getVoices().filter(function (v) { return /^en/i.test(v.lang); }); } catch (e) { voices = []; }
  }
  loadVoices();
  if (hasTTS) { speechSynthesis.onvoiceschanged = loadVoices; }

  var SAY = { el: null, seq: 0 };
  function sayUrl(text) { return 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(text) + '&type=2'; }
  function sayEl() {
    if (!SAY.el) { try { SAY.el = new Audio(); SAY.el.preload = 'auto'; } catch (e) { SAY.el = null; } }
    return SAY.el;
  }
  function ttsSpeak(text, slow, done) {
    if (!hasTTS) { if (done) done(); return; }
    var fin = false;
    function end() { if (fin) return; fin = true; if (done) setTimeout(done, 120); }
    try {
      speechSynthesis.cancel();
      loadVoices();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-GB';
      u.rate = (slow ? 0.55 : 0.88) * (S.rate || 1);
      u.pitch = 1.05;
      var v = null, i;
      for (i = 0; i < voices.length; i++) if (/en-GB/i.test(voices[i].lang)) { v = voices[i]; break; }
      if (!v) for (i = 0; i < voices.length; i++) if (/en-US/i.test(voices[i].lang)) { v = voices[i]; break; }
      if (!v && voices.length) v = voices[0];
      if (v) u.voice = v;
      u.onend = end; u.onerror = end;
      speechSynthesis.speak(u);
      setTimeout(end, Math.max(1200, text.length * 110 + 900));
    } catch (e) { end(); }
  }
  function stopSay() {
    SAY.seq++;
    try { if (SAY.el) SAY.el.pause(); } catch (e) {}
    try { if (hasTTS) speechSynthesis.cancel(); } catch (e) {}
  }
  function speak(text, slow, cb) {
    if (typeof slow === 'function') { cb = slow; slow = false; }
    if (!text) { if (cb) cb(); return; }
    stopSay();
    var seq = SAY.seq, ended = false, fell = false;
    function fin() { if (ended) return; ended = true; if (cb) setTimeout(cb, 120); }
    function fallback() { if (fell || seq !== SAY.seq) return; fell = true; ttsSpeak(text, slow, fin); }
    if (navigator.onLine !== false) {
      var a = sayEl();
      if (a) {
        var started = false;
        a.onplaying = function () { if (seq === SAY.seq) started = true; };
        a.onended = function () { if (seq === SAY.seq) fin(); };
        a.onerror = function () { if (seq !== SAY.seq) return; if (!started) fallback(); else fin(); };
        try {
          a.pause();
          a.src = sayUrl(text);
          try { a.playbackRate = slow ? 0.7 : 1; } catch (e2) {}
          var pr = a.play();
          if (pr && pr.catch) pr.catch(function () { if (!started) fallback(); });
          setTimeout(function () { if (seq === SAY.seq && !started) { try { a.pause(); } catch (e3) {} fallback(); } }, 2500);
          setTimeout(function () { if (seq === SAY.seq) fin(); }, 15000);
          return;
        } catch (e4) {}
      }
    }
    ttsSpeak(text, slow, fin);
  }
  // iOS 需要用户手势解锁语音
  document.addEventListener('pointerdown', function unlock() {
    try {
      var a = sayEl();
      if (a) { a.src = 'data:audio/mp4;base64,AAAAGGZ0eXBtcDQyAAAAAG1wNDJpc29t'; try { var p0 = a.play(); if (p0 && p0.catch) p0.catch(function () {}); } catch (e) {} }
    } catch (e) {}
    if (hasTTS) { try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0.01; u.rate = 2; speechSynthesis.speak(u); } catch (e) {} }
    document.removeEventListener('pointerdown', unlock);
  }, { once: true });

  // ------------------------------------------------------------------ 音效 + 空投 BGM（WebAudio 合成）
  var ac = null;
  function getAC() {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
    return ac;
  }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function note(freq, t, dur, type, gain, dest, slideTo) {
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain || 0.18, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || ac.destination);
    o.start(t); o.stop(t + dur + 0.03);
  }
  var NOISE = null;
  function noiseSrc() {
    if (!NOISE) {
      var n = (ac.sampleRate * 0.5) | 0; NOISE = ac.createBuffer(1, n, ac.sampleRate);
      var d = NOISE.getChannelData(0); for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    var s = ac.createBufferSource(); s.buffer = NOISE; return s;
  }
  function noise(t, dur, gain, freq, q, dest, hp) {
    var s = noiseSrc(), f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = hp ? 'highpass' : 'bandpass'; f.frequency.value = freq || 1800; if (q) f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || ac.destination);
    s.start(t); s.stop(t + dur + 0.02);
  }
  function kick(t, g, dest) {
    var o = ac.createOscillator(), gn = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    gn.gain.setValueAtTime(g || 0.5, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(gn); gn.connect(dest || ac.destination); o.start(t); o.stop(t + 0.16);
  }
  function snare(t, g, dest) { noise(t, 0.09, g || 0.2, 1900, 0.8, dest); note(220, t, 0.05, 'triangle', 0.08, dest); }
  function hat(t, g, open, dest) { noise(t, open ? 0.12 : 0.035, g || 0.05, 7500, 0.6, dest, true); }

  function sfx(kind, arg) {
    if (!S.sfx) return;
    try {
      getAC();
      var t = ac.currentTime;
      if (kind === 'ui' || kind === 'tap') { note(660, t, 0.05, 'square', 0.05); }
      else if (kind === 'ok') { note(880, t, 0.1, 'triangle', 0.15); note(1320, t + 0.07, 0.14, 'triangle', 0.13); }
      else if (kind === 'no') { note(220, t, 0.2, 'sawtooth', 0.1); note(150, t + 0.12, 0.26, 'sawtooth', 0.1); }
      else if (kind === 'kill') {
        noise(t, 0.09, 0.4, 1500, 0.7); kick(t, 0.5);
        note(180, t, 0.08, 'square', 0.12, null, 60);
        note(1250, t + 0.07, 0.06, 'triangle', 0.14);
        note(1870, t + 0.09, 0.1, 'sine', 0.11);
      }
      else if (kind === 'hurt') { note(260, t, 0.22, 'sawtooth', 0.13, null, 90); noise(t, 0.12, 0.18, 300, 0.8); }
      else if (kind === 'win') { [523, 659, 784, 1047, 1319].forEach(function (f, i) { note(f, t + i * 0.11, 0.26, 'triangle', 0.16); }); note(1568, t + 0.55, 0.5, 'sine', 0.1); hat(t + 0.55, 0.07, true); }
      else if (kind === 'rank') { [392, 523, 659, 784, 1047].forEach(function (f, i) { note(f, t + i * 0.09, 0.3, 'square', 0.07); note(f / 2, t + i * 0.09, 0.3, 'triangle', 0.12); }); }
      else if (kind === 'tick') { note(1046, t, 0.045, 'square', 0.06); }
      else if (kind === 'up') { note(720, t, 0.045, 'sine', 0.04, null, 980); }
      else if (kind === 'miss') { note(190, t, 0.06, 'sine', 0.06, null, 130); }
      else if (kind === 'tone') { var tf = [392, 523, 659, 784][arg || 0] || 523; note(tf, t, 0.22, 'triangle', 0.17); note(tf * 2, t, 0.12, 'sine', 0.05); }
      else if (kind === 'loot') {
        var sc = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21], k = Math.min(Math.max((arg || 1) - 1, 0), sc.length - 1), f = 523.25 * Math.pow(2, sc[k] / 12);
        noise(t, 0.05, 0.16, 1800, 1.0);
        note(f, t, 0.09, 'triangle', 0.18, null, f * 1.4); note(f * 2, t + 0.04, 0.16, 'sine', 0.09);
      }
    } catch (e) {}
  }
  function buzz() { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {} }

  // 空投 BGM：军队进行曲风，126 BPM，32 个八分音符循环
  var MUS = { on: false, timer: 0, step: 0, next: 0, master: null };
  var BGM_STEP = 60 / 126 / 2;
  var MUS_ROOTS = [45, 45, 41, 43];
  var MUS_MEL = [
    69, 0, 72, 0, 69, 67, 69, 0,
    64, 0, 67, 0, 64, 62, 64, 0,
    65, 0, 69, 0, 72, 72, 69, 0,
    67, 0, 71, 0, 74, 0, 71, 67
  ];
  function musStep(s, t) {
    var bar = (s / 8) | 0, k = s % 8, root = MUS_ROOTS[bar], M = MUS.master;
    if (k === 0 || k === 4) kick(t, 0.42, M);
    if (k === 2 || k === 6) snare(t, 0.13, M);
    if (k === 7) snare(t, 0.07, M);
    hat(t, k % 2 ? 0.05 : 0.028, false, M);
    if (k === 0) note(mtof(root), t, 0.22, 'triangle', 0.3, M);
    if (k === 3) note(mtof(root + 7), t, 0.12, 'triangle', 0.2, M);
    if (k === 4) note(mtof(root), t, 0.2, 'triangle', 0.26, M);
    if (k === 6) note(mtof(root + 12), t, 0.12, 'triangle', 0.2, M);
    var mn = MUS_MEL[s];
    if (mn) { note(mtof(mn), t, 0.17, 'square', 0.045, M); note(mtof(mn + 12), t, 0.1, 'triangle', 0.05, M); }
  }
  function musSchedule() {
    if (!MUS.on) return;
    try {
      var now = ac.currentTime;
      while (MUS.next < now + 0.22) { musStep(MUS.step, MUS.next); MUS.step = (MUS.step + 1) % 32; MUS.next += BGM_STEP; }
    } catch (e) {}
  }
  function musStart() {
    if (MUS.on || !S.sfx || S.music === false) return;
    try {
      getAC();
      if (!MUS.master) { MUS.master = ac.createGain(); MUS.master.gain.value = 0.0001; MUS.master.connect(ac.destination); }
      MUS.master.gain.cancelScheduledValues(ac.currentTime);
      MUS.master.gain.setValueAtTime(0.0001, ac.currentTime);
      MUS.master.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + 0.3);
      MUS.on = true; MUS.step = 0; MUS.next = ac.currentTime + 0.06;
      MUS.timer = setInterval(musSchedule, 45);
      musSchedule();
    } catch (e) {}
  }
  function musStop() {
    if (!MUS.on) return;
    MUS.on = false;
    if (MUS.timer) { clearInterval(MUS.timer); MUS.timer = 0; }
    try { MUS.master.gain.cancelScheduledValues(ac.currentTime); MUS.master.gain.setTargetAtTime(0.0001, ac.currentTime, 0.1); } catch (e) {}
  }

  // ------------------------------------------------------------------ 提示 / 特效
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 2100);
  }
  function confetti(n) {
    var colors = ['#ffc21a', '#8dc63f', '#ff7457', '#5aa9e6', '#ffffff'];
    for (var i = 0; i < (n || 40); i++) {
      (function (i) {
        var d = document.createElement('div');
        d.className = 'confetti';
        d.style.left = Math.random() * 100 + 'vw';
        d.style.background = colors[i % colors.length];
        d.style.animationDuration = (1.1 + Math.random() * 1.1) + 's';
        d.style.animationDelay = (Math.random() * 0.3) + 's';
        d.style.transform = 'rotate(' + Math.random() * 360 + 'deg)';
        document.body.appendChild(d);
        setTimeout(function () { d.remove(); }, 2700);
      })(i);
    }
  }
  function fxKill(text, sub, bad) {
    var el = document.getElementById('fx'); if (!el) return;
    var d = document.createElement('div');
    d.className = 'killpop' + (bad ? ' bad' : '');
    d.innerHTML = esc(text) + (sub ? '<small>' + esc(sub) + '</small>' : '');
    el.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 780);
  }
  function shake() {
    document.body.classList.remove('shake');
    void document.body.offsetWidth;
    document.body.classList.add('shake');
    var el = document.getElementById('fx');
    if (el) {
      var v = document.createElement('div'); v.className = 'vignette'; el.appendChild(v);
      setTimeout(function () { if (v.parentNode) v.parentNode.removeChild(v); }, 520);
    }
    setTimeout(function () { document.body.classList.remove('shake'); }, 360);
  }

  // ------------------------------------------------------------------ 递归 / 录音（跟读对比）
  var REC = { w: null, state: 'idle', url: null, stream: null, chunks: [], err: null, prev: null };
  var mediaRec = null;
  function recOpen(wid) {
    var w = WORD_BY_ID[wid]; if (!w) return;
    recStop();
    REC = { w: w, state: 'idle', url: null, stream: null, chunks: [], err: null, prev: { name: V.name, u: V.u, m: V.m, tab: V.tab } };
    V = { name: 'rec', u: V.u, m: V.m, tab: V.tab };
    render(); window.scrollTo(0, 0);
    speak(w.en);
  }
  function recClose() {
    recStop();
    if (REC.url) { try { URL.revokeObjectURL(REC.url); } catch (e) {} }
    V = REC.prev || { name: 'home', u: null, m: null, tab: 'home' };
    REC.state = 'idle'; REC.url = null;
    render();
  }
  function recStop() {
    try { if (mediaRec && mediaRec.state !== 'inactive') mediaRec.stop(); } catch (e) {}
    mediaRec = null;
    try { if (REC.stream) REC.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    REC.stream = null;
  }
  function recToggle() {
    if (REC.state === 'recording') { REC.state = 'stopping'; recStop(); render(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      REC.err = '这台设备/浏览器不支持录音（要用 https 打开才行）'; render(); return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      REC.stream = stream;
      var mime = '', cands = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
      for (var i = 0; i < cands.length; i++) if (window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(cands[i])) { mime = cands[i]; break; }
      var mr;
      try { mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
      catch (e) { REC.err = '录音启动失败：' + (e.message || e); REC.state = 'idle'; render(); return; }
      mediaRec = mr; REC.chunks = [];
      mr.ondataavailable = function (e) { if (e.data && e.data.size) REC.chunks.push(e.data); };
      mr.onstop = function () {
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        if (REC.chunks.length) {
          var blob = new Blob(REC.chunks, { type: mime || 'audio/mp4' });
          if (REC.url) { try { URL.revokeObjectURL(REC.url); } catch (e) {} }
          REC.url = URL.createObjectURL(blob);
          REC.state = 'recorded'; REC.err = null;
        } else { REC.state = 'idle'; }
        if (V.name === 'rec') render();
      };
      try { mr.start(); } catch (e) { REC.err = '录音启动失败'; render(); return; }
      REC.state = 'recording'; REC.err = null; render();
    }).catch(function (e) {
      REC.err = (e && e.name === 'NotAllowedError') ? '没拿到麦克风权限：请在浏览器设置里允许使用麦克风' : ('麦克风打不开：' + ((e && e.message) || e));
      REC.state = 'idle'; render();
    });
  }
  function recPlayMine() { if (REC.url) { try { new Audio(REC.url).play(); } catch (e) {} } }
  function recRate(kind) {
    if (!REC.w) return;
    S.reads = S.reads || {};
    var k = REC.w.id;
    if (!S.reads[k]) S.reads[k] = { good: 0, bad: 0 };
    S.reads[k][kind === 'good' ? 'good' : 'bad']++;
    save();
    toast(kind === 'good' ? '👍 像！读得真好' : '🤔 再听一遍标准，多练几次就好');
  }
  function viewRec() {
    var w = REC.w; if (!w) { V.name = 'home'; return viewHome(); }
    var recording = REC.state === 'recording';
    var has = !!(REC.url && REC.state === 'recorded');
    var rr = (S.reads || {})[w.id] || { good: 0, bad: 0 };
    return '<div class="uhead"><div class="back" data-act="recClose">←</div><div class="grow"><div class="uh-t">🎤 跟读对比</div><div class="uh-s">先听标准读音，再录自己，比一比</div></div>' + (rr.good ? '<span class="chip g">👍 ×' + rr.good + '</span>' : '') + '</div>' +
      '<div class="lcard"><span class="lcefr">跟读训练</span>' +
        '<div class="len' + (w.en.length > 12 ? ' long' : '') + '"' + (w.en.length > 20 ? ' style="font-size:23px"' : w.en.length > 16 ? ' style="font-size:26px"' : '') + '>' + esc(w.en) + '</div>' +
        '<div class="lipa">' + esc(w.ipa || '') + '</div>' +
        '<div class="lzh">' + esc(w.zh) + '</div>' +
      '</div>' +
      '<div class="card mt12">' +
        '<button class="btn" data-act="recSay">🔊 ① 听标准读音</button>' +
        '<button class="btn mt12 ' + (recording ? 'red' : 'ghost') + '" data-act="recToggle">' + (recording ? '⏺ 录音中… 点一下停' : (has ? '🎤 ② 再录一次' : '🎤 ② 读一遍，录下来')) + '</button>' +
        '<div class="row mt12"><button class="btn ghost grow" data-act="recPlay" ' + (has ? '' : 'disabled') + '>▶️ 听我的</button>' +
        '<button class="btn green grow" data-act="recCompare" ' + (has ? '' : 'disabled') + '>🔁 ③ 对比播放</button></div>' +
        (has ? '<div class="row mt12"><button class="btn sm grow" data-act="recRate" data-arg="good">😀 像！</button><button class="btn sm ghost grow" data-act="recRate" data-arg="bad">🤔 再练练</button></div>' : '') +
        (REC.err ? '<div class="small mt12" style="color:#ff8a7a">' + esc(REC.err) + '</div>' : '') +
      '</div>' +
      '<div class="center small muted mt12">录音只存在这台设备上，不会上传 · 读的时候离麦克风近一点</div>';
  }

  // ------------------------------------------------------------------ 视图状态
  var V = { name: 'home', u: null, m: null, tab: 'home' };
  var G = null;          // 学习 / 答题 / 结算 临时状态
  var DICT = { q: '' };
  var HIST = [];
  var parentOk = false, pinBuf = '';

  function tabFor(name) {
    if (name === 'map') return 'maps';
    return (name === 'home' || name === 'maps' || name === 'drops' || name === 'armory' || name === 'base') ? name : V.tab;
  }
  function nav(name, o) {
    o = o || {};
    if (!o.noHist) HIST.push({ name: V.name, u: V.u, m: V.m, tab: V.tab });
    if (HIST.length > 30) HIST.shift();
    V = { name: name, u: o.u !== undefined ? o.u : V.u, m: o.m !== undefined ? o.m : V.m, tab: tabFor(name) };
    if (V.name !== 'airdrop') musStop();
    render();
    window.scrollTo(0, 0);
  }
  function back() {
    var h = HIST.pop();
    if (h) { V = h; if (V.name !== 'airdrop') musStop(); render(); window.scrollTo(0, 0); }
    else nav('home', { noHist: true });
  }

  // ------------------------------------------------------------------ 渲染
  function render() {
    var scr = document.getElementById('screen');
    var tb = document.getElementById('tabbar');
    var html = '', showTab = true;
    switch (V.name) {
      case 'home': html = viewHome(); break;
      case 'maps': html = viewMaps(); break;
      case 'map': html = viewMap(V.m); break;
      case 'unit': html = viewUnit(); showTab = false; break;
      case 'learn': html = viewLearn(); showTab = false; break;
      case 'quiz': html = viewQuiz(); showTab = false; break;
      case 'result': html = viewResult(); showTab = false; break;
      case 'game': html = viewGame(); showTab = false; break;
      case 'drops': html = viewGames(); break;
      case 'armory': html = viewArmory(); break;
      case 'badges': html = viewBadges(); showTab = false; break;
      case 'wrong': html = viewWrong(); showTab = false; break;
      case 'base': html = viewBase(); break;
      case 'piggy': html = viewPiggy(); showTab = false; break;
      case 'settings': html = viewSettings(); showTab = false; break;
      case 'parent': html = viewParent(); showTab = false; break;
      case 'rec': html = viewRec(); showTab = false; break;
      default: html = viewHome();
    }
    scr.innerHTML = html;
    scr.classList.toggle('notab', !showTab);
    tb.classList.toggle('hidden', !showTab);
    if (showTab) tb.innerHTML = '<div class="inner">' + tabItem('home', '🏠', '大厅') + tabItem('maps', '🗺️', '地图') + tabItem('drops', '🎮', '游戏', (S.supplies || []).length) + tabItem('armory', '🎒', '军备') + tabItem('base', '🏆', '基地') + '</div>';
    if (V.name === 'armory') refreshDict();
  }
  function tabItem(id, ic, label, badge) {
    return '<button class="tab ' + (V.name === id ? 'on' : '') + '" data-act="go" data-arg="' + id + '"><span class="ic">' + ic + '</span>' + label + (badge ? '<span class="tbadge">' + badge + '</span>' : '') + '</button>';
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) musStop(); });

  // ------------------------------------------------------------------ 复用部件
  function kbox(v, label) { return '<div class="kbox"><b>' + v + '</b><span>' + label + '</span></div>'; }
  function pstat(icon, val, label) { return '<div class="pstat"><b>' + icon + ' ' + val + '</b><span>' + label + '</span></div>'; }

  function playerCardHtml() {
    var rk = rankOf(S.rp);
    return '<section class="playercard">' +
      '<div class="pc-top">' +
        '<div class="pavatar-wrap"><img class="pavatar" src="img/gege.jpg" alt=""><span class="flag">' + rk.e + '</span></div>' +
        '<div class="grow">' +
          '<div class="pname">' + esc(S.name || '珈恒') + '<span class="ptag">THINK 特种兵</span></div>' +
          '<div class="prank"><span class="rbadge" style="--rk:' + rk.c + ';color:' + rk.c + '">' + rk.e + ' ' + esc(rankLabel(rk)) + '</span>' +
            '<span class="rpnum">' + (rk.ti < 7 ? S.rp + ' / ' + rk.nextAt + ' 分' : '战神封顶') + '</span></div>' +
          '<div class="rbar bar xp"><i style="width:' + rk.pct + '%"></i></div>' +
        '</div>' +
      '</div>' +
      '<div class="pstats">' + pstat('🪙', fmtNum(S.coins), 'G 币') + pstat('🔥', streak() + ' 天', '连续签到') + pstat('📚', fmtNum(learnedTotal()), '累计学过') + '</div>' +
    '</section>';
  }

  // ------------------------------------------------------------------ 大厅
  function viewHome() {
    var pc = passedCount(), next = nextUnit(), nb = Object.keys(S.badges).length, wc = wrongCount(), pend = pendingTickets().length;
    var h = '';
    h += '<div class="topbar"><div class="brand"><div class="mark">PK</div><div class="grow"><h1>和平单词</h1><div class="sub">THINK 1-3 单元 + FCE 词库 · ' + PW.total + ' 词</div></div></div>' +
      '<button class="iconbtn" data-act="go" data-arg="settings" aria-label="设置">⚙️</button></div>';
    h += playerCardHtml();

    if (next) {
      var p = prog(next), pct = Math.round(p.learned / next.words.length * 100);
      h += '<div class="sec-title">继续战斗<span class="grow"></span><span class="act" data-act="goMap" data-arg="' + next.map.id + '">' + esc(next.map.name) + ' ›</span></div>';
      h += '<div class="warcard">' +
        '<div class="wtop"><div class="wmap-ic">' + next.map.icon + '</div><div class="grow">' +
          '<div class="wlabel">' + esc(next.map.name) + ' · 第 ' + next.no + ' ' + UL(next.map) + (next.id === S.cur ? ' · 📍 正在学' : '') + '</div>' +
          '<div class="wname">' + esc(next.name) + '<small>' + esc(next.map.en) + '</small></div>' +
        '</div></div>' +
        '<div class="wmeta"><span class="chip">' + next.words.length + ' 词</span><span class="chip">已学 ' + p.learned + '/' + next.words.length + '</span><span class="chip">今日 ' + todayWords() + ' 词</span>' +
          (p.best ? '<span class="chip o">最好 ' + p.best + '/10</span>' : '') + (supplyOf(next.id) ? '<span class="chip y">📦 空投箱' + (supplyOf(next.id).coupon ? '·含5元券' : '') + '</span>' : '') + '</div>' +
        '<div class="bar mt12"><i style="width:' + pct + '%"></i></div>' +
        '<button class="btn big" data-act="openUnit" data-arg="' + next.id + '">进入' + UL(next.map) + ' ▶</button>' +
      '</div>';
    } else {
      h += '<div class="warcard"><div class="wtop"><div class="wmap-ic">🏆</div><div class="grow"><div class="wlabel">全部战区</div><div class="wname">全图吃鸡！<small>' + UNITS.length + ' / ' + UNITS.length + '</small></div></div></div>' +
        '<div class="small muted mt8">' + PW.total + ' 个 FCE 单词全部通关，你就是无敌战神 🔱</div></div>';
    }

    var supList = supplies();
    if (supList.length) {
      var hasCp = false; supList.forEach(function (x) { if (x.coupon) hasCp = true; });
      h += '<div class="mini mt12" data-act="go" data-arg="drops" style="border-color:rgba(255,194,26,.55);background:linear-gradient(120deg,#232f16,#141a0d)"><div class="ic">📦</div><div class="grow"><div class="tt">空投补给 · ' + supList.length + ' 个箱子待开</div><div class="ss">' + (hasCp ? '有一个箱子里藏着 5 元零花钱券 🎟️' : '点箱子玩「舔空投」→ 开箱拿 G 币') + '</div></div><span class="chip y">去开箱 ›</span></div>';
    } else {
      h += '<div class="mini mt12" data-act="go" data-arg="drops"><div class="ic">🎮</div><div class="grow"><div class="tt">游戏中心 · 4 个小游戏赚 G 币</div><div class="ss">舔空投 · 狙击靶场 · 手雷投掷 · 拆弹密码（吃鸡得空投箱）</div></div><div class="ar">›</div></div>';
    }

    h += '<div class="duo mt12">' +
      '<div class="mini" data-act="openWrong"><div class="ic">🏥</div><div class="grow"><div class="tt">战地医院</div><div class="ss">' + (wc ? wc + ' 个词待复习' : '没有伤员') + '</div></div></div>' +
      '<div class="mini" data-act="openBadges"><div class="ic">🏅</div><div class="grow"><div class="tt">成就徽章</div><div class="ss">' + nb + '/' + BADGES.length + ' 已解锁</div></div></div>' +
    '</div>';
    h += '<div class="mini mt12" data-act="startBoss" style="margin-top:10px">' +
      '<div class="ic">⚔️</div><div class="grow"><div class="tt">巅峰赛 · 20 题</div><div class="ss">全词库随机抽题 · 最高 ' + ((S.best || {}).boss || 0) + ' / 20</div></div><div class="ar">›</div></div>';

    var pctAll = Math.round(pc / UNITS.length * 100);
    h += '<div class="sec-title">赛季进度</div>' +
      '<div class="card">' +
        '<div class="between"><div><div class="b" style="font-size:16px">已吃鸡 ' + pc + ' / ' + UNITS.length + ' 战区</div>' +
        '<div class="small muted mt8">' + (pend ? '有 ' + pend + ' 张零花钱券等爸爸确认' : '每 ' + REWARD_EVERY + ' 个战区吃鸡 → ' + REWARD_AMT + ' 元零花钱券') + '</div></div>' +
        '<div class="chip y">' + pctAll + '%</div></div>' +
        '<div class="bar mt12"><i style="width:' + pctAll + '%"></i></div>' +
        '<div class="kv mt12">' + kbox(totalStars(), '总星数') + kbox(accuracy() + '%', '答题正确率') + kbox(nb + '/' + BADGES.length, '成就') + '</div>' +
      '</div>';

    h += '<div class="sec-title">THINK 教材单元<span class="grow"></span><span class="act" data-act="go" data-arg="maps">全部地图 ›</span></div><div class="duo">';
    MAPS.forEach(function (m) {
      if (m.group !== 'think') return;
      var pass = 0, isCur = false;
      m.units.forEach(function (u) { if (S.prog[u.id] && S.prog[u.id].pass) pass++; if (u.id === S.cur) isCur = true; });
      h += '<div class="mini" data-act="goMap" data-arg="' + m.id + '"><div class="ic">' + m.icon + '</div><div class="grow"><div class="tt">' + esc(m.name) + (isCur ? ' 📍' : '') + '</div><div class="ss">' + pass + '/' + m.units.length + ' 单元 · ' + esc(m.en) + '</div></div></div>';
    });
    h += '</div>';
    var fceMaps = MAPS.filter(function (m) { return m.group !== 'think'; });
    if (fceMaps.length) {
      var fpass = 0, funits = 0; fceMaps.forEach(function (m) { m.units.forEach(function (u) { funits++; if (S.prog[u.id] && S.prog[u.id].pass) fpass++; }); });
      h += '<div class="mini mt12" data-act="go" data-arg="maps"><div class="ic">🎒</div><div class="grow"><div class="tt">FCE 扩展词库 · ' + fmtNum(PW.fceTotal || 0) + ' 词</div><div class="ss">' + esc(fceMaps[0].name) + ' 等 ' + fceMaps.length + ' 张图 · 吃鸡 ' + fpass + '/' + funits + ' 战区</div></div><div class="ar">›</div></div>';
    }

    h += '<div class="center tiny muted mt16">学单词 → 团队竞技 → 经典排位 → 舔空投 → 零花钱 🍗</div>';
    return h;
  }

  // ------------------------------------------------------------------ 地图
  function unitCard(u) {
    var p = prog(u), n = u.words.length;
    var pct = Math.round(p.learned / n * 100);
    var stars = p.pass ? '★'.repeat(p.stars) + '☆'.repeat(3 - p.stars) : '';
    return '<div class="ucard' + (p.pass ? ' done' : '') + '" data-act="openUnit" data-arg="' + u.id + '">' +
      '<div class="uno">' + u.no + '</div>' +
      '<div class="grow">' +
        '<div class="utt">' + esc(u.name) + (u.id === S.cur ? '<span class="chip y">📍 在学</span>' : '') + (p.pass ? '<span class="chip g">吃鸡</span>' : '') + (supplyOf(u.id) ? '<span class="chip y">📦 待开箱</span>' : '') + '</div>' +
        '<div class="usub">' + n + ' 词 · 已学 ' + p.learned + '/' + n + '</div>' +
        '<div class="ubar"><div class="bar thin"><i style="width:' + pct + '%"></i></div></div>' +
      '</div>' +
      '<div class="ustar">' + stars + '</div>' +
      '<div class="uarrow">›</div>' +
    '</div>';
  }

  function viewMaps() {
    var pc = passedCount(), lt = learnedTotal();
    var tmaps = MAPS.filter(function (m) { return m.group === 'think'; });
    var fmaps = MAPS.filter(function (m) { return m.group !== 'think'; });
    var tunits = 0; tmaps.forEach(function (m) { tunits += m.units.length; });
    var h = '<div class="topbar"><div class="brand"><div class="mark" style="font-size:14px">MAP</div><div class="grow"><h1>地图</h1><div class="sub">THINK 1–3 · ' + tunits + ' 个教材单元' + (fmaps.length ? ' · + FCE 扩展词库' : '') + ' · ' + fmtNum(PW.total) + ' 词</div></div></div></div>';
    h += '<div class="card"><div class="between"><div><div class="b" style="font-size:15px">总进度</div><div class="small muted mt8">吃鸡 ' + pc + ' / ' + UNITS.length + ' 个单元 · 已学 ' + fmtNum(lt) + ' / ' + fmtNum(PW.total) + ' 词</div></div><div class="chip y">' + Math.round(lt / TOTAL * 100) + '%</div></div><div class="bar mt12"><i style="width:' + Math.round(lt / TOTAL * 100) + '%"></i></div></div>';
    h += '<div class="sec-title">📚 THINK 教材单元（第 1 版）<span class="grow"></span><span class="act">按课本 12 单元分</span></div>';
    tmaps.forEach(function (m) { h += mapCard(m); });
    if (fmaps.length) {
      h += '<div class="sec-title">🎒 FCE 扩展词库<span class="grow"></span><span class="act">' + fmtNum(PW.fceTotal || 0) + ' 词</span></div>';
      fmaps.forEach(function (m) { h += mapCard(m); });
    }
    return h;
  }
  function mapCard(m) {
    var total = m.units.length, pass = 0, learned = 0, words = 0;
    m.units.forEach(function (u) { var p = prog(u); if (p.pass) pass++; learned += Math.min(p.learned, u.words.length); words += u.words.length; });
    var pct = Math.round(learned / words * 100);
    return '<div class="mcard mt12" style="--tone:' + m.tone + '" data-act="goMap" data-arg="' + m.id + '">' +
      (pass === total ? '<div class="done-flag">全图吃鸡</div>' : '') +
      '<div class="micon">' + m.icon + '</div>' +
      '<div class="grow"><div class="mname">' + esc(m.name) + '<small>' + esc(m.en) + '</small></div>' +
      '<div class="mdesc">' + esc(m.desc) + ' · ' + (m.group === 'think' ? 'Unit ' + m.units[0].no + '–' + m.units[total - 1].no : '第 ' + m.units[0].no + '~' + m.units[total - 1].no + ' 战区') + '</div>' +
      '<div class="mbar"><div class="bar thin"><i style="width:' + pct + '%"></i></div><span class="mnum">' + pass + '/' + total + ' ' + UL(m) + '</span></div>' +
      '</div></div>';
  }
  function viewMap(mid) {
    var m = null;
    MAPS.forEach(function (x) { if (x.id === mid) m = x; });
    if (!m) return viewMaps();
    var pass = 0, learned = 0, words = 0;
    m.units.forEach(function (u) { var p = prog(u); if (p.pass) pass++; learned += Math.min(p.learned, u.words.length); words += u.words.length; });
    var h = '<div class="topbar"><div class="back" data-act="go" data-arg="maps">←</div><div class="grow"><h1 style="margin:0;font-size:20px;font-weight:900;letter-spacing:1.2px">' + m.icon + ' ' + esc(m.name) + ' <span style="font-size:11px;color:var(--mut);letter-spacing:1px">' + esc(m.en) + '</span></h1><div class="small muted">' + esc(m.desc) + ' · ' + (m.group === 'think' ? 'Unit ' + m.units[0].no + '–' + m.units[m.units.length - 1].no : '第 ' + m.units[0].no + '~' + m.units[m.units.length - 1].no + ' 战区') + '</div></div><span class="chip y">' + pass + '/' + m.units.length + ' ' + UL(m) + '</span></div>';
    h += '<div class="card"><div class="between small b"><span>已学 ' + learned + ' / ' + words + ' 词</span><span class="muted">吃鸡 ' + pass + ' / ' + m.units.length + ' ' + UL(m) + '</span></div><div class="bar mt8"><i style="width:' + Math.round(learned / words * 100) + '%"></i></div></div>';
    h += '<div class="mt12">' + m.units.map(unitCard).join('') + '</div>';
    return h;
  }

  // ------------------------------------------------------------------ 战区页
  function viewUnit() {
    var u = BY_ID[V.u] || UNITS[0], p = prog(u), m = u.map;
    var pct = Math.round(p.learned / u.words.length * 100);
    var locked = p.learned < Math.ceil(u.words.length * 0.5);
    var h = '<div class="uhead"><div class="back" data-act="backToMap">←</div><div class="grow"><div class="uh-t">' + esc(m.name) + ' · ' + esc(u.name) + '</div><div class="uh-s">' + (m.group === 'think' ? 'Unit ' + u.no + ' · ' : '第 ' + u.no + ' ' + UL(m) + ' · ') + (u.zh ? esc(u.zh) + ' · ' : '') + u.words.length + ' 词 · ' + esc(m.en) + '</div></div>' +
      (p.pass ? '<span class="chip g">吃鸡 ' + '★'.repeat(p.stars) + '</span>' : '') + (u.id === S.cur ? '<span class="chip y">📍 在学</span>' : '<button class="chip" data-act="setCur" data-arg="' + u.id + '" style="cursor:pointer;border:0">📍 设为在学</button>') + '</div>';
    h += mateCard(mateOf(u), 'say', null, 'margin-top:0');

    h += '<div class="card mt12"><div class="between"><div><div class="b">' + UL(m) + '进度</div><div class="small muted">已学 ' + p.learned + ' / ' + u.words.length + ' 词' + (p.best ? ' · 排位最好 ' + p.best + '/10' : '') + '</div></div><div class="chip y">' + pct + '%</div></div><div class="bar mt12"><i style="width:' + pct + '%"></i></div></div>';

    h += '<div class="modecard mt12" data-act="startLearn"><div class="mi">🎯</div><div class="grow"><div class="mt">训练场 · 学单词<small>TRAINING</small></div><div class="ms">' + u.words.length + ' 张卡片 · 音标 / 例句 / 搭配 / 朗读</div></div><div class="go">▶</div></div>';

    h += '<div class="card" style="padding:12px 13px"><div class="row"><div class="mi" style="width:44px;height:44px;border-radius:12px;flex:none;display:grid;place-items:center;font-size:22px;background:#0d1209;border:1px solid var(--line2)">🎮</div><div class="grow"><div class="mt" style="font-size:16px;font-weight:900">团队竞技 · 练一练<small style="font-size:10.5px;color:var(--y);margin-left:6px;font-weight:800;letter-spacing:1px">ARCADE</small></div><div class="ms" style="font-size:12px;color:var(--mut)">每个模式 8 题 · 答错会显示正确答案</div></div></div>' +
      '<div class="row mt12" style="gap:8px">' +
        '<button class="btn sm dark grow nw" data-act="startQuiz" data-arg="listen" style="min-height:42px;font-size:13px;padding:0 4px;letter-spacing:0">🎧 听声辨位</button>' +
        '<button class="btn sm dark grow nw" data-act="startQuiz" data-arg="zh2en" style="min-height:42px;font-size:13px;padding:0 4px;letter-spacing:0">🎯 瞄准靶场</button>' +
        '<button class="btn sm dark grow nw" data-act="startQuiz" data-arg="spell" style="min-height:42px;font-size:13px;padding:0 4px;letter-spacing:0">⌨️ 装填弹药</button>' +
      '</div></div>';

    h += '<div class="modecard exam" data-act="startQuiz" data-arg="quiz" style="' + (locked ? 'opacity:.5' : '') + '"><div class="mi">🍗</div><div class="grow"><div class="mt">经典排位 · 过关<small>RANKED</small></div><div class="ms">10 题 · 答对 8 题 = 吃鸡 · ' + (locked ? '先把单词学一半（' + p.learned + '/' + u.words.length + '）' : '答错扣 25 HP · 吃鸡拿空投') + '</div></div><div class="go">' + (locked ? '🔒' : '▶') + '</div></div>';

    var usup = supplyOf(u.id);
    if (usup) {
      h += '<button class="btn green" data-act="openAirdrop" data-arg="' + u.id + '">📦 舔空投开箱' + (usup.coupon ? '（里面有 5 元券！）' : '') + '</button>';
    } else if (p.pass) {
      h += '<div class="center small muted mt8">' + (p.coupon && !p.couponPaid ? '有空投箱在「📦 空投」页里没开' : '这个战区的空投箱已经开过了') + '</div>';
    }

    h += '<div class="sec-title"><span class="grow">本' + UL(m) + '单词</span><span class="act">点一下听读音</span></div>';
    h += '<div class="card wlist" style="padding:10px 10px 4px">' + u.words.map(function (w) {
      return '<div class="led" data-act="say" data-arg="' + esc(w.en) + '"><div class="grow">' +
        '<span class="we">' + esc(w.en) + '</span><span class="wi">' + esc(w.ipa || '') + '</span>' +
        '<div class="wz">' + esc(w.zh) + '</div></div>' +
        '<span class="sp" data-act="recWord" data-arg="' + w.id + '" style="margin-right:10px">🎤</span><span class="sp">🔊</span></div>';
    }).join('') + '</div>';
    return h;
  }

  // ------------------------------------------------------------------ 训练场（卡片学习）
  function startLearn() {
    var u = BY_ID[V.u]; if (!u) return;
    G = { i: 0, seen: {} };
    V = { name: 'learn', u: u.id, m: u.map.id, tab: V.tab };
    render(); window.scrollTo(0, 0);
    autoSay();
  }
  function autoSay() {
    var u = BY_ID[V.u]; if (!u || !G) return;
    var w = u.words[G.i];
    setTimeout(function () { speak(w.en); }, 180);
  }
  function viewLearn() {
    var u = BY_ID[V.u]; if (!u || !G) { V.name = 'unit'; return viewUnit(); }
    var w = u.words[G.i], p = prog(u);
    if (!G.seen) G.seen = {};
    if (!G.seen[w.id]) { G.seen[w.id] = 1; logDay(1, 0); }
    if (G.i + 1 > p.learned) { p.learned = G.i + 1; save(); }
    var isLast = G.i === u.words.length - 1;
    var h = '<div class="learn-top"><div class="back" data-act="backUnit">←</div><div class="bar"><i style="width:' + Math.round((G.i + 1) / u.words.length * 100) + '%"></i></div><div class="chip">' + (G.i + 1) + ' / ' + u.words.length + '</div></div>';
    h += '<div class="lcard">';
    h += '<span class="lcefr">' + (w.cefr ? esc(w.cefr) + ' · ' : '') + (u.map.group === 'think' ? 'THINK ' + u.map.book : 'FCE') + '</span>';
    h += '<div class="len' + (w.en.length > 12 ? ' long' : '') + '"' + (w.en.length > 26 ? ' style="font-size:20px"' : w.en.length > 20 ? ' style="font-size:23px"' : w.en.length > 16 ? ' style="font-size:26px"' : '') + '>' + esc(w.en) + '</div>';
    h += '<div class="lipa">' + esc(w.ipa || '') + '</div>';
    h += '<div class="lzh">' + esc(w.zh) + '</div>';
    if (w.more) h += '<div class="lmore">' + esc(w.more) + '</div>';
    h += '<div class="lbtns">' +
      '<button class="btn sm y" data-act="say" data-arg="' + esc(w.en) + '">🔊 听读音</button>' +
      '<button class="btn sm" data-act="saySlow" data-arg="' + esc(w.en) + '">🐢 慢速</button>' +
      '<button class="btn sm" data-act="recWord" data-arg="' + w.id + '">🎤 跟读</button>' +
    '</div>';
    if (w.eg) {
      h += '<div class="leg-box"><div class="row" style="gap:8px;align-items:flex-start"><div class="en grow">' + esc(w.eg) + '</div>' +
        '<button class="btn sm dark" data-act="say" data-arg="' + esc(w.eg) + '" style="min-height:30px;padding:0 9px;flex:none">🔊</button></div>' +
        '<div class="zh">' + esc(w.egzh || '') + '</div></div>';
    }
    if (w.col && w.col.length) {
      h += '<div class="lcol">' + w.col.slice(0, 3).map(function (c) {
        var parts = String(c).split('｜');
        return '<span class="c"><b>' + esc(parts[0]) + '</b>' + (parts[1] ? ' ' + esc(parts[1]) : '') + '</span>';
      }).join('') + '</div>';
    }
    if (w.syn && w.syn.length) h += '<div class="ltip">近义：' + w.syn.map(esc).join(' · ') + '</div>';
    if (w.tip) h += '<div class="ltip">💡 ' + esc(w.tip) + '</div>';
    h += '</div>';
    h += '<div class="learn-nav"><button class="btn ghost" data-act="prevWord" ' + (G.i === 0 ? 'disabled' : '') + '>← 上一个</button>' +
      (isLast ? '<button class="btn green" data-act="finishLearn">学完啦 🎉</button>' : '<button class="btn" data-act="nextWord">下一个 →</button>') + '</div>';
    h += '<div class="center small muted mt12">跟着读一遍，再点「下一个」</div>';
    return h;
  }
  function finishLearn() {
    var u = BY_ID[V.u]; if (!u) return;
    var p = prog(u); p.learned = u.words.length;
    S.coins += 20; save();
    var nb = checkBadges();
    G = { unit: u, newBadges: nb, res: { kind: 'learn', mode: 'learn', total: u.words.length, n: u.words.length, passed: false, stars: 0, rpDelta: 0, coins: 20, maxCombo: 0 } };
    V = { name: 'result', u: u.id, m: u.map.id, tab: V.tab };
    render(); window.scrollTo(0, 0);
    sfx('ok');
    if (nb.length) toast('🏅 解锁成就：' + nb.map(function (id) { return badgeById(id).icon + ' ' + badgeById(id).name; }).join('、'));
  }

  // ------------------------------------------------------------------ 出题
  function buildQ(w, k, u) {
    var pool = u.words;
    var others = pool.filter(function (x) { return x.id !== w.id; });
    if (others.length < 4) {
      others = [];
      var idx = UNITS.indexOf(u);
      for (var t = 1; t < 6 && others.length < 12; t++) {
        var uu = UNITS[(idx + t * 7) % UNITS.length];
        others = others.concat(uu.words.filter(function (x) { return x.id !== w.id; }));
      }
    }
    if (k === 'listen' || k === 'zh2en') {
      var cand = others.slice().sort(function (a, b) { return Math.abs(a.en.length - w.en.length) - Math.abs(b.en.length - w.en.length); });
      cand = shuffle(cand.slice(0, 10));
      var o1 = [w.en];
      cand.forEach(function (x) { if (o1.length < 4 && o1.indexOf(x.en) < 0) o1.push(x.en); });
      shuffle(others).forEach(function (x) { if (o1.length < 4 && o1.indexOf(x.en) < 0) o1.push(x.en); });
      return { k: k, w: w, o: shuffle(o1), ans: w.en };
    }
    if (k === 'en2zh') {
      var o2 = [w.zs || w.zh];
      shuffle(others).forEach(function (x) { var z = x.zs || x.zh; if (o2.length < 4 && o2.indexOf(z) < 0) o2.push(z); });
      return { k: 'en2zh', w: w, o: shuffle(o2), ans: w.zs || w.zh };
    }
    // spell
    var isPhrase = /\s/.test(w.en.trim());
    var ansToks, toks;
    if (isPhrase) { ansToks = w.en.trim().split(/\s+/).map(function (s) { return s.toLowerCase(); }); toks = shuffle(ansToks); }
    else { ansToks = w.en.toLowerCase().replace(/[^a-z]/g, '').split(''); toks = shuffle(ansToks); }
    return { k: 'spell', w: w, toks: toks, ansToks: ansToks, wm: isPhrase, built: [] };
  }
  function fixKind(w, k) {
    if (k === 'spell' && /[^a-zA-Z]/.test(w.en)) return 'zh2en';
    return k;
  }
  function makeQs(u, n, kinds) {
    var pool = shuffle(u.words).slice(0, Math.min(n, u.words.length));
    while (pool.length < n) pool.push(pick(u.words));
    var ks = shuffle(kinds.slice());
    return pool.map(function (w, i) {
      var k = fixKind(w, ks[i % ks.length]);
      var q = buildQ(w, k, u);
      q.uid = u.id;
      return q;
    });
  }
  var GID = 0;
  function newGame(u, kind, mode, qs) {
    var exam = kind === 'quiz' || kind === 'boss';
    return {
      gid: ++GID,
      unit: u, kind: kind, mode: mode, qs: qs, i: 0, correct: 0, wrong: [], state: 'ask', picked: null, fb: null,
      combo: 0, maxCombo: 0, coins: 0, lastCoins: 0,
      hp: exam ? 100 : null, dmg: kind === 'boss' ? 20 : 25, left: exam ? 100 : null, kills: 0,
      t0: Date.now(), done: false
    };
  }
  function startQuiz(mode) {
    var u = BY_ID[V.u]; if (!u) return;
    if (mode === 'quiz') {
      var p = prog(u);
      if (p.learned < Math.ceil(u.words.length * 0.5)) {
        toast('先把单词学一半再来排位（' + p.learned + '/' + u.words.length + '）');
        return;
      }
      G = newGame(u, 'quiz', 'quiz', makeQs(u, 10, ['listen', 'zh2en', 'en2zh', 'spell']));
    } else {
      var kinds = mode === 'listen' ? ['listen'] : mode === 'zh2en' ? ['zh2en'] : mode === 'en2zh' ? ['en2zh'] : ['spell'];
      G = newGame(u, 'practice', mode, makeQs(u, 8, kinds));
    }
    V = { name: 'quiz', u: u.id, m: u.map.id, tab: V.tab };
    render(); window.scrollTo(0, 0);
    sfx('tap');
    autoPlayListen();
  }
  function startWrong() {
    var list = wrongList();
    if (!list.length) { toast('战地医院现在是空的，先去答题吧'); return; }
    var kinds = ['zh2en', 'en2zh', 'listen', 'spell'];
    var pool = shuffle(list).slice(0, 8);
    while (pool.length < Math.min(8, list.length)) pool = pool.concat(shuffle(list)).slice(0, 8);
    var qs = pool.map(function (it) { var q = buildQ(it.w, fixKind(it.w, pick(kinds)), it.u); q.uid = it.u.id; return q; });
    G = newGame(null, 'wrong', 'wrong', qs);
    V = { name: 'quiz', u: V.u, m: V.m, tab: V.tab };
    render(); window.scrollTo(0, 0);
    autoPlayListen();
  }
  function startBoss() {
    var kinds = ['listen', 'zh2en', 'en2zh', 'spell'];
    var us = shuffle(UNITS).slice(0, 24), qs = [];
    for (var i = 0; i < 20; i++) {
      var u = us[i % us.length], w = pick(u.words);
      var q = buildQ(w, fixKind(w, pick(kinds)), u);
      q.uid = u.id; qs.push(q);
    }
    G = newGame(null, 'boss', 'boss', qs);
    V = { name: 'quiz', u: V.u, m: V.m, tab: V.tab };
    render(); window.scrollTo(0, 0);
    autoPlayListen();
  }

  function autoPlayListen() {
    if (!G || !G.qs || !G.qs[G.i]) return;
    var gid = G.gid;
    if (G.qs[G.i].k !== 'listen') return;
    var w = G.qs[G.i].w;
    setTimeout(function () { if (G && G.gid === gid) speak(w.en); }, 260);
  }

  // ------------------------------------------------------------------ 答题页
  function viewQuiz() {
    if (!G || !G.qs) { V.name = 'home'; return viewHome(); }
    var q = G.qs[G.i];
    var exam = G.hp != null;
    var hud = '<div class="hud"><div class="back" data-act="quizExit">←</div><div class="bar"><i style="width:' + Math.round(G.i / G.qs.length * 100) + '%"></i></div><div class="cnt">' + (G.i + 1) + '/' + G.qs.length + '</div></div>';
    if (exam) {
      hud += '<div class="bhud">' +
        '<div class="bh"><span>👥</span>剩余 <b>' + G.left + '</b></div>' +
        '<div class="bh"><span>🎯</span>淘汰 <b class="y">' + G.kills + '</b></div>' +
        '<div class="hpwrap"><span>❤️</span><div class="bar hp"><i style="width:' + G.hp + '%"></i></div><span class="hpnum">' + G.hp + '</span></div>' +
      '</div>';
    } else {
      hud += '<div class="bhud">' +
        '<div class="bh"><span>🔥</span>连击 <b class="y">' + G.combo + '</b></div>' +
        '<div class="bh"><span>✅</span>答对 <b>' + G.correct + '</b></div>' +
        '<div class="bh" style="margin-left:auto"><span>🪙</span>本局 <b>+' + G.coins + '</b></div>' +
      '</div>';
    }

    var card = '', opts = '', extra = '';
    if (q.k === 'spell') {
      var slots = '';
      for (var s = 0; s < q.ansToks.length; s++) {
        if (s < q.built.length) slots += '<div class="slot" data-act="unbuild" data-arg="' + s + '">' + esc(q.toks[q.built[s]]) + '</div>';
        else slots += '<div class="slot empty">' + (q.wm ? '—' : '_') + '</div>';
      }
      var tiles = q.toks.map(function (t, i) {
        return '<button class="tile' + (q.built.indexOf(i) >= 0 ? ' used' : '') + '" data-act="build" data-arg="' + i + '">' + esc(t) + '</button>';
      }).join('');
      var done = q.built.length === q.toks.length && G.state === 'ask';
      card = '<div class="qcard"><div class="qtag">装填弹药 · 拼写</div>' +
        '<div class="qmain zh">' + esc(q.w.zh) + '</div>' +
        (q.w.ipa ? '<div class="qipa">' + esc(q.w.ipa) + '</div>' : '') +
        '<div class="qsub">按顺序点出' + (q.wm ? '单词' : '字母') + '，把弹药装满</div>' +
        '<div class="qsmallrow"><button class="btn sm ghost" data-act="say" data-arg="' + esc(q.w.en) + '">🔊 听读音</button><button class="btn sm ghost" data-act="saySlow" data-arg="' + esc(q.w.en) + '">🐢 慢速</button></div></div>' +
        '<div class="slots">' + slots + '</div><div class="tiles">' + tiles + '</div>' +
        '<div class="mt16"><button class="btn' + (done ? '' : ' ghost') + '" data-act="checkSpell" ' + (done ? '' : 'disabled') + '>装填完成 ✓</button></div>';
      return hud + card + (G.state === 'fb' ? fbHtml() : '');
    }

    if (q.k === 'listen') {
      card = '<div class="qcard"><div class="qtag">听声辨位 · 听音选词</div>' +
        '<div class="qmain" style="font-size:34px;padding-top:4px">🎧</div>' +
        '<div class="qsub">听清脚步声，选出你听到的那个单词</div>' +
        '<button class="btn qbigbtn" data-act="say" data-arg="' + esc(q.w.en) + '">🔊 播放读音</button>' +
        '<div class="qsmallrow"><button class="btn sm ghost" data-act="saySlow" data-arg="' + esc(q.w.en) + '">🐢 慢速</button></div></div>';
    } else if (q.k === 'zh2en') {
      card = '<div class="qcard"><div class="qtag">瞄准靶场 · 看中文选英文</div>' +
        '<div class="qmain zh">' + esc(q.w.zh) + '</div>' +
        (q.w.more ? '<div class="qsub">' + esc(q.w.more) + '</div>' : '') +
        '<div class="qsub">瞄准并选出正确的英文</div></div>';
    } else {
      card = '<div class="qcard"><div class="qtag">物资识别 · 看英文选中文</div>' +
        '<div class="qmain" style="font-size:' + (q.w.en.length > 22 ? 21 : q.w.en.length > 16 ? 25 : q.w.en.length > 11 ? 31 : q.w.en.length > 8 ? 38 : 44) + 'px">' + esc(q.w.en) + '</div>' +
        (q.w.ipa ? '<div class="qipa">' + esc(q.w.ipa) + '</div>' : '') +
        '<div class="qsmallrow"><button class="btn sm ghost" data-act="say" data-arg="' + esc(q.w.en) + '">🔊 听读音</button></div></div>';
    }

    opts = '<div class="opts">' + q.o.map(function (o, i) {
      var cls = 'opt';
      if (G.state === 'fb') {
        if (o === q.ans) cls += ' right';
        else if (i === G.picked) cls += ' wrong';
        else cls += ' fade';
      }
      return '<button class="' + cls + '" data-act="answer" data-arg="' + i + '"><span class="k">' + 'ABCD'[i] + '</span><span class="grow">' + esc(o) + '</span>' +
        (G.state === 'fb' && o === q.ans ? '<span style="color:var(--grn);font-weight:900">✓</span>' : '') + '</button>';
    }).join('') + '</div>';

    return hud + card + opts + (G.state === 'fb' ? fbHtml() : '');
  }

  function fbHtml() {
    var q = G.qs[G.i], exam = G.hp != null;
    if (G.fb === 'ok') {
      return '<div class="resbanner ok"><div class="rk">+1</div><div class="grow"><div class="rt">' + (exam ? '淘汰！' : '答对了！') + '</div>' +
        '<div class="rs">' + (exam ? '剩余 ' + G.left + ' 队 · ' : '') + '连击 ×' + G.combo + ' · +' + G.lastCoins + ' 🪙</div></div></div>';
    }
    return '<div class="resbanner no"><div class="rk">' + (exam ? '−' + G.dmg : '✗') + '</div><div class="grow"><div class="rt">' + (exam ? '被击中了！' : '答错了') + '</div>' +
      '<div class="rs">正确答案：<b>' + esc(q.w.en) + '</b> · ' + esc(q.w.zh) + '</div></div></div>';
  }

  function onCorrect(q) {
    G.correct++; G.combo++; if (G.combo > G.maxCombo) G.maxCombo = G.combo;
    G.fb = 'ok';
    G.lastCoins = 5 + Math.min(G.combo, 5);
    G.coins += G.lastCoins; S.coins += G.lastCoins;
    if (G.hp != null) {
      G.kills++; G.left = Math.max(1, G.left - 12);
      sfx('kill'); fxKill(G.kind === 'boss' ? '击倒！' : '淘汰！', '+1 · 连击 ×' + G.combo);
    } else sfx('ok');
    buzz();
    hitWrong(q.w);
    speak(q.w.en);
    save();
  }
  function onWrong(q) {
    G.fb = 'no'; G.combo = 0;
    G.wrong.push(q.w.en);
    addWrong(q.uid, q.w);
    sfx('hurt'); shake(); buzz();
    if (G.hp != null) G.hp = Math.max(0, G.hp - G.dmg);
    var ww = q.w, gid = G.gid;
    setTimeout(function () { if (G && G.gid === gid && G.state === 'fb') speak(ww.en); }, 340);
    save();
  }
  function answer(idx) {
    if (!G || G.state !== 'ask') return;
    var q = G.qs[G.i];
    if (q.k === 'spell') return;
    var chosen = q.o[idx];
    G.picked = idx; G.state = 'fb';
    if (chosen === q.ans) onCorrect(q); else onWrong(q);
    render();
    var delay = G.fb === 'ok' ? 900 : 1750;
    if (G.hp != null && G.hp <= 0) delay = 1600;
    var gid = G.gid;
    setTimeout(function () { if (G && G.gid === gid) nextQuestion(); }, delay);
  }
  function checkSpell() {
    if (!G || G.state !== 'ask') return;
    var q = G.qs[G.i];
    if (q.k !== 'spell' || q.built.length !== q.toks.length) return;
    var got = q.built.map(function (i) { return q.toks[i]; }).join(q.wm ? ' ' : '');
    var want = q.ansToks.join(q.wm ? ' ' : '');
    G.state = 'fb'; G.picked = -1;
    if (got === want) onCorrect(q); else onWrong(q);
    render();
    var gid = G.gid;
    setTimeout(function () { if (G && G.gid === gid) nextQuestion(); }, G.fb === 'ok' ? 950 : 1800);
  }
  function nextQuestion() {
    if (!G || G.done || G.state !== 'fb') return;
    if (G.i + 1 >= G.qs.length || (G.hp != null && G.hp <= 0)) { finishQuiz(); return; }
    G.i++; G.state = 'ask'; G.picked = null; G.fb = null;
    var q = G.qs[G.i];
    if (q.k === 'spell') q.built = [];
    render(); window.scrollTo(0, 0);
    autoPlayListen();
  }

  function finishQuiz() {
    if (!G || G.done) return;
    G.done = true; G.gid = ++GID;
    var total = G.qs.length, n = G.correct, kind = G.kind, u = G.unit;
    var rpBefore = rankOf(S.rp);
    var rpDelta = 0, passed = false, stars = 0, newlyPassed = false, coupon = false, bonus = 0;

    if (kind === 'quiz') {
      var p = prog(u);
      passed = n >= Math.ceil(total * 0.8);
      stars = n === total ? 3 : (n >= total - 1 ? 2 : (passed ? 1 : 0));
      newlyPassed = passed && !p.pass;
      p.tries = (p.tries || 0) + 1;
      if (n > p.best) p.best = n;
      if (passed) { p.pass = true; if (stars > p.stars) p.stars = stars; }
      rpDelta = passed ? (stars === 3 ? 30 : stars === 2 ? 20 : 15) : -10;
      if (passed) { bonus += 30; G.left = 1; }
      if (newlyPassed) {
        if (passedCount() % REWARD_EVERY === 0) { p.coupon = true; coupon = true; }
        addSupply(u, coupon);
      }
    } else if (kind === 'boss') {
      passed = n >= Math.ceil(total * 0.8);
      stars = n === total ? 3 : (n >= total - 1 ? 2 : (passed ? 1 : 0));
      rpDelta = passed ? 50 : Math.floor(n / 2);
      if (passed) { G.left = 1; bonus += 30; S.flags.boss = 1; }
      S.best = S.best || {};
      if (n > (S.best.boss || 0)) S.best.boss = n;
    }
    if (bonus) S.coins += bonus;

    S.rp = Math.max(0, S.rp + rpDelta);
    var rpAfter = rankOf(S.rp);
    var rankUp = (rpAfter.pos > rpBefore.pos) ? { from: rpBefore, to: rpAfter } : null;

    var dk = dayKey();
    if (!S.days[dk]) S.days[dk] = { w: 0, q: 0, t: 0, c: 0 };
    S.days[dk].q = (S.days[dk].q || 0) + 1;
    S.days[dk].t = (S.days[dk].t || 0) + total;
    S.days[dk].c = (S.days[dk].c || 0) + n;
    if (kind === 'quiz' && n === total) S.flags.perfect = 1;
    save();

    var nb = checkBadges();
    if (nb.length) { S.coins += nb.length * 20; save(); }

    G.res = {
      kind: kind, mode: G.mode, total: total, n: n, passed: passed, stars: stars,
      placed: G.left != null ? G.left : 0, rpDelta: rpDelta, coins: G.coins + bonus + nb.length * 20,
      coupon: coupon, newlyPassed: newlyPassed, maxCombo: G.maxCombo, box: (kind === 'quiz' && newlyPassed && passed) ? 1 : 0
    };
    G.newBadges = nb;
    G.rankUp = rankUp;
    V = { name: 'result', u: u ? u.id : V.u, m: u ? u.map.id : V.m, tab: V.tab };
    render(); window.scrollTo(0, 0);
    if (passed) { sfx('win'); confetti(70); if (rankUp) setTimeout(function () { sfx('rank'); }, 750); }
    else if (kind === 'quiz' || kind === 'boss') sfx('no');
    if (nb.length) toast('🏅 解锁成就：' + nb.map(function (id) { return badgeById(id).icon + ' ' + badgeById(id).name; }).join('、'));
    if (rankUp) setTimeout(function () { toast('🎉 段位提升：' + rankLabel(rankUp.to)); }, 1700);
  }

  // ------------------------------------------------------------------ 结算
  function rankUpCard() {
    if (!G.rankUp) return '';
    var to = G.rankUp.to, from = G.rankUp.from;
    return '<div class="rankup"><div style="font-size:26px">' + to.e + '</div><div class="grow"><div class="t">段位提升！' + esc(rankLabel(from)) + ' → ' + esc(rankLabel(to)) + '</div><div class="s">越打越准，下一段位等着你。</div></div></div>';
  }
  function newBadgesCard() {
    if (!G.newBadges || !G.newBadges.length) return '';
    return '<div class="card mt12 glow"><div class="b">🏅 解锁成就 <span class="chip y" style="margin-left:6px">+' + (G.newBadges.length * 20) + ' 🪙</span></div><div class="row wrap mt8">' +
      G.newBadges.map(function (id) { var b = badgeById(id); return '<span class="chip y">' + b.icon + ' ' + esc(b.name) + '</span>'; }).join('') + '</div></div>';
  }
  function wrongWordsCard() {
    if (!G.wrong || !G.wrong.length) return '';
    var ws = [];
    G.wrong.forEach(function (en) { if (ws.indexOf(en) < 0) ws.push(en); });
    return '<div class="card mt12"><div class="b">📌 这些词再记一下</div><div class="wlist mt8">' + ws.map(function (en) {
      return '<div class="led" data-act="say" data-arg="' + esc(en) + '"><div class="grow"><span class="we">' + esc(en) + '</span></div><span class="sp">🔊</span></div>';
    }).join('') + '</div></div>';
  }

  function viewResult() {
    if (!G || !G.res) { V.name = 'home'; return viewHome(); }
    var r = G.res, u = G.unit;
    if (r.kind === 'learn') {
      return '<div class="result-hero win"><div class="chick">🎯</div><div class="rtitle">训练完成！</div>' +
          '<div class="rsub">' + esc(u.map.name) + ' · ' + esc(u.name) + ' 的 ' + r.total + ' 个单词过了一遍</div>' +
          '<div class="rrank">+20 🪙</div></div>' +
        newBadgesCard() +
        '<div class="mt16"><button class="btn" data-act="backUnit">去考经典排位 →</button><div class="mt12"></div><button class="btn ghost" data-act="backUnit">返回战区</button></div>';
    }
    var win = r.passed, title, chick, sub, showStars = (r.kind === 'quiz' || r.kind === 'boss');
    if (r.kind === 'quiz') {
      title = win ? '大吉大利，今晚吃鸡！' : '第 ' + (r.placed || 0) + ' 名';
      chick = win ? '🍗' : '💀';
      sub = win ? ('淘汰 ' + r.n + ' 队 · 全场第 1 名 / 100') : ('答对 ' + r.n + '/' + r.total + ' · 答对 8 题才能吃鸡');
    } else if (r.kind === 'boss') {
      title = win ? '巅峰赛吃鸡！' : '巅峰赛 · 第 ' + (r.placed || 0) + ' 名';
      chick = win ? '🏆' : '💀';
      sub = '答对 ' + r.n + '/' + r.total + ' · 最高纪录 ' + ((S.best || {}).boss || 0) + ' / 20';
    } else if (r.kind === 'wrong') {
      title = '战地医院 · 救援完成';
      chick = '🏥';
      sub = '答对 ' + r.n + '/' + r.total + ' · 错词答对一次，伤员就好一点';
    } else {
      title = '团队竞技结束';
      chick = r.n === r.total ? '🎯' : '🎮';
      sub = '答对 ' + r.n + '/' + r.total + ' · 最大连击 ×' + (r.maxCombo || 0);
    }
    var h = '<div class="result-hero ' + (win ? 'win' : 'lose') + '">' +
      '<div class="chick">' + chick + '</div>' +
      '<div class="rtitle">' + esc(title) + '</div>' +
      '<div class="rsub">' + esc(sub) + '</div>' +
      (showStars ? '<div class="bigstars">' + '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars) + '</div>' : '') +
      (win && (r.kind === 'quiz' || r.kind === 'boss') ? '<div><span class="rrank">RANK 1 / 100</span></div>' : '') +
      (r.box ? '<div class="mt8"><span class="chip y big">📦 空投补给箱 +1 · 去「空投」页舔空投开箱</span></div>' : '') +
      '<div class="kv">' +
        kbox(r.n + '/' + r.total, '答对') +
        kbox('<span style="color:' + (r.rpDelta >= 0 ? 'var(--grn)' : 'var(--red)') + '">' + (r.rpDelta > 0 ? '+' : '') + r.rpDelta + '</span>', '排位分') +
        kbox('<span style="color:var(--y)">+' + r.coins + '</span>', 'G 币') +
      '</div>' +
    '</div>';
    h += rankUpCard();
    if (r.kind === 'quiz' && win) {
      h += dadCard();
      h += mateCard(mateOf(u), 'pass', null, 'margin-top:10px');
    } else if (r.kind === 'quiz') {
      h += mateCard(mateOf(u), 'fail', null, 'margin-top:12px');
    }
    h += newBadgesCard();
    h += wrongWordsCard();

    var p = (r.kind === 'quiz' && u) ? prog(u) : null;
    var nx = (r.kind === 'quiz' && u) ? nextAfter(u) : null;
    var sup = (r.kind === 'quiz' && u) ? supplyOf(u.id) : null;
    h += '<div class="mt16">';
    if (r.kind === 'quiz' && win) {
      if (sup) {
        h += '<button class="btn green" data-act="openAirdrop" data-arg="' + u.id + '">📦 舔空投开箱' + (sup.coupon ? '（里面有 5 元券！）' : '') + '</button><div class="mt12"></div>';
      }
      if (nx) h += '<button class="btn" data-act="openUnit" data-arg="' + nx.id + '">下一个战区：' + esc(nx.map.name) + ' · ' + esc(nx.name) + ' ▶</button><div class="mt12"></div>';
      h += '<button class="btn ghost" data-act="retryQuiz">🔁 再打一局</button><div class="mt12"></div><button class="btn ghost" data-act="backUnit">返回战区</button>';
    } else if (r.kind === 'quiz') {
      h += '<button class="btn red" data-act="retryQuiz">🔁 再来一局</button><div class="mt12"></div><button class="btn ghost" data-act="backUnit">返回战区</button>';
    } else if (r.kind === 'boss') {
      h += '<button class="btn" data-act="retryQuiz">🔁 再战巅峰赛</button><div class="mt12"></div><button class="btn ghost" data-act="go" data-arg="home">回大厅</button>';
    } else if (r.kind === 'wrong') {
      h += '<button class="btn" data-act="retryQuiz">🔁 继续救援</button><div class="mt12"></div><button class="btn ghost" data-act="go" data-arg="armory">回军备库</button>';
    } else {
      h += '<button class="btn" data-act="retryQuiz">🔁 再来一局</button><div class="mt12"></div><button class="btn ghost" data-act="backUnit">返回战区</button>';
    }
    h += '</div>';
    return h;
  }

  // ------------------------------------------------------------------ 游戏中心：空投开箱 + 4 个奖励小游戏
  var MG = null;         // 当前小游戏状态
  var mgTimer = 0;
  var DIFFS = [{ id: 1, name: '简单', mul: 1 }, { id: 2, name: '普通', mul: 1.4 }, { id: 3, name: '困难', mul: 1.9 }];
  var MG_KEYS = ['loot', 'sniper', 'nade', 'bomb'];
  var MG_DEFS = {
    loot: { name: '舔空投', icon: '📦', tag: '手速', desc: '空投箱冒出来就点，别碰 💣' },
    sniper: { name: '狙击靶场', icon: '🎯', tag: '眼力', desc: '只打敌人 🎯，别打队友 🔵' },
    nade: { name: '手雷投掷', icon: '💣', tag: '时机', desc: '力度条扫进黄区时按投掷' },
    bomb: { name: '拆弹密码', icon: '🔐', tag: '记忆', desc: '记住 4 个按钮的闪烁顺序' }
  };

  function supplies() { return S.supplies || (S.supplies = []); }
  function supplyOf(uid) {
    var r = null;
    supplies().forEach(function (s) { if (s.unitId === uid && !r) r = s; });
    return r;
  }
  function addSupply(u, coupon) {
    var s = { id: 'sp' + Date.now() + '-' + u.no, unitId: u.id, unitNo: u.no, unitName: u.name, coupon: !!coupon, t: Date.now() };
    supplies().push(s);
    save();
    return s;
  }
  function gameBest(k, dif) { return (S.games && S.games[k] && S.games[k][dif]) || 0; }
  function mgNeed(k, dif, box) {
    if (k === 'loot') return box ? 8 : [0, 7, 9, 11][dif];
    if (k === 'sniper') return [0, 6, 8, 10][dif];
    return 3;
  }
  function mgLater(fn, ms) {
    if (!MG) return;
    var id = setTimeout(fn, ms);
    MG.touts = MG.touts || [];
    MG.touts.push(id);
  }
  function mgStopTimer() {
    if (mgTimer) { clearInterval(mgTimer); mgTimer = 0; }
    if (MG && MG.touts) { MG.touts.forEach(clearTimeout); MG.touts = []; }
  }

  // ---------------- 游戏中心（底部「🎮 游戏」Tab）
  function viewGames() {
    var list = supplies();
    var h = '<div class="topbar"><div class="brand"><div class="mark" style="font-size:15px">🎮</div><div class="grow"><h1>游戏中心</h1><div class="sub">空投开箱 · 小游戏赚 G 币</div></div></div></div>';
    if (list.length) {
      h += '<div class="card glow"><div class="between"><div class="b" style="font-size:16px">📦 待开空投箱 <span class="chip y" style="margin-left:4px">' + list.length + '</span></div><span class="small muted">吃鸡得的，点箱子开</span></div>' +
        list.map(function (s) {
          return '<div class="led mt12" style="display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:12px;background:var(--bg2);border:1px solid ' + (s.coupon ? 'rgba(255,194,26,.55)' : '#243019') + '" data-act="openSupply" data-arg="' + s.id + '">' +
            '<span style="font-size:26px">📦</span>' +
            '<span class="grow"><b style="font-size:15px">第 ' + s.unitNo + ' 战区 · ' + esc(s.unitName || '') + '</b><br><span class="small muted">' + (s.coupon ? '🎟️ 这个箱子里藏着一张 5 元零花钱券！' : '开箱：15 秒内舔到 8 个 → G 币 40~100') + '</span></span>' +
            '<span class="chip y">开箱 ›</span></div>';
        }).join('') + '</div>';
    } else {
      h += '<div class="card"><div class="row"><div style="font-size:34px;flex:none">📦</div><div class="grow"><div class="b" style="font-size:15.5px">没有待开的空投箱</div><div class="small muted mt8">去战区打「经典排位」：10 题答对 8 题 = 吃鸡 → 空投箱 +1</div></div></div>' +
        '<button class="btn sm mt12" data-act="go" data-arg="maps" style="min-height:42px">去打经典排位 →</button></div>';
    }
    var dif = S.gdif || 2;
    h += '<div class="sec-title">小游戏 · 赚 G 币<span class="grow"></span><span class="act">难度</span></div>';
    h += '<div class="seg">' + DIFFS.map(function (x) { return '<button class="' + (dif === x.id ? 'on' : '') + '" data-act="setGdif" data-arg="' + x.id + '">' + x.name + ' ×' + x.mul + '</button>'; }).join('') + '</div>';
    h += '<div class="ggrid mt12">' + MG_KEYS.map(function (k) { return gameCard(k, dif); }).join('') + '</div>';
    h += '<div class="card mt12"><div class="b">🎮 小游戏怎么玩</div>' +
      '<div class="small muted mt12" style="line-height:1.75">' +
      '· 4 个小游戏随便玩，<b style="color:var(--txt)">赢了才发 G 币</b>，难度越高奖励越多（×1 / ×1.4 / ×1.9）<br>' +
      '· 小游戏不消耗空投箱；<b style="color:var(--y)">空投箱只能靠经典排位吃鸡得</b>，开箱奖励更厚（G 币 40~100，每 5 个战区还有一个 5 元券 🎟️）<br>' +
      '· 每局结束会记下各难度的最高分' +
      '</div></div>';
    return h;
  }
  function gameCard(k, dif) {
    var d = MG_DEFS[k], best = gameBest(k, dif);
    return '<div class="gcard" data-act="openGame" data-arg="' + k + '"><div class="gi">' + d.icon + '</div>' +
      '<div class="gt">' + d.name + '<span class="tag">' + d.tag + '</span></div>' +
      '<div class="gs">' + d.desc + '</div>' +
      '<div class="gb"><span>最高 ' + best + '</span><span class="chip y">玩 ›</span></div></div>';
  }

  // ---------------- 打开 / 退出小游戏
  function openGame(k, supply) {
    mgStopTimer();
    MG = { k: k, box: !!supply, supply: supply || null, dif: supply ? 2 : (S.gdif || 2), state: 'intro', touts: [] };
    MG.need = mgNeed(k, MG.dif, MG.box);
    V = { name: 'game', u: V.u, m: V.m, tab: 'drops' };
    render(); window.scrollTo(0, 0);
  }
  function openSupply(arg) {
    var s = null;
    supplies().forEach(function (x) { if (!s && (x.id === arg || x.unitId === arg)) s = x; });
    if (!s) {
      var u = BY_ID[arg];
      if (u && prog(u).pass && !prog(u).rewarded) s = addSupply(u, prog(u).coupon && !prog(u).couponPaid);
    }
    if (!s) { toast('没有待开的空投箱：经典排位吃鸡就能得一个'); nav('drops'); return; }
    openGame('loot', s);
  }
  function openAirdrop(arg) {
    if (arg === 'free') { openGame('loot', null); return; }
    openSupply(arg);
  }
  function mgExit() {
    mgStopTimer();
    MG = null;
    V = { name: 'drops', u: V.u, m: V.m, tab: 'drops' };
    render(); window.scrollTo(0, 0);
  }
  function setGdif(a) {
    var d = parseInt(a, 10);
    if (!(d >= 1 && d <= 3)) return;
    S.gdif = d; save();
    if (MG && !MG.box) { MG.dif = d; MG.need = mgNeed(MG.k, d, false); }
    render();
  }

  // ---------------- 小游戏画面
  function viewGame() {
    if (!MG) { V.name = 'drops'; return viewGames(); }
    var d = MG_DEFS[MG.k];
    if (MG.state === 'intro') {
      var dif = DIFFS[MG.dif - 1];
      var h = '<div class="uhead"><div class="back" data-act="mgExit">←</div><div class="grow"><div class="uh-t">' + d.icon + ' ' + d.name + (MG.box ? ' · 开箱' : '') + '</div><div class="uh-s">' +
        (MG.box ? '空投补给箱 · 第 ' + MG.supply.unitNo + ' 战区 ' + esc(MG.supply.unitName || '') : '难度 ' + dif.name + ' · 奖励 ×' + dif.mul) + '</div></div>' +
        (MG.box && MG.supply.coupon ? '<span class="chip y">🎟️ 5 元券</span>' : '') + '</div>';
      h += '<div class="card center" style="padding:22px 16px"><div style="font-size:62px;line-height:1">' + d.icon + '</div>' +
        '<div class="b" style="font-size:21px;margin-top:6px">' + d.name + '</div>' +
        '<div class="small muted mt8" style="line-height:1.7">' + mgRuleText() + '</div>' +
        '<div class="hazard mt12"></div>' +
        (!MG.box ? '<div class="seg mt12">' + DIFFS.map(function (x) { return '<button class="' + (MG.dif === x.id ? 'on' : '') + '" data-act="setGdif" data-arg="' + x.id + '">' + x.name + ' ×' + x.mul + '</button>'; }).join('') + '</div>' : '') +
        '<div class="small muted mt12">' + (MG.box ? ('奖励：G 币 40~100' + (MG.supply.coupon ? ' + <b style="color:var(--y)">5 元零花钱券 🎟️</b>' : '')) : ('奖励：G 币（赢了才有）· 本难度最高分 ' + gameBest(MG.k, MG.dif))) + '</div>' +
        '<button class="btn green mt16" data-act="mgStart">' + (MG.box ? '开始 · 开箱' : '开始挑战') + '</button>' +
      '</div>' +
      '<div class="center small muted mt12">' + (MG.box ? '没成功箱子不会丢，可以再来' : '小游戏不消耗空投箱；空投箱要靠经典排位吃鸡获得') + '</div>';
      return h;
    }
    if (MG.state === 'playing') {
      if (MG.k === 'loot') return playLootHtml();
      if (MG.k === 'sniper') return playSniperHtml();
      if (MG.k === 'nade') return playNadeHtml();
      return playBombHtml();
    }
    return gameDoneHtml();
  }
  function mgRuleText() {
    if (MG.k === 'loot') return '15 秒内点中 <b style="color:var(--y)">' + MG.need + '</b> 个空投箱' + (MG.box ? ' → 开箱成功' : '算赢') + '<br>💣 是假箱子，点到 −1';
    if (MG.k === 'sniper') return '15 秒内击倒 <b style="color:var(--y)">' + MG.need + '</b> 个敌人 🎯 算赢<br>🔵 是队友，打中 −2';
    if (MG.k === 'nade') return '一共 5 颗手雷，命中 <b style="color:var(--y)">3</b> 颗算赢<br>力度条扫进黄区时按「投掷」<br>正中靶心还有额外奖励';
    return '3 轮密码，每轮按钮会依次闪一遍<br>记住顺序，照着按一遍<br>按错就拆弹失败';
  }
  function playLootHtml() {
    var cells = '';
    for (var i = 0; i < 9; i++) cells += '<button class="loot" data-act="loot" data-arg="' + i + '"><span class="crate"></span></button>';
    return '<div class="hud"><div class="back" data-act="mgExit">←</div><div class="bar"><i id="mgbar" style="width:100%"></i></div><div class="cnt" id="mgtimer">15s</div></div>' +
      '<div class="bhud"><div class="bh">📦 已舔 <b class="y" id="mgscore">' + MG.got + '</b> / ' + MG.need + '</div><div class="bh" style="margin-left:auto">💣 别点假箱子</div></div>' +
      '<div class="card flat" style="padding:11px 13px"><div class="small b center">空投箱随机冒出来，手快！</div></div>' +
      '<div class="loots">' + cells + '</div>';
  }
  function playSniperHtml() {
    var cells = '';
    for (var i = 0; i < 9; i++) cells += '<button class="cell" data-act="sniperHit" data-arg="' + i + '"><span class="tgt"></span></button>';
    return '<div class="hud"><div class="back" data-act="mgExit">←</div><div class="bar"><i id="mgbar" style="width:100%"></i></div><div class="cnt" id="mgtimer">15s</div></div>' +
      '<div class="bhud"><div class="bh">🎯 击杀 <b class="y" id="sgk">' + MG.kills + '</b> / ' + MG.need + '</div><div class="bh">🩸 误伤 <b class="r" id="sga">' + MG.friendly + '</b></div><div class="bh" style="margin-left:auto">🔵 别打队友</div></div>' +
      '<div class="card flat" style="padding:11px 13px"><div class="small b center">只打 🎯 敌人；🔵 队友打中 −2</div></div>' +
      '<div class="arena">' + cells + '</div>';
  }
  function playNadeHtml() {
    return '<div class="hud"><div class="back" data-act="mgExit">←</div><div class="bar"><i style="width:' + Math.round((MG.thrown / 5) * 100) + '%"></i></div><div class="cnt">' + Math.min(5, MG.thrown + 1) + '/5</div></div>' +
      '<div class="bhud"><div class="bh">💣 命中 <b class="y" id="ngh">' + MG.hits + '</b> / ' + MG.need + '</div><div class="bh">✨ 完美 <b id="ngp">' + MG.perfect + '</b></div><div class="bh" style="margin-left:auto">5 颗手雷</div></div>' +
      '<div class="card flat" style="padding:14px 14px 10px"><div class="nmsg ' + (MG.msgCls || '') + '" id="nmsg">' + esc(MG.msg || '力度条扫到黄区时按「投掷」') + '</div>' +
      '<div class="nadebar"><div class="nzone" style="left:' + MG.zoneLo + '%;width:' + (MG.zoneHi - MG.zoneLo) + '%"></div><div class="npointer" id="npointer" style="left:' + (MG.npos || 0).toFixed(1) + '%"></div></div>' +
      '<div class="nticks"><span>0</span><span>100</span></div></div>' +
      '<button class="btn big' + (MG.wait ? ' ghost' : '') + '" data-act="nadeTap"' + (MG.wait ? ' disabled' : '') + '>💣 投掷！</button>';
  }
  function playBombHtml() {
    return '<div class="hud"><div class="back" data-act="mgExit">←</div><div class="bar"><i style="width:' + Math.round((MG.doneRounds / 3) * 100) + '%"></i></div><div class="cnt">' + Math.min(3, MG.doneRounds + 1) + '/3</div></div>' +
      '<div class="bhud"><div class="bh">🔐 第 <b class="y">' + Math.min(3, MG.doneRounds + 1) + '</b> / 3 轮</div><div class="bh" style="margin-left:auto">本轮 ' + MG.seq.length + ' 个按钮</div></div>' +
      '<div class="card flat" style="padding:12px 14px"><div class="b center" id="bstatus">' + esc(MG.bmsg || '看好了…') + '</div></div>' +
      '<div class="pads">' + [0, 1, 2, 3].map(function (i) { return '<button class="pad p' + i + '" data-act="bombTap" data-arg="' + i + '"></button>'; }).join('') + '</div>';
  }
  function gameDoneHtml() {
    var win = MG.won;
    var title = win ? (MG.box ? '空投到手！' : '挑战成功！') : (MG.box ? '没成功，箱子还在' : '差一点！');
    var chick = MG.box ? '📦' : (win ? '🏆' : '💪');
    var sub = '';
    if (MG.k === 'loot') sub = '舔到 ' + MG.score + ' 个 / 需要 ' + MG.need;
    else if (MG.k === 'sniper') sub = '击杀 ' + MG.kills + ' · 误伤 ' + MG.friendly + ' / 需要 ' + MG.need + ' 杀';
    else if (MG.k === 'nade') sub = '命中 ' + MG.score + ' / 5 · 完美 ' + MG.perfect;
    else sub = '拆掉 ' + MG.score + ' / ' + MG.need + ' 轮';
    var h = '<div class="result-hero ' + (win ? 'win' : 'lose') + '"><div class="chick">' + chick + '</div><div class="rtitle">' + title + '</div><div class="rsub">' + sub + '</div>' +
      (MG.gain ? '<div><span class="rrank">+ ' + MG.gain + ' 🪙</span></div>' : '') +
      (MG.ticket ? '<div class="mt8"><span class="rrank">5 元零花钱券</span></div>' : '') +
      (MG.newBest ? '<div class="mt8"><span class="chip y">🏁 新纪录 ' + MG.score + '</span></div>' : '') + '</div>';
    if (MG.ticket) h += '<div class="card mt12" style="background:#0c1108"><div class="b">🎟️ 5 元零花钱券</div><div class="small muted mt8">把这 6 位口令给爸爸看，爸爸在「家长模式」里确认后，钱就到存钱罐啦。</div><div class="code mt12">' + MG.ticket.code + '</div><div class="small muted mt12 center">第 ' + MG.ticket.unitNo + ' 战区 · ' + esc(MG.ticket.unitName || '') + '</div></div>';
    if (MG.box && win && !MG.ticket) {
      var rest = REWARD_EVERY - (passedCount() % REWARD_EVERY === 0 ? REWARD_EVERY : passedCount() % REWARD_EVERY);
      h += '<div class="card mt12 center"><div class="small muted">再吃鸡 <b style="color:var(--y)">' + rest + '</b> 个战区，下一个空投箱里就有 5 元券 🎟️</div></div>';
    }
    if (!win && MG.box) h += '<div class="card mt12 center"><div class="small muted">箱子不会丢——直接「再来一次」，或回游戏中心再点它</div></div>';
    h += badgesCardFor(MG.badges);
    h += '<div class="mt16">' +
      (MG.ticket ? '<button class="btn" data-act="goPiggy">去存钱罐看看 →</button><div class="mt12"></div>' : '') +
      ((!MG.box || !win) ? '<button class="btn ' + (win ? 'ghost' : 'green') + '" data-act="mgAgain">🔁 ' + (MG.box ? '再舔一次' : '再来一局') + '</button><div class="mt12"></div>' : '') +
      '<button class="btn ghost" data-act="mgExit">回游戏中心</button></div>';
    return h;
  }
  function badgesCardFor(list) {
    if (!list || !list.length) return '';
    return '<div class="card mt12 glow"><div class="b">🏅 解锁成就 <span class="chip y" style="margin-left:6px">+' + (list.length * 20) + ' 🪙</span></div><div class="row wrap mt8">' +
      list.map(function (id) { var b = badgeById(id); return '<span class="chip y">' + b.icon + ' ' + esc(b.name) + '</span>'; }).join('') + '</div></div>';
  }

  // ---------------- 开始 / 重开
  function mgStart() {
    if (!MG || MG.state === 'playing') return;
    mgStopTimer();
    MG.state = 'playing'; MG.t0 = Date.now(); MG.newBest = false; MG.badges = null; MG.ticket = null; MG.gain = 0; MG.lastSec = 0;
    if (MG.k === 'loot') {
      var c = [0, { rate: .16, life: [900, 1250], need: 7, bomb: .08 }, { rate: .22, life: [700, 980], need: 9, bomb: .15 }, { rate: .28, life: [520, 760], need: 11, bomb: .22 }][MG.dif];
      MG.rate = c.rate; MG.life = c.life; MG.bombP = c.bomb; MG.need = MG.box ? 8 : c.need;
      MG.got = 0; MG.slots = [null, null, null, null, null, null, null, null, null]; MG.end = MG.t0 + 15000;
    } else if (MG.k === 'sniper') {
      var c2 = [0, { rate: .14, life: [1000, 1300], ally: .18, need: 6 }, { rate: .20, life: [750, 1050], ally: .25, need: 8 }, { rate: .27, life: [550, 800], ally: .32, need: 10 }][MG.dif];
      MG.rate = c2.rate; MG.life = c2.life; MG.allyP = c2.ally; MG.need = c2.need;
      MG.kills = 0; MG.friendly = 0; MG.slots = [null, null, null, null, null, null, null, null, null]; MG.end = MG.t0 + 15000;
    } else if (MG.k === 'nade') {
      var c3 = [0, { period: 1800, width: 30 }, { period: 1300, width: 22 }, { period: 950, width: 15 }][MG.dif];
      MG.period = c3.period; MG.width = c3.width; MG.need = 3;
      MG.hits = 0; MG.perfect = 0; MG.thrown = 0; MG.wait = false; MG.msg = ''; MG.msgCls = '';
      nadeZone(); MG.npos = 0;
    } else {
      var c4 = [0, { lens: [3, 3, 4], flash: 650, gap: 260 }, { lens: [4, 4, 5], flash: 520, gap: 200 }, { lens: [5, 5, 6], flash: 400, gap: 160 }][MG.dif];
      MG.lens = c4.lens; MG.flash = c4.flash; MG.gap = c4.gap;
      MG.doneRounds = 0; MG.roundIdx = 0; MG.accept = false; MG.need = 3;
      bombNewRound();
    }
    render(); window.scrollTo(0, 0);
    sfx('tap');
    mgTimer = setInterval(mgTick, MG.k === 'nade' ? 30 : 70);
    if (MG.k === 'bomb') mgLater(function () { bombPlayback(); }, 500);
  }
  function mgAgain() {
    if (!MG) return;
    MG.state = 'intro'; MG.touts = [];
    mgStart();
  }
  function mgTick() {
    if (!MG || MG.state !== 'playing') return;
    var now = Date.now();
    if (MG.k === 'loot') tickLoot(now);
    else if (MG.k === 'sniper') tickSniper(now);
    else if (MG.k === 'nade') tickNade(now);
  }
  function updHud(now) {
    if (!MG || MG.end == null) return;
    var left = Math.max(0, MG.end - now);
    var bar = document.getElementById('mgbar'); if (bar) bar.style.width = Math.max(0, left / 15000 * 100) + '%';
    var c = document.getElementById('mgtimer'); if (c) c.textContent = Math.ceil(left / 1000) + 's';
    if (left <= 5000 && left > 0) { var sec = Math.ceil(left / 1000); if (MG.lastSec !== sec) { MG.lastSec = sec; sfx('tick'); } }
  }

  // ---------------- ① 舔空投
  function tickLoot(now) {
    if (now > MG.end) { finishGame(); return; }
    for (var i = 0; i < 9; i++) {
      var s = MG.slots[i];
      if (s && now > s.until) {
        MG.slots[i] = null;
        var e = document.querySelector('.loot[data-arg="' + i + '"]');
        if (e) e.classList.remove('up', 'bomb');
      }
    }
    if (Math.random() < MG.rate) {
      var free = [];
      for (var j = 0; j < 9; j++) if (!MG.slots[j]) free.push(j);
      if (free.length) {
        var idx = pick(free), bomb = Math.random() < MG.bombP;
        MG.slots[idx] = { until: now + MG.life[0] + Math.random() * (MG.life[1] - MG.life[0]), bomb: bomb };
        var el = document.querySelector('.loot[data-arg="' + idx + '"]');
        if (el) {
          el.classList.add('up'); el.classList.toggle('bomb', bomb);
          if (el.firstChild) el.firstChild.textContent = bomb ? '💣' : pick(['📦', '🎁', '🎒', '🍗', '💊', '🧃']);
          sfx('up');
        }
      }
    }
    updHud(now);
  }
  function lootTap(idx) {
    if (!MG || MG.k !== 'loot' || MG.state !== 'playing') return;
    var s = MG.slots[idx];
    if (!s) { sfx('miss'); return; }
    MG.slots[idx] = null;
    var el = document.querySelector('.loot[data-arg="' + idx + '"]');
    if (el) el.classList.remove('up', 'bomb');
    if (s.bomb) {
      MG.got = Math.max(0, MG.got - 1);
      sfx('hurt'); shake();
    } else {
      MG.got++;
      sfx('loot', MG.got); buzz();
    }
    var sc = document.getElementById('mgscore'); if (sc) sc.textContent = MG.got;
    if (MG.got >= MG.need) { MG.state = 'ending'; mgLater(function () { MG.state = 'playing'; finishGame(); }, 260); }
  }

  // ---------------- ② 狙击靶场
  function tickSniper(now) {
    if (now > MG.end) { finishGame(); return; }
    for (var i = 0; i < 9; i++) {
      var s = MG.slots[i];
      if (s && now > s.until) {
        MG.slots[i] = null;
        var e = document.querySelector('.cell[data-arg="' + i + '"]');
        if (e) { e.classList.remove('up', 'ally'); if (e.firstChild) e.firstChild.textContent = ''; }
        if (!s.ally) { /* 漏掉就漏掉，不罚 */ }
      }
    }
    if (Math.random() < MG.rate) {
      var free = [];
      for (var j = 0; j < 9; j++) if (!MG.slots[j]) free.push(j);
      if (free.length) {
        var idx = pick(free), ally = Math.random() < MG.allyP;
        MG.slots[idx] = { until: now + MG.life[0] + Math.random() * (MG.life[1] - MG.life[0]), ally: ally };
        var el = document.querySelector('.cell[data-arg="' + idx + '"]');
        if (el) {
          el.classList.add('up'); el.classList.toggle('ally', ally);
          if (el.firstChild) el.firstChild.textContent = ally ? '🔵' : '🎯';
          sfx('up');
        }
      }
    }
    updHud(now);
  }
  function sniperHit(idx) {
    if (!MG || MG.k !== 'sniper' || MG.state !== 'playing') return;
    var s = MG.slots[idx];
    if (!s) { sfx('miss'); return; }
    MG.slots[idx] = null;
    var el = document.querySelector('.cell[data-arg="' + idx + '"]');
    if (el) { el.classList.remove('up', 'ally'); if (el.firstChild) el.firstChild.textContent = ''; }
    if (s.ally) {
      MG.friendly++; sfx('hurt'); shake(); fxKill('误伤队友！', '−2', true);
    } else {
      MG.kills++; sfx('kill'); fxKill('击杀！', '+1');
    }
    var kk = document.getElementById('sgk'); if (kk) kk.textContent = MG.kills;
    var ka = document.getElementById('sga'); if (ka) ka.textContent = MG.friendly;
    if (MG.kills >= MG.need) { MG.state = 'ending'; mgLater(function () { MG.state = 'playing'; finishGame(); }, 260); }
  }

  // ---------------- ③ 手雷投掷
  function nadeZone() {
    var w = MG.width;
    var lo = Math.round(8 + Math.random() * (84 - w));
    MG.zoneLo = lo; MG.zoneHi = lo + w;
    MG.phase = Math.random();
    MG.t0 = Date.now();
  }
  function tickNade(now) {
    if (MG.wait) return;
    var ph = ((now - MG.t0) / MG.period + MG.phase) % 1;
    if (ph < 0) ph += 1;
    var pos = ph < 0.5 ? ph * 200 : (1 - ph) * 200;
    MG.npos = pos;
    var el = document.getElementById('npointer'); if (el) el.style.left = pos.toFixed(1) + '%';
  }
  function nadeTap() {
    if (!MG || MG.k !== 'nade' || MG.state !== 'playing' || MG.wait) return;
    MG.wait = true;
    var pos = MG.npos || 0, lo = MG.zoneLo, hi = MG.zoneHi, res = 'miss';
    if (pos >= lo && pos <= hi) {
      MG.hits++; res = 'hit';
      if (Math.abs(pos - (lo + hi) / 2) <= (hi - lo) * 0.22) { res = 'perfect'; MG.perfect++; }
    }
    MG.thrown++;
    MG.msg = res === 'perfect' ? '✨ 完美命中！' : res === 'hit' ? '💥 命中！' : '❌ 偏了';
    MG.msgCls = res === 'miss' ? 'bad' : 'good';
    sfx(res === 'miss' ? 'miss' : 'loot', MG.hits + 1);
    render();
    mgLater(function () {
      if (!MG || MG.k !== 'nade' || MG.state !== 'playing') return;
      if (MG.thrown >= 5) { finishGame(); return; }
      MG.msg = ''; MG.msgCls = ''; MG.wait = false; nadeZone(); render();
    }, 800);
  }

  // ---------------- ④ 拆弹密码
  function bombNewRound() {
    var L = MG.lens[Math.min(MG.roundIdx, MG.lens.length - 1)];
    MG.seq = []; MG.input = [];
    for (var i = 0; i < L; i++) MG.seq.push(Math.floor(Math.random() * 4));
    MG.bmsg = '👀 看好了…';
    MG.accept = false;
  }
  function bombPlayback() {
    if (!MG || MG.k !== 'bomb' || MG.state !== 'playing') return;
    var seq = MG.seq, step = MG.flash + MG.gap;
    for (var i = 0; i < seq.length; i++) {
      (function (c, at) {
        mgLater(function () {
          if (!MG || MG.state !== 'playing') return;
          var el = document.querySelector('.pad[data-arg="' + c + '"]');
          if (el) el.classList.add('lit');
          sfx('tone', c);
        }, 300 + at * step);
        mgLater(function () {
          if (!MG || MG.state !== 'playing') return;
          var el = document.querySelector('.pad[data-arg="' + c + '"]');
          if (el) el.classList.remove('lit');
        }, 300 + at * step + MG.flash);
      })(seq[i], i);
    }
    mgLater(function () {
      if (!MG || MG.k !== 'bomb' || MG.state !== 'playing') return;
      MG.accept = true; MG.bmsg = '👉 轮到你了！';
      var st = document.getElementById('bstatus'); if (st) st.textContent = MG.bmsg;
    }, 300 + seq.length * step);
  }
  function bombTap(i) {
    if (!MG || MG.k !== 'bomb' || MG.state !== 'playing' || !MG.accept) return;
    var el = document.querySelector('.pad[data-arg="' + i + '"]');
    if (el) { el.classList.add('lit'); mgLater(function () { var e2 = document.querySelector('.pad[data-arg="' + i + '"]'); if (e2) e2.classList.remove('lit'); }, 170); }
    sfx('tone', i);
    MG.input.push(i);
    var k = MG.input.length;
    if (MG.seq[k - 1] !== i) {
      MG.accept = false; MG.bmsg = '❌ 顺序错了！';
      var st = document.getElementById('bstatus'); if (st) st.textContent = MG.bmsg;
      mgLater(function () { if (MG && MG.k === 'bomb' && MG.state === 'playing') finishGame(false); }, 600);
      return;
    }
    if (k === MG.seq.length) {
      MG.accept = false; MG.doneRounds++;
      mgLater(function () {
        if (!MG || MG.k !== 'bomb' || MG.state !== 'playing') return;
        if (MG.doneRounds >= 3) { finishGame(true); return; }
        MG.roundIdx = MG.doneRounds; bombNewRound(); render(); bombPlayback();
      }, 700);
    }
  }

  // ---------------- 结算（发奖励）
  function finishGame(okFlag) {
    mgStopTimer();
    if (!MG || MG.state === 'done') return;
    MG.state = 'done';
    var k = MG.k, dif = MG.dif, mul = (DIFFS[dif - 1] || DIFFS[1]).mul;
    var score = 0, need = MG.need || 3, won = false;
    if (k === 'loot') { score = MG.got; won = score >= need; }
    else if (k === 'sniper') { score = MG.kills; won = score >= need; }
    else if (k === 'nade') { score = MG.hits; won = score >= need; }
    else { score = MG.doneRounds; won = !!okFlag; }
    MG.score = score; MG.need = need; MG.won = won;
    var gain = 0;
    if (MG.box) {
      if (won) {
        var s = MG.supply, u = BY_ID[s.unitId], p = prog(u);
        p.rewarded = true;
        gain = 40 + score * 6;
        if (s.coupon && !p.couponPaid) {
          p.couponPaid = true;
          var t = { code: String(100000 + Math.floor(Math.random() * 900000)), t: Date.now(), unitNo: s.unitNo, unitName: s.unitName, amt: REWARD_AMT, status: 'pending' };
          S.tickets.unshift(t); MG.ticket = t;
        }
        S.supplies = supplies().filter(function (x) { return x.id !== s.id; });
        MG.opened = s; MG.supply = null;
        S.coins += gain;
      }
    } else {
      S.games = S.games || {}; S.games[k] = S.games[k] || {};
      if (score > (S.games[k][dif] || 0)) { S.games[k][dif] = score; MG.newBest = true; }
      if (won) {
        if (k === 'loot') gain = 10 + score * 3;
        else if (k === 'sniper') gain = Math.max(0, 12 + score * 4 - (MG.friendly || 0) * 3);
        else if (k === 'nade') gain = score * 8 + (MG.perfect || 0) * 6;
        else gain = 20 + score * 25;
        gain = Math.round(gain * mul);
      } else if (k !== 'bomb') {
        gain = Math.round(Math.max(0, score) * 1.5 * mul);
      }
      S.coins += gain;
    }
    MG.gain = gain;
    MG.badges = checkBadges();
    if (MG.badges && MG.badges.length) { S.coins += MG.badges.length * 20; MG.gain += MG.badges.length * 20; }
    save();
    render(); window.scrollTo(0, 0);
    if (won) { sfx('win'); confetti(50); } else sfx('no');
  }

  // ------------------------------------------------------------------ 军备库
  function viewArmory() {
    var wl = wrongList(), got = Object.keys(S.badges).length;
    var h = '<div class="topbar"><div class="brand"><div class="mark" style="font-size:15px">🎒</div><div class="grow"><h1>军备库</h1><div class="sub">战地医院 · 成就徽章 · 词典</div></div></div></div>';
    h += '<div class="card glow"><div class="row"><div class="mi" style="width:46px;height:46px;border-radius:12px;display:grid;place-items:center;font-size:24px;background:#0d1209;border:1px solid var(--line2);flex:none">🏥</div><div class="grow"><div class="b" style="font-size:17px">战地医院</div><div class="small muted">' + (wl.length ? wl.length + ' 个伤员等你救（错词答对一次就康复一点）' : '没有伤员，状态满格！') + '</div></div>' + (wl.length ? '<span class="chip r">' + wl.length + '</span>' : '<span class="chip g">满血</span>') + '</div>' +
      (wl.length ? '<div class="row mt12" style="gap:8px"><button class="btn red grow" data-act="startWrong" style="min-height:46px">🚑 开始救援（' + Math.min(8, wl.length) + ' 题）</button><button class="btn ghost" data-act="openWrong" style="min-height:46px;flex:none;padding:0 14px">名单</button></div>' : '') + '</div>';
    h += '<div class="mini mt12" data-act="openBadges"><div class="ic">🏅</div><div class="grow"><div class="tt">成就徽章</div><div class="ss">' + got + ' / ' + BADGES.length + ' 已解锁</div></div><div class="ar">›</div></div>';
    h += '<div class="sec-title">词典 · 查一查</div>';
    h += '<div class="card"><input class="tinput" id="dictQ" type="search" inputmode="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入英文或中文，比如 depend / 取消"><div id="dictList" class="wlist mt12"></div></div>';
    return h;
  }
  function dictListHtml(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) return '<div class="small muted">共 ' + fmtNum(PW.total) + ' 个词。输入英文或中文开始搜索。</div>';
    var out = [];
    for (var i = 0; i < UNITS.length && out.length < 40; i++) {
      var ws = UNITS[i].words;
      for (var j = 0; j < ws.length && out.length < 40; j++) {
        var w = ws[j], e = w.en.toLowerCase();
        if (e.indexOf(q) === 0 || w.zs.indexOf(q) >= 0 || w.zh.indexOf(q) >= 0) out.push({ w: w, u: UNITS[i], r: e.indexOf(q) === 0 ? 0 : 1 });
      }
    }
    if (!out.length) return '<div class="small muted">没找到「' + esc(q) + '」这个词。</div>';
    out.sort(function (a, b) { return a.r - b.r; });
    return '<div class="small muted" style="margin-bottom:8px">找到 ' + out.length + ' 个' + (out.length >= 40 ? '（只显示前 40 个）' : '') + '</div>' + out.map(function (it) {
      var w = it.w;
      return '<div class="led" data-act="say" data-arg="' + esc(w.en) + '"><div class="grow"><span class="we">' + esc(w.en) + '</span><span class="wi">' + esc(w.ipa || '') + '</span>' +
        '<div class="wz">' + esc(w.zh) + (w.more ? ' · ' + esc(w.more) : '') + '</div>' +
        '<div class="tiny dim">第 ' + it.u.no + ' 战区 · ' + esc(it.u.map.name) + ' · ' + esc(it.u.name) + '</div></div><span class="sp">🔊</span></div>';
    }).join('');
  }
  function refreshDict() {
    var inp = document.getElementById('dictQ'); if (!inp) return;
    inp.value = DICT.q || '';
    var list = document.getElementById('dictList');
    if (list) list.innerHTML = dictListHtml(DICT.q || '');
  }
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el && el.id === 'dictQ') {
      DICT.q = el.value;
      var list = document.getElementById('dictList');
      if (list) list.innerHTML = dictListHtml(el.value);
    }
  });

  function viewWrong() {
    var list = wrongList();
    return '<div class="uhead"><div class="back" data-act="back">←</div><div class="grow"><div class="uh-t">🏥 战地医院</div><div class="uh-s">答错一次送进来，复习时答对一次就康复一点</div></div><div class="chip r">' + list.length + '</div></div>' +
      (list.length
        ? '<div class="card wlist" style="padding:10px 10px 4px">' + list.map(function (it) {
            return '<div class="led" data-act="say" data-arg="' + esc(it.w.en) + '"><div class="grow"><span class="we">' + esc(it.w.en) + '</span><span class="wi">' + esc(it.w.ipa || '') + '</span>' +
              '<div class="wz">' + esc(it.w.zh) + '</div></div><span class="chip r" style="margin-right:6px">×' + it.c + '</span><span class="sp">🔊</span></div>';
          }).join('') + '</div>' +
          '<div class="mt16"><button class="btn red" data-act="startWrong">🚑 开始救援（' + Math.min(8, list.length) + ' 题）</button></div>'
        : '<div class="card center" style="padding:28px 18px"><div style="font-size:42px">🎉</div><div class="b mt8">战地医院空空的！</div><div class="small muted mt8">答题答错的词会出现在这里</div></div>');
  }
  function viewBadges() {
    var got = Object.keys(S.badges).length;
    return '<div class="uhead"><div class="back" data-act="back">←</div><div class="grow"><div class="uh-t">🏅 成就徽章</div><div class="uh-s">' + got + ' / ' + BADGES.length + ' 已解锁 · 🔥 连续签到 ' + streak() + ' 天</div></div></div>' +
      '<div class="bgrid">' + BADGES.map(function (b) {
        var on = !!S.badges[b.id];
        return '<div class="bitem' + (on ? ' on' : '') + '"><div class="e">' + b.icon + '</div><div class="t">' + esc(b.name) + '</div><div class="d">' + esc(b.desc) + '</div></div>';
      }).join('') + '</div>';
  }

  // ------------------------------------------------------------------ 基地 / 存钱罐
  function setrow(ic, t, s, act, arg) {
    return '<div class="setrow" data-act="' + act + '"' + (arg ? ' data-arg="' + arg + '"' : '') + '><div class="row grow" style="gap:10px"><span style="font-size:19px">' + ic + '</span><div class="grow"><div class="t">' + esc(t) + '</div><div class="s">' + esc(s) + '</div></div></div><span class="dim" style="font-size:18px">›</span></div>';
  }
  function viewBase() {
    var rk = rankOf(S.rp), bal = balance(), pend = pendingTickets().length;
    var h = '<div class="topbar"><div class="brand"><div class="mark" style="font-size:15px">🏆</div><div class="grow"><h1>基地</h1><div class="sub">段位 · 存钱罐 · 设置</div></div></div></div>';
    h += playerCardHtml();
    h += '<div class="card mt12" data-act="go" data-arg="piggy" style="background:linear-gradient(150deg,#232f16,#12180d);border-color:#3a4b24">' +
      '<div class="between"><div><div class="b" style="font-size:15px">💰 我的存钱罐</div><div class="small muted mt8">' + (pend ? '有 ' + pend + ' 张券等爸爸确认' : '每 ' + REWARD_EVERY + ' 个战区吃鸡 = ' + REWARD_AMT + ' 元') + '</div></div><div class="balance" style="font-size:34px">¥' + bal + '</div></div>' +
      (S.goal ? '<div class="bar mt12"><i style="width:' + Math.min(100, Math.round(bal / S.goal.amount * 100)) + '%"></i></div><div class="small muted mt8">🎯 ' + esc(S.goal.name) + ' ¥' + S.goal.amount + ' · 还差 ¥' + Math.max(0, S.goal.amount - bal) + '</div>'
        : '<div class="small muted mt8">点一下进去定个小目标 🎯</div>') + '</div>';
    h += '<div class="card mt12"><div class="between"><div class="b" style="font-size:15px">🎖️ 段位之路</div><span class="chip y">' + S.rp + ' 分</span></div><div class="mt12">' +
      TIERS.map(function (t, i) {
        var on = rk.ti >= i;
        return '<div class="row" style="padding:5px 0;gap:8px;opacity:' + (on ? 1 : .42) + '"><span style="width:26px;font-size:17px">' + t.e + '</span>' +
          '<span class="grow small b" style="color:' + (rk.ti === i ? t.c : 'inherit') + '">' + t.n + '</span>' +
          '<span class="tiny muted">' + (i * 300) + ' 分</span>' + (rk.ti > i ? '<span class="tiny" style="color:var(--grn)">✓</span>' : '') + '</div>';
      }).join('') + '</div></div>';
    h += '<div class="card mt12" style="padding:6px 14px">' +
      setrow('🏅', '成就徽章', Object.keys(S.badges).length + ' / ' + BADGES.length + ' 已解锁', 'openBadges') +
      setrow('🏥', '战地医院', wrongCount() + ' 个词待复习', 'openWrong') +
      setrow('⚙️', '设置', '名字 / 语速 / 音效', 'goSettings') +
      setrow('👨‍👩‍👦', '家长模式', '确认零花钱 / 学习报告', 'goParent') +
      '</div>';
    h += '<div class="center tiny muted mt16">和平单词 · THINK 1-3 + FCE · ' + PW.total + ' 词 · 全部数据只存在这台设备上</div>';
    return h;
  }
  function viewPiggy() {
    var bal = balance(), pend = pendingTickets();
    var h = '<div class="uhead"><div class="back" data-act="back">←</div><div class="grow"><div class="uh-t">💰 我的存钱罐</div><div class="uh-s">每 ' + REWARD_EVERY + ' 个战区吃鸡 → ' + REWARD_AMT + ' 元零花钱券</div></div><button class="btn sm ghost" data-act="goParent" style="flex:none">👨‍👩‍👦 家长</button></div>';
    h += '<div class="card glow" style="background:linear-gradient(160deg,#243117,#12180d)"><div class="small b muted">' + esc(S.name) + ' 现在存了</div><div class="balance">¥' + bal + '<span> 元</span></div>' +
      (S.goal ? '<div class="mt12"><div class="between small b"><span>🎯 ' + esc(S.goal.name) + '</span><span>' + Math.min(100, Math.round(bal / S.goal.amount * 100)) + '%</span></div><div class="bar mt8"><i style="width:' + Math.min(100, Math.round(bal / S.goal.amount * 100)) + '%"></i></div><div class="small muted mt8">存到 ¥' + S.goal.amount + ' 就能买，还差 ¥' + Math.max(0, S.goal.amount - bal) + '</div><button class="btn sm ghost mt12" data-act="setGoal">✏️ 修改小目标</button></div>'
        : '<button class="btn sm ghost mt12" data-act="setGoal">🎯 定一个小目标</button>') + '</div>';
    pend.forEach(function (t) {
      h += '<div class="card mt12"><div class="b">⏳ 等爸爸确认 · ¥' + t.amt + '</div><div class="small muted mt8">把这 6 位口令给爸爸看，爸爸在「家长模式」里确认后，钱就到账啦。</div><div class="code mt12">' + t.code + '</div><div class="small muted mt12 center">第 ' + t.unitNo + ' 战区 ' + esc(t.unitName || '') + ' · ' + fmtTime(t.t) + '</div></div>';
    });
    h += '<div class="card mt12 ledger"><div class="b">🧾 零花钱记录</div>';
    if (S.tickets.length) {
      h += S.tickets.map(function (t) {
        var st = t.status === 'paid' ? '<span class="amt">+¥' + t.amt + '</span>' : t.status === 'pending' ? '<span class="amt pending">待确认</span>' : '<span class="amt no">未给</span>';
        return '<div class="lrow"><span class="ic">' + (t.status === 'paid' ? '🪙' : t.status === 'pending' ? '⏳' : '🚫') + '</span><span class="grow"><span class="t">第 ' + t.unitNo + ' 战区 ' + esc(t.unitName || '') + '</span><div class="s">' + fmtTime(t.t) + ' · 口令 ' + t.code + '</div></span>' + st + '</div>';
      }).join('');
    } else h += '<div class="small muted mt8">还没有记录。每 ' + REWARD_EVERY + ' 个战区吃鸡就能拿到一张券，加油！</div>';
    h += '</div>';
    return h;
  }

  // ------------------------------------------------------------------ 设置
  function viewSettings() {
    var rates = [[0.85, '慢'], [1, '正常'], [1.15, '快']];
    var h = '<div class="uhead"><div class="back" data-act="back">←</div><div class="grow"><div class="uh-t">⚙️ 设置</div><div class="uh-s">名字 / 朗读 / 音效</div></div></div>';
    h += '<div class="card"><div class="setrow"><div class="grow"><div class="t">🧑‍✈️ 玩家名字</div><div class="s">显示在首页、成绩页和队友卡片</div></div><button class="btn sm ghost" data-act="setName" style="flex:none">' + esc(S.name) + ' ✏️</button></div></div>';
    h += '<div class="card mt12"><div class="b">🔊 朗读语速</div><div class="seg mt12">' + rates.map(function (r) {
      return '<button class="' + (S.rate === r[0] ? 'on' : '') + '" data-act="setRate" data-arg="' + r[0] + '">' + r[1] + '</button>';
    }).join('') + '</div><button class="btn ghost sm mt12" data-act="testSay">试一试朗读 “Winner winner, chicken dinner!”</button></div>';
    h += '<div class="card mt12"><div class="setrow"><div class="grow"><div class="t">音效</div><div class="s">枪声、命中、答对答错提示音</div></div><button class="btn sm ' + (S.sfx ? '' : 'ghost') + '" data-act="toggleSfx" style="flex:none">' + (S.sfx ? '开' : '关') + '</button></div>' +
      '<div class="setrow"><div class="grow"><div class="t">🎵 空投音乐</div><div class="s">舔空投时的背景音乐</div></div><button class="btn sm ' + (S.music === false ? 'ghost' : '') + '" data-act="toggleMusic" style="flex:none">' + (S.music === false ? '关' : '开') + '</button></div></div>';
    h += '<div class="card mt12"><button class="btn ghost" data-act="goParent">👨‍👩‍👦 家长模式</button><div class="mt12"></div><button class="btn ghost" data-act="go" data-arg="piggy">💰 我的存钱罐</button></div>';
    h += '<div class="card mt12" style="text-align:center"><div class="b">🍗 和平单词 · THINK 吃鸡战场</div><div class="small muted mt8">' + fmtNum(PW.total) + ' 个词 · ' + UNITS.length + ' 个单元 · THINK 1-3 共 36 单元 + FCE 词库</div>' +
      '<div class="small muted mt8">词库：THINK 1st Edition 单元词表 · 墨墨「FCE 核心词 巧记速练」<br>音标 / 例句 / 搭配：Word Atlas（CC BY 4.0）</div>' +
      '<div class="small muted mt8">给 ' + esc(S.name) + ' 做的英语吃鸡战场 · 数据只存在本机</div></div>';
    return h;
  }

  // ------------------------------------------------------------------ 家长模式
  function goParent() { parentOk = false; pinBuf = ''; nav('parent'); }
  function pin(k) {
    if (k === '清空') { pinBuf = ''; render(); return; }
    if (k === '⌫') { pinBuf = pinBuf.slice(0, -1); render(); return; }
    if (pinBuf.length >= 4) return;
    pinBuf += k;
    sfx('tap');
    if (pinBuf.length === 4) {
      if (pinBuf === S.pin) { parentOk = true; render(); }
      else { pinBuf = ''; toast('密码不对哦'); sfx('no'); render(); }
      return;
    }
    render();
  }
  function last7() {
    var out = [];
    for (var i = 6; i >= 0; i--) { var d = new Date(); d.setDate(d.getDate() - i); out.push({ k: dayKey(d), d: d }); }
    return out;
  }
  function reportHtml() {
    var days = last7(), words = 0, quizzes = 0, totalQ = 0, correct = 0, active = 0, maxW = 0;
    days.forEach(function (x) {
      var r = S.days[x.k]; x.r = r || null;
      if (!r) return;
      words += r.w || 0; quizzes += r.q || 0; totalQ += r.t || 0; correct += r.c || 0;
      if ((r.w || 0) + (r.q || 0) > 0) active++;
      if ((r.w || 0) > maxW) maxW = r.w || 0;
    });
    var acc = totalQ ? Math.round(correct / totalQ * 100) : 0;
    var bars = days.map(function (x) {
      var h = maxW ? Math.round(((x.r ? (x.r.w || 0) : 0) / maxW) * 100) : 0;
      return '<div class="bcol"><div class="bbar"><i style="height:' + h + '%"></i></div><div class="blbl">' + (x.d.getMonth() + 1) + '/' + x.d.getDate() + '</div></div>';
    }).join('');
    var wl = wrongList().slice(0, 8);
    return '<div class="rgrid">' +
        '<div class="rbox"><div class="rv">' + active + '<span class="ru">天</span></div><div class="rl">本周学习</div></div>' +
        '<div class="rbox"><div class="rv">' + words + '<span class="ru">词</span></div><div class="rl">学过的词</div></div>' +
        '<div class="rbox"><div class="rv">' + acc + '<span class="ru">%</span></div><div class="rl">答题正确率</div></div>' +
        '<div class="rbox"><div class="rv">' + streak() + '<span class="ru">天</span></div><div class="rl">连续签到</div></div>' +
      '</div>' +
      '<div class="bchart mt12">' + bars + '</div>' +
      (wl.length
        ? '<div class="mt12"><div class="small b">还要加强的词</div><div class="row wrap mt8">' + wl.map(function (it) { return '<span class="chip" style="margin:0 6px 6px 0">' + esc(it.w.en) + ' ×' + it.c + '</span>'; }).join('') + '</div></div>'
        : '<div class="small muted mt12">没有错词，很棒！</div>');
  }
  function masteryHtml() {
    return MAPS.map(function (m) {
      var pass = 0, learned = 0, words = 0;
      m.units.forEach(function (u) { var p = prog(u); if (p.pass) pass++; learned += Math.min(p.learned, u.words.length); words += u.words.length; });
      var pct = Math.round(learned / words * 100);
      return '<div class="mt12"><div class="between small"><span class="b">' + m.icon + ' ' + esc(m.name) + '</span><span class="muted">' + pass + '/' + m.units.length + ' 战区 · ' + pct + '% · ' + learned + '/' + words + ' 词</span></div>' +
        '<div class="bar mt8"><i style="width:' + pct + '%"></i></div></div>';
    }).join('');
  }
  function viewParent() {
    if (!parentOk) {
      var dots = '';
      for (var i = 0; i < 4; i++) dots += '<div class="pdot' + (i < pinBuf.length ? ' on' : '') + '"></div>';
      var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '清空', '0', '⌫'];
      return '<div class="uhead"><div class="back" data-act="back">←</div><div class="grow"><div class="uh-t">👨‍👩‍👦 家长模式</div><div class="uh-s">确认零花钱 · 学习报告</div></div></div>' +
        '<div class="card center"><div class="b">输入家长密码</div><div class="small muted mt8">默认密码 8888</div>' +
        '<div class="pdots">' + dots + '</div>' +
        '<div class="pinpad">' + keys.map(function (k) { return '<button class="btn ghost" data-act="pin" data-arg="' + k + '">' + k + '</button>'; }).join('') + '</div></div>';
    }
    var pend = pendingTickets();
    var h = '<div class="uhead"><div class="back" data-act="back">←</div><div class="grow"><div class="uh-t">👨‍👩‍👦 家长模式</div><div class="uh-s">已解锁 · 只有你能看到</div></div></div>';
    h += '<div class="card"><div class="b">待确认的零花钱券</div>';
    if (pend.length) {
      pend.forEach(function (t) {
        h += '<div class="mt12">' +
          '<div class="row"><span style="font-size:26px">🎟️</span><div class="grow"><b>' + esc(S.name) + ' 申请提现</b><br><span class="small muted">第 ' + t.unitNo + ' 战区 ' + esc(t.unitName || '') + ' · ' + fmtTime(t.t) + '</span></div><span class="chip y">¥' + t.amt + '</span></div>' +
          '<div class="code mt12">' + t.code + '</div>' +
          '<div class="small muted mt8 center">核对孩子手机上的口令是否一致</div>' +
          '<button class="btn green mt12" data-act="confirmPay" data-arg="' + t.code + '">✅ 已经给他 ' + t.amt + ' 元</button>' +
          '<button class="btn ghost mt12" data-act="rejectPay" data-arg="' + t.code + '">先不给</button></div>';
      });
    } else h += '<div class="small muted mt8">现在没有待确认的券。孩子每吃鸡 ' + REWARD_EVERY + ' 个战区就会出一张。</div>';
    h += '</div>';
    h += '<div class="card mt12"><div class="b">📊 本周学习报告</div><div class="small muted mt8">最近 7 天 · 包含所有练习和排位</div><div class="mt12">' + reportHtml() + '</div></div>';
    h += '<div class="card mt12"><div class="b">📚 掌握度（按地图）</div>' + masteryHtml() + '</div>';
    h += '<div class="card mt12"><div class="b">👨‍👩‍👦 队友（每个战区一位）</div><div class="small muted mt8">✏️ 改名字 · 📷 换照片 · ↩️ 恢复默认</div>' +
      TEAM.map(function (pp) {
        var f = mateOf({ no: TEAM.indexOf(pp) + 1 });
        return '<div class="led mt8" style="display:flex;align-items:center;gap:6px;padding:8px 9px;border-radius:10px;background:var(--bg2);border:1px solid #1f2a16">' +
          '<img class="avatar-sm" src="' + f.img + '" alt="">' +
          '<span class="grow small b" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(f.name) + '</span>' +
          '<button class="btn sm ghost" data-act="famRename" data-arg="' + pp.id + '">✏️</button>' +
          '<button class="btn sm ghost" data-act="famPhoto" data-arg="' + pp.id + '">📷</button>' +
          '<button class="btn sm ghost" data-act="famReset" data-arg="' + pp.id + '">↩️</button></div>';
      }).join('') +
      '<input type="file" accept="image/*" id="famFile" style="display:none">' +
      '<div class="between mt12"><span class="small b">🧑‍✈️ 玩家名字</span><button class="btn sm" data-act="setName">' + esc(S.name) + ' ✏️</button></div></div>';
    h += '<div class="card mt12"><div class="b">🔐 家长设置</div><div class="small muted mt8">当前密码：••••（4 位数字）</div>' +
      '<button class="btn ghost mt12" data-act="changePin">修改家长密码</button>' +
      '<button class="btn ghost mt12" data-act="resetAll">清空全部学习进度和存钱罐</button></div>';
    return h;
  }
  function confirmPay(code) {
    for (var i = 0; i < S.tickets.length; i++) {
      var t = S.tickets[i];
      if (t.code === code && t.status === 'pending') {
        t.status = 'paid'; t.paidAt = Date.now(); save();
        var nb = checkBadges();
        sfx('ok');
        toast('已确认，' + t.amt + ' 元已到账 🎉' + (nb.length ? ' 解锁：' + nb.map(function (id) { return badgeById(id).name; }).join('、') : ''));
        render();
        return;
      }
    }
  }
  function rejectPay(code) {
    for (var i = 0; i < S.tickets.length; i++) {
      if (S.tickets[i].code === code && S.tickets[i].status === 'pending') { S.tickets[i].status = 'declined'; S.tickets[i].declinedAt = Date.now(); save(); break; }
    }
    toast('已取消这笔券'); render();
  }
  function changePin() {
    var np = window.prompt('输入新的 4 位数字密码', '');
    if (np === null) return;
    if (!/^\d{4}$/.test(np)) { toast('请输入 4 位数字'); return; }
    S.pin = np; save(); toast('密码已修改');
  }
  function resetAll() {
    if (!window.confirm('确定要清空全部学习进度和存钱罐吗？（家长密码保留）')) return;
    var pinKeep = S.pin;
    S = defaults(); S.pin = pinKeep; save();
    parentOk = false; pinBuf = ''; HIST = [];
    V = { name: 'home', u: null, m: null, tab: 'home' };
    render(); window.scrollTo(0, 0);
    toast('已清空');
  }
  // 选照片
  var famPick = null;
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || el.id !== 'famFile' || !el.files || !el.files[0] || !famPick) return;
    var id = famPick; famPick = null;
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement('canvas'); c.width = 240; c.height = 240;
          var ctx = c.getContext('2d');
          var side = Math.min(img.width, img.height);
          ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 240, 240);
          var url = c.toDataURL('image/jpeg', 0.82);
          S.team = S.team || {}; S.team[id] = S.team[id] || {};
          S.team[id].img = url; save(); render(); toast('照片已更新 🎉');
        } catch (err) { toast('照片处理失败'); }
      };
      img.onerror = function () { toast('这张图读不出来'); };
      img.src = fr.result;
    };
    fr.readAsDataURL(el.files[0]);
  });

  // ------------------------------------------------------------------ 动作表
  var ACT = {
    go: function (a) { if (a === 'maps' || a === 'drops' || a === 'armory' || a === 'base' || a === 'home') { V.tab = a; HIST = []; nav(a, { noHist: true }); } else nav(a); },
    back: function () { back(); },
    goMap: function (a) { nav('map', { m: a }); },
    openUnit: function (a) {
      var u = BY_ID[a]; if (!u) return;
      musStop();
      V = { name: 'unit', u: a, m: u.map.id, tab: V.tab === 'home' ? 'home' : V.tab };
      render(); window.scrollTo(0, 0);
    },
    backToMap: function () { var u = BY_ID[V.u]; nav('map', { m: u ? u.map.id : V.m }); },
    backUnit: function () {
      var u = BY_ID[V.u];
      musStop();
      V = { name: 'unit', u: u ? u.id : V.u, m: u ? u.map.id : V.m, tab: V.tab };
      render(); window.scrollTo(0, 0);
    },
    say: function (a) { speak(a); },
    saySlow: function (a) { speak(a, true); },
    startLearn: function () { startLearn(); },
    nextWord: function () { if (G && G.i < BY_ID[V.u].words.length - 1) { G.i++; render(); window.scrollTo(0, 0); autoSay(); } },
    prevWord: function () { if (G && G.i > 0) { G.i--; render(); window.scrollTo(0, 0); autoSay(); } },
    finishLearn: function () { finishLearn(); },
    recWord: function (a) { recOpen(a); },
    recClose: function () { recClose(); },
    recToggle: function () { recToggle(); },
    recSay: function () { if (REC.w) speak(REC.w.en); },
    recPlay: function () { recPlayMine(); },
    recCompare: function () { if (REC.w) speak(REC.w.en, false, function () { setTimeout(recPlayMine, 260); }); },
    recRate: function (a) { recRate(a); },
    startQuiz: function (a) { startQuiz(a || 'quiz'); },
    answer: function (a) { answer(parseInt(a, 10)); },
    build: function (a) {
      if (!G || G.state !== 'ask') return;
      var q = G.qs[G.i], i = parseInt(a, 10);
      if (q.k !== 'spell' || q.built.indexOf(i) >= 0) return;
      q.built.push(i); sfx('tap'); render();
    },
    unbuild: function (a) {
      if (!G || G.state !== 'ask') return;
      var q = G.qs[G.i], i = parseInt(a, 10);
      if (q.k !== 'spell' || i >= q.built.length) return;
      q.built.splice(i, 1); sfx('tap'); render();
    },
    checkSpell: function () { checkSpell(); },
    quizExit: function () {
      if (!G) { nav('home'); return; }
      if (G.kind === 'wrong') { nav('armory'); return; }
      if (G.kind === 'boss' || !G.unit) { nav('home'); return; }
      var u = G.unit;
      V = { name: 'unit', u: u.id, m: u.map.id, tab: V.tab };
      render(); window.scrollTo(0, 0);
    },
    retryQuiz: function () {
      if (!G) { nav('home'); return; }
      if (G.kind === 'boss') { startBoss(); return; }
      if (G.kind === 'wrong') { startWrong(); return; }
      if (G.kind === 'practice') { if (!V.u && G.unit) V.u = G.unit.id; startQuiz(G.mode); return; }
      if (G.kind === 'quiz') { if (G.unit) V.u = G.unit.id; startQuiz('quiz'); return; }
      nav('home');
    },
    startBoss: function () { startBoss(); },
    startWrong: function () { startWrong(); },
    openAirdrop: function (a) { openAirdrop(a); },
    openSupply: function (a) { openSupply(a); },
    openGame: function (a) { openGame(a, null); },
    mgStart: function () { mgStart(); },
    mgAgain: function () { mgAgain(); },
    mgExit: function () { mgExit(); },
    setGdif: function (a) { setGdif(a); },
    setCur: function (a) { if (BY_ID[a]) { S.cur = a; save(); toast('📍 已设为你正在学的单元'); render(); window.scrollTo(0, 0); } },
    loot: function (a) { lootTap(parseInt(a, 10)); },
    sniperHit: function (a) { sniperHit(parseInt(a, 10)); },
    nadeTap: function () { nadeTap(); },
    bombTap: function (a) { bombTap(parseInt(a, 10)); },
    goPiggy: function () { nav('piggy'); },
    openWrong: function () { nav('wrong'); },
    openBadges: function () { nav('badges'); },
    goSettings: function () { nav('settings'); },
    goParent: function () { goParent(); },
    pin: function (a) { pin(a); },
    confirmPay: function (a) { confirmPay(a); },
    rejectPay: function (a) { rejectPay(a); },
    changePin: function () { changePin(); },
    resetAll: function () { resetAll(); },
    setRate: function (a) { S.rate = parseFloat(a); save(); render(); },
    toggleSfx: function () { S.sfx = !S.sfx; save(); render(); if (S.sfx) sfx('ok'); },
    toggleMusic: function () { S.music = (S.music === false); save(); render(); if (S.music) sfx('ok'); },
    testSay: function () { speak('Winner winner, chicken dinner!'); },
    setName: function () {
      var n = window.prompt('玩家名字', S.name || '珈恒');
      if (n === null) return;
      n = n.trim().slice(0, 8);
      if (!n) return;
      S.name = n; save(); render(); toast('好的，' + n + '！');
    },
    setGoal: function () {
      var n = window.prompt('想攒钱买什么？（留空 = 取消目标）', S.goal ? S.goal.name : '');
      if (n === null) return;
      n = n.trim().slice(0, 12);
      if (!n) { S.goal = null; save(); render(); return; }
      var a = parseInt(window.prompt('要多少钱？', String(S.goal ? S.goal.amount : 100)), 10);
      if (!a || a < 5) a = 100;
      S.goal = { name: n, amount: a };
      save(); render(); toast('小目标：' + n);
    },
    famRename: function (a) {
      var base = null; TEAM.forEach(function (x) { if (x.id === a) base = x; });
      if (!base) return;
      var f = mateOf({ no: TEAM.indexOf(base) + 1 });
      var n = window.prompt('改成什么名字？', f.name);
      if (n === null) return;
      n = n.trim().slice(0, 12); if (!n) return;
      S.team = S.team || {}; S.team[a] = S.team[a] || {};
      S.team[a].name = n; save(); render(); toast('已改名：' + n);
    },
    famReset: function (a) {
      if (S.team && S.team[a]) { delete S.team[a]; save(); render(); toast('已恢复默认'); }
    },
    famPhoto: function (a) {
      famPick = a;
      var el = document.getElementById('famFile');
      if (el) { el.value = ''; el.click(); }
    }
  };

  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act');
    var arg = el.getAttribute('data-arg');
    if (ACT[act]) { e.preventDefault(); ACT[act](arg, el, e); }
  });

  // ------------------------------------------------------------------ 启动
  window.addEventListener('load', function () {
    render();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  });
  // 调试用
  window.__pw = { S: function () { return S; }, V: function () { return V; }, G: function () { return G; }, MG: function () { return MG; }, ACT: ACT };
})();
