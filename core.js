/* 配信ガチャ 共通部分
 * - ギフトは しづリンク(自作)から ntfy の合言葉チャンネル経由で受け取る(TikFinityは使わない 2026-12-15)
 * - 操作パネル(controller.html)の設定を localStorage + BroadcastChannel で受け取る
 * - 重み付き抽選、順番待ち、効果音(WebAudioで生成)、1つの時計で毎コマ描画
 */
(function () {
  'use strict';

  const STORE_KEY = 'shizu-gacha-settings-livestudio-v2'; // 2026-12-15 1/499ガチャに変えたので、前の保存は使わない
  const CHANNEL = 'shizu-gacha';

  // LIVE Studio用:OBSの操作パネルが無くても動くよう、今のOBSの設定(2026-12-05時点)を最初から入れてある
  const DEFAULTS = {
    volume: 0.6,
    tikfinityPort: 21213,
    gachas: {
      nozoki: { enabled: true, gift: 'ゲームコントローラー', outcomes: { miss: 423, near: 75, hit: 1 } }, // 1/499ガチャ:当たり(即耐久)は499回に1回。おしいは演出だけ
      tsuki: { enabled: false, gift: '', outcomes: { miss: 84, near: 15, hit: 1 } },
      camera: { enabled: true, gift: 'Flying Jets', dim: true, outcomes: { hazure: 60, atari: 30, ootari: 9, premium: 1 } },
    },
  };

  function deepMerge(base, over) {
    if (!over || typeof over !== 'object') return JSON.parse(JSON.stringify(base));
    const out = Array.isArray(base) ? [] : {};
    for (const k of Object.keys(base)) {
      const b = base[k];
      const o = over[k];
      if (b && typeof b === 'object' && !Array.isArray(b)) out[k] = deepMerge(b, o);
      else out[k] = o === undefined ? b : o;
    }
    return out;
  }

  function loadSettings() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { raw = null; }
    return deepMerge(DEFAULTS, raw);
  }
  // ---- OBS の中で操作パネル(ドック)とガチャ(ソース)をつなぐ:OBS WebSocket の「みんなに知らせる」機能を使う
  // (OBSのドックとソースは別々の仕切りの中で動くので、BroadcastChannel や localStorage では届かない)
  function sha256b64(str) {
    // OBSのブラウザソースでは crypto.subtle が使えないので自前で計算する
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const bytes = Array.from(new TextEncoder().encode(str));
    const bl = bytes.length * 8;
    bytes.push(0x80); while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bl >>> (i * 8)) & 255);
    let h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const w = new Array(64), ror = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < bytes.length; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = (bytes[o+i*4] << 24) | (bytes[o+i*4+1] << 16) | (bytes[o+i*4+2] << 8) | bytes[o+i*4+3];
      for (let i = 16; i < 64; i++) { const s0 = ror(w[i-15],7) ^ ror(w[i-15],18) ^ (w[i-15] >>> 3), s1 = ror(w[i-2],17) ^ ror(w[i-2],19) ^ (w[i-2] >>> 10); w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0; }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (hh + (ror(e,6) ^ ror(e,11) ^ ror(e,25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((ror(a,2) ^ ror(a,13) ^ ror(a,22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h = [h[0]+a|0, h[1]+b|0, h[2]+c|0, h[3]+d|0, h[4]+e|0, h[5]+f|0, h[6]+g|0, h[7]+hh|0];
    }
    let bin = ''; h.forEach((x) => { for (let i = 3; i >= 0; i--) bin += String.fromCharCode((x >>> (i * 8)) & 255); });
    return btoa(bin);
  }
  const ObsLink = {
    ws: null, ok: false, handlers: [], onStatus: null,
    start() {
      return; // ネット上に置く版はOBSにつながない(パスワードを外に出さないため)
      const conf = window.SHIZU_OBSWS || { port: 4455, password: '' };
      const open = () => {
        let ws;
        try { ws = new WebSocket('ws://127.0.0.1:' + (conf.port || 4455)); } catch (e) { setTimeout(open, 3000); return; }
        this.ws = ws;
        ws.onmessage = (ev) => {
          let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (m.op === 0) { // Hello → 名乗る(パスワードがあれば計算して送る)
            const d = { rpcVersion: 1, eventSubscriptions: 1 };
            if (m.d.authentication) d.authentication = sha256b64(sha256b64((conf.password || '') + m.d.authentication.salt) + m.d.authentication.challenge);
            ws.send(JSON.stringify({ op: 1, d }));
          } else if (m.op === 2) { this.ok = true; this.onStatus && this.onStatus(true); this.handlers.forEach((h) => h({ type: 'connected' })); }
          else if (m.op === 5 && m.d.eventType === 'CustomEvent' && m.d.eventData && m.d.eventData.app === 'shizu-gacha') {
            this.handlers.forEach((h) => h(m.d.eventData.msg));
          }
        };
        ws.onclose = () => { this.ok = false; this.onStatus && this.onStatus(false); setTimeout(open, 3000); };
        ws.onerror = () => {};
      };
      open();
    },
    send(msg) {
      if (!this.ok || !this.ws) return false;
      this.ws.send(JSON.stringify({ op: 6, d: { requestType: 'BroadcastCustomEvent', requestId: 'g' + Date.now() + Math.random(), requestData: { eventData: { app: 'shizu-gacha', msg } } } }));
      return true;
    },
    on(fn) { this.handlers.push(fn); },
  };

  // 操作パネル → ガチャへの命令(テスト・順番待けし)。BroadcastChannel が届かない環境でも動くよう localStorage にも書く
  const CMD_KEY = 'shizu-gacha-cmd-v1';
  function sendCommand(m) {
    const msg = { ...m, n: Date.now() + '-' + Math.random().toString(36).slice(2) };
    try { const bc = new BroadcastChannel(CHANNEL); bc.postMessage(msg); bc.close(); } catch (e) {}
    try { localStorage.setItem(CMD_KEY, JSON.stringify(msg)); } catch (e) {}
    ObsLink.send(msg);
  }
  function saveSettings(s, quiet) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* OBS外などで保存できない時は無視 */ }
    if (quiet) return;
    try { const bc = new BroadcastChannel(CHANNEL); bc.postMessage({ type: 'settings', settings: s }); bc.close(); } catch (e) {}
    ObsLink.send({ type: 'settings', settings: s, n: 's' + Date.now() + Math.random() });
  }

  // ---------------------------------------------------------------- 抽選
  function roll(outcomes) {
    const entries = Object.entries(outcomes).filter(([, w]) => Number(w) > 0);
    const total = entries.reduce((a, [, w]) => a + Number(w), 0);
    let r = Math.random() * total;
    for (const [k, w] of entries) {
      r -= Number(w);
      if (r < 0) return k;
    }
    return entries.length ? entries[entries.length - 1][0] : null;
  }

  // ---------------------------------------------------------------- 効果音(素材ファイル不要・その場で合成)
  let actx = null;
  let offline = null; // 見本動画用:音をファイルに書き出すとき
  function ac() {
    if (offline) return offline;
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  // ---- 効果音ファイル(se.js に入っている音)を、音を鳴らす場所ごとに読み込んでおく
  const seBuffers = new Map();
  function loadSE(c) {
    if (!c || !window.SHIZU_SE) return Promise.resolve();
    if (seBuffers.has(c)) return seBuffers.get(c).ready;
    const entry = { bufs: {}, ready: null };
    entry.ready = Promise.all(Object.entries(window.SHIZU_SE).map(([k, b64]) => {
      const bin = atob(b64), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return new Promise((res) => c.decodeAudioData(u8.buffer, (buf) => { entry.bufs[k] = buf; res(); }, () => res()));
    }));
    // 2026-12-16 パチの音(しづリンクの sounds\pachi)を「p_名前」で足す。しづリンクが動いていないときは鳴らないだけ
    entry.ready = Promise.all([entry.ready, ...['spin','pi','reach','heart','kyuin','doon','impact','jajean','oshii','step1','step2','step3','step4','step5','fanfare']
      .map((k) => fetch('http://127.0.0.1:8787/pachi_se/' + k + '.mp3').then((r) => (r.ok ? r.arrayBuffer() : null)).then((ab) => ab && new Promise((res) =>
        c.decodeAudioData(ab, (buf) => { entry.bufs['p_' + k] = buf; res(); }, () => res()))).catch(() => {}))]);
    seBuffers.set(c, entry);
    return entry.ready;
  }

  const Sound = {
    volume: 0.6,
    // 効果音ファイルを鳴らす。rate で高さ(速さ)を変えられる。dur で途中で切る(最後は短くフェード)
    se(name, { at = 0, gain = 1, rate = 1, dur = 0, fade = 0.12, offset = 0 } = {}) {
      const c = ac(); if (!c) return;
      const entry = seBuffers.get(c); const buf = entry && entry.bufs[name];
      if (!buf) return;
      const t0 = c.currentTime + at;
      const s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
      const g = c.createGain(); g.gain.value = gain * this.volume;
      if (dur) { g.gain.setValueAtTime(gain * this.volume, t0 + Math.max(0, dur - fade)); g.gain.linearRampToValueAtTime(0.0001, t0 + dur); }
      s.connect(g).connect(c.destination);
      s.start(t0, offset); if (dur) s.stop(t0 + dur + 0.02);
    },
    tone(freq, dur, { type = 'sine', at = 0, gain = 0.3, slide = 0 } = {}) {
      const c = ac(); if (!c) return;
      const t0 = c.currentTime + at;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain * this.volume, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    },
    noise(dur, { at = 0, gain = 0.25, lp = 4000, hp = 200 } = {}) {
      const c = ac(); if (!c) return;
      const t0 = c.currentTime + at;
      const len = Math.floor(c.sampleRate * dur);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = c.createBufferSource(); s.buffer = buf;
      const f1 = c.createBiquadFilter(); f1.type = 'lowpass'; f1.frequency.value = lp;
      const f2 = c.createBiquadFilter(); f2.type = 'highpass'; f2.frequency.value = hp;
      const g = c.createGain(); g.gain.value = gain * this.volume;
      s.connect(f1).connect(f2).connect(g).connect(c.destination);
      s.start(t0);
    },
    riser(at, dur, f0 = 200, f1 = 1600, gain = 0.06) { this.tone(f0, dur, { type: 'sawtooth', at, gain, slide: f1 / f0 }); this.noise(dur, { at, gain: gain * 1.5, lp: 6000, hp: 1500 }); },
    impact(at, gain = 0.5) { this.tone(90, 0.5, { type: 'sine', at, gain, slide: 0.4 }); this.noise(0.35, { at, gain: gain * 0.9, lp: 9000, hp: 60 }); },
    coins(at, n = 10, gain = 0.06) { for (let i = 0; i < n; i++) this.tone(1800 + (i % 3) * 400, 0.08, { type: 'square', at: at + i * 0.07, gain }); },
    fanfare(at, gain = 0.16) { this.chord([523, 659, 784], 0.25, { type: 'square', at, gain: gain * 0.6, arp: 0.06 }); this.chord([1047, 1319, 1568, 2093], 1.4, { type: 'triangle', at: at + 0.25, gain, arp: 0.05 }); },
    chord(freqs, dur, opts = {}) { freqs.forEach((f, i) => this.tone(f, dur, { ...opts, at: (opts.at || 0) + i * (opts.arp || 0) })); },
  };

  // ---------------------------------------------------------------- ガチャ本体
  /**
   * def = {
   *   id: 'hikari',
   *   duration(result) -> 秒,
   *   draw(ctx, w, h, t, result, variant) : t=開始からの秒
   *   sounds(result, variant) : 開始時に予約する効果音
   *   variant(result) -> 演出の分岐(任意)
   * }
   */
  function createGacha(def) {
    // 文字のフォントを読み込んでから始める(最初のコマだけ別の字体になるのを防ぐ)
    const ready = document.fonts && document.fonts.load ? document.fonts.load('900 40px "ShizuGachaFont"').catch(() => {}) : Promise.resolve();
    // 絵(img フォルダ)も全部読み込んでから始める
    def.img = {};
    const imgs = Object.entries(def.images || {}).map(([k, src]) => new Promise((res) => {
      const im = new Image(); im.onload = () => { def.img[k] = im; res(); }; im.onerror = () => { console.warn('絵が読めません', src); res(); }; im.src = src;
    }));
    Promise.all([ready, ...imgs, loadSE(ac())]).then(() => startGacha(def));
  }

  function startGacha(def) {
    const params = new URLSearchParams(location.search);
    const capture = params.has('capture');
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');
    let settings = loadSettings();
    Sound.volume = settings.volume;

    const queue = [];
    let current = null; // {result, variant, start}
    let W = 0, H = 0, DPR = 1;

    function resize() {
      DPR = capture ? 1 : Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    }
    window.addEventListener('resize', resize);
    resize();

    function cfg() { return settings.gachas[def.id]; }

    function enqueue(result, who) {
      if (!result) result = roll(cfg().outcomes);
      queue.push({ result, who: who || '' });
      if (queue.length > 50) queue.shift();
    }

    function startNext(nowSec) {
      const item = queue.shift();
      const variant = def.variant ? def.variant(item.result) : 0;
      current = { result: item.result, variant, who: item.who, start: nowSec, dur: def.duration(item.result, variant) };
      if (!capture && def.sounds) def.sounds(Sound, item.result, variant);
    }

    function frame(nowSec) {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (!current && queue.length) startNext(nowSec);
      if (current) {
        const t = nowSec - current.start;
        if (t >= current.dur) {
          current = null;
          if (queue.length) { startNext(nowSec); def.draw(ctx, W, H, 0, current.result, current.variant, current.who); }
        } else {
          def.draw(ctx, W, H, t, current.result, current.variant, current.who);
        }
      }
    }

    // ---- 撮影用:時間を外から1コマずつ進める
    if (capture) {
      window.__gacha = {
        setup(result, variant) {
          current = { result, variant: variant || 0, who: 'テスト', start: 0, dur: def.duration(result, variant || 0) };
          return current.dur;
        },
        // 見本動画用:そのパターンの音を、配信と同じ作り方で wav にして返す(base64)
        async renderAudio(result, variant, seconds) {
          const sr = 48000;
          offline = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
          Sound.volume = 0.6;
          await loadSE(offline);
          if (def.sounds) def.sounds(Sound, result, variant || 0);
          const buf = await offline.startRendering();
          offline = null;
          const n = buf.length, ch = [buf.getChannelData(0), buf.getChannelData(1)];
          const out = new DataView(new ArrayBuffer(44 + n * 4));
          const w = (o, str) => { for (let i = 0; i < str.length; i++) out.setUint8(o + i, str.charCodeAt(i)); };
          w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
          out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, sr, true);
          out.setUint32(28, sr * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true);
          for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) out.setInt16(44 + i * 4 + c * 2, Math.max(-1, Math.min(1, ch[c][i])) * 32767, true);
          let bin = ''; const u8 = new Uint8Array(out.buffer);
          for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
          return btoa(bin);
        },
        render(t) {
          ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
          ctx.clearRect(0, 0, W, H);
          if (current && t < current.dur) def.draw(ctx, W, H, t, current.result, current.variant, current.who);
        },
      };
      return;
    }

    function loop(ms) {
      frame(ms / 1000);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);

    // ---- 操作パネルから(テスト・設定変更)。同じ命令が2回届いても1回だけ動かす
    const done = new Set();
    let lastCmd = null; try { lastCmd = localStorage.getItem(CMD_KEY); } catch (e) {}
    function handle(m) {
      if (!m) return;
      if (m.n) { if (done.has(m.n)) return; done.add(m.n); if (done.size > 200) done.clear(); }
      if (m.type === 'settings') { settings = deepMerge(DEFAULTS, m.settings); Sound.volume = settings.volume; saveSettings(settings, true); }
      if (m.type === 'test' && m.id === def.id) enqueue(m.result || null, m.who || 'テスト');
      if (m.type === 'clear') queue.length = 0;
    }
    try { const bc = new BroadcastChannel(CHANNEL); bc.onmessage = (ev) => handle(ev.data); } catch (e) {}
    // 操作パネル(ネット上)からの命令:ntfy の合言葉チャンネルで受け取る(LIVE Studioの中にも届く)
    (function () {
      const TOPIC = (new URLSearchParams(location.hash.slice(1))).get('k'); // 合言葉はアドレスの#k=の後ろ(ファイルには書かない)
      if (!TOPIC) return;
      let es = null;
      function open() {
        try { es = new EventSource('https://ntfy.sh/' + TOPIC + '/sse?since=' + Math.floor(Date.now() / 1000)); } catch (e) { setTimeout(open, 5000); return; }
        es.onmessage = (ev) => {
          let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
          if (d.event !== 'message') return;
          let body = null; try { body = JSON.parse(d.message); } catch (e) { body = null; }
          if (!body) { try { const q = new URLSearchParams(d.message); if ([...q.keys()].length) body = Object.fromEntries(q); } catch (e) {} }
          if (body && ['settings', 'test', 'clear'].includes(body.type)) { handle(body); return; }
          // しづリンク(自作。LIVE Studio用起動.bat)から:タイトル nozoki / camera でどのガチャかを決める
          // (TikFinityのWebhookの ?title= も同じ形なので、そのまま受け取れる)
          const title = String(d.title || '').trim().toLowerCase();
          const g = normalizeGift(body || {});
          const key = 'w' + (d.id || '');
          if (done.has(key)) return; done.add(key);
          if (title) { if (title !== def.id) return; }
          else { const c = cfg(); if (!c.gift || !giftMatches(c.gift, g)) return; }
          if (!cfg().enabled) return;
          const n = Math.min(20, g.repeatCount || 1);
          for (let i = 0; i < n; i++) enqueue(null, g.nickname || '');
        };
        es.onerror = () => { try { es.close(); } catch (e) {} setTimeout(open, 5000); };
      }
      open();
    })();
    // OBSの中:WebSocketで受け取る。つながったら操作パネルに「設定ちょうだい」と言う
    ObsLink.on((m) => { if (m && m.type === 'connected') ObsLink.send({ type: 'hello', id: def.id }); else handle(m); });
    ObsLink.start();
    function checkStore() {
      try {
        const raw = localStorage.getItem(CMD_KEY);
        if (raw && raw !== lastCmd) { lastCmd = raw; handle(JSON.parse(raw)); }
        const st = loadSettings(); settings = st; Sound.volume = st.volume;
      } catch (e) {}
    }
    window.addEventListener('storage', checkStore);
    setInterval(checkStore, 700);   // 通知が来ない環境のための見回り

    // ギフトは しづリンク → ntfy で受け取る(上)。TikFinityには直接つながない(2026-12-15 本人「TikFinityのやってることを全部自作で」)
  }

  // ---------------------------------------------------------------- TikFinity Event API
  function normalizeGift(msg) {
    const d = msg && msg.data && typeof msg.data === 'object' ? msg.data : msg || {};
    const gd = d.giftDetails || d.extendedGiftInfo || {};
    return {
      giftName: d.giftName || d.gift_name || gd.giftName || gd.name || '',
      giftId: d.giftId || d.gift_id || gd.giftId || gd.id || '',
      giftType: Number(d.giftType !== undefined ? d.giftType : gd.giftType !== undefined ? gd.giftType : gd.type) || 0,
      repeatCount: Math.max(1, Math.floor(Number(d.repeatCount || d.repeat_count || d.comboCount || 1))),
      repeatEnd: Boolean(d.repeatEnd || d.repeat_end),
      nickname: d.nickname || (d.user && d.user.nickname) || d.uniqueId || '',
    };
  }
  // ギフト名の日本語⇔英語(TikFinityは英語名で送ってくることが多いので、どちらで登録しても回るようにする)
  const GIFT_ALIASES = {
    'ゲームコントローラー': 'game controller',
    'フライングジェット': 'flying jets',
    'バニーdj': 'bunny dj',
    'バラ': 'rose',
  };
  function norm(x) { return String(x || '').normalize('NFKC').trim().toLowerCase(); }
  function giftMatches(setting, g) {
    const names = String(setting || '').split(/[,、]/).map(norm).filter(Boolean);
    const got = norm(g.giftName);
    for (const n of names) {
      if (n === got || n === String(g.giftId)) return true;
      if (GIFT_ALIASES[n] && GIFT_ALIASES[n] === got) return true;
      for (const k in GIFT_ALIASES) if (GIFT_ALIASES[k] === n && k === got) return true;
    }
    return false;
  }
  // opts.onStatus(つながったか) / opts.onAnyGift(届いたギフト全部) は操作パネル用
  function connectTikFinity(port, onGift, opts) {
    opts = opts || {};
    let ws;
    function open() {
      try { ws = new WebSocket('ws://127.0.0.1:' + (port || 21213) + '/'); } catch (e) { if (opts.onStatus) opts.onStatus(false); setTimeout(open, 3000); return; }
      ws.onopen = () => { if (opts.onStatus) opts.onStatus(true); };
      ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        const type = String(msg.event || msg.type || (msg.data && (msg.data.event || msg.data.type)) || '').toLowerCase();
        if (type !== 'gift') return;
        const g = normalizeGift(msg);
        if (opts.onAnyGift) { try { opts.onAnyGift(g); } catch (e) {} }
        // 連打できるギフト(giftType 1)は、連打が終わった時に回数ぶんまとめて回す
        if (g.giftType === 1 && !g.repeatEnd) return;
        onGift(g);
      };
      ws.onclose = () => { if (opts.onStatus) opts.onStatus(false); setTimeout(open, 3000); };
      ws.onerror = () => { try { ws.close(); } catch (e) {} };
    }
    open();
  }

  // ---------------------------------------------------------------- 描画の小道具
  const E = {
    clamp: (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)),
    seg: (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a))),
    lerp: (a, b, x) => a + (b - a) * x,
    easeOut: (x) => 1 - Math.pow(1 - x, 3),
    easeIn: (x) => x * x * x,
    easeInOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    backOut: (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); },
    elastic: (x) => (x === 0 || x === 1 ? x : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
    rr(ctx, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    },
    // 決まった種から同じ乱数列を出す(毎コマ同じ紙吹雪にするため)
    rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); },
    // 結果の札(大きい文字・太い縁取り)
    label(ctx, text, x, y, size, { fill = '#fff', stroke = '#333', sub = '', subColor = '#fff', alpha = 1, scale = 1 } = {}) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y); ctx.scale(scale, scale);
      ctx.font = `900 ${size}px "ShizuGachaFont","Noto Sans CJK JP","Yu Gothic UI","Meiryo",sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.28; ctx.strokeStyle = '#fff'; ctx.strokeText(text, 0, 0);
      ctx.lineWidth = size * 0.16; ctx.strokeStyle = stroke; ctx.strokeText(text, 0, 0);
      ctx.fillStyle = fill; ctx.fillText(text, 0, 0);
      if (sub) {
        const s2 = size * 0.36;
        ctx.font = `800 ${s2}px "ShizuGachaFont","Noto Sans CJK JP","Yu Gothic UI","Meiryo",sans-serif`;
        ctx.lineWidth = s2 * 0.3; ctx.strokeStyle = stroke; ctx.strokeText(sub, 0, size * 0.78);
        ctx.fillStyle = subColor; ctx.fillText(sub, 0, size * 0.78);
      }
      ctx.restore();
    },
  };


  // 絵を真ん中基準で描く(w=横幅。h省略で元の比率)
  E.img = function (ctx, im, x, y, w, { rot = 0, alpha = 1, h = 0, sx = 1, sy = 1, filter = '' } = {}) {
    if (!im || alpha <= 0 || w <= 0) return;
    const hh = h || (w * im.height) / im.width;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(sx, sy);
    ctx.globalAlpha *= Math.min(1, alpha); if (filter) ctx.filter = filter;
    ctx.drawImage(im, -w / 2, -hh / 2, w, hh);
    ctx.restore();
  };

  // ================================================================ ドパ仕様の道具
  // 期待度の色: 0=青 1=緑 2=赤 3=金 4=虹
  const TIER = [
    { base: '#4DA3FF', dark: '#1F5FB8', light: '#BFE0FF' },
    { base: '#3DD47F', dark: '#16884A', light: '#C2F5D6' },
    { base: '#FF4D61', dark: '#B3172C', light: '#FFC7CE' },
    { base: '#FFC93C', dark: '#B9800A', light: '#FFF1BF' },
  ];
  function hsl(h, s, l) { return `hsl(${((h % 360) + 360) % 360},${s}%,${l}%)`; }
  function tierColor(i, t, which = 'base') {
    if (i >= 4) {
      const h = t * 260;
      return which === 'dark' ? hsl(h, 75, 38) : which === 'light' ? hsl(h + 40, 100, 88) : hsl(h, 95, 60);
    }
    return TIER[Math.max(0, Math.min(3, i))][which];
  }
  const D = {
    tierColor,
    hsl,
    // 画面全体のフラッシュ
    flash(ctx, W, H, a, color = '255,255,255') {
      if (a <= 0) return;
      ctx.save(); ctx.globalAlpha = 1; ctx.fillStyle = `rgba(${color},${Math.min(1, a)})`; ctx.fillRect(0, 0, W, H); ctx.restore();
    },
    // 後ろで回る光の線
    rays(ctx, x, y, r0, r1, n, rot, a, colorFn) {
      if (a <= 0) return;
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha *= Math.min(1, a);
      for (let i = 0; i < n; i++) {
        const an = (i / n) * Math.PI * 2, w = Math.PI / n * 0.55;
        ctx.beginPath();
        ctx.moveTo(Math.cos(an - w * 0.4) * r0, Math.sin(an - w * 0.4) * r0);
        ctx.lineTo(Math.cos(an - w) * r1, Math.sin(an - w) * r1);
        ctx.lineTo(Math.cos(an + w) * r1, Math.sin(an + w) * r1);
        ctx.lineTo(Math.cos(an + w * 0.4) * r0, Math.sin(an + w * 0.4) * r0);
        ctx.closePath();
        ctx.fillStyle = colorFn(i); ctx.fill();
      }
      ctx.restore();
    },
    // 集中線
    speedLines(ctx, x, y, W, H, a, t, color = '255,255,255') {
      if (a <= 0) return;
      const rnd = E.rng(Math.floor(t * 30) + 1);
      const R = Math.hypot(W, H);
      ctx.save(); ctx.globalAlpha *= Math.min(1, a);
      for (let i = 0; i < 70; i++) {
        const an = rnd() * Math.PI * 2, r0 = R * (0.18 + rnd() * 0.22), w = 0.004 + rnd() * 0.01;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(an) * r0, y + Math.sin(an) * r0);
        ctx.lineTo(x + Math.cos(an - w) * R, y + Math.sin(an - w) * R);
        ctx.lineTo(x + Math.cos(an + w) * R, y + Math.sin(an + w) * R);
        ctx.closePath(); ctx.fillStyle = `rgba(${color},${0.5 + rnd() * 0.5})`; ctx.fill();
      }
      ctx.restore();
    },
    star(ctx, x, y, R, rot, inner = 0.45) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + rot + (i * Math.PI) / 5, r = i % 2 ? R * inner : R;
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ctx.closePath();
    },
    // 回転して光るコイン
    coin(ctx, x, y, r, spin) {
      const sx = Math.abs(Math.cos(spin)) * 0.85 + 0.15;
      ctx.save(); ctx.translate(x, y); ctx.scale(sx, 1);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = '#E8A417'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, -r * 0.08, r * 0.86, 0, Math.PI * 2); ctx.fillStyle = '#FFD24A'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, -r * 0.08, r * 0.55, 0, Math.PI * 2); ctx.lineWidth = r * 0.14; ctx.strokeStyle = '#F0B323'; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.4, r * 0.18, r * 0.3, -0.6, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
      ctx.restore();
    },
    // コイン・星・紙吹雪のばらまき(seedで毎回同じ動き)
    burst(ctx, x, y, U, tt, { seed = 1, n = 80, speed = 1, gravity = 1, coins = 0.3, stars = 0.3, palette = null, life = 2.4, t = 0 } = {}) {
      if (tt <= 0) return;
      const rnd = E.rng(seed);
      for (let i = 0; i < n; i++) {
        const an = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.9;
        const v = U * speed * (2.2 + rnd() * 4.2);
        const delay = rnd() * 0.25;
        const tt2 = Math.max(0, tt - delay);
        if (tt2 <= 0) continue;
        const drag = 1 - Math.exp(-tt2 * 2.2);
        const px = x + Math.cos(an) * v * drag / 2.2 + Math.sin(tt2 * 3 + i) * U * 0.08 * tt2;
        const py = y + Math.sin(an) * v * drag / 2.2 + U * gravity * 1.4 * tt2 * tt2;
        const fade = 1 - E.seg(tt2, life * 0.75, life);
        if (fade <= 0) continue;
        const kind = rnd();
        ctx.save(); ctx.globalAlpha *= fade;
        if (kind < coins) {
          D.coin(ctx, px, py, U * (0.1 + rnd() * 0.06), tt2 * (6 + rnd() * 6));
        } else if (kind < coins + stars) {
          const c = palette ? palette[i % palette.length] : hsl(i * 47 + t * 200, 95, 62);
          D.star(ctx, px, py, U * (0.09 + rnd() * 0.07), tt2 * (rnd() * 6 - 3));
          ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = U * 0.02; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.stroke();
        } else {
          const c = palette ? palette[i % palette.length] : hsl(i * 67, 90, 62);
          ctx.translate(px, py); ctx.rotate(rnd() * 6 + tt2 * (rnd() * 10 - 5)); ctx.scale(Math.cos(tt2 * 8 + i), 1);
          ctx.fillStyle = c; ctx.fillRect(-U * 0.09, -U * 0.045, U * 0.18, U * 0.09);
        }
        ctx.restore();
      }
    },
    // きらめき(4本の光)
    // 全力キラキラ:範囲(楕円)の中で、たくさんの光がまたたく。大きい光には十字の光の筋
    glitter(ctx, cx, cy, rx, ry, t, { n = 20, size = 20, seed = 1, color = '#FFFFFF', alpha = 1, speed = 1 } = {}) {
      if (alpha <= 0 || n <= 0) return;
      const rnd = E.rng(seed);
      for (let i = 0; i < n; i++) {
        const an = rnd() * Math.PI * 2, rr = Math.sqrt(rnd());
        const x = cx + Math.cos(an) * rx * rr, y = cy + Math.sin(an) * ry * rr;
        const ph = rnd() * 6.28, sp = (3 + rnd() * 4) * speed, big = rnd();
        const b = Math.pow(Math.max(0, Math.sin(t * sp + ph)), 3);
        if (b < 0.02) continue;
        const r = size * (0.35 + big * 0.9) * (0.4 + 0.6 * b);
        const c = typeof color === 'function' ? color(i) : color;
        ctx.save(); ctx.globalAlpha *= Math.min(1, alpha * b);
        // ふわっとした光
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6);
        g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, Math.PI * 2); ctx.fill();
        // 十字の光の筋(大きい光だけ)
        if (big > 0.55) {
          ctx.strokeStyle = c; ctx.lineWidth = Math.max(1, r * 0.08); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x - r * 2.6, y); ctx.lineTo(x + r * 2.6, y); ctx.moveTo(x, y - r * 2.6); ctx.lineTo(x, y + r * 2.6); ctx.stroke();
        }
        ctx.restore();
        D.sparkle(ctx, x, y, r, Math.min(1, alpha * b), c);
        D.sparkle(ctx, x, y, r * 0.45, Math.min(1, alpha * b), '#FFFFFF');
      }
    },
    sparkle(ctx, x, y, r, a, color = '#FFFFFF') {
      if (a <= 0) return;
      ctx.save(); ctx.globalAlpha *= Math.min(1, a); ctx.translate(x, y);
      ctx.beginPath();
      ctx.moveTo(0, -r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.quadraticCurveTo(0, 0, 0, r); ctx.quadraticCurveTo(0, 0, -r, 0); ctx.quadraticCurveTo(0, 0, 0, -r);
      ctx.fillStyle = color; ctx.fill(); ctx.restore();
    },
  };

  window.ShizuGacha = { createGacha, loadSettings, saveSettings, sendCommand, ObsLink, roll, DEFAULTS, E, D, Sound, CHANNEL, connectTikFinity, giftMatches };
})();
