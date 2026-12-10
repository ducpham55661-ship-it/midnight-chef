// WebAudio engine: synthesized SFX + looping multi-track music. No audio files.
// API: resume, play(name), music(start, intensityFn), setOn(bool), on,
//      suspend(), unsuspend(), setTrack('menu'|'run'|'boss'|'final'), heartbeat(bool).
// music(false) stops and resets the selected track to 'run'; setTrack while stopped selects the track for the next music(true).
'use strict';
window.MC_AUDIO = (() => {
  const mute = /[?&]bot\b/.test(location.search);
  const LOOK = 0.1; // seconds scheduled ahead
  let A = null; // audio graph (ctx + buses)
  let on = true, held = false, musOn = true, gemRun = 0, gemLast = 0, sfxOn = true;
  const voices = new Map();
  let voice = null;
  const endsAt = (t) => { if (voice) voice.end = Math.max(voice.end, t); };
  const sfxDry = () => voice?.priority ? A.warning : A.sfx;
  const sfxWet = () => voice?.priority ? A.warningWet : A.sfxWet;
  const hb = { on: false, next: 0 };
  const newM = () => ({ playing: false, want: 'run', cur: null, st: 0, next: 0, bar: 0, fn: null, I: 0, timer: null });
  let M = newM();
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // ---------- graph ----------
  function graph(c) {
    const G = (v, to) => { const n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    const g = { c };
    g.out = G(on ? 1 : 0, c.destination);
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.18;
    comp.connect(g.out);
    g.pre = G(0.62, comp);
    g.sfx = G(0, g.pre);
    g.warning = G(0, g.pre);
    g.musLP = c.createBiquadFilter(); g.musLP.type = 'lowpass'; g.musLP.frequency.value = 18000; g.musLP.Q.value = 0.7; g.musLP.connect(g.pre);
    g.mus = G(musOn ? 0.4 : 0, g.musLP); // music bus sits under SFX
    g.mix = G(0, g.mus); // music fade in/out
    g.pad = G(1, g.mix); // pads/stabs, pumped by the kick
    // reverb (generated impulse, built once)
    const n = Math.floor(c.sampleRate * 1.7), ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
    const rv = c.createConvolver(); rv.buffer = ir; rv.connect(G(0.3, g.pre));
    g.rv = G(1, rv);
    // tempo delay
    g.dl = c.createDelay(1.5); g.dl.delayTime.value = 0.38;
    const dlp = c.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2800;
    const fb = G(0.33); g.dl.connect(dlp); dlp.connect(fb); fb.connect(g.dl); dlp.connect(G(0.45, g.pre));
    g.dlIn = G(1, g.dl);
    // music fx sends, faded together with the music
    g.fx = G(0); g.fxRv = G(0.22, g.rv); g.fxDl = G(1, g.dlIn); g.fx.connect(g.fxRv);
    g.mix.connect(g.fx); // whole mix gets a touch of reverb
    g.leadDl = G(0); g.leadDl.connect(g.fxDl); // lead -> delay (gated by music fade)
    g.sfxWet = G(0, g.rv);
    g.warningWet = G(0, g.rv);
    // one shared noise buffer (1 s), reused by every noise voice
    const nb = c.createBuffer(1, c.sampleRate, c.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    g.nb = nb;
    return g;
  }
  // recorded CC0 hits layered over the synth voices (sources: am-thanh/NGUON.md). name -> [takes, volume]
  const SMP = { hit: [['hit1', 'hit2', 'hit3'], 0.5], crit: [['hit1', 'hit2', 'hit3'], 0.52], kill: [['kill1', 'kill2', 'kill3'], 0.34], hurt: [['hurt1', 'hurt2'], 0.5], boom: [['boom'], 0.55],
    slam: [['boom'], 0.42], cannon: [['boom'], 0.54], ult_hit: [['boom'], 0.48], shatter: [['kill1', 'kill2'], 0.4], slash: [['pan'], 0.1, 0.4], coin: [['coin'], 0.3],
    chest: [['chest'], 0.8], level: [['level'], 0.4], evolve: [['evolve'], 0.55], ult: [['evolve'], 0.5], jackpot: [['jackpot'], 0.4], boss: [['boss'], 0.85], win: [['win'], 0.6], lose: [['lose'], 0.55],
    click: [['click'], 1.4], buy: [['buy'], 0.6], pick: [['buy'], 0.35], shoot: [['pan'], 0.09, 0.2] };
  const bufs = {};
  function loadSamples() {
    const src = window.MC_SND; if (!src || !A) return;
    for (const k of Object.keys(src)) {
      try { const bin = atob(src[k]), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const p = A.c.decodeAudioData(u.buffer, (b) => { bufs[k] = b; }, () => {}); if (p && p.catch) p.catch(() => {});
      } catch (e) { /* synth only */ }
    }
  }
  function sample(name, now) {
    const d = SMP[name]; if (!d || (d[2] && Math.random() > d[2])) return;
    const b = bufs[d[0][(Math.random() * d[0].length) | 0]]; if (!b) return;
    const s = A.c.createBufferSource(), g = A.c.createGain(); s.buffer = b; s.playbackRate.value = name === 'hit' || name === 'kill' || name === 'shoot' ? 0.9 + Math.random() * 0.2 : 1;
    g.gain.value = d[1]; s.connect(g); g.connect(sfxDry()); s.start(now);
    endsAt(now + b.duration / s.playbackRate.value);
  }
  function init() {
    if (A || mute) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      A = graph(new AC()); updateSfxMix(); loadSamples();
      if (M.playing) fade(true);
      if (hb.on) A.musLP.frequency.value = 1100;
    } catch (e) { A = null; }
  }

  // ---------- voice helpers ----------
  function vca(t, peak, att, dec, dest) {
    const g = A.c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + att + dec);
    g.connect(dest); return g;
  }
  function osc(type, f, t, end, dest, det) {
    const o = A.c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (det) o.detune.value = det;
    o.connect(dest); o.start(t); o.stop(end); endsAt(end); return o;
  }
  function filt(type, f, q, dest) { const b = A.c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; b.connect(dest); return b; }
  function nz(t, dur, dest) {
    const s = A.c.createBufferSource(); s.buffer = A.nb; s.connect(dest);
    s.start(t, Math.random() * Math.max(0, 0.98 - dur), Math.min(dur, 0.99));
    endsAt(t + Math.min(dur, 0.99)); return s;
  }
  function tone(f, dur, type, vol, slide, when, wet) {
    const t = when ?? A.c.currentTime, g = vca(t, vol, 0.004, dur, sfxDry());
    if (wet) g.connect(sfxWet());
    const o = osc(type, f, t, t + dur + 0.03, g);
    if (slide && slide !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur);
  }
  function fanfare(now, notes, step, chord, size) {
    tone(150, 0.24, 'sine', 0.32 * size, 0.33, now); noise(0.12, 0.12 * size, 'lowpass', 500, now); // thump
    notes.forEach((f, i) => { tone(f, 0.2, 'triangle', 0.11, 1, now + i * step, true); tone(f * 2, 0.12, 'sine', 0.035, 1, now + i * step, true); });
    const end = now + notes.length * step;
    chord.forEach((f) => { tone(f, 0.75 * size + 0.25, 'triangle', 0.075, 1, end, true); tone(f * 1.005, 0.7 * size + 0.2, 'sawtooth', 0.018, 1, end, true); });
    for (let i = 0; i < 4 + 4 * size; i++) tone(2093 + Math.random() * 1400, 0.09, 'sine', 0.04, 1, end + 0.05 + i * 0.055, true); // sparkle
    noise(0.5 * size + 0.2, 0.045, 'highpass', 7000, end);
  }
  function noise(dur, vol, type, f, when, q, dest) {
    const t = when ?? A.c.currentTime;
    nz(t, dur + 0.02, filt(type, f, q, vca(t, vol, 0.002, dur, dest || sfxDry())));
  }

  // ---------- drum + synth voices (music) ----------
  function kick(t, v) {
    const g = vca(t, 0.95 * v, 0.002, 0.34, A.mix), o = osc('sine', 165, t, t + 0.4, g);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
    nz(t, 0.015, filt('highpass', 2500, 0.7, vca(t, 0.25 * v, 0.001, 0.012, A.mix)));
    const p = A.pad.gain; p.setValueAtTime(0.45, t); p.linearRampToValueAtTime(1, t + 0.2); // sidechain pump
  }
  function snare(t, v) {
    nz(t, 0.22, filt('highpass', 1400, 0.8, vca(t, 0.42 * v, 0.001, 0.17, A.mix)));
    const o = osc('triangle', 210, t, t + 0.12, vca(t, 0.3 * v, 0.001, 0.08, A.mix)); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
  }
  function rim(t, v) {
    osc('triangle', 1650, t, t + 0.05, vca(t, 0.12 * v, 0.001, 0.035, A.mix));
    nz(t, 0.03, filt('bandpass', 3200, 1.5, vca(t, 0.15 * v, 0.001, 0.025, A.mix)));
  }
  function hat(t, v, open) { nz(t, open ? 0.3 : 0.06, filt('highpass', 7600, 0.7, vca(t, (open ? 0.1 : 0.13) * v, 0.001, open ? 0.24 : 0.035, A.mix))); }
  function crash(t) { nz(t, 0.98, filt('highpass', 4800, 0.6, vca(t, 0.09, 0.002, 1.0, A.mix))); }
  function riser(t, dur) {
    const b = filt('bandpass', 400, 2.5, A.mix), g = A.c.createGain(); g.connect(b);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    b.frequency.setValueAtTime(400, t); b.frequency.exponentialRampToValueAtTime(7000, t + dur);
    nz(t, dur + 0.03, g);
  }
  function bass(t, m, dur, kind) {
    const f = mtof(m), end = t + dur + 0.05;
    if (kind === 'soft') { const g = vca(t, 0.32, 0.01, dur, A.mix); osc('triangle', f, t, end, g); osc('sine', f, t, end, g); return; }
    const lp = filt('lowpass', 2000, kind === 'dark' ? 9 : 7, vca(t, 0.34, 0.004, dur, A.mix));
    lp.frequency.setValueAtTime(kind === 'dark' ? 1500 : 2300, t); lp.frequency.exponentialRampToValueAtTime(200, t + Math.min(dur, 0.22));
    osc('sawtooth', f, t, end, lp); osc('square', f / 2, t, end, filt('lowpass', 300, 0.7, vca(t, 0.5, 0.004, dur, A.mix)));
  }
  function chord(t, notes, dur, cut, stab) {
    const g = A.c.createGain(), peak = stab ? 0.075 : 0.04;
    g.gain.setValueAtTime(0.0001, t);
    if (stab) { g.gain.linearRampToValueAtTime(peak, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
    else { g.gain.linearRampToValueAtTime(peak, t + Math.min(0.35, dur * 0.2)); g.gain.setValueAtTime(peak, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur + 0.25); }
    g.connect(A.pad);
    const lp = filt('lowpass', cut, stab ? 4 : 1.2, g);
    if (stab) { lp.frequency.setValueAtTime(cut * 2.2, t); lp.frequency.exponentialRampToValueAtTime(cut * 0.5, t + dur); }
    const end = t + dur + 0.3;
    for (const m of notes) { const f = mtof(m); osc('sawtooth', f, t, end, lp, -9); if (!stab) osc('sawtooth', f, t, end, lp, 9); }
  }
  function lead(t, m, dur, kind) {
    const f = mtof(m), g = A.c.createGain();
    g.connect(A.mix); g.connect(A.leadDl);
    if (kind === 'bell') {
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.13, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.6);
      osc('triangle', f, t, t + dur + 0.65, g); osc('sine', f * 3, t, t + 0.25, vca(t, 0.05, 0.003, 0.2, A.mix));
      return;
    }
    const pk = kind === 'saw' ? 0.09 : 0.1;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(pk, t + 0.012); g.gain.setValueAtTime(pk * 0.8, t + Math.max(0.02, dur - 0.03)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
    const lp = filt('lowpass', kind === 'saw' ? 2200 : 3000, 2, g), end = t + dur + 0.15;
    const a = osc(kind === 'saw' ? 'sawtooth' : 'square', f, t, end, lp, -5); osc('sawtooth', f, t, end, lp, 6);
    if (dur > 0.25) { // late vibrato on held notes
      const lfo = A.c.createOscillator(), d = A.c.createGain(); lfo.frequency.value = 5.5; d.gain.setValueAtTime(0, t); d.gain.linearRampToValueAtTime(14, t + dur);
      lfo.connect(d); d.connect(a.detune); lfo.start(t); lfo.stop(end);
    }
  }

  // ---------- tracks ----------
  // Pattern strings: 16 tokens per bar. number = note (absolute MIDI for lead, semitones above root for bass), '-' = hold, '.' = rest.
  function parse(str) {
    const out = new Array(16).fill(null); let lastEv = null;
    str.trim().split(/\s+/).forEach((tok, i) => {
      if (i > 15) return;
      if (tok === '-') { if (lastEv) lastEv.len++; } else if (tok === '.') lastEv = null; else { lastEv = { m: +tok, len: 1 }; out[i] = lastEv; }
    });
    return out;
  }
  const FULL = { pad: 1, hat: 1, hat16: 1, ohat: 1, bass: 1, stab: 1, lead: 1 };
  const TR = {
    menu: { // calm lo-fi groove
      bpm: 108, swing: 0.14, cut: 1500, bassT: 'soft', leadT: 'bell',
      chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], roots: [41, 40, 38, 36],
      bass: '0 - - . . . 7 . . . 12 . 7 - . .',
      kick: 'x.......x..x....', snare: '....r.......r...', hat: '..x...x...x...x.', stab: '................',
      lead: ['72 . . . 76 . . . 79 - - - 77 . 76 .', '74 - - - . . 71 . 74 - 76 - . . . .', '69 . . . 72 . . . 76 - - - 74 . 72 .', '71 - - - . . . . 67 - - - . . . .'],
      layers: () => ({ pad: 1, hat: 1, bass: 1, lead: 1 }),
    },
    run: { // A dorian funk, builds with intensity
      bpm: 118, swing: 0.08, cut: 1700, bassT: 'funk', leadT: 'square',
      chords: [[57, 60, 64, 67], [60, 62, 66, 69], [53, 57, 60, 64], [56, 59, 62, 67]], roots: [33, 38, 41, 40],
      bass: '0 . . 0 12 . 0 . . 7 . 10 12 . 0 .',
      kick: 'x...x...x...x.x.', snare: '....x..g....x..g', hat: 'x.x.x.x.x.x.x.x.', hat16: 'XxxxXxxxXxxxXxxx', ohat: '..o...o...o...o.', stab: '..x..x....x..x..',
      lead: ['76 - 74 - 72 . 69 . 72 - 74 . . . . .', '74 - 72 - 69 . 66 . 69 - - - . . . .', '72 - 72 . 74 . 72 . 69 - 67 . 69 - - .', '68 . 71 . 74 . 76 - 74 - 71 . . . . .',
        '76 - 74 - 72 . 69 . 72 - 74 . 76 . 79 .', '81 - - . 79 . 76 . 74 - - . 72 . 74 .', '72 - 69 . 67 . 69 - 72 . 74 - 72 . 69 .', '71 - - . 68 . 71 . 74 . 76 - - - . .'],
      layers: (I) => ({ pad: 1, hat: I > 0.06, bass: I > 0.18, stab: I > 0.32, lead: I > 0.48, ohat: I > 0.65, hat16: I > 0.82 }),
    },
    boss: { // D phrygian, darker and faster
      bpm: 136, swing: 0, cut: 1100, bassT: 'dark', leadT: 'saw', crashEvery: 4,
      chords: [[50, 53, 57, 62], [51, 55, 58, 63], [50, 53, 57, 62], [49, 52, 55, 57]], roots: [38, 39, 38, 33],
      bass: '0 . 0 12 0 . 0 12 0 . 0 12 0 1 12 0',
      kick: 'x...x...x...x.x.', snare: '....x.......x..x', hat: 'x.x.x.x.x.x.x.x.', hat16: 'XxxxXxxxXxxxXxxx', ohat: '..o...o...o...o.', stab: 'x..x..x...x..x..',
      lead: ['74 . 75 . 74 . 72 . 69 - - . 70 . 69 .', '70 - 67 . 70 . 72 . 74 - 75 - 74 . 70 .', '74 . 77 . 76 . 74 . 81 - - . 79 . 77 .', '76 - - . 73 . 76 . 79 - 76 - 73 . 69 .'],
      layers: () => FULL,
    },
    final: { // C minor epic
      bpm: 126, swing: 0, cut: 2200, bassT: 'funk', leadT: 'square', crashEvery: 4,
      chords: [[55, 60, 63, 67], [56, 60, 63, 68], [55, 58, 63, 67], [53, 58, 62, 65]], roots: [36, 32, 39, 34],
      bass: '0 . 12 . 0 . 12 . 0 . 12 . 0 . 12 7',
      kick: 'x...x...x...x...', snare: '....x.......x...', snareFill: '....x.......xxXX', hat: 'x.x.x.x.x.x.x.x.', hat16: 'XxxxXxxxXxxxXxxx', ohat: '..o...o...o...o.', stab: 'x.....x.....x...',
      lead: ['72 - - - 75 - 74 - 72 - 67 - - - . .', '68 - 72 - 75 - 77 - 75 - - - 72 - . .', '70 - - - 75 - 79 - 77 - 75 - 74 - 75 -', '74 - - - 70 - 72 - 74 - - - 77 - - -'],
      layers: (I) => ({ pad: 1, hat: 1, hat16: I > 0.5, ohat: 1, bass: 1, stab: 1, lead: 1 }),
    },
  };
  for (const k in TR) { const T = TR[k]; T.leadP = T.lead.map(parse); T.bassP = parse(T.bass); }

  // ---------- scheduler ----------
  function setDelay() { const T = TR[M.cur]; A.dl.delayTime.setTargetAtTime(Math.min(1.4, 45 / T.bpm), A.c.currentTime, 0.05); }
  function step(t) {
    const s = M.st % 16;
    if (s === 0 && M.want !== M.cur) { const sw = !!M.cur; M.cur = M.want; M.bar = 0; setDelay(); if (sw && on) crash(t); }
    const T = TR[M.cur], sp = 15 / T.bpm;
    if (s % 4 === 0 && M.fn) { try { const v = +M.fn(); M.I = v > 0 ? (v < 1 ? v : 1) : 0; } catch (e) { M.I = 0; } }
    if (on) {
      const tt = t + (s & 1 ? T.swing * sp : 0), L = T.layers(M.I), b = M.bar % 4;
      if (s === 12 && M.want !== M.cur) riser(t, 4 * sp);
      if (s === 0 && T.crashEvery && M.bar % T.crashEvery === 0 && M.bar > 0) crash(t);
      if (T.kick[s] === 'x') kick(t, 1);
      const sn = ((b === 3 && T.snareFill) ? T.snareFill : T.snare)[s];
      if (sn === 'x') snare(tt, 1); else if (sn === 'X') snare(tt, 1.2); else if (sn === 'g') snare(tt, 0.28); else if (sn === 'r') rim(tt, 1);
      const hp = L.hat16 && T.hat16 ? T.hat16 : (L.hat ? T.hat : null);
      if (L.ohat && T.ohat && T.ohat[s] === 'o') hat(tt, 1, true);
      else if (hp && hp[s] !== '.') hat(tt, hp[s] === 'X' ? 1 : (L.hat16 ? 0.55 : 0.85));
      if (L.pad && s === 0) chord(t, T.chords[b], 16 * sp, T.cut * 0.7, false);
      if (L.stab && T.stab[s] === 'x') chord(tt, T.chords[b], 0.16, T.cut, true);
      const be = L.bass && T.bassP[s]; if (be) bass(tt, T.roots[b] + be.m, be.len * sp * 0.85, T.bassT);
      const le = L.lead && T.leadP[M.bar % T.leadP.length][s]; if (le) lead(tt, le.m, le.len * sp * 0.92, T.leadT);
    }
    M.next += sp; M.st++; if (M.st % 16 === 0) M.bar++;
  }
  function thump(t, v) {
    const g = vca(t, 0.55 * v, 0.004, 0.2, A.sfx), o = osc('sine', 78, t, t + 0.26, g); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    nz(t, 0.05, filt('lowpass', 260, 0.7, vca(t, 0.25 * v, 0.002, 0.05, A.sfx)));
  }
  function tick() {
    if (!A) return;
    const now = A.c.currentTime;
    if (M.playing) {
      if (M.next < now - 0.05) M.next = now + 0.03; // fell behind (throttled tab): skip ahead, never burst
      let guard = 0; while (M.next < now + LOOK && guard++ < 32) step(M.next);
    }
    if (hb.on) {
      if (hb.next < now - 0.05) hb.next = now + 0.03;
      while (hb.next < now + LOOK) { if (on) { thump(hb.next, 1); thump(hb.next + 0.17, 0.6); } hb.next += 0.78; }
    }
    if (!M.playing && !hb.on) { clearInterval(M.timer); M.timer = null; }
  }
  function ensureTimer() { if (A && !M.timer && (M.playing || hb.on)) M.timer = setInterval(tick, 25); }
  function fade(inn) {
    const t = A.c.currentTime;
    for (const p of [A.mix.gain, A.fx.gain, A.leadDl.gain]) { p.cancelScheduledValues(t); p.setTargetAtTime(inn ? (p === A.leadDl.gain ? 0.35 : 1) : 0, t, inn ? 0.02 : 0.08); }
  }

  // ---------- public API ----------
  async function resume() {
    init(); if (!A) return false;
    ensureTimer();
    try {
      if (!held && (A.c.state === 'suspended' || A.c.state === 'interrupted')) await A.c.resume();
    } catch (e) { return false; }
    return A.c.state === 'running';
  }
  const why = new Set(); // reasons to stay silent (an ad, a hidden tab): sound comes back only when none is left
  function suspend(reason) { why.add(reason || 'ad'); held = true; if (A && A.c.state === 'running') { const p = A.c.suspend(); if (p && p.catch) p.catch(() => {}); } }
  function unsuspend(reason) { why.delete(reason || 'ad'); if (why.size) return; held = false; if (A && A.c.state === 'suspended') { const p = A.c.resume(); if (p && p.catch) p.catch(() => {}); } }
  function music(start, intensityFn) {
    if (!start) {
      if (M.playing && A) fade(false);
      M.playing = false; M.cur = null; M.want = 'run'; updateSfxMix(); return;
    }
    M.fn = typeof intensityFn === 'function' ? intensityFn : null;
    if (M.playing) return;
    M.playing = true; M.cur = null; M.st = 0; M.bar = 0;
    updateSfxMix();
    if (A) { M.next = A.c.currentTime + 0.06; fade(true); ensureTimer(); } else M.next = 0;
  }
  function setTrack(name) { if (TR[name]) M.want = name; }
  function heartbeat(v) {
    v = !!v; if (hb.on === v) return; hb.on = v;
    if (A) { A.musLP.frequency.setTargetAtTime(v ? 1100 : 18000, A.c.currentTime, 0.15); hb.next = 0; ensureTimer(); }
  }
  function updateSfxMix() {
    if (!A) return;
    const t = A.c.currentTime, gain = sfxOn ? 1 : 0, duck = M.playing && musOn ? 0.82 : 1;
    A.sfx.gain.setTargetAtTime(0.85 * gain * duck, t, 0.03);
    A.sfxWet.gain.setTargetAtTime(0.35 * gain * duck, t, 0.03);
    A.warning.gain.setTargetAtTime(0.85 * gain, t, 0.03);
    A.warningWet.gain.setTargetAtTime(0.35 * gain, t, 0.03);
  }
  function setSfx(v) { sfxOn = !!v; updateSfxMix(); }
  function setMusic(v) { musOn = !!v; if (A) A.mus.gain.setTargetAtTime(musOn ? 0.4 : 0, A.c.currentTime, 0.05); updateSfxMix(); }
  function setOn(v) { on = !!v; if (A) A.out.gain.setTargetAtTime(on ? 1 : 0, A.c.currentTime, 0.02); }

  // rate-limit per sound so swarms don't explode the mix
  const GAP = { boom: 0.12, lose: 0.5, hit: 0.045, crit: 0.075, gem: 0.04, coin: 0.06, kill: 0.035, shoot: 0.07, slash: 0.065, flame: 0.09, slam: 0.1, zap: 0.07, splash: 0.085, cannon: 0.11, shatter: 0.14, ult_hit: 0.14, tick: 0.03, hurt: 0.08, ult: 0.22 };
  const PRIORITY = new Set(['boss', 'hurt', 'warn']);
  const LIMIT = { hit: 6, crit: 3, kill: 4, gem: 4, warn: 1, boss: 1, hurt: 2 };
  const GEMS = [1046, 1175, 1318, 1568, 1760];
  function play(name) {
    if (!A || !on || !sfxOn || held || A.c.state !== 'running') return;
    const now = A.c.currentTime, gap = GAP[name] || 0.03;
    const active = (voices.get(name) || []).filter(({ end }) => end > now);
    if (active.length >= (LIMIT[name] || 2) || (active.length && now - active[active.length - 1].start < gap)) return;
    voice = { start: now, end: now + Math.max(0.1, gap), priority: PRIORITY.has(name) };
    active.push(voice);
    voices.set(name, active);
    try { playVoice(name, now); } finally { voice = null; }
  }
  function playVoice(name, now) {
    const r = Math.random();
    sample(name, now);
    switch (name) {
      case 'hit': // short crunchy thwack
        noise(0.035, 0.22, 'bandpass', 2600 + r * 900, now, 1.1);
        tone(240 + r * 60, 0.045, 'square', 0.05, 0.45, now);
        tone(150 * (0.92 + r * 0.16), 0.06, 'sine', 0.12, 0.6, now); // low "thup" body
        break;
      case 'crit': // heavy meaty impact + metallic ring
        noise(0.055, 0.28, 'bandpass', 2800 + r * 700, now, 1.2);
        tone(185 + r * 35, 0.09, 'sine', 0.24, 0.4, now);
        tone(320 + r * 60, 0.055, 'square', 0.065, 0.45, now);
        tone(1340 + r * 240, 0.085, 'triangle', 0.075, 1.18, now + 0.008, true);
        break;
      case 'slash': // crisp blade whoosh + steel edge
        noise(0.095, 0.21, 'bandpass', 2300 + r * 750, now, 1.7);
        tone(1380 + r * 320, 0.07, 'triangle', 0.058, 0.42, now);
        tone(250 + r * 45, 0.065, 'sine', 0.12, 0.44, now);
        break;
      case 'flame': // roaring fire jet + sizzle
        noise(0.16, 0.22, 'bandpass', 760 + r * 260, now, 0.9);
        tone(170 + r * 35, 0.13, 'sawtooth', 0.045, 0.62, now);
        noise(0.085, 0.07, 'highpass', 3600, now + 0.02);
        break;
      case 'slam': // heavy ground/iron smash + sub thump
        noise(0.24, 0.36, 'lowpass', 740, now, 0.9);
        { const g = vca(now, 0.42, 0.003, 0.26, A.sfx), o = osc('sine', 122, now, now + 0.3, g); o.frequency.exponentialRampToValueAtTime(36, now + 0.24); }
        tone(410 + r * 80, 0.065, 'triangle', 0.085, 0.38, now);
        break;
      case 'zap': // snappy electric arc crackle
        noise(0.055, 0.18, 'highpass', 3400, now, 1.4);
        tone(1480 + r * 420, 0.055, 'sawtooth', 0.058, 0.36, now);
        tone(2180 + r * 520, 0.045, 'square', 0.038, 1.35, now + 0.016);
        break;
      case 'splash': // surging hot broth wave + resonant bubble chime
        noise(0.16, 0.19, 'bandpass', 1120 + r * 280, now, 1.3);
        tone(370 + r * 60, 0.11, 'sine', 0.09, 1.45, now, true);
        tone(640 + r * 90, 0.085, 'triangle', 0.05, 1.25, now + 0.028, true);
        break;
      case 'cannon': // powder crack + deep naval cannon boom
        noise(0.05, 0.3, 'bandpass', 2150, now, 1.0);
        noise(0.36, 0.44, 'lowpass', 780, now, 0.8);
        { const g = vca(now, 0.48, 0.003, 0.34, A.sfx), o = osc('sine', 116, now, now + 0.38, g); o.frequency.exponentialRampToValueAtTime(31, now + 0.31); }
        break;
      case 'shatter': // crystalline/katana screen-wide burst
        noise(0.22, 0.28, 'highpass', 2700, now, 1.2);
        tone(138, 0.22, 'sine', 0.34, 0.34, now);
        [1760, 2349, 2793, 3520].forEach((f, i) => tone(f * (0.97 + r * 0.06), 0.12, 'triangle', 0.065, 1.08, now + i * 0.02, true));
        break;
      case 'ult_hit': // colossal multi-stage ultimate impact
        noise(0.3, 0.38, 'lowpass', 960, now, 0.85);
        { const g = vca(now, 0.44, 0.003, 0.3, A.sfx), o = osc('sine', 112, now, now + 0.34, g); o.frequency.exponentialRampToValueAtTime(33, now + 0.28); }
        tone(587, 0.15, 'triangle', 0.075, 1, now, true);
        break;
      case 'kill': // juicy pop + crunch + sparkle
        tone((620 + r * 160) * (0.92 + Math.random() * 0.16), 0.08, 'sine', 0.22, 0.22, now);
        tone(120 + r * 50, 0.09, 'sine', 0.16, 0.5, now); // deep pop
        noise(0.06, 0.16, 'lowpass', 1900, now, 1);
        tone(1500 + r * 300, 0.045, 'triangle', 0.045, 1.3, now + 0.02);
        break;
      case 'gem': { gemRun = now - gemLast < 0.35 ? Math.min(gemRun + 1, 7) : 0; gemLast = now; const f = GEMS[gemRun % 5] * Math.pow(2, Math.floor(gemRun / 5)); tone(f, 0.07, 'sine', 0.3, 1.25, now); tone(f * 1.5, 0.05, 'triangle', 0.07, 1, now); } break; // a chain of pickups climbs the scale
      case 'coin': tone(988, 0.06, 'square', 0.045, 1, now); tone(1318, 0.14, 'square', 0.045, 1, now + 0.055, true); break;
      case 'shoot': tone(720 + r * 80, 0.045, 'triangle', 0.035, 0.5, now); break;
      case 'boom':
        noise(0.38, 0.45, 'lowpass', 900, now, 0.8);
        { const g = vca(now, 0.45, 0.003, 0.32, A.sfx), o = osc('sine', 95, now, now + 0.4, g); o.frequency.exponentialRampToValueAtTime(34, now + 0.3); }
        break;
      case 'hurt':
        { const g = vca(now, 0.2, 0.003, 0.18, sfxDry()), o = osc('sawtooth', 230, now, now + 0.22, filt('lowpass', 1300, 1, g)); o.frequency.exponentialRampToValueAtTime(85, now + 0.18); }
        noise(0.05, 0.12, 'bandpass', 900, now, 1);
        break;
      case 'level': fanfare(now, [523, 659, 784], 0.065, [523, 784, 1046], 0.6); break;
      case 'pick': tone(660, 0.08, 'square', 0.06, 1, now); tone(990, 0.16, 'triangle', 0.1, 1, now + 0.06, true); break;
      case 'chest': fanfare(now, [392, 523, 659, 784, 1046], 0.075, [523, 659, 784, 1318], 1); break;
      case 'tick': tone(1200 + r * 400, 0.025, 'square', 0.035, 1, now); break;
      case 'evolve': // power-up sweep into a big chord
        { const g = A.c.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.12, now + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.6); g.connect(A.sfx);
          const lp = filt('lowpass', 300, 6, g); lp.frequency.setValueAtTime(300, now); lp.frequency.exponentialRampToValueAtTime(5000, now + 0.55); osc('sawtooth', 110, now, now + 0.62, lp); osc('sawtooth', 165, now, now + 0.62, lp, 7); }
        fanfare(now + 0.55, [659, 880], 0.05, [440, 659, 880, 1318], 1.4); break;
      case 'ult': // cut-in flash chime + dramatic sweep + sub impact + heroic ultimate chord
        tone(1568, 0.09, 'triangle', 0.11, 1.45, now, true);
        noise(0.32, 0.3, 'bandpass', 1450, now, 1.35);
        { const g = vca(now, 0.48, 0.003, 0.38, A.sfx), o = osc('sine', 145, now, now + 0.42, g); o.frequency.exponentialRampToValueAtTime(38, now + 0.34); }
        { const g = A.c.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.11, now + 0.24); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42); g.connect(A.sfx);
          const lp = filt('lowpass', 360, 5, g); lp.frequency.setValueAtTime(360, now); lp.frequency.exponentialRampToValueAtTime(4200, now + 0.32); osc('sawtooth', 146.8, now, now + 0.44, lp); osc('sawtooth', 220, now, now + 0.44, lp, 6); }
        fanfare(now + 0.08, [587, 784, 1046, 1175], 0.042, [587, 880, 1175, 1568], 1.15);
        break;
      case 'jackpot': for (let i = 0; i < 10; i++) tone(GEMS[i % 5] * (i < 5 ? 0.5 : 1), 0.14, 'square', 0.05, 1, now + i * 0.05, true); fanfare(now + 0.5, [784, 1046], 0.06, [523, 784, 1046, 1568], 1.3); break;
      case 'warn':
        tone(880, 0.1, 'triangle', 0.19, 1, now);
        tone(1175, 0.16, 'triangle', 0.17, 1, now + 0.095);
        break;
      case 'boss': // low brass swell
        { const g = A.c.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.25, now + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, now + 1.4); g.connect(sfxDry()); g.connect(sfxWet());
          const lp = filt('lowpass', 200, 3, g); lp.frequency.setValueAtTime(200, now); lp.frequency.exponentialRampToValueAtTime(1400, now + 0.5); lp.frequency.exponentialRampToValueAtTime(300, now + 1.4);
          for (const f of [55, 82.4, 110]) { osc('sawtooth', f, now, now + 1.45, lp, -8); osc('sawtooth', f, now, now + 1.45, lp, 8); } }
        noise(0.6, 0.2, 'lowpass', 300, now);
        break;
      case 'win': fanfare(now, [523, 659, 784, 1046, 784, 1046], 0.11, [523, 659, 784, 1046, 1318], 1.6); break;
      case 'lose': [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.12, 1, now + i * 0.18, true)); break;
      case 'click': tone(900, 0.035, 'square', 0.1, 0.8, now); break;
      case 'buy': tone(700, 0.08, 'square', 0.06, 1, now); tone(1400, 0.18, 'triangle', 0.1, 1, now + 0.07, true); break;
    }
  }

  // test helper: render `secs` of a track offline (not used by the game)
  function _render(track, secs, I) {
    const oc = new OfflineAudioContext(2, Math.ceil(44100 * secs), 44100);
    const sA = A, sM = M, sOn = on;
    try {
      on = true; A = graph(oc); M = newM(); M.playing = true; M.want = track; M.fn = () => I;
      A.mix.gain.value = 1; A.fx.gain.value = 1; A.leadDl.gain.value = 0.35;
      while (M.next < secs) step(M.next);
    } finally { A = sA; M = sM; on = sOn; }
    return oc.startRendering();
  }

  return { resume, play, music, setOn, setMusic, setSfx, suspend, unsuspend, setTrack, heartbeat, _render, get on() { return on; } };
})();
