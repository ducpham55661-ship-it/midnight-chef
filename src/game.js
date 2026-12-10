// Midnight Chef — core game. Canvas world + DOM menus. Solo and co-op (host runs the game, guests draw snapshots).
'use strict';
(() => {
  const D = window.MC_DATA, AU = window.MC_AUDIO, ART = window.MC_ART || {}, NET = window.MC_NET;
  const Q = new URLSearchParams(location.search);
  const PORTAL = window.MC_PORTAL || null;
  const isCrazyGames = () => window.MC_PORTAL_BUILD === 'crazygames' || Q.get('portal')?.toLowerCase() === 'crazygames'
    || !!window.CrazyGames?.SDK || PORTAL?.name === 'crazygames';
  const coOpEnabled = () => !!NET && !window.MC_NET_OFF && !isCrazyGames();
  const BOT = Q.has('bot') && !window.MC_RELEASE; // bản phát hành cổng game: tắt tham số thử
  const NETKIND = Q.get('net') === 'bc' ? 'bc' : 'peer';
  const TRY = !BOT && !window.MC_RELEASE && Q.has('thu'); // owner's try-out mode: all stages open, its own save so real progress is untouched
  const testTools = !window.MC_RELEASE || BOT || TRY;
  let SPEED = testTools ? Math.max(0.1, +Q.get('speed') || 1) : 1;
  const SAVE_KEY = TRY ? 'midnight-chef-save-thu' : 'midnight-chef-save-1';
  const MAX_PLAYERS = 4;
  const $ = (s) => document.querySelector(s);
  const rnd = Math.random, TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const pick = (a) => a[(rnd() * a.length) | 0];
  const fmtT = (s) => `${String((s / 60) | 0).padStart(2, '0')}:${String((s | 0) % 60).padStart(2, '0')}`;
  const fmtN = (n) => Math.round(n).toLocaleString('en-US');
  const fmtHp10 = (t10) => (t10 % 10 === 0 ? String(t10 / 10) : (t10 / 10).toFixed(1)) + 'k';
  function fmtHp(n) {
    const v = Math.max(0, Math.round(n));
    if (v < 1000) return String(v);
    if (v >= 1000000) { const m10 = Math.round(v / 100000); return (m10 % 10 === 0 ? String(m10 / 10) : (m10 / 10).toFixed(1)) + 'M'; }
    return fmtHp10(Math.round(v / 100));
  }
  function fmtHpPair(hp, maxhp) {
    const mx = Math.max(1, Math.round(maxhp)), cur = hp <= 0 ? 0 : Math.min(mx, Math.max(1, Math.ceil(hp)));
    const damaged = hp < maxhp - 0.5 && cur > 0, maxS = mx < 1000 ? String(mx) : fmtHp(mx);
    let curS;
    if (cur === 0) curS = '0';
    else if (!damaged) curS = maxS;
    else if (cur < 1000) curS = String(cur);
    else if (mx >= 1000 && mx < 1000000) {
      const mx10 = Math.round(mx / 100), c10 = Math.min(mx10 - 1, Math.floor(hp / 100));
      curS = c10 < 10 ? String(Math.min(999, cur)) : fmtHp10(c10);
    } else curS = fmtHp(cur);
    return `${curS} / ${maxS}`;
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PCOL = ['#ffd23e', '#4cc9ff', '#7dff6a', '#ff7ad9'];

  // ================= save =================
  const DEF = {
    ver: 1, savedAt: 0, coins: 0, chef: 'rico', chefs: ['rico'], stars: {}, shop: {},
    best: 0, wins: 0, runs: 0, kills: 0, sound: true, sfx: true, music: true, reduceFlash: null,
    name: '', stage: 0, cleared: [], bestBy: {}, endless: false, bestEndless: {}, quest: null,
    gift: false, wk: {}, bestLvl: 0, bossesTotal: 0, played: false, stageRuns: {},
    loseStreak: {}, comeback: 0, evos: [], hintsSeen: [], streak: null,
  };
  let S = { ...DEF };
  const store = { get: (k) => { try { return PORTAL && PORTAL.saveGet ? PORTAL.saveGet(k) : localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { if (PORTAL && PORTAL.saveSet) PORTAL.saveSet(k, v); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  function loadSave(raw) {
    try { S = { ...DEF, ...obj(JSON.parse(raw)) }; } catch (e) { S = { ...DEF }; }
    repairSave();
  }
  // repair a damaged save instead of crashing on it
  const num = (v, d) => {
    if (typeof v !== 'number' && !(typeof v === 'string' && v.trim())) return d;
    return Number.isFinite(+v) ? +v : d;
  };
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const count = (v, max = Number.MAX_SAFE_INTEGER) => clamp(Number.isFinite(v) ? Math.floor(v) : 0, 0, max);
  const ids = (entries) => entries.map((entry) => entry.id);
  const knownList = (v, keys) => Array.isArray(v) ? [...new Set(v.filter((id) => keys.includes(id)))] : [];
  const hintText = { xp: 'Collect gems to level up', danger: 'Stay out of red zones', ult: 'Your ultimate fires automatically' };
  function repairSave() {
    const chefs = ids(D.CHEFS), stages = ids(D.STAGES);
    const time = (v, max = Number.MAX_SAFE_INTEGER) => clamp(Number.isFinite(v) ? v : 0, 0, max);
    const map = (v, keys, normalize) => Object.fromEntries(Object.entries(obj(v))
      .filter(([id, n]) => !keys.includes(id) || Number.isFinite(n) && n >= 0)
      .map(([id, n]) => [id, keys.includes(id) ? normalize(n) : n]));
    for (const key of ['savedAt', 'coins', 'runs', 'wins', 'kills', 'bestLvl', 'bossesTotal']) S[key] = count(S[key]);
    for (const key of ['sound', 'sfx', 'music', 'played', 'endless', 'gift', 'reduceFlash']) {
      if (typeof S[key] !== 'boolean') S[key] = DEF[key];
    }
    S.ver = count(S.ver) || DEF.ver;
    S.best = time(S.best, D.RUN_TIME);
    S.bestBy = map(S.bestBy, stages, (v) => time(v, D.RUN_TIME));
    S.bestEndless = map(S.bestEndless, stages, time);
    S.stageRuns = map(S.stageRuns, stages, count);
    S.loseStreak = map(S.loseStreak, stages, (v) => count(v, 9));
    S.wk = map(S.wk, Object.keys(D.WEAPONS), count);
    S.stars = map(S.stars, chefs, (v) => Math.max(1, count(v, D.MAX_STARS || 5)));
    const shop = obj(S.shop);
    S.shop = { ...shop, ...Object.fromEntries(D.SHOP.map(({ id, max }) => [id, count(shop[id], max)])) };
    S.stage = count(S.stage, stages.length - 1);
    S.comeback = count(S.comeback, 1);
    S.cleared = knownList(S.cleared, stages);
    S.chefs = knownList(S.chefs, chefs);
    S.evos = knownList(S.evos, Object.keys(D.EVOLVE));
    S.hintsSeen = knownList(S.hintsSeen, Object.keys(hintText));
    if (!S.chefs.includes('rico')) S.chefs.unshift('rico');
    if (!S.chefs.includes(S.chef)) S.chef = 'rico';
    S.name = typeof S.name === 'string' ? S.name.slice(0, 16) : '';
    if (!S.name) S.name = 'Chef' + (10 + ((rnd() * 89) | 0));
    const q = obj(S.quest), questIds = ids(D.QUESTS);
    const list = (Array.isArray(q.list) ? q.list : []).filter((entry) => entry && questIds.includes(entry.id)
      && count(entry.goal) > 0)
      .map((entry) => ({ ...entry, goal: count(entry.goal), prog: count(entry.prog), done: entry.done === true, hard: entry.hard === true }));
    S.quest = typeof q.day === 'string' && list.length
      ? { ...q, list: [...new Map(list.map((entry) => [entry.id, entry])).values()].slice(0, 3) } : null;
    const st = obj(S.streak);
    S.streak = typeof st.last === 'string' ? { ...st, n: count(st.n, 7), gift: count(st.gift, 700), doubled: st.doubled === true } : null;
    while (S.stage > 0 && !S.cleared.includes(stages[S.stage - 1])) S.stage--;
    for (const c of D.CHEFS) if (c.req && S.cleared.includes(c.req) && !S.chefs.includes(c.id)) S.chefs.push(c.id);
    if (TRY) {
      S.cleared = stages;
      S.chefs = chefs;
    }
  }
  const localSave = !BOT && !isCrazyGames() && store.get(SAVE_KEY);
  if (localSave) loadSave(localSave);
  else {
    if (TRY) { S.cleared = ids(D.STAGES); S.chefs = ids(D.CHEFS); S.stage = 6; S.shop = { might: 6, vigor: 6, swift: 3, reach: 4, greed: 4, luck: 5, armor: 2, reroll: 2 }; S.stars = { rico: 3, mei: 2, volt: 3 }; S.coins = 25000; S.runs = 10; S.bossesTotal = 10; }
    repairSave();
  }
  if (BOT && Q.has('coins')) S.coins = +Q.get('coins');
  if (BOT && Q.has('runs')) S.runs = +Q.get('runs');
  if (BOT && Q.has('allw')) { S.wins = Math.max(S.wins, 1); S.bestLvl = 99; S.bossesTotal = 99; for (const id of Object.keys(D.WEAPONS)) S.wk[id] = 9999; }
  if (BOT && Q.has('nohud')) document.documentElement.classList.add('nohud');
  if (BOT && Q.has('chef')) { S.chef = Q.get('chef'); S.chefs = D.CHEFS.map((c) => c.id); }
  if (BOT && Q.has('shopall')) { const raw = Q.get('shopall'), v = raw === 'max' ? 99 : Math.max(0, +raw || 0); for (const it of D.SHOP) if (!['revive', 'starter', 'pulse', 'choice'].includes(it.id)) S.shop[it.id] = v >= 10 ? it.max : it.max > 10 ? Math.min(it.max, Math.round((v * it.max) / 10)) : Math.min(it.max, Math.floor(v)); }
  if (BOT && Q.has('stars')) { const sv = clamp(+Q.get('stars') | 0, 1, D.MAX_STARS || 5); for (const c of D.CHEFS) S.stars[c.id] = sv; }
  if (BOT && Q.has('shopcoins')) { let c = +Q.get('shopcoins'); for (;;) { let best = null, bc = Infinity; for (const it of D.SHOP) { const l = S.shop[it.id] || 0; if (l < it.max) { const k = D.shopCost(it, l); if (k < bc) { bc = k; best = it; } } } if (!best || bc > c) break; c -= bc; S.shop[best.id] = (S.shop[best.id] || 0) + 1; } }
  if (BOT && Q.has('stage')) { S.stage = clamp(+Q.get('stage') | 0, 0, D.STAGES.length - 1); S.cleared = D.STAGES.slice(0, S.stage).map((x) => x.id); if (Q.has('cleared')) S.cleared = D.STAGES.map((x) => x.id); } // like a real player: only earlier stages are cleared
  const save = () => {
    if (BOT) return;
    S.savedAt = Math.max(Date.now(), S.savedAt + 1);
    store.set(SAVE_KEY, JSON.stringify(S));
  };
  if (TRY && !isCrazyGames()) save();
  const lvOf = (shop, id) => (shop && shop[id]) || 0;
  const starOf = (stars, id) => clamp(Math.floor(num(stars && stars[id], 1)), 1, D.MAX_STARS || 5);
  let srcW = null; // weapon currently dealing damage (for per-weapon kill counts and unlocks)
  function isUnlocked(id, sv) { const u = D.WEAPONS[id].unlock; if (!u) return true; if (u.type === 'wk') return ((sv.wk || {})[u.w] || 0) >= u.n; if (u.type === 'wins') return (sv.wins || 0) >= u.n; if (u.type === 'level') return (sv.bestLvl || 0) >= u.n; if (u.type === 'bosses') return (sv.bossesTotal || 0) >= u.n; return false; }
  function unlockProgress(id, sv) { const u = D.WEAPONS[id].unlock; if (!u) return [1, 1]; const have = u.type === 'wk' ? ((sv.wk || {})[u.w] || 0) : u.type === 'wins' ? sv.wins || 0 : u.type === 'level' ? sv.bestLvl || 0 : sv.bossesTotal || 0; return [Math.min(have, u.n), u.n]; }
  const unlockedList = (sv) => Object.keys(D.WEAPONS).filter((id) => isUnlocked(id, sv));
  const lvx = (shop, id) => { const l = lvOf(shop, id); return l ? l + 1 : 0; }; // the first Kitchen level counts double, so the first purchase is felt

  // ================= images =================
  const IMG = Object.create(null), pendingArt = new Map(), artKeys = Object.keys(ART);
  function loadImage(key) {
    if (IMG[key] || !Object.hasOwn(ART, key) || !ART[key]) return;
    const im = new Image();
    IMG[key] = im;
    const pending = new Promise((resolve) => {
      im.onload = im.onerror = () => { pendingArt.delete(key); resolve(); };
    });
    pendingArt.set(key, pending);
    im.src = ART[key];
  }
  function stageArt(st) {
    const enemies = new Set([...st.bosses, ...st.waves.flatMap((w) => w.pool), ...st.events.map((e) => e.what)]);
    return [st.ground, ...Array.from({ length: 6 }, (_, i) => st.props + i),
      ...Array.from(enemies, (id) => D.ENEMIES[id]?.sprite).filter(Boolean)];
  }
  function chefArt(chef) {
    return artKeys.filter((key) => key === chef.sprite || key.startsWith(chef.sprite + '_'));
  }
  function pendingImages(keys) {
    return [...new Set(keys)].flatMap((key) => {
      loadImage(key);
      return pendingArt.has(key) ? [pendingArt.get(key)] : [];
    });
  }
  const ok = (k) => {
    loadImage(k);
    return IMG[k]?.complete && IMG[k].naturalWidth > 0;
  };
  const cache = new Map(), glowCache = {}, fxCache = new Map();
  function glow(r, g, b) { // pre-rendered soft light, drawn with drawImage instead of a new gradient every frame
    const k = r + ',' + g + ',' + b; if (glowCache[k]) return glowCache[k];
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 2, 64, 64, 64);
    gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.45, `rgba(${r},${g},${b},0.35)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); return (glowCache[k] = c);
  }
  function hexRgb(hex) {
    if (!hex || hex.charAt(0) !== '#') return [255, 200, 90];
    const s = hex.length === 4 ? hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3] : hex.slice(1, 7);
    const v = parseInt(s, 16); return Number.isFinite(v) ? [(v >> 16) & 255, (v >> 8) & 255, v & 255] : [255, 200, 90];
  }
  function fxImg(k, wantH, tintCol, mix) {
    if (!ok(k)) return null;
    const bh = wantH <= 112 ? 96 : wantH <= 216 ? 176 : 288;
    const bKey = k + '@' + bh;
    let base = fxCache.get(bKey);
    if (!base) {
      const im = IMG[k], w = Math.max(8, Math.round(im.naturalWidth * bh / im.naturalHeight));
      base = document.createElement('canvas'); base.width = w; base.height = bh;
      base.getContext('2d').drawImage(im, 0, 0, w, bh);
      fxCache.set(bKey, base);
    }
    if (!tintCol) return base;
    const mPct = Math.round((mix || 0.5) * 100), tKey = bKey + tintCol + mPct;
    let tc = fxCache.get(tKey); if (tc) return tc;
    tc = document.createElement('canvas'); tc.width = base.width; tc.height = base.height;
    const x = tc.getContext('2d');
    x.drawImage(base, 0, 0);
    x.globalCompositeOperation = 'source-atop'; x.globalAlpha = mPct / 100; x.fillStyle = tintCol; x.fillRect(0, 0, tc.width, tc.height);
    x.globalCompositeOperation = 'lighter'; x.globalAlpha = 0.12; x.drawImage(base, 0, 0);
    x.globalCompositeOperation = 'destination-in'; x.globalAlpha = 1; x.drawImage(base, 0, 0);
    if (fxCache.size > 180) fxCache.clear();
    fxCache.set(tKey, tc); return tc;
  }
  function spr(k, h) {
    if (!ok(k)) return null;
    const ph = Math.max(8, Math.round(h / 4) * 4), key = k + '@' + ph;
    let c = cache.get(key); if (c) return c;
    const im = IMG[k], w = Math.round(im.naturalWidth * ph / im.naturalHeight);
    c = document.createElement('canvas'); c.width = w; c.height = ph; c.getContext('2d').drawImage(im, 0, 0, w, ph); cache.set(key, c); return c;
  }
  function flashSpr(k, h) {
    const base = spr(k, h); if (!base) return null; const key = 'F' + k + '@' + base.height; let c = cache.get(key); if (c) return c;
    c = document.createElement('canvas'); c.width = base.width; c.height = base.height; const x = c.getContext('2d');
    x.drawImage(base, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); cache.set(key, c); return c;
  }
  const hasFrames = (p) => ok(p + '1') && ok(p + '2') && ok(p + '3') && ok(p + '4');
  const hasAtk = (k) => ok(k + '_a1') && ok(k + '_a2');
  function pickDir(prev, nx, ny) {
    const ax = Math.abs(nx), ay = Math.abs(ny);
    if (prev === 'd' && ny > 0) return ax > ay * 1.15 ? 'w' : 'd';
    if (prev === 'u' && ny < 0) return ax > ay * 1.15 ? 'w' : 'u';
    return ay > ax * 1.15 ? (ny > 0 ? 'd' : 'u') : 'w';
  }
  function playerSheet(k, dir) {
    if (dir === 'd' && hasFrames(k + '_d')) return [k + '_d', k + '_d', false];
    if (dir === 'u' && hasFrames(k + '_u')) return [k + '_u', k + '_u', false];
    if (dir && hasFrames(k + '_w')) return [k + '_w', k, true];
    return null;
  }
  // ---------- every emoji shown in the UI becomes a drawn icon from src/icons.js (one consistent style) ----------
  const EMO = [['\u{1F468}\u200D\u{1F373}', 'chef'], ['\u275A\u275A', 'pause'], ['\u{1F5E1}\uFE0F', 'armory'], ['\u{1F5E1}', 'armory'], ['\u{1F373}', 'kitchen'], ['\u{1F465}', 'coop'], ['\u{1F50A}', 'sound'], ['\u{1F507}', 'mute'], ['\u{1F4CB}', 'quest'],
    ['\u{1F480}', 'skull'], ['\u26F6', 'full'], ['\u{1F3AC}', 'ad'], ['\u2605', 'star'], ['\u2705', 'check'], ['\u2713', 'check'], ['\u{1F512}', 'lock'], ['\u{1F513}', 'unlock'], ['\u{1F446}', 'hand'], ['\u26A1', 'bolt'],
    ['\u{1F381}', 'gift'], ['\u2716', 'x'], ['\u{1F525}', 'fire'], ['\u{1F4D6}', 'book'], ['\u26A0', 'warn'], ['\u25B6', 'play'], ['\u{1FA99}', 'coin'], ['\u{1F3B5}', 'music'], ['\u221E', 'loop']];
  const EMO_RE = new RegExp(EMO.map(([e]) => e).join('|'), 'gu');
  const EMO_MAP = Object.fromEntries(EMO);
  function iconize(root) {
    if (!window.MC_ICON || !root) return; const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) { EMO_RE.lastIndex = 0; if (EMO_RE.test(n.nodeValue) && n.parentNode && !n.parentNode.closest('svg, script, style')) hits.push(n); }
    for (const n of hits) {
      const span = document.createElement('span'); span.className = 'icw';
      span.innerHTML = n.nodeValue.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(EMO_RE, (m) => { const k = EMO_MAP[m]; return k === 'coin' ? (ART.coin ? `<img class="ico" src="${ART.coin}" alt="">` : '') : window.MC_ICON(k); });
      n.parentNode.replaceChild(span, n);
    }
  }
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'characterData') { iconize(m.target.parentNode); continue; } for (const n of m.addedNodes) { if (n.nodeType === 1 && !n.closest('svg')) iconize(n); else if (n.nodeType === 3 && n.parentNode) iconize(n.parentNode); } } }).observe(document.body, { childList: true, subtree: true, characterData: true });
  iconize(document.body);
  const fillIcons = (root) => { for (const el of (root || document).querySelectorAll('[data-ic]')) if (!el.firstChild) el.innerHTML = window.MC_ICON(el.dataset.ic); };
  fillIcons();
  const ICON_SVG_FB = { w_whisk: 'wwhisk', w_toothpick: 'wtoothpick', w_ketchup: 'wketchup', w_icecube: 'wicecube', w_microwave: 'wmicrowave', w_drone: 'wdrone', w_garlic: 'wgarlic', w_plate: 'wplate' };
  const iconHTML = (k, fb) => (k && k.startsWith('svg:') && window.MC_ICON ? MC_ICON(k.slice(4)) : ART[k] ? `<img src="${ART[k]}" alt="">` : ICON_SVG_FB[k] && window.MC_ICON ? MC_ICON(ICON_SVG_FB[k]) : `<span class="fb">${fb || '★'}</span>`);
  const starPipsHTML = (n, max) => { const mx = max || D.MAX_STARS || 5, ic = window.MC_ICON ? MC_ICON('star') : ''; let s = ''; for (let i = 1; i <= mx; i++) s += `<i class="${i <= n ? 'on' : 'off'}">${ic}</i>`; return `<span class="starpips" data-s="${n}">${s}</span>`; };
  const chefInit = (c) => (c && (c.init || (c.name || '?').charAt(0))).toUpperCase();
  const chefPicHTML = (c) => (c && ART[c.sprite] ? `<img src="${ART[c.sprite]}" alt="${esc(c.name)}">` : `<span class="chefph" style="--cc:${/^#[0-9a-f]{3,8}$/i.test((c && c.color) || '') ? c.color : '#ff5a4e'}">${esc(chefInit(c))}</span>`);

  // ================= canvas =================
  const cv = $('#cv'), cx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1, ZOOM = 1, vign = null; const groundPats = {};
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, innerWidth < 900 ? 1.5 : 2);
    W = innerWidth; H = innerHeight; cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    ZOOM = Math.min(Math.min(W, H) / (W < H ? 640 : 560), Math.max(W, H) / 1000); cache.clear(); for (const k in glowCache) delete glowCache[k];
    vign = document.createElement('canvas'); vign.width = 256; vign.height = 256; const v = vign.getContext('2d');
    const g = v.createRadialGradient(128, 128, 60, 128, 128, 182); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(20,10,60,0.32)'); v.fillStyle = g; v.fillRect(0, 0, 256, 256);
  }
  addEventListener('resize', resize); resize();
  function groundPat(key) {
    if (groundPats[key]) return groundPats[key];
    const ready = ok(key);
    if (pendingArt.has(key)) return null;
    const c = document.createElement('canvas'), n = 720; c.width = c.height = n; const g = c.getContext('2d');
    const st = D.STAGES.find((x) => x.ground === key);
    if (ready) { // "bright night": lift the painted ground to mid-tone and tint it with the stage's night color (blue-purple, navy...)
      const tint = (st && st.tint) || '#4b4bb0';
      g.filter = `brightness(${(1.6 * ((st && st.lift) || 1)).toFixed(2)}) saturate(1.3) contrast(0.95)`; g.drawImage(IMG[key], 0, 0, n, n); g.filter = 'none';
      g.globalCompositeOperation = 'color'; g.globalAlpha = 0.42; g.fillStyle = tint; g.fillRect(0, 0, n, n);
      g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.35; g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; }
    else { g.fillStyle = (st && st.bg) || '#2b2f6b'; g.fillRect(0, 0, n, n); for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${rnd() * 0.06})`; g.fillRect(rnd() * n, rnd() * n, 2 + rnd() * 3, 2 + rnd() * 3); } }
    return (groundPats[key] = cx.createPattern(c, 'repeat'));
  }
  // world radius used for spawning, the same for every player whatever their screen
  const spawnR = () => Math.max(Math.hypot(W, H) / ZOOM / 2, 620) + 60;

  // ================= input =================
  const keys = {}; const joy = { on: false, fixed: false, ox: 0, oy: 0, x: 0, y: 0, id: null };
  const vjoyEl = $('#vjoy'), vjKnob = $('#vjknob');
  function updateVJoy() {
    if (!vjoyEl || !vjKnob) return;
    vjoyEl.classList.toggle('act', !!joy.on);
    if (!joy.on) { vjKnob.style.transform = 'translate3d(0,0,0)'; return; }
    const dx = joy.x - joy.ox, dy = joy.y - joy.oy, d = Math.hypot(dx, dy), maxR = 30, m = d > maxR ? maxR / d : 1;
    vjKnob.style.transform = `translate3d(${(dx * m).toFixed(1)}px,${(dy * m).toFixed(1)}px,0)`;
  }
  let audioUnlocked = false;
  const resumeGameAudio = () => PORTAL?.audioMuted ? Promise.resolve(false) : AU.resume();
  async function unlockAudio() {
    if (!await resumeGameAudio()) return;
    audioUnlocked = true;
    hide('#tapstart');
  }
  for (const evn of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    addEventListener(evn, unlockAudio, { capture: true, passive: true });
  }
  if ($('#tapstart')) $('#tapstart').onclick = () => { unlockAudio(); AU.play('click'); };
  addEventListener('dragstart', (e) => { if (!e.target || e.target.tagName !== 'INPUT') e.preventDefault(); });
  addEventListener('selectstart', (e) => { if (!e.target || e.target.tagName !== 'INPUT') e.preventDefault(); });
  addEventListener('dblclick', (e) => { e.preventDefault(); }, { passive: false });
  const blockGesture = (e) => { e.preventDefault(); };
  cv.addEventListener('gesturestart', blockGesture, { passive: false });
  vjoyEl?.addEventListener('gesturestart', blockGesture, { passive: false });
  cv.addEventListener('wheel', (e) => {
    if (G && !G.over && !G.paused && !$('#pause').classList.contains('on')) e.preventDefault();
  }, { passive: false });
  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return; keys[e.code] = true;
    if (G && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); // don't scroll the portal page around the game
    if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
    if (!e.repeat) { // held movement keys must never press menu buttons
      if (e.code === 'Enter' && $('#chest').classList.contains('on') && $('#chest .claim').style.visibility !== 'hidden') $('#chest .claim').click();
      else if (e.code === 'Enter' && $('#result').classList.contains('on')) $('#result .ok').click();
      if ($('#lvup').classList.contains('on')) { if (e.code === 'KeyR') $('#reroll').click(); if (e.code === 'KeyX') $('#skip').click(); }
    }
    const dg = /^Digit([1-4])$/.exec(e.code); if (dg && $('#lvup').classList.contains('on')) { const b = document.querySelectorAll('#lvup .card')[+dg[1] - 1]; if (b) pickCard(+b.dataset.i); }
  });
  const releaseAll = () => { for (const k in keys) keys[k] = false; joy.on = false; joy.fixed = false; joy.id = null; updateVJoy(); };
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  const ptrDown = (x, y, id, fixed) => { if (!G || (G.paused && !G.net)) return; joy.on = true; joy.fixed = !!fixed; joy.ox = joy.x = x; joy.oy = joy.y = y; joy.id = id; unlockAudio(); updateVJoy(); };
  if (vjoyEl) vjoyEl.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!G || (G.paused && !G.net)) return;
    const r = vjoyEl.getBoundingClientRect();
    joy.on = true; joy.fixed = true; joy.ox = r.left + r.width / 2; joy.oy = r.top + r.height / 2; joy.x = e.clientX; joy.y = e.clientY; joy.id = e.pointerId;
    try { vjoyEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    unlockAudio(); updateVJoy();
  });
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); ptrDown(e.clientX, e.clientY, e.pointerId, false); });
  addEventListener('pointermove', (e) => { if (joy.on && e.pointerId === joy.id) { joy.x = e.clientX; joy.y = e.clientY; updateVJoy(); } });
  const ptrUp = (e) => { if (e.pointerId === joy.id) { joy.on = false; joy.fixed = false; joy.id = null; updateVJoy(); } };
  addEventListener('pointerup', ptrUp); addEventListener('pointercancel', ptrUp);
  function inputDir() {
    let x = 0, y = 0;
    if (keys.KeyA || keys.ArrowLeft) x -= 1; if (keys.KeyD || keys.ArrowRight) x += 1;
    if (keys.KeyW || keys.ArrowUp) y -= 1; if (keys.KeyS || keys.ArrowDown) y += 1;
    if (joy.on) { const dx = joy.x - joy.ox, dy = joy.y - joy.oy, d = Math.hypot(dx, dy); if (d > 6) { const m = Math.min(1, d / (joy.fixed ? 36 : 50)); x = dx / d * m; y = dy / d * m; } }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } return [x, y];
  }

  // ================= run state =================
  let G = null; // host/solo: the full simulation. guest: a render model rebuilt from snapshots.
  let ROLE = 'solo'; // 'solo' | 'host' | 'guest'
  const GRID = 80; let grid = new Map();
  const gk = (x, y) => ((Math.floor(x / GRID) + 4096) << 13) | (Math.floor(y / GRID) + 4096);
  function buildGrid() { grid = new Map(); for (const e of G.en) { if (!e.alive) continue; const k = gk(e.x, e.y); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(e); } }
  function near(x, y, r, out) {
    out.length = 0; const x0 = Math.floor((x - r) / GRID), x1 = Math.floor((x + r) / GRID), y0 = Math.floor((y - r) / GRID), y1 = Math.floor((y + r) / GRID);
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const a = grid.get(((i + 4096) << 13) | (j + 4096)); if (a) for (const e of a) { const rr = r + e.r; if ((e.x - x) ** 2 + (e.y - y) ** 2 < rr * rr) out.push(e); } }
    return out;
  }
  const tmp = [], tmp2 = [], tmp3 = [];
  function nearest(x, y, maxR, skip) { let best = null, bd = maxR * maxR; for (const e of G.en) { if (!e.alive || (skip && skip.has(e))) continue; const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; } } return best; }
  const alive = () => G.players.filter((P) => !P.down);
  function nearestPlayer(x, y, onlyAlive = true) {
    let best = null, bd = Infinity, bestVis = null, bdVis = Infinity;
    for (const P of G.players) {
      if (onlyAlive && P.down) continue;
      const d = (P.x - x) ** 2 + (P.y - y) ** 2;
      if (d < bd) { bd = d; best = P; }
      if (!(P.veilT > 0) && d < bdVis) { bdVis = d; bestVis = P; }
    }
    return bestVis || best || G.players[0];
  }

  const chefOf = (id) => D.CHEFS.find((c) => c.id === id) || D.CHEFS[0];
  const chefRarity = (cOrId) => {
    const c = typeof cOrId === 'string' ? chefOf(cOrId) : (cOrId || D.CHEFS[0]);
    return (D.HERO_RARITY && D.HERO_RARITY[c.rarity]) || { id: 'common', tier: 0, name: 'Common', col: '#9fb3c8', sigDmg: 0, hp: 0, ultCharge: 0, short: 'Balanced starter' };
  };
  const pStars = (P) => clamp(Math.floor(num(P && P.stars, 1)), 1, D.MAX_STARS || 5);
  function heroPowerMul(P, isUlt) {
    if (!P) return 1;
    const rar = chefRarity(P.chef), st = pStars(P), si = D.STAR_INFO || {};
    return (1 + (rar.sigDmg || 0)) * (1 + (si.sigDmgPer || 0.08) * (st - 1)) * (isUlt && st >= 5 ? 1 + (si.ultDmg5 || 0.18) : 1);
  }
  const ultAreaMul = (P) => (P && pStars(P) >= 5 ? 1 + ((D.STAR_INFO && D.STAR_INFO.ultArea5) || 0.22) : 1);
  function ultChargeMul(P) {
    if (!P) return 1;
    const rar = chefRarity(P.chef), st = pStars(P), si = D.STAR_INFO || {};
    return (1 + (rar.ultCharge || 0)) * (st >= 3 ? 1 + (si.ultCharge3 || 0.22) : 1);
  }
  function tlOf(P, id) {
    if (!P || !id) return 0;
    if (P.tl && P.tl[id] !== undefined) return P.tl[id] | 0;
    if (P.tlS) { const m = new RegExp('(?:^|,)' + id + ':(\\d)').exec(P.tlS); return m ? +m[1] : 0; }
    return 0;
  }
  function hearthArmor(P) {
    if (!G || !P || P.down) return 0;
    if (G.guest) return P.inHearth ? (P.chef === 'rosa' ? 3 + tlOf(P, 'rosa_hearth') : 2) : 0;
    if (!G.turrets || !G.turrets.length) return 0;
    let best = 0;
    for (const t of G.turrets) {
      if (t.life <= 0) continue;
      const R = t.auraR || 185;
      if ((P.x - t.x) ** 2 + (P.y - t.y) ** 2 <= R * R) {
        const a = t.gold ? 4 : (t.o === P && P.chef === 'rosa' ? 3 + tlOf(P, 'rosa_hearth') : 2);
        if (a > best) best = a;
      }
    }
    return best;
  }
  function ricoSwActive(P) {
    if (!P || P.down || P.chef !== 'rico') return false;
    const tf = tlOf(P, 'rico_fury'), pct = [0.35, 0.55, 0.75, 1.01][tf];
    return P.hp <= P.st.hp * pct;
  }
  function blazeHeatMul(P) {
    if (!P || P.down || P.chef !== 'blaze') return 1;
    return 1 + (P.heat || 0) * [0.5, 0.65, 0.72, 0.85][tlOf(P, 'blaze_core')];
  }
  function chefDmgMult(P) {
    if (!P || P.down) return 1;
    if (P.chef === 'rico' && ricoSwActive(P)) return 1 + [0.3, 0.3, 0.32, 0.35][tlOf(P, 'rico_fury')];
    return 1;
  }
  const sigLvlScale = () => {
    const lv = Math.max(1, (G && G.lvl) || 1), sc = D.SIG_SCALE || {};
    return 1 + (lv - 1) * (sc.perLv || 0.25) + Math.max(0, lv - 12) * (sc.latePerLv || 0.1);
  };

  function stats(P) {
    const chef = chefOf(P.chef), ch = chef.mods, sk = chef.skill || {}, pv = P.pv, sh = P.shop;
    const rar = chefRarity(chef), stHp = ((D.STAR_INFO && D.STAR_INFO.hpPer) || 0.06) * (pStars(P) - 1);
    return {
      hp: 100 * (1 + (ch.hp || 0) + (rar.hp || 0) + stHp + 0.06 * lvx(sh, 'vigor') + (pv.hp || 0)),
      dmg: 1 + (ch.dmg || 0) + 0.04 * lvx(sh, 'might') + (pv.dmg || 0),
      speed: 170 * (1 + (ch.speed || 0) + 0.03 * lvx(sh, 'swift') + (pv.speed || 0)),
      magnet: 110 * (G && G.n === 1 ? 1 + 0.55 * help() + 0.25 * (G.sh || 0) : 1) * (1 + (ch.magnet || 0) + 0.1 * lvx(sh, 'reach') + (pv.magnet || 0)),
      cd: Math.max(0.45, 1 - (ch.cd || 0) - (pv.cd || 0)),
      luck: (ch.luck || 0) + 0.04 * lvx(sh, 'luck') + (pv.luck || 0),
      armor: lvOf(sh, 'armor') + (ch.armor || 0) + (pv.armor || 0) + (sk.armor || 0) + 2 * tlOf(P, 'bruno_iron') + 2 * tlOf(P, 'viktor_plate') + tlOf(P, 'nika_rime'),
      area: 1 + (ch.area || 0) + 0.1 * (P.ps.apron || 0),
      greed: 1 + (ch.greed || 0) + 0.05 * lvx(sh, 'greed') + (P.chef === 'marco' && tlOf(P, 'marco_brass') >= 2 ? 0.2 : 0),
    };
  }
  function newPlayer(id, name, chefId, shop, i, unl, stars) {
    const chef = chefOf(chefId);
    const P = { id, name, chef: chef.id, stars: clamp(Math.floor(num(stars, starOf(S.stars, chef.id))), 1, D.MAX_STARS || 5), shop: shop || {}, col: PCOL[i % 4], x: (i % 2 ? 1 : -1) * (i ? 50 : 0), y: i > 1 ? 50 : 0, hp: 100, face: 1, dir: '', bph: i * 1.7, inv: 0, walk: 0, walkT: 0, moving: false, mx: 0, my: 1, ix: 0, iy: 0,
      sigCd: chef.id === 'rosa' ? 0.2 : 0.15, sigN: 0, atkT: 0, atkMax: 0.25, atkCool: 0, atkA: 0, atkFace: 1, atkBig: 0, gemChain: 0, gemGap: 0, rushT: 0,
      tl: {}, talGap: 1, ult: 8, ultAcc: 0, ultT: 0, ultMax: 0, ultKind: '', ultTk: 0, ultA: 0, ultHealGot: 0, ultCasts: 0,
      bowl: 0, combo: 0, comboT: 0, counterCd: 0, starA: 0, brothSpdT: 0,
      heat: 0, flameOn: 0, flameA: 0, napalmT: 0, hwaveT: 0, kStreak: 0, kStreakGap: 0, veilT: 0,
      shield: 0, shieldT: 0, thornCd: 0, whipSide: 1, kickCnt: 0, kickGuardT: 0, rimeT: 0,
      coffee: 0, surgeSpdT: 0, barrelKills: 0, barrelT: 6.0, recoilT: 0, recoilA: 0,
      unl: [], ws: [], ps: {}, pv: {}, rerolls: 1 + lvOf(shop, 'reroll'), revive: lvOf(shop, 'revive'), queue: 0, opts: null, optsT: 0, down: false, revT: 0 };
    P.unl = Array.isArray(unl) ? unl.filter((x) => D.WEAPONS[x]) : unlockedList(S);
    P.st = stats(P); P.hp = P.st.hp; addWeapon(P, chef.start); if (chef.start !== 'chop') addWeapon(P, 'chop');
    return P;
  }
  function newRun(list, si) { // list: [{id,name,chef,shop}], si: stage index
    G = {
      stage: D.STAGES[si || 0], si: si || 0,
      t: 0, over: false, paused: false, kills: 0, coins: 0, lvl: 1, xp: 0, need: 5, net: list.length > 1 || ROLE === 'host',
      players: [], wk: {}, dmgBy: { sig: 0, ult: 0, wpn: 0 },
      en: [], shots: [], ebul: [], gems: [], drops: [], puddles: [], parts: [], pops: [], texts: [], rings: [], fx: [], gmarks: [], ev: [], haz: [], hzT: 12,
      turrets: [], golems: [], zones: [], dragons: [], rains: [], slashes: [], hooks: [], ndragons: [], pillars: [], barrels: [], pendQ: [], uo: [], ultBan: null,
      cutIn: null, scrFlash: null, slowMo: 0, hitStop: 0, hitStopCd: 0,
      spawnAcc: 0, evIdx: 0, boss: null, shake: 0, banner: null, cam: { x: 0, y: 0 }, hudT: 0, won: false, nextId: 1, snapT: 0, hurtFlash: 0,
    };
    G.players = list.map((q, i) => newPlayer(q.id, q.name, q.chef, q.shop, i, q.unl, q.stars));
    G.p = G.players[0]; G.n = G.players.length;
    S.stageRuns = S.stageRuns && typeof S.stageRuns === 'object' ? S.stageRuns : {}; G.runIdx = S.runs; G.comeback = !!S.comeback && G.si === 0; if (G.comeback) S.comeback = 0; G.stageIdx = S.stageRuns[G.stage.id] || 0; S.loseStreak = S.loseStreak && typeof S.loseStreak === 'object' ? S.loseStreak : {}; G.streak = Math.min(6, Math.max(0, num(S.loseStreak[G.stage.id], 0) | 0));
    const skilled = S.cleared.length >= 2, shRaw = skilled ? (G.stageIdx < 2 ? 0.5 : 0.38) : (G.stageIdx < 2 ? 0.58 : 0.45);
    const shBase = Math.max(0.36, shRaw - Math.max(0, G.si - 5) * 0.01);
    G.sh = G.si > 0 && !S.cleared.includes(G.stage.id) ? Math.min(1, shBase + 0.14 * G.streak) * (G.n === 1 ? 1 : 0.5) : 0; // first tries keep the help until the stage is beaten; tapers gently on late stages
    for (const P of G.players) { P.st = stats(P); P.hp = P.st.hp; } // stats depend on G.runIdx, G.streak and G.sh
  }

  // ---------- net event helpers (host side) ----------
  const ev = (...a) => { if (G && G.net && G.ev.length < 120) G.ev.push(a); };
  function sfx(n) { AU.play(n); ev('s', n); }

  // ================= weapons =================
  function addWeapon(P, id) { P.ws.push({ id, lv: 1, cd: 0.3, a: 0, spin: 0 }); }
  const Wof = (P, id) => P.ws.find((w) => w.id === id);
  const L = (w, arr) => arr[Math.min(w.lv, arr.length) - 1];
  function ignite(P, e, dur, tickDmg, wId, src) {
    if (!e || !e.alive) return;
    const fresh = !(e.burnT > 0), nextSrc = src || 'sig';
    if (fresh || tickDmg > (e.burnDmg || 0)) e.burnSrc = nextSrc;
    e.burnT = Math.max(e.burnT || 0, dur);
    e.burnDmg = fresh ? tickDmg : Math.max(e.burnDmg || 0, tickDmg);
    e.burnP = P;
    if (wId) e.burnW = wId;
    if (fresh) e.burnTk = 0.35;
  }
  function hurt(P, e, base, kx, ky, forceCrit, opt) {
    if (!e || !e.alive) return;
    const isDot = !!(opt && opt.dot), isNuke = !!(opt && opt.nuke) || base >= 9999;
    const isUlt = !isNuke && (!!(opt && opt.ult) || (opt && opt.src === 'ult'));
    const isSig = !isNuke && !isUlt && (!!(opt && opt.sig) || (opt && opt.src === 'sig'));
    const dmgKind = isNuke ? null : isUlt ? 'ult' : isSig ? 'sig' : 'wpn';
    e.lastP = P; e.lastKind = dmgKind; if (!isDot || srcW) e.lastW = dmgKind === 'wpn' ? srcW : null;
    const ast = Math.max(help(), freshStage() ? G.sh : 0);
    const scObj = D.SIG_SCALE || {};
    const bossMul = isUlt && e.boss ? (scObj.ultBossMul || 0.68) : isSig && e.boss ? (scObj.bossMul || 0.78) : isDot && e.boss ? 0.65 : 1;
    const wpnMul = dmgKind === 'wpn' ? (D.WPN_MUL || 0.42) : 1;
    const swMul = isNuke ? 1 : chefDmgMult(P);
    const heatMul = !isNuke && (isSig || isUlt) && P && P.chef === 'blaze' ? blazeHeatMul(P) : 1;
    const frzMul = !isNuke && (e.freezeT || 0) > 0 ? (P && P.chef === 'nika' ? 1 + [0.25, 0.34, 0.42, 0.5][tlOf(P, 'nika_shatter')] : G.players.some((q) => !q.down && q.chef === 'nika') ? 1.2 : 1) : 1;
    const shkMul = isSig && P && P.chef === 'volt' && tlOf(P, 'volt_overload') >= 1 && (e.shockT || 0) > 0 ? 1.12 : 1;
    const burnMul = isSig && P && P.chef === 'omar' && tlOf(P, 'omar_sear') >= 2 && e.burnT > 0 ? 1.15 : 1;
    const veilCrit = !isDot && !isNuke && P && P.chef === 'raven' && (P.veilT || 0) > 0 && tlOf(P, 'raven_veil') >= 3;
    const critCh = opt && opt.critCh !== undefined ? opt.critCh : (0.05 + P.st.luck * 0.15);
    const crit = !isDot && !isNuke && (forceCrit || veilCrit || rnd() < critCh);
    let critMul = 2.2;
    if (crit && P && P.chef === 'kenji') {
      if (isSig && tlOf(P, 'kenji_chain') >= 3) critMul = 2.38;
      const maxC = 8 + tlOf(P, 'kenji_chain');
      P.combo = Math.min(maxC, (P.combo || 0) + 1); P.comboT = 3.0;
    }
    const melt = e.boss && e.born !== undefined ? 1 + Math.max(0, G.t - e.born - ((e.d.final ? 54 : 34) - 10 * ast)) / 10 : 1;
    const heroMul = !isNuke && (isSig || isUlt) && P ? heroPowerMul(P, isUlt) : 1;
    const d = base * 1.4 * wpnMul * P.st.dmg * swMul * heroMul * heatMul * frzMul * shkMul * bossMul * burnMul * (crit ? critMul : 1) * (0.9 + rnd() * 0.2) * melt;
    if (melt > 1 && !e.meltSaid) { e.meltSaid = true; banner(`${e.d.name} is crumbling!`, '#ffd23e'); }
    const dealt = Math.min(d, Math.max(0, e.hp));
    const pCol = (P && chefOf(P.chef).color) || '#ffd23e';
    const heavy = !isDot && !isNuke && (crit || isUlt || d >= (e.boss ? 55 : 34) || (kx * kx + ky * ky) >= 210 * 210);
    e.hp -= d;
    if (!isDot) {
      e.flash = heavy ? 0.13 : 0.095;
      e.hitT = heavy ? 0.18 : 0.12;
      const ha = (kx || ky) ? Math.atan2(ky, kx) : (P ? Math.atan2(e.y - P.y, e.x - P.x) : 0);
      e.hitX = Math.cos(ha); e.hitY = Math.sin(ha); e.heavyHit = heavy ? 1 : 0;
    }
    if (e.measure && !e.measure.hit && (P.x - e.x) ** 2 + (P.y - e.y) ** 2 > 520 * 520) { e.hp = Math.max(e.hp, e.measure.base * 0.9); } else if (e.measure) { if (!e.measure.hit) { e.measure.hit = true; e.measure.t0 = G.t; } e.measure.dmg += d; e.hp = Math.max(e.hp, e.measure.base * 0.35); if (G.t - e.measure.t0 >= 6) { const m = e.measure, dps = m.dmg / 6, total = clamp(dps * m.mul, m.base * (m.lo || 0.9), m.base * (m.hi || 1.8)), frac = clamp(e.hp / m.base, 0.35, 1); e.maxhp = total; e.hp = total * frac; e.measure = null; } }
    G.dmgSum = (G.dmgSum || 0) + dealt;
    if (dmgKind && G.dmgBy) G.dmgBy[dmgKind] += dealt;
    if (P && !P.down && !isNuke && P.ultT <= 0 && P.ult < 100) P.ultAcc = Math.min(4.8, (P.ultAcc || 0) + (dealt * ultChargeMul(P)) / (20 + G.t * 0.95 + G.lvl * 4.2));
    if (!isDot && (crit || isUlt || (e.sp_t || 0) < G.t)) {
      e.sp_t = G.t + (crit ? 0.07 : 0.12);
      if (G.rings.length < 180) G.rings.push({ k: 'star', x: e.x + (rnd() - 0.5) * 16, y: e.y - e.size * 0.36 + (rnd() - 0.5) * 12, r: crit ? 38 : isUlt ? 31 : 20, col: crit ? '#ffd23e' : isUlt ? pCol : '#fff6c0', life: 0.15, max: 0.15, a: rnd() * TAU });
      if (heavy && G.fx.length < 92 && (G.impFxT || 0) < G.t) {
        G.impFxT = G.t + 0.035;
        addFx('fx_impact', e.x + (rnd() - 0.5) * 12, e.y - e.size * 0.38, 16, crit ? 78 : 60, 0.16, { rot: rnd() * TAU, col: crit ? '#ffd23e' : pCol, col2: '#ffffff', mix: 0.38, blend: 'lighter', layer: 1, ease: 1, alpha: 0.94 });
        const sa0 = Math.atan2(e.hitY || 0, e.hitX || 1);
        for (let s = 0; s < 3; s++) {
          const sa = sa0 + (rnd() - 0.5) * 1.1, sv = 110 + rnd() * 145;
          part(e.x, e.y - e.size * 0.36, Math.cos(sa) * sv, Math.sin(sa) * sv - 20, 0.2, s ? pCol : '#ffffff', 4.5 + rnd() * 2.5, 1, 1);
        }
      }
    }
    if (heavy && (crit || isUlt || e.boss || e.elite) && P === G.p) triggerHitStop(crit && isUlt ? 0.04 : 0.028);
    if (!e.boss && (kx || ky)) { const kb = e.elite ? 0.3 : 1; e.kx += kx * kb; e.ky += ky * kb; }
    if (!isDot && e.alive && !isNuke && P && P.chef === 'mei') {
      const sk = chefOf('mei').skill, th = tlOf(P, 'mei_hei'), ch = [sk.chance, 0.5, 0.75, 1.0][th], bm = [1, 1.12, 1.2, 1.3][th];
      if (sk && rnd() < ch) { ignite(P, e, sk.dur, sk.dmg * bm * sigLvlScale(), dmgKind === 'wpn' ? srcW : null, isUlt ? 'ult' : 'sig'); if (th >= 3) e.blueBurn = true; }
    }
    if (!isDot && e.alive && !isNuke && P && P.chef === 'nika') {
      const tr = tlOf(P, 'nika_rime'), ch = tr >= 2 ? 0.3 : 0.2;
      if (rnd() < ch) e.freezeT = Math.max(e.freezeT || 0, e.boss ? 0.45 : 0.85);
    }
    const lt = e.lt;
    if (isNuke) { /* screen-clearing bomb: no damage numbers */ }
    else if (lt && lt.life > 0.25 && G.t - lt.born < 0.45 && G.texts.includes(lt)) {
      lt.v += Math.round(d); lt.crit = lt.crit || crit; lt.ult = lt.ult || isUlt; lt.col = lt.col || pCol;
      lt.life = crit || isUlt ? 0.8 : 0.7; lt.pop = crit || isUlt ? 0.19 : 0.14; lt.maxPop = lt.pop;
      lt.y = e.y - e.size * 0.55; lt.vy = Math.min(lt.vy || -40, -72);
    } else if (!(mergeNear(e, d, crit, isUlt, pCol)) && G.texts.reduce((n, q) => n + (!q.big && !!q.crit === crit ? 1 : 0), 0) < (crit ? 30 : 18)) {
      const popDur = crit || isUlt ? 0.2 : 0.14;
      const t = { x: e.x + (rnd() - 0.5) * 14, y: e.y - e.size * 0.55, vx: (rnd() - 0.5) * (crit || isUlt ? 68 : 42), vy: -(crit ? 118 : isUlt ? 102 : 84), v: Math.round(d), crit, ult: isUlt, col: pCol, life: crit || isUlt ? 0.82 : 0.7, pop: popDur, maxPop: popDur, born: G.t };
      e.lt = t; G.texts.push(t);
      if (G.net && (crit || isUlt || rnd() < 0.5)) ev('h', t.x | 0, t.y | 0, t.v, crit ? 1 : 0, isUlt ? 1 : 0);
    }
    if (!isDot) AU.play(crit ? 'crit' : 'hit');
    if (e.hp <= 0) kill(e, opt && opt.chain);
  }
  function mergeNear(e, d, crit, isUlt, pCol) { // one number per small area: add to a fresh number close by instead of stacking a new one
    for (const q of G.texts) if (!q.big && G.t - (q.born || 0) < 0.25 && Math.abs(q.x - e.x) < 60 && Math.abs(q.y - (e.y - e.size * 0.55)) < 60) {
      q.v += Math.round(d); q.crit = q.crit || crit; q.ult = q.ult || isUlt; q.col = q.col || pCol;
      q.pop = crit || isUlt ? 0.19 : 0.14; q.maxPop = q.pop; q.life = crit || isUlt ? 0.8 : 0.7; q.vy = Math.min(q.vy || -40, -68);
      e.lt = q; return true;
    }
    return false;
  }
  function recentDps() { const h = G.dmgHist || []; if (h.length < 2) return 0; const a = h[0], b = h[h.length - 1]; return (b[1] - a[1]) / Math.max(1, b[0] - a[0]); }
  function enemyNear(P, r) { near(P.x, P.y, r, tmp2); return tmp2.length ? pick(tmp2) : null; }
  function updateWeapons(P, dt) {
    const st = P.st, area = st.area;
    for (const w of P.ws) {
      w.cd -= dt; srcW = w.id;
      switch (w.id) {
        case 'cleaver': {
          const E = w.evo, n = E ? 6 : L(w, [1, 2, 2, 3, 3, 4]), R = (E ? 125 : w.lv >= 5 ? 98 : 80) * area, spd = E ? 5 : w.lv >= 5 ? 4.4 : 3.4, dmg = 13 * (w.lv >= 3 ? 1.25 : 1) * (w.lv >= 6 ? 1.3 : 1) * (E ? 2 : 1);
          w.a += spd * dt; w.spin += dt * 16; w.blades = [];
          for (let i = 0; i < n; i++) {
            const a = w.a + i * TAU / n, bx = P.x + Math.cos(a) * R, by = P.y + Math.sin(a) * R; w.blades.push([bx, by]);
            for (const e of near(bx, by, (E ? 32 : 20) * area, tmp)) { const k = 'hc' + P.id; if ((e[k] || 0) < G.t) { e[k] = G.t + 0.4; hurt(P, e, dmg, Math.cos(a) * 60, Math.sin(a) * 60); } }
          }
          break;
        }
        case 'chop': {
          if (w.cd > 0) break; w.cd = 0.85 * st.cd * (w.lv >= 6 ? 0.6 : 1);
          const n = w.evo ? 5 : L(w, [1, 2, 2, 2, 3, 3]), used = new Set(); let fired = 0;
          for (let i = 0; i < n; i++) {
            const t = nearest(P.x, P.y, 520, used) || nearest(P.x, P.y, 520); if (!t) break; used.add(t); fired++;
            const a = Math.atan2(t.y - P.y, t.x - P.x) + (rnd() - 0.5) * 0.08;
            G.shots.push({ k: 'chop', o: P, x: P.x, y: P.y - 10, vx: Math.cos(a) * 640, vy: Math.sin(a) * 640, r: 10, life: 0.9, pierce: w.evo ? 4 : w.lv >= 4 ? 2 : 1, dmg: 11 * (w.lv >= 3 ? 1.3 : 1), hit: new Set(), a, evo: w.evo, crit: w.evo });
          }
          if (fired) AU.play('shoot');
          break;
        }
        case 'pan': {
          if (w.cd > 0) break; w.cd = 2.1 * st.cd * (w.lv >= 6 ? 0.75 : 1);
          const n = L(w, [1, 1, 2, 2, 3, 3]), t = nearest(P.x, P.y, 500), base = t ? Math.atan2(t.y - P.y, t.x - P.x) : Math.atan2(P.my, P.mx);
          for (let i = 0; i < n; i++) { const a = base + (i - (n - 1) / 2) * 0.9, sp = w.lv >= 6 ? 560 : 460; G.shots.push({ k: 'pan', o: P, x: P.x, y: P.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: (w.lv >= 4 ? 30 : 22) * area * (w.evo ? 1.8 : 1), life: 3, t: 0, back: false, dmg: 20 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 6 ? 1.4 : 1) * (w.evo ? 1.6 : 1), hits: new Map(), rot: 0, evo: w.evo }); }
          AU.play('shoot'); break;
        }
        case 'wok': {
          if (w.cd > 0) break; w.cd = (w.evo ? 1.2 : 1.5) * st.cd;
          const range = (w.lv >= 4 ? 200 : 150) * area, half = w.lv >= 3 ? 0.7 : 0.48, dmg = 16 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.4 : 1) * (w.evo ? 1.5 : 1);
          const dirs = [Math.atan2(P.my, P.mx)]; if (w.evo) dirs.push(dirs[0] + Math.PI / 2, dirs[0] + Math.PI, dirs[0] - Math.PI / 2); else if (w.lv >= 6) dirs.push(dirs[0] + Math.PI);
          for (const a of dirs) {
            cone(P.x, P.y, a, half, range); ev('c', P.x | 0, P.y | 0, +a.toFixed(2), +half.toFixed(2), range | 0);
            for (const e of near(P.x, P.y, range, tmp)) { let da = Math.atan2(e.y - P.y, e.x - P.x) - a; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) < half + 0.15) hurt(P, e, dmg, Math.cos(a) * 140, Math.sin(a) * 140); }
          }
          sfx('boom'); break;
        }
        case 'oil': {
          const sk = P.chef === 'omar' ? chefOf('omar').skill : null, rm = sk ? sk.rMult : 1, lm = sk ? sk.lifeMult : 1, em = sk ? sk.evoMult : 1, dm = (sk && sk.dmgMult) || 1;
          if (w.evo) { w.tk = (w.tk || 0) - dt; if (w.tk <= 0) { w.tk = 0.25; for (const e of near(P.x, P.y, 120 * area * em, tmp)) { hurt(P, e, 16 * dm, (P.x - e.x) * 0.4, (P.y - e.y) * 0.4); e.slow = Math.max(e.slow, 0.5); } } }
          if (w.cd > 0) break; w.cd = 3 * st.cd; const n = L(w, [1, 1, 2, 2, 2, 4]), dur = (w.lv >= 5 ? 5 : 3.2) * lm;
          for (let i = 0; i < n; i++) { const t = enemyNear(P, 340), x = t ? t.x : P.x + (rnd() - 0.5) * 300, y = t ? t.y : P.y + (rnd() - 0.5) * 300; G.puddles.push({ o: P, x, y, r: (w.lv >= 2 ? 66 : 50) * area * rm, life: dur, max: dur, tick: 0, dmg: 7 * (w.lv >= 4 ? 1.4 : 1) * dm, deep: !!sk }); }
          break;
        }
        case 'pepper': {
          if (w.cd > 0) break; w.cd = 2.5 * st.cd * (w.lv >= 6 ? 0.6 : 1); const n = w.evo ? 4 : L(w, [1, 1, 2, 2, 3, 3]);
          for (let i = 0; i < n; i++) { const t = enemyNear(P, 380), x = t ? t.x : P.x + (rnd() - 0.5) * 300, y = t ? t.y : P.y + (rnd() - 0.5) * 300; G.shots.push({ k: 'pepper', o: P, sx: P.x, sy: P.y, x: P.x, y: P.y, tx: x, ty: y, t: 0, dur: 0.55, r: (w.evo ? 160 : w.lv >= 4 ? 100 : 76) * area, dmg: 38 * (w.lv >= 2 ? 1.3 : 1) * (w.evo ? 1.5 : 1), rot: 0, h: 0, evo: w.evo }); }
          break;
        }
        case 'cutter': {
          if (w.cd > 0) break; w.cd = 2.3 * st.cd; const n = w.evo ? 3 : L(w, [1, 1, 1, 2, 2, 3]);
          for (let i = 0; i < n; i++) { const t = nearest(P.x, P.y, 460); if (!t) break; const a = Math.atan2(t.y - P.y, t.x - P.x) + i * 0.6; G.shots.push({ k: 'cutter', o: P, x: P.x, y: P.y, vx: Math.cos(a) * 720, vy: Math.sin(a) * 720, r: 18 * area, life: w.evo ? 3.5 : 2.5, bounces: w.evo ? 30 : L(w, [3, 5, 5, 5, 8, 8]), dmg: 17 * (w.lv >= 3 ? 1.3 : 1) * (w.lv >= 6 ? 1.3 : 1), hit: new Set(), rot: 0, evo: w.evo }); }
          AU.play('shoot'); break;
        }
        case 'pin': {
          if (w.cd > 0) break; w.cd = 2.2 * st.cd; const n = w.evo ? 12 : L(w, [2, 2, 4, 4, 4, 8]); w.a += 0.4;
          for (let i = 0; i < n; i++) { const a = w.a + i * TAU / n; G.shots.push({ k: 'pin', o: P, x: P.x, y: P.y, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, r: (w.lv >= 4 ? 40 : 28) * area * (w.evo ? 1.4 : 1), life: 1.4, dmg: 24 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.4 : 1), hit: new Set(), a, evo: w.evo }); }
          AU.play('shoot'); break;
        }
        case 'knives': {
          if (w.cd > 0) break; w.cd = 1.3 * st.cd * (w.lv >= 6 ? 0.6 : 1);
          const n = w.evo ? 10 : L(w, [3, 4, 4, 4, 6, 6]), base = Math.atan2(P.my, P.mx);
          for (let i = 0; i < n; i++) { const a = w.evo ? base + i * TAU / n : base + (i - (n - 1) / 2) * 0.16; G.shots.push({ k: 'knife', w: 'knives', o: P, x: P.x, y: P.y - 8, vx: Math.cos(a) * 620, vy: Math.sin(a) * 620, r: 12, life: 0.8, pierce: w.lv >= 4 ? 3 : 2, dmg: 13 * (w.lv >= 3 ? 1.3 : 1), hit: new Set(), a }); }
          AU.play('shoot'); break;
        }
        case 'ladle': {
          if (w.pend > 0) { w.pend -= dt; if (w.pend <= 0) soupWave(P, w); }
          if (w.cd > 0) break; w.cd = (w.evo ? 1.1 : w.lv >= 4 ? 1.6 : 2.2) * st.cd; soupWave(P, w); if (w.lv >= 6) w.pend = 0.3;
          break;
        }
        case 'salt': {
          w.tk = (w.tk || 0) - dt; const R = (w.evo ? 190 : w.lv >= 6 ? 140 : w.lv >= 3 ? 100 : 80) * area; w.r = R;
          if (w.tk <= 0) { w.tk = 0.3; for (const e of near(P.x, P.y, R, tmp)) { hurt(P, e, 9 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.4 : 1) * (w.evo ? 1.8 : 1), 0, 0); e.slow = Math.max(e.slow, w.evo ? 0.9 : w.lv >= 4 ? 0.6 : 0.35); } }
          if (rnd() < dt * 14) { const a = rnd() * TAU, r = rnd() * R; part(P.x + Math.cos(a) * r, P.y + Math.sin(a) * r * 0.7, 0, -20, 0.6, '#ffffff', 3 + rnd() * 3, 1); }
          break;
        }
        case 'popcorn': {
          if (w.cd > 0) break; w.cd = 1.4 * st.cd; const max = w.evo ? 8 : L(w, [1, 2, 2, 2, 4, 4]);
          if (G.shots.filter((x) => x.k === 'mine' && x.o === P).length >= max) break;
          G.shots.push({ k: 'mine', w: 'popcorn', o: P, x: P.x + (rnd() - 0.5) * 30, y: P.y + 10, arm: 0.5, life: 15, r: (w.lv >= 3 ? 90 : 65) * area, dmg: 30 * (w.lv >= 4 ? 1.3 : 1) * (w.evo ? 1.6 : 1), chain: w.lv >= 6 || w.evo, rot: rnd() * TAU });
          break;
        }
        case 'zap': {
          if (w.cd > 0) break; w.cd = (w.lv >= 4 ? 1.2 : 1.6) * st.cd;
          for (let b = 0; b < (w.evo ? 3 : w.lv >= 6 ? 2 : 1); b++) {
            let t = b ? pickEnemyNearP(P, 380) : nearest(P.x, P.y, 380); if (!t) break; const hitS = new Set(), pts = [[P.x | 0, (P.y - 20) | 0]];
            for (let j = 0; j < (w.evo ? 12 : L(w, [4, 6, 6, 6, 9, 9])) && t; j++) { hitS.add(t); pts.push([t.x | 0, (t.y - 10) | 0]); hurt(P, t, 10 * (w.lv >= 3 ? 1.3 : 1), 0, 0); t = nearest(t.x, t.y, 170, hitS); }
            G.rings.push({ k: 'zap', pts, life: 0.22, max: 0.22 }); ev('z', ...pts.flat());
          }
          sfx('shoot'); break;
        }
        case 'tray': {
          const n = w.evo ? 6 : L(w, [2, 2, 3, 3, 4, 5]), R = (w.evo ? 96 : 84) * area, size = (w.evo ? 66 : w.lv >= 4 ? 54 : 44) * area, dmg = 28 * (w.lv >= 3 ? 1.3 : 1) * (w.evo ? 2 : 1);
          w.a += (w.lv >= 6 ? 3 : 2.2) * dt; w.trays = [];
          for (let i = 0; i < n; i++) {
            const a = -w.a + i * TAU / n, bx = P.x + Math.cos(a) * R, by = P.y + Math.sin(a) * R; w.trays.push([bx, by, size]);
            for (const b of G.ebul) if ((b.x - bx) ** 2 + (b.y - by) ** 2 < (size * 0.6 + b.r) ** 2) b.life = 0;
            for (const e of near(bx, by, size * 0.5, tmp)) { const k = 'ht' + P.id; if ((e[k] || 0) < G.t) { e[k] = G.t + 0.35; hurt(P, e, dmg, Math.cos(a) * 220, Math.sin(a) * 220); } }
          }
          break;
        }
        case 'mixer': {
          const n = w.evo ? 3 : L(w, [1, 1, 1, 2, 2, 2]), range = (w.lv >= 3 ? 320 : 230) * area, dmg = 4 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.4 : 1) * (w.evo ? 1.8 : 1); w.beams = []; w.tk = (w.tk || 0) - dt;
          const used = new Set();
          for (let i = 0; i < n; i++) {
            const t = nearest(P.x, P.y, range, used); if (!t) break; used.add(t); const a = Math.atan2(t.y - P.y, t.x - P.x), len = Math.hypot(t.x - P.x, t.y - P.y);
            w.beams.push([t.x, t.y, a, len]);
            if (w.tk <= 0) { if (w.lv >= 6 || w.evo) { for (const e of G.en) { if (!e.alive) continue; const dx = e.x - P.x, dy = e.y - P.y, along = dx * Math.cos(a) + dy * Math.sin(a), off = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)); if (along > 0 && along < len + 10 && off < 20 + e.r) hurt(P, e, dmg, 0, 0); } } else hurt(P, t, dmg, Math.cos(a) * 20, Math.sin(a) * 20); }
          }
          if (w.tk <= 0) w.tk = 0.12;
          break;
        }
        case 'tongs': {
          if (w.cd > 0) break; w.cd = (w.lv >= 4 ? 1.5 : 2) * st.cd;
          const cands = []; near(P.x, P.y, 260, cands); cands.sort((a, b) => b.hp - a.hp);
          for (let i = 0; i < (w.evo ? 4 : L(w, [1, 1, 2, 2, 3, 3])) && i < cands.length; i++) { const t = cands[i]; G.shots.push({ k: 'tong', w: 'tongs', o: P, sx: P.x, sy: P.y, x: P.x, y: P.y, tgt: t, t: 0, dur: 0.18, life: 1, r: (w.evo ? 170 : w.lv >= 6 ? 130 : w.lv >= 3 ? 90 : 65) * area, dmg: 60 * (w.lv >= 2 ? 1.3 : 1) * (w.evo ? 1.5 : 1), rot: 0 }); }
          break;
        }
        case 'whisk': {
          if (w.cd > 0) break; w.cd = (w.evo ? 2.35 : 2.85) * st.cd;
          const n = w.evo ? 4 : L(w, [1, 1, 2, 2, 2, 3]), r = (w.evo ? 96 : w.lv >= 4 ? 74 : 56) * area;
          const life = w.evo ? 4.4 : w.lv >= 4 ? 3.8 : 2.9, sp = w.evo ? 135 : 115;
          const dmg = 8.2 * (w.lv >= 2 ? 1.25 : 1) * (w.lv >= 5 ? 1.3 : 1) * (w.evo ? 1.5 : 1), pull = w.evo ? 195 : w.lv >= 4 ? 155 : 115;
          const tkP = w.evo ? 0.24 : w.lv >= 6 ? 0.25 : 0.3;
          const t0 = nearest(P.x, P.y, 440), base = t0 ? Math.atan2(t0.y - P.y, t0.x - P.x) : rnd() * TAU;
          for (let i = 0; i < n; i++) {
            const a = base + (i - (n - 1) / 2) * (TAU / Math.max(3, n)) + (rnd() - 0.5) * 0.35;
            G.shots.push({ k: 'twister', w: 'whisk', o: P, x: P.x + Math.cos(a) * 26, y: P.y + Math.sin(a) * 18, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, sp, a, turn: (i % 2 ? 1 : -1) * (1.2 + rnd() * 0.9), turnT: 0.65, r, life, max: life, tk: 0.05, tkP, dmg, pull, rot: rnd() * TAU, evo: w.evo });
          }
          AU.play('shoot'); break;
        }
        case 'plate': {
          if (w.cd > 0) break; w.cd = (w.evo ? 1.7 : 2.15) * st.cd;
          const n = w.evo ? 6 : L(w, [1, 1, 2, 2, 3, 4]), sp = w.evo ? 650 : w.lv >= 4 ? 565 : 475;
          const r = (w.evo ? 28 : w.lv >= 4 ? 23 : 19) * area, bounces = w.evo ? 8 : w.lv >= 5 ? 6 : 4;
          const dmg = 13.5 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 6 ? 1.35 : 1) * (w.evo ? 1.45 : 1);
          const t = nearest(P.x, P.y, 500), base = t ? Math.atan2(t.y - P.y, t.x - P.x) : Math.atan2(P.my, P.mx);
          for (let i = 0; i < n; i++) {
            const a = n >= 4 ? base + i * TAU / n + 0.2 : base + (i - (n - 1) / 2) * 0.52;
            G.shots.push({ k: 'plate', w: 'plate', o: P, x: P.x, y: P.y - 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r, life: w.evo ? 5.5 : 4.5, bounces, dmg, hit: new Set(), rot: rnd() * TAU, evo: w.evo });
          }
          AU.play('shoot'); break;
        }
        case 'toothpick': {
          if (w.cd > 0) break; w.cd = (w.lv >= 6 ? 1.55 : 1.95) * st.cd * (w.evo ? 0.8 : 1);
          const groups = w.evo ? 4 : L(w, [1, 1, 2, 2, 2, 3]), picks = w.evo ? 8 : w.lv >= 4 ? 7 : 5;
          const r = (w.evo ? 50 : w.lv >= 4 ? 40 : 30) * area, dmg = 10.5 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.35 : 1) * (w.evo ? 1.3 : 1);
          for (let g = 0; g < groups; g++) {
            const t = enemyNear(P, 410), cx0 = t ? t.x : P.x + (rnd() - 0.5) * 320, cy0 = t ? t.y : P.y + (rnd() - 0.5) * 240;
            for (let j = 0; j < picks; j++) {
              const tx = cx0 + (rnd() - 0.5) * (w.lv >= 4 ? 98 : 78), ty = cy0 + (rnd() - 0.5) * (w.lv >= 4 ? 70 : 56);
              G.shots.push({ k: 'tpick', w: 'toothpick', o: P, x: tx, y: ty, tx, ty, h: 215, sp: 840, delay: g * 0.12 + j * 0.038, r, life: 0.7, landed: false, dmg, crit: !!w.evo, evo: w.evo });
            }
          }
          AU.play('shoot'); break;
        }
        case 'ketchup': {
          if (w.cd > 0) break; w.cd = (w.evo ? 1.05 : 1.4) * st.cd;
          const range = (w.lv >= 3 ? 215 : 165) * area * (w.evo ? 1.18 : 1), half = w.lv >= 3 ? 0.56 : 0.42;
          const dmg = 14 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.35 : 1) * (w.evo ? 1.45 : 1);
          const sl = w.evo ? 2.2 : w.lv >= 4 ? 1.65 : 1.05;
          const t = nearest(P.x, P.y, range * 1.3), a0 = t ? Math.atan2(t.y - P.y, t.x - P.x) : Math.atan2(P.my, P.mx);
          const dirs = [a0]; if (w.evo) dirs.push(a0 + TAU / 3, a0 - TAU / 3); else if (w.lv >= 6) dirs.push(a0 + Math.PI);
          for (const a of dirs) {
            ketchupCone(P.x, P.y, a, half, range, w.evo); ev('kcn', P.x | 0, P.y | 0, +a.toFixed(2), +half.toFixed(2), range | 0, w.evo ? 1 : 0);
            for (const e of near(P.x, P.y, range, tmp)) {
              let da = Math.atan2(e.y - P.y, e.x - P.x) - a; da = Math.atan2(Math.sin(da), Math.cos(da));
              if (Math.abs(da) < half + 0.14) {
                hurt(P, e, dmg, Math.cos(a) * 95, Math.sin(a) * 95);
                if (e.alive) { e.slow = Math.max(e.slow, sl); if (w.evo) ignite(P, e, 1.8, 3.5, 'ketchup', 'wpn'); }
              }
            }
          }
          sfx('splash'); break;
        }
        case 'icecube': {
          if (w.cd > 0) break; w.cd = (w.evo ? 1.6 : 2.0) * st.cd;
          const n = w.evo ? 8 : L(w, [2, 2, 3, 3, 4, 6]), r = (w.evo ? 88 : w.lv >= 4 ? 68 : 52) * area;
          const frz = w.evo ? 1.2 : w.lv >= 5 ? 0.92 : 0.6, dmg = 13.5 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 6 ? 1.3 : 1) * (w.evo ? 1.4 : 1);
          for (let i = 0; i < n; i++) {
            const t = enemyNear(P, 360), tx = t ? t.x + (rnd() - 0.5) * 28 : P.x + (rnd() - 0.5) * 290, ty = t ? t.y + (rnd() - 0.5) * 22 : P.y + (rnd() - 0.5) * 230;
            G.shots.push({ k: 'icube', w: 'icecube', o: P, sx: P.x, sy: P.y - 8, x: P.x, y: P.y - 8, tx, ty, t: 0, dur: 0.44 + (i % 3) * 0.04, life: 1.2, r, frz, dmg, rot: rnd() * TAU, h: 0, evo: w.evo });
          }
          AU.play('shoot'); break;
        }
        case 'microwave': {
          if (w.pend > 0) { w.pend -= dt; if (w.pend <= 0) microwavePulse(P, w, true); }
          if (w.cd > 0) break; w.cd = (w.evo ? 2.55 : w.lv >= 4 ? 3.0 : 3.6) * st.cd;
          microwavePulse(P, w, false); if (w.lv >= 6 || w.evo) w.pend = 0.34;
          break;
        }
        case 'drone': {
          const n = w.evo ? 4 : L(w, [1, 1, 1, 2, 2, 3]), orR = 54 * Math.min(1.25, area);
          w.a = (w.a || 0) + dt * 1.85; w.drones = [];
          for (let i = 0; i < n; i++) {
            const a = w.a + i * TAU / n;
            w.drones.push([P.x + Math.cos(a) * orR, P.y - 24 + Math.sin(a) * (orR * 0.62) + Math.sin(G.t * 5 + i * 1.7) * 4, w.evo ? 1 : 0]);
          }
          if (w.cd > 0) break; w.cd = (w.evo ? 0.42 : w.lv >= 2 ? 0.56 : 0.86) * st.cd;
          const dmg = 9.0 * (w.lv >= 3 ? 1.3 : 1) * (w.lv >= 6 ? 1.35 : 1) * (w.evo ? 1.3 : 1), used = new Set(); let fired = 0;
          for (let i = 0; i < n; i++) {
            const [dx, dy] = w.drones[i], t = nearest(dx, dy, 460, used) || nearest(dx, dy, 460); if (!t) break;
            used.add(t); fired++;
            const a0 = Math.atan2(t.y - dy, t.x - dx), twin = w.lv >= 5 || w.evo;
            for (let s = 0; s < (twin ? 2 : 1); s++) {
              const a = a0 + (twin ? (s ? 0.1 : -0.1) : 0);
              G.shots.push({ k: 'dshot', w: 'drone', o: P, x: dx, y: dy, vx: Math.cos(a) * 720, vy: Math.sin(a) * 720, r: 9, life: 0.78, pierce: w.lv >= 5 ? 2 : 1, splashR: w.evo ? 46 * area : 0, dmg: dmg * (twin ? 0.72 : 1), hit: new Set(), a, evo: w.evo });
            }
          }
          if (fired && (G.droneSfxT || 0) < G.t) { G.droneSfxT = G.t + 0.18; AU.play('shoot'); }
          break;
        }
        case 'garlic': {
          w.tk = (w.tk || 0) - dt;
          const R = (w.evo ? 168 : w.lv >= 6 ? 136 : w.lv >= 3 ? 110 : 88) * area; w.r = R;
          if (w.tk <= 0) {
            w.tk = w.evo ? 0.28 : w.lv >= 6 ? 0.34 : 0.42;
            const dmg = 8.2 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.35 : 1) * (w.evo ? 1.65 : 1);
            const kb = w.evo ? 155 : w.lv >= 4 ? 120 : 85;
            const pulse = w.evo && ((w.pn = (w.pn || 0) + 1) % 4 === 0);
            if (pulse && G.rings.length < 180) { G.rings.push({ k: 'gpulse', x: P.x, y: P.y, r: R * 1.12, life: 0.32, max: 0.32 }); ev('gp', P.x | 0, P.y | 0, (R * 1.12) | 0); }
            for (const e of near(P.x, P.y, pulse ? R * 1.12 : R, tmp)) {
              const ea = Math.atan2(e.y - P.y, e.x - P.x), push = kb * (pulse ? 1.45 : 1);
              hurt(P, e, dmg * (pulse ? 1.25 : 1), Math.cos(ea) * push, Math.sin(ea) * push);
            }
          }
          if (rnd() < dt * 11) { const a = rnd() * TAU, rr = R * (0.35 + rnd() * 0.6); part(P.x + Math.cos(a) * rr, P.y + Math.sin(a) * rr * 0.7, 0, -24, 0.52, w.evo ? '#ffd97d' : '#c6f56f', 3.5 + rnd() * 2.5, 0, 3); }
          break;
        }
      }
    }
  }
  function pickEnemyNearP(P, r) { near(P.x, P.y, r, tmp2); return tmp2.length ? pick(tmp2) : null; }
  function soupWave(P, w) {
    const R = (w.lv >= 3 ? 160 : 120) * P.st.area * (w.evo ? 1.5 : 1), dmg = 30 * (w.lv >= 2 ? 1.3 : 1) * (w.lv >= 5 ? 1.4 : 1) * (w.evo ? 1.6 : 1);
    G.rings.push({ k: 'wave', x: P.x, y: P.y, r: R, life: 0.4, max: 0.4 }); ev('w', P.x | 0, P.y | 0, R | 0);
    srcW = 'ladle'; for (const e of near(P.x, P.y, R, tmp)) { const a = Math.atan2(e.y - P.y, e.x - P.x); hurt(P, e, dmg, Math.cos(a) * 160, Math.sin(a) * 160); }
    sfx('boom');
  }
  function cone(x, y, a, half, range) {
    G.rings.push({ k: 'cone', x, y, a, half, range, life: 0.35, max: 0.35 });
    for (let i = 0; i < 22; i++) { const aa = a + (rnd() - 0.5) * half * 2, s = range * (0.8 + rnd() * 1.4); part(x, y - 8, Math.cos(aa) * s, Math.sin(aa) * s, 0.4, rnd() < 0.5 ? '#ffb02e' : '#ff5a1e', 9 + rnd() * 8, 1); }
  }
  function ketchupCone(x, y, a, half, range, evo) {
    if (G.rings.length < 185) G.rings.push({ k: 'kcone', x, y, a, half, range, evo: !!evo, life: 0.34, max: 0.34 });
    const ca = Math.cos(a), sa = Math.sin(a);
    addFx('fx_splash', x + ca * range * 0.42, y - 6 + sa * range * 0.34, 32, range * 0.96, 0.26, { rot: a, col: evo ? '#ff481e' : '#e62e3a', col2: evo ? '#ffd23e' : '#ff9aa2', mix: 0.58, blend: 'source-over', layer: 1, flat: 0.78, alpha: 0.58 });
    for (let i = 0; i < 14; i++) {
      const aa = a + (rnd() - 0.5) * half * 2, s = range * (0.65 + rnd() * 1.15);
      part(x + ca * 14, y - 8 + sa * 10, Math.cos(aa) * s, Math.sin(aa) * s, 0.34, evo && i % 3 === 0 ? '#ffb02e' : i % 2 ? '#e62e3a' : '#ff6b78', 5.5 + rnd() * 4.5, 0);
    }
  }
  function microwaveRingFx(x, y, R, evo) {
    if (G.rings.length < 185) G.rings.push({ k: 'mwave', x, y, r: R, evo: !!evo, life: 0.46, max: 0.46 });
    addFx('fx_ring', x, y, R * 0.24, R * 1.96, 0.42, { col: evo ? '#ff5af1' : '#4ef2b8', col2: '#6ef3ff', mix: 0.64, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.46 });
    for (let i = 0; i < 14; i++) {
      const aa = i * TAU / 14 + rnd() * 0.18, v = 110 + rnd() * 150;
      part(x + Math.cos(aa) * R * 0.35, y + Math.sin(aa) * R * 0.24, Math.cos(aa) * v, Math.sin(aa) * v * 0.7, 0.32, i % 2 ? (evo ? '#ff7af5' : '#4ef2b8') : '#6ef3ff', 4.8 + rnd() * 2.5, 0, 1);
    }
  }
  function microwavePulse(P, w, isAfter) {
    const R = (w.evo ? 280 : w.lv >= 6 ? 240 : w.lv >= 3 ? 208 : 172) * P.st.area * (isAfter ? 0.88 : 1);
    const dmg = 36 * (w.lv >= 2 ? 1.35 : 1) * (w.lv >= 5 ? 1.4 : 1) * (w.evo ? 1.45 : 1) * (isAfter ? 0.62 : 1);
    microwaveRingFx(P.x, P.y, R, w.evo); ev('mw', P.x | 0, P.y | 0, R | 0, w.evo ? 1 : 0);
    if (w.evo) for (const eb of G.ebul) if ((eb.x - P.x) ** 2 + (eb.y - P.y) ** 2 < R * R) eb.life = 0;
    srcW = 'microwave';
    for (const e of near(P.x, P.y, R, tmp)) {
      const a = Math.atan2(e.y - P.y, e.x - P.x);
      hurt(P, e, dmg, Math.cos(a) * 205, Math.sin(a) * 205);
      if (w.evo && e.alive && !e.boss) e.stunT = Math.max(e.stunT || 0, 0.45);
    }
    AU.play('zap'); if (!isAfter) sfx('boom');
  }
  function iceCubePopFx(x, y, r, evo) {
    if (G.rings.length < 185) G.rings.push({ k: 'freeze', x, y, r, life: 0.3, max: 0.3 });
    addFx('fx_sugar', x, y - 6, 18, r * 1.75, 0.26, { vrot: 3.4, col: evo ? '#5fd8ff' : '#8cecff', col2: '#ffffff', mix: 0.54, blend: 'source-over', layer: 1, ease: 1, alpha: 0.62 });
    addGMark('frost', x, y + 3, r * 0.78, rnd() * TAU, '#6ef3ff', '#bfefff', 1.4);
    for (let i = 0; i < 7; i++) { const a = i * TAU / 7 + rnd() * 0.25, v = 70 + rnd() * 125; part(x, y - 6, Math.cos(a) * v, Math.sin(a) * v * 0.7 - 30, 0.3, i % 2 ? '#6ef3ff' : '#ffffff', 4.5 + rnd() * 2.5, 0, 2, 180); }
  }
  function tpickPopFx(x, y, r, evo) {
    if (G.rings.length < 185) G.rings.push({ k: 'pop', x, y, r, life: 0.18, max: 0.18, col: evo ? '#7dff6a' : '#ffd89a' });
    for (let i = 0; i < 4; i++) { const a = rnd() * TAU, v = 45 + rnd() * 95; part(x, y - 4, Math.cos(a) * v, Math.sin(a) * v * 0.7 - 24, 0.24, evo && i === 0 ? '#68c938' : '#f0c27b', 3.8 + rnd() * 2, 0, 1); }
  }
  function boom(x, y, r, n) {
    G.rings.push({ k: 'boom', x, y, r, life: 0.35, max: 0.35 }); G.shake = Math.max(G.shake, 5);
    addFx('fx_ring', x, y, r * 0.45, r * 2.05, 0.3, { col: '#ff9a2e', col2: '#fff3a0', mix: 0.4, blend: 'lighter', layer: 0, flat: 0.65, alpha: 0.8 });
    addFx('fx_blast', x, y - 10, r * 0.55, r * 1.95, 0.32, { rot: (rnd() - 0.5) * 0.5, col: '#ff6a1e', col2: '#fff3a0', mix: 0.24, blend: 'screen', layer: 1, ease: 1, alpha: 0.92 });
    addFx('fx_gold', x, y - 10, r * 0.3, r * 1.25, 0.2, { rot: rnd() * TAU, vrot: 3.5, col: '#ffd23e', col2: '#ffffff', mix: 0.25, blend: 'lighter', layer: 1, alpha: 0.72 });
    addGMark('scorch', x, y + 4, r * 0.88, rnd() * TAU, '#ff7a1e', '#1a0b16', 1.8);
    for (let i = 0; i < (n || 18); i++) { const a = rnd() * TAU, v = 85 + rnd() * 270; part(x, y - 6, Math.cos(a) * v, Math.sin(a) * v, 0.48, pick(['#ff3b2e', '#ffb02e', '#fff3a0']), 7 + rnd() * 9, 1, i % 2, 160); }
  }
  function triggerChefAnim(P, a, big) {
    if (!P) return;
    const ca = Math.cos(a), af = Math.abs(ca) > 0.04 ? (ca >= 0 ? 1 : -1) : (P.face || 1);
    P.atkFace = af; if (!P.moving) P.face = af;
    if (P.atkT > 0 || (P.atkCool || 0) > 0) return;
    const atk = chefOf(P.chef).attack, cd = (atk && atk.cd) || 0.5;
    const dur = clamp(cd * 0.56, 0.14, 0.25), gap = Math.max(0.13, Math.min(0.18, cd * 0.4));
    P.atkT = dur; P.atkMax = dur; P.atkCool = dur + gap; P.atkA = a; P.atkBig = big ? 1 : 0; P.atkFlip = P.atkFlip ? -P.atkFlip : 1;
  }
  function sigFx(chefId, x, y, a, big, area, nearCam) {
    const atk = chefOf(chefId).attack; if (!atk) return;
    const ca = Math.cos(a), sa = Math.sin(a);
    if (chefId === 'rico') {
      const R = (big ? atk.bigRange : atk.range) * area, sw = (G.slashSw = ((G.slashSw || 0) + 1) & 1) ? 1 : -1;
      // 1) wind-up glint, 2) giant fx_slash / fx_vortex main burst, 3) afterglow, 4) flying sparks, 5) blade-gouge ground mark
      addFx('fx_impact', x - ca * 14, y - 16 - sa * 10, 18, big ? 68 : 48, 0.09, { rot: a, col: '#ffd23e', col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.9 });
      if (G.rings.length < 175) G.rings.push({ k: 'slash', x, y: y - 12, a, r: R, big: !!big, sw, life: big ? 0.3 : 0.22, max: big ? 0.3 : 0.22 });
      if (big) {
        addFx('fx_vortex', x, y - 10, R * 0.7, R * 2.25, 0.3, { delay: 0.02, rot: a, vrot: 11 * sw, col: '#ff5a4e', col2: '#ffd23e', mix: 0.55, blend: 'lighter', layer: 1, flat: 0.82, alpha: 0.88 });
        addFx('fx_ring', x, y + 4, R * 0.5, R * 2.05, 0.26, { delay: 0.03, col: '#ffd23e', col2: '#ff5a4e', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.72 });
        addFx('fx_slash', x, y - 12, R * 0.9, R * 1.95, 0.24, { delay: 0.02, rot: a, vrot: 9 * sw, col: '#ff5a4e', col2: '#fff4b8', mix: 0.52, blend: 'lighter', layer: 1, flat: 0.82, flipY: sw < 0, alpha: 0.92 });
        addFx('fx_slash', x, y - 12, R * 0.9, R * 1.95, 0.24, { delay: 0.04, rot: a + Math.PI, vrot: 9 * sw, col: '#ffd23e', col2: '#ffffff', mix: 0.42, blend: 'lighter', layer: 1, flat: 0.82, flipY: sw < 0, alpha: 0.82 });
      } else {
        addFx('fx_slash', x + ca * R * 0.22, y - 12 + sa * R * 0.18, R * 0.72, R * 1.68, 0.2, { delay: 0.02, rot: a, vrot: 2.4 * sw, col: '#ff5a4e', col2: '#ffd23e', mix: 0.52, blend: 'lighter', layer: 1, flat: 0.84, flipY: sw < 0, alpha: 0.92 });
        addFx('fx_slash', x + ca * R * 0.26, y - 12 + sa * R * 0.2, R * 0.62, R * 1.52, 0.24, { delay: 0.07, rot: a + sw * 0.18, col: '#ffd23e', col2: '#ffffff', mix: 0.35, blend: 'lighter', layer: 1, flat: 0.84, flipY: sw < 0, alpha: 0.45 });
      }
      addGMark('gouge', x + ca * R * (big ? 0 : 0.34), y + 6 + sa * R * (big ? 0 : 0.24), R * (big ? 0.82 : 0.62), a, '#ff5a4e', '#ffd23e', 1.4);
      for (let i = 0, n = big ? 18 : 11; i < n; i++) { const aa = big ? i * TAU / n + rnd() * 0.2 : a + (rnd() - 0.5) * atk.arc, v = 150 + rnd() * 220; part(x + Math.cos(aa) * R * 0.52, y - 12 + Math.sin(aa) * R * 0.42, Math.cos(aa) * v, Math.sin(aa) * v, 0.3, i % 2 ? '#ffd23e' : '#ff5a4e', (big ? 7 : 5.5) + rnd() * 3, 1, 1); }
      if (nearCam) { AU.play(big ? 'slam' : 'slash'); if (big && atk.shake) G.shake = Math.max(G.shake, atk.shake + 1.5); }
    } else if (chefId === 'mei') {
      const mx0 = x + ca * 20, my0 = y - 10 + sa * 14;
      addFx('fx_gold', mx0, my0, 14, 54 * area, 0.09, { rot: a, col: '#ffd23e', col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.9 });
      addFx('fx_flame', x + ca * 14, y - 10 + sa * 10, 48 * area, 142 * area, 0.22, { delay: 0.02, rot: a, col: '#ff7a1e', col2: '#fff3a0', mix: 0.25, blend: 'lighter', layer: 1, alpha: 0.9 });
      addFx('fx_ring', mx0, my0 + 8, 22, 82 * area, 0.22, { delay: 0.05, col: '#ffb02e', col2: '#ff4b1e', mix: 0.48, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.52 });
      addGMark('scorch', x + ca * 42, y + 6 + sa * 28, 34 * area, a, '#ff8a1e', '#1a0b16', 1.2);
      for (let i = 0; i < 11; i++) { const aa = a + (rnd() - 0.5) * 0.95, v = 110 + rnd() * 185; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v, 0.28, i % 3 === 0 ? '#fff3a0' : i % 2 ? '#ffb02e' : '#ff4b1e', 5 + rnd() * 4, 1, i % 2); }
      if (nearCam) AU.play('flame');
    } else if (chefId === 'bruno') {
      const R = atk.r * area;
      addFx('fx_gold', x, y - 34, 18, 72, 0.08, { rot: a, col: '#ffd23e', col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.92 });
      if (G.rings.length < 175) G.rings.push({ k: 'smash', x, y, a, r: R, life: 0.4, max: 0.4 });
      addFx('fx_ring', x, y, R * 0.42, R * 2.15, 0.34, { delay: 0.02, col: '#ffd23e', col2: '#c98a5a', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.88 });
      addFx('fx_blast', x, y - 10, R * 0.45, R * 1.45, 0.28, { delay: 0.02, rot: (rnd() - 0.5) * 0.4, col: '#ffb02e', col2: '#fff3b0', mix: 0.42, blend: 'screen', layer: 1, ease: 1, alpha: 0.82 });
      addFx('fx_ring', x, y, R * 0.8, R * 2.4, 0.32, { delay: 0.09, col: '#c98a5a', col2: '#ffd23e', mix: 0.5, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.42 });
      addGMark('crater', x, y + 2, R * 0.92, a, '#ffd23e', '#c98a5a', 2.1);
      for (let i = 0; i < 18; i++) { const aa = i * TAU / 18 + (rnd() - 0.5) * 0.2, v = 100 + rnd() * 195; part(x + Math.cos(aa) * 18, y + Math.sin(aa) * 12, Math.cos(aa) * v, Math.sin(aa) * v * 0.7 - 65, 0.46, pick(['#ffd23e', '#c98a5a', '#fff3b0']), 6 + rnd() * 5, i % 2, 2, 290); }
      if (nearCam) { AU.play('slam'); if (atk.shake) G.shake = Math.max(G.shake, atk.shake + 1.5); }
    } else if (chefId === 'sofia') {
      const mx0 = x + ca * 18, my0 = y - 10 + sa * 12;
      addFx('fx_sugar', mx0, my0, 16, 74 * area, 0.18, { rot: a, vrot: 4.5, col: '#ff7ad9', col2: '#6ef3ff', mix: 0.35, blend: 'lighter', layer: 1, ease: 1, alpha: 0.9 });
      addFx('fx_slash', x + ca * 26, y - 10 + sa * 18, 34 * area, 92 * area, 0.16, { delay: 0.03, rot: a, col: '#6ef3ff', col2: '#ff9ae8', mix: 0.55, blend: 'lighter', layer: 1, alpha: 0.68 });
      addGMark('frost', x + ca * 30, y + 8 + sa * 20, 28 * area, a, '#ff7ad9', '#6ef3ff', 1.1);
      for (let i = 0; i < 10; i++) { const aa = a + (rnd() - 0.5) * 0.78, v = 95 + rnd() * 165; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v, 0.26, i % 2 ? '#ff7ad9' : '#6ef3ff', 5 + rnd() * 3, 1, 2); }
      if (nearCam) AU.play('zap');
    } else if (chefId === 'omar') {
      const mx0 = x + ca * 22, my0 = y - 10 + sa * 15;
      addFx('fx_gold', mx0, my0, 16, 62 * area, 0.09, { rot: a, col: '#ffd23e', col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.92 });
      addFx('fx_flame', x + ca * 14, y - 10 + sa * 10, 44 * area, 134 * area, 0.22, { delay: 0.02, rot: a, col: '#ff8a2e', col2: '#ffd23e', mix: 0.28, blend: 'lighter', layer: 1, alpha: 0.88 });
      addFx('fx_slash', mx0 + ca * 18, my0 + sa * 12, 36 * area, 96 * area, 0.18, { delay: 0.04, rot: a, col: '#ff5a1e', col2: '#ffd23e', mix: 0.5, blend: 'lighter', layer: 1, alpha: 0.72 });
      addGMark('char', x + ca * 22, y + 8 + sa * 15, 68 * area, a, '#ff8a2e', '#1a0b16', 1.5);
      for (let i = 0; i < 12; i++) { const aa = a + (rnd() - 0.5) * 0.62, v = 130 + rnd() * 210; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v, 0.32, pick(['#ff8a2e', '#ffd23e', '#ff3b1e']), 5.5 + rnd() * 4, 1, 1); }
      if (nearCam) AU.play('flame');
    } else if (chefId === 'linh') {
      const mx0 = x + ca * 24, my0 = y - 8 + sa * 16;
      addFx('fx_gold', mx0, my0, 14, 54 * area, 0.09, { rot: a, col: '#fff4c2', col2: '#3dd9a0', blend: 'lighter', layer: 1, ease: 2, alpha: 0.85 });
      addFx('fx_splash', mx0 + ca * 12, my0 + sa * 8, 46 * area, (big ? 156 : 124) * area, 0.26, { delay: 0.02, rot: a, col: '#3dd9a0', col2: '#fff4c2', mix: 0.42, blend: 'screen', layer: 1, flat: 0.76, alpha: 0.9 });
      addFx('fx_slash', mx0 + ca * 14, my0 + sa * 10, 48 * area, (big ? 162 : 128) * area, 0.22, { delay: 0.03, rot: a, col: '#3dd9a0', col2: '#fff4c2', mix: 0.58, blend: 'lighter', layer: 1, flat: 0.82, alpha: 0.75 });
      addGMark('broth', mx0 + ca * 20, y + 8 + sa * 16, (big ? 62 : 48) * area, a, '#3dd9a0', '#fff4c2', 1.5);
      for (let i = 0; i < 12; i++) { const aa = a + (rnd() - 0.5) * 1.15, v = 105 + rnd() * 170; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v - 18, 0.32, i % 2 ? '#3dd9a0' : '#fff4c2', 5 + rnd() * 4, 1, i % 3 === 0 ? 3 : 0, 120); }
      if (nearCam) AU.play('splash');
    } else if (chefId === 'kenji') {
      addFx('fx_impact', x, y - 14, 22, 92 * area, 0.1, { rot: a, col: '#4cc9ff', col2: '#ffffff', mix: 0.45, blend: 'lighter', layer: 1, ease: 2, alpha: 0.96 });
      addFx('fx_slash', x + ca * 64 * area, y - 12 + sa * 48 * area, 76 * area, 198 * area, 0.2, { delay: 0.02, rot: a, col: '#4cc9ff', col2: '#ffffff', mix: 0.58, blend: 'lighter', layer: 1, alpha: 0.92 });
      addFx('fx_shadow', x + ca * 88 * area, y - 12 + sa * 66 * area, 46 * area, 128 * area, 0.24, { delay: 0.06, rot: a, vrot: 9, col: '#4cc9ff', col2: '#e6fbff', mix: 0.5, blend: 'lighter', layer: 1, alpha: 0.62 });
      addGMark('cut', x + ca * 78 * area, y + 6 + sa * 58 * area, 92 * area, a, '#4cc9ff', '#ffffff', 1.3);
      for (let i = 0; i < 12; i++) { const aa = a + (rnd() - 0.5) * 0.45, v = 170 + rnd() * 260; part(x, y - 10, Math.cos(aa) * v, Math.sin(aa) * v, 0.24, i % 2 ? '#4cc9ff' : '#ffffff', 4.5 + rnd() * 3.5, 1, 1); }
      if (nearCam) AU.play('slash');
    } else if (chefId === 'rosa') {
      addFx('fx_gold', x, y - 14, 24, 128 * area, 0.26, { rot: rnd() * TAU, vrot: 2.8, col: '#ffd23e', col2: '#ffb84d', mix: 0.25, blend: 'lighter', layer: 1, ease: 1, alpha: 0.92 });
      addFx('fx_ring', x, y + 6, 30, 146 * area, 0.3, { delay: 0.03, col: '#b57cff', col2: '#ffd23e', mix: 0.5, blend: 'lighter', layer: 0, flat: 0.65, alpha: 0.82 });
      addGMark('gold', x, y + 6, 62 * area, 0, '#b57cff', '#ffd23e', 2.4);
      for (let i = 0; i < 14; i++) { const aa = i * TAU / 14, v = 80 + rnd() * 130; part(x, y - 8, Math.cos(aa) * v, Math.sin(aa) * v * 0.7 - 32, 0.36, i % 3 === 0 ? '#b57cff' : i % 2 ? '#ffd23e' : '#ffb84d', 5 + rnd() * 3.5, 1, i % 2); }
      if (nearCam) AU.play('slam');
    } else if (chefId === 'blaze') {
      const cMain = big ? '#6ef3ff' : '#ff4522', cCore = big ? '#e0fbff' : '#ffd23e';
      const mx0 = x + ca * 22, my0 = y - 10 + sa * 15;
      addFx('fx_impact', mx0, my0, 14, 52 * area, 0.08, { rot: a, col: cCore, col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.85 });
      addFx('fx_flame', x + ca * 18, y - 10 + sa * 13, 86 * area, 218 * area, 0.2, { delay: 0.01, rot: a, col: cMain, col2: cCore, mix: big ? 0.62 : 0.22, blend: 'lighter', layer: 1, alpha: 0.85 });
      addGMark('scorch', x + ca * 96 * area, y + 6 + sa * 68 * area, 38 * area, a, cMain, '#1a0b16', 1.1);
      for (let i = 0; i < 9; i++) { const aa = a + (rnd() - 0.5) * 0.75, v = 190 + rnd() * 240; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v, 0.24, i % 2 ? cMain : cCore, 5.5 + rnd() * 4, 1, 1); }
      if (nearCam) AU.play('flame');
    } else if (chefId === 'raven') {
      const mx0 = x + ca * 18, my0 = y - 10 + sa * 12;
      addFx('fx_shadow', mx0, my0, 26, (big ? 132 : 98) * area, 0.22, { rot: a, vrot: 10, col: '#8b4dff', col2: '#3ee6d0', mix: 0.45, blend: 'lighter', layer: 1, ease: 1, alpha: 0.9 });
      addFx('fx_slash', mx0 + ca * 16, my0 + sa * 12, 42 * area, (big ? 148 : 112) * area, 0.2, { delay: 0.02, rot: a, col: '#8b4dff', col2: '#e0c6ff', mix: 0.58, blend: 'lighter', layer: 1, alpha: 0.78 });
      addGMark('rune', x, y + 10, 44 * area, a, '#8b4dff', '#3ee6d0', 1.35);
      for (let i = 0; i < 11; i++) { const aa = a + (rnd() - 0.5) * 0.95, v = 125 + rnd() * 185; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v, 0.28, i % 3 === 0 ? '#3ee6d0' : i % 2 ? '#8b4dff' : '#e0c6ff', 5 + rnd() * 3, 1, 2); }
      if (nearCam) AU.play('slash');
    } else if (chefId === 'viktor') {
      const mx0 = x + ca * 22, my0 = y - 12 + sa * 15;
      addFx('fx_impact', mx0, my0, 18, 68 * area, 0.1, { rot: a, col: '#6ef3ff', col2: '#ffffff', mix: 0.4, blend: 'lighter', layer: 1, ease: 2, alpha: 0.92 });
      addFx('fx_slash', mx0 + ca * 18, my0 + sa * 12, 40 * area, 112 * area, 0.18, { delay: 0.02, rot: a, col: '#90a8c3', col2: '#6ef3ff', mix: 0.55, blend: 'lighter', layer: 1, alpha: 0.8 });
      addFx('fx_ring', x, y + 8, 24, 88 * area, 0.22, { delay: 0.03, col: '#90a8c3', col2: '#6ef3ff', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.65, alpha: 0.56 });
      for (let i = 0; i < 10; i++) { const aa = a + (rnd() - 0.5) * 0.52, v = 150 + rnd() * 220; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v, 0.26, i % 2 ? '#cfd9e6' : '#6ef3ff', 5 + rnd() * 3, 1, 1); }
      if (nearCam) AU.play('slam');
    } else if (chefId === 'zhao') {
      const sw = area < 0 ? -1 : 1, ar = Math.abs(area), R = atk.range * ar;
      const tipA = a + atk.arc * 0.48 * sw, tx = x + Math.cos(tipA) * R, ty = y - 10 + Math.sin(tipA) * R * 0.82;
      addFx('fx_gold', x + ca * 14, y - 12 + sa * 10, 16, 56 * ar, 0.08, { rot: a, col: '#ffd23e', col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.9 });
      if (G.rings.length < 180) G.rings.push({ k: 'whip', x, y: y - 10, a, r: R, sw, big: !!big, life: 0.26, max: 0.26 });
      addFx('fx_slash', x + ca * R * 0.28, y - 10 + sa * R * 0.22, R * 0.72, R * 1.62, 0.22, { delay: 0.02, rot: a, vrot: 2.8 * sw, col: '#f7a824', col2: '#fff6d0', mix: 0.48, blend: 'lighter', layer: 1, flat: 0.82, flipY: sw < 0, alpha: 0.86 });
      // Supersonic whip-tip crack burst!
      addFx('fx_impact', tx, ty, 20, (big ? 96 : 74) * ar, 0.2, { delay: 0.06, rot: tipA, vrot: 5 * sw, col: '#ffd23e', col2: '#ffffff', mix: 0.35, blend: 'lighter', layer: 1, ease: 1, alpha: 0.95 });
      addFx('fx_gold', tx, ty, 18, (big ? 84 : 62) * ar, 0.22, { delay: 0.07, rot: tipA, col: '#f7a824', col2: '#fff6d0', mix: 0.28, blend: 'lighter', layer: 1, alpha: 0.72 });
      addGMark('gouge', x + ca * R * 0.42, y + 6 + sa * R * 0.3, R * 0.56, a, '#f7a824', '#fff6d0', 1.3);
      for (let i = 0; i < 13; i++) { const aa = a + (rnd() - 0.5) * atk.arc * 0.9, v = 130 + rnd() * 210; part(x + Math.cos(aa) * R * 0.68, y - 10 + Math.sin(aa) * R * 0.52, Math.cos(aa) * v, Math.sin(aa) * v, 0.28, i % 2 ? '#ffd23e' : '#fff6d0', 5 + rnd() * 3.5, 1, 1); }
      if (nearCam) AU.play('slash');
    } else if (chefId === 'nika') {
      const mx0 = x + ca * 34, my0 = y - 14 + sa * 22;
      if (G.rings.length < 195) G.rings.push({ k: 'trident', x, y: y - 14, a, r: 126 * area, life: 0.24, max: 0.24 });
      addFx('fx_slash', x + ca * 58 * area, y - 14 + sa * 40 * area, 38 * area, 132 * area, 0.2, { rot: a, col: '#48e2ff', col2: '#ccfaff', mix: 0.62, blend: 'source-over', layer: 1, flat: 0.82, alpha: 0.78 });
      addFx('fx_sugar', mx0 + ca * 38 * area, my0 + sa * 26 * area, 18, 86 * area, 0.2, { rot: a, vrot: 3, col: '#6ef3ff', col2: '#ccfaff', mix: 0.56, blend: 'source-over', layer: 1, ease: 1, alpha: 0.82 });
      addGMark('cut', x + ca * 64 * area, y + 4 + sa * 46 * area, 88 * area, a, '#6ef3ff', '#d8fcff', 1.5);
      for (let i = 0; i < 12; i++) { const aa = a + (rnd() - 0.5) * 0.46, v = 155 + rnd() * 225; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v * 0.78, 0.26, i % 2 ? '#6ef3ff' : '#ccfaff', 4.8 + rnd() * 3.4, 0, 2); }
      if (nearCam) { AU.play('slash'); AU.play('shatter'); G.shake = Math.max(G.shake, 3.2); }
    } else if (chefId === 'volt') {
      const px = -sa * 17, py = ca * 12;
      const lx = x + ca * 16 + px, ly = y - 16 + sa * 11 + py;
      const rx = x + ca * 16 - px, ry = y - 16 + sa * 11 - py;
      const cxm = x + ca * 26, cym = y - 17 + sa * 17;
      addFx('fx_impact', lx, ly, 16, (big ? 74 : 56) * area, 0.14, { rot: rnd() * TAU, col: '#ffe033', col2: '#6ef3ff', mix: 0.42, blend: 'lighter', layer: 1, ease: 2, alpha: 0.92 });
      addFx('fx_impact', rx, ry, 16, (big ? 74 : 56) * area, 0.14, { delay: 0.02, rot: rnd() * TAU, col: '#6ef3ff', col2: '#ffe033', mix: 0.42, blend: 'lighter', layer: 1, ease: 2, alpha: 0.92 });
      addFx('fx_bolt', cxm, cym + 6, 40 * area, (big ? 116 : 86) * area, 0.18, { delay: 0.02, col: '#ffe033', col2: '#6ef3ff', mix: 0.28, blend: 'lighter', layer: 1, ease: 1, alpha: 0.84 });
      if (G.rings.length < 210) G.rings.push({ k: 'vzap', pts: [[lx | 0, ly | 0], [cxm | 0, (cym - 3) | 0], [rx | 0, ry | 0]], life: 0.16, max: 0.16 });
      addGMark('zap', x + ca * 26, y + 8 + sa * 18, 36 * area, rnd() * TAU, '#ffe033', '#6ef3ff', 1.25);
      for (let i = 0; i < 12; i++) {
        const fromL = i % 2 === 0, ox0 = fromL ? lx : rx, oy0 = fromL ? ly : ry;
        const aa = a + (rnd() - 0.5) * 0.95, v = 130 + rnd() * 210;
        part(ox0, oy0, Math.cos(aa) * v, Math.sin(aa) * v, 0.24, i % 4 === 3 ? '#b86e38' : i % 2 ? '#ffe033' : '#6ef3ff', 4.6 + rnd() * 3, i % 4 !== 3 ? 1 : 0, i % 4 === 3 ? 0 : 1);
      }
      if (nearCam) AU.play('zap');
    } else if (chefId === 'marco') {
      const mx0 = x + ca * 26, my0 = y - 24 + sa * 16;
      if (G.rings.length < 195) G.rings.push({ k: 'bmuzzle', x: mx0, y: my0, a, r: 44 * area, life: 0.2, max: 0.2 });
      addFx('fx_gold', mx0, my0, 18, 78 * area, 0.1, { rot: a, col: '#ffd23e', col2: '#d98a3c', blend: 'lighter', layer: 1, ease: 2, alpha: 0.92 });
      addFx('fx_flame', x + ca * 16, y - 24 + sa * 11, 48 * area, 148 * area, 0.22, { delay: 0.01, rot: a, col: '#ff6a1e', col2: '#ffd23e', mix: 0.24, blend: 'lighter', layer: 1, alpha: 0.9 });
      addFx('fx_blast', mx0 + ca * 6, my0 + sa * 4, 32 * area, 98 * area, 0.24, { delay: 0.02, rot: a, col: '#cd7f32', col2: '#ffd23e', mix: 0.34, blend: 'screen', layer: 1, ease: 1, alpha: 0.86 });
      addGMark('scorch', mx0 + ca * 18, y + 8 + sa * 14, 42 * area, a, '#b87333', '#1a0b16', 1.5);
      for (let i = 0; i < 15; i++) { const aa = a + (rnd() - 0.5) * 0.82, v = 105 + rnd() * 210; part(mx0, my0, Math.cos(aa) * v, Math.sin(aa) * v, 0.36, i < 6 ? '#e4dfe8' : i % 3 === 0 ? '#cd7f32' : i % 2 ? '#ff7a1e' : '#ffd23e', 6 + rnd() * 4.5, i >= 6 ? 1 : 0, i < 6 ? 3 : 1); }
      if (nearCam) { AU.play('cannon'); if (atk.shake) G.shake = Math.max(G.shake, atk.shake); }
    }
  }
  function addZone(z) { if (G.zones.length >= 40) G.zones.shift(); G.zones.push(z); }
  function sched(delay, fn) { if (G && G.pendQ) G.pendQ.push({ t: G.t + delay, fn }); }
  function showUltBanner(chef, pName) {
    if (!chef || !chef.ult) return;
    G.ultBan = { chef, name: chef.ult.name, col: chef.color, pName: G.n > 1 ? (pName || '') : '', life: 1.4, max: 1.4 };
  }
  function addBowlHit(P, n) {
    if (!P || P.down || P.chef !== 'linh') return;
    const sk = chefOf('linh').skill, tb = tlOf(P, 'linh_bowl'), need = [sk.need || 7, 6, 5, 4][tb];
    P.bowl = (P.bowl || 0) + n;
    if (P.bowl < need) return;
    P.bowl = Math.min(need - 1, P.bowl - need);
    const pct = (sk.healPct || 0.08) + [0, 0.03, 0.04, 0.06][tb], area = P.st.area || 1, sc = sigLvlScale();
    const healed = [];
    for (const Q2 of G.players) {
      if (Q2.down) continue;
      if (Q2 === P || (Q2.x - P.x) ** 2 + (Q2.y - P.y) ** 2 <= (sk.range || 380) ** 2) {
        Q2.hp = Math.min(Q2.st.hp, Q2.hp + Math.max(8, Q2.st.hp * pct));
        if (tb >= 3) Q2.brothSpdT = 1.8;
        healed.push(Q2);
        if (G.rings.length < 180) G.rings.push({ k: 'bheal', x: Q2.x, y: Q2.y, r: 72, life: 0.36, max: 0.36 });
        addFx('fx_splash', Q2.x, Q2.y, 32, 136, 0.32, { col: '#3dd9a0', col2: '#fff4c2', mix: 0.42, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.78 });
      }
    }
    if (G.t > (P.bowlTxtT || 0)) { P.bowlTxtT = G.t + 3.6; txt(P.x, P.y - 72, 'PHO BOWL! +HP', '#3dd9a0'); }
    if (tb >= 1) {
      const nR = [0, 136, 170, 210][tb] * area, nDmg = [0, 12, 16, 22][tb] * sc;
      const centers = tb >= 2 ? healed : [P];
      const hitS = new Set();
      for (const C of centers) {
        if (G.rings.length < 180) G.rings.push({ k: 'bheal', x: C.x, y: C.y, r: nR, life: 0.42, max: 0.42, spice: 1 });
        addFx('fx_gold', C.x, C.y - 8, 36, nR * 1.65, 0.3, { rot: rnd() * TAU, vrot: 3, col: '#3dd9a0', col2: '#ffd23e', mix: 0.42, blend: 'lighter', layer: 1, alpha: 0.78 });
        ev('w', C.x | 0, C.y | 0, nR | 0);
        for (const e of near(C.x, C.y, nR, tmp3)) {
          if (hitS.has(e)) continue; hitS.add(e);
          const ea = Math.atan2(e.y - C.y, e.x - C.x);
          hurt(P, e, nDmg, Math.cos(ea) * 190, Math.sin(ea) * 190, false, { sig: true });
        }
      }
    }
  }
  function doBrunoSlam(P, sx, sy, a, R, dmg, stunM, isAfter, spawnExtras) {
    const atk = chefOf('bruno').attack;
    const nearCam = G.n === 1 || P === G.p || (sx - G.cam.x) ** 2 + (sy - G.cam.y) ** 2 < 640 * 640;
    sigFx('bruno', sx, sy, a, !isAfter, R / (atk.r || 142), nearCam);
    if (!isAfter) ev('a', P.id, +a.toFixed(2), 1, sx | 0, sy | 0, +(R / (atk.r || 134)).toFixed(2));
    else ev('b', sx | 0, sy | 0, R | 0);
    for (const e of near(sx, sy, R, tmp)) {
      const ea = Math.atan2(e.y - sy, e.x - sx);
      hurt(P, e, dmg, Math.cos(ea) * atk.kb, Math.sin(ea) * atk.kb, false, { sig: true });
      if (e.alive) { if (e.boss) e.slow = Math.max(e.slow, 0.4); else e.stunT = Math.max(e.stunT || 0, (e.elite ? atk.eliteStun : atk.stun) * stunM); }
    }
    if (!spawnExtras) return;
    const tRock = tlOf(P, 'bruno_rock'), tIron = tlOf(P, 'bruno_iron'), sc = sigLvlScale(), area = P.st.area || 1;
    if (tRock >= 1) {
      const nS = [0, 4, 6, 8][tRock];
      for (let i = 0; i < nS; i++) {
        const sa = a + i * TAU / nS + 0.25;
        G.shots.push({ k: 'shard', sig: true, o: P, x: sx, y: sy - 6, vx: Math.cos(sa) * 540, vy: Math.sin(sa) * 540, r: 16 * area, life: 0.52, pierce: 2, dmg: atk.dmg * 0.42 * sc, boom: tRock >= 3, hit: new Set(), a: sa, evo: tRock >= 3 ? 1 : 0 });
      }
    }
    if (tIron >= 1) {
      addZone({ kind: 'crack', o: P, x: sx, y: sy, r: R * 0.86, life: tIron >= 2 ? 2.1 : 1.4, max: tIron >= 2 ? 2.1 : 1.4, tick: 0.45, period: 0.65, dmg: atk.dmg * 0.42 * sc, src: 'sig' });
    }
  }
  function isDashSafe(P, nx, ny, step) {
    if (P.moving && P.mx * nx + P.my * ny < 0.16) return false;
    const tx = P.x + nx * step, ty = P.y + ny * step;
    for (const h of G.haz) {
      if ((h.kind === 'drop' || h.kind === 'bolt') && h.warn <= 0) continue;
      if (h.kind === 'roll') { if (Math.abs(ty - h.y) < 62 && Math.abs(tx - h.x) < (h.warn > 0 ? 520 : 120)) return false; continue; }
      if (h.kind === 'fire' || h.kind === 'drop' || h.kind === 'bolt' || h.kind === 'spore' || h.kind === 'tide') {
        const rr = h.r + 30; if ((tx - h.x) ** 2 + (ty - h.y) ** 2 < rr * rr) return false;
      }
    }
    for (const e of G.en) if (e.alive && e.boss && (tx - e.x) ** 2 + (ty - e.y) ** 2 < (e.r + 44) ** 2) return false;
    for (const b of G.ebul) if ((tx - b.x) ** 2 + (ty - b.y) ** 2 < 52 * 52) return false;
    return true;
  }
  function slashCorridor(P, x0, y0, x1, y1, wid, dmg, critCh, colIdx) {
    if (G.slashes.length < 56) G.slashes.push({ x0, y0: y0 - 10, x1, y1: y1 - 10, w: wid, col: colIdx || 0, life: 0.24, max: 0.24 });
    const ca0 = Math.atan2(y1 - y0, x1 - x0), clen = Math.hypot(x1 - x0, y1 - y0);
    addFx('fx_slash', (x0 + x1) * 0.5, (y0 + y1) * 0.5 - 10, clen * 0.45, Math.max(95, clen * 0.92), 0.2, { rot: ca0, col: colIdx ? '#ffd23e' : '#4cc9ff', col2: '#ffffff', mix: 0.55, blend: 'lighter', layer: 1, alpha: 0.84 });
    ev('sl', x0 | 0, (y0 - 10) | 0, x1 | 0, (y1 - 10) | 0, colIdx || 0);
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1, mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5, R = Math.sqrt(L2) * 0.5 + wid + 36;
    const hitSet = new Set(), crits = [], prevC = P.combo || 0;
    for (const e of near(mx, my, R, tmp).slice()) {
      const t = clamp(((e.x - x0) * dx + (e.y - y0) * dy) / L2, 0, 1);
      const px = x0 + dx * t, py = y0 + dy * t, rr = wid * 0.5 + e.r;
      if ((e.x - px) ** 2 + (e.y - py) ** 2 <= rr * rr) {
        hitSet.add(e);
        const forceC = rnd() < critCh;
        hurt(P, e, dmg, (dx / Math.sqrt(L2)) * 120, (dy / Math.sqrt(L2)) * 120, forceC, { sig: true, critCh: 0 });
        if (forceC) crits.push(e);
      }
    }
    const tc = tlOf(P, 'kenji_chain');
    if (tc >= 1 && (crits.length || (P.combo || 0) > prevC)) {
      let cur = crits[0] || { x: x1, y: y1 }, nC = [0, 1, 2, 2][tc];
      for (let i = 0; i < nC; i++) {
        const nxE = nearest(cur.x, cur.y, 195, hitSet); if (!nxE) break;
        hitSet.add(nxE);
        if (G.slashes.length < 48) G.slashes.push({ x0: cur.x, y0: cur.y - 10, x1: nxE.x, y1: nxE.y - 10, w: wid * 0.65, col: 1, life: 0.18, max: 0.18 });
        ev('sl', cur.x | 0, (cur.y - 10) | 0, nxE.x | 0, (nxE.y - 10) | 0, 1);
        hurt(P, nxE, dmg * 0.45, 0, 0, rnd() < critCh * 0.75, { sig: true, critCh: 0 });
        cur = nxE;
      }
    }
    return hitSet;
  }
  function popOvenBlast(t) {
    if (!t || !t.o) return;
    const P = t.o, area = P.st.area || 1, R = 92 * area, sc = sigLvlScale();
    boom(t.x, t.y, R, 12); ev('b', t.x | 0, t.y | 0, R | 0);
    for (const e of near(t.x, t.y, R, tmp3).slice()) {
      const a = Math.atan2(e.y - t.y, e.x - t.x);
      hurt(P, e, 10 * sc, Math.cos(a) * 165, Math.sin(a) * 165, false, { sig: true });
    }
  }
  function placeOven(P, ox, oy, gold, dur) {
    const atk = chefOf('rosa').attack, tOv = tlOf(P, 'rosa_ovens'), area = P.st.area || 1, sc = sigLvlScale();
    if (!gold) {
      const maxOv = atk.max + (tOv >= 3 ? 2 : tOv >= 1 ? 1 : 0), mine = G.turrets.filter((q) => q.o === P && !q.gold);
      if (mine.length >= maxOv) {
        const old = mine[0]; old.life = 0;
        if (tOv >= 2) popOvenBlast(old);
        G.turrets = G.turrets.filter((q) => q.life > 0);
      }
    }
    const ov = {
      o: P, gold: !!gold, x: ox, y: oy, r: gold ? 28 : 20, auraR: gold ? 240 : 185,
      life: dur || atk.life, max: dur || atk.life, cd: 0.16, fireCd: gold ? 0.62 : atk.fireCd,
      pulseT: 0.85, anim: 0,
    };
    G.turrets.push(ov);
    if (!gold && tOv >= 3) {
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4;
        G.shots.push({ k: 'dough', sig: true, o: P, x: ox, y: oy - 10, vx: Math.cos(a) * atk.speed, vy: Math.sin(a) * atk.speed, r: atk.r * area, splashR: atk.splashR * area, life: 0.68, dmg: atk.dmg * 0.55 * sc, bounce: 0, hit: new Set(), a, evo: 0 });
      }
    }
    return ov;
  }
  function addVoltCoffee(P, amt) {
    if (!P || P.down || P.chef !== 'volt' || P.surgeSpdT > 0) return;
    P.coffee = (P.coffee || 0) + amt;
    if (P.coffee < 100) return;
    P.coffee = 0;
    const tb = tlOf(P, 'volt_brew'), sk = chefOf('volt').skill;
    P.surgeSpdT = tb >= 1 ? 3.2 : (sk.dur || 2.6);
    if (G.t > (P.coffeeTxtT || 0)) { P.coffeeTxtT = G.t + 5.5; txt(P.x, P.y - 56, 'ESPRESSO SURGE!', '#ffe033'); if (P === G.p) AU.play('pick'); }
    if (tb >= 2) {
      const area = P.st.area || 1, R = 148 * area, sc = sigLvlScale();
      srcW = null;
      if (G.rings.length < 180) G.rings.push({ k: 'bheal', x: P.x, y: P.y, r: R, life: 0.34, max: 0.34, spice: 1 });
      ev('w', P.x | 0, P.y | 0, R | 0);
      for (const e of near(P.x, P.y, R, tmp3).slice()) {
        const ea = Math.atan2(e.y - P.y, e.x - P.x);
        hurt(P, e, (tb >= 3 ? 12 : 9.5) * sc, Math.cos(ea) * 190, Math.sin(ea) * 190, false, { sig: true });
        if (e.alive) { e.shockT = 1.6; if (!e.boss) e.stunT = Math.max(e.stunT || 0, 0.45); }
      }
    }
  }
  function grantViktorShield(P, isBig) {
    if (!P || P.down || P.chef !== 'viktor') return;
    const sk = chefOf('viktor').skill, tp = tlOf(P, 'viktor_plate');
    const gain = P.st.hp * (isBig ? (sk.elitePct || 0.22) : (sk.pct || 0.12)) * (tp >= 1 ? 1.4 : 1);
    const cap = P.st.hp * [sk.maxPct || 0.45, 0.65, 0.65, 0.85][tp];
    P.shield = Math.min(cap, (P.shield || 0) + gain);
    P.shieldT = sk.dur || 5.0;
    if (tp >= 3) {
      const R = 136 * (P.st.area || 1), sc = sigLvlScale();
      srcW = null;
      if (G.rings.length < 180) G.rings.push({ k: 'kwind', x: P.x, y: P.y - 6, r: R, life: 0.24, max: 0.24 });
      for (const e of near(P.x, P.y, R, tmp3).slice()) {
        const ea = Math.atan2(e.y - P.y, e.x - P.x);
        hurt(P, e, 7.5 * sc, Math.cos(ea) * 170, Math.sin(ea) * 170, false, { sig: true });
      }
    }
  }
  function pickHookTarget(P, maxR, used) {
    let best = null, bs = -1, max2 = maxR * maxR;
    for (const e of G.en) {
      if (!e.alive || (e.hookedT || 0) > 0 || (used && used.has(e))) continue;
      const d2 = (e.x - P.x) ** 2 + (e.y - P.y) ** 2;
      if (d2 > max2) continue;
      const d = Math.sqrt(d2);
      const s = (e.elite ? 3200 : e.boss ? 1600 : d > 125 ? 650 + e.hp * 0.4 : 0) + d;
      if (s > bs) { bs = s; best = e; }
    }
    return best;
  }
  function fireZhaoKick(P, idx, isFin) {
    if (!G || G.over || !P || P.down) return;
    const sk = chefOf('zhao').skill, area = P.st.area || 1, sc = sigLvlScale(), tKick = tlOf(P, 'zhao_kicks');
    const R = (isFin ? 162 : (sk.r || 178)) * area;
    const t = nearest(P.x, P.y, R + 45);
    const a = t ? Math.atan2(t.y - P.y, t.x - P.x) : (P.face >= 0 ? 0 : Math.PI);
    srcW = null;
    if (G.rings.length < 180) G.rings.push({ k: 'kick', x: P.x, y: P.y - 10, a, r: R, big: isFin, life: 0.22, max: 0.22 });
    ev('kc', P.x | 0, (P.y - 10) | 0, +a.toFixed(2), R | 0, isFin ? 1 : 0);
    if (G.n === 1 || P === G.p || (P.x - G.cam.x) ** 2 + (P.y - G.cam.y) ** 2 < 640 * 640) AU.play(isFin ? 'boom' : 'shoot');
    for (const e of near(P.x, P.y, R, tmp3).slice()) {
      const ea = Math.atan2(e.y - P.y, e.x - P.x);
      if (!isFin) {
        const da = Math.atan2(Math.sin(ea - a), Math.cos(ea - a));
        if (Math.abs(da) > 0.95 && (e.x - P.x) ** 2 + (e.y - P.y) ** 2 > (e.r + 32) ** 2) continue;
      }
      hurt(P, e, (isFin ? sk.finDmg : sk.dmg) * sc, Math.cos(ea) * (isFin ? 320 : 190), Math.sin(ea) * (isFin ? 320 : 190), false, { sig: true });
    }
    if (isFin && tKick >= 2) {
      const nW = tKick >= 3 ? 2 : 1;
      for (let i = 0; i < nW; i++) {
        const wa = a + (i - (nW - 1) / 2) * 0.26;
        G.shots.push({ k: 'chiwave', sig: true, o: P, x: P.x + Math.cos(wa) * 22, y: P.y - 10 + Math.sin(wa) * 16, vx: Math.cos(wa) * 640, vy: Math.sin(wa) * 640, r: 32 * area, life: 0.54, dmg: sk.finDmg * 0.55 * sc, hit: new Set(), a: wa, evo: 1 });
      }
    }
  }
  function spawnMarcoBarrel(P, x, y) {
    if (!P || G.barrels.length >= 10) return;
    const sk = chefOf('marco').skill, tb = tlOf(P, 'marco_barrel'), area = P.st.area || 1, sc = sigLvlScale();
    const nB = tb >= 3 ? 2 : 1;
    for (let i = 0; i < nB && G.barrels.length < 10; i++) {
      const ox = nB > 1 ? (i ? 32 : -32) : 0, oy = nB > 1 ? (i ? 14 : -14) : 0;
      G.barrels.push({ o: P, x: x + ox, y: y + oy, r: (sk.barrelR || 118) * (tb >= 1 ? 1.15 : 1) * area, dmg: (sk.barrelDmg || 16) * (nB > 1 ? 0.68 : 1) * sc, life: 1.15, max: 1.15, arm: 0.42, rum: tb >= 3 });
    }
  }
  function detonateBarrel(b, bonusMul) {
    if (!b || b.dead) return;
    b.dead = true;
    const P = b.o, R = b.r, dmg = b.dmg * (bonusMul || 1);
    srcW = null;
    boom(b.x, b.y, R, 16); ev('b', b.x | 0, b.y | 0, R | 0); sfx('boom');
    for (const e of near(b.x, b.y, R, tmp3).slice()) {
      const a = Math.atan2(e.y - b.y, e.x - b.x);
      hurt(P, e, dmg, Math.cos(a) * 260, Math.sin(a) * 260, false, { sig: true });
    }
    if (b.rum) addZone({ kind: 'dfire', o: P, x: b.x, y: b.y, r: R * 0.52, life: 2.2, max: 2.2, tick: 0.28, period: 0.42, dmg: dmg * 0.15, src: 'sig' });
    const nC = b.rum ? 3 : 2;
    if (G.drops.length < 215) for (let i = 0; i < nC; i++) G.drops.push({ k: 'coin', x: b.x + (rnd() - 0.5) * 44, y: b.y + (rnd() - 0.5) * 34, v: 1 });
  }
  function detonateCannonball(s) {
    const P = s.o, R = s.splashR, bMul = s.blastMul || 1;
    srcW = null;
    boom(s.x, s.y, R, s.mini ? 7 : 13);
    if (!s.mini || rnd() < 0.5) ev('b', s.x | 0, s.y | 0, R | 0);
    if (!s.mini) sfx('boom');
    const opt = s.ult ? { ult: true } : { sig: true };
    const bf = (!s.ult && !s.mini && (chefOf('marco').attack.bossFocus || 1.35)) || 1;
    for (const e of near(s.x, s.y, R, tmp3).slice()) {
      const a = Math.atan2(e.y - s.y, e.x - s.x);
      let m = e.boss && e === s.directHit ? bf : 1;
      if (s.bossHits && e.boss) {
        const c = s.bossHits.get(e) || 0; s.bossHits.set(e, c + 1);
        if (c >= 1) m = Math.max(0.18, Math.pow(s.repeatMul || 0.36, Math.min(c, 3)));
      } else if (s.volley && s.volley.has(e)) m *= s.multiMul || 0.42;
      if (s.volley) s.volley.add(e);
      hurt(P, e, s.dmg * bMul * m, Math.cos(a) * (s.kb || 240), Math.sin(a) * (s.kb || 240), false, opt);
      if (e.alive && s.stun > 0 && !e.boss) e.stunT = Math.max(e.stunT || 0, e.elite ? s.stun * 0.55 : s.stun);
    }
    if (!s.mini && P && P.chef === 'marco' && tlOf(P, 'marco_barrel') >= 2) {
      for (const b of G.barrels) if (!b.dead && (b.x - s.x) ** 2 + (b.y - s.y) ** 2 <= (R + 42) ** 2) detonateBarrel(b, 1.2);
    }
    if (s.clusters > 0 && G.shots.length < 150) {
      const nC = s.clusters; s.clusters = 0;
      for (let i = 0; i < nC; i++) {
        const ca = i * TAU / nC + rnd() * 0.4, sp = 200 + rnd() * 85;
        G.shots.push({ k: 'cball', sig: true, mini: true, o: P, x: s.x, y: s.y, vx: Math.cos(ca) * sp, vy: Math.sin(ca) * sp, r: 12, splashR: R * 0.45, life: 0.32, pierce: 0, clusters: 0, dmg: s.dmg * 0.22, kb: 130, hit: new Set(), a: ca, evo: 0 });
      }
    }
  }
  function updateSignature(P, dt) {
    if (P.atkT > 0) P.atkT -= dt;
    if (P.atkCool > 0) P.atkCool -= dt;
    const chef = chefOf(P.chef), atk = chef.attack; if (!atk) return;
    P.sigCd = (P.sigCd || 0) - dt; if (P.sigCd > 0) return;
    const area = P.st.area || 1, sc = sigLvlScale();
    const nearCam = G.n === 1 || P === G.p || (P.x - G.cam.x) ** 2 + (P.y - G.cam.y) ** 2 < 640 * 640;
    if (atk.id === 'brick_oven') {
      const tOv = tlOf(P, 'rosa_ovens'), myOvens = G.turrets.filter((q) => q.o === P && !q.gold).length;
      const t = nearest(P.x, P.y, atk.range + 60);
      if (!t && myOvens > 0) { P.sigCd = 0.08; return; }
      P.sigCd = atk.cd / (1 + [0, 0.1, 0.16, 0.22][tOv]); P.sigN = (P.sigN || 0) + 1;
      const a = t ? Math.atan2(t.y - P.y, t.x - P.x) : (P.face >= 0 ? 0 : Math.PI);
      let ox = P.x + Math.cos(a) * 52, oy = P.y + Math.sin(a) * 40;
      for (let tr = 0; tr < 5; tr++) {
        if (!G.turrets.some((q) => q.life > 0 && (q.x - ox) ** 2 + (q.y - oy) ** 2 < 52 * 52)) break;
        const aa = a + (tr + 1) * 1.15; ox = P.x + Math.cos(aa) * 58; oy = P.y + Math.sin(aa) * 46;
      }
      triggerChefAnim(P, a, false); sigFx('rosa', ox, oy, a, false, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 0, ox | 0, oy | 0, +area.toFixed(2));
      placeOven(P, ox, oy, false, atk.life);
      return;
    }
    const tSpin = P.chef === 'rico' ? tlOf(P, 'rico_spin') : 0;
    const every = P.chef === 'rico' ? (tSpin >= 3 ? 1 : tSpin >= 1 ? 2 : atk.every) : atk.every;
    const nextBig = every ? ((P.sigN || 0) + 1) % every === 0 : false;
    const reachScale = (P.chef === 'rico' && tSpin >= 1 ? 1.15 : 1)
      * (P.chef === 'kenji' && tlOf(P, 'kenji_twin') >= 1 ? 1.18 : 1)
      * (P.chef === 'blaze' ? [1, 1.18, 1.22, 1.32][tlOf(P, 'blaze_jet')] : 1)
      * (P.chef === 'viktor' && tlOf(P, 'viktor_chain') >= 1 ? 1.15 : 1)
      * (P.chef === 'zhao' ? [1, 1.14, 1.14, 1.24][tlOf(P, 'zhao_ribbon')] : 1);
    const usesArea = atk.id === 'cleaver_slash' || atk.id === 'pin_smash' || atk.id === 'ladle_wave' || atk.id === 'flash_cut' || atk.id === 'flame_cannon' || atk.id === 'noodle_whip' || atk.id === 'ice_spikes';
    const trigR = (nextBig && atk.bigRange ? atk.bigRange : atk.range) * reachScale * (usesArea ? area : 1) + 12;
    const t = atk.id === 'butcher_hook' ? pickHookTarget(P, trigR) : nearest(P.x, P.y, trigR);
    if (!t) { P.sigCd = 0.04; return; }
    let rateM = 1;
    if (P.chef === 'rico') rateM += [0, 0.15, 0.25, 0.35][tlOf(P, 'rico_fury')];
    else if (P.chef === 'mei') rateM += [0, 0, 0.12, 0.2][tlOf(P, 'mei_hei')];
    else if (P.chef === 'bruno') rateM += [0, 0, 0.15, 0.28][tlOf(P, 'bruno_rock')];
    else if (P.chef === 'sofia' && P.rushT > 0) rateM += [0, 0.14, 0.22, 0.3][tlOf(P, 'sofia_rush')];
    else if (P.chef === 'omar') rateM += [0, 0.12, 0.18, 0.25][tlOf(P, 'omar_sear')];
    else if (P.chef === 'linh' && tlOf(P, 'linh_surge') >= 3) rateM += 0.16;
    else if (P.chef === 'kenji') rateM += (P.combo || 0) * ((chef.skill && chef.skill.per) || 0.035);
    else if (P.chef === 'raven' && tlOf(P, 'raven_veil') >= 1) rateM += 0.2;
    else if (P.chef === 'viktor') rateM = (1 + [0, 0.12, 0.12, 0.22][tlOf(P, 'viktor_chain')]) * (tlOf(P, 'viktor_plate') >= 2 && (P.shield || 0) > 0 ? 1.12 : 1);
    else if (P.chef === 'zhao') rateM += [0, 0.1, 0.1, 0.2][tlOf(P, 'zhao_broth')];
    else if (P.chef === 'nika' && tlOf(P, 'nika_ridge') >= 3) rateM += 0.14;
    else if (P.chef === 'volt' && P.surgeSpdT > 0) rateM += tlOf(P, 'volt_brew') >= 3 ? 0.5 : 0.35;
    else if (P.chef === 'marco') rateM += (tlOf(P, 'marco_grape') >= 3 ? 0.15 : 0) + [0, 0.12, 0.12, 0.2][tlOf(P, 'marco_brass')];
    P.sigCd = atk.cd / rateM; P.sigN = (P.sigN || 0) + 1;
    const a = Math.atan2(t.y - P.y, t.x - P.x);
    srcW = null;
    if (atk.id === 'cleaver_slash') {
      const tWave = tlOf(P, 'rico_wave'), tFury = tlOf(P, 'rico_fury');
      const big = nextBig, R = (big ? atk.bigRange : atk.range) * (tSpin >= 1 ? 1.15 : 1) * area;
      const dmg = atk.dmg * sc * (big ? atk.bigMult : 1), kb = big ? atk.bigKb : atk.kb, half = atk.arc * 0.5;
      triggerChefAnim(P, a, big); sigFx('rico', P.x, P.y, a, big, area * (tSpin >= 1 ? 1.15 : 1), nearCam);
      ev('a', P.id, +a.toFixed(2), big ? 1 : 0, P.x | 0, P.y | 0, +(area * (tSpin >= 1 ? 1.15 : 1)).toFixed(2));
      for (const e of near(P.x, P.y, R, tmp)) {
        const ea = Math.atan2(e.y - P.y, e.x - P.x);
        if (!big) { const da = Math.atan2(Math.sin(ea - a), Math.cos(ea - a)); if (Math.abs(da) > half + 0.18 && (e.x - P.x) ** 2 + (e.y - P.y) ** 2 > (e.r + 30) ** 2) continue; }
        hurt(P, e, dmg, Math.cos(ea) * kb, Math.sin(ea) * kb, false, { sig: true });
      }
      if (big && tFury >= 2) P.hp = Math.min(P.st.hp, P.hp + (tFury >= 3 ? 2 : 1));
      if (big && tSpin >= 2) {
        const nB = tSpin >= 3 ? 3 : 2;
        for (let i = 0; i < nB; i++) {
          const ba = a + i * TAU / nB;
          G.shots.push({ k: 'rcleaver', sig: true, o: P, x: P.x, y: P.y - 8, vx: Math.cos(ba) * 520, vy: Math.sin(ba) * 520, r: 24 * area, life: 1.15, t: 0, back: false, dmg: atk.dmg * 0.56 * sc, hits: new Map(), rot: 0, evo: 1 });
        }
      }
      if (tWave >= 1) {
        for (let i = 0; i < tWave; i++) {
          const wa = a + (i - (tWave - 1) / 2) * 0.28;
          G.shots.push({ k: 'rwave', sig: true, o: P, x: P.x + Math.cos(wa) * 20, y: P.y - 10 + Math.sin(wa) * 14, vx: Math.cos(wa) * 620, vy: Math.sin(wa) * 620, r: (tWave >= 3 ? 40 : tWave >= 2 ? 34 : 26) * area, life: 0.5, dmg: atk.dmg * 0.58 * sc, hit: new Set(), a: wa, evo: 0 });
        }
      }
    } else if (atk.id === 'fire_flick') {
      const tFan = tlOf(P, 'mei_fan'), tPop = tlOf(P, 'mei_pop'), tHei = tlOf(P, 'mei_hei');
      const volley = new Set(), n = [atk.count || 3, 4, 4, 5][tFan], sp = atk.speed, spR = atk.splashR * [1, 1.12, 1.12, 1.25][tFan] * area, bm = [1, 1.1, 1.2, 1.3][tHei];
      triggerChefAnim(P, a, false); sigFx('mei', P.x, P.y, a, false, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 0, P.x | 0, P.y | 0, +area.toFixed(2));
      for (let i = 0; i < n; i++) {
        const aa = a + (i - (n - 1) / 2) * (n >= 5 ? 0.25 : atk.spread);
        G.shots.push({ k: 'fireball', sig: true, o: P, x: P.x + Math.cos(aa) * 18, y: P.y - 10 + Math.sin(aa) * 14, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, r: atk.r * area, splashR: spR, pierce: tFan >= 2 ? 1 : 0, ember: tPop >= 3 && i % 2 === 0, hit: new Set(), life: atk.life, dmg: atk.dmg * sc, multiMul: atk.multiMul, burnDur: atk.burnDur, burnDmg: atk.burnDmg * bm * sc, volley, a: aa });
      }
    } else if (atk.id === 'pin_smash') {
      const tAfter = tlOf(P, 'bruno_after'), arM = area * (tAfter >= 3 ? 1.3 : 1), stunM = tAfter >= 2 ? 1.35 : 1;
      const dist = Math.hypot(t.x - P.x, t.y - P.y), dOff = clamp(dist, 34, atk.offset * arM);
      const sx = P.x + Math.cos(a) * dOff, sy = P.y + Math.sin(a) * dOff, R = atk.r * arM, dmg = atk.dmg * sc;
      triggerChefAnim(P, a, true);
      doBrunoSlam(P, sx, sy, a, R, dmg, stunM, false, true);
      if (tAfter >= 1) sched(0.22, () => { if (G && !G.over) doBrunoSlam(P, sx, sy, a, R * 1.22, dmg * 0.65, stunM, true, false); });
      if (tAfter >= 2) sched(0.44, () => { if (G && !G.over) doBrunoSlam(P, sx, sy, a, R * 1.42, dmg * 0.48, stunM, true, false); });
      if (tAfter >= 3) {
        const bx = P.x - Math.cos(a) * dOff * 0.85, by = P.y - Math.sin(a) * dOff * 0.85;
        doBrunoSlam(P, bx, by, a + Math.PI, R * 0.9, dmg * 0.8, stunM, true, false);
      }
    } else if (atk.id === 'candy_shot') {
      const tPrism = tlOf(P, 'sofia_prism'), tPop = tlOf(P, 'sofia_pop');
      const volley = new Set(), n = [atk.count || 2, 3, 3, 4][tPrism], sp = atk.speed, px = -Math.sin(a) * 8, py = Math.cos(a) * 8;
      const prc = atk.pierce + (tPrism >= 1 ? 1 : 0), bnc = tPrism >= 2 ? 1 : 0, popFrost = tPop >= 3 && P.sigN % 4 === 0;
      triggerChefAnim(P, a, false); sigFx('sofia', P.x, P.y, a, false, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 0, P.x | 0, P.y | 0, +area.toFixed(2));
      for (let i = 0; i < n; i++) {
        const side = i - (n - 1) / 2, aa = a + side * atk.spread;
        G.shots.push({ k: 'candy', sig: true, o: P, x: P.x + Math.cos(a) * 16 + px * side * 1.1, y: P.y - 10 + Math.sin(a) * 12 + py * side * 1.1, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, r: atk.r * area, life: atk.life + bnc * 0.2, pierce: prc, bounce: bnc, frostNova: popFrost, dmg: atk.dmg * sc, bossFocus: atk.bossFocus || 1.55, multiMul: atk.multiMul, slow: atk.slow, bossSlow: atk.bossSlow, hit: new Set(), volley, a: aa, evo: i % 2 });
      }
    } else if (atk.id === 'skewer_throw') {
      const tVol = tlOf(P, 'omar_volley'), tCoal = tlOf(P, 'omar_coal'), tSear = tlOf(P, 'omar_sear');
      const volley = new Set(), sp = atk.speed, n = [1, 2, 2, 3][tVol], wM = tVol >= 3 ? 1.2 : 1, dM = tVol === 2 ? 1.15 : 1, prc = (atk.pierce || 4) + (tVol >= 3 ? 2 : tVol >= 2 ? 1 : 0), bm = tSear >= 1 ? 1.2 : 1;
      triggerChefAnim(P, a, false); sigFx('omar', P.x, P.y, a, false, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 0, P.x | 0, P.y | 0, +area.toFixed(2));
      for (let i = 0; i < n; i++) {
        const aa = a + (i - (n - 1) / 2) * 0.17;
        G.shots.push({ k: 'skewer', sig: true, o: P, x: P.x + Math.cos(aa) * 20, y: P.y - 10 + Math.sin(aa) * 14, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, r: atk.r * area * wM, life: atk.life, maxLife: atk.life, pierce: prc, dmg: atk.dmg * dM * sc, multiMul: atk.multiMul, volley, kb: atk.kb, burnDur: atk.burnDur, burnDmg: atk.burnDmg * bm * sc, coals: i === (n >> 1) ? [0, 1, 2, 2][tCoal] : 0, coalBig: tCoal >= 2, endBoom: tCoal >= 3 && i === (n >> 1), coalNext: 0.24, hit: new Set(), a: aa });
      }
      if (tSear >= 3 && P.sigN % 4 === 0) {
        for (let k = 0; k < 6; k++) {
          const ra = a + k * TAU / 6;
          G.shots.push({ k: 'skewer', sig: true, o: P, x: P.x + Math.cos(ra) * 18, y: P.y - 10 + Math.sin(ra) * 14, vx: Math.cos(ra) * sp * 0.9, vy: Math.sin(ra) * sp * 0.9, r: atk.r * area * 0.85, life: 0.48, pierce: 3, dmg: atk.dmg * 0.45 * sc, kb: atk.kb, burnDur: atk.burnDur, burnDmg: atk.burnDmg * bm * sc, coals: 0, hit: new Set(), a: ra });
        }
      }
    } else if (atk.id === 'ladle_wave') {
      const tSurge = tlOf(P, 'linh_surge'), tAnise = tlOf(P, 'linh_anise');
      const volley = new Set(), n = tSurge >= 3 ? 3 : tSurge >= 2 ? 2 : 1, wM = tSurge >= 1 ? 1.2 : 1, kbM = tAnise >= 3 ? 1.2 : 1;
      triggerChefAnim(P, a, n >= 2); sigFx('linh', P.x, P.y, a, n >= 2, area, nearCam);
      ev('a', P.id, +a.toFixed(2), n >= 2 ? 1 : 0, P.x | 0, P.y | 0, +area.toFixed(2));
      for (let i = 0; i < n; i++) {
        const aa = a + (i - (n - 1) / 2) * 0.34;
        G.shots.push({ k: 'broth', sig: true, o: P, x: P.x + Math.cos(aa) * 24, y: P.y - 6 + Math.sin(aa) * 18, vx: Math.cos(aa) * atk.speed, vy: Math.sin(aa) * atk.speed, r0: atk.r * area * wM, r1: atk.endR * area * wM, r: atk.r * area * wM, life: atk.life * (tSurge >= 1 ? 1.08 : 1), max: atk.life * (tSurge >= 1 ? 1.08 : 1), dmg: atk.dmg * sc, bossFocus: atk.bossFocus || 1.25, multiMul: atk.multiMul, volley, kb: atk.kb * kbM, slow: atk.slow, pools: i === (n >> 1) ? Math.min(2, tAnise) : 0, poolBig: tAnise >= 2, poolNext: 0.18, hit: new Set(), a: aa, evo: 0 });
      }
    } else if (atk.id === 'flash_cut') {
      const tTwin = tlOf(P, 'kenji_twin'), tWind = tlOf(P, 'kenji_wind');
      const len = atk.len * (tTwin >= 1 ? 1.18 : 1) * area, wid = atk.w * (tTwin >= 1 ? 1.15 : 1) * area;
      const critCh = atk.crit + P.st.luck * 0.18 + (tWind >= 2 ? 0.1 : 0);
      const nx = Math.cos(a), ny = Math.sin(a), sx0 = P.x, sy0 = P.y;
      const cutLen = Math.max(len, Math.min(len + 36, Math.hypot(t.x - sx0, t.y - sy0) + 24));
      triggerChefAnim(P, a, true); sigFx('kenji', P.x, P.y, a, true, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 1, P.x | 0, P.y | 0, +area.toFixed(2));
      if (isDashSafe(P, nx, ny, atk.step)) {
        P.x += nx * atk.step; P.y += ny * atk.step; P.inv = Math.max(P.inv, atk.inv);
      } else P.inv = Math.max(P.inv, 0.18);
      const ex1 = sx0 + nx * cutLen, ey1 = sy0 + ny * cutLen;
      const hitMain = slashCorridor(P, sx0 - nx * 14, sy0 - ny * 14, ex1, ey1, wid, atk.dmg * sc, critCh, 0);
      if (tTwin >= 2) {
        const nCl = tTwin >= 3 ? 2 : 1;
        for (let c = 0; c < nCl; c++) {
          const t2 = nearest(P.x, P.y, trigR + 30, hitMain) || t;
          const a2 = t2 !== t ? Math.atan2(t2.y - P.y, t2.x - P.x) : a + (c ? -0.65 : 0.65);
          const cx0 = t2.x - Math.cos(a2) * len * 0.45, cy0 = t2.y - Math.sin(a2) * len * 0.45;
          const clMul = t2 !== t ? 0.45 : 0.3;
          const s2 = slashCorridor(P, cx0, cy0, cx0 + Math.cos(a2) * len * 0.92, cy0 + Math.sin(a2) * len * 0.92, wid * 0.82, atk.dmg * clMul * sc, critCh, 1);
          for (const h2 of s2) hitMain.add(h2);
        }
      }
      if (tWind >= 1 && P.sigN % [99, 4, 3, 2][tWind] === 0) {
        const wR = (tWind >= 2 ? 112 : 92) * area;
        if (G.rings.length < 180) G.rings.push({ k: 'kwind', x: ex1, y: ey1 - 8, r: wR, life: 0.24, max: 0.24 });
        for (const e of near(ex1, ey1, wR, tmp)) {
          const ea = Math.atan2(e.y - ey1, e.x - ex1);
          hurt(P, e, atk.dmg * 0.48 * sc, Math.cos(ea) * 150, Math.sin(ea) * 150, false, { sig: true, critCh });
        }
        if (tWind >= 3) G.shots.push({ k: 'rwave', sig: true, o: P, x: ex1, y: ey1 - 8, vx: nx * 620, vy: ny * 620, r: 28 * area, life: 0.42, dmg: atk.dmg * 0.45 * sc, hit: new Set(), a, evo: 1 });
      }
    } else if (atk.id === 'flame_cannon') {
      const tJet = tlOf(P, 'blaze_jet'), tCore = tlOf(P, 'blaze_core'), tNap = tlOf(P, 'blaze_napalm');
      const R = atk.range * [1, 1.18, 1.22, 1.32][tJet] * area, half = atk.half * [1, 1.15, 1.4, 1.48][tJet];
      if (P.flameOn <= 0) P.flameA = a;
      else { const da0 = Math.atan2(Math.sin(a - P.flameA), Math.cos(a - P.flameA)); P.flameA += clamp(da0, -0.45, 0.45); }
      const fa = P.flameA; P.flameOn = 0.24;
      triggerChefAnim(P, fa, false);
      if (P.sigN % 3 === 1) {
        sigFx('blaze', P.x, P.y, fa, tJet >= 3, area, nearCam);
        ev('a', P.id, +fa.toFixed(2), tJet >= 3 ? 1 : 0, P.x | 0, P.y | 0, +area.toFixed(2));
      } else {
        for (let i = 0; i < 3; i++) { const aa = fa + (rnd() - 0.5) * half * 1.4, v = 180 + rnd() * 190; part(P.x + Math.cos(fa) * 20, P.y - 10 + Math.sin(fa) * 14, Math.cos(aa) * v, Math.sin(aa) * v, 0.2, (P.heat || 0) > 0.75 && i === 0 ? '#6ef3ff' : (i % 2 ? '#ff4522' : '#ffd23e'), 5 + rnd() * 3, 1); }
      }
      const sDmg = atk.dmg * (tJet >= 3 ? 1.15 : tJet >= 2 ? 1.08 : 1) * sc;
      let firstHit = null;
      for (const e of near(P.x, P.y, R, tmp)) {
        const ea = Math.atan2(e.y - P.y, e.x - P.x), da = Math.atan2(Math.sin(ea - fa), Math.cos(ea - fa));
        if (Math.abs(da) > half + 0.14 && (e.x - P.x) ** 2 + (e.y - P.y) ** 2 > (e.r + 28) ** 2) continue;
        if (!firstHit) firstHit = e;
        hurt(P, e, sDmg, Math.cos(fa) * atk.kb, Math.sin(fa) * atk.kb, false, { sig: true });
        if (e.alive) { ignite(P, e, atk.burnDur, atk.burnDmg * sc, null, 'sig'); if (tJet >= 3) e.blueBurn = true; }
      }
      if (firstHit && tCore >= 2 && (P.heat || 0) >= 0.7 && P.sigN % 5 === 0) {
        const br = 56 * area;
        if (G.rings.length < 180) G.rings.push({ k: 'pop', x: firstHit.x, y: firstHit.y - 8, r: br, life: 0.18, max: 0.18, col: '#ff6a1e' });
        for (const e2 of near(firstHit.x, firstHit.y, br, tmp3).slice()) hurt(P, e2, 5.5 * sc, 0, 0, false, { sig: true });
      }
      if (tNap >= 1) {
        P.napalmT = (P.napalmT || 0) - atk.cd;
        if (P.napalmT <= 0) {
          P.napalmT = tNap >= 3 ? 0.72 : 1.1;
          const nd = clamp(Math.hypot(t.x - P.x, t.y - P.y), 64, R * 0.78);
          addZone({ kind: 'dfire', o: P, x: P.x + Math.cos(fa) * nd, y: P.y + Math.sin(fa) * nd, r: (tNap >= 3 ? 52 : 44) * area, life: 2.0, max: 2.0, tick: 0.28, period: 0.42, dmg: atk.burnDmg * 0.9 * sc, src: 'sig' });
        }
      }
    } else if (atk.id === 'twin_crescents') {
      const tFan = tlOf(P, 'raven_fan'), tMark = tlOf(P, 'raven_mark');
      const sides = [[-1, 1], [-1, 0, 1], [-1.45, -0.65, 0.65, 1.45], [-1.6, -0.95, -0.35, 0.35, 0.95, 1.6]][tFan];
      const szM = tFan >= 3 ? 1.32 : tFan >= 1 ? 1.18 : 1, volley = new Set();
      triggerChefAnim(P, a, tFan >= 2); sigFx('raven', P.x, P.y, a, tFan >= 2, area, nearCam);
      ev('a', P.id, +a.toFixed(2), tFan >= 2 ? 1 : 0, P.x | 0, P.y | 0, +area.toFixed(2));
      for (let i = 0; i < sides.length; i++) {
        const sd = sides[i];
        G.shots.push({ k: 'rknife', sig: true, o: P, x: P.x, y: P.y - 10, vx: Math.cos(a) * atk.speed, vy: Math.sin(a) * atk.speed, baseA: a, side: sd, sp: atk.speed, curve: atk.curve, outT: atk.outT, t: 0, back: false, r: atk.r * szM * area, life: 1.55, dmg: atk.dmg * sc, retMul: tFan >= 3 ? 1.35 : 1.05, multiMul: atk.multiMul, volley, vortex: tMark >= 1 && i === 0 ? tMark : 0, hit: new Set(), rot: rnd() * TAU, a });
      }
    } else if (atk.id === 'butcher_hook') {
      const tCh = tlOf(P, 'viktor_chain'), nH = [1, 1, 2, 2][tCh];
      const maxR = atk.range * (tCh >= 1 ? 1.15 : 1), used = new Set();
      triggerChefAnim(P, a, true); sigFx('viktor', P.x, P.y, a, true, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 1, P.x | 0, P.y | 0, +area.toFixed(2));
      for (let i = 0; i < nH && G.hooks.length < 10; i++) {
        const tgt = i === 0 ? t : (pickHookTarget(P, maxR, used) || null);
        if (tgt) used.add(tgt);
        const ha = tgt ? Math.atan2(tgt.y - P.y, tgt.x - P.x) : a + (i - (nH - 1) / 2) * 0.42;
        G.hooks.push({ o: P, x: P.x + Math.cos(ha) * 18, y: P.y - 12 + Math.sin(ha) * 14, vx: Math.cos(ha) * atk.speed, vy: Math.sin(ha) * atk.speed, a: ha, dist: 0, maxD: maxR, phase: 'out', tgt, grabbed: null, dragSpd: atk.dragSpd, dragW: atk.dragW * (tCh >= 3 ? 1.28 : tCh >= 1 ? 1.15 : 1) * area, slamR: atk.slamR * (tlOf(P, 'viktor_slam') >= 1 ? 1.3 : 1) * area, dmg: atk.dmg * sc, dragDmg: atk.dragDmg * sc, slamDmg: atk.slamDmg * (tlOf(P, 'viktor_slam') >= 3 ? 1.3 : 1) * sc, stun: atk.stun, kb: atk.kb, caltT: 0.1, hitOut: new Set(), hitDrag: new Set() });
      }
    } else if (atk.id === 'noodle_whip') {
      const tRib = tlOf(P, 'zhao_ribbon'), tKick = tlOf(P, 'zhao_kicks'), tBroth = tlOf(P, 'zhao_broth');
      const R = atk.range * [1, 1.14, 1.14, 1.24][tRib] * area, tipM = tRib >= 1 ? 1.32 : atk.tipMult, half = atk.arc * 0.5;
      P.whipSide = -(P.whipSide || -1);
      const swings = tRib >= 2 ? [-1, 1] : [P.whipSide], sideM = swings.length > 1 ? 0.72 : 1;
      let whipHits = 0;
      const hitAll = new Set();
      for (let si = 0; si < swings.length; si++) {
        const sw = swings[si];
        let sideT = null, bd = R * R;
        for (const e of G.en) {
          if (!e.alive) continue;
          if (sw > 0 ? e.x < P.x - 18 : e.x > P.x + 18) continue;
          const d2 = (e.x - P.x) ** 2 + (e.y - P.y) ** 2;
          if (d2 < bd) { bd = d2; sideT = e; }
        }
        const wa = sideT ? Math.atan2(sideT.y - P.y, sideT.x - P.x) : (swings.length > 1 ? (sw > 0 ? 0 : Math.PI) : a);
        if (si === 0) triggerChefAnim(P, wa, tRib >= 2);
        const effAr = (R / atk.range) * sw;
        sigFx('zhao', P.x, P.y, wa, tRib >= 3, effAr, nearCam && si === 0);
        ev('a', P.id, +wa.toFixed(2), tRib >= 3 ? 1 : 0, P.x | 0, P.y | 0, +effAr.toFixed(2));
        for (const e of near(P.x, P.y, R, tmp)) {
          const ea = Math.atan2(e.y - P.y, e.x - P.x), da = Math.atan2(Math.sin(ea - wa), Math.cos(ea - wa));
          const dist = Math.hypot(e.x - P.x, e.y - P.y);
          if (Math.abs(da) > half + 0.14 && dist > e.r + 28) continue;
          const isTip = dist >= R * 0.62, m = hitAll.has(e) ? 0.42 : sideM;
          hitAll.add(e); whipHits++;
          hurt(P, e, atk.dmg * (isTip ? tipM : 1) * m * sc, Math.cos(ea) * atk.kb * (isTip ? 1.2 : 1), Math.sin(ea) * atk.kb * (isTip ? 1.2 : 1), false, { sig: true });
          if (e.alive && tRib >= 3) e.slow = Math.max(e.slow, 1.0);
          if (isTip && tBroth >= 2 && m === sideM) {
            const br = 52 * area;
            if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y - 8, r: br, life: 0.16, max: 0.16, col: '#ffd23e' });
            for (const e2 of near(e.x, e.y, br, tmp3).slice()) if (e2 !== e) hurt(P, e2, atk.dmg * 0.24 * sc, 0, 0, false, { sig: true });
          }
        }
      }
      if (whipHits > 0) {
        P.kickCnt = (P.kickCnt || 0) + 1;
        const kNeed = [6, 5, 5, 4][tKick];
        if (P.kickCnt >= kNeed) {
          P.kickCnt -= kNeed;
          const nK = [3, 3, 3, 4][tKick];
          if (tBroth >= 1) P.kickGuardT = nK * 0.085 + 0.35;
          if (tBroth >= 3) P.hp = Math.min(P.st.hp, P.hp + P.st.hp * 0.03);
          for (let k = 0; k < nK; k++) sched(k * 0.085, () => fireZhaoKick(P, k, k === nK - 1));
        }
      }
    } else if (atk.id === 'ice_spikes') {
      const tRidge = tlOf(P, 'nika_ridge'), tRime = tlOf(P, 'nika_rime');
      const nSp = [atk.count || 4, 5, 4, 5][tRidge], prongs = tRidge >= 3 ? [-0.28, 0, 0.28] : tRidge >= 2 ? [-0.2, 0.2] : [0];
      const spR = atk.spikeR * (tRidge >= 1 ? 1.12 : 1) * area, stepD = atk.step * (tRidge >= 1 ? 1.05 : 1) * area;
      const sx0 = P.x, sy0 = P.y, volley = new Set();
      triggerChefAnim(P, a, true); sigFx('nika', sx0, sy0, a, true, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 1, sx0 | 0, sy0 | 0, +area.toFixed(2));
      for (const off of prongs) {
        const la = a + off, prongM = prongs.length === 3 && off !== 0 ? 0.62 : prongs.length === 2 ? 0.76 : 1;
        for (let i = 0; i < nSp; i++) {
          const px = sx0 + Math.cos(la) * (62 + i * stepD), py = sy0 + Math.sin(la) * (62 + i * stepD);
          const makeFrost = tRime >= 1 && i % 2 === 1;
          sched(i * 0.045, () => {
            if (!G || G.over) return;
            srcW = null;
            if (G.rings.length < 185) G.rings.push({ k: 'ispike', x: px, y: py, r: spR, life: 0.42, max: 0.42 });
            addFx('fx_ice', px, py + 6, spR * 0.4, spR * 1.42, 0.38, { col: '#6ef3ff', col2: '#ffffff', mix: 0.2, blend: 'screen', layer: 1, ease: 1, alpha: 0.92 });
            addFx('fx_sugar', px, py - 8, 16, spR * 1.48, 0.24, { rot: rnd() * TAU, col: '#6ef3ff', col2: '#e6fcff', mix: 0.35, blend: 'lighter', layer: 1, alpha: 0.72 });
            addGMark('frost', px, py + 4, spR * 0.76, rnd() * TAU, '#6ef3ff', '#ffffff', 1.6);
            ev('sp', px | 0, py | 0, spR | 0);
            if (makeFrost) addZone({ kind: 'frost', o: P, x: px, y: py, r: spR * 0.9, life: 2.0, max: 2.0, tick: 0.45, period: 0.8, dmg: tRime >= 3 ? atk.dmg * 0.22 * sc : 0, src: 'sig' });
            for (const e of near(px, py, spR, tmp3).slice()) {
              const cnt = volley.has(e) ? (e.boss ? 2 : 1) : 0; volley.add(e);
              const m = (cnt === 0 ? 1 : cnt === 1 ? (atk.multiMul || 0.42) : 0.2) * prongM;
              const ea = Math.atan2(e.y - py, e.x - px);
              hurt(P, e, atk.dmg * m * sc, Math.cos(ea) * atk.kb, Math.sin(ea) * atk.kb, false, { sig: true });
              if (e.alive) e.freezeT = Math.max(e.freezeT || 0, e.boss ? atk.bossFreeze : e.elite ? atk.eliteFreeze : atk.freeze);
            }
          });
        }
      }
    } else if (atk.id === 'porta_arc' || atk.id === 'whisk_arc') {
      const tChain = tlOf(P, 'volt_chain'), tBrew = tlOf(P, 'volt_brew'), tOver = tlOf(P, 'volt_overload');
      addVoltCoffee(P, (chefOf('volt').skill.perZap || 2.4) * (tBrew >= 1 ? 1.22 : 1));
      const nBolts = tChain >= 2 ? 2 : 1;
      const jumps = [atk.jumps || 3, 4, 4, 5][tChain], jR = atk.jumpR * (tChain >= 1 ? 1.12 : 1) * area;
      triggerChefAnim(P, a, P.surgeSpdT > 0); sigFx('volt', P.x, P.y, a, P.surgeSpdT > 0, area, nearCam);
      ev('a', P.id, +a.toFixed(2), P.surgeSpdT > 0 ? 1 : 0, P.x | 0, P.y | 0, +area.toFixed(2));
      const firstUsed = new Set();
      for (let b = 0; b < nBolts; b++) {
        let cur = b === 0 ? t : (nearest(P.x, P.y, trigR + 24, firstUsed) || pickEnemyNearP(P, trigR));
        if (!cur) break;
        firstUsed.add(cur);
        const hSide = nBolts > 1 ? (b ? -1 : 1) : ((P.sigN & 1) ? 1 : -1);
        const hx = P.x + Math.cos(a) * 16 - Math.sin(a) * 17 * hSide, hy = P.y - 16 + Math.sin(a) * 11 + Math.cos(a) * 12 * hSide;
        const hitS = new Set(), pts = [[hx | 0, hy | 0]];
        let lastHit = null;
        for (let j = 0; j < jumps && cur; j++) {
          hitS.add(cur); lastHit = cur;
          pts.push([cur.x | 0, (cur.y - 12) | 0]);
          const nxE = j + 1 < jumps ? nearest(cur.x, cur.y, jR, hitS) : null;
          const soloM = j === 0 && !nxE && b === 0 ? (atk.soloMul || 1.45) : 1;
          const boltM = b > 0 ? (j === 0 && cur === t ? 0.35 : 0.55) : 1;
          hurt(P, cur, atk.dmg * Math.pow(atk.decay || 0.8, j) * soloM * boltM * sc, 0, 0, false, { sig: true });
          if (cur.alive) { cur.shockT = 1.5; if (tOver >= 1) cur.slow = Math.max(cur.slow, cur.boss ? 0.5 : 1.1); }
          if (j === 0 && b === 0 && tOver >= 2 && P.sigN % 4 === 0) {
            const cr = 72 * area;
            if (G.rings.length < 180) G.rings.push({ k: 'pop', x: cur.x, y: cur.y - 10, r: cr, life: 0.18, max: 0.18, col: '#ffe033' });
            addFx('fx_bolt', cur.x, cur.y + 4, 48, cr * 2.1, 0.22, { col: '#ffe033', col2: '#6ef3ff', mix: 0.22, blend: 'lighter', layer: 1, ease: 1, alpha: 0.9 });
            addFx('fx_ring', cur.x, cur.y, 24, cr * 1.85, 0.22, { col: '#ffe033', col2: '#6ef3ff', mix: 0.4, blend: 'lighter', layer: 0, flat: 0.65, alpha: 0.75 });
            for (const e2 of near(cur.x, cur.y, cr, tmp3).slice()) if (e2 !== cur) hurt(P, e2, 6.5 * sc, 0, 0, false, { sig: true });
          }
          cur = nxE;
        }
        if (pts.length > 1) { G.rings.push({ k: 'vzap', pts, life: 0.22, max: 0.22 }); ev('vz', ...pts.flat()); }
        if (tChain >= 3 && lastHit && b === 0) {
          addZone({ kind: 'sorb', o: P, x: lastHit.x, y: lastHit.y, r: 52 * area, life: 1.4, max: 1.4, tick: 0.2, period: 0.55, dmg: atk.dmg * 0.28 * sc, src: 'sig' });
        }
      }
    } else if (atk.id === 'meatball_cannon') {
      const tGrape = tlOf(P, 'marco_grape'), tBrass = tlOf(P, 'marco_brass');
      const salvo = tBrass >= 3 && P.sigN % 3 === 0 ? 2 : 1, spR = atk.splashR * (tGrape >= 1 ? 1.15 : 1) * area;
      const prc = tGrape >= 2 ? 1 : 0, clu = [0, 2, 3, 4][tGrape], stn = tBrass >= 1 ? 0.6 : 0;
      P.recoilT = 0.22; P.recoilA = a; // visual sprite kickback only: never disturbs player movement
      triggerChefAnim(P, a, true); sigFx('marco', P.x, P.y, a, true, area, nearCam);
      ev('a', P.id, +a.toFixed(2), 1, P.x | 0, P.y | 0, +area.toFixed(2));
      const volley = new Set();
      for (let i = 0; i < salvo; i++) {
        const aa = a + (salvo > 1 ? (i ? 0.12 : -0.12) : 0), salvoM = i > 0 ? 0.65 : 1;
        G.shots.push({ k: 'cball', sig: true, o: P, x: P.x + Math.cos(aa) * 24, y: P.y - 15 + Math.sin(aa) * 16, vx: Math.cos(aa) * atk.speed, vy: Math.sin(aa) * atk.speed, r: atk.r * area, splashR: spR, life: atk.life, pierce: prc, clusters: i === 0 ? clu : 0, stun: stn, kb: atk.kb, dmg: atk.dmg * salvoM * sc, multiMul: atk.multiMul, volley, hit: new Set(), a: aa, evo: 0 });
      }
    }
  }
  function updateShots(dt) {
    for (const s of G.shots) {
      s.life -= dt; const P = s.o; srcW = s.sig || s.ult ? null : (s.w || s.k);
      switch (s.k) {
        case 'chop': s.x += s.vx * dt; s.y += s.vy * dt; for (const e of near(s.x, s.y, s.r, tmp)) { if (s.hit.has(e)) continue; s.hit.add(e); hurt(P, e, s.dmg, s.vx * 0.12, s.vy * 0.12, s.crit); if (--s.pierce <= 0) { s.life = 0; break; } } break;
        case 'pan': {
          s.t += dt; s.rot += dt * 14; if (!s.back && s.t > 0.55) s.back = true;
          if (s.back) { const dx = P.x - s.x, dy = P.y - s.y, d = Math.hypot(dx, dy) || 1, sp = Math.hypot(s.vx, s.vy) + 900 * dt; s.vx += (dx / d * sp - s.vx) * Math.min(1, dt * 6); s.vy += (dy / d * sp - s.vy) * Math.min(1, dt * 6); if (d < 26) s.life = 0; }
          else { s.vx *= 1 - dt * 1.2; s.vy *= 1 - dt * 1.2; }
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (s.evo) for (const b of G.ebul) if ((b.x - s.x) ** 2 + (b.y - s.y) ** 2 < (s.r + b.r) ** 2) b.life = 0;
          for (const e of near(s.x, s.y, s.r, tmp)) { const h = s.hits.get(e) || 0; if (h < G.t) { s.hits.set(e, G.t + 0.35); hurt(P, e, s.dmg, s.vx * 0.15, s.vy * 0.15); } }
          break;
        }
        case 'rcleaver': {
          s.t += dt; s.rot += dt * 18; if (!s.back && s.t > 0.38) s.back = true;
          if (s.back) { const dx = P.x - s.x, dy = P.y - s.y, d = Math.hypot(dx, dy) || 1, sp = Math.hypot(s.vx, s.vy) + 980 * dt; s.vx += (dx / d * sp - s.vx) * Math.min(1, dt * 7); s.vy += (dy / d * sp - s.vy) * Math.min(1, dt * 7); if (d < 26) s.life = 0; }
          s.x += s.vx * dt; s.y += s.vy * dt;
          for (const e of near(s.x, s.y, s.r, tmp)) { const h = s.hits.get(e) || 0; if (h < G.t) { s.hits.set(e, G.t + 0.3); hurt(P, e, s.dmg, s.vx * 0.14, s.vy * 0.14, false, { sig: true }); } }
          break;
        }
        case 'rwave': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          for (const e of near(s.x, s.y, s.r, tmp)) { if (s.hit.has(e)) continue; s.hit.add(e); hurt(P, e, s.dmg, s.vx * 0.18, s.vy * 0.18, false, { sig: true }); }
          break;
        }
        case 'shard': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e);
            hurt(P, e, s.dmg, s.vx * 0.2, s.vy * 0.2, false, { sig: true });
            if (--s.pierce <= 0) { s.life = 0; break; }
          }
          if (s.life <= 0 && s.boom) {
            if (G.rings.length < 180) G.rings.push({ k: 'pop', x: s.x, y: s.y, r: 54, life: 0.18, max: 0.18, col: '#ffd23e' });
            for (const e2 of near(s.x, s.y, 54, tmp)) hurt(P, e2, s.dmg * 0.85, 0, 0, false, { sig: true });
          }
          break;
        }
        case 'pepper': {
          s.t += dt; s.rot += dt * 12; const k = Math.min(1, s.t / s.dur); s.x = s.sx + (s.tx - s.sx) * k; s.y = s.sy + (s.ty - s.sy) * k; s.h = Math.sin(k * Math.PI) * 110;
          if (k >= 1) { s.life = 0; boom(s.tx, s.ty, s.r); ev('b', s.tx | 0, s.ty | 0, s.r | 0); for (const e of near(s.tx, s.ty, s.r, tmp)) { const a = Math.atan2(e.y - s.ty, e.x - s.tx); hurt(P, e, s.dmg, Math.cos(a) * 160, Math.sin(a) * 160); } sfx('boom'); }
          break;
        }
        case 'cutter':
          s.x += s.vx * dt; s.y += s.vy * dt; s.rot += dt * 20;
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e); hurt(P, e, s.dmg, s.vx * 0.08, s.vy * 0.08);
            if (--s.bounces < 0) { s.life = 0; break; }
            const t = nearest(s.x, s.y, 280, s.hit); if (t) { const a = Math.atan2(t.y - s.y, t.x - s.x); s.vx = Math.cos(a) * 720; s.vy = Math.sin(a) * 720; } else s.life = Math.min(s.life, 0.3);
            break;
          }
          break;
        case 'knife': s.x += s.vx * dt; s.y += s.vy * dt; for (const e of near(s.x, s.y, s.r, tmp)) { if (s.hit.has(e)) continue; s.hit.add(e); hurt(P, e, s.dmg, s.vx * 0.1, s.vy * 0.1); if (--s.pierce <= 0) { s.life = 0; break; } } break;
        case 'mine': {
          s.arm -= dt; if (s.arm > 0) break;
          if (s.boom || near(s.x, s.y, 26, tmp).length) {
            s.life = 0; boom(s.x, s.y, s.r, 16); ev('b', s.x | 0, s.y | 0, s.r | 0); for (const e of near(s.x, s.y, s.r, tmp)) { const a = Math.atan2(e.y - s.y, e.x - s.x); hurt(P, e, s.dmg, Math.cos(a) * 150, Math.sin(a) * 150); }
            if (s.chain) for (const o of G.shots) if (o.k === 'mine' && o !== s && o.life > 0 && (o.x - s.x) ** 2 + (o.y - s.y) ** 2 < (s.r * 1.5) ** 2) { o.boom = true; o.arm = Math.min(o.arm, 0.1); }
            sfx('boom');
          }
          break;
        }
        case 'tong': {
          s.t += dt; const t = s.tgt, k = Math.min(1, s.t / s.dur), tx = t.alive ? t.x : s.x, ty = t.alive ? t.y : s.y;
          s.x = s.sx + (tx - s.sx) * k; s.y = s.sy + (ty - s.sy) * k; s.rot = Math.atan2(ty - s.sy, tx - s.sx);
          if (k >= 1) { s.life = 0; if (t.alive) hurt(P, t, s.dmg, 0, 0); boom(s.x, s.y, s.r, 20); ev('b', s.x | 0, s.y | 0, s.r | 0); for (const e of near(s.x, s.y, s.r, tmp)) if (e !== t) { const a = Math.atan2(e.y - s.y, e.x - s.x); hurt(P, e, s.dmg * 0.7, Math.cos(a) * 220, Math.sin(a) * 220); } G.shake = Math.max(G.shake, 6); sfx('boom'); }
          break;
        }
        case 'pin': s.x += s.vx * dt; s.y += s.vy * dt; for (const e of near(s.x, s.y, s.r, tmp)) { if (s.hit.has(e)) continue; s.hit.add(e); hurt(P, e, s.dmg, s.vx * 0.3, s.vy * 0.3); } break;
        case 'fireball': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (rnd() < dt * 22) part(s.x, s.y, -s.vx * 0.12 + (rnd() - 0.5) * 40, -s.vy * 0.12 - 20, 0.26, rnd() < 0.5 ? '#ffd23e' : '#ff5a1e', 5 + rnd() * 4, 1);
          const hits = near(s.x, s.y, s.r, tmp).filter((q) => !s.hit || !s.hit.has(q));
          if (hits.length) {
            if (s.pierce > 0) {
              s.pierce--; const e0 = hits[0]; s.hit.add(e0);
              hurt(P, e0, s.dmg * 0.65, s.vx * 0.12, s.vy * 0.12, false, { sig: true });
              if (e0.alive) ignite(P, e0, s.burnDur, s.burnDmg, null, 'sig');
              break;
            }
            s.life = 0;
            if (G.rings.length < 180) G.rings.push({ k: 'pop', x: s.x, y: s.y, r: s.splashR, life: 0.18, max: 0.18, col: '#ff7a1e' });
            addFx('fx_blast', s.x, s.y - 8, s.splashR * 0.5, s.splashR * 2.15, 0.24, { rot: (rnd() - 0.5) * 0.6, col: '#ff7a1e', col2: '#fff3a0', mix: 0.24, blend: 'screen', layer: 1, ease: 1, alpha: 0.9 });
            addGMark('scorch', s.x, s.y + 4, s.splashR * 0.75, rnd() * TAU, '#ff8a1e', '#1a0b16', 1.25);
            if (G.net && rnd() < 0.6) ev('f', s.x | 0, s.y | 0, s.splashR | 0);
            if (s.ember) addZone({ kind: 'dfire', o: P, x: s.x, y: s.y, r: 42 * (P.st.area || 1), life: 1.8, max: 1.8, tick: 0.3, period: 0.42, dmg: s.burnDmg * 0.9, src: 'sig' });
            for (let i = 0; i < 6; i++) { const aa = rnd() * TAU, v = 60 + rnd() * 140; part(s.x, s.y, Math.cos(aa) * v, Math.sin(aa) * v, 0.28, i % 2 ? '#ffd23e' : '#ff5a1e', 5 + rnd() * 4, 1); }
            for (const e2 of near(s.x, s.y, s.splashR, tmp)) {
              const m = s.volley.has(e2) ? (s.multiMul || 0.34) : 1; s.volley.add(e2);
              hurt(P, e2, s.dmg * m, s.vx * 0.16, s.vy * 0.16, false, { sig: true });
              if (e2.alive) ignite(P, e2, s.burnDur, s.burnDmg, null, 'sig');
            }
          }
          break;
        }
        case 'candy': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (rnd() < dt * 16) part(s.x, s.y, (rnd() - 0.5) * 30, (rnd() - 0.5) * 30, 0.22, s.evo ? '#6ef3ff' : '#ff7ad9', 4, 1);
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e);
            const wasSlow = e.slow > 0 || e.sugarT > 0;
            const bf = e.boss && !s.bounced ? (s.bossFocus || 1.55) : 1;
            const m = s.volley.has(e) ? (e.boss ? 0.58 : (s.multiMul || 0.45)) : bf; s.volley.add(e);
            hurt(P, e, s.dmg * m, s.vx * 0.08, s.vy * 0.08, false, { sig: true });
            if (e.alive) { const sd = e.boss ? s.bossSlow : s.slow; e.slow = Math.max(e.slow, sd); e.sugarT = Math.max(e.sugarT || 0, sd); }
            if (s.frostNova && wasSlow) {
              s.frostNova = false; const nr = 64 * (P.st.area || 1);
              if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y, r: nr, life: 0.2, max: 0.2, col: '#6ef3ff' });
              addFx('fx_sugar', e.x, e.y - 10, 22, nr * 2.1, 0.24, { rot: rnd() * TAU, vrot: 4, col: '#6ef3ff', col2: '#ff7ad9', mix: 0.35, blend: 'lighter', layer: 1, ease: 1, alpha: 0.9 });
              for (const e2 of near(e.x, e.y, nr, tmp3).slice()) if (e2 !== e) hurt(P, e2, s.dmg * 0.6, 0, 0, false, { sig: true });
            }
            addFx('fx_sugar', e.x, e.y - 10, 14, 54, 0.18, { rot: rnd() * TAU, col: s.evo ? '#6ef3ff' : '#ff7ad9', col2: '#ffffff', mix: 0.38, blend: 'lighter', layer: 1, alpha: 0.75 });
            for (let k = 0; k < 4; k++) part(e.x, e.y - 10, (rnd() - 0.5) * 130, (rnd() - 0.5) * 130, 0.24, s.evo ? '#6ef3ff' : '#ff9ae8', 4.8, 1, 2);
            if (s.bounce > 0) {
              s.bounce--; s.bounced = true; s.dmg *= 0.65;
              const nt = nearest(s.x, s.y, 220, s.hit);
              if (nt) { const na = Math.atan2(nt.y - s.y, nt.x - s.x), sp = Math.hypot(s.vx, s.vy); s.vx = Math.cos(na) * sp; s.vy = Math.sin(na) * sp; s.a = na; break; }
            }
            if (--s.pierce <= 0) { s.life = 0; break; }
          }
          break;
        }
        case 'skewer': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (s.coals > 0) {
            s.coalNext -= dt;
            if (s.coalNext <= 0) {
              s.coals--; s.coalNext = 0.28;
              const rm = (chefOf('omar').skill && chefOf('omar').skill.rMult) || 1.15;
              addZone({ kind: 'dfire', o: P, x: s.x, y: s.y, r: (s.coalBig ? 50 : 40) * (P.st.area || 1) * rm, life: 1.8, max: 1.8, tick: 0.28, period: 0.42, dmg: s.dmg * 0.24, src: 'sig' });
            }
          }
          if (rnd() < dt * 22) part(s.x - Math.cos(s.a) * 20 + (rnd() - 0.5) * 10, s.y - Math.sin(s.a) * 20 + (rnd() - 0.5) * 10, -s.vx * 0.08, -s.vy * 0.08 - 22, 0.26, rnd() < 0.5 ? '#ff8a2e' : '#ffd23e', 5 + rnd() * 3, 1);
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e);
            const m = s.volley && s.volley.has(e) ? (s.multiMul || 0.45) : 1; if (s.volley) s.volley.add(e);
            hurt(P, e, s.dmg * m, Math.cos(s.a) * s.kb, Math.sin(s.a) * s.kb, false, { sig: true });
            if (e.alive && s.burnDur) ignite(P, e, s.burnDur, s.burnDmg, null, 'sig');
            for (let k = 0; k < 3; k++) part(e.x, e.y - 10, Math.cos(s.a + (rnd() - 0.5)) * 130, Math.sin(s.a + (rnd() - 0.5)) * 130, 0.25, '#ffd23e', 5, 1);
            if (s.pierce !== undefined && --s.pierce <= 0) { s.life = 0; break; }
          }
          if (s.life <= 0 && s.endBoom) {
            const br = 68 * (P.st.area || 1); boom(s.x, s.y, br, 10); ev('b', s.x | 0, s.y | 0, br | 0);
            for (const e2 of near(s.x, s.y, br, tmp)) hurt(P, e2, s.dmg * 0.55, 0, 0, false, { sig: true });
          }
          break;
        }
        case 'broth': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          const prog = clamp(1 - s.life / (s.max || 0.6), 0, 1); s.r = s.r0 + (s.r1 - s.r0) * prog;
          if (s.pools > 0) {
            s.poolNext -= dt;
            if (s.poolNext <= 0) {
              s.pools--; s.poolNext = 0.22;
              addZone({ kind: 'bpool', o: P, x: s.x, y: s.y, r: (s.poolBig ? 54 : 44) * (P.st.area || 1), life: 2.4, max: 2.4, tick: 0.28, period: 0.44, dmg: s.dmg * 0.26, src: 'sig' });
            }
          }
          if (rnd() < dt * 16) part(s.x + (rnd() - 0.5) * s.r, s.y + (rnd() - 0.5) * s.r * 0.6, 0, -30, 0.26, rnd() < 0.5 ? '#3dd9a0' : '#fff5c8', 4, 1);
          let bHits = 0;
          for (const e of near(s.x, s.y, s.r * 0.72, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e);
            const inV = !!(s.volley && s.volley.has(e)), bf = e.boss && !inV ? (s.bossFocus || 1.25) : 1;
            const m = inV ? (s.multiMul || 0.42) : bf;
            if (s.volley) s.volley.add(e);
            hurt(P, e, s.dmg * m, Math.cos(s.a) * s.kb, Math.sin(s.a) * s.kb, false, { sig: true });
            if (e.alive) e.slow = Math.max(e.slow, s.slow);
            if (!inV) bHits += e.boss ? 2 : 1;
          }
          if (bHits > 0) addBowlHit(P, bHits);
          break;
        }
        case 'dough': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          const hits = near(s.x, s.y, s.r, tmp).filter((q) => !s.hit.has(q));
          if (hits.length) {
            const e0 = hits[0]; s.hit.add(e0);
            const spVis = s.ult ? Math.max(115, s.splashR * 1.45) : s.splashR;
            if (G.rings.length < 210) G.rings.push({ k: 'pop', x: s.x, y: s.y, r: spVis, life: s.ult ? 0.24 : 0.18, max: s.ult ? 0.24 : 0.18, col: s.ult ? '#ffd23e' : '#ffb84d' });
            addFx(s.ult ? 'fx_gold' : 'fx_blast', s.x, s.y - 8, spVis * 0.42, spVis * (s.ult ? 1.75 : 2.25), s.ult ? 0.28 : 0.24, { rot: rnd() * TAU, vrot: 3.4, col: s.ult ? '#ffd23e' : '#ffb84d', col2: s.ult ? '#b57cff' : '#fff4d2', mix: s.ult ? 0.56 : 0.28, blend: s.ult ? 'source-over' : 'screen', layer: s.ult ? 0 : 1, flat: s.ult ? 0.72 : 0, ease: 1, alpha: s.ult ? 0.48 : 0.9, ult: !!s.ult });
            if (s.ult) {
              addFx('fx_ring', s.x, s.y + 4, spVis * 0.35, spVis * 1.9, 0.3, { col: '#b57cff', col2: '#ffd23e', mix: 0.62, blend: 'source-over', layer: 0, flat: 0.66, alpha: 0.46, ult: true });
            }
            addGMark('gold', s.x, s.y + 4, spVis * 0.76, 0, s.ult ? '#ffd23e' : '#b57cff', '#ffd23e', 1.5);
            if (G.net && rnd() < 0.5) ev('f', s.x | 0, s.y | 0, s.splashR | 0);
            for (const e2 of near(s.x, s.y, s.splashR, tmp)) {
              const a2 = Math.atan2(e2.y - s.y, e2.x - s.x);
              const m = s.volley && s.volley.has(e2) ? (s.multiMul || 0.34) : 1; if (s.volley) s.volley.add(e2);
              hurt(P, e2, s.dmg * m, Math.cos(a2) * 110, Math.sin(a2) * 110, false, s.ult ? { ult: true } : { sig: true });
            }
            if (s.bounce > 0) {
              s.bounce--; s.dmg *= 0.55;
              const nt = nearest(s.x, s.y, 210, s.hit);
              if (nt) { const na = Math.atan2(nt.y - s.y, nt.x - s.x), sp = Math.hypot(s.vx, s.vy); s.vx = Math.cos(na) * sp; s.vy = Math.sin(na) * sp; s.a = na; s.life = Math.max(s.life, 0.42); break; }
            }
            s.life = 0;
          }
          break;
        }
        case 'rknife': {
          s.t += dt; s.rot += dt * 22 * (s.side >= 0 ? 1 : -1);
          if (!s.back) {
            const prog = s.t / (s.outT || 0.38), lat = s.side * Math.cos(prog * Math.PI) * s.curve;
            const ca = Math.cos(s.baseA), sa = Math.sin(s.baseA);
            s.vx = ca * s.sp - sa * lat; s.vy = sa * s.sp + ca * lat;
            s.x += s.vx * dt; s.y += s.vy * dt; s.a = Math.atan2(s.vy, s.vx);
            if (s.t >= (s.outT || 0.38)) {
              s.back = true; s.hit.clear(); s.volley = new Set();
              if (s.vortex > 0) addZone({ kind: 'vortex', o: P, x: s.x, y: s.y, r: (s.vortex >= 3 ? 74 : 58) * (P.st.area || 1), life: s.vortex >= 3 ? 1.8 : 1.25, max: s.vortex >= 3 ? 1.8 : 1.25, tick: 0.1, period: 0.28, dmg: s.dmg * 0.52, src: 'sig' });
            }
          } else {
            const dx = P.x - s.x, dy = (P.y - 8) - s.y, d = Math.hypot(dx, dy) || 1;
            const sp = Math.min(980, s.sp + (s.t - s.outT) * 820), lat = s.side * -95 * clamp(d / 180, 0, 1);
            const nx = dx / d, ny = dy / d;
            s.vx = nx * sp - ny * lat; s.vy = ny * sp + nx * lat;
            s.x += s.vx * dt; s.y += s.vy * dt; s.a = Math.atan2(s.vy, s.vx);
            if (d < 28) s.life = 0;
          }
          if (rnd() < dt * 18) part(s.x, s.y, (rnd() - 0.5) * 30, (rnd() - 0.5) * 30, 0.2, '#b57cff', 3.8, 1);
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e);
            const m = s.volley && s.volley.has(e) ? (s.multiMul || 0.58) : 1; if (s.volley) s.volley.add(e);
            hurt(P, e, s.dmg * (s.back ? (s.retMul || 1.05) : 1) * m, s.vx * 0.14, s.vy * 0.14, false, { sig: true });
          }
          break;
        }
        case 'rfeather': {
          const tgt = (s.tgt && s.tgt.alive) ? s.tgt : (s.tgt = nearest(s.x, s.y, 340, s.hit));
          if (tgt) {
            const want = Math.atan2(tgt.y - s.y, tgt.x - s.x), da = Math.atan2(Math.sin(want - s.a), Math.cos(want - s.a));
            s.a += clamp(da, -dt * 12, dt * 12);
            const sp = Math.hypot(s.vx, s.vy); s.vx = Math.cos(s.a) * sp; s.vy = Math.sin(s.a) * sp;
          }
          s.x += s.vx * dt; s.y += s.vy * dt;
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e);
            hurt(P, e, s.dmg, s.vx * 0.12, s.vy * 0.12, false, { sig: true });
            s.life = 0; break;
          }
          break;
        }
        case 'flock': {
          s.retarget = (s.retarget || 0) - dt;
          if (!s.tgt || !s.tgt.alive || s.retarget <= 0 || (s.hits.get(s.tgt) || 0) > G.t) {
            s.retarget = 0.28;
            let best = null, bd = 650 * 650;
            for (const e of G.en) {
              if (!e.alive || (s.hits.get(e) || 0) > G.t) continue;
              const d2 = (e.x - s.x) ** 2 + (e.y - s.y) ** 2;
              if (d2 < bd) { bd = d2; best = e; }
            }
            s.tgt = best || nearest(P.x, P.y, 560);
          }
          if (s.tgt && s.tgt.alive) {
            const want = Math.atan2(s.tgt.y - s.y, s.tgt.x - s.x), da = Math.atan2(Math.sin(want - s.a), Math.cos(want - s.a));
            s.a += clamp(da, -dt * 11.5, dt * 11.5);
          } else s.a += dt * 4.2;
          s.vx = Math.cos(s.a) * s.sp; s.vy = Math.sin(s.a) * s.sp;
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (rnd() < dt * 16) part(s.x, s.y, -s.vx * 0.08, -s.vy * 0.08, 0.22, rnd() < 0.5 ? '#8b4dff' : '#e0c6ff', 4.2, 1);
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if ((s.hits.get(e) || 0) > G.t) continue;
            s.hits.set(e, G.t + (e.boss ? 0.42 : 0.3));
            if ((s.fxCd || 0) <= G.t && (G.flockFxT || 0) <= G.t) {
              s.fxCd = G.t + 0.24; G.flockFxT = G.t + 0.06;
              addFx('fx_slash', e.x, e.y - 12, 28, 108, 0.18, { rot: s.a + 0.4, col: '#8b4dff', col2: '#3ee6d0', mix: 0.68, blend: 'source-over', layer: 1, alpha: 0.56, ult: true });
            }
            hurt(P, e, s.dmg, s.vx * 0.14, s.vy * 0.14, false, { ult: true });
            s.retarget = 0;
          }
          break;
        }
        case 'chiwave': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue; s.hit.add(e);
            hurt(P, e, s.dmg, s.vx * 0.22, s.vy * 0.22, false, { sig: true });
          }
          break;
        }
        case 'cball': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (rnd() < dt * (s.mini ? 12 : 24)) part(s.x - Math.cos(s.a) * 14, s.y - Math.sin(s.a) * 14, (rnd() - 0.5) * 35, -24, 0.28, rnd() < 0.45 ? '#d8d2de' : '#ff8a2e', s.mini ? 4 : 6.5, 1);
          if (s.broadside) {
            for (const e of near(s.x, s.y, s.r, tmp)) {
              if (s.hit.has(e)) continue; s.hit.add(e); s.hitsN = (s.hitsN || 0) + 1;
              let m = 1;
              if (s.bossHits && e.boss) {
                const c = s.bossHits.get(e) || 0; s.bossHits.set(e, c + 1);
                if (c >= 2) m = Math.max(0.18, Math.pow(s.repeatMul || 0.36, Math.min(c - 1, 3)));
              }
              hurt(P, e, s.hitDmg * m, s.vx * 0.28, s.vy * 0.28, false, { ult: true });
              if (e.boss || e.elite || s.hitsN % 3 === 1) detonateCannonball(s);
            }
            if (s.life <= 0) detonateCannonball(s);
            break;
          }
          if (!s.mini && P && P.chef === 'marco' && tlOf(P, 'marco_barrel') >= 2) {
            for (const b of G.barrels) if (!b.dead && (b.x - s.x) ** 2 + (b.y - s.y) ** 2 <= (s.r + 30) ** 2) { detonateBarrel(b, 1.4); }
          }
          const hits = near(s.x, s.y, s.r, tmp).filter((q) => !s.hit.has(q));
          if (hits.length) {
            s.hit.add(hits[0]); s.directHit = hits[0];
            if (s.pierce > 0) {
              s.pierce--;
              const savedClu = s.clusters; s.clusters = 0;
              detonateCannonball(s);
              s.clusters = savedClu; s.blastMul = 0.55;
            } else {
              s.life = 0;
              detonateCannonball(s);
            }
          } else if (s.life <= 0) detonateCannonball(s);
          break;
        }
        case 'twister': {
          s.rot += dt * (s.evo ? 15 : 11); s.turnT -= dt;
          if (s.turnT <= 0) {
            s.turnT = 0.55 + rnd() * 0.55;
            const nt = nearest(s.x, s.y, 260);
            if (nt && rnd() < 0.68) {
              const wa = Math.atan2(nt.y - s.y, nt.x - s.x), da = Math.atan2(Math.sin(wa - s.a), Math.cos(wa - s.a));
              s.turn = clamp(da * 2.2, -2.4, 2.4);
            } else s.turn = (rnd() - 0.5) * 3.2;
          }
          s.a += s.turn * dt; s.vx = Math.cos(s.a) * s.sp; s.vy = Math.sin(s.a) * s.sp;
          s.x += s.vx * dt; s.y += s.vy * dt; s.tk -= dt;
          if (rnd() < dt * 16) {
            const pa = rnd() * TAU, pr = s.r * (0.35 + rnd() * 0.55);
            part(s.x + Math.cos(pa) * pr, s.y + Math.sin(pa) * pr * 0.7, -Math.sin(pa) * 95, Math.cos(pa) * 65 - 24, 0.26, s.evo ? '#6ef3ff' : '#bfefff', 3.8 + rnd() * 2, 0);
          }
          const hitTick = s.tk <= 0; if (hitTick) s.tk = s.tkP || 0.3;
          for (const e of near(s.x, s.y, s.r, tmp)) {
            const dx = s.x - e.x, dy = s.y - e.y, d = Math.hypot(dx, dy) || 1;
            if (!e.boss && d > 14) { const pf = (e.elite ? 0.42 : 1) * s.pull * dt * 8.5; e.kx += (dx / d) * pf; e.ky += (dy / d) * pf; }
            if (hitTick) hurt(P, e, s.dmg, (dx / d) * 36, (dy / d) * 36);
          }
          break;
        }
        case 'plate': {
          s.x += s.vx * dt; s.y += s.vy * dt; s.rot += dt * 16;
          const cx0 = G.n > 1 ? P.x : G.cam.x, cy0 = G.n > 1 ? P.y : G.cam.y;
          const hw = Math.max(250, (W / ZOOM) * 0.5 - 22), hh = Math.max(175, (H / ZOOM) * 0.5 - 22);
          let bnc = false;
          if ((s.x < cx0 - hw && s.vx < 0) || (s.x > cx0 + hw && s.vx > 0)) { s.vx = -s.vx; s.x = clamp(s.x, cx0 - hw, cx0 + hw); bnc = true; }
          if ((s.y < cy0 - hh && s.vy < 0) || (s.y > cy0 + hh && s.vy > 0)) { s.vy = -s.vy; s.y = clamp(s.y, cy0 - hh, cy0 + hh); bnc = true; }
          if (bnc) {
            s.hit.clear();
            for (let q = 0; q < 4; q++) part(s.x, s.y, (rnd() - 0.5) * 140, (rnd() - 0.5) * 140, 0.22, s.evo ? '#ffd23e' : '#e8f6ff', 4, 0, 2);
            if (--s.bounces < 0) { s.life = 0; break; }
          }
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue;
            s.hit.add(e); hurt(P, e, s.dmg, s.vx * 0.14, s.vy * 0.14);
          }
          break;
        }
        case 'tpick': {
          if (s.delay > 0) { s.delay -= dt; s.life += dt; break; }
          if (!s.landed) {
            s.h -= s.sp * dt;
            if (s.h <= 0) {
              s.h = 0; s.landed = true; s.life = 0.24;
              tpickPopFx(s.tx, s.ty, s.r, s.evo);
              if (G.net && rnd() < 0.45) ev('tp', s.tx | 0, s.ty | 0, s.r | 0, s.evo ? 1 : 0);
              for (const e of near(s.tx, s.ty, s.r, tmp)) {
                const a = Math.atan2(e.y - s.ty, e.x - s.tx);
                hurt(P, e, s.dmg, Math.cos(a) * 75, Math.sin(a) * 75, s.crit);
                if (s.evo && e.alive && !e.boss) e.slow = Math.max(e.slow, 0.85);
              }
            }
          }
          break;
        }
        case 'icube': {
          s.t += dt; s.rot += dt * 10;
          const k = Math.min(1, s.t / s.dur);
          s.x = s.sx + (s.tx - s.sx) * k; s.y = s.sy + (s.ty - s.sy) * k; s.h = Math.sin(k * Math.PI) * 96;
          if (k >= 1) {
            s.life = 0; iceCubePopFx(s.tx, s.ty, s.r, s.evo);
            ev('ic', s.tx | 0, s.ty | 0, s.r | 0, s.evo ? 1 : 0);
            for (const e of near(s.tx, s.ty, s.r, tmp)) {
              const a = Math.atan2(e.y - s.ty, e.x - s.tx);
              hurt(P, e, s.dmg, Math.cos(a) * 95, Math.sin(a) * 95);
              if (e.alive) e.freezeT = Math.max(e.freezeT || 0, e.boss ? s.frz * 0.45 : s.frz);
            }
            AU.play('shatter');
          }
          break;
        }
        case 'dshot': {
          s.x += s.vx * dt; s.y += s.vy * dt;
          for (const e of near(s.x, s.y, s.r, tmp)) {
            if (s.hit.has(e)) continue;
            s.hit.add(e); hurt(P, e, s.dmg, s.vx * 0.08, s.vy * 0.08);
            if (s.splashR > 0) {
              if (G.rings.length < 180) G.rings.push({ k: 'pop', x: s.x, y: s.y, r: s.splashR, life: 0.16, max: 0.16, col: '#4cc9ff' });
              for (const e2 of near(s.x, s.y, s.splashR, tmp3).slice()) if (e2 !== e) hurt(P, e2, s.dmg * 0.55, 0, 0);
            }
            if (--s.pierce <= 0) { s.life = 0; break; }
          }
          break;
        }
      }
    }
    G.shots = G.shots.filter((s) => s.life > 0);
    for (const u of G.puddles) {
      u.life -= dt; u.tick -= dt;
      if (u.tick <= 0) { u.tick = 0.3; srcW = 'oil'; for (const e of near(u.x, u.y, u.r, tmp)) { hurt(u.o, e, u.dmg, 0, 0); e.slow = Math.max(e.slow, 0.4); } }
      if (rnd() < dt * (u.deep ? 13 : 8)) part(u.x + (rnd() - 0.5) * u.r * 1.4, u.y + (rnd() - 0.5) * u.r * 0.8, 0, -34, 0.5, u.deep && rnd() < 0.45 ? '#ff9a2e' : '#ffe27a', 4 + rnd() * 3.5, 1);
    }
    G.puddles = G.puddles.filter((u) => u.life > 0);
  }

  // ---------- hero ultimates, turrets, golems & world zones ----------
  function quakeWaveFx(x, y, R, idx) {
    const vR = Math.max(R * 1.36, 360 + (idx || 0) * 96);
    if (G.rings.length < 215) G.rings.push({ k: 'quake', x, y, r: vR, life: 0.62, max: 0.62 });
    if (G.rings.length < 215) G.rings.push({ k: 'boulders', x, y, r: vR * 0.92, n: 12, seed: (idx || 0) * 17.3 + ((x | 0) & 63) * 0.37, life: 0.88, max: 0.88 });
    addFx('fx_ring', x, y, R * 0.3, vR * 1.86, 0.56, { col: '#c98a5a', col2: '#ff8a2e', mix: 0.68, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.42, ult: true });
    for (let b = 0; b < 2; b++) {
      const ba = (idx || 0) * 1.1 + b * Math.PI + 0.4, br = vR * 0.54;
      addFx('fx_blast', x + Math.cos(ba) * br, y + Math.sin(ba) * br * 0.66 - 6, 30, 118 + (idx || 0) * 16, 0.3, { delay: 0.04 + b * 0.04, rot: (rnd() - 0.5) * 0.5, col: '#c98a5a', col2: '#ffd23e', mix: 0.65, blend: 'source-over', layer: 0, flat: 0.72, ease: 1, alpha: 0.45, ult: true });
    }
    if (G.gmarks) {
      for (let i = G.gmarks.length - 1; i >= 0; i--) {
        const gm = G.gmarks[i];
        if (gm.kind === 'quake_fissure' && (gm.x - x) ** 2 + (gm.y - (y + 4)) ** 2 < 180 * 180) G.gmarks.splice(i, 1);
      }
    }
    addGMark('quake_fissure', x, y + 4, vR * 0.94, (idx || 0) * 0.42, '#ffd23e', '#c98a5a', 3.4);
    for (let i = 0; i < 18; i++) {
      const aa = i * TAU / 18 + (rnd() - 0.5) * 0.2, v = 150 + rnd() * 270;
      part(x + Math.cos(aa) * R * 0.3, y + Math.sin(aa) * R * 0.2, Math.cos(aa) * v, Math.sin(aa) * v * 0.68 - 105, 0.72, pick(['#c98a5a', '#ff8a2e', '#ffd23e', '#9c6238']), 7 + rnd() * 5.5, 0, 2, 340);
    }
    AU.play('slam'); if ((idx || 0) >= 1) AU.play('ult_hit');
    G.shake = Math.max(G.shake, 9.5 + (idx || 0) * 2.0);
  }
  function sofiaFrostWaveFx(x, y, maxR, dur) {
    const d = Math.min(dur || 0.84, 0.9), wR = Math.min(maxR || 650, 680);
    if (G.rings.length < 220) G.rings.push({ k: 'frostwave', x, y, r: wR, life: d, max: d, seed: rnd() * TAU });
  }
  function sofiaCrystalBurstFx(bx, by, sc2, pink) {
    const c1 = pink ? '#ff52c0' : '#38d8ff', c2 = pink ? '#4ce4ff' : '#ff7ad9';
    if (G.rings.length < 220) G.rings.push({ k: 'ispike', x: bx, y: by, r: 62 * sc2, pink: !!pink, life: 0.44, max: 0.44 });
    addFx('fx_sugar', bx, by - 6, 28, 138 * sc2, 0.38, { rot: rnd() * TAU, vrot: pink ? -3.6 : 3.6, col: c1, col2: c2, mix: 0.84, blend: 'source-over', layer: 0, flat: 0.72, ease: 1, alpha: 0.68, ult: true });
    for (let i = 0; i < 4; i++) {
      const aa = i * TAU / 4 + rnd() * 0.4, v = 90 + rnd() * 140;
      part(bx, by - 8, Math.cos(aa) * v, Math.sin(aa) * v * 0.72 - 36, 0.38, i % 2 ? '#3ed8ff' : '#ff5cc8', 5.4 + rnd() * 3.2, 0, 2, 185);
    }
  }
  function sofiaShatterFinaleFx(x, y) {
    AU.play('shatter'); AU.play('ult_hit'); G.shake = Math.max(G.shake, 11);
    triggerFlash('#ff66cc', 0.09, 0.1, true); triggerHitStop(0.042);
    sofiaFrostWaveFx(x, y, 660, 0.74);
    addFx('fx_ring', x, y + 4, 90, 660, 0.42, { col: '#ff52c0', col2: '#3ed8ff', mix: 0.82, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.62, ult: true });
    addFx('fx_sugar', x, y - 8, 86, 560, 0.4, { vrot: 4.2, col: '#ff52c0', col2: '#3ed8ff', mix: 0.84, blend: 'source-over', layer: 0, flat: 0.72, ease: 1, alpha: 0.62, ult: true });
    for (let i = 0; i < 8; i++) {
      const ia = i * TAU / 8 + 0.2, ir = 185 + (i % 2) * 145, pink = i % 2 === 1;
      const bx = x + Math.cos(ia) * ir, by = y + Math.sin(ia) * ir * 0.68;
      sofiaCrystalBurstFx(bx, by, 1.05, pink);
    }
    for (let i = 0; i < 24; i++) {
      const aa = i * TAU / 24, v = 180 + rnd() * 285;
      part(x, y - 10, Math.cos(aa) * v, Math.sin(aa) * v * 0.72, 0.44, i % 2 ? '#3ed8ff' : '#ff58c4', 6 + rnd() * 3.8, 0, 2, 160);
    }
  }
  function rosaFeastBurstFx(ox, oy, area, big) {
    const ar = area || 1;
    addFx('fx_gold', ox, oy - 12, 44, (big ? 320 : 215) * ar, 0.36, { vrot: 2.8, col: '#ffd23e', col2: '#b57cff', mix: 0.56, blend: 'source-over', layer: 0, flat: 0.68, ease: 1, alpha: 0.44, ult: true });
    addFx('fx_ring', ox, oy + 6, 56, (big ? 520 : 380) * ar, 0.42, { col: '#b57cff', col2: '#ffd23e', mix: 0.62, blend: 'source-over', layer: 0, flat: 0.66, alpha: 0.42, ult: true });
    for (let i = 0; i < 10; i++) {
      const aa = i * TAU / 10 + rnd() * 0.2, v = 115 + rnd() * 175;
      part(ox, oy - 14, Math.cos(aa) * v, Math.sin(aa) * v * 0.68 - 40, 0.38, i % 2 ? '#b57cff' : '#ffd23e', 5.5 + rnd() * 3.5, 0, i % 2);
    }
  }
  function ravenStormTickFx(rx, ry, area) {
    const ar = area || 1;
    let sx, sy;
    const cands = G.en.filter((e) => e.alive !== false && Math.abs(e.x - rx) < 420 && Math.abs(e.y - ry) < 240);
    if (cands.length && rnd() < 0.65) {
      const c = pick(cands); sx = c.x + (rnd() - 0.5) * 36; sy = c.y + (rnd() - 0.5) * 28;
    } else {
      const sa = rnd() * TAU, sr = 120 + rnd() * 260;
      sx = rx + Math.cos(sa) * sr; sy = ry + Math.sin(sa) * sr * 0.64;
    }
    const sz = (195 + rnd() * 65) * ar, sgn = rnd() < 0.5 ? -1 : 1;
    addFx('fx_vortex', sx, sy + 2, 52, sz, 0.36, { rot: rnd() * TAU, vrot: -8.5 * sgn, col: '#8b4dff', col2: '#3ee6d0', mix: 0.72, blend: 'source-over', layer: 0, flat: 0.72, alpha: 0.36, ult: true });
    if (!G.slashes) G.slashes = [];
    for (let b = 0; b < 2; b++) {
      const ba = rnd() * TAU, len = (145 + rnd() * 75) * ar;
      const cx0 = rx + (rnd() - 0.5) * 580, cy0 = ry + (rnd() - 0.5) * 320;
      if (G.slashes.length < 48) G.slashes.push({ x0: cx0 - Math.cos(ba) * len, y0: cy0 - Math.sin(ba) * len, x1: cx0 + Math.cos(ba) * len, y1: cy0 + Math.sin(ba) * len, w: 22, col: b % 2 ? 3 : 2, life: 0.18, max: 0.18 });
    }
    if (G.rings.length < 215) {
      const ra = rnd() * TAU, span = 320 + rnd() * 120;
      const midX = rx + (rnd() - 0.5) * 220, midY = ry + (rnd() - 0.5) * 140;
      G.rings.push({ k: 'rblade', x0: midX - Math.cos(ra) * span, y0: midY - Math.sin(ra) * span * 0.68, x1: midX + Math.cos(ra) * span, y1: midY + Math.sin(ra) * span * 0.68, a: ra, sz: 68 * ar, teal: (G.rings.length & 1), life: 0.34, max: 0.34 });
    }
  }
  function glacierEruptFx(px, py, bR) {
    if (G.rings.length < 185) G.rings.push({ k: 'ispike', x: px, y: py, r: bR * 0.88, life: 0.46, max: 0.46 });
    if (G.rings.length < 185) G.rings.push({ k: 'freeze', x: px, y: py, r: bR, life: 0.38, max: 0.38 });
    addFx('fx_ice', px, py + 8, 28, bR * 1.58, 0.38, { col: '#5fd8ff', col2: '#ffffff', mix: 0.24, blend: 'screen', layer: 1, ease: 1, alpha: 0.94, ult: true });
    addFx('fx_sugar', px, py - 8, 24, bR * 1.75, 0.34, { vrot: 3.6, col: '#6ef3ff', col2: '#ffffff', mix: 0.38, blend: 'lighter', layer: 1, ease: 1, alpha: 0.9, ult: true });
    addFx('fx_ring', px, py + 4, bR * 0.38, bR * 2.05, 0.36, { col: '#6ef3ff', col2: '#ffffff', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.86, ult: true });
    addGMark('frost', px, py + 4, bR * 0.88, rnd() * TAU, '#6ef3ff', '#ffffff', 2.4);
    for (let i = 0; i < 10; i++) { const aa = i * TAU / 10 + rnd() * 0.2, v = 85 + rnd() * 145; part(px, py - 8, Math.cos(aa) * v, Math.sin(aa) * v * 0.7 - 48, 0.36, i % 2 ? '#6ef3ff' : '#ffffff', 5 + rnd() * 3.5, 1, 2, 210); }
    AU.play('shatter'); G.shake = Math.max(G.shake, 5.5);
  }
  function skyBoltFx(tx, ty, bR, visualOnly) {
    if (G.rings.length < 215) G.rings.push({ k: 'skybolt', x: tx, y: ty, r: bR, life: 0.28, max: 0.28, seed: rnd() * 100 });
    addFx('fx_ring', tx, ty + 2, bR * 0.36, bR * 1.9, 0.28, { col: '#ffe033', col2: '#6ef3ff', mix: 0.66, blend: 'source-over', layer: 0, flat: 0.66, alpha: 0.46, ult: true });
    addGMark('zap', tx, ty + 4, bR * 0.92, rnd() * TAU, '#ffe033', '#6ef3ff', 1.5);
    for (let i = 0; i < 8; i++) { const aa = rnd() * TAU, v = 115 + rnd() * 195; part(tx, ty - 6, Math.cos(aa) * v, Math.sin(aa) * v * 0.7 - 30, 0.28, i % 2 ? '#ffe033' : '#6ef3ff', 5 + rnd() * 3.2, 0, 1); }
    if (!visualOnly) {
      AU.play('ult_hit'); AU.play('zap'); G.shake = Math.max(G.shake, 5.8);
    }
  }
  function skewerImpactFx(tx, ty, br) {
    if (G.rings.length < 180) G.rings.push({ k: 'pop', x: tx, y: ty, r: br, life: 0.24, max: 0.24, col: '#ff8a2e' });
    addFx('fx_flame', tx, ty + 4, 48, 178, 0.28, { rot: -Math.PI * 0.5, col: '#ff6a1e', col2: '#ffd23e', mix: 0.24, blend: 'lighter', layer: 1, alpha: 0.92, ult: true });
    addFx('fx_blast', tx, ty - 10, br * 0.45, br * 1.88, 0.28, { rot: (rnd() - 0.5) * 0.5, col: '#ff5a1e', col2: '#fff3a0', mix: 0.28, blend: 'screen', layer: 1, ease: 1, alpha: 0.9, ult: true });
    addFx('fx_ring', tx, ty + 4, br * 0.38, br * 2.1, 0.3, { col: '#ffb02e', col2: '#ff5a1e', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.85 });
    addGMark('crater', tx, ty + 4, br * 0.82, rnd() * TAU, '#ff8a2e', '#1a0b16', 1.8);
    for (let i = 0; i < 7; i++) { const a = rnd() * TAU, v = 75 + rnd() * 155; part(tx, ty - 4, Math.cos(a) * v, Math.sin(a) * v - 25, 0.3, i % 2 ? '#ffd23e' : '#ff5a1e', 5.2 + rnd() * 3, 1, 1); }
    AU.play('ult_hit'); G.shake = Math.max(G.shake, 4.2);
  }
  function kenjiFinaleFx(x, y) {
    AU.play('shatter'); AU.play('ult_hit'); G.shake = Math.max(G.shake, 11.5);
    triggerFlash('#4cc9ff', 0.18, 0.2, true); triggerHitStop(0.044);
    addFx('fx_shadow', x, y - 12, 110, 620, 0.42, { vrot: 10, col: '#4cc9ff', col2: '#ffffff', mix: 0.5, blend: 'lighter', layer: 1, alpha: 0.92, ult: true });
    addFx('fx_gold', x, y - 12, 80, 460, 0.34, { vrot: -6, col: '#ffd23e', col2: '#4cc9ff', mix: 0.4, blend: 'lighter', layer: 1, alpha: 0.9, ult: true });
    addFx('fx_slash', x, y - 12, 160, 580, 0.34, { rot: -0.68, col: '#4cc9ff', col2: '#ffffff', mix: 0.55, blend: 'lighter', layer: 1, alpha: 0.96, ult: true });
    addFx('fx_slash', x, y - 12, 160, 580, 0.34, { rot: 0.68, flipY: true, col: '#ffd23e', col2: '#ffffff', mix: 0.48, blend: 'lighter', layer: 1, alpha: 0.94, ult: true });
    addFx('fx_ring', x, y + 4, 90, 660, 0.38, { col: '#4cc9ff', col2: '#ffd23e', mix: 0.48, blend: 'lighter', layer: 0, flat: 0.7, alpha: 0.88, ult: true });
    addGMark('cut', x, y + 4, 290, -0.68, '#4cc9ff', '#ffffff', 2.2);
    addGMark('cut', x, y + 4, 290, 0.68, '#ffd23e', '#ffffff', 2.2);
    for (let i = 0; i < 26; i++) { const aa = i * TAU / 26, v = 180 + rnd() * 280; part(x, y - 12, Math.cos(aa) * v, Math.sin(aa) * v, 0.34, i % 3 === 0 ? '#ffd23e' : i % 2 ? '#4cc9ff' : '#ffffff', 5.5 + rnd() * 4, 1, 1); }
  }
  function triggerUltVisuals(P, ux, uy) {
    const chef = chefOf(P.chef); if (!chef || !chef.ult) return;
    const area = ((P.st && P.st.area) || 1) * ultAreaMul(P), isMe = !G.net || P === G.p || G.n === 1;
    const nearCam = isMe || (ux - G.cam.x) ** 2 + (uy - G.cam.y) ** 2 < 900 * 900;
    showUltBanner(chef, P.name);
    if (!reducedFlash() && (isMe || (!G.cutIn && nearCam))) {
      G.cutIn = { chef, name: chef.ult.name, col: chef.color, pName: G.n > 1 ? (P.name || '') : '', isMe, life: 0.62, max: 0.62 };
    }
    if (nearCam) {
      G.shake = Math.max(G.shake, isMe ? 6 : 4);
      triggerFlash(chef.color, isMe ? 0.12 : 0.07, 0.11, true);
    }
    if (G.n === 1 && !G.net && ROLE === 'solo') G.slowMo = 0.34;
    const id = P.chef;
    if (id === 'rico') {
      addFx('fx_ring', ux, uy + 4, 60, 540 * area, 0.38, { col: '#ff5a4e', col2: '#ffd23e', mix: 0.64, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.52, ult: true });
      addFx('fx_vortex', ux, uy - 8, 85, 480 * area, 0.42, { delay: 0.04, vrot: 13, col: '#ff5a4e', col2: '#ffd23e', mix: 0.66, blend: 'source-over', layer: 0, flat: 0.8, alpha: 0.48, ult: true });
      for (let i = 0; i < 4; i++) {
        const ba = i * TAU / 4;
        addFx('fx_slash', ux + Math.cos(ba) * 65, uy - 10 + Math.sin(ba) * 48, 76, 220 * area, 0.24, { delay: 0.05, rot: ba, vrot: 6, col: i % 2 ? '#ffd23e' : '#ff5a4e', col2: '#ffd23e', mix: 0.64, blend: 'source-over', layer: 1, flat: 0.82, alpha: 0.62, ult: true });
      }
      addGMark('gouge', ux, uy + 6, 210 * area, 0.35, '#ff5a4e', '#ffd23e', 2.6);
      addGMark('gouge', ux, uy + 6, 210 * area, -0.35 + Math.PI * 0.5, '#ffd23e', '#ff5a4e', 2.6);
      for (let i = 0; i < 20; i++) { const aa = i * TAU / 20, v = 160 + rnd() * 240; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v, 0.34, i % 2 ? '#ff5a4e' : '#ffd23e', 5.5 + rnd() * 3.5, 0, 1); }
    } else if (id === 'mei') {
      addFx('fx_gold', ux, uy - 14, 44, 380 * area, 0.24, { col: '#ffd23e', col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.95, ult: true });
      addFx('fx_blast', ux, uy - 14, 70, 360 * area, 0.38, { delay: 0.03, col: '#ff6a1e', col2: '#fff3a0', mix: 0.28, blend: 'screen', layer: 1, ease: 1, alpha: 0.92, ult: true });
      addFx('fx_ring', ux, uy + 4, 70, 600 * area, 0.45, { delay: 0.04, col: '#ff8a2e', col2: '#ffd23e', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.88, ult: true });
      addGMark('scorch', ux, uy + 6, 195 * area, 0, '#ff8a2e', '#1a0b16', 2.8);
      for (let i = 0; i < 26; i++) { const aa = i * TAU / 26, v = 140 + rnd() * 240; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v - 35, 0.42, pick(['#ff4b1e', '#ff9a1e', '#ffd23e']), 6.5 + rnd() * 4.5, 1, i % 2); }
    } else if (id === 'bruno') {
      addFx('fx_blast', ux, uy - 8, 70, 295 * area, 0.34, { col: '#c98a5a', col2: '#ffd23e', mix: 0.64, blend: 'source-over', layer: 0, flat: 0.72, ease: 1, alpha: 0.5, ult: true });
    } else if (id === 'sofia') {
      sofiaFrostWaveFx(ux, uy, 660, 0.86);
      sched(0.24, () => { if (G && !G.over) sofiaFrostWaveFx(ux, uy, 560, 0.8); });
      addFx('fx_ring', ux, uy + 4, 84, 650 * area, 0.48, { col: '#ff52c0', col2: '#3ed8ff', mix: 0.82, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.62, ult: true });
      addFx('fx_sugar', ux, uy - 8, 80, 540 * area, 0.48, { vrot: 3.4, col: '#ff52c0', col2: '#3ed8ff', mix: 0.84, blend: 'source-over', layer: 0, flat: 0.72, ease: 1, alpha: 0.62, ult: true });
      addGMark('frost', ux, uy + 6, 265 * area, 0, '#ff5cc8', '#48e2ff', 3.2);
      for (let i = 0; i < 8; i++) {
        const ia = i * TAU / 8 + 0.18, ir = (175 + (i % 2) * 145) * area;
        const bx = ux + Math.cos(ia) * ir, by = uy + Math.sin(ia) * ir * 0.68;
        sched(0.02 + i * 0.035, () => { if (G && !G.over) sofiaCrystalBurstFx(bx, by, 1.06, i % 2 === 1); });
      }
      for (let i = 0; i < 22; i++) { const aa = i * TAU / 22, v = 170 + rnd() * 270; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v * 0.75, 0.48, i % 2 ? '#3ed8ff' : '#ff58c4', 6 + rnd() * 3.8, 0, 2); }
      if (nearCam) AU.play('shatter');
    } else if (id === 'omar') {
      addFx('fx_gold', ux, uy - 16, 44, 420 * area, 0.24, { col: '#ffb02e', col2: '#ffffff', blend: 'lighter', layer: 1, ease: 2, alpha: 0.95, ult: true });
      addFx('fx_flame', ux, uy + 4, 90, 340 * area, 0.34, { rot: -Math.PI * 0.5, col: '#ff6a1e', col2: '#ffd23e', mix: 0.25, blend: 'lighter', layer: 1, alpha: 0.9, ult: true });
      addFx('fx_ring', ux, uy + 4, 70, 580 * area, 0.44, { delay: 0.04, col: '#ffb02e', col2: '#ff4b1e', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.86, ult: true });
      addGMark('scorch', ux, uy + 6, 210 * area, 0, '#ffb02e', '#1a0b16', 2.8);
      for (let i = 0; i < 24; i++) { const aa = i * TAU / 24, v = 130 + rnd() * 220; part(ux, uy - 12, Math.cos(aa) * v, Math.sin(aa) * v * 0.6 - 110, 0.42, i % 2 ? '#ffb02e' : '#ff5a1e', 6 + rnd() * 4, 1, 1); }
      if (nearCam) AU.play('flame');
    } else if (id === 'linh') {
      addFx('fx_gold', ux, uy - 12, 46, 420 * area, 0.28, { vrot: 2.5, col: '#ffd23e', col2: '#3dd9a0', mix: 0.35, blend: 'lighter', layer: 1, ease: 1, alpha: 0.94, ult: true });
      addFx('fx_splash', ux, uy + 4, 70, 560 * area, 0.48, { delay: 0.02, vrot: 1.4, col: '#3dd9a0', col2: '#fff4c2', mix: 0.42, blend: 'screen', layer: 0, flat: 0.68, alpha: 0.94, ult: true });
      addFx('fx_ring', ux, uy + 4, 80, 620 * area, 0.46, { delay: 0.07, col: '#3dd9a0', col2: '#ffd23e', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.68, alpha: 0.85, ult: true });
      addGMark('broth', ux, uy + 6, 235 * area, 0, '#3dd9a0', '#ffd23e', 3.4);
      for (let i = 0; i < 26; i++) { const aa = i * TAU / 26, v = 120 + rnd() * 210; part(ux, uy - 8, Math.cos(aa) * v, Math.sin(aa) * v * 0.7 - 45, 0.45, i % 3 === 0 ? '#ffd23e' : i % 2 ? '#3dd9a0' : '#fff4c2', 6 + rnd() * 4, 1, i % 3 === 0 ? 3 : 0); }
      if (nearCam) AU.play('splash');
    } else if (id === 'kenji') {
      addFx('fx_impact', ux, uy - 14, 36, 320 * area, 0.18, { col: '#4cc9ff', col2: '#ffffff', mix: 0.45, blend: 'lighter', layer: 1, ease: 2, alpha: 0.98, ult: true });
      addFx('fx_shadow', ux, uy - 12, 80, 560 * area, 0.38, { delay: 0.02, vrot: 12, col: '#4cc9ff', col2: '#ffffff', mix: 0.52, blend: 'lighter', layer: 1, alpha: 0.9, ult: true });
      addFx('fx_ring', ux, uy + 2, 90, 680 * area, 0.36, { delay: 0.03, col: '#4cc9ff', col2: '#ffffff', mix: 0.5, blend: 'lighter', layer: 0, flat: 0.72, alpha: 0.86, ult: true });
      addGMark('cut', ux, uy + 4, 260 * area, 0.55, '#4cc9ff', '#ffffff', 1.8);
      addGMark('cut', ux, uy + 4, 260 * area, -0.55, '#4cc9ff', '#ffffff', 1.8);
      if (nearCam) AU.play('slash');
    } else if (id === 'rosa') {
      const gx = ux + (P.face || 1) * 44, gy = uy + 8;
      rosaFeastBurstFx(gx, gy, area, true);
      addFx('fx_ring', ux, uy + 6, 76, 680 * area, 0.48, { delay: 0.03, col: '#b57cff', col2: '#ffd23e', mix: 0.62, blend: 'source-over', layer: 0, flat: 0.66, alpha: 0.48, ult: true });
      addGMark('gold', gx, gy + 6, 265 * area, 0, '#b57cff', '#ffd23e', 4.2);
      for (let i = 0; i < 20; i++) { const aa = i * TAU / 20, v = 130 + rnd() * 220; part(ux, uy - 12, Math.cos(aa) * v, Math.sin(aa) * v * 0.7 - 44, 0.46, i % 2 ? '#b57cff' : '#ffd23e', 5.8 + rnd() * 3.8, 0, i % 2); }
      if (nearCam) { AU.play('slam'); AU.play('ult_hit'); }
    } else if (id === 'blaze') {
      addFx('fx_blast', ux, uy - 12, 65, 440 * area, 0.36, { col: '#ff4522', col2: '#ffd23e', mix: 0.26, blend: 'screen', layer: 1, ease: 1, alpha: 0.95, ult: true });
      addFx('fx_vortex', ux, uy - 10, 80, 560 * area, 0.44, { delay: 0.03, vrot: 9, col: '#ff4522', col2: '#fff3a0', mix: 0.45, blend: 'lighter', layer: 1, flat: 0.8, alpha: 0.9, ult: true });
      addFx('fx_ring', ux, uy + 4, 80, 640 * area, 0.42, { delay: 0.05, col: '#ff4522', col2: '#ffd23e', mix: 0.42, blend: 'lighter', layer: 0, flat: 0.68, alpha: 0.86, ult: true });
      addGMark('scorch', ux, uy + 6, 215 * area, 0, '#ff4522', '#1a0b16', 3.0);
      for (let i = 0; i < 28; i++) { const aa = i * TAU / 28, v = 170 + rnd() * 270; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v, 0.36, i % 2 ? '#ff4522' : '#ffd23e', 6.5 + rnd() * 4, 1, 1); }
      if (nearCam) AU.play('flame');
    } else if (id === 'raven') {
      addFx('fx_vortex', ux, uy - 6, 85, 560 * area, 0.46, { vrot: -9, col: '#8b4dff', col2: '#3ee6d0', mix: 0.72, blend: 'source-over', layer: 0, flat: 0.74, alpha: 0.42, ult: true });
      addFx('fx_ring', ux, uy + 4, 80, 660 * area, 0.44, { delay: 0.03, col: '#8b4dff', col2: '#3ee6d0', mix: 0.7, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.48, ult: true });
      for (let i = 0; i < 4; i++) {
        const ba = i * TAU / 4 + 0.35;
        addFx('fx_slash', ux + Math.cos(ba) * 130 * area, uy - 10 + Math.sin(ba) * 90 * area, 72, 195 * area, 0.28, { delay: 0.03 + i * 0.02, rot: ba, col: i % 2 ? '#3ee6d0' : '#8b4dff', col2: '#e0c6ff', mix: 0.68, blend: 'source-over', layer: 1, alpha: 0.6, ult: true });
      }
      ravenStormTickFx(ux, uy, area);
      addGMark('rune', ux, uy + 6, 265 * area, 0, '#8b4dff', '#3ee6d0', 3.2);
      for (let i = 0; i < 20; i++) { const aa = i * TAU / 20, v = 160 + rnd() * 260; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v, 0.42, i % 2 ? '#8b4dff' : '#3ee6d0', 5.8 + rnd() * 3.5, 0, 2); }
      if (nearCam) AU.play('slash');
    } else if (id === 'viktor') {
      addFx('fx_vortex', ux, uy - 6, 80, 500 * area, 0.42, { vrot: 10, col: '#90a8c3', col2: '#6ef3ff', mix: 0.66, blend: 'source-over', layer: 0, flat: 0.76, alpha: 0.44, ult: true });
      addFx('fx_ring', ux, uy + 4, 80, 580 * area, 0.38, { delay: 0.04, col: '#6ef3ff', col2: '#90a8c3', mix: 0.64, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.48, ult: true });
      addGMark('crater', ux, uy + 6, 215 * area, 0.4, '#90a8c3', '#6ef3ff', 3.0);
      for (let i = 0; i < 20; i++) { const aa = i * TAU / 20, v = 155 + rnd() * 230; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v, 0.34, i % 2 ? '#6ef3ff' : '#90a8c3', 5.5 + rnd() * 3.2, 0, 1); }
      if (nearCam) AU.play('slam');
    } else if (id === 'zhao') {
      addFx('fx_gold', ux, uy - 12, 54, 560 * area, 0.42, { vrot: 4, col: '#f7a824', col2: '#fff6d0', mix: 0.3, blend: 'lighter', layer: 1, ease: 1, alpha: 0.96, ult: true });
      addFx('fx_vortex', ux, uy - 8, 80, 600 * area, 0.48, { delay: 0.03, vrot: 8, col: '#ffd23e', col2: '#ffffff', mix: 0.42, blend: 'lighter', layer: 0, flat: 0.74, alpha: 0.9, ult: true });
      addFx('fx_ring', ux, uy + 4, 80, 640 * area, 0.44, { delay: 0.06, col: '#f7a824', col2: '#fff6d0', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.68, alpha: 0.85, ult: true });
      addGMark('gold', ux, uy + 6, 235 * area, 0, '#f7a824', '#ffd23e', 3.2);
      for (let i = 0; i < 28; i++) { const aa = i * TAU / 28, v = 155 + rnd() * 250; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v, 0.4, i % 2 ? '#ffd23e' : '#fff6d0', 6 + rnd() * 4, 1, 1); }
      if (nearCam) AU.play('slash');
    } else if (id === 'nika') {
      addFx('fx_sugar', ux, uy - 10, 60, 560 * area, 0.44, { vrot: 3.2, col: '#5fd8ff', col2: '#ffffff', mix: 0.38, blend: 'lighter', layer: 1, ease: 1, alpha: 0.94, ult: true });
      addFx('fx_ring', ux, uy + 4, 80, 640 * area, 0.46, { delay: 0.03, col: '#5fd8ff', col2: '#ffffff', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.68, alpha: 0.88, ult: true });
      addFx('fx_ice', ux, uy + 8, 40, 155 * area, 0.42, { delay: 0.04, col: '#5fd8ff', col2: '#e8fcff', mix: 0.25, blend: 'screen', layer: 1, ease: 1, alpha: 0.92, ult: true });
      addGMark('frost', ux, uy + 6, 230 * area, 0, '#5fd8ff', '#ffffff', 3.0);
      for (let i = 0; i < 26; i++) { const aa = i * TAU / 26, v = 140 + rnd() * 230; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v * 0.7 - 40, 0.4, i % 2 ? '#5fd8ff' : '#ffffff', 6 + rnd() * 3.5, 1, 2, 190); }
      if (nearCam) AU.play('shatter');
    } else if (id === 'volt') {
      addFx('fx_ring', ux, uy + 4, 80, 680 * area, 0.42, { col: '#ffe033', col2: '#6ef3ff', mix: 0.66, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.5, ult: true });
      const ringPts = [];
      for (let i = 0; i < 3; i++) {
        const ba = i * TAU / 3 + 0.35, br = 235 * area;
        const bx = ux + Math.cos(ba) * br, by = uy + Math.sin(ba) * br * 0.66;
        sched(0.02 + i * 0.045, () => { if (G && !G.over) skyBoltFx(bx, by, 80 * area, true); });
        ringPts.push([bx | 0, (by - 14) | 0]);
      }
      ringPts.push(ringPts[0]);
      if (G.rings.length < 215) G.rings.push({ k: 'vzap', pts: ringPts, big: true, life: 0.32, max: 0.32 });
      addGMark('zap', ux, uy + 6, 230 * area, 0.3, '#ffe033', '#6ef3ff', 2.4);
      for (let i = 0; i < 20; i++) { const aa = i * TAU / 20, v = 175 + rnd() * 265; part(ux, uy - 10, Math.cos(aa) * v, Math.sin(aa) * v, 0.32, i % 2 ? '#ffe033' : '#6ef3ff', 5.5 + rnd() * 3.8, 0, 1); }
      if (nearCam) { AU.play('zap'); AU.play('ult_hit'); }
    } else if (id === 'marco') {
      addFx('fx_gold', ux, uy - 14, 48, 480 * area, 0.28, { vrot: 3, col: '#ffd23e', col2: '#e63b5a', mix: 0.28, blend: 'lighter', layer: 1, ease: 1, alpha: 0.95, ult: true });
      addFx('fx_blast', ux, uy - 12, 65, 390 * area, 0.38, { delay: 0.02, col: '#e63b5a', col2: '#ffd23e', mix: 0.32, blend: 'screen', layer: 1, ease: 1, alpha: 0.92, ult: true });
      addFx('fx_ring', ux, uy + 4, 75, 600 * area, 0.44, { delay: 0.04, col: '#e63b5a', col2: '#ffd23e', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.68, alpha: 0.88, ult: true });
      addGMark('scorch', ux, uy + 6, 205 * area, 0, '#e63b5a', '#1a0b16', 2.8);
      for (let i = 0; i < 28; i++) { const aa = i * TAU / 28, v = 135 + rnd() * 230; part(ux, uy - 12, Math.cos(aa) * v, Math.sin(aa) * v, 0.42, i < 10 ? '#e4dfe8' : i % 2 ? '#e63b5a' : '#ffd23e', 6.5 + rnd() * 4.5, i >= 10 ? 1 : 0, i < 10 ? 3 : 1); }
      if (nearCam) AU.play('cannon');
    }
  }
  function spawnDragon(P, sweepIdx) {
    if (!G || G.over) return;
    const u = chefOf('mei').ult, area = (P.st.area || 1) * ultAreaMul(P), sc = sigLvlScale();
    const t = nearest(P.x, P.y, 520), baseA = t ? Math.atan2(t.y - P.y, t.x - P.x) : (sweepIdx * 2.1);
    const a = baseA + (sweepIdx === 1 ? 0.55 : sweepIdx === 2 ? -0.55 : 0);
    const sx = P.x - Math.cos(a) * 430, sy = P.y - Math.sin(a) * 340, sp = 1040;
    G.dragons.push({ o: P, x: sx, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, a, r: u.r * area, life: 0.86, max: 0.86, dmg: u.dmg * sc, poolR: u.poolR * area, poolDur: u.poolDur, poolDmg: u.poolDmg * sc, poolT: 0.08, hit: new Set() });
    addFx('fx_ring', P.x, P.y + 2, 45, 290 * area, 0.28, { col: '#ff8a2e', col2: '#ffd23e', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.78, ult: true });
    addFx('fx_flame', P.x + Math.cos(a) * 18, P.y - 10 + Math.sin(a) * 14, 70, 220 * area, 0.24, { rot: a, col: '#ff6a1e', col2: '#fff3a0', mix: 0.24, blend: 'lighter', layer: 1, alpha: 0.88, ult: true });
    AU.play('flame'); AU.play('boom'); G.shake = Math.max(G.shake, 6.5);
  }
  function fireMeatQuakeWave(P, idx) {
    if (!G || G.over || !P || P.down) return;
    const u = chefOf('bruno').ult, area = (P.st.area || 1) * ultAreaMul(P), sc = sigLvlScale(), R = (u.r + idx * u.rStep) * area;
    quakeWaveFx(P.x, P.y, R, idx);
    ev('q', P.x | 0, P.y | 0, R | 0, idx | 0);
    for (const e of near(P.x, P.y, R, tmp)) {
      const a = Math.atan2(e.y - P.y, e.x - P.x);
      hurt(P, e, u.dmg * sc, Math.cos(a) * 320, Math.sin(a) * 320, false, { ult: true });
      if (e.alive) { if (e.boss) e.slow = Math.max(e.slow, 1.0); else e.stunT = Math.max(e.stunT || 0, e.elite ? 1.1 : u.stun); }
    }
  }
  function fireUltimate(P) {
    const chef = chefOf(P.chef), u = chef.ult; if (!u) return;
    P.ult = 0; P.ultAcc = 0; P.ultHealGot = 0; P.ultCasts = (P.ultCasts || 0) + 1;
    const sc = sigLvlScale(), area = (P.st.area || 1) * ultAreaMul(P), s5 = pStars(P) >= 5;
    srcW = null;
    sfx('ult'); triggerUltVisuals(P, P.x, P.y);
    ev('u', P.id, P.x | 0, P.y | 0);
    if (P.chef === 'rico') {
      const rDur = u.dur + (s5 ? 0.6 : 0);
      P.ultT = rDur; P.ultMax = rDur; P.ultKind = 'rico'; P.ultTk = 0.02; P.ultA = 0;
    } else if (P.chef === 'mei') {
      P.ultT = 1.6; P.ultMax = 1.6; P.ultKind = 'mei';
      spawnDragon(P, 0);
      sched(u.gap, () => spawnDragon(P, 1));
      sched(u.gap * 2, () => spawnDragon(P, 2));
    } else if (P.chef === 'bruno') {
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'bruno'; P.ultTk = 0.55;
      fireMeatQuakeWave(P, 0);
      sched(u.gap, () => fireMeatQuakeWave(P, 1));
      sched(u.gap * 2, () => fireMeatQuakeWave(P, 2));
    } else if (P.chef === 'sofia') {
      const sR = u.r * (s5 ? 1.2 : 1);
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'sofia'; P.ultTk = 0.16; P.ultWv = 0.56;
      for (const e of G.en) {
        if (!e.alive || (e.x - P.x) ** 2 + (e.y - P.y) ** 2 > sR * sR) continue;
        hurt(P, e, u.hitDmg * sc, 0, 0, false, { ult: true });
        if (e.alive) {
          e.freezeT = Math.max(e.freezeT || 0, e.boss ? u.bossDur : u.dur);
          e.shatterP = P; e.shatterDmg = u.shatterDmg * sc * (e.boss ? u.bossMul : 1);
        }
      }
    } else if (P.chef === 'omar') {
      const cnt = u.count + (s5 ? 4 : 0);
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'omar';
      for (let i = 0; i < cnt; i++) {
        sched(i * (u.dur / cnt), () => {
          if (!G || G.over || !P || P.down) return;
          const et = enemyNear(P, u.areaR);
          const tx = et ? et.x + (rnd() - 0.5) * 64 : P.x + (rnd() - 0.5) * u.areaR * 1.6;
          const ty = et ? et.y + (rnd() - 0.5) * 52 : P.y + (rnd() - 0.5) * u.areaR * 1.2;
          G.rains.push({ o: P, tx, ty, h: 260, sp: 860, blastR: u.blastR * (P.st.area || 1) * ultAreaMul(P), dmg: u.dmg * sigLvlScale(), burnDur: u.burnDur, burnDmg: u.burnDmg * sigLvlScale(), stuck: 0 });
        });
      }
    } else if (P.chef === 'linh') {
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'linh';
      const R = u.r * area;
      for (const Q2 of G.players) {
        if (Q2.down) { if ((Q2.x - P.x) ** 2 + (Q2.y - P.y) ** 2 < 320 * 320) Q2.revT = Math.min(2.5, (Q2.revT || 0) + 1.4); continue; }
        Q2.hp = Math.min(Q2.st.hp, Q2.hp + Q2.st.hp * u.healPct);
        if (G.rings.length < 180) G.rings.push({ k: 'bheal', x: Q2.x, y: Q2.y, r: 90, life: 0.45, max: 0.45 });
      }
      txt(P.x, P.y - 78, "GRANDMA'S BROTH!", '#3dd9a0');
      if (G.rings.length < 180) G.rings.push({ k: 'bheal', x: P.x, y: P.y, r: R, life: 0.5, max: 0.5, spice: 1 });
      for (const e of near(P.x, P.y, R, tmp)) {
        const a = Math.atan2(e.y - P.y, e.x - P.x);
        hurt(P, e, u.burstDmg * sc, Math.cos(a) * 330, Math.sin(a) * 330, false, { ult: true });
      }
      addZone({ kind: 'pot', o: P, x: P.x, y: P.y, r: R, life: u.dur, max: u.dur, tick: 0.45, period: u.tick, dmg: u.pulseDmg * sc, healPct: u.pulseHeal, src: 'ult' });
    } else if (P.chef === 'kenji') {
      const kR = u.r * (s5 ? 1.2 : 1);
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'kenji'; P.ultTk = 0; P.inv = Math.max(P.inv, u.dur + 0.25);
      for (const e of G.en) if (e.alive && (e.x - P.x) ** 2 + (e.y - P.y) ** 2 <= kR * kR) { e.markT = u.dur + 0.3; e.markP = P; }
    } else if (P.chef === 'rosa') {
      P.ultT = 4.0; P.ultMax = 4.0; P.ultKind = 'rosa';
      const gx = P.x + (P.face || 1) * 44, gy = P.y + 8;
      const gov = placeOven(P, gx, gy, true, u.dur);
      gov.dmg = u.ovenDmg * sc; gov.splashR = 68 * area; gov.feastT = 0.36;
      const gCnt = u.golems + (s5 ? 1 : 0);
      for (let i = 0; i < gCnt; i++) {
        const ga = i * TAU / gCnt;
        G.golems.push({ o: P, x: P.x + Math.cos(ga) * 64, y: P.y + Math.sin(ga) * 48, r: 22, sp: 235, slamR: u.golemR * area, dmg: u.golemDmg * sc, life: u.dur, max: u.dur, cd: 0.15 + i * 0.16, face: 1, ph: rnd() * TAU, punchT: 0 });
      }
    } else if (P.chef === 'blaze') {
      P.heat = 1; P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'blaze'; P.ultTk = 0.02; P.ultA = P.flameA || 0;
    } else if (P.chef === 'raven') {
      const cnt = u.count + (s5 ? 3 : 0);
      P.veilT = Math.max(P.veilT || 0, 2.6);
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'raven'; P.ultTk = 0.26;
      for (let i = 0; i < cnt; i++) {
        const fa = i * TAU / cnt;
        G.shots.push({ k: 'flock', ult: true, o: P, x: P.x + Math.cos(fa) * 24, y: P.y - 10 + Math.sin(fa) * 18, vx: Math.cos(fa) * u.speed, vy: Math.sin(fa) * u.speed, sp: u.speed, r: u.r * area, life: u.dur, dmg: u.dmg * sc, hits: new Map(), tgt: null, retarget: (i % 4) * 0.06, a: fa, evo: 1 });
      }
    } else if (P.chef === 'viktor') {
      const tp = tlOf(P, 'viktor_plate');
      P.shield = P.st.hp * [0.45, 0.65, 0.65, 0.85][tp]; P.shieldT = u.dur + 2.5;
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'viktor'; P.ultTk = 0.02; P.ultA = 0;
    } else if (P.chef === 'zhao') {
      P.ultT = u.dur; P.ultMax = u.dur; P.ultKind = 'zhao';
      if (G.ndragons.length >= 4) G.ndragons.shift();
      G.ndragons.push({ o: P, t: 0, dur: u.dur, minR: u.minR, maxR: u.maxR * area, bodyR: u.bodyR * area, a: P.face >= 0 ? 0 : Math.PI, rotSpd: u.rotSpd, dmg: u.dmg * sc, hits: new Map() });
    } else if (P.chef === 'nika') {
      const cnt = u.count + (s5 ? 2 : 0);
      P.ultT = 2.6; P.ultMax = 2.6; P.ultKind = 'nika';
      const bossHits = new Map(), placed = [];
      for (let i = 0; i < cnt; i++) {
        sched(i * u.gap, () => {
          if (!G || G.over || !P || P.down) return;
          const ar = (P.st.area || 1) * ultAreaMul(P), sc2 = sigLvlScale();
          let px = 0, py = 0, found = false;
          const cands = G.en.filter((e) => e.alive && (e.x - P.x) ** 2 + (e.y - P.y) ** 2 <= (u.areaR * 1.15) ** 2);
          for (let tr = 0; tr < 6 && cands.length; tr++) {
            const c = i === 0 ? (cands.find((q) => q.boss || q.elite) || pick(cands)) : pick(cands);
            const tx = c.x + (rnd() - 0.5) * 44, ty = c.y + (rnd() - 0.5) * 34;
            if (!placed.some((p) => (p[0] - tx) ** 2 + (p[1] - ty) ** 2 < 72 * 72)) { px = tx; py = ty; found = true; break; }
          }
          if (!found) {
            const ga = i * TAU / cnt + 0.3, gr = 110 + (i % 3) * 88;
            px = P.x + Math.cos(ga) * gr; py = P.y + Math.sin(ga) * gr * 0.78;
          }
          placed.push([px, py]);
          const bR = u.blastR * ar;
          srcW = null;
          glacierEruptFx(px, py, bR);
          ev('sp', px | 0, py | 0, bR | 0);
          for (const e of near(px, py, bR, tmp3).slice()) {
            let m = 1;
            if (e.boss) { const c = bossHits.get(e) || 0; bossHits.set(e, c + 1); if (c >= 1) m = Math.max(0.22, Math.pow(0.45, c)); }
            const ea = Math.atan2(e.y - py, e.x - px);
            hurt(P, e, u.dmg * m * sc2, Math.cos(ea) * 230, Math.sin(ea) * 230, false, { ult: true });
            if (e.alive) e.freezeT = Math.max(e.freezeT || 0, e.boss ? u.bossFreeze : u.freeze);
          }
          if (G.pillars.length >= 16) G.pillars.shift();
          G.pillars.push({ o: P, x: px, y: py, r: bR * 0.92, life: u.dur, max: u.dur, tick: 0.55, pulseDmg: u.pulseDmg * sc2, endDmg: u.endDmg * sc2, flash: 0.16 });
        });
      }
    } else if (P.chef === 'volt') {
      const cnt = u.strikes + (s5 ? 3 : 0);
      P.surgeSpdT = Math.max(P.surgeSpdT || 0, 3.6);
      P.ultT = 3.5; P.ultMax = 3.5; P.ultKind = 'volt'; P.ultTk = 0.36;
      const hitCounts = new Map();
      for (let i = 0; i < cnt; i++) {
        sched(i * u.gap, () => {
          if (!G || G.over || !P || P.down) return;
          const ar = (P.st.area || 1) * ultAreaMul(P), sc2 = sigLvlScale(), max2 = u.range * u.range;
          let tgt = null, bs = -1e9;
          for (const e of G.en) {
            if (!e.alive || (e.x - P.x) ** 2 + (e.y - P.y) ** 2 > max2) continue;
            const s = (e.boss ? 1e7 : e.elite ? 1e6 : 0) + e.hp - (hitCounts.get(e) || 0) * (e.boss ? 350000 : 800);
            if (s > bs) { bs = s; tgt = e; }
          }
          const tx = tgt ? tgt.x : P.x + (rnd() - 0.5) * 380, ty = tgt ? tgt.y : P.y + (rnd() - 0.5) * 260;
          const bR = u.blastR * ar;
          srcW = null;
          skyBoltFx(tx, ty, bR);
          ev('tb', tx | 0, ty | 0, bR | 0);
          const hitS = new Set();
          for (const e of near(tx, ty, bR, tmp3).slice()) {
            const cnt = hitCounts.get(e) || 0; hitCounts.set(e, cnt + 1); hitS.add(e);
            const m = cnt === 0 ? 1 : Math.max(0.26, Math.pow(u.repeatMul || 0.38, Math.min(cnt, 3)));
            hurt(P, e, u.dmg * m * sc2, 0, 0, false, { ult: true });
            if (e.alive) { e.shockT = 2.0; if (!e.boss) e.stunT = Math.max(e.stunT || 0, e.elite ? 0.5 : u.stun); }
          }
          let cur = { x: tx, y: ty };
          const hOff2 = (i & 1) ? 17 : -17;
          const pts = [[(P.x + hOff2) | 0, (P.y - 18) | 0], [tx | 0, (ty - 12) | 0]];
          for (let c = 0; c < u.chains; c++) {
            const nx = nearest(cur.x, cur.y, 195 * ar, hitS); if (!nx) break;
            hitS.add(nx); pts.push([nx.x | 0, (nx.y - 12) | 0]);
            hurt(P, nx, u.dmg * 0.48 * sc2, 0, 0, false, { ult: true });
            if (nx.alive) nx.shockT = 1.6;
            cur = nx;
          }
          // Extend purely visual chain arc across the screen without altering damage
          for (let vc = 0; vc < 2; vc++) {
            const vnx = nearest(cur.x, cur.y, 260 * ar, hitS);
            if (vnx) { hitS.add(vnx); pts.push([vnx.x | 0, (vnx.y - 12) | 0]); cur = vnx; }
            else {
              const va = rnd() * TAU, vd = 160 + rnd() * 140;
              pts.push([(cur.x + Math.cos(va) * vd) | 0, (cur.y + Math.sin(va) * vd * 0.66 - 12) | 0]);
              cur = { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] };
            }
          }
          if (pts.length > 1 && G.rings.length < 215) { G.rings.push({ k: 'vzap', pts, big: true, life: 0.26, max: 0.26 }); ev('vzb', ...pts.flat()); }
        });
      }
    } else if (P.chef === 'marco') {
      P.ultT = 2.2; P.ultMax = 2.2; P.ultKind = 'marco';
      const et = nearest(P.x, P.y, 520), dir = et ? (et.x >= P.x ? 1 : -1) : (P.face || 1);
      const bossHits = new Map();
      const perW = u.perWave + (s5 ? 1 : 0);
      for (let w = 0; w < u.waves; w++) {
        for (let j = 0; j < perW; j++) {
          sched(w * u.gap + j * 0.055, () => {
            if (!G || G.over || !P || P.down) return;
            const ar = (P.st.area || 1) * ultAreaMul(P), sc2 = sigLvlScale();
            const sx = P.x - dir * 560, sy = P.y + (j - (perW - 1) / 2) * (s5 ? 76 : 86) + (w - 1) * 26;
            const ang = dir > 0 ? 0.04 * (j - 2) : Math.PI - 0.04 * (j - 2);
            if (j === 0) { AU.play('cannon'); ev('s', 'cannon'); G.shake = Math.max(G.shake, 7.5); }
            addFx('fx_flame', sx, sy, 52, 168, 0.22, { rot: ang, col: '#ff6a1e', col2: '#ffd23e', mix: 0.24, blend: 'lighter', layer: 1, alpha: 0.9, ult: true });
            addFx('fx_blast', sx + Math.cos(ang) * 18, sy + Math.sin(ang) * 14, 34, 114, 0.24, { rot: ang, col: '#e63b5a', col2: '#ffd23e', mix: 0.3, blend: 'screen', layer: 1, ease: 1, alpha: 0.86, ult: true });
            for (let q = 0; q < 4; q++) part(sx + Math.cos(ang) * 20, sy + Math.sin(ang) * 16, Math.cos(ang) * (80 + rnd() * 90), (rnd() - 0.5) * 70 - 15, 0.38, q < 2 ? '#e4dfe8' : '#ffd23e', 7 + rnd() * 4, q >= 2 ? 1 : 0, q < 2 ? 3 : 1);
            if (j % 2 === 0) ev('c', sx | 0, sy | 0, +ang.toFixed(2), 0.28, 125);
            G.shots.push({ k: 'cball', ult: true, broadside: true, o: P, x: sx, y: sy, vx: Math.cos(ang) * u.speed, vy: Math.sin(ang) * u.speed, r: u.r * ar, splashR: u.splashR * ar, life: 1.42, hitDmg: u.hitDmg * sc2, dmg: u.blastDmg * sc2, repeatMul: u.repeatMul, bossHits, kb: 290, hit: new Set(), a: ang, evo: 1 });
          });
        }
      }
    }
  }
  function updateUltimate(P, dt) {
    if (P.ultT > 0) {
      P.ultT = Math.max(0, P.ultT - dt);
      const area = (P.st.area || 1) * ultAreaMul(P), sc = sigLvlScale();
      if (P.ultKind === 'rico') {
        const u = chefOf('rico').ult, R = u.r * area;
        P.ultA = (P.ultA || 0) + dt * 15; P.ultTk -= dt;
        for (const b of G.ebul) if ((b.x - P.x) ** 2 + (b.y - P.y) ** 2 < (R + 22) ** 2) { b.life = 0; part(b.x, b.y, 0, -35, 0.2, '#ffd23e', 5, 1); }
        if (P.ultTk <= 0) {
          P.ultTk = u.tick; srcW = null;
          if (rnd() < 0.45) addGMark('gouge', P.x + (rnd() - 0.5) * R * 0.7, P.y + 6 + (rnd() - 0.5) * R * 0.45, R * 0.58, P.ultA, '#ff5a4e', '#ffd23e', 1.1);
          for (let s = 0; s < 3; s++) {
            const sa = P.ultA + s * TAU / 3 + rnd() * 0.3;
            part(P.x + Math.cos(sa) * R * 0.92, P.y - 8 + Math.sin(sa) * R * 0.72, -Math.sin(sa) * 190, Math.cos(sa) * 140 - 20, 0.24, s % 2 ? '#ffd23e' : '#ff5a4e', 5.5 + rnd() * 3, 1, 1);
          }
          for (const e of near(P.x, P.y, R + 16, tmp)) {
            const a = Math.atan2(e.y - P.y, e.x - P.x);
            hurt(P, e, u.dmg * sc, Math.cos(a) * 185, Math.sin(a) * 185, false, { ult: true });
          }
        }
      } else if (P.ultKind === 'kenji') {
        const u = chefOf('kenji').ult;
        P.ultTk -= dt;
        if (P.ultTk <= 0) {
          P.ultTk = 0.14; srcW = null;
          for (let s = 0; s < 3; s++) {
            const sa = rnd() * TAU, d0 = 75 + rnd() * 255, cx0 = P.x + (rnd() - 0.5) * 440, cy0 = P.y + (rnd() - 0.5) * 290;
            if (G.slashes.length < 48) G.slashes.push({ x0: cx0 - Math.cos(sa) * d0, y0: cy0 - Math.sin(sa) * d0, x1: cx0 + Math.cos(sa) * d0, y1: cy0 + Math.sin(sa) * d0, w: 30, col: s % 2 ? 1 : 0, life: 0.17, max: 0.17 });
            addFx('fx_slash', cx0, cy0 - 8, d0 * 0.85, d0 * 1.9, 0.18, { rot: sa, flipY: s === 1, col: s % 2 ? '#ffd23e' : '#4cc9ff', col2: '#ffffff', mix: 0.54, blend: 'lighter', layer: 1, alpha: 0.9, ult: true });
            if (s === 0) addGMark('cut', cx0, cy0 + 8, d0 * 0.55, sa, '#4cc9ff', '#ffffff', 1.0);
          }
          addFx('fx_shadow', P.x + (rnd() - 0.5) * 180, P.y - 12 + (rnd() - 0.5) * 120, 48, 170, 0.2, { vrot: 13, col: '#4cc9ff', col2: '#ffffff', mix: 0.5, blend: 'lighter', layer: 1, alpha: 0.72, ult: true });
          let hits = 0;
          const kR = u.r * (pStars(P) >= 5 ? 1.2 : 1);
          for (const e of G.en) {
            if (!e.alive || (e.x - P.x) ** 2 + (e.y - P.y) ** 2 > kR * kR) continue;
            e.markT = Math.max(e.markT || 0, P.ultT + 0.25); e.markP = P;
            if (hits < 20) { hurt(P, e, u.tickDmg * sc, 0, 0, false, { ult: true }); hits++; }
          }
          AU.play('slash');
        }
        if (P.ultT <= 0) {
          P.ultKind = ''; srcW = null;
          kenjiFinaleFx(P.x, P.y); ev('uf', P.id, P.x | 0, P.y | 0);
          let fxN = 0;
          const kR = u.r * (pStars(P) >= 5 ? 1.2 : 1);
          for (const e of G.en.slice()) {
            if (!e.alive) continue;
            if ((e.markT > 0 && e.markP === P) || (e.x - P.x) ** 2 + (e.y - P.y) ** 2 <= kR * kR) {
              e.markT = 0;
              if (fxN++ < 24) {
                if (G.rings.length < 180) G.rings.push({ k: 'xslash', x: e.x, y: e.y - e.size * 0.35, r: Math.min(76, e.r * 2.1 + 18), life: 0.3, max: 0.3 });
                if (fxN <= 16) addFx('fx_impact', e.x, e.y - e.size * 0.35, 22, Math.min(112, e.r * 3 + 34), 0.24, { rot: fxN * 0.7, col: fxN % 2 ? '#4cc9ff' : '#ffd23e', col2: '#ffffff', mix: 0.42, blend: 'lighter', layer: 1, ease: 1, alpha: 0.94, ult: true });
              }
              hurt(P, e, u.finDmg * sc, 0, 0, true, { ult: true });
            }
          }
        }
      } else if (P.ultKind === 'blaze') {
        const u = chefOf('blaze').ult, len = u.len * area, hw = u.w * 0.5 * area;
        P.heat = 1; P.ultA = (P.ultA || 0) + dt * u.rotSpd; P.ultTk -= dt;
        for (let b = 0; b < u.beams; b++) {
          const ba = P.ultA + b * TAU / u.beams, ca = Math.cos(ba), sa = Math.sin(ba);
          for (const eb of G.ebul) {
            const dx = eb.x - P.x, dy = eb.y - (P.y - 10), al = dx * ca + dy * sa, off = Math.abs(-dx * sa + dy * ca);
            if (al > 0 && al < len && off < hw + eb.r + 8) { eb.life = 0; part(eb.x, eb.y, 0, -30, 0.2, '#ffd23e', 4.5, 1); }
          }
          if (rnd() < dt * 26) { const d0 = 40 + rnd() * (len - 40); part(P.x + ca * d0, P.y - 10 + sa * d0, -sa * 50, ca * 50 - 25, 0.24, rnd() < 0.5 ? '#ff4522' : '#ffd23e', 5 + rnd() * 3, 1); }
        }
        if (P.ultTk <= 0) {
          P.ultTk = u.tick; srcW = null;
          const hitTick = new Set();
          for (const e of near(P.x, P.y, len + 24, tmp)) {
            const dx = e.x - P.x, dy = e.y - (P.y - 10);
            for (let b = 0; b < u.beams; b++) {
              const ba = P.ultA + b * TAU / u.beams, ca = Math.cos(ba), sa = Math.sin(ba);
              const al = dx * ca + dy * sa, off = Math.abs(-dx * sa + dy * ca);
              if (al > -18 && al < len + e.r && off < hw + e.r && !hitTick.has(e)) {
                hitTick.add(e);
                hurt(P, e, u.dmg * sc, ca * 85, sa * 85, false, { ult: true });
                if (e.alive) ignite(P, e, u.burnDur, u.burnDmg * sc, null, 'ult');
                break;
              }
            }
          }
        }
      } else if (P.ultKind === 'viktor') {
        const u = chefOf('viktor').ult, R = u.r * area, pR = u.pullR * area;
        P.ultA = (P.ultA || 0) + dt * 8.6; P.ultTk -= dt;
        for (const eb of G.ebul) if ((eb.x - P.x) ** 2 + (eb.y - P.y) ** 2 < (R + 18) ** 2) { eb.life = 0; part(eb.x, eb.y, 0, -30, 0.2, '#6ef3ff', 4.5, 1); }
        if (P.ultTk <= 0) {
          P.ultTk = u.tick; srcW = null;
          for (const e of near(P.x, P.y, pR, tmp)) {
            const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy) || 1;
            if (!e.boss && d > 68) {
              const pull = e.elite ? 115 : 220;
              e.kx += (dx / d) * pull; e.ky += (dy / d) * pull;
            }
            if (d <= R + e.r) {
              const ta = Math.atan2(-dy, -dx) + 1.25;
              hurt(P, e, u.dmg * sc, Math.cos(ta) * 55, Math.sin(ta) * 55, false, { ult: true });
            }
          }
        }
      } else if (P.ultKind === 'sofia') {
        P.ultTk = (P.ultTk || 0) - dt; P.ultWv = (P.ultWv || 0) - dt;
        if (P.ultWv <= 0) { P.ultWv = 0.58; sofiaFrostWaveFx(P.x, P.y, 650 * area, 0.84); }
        if (P.ultTk <= 0) {
          P.ultTk = 0.2;
          const frz = G.en.filter((e) => e.alive && (e.freezeT || 0) > 0 && Math.abs(e.x - P.x) < 470 && Math.abs(e.y - P.y) < 270);
          for (let i = 0; i < 3; i++) {
            let bx, by;
            if (i === 0 && frz.length) { const fe = pick(frz); bx = fe.x + (rnd() - 0.5) * 32; by = fe.y + (rnd() - 0.5) * 24; }
            else {
              const sa = rnd() * TAU, sr = (95 + rnd() * 360) * area;
              bx = P.x + Math.cos(sa) * sr; by = P.y + Math.sin(sa) * sr * 0.68;
            }
            sofiaCrystalBurstFx(bx, by, 0.94 + rnd() * 0.24, ((i + ((G.t * 10) | 0)) & 1) === 1);
          }
        }
        if (P.ultT <= 0) { P.ultKind = ''; sofiaShatterFinaleFx(P.x, P.y); ev('sf', P.x | 0, P.y | 0); }
      } else if (P.ultKind === 'bruno') {
        P.ultTk = (P.ultTk || 0) - dt;
        if (P.ultTk <= 0) {
          P.ultTk = 0.55;
          addFx('fx_ring', P.x, P.y + 4, 80, 540 * area, 0.48, { col: '#c98a5a', col2: '#ff8a2e', mix: 0.68, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.36, ult: true });
          if (G.rings.length < 215) G.rings.push({ k: 'boulders', x: P.x, y: P.y, r: 360 * area, n: 6, seed: G.t * 13.7, life: 0.74, max: 0.74 });
        }
      } else if (P.ultKind === 'volt') {
        P.ultTk = (P.ultTk || 0) - dt;
        if (P.ultTk <= 0) {
          P.ultTk = 0.42;
          const ba = rnd() * TAU, br = (150 + rnd() * 260) * area;
          const bx = P.x + Math.cos(ba) * br, by = P.y + Math.sin(ba) * br * 0.64;
          skyBoltFx(bx, by, 72 * area, true);
          const hOff = (((G.t * 8) | 0) & 1) ? 17 : -17;
          const vpts = [[(P.x + hOff) | 0, (P.y - 18) | 0], [bx | 0, (by - 14) | 0]];
          const ne = nearest(bx, by, 210);
          if (ne) vpts.push([ne.x | 0, (ne.y - 12) | 0]);
          if (G.rings.length < 215) G.rings.push({ k: 'vzap', pts: vpts, big: false, life: 0.24, max: 0.24 });
        }
      } else if (P.ultKind === 'raven') {
        P.ultTk = (P.ultTk || 0) - dt;
        if (P.ultTk <= 0) {
          P.ultTk = 0.26;
          ravenStormTickFx(P.x, P.y, area);
        }
      }
      if (P.ultT <= 0) P.ultKind = '';
    }
    if (P.ult < 100) {
      const ucm = ultChargeMul(P);
      const tRate = (P.ultT > 0 ? 0.75 : 2.42) * ucm;
      const cGain = P.ultT > 0 ? 0 : Math.min(P.ultAcc || 0, 1.48 * ucm * dt);
      P.ultAcc = Math.max(0, (P.ultAcc || 0) - cGain);
      P.ult = Math.min(100, (P.ult || 0) + tRate * dt + cGain);
      if (P === G.p && P.ult === 100) eventHint('ult');
    }
    if (P.ult >= 100 && P.ultT <= 0) {
      const nxEv = G.stage.events[G.evIdx];
      const bossAt = nxEv && nxEv.type === 'boss' ? nxEv.t + (((G.si === 0 && (help() > 0 || (S.bossesTotal || 0) < 2)) || freshStage()) && nxEv.t < 150 ? 30 : 0) : -1;
      if (bossAt > G.t && bossAt - G.t <= 5 && !(G.boss && G.boss.alive) && P.hp > P.st.hp * 0.45) return;
      near(P.x, P.y, 380, tmp2);
      if (tmp2.length >= 3 || tmp2.some((e) => e.boss || e.elite || (e.x - P.x) ** 2 + (e.y - P.y) ** 2 < 190 * 190)) fireUltimate(P);
    }
  }
  function updateHeroWorld(dt) {
    for (let i = G.pendQ.length - 1; i >= 0; i--) {
      if (G.t >= G.pendQ[i].t) { const it = G.pendQ.splice(i, 1)[0]; it.fn(); }
    }
    // Sofia's Hyper Frosting orbiting crystal stars
    for (const P of G.players) {
      if (P.down || P.chef !== 'sofia' || P.rushT <= 0) continue;
      const tr = tlOf(P, 'sofia_rush'); if (tr < 2) continue;
      const nS = tr >= 3 ? 3 : 2, R = 88 * (P.st.area || 1), sc = sigLvlScale();
      P.starA = (P.starA || 0) + dt * 6.2; srcW = null;
      for (let i = 0; i < nS; i++) {
        const a = P.starA + i * TAU / nS, sx = P.x + Math.cos(a) * R, sy = P.y + Math.sin(a) * R * 0.78;
        for (const e of near(sx, sy, 26, tmp)) {
          const hk = 'hs' + P.id;
          if ((e[hk] || 0) < G.t) { e[hk] = G.t + 0.38; hurt(P, e, 4.2 * sc, Math.cos(a) * 90, Math.sin(a) * 90, false, { sig: true }); e.sugarT = Math.max(e.sugarT || 0, 1.2); }
        }
      }
    }
    // Rosa's Brick Ovens & Golden Feast Oven
    for (const t of G.turrets) {
      t.life -= dt; t.anim = (t.anim || 0) + dt;
      const P = t.o; if (!P || t.life <= 0) { if (t.life <= 0 && !t.gold && P && tlOf(P, 'rosa_ovens') >= 2) popOvenBlast(t); continue; }
      const area = P.st.area || 1, sc = sigLvlScale(), tH = tlOf(P, 'rosa_hearth'), tD = tlOf(P, 'rosa_dough');
      const nearRosa = !P.down && (P.x - t.x) ** 2 + (P.y - t.y) ** 2 <= (t.auraR || 185) ** 2;
      if (nearRosa && !t.gold && tH >= 3) P.hp = Math.min(P.st.hp, P.hp + 1.1 * dt);
      const rateM = !t.gold && nearRosa && tH >= 2 ? (tH >= 3 ? 1.2 : 1.12) : 1;
      t.cd -= dt * rateM;
      if (t.gold) {
        t.feastT = (t.feastT === undefined ? 0.36 : t.feastT) - dt;
        if (t.feastT <= 0) { t.feastT = 0.46; rosaFeastBurstFx(t.x, t.y, area, false); }
      }
      if (!t.gold && tH >= 1) {
        t.pulseT -= dt;
        if (t.pulseT <= 0) {
          t.pulseT = 1.35; srcW = null;
          const pR = [0, 110, 132, 152][tH] * area, pDmg = [0, 3.8, 4.8, 6.0][tH] * sc;
          if (G.rings.length < 180) G.rings.push({ k: 'wave', x: t.x, y: t.y, r: pR, life: 0.28, max: 0.28 });
          for (const e of near(t.x, t.y, pR, tmp)) hurt(P, e, pDmg, 0, 0, false, { sig: true });
        }
      }
      if (t.cd <= 0) {
        t.cd = t.fireCd;
        if (t.gold) {
          addFx('fx_gold', t.x, t.y - 24, 34, 185 * area, 0.26, { vrot: 3.5, col: '#ffd23e', col2: '#b57cff', mix: 0.56, blend: 'source-over', layer: 1, ease: 1, alpha: 0.52, ult: true });
        }
        const atk = chefOf('rosa').attack, nShots = t.gold ? 2 : [1, 1, 2, 2][tD], dM = !t.gold && tD >= 1 ? 1.15 : 1, used = new Set(), volley = new Set();
        for (let i = 0; i < nShots; i++) {
          const tgt = nearest(t.x, t.y, t.gold ? 440 : atk.range, used) || nearest(t.x, t.y, t.gold ? 440 : atk.range);
          if (!tgt) break;
          used.add(tgt); t.flash = 0.14;
          const a = Math.atan2(tgt.y - t.y, tgt.x - t.x) + (nShots > 1 ? (i - (nShots - 1) / 2) * 0.16 : 0);
          const spR = t.gold ? (t.splashR || 62 * area) : atk.splashR * [1, 1.18, 1.18, 1.28][tD] * area;
          G.shots.push({ k: 'dough', sig: !t.gold, ult: !!t.gold, o: P, x: t.x, y: t.y - 12, vx: Math.cos(a) * atk.speed, vy: Math.sin(a) * atk.speed, r: (t.gold ? 18 : atk.r) * area, splashR: spR, life: 0.78, dmg: t.gold ? (t.dmg || 9.0 * sc) : atk.dmg * dM * sc, multiMul: atk.multiMul, volley, bounce: !t.gold && tD >= 3 ? 1 : 0, hit: new Set(), a, evo: t.gold ? 1 : 0 });
        }
      }
      if (t.flash > 0) t.flash -= dt;
    }
    G.turrets = G.turrets.filter((t) => t.life > 0);
    // Rosa's Bread-Golems
    for (const g of G.golems) {
      g.life -= dt; if (g.life <= 0) continue;
      g.cd -= dt; if (g.punchT > 0) g.punchT -= dt;
      const P = g.o, tgt = nearest(g.x, g.y, 460);
      const tx = tgt ? tgt.x : P.x + Math.cos(G.t * 2 + g.ph) * 75, ty = tgt ? tgt.y : P.y + Math.sin(G.t * 2 + g.ph) * 55;
      const dx = tx - g.x, dy = ty - g.y, d = Math.hypot(dx, dy) || 1;
      if (d > 18) { g.x += dx / d * g.sp * dt; g.y += dy / d * g.sp * dt; g.ph += dt * 11; if (Math.abs(dx) > 4) g.face = dx > 0 ? 1 : -1; }
      if (tgt && d < g.slamR * 0.78 && g.cd <= 0) {
        g.cd = 0.72; g.punchT = 0.24; srcW = null;
        if (G.rings.length < 210) G.rings.push({ k: 'pop', x: g.x, y: g.y, r: g.slamR * 1.4, life: 0.24, max: 0.24, col: '#ffd23e' });
        addFx('fx_ring', g.x, g.y + 4, 32, g.slamR * 3.1, 0.32, { col: '#b57cff', col2: '#ffd23e', mix: 0.62, blend: 'source-over', layer: 0, flat: 0.66, alpha: 0.5, ult: true });
        addFx('fx_blast', g.x, g.y - 10, 32, g.slamR * 2.1, 0.28, { rot: (rnd() - 0.5) * 0.5, col: '#ffd23e', col2: '#b57cff', mix: 0.58, blend: 'source-over', layer: 0, flat: 0.72, ease: 1, alpha: 0.5, ult: true });
        addGMark('gold', g.x, g.y + 4, g.slamR * 1.2, rnd() * TAU, '#b57cff', '#ffd23e', 1.8);
        for (let i = 0; i < 8; i++) { const sa = i * TAU / 8 + rnd() * 0.2, sv = 105 + rnd() * 165; part(g.x, g.y - 10, Math.cos(sa) * sv, Math.sin(sa) * sv * 0.68 - 40, 0.34, i % 2 ? '#ffd23e' : '#b57cff', 5.5 + rnd() * 3.5, 0, 2, 210); }
        AU.play('slam');
        for (const e of near(g.x, g.y, g.slamR, tmp)) {
          const a = Math.atan2(e.y - g.y, e.x - g.x);
          hurt(P, e, g.dmg, Math.cos(a) * 210, Math.sin(a) * 210, false, { ult: true });
        }
      }
    }
    G.golems = G.golems.filter((g) => g.life > 0);
    // Mei's Dragon Wok sweeping dragons
    for (const dr of G.dragons) {
      dr.life -= dt; dr.x += dr.vx * dt; dr.y += dr.vy * dt; dr.poolT -= dt;
      if (dr.poolT <= 0) {
        dr.poolT = 0.14;
        addZone({ kind: 'dfire', o: dr.o, x: dr.x, y: dr.y, r: dr.poolR, life: dr.poolDur, max: dr.poolDur, tick: 0.2, period: 0.35, dmg: dr.poolDmg, src: 'ult' });
      }
      if (rnd() < dt * 45) part(dr.x + (rnd() - 0.5) * dr.r, dr.y + (rnd() - 0.5) * dr.r * 0.7, -dr.vx * 0.08, -40 - rnd() * 40, 0.34, rnd() < 0.5 ? '#ffd23e' : '#ff4b1e', 7 + rnd() * 5, 1);
      srcW = null;
      for (const e of near(dr.x, dr.y, dr.r, tmp)) {
        if (dr.hit.has(e)) continue; dr.hit.add(e);
        hurt(dr.o, e, dr.dmg, dr.vx * 0.2, dr.vy * 0.2, false, { ult: true });
        if (e.alive) ignite(dr.o, e, 2.4, dr.poolDmg * 0.7, null, 'ult');
      }
    }
    G.dragons = G.dragons.filter((dr) => dr.life > 0);
    // Omar's Skewer Rain falling skewers
    for (const r of G.rains) {
      if (r.stuck > 0) { r.stuck -= dt; continue; }
      r.h -= r.sp * dt;
      if (r.h <= 0) {
        r.h = 0; r.stuck = 0.44; srcW = null;
        skewerImpactFx(r.tx, r.ty, r.blastR);
        if (G.net && rnd() < 0.65) ev('f', r.tx | 0, r.ty | 0, r.blastR | 0);
        for (const e of near(r.tx, r.ty, r.blastR, tmp)) {
          const a = Math.atan2(e.y - r.ty, e.x - r.tx);
          hurt(r.o, e, r.dmg, Math.cos(a) * 160, Math.sin(a) * 160, false, { ult: true });
          if (e.alive) ignite(r.o, e, r.burnDur, r.burnDmg, null, 'ult');
        }
      }
    }
    G.rains = G.rains.filter((r) => r.h > 0 || r.stuck > 0);
    // Viktor's Butcher Hooks (outbound + crowd-dragging return)
    for (const h of G.hooks) {
      const P = h.o; if (!P || P.down) { h.done = true; continue; }
      srcW = null;
      if (h.phase === 'out') {
        if (h.tgt && h.tgt.alive) {
          const wa = Math.atan2(h.tgt.y - h.y, h.tgt.x - h.x), sp = Math.hypot(h.vx, h.vy);
          h.vx = Math.cos(wa) * sp; h.vy = Math.sin(wa) * sp; h.a = wa;
        }
        const stepD = Math.hypot(h.vx, h.vy) * dt;
        h.x += h.vx * dt; h.y += h.vy * dt; h.dist += stepD;
        let latched = null;
        if (h.tgt && h.tgt.alive && (h.tgt.x - h.x) ** 2 + (h.tgt.y - h.y) ** 2 <= (h.tgt.r + 28) ** 2) latched = h.tgt;
        for (const e of near(h.x, h.y, 26, tmp)) {
          if (!latched && (e === h.tgt || e.elite || e.boss || (!h.tgt && (e.hookedT || 0) <= 0))) { latched = e; break; }
          if (!h.hitOut.has(e)) { h.hitOut.add(e); hurt(P, e, h.dmg * 0.4, h.vx * 0.08, h.vy * 0.08, false, { sig: true }); }
        }
        if (!latched && h.dist >= h.maxD) latched = nearest(h.x, h.y, 58);
        if (latched && latched.alive) {
          grantViktorShield(P, latched.elite || latched.boss);
          addFx('fx_impact', latched.x, latched.y - 12, 20, 76, 0.18, { rot: h.a, col: '#6ef3ff', col2: '#ffffff', mix: 0.35, blend: 'lighter', layer: 1, ease: 1, alpha: 0.95 });
          hurt(P, latched, h.dmg, 0, 0, false, { sig: true });
          h.phase = 'drag';
          if (latched.alive && !latched.boss) { h.grabbed = latched; latched.hookedT = 0.7; }
          else if (latched.boss) {
            if (G.rings.length < 180) G.rings.push({ k: 'smash', x: latched.x, y: latched.y, a: h.a, r: h.slamR, life: 0.34, max: 0.34 });
            addFx('fx_ring', latched.x, latched.y, h.slamR * 0.4, h.slamR * 2.1, 0.28, { col: '#6ef3ff', col2: '#cfd9e6', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.65, alpha: 0.85 });
            for (const e2 of near(latched.x, latched.y, h.slamR, tmp3).slice()) if (e2 !== latched) hurt(P, e2, h.slamDmg, 0, 0, false, { sig: true });
          }
        } else if (h.dist >= h.maxD) h.phase = 'drag';
      } else {
        const stopX = P.x + Math.cos(h.a) * 46, stopY = P.y + Math.sin(h.a) * 34;
        const dx = stopX - h.x, dy = stopY - h.y, d = Math.hypot(dx, dy) || 1;
        const mv = Math.min(d, h.dragSpd * dt);
        h.x += (dx / d) * mv; h.y += (dy / d) * mv;
        const tSlam = tlOf(P, 'viktor_slam');
        if (h.grabbed && h.grabbed.alive) {
          h.grabbed.x = h.x; h.grabbed.y = h.y; h.grabbed.kx = 0; h.grabbed.ky = 0; h.grabbed.hookedT = 0.35;
          if (tSlam >= 2) {
            h.caltT -= dt;
            if (h.caltT <= 0) {
              h.caltT = 0.16;
              addZone({ kind: 'caltrop', o: P, x: h.x, y: h.y, r: 38 * (P.st.area || 1), life: 1.8, max: 1.8, tick: 0.22, period: 0.48, dmg: h.dragDmg * 0.22, src: 'sig' });
            }
          }
        }
        for (const e of near(h.x, h.y, h.dragW, tmp)) {
          if (e === h.grabbed || h.hitDrag.has(e)) continue;
          h.hitDrag.add(e);
          const la = Math.atan2(e.y - h.y, e.x - h.x);
          hurt(P, e, h.dragDmg, Math.cos(la) * h.kb, Math.sin(la) * h.kb, false, { sig: true });
        }
        if (d <= 20) {
          h.done = true;
          if (h.grabbed) {
            if (h.grabbed.alive) { h.grabbed.hookedT = 0.18; h.grabbed.stunT = Math.max(h.grabbed.stunT || 0, h.stun); }
            if (G.rings.length < 180) G.rings.push({ k: 'smash', x: h.x, y: h.y, a: h.a, r: h.slamR, life: 0.34, max: 0.34 });
            addFx('fx_ring', h.x, h.y, h.slamR * 0.4, h.slamR * 2.15, 0.3, { col: '#90a8c3', col2: '#6ef3ff', mix: 0.45, blend: 'lighter', layer: 0, flat: 0.65, alpha: 0.88 });
            addFx('fx_blast', h.x, h.y - 8, h.slamR * 0.45, h.slamR * 1.45, 0.24, { col: '#90a8c3', col2: '#e6f6ff', mix: 0.48, blend: 'screen', layer: 1, ease: 1, alpha: 0.8 });
            addGMark('crater', h.x, h.y + 4, h.slamR * 0.86, h.a, '#90a8c3', '#6ef3ff', 1.8);
            ev('b', h.x | 0, h.y | 0, h.slamR | 0); AU.play('slam');
            for (const e2 of near(h.x, h.y, h.slamR, tmp3).slice()) {
              const ea = Math.atan2(e2.y - h.y, e2.x - h.x);
              hurt(P, e2, h.slamDmg, Math.cos(ea) * 180, Math.sin(ea) * 180, false, { sig: true });
              if (e2.alive && !e2.boss) e2.stunT = Math.max(e2.stunT || 0, h.stun * 0.7);
              if (e2.alive && tSlam >= 2) ignite(P, e2, 2.4, h.slamDmg * 0.24, null, 'sig');
            }
          }
        }
      }
    }
    G.hooks = G.hooks.filter((h) => !h.done);
    // Zhao's spiraling outward Noodle Dragon
    for (const nd of G.ndragons) {
      nd.t += dt; nd.a += nd.rotSpd * dt;
      const P = nd.o; if (!P || P.down || nd.t >= nd.dur) { nd.done = true; continue; }
      const prog = clamp(nd.t / nd.dur, 0, 1), curR = nd.minR + (nd.maxR - nd.minR) * prog;
      nd.curR = curR; srcW = null;
      for (let s = 0; s < 10; s++) {
        const sr = Math.max(72, curR - s * 16), sa = nd.a - s * 0.38;
        const sx = P.x + Math.cos(sa) * sr, sy = P.y + Math.sin(sa) * sr * 0.8;
        if (s === 0 && rnd() < dt * 22) part(sx, sy, -Math.sin(sa) * 60, -35, 0.26, rnd() < 0.5 ? '#ffd23e' : '#fff6d0', 5, 1);
        for (const e of near(sx, sy, nd.bodyR * (s === 0 ? 1.1 : 0.86), tmp)) {
          if ((nd.hits.get(e) || 0) > G.t) continue;
          nd.hits.set(e, G.t + (e.boss ? 0.34 : 0.26));
          const ka = Math.atan2(e.y - P.y, e.x - P.x);
          hurt(P, e, nd.dmg, Math.cos(ka) * 230, Math.sin(ka) * 230, false, { ult: true });
        }
      }
    }
    G.ndragons = G.ndragons.filter((nd) => !nd.done);
    // Nika's Glacier standing ice pillars
    for (const pl of G.pillars) {
      pl.life -= dt; pl.tick -= dt; if (pl.flash > 0) pl.flash -= dt;
      for (const eb of G.ebul) if ((eb.x - pl.x) ** 2 + (eb.y - pl.y) ** 2 < (34 + eb.r) ** 2) eb.life = 0;
      if (pl.tick <= 0 && pl.life > 0) {
        pl.tick = 0.65; pl.flash = 0.14; srcW = null;
        if (G.rings.length < 180) G.rings.push({ k: 'freeze', x: pl.x, y: pl.y, r: pl.r, life: 0.28, max: 0.28 });
        addFx('fx_ring', pl.x, pl.y + 4, pl.r * 0.35, pl.r * 1.95, 0.28, { col: '#6ef3ff', col2: '#ffffff', mix: 0.42, blend: 'lighter', layer: 0, flat: 0.66, alpha: 0.78 });
        for (const e of near(pl.x, pl.y, pl.r, tmp)) {
          hurt(pl.o, e, pl.pulseDmg, 0, 0, false, { ult: true });
          if (e.alive) e.freezeT = Math.max(e.freezeT || 0, e.boss ? 0.55 : 1.1);
        }
      }
      if (pl.life <= 0 && pl.o) {
        srcW = null;
        if (G.rings.length < 180) G.rings.push({ k: 'pop', x: pl.x, y: pl.y - 14, r: pl.r, life: 0.24, max: 0.24, col: '#6ef3ff' });
        addFx('fx_sugar', pl.x, pl.y - 14, 24, pl.r * 1.85, 0.3, { vrot: 4, col: '#6ef3ff', col2: '#ffffff', mix: 0.38, blend: 'lighter', layer: 1, ease: 1, alpha: 0.9 });
        addFx('fx_ice', pl.x, pl.y + 6, pl.r * 1.2, pl.r * 0.4, 0.24, { col: '#6ef3ff', col2: '#ffffff', mix: 0.3, blend: 'lighter', layer: 1, alpha: 0.85 });
        AU.play('shatter');
        for (const e of near(pl.x, pl.y, pl.r, tmp)) hurt(pl.o, e, pl.endDmg, 0, 0, false, { ult: true });
      }
    }
    G.pillars = G.pillars.filter((pl) => pl.life > 0);
    // Captain Marco's Powder Barrel Bombs
    for (const b of G.barrels) {
      if (b.dead) continue;
      b.life -= dt; b.arm -= dt;
      if (rnd() < dt * 20) part(b.x + 4, b.y - 22, (rnd() - 0.5) * 45, -45 - rnd() * 35, 0.24, rnd() < 0.5 ? '#ffd23e' : '#ff5a1e', 4, 1);
      if (b.life <= 0 || (b.arm <= 0 && near(b.x, b.y, 44, tmp).length >= 1)) detonateBarrel(b, 1);
    }
    G.barrels = G.barrels.filter((b) => !b.dead);
    // Persistent hero zones: Linh's Giant Pho Pot & Star Anise pools, Mei/Omar/Blaze fire pools, Bruno's cracked ground, Raven vortex, Viktor caltrops, Nika frost, Volt static orbs
    for (const z of G.zones) {
      z.life -= dt; z.tick -= dt;
      if (z.kind === 'dfire' && rnd() < dt * 14) part(z.x + (rnd() - 0.5) * z.r * 1.2, z.y + (rnd() - 0.5) * z.r * 0.7, 0, -45, 0.32, rnd() < 0.5 ? '#ff7a1e' : '#ffd23e', 4.5, 1);
      if ((z.kind === 'bpool' || z.kind === 'pot') && rnd() < dt * (z.kind === 'pot' ? 24 : 11)) part(z.x + (rnd() - 0.5) * z.r * 1.1, z.y + (rnd() - 0.5) * z.r * 0.6, 0, -38, 0.38, rnd() < 0.5 ? '#3dd9a0' : '#fff5c8', z.kind === 'pot' ? 6 : 4, 1);
      if (z.kind === 'vortex' && rnd() < dt * 16) part(z.x + (rnd() - 0.5) * z.r, z.y + (rnd() - 0.5) * z.r * 0.6, 0, -28, 0.25, '#b57cff', 4, 1);
      if (z.kind === 'sorb' && rnd() < dt * 18) part(z.x + (rnd() - 0.5) * z.r * 0.9, z.y + (rnd() - 0.5) * z.r * 0.6, (rnd() - 0.5) * 50, -30, 0.22, rnd() < 0.5 ? '#ffe033' : '#6ef3ff', 4, 1);
      if (z.tick <= 0) {
        z.tick = z.period || 0.4; srcW = null;
        const opt = z.src === 'ult' ? { ult: true, dot: z.kind === 'dfire' } : { sig: true, dot: z.kind === 'dfire' };
        if (z.kind === 'pot') {
          if (G.rings.length < 180) G.rings.push({ k: 'bheal', x: z.x, y: z.y, r: z.r, life: 0.38, max: 0.38, spice: 1 });
          addFx('fx_splash', z.x, z.y + 4, z.r * 0.45, z.r * 2.05, 0.38, { vrot: 1.2, col: '#3dd9a0', col2: '#ffd23e', mix: 0.42, blend: 'screen', layer: 0, flat: 0.68, alpha: 0.82, ult: true });
          AU.play('splash');
          for (const Q2 of G.players) if (!Q2.down && (Q2.x - z.x) ** 2 + (Q2.y - z.y) ** 2 <= (z.r + 80) ** 2) Q2.hp = Math.min(Q2.st.hp, Q2.hp + Q2.st.hp * (z.healPct || 0.035));
        }
        for (const e of near(z.x, z.y, z.r, tmp)) {
          if (z.dmg > 0) hurt(z.o, e, z.dmg, 0, 0, false, opt);
          if (!e.alive) continue;
          if (z.kind === 'bpool' || z.kind === 'pot' || z.kind === 'crack' || z.kind === 'caltrop') e.slow = Math.max(e.slow, 0.55);
          if (z.kind === 'frost') { e.slow = Math.max(e.slow, 0.75); if (!e.boss) e.freezeT = Math.max(e.freezeT || 0, 0.7); }
          if (z.kind === 'sorb') e.shockT = 1.4;
          if (z.kind === 'vortex' && !e.boss) { e.kx += (z.x - e.x) * 1.4; e.ky += (z.y - e.y) * 1.4; }
        }
      }
    }
    G.zones = G.zones.filter((z) => z.life > 0);
    for (const sl of G.slashes) sl.life -= dt;
    G.slashes = G.slashes.filter((sl) => sl.life > 0);
  }

  // ================= enemies =================
  const ETYPES = Object.keys(D.ENEMIES);
  function spawn(type, x, y, opt) {
    const d = D.ENEMIES[type], n = G.n, tt = Math.min(G.t, 330) + Math.max(0, G.t - 330) * 2.5, scale = (1 + tt / (G.si === 0 ? 205 : 165) + Math.max(0, tt - 200) / 140) * (1 + 0.35 * (n - 1));
    const h = help(), sh = freshStage() ? G.sh : 0, ast = Math.max(h, sh), vet = veteran();
    const mobMod = !d.boss ? (h > 0 ? 1 - 0.28 * h : sh > 0 ? (G.t < 140 ? 1 - 0.45 * sh : 1 - 0.3 * sh) : G.n === 1 && !G.comeback && G.si === 0 && (G.runIdx || 0) > 5 && S.cleared.includes(G.stage.id) ? 1 + 0.14 * Math.min(1, G.t / 150) : 1) : 1;
    const e = { id: (G.nextId = (G.nextId + 1) & 0x7fff), type, ti: ETYPES.indexOf(type), d, x, y, hp: d.hp * (vet ? 1.08 : 1) * mobMod * (d.boss ? G.stage.bossHp * (1 + 0.55 * (n - 1)) * (G.endlessLoop ? 1 + G.endlessLoop * 0.8 : 1) : G.stage.hp * scale), r: d.r, sp: d.sp * (0.9 + rnd() * 0.2) * (vet && !d.boss ? 1.05 : 1), dmg: d.dmg * G.stage.dmg * (1 + G.t / 520) * (vet && !d.boss ? 1.08 : 1), kx: 0, ky: 0, flash: 0, alive: true, slow: 0, burnT: 0, stunT: 0, sugarT: 0, ph: rnd() * TAU, face: -1, size: d.s };
    if (opt && opt.elite) { e.elite = true; e.hp *= G.t < 60 ? 3.8 : 5.5; e.r *= 1.6; e.size *= 1.6; e.dmg *= 1.5; e.sp *= 1.26; }
    if (d.boss) { e.boss = true; e.cd = 3; e.mode = 'walk'; e.vx = 0; e.vy = 0; G.boss = e; e.born = G.t; }
    if (h > 0 && (e.boss || e.elite)) { e.hp *= 1 - (e.boss && !d.final ? 0.55 : 0.38) * h; e.dmg *= 1 - (e.boss ? 0.55 : 0.45) * h; e.sp *= e.boss ? 1 - 0.22 * h : 1; }
    if (sh > 0 && (e.boss || e.elite)) { e.hp *= 1 - (e.boss && !d.final ? 0.45 : 0.32) * sh; e.dmg *= Math.max(0.4, 1 - (e.boss && !d.final ? 0.65 : 0.35) * sh); if (e.boss) e.sp *= 1 - 0.16 * sh; }
    if (d.boss && !d.final && !G.endlessLoop) e.measure = { t0: G.t, dmg: 0, base: e.hp, mul: 26 - 12 * ast, lo: ast > 0 ? 0.52 : 0.65, hi: ast > 0 ? 1.9 : 3.2 }; // mid bosses are tuned to last about half a minute (gentler on early runs)
    if (d.final) e.measure = { t0: G.t, dmg: 0, base: e.hp, mul: 52 - 20 * ast, lo: ast > 0 ? 0.7 : 0.9, hi: ast > 0 ? 1.45 : S.cleared.includes(G.stage.id) ? 1.6 : 1.8 }; // final fight tuned to ~32-52 s: see hurt()
    e.maxhp = e.hp; G.en.push(e); return e;
  }
  function edgePoint() { const P = pick(alive()) || G.p, a = rnd() * TAU, R = spawnR(); return [P.x + Math.cos(a) * R, P.y + Math.sin(a) * R]; }
  function updateSpawns(dt) {
    const WV = G.stage.waves; let wv = WV[0]; for (const w of WV) if (G.t >= w.t) wv = w;
    const cap = (innerWidth < 900 ? 320 : 420) + 60 * (G.n - 1), ast = Math.max(help(), freshStage() ? G.sh : 0);
    G.spawnAcc += dt * (ast > 0 ? thin() : rush() ? 1.5 : 1) * wv.rate * (1 + G.si * 0.01) * (1 + 0.45 * (G.n - 1)) * (G.boss && G.boss.alive ? 0.35 : 1) * (G.t > D.RUN_TIME ? 1 + (G.t - D.RUN_TIME) / 150 : 1);
    while (G.spawnAcc >= 1) { G.spawnAcc -= 1; if (G.en.length < cap) { const [x, y] = edgePoint(); spawn(pick(wv.pool), x, y); } }
    const e = G.stage.events[G.evIdx];
    if (e && G.t >= e.t + (((G.si === 0 && (help() > 0 || (S.bossesTotal || 0) < 2)) || freshStage()) && e.type === 'boss' && e.t < 150 ? 30 : 0)) {
      G.evIdx++; const P = pick(alive()) || G.p;
      if ((e.type === 'swarm' || e.type === 'ring' || e.type === 'surge') && G.boss && G.boss.alive) return; // never stack a crowd event on top of a boss
      if (e.type === 'swarm') { banner(e.text, '#ff5a4e'); const a0 = rnd() * TAU; for (let i = 0; i < e.n * (1 + 0.5 * (G.n - 1)) * (1 - 0.5 * ast); i++) { const a = a0 + (rnd() - 0.5) * 0.8, R = spawnR() - 20 + rnd() * 120; spawn(e.what, P.x + Math.cos(a) * R, P.y + Math.sin(a) * R); } }
      if (e.type === 'ring') { banner(e.text, '#ff5a4e'); const R = Math.min(W, H) / ZOOM / 2 + 40; const rn = Math.round(e.n * (1 - 0.4 * ast)); for (let i = 0; i < rn; i++) { const a = i * TAU / rn; spawn(e.what, P.x + Math.cos(a) * R, P.y + Math.sin(a) * R); } }
      if (e.type === 'surge') surge(e.text);
      if (e.type === 'elite') { for (let i = 0; i < Math.ceil(G.n / 2); i++) { const [x, y] = edgePoint(); spawn(e.what, x, y, { elite: true }); } banner('ELITE SNACK! (drops a chest)', '#ffb400'); }
      if (e.type === 'boss') { for (const P2 of alive()) G.drops.push({ k: 'chicken', x: P2.x + 42, y: P2.y - 20 }); const [x, y] = edgePoint(); const b = spawn(e.what, x, y); banner((b.d.final ? 'FINAL BOSS: ' : 'BOSS: ') + b.d.name.toUpperCase(), '#ff3b6e', 2.6); sfx('boss'); G.shake = 10; if (AU.setTrack) AU.setTrack(b.d.final ? 'final' : 'boss'); }
    }
  }
  function updateEnemies(dt) {
    const farR = spawnR() + 200;
    for (const e of G.en) {
      if (!e.alive) continue;
      const P = nearestPlayer(e.x, e.y); let dx = P.x - e.x, dy = P.y - e.y; const d = Math.hypot(dx, dy) || 1;
      if (P.veilT > 0) { const va = Math.atan2(dy, dx) + Math.sin(G.t * 3.1 + e.id) * 1.1; dx = Math.cos(va) * d; dy = Math.sin(va) * d; }
      if (e.hookedT > 0) e.hookedT -= dt;
      if (e.shockT > 0) e.shockT -= dt;
      if (e.burnT > 0) {
        e.burnT -= dt; e.burnTk = (e.burnTk || 0) - dt;
        if (e.burnP && e.burnP.chef === 'blaze' && tlOf(e.burnP, 'blaze_napalm') >= 2) e.slow = Math.max(e.slow, 0.45);
        if (e.burnTk <= 0) { e.burnTk = 0.4; srcW = e.burnW || null; hurt(e.burnP || P, e, e.burnDmg || 2, 0, 0, false, { dot: true, src: e.burnSrc || 'sig' }); if (!e.alive) continue; }
      }
      if (e.sugarT > 0) e.sugarT -= dt;
      if (e.markT > 0) e.markT -= dt;
      if (e.freezeT > 0) {
        e.freezeT -= dt;
        if (e.freezeT <= 0 && e.shatterDmg > 0) {
          const sd = e.shatterDmg, sp2 = e.shatterP || P; e.shatterDmg = 0; e.shatterP = null; srcW = null;
          if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y - 10, r: e.boss ? 105 : 58, life: 0.24, max: 0.24, col: '#6ef3ff' });
          AU.play('shatter');
          if ((G.shatFxT || 0) < G.t || e.boss || e.elite) {
            G.shatFxT = G.t + 0.055;
            const sr = e.boss ? 168 : e.elite ? 118 : 84;
            addFx('fx_sugar', e.x, e.y - 10, 20, sr, 0.26, { vrot: 4.2, col: '#6ef3ff', col2: '#ff7ad9', mix: 0.66, blend: 'source-over', layer: 1, ease: 1, alpha: 0.54, ult: true });
            for (let i = 0; i < 5; i++) { const sa = i * TAU / 5 + rnd() * 0.3, sv = 100 + rnd() * 145; part(e.x, e.y - 10, Math.cos(sa) * sv, Math.sin(sa) * sv - 30, 0.32, i % 2 ? '#6ef3ff' : '#ff7ad9', 5 + rnd() * 3, 0, 2, 180); }
            if (G.net) ev('sp', e.x | 0, e.y | 0, (e.boss ? 112 : 76) | 0);
          }
          if (e.boss) triggerFlash('#6ef3ff', 0.07, 0.09);
          triggerHitStop(0.036);
          hurt(sp2, e, sd, 0, 0, false, { ult: true });
          if (!e.alive) continue;
        }
      }
      if (!e.boss && d > farR) { const a = Math.atan2(P.my, P.mx) + (rnd() - 0.5) * 1.6, R = farR - 200; e.x = P.x + Math.cos(a) * R; e.y = P.y + Math.sin(a) * R; continue; }
      const frozen = !e.boss && (e.freezeT || 0) > 0;
      const stunned = frozen || (!e.boss && e.stunT > 0); if (e.stunT > 0) e.stunT -= dt;
      const sp = stunned ? 0 : e.sp * (e.boss && (e.freezeT || 0) > 0 ? 0.3 : e.slow > 0 ? 0.55 : 1) * (G.surgeT > 0 && G.surgeK === 'candy' ? 1.45 : 1); e.slow -= dt;
      let vx = dx / d * sp, vy = dy / d * sp;
      if (e.boss && bossAI(e, dt, dx / d, dy / d)) { vx = e.vx; vy = e.vy; }
      const a = grid.get(gk(e.x, e.y));
      if (a && a.length > 1 && !e.d.fly) { let n = 0; for (let i = 0; i < a.length && n < 6; i++) { const o = a[i]; if (o === e) continue; const ox = e.x - o.x, oy = e.y - o.y, dd = ox * ox + oy * oy, rr = (e.r + o.r) * 0.9; if (dd < rr * rr && dd > 0.01) { const l = Math.sqrt(dd), push = (rr - l) * 6; vx += ox / l * push; vy += oy / l * push; n++; } } }
      e.x += (vx + e.kx) * dt; e.y += (vy + e.ky) * dt; e.kx *= Math.max(0, 1 - dt * 9); e.ky *= Math.max(0, 1 - dt * 9);
      if (Math.abs(vx) > 5) e.face = vx > 0 ? 1 : -1; if (!stunned) e.ph += dt * (6 + sp / 30); if (e.flash > 0) e.flash -= dt; if (e.hitT > 0) e.hitT -= dt;
      if ((e.boss || e.elite) && e.maxhp > 0) {
        const hk = clamp(e.hp / e.maxhp, 0, 1);
        if (e.hpLag === undefined || hk > e.hpLag) e.hpLag = hk;
        else if (e.flash <= 0 && e.hpLag > hk) e.hpLag = Math.max(hk, e.hpLag - dt * (0.45 + (e.hpLag - hk) * 2.4));
      }
      if ((e.hookedT || 0) <= 0) for (const Q2 of G.players) { if (Q2.down || Q2.inv > 0 || Q2.veilT > 0) continue; const rr = e.r + 16; if ((Q2.x - e.x) ** 2 + (Q2.y - e.y) ** 2 < rr * rr) damagePlayer(Q2, e.dmg, e.d.name || (e.elite ? 'Elite ' : '') + e.type.charAt(0).toUpperCase() + e.type.slice(1)); }
    }
    G.en = G.en.filter((e) => e.alive);
    for (const b of G.ebul) { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; for (const P of G.players) if (!P.down && !(P.veilT > 0) && (b.x - P.x) ** 2 + (b.y - P.y) ** 2 < (b.r + 14) ** 2) { b.life = 0; if (P.inv <= 0) damagePlayer(P, b.dmg, 'Boss bullets'); } }
    G.ebul = G.ebul.filter((b) => b.life > 0);
  }
  function bossAI(e, dt, nx, ny) {
    e.cd -= dt; bossSkill(e, dt);
    if (e.d.final && !e.p2 && e.hp < e.maxhp * 0.5) { e.p2 = true; e.sp *= 1.25; banner(e.d.name.toUpperCase() + ' IS ENRAGED!', '#ff3b6e', 2); sfx('boss'); G.shake = 14; ev('b', e.x | 0, e.y | 0, 220); boom(e.x, e.y, 220, 30); }
    if (e.p2) { e.sp2 = (e.sp2 || 0) - dt; if (e.sp2 <= 0) { e.sp2 = 0.16; e.spA = (e.spA || 0) + 0.38; for (let k = 0; k < 2; k++) { const a = e.spA + k * Math.PI; G.ebul.push({ x: e.x, y: e.y, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, r: 10, dmg: e.dmg * 0.45, life: 4 }); } } }
    const ast = Math.max(help(), freshStage() ? G.sh : 0);
    if (e.mode === 'dash') { e.dt -= dt; if (e.dt <= 0) e.mode = 'walk'; if (rnd() < 0.6) part(e.x, e.y + 30, (rnd() - 0.5) * 60, -20, 0.4, '#ffffff55', 10, 0); return true; }
    if (e.mode === 'wind') { e.dt -= dt; e.vx = 0; e.vy = 0; if (e.dt <= 0) { const dm = 5.5 - 0.8 * ast; e.mode = 'dash'; e.dt = 0.7; e.vx = nx * e.sp * dm; e.vy = ny * e.sp * dm; } return true; }
    if (e.cd <= 0) {
      const t = e.d.ai;
      if (t === 'dash' || (t === 'both' && rnd() < 0.4)) { e.mode = 'wind'; e.dt = 1.0 + 0.25 * ast; e.cd = 3.6 + 0.9 * ast; e.vx = 0; e.vy = 0; eventHint('danger'); if (e.boss) sfx('warn'); return true; }
      if (t === 'ring' || t === 'both') {
        e.cd = (t === 'both' ? 2.6 : 3) + 0.5 * ast; const n = t === 'both' ? 16 : 12, o = rnd();
        for (let i = 0; i < n; i++) { const a = o + i * TAU / n; G.ebul.push({ x: e.x, y: e.y, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, r: 11, dmg: e.dmg * 0.6, life: 4 }); }
        if (t === 'both') for (let i = 0; i < 6; i++) spawn(e.d.minion || 'cupcake', e.x + (rnd() - 0.5) * 120, e.y + (rnd() - 0.5) * 120);
        AU.play('shoot');
      }
    }
    return false;
  }
  function damagePlayer(P, dmg, src) {
    if (P.veilT > 0) return;
    P.lastHit = src || P.lastHit;
    const h = help(), sh = freshStage() ? G.sh : 0;
    const arm = P.st.armor + hearthArmor(P);
    const uDr = (P.chef === 'bruno' && P.ultT > 0 ? 1 - ((chefOf('bruno').ult && chefOf('bruno').ult.dr) || 0.6) : 1)
      * (P.chef === 'viktor' && P.ultT > 0 ? 1 - ((chefOf('viktor').ult && chefOf('viktor').ult.dr) || 0.5) : 1)
      * (P.chef === 'zhao' && (P.kickGuardT || 0) > 0 ? 0.75 : 1);
    let d = Math.max(1, dmg - arm) * uDr * (h > 0 ? 1 - 0.48 * h : sh > 0 ? Math.max(0.35, 1 - 0.75 * sh) : 1); // gentle help in the first runs and first tries of a stage
    if ((P.shield || 0) > 0) {
      if (P.chef === 'viktor' && tlOf(P, 'viktor_plate') >= 2 && (P.thornCd || 0) <= 0) {
        P.thornCd = 0.55; srcW = null;
        const tr = 116 * (P.st.area || 1), td = 7.5 * sigLvlScale();
        for (const e of near(P.x, P.y, tr, tmp3).slice()) hurt(P, e, td, 0, 0, false, { sig: true });
      }
      const abs = Math.min(P.shield, d);
      P.shield -= abs; d -= abs;
      if (d <= 0.05) {
        P.inv = 0.32;
        if (G.rings.length < 180) G.rings.push({ k: 'pop', x: P.x, y: P.y - 12, r: 44, life: 0.16, max: 0.16, col: '#6ef3ff' });
        if (P === G.p) AU.play('hit');
        return;
      }
    }
    P.hp -= d; P.inv = 0.58 + 0.22 * Math.max(h, sh * 0.8); P.hurt = 0.25;
    if (P.chef === 'bruno' && tlOf(P, 'bruno_iron') >= 3 && (P.counterCd || 0) <= 0 && P.hp > 0) {
      P.counterCd = 2.0; srcW = null;
      const atk = chefOf('bruno').attack, R = atk.r * (P.st.area || 1) * 1.15;
      doBrunoSlam(P, P.x, P.y, 0, R, atk.dmg * sigLvlScale(), 1.2, true, false);
    }
    if (P === G.p) { G.shake = Math.max(G.shake, 6); AU.play('hurt'); G.hurtFlash = 0.25; }
    if (P.hp <= 0) {
      if (P.revive > 0) { P.revive--; P.hp = P.st.hp * 0.6; P.inv = 2; nuke(P); txt(P.x, P.y - 70, 'SECOND HELPING!', '#4cff8a'); }
      else if (G.n === 1 && !G.adRev && canWatchAd() && !BOT) { G.adRev = true; P.hp = 1; askRevive(P); }
      else { P.down = true; P.hp = 0; P.revT = 0; P.downT = 0; if (alive().length) sfx('lose'); if (!alive().length) endRun(false); else txt(P.x, P.y - 70, 'DOWN! Stand close to revive', '#ff6b7a'); }
    }
  }
  // ---------- stage rules: ice, candy, fire, tide, drop, fog, wind, roll, spore, bolt ----------
  const HZK = ['ice', 'candy', 'fire', 'tide', 'drop', 'fog', 'wind', 'roll', 'spore', 'bolt'];
  function addHaz(kind, x, y, r, life, warn, ex) {
    if (G.haz.length > 64) G.haz.shift();
    const w = warn || 0, h = { kind, x, y, r, life, max: life, warn: w, wmax: w, tick: 0 };
    if (ex) Object.assign(h, ex);
    G.haz.push(h);
    if (w > 0) { eventHint('danger'); sfx('warn'); }
    return h;
  }
  function hazards(dt) {
    for (const P of G.players) { P.slowF = 1; P.pullX = 0; P.pullY = 0; }
    const rule = BOT && Q.has('norule') ? null : G.stage.rule; if (!rule) return;
    const stId = G.stage.id, bossOn = G.boss && G.boss.alive, sh = freshStage() ? G.sh : 0, hm = 1 + 0.35 * sh; G.hzT -= dt;
    if (G.hzT <= 0) {
      const P = pick(alive()) || G.p, near2 = (d) => { const a = rnd() * TAU, r = 160 + rnd() * d; return [P.x + Math.cos(a) * r, P.y + Math.sin(a) * r]; };
      if (rule === 'ice') { G.hzT = (bossOn ? 5 : 10) * hm; for (let i = 0; i < (bossOn ? 4 : 2); i++) { const [x, y] = near2(260); addHaz('ice', x, y, 65 + rnd() * 25, 7); } }
      if (rule === 'candy') { G.hzT = (bossOn ? 4 : 12) * hm; if (bossOn) for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + rnd(); addHaz('candy', P.x + Math.cos(a) * 140, P.y + Math.sin(a) * 140, 50, 6); } }
      if (rule === 'fire') { G.hzT = (bossOn ? 4 : 7) * hm; for (let i = 0; i < (bossOn ? 4 : 2); i++) { const [x, y] = i === 0 ? [P.x + P.mx * 40, P.y + P.my * 40] : near2(220); addHaz('fire', x, y, 58, 0.9, 1.3 + 0.35 * sh); } }
      if (rule === 'tide') { G.hzT = (bossOn ? 4.8 : 8.5) * hm; for (let i = 0; i < (bossOn ? 4 : 2); i++) { const [x, y] = near2(250); addHaz('tide', x, y, 76 + rnd() * 22, 8); } }
      if (rule === 'drop') { G.hzT = (bossOn ? 3.8 : 6.2) * hm; const n = bossOn ? 4 : 3, w = 1.4 + 0.4 * sh; for (let i = 0; i < n; i++) { const [x, y] = i === 0 ? [P.x + P.mx * 36, P.y + P.my * 36] : near2(230); addHaz('drop', x, y, 56, 0.45, w + i * 0.14); } }
      if (rule === 'bolt') { G.hzT = (bossOn ? 3.8 : 6.0) * hm; const n = bossOn ? 4 : 3, w = 1.35 + 0.4 * sh; for (let i = 0; i < n; i++) { const [x, y] = i === 0 ? [P.x + P.mx * 36, P.y + P.my * 36] : near2(235); addHaz('bolt', x, y, 54, 0.42, w + i * 0.14); } }
      if (rule === 'fog') {
        G.hzT = (bossOn ? 9.5 : 12.0) * hm; const n = bossOn ? 3 : 2, dur = 4.6 * (1 - 0.18 * sh), w = 1.15 + 0.3 * sh, dir = (G.fogFlip = -(G.fogFlip || 1));
        for (let i = 0; i < n; i++) addHaz('fog', P.x - dir * (160 + i * 90), P.y + (i - (n - 1) / 2) * 180 + (rnd() - 0.5) * 70, 300 + ((rnd() * 50) | 0), dur, w, { vx: dir * (54 + i * 8), vy: (rnd() - 0.5) * 18 });
      }
      if (rule === 'wind') { G.hzT = (bossOn ? 7.6 : 10.4) * hm; const dir = (G.windFlip = -(G.windFlip || 1)); addHaz('wind', P.x, P.y, dir > 0 ? 220 : 180, 3.2 * (1 - 0.15 * sh), 1.35 + 0.35 * sh); }
      if (rule === 'roll') {
        G.hzT = (bossOn ? 4.6 : 6.8) * hm; const n = bossOn ? 3 : 2, w = 1.4 + 0.4 * sh, baseY = P.y + P.my * 28 + (rnd() - 0.5) * 40;
        for (let i = 0; i < n; i++) { const dir = ((i + (G.rollN = (G.rollN || 0) + 1)) % 2) ? 1 : -1; addHaz('roll', P.x, baseY + (i - (n - 1) / 2) * 148, dir > 0 ? 48 : 49, 2.4, w + i * 0.28); }
      }
      if (rule === 'spore') { G.hzT = (bossOn ? 4.8 : 7.4) * hm; const n = bossOn ? 4 : 3, w = 1.6 + 0.4 * sh; for (let i = 0; i < n; i++) { const [x, y] = i === 0 ? [P.x + P.mx * 32, P.y + P.my * 32] : near2(240); addHaz('spore', x, y, 66, 4.2, w + i * 0.16); } }
    }
    let windVx = 0;
    for (const h of G.haz) {
      if (h.kind === 'fog' && (h.vx || h.vy)) { h.x += (h.vx || 0) * dt; h.y += (h.vy || 0) * dt; }
      if (h.warn > 0) {
        if (h.kind === 'wind' && rnd() < dt * 9) {
          const dir = h.r >= 200 ? 1 : -1, col = stId === 'garden' ? '#9effc8' : '#ffd27d';
          part(G.cam.x - dir * 480 + (rnd() - 0.5) * 180, G.cam.y + (rnd() - 0.5) * 520, dir * 320, (rnd() - 0.5) * 20, 0.45, col, 3.2, 1);
        }
        h.warn -= dt;
        if (h.warn <= 0) {
          h.warn = 0;
          if (h.kind === 'drop') {
            sfx('boom'); G.shake = Math.max(G.shake, 4);
            for (let i = 0; i < 12; i++) { const a = rnd() * TAU, v = 60 + rnd() * 150; part(h.x, h.y - 6, Math.cos(a) * v, Math.sin(a) * v * 0.7 - 25, 0.42, i % 3 === 0 ? '#fff8e8' : i % 3 === 1 ? '#7a4522' : '#c98a5a', 5 + rnd() * 4, 0); }
            for (const P of G.players) {
              if (P.down || P.inv > 0) continue;
              const dx = (P.x - h.x) / h.r, dy = (P.y - h.y) / (h.r * 0.65);
              if (dx * dx + dy * dy <= 1) { damagePlayer(P, 10 * G.stage.dmg, 'Falling coconut'); if (G.over || G.paused === 'revive') return; }
            }
          } else if (h.kind === 'bolt') {
            sfx('boom'); G.shake = Math.max(G.shake, 4.5);
            for (let i = 0; i < 14; i++) { const a = rnd() * TAU, v = 80 + rnd() * 190; part(h.x, h.y - 6, Math.cos(a) * v, Math.sin(a) * v * 0.7 - 30, 0.36, i % 3 === 0 ? '#ffffff' : i % 2 ? '#ffe033' : '#6ef3ff', 5 + rnd() * 4, 1); }
            for (const P of G.players) {
              if (P.down || P.inv > 0) continue;
              const dx = (P.x - h.x) / h.r, dy = (P.y - h.y) / (h.r * 0.65);
              if (dx * dx + dy * dy <= 1) { damagePlayer(P, 10 * G.stage.dmg, 'Lightning strike'); if (G.over || G.paused === 'revive') return; }
            }
          } else if (h.kind === 'fire') {
            sfx('boom'); ev('b', h.x | 0, h.y | 0, h.r | 0); boom(h.x, h.y, h.r, 14);
          } else if (h.kind === 'spore') {
            AU.play('shoot'); h.tick = 0.12;
            for (let i = 0; i < 12; i++) { const a = rnd() * TAU, v = 45 + rnd() * 110; part(h.x, h.y - 8, Math.cos(a) * v, Math.sin(a) * v * 0.65 - 20, 0.48, i % 2 ? '#a8ff4c' : '#c76bff', 5 + rnd() * 4, 1); }
          } else if (h.kind === 'roll') {
            const dir = (h.r & 1) ? -1 : 1; h.x -= dir * 680; h.hitP = new Set(); AU.play('shoot');
          } else if (h.kind === 'wind') {
            AU.play('shoot');
          }
        }
        continue;
      }
      h.life -= dt; h.tick -= dt;
      if (h.kind === 'drop' || h.kind === 'bolt' || h.kind === 'fog') continue;
      if (h.kind === 'wind') {
        const dir = h.r >= 200 ? 1 : -1;
        windVx += dir * 62 * (1 - 0.25 * sh);
        if (rnd() < dt * 26) {
          const col = stId === 'garden' ? (rnd() < 0.5 ? '#9effc8' : '#e8fff4') : (rnd() < 0.5 ? '#ffd27d' : '#f0a854');
          part(G.cam.x - dir * 520 + (rnd() - 0.5) * 240, G.cam.y + (rnd() - 0.5) * 560, dir * (520 + rnd() * 180), (rnd() - 0.5) * 35, 0.48, col, 3.8 + rnd() * 2.5, 1);
        }
        continue;
      }
      if (h.kind === 'roll') {
        const dir = (h.r & 1) ? -1 : 1, rad = h.r & ~1;
        h.x += dir * 580 * dt;
        if (!h.hitP) h.hitP = new Set();
        if (rnd() < dt * 24) part(h.x - dir * 32, h.y + 14 + (rnd() - 0.5) * 14, -dir * (60 + rnd() * 80), -20 - rnd() * 30, 0.32, rnd() < 0.5 ? '#ffd24c' : '#fff3c4', 4.5 + rnd() * 3, 0);
        for (const P of G.players) {
          if (P.down || h.hitP.has(P.id)) continue;
          if (Math.abs(P.x - h.x) <= rad + 14 && Math.abs(P.y - h.y) <= rad * 0.72 + 12) {
            h.hitP.add(P.id);
            if (P.inv <= 0 && !(P.veilT > 0)) { damagePlayer(P, 11 * G.stage.dmg, 'Cheese wheel'); if (G.over || G.paused === 'revive') return; }
          }
        }
        for (const e of near(h.x, h.y, rad + 10, tmp)) if (!e.boss) e.ky += (e.y >= h.y ? 1 : -1) * 85;
        continue;
      }
      for (const P of G.players) {
        if (P.down) continue; const dx = (P.x - h.x) / h.r, dy = (P.y - h.y) / (h.r * 0.65); if (dx * dx + dy * dy > 1) continue;
        if (h.kind === 'ice') P.slowF = Math.min(P.slowF, 0.8);
        if (h.kind === 'candy') P.slowF = Math.min(P.slowF, 0.75);
        if (h.kind === 'tide') {
          P.slowF = Math.min(P.slowF, 0.85 + 0.05 * sh);
          const vx = h.x - P.x, vy = h.y - P.y, dist = Math.hypot(vx, vy);
          if (dist > 1.5) {
            const pull = 52 * (1 - 0.25 * sh) * Math.min(1, dist / 16);
            P.pullX += (vx / dist) * pull; P.pullY += (vy / dist) * pull;
          }
        }
        if (h.kind === 'fire' && h.tick <= 0 && P.inv <= 0) { damagePlayer(P, 10 * G.stage.dmg, stId === 'banquet' ? 'Royal flame' : 'Fire geyser'); if (G.over || G.paused === 'revive') return; }
        if (h.kind === 'spore' && h.tick <= 0 && P.inv <= 0) { damagePlayer(P, 4.2 * G.stage.dmg, 'Spore cloud'); if (G.over || G.paused === 'revive') return; }
      }
      if (h.kind === 'fire') {
        if (h.tick <= 0) h.tick = 0.3;
        if (rnd() < dt * 30) part(h.x + (rnd() - 0.5) * h.r, h.y + (rnd() - 0.5) * h.r * 0.6, 0, -160 - rnd() * 120, 0.5, stId === 'banquet' ? (rnd() < 0.5 ? '#ff3b7a' : '#ffd23e') : (rnd() < 0.5 ? '#ff7a1e' : '#ffd23e'), 8 + rnd() * 8, 1);
      }
      if (h.kind === 'tide' && rnd() < dt * 9) {
        const a = rnd() * TAU, rr = (0.35 + rnd() * 0.6) * h.r;
        part(h.x + Math.cos(a) * rr, h.y + Math.sin(a) * rr * 0.65, -Math.sin(a) * 36, Math.cos(a) * 24, 0.35, stId === 'galley' ? (rnd() < 0.5 ? '#b5ffe9' : '#3ee6b8') : (rnd() < 0.5 ? '#bff6ff' : '#4cc9ff'), 3.5 + rnd() * 2.5, 1);
      }
      if (h.kind === 'spore') {
        if (h.tick <= 0) h.tick = 0.48;
        if (rnd() < dt * 11) { const a = rnd() * TAU, rr = rnd() * h.r * 0.85; part(h.x + Math.cos(a) * rr, h.y + Math.sin(a) * rr * 0.6, (rnd() - 0.5) * 22, -26 - rnd() * 20, 0.45, rnd() < 0.55 ? '#a8ff4c' : '#d580ff', 3.5 + rnd() * 2.5, 1); }
      }
    }
    if (windVx) {
      const maxW = 70 * (1 - 0.25 * sh), wv = clamp(windVx, -maxW, maxW);
      for (const P of G.players) if (!P.down) P.x += wv * dt;
      for (const e of G.en) if (e.alive && (e.hookedT || 0) <= 0) e.x += wv * (e.boss ? 0.45 : e.elite ? 0.75 : 1.1) * dt;
    }
    const maxPull = 56 * (1 - 0.25 * sh);
    for (const P of G.players) {
      if (P.down || (!P.pullX && !P.pullY)) continue;
      const pl = Math.hypot(P.pullX, P.pullY), s = pl > maxPull ? maxPull / pl : 1;
      P.x += P.pullX * s * dt; P.y += P.pullY * s * dt;
    }
    G.haz = G.haz.filter((h) => h.warn > 0 || h.life > 0);
  }
  let fogCv = null, fogHole = null;
  function ensureFogBuf() {
    if (fogCv) return;
    fogCv = document.createElement('canvas'); fogCv.width = 360; fogCv.height = 240;
    fogHole = document.createElement('canvas'); fogHole.width = fogHole.height = 128;
    const hx = fogHole.getContext('2d'), gr = hx.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,1)');
    gr.addColorStop(0.78, 'rgba(0,0,0,0.68)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    hx.fillStyle = gr; hx.fillRect(0, 0, 128, 128);
  }
  function drawFog(camX, camY, vw, vh) {
    if (!G.haz || !G.haz.length) return;
    let fogA = 0; const banks = [];
    for (const h of G.haz) {
      if (h.kind !== 'fog') continue;
      banks.push(h);
      if (h.warn > 0) { const wk = clamp(1 - h.warn / Math.max(0.4, h.wmax || 1.15), 0, 1); fogA = Math.max(fogA, 0.22 * wk); }
      else if (h.life > 0) {
        const fin = clamp((h.max - h.life) / 0.65 + 0.22, 0, 1), fout = clamp(h.life / 0.85, 0, 1);
        fogA = Math.max(fogA, Math.min(fin, fout));
      }
    }
    if (fogA <= 0.01) return;
    ensureFogBuf();
    const fw = fogCv.width, fh = fogCv.height, fcx = fogCv.getContext('2d'), sx = fw / vw, sy = fh / vh;
    const isBake = G.stage && G.stage.id === 'bakery';
    fcx.globalCompositeOperation = 'source-over'; fcx.clearRect(0, 0, fw, fh);
    fcx.fillStyle = isBake ? `rgba(54, 40, 68, ${(0.70 * fogA).toFixed(3)})` : `rgba(22, 32, 58, ${(0.72 * fogA).toFixed(3)})`;
    fcx.fillRect(0, 0, fw, fh);
    // Drifting fog bank clouds across world coordinates so mist visibly rolls across the screen
    const drift = G.t * 52, cellW = 290, cellH = 210;
    const i0 = Math.floor((camX - drift - 220) / cellW), i1 = Math.floor((camX - drift + vw + 220) / cellW);
    const j0 = Math.floor((camY - 180) / cellH), j1 = Math.floor((camY + vh + 180) / cellH);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const h1 = hash(i * 11, j * 17), wx = i * cellW + drift + h1 * 180, wy = j * cellH + hash(i * 23, j * 7) * 130;
      const px = (wx - camX) * sx, py = (wy - camY) * sy, pr = (135 + h1 * 95) * sx;
      fcx.fillStyle = isBake ? `rgba(148, 126, 168, ${(0.22 * fogA).toFixed(3)})` : `rgba(82, 124, 162, ${(0.22 * fogA).toFixed(3)})`;
      fcx.beginPath(); fcx.ellipse(px, py, pr * 1.25, pr * 0.78 * (sy / sx), 0, 0, TAU); fcx.fill();
    }
    for (const b of banks) {
      const px = (b.x - camX) * sx, py = (b.y - camY) * sy, pr = (b.r || 300) * sx;
      fcx.fillStyle = isBake ? `rgba(182, 160, 198, ${(0.20 * fogA).toFixed(3)})` : `rgba(112, 162, 196, ${(0.20 * fogA).toFixed(3)})`;
      fcx.beginPath(); fcx.ellipse(px, py, pr * 1.15, pr * 0.72 * (sy / sx), 0, 0, TAU); fcx.fill();
    }
    // Carve a generous crystal-clear sight circle around each alive player
    const sh = !G.guest && freshStage() ? G.sh : 0, clearR = 375 * (1 + 0.16 * sh);
    fcx.globalCompositeOperation = 'destination-out';
    for (const P of G.players) {
      if (P.down) continue;
      const px = (P.x - camX) * sx, py = (P.y - 10 - camY) * sy, rx = clearR * sx, ry = clearR * sy;
      fcx.drawImage(fogHole, px - rx, py - ry, rx * 2, ry * 2);
    }
    fcx.globalCompositeOperation = 'source-over';
    cx.save(); cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    cx.drawImage(fogCv, 0, 0, W, H);
    cx.restore();
    return banks.every((b) => b.warn > 0);
  }
  function drawFogWarning(cutIn) {
    const isBake = G.stage && G.stage.id === 'bakery';
    cx.save(); cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const topBoss = W <= 700 && H > 500 && $('#bossbar') && $('#bossbar').classList.contains('on');
    const py = H < 480 ? 124 : (cutIn ? 236 : G.banner ? 196 : G.ultBan ? 172 : topBoss ? 172 : 124);
    const label = '⚠  MIST ROLLING IN';
    cx.font = `${Math.min(18, Math.max(14, W / 32))}px "Lilita One", sans-serif`;
    const tw = cx.measureText(label).width, pw = tw + 30, ph = 30, px0 = (W - pw) / 2;
    cx.globalAlpha = 0.78 + Math.sin(G.t * 14) * 0.18;
    cx.fillStyle = 'rgba(26, 11, 22, 0.88)'; roundPath(px0, py - ph * 0.68, pw, ph, 15); cx.fill();
    cx.strokeStyle = isBake ? '#e2c6ff' : '#8ce8ff'; cx.lineWidth = 2.5; roundPath(px0, py - ph * 0.68, pw, ph, 15); cx.stroke();
    cx.textAlign = 'center'; cx.lineWidth = 4; cx.strokeStyle = '#1a0b16'; cx.strokeText(label, W / 2, py);
    cx.fillStyle = isBake ? '#f0dcff' : '#bff6ff'; cx.fillText(label, W / 2, py);
    cx.restore();
  }
  function drawWind() {
    if (!G.haz || !G.haz.length) return;
    let wh = null;
    for (const h of G.haz) if (h.kind === 'wind' && (h.warn > 0 || h.life > 0)) { wh = h; if (h.warn <= 0) break; }
    if (!wh) return;
    const dir = wh.r >= 200 ? 1 : -1, isGarden = G.stage && G.stage.id === 'garden';
    const col = isGarden ? '#9effc8' : '#ffd23e', col2 = isGarden ? '#2fa882' : '#ff8a2e';
    cx.save(); cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (wh.warn > 0) {
      const pulse = 0.76 + Math.sin(G.t * 16) * 0.22;
      const topBoss = W <= 700 && H > 500 && $('#bossbar') && $('#bossbar').classList.contains('on');
      const y0 = H < 480 ? 124 : (G.cutIn ? 236 : G.banner ? 196 : G.ultBan ? 172 : topBoss ? 172 : 124);
      cx.globalAlpha = pulse;
      const label = dir > 0 ? '⚠  WIND GUST  >>>' : '<<<  WIND GUST  ⚠';
      cx.font = `${Math.min(20, Math.max(14, W / 30))}px "Lilita One", sans-serif`;
      const tw = cx.measureText(label).width, pw = tw + 34, ph = 32, px0 = (W - pw) / 2;
      cx.fillStyle = 'rgba(26, 11, 22, 0.9)'; roundPath(px0, y0 - ph * 0.68, pw, ph, 16); cx.fill();
      cx.strokeStyle = col; cx.lineWidth = 2.8; roundPath(px0, y0 - ph * 0.68, pw, ph, 16); cx.stroke();
      cx.textAlign = 'center'; cx.lineJoin = 'round';
      cx.lineWidth = 4.5; cx.strokeStyle = '#1a0b16'; cx.strokeText(label, W / 2, y0);
      cx.fillStyle = col; cx.fillText(label, W / 2, y0);
      // high-contrast preview breeze streaks
      cx.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const sy0 = ((i + 0.5) / 7) * H, sx0 = (((G.t * 260 * dir + i * 197) % (W + 160)) + (W + 160)) % (W + 160) - 80;
        cx.globalAlpha = 0.42 * pulse;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 5;
        cx.beginPath(); cx.moveTo(sx0, sy0); cx.lineTo(sx0 + dir * 52, sy0); cx.stroke();
        cx.strokeStyle = col; cx.lineWidth = 2.6; cx.stroke();
      }
    } else {
      const fade = clamp(Math.min(wh.life / 0.45, (wh.max - wh.life) / 0.25 + 0.25), 0, 1);
      cx.lineCap = 'round';
      for (let i = 0; i < 16; i++) {
        const sy0 = (((i * 73 + 29) % 100) / 100) * H;
        const spd = 620 + (i % 4) * 145, len = 64 + (i % 3) * 34;
        const sx0 = (((G.t * spd * dir + i * 163) % (W + 220)) + (W + 220)) % (W + 220) - 110;
        cx.globalAlpha = (0.28 + (i % 3) * 0.1) * fade;
        cx.strokeStyle = i % 3 === 0 ? '#ffffff' : i % 2 ? col : col2;
        cx.lineWidth = i % 3 === 0 ? 3.2 : 2.2;
        cx.beginPath(); cx.moveTo(sx0, sy0); cx.lineTo(sx0 + dir * len, sy0 + Math.sin(G.t * 5 + i) * 4); cx.stroke();
      }
    }
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawWarnMark(x, y, col, bgCol, sc) {
    const s = (sc || 1) * (1 + Math.sin(G.t * 20) * 0.08), r = 13 * s;
    cx.save(); cx.translate(x, y);
    cx.globalAlpha = 0.94;
    cx.fillStyle = bgCol || '#d92b3a'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.2; cx.lineJoin = 'round';
    cx.beginPath(); cx.moveTo(0, -r * 1.18); cx.lineTo(r * 1.08, r * 0.82); cx.lineTo(-r * 1.08, r * 0.82); cx.closePath();
    cx.fill(); cx.stroke();
    cx.fillStyle = col || '#ffd23e';
    cx.fillRect(-1.8 * s, -r * 0.56, 3.6 * s, r * 0.72);
    cx.beginPath(); cx.arc(0, r * 0.44, 2.1 * s, 0, TAU); cx.fill();
    cx.restore();
  }
  function drawHaz(warnPass) {
    const stId = G.stage && G.stage.id;
    const camL = G.cam.x - W / 2 / ZOOM - 60, camR = G.cam.x + W / 2 / ZOOM + 60;
    for (const h of G.haz) {
      if (!!warnPass !== (h.warn > 0)) continue;
      const k = h.max ? clamp(Math.min(h.life / 0.6, (h.max - h.life) / 0.3 + 0.2), 0, 1) : 1;
      if (h.kind === 'ice') {
        cx.save(); cx.translate(h.x, h.y); cx.scale(1, 0.65);
        cx.globalAlpha = 0.8 * k; const gi = cx.createRadialGradient(0, 0, h.r * 0.1, 0, 0, h.r); gi.addColorStop(0, '#e8fbff'); gi.addColorStop(0.7, '#7fd3ff'); gi.addColorStop(1, '#3aa6e8'); cx.fillStyle = gi;
        cx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * TAU / 10, rr = h.r * (i % 2 ? 0.86 : 1); cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } cx.closePath(); cx.fill();
        cx.strokeStyle = '#1a3a5c'; cx.lineWidth = 3.5; cx.stroke(); cx.strokeStyle = '#ffffff'; cx.globalAlpha = 0.85 * k; cx.lineWidth = 2;
        cx.beginPath(); cx.moveTo(-h.r * 0.5, -h.r * 0.1); cx.lineTo(-h.r * 0.1, h.r * 0.15); cx.lineTo(h.r * 0.35, -h.r * 0.2); cx.moveTo(-h.r * 0.1, h.r * 0.15); cx.lineTo(0, h.r * 0.55); cx.stroke();
        cx.fillStyle = '#ffffff'; cx.globalAlpha = 0.6 * k; cx.beginPath(); cx.ellipse(-h.r * 0.35, -h.r * 0.45, h.r * 0.28, h.r * 0.1, -0.3, 0, TAU); cx.fill(); cx.restore(); }
      if (h.kind === 'candy') {
        const cheese = stId === 'caves';
        cx.globalAlpha = (cheese ? 0.82 : 0.75) * k; cx.fillStyle = cheese ? '#f5b82e' : '#ff6fc8';
        cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.fill();
        cx.strokeStyle = cheese ? '#6b440e' : '#7a1460'; cx.lineWidth = 3; cx.stroke();
        cx.globalAlpha = 0.65 * k; cx.fillStyle = cheese ? '#fff1a8' : '#ffd1ef';
        cx.beginPath(); cx.ellipse(h.x - h.r * 0.3, h.y - h.r * 0.18, h.r * 0.28, h.r * 0.1, -0.3, 0, TAU); cx.fill();
        if (cheese) {
          cx.fillStyle = '#d98a16'; cx.globalAlpha = 0.6 * k;
          cx.beginPath(); cx.ellipse(h.x + h.r * 0.26, h.y + h.r * 0.12, h.r * 0.15, h.r * 0.09, 0, 0, TAU); cx.fill();
          cx.beginPath(); cx.ellipse(h.x - h.r * 0.05, h.y + h.r * 0.24, h.r * 0.11, h.r * 0.07, 0, 0, TAU); cx.fill();
        }
      }
      if (h.kind === 'fire') {
        const royal = stId === 'banquet', wCol = royal ? '#ff2e7a' : '#ff3b2e';
        if (h.warn > 0) {
          const wk = clamp(1 - h.warn / (h.wmax || 1.3), 0, 1), p = 0.78 + Math.sin(G.t * 18) * 0.2;
          cx.globalAlpha = 0.22; cx.fillStyle = '#ffd23e'; cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.fill();
          cx.globalAlpha = 0.38; cx.fillStyle = wCol; cx.beginPath(); cx.ellipse(h.x, h.y, h.r * Math.max(0.18, wk), h.r * 0.65 * Math.max(0.18, wk), 0, 0, TAU); cx.fill();
          cx.globalAlpha = 0.72; cx.strokeStyle = '#fff3a0'; cx.lineWidth = 2.4; cx.stroke();
          cx.globalAlpha = p; cx.setLineDash([10, 7]);
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.5; cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.stroke();
          cx.strokeStyle = h.warn < 0.42 ? '#ffffff' : '#ffd23e'; cx.lineWidth = 4.5; cx.stroke();
          cx.setLineDash([]);
          drawWarnMark(h.x, h.y - 3, h.warn < 0.42 ? '#ffffff' : '#ffd23e', wCol, 0.96);
        } else {
          cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.68 * k;
          if (royal) {
            cx.drawImage(glow(255, 55, 120), h.x - h.r * 1.35, h.y - h.r * 1.5, h.r * 2.7, h.r * 2.3);
            cx.drawImage(glow(255, 210, 75), h.x - h.r * 0.85, h.y - h.r * 1.0, h.r * 1.7, h.r * 1.5);
          } else cx.drawImage(glow(255, 120, 30), h.x - h.r * 1.3, h.y - h.r * 1.45, h.r * 2.6, h.r * 2.2);
          cx.globalCompositeOperation = 'source-over';
        }
      }
      if (h.kind === 'tide') {
        const abyss = stId === 'galley';
        cx.save(); cx.translate(h.x, h.y); cx.scale(1, 0.65);
        cx.globalAlpha = 0.86 * k;
        const gt = cx.createRadialGradient(0, 0, h.r * 0.06, 0, 0, h.r);
        if (abyss) { gt.addColorStop(0, '#041c1a'); gt.addColorStop(0.28, '#0b4a44'); gt.addColorStop(0.68, '#149985'); gt.addColorStop(1, '#3ee6b8'); }
        else { gt.addColorStop(0, '#071b30'); gt.addColorStop(0.26, '#0d3d66'); gt.addColorStop(0.66, '#1888c4'); gt.addColorStop(1, '#3ec6f0'); }
        cx.fillStyle = gt; cx.beginPath(); cx.arc(0, 0, h.r, 0, TAU); cx.fill();
        cx.strokeStyle = abyss ? '#051a18' : '#0b1929'; cx.lineWidth = 4.5; cx.stroke();
        cx.fillStyle = abyss ? '#031412' : '#061526'; cx.globalAlpha = 0.9 * k; cx.beginPath(); cx.arc(0, 0, h.r * 0.19, 0, TAU); cx.fill();
        const rot = G.t * 3.1 + (h.x * 0.02 + h.y * 0.01);
        cx.lineCap = 'round';
        const arcs = abyss ? [[0.82, 1.0, 3.6, '#b5ffe9', 1.15], [0.57, 1.38, 3.1, '#e8fff8', 1.25], [0.34, 1.85, 2.5, '#7ef7d4', 1.35]] : [[0.82, 1.0, 3.6, '#bff4ff', 1.15], [0.57, 1.38, 3.1, '#ffffff', 1.25], [0.34, 1.85, 2.5, '#d9fbff', 1.35]];
        for (const [rf, sp, lw, col, span] of arcs) {
          cx.strokeStyle = col; cx.lineWidth = lw; cx.globalAlpha = 0.84 * k;
          const rr = h.r * rf, baseA = rot * sp + rf * 3;
          for (let a = 0; a < 3; a++) { const a0 = baseA + a * (TAU / 3); cx.beginPath(); cx.arc(0, 0, rr, a0, a0 + span); cx.stroke(); }
        }
        cx.restore();
      }
      if (h.kind === 'drop') {
        if (h.warn > 0) {
          const wmax = Math.max(0.5, h.wmax || 1.4), wk = clamp(1 - h.warn / wmax, 0, 1), sk = 0.2 + 0.8 * wk;
          cx.globalAlpha = 0.22 + 0.42 * wk; cx.fillStyle = '#0e170d';
          cx.beginPath(); cx.ellipse(h.x, h.y, h.r * sk, h.r * 0.65 * sk, 0, 0, TAU); cx.fill();
          const p = 0.78 + Math.sin(G.t * 18) * 0.2;
          cx.globalAlpha = 0.2 + 0.24 * wk; cx.fillStyle = '#ff4b2e'; cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.fill();
          cx.globalAlpha = p; cx.setLineDash([10, 7]);
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.5; cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.stroke();
          cx.strokeStyle = h.warn < 0.42 ? '#ffffff' : '#ffd23e'; cx.lineWidth = 4.6; cx.stroke();
          cx.setLineDash([]);
          if (h.warn >= 0.38) drawWarnMark(h.x, h.y - 3, '#ffd23e', '#d9481e', 0.92);
          if (h.warn < 0.38) {
            const fk = clamp(h.warn / 0.38, 0, 1), dropY = fk * fk * 250, cy = h.y - 12 - dropY, cr = 21;
            cx.globalAlpha = clamp((1 - fk) * 3.2, 0.25, 1);
            cx.strokeStyle = 'rgba(255,248,220,0.65)'; cx.lineWidth = 3; cx.lineCap = 'round';
            cx.beginPath(); cx.moveTo(h.x - 9, cy - cr - 6); cx.lineTo(h.x - 9, cy - cr - 34);
            cx.moveTo(h.x + 8, cy - cr - 4); cx.lineTo(h.x + 8, cy - cr - 26); cx.stroke();
            cx.save(); cx.translate(h.x, cy); cx.rotate((1 - fk) * 1.4);
            const cg = cx.createRadialGradient(-cr * 0.28, -cr * 0.28, 2, 0, 0, cr);
            cg.addColorStop(0, '#a86b3e'); cg.addColorStop(0.65, '#6e3f1d'); cg.addColorStop(1, '#47260f');
            cx.fillStyle = cg; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.5;
            cx.beginPath(); cx.ellipse(0, 0, cr, cr * 0.92, 0.2, 0, TAU); cx.fill(); cx.stroke();
            cx.fillStyle = '#2d1608';
            for (const [px, py] of [[-5, -4], [3, -6], [-1, 3]]) { cx.beginPath(); cx.arc(px, py, 2.3, 0, TAU); cx.fill(); }
            cx.restore();
          }
        } else {
          const ck = 1 - clamp(h.life / (h.max || 0.45), 0, 1), fade = 1 - ck;
          cx.globalAlpha = fade * 0.75; cx.strokeStyle = '#fff4d2'; cx.lineWidth = 5 * fade + 1.5;
          cx.beginPath(); cx.ellipse(h.x, h.y, h.r * (0.35 + ck * 0.7), h.r * 0.65 * (0.35 + ck * 0.7), 0, 0, TAU); cx.stroke();
          const sep = 7 + ck * 22, hop = Math.sin(ck * Math.PI) * 11, cr = 17;
          cx.globalAlpha = fade;
          for (const sgn of [-1, 1]) {
            cx.save(); cx.translate(h.x + sgn * sep, h.y - 5 - hop); cx.rotate(sgn * (0.35 + ck * 0.85));
            cx.fillStyle = '#6e3f1d'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.2;
            cx.beginPath(); cx.arc(0, 0, cr, sgn > 0 ? -1.2 : 1.94, sgn > 0 ? 1.5 : 4.64); cx.closePath(); cx.fill(); cx.stroke();
            cx.fillStyle = '#fff9ec';
            cx.beginPath(); cx.ellipse(sgn * -2, 0, cr * 0.42, cr * 0.78, 0, 0, TAU); cx.fill(); cx.stroke();
            cx.restore();
          }
        }
      }
      if (h.kind === 'bolt') {
        if (h.warn > 0) {
          const wmax = Math.max(0.5, h.wmax || 1.35), wk = clamp(1 - h.warn / wmax, 0, 1), sk = 0.22 + 0.78 * wk;
          cx.globalAlpha = 0.16 + 0.24 * wk; cx.fillStyle = '#ffe033';
          cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.fill();
          cx.globalAlpha = 0.35 + 0.45 * wk; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 3;
          cx.beginPath(); cx.ellipse(h.x, h.y, h.r * sk, h.r * 0.65 * sk, 0, 0, TAU); cx.stroke();
          const p = 0.8 + Math.sin(G.t * 22) * 0.18;
          cx.globalAlpha = p; cx.setLineDash([9, 7]);
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.5; cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.stroke();
          cx.strokeStyle = h.warn < 0.38 ? '#ffffff' : '#ffe033'; cx.lineWidth = 4.5; cx.stroke();
          cx.setLineDash([]);
          drawWarnMark(h.x, h.y - 3, h.warn < 0.38 ? '#ffffff' : '#6ef3ff', '#1b2b52', 0.92);
          if (h.warn < 0.24) {
            cx.globalAlpha = 0.75; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 2.5;
            cx.beginPath(); cx.moveTo(h.x + Math.sin(G.t * 50) * 10, h.y - 240); cx.lineTo(h.x - 8, h.y - 110); cx.lineTo(h.x, h.y); cx.stroke();
          }
        } else {
          const al = clamp(h.life / (h.max || 0.42), 0, 1), ck = 1 - al;
          cx.globalAlpha = al * 0.85; cx.strokeStyle = '#ffe033'; cx.lineWidth = 7 * al + 1.5;
          cx.beginPath(); cx.ellipse(h.x, h.y, h.r * (0.45 + ck * 0.7), h.r * 0.65 * (0.45 + ck * 0.7), 0, 0, TAU); cx.stroke();
          cx.save(); cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = al; cx.lineCap = 'round'; cx.lineJoin = 'round';
          cx.drawImage(glow(255, 224, 65), h.x - h.r * 1.4, h.y - h.r, h.r * 2.8, h.r * 2);
          const s1 = Math.sin(h.x * 0.3 + G.t * 40) * 20, s2 = Math.cos(h.y * 0.3 + G.t * 36) * 24;
          const pts = [[h.x + s1 * 0.8, h.y - 360], [h.x - s2, h.y - 240], [h.x + s1, h.y - 125], [h.x, h.y]];
          cx.strokeStyle = '#ffe033'; cx.lineWidth = 17 * al + 2;
          cx.beginPath(); pts.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
          cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 8.5 * al + 1; cx.stroke();
          cx.strokeStyle = '#ffffff'; cx.lineWidth = 3.2; cx.stroke();
          cx.restore();
        }
      }
      if (h.kind === 'roll') {
        const dir = (h.r & 1) ? -1 : 1, rad = h.r & ~1, lh = rad * 0.68;
        const xL = Math.min(camL, h.x - 720), xR = Math.max(camR, h.x + 720);
        if (h.warn > 0) {
          const wmax = Math.max(0.5, h.wmax || 1.4), wk = clamp(1 - h.warn / wmax, 0, 1), p = 0.65 + Math.sin(G.t * 18) * 0.25;
          cx.globalAlpha = 0.14 + 0.18 * wk; cx.fillStyle = '#ff5a2e';
          cx.fillRect(xL, h.y - lh, xR - xL, lh * 2);
          cx.globalAlpha = p; cx.setLineDash([14, 10]);
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 6.5;
          cx.beginPath(); cx.moveTo(xL, h.y - lh); cx.lineTo(xR, h.y - lh); cx.moveTo(xL, h.y + lh); cx.lineTo(xR, h.y + lh); cx.stroke();
          cx.strokeStyle = h.warn < 0.38 ? '#ffffff' : '#ffd23e'; cx.lineWidth = 3.5; cx.stroke();
          cx.setLineDash([]);
          // directional chevrons marching along the telegraphed lane
          const stepX = 110, shift = ((G.t * 210 * dir) % stepX + stepX) % stepX;
          cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.globalAlpha = 0.86;
          for (let x0 = Math.floor(camL / stepX) * stepX + shift; x0 < camR; x0 += stepX) {
            cx.strokeStyle = '#1a0b16'; cx.lineWidth = 7.5;
            cx.beginPath(); cx.moveTo(x0 - dir * 13, h.y - 14); cx.lineTo(x0 + dir * 11, h.y); cx.lineTo(x0 - dir * 13, h.y + 14); cx.stroke();
            cx.strokeStyle = '#ffd23e'; cx.lineWidth = 4; cx.stroke();
          }
          drawWarnMark(dir > 0 ? camL + 96 : camR - 96, h.y, '#ffd23e', '#d9481e', 1.05);
        } else {
          // faint crumb track + giant rolling golden cheese wheel
          cx.globalAlpha = 0.2 * k; cx.fillStyle = '#ffe082'; cx.fillRect(camL, h.y - lh * 0.55, camR - camL, lh * 1.1);
          cx.globalAlpha = 1;
          cx.fillStyle = 'rgba(0,0,0,0.42)'; cx.beginPath(); cx.ellipse(h.x, h.y + rad * 0.45, rad * 0.98, rad * 0.36, 0, 0, TAU); cx.fill();
          const bounce = Math.abs(Math.sin(G.t * 18 + h.y)) * 4, wy = h.y - 8 - bounce, rot = G.t * 10 * dir;
          cx.save(); cx.translate(h.x, wy);
          // 3D wheel thickness rim
          cx.fillStyle = '#d48216'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 4.2;
          cx.beginPath(); cx.ellipse(-dir * 9, 0, rad * 0.88, rad * 0.94, 0, 0, TAU); cx.fill(); cx.stroke();
          // front cheese wheel face
          cx.rotate(rot);
          const cg = cx.createRadialGradient(-rad * 0.2, -rad * 0.2, 4, 0, 0, rad * 0.92);
          cg.addColorStop(0, '#fff29c'); cg.addColorStop(0.65, '#ffc933'); cg.addColorStop(1, '#e09418');
          cx.fillStyle = cg; cx.beginPath(); cx.arc(0, 0, rad * 0.9, 0, TAU); cx.fill(); cx.stroke();
          cx.strokeStyle = '#a8620c'; cx.lineWidth = 3; cx.beginPath(); cx.arc(0, 0, rad * 0.72, 0, TAU); cx.stroke();
          cx.fillStyle = '#c97810';
          for (const [hx, hy, hr] of [[15, -10, 7], [-16, -12, 5.5], [-6, 17, 7.5], [16, 14, 5], [0, -2, 4.5]]) {
            cx.beginPath(); cx.arc(hx, hy, hr, 0, TAU); cx.fill();
          }
          cx.restore();
        }
      }
      if (h.kind === 'spore') {
        if (h.warn > 0) {
          const wmax = Math.max(0.5, h.wmax || 1.6), wk = clamp(1 - h.warn / wmax, 0, 1);
          const grow = clamp(wk / 0.55, 0.18, 1), flash = h.warn < 0.72 && ((G.t * 16) | 0) % 2 === 0;
          cx.globalAlpha = 0.16 + 0.2 * wk; cx.fillStyle = '#a8ff4c';
          cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.fill();
          cx.globalAlpha = 0.65 + Math.sin(G.t * 16) * 0.25; cx.setLineDash([9, 7]);
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 7; cx.beginPath(); cx.ellipse(h.x, h.y, h.r, h.r * 0.65, 0, 0, TAU); cx.stroke();
          cx.strokeStyle = flash ? '#ffffff' : '#b8ff4c'; cx.lineWidth = 3.8; cx.stroke();
          cx.setLineDash([]);
          // growing spotted mushroom with pre-burst swell & warning flash
          const sw = h.warn < 0.72 ? 1 + Math.sin(G.t * 28) * 0.12 : 1, ms = grow * sw;
          cx.save(); cx.translate(h.x, h.y + 4); cx.scale(ms, ms); cx.globalAlpha = 1;
          cx.fillStyle = 'rgba(0,0,0,0.38)'; cx.beginPath(); cx.ellipse(0, 4, 20, 7.5, 0, 0, TAU); cx.fill();
          cx.fillStyle = flash ? '#fffde0' : '#efe2c8'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.4;
          roundPath(-8, -20, 16, 22, 6); cx.fill(); cx.stroke();
          cx.fillStyle = flash ? '#d8ff66' : '#9d4edd';
          cx.beginPath(); cx.moveTo(-24, -15); cx.quadraticCurveTo(0, -44, 24, -15); cx.quadraticCurveTo(0, -10, -24, -15); cx.closePath(); cx.fill(); cx.stroke();
          cx.fillStyle = flash ? '#ffffff' : '#b8ff4c';
          for (const [sx0, sy0, sr] of [[-10, -22, 4], [4, -27, 4.8], [12, -19, 3.4]]) { cx.beginPath(); cx.arc(sx0, sy0, sr, 0, TAU); cx.fill(); }
          cx.restore();
          if (h.warn < 0.95) drawWarnMark(h.x, h.y - 34, '#c8ff4c', '#5e239d', 0.85);
        } else {
          // lingering gentle poison spore cloud
          cx.save(); cx.translate(h.x, h.y);
          cx.globalAlpha = 0.44 * k;
          const sg = cx.createRadialGradient(0, 0, h.r * 0.1, 0, 0, h.r);
          sg.addColorStop(0, '#9dff4c'); sg.addColorStop(0.58, '#8a46d6'); sg.addColorStop(1, 'rgba(70, 24, 120, 0.1)');
          cx.fillStyle = sg; cx.beginPath(); cx.ellipse(0, 0, h.r, h.r * 0.65, 0, 0, TAU); cx.fill();
          cx.globalAlpha = 0.72 * k; cx.strokeStyle = '#b8ff4c'; cx.lineWidth = 2.8; cx.setLineDash([8, 7]);
          cx.beginPath(); cx.ellipse(0, 0, h.r * 0.96, h.r * 0.62, 0, 0, TAU); cx.stroke(); cx.setLineDash([]);
          for (let i = 0; i < 5; i++) {
            const a = G.t * (1.4 + i * 0.2) + i * 1.26, rr = h.r * (0.28 + ((i * 19) % 45) / 100);
            cx.fillStyle = i % 2 ? '#c4ff6e' : '#e0aaff'; cx.globalAlpha = 0.65 * k;
            cx.beginPath(); cx.ellipse(Math.cos(a) * rr, Math.sin(a) * rr * 0.6, 8 + (i % 3) * 3, 5 + (i % 3) * 2, 0, 0, TAU); cx.fill();
          }
          cx.restore();
        }
      }
      cx.globalAlpha = 1;
    }
  }
  function surge(text) {
    const rule = G.stage.rule, P = pick(alive()) || G.p, sh = freshStage() ? G.sh : 0; banner(text, '#ff9a3e', 2.2); sfx('boss'); G.surgeT = 10; G.surgeK = rule;
    if (rule === 'ice') for (let i = 0; i < 9; i++) { const a = i * TAU / 9, r = 140 + rnd() * 160; addHaz('ice', P.x + Math.cos(a) * r, P.y + Math.sin(a) * r, 70, 9); }
    else if (rule === 'candy') for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + 0.3; addHaz('candy', P.x + Math.cos(a) * 165, P.y + Math.sin(a) * 130, 52, 7.5); }
    else if (rule === 'fire') { const a = rnd() * TAU, nx = Math.cos(a), ny = Math.sin(a); for (let i = -4; i <= 4; i++) addHaz('fire', P.x + nx * i * 110 - ny * 260, P.y + ny * i * 110 + nx * 260, 60, 0.9, 1.3 + (i + 4) * 0.18); }
    else if (rule === 'tide') { for (let i = 0; i < 8; i++) { const a = i * TAU / 8; addHaz('tide', P.x + Math.cos(a) * 205, P.y + Math.sin(a) * 165, 68, 9); } }
    else if (rule === 'drop') { const a = rnd() * TAU, nx = Math.cos(a), ny = Math.sin(a); for (let i = -4; i <= 4; i++) addHaz('drop', P.x + nx * i * 96 - ny * 45, P.y + ny * i * 96 + nx * 45, 56, 0.45, 1.35 + 0.35 * sh + (i + 4) * 0.16); }
    else if (rule === 'bolt') { const a = rnd() * TAU, nx = Math.cos(a), ny = Math.sin(a); for (let i = -4; i <= 4; i++) addHaz('bolt', P.x + nx * i * 94 - ny * 42, P.y + ny * i * 94 + nx * 42, 54, 0.42, 1.35 + 0.35 * sh + (i + 4) * 0.15); }
    else if (rule === 'fog') { const dir = (G.fogFlip = -(G.fogFlip || 1)); for (let i = 0; i < 4; i++) addHaz('fog', P.x - dir * (140 + i * 80), P.y + (i - 1.5) * 140, 330, 6.0 * (1 - 0.15 * sh), 0.95 + 0.25 * sh, { vx: dir * 60, vy: (i % 2 ? 14 : -14) }); }
    else if (rule === 'wind') { const dir = (G.windFlip = -(G.windFlip || 1)); addHaz('wind', P.x, P.y, dir > 0 ? 220 : 180, 4.4 * (1 - 0.15 * sh), 1.15 + 0.3 * sh); }
    else if (rule === 'roll') { for (let i = -2; i <= 2; i++) { const dir = (i & 1) ? -1 : 1; addHaz('roll', P.x, P.y + i * 134 + 52, dir > 0 ? 48 : 49, 2.4, 1.35 + 0.35 * sh + (i + 2) * 0.26); } }
    else if (rule === 'spore') { for (let i = 0; i < 7; i++) { const a = i * TAU / 7, R = 175 + (i % 2) * 45; addHaz('spore', P.x + Math.cos(a) * R, P.y + Math.sin(a) * R * 0.82, 64, 4.5, 1.55 + 0.35 * sh + i * 0.12); } }
    else if (!rule) { const pool = G.stage.order.slice(0, 6); for (let i = 0; i < 60; i++) { const a = (i % 2 ? 0 : Math.PI) + (rnd() - 0.5) * 0.9 + Math.atan2(P.my, P.mx) + Math.PI / 2, R = spawnR() + rnd() * 80; spawn(pick(pool), P.x + Math.cos(a) * R, P.y + Math.sin(a) * R); } }
  }
  function bossSkill(e, dt) { // each stage's bosses use that stage's hazard
    const rule = BOT && Q.has('norule') ? null : G.stage.rule; if (!rule) return;
    const d = dt || 1 / 60, sh = freshStage() ? G.sh : 0, hm = 1 + 0.35 * sh;
    if (rule === 'ice' && e.mode === 'dash') { e.iceT = (e.iceT || 0) - d; if (e.iceT <= 0) { e.iceT = 0.12; addHaz('ice', e.x, e.y + 20, 55, 6); } }
    if (rule === 'candy' && e.mode !== 'dash' && rnd() < d * 0.25) for (let i = 0; i < 3; i++) { const a = rnd() * TAU; addHaz('candy', e.x + Math.cos(a) * 120, e.y + Math.sin(a) * 120, 46, 6); }
    if (rule === 'fire') { e.fT = (e.fT || 5) - d; if (e.fT <= 0) { e.fT = 5 * hm; for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + G.t; addHaz('fire', e.x + Math.cos(a) * 170, e.y + Math.sin(a) * 170, 50, 0.8, 1.1 + 0.3 * sh); } } }
    if (rule === 'tide') {
      if (e.mode === 'dash') { e.tdDash = (e.tdDash || 0) - d; if (e.tdDash <= 0) { e.tdDash = 0.22; addHaz('tide', e.x, e.y + 18, 64, 6.5); } }
      e.tdT = (e.tdT || 4.6) - d;
      if (e.tdT <= 0) {
        e.tdT = 4.8 * hm; const P = nearestPlayer(e.x, e.y), a0 = Math.atan2(P.y - e.y, P.x - e.x);
        for (let i = -1; i <= 1; i++) { const a = a0 + i * 1.05; addHaz('tide', e.x + Math.cos(a) * 168, e.y + Math.sin(a) * 136, 68, 6.5); }
      }
    }
    if (rule === 'drop') {
      e.drT = (e.drT || 4.4) - d;
      if (e.drT <= 0) {
        e.drT = 4.6 * hm; e.drA = (e.drA || rnd() * TAU) + 0.62;
        const n = e.d.final ? 6 : 5, R = e.d.final ? 195 : 176;
        for (let i = 0; i < n; i++) { const a = e.drA + i * TAU / n; addHaz('drop', e.x + Math.cos(a) * R, e.y + Math.sin(a) * R * 0.84, 52, 0.45, 1.35 + 0.35 * sh + i * 0.06); }
      }
    }
    if (rule === 'bolt') {
      e.blT = (e.blT || 4.4) - d;
      if (e.blT <= 0) {
        e.blT = 4.6 * hm; e.blA = (e.blA || rnd() * TAU) + 0.65;
        const n = e.d.final ? 6 : 5, R = e.d.final ? 195 : 176;
        for (let i = 0; i < n; i++) { const a = e.blA + i * TAU / n; addHaz('bolt', e.x + Math.cos(a) * R, e.y + Math.sin(a) * R * 0.84, 50, 0.42, 1.35 + 0.35 * sh + i * 0.06); }
      }
    }
    if (rule === 'fog') {
      e.fgT = (e.fgT || 7.5) - d;
      if (e.fgT <= 0) {
        e.fgT = 8.8 * hm; const P = nearestPlayer(e.x, e.y), dir = P.x >= e.x ? 1 : -1;
        for (let i = -1; i <= 1; i += 2) addHaz('fog', e.x, e.y + i * 130, 290, 3.8 * (1 - 0.18 * sh), 1.0 + 0.25 * sh, { vx: dir * 56, vy: i * 12 });
      }
    }
    if (rule === 'wind') {
      e.wnT = (e.wnT || 6.2) - d;
      if (e.wnT <= 0) {
        e.wnT = 7.2 * hm; const P = nearestPlayer(e.x, e.y), dir = P.x >= e.x ? 1 : -1;
        addHaz('wind', e.x, e.y, dir > 0 ? 220 : 180, 2.3 * (1 - 0.15 * sh), 1.2 + 0.3 * sh);
      }
    }
    if (rule === 'roll') {
      e.rlT = (e.rlT || 4.8) - d;
      if (e.rlT <= 0) {
        e.rlT = 5.4 * hm; const P = nearestPlayer(e.x, e.y), n = e.d.final ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const dir = (i % 2 === 0 ? 1 : -1) * (P.x >= e.x ? 1 : -1);
          addHaz('roll', P.x, P.y + (i - (n - 1) / 2) * 146, dir > 0 ? 48 : 49, 2.4, 1.35 + 0.35 * sh + i * 0.22);
        }
      }
    }
    if (rule === 'spore') {
      if (e.mode === 'dash') { e.spDash = (e.spDash || 0) - d; if (e.spDash <= 0) { e.spDash = 0.38; addHaz('spore', e.x, e.y + 18, 58, 3.6, 1.45 + 0.3 * sh); } }
      e.spT = (e.spT || 4.8) - d;
      if (e.spT <= 0) {
        e.spT = 5.2 * hm; e.spA = (e.spA || 0) + 0.7; const n = e.d.final ? 5 : 4;
        for (let i = 0; i < n; i++) { const a = e.spA + i * TAU / n; addHaz('spore', e.x + Math.cos(a) * 168, e.y + Math.sin(a) * 138, 62, 4.0, 1.5 + 0.35 * sh); }
      }
    }
  }
  // ---------- cookbook: evolutions you have discovered ----------
  const pendToasts = [];
  function discover(id) {
    if (!Array.isArray(S.evos)) S.evos = []; if (S.evos.includes(id)) return;
    S.evos.push(id); S.coins += 300; save(); const msg = `New recipe in your Cookbook! +300 coins (${S.evos.length}/${Object.keys(D.EVOLVE).length})`; if ($('#chest').classList.contains('on')) pendToasts.push(msg); else setTimeout(() => toast(msg), 900);
  }
  function renderArmory() {
    const ids = Object.keys(D.WEAPONS).sort((a, b) => { const la = isUnlocked(a, S), lb = isUnlocked(b, S); if (la !== lb) return la ? 1 : -1; if (!la) { const [pa, qa] = unlockProgress(a, S), [pb, qb] = unlockProgress(b, S); return pb / qb - pa / qa; } return 0; }), open = ids.filter((id) => isUnlocked(id, S)).length; // goals still to reach come first, closest first
    $('#armcount').textContent = `${open} / ${ids.length} weapons`;
    $('#armgrid').innerHTML = ids.map((id) => { const w = D.WEAPONS[id], ok2 = isUnlocked(id, S), [a, b] = unlockProgress(id, S); return `<div class="arm ${ok2 ? 'got' : 'lock'}"><div class="ic">${iconHTML(w.icon)}</div><div class="nm">${esc(w.name)}</div><div class="ds">${esc(w.desc)}</div>${w.unlock ? (ok2 ? '<div class="ul ok">✅ Unlocked</div>' : `<div class="ul">🔒 ${esc(w.unlock.text)}</div><div class="qp"><i style="width:${(a / b) * 100}%"></i></div><div class="pn">${fmtN(a)} / ${fmtN(b)}</div>`) : '<div class="ul ok">Starter weapon</div>'}</div>`; }).join('');
  }
  function renderBook() {
    renderArmory();
    const got = Array.isArray(S.evos) ? S.evos : [];
    $('#bookgrid').innerHTML = Object.entries(D.EVOLVE).map(([id, ev]) => { const w = D.WEAPONS[id], p = D.PASSIVES[ev.with], k = got.includes(id); return `<div class="rec ${k ? 'got' : ''}"><div class="mix">${iconHTML(w.icon)}<b>+</b>${iconHTML(p.icon)}</div><div class="nm">${k ? esc(ev.name) : '???'}</div><div class="ds">${k ? esc(ev.desc) : `Max ${esc(w.name)} + own ${esc(p.name)}, then open a chest`}</div></div>`; }).join('');
    $('#bookcount').textContent = `${got.length} / ${Object.keys(D.EVOLVE).length} recipes`;
  }
  // assist level 0..1: full help on the first run, fading over runs 2-6 instead of switching off at once.
  // stays at least 0.6 until the player has beaten two bosses; co-op rooms of new players get help too.
  // help level 0..1 from the number of earlier runs; at least 0.6 until two bosses are beaten and 0.5 until the first win
  const help = () => { if (!G || G.si !== 0) return 0; const ri = G.runIdx || 0; if (G.n > 1) return ri <= 4 ? 0.4 : !S.cleared.includes('market') ? 0.25 : 0; let h = [1, 1, 0.85, 0.75, 0.65, 0.5, 0.35, 0.2][ri] || 0; if (!S.cleared.includes('market')) h = Math.min(1, Math.max(h, 0.5 + 0.14 * (G.streak || 0))); if ((S.bossesTotal || 0) < 2) h = Math.max(h, 0.7); if (!S.wins) h = Math.max(h, 0.55); return h; };
  function countRun() { if (!G || G.counted || G.t < 60) return; G.counted = true; S.runs++; S.stageRuns = S.stageRuns && typeof S.stageRuns === 'object' ? S.stageRuns : {}; S.stageRuns[G.stage.id] = (S.stageRuns[G.stage.id] || 0) + 1; save(); }
  const newbie = () => help() >= 0.5;
  function thin() { if (!G) return 1; const h = help(); if (h > 0 && G.t > 15) return G.t < 190 ? 1 - 0.45 * h : 1 - 0.32 * h; if (freshStage()) return G.t < 180 ? 1 - 0.48 * G.sh : 1 - 0.32 * G.sh; return 1; }
  const veteran = () => !!(G && !G.comeback && G.n === 1 && G.si === 0 && S.cleared.includes(G.stage.id) && help() === 0 && !G.endless); // replaying an easy stage you already beat
  function rush() { if (!G || G.n > 1 || help() > 0 || freshStage() || G.endless) return false; const on = (G.t > 165 && G.t < 185) || (G.t > 245 && G.t < 265); if (on && !(G.boss && G.boss.alive)) { const k = G.t < 200 ? 'r1' : 'r2'; if (!G[k]) { G[k] = true; banner('RUSH HOUR!', '#ffb400'); } return true; } return false; }
  function watchFriend() { const w = G.players.find((q) => q.id === G.watchId); if (w && !w.down && w !== G.p) return w; let b = null, bd = 1e18; for (const q of G.players) if (q !== G.p && !q.down) { const dd = (q.x - G.p.x) ** 2 + (q.y - G.p.y) ** 2; if (dd < bd) { bd = dd; b = q; } } G.watchId = b ? b.id : null; return b || G.p; }
  const freshStage = () => !!(G && G.sh > 0); // first two tries of a new stage
  function askRevive(P) {
    G.paused = 'revive'; show('#reviveask'); lockTap(); hide('#lvup'); if (PORTAL) PORTAL.gameplayStop(); let t = 6; const bar = document.querySelector('#reviveask .cdown i'), run = G;
    const yes = $('#revyes'), no = $('#revno');
    yes.disabled = no.disabled = false;
    const done = (ok) => { clearInterval(iv); hide('#reviveask'); if (G !== run || G.over) return; if (ok) { P.hp = P.st.hp; P.inv = 3; nuke(P); txt(P.x, P.y - 70, 'BACK IN THE KITCHEN!', '#4cff8a'); G.paused = false; if (G.players.some((q) => q.queue > 0)) { G.paused = 'level'; serveCards(); } else startGameplay(); } else { G.paused = false; P.down = true; P.hp = 0; endRun(false); } };
    const iv = setInterval(() => { t -= 0.1; if (bar) bar.style.width = `${clamp(t / 6, 0, 1) * 100}%`; if (t <= 0) done(false); }, 100);
    yes.onclick = async () => {
      if (tapLocked() || yes.disabled) return;
      yes.disabled = no.disabled = true;
      clearInterval(iv);
      done(canWatchAd() && await PORTAL.rewarded());
    };
    no.onclick = () => { if (!tapLocked() && !no.disabled) done(false); };
  }
  let moveHintTimer = 0, activeHint = null, hintSeconds = 0;
  const pendingHints = new Set();
  function showHint() {
    if (S.runs > 2 || BOT) return; const touch = matchMedia('(pointer: coarse)').matches;
    $('#movehint').innerHTML = touch ? '<span class="hi">👆</span><span><b>Drag anywhere to move</b><br>Your chef attacks automatically</span>' : '<span><b>WASD / Arrow keys to move</b><br>Your chef attacks automatically</span>';
    show('#movehint'); clearTimeout(moveHintTimer); moveHintTimer = setTimeout(() => hide('#movehint'), 7000);
  }
  function eventHint(id) {
    if (BOT || id === activeHint || S.hintsSeen.includes(id)) return;
    pendingHints.add(id);
  }
  function tickHints(dt) {
    if ((!activeHint && !pendingHints.size) || !G || G.over || document.hidden) return;
    if (G.paused || G.hostPaused || ['#pause', '#lvup', '#chest'].some((s) => $(s).classList.contains('on'))) return;
    if (activeHint) {
      hintSeconds += dt;
      if (hintSeconds < 4) return;
      S.hintsSeen.push(activeHint);
      save();
    }
    activeHint = pendingHints.values().next().value;
    if (!activeHint) { hide('#eventhint'); return; }
    pendingHints.delete(activeHint);
    hintSeconds = 0;
    $('#eventhint').textContent = hintText[activeHint];
    show('#eventhint');
  }
  function clearHints() {
    clearTimeout(moveHintTimer);
    pendingHints.clear();
    activeHint = null;
    hide('#movehint'); hide('#eventhint');
  }
  function nuke(P) { srcW = null; boom(P.x, P.y, 600, 30); ev('b', P.x | 0, P.y | 0, 600); for (const e of G.en) hurt(P, e, e.boss ? 300 : 99999, 0, 0, false, { nuke: true }); G.shake = 14; sfx('boom'); }
  const tintCache = {};
  function tinted(k, col) { const key = k + col; if (tintCache[key]) return tintCache[key]; const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); x.drawImage(IMG[k], 0, 0, 96, 96); x.globalCompositeOperation = 'source-atop'; x.fillStyle = col; x.globalAlpha = 0.85; x.fillRect(0, 0, 96, 96); return (tintCache[key] = c); }
  const splatCol = {};
  const SAUCE = { dumpling: '#f3e2c0', chili: '#e8322a', onion: '#a54cc9', noodle: '#f2c544', hotdog: '#e0532c', donut: '#ff7ac0', cupcake: '#ff9ad5', egg: '#ffd23e', broccoli: '#56c23a', sushi: '#2a9c5a', cone: '#c98aff', popsicle: '#4cc9ff', mint: '#7dffc0', shaved: '#ff6fa8', fish: '#6ab7ff', marsh: '#ffd1e8', lolli: '#ff4fa0', jelly: '#8cff4c', gummy: '#ff3a3a', licorice: '#7a3a9a', meatball: '#c8401f', wing: '#ff8a2e', sausage: '#d9502c', kebab: '#e07a2c', steak: '#a02a1a', clam: '#7fb3d5', shrimp: '#ff6e40', squid: '#2ec4b6', crab: '#e63946', puffer: '#ffd166', lemon: '#ffe64d', banana: '#ffd23e', pineapple: '#f4a226', melon: '#ff4d6d', coconut: '#8d5b3c', bread: '#e6b87a', fries: '#ffd23e', soda: '#e63946', pancake: '#d99343', shake: '#ff8ec7', date: '#7f3d1d', falafel: '#a67c37', samosa: '#e6a83a', flatbread: '#eed09d', pear: '#b5e455', nigiri: '#ff785a', maki: '#2f9e66', wasabi: '#7ae548', tempura: '#f4c150', miso: '#d98a4e', croissant: '#e8a84c', baguette: '#d99b4e', pretzel: '#a65e2e', muffin: '#c67d48', dough: '#f5e2b8', tomato: '#ef3327', olive: '#58812f', pepperoni: '#c92a2a', mozza: '#fff4dc', garlic: '#ece2d0', brie: '#f7ecc9', swiss: '#ffd54f', curd: '#ffb703', yogurt: '#ffeaf4', butter: '#ffe066', shiitake: '#8d5b3e', enoki: '#f5eedc', truffle: '#5c4742', morel: '#b07d4f', toadstool: '#e63956', bean: '#6f4528', espresso: '#4a2c18', biscotti: '#d49e5d', teabag: '#8cb369', sugarcube: '#eef7ff', sardine: '#89b0ce', urchin: '#6c4ab6', seaweed: '#2a9d6f', scallop: '#ffd6a5', eel: '#34a0a4', grape: '#9b5de5', goblet: '#d90429', macaron: '#ff70a6', caviar: '#3d405b', piglet: '#ff8fa3', burger: '#ffb02e', pizza: '#ff5a2e', cake: '#ff8ad5', yeti: '#fff1d0', popgolem: '#4cc9ff', brain: '#7ad0ff', gummygiant: '#ff8a2e', choco: '#8a4a2a', jawbreaker: '#ff5aa0', meatmount: '#c8401f', ribreaper: '#a8501f', turkey: '#ffa02e', kingcrab: '#e63946', kraken: '#24b0ba', lobster: '#d62828', melonbrute: '#ff4d6d', pineking: '#ffb703', durian: '#a7c957', coffeepot: '#6f4e37', waffle: '#e5a93b', cheeseking: '#ff9f1c', shawarma: '#c85a28', tagine: '#d96b27', djinn: '#f4a226', sumobowl: '#e8a848', onigiri: '#f2f5f8', tunashogun: '#e63956', loafbrute: '#c98238', pinqueen: '#e07ac8', ovendragon: '#ff5a2a', calzone: '#e3963e', parmesan: '#f2c94c', lasagna: '#d94828', fondue: '#ffa62b', goudagolem: '#e89020', bluecheese: '#64a6bd', sporebrute: '#8ac926', portobello: '#9c6644', mycelord: '#9d4edd', mochagolem: '#7f4f24', frenchpress: '#7b8fa6', brewdemon: '#c85a20', angler: '#38b6ff', turtlesoup: '#52b788', leviathan: '#1d84b5', boar: '#9e472a', champagne: '#ffd166', gourmetking: '#ffb703' };
  function colorOf(k) { // sauce colour per snack (fallback: average colour of the sprite)
    if (SAUCE[k]) return SAUCE[k]; if (splatCol[k]) return splatCol[k]; if (!ok(k)) return '#ffb46b';
    try { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.drawImage(IMG[k], 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } if (!n) return '#ffb46b'; const m = Math.max(r, g, b) / n || 1, f = Math.min(1.5, 230 / m); return (splatCol[k] = `rgb(${Math.min(255, (r / n) * f) | 0},${Math.min(255, (g / n) * f) | 0},${Math.min(255, (b / n) * f) | 0})`); } catch (err) { return (splatCol[k] = '#ffb46b'); }
  }
  function deathFx(x, y, k, big, sz, face, r, flipSpr) {
    const col = colorOf(k), n = big === 3 ? 46 : big === 2 ? 22 : 9;
    for (let i = 0; i < n; i++) { const a = rnd() * TAU, v = 60 + rnd() * (big === 3 ? 420 : 220); part(x, y - 10, Math.cos(a) * v, Math.sin(a) * v, 0.5, i % 3 ? col : '#fff6c8', (big === 3 ? 12 : 5) + rnd() * 4, i % 3 === 0 ? 1 : 0); }
    G.rings.push({ k: 'pop', x, y: y - 10, r: big === 3 ? 105 : big === 2 ? 52 : 26, life: 0.18, max: 0.18, col });
    const baseFlip = face === 1 ? -1 : 1, flip = flipSpr ? -baseFlip : baseFlip;
    if (G.pops && G.pops.length < 64) G.pops.push({ k, x, y: y + (r || 16) * 0.5, s: sz || (big === 3 ? 160 : big === 2 ? 72 : 46), flip, life: 0.13, max: 0.13 });
    if (!G.decals) G.decals = []; if (G.decals.length > 140) G.decals.shift();
    G.decals.push({ x: x + (rnd() - 0.5) * 8, y: y + 8, r: (big === 3 ? 70 : big === 2 ? 34 : 15) * (0.8 + rnd() * 0.5), col, life: 7, rot: rnd() * TAU, n: 3 + ((rnd() * 4) | 0) });
  }
  function kill(e, chainDepth) {
    e.alive = false; G.kills++; AU.play('kill');
    const kp = e.lastP;
    if (kp && !kp.down) {
      if (kp.ultT <= 0 && kp.ult < 100) kp.ultAcc = Math.min(4.8, (kp.ultAcc || 0) + (e.boss ? 6 : e.elite ? 2.4 : 0.42) * ultChargeMul(kp));
      if (kp.chef === 'rico' && kp.ultT > 0 && (kp.ultHealGot || 0) < kp.st.hp * 0.45) {
        const ha = (chefOf('rico').ult && chefOf('rico').ult.heal) || 2.2;
        kp.hp = Math.min(kp.st.hp, kp.hp + ha); kp.ultHealGot = (kp.ultHealGot || 0) + ha;
        if (rnd() < 0.35) part(kp.x + (rnd() - 0.5) * 24, kp.y - 10, 0, -45, 0.34, '#4cff8a', 4.5, 1);
      }
      if (kp.chef === 'raven') {
        if ((kp.veilT || 0) <= 0) {
          const sk = chefOf('raven').skill, tv = tlOf(kp, 'raven_veil'), need = [sk.kills || 6, 5, 4, 4][tv];
          kp.kStreak = kp.kStreakGap > 0 ? (kp.kStreak || 0) + (e.boss || e.elite ? 3 : 1) : 1;
          kp.kStreakGap = sk.window || 2.8;
          if (kp.kStreak >= need) {
            kp.kStreak = 0; kp.veilT = [sk.dur || 2.0, 2.6, 2.7, 3.2][tv];
            if (G.t > (kp.veilTxtT || 0)) { kp.veilTxtT = G.t + 5; txt(kp.x, kp.y - 74, 'SHADOW VEIL!', '#b57cff'); if (kp === G.p) AU.play('pick'); }
            if (tv >= 2) {
              const vr = 128 * (kp.st.area || 1), vd = 10.5 * sigLvlScale(); srcW = null;
              if (G.rings.length < 180) G.rings.push({ k: 'kwind', x: kp.x, y: kp.y - 8, r: vr, life: 0.26, max: 0.26 });
              for (const e2 of near(kp.x, kp.y, vr, tmp3).slice()) if (e2.alive) hurt(kp, e2, vd, 0, 0, false, { sig: true });
            }
          }
        }
        const tm = tlOf(kp, 'raven_mark');
        if (tm >= 2 && G.shots.length < 140) {
          const nF = tm >= 3 ? 2 : 1, fd = 6.5 * sigLvlScale();
          for (let f = 0; f < nF; f++) {
            const fa = rnd() * TAU;
            G.shots.push({ k: 'rfeather', sig: true, o: kp, x: e.x, y: e.y - 8, vx: Math.cos(fa) * 650, vy: Math.sin(fa) * 650, r: 16, life: 0.85, dmg: fd, hit: new Set(), tgt: null, a: fa, evo: 0 });
          }
        }
      }
    }
    const marcoP = (kp && !kp.down && kp.chef === 'marco') ? kp : G.players.find((q) => !q.down && q.chef === 'marco');
    if (marcoP && G.barrels.length < 10) {
      marcoP.barrelKills = (marcoP.barrelKills || 0) + (e.elite || e.boss ? 4 : 1);
      const needB = tlOf(marcoP, 'marco_barrel') >= 1 ? 16 : 22;
      if (marcoP.barrelKills >= needB) { marcoP.barrelKills = 0; spawnMarcoBarrel(marcoP, e.x, e.y); }
    }
    if (kp && e.lastW) { const wk = kp === G.p ? G.wk : (G.wkBy = G.wkBy || {}, G.wkBy[kp.id] = G.wkBy[kp.id] || {}); wk[e.lastW] = (wk[e.lastW] || 0) + 1; }
    deathFx(e.x, e.y, e.d.sprite, e.boss ? 3 : e.elite ? 2 : 1, e.size, e.face, e.r, !!(e.d && e.d.flipSpr));
    const cd = (chainDepth | 0);
    if (cd < 2 && (e.freezeT || 0) > 0 && e.shatterDmg > 0 && e.shatterP) {
      const sp2 = e.shatterP, sd = e.shatterDmg * 0.55; e.shatterDmg = 0; srcW = null;
      if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y - 8, r: 62, life: 0.2, max: 0.2, col: '#6ef3ff' });
      for (const e2 of near(e.x, e.y, 62, tmp3).slice()) if (e2.alive) hurt(sp2, e2, sd, 0, 0, false, { ult: true, chain: cd + 1 });
    }
    if (cd < 2 && e.burnT > 0) {
      const mp = (e.burnP && e.burnP.chef === 'mei') ? e.burnP : (kp && kp.chef === 'mei' ? kp : null), tp = mp ? tlOf(mp, 'mei_pop') : 0;
      if (mp && tp >= 1) {
        const pr = (tp >= 2 ? 68 : 54) * (mp.st.area || 1), pd = (3.8 + tp * 1.4) * sigLvlScale(); srcW = null;
        if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y - 8, r: pr, life: 0.2, max: 0.2, col: '#ff7a1e' });
        for (const e2 of near(e.x, e.y, pr, tmp3).slice()) if (e2.alive) {
          hurt(mp, e2, pd, 0, 0, false, { sig: true, chain: 2 });
          if (e2.alive && tp >= 2) ignite(mp, e2, 1.8, 2.0 * sigLvlScale(), null, 'sig');
        }
      }
    }
    if (cd < 2 && (e.sugarT > 0 || (e.freezeT || 0) > 0) && kp && kp.chef === 'sofia') {
      const sp = tlOf(kp, 'sofia_pop');
      if (sp >= 1) {
        const pr = (sp >= 2 ? 68 : 54) * (kp.st.area || 1), pd = (4.2 + sp * 1.5) * sigLvlScale(); srcW = null;
        if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y - 8, r: pr, life: 0.2, max: 0.2, col: '#ff7ad9' });
        for (const e2 of near(e.x, e.y, pr, tmp3).slice()) if (e2.alive) {
          hurt(kp, e2, pd, 0, 0, false, { sig: true, chain: 2 });
          if (e2.alive && sp >= 2) { e2.slow = Math.max(e2.slow, 1.4); e2.sugarT = Math.max(e2.sugarT || 0, 1.4); }
        }
      }
    }
    if (cd < 2 && e.burnT > 0) {
      const bp = (e.burnP && e.burnP.chef === 'blaze') ? e.burnP : (kp && kp.chef === 'blaze' ? kp : null), tn = bp ? tlOf(bp, 'blaze_napalm') : 0;
      if (bp && tn >= 2) {
        const pr = 58 * (bp.st.area || 1), pd = (4.2 + tn * 1.5) * sigLvlScale(); srcW = null;
        if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y - 8, r: pr, life: 0.18, max: 0.18, col: '#ff4522' });
        for (const e2 of near(e.x, e.y, pr, tmp3).slice()) if (e2.alive) {
          hurt(bp, e2, pd, 0, 0, false, { sig: true, chain: 2 });
          if (e2.alive && tn >= 3) ignite(bp, e2, 1.6, 2.0 * sigLvlScale(), null, 'sig');
        }
      }
    }
    if (cd < 2 && (e.freezeT || 0) > 0) {
      const np = (kp && kp.chef === 'nika') ? kp : G.players.find((q) => !q.down && q.chef === 'nika'), ts = np ? tlOf(np, 'nika_shatter') : 0;
      if (np && ts >= 1) {
        const pr = (ts >= 3 ? 76 : ts >= 2 ? 64 : 52) * (np.st.area || 1), pd = (3.8 + ts * 1.2) * sigLvlScale(); srcW = null;
        if (G.rings.length < 180) G.rings.push({ k: 'pop', x: e.x, y: e.y - 8, r: pr, life: 0.2, max: 0.2, col: '#6ef3ff' });
        for (const e2 of near(e.x, e.y, pr, tmp3).slice()) if (e2.alive) {
          hurt(np, e2, pd, 0, 0, false, { sig: true, chain: 2 });
          if (e2.alive && ts >= 2) e2.freezeT = Math.max(e2.freezeT || 0, e2.boss ? 0.45 : 0.8);
        }
      }
    }
    if (cd < 2 && (e.shockT || 0) > 0 && kp && kp.chef === 'volt' && tlOf(kp, 'volt_overload') >= 3) {
      const hitA = new Set([e]), pts = [[e.x | 0, (e.y - 10) | 0]], ad = 4.5 * sigLvlScale();
      srcW = null;
      let cur = e;
      for (let k = 0; k < 1; k++) {
        const nx = nearest(cur.x, cur.y, 135, hitA); if (!nx) break;
        hitA.add(nx); pts.push([nx.x | 0, (nx.y - 10) | 0]);
        hurt(kp, nx, ad, 0, 0, false, { sig: true, chain: 2 });
        cur = nx;
      }
      if (pts.length > 1 && G.rings.length < 180) G.rings.push({ k: 'vzap', pts, life: 0.2, max: 0.2 });
    }
    if (G.net && (e.boss || e.elite || rnd() < 0.35)) ev('d', e.x | 0, e.y | 0, e.ti, e.boss ? 3 : e.elite ? 2 : 1);
    if (e.boss || e.elite) { ev('k', e.x | 0, e.y | 0, e.boss ? 1 : 0); (window.__ev = window.__ev || []).push((e.boss ? e.type : 'elite-' + e.type) + '@' + Math.round(G.t)); }
    if (e.boss) {
      if (G.boss === e) G.boss = G.en.find((o) => o.alive && o.boss && o !== e) || null; G.bossKills = (G.bossKills || 0) + 1; if (AU.setTrack) AU.setTrack('run'); G.shake = 16; sfx('boom');
      G.drops.push({ k: 'chest2', x: e.x, y: e.y }, { k: 'chicken', x: e.x + 40, y: e.y, full: 1 }); for (const Q2 of G.players) if (!Q2.down) Q2.hp = Math.min(Q2.st.hp, Q2.hp + Q2.st.hp * 0.6); for (let i = 0; i < 22; i++) G.drops.push({ k: 'coin', x: e.x + (rnd() - 0.5) * 180, y: e.y + (rnd() - 0.5) * 180, v: 5 });
      if (G.n > 1) for (let i = 1; i < G.n; i++) G.drops.push({ k: 'chest2', x: e.x + (rnd() - 0.5) * 140, y: e.y + (rnd() - 0.5) * 140 });
      if (e.d.final && !G.won) { G.won = true; banner(e.d.name.toUpperCase() + ' DEFEATED!', '#4cff8a', 3); G.winT = G.t + 2.2; G.ebul = []; if (!G.endless) for (const Q2 of G.players) Q2.inv = 99; if (PORTAL) PORTAL.happytime(); }
      return;
    }
    if (e.elite) { G.drops.push({ k: 'chest', x: e.x, y: e.y }); return; }
    if (G.stage.rule === 'candy' && rnd() < 0.03) addHaz('candy', e.x, e.y, 40, 5);
    const lk = G.p.st.luck;
    G.gems.push({ x: e.x, y: e.y, v: ([0, 1, 3, 8][e.d.xp] || 1) * (1 + 0.06 * G.si), tier: e.d.xp || 1, mag: null });
    eventHint('xp');
    if (G.gems.length > 320) { const g = G.gems.shift(); G.gems[0].v += g.v; }
    if (G.drops.length > 220) { const i = G.drops.findIndex((o) => o.k === 'coin'); if (i >= 0) { const c = G.drops.splice(i, 1)[0]; G.coins += c.v; } }
    const hurtP = G.players.some((q) => !q.down && q.hp < q.st.hp * 0.68);
    const r = rnd(), chB = hurtP ? 0.0035 + 0.004 * Math.max(help(), freshStage() ? G.sh : 0) : 0, mBonus = marcoP ? 0.045 : 0;
    const cCut = 0.07 + mBonus + lk * 0.04, hCut = cCut + 0.0065 + chB;
    if (r < cCut) G.drops.push({ k: 'coin', x: e.x, y: e.y, v: rnd() < 0.05 + (marcoP ? 0.05 : 0) + lk * 0.05 ? 10 : 1 });
    else if (r < hCut) G.drops.push({ k: 'chicken', x: e.x, y: e.y });
    else if (r < hCut + 0.0015) G.drops.push({ k: 'magnet', x: e.x, y: e.y });
    else if (r < hCut + 0.003) G.drops.push({ k: 'bomb', x: e.x, y: e.y });
  }

  // ================= pickups =================
  function updatePickups(dt) {
    for (const g of G.gems) {
      let P = g.mag; if (!P) { for (const Q2 of G.players) { if (Q2.down) continue; const m = Q2.st.magnet; if ((Q2.x - g.x) ** 2 + (Q2.y - g.y) ** 2 < m * m) { P = g.mag = Q2; break; } } }
      if (P) {
        const dx = P.x - g.x, dy = P.y - g.y, d = Math.hypot(dx, dy) || 1, sp = 520 + (g.sp = (g.sp || 0) + dt * 900);
        g.x += dx / d * sp * dt; g.y += dy / d * sp * dt;
        if (d < 22) {
          g.dead = true; gainXp(g.v); AU.play('gem');
          if (P.chef === 'sofia') {
            const sk = chefOf('sofia').skill, tr = tlOf(P, 'sofia_rush'), needG = tr >= 1 ? 2 : sk.gems, rDur = [sk.dur, 3.8, 4.0, 5.0][tr];
            P.gemChain = P.gemGap > 0 ? (P.gemChain || 0) + 1 : 1; P.gemGap = sk.window;
            if (P.gemChain >= needG) { const was = P.rushT > 0; P.rushT = Math.max(P.rushT || 0, rDur); if (!was && G.t > (P.rushTxtT || 0)) { P.rushTxtT = G.t + 7; txt(P.x, P.y - 74, 'SUGAR RUSH!', '#ff7ad9'); if (P === G.p) AU.play('pick'); } }
          } else if (P.chef === 'volt') {
            addVoltCoffee(P, (chefOf('volt').skill.perGem || 5) * (tlOf(P, 'volt_brew') >= 1 ? 1.22 : 1));
          }
        }
      }
    }
    G.gems = G.gems.filter((g) => !g.dead);
    for (const o of G.drops) {
      let P = o.mag; if (!P) { P = nearestPlayer(o.x, o.y); const pull = o.k === 'coin' ? P.st.magnet * 1.2 : o.k === 'chicken' ? Math.max(68, P.st.magnet * 0.78) : 50; if ((P.x - o.x) ** 2 + (P.y - o.y) ** 2 < pull * pull) o.mag = P; else P = null; }
      if (!P) continue;
      const dx = P.x - o.x, dy = P.y - o.y, d = Math.hypot(dx, dy) || 1; o.x += dx / d * 600 * dt; o.y += dy / d * 600 * dt;
      if (d < 26) {
        o.dead = true;
        if (o.k === 'coin') {
          const mp = P.chef === 'marco' ? P : G.players.find((q) => !q.down && q.chef === 'marco');
          let cv2 = o.v;
          if (mp) {
            const cb = 0.25 + (tlOf(mp, 'marco_brass') >= 2 ? 0.2 : 0);
            cv2 = o.v >= 10 ? Math.round(o.v * (1 + cb)) : o.v + (rnd() < cb ? 1 : 0);
            if (tlOf(mp, 'marco_brass') >= 2) mp.sigCd = Math.max(0.38, (mp.sigCd || 0) - 0.05);
          }
          G.coins += cv2; AU.play('coin'); if (o.v >= 10) txt(P.x, P.y - 60, `+${cv2} JACKPOT!`, '#ffd23e');
        }
        if (o.k === 'chicken') { P.hp = Math.min(P.st.hp, P.hp + P.st.hp * (o.full ? 0.55 : 0.38)); txt(P.x, P.y - 60, '+HP', '#4cff8a'); sfx('pick'); }
        if (o.k === 'magnet') { for (const g of G.gems) g.mag = g.mag || P; for (const c of G.drops) if (c.k === 'coin') c.mag = c.mag || P; sfx('pick'); }
        if (o.k === 'bomb') nuke(P);
        if (o.k === 'chest' || o.k === 'chest2') { if (G.paused && G.n === 1) { o.dead = false; o.mag = null; continue; } openChest(P, o.k === 'chest2'); }
      }
    }
    G.drops = G.drops.filter((o) => !o.dead);
  }
  function gainXp(v) {
    G.xp += (v * (G.t < 120 ? 1.2 : 1)) / thin(); let up = 0; // gems are worth more while the crowd is thinned in the gentle opening 2 minutes
    while (G.xp >= G.need) { G.xp -= G.need; G.lvl++; G.need = Math.round((7 + (G.lvl - 1) * 4.5 + Math.pow(G.lvl - 1, 1.78) + 0.6 * Math.max(0, G.lvl - 20) ** 2) * (G.lvl > 5 ? 1.25 : 1) * (G.lvl > 12 ? 1.2 : 1) * (G.n > 1 ? 1.8 : 1)); up++; }
    if (!up) return;
    let any = false;
    for (const P of G.players) { if (canUpgrade(P)) { P.queue += up; any = true; } else { G.coins += 6 * up; txt(P.x, P.y - 70, `LEVEL UP! +${6 * up} coins`, '#ffd23e'); } }
    sfx('level'); if (any && G.paused !== 'revive' && G.paused !== 'chest') { G.paused = 'level'; setTimeout(serveCards, BOT ? 0 : 140); }
  }
  const partPool = [], fxPool = [], gmarkPool = [];
  function txt(x, y, s, col) { G.texts.push({ x, y, s, col, life: 1.2, big: true }); ev('t', x | 0, y | 0, s, col); }
  function part(x, y, vx, vy, life, col, size, add, shape, grav) {
    if (!G || G.parts.length >= 460) return;
    const p = partPool.length ? partPool.pop() : {};
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.col = col; p.size = size; p.add = add ? 1 : 0; p.shape = shape || 0; p.grav = grav || 0;
    G.parts.push(p);
  }
  function addFx(k, x, y, s0, s1, life, opt) {
    if (!G || !G.fx) return null;
    let o;
    if (G.fx.length >= 148) {
      let idx = 0;
      for (let i = 0; i < G.fx.length; i++) if (!G.fx[i].ult) { idx = i; break; }
      o = G.fx.splice(idx, 1)[0];
    } else o = fxPool.length ? fxPool.pop() : {};
    const op = opt || {};
    o.k = k; o.x = x; o.y = y; o.s0 = s0; o.s1 = s1; o.life = life; o.max = Math.max(0.01, life);
    o.delay = op.delay || 0; o.rot = op.rot || 0; o.vrot = op.vrot || 0;
    o.col = op.col || null; o.col2 = op.col2 || '#ffffff'; o.mix = op.mix !== undefined ? op.mix : (op.col ? 0.48 : 0);
    o.blend = op.blend || 'lighter'; o.layer = op.layer || 0; o.flat = op.flat || 0;
    o.flipY = !!op.flipY; o.alpha = op.alpha !== undefined ? op.alpha : 1; o.ease = op.ease || 0;
    o.wMul = op.wMul || 1;
    o.follow = op.follow || null; o.ox = op.ox || 0; o.oy = op.oy || 0; o.ult = !!op.ult;
    G.fx.push(o); return o;
  }
  function addGMark(kind, x, y, r, rot, col, col2, life) {
    if (!G || !G.gmarks) return;
    const m = G.gmarks.length >= 72 ? G.gmarks.shift() : (gmarkPool.length ? gmarkPool.pop() : {});
    m.kind = kind; m.x = x; m.y = y; m.r = r; m.rot = rot || 0; m.col = col || '#ffb02e'; m.col2 = col2 || '#1a0b16';
    m.life = life || 1.6; m.max = m.life;
    G.gmarks.push(m);
  }
  const reducedFlash = () => typeof S.reduceFlash === 'boolean' ? S.reduceFlash
    : (PORTAL?.isMobile?.() || matchMedia('(pointer: coarse)').matches);
  const WIDE_ULT_ALPHA = 0.7;
  let lastFlash = -Infinity;
  function triggerFlash(col, peak, dur, ult = false) {
    const now = performance.now();
    if (!G || reducedFlash() || now - lastFlash < 1200) return;
    const [r, g, b] = hexRgb(col || '#ffd23e');
    const maxA = Math.min(0.09, peak || 0.08), d = Math.min(0.12, dur || 0.1);
    lastFlash = now;
    G.scrFlash = { r, g, b, peak: maxA * (ult ? WIDE_ULT_ALPHA : 1), life: d, max: d };
  }
  function triggerHitStop(dur) {
    if (!G || G.n > 1 || G.net || ROLE !== 'solo' || G.hitStopCd > 0) return;
    G.hitStop = Math.max(G.hitStop || 0, Math.min(0.046, dur || 0.032));
    G.hitStopCd = 0.38;
  }
  function drawFxFallback(k, sz, col, col2, wMul) {
    const c1 = col || '#ff8a2e', c2 = col2 || '#fff4b8', R = sz * 0.5, wm = wMul || 1;
    cx.lineJoin = 'round'; cx.lineCap = 'round';
    if (k === 'fx_slash') { // crescent bulging right (+X)
      cx.beginPath(); cx.arc(-R * 0.22, 0, R, -1.24, 1.24); cx.arc(-R * 0.52, 0, R * 0.84, 1.06, -1.06, true); cx.closePath();
      cx.fillStyle = c1; cx.fill(); cx.lineWidth = Math.max(2, sz * 0.028); cx.strokeStyle = '#1a0b16'; cx.stroke();
      cx.beginPath(); cx.arc(-R * 0.2, 0, R * 0.94, -0.96, 0.96); cx.arc(-R * 0.42, 0, R * 0.82, 0.84, -0.84, true); cx.closePath();
      cx.fillStyle = c2; cx.fill();
      cx.strokeStyle = '#ffffff'; cx.lineWidth = Math.max(1.8, sz * 0.024);
      cx.beginPath(); cx.arc(-R * 0.22, 0, R * 0.93, -0.78, 0.78); cx.stroke();
    } else if (k === 'fx_blast') { // comic explosion burst
      cx.fillStyle = c1; cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(2.2, sz * 0.03);
      cx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = i * TAU / 16, rr = R * (i % 2 === 0 ? 1 : (i % 4 === 1 ? 0.62 : 0.74));
        i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = c2; cx.beginPath();
      for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + 0.2, rr = R * (i % 2 ? 0.36 : 0.66); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.fill();
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(0, 0, R * 0.28, 0, TAU); cx.fill();
    } else if (k === 'fx_dragon') { // fierce fire dragon head facing right (+X)
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(2.4, sz * 0.03);
      // flame mane & horns swept back
      cx.fillStyle = c1;
      cx.beginPath(); cx.moveTo(-R * 0.15, -R * 0.25); cx.lineTo(-R * 0.98, -R * 0.82); cx.lineTo(-R * 0.52, -R * 0.18); cx.lineTo(-R * 1.02, -R * 0.42); cx.lineTo(-R * 0.48, R * 0.15); cx.lineTo(-R * 0.88, R * 0.66); cx.lineTo(-R * 0.1, R * 0.32); cx.closePath(); cx.fill(); cx.stroke();
      // upper snout & lower roaring jaw
      cx.fillStyle = c1;
      cx.beginPath(); cx.moveTo(-R * 0.36, -R * 0.32); cx.quadraticCurveTo(R * 0.35, -R * 0.56, R * 0.96, -R * 0.12); cx.lineTo(R * 0.45, R * 0.02); cx.lineTo(R * 0.86, R * 0.36); cx.quadraticCurveTo(R * 0.18, R * 0.52, -R * 0.38, R * 0.28); cx.closePath(); cx.fill(); cx.stroke();
      // hot mouth fire & glowing eye + whisker
      cx.fillStyle = c2; cx.beginPath(); cx.moveTo(R * 0.18, -R * 0.04); cx.lineTo(R * 0.84, -R * 0.06); cx.lineTo(R * 0.68, R * 0.22); cx.closePath(); cx.fill();
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.ellipse(R * 0.18, -R * 0.2, R * 0.16, R * 0.09, -0.2, 0, TAU); cx.fill();
      cx.strokeStyle = c2; cx.lineWidth = Math.max(2, sz * 0.025);
      cx.beginPath(); cx.moveTo(R * 0.62, -R * 0.18); cx.quadraticCurveTo(R * 0.92, -R * 0.68, R * 0.35, -R * 0.88); cx.stroke();
    } else if (k === 'fx_flame') { // flame jet left (0,0) to right (+sz, 0)
      const L2 = sz, H2 = sz * 0.36;
      cx.fillStyle = c1;
      cx.beginPath(); cx.moveTo(0, 0); cx.quadraticCurveTo(L2 * 0.28, -H2 * 1.05, L2 * 0.72, -H2 * 0.52); cx.lineTo(L2, 0); cx.lineTo(L2 * 0.66, H2 * 0.18); cx.lineTo(L2 * 0.86, H2 * 0.48); cx.quadraticCurveTo(L2 * 0.3, H2 * 1.02, 0, 0); cx.closePath(); cx.fill();
      cx.fillStyle = c2;
      cx.beginPath(); cx.moveTo(L2 * 0.04, 0); cx.quadraticCurveTo(L2 * 0.32, -H2 * 0.56, L2 * 0.76, 0); cx.quadraticCurveTo(L2 * 0.32, H2 * 0.56, L2 * 0.04, 0); cx.closePath(); cx.fill();
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.ellipse(L2 * 0.22, 0, L2 * 0.2, H2 * 0.22, 0, 0, TAU); cx.fill();
    } else if (k === 'fx_ice') { // upward crystal ice spikes anchored at base (0, 0) -> (0, -sz)
      const H2 = sz * 0.92, W2 = sz * 0.32;
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(2, sz * 0.026);
      for (const [ox, ang, sc] of [[-W2 * 0.52, -0.24, 0.66], [W2 * 0.52, 0.24, 0.68], [0, 0, 1]]) {
        cx.save(); cx.translate(ox, 0); cx.rotate(ang);
        const h = H2 * sc, w = W2 * 0.56 * sc;
        cx.fillStyle = c1;
        cx.beginPath(); cx.moveTo(0, -h); cx.lineTo(w, -h * 0.32); cx.lineTo(w * 0.76, 4); cx.lineTo(-w * 0.76, 4); cx.lineTo(-w, -h * 0.32); cx.closePath(); cx.fill(); cx.stroke();
        cx.fillStyle = c2; cx.beginPath(); cx.moveTo(0, -h + 2); cx.lineTo(w - 2, -h * 0.32); cx.lineTo(0, 2); cx.closePath(); cx.fill();
        cx.restore();
      }
    } else if (k === 'fx_bolt') { // vertical lightning striking down onto (0, 0)
      const H2 = sz, rw = R * wm;
      const pts = [[rw * 0.16, -H2], [-rw * 0.28, -H2 * 0.68], [rw * 0.24, -H2 * 0.42], [-rw * 0.18, -H2 * 0.2], [0, 0]];
      cx.strokeStyle = c1; cx.lineWidth = Math.max(6, sz * 0.085 * wm);
      cx.beginPath(); pts.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
      cx.strokeStyle = c2; cx.lineWidth = Math.max(3.2, sz * 0.044 * wm); cx.stroke();
      cx.strokeStyle = '#ffffff'; cx.lineWidth = Math.max(1.8, sz * 0.02 * wm); cx.stroke();
      cx.fillStyle = '#ffffff'; cx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = rw * (i % 2 ? 0.16 : 0.46); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.fill();
    } else if (k === 'fx_ring') { // shockwave ring from above
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(4, sz * 0.075); cx.beginPath(); cx.arc(0, 0, R * 0.88, 0, TAU); cx.stroke();
      cx.strokeStyle = c1; cx.lineWidth = Math.max(2.6, sz * 0.048); cx.beginPath(); cx.arc(0, 0, R * 0.88, 0, TAU); cx.stroke();
      cx.strokeStyle = c2; cx.lineWidth = Math.max(1.4, sz * 0.02); cx.beginPath(); cx.arc(0, 0, R * 0.82, 0, TAU); cx.stroke();
    } else if (k === 'fx_splash') { // soup splash crown ring
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(3, sz * 0.042); cx.fillStyle = c1;
      cx.beginPath();
      for (let i = 0; i < 16; i++) { const a = i * TAU / 16, rr = R * (i % 2 ? 0.78 : 0.98); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.arc(0, 0, R * 0.62, 0, TAU, true); cx.fill(); cx.stroke();
      cx.strokeStyle = c2; cx.lineWidth = Math.max(2, sz * 0.026); cx.beginPath(); cx.arc(0, 0, R * 0.82, 0, TAU); cx.stroke();
    } else if (k === 'fx_shadow') { // swirling blade storm
      for (let i = 0; i < 5; i++) {
        cx.save(); cx.rotate(i * TAU / 5);
        cx.fillStyle = i % 2 ? c2 : c1; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.2;
        cx.beginPath(); cx.arc(0, 0, R * 0.94, -0.15, 1.05); cx.arc(R * 0.16, 0, R * 0.74, 0.95, -0.05, true); cx.closePath(); cx.fill(); cx.stroke();
        cx.restore();
      }
    } else if (k === 'fx_sugar') { // frost & candy crystal burst
      cx.fillStyle = c1; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.4;
      cx.beginPath();
      for (let i = 0; i < 16; i++) { const a = i * TAU / 16, rr = R * (i % 4 === 0 ? 0.98 : i % 2 === 0 ? 0.74 : 0.34); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = c2; cx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.39, rr = R * (i % 2 ? 0.24 : 0.62); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.fill();
    } else if (k === 'fx_gold') { // golden sunburst
      cx.fillStyle = c1;
      cx.beginPath();
      for (let i = 0; i < 24; i++) { const a = i * TAU / 24, rr = R * (i % 2 ? 0.44 : (i % 4 === 0 ? 0.98 : 0.78)); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.fill();
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(0, 0, R * 0.34, 0, TAU); cx.fill();
    } else if (k === 'fx_impact') { // punchy hit star
      cx.fillStyle = c1; cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(2, sz * 0.032);
      cx.beginPath();
      for (let i = 0; i < 12; i++) { const a = i * TAU / 12, rr = R * (i % 2 ? 0.24 : (i % 4 === 0 ? 1 : 0.72)); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = '#ffffff'; cx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = R * (i % 2 ? 0.15 : 0.52); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      cx.closePath(); cx.fill();
    } else if (k === 'fx_cannon') { // flaming meatball flying right (+X)
      const r = R * 0.52;
      cx.fillStyle = c1;
      cx.beginPath(); cx.moveTo(r * 0.4, r * 0.85); cx.quadraticCurveTo(-R * 0.55, r * 0.72, -R, 0); cx.quadraticCurveTo(-R * 0.55, -r * 0.72, r * 0.4, -r * 0.85); cx.arc(r * 0.35, 0, r * 0.85, -Math.PI * 0.5, Math.PI * 0.5); cx.closePath(); cx.fill();
      cx.fillStyle = c2; cx.beginPath(); cx.moveTo(r * 0.3, r * 0.48); cx.lineTo(-R * 0.65, 0); cx.lineTo(r * 0.3, -r * 0.48); cx.closePath(); cx.fill();
      cx.fillStyle = '#a8381c'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.6;
      cx.beginPath(); cx.arc(r * 0.35, 0, r * 0.76, 0, TAU); cx.fill(); cx.stroke();
      cx.fillStyle = '#fff3b0'; cx.beginPath(); cx.arc(r * 0.5, -r * 0.22, r * 0.24, 0, TAU); cx.fill();
    } else if (k === 'fx_vortex') { // whirlwind from above
      cx.lineWidth = Math.max(2.6, sz * 0.036);
      for (let arm = 0; arm < 4; arm++) {
        const a0 = arm * TAU / 4;
        cx.strokeStyle = arm % 2 ? c2 : c1;
        cx.beginPath();
        for (let s = 0; s <= 12; s++) {
          const f = s / 12, rr = R * (0.16 + f * 0.82), aa = a0 + f * 2.15;
          s ? cx.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr) : cx.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
        }
        cx.stroke();
      }
      cx.strokeStyle = '#ffffff'; cx.lineWidth = Math.max(1.6, sz * 0.018);
      cx.beginPath(); cx.arc(0, 0, R * 0.62, 0.2, 2.2); cx.arc(0, 0, R * 0.62, 3.34, 5.34); cx.stroke();
    }
  }
  function drawFxUnit(k, x, y, sz, rot, col, col2, al, blend, mix, flipY, flat, wMul) {
    if (al <= 0.01 || sz <= 2) return;
    const wm = wMul || 1;
    cx.save();
    cx.translate(x, y);
    if (flat) cx.scale(1, flat);
    if (rot) cx.rotate(rot);
    if (flipY) cx.scale(1, -1);
    cx.globalCompositeOperation = blend || 'lighter';
    cx.globalAlpha = clamp(al, 0, 1);
    const im = fxImg(k, sz * ZOOM * DPR, mix > 0 ? col : null, mix);
    if (im) {
      let dw, dh, ox, oy;
      if (k === 'fx_flame') { dh = sz * 0.72; dw = Math.max(sz, dh * (im.width / im.height)); ox = -dw * 0.08; oy = -dh * 0.5; }
      else if (k === 'fx_ice') { dh = sz; dw = dh * (im.width / im.height) * wm; ox = -dw * 0.5; oy = -dh * 0.88; }
      else if (k === 'fx_bolt') { dh = sz; dw = dh * (im.width / im.height) * wm; ox = -dw * 0.5; oy = -dh * 0.93; }
      else if (k === 'fx_cannon') { dh = sz * 0.68; dw = dh * (im.width / im.height); ox = -dw * 0.62; oy = -dh * 0.5; }
      else {
        const ar = im.width / im.height;
        if (ar >= 1) { dw = sz; dh = sz / ar; } else { dh = sz; dw = sz * ar; }
        ox = k === 'fx_slash' ? -dw * 0.36 : -dw * 0.5; oy = -dh * 0.5;
      }
      cx.drawImage(im, ox, oy, dw, dh);
    } else drawFxFallback(k, sz, col, col2, wm);
    cx.restore();
    cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
  }
  function drawFxLayer(layerIdx, camX, camY, vw, vh) {
    if (!G || !G.fx || !G.fx.length) return;
    for (let i = 0; i < G.fx.length; i++) {
      const f = G.fx[i];
      if (f.delay > 0 || f.layer !== layerIdx) continue;
      const fxX = f.follow ? f.follow.x + f.ox : f.x, fxY = f.follow ? f.follow.y + f.oy : f.y;
      const maxS = Math.max(f.s0, f.s1) * 1.1 + 40;
      if (fxX + maxS < camX || fxX - maxS > camX + vw || fxY + maxS < camY || fxY - maxS > camY + vh) continue;
      const t = clamp(1 - f.life / f.max, 0, 1);
      let e, al;
      if (f.ease === 1) { // elastic pop out
        e = t < 0.35 ? (t / 0.35) * 1.14 : 1.14 - 0.14 * ((t - 0.35) / 0.65);
        al = (t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 0.85)) * f.alpha;
      } else if (f.ease === 2) { // sharp wind-up glint
        e = Math.sin(t * Math.PI);
        al = (1 - t * t) * f.alpha;
      } else { // smooth cubic ease-out
        e = 1 - (1 - t) * (1 - t) * (1 - t);
        al = (t < 0.09 ? t / 0.09 : Math.pow(1 - t, 0.9)) * f.alpha;
      }
      const sz = f.s0 + (f.s1 - f.s0) * e;
      if (f.ult && Math.max(f.s0, f.s1) >= Math.max(vw, vh)) al *= WIDE_ULT_ALPHA;
      const rot = f.rot + f.vrot * (f.max - f.life);
      drawFxUnit(f.k, fxX, fxY, sz, rot, f.col, f.col2, al, f.blend, f.mix, f.flipY, f.flat, f.wMul);
    }
  }
  function drawGMarks(camX, camY, vw, vh) {
    if (!G || !G.gmarks || !G.gmarks.length) return;
    for (let i = 0; i < G.gmarks.length; i++) {
      const m = G.gmarks[i], R = m.r;
      if (m.x + R < camX || m.x - R > camX + vw || m.y + R < camY || m.y - R > camY + vh) continue;
      const al = clamp(m.life / Math.min(0.9, m.max), 0, 1);
      cx.save(); cx.translate(m.x, m.y); cx.scale(1, 0.62); if (m.rot) cx.rotate(m.rot);
      cx.lineCap = 'round'; cx.lineJoin = 'round';
      if (m.kind === 'gouge') {
        for (let g = -1; g <= 1; g++) {
          const off = g * R * 0.24;
          cx.globalAlpha = 0.48 * al; cx.strokeStyle = '#140812'; cx.lineWidth = 5.5;
          cx.beginPath(); cx.arc(-R * 0.25, off, R * 0.82, -0.68, 0.68); cx.stroke();
          cx.globalAlpha = 0.56 * al; cx.strokeStyle = m.col; cx.lineWidth = 2.4; cx.stroke();
        }
      } else if (m.kind === 'scorch') {
        cx.globalAlpha = 0.42 * al; cx.fillStyle = '#140a10';
        cx.beginPath(); cx.arc(0, 0, R * 0.82, 0, TAU); cx.fill();
        cx.globalAlpha = 0.46 * al; cx.strokeStyle = m.col; cx.lineWidth = 3; cx.setLineDash([7, 6]);
        cx.beginPath(); cx.arc(0, 0, R * 0.72, 0, TAU); cx.stroke(); cx.setLineDash([]);
      } else if (m.kind === 'crater') {
        cx.globalAlpha = 0.16 * al; cx.fillStyle = '#160b10';
        cx.beginPath(); cx.arc(0, 0, R * 0.38, 0, TAU); cx.fill();
        for (let c = 0; c < 7; c++) {
          const ca = c * TAU / 7 + 0.2, cr = R * (c % 2 ? 0.78 : 0.98);
          cx.globalAlpha = 0.62 * al; cx.strokeStyle = '#140812'; cx.lineWidth = 5.2;
          cx.beginPath(); cx.moveTo(Math.cos(ca) * R * 0.16, Math.sin(ca) * R * 0.16); cx.lineTo(Math.cos(ca + 0.1) * cr * 0.58, Math.sin(ca + 0.1) * cr * 0.58); cx.lineTo(Math.cos(ca - 0.05) * cr, Math.sin(ca - 0.05) * cr); cx.stroke();
          cx.strokeStyle = m.col; cx.lineWidth = 2.6; cx.stroke();
        }
      } else if (m.kind === 'quake_fissure') {
        const pulse = 0.88 + Math.sin(G.t * 10 + m.rot * 3) * 0.12;
        for (const rf of [0.44, 0.76]) {
          cx.globalAlpha = 0.52 * al; cx.strokeStyle = '#140812'; cx.lineWidth = 6.5;
          cx.beginPath();
          for (let s = 0; s < 10; s++) {
            const a0 = s * TAU / 10 + rf, a1 = a0 + 0.42;
            cx.moveTo(Math.cos(a0) * R * rf, Math.sin(a0) * R * rf);
            cx.lineTo(Math.cos((a0 + a1) * 0.5) * R * (rf + 0.03), Math.sin((a0 + a1) * 0.5) * R * (rf + 0.03));
            cx.lineTo(Math.cos(a1) * R * rf, Math.sin(a1) * R * rf);
          }
          cx.stroke();
          cx.strokeStyle = '#c98a5a'; cx.lineWidth = 3.2; cx.stroke();
        }
        for (let c = 0; c < 8; c++) {
          const ca = c * TAU / 8 + 0.16, cr = R * (c % 2 ? 0.86 : 1.0);
          const x1 = Math.cos(ca) * R * 0.12, y1 = Math.sin(ca) * R * 0.12;
          const x2 = Math.cos(ca + 0.1) * cr * 0.44, y2 = Math.sin(ca + 0.1) * cr * 0.44;
          const x3 = Math.cos(ca - 0.06) * cr * 0.74, y3 = Math.sin(ca - 0.06) * cr * 0.74;
          const x4 = Math.cos(ca + 0.04) * cr, y4 = Math.sin(ca + 0.04) * cr;
          const fx = Math.cos(ca + 0.26) * cr * 0.82, fy = Math.sin(ca + 0.26) * cr * 0.82;
          cx.globalAlpha = 0.64 * al; cx.strokeStyle = '#140812'; cx.lineWidth = 8.5;
          cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.lineTo(x3, y3); cx.lineTo(x4, y4);
          cx.moveTo(x2, y2); cx.lineTo(fx, fy); cx.stroke();
          cx.strokeStyle = m.col2 || '#c98a5a'; cx.lineWidth = 4.6; cx.stroke();
          cx.globalAlpha = 0.58 * al * pulse; cx.strokeStyle = '#ff8a2e'; cx.lineWidth = 2.2; cx.stroke();
        }
      } else if (m.kind === 'frost') {
        cx.globalAlpha = 0.36 * al; cx.strokeStyle = m.col || '#6ef3ff'; cx.lineWidth = 2.6;
        cx.beginPath(); cx.arc(0, 0, R * 0.76, 0, TAU); cx.stroke();
        cx.globalAlpha = 0.42 * al; cx.strokeStyle = m.col2 && m.col2 !== '#ffffff' ? m.col2 : '#bfefff'; cx.lineWidth = 1.8;
        for (let s = 0; s < 3; s++) {
          const a = s * Math.PI / 3, dx = Math.cos(a) * R * 0.84, dy = Math.sin(a) * R * 0.84;
          cx.beginPath(); cx.moveTo(-dx, -dy); cx.lineTo(dx, dy); cx.stroke();
        }
      } else if (m.kind === 'char') {
        cx.globalAlpha = 0.42 * al; cx.fillStyle = '#16090e';
        roundPath(-R * 0.15, -R * 0.22, R * 1.25, R * 0.44, R * 0.2); cx.fill();
        cx.globalAlpha = 0.5 * al; cx.strokeStyle = m.col; cx.lineWidth = 2.6;
        cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(R * 0.95, 0); cx.stroke();
      } else if (m.kind === 'broth') {
        cx.globalAlpha = 0.44 * al; cx.strokeStyle = m.col; cx.lineWidth = 2.8;
        cx.beginPath(); cx.arc(0, 0, R * 0.88, 0, TAU); cx.stroke();
        cx.globalAlpha = 0.32 * al; cx.strokeStyle = m.col2 || '#fff4c2'; cx.lineWidth = 2;
        cx.beginPath(); cx.arc(0, 0, R * 0.54, 0, TAU); cx.stroke();
      } else if (m.kind === 'cut') {
        cx.globalAlpha = 0.55 * al; cx.strokeStyle = '#140812'; cx.lineWidth = 6;
        cx.beginPath(); cx.moveTo(-R, 0); cx.lineTo(R, 0); cx.stroke();
        cx.globalAlpha = 0.75 * al; cx.strokeStyle = m.col; cx.lineWidth = 2.8; cx.stroke();
        cx.strokeStyle = '#ffffff'; cx.lineWidth = 1.2; cx.stroke();
      } else if (m.kind === 'gold') {
        cx.globalAlpha = 0.44 * al; cx.strokeStyle = m.col; cx.lineWidth = 3;
        cx.beginPath(); cx.arc(0, 0, R * 0.86, 0, TAU); cx.stroke();
        cx.globalAlpha = 0.36 * al; cx.strokeStyle = '#ffd23e'; cx.lineWidth = 2;
        cx.beginPath(); for (let s = 0; s < 8; s++) { const a = s * TAU / 8, rr = R * (s % 2 ? 0.45 : 0.74); s ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } cx.closePath(); cx.stroke();
      } else if (m.kind === 'rune') {
        cx.globalAlpha = 0.46 * al; cx.strokeStyle = m.col; cx.lineWidth = 2.8;
        cx.beginPath(); cx.arc(0, 0, R * 0.82, -1.2, 1.9); cx.stroke();
        cx.strokeStyle = m.col2 || '#3ee6d0'; cx.lineWidth = 2;
        cx.beginPath(); cx.arc(0, 0, R * 0.54, 1.9, 5.0); cx.stroke();
      } else if (m.kind === 'zap') {
        for (let b = 0; b < 6; b++) {
          const a = b * TAU / 6 + 0.25, x1 = Math.cos(a + 0.18) * R * 0.44, y1 = Math.sin(a + 0.18) * R * 0.44;
          const x2 = Math.cos(a - 0.12) * R * 0.74, y2 = Math.sin(a - 0.12) * R * 0.74;
          const x3 = Math.cos(a + 0.06) * R * 0.98, y3 = Math.sin(a + 0.06) * R * 0.98;
          cx.globalAlpha = 0.5 * al; cx.strokeStyle = '#140812'; cx.lineWidth = 5.2;
          cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(x1, y1); cx.lineTo(x2, y2); cx.lineTo(x3, y3); cx.stroke();
          cx.globalAlpha = 0.54 * al; cx.strokeStyle = b % 2 ? (m.col2 || '#6ef3ff') : (m.col || '#ffe033'); cx.lineWidth = 2.6; cx.stroke();
        }
      }
      cx.restore();
    }
    cx.globalAlpha = 1;
  }
  function banner(text, col, dur) { if (!text) return; G.banner = { text, col, life: dur || 2 }; ev('n', text, col, dur || 2); }

  // ================= upgrades / cards =================
  const evoReady = (P) => P.ws.filter((w) => !w.evo && w.lv >= D.MAX_WEAPON_LV && D.EVOLVE[w.id] && P.ps[D.EVOLVE[w.id].with]);
  const availTalents = (P) => (chefOf(P.chef).talents || []).filter((t) => tlOf(P, t.id) < D.MAX_TALENT_LV);
  function canUpgrade(P) {
    return P.ws.some((w) => w.lv < D.MAX_WEAPON_LV) || P.ws.length < D.MAX_WEAPONS || Object.values(P.ps).some((l) => l < D.MAX_PASSIVE_LV) || Object.keys(P.ps).length < D.MAX_PASSIVES || evoReady(P).length > 0 || availTalents(P).length > 0;
  }
  function rollRarity(P) { const l = P.st.luck, r = rnd(); if (r < 0.025 + 0.04 * l) return 3; if (r < 0.09 + 0.09 * l) return 2; if (r < 0.3 + 0.12 * l) return 1; return 0; }
  function options(P, n, isLvUp) {
    const pool = [], avT = availTalents(P);
    for (const t of avT) pool.push({ kind: 't', id: t.id, wt: 3.4 });
    for (const w of P.ws) if (w.lv < D.MAX_WEAPON_LV) pool.push({ kind: 'w', id: w.id, wt: 3.8 });
    if (P.ws.length < D.MAX_WEAPONS) for (const id of Object.keys(D.WEAPONS)) if (!Wof(P, id) && (!D.WEAPONS[id].unlock || P.unl.includes(id))) pool.push({ kind: 'w', id, wt: 2.0 });
    for (const [id, lv] of Object.entries(P.ps)) if (lv < D.MAX_PASSIVE_LV) pool.push({ kind: 'p', id, wt: 2.4 });
    if (Object.keys(P.ps).length < D.MAX_PASSIVES) for (const id of Object.keys(D.PASSIVES)) if (!P.ps[id]) pool.push({ kind: 'p', id, wt: 1.6 });
    for (const w of evoReady(P)) pool.push({ kind: 'e', id: w.id, wt: 5.5 });
    const out = [];
    while (out.length < n && pool.length) { const tot = pool.reduce((a, b) => a + b.wt, 0); let r = rnd() * tot, i = 0; for (; i < pool.length - 1; i++) { r -= pool[i].wt; if (r <= 0) break; } const o = pool.splice(i, 1)[0]; o.rar = o.kind === 't' ? 2 : rollRarity(P); out.push(o); }
    while (out.length < n) out.push(out.length % 2 ? { kind: 'heal', rar: 0 } : { kind: 'gold', rar: rollRarity(P) });
    // Guarantee at least one hero talent card at least every second level-up while talents remain
    if (isLvUp && avT.length > 0 && !out.some((o) => o.kind === 't') && (P.talGap || 0) >= 1) {
      const t = pick(avT); let ri = out.length - 1;
      while (ri > 0 && out[ri].kind === 'e') ri--;
      out[ri] = { kind: 't', id: t.id, rar: 2 };
    }
    return out;
  }
  const goldAmt = (o) => Math.round(5 * D.RARITY[o.rar].mult * (1 + G.t / 120));
  function cardInfo(P, o) { // plain object, also sent to guests
    if (o.kind === 't') {
      const chef = chefOf(P.chef), t = (chef.talents || []).find((x) => x.id === o.id) || chef.talents[0];
      const cur = tlOf(P, t.id), to = Math.min(D.MAX_TALENT_LV, cur + 1);
      return { kind: 't', id: t.id, rar: 2, col: chef.color, rname: 'HERO', hero: true, cur, to, icon: t.icon, name: t.name, tag: cur ? `TALENT ${cur} → ${to}` : 'HERO TALENT', text: t.lv[Math.min(cur, t.lv.length - 1)] };
    }
    const R = D.RARITY[o.rar], base = { kind: o.kind, rar: o.rar, col: R.col, rname: R.name };
    if (o.kind === 'w') {
      const def = D.WEAPONS[o.id], w = Wof(P, o.id), cur = w ? w.lv : 0, to = Math.min(D.MAX_WEAPON_LV, cur + (o.rar >= 2 || (o.rar >= 1 && cur <= 2) ? 2 : 1)); const lines = [];
      for (let l = cur + 1; l <= to; l++) lines.push(def.lv[l - 1]);
      const ev = D.EVOLVE[o.id], ep = ev && D.PASSIVES[ev.with];
      return { ...base, icon: def.icon, name: def.name, tag: w ? `LV ${cur} → ${to}` : 'NEW!', text: w ? lines.join(' · ') : def.desc, evo: ep ? { icon: ep.icon, name: ep.name, have: !!P.ps[ev.with] } : null };
    }
    if (o.kind === 'p') {
      const def = D.PASSIVES[o.id], cur = P.ps[o.id] || 0, val = def.per * R.mult;
      return { ...base, icon: def.icon, name: def.name, tag: cur ? `LV ${cur} → ${cur + 1}` : 'NEW!', text: def.stat === 'armor' ? `+${Math.round(val)} Armor, +10% Area` : def.desc.replace(/\d+%/, `${Math.round(val * 100)}%`) };
    }
    if (o.kind === 'e') { const ev = D.EVOLVE[o.id]; return { kind: 'e', rar: 3, col: '#ffb400', rname: 'EVOLUTION', icon: ev.icon || D.WEAPONS[o.id].icon, name: ev.name, tag: 'EVOLVE!', text: ev.desc, evolve: true }; }
    if (o.kind === 'gold') return { ...base, icon: 'coin', name: 'Tip Jar', tag: 'BONUS', text: `+${goldAmt(o)} team coins` };
    return { ...base, icon: 'chicken', name: 'Midnight Snack', tag: 'BONUS', text: 'Heal 50% HP', col: D.RARITY[0].col, rname: D.RARITY[0].name };
  }
  function apply(P, o) {
    if (o.kind === 't') {
      const chef = chefOf(P.chef), t = (chef.talents || []).find((x) => x.id === o.id);
      if (t) {
        P.tl[t.id] = clamp((P.tl[t.id] || 0) + 1, 1, D.MAX_TALENT_LV);
        txt(P.x, P.y - 76, `${t.name.toUpperCase()} LV ${P.tl[t.id]}!`, chef.color);
      }
      P.st = stats(P); if (P === G.p) renderLoadout(); return;
    }
    if (o.kind === 'e') { const w = Wof(P, o.id); if (w) { w.evo = true; if (P === G.p) { discover(o.id); if (PORTAL) PORTAL.happytime(); } txt(P.x, P.y - 90, D.EVOLVE[o.id].name.toUpperCase() + '!', '#ffb400'); boom(P.x, P.y, 160, 30); sfx('evolve'); } P.st = stats(P); if (P === G.p) renderLoadout(); return; }
    if (o.kind === 'w') { let w = Wof(P, o.id); if (!w) { if (P.ws.length >= D.MAX_WEAPONS) { G.coins += goldAmt(o); return; } addWeapon(P, o.id); w = Wof(P, o.id); if (o.rar >= 1) w.lv = Math.min(D.MAX_WEAPON_LV, w.lv + 1); } else w.lv = Math.min(D.MAX_WEAPON_LV, w.lv + (o.rar >= 2 || (o.rar >= 1 && w.lv <= 2) ? 2 : 1)); }
    if (o.kind === 'p') { const def = D.PASSIVES[o.id]; if (!P.ps[o.id] && Object.keys(P.ps).length >= D.MAX_PASSIVES) { G.coins += goldAmt(o); return; } if ((P.ps[o.id] || 0) >= D.MAX_PASSIVE_LV) { G.coins += goldAmt(o); return; } P.ps[o.id] = (P.ps[o.id] || 0) + 1; P.pv[def.stat] = (P.pv[def.stat] || 0) + def.per * D.RARITY[o.rar].mult; const old = P.st.hp; P.st = stats(P); P.hp += Math.max(0, P.st.hp - old); }
    if (o.kind === 'gold') G.coins += goldAmt(o);
    if (o.kind === 'heal') P.hp = Math.min(P.st.hp, P.hp + P.st.hp * 0.5);
    if (o.rar === 3) { P.hp = P.st.hp; txt(P.x, P.y - 70, 'LEGENDARY! Full heal', '#ffb400'); }
    P.st = stats(P); if (P === G.p) renderLoadout();
  }
  // host: hand out level-up cards to each player who still has picks
  function serveCards() {
    if (!G || G.over || ROLE === 'guest' || G.paused === 'revive' || G.paused === 'chest') return;
    for (const P of G.players) {
      if (P.queue <= 0 || P.opts) continue;
      P.opts = options(P, lvOf(P.shop, 'choice') || rnd() < P.st.luck * 0.4 ? 4 : 3, true); P.optsT = G.n > 1 ? 5 : 25;
      const cards = P.opts.map((o) => cardInfo(P, o));
      if (P === G.p) showCards(cards, P.rerolls, G.lvl - P.queue + 1);
      else NET.send(P.id, { t: 'lv', cards, rr: P.rerolls, lvl: G.lvl - P.queue + 1, o: (P.optId = (P.optId || 0) + 1), secs: G.n > 1 ? 5 : 25 });
    }
    checkResume();
  }
  function checkResume() {
    if (G.paused !== 'level') return;
    if (G.players.every((P) => P.queue <= 0)) { G.paused = false; hide('#lvup'); hide('#wait'); startGameplay(); }
    else if (G.p.queue <= 0) { hide('#lvup'); if (G.n > 1) show('#wait'); }
  }
  function choose(P, i) {
    if (!P.opts) return; const o = P.opts[i] || P.opts[0]; if (P === G.p) AU.play('pick');
    P.talGap = P.opts.some((q) => q.kind === 't') ? 0 : (P.talGap || 0) + 1;
    apply(P, o); P.queue--; P.opts = null;
    if (P !== G.p && P.queue <= 0) NET.send(P.id, { t: 'lvdone' });
    serveCards();
  }
  function reroll(P) { if (P.rerolls <= 0 || !P.opts) return; P.rerolls--; P.opts = null; serveCards(); }
  function skip(P) { if (!P.opts) return; P.talGap = P.opts.some((q) => q.kind === 't') ? 0 : (P.talGap || 0) + 1; G.coins += 10; P.queue--; P.opts = null; if (P !== G.p && P.queue <= 0) NET.send(P.id, { t: 'lvdone' }); serveCards(); }

  // level-up UI (both host and guest). A short tap lock stops a thumb that was steering from picking a card by accident.
  let tapLockUntil = 0; const lockTap = () => { tapLockUntil = performance.now() + (BOT ? 0 : 250); }, tapLocked = () => performance.now() < tapLockUntil;
  const safeCol = (c) => (/^#[0-9a-f]{3,8}$/i.test(c) ? c : '#9fb3c8'), safeIcon = (k) => (ART[k] || ICON_SVG_FB[k] || (/^svg:[a-z]+$/.test(k || '') && window.MC_ICON && MC_ICON.names.includes(k.slice(4))) ? k : 'coin');
  function showCards(cards, rr, lvl) {
    hide('#wait'); lvTimer(1); lockTap();
    const el = $('#lvup'); el.querySelector('.ttl').textContent = `LEVEL ${lvl}!`; el.querySelector('.psub').textContent = matchMedia('(pointer: coarse)').matches ? 'Pick one' : 'Pick one · keys 1–' + cards.length + ' · R reroll · X skip';
    el.querySelector('.cards').innerHTML = cards.map((c, i) => {
      const pips = c.hero ? `<div class="tpips">${[1, 2, 3].map((k) => `<i class="${k <= (c.cur | 0) ? 'on' : k === (c.to | 0) ? 'nx' : ''}"></i>`).join('')}</div>` : '';
      return `<button class="card r${c.rar | 0} ${c.evolve ? 'evolve' : ''} ${c.hero ? 'hero' : ''}" data-i="${i}" style="--rc:${safeCol(c.col)}"><div class="rar">${esc(c.rname)}</div><div class="ic">${iconHTML(safeIcon(c.icon))}</div><div class="nm">${esc(c.name)}</div><div class="tag">${esc(c.tag)}</div>${pips}<div class="tx">${esc(c.text)}</div>${c.evo ? `<div class="evo"><small>EVOLVES WITH</small><span>${iconHTML(safeIcon(c.evo.icon))} ${esc(c.evo.name)}${c.evo.have ? ' (have it!)' : ''}</span></div>` : ''}</button>`;
    }).join('');
    $('#reroll .rrt').textContent = `Reroll (${rr})`; $('#reroll').disabled = rr <= 0;
    show('#lvup'); if (PORTAL) PORTAL.gameplayStop(); if (cards.some((c) => c.rar === 3)) AU.play('jackpot');
    if (BOT && !window.__hold) setTimeout(() => pickCard(botChoice(cards)), ROLE === 'solo' ? 0 : 150);
  }
  function pickCard(i) {
    if (tapLocked()) return;
    hide('#lvup');
    if (ROLE === 'guest') { NET.send('host', { t: 'pick', i, o: optSet }); AU.play('pick'); show('#wait'); } else choose(G.p, i);
  }
  $('#lvup .cards').addEventListener('click', (e) => { const b = e.target.closest('.card'); if (b) pickCard(+b.dataset.i); });
  $('#reroll').onclick = () => { if (tapLocked()) return; AU.play('click'); if (ROLE === 'guest') NET.send('host', { t: 'reroll', o: optSet }); else reroll(G.p); };
  $('#skip').onclick = () => { if (tapLocked()) return; AU.play('coin'); hide('#lvup'); if (ROLE === 'guest') { NET.send('host', { t: 'skip', o: optSet }); show('#wait'); } else skip(G.p); };

  // ---------- chests ----------
  function chestRoll(P, epic) {
    const r = rnd(), lk = P.st.luck; const n = epic ? (r < 0.25 + lk * 0.2 ? 5 : 3) : (r < 0.06 + lk * 0.1 ? 5 : r < 0.3 + lk * 0.2 ? 3 : 1);
    const got = [], ev = evoReady(P);
    if (ev.length && (epic || rnd() < 0.3 + lk * 0.2)) got.push({ kind: 'e', id: ev[0].id, rar: 3 });
    else if (P === G.p && !(Array.isArray(S.evos) && S.evos.length) && !G.evoGift) { G.evoGift = true; const w = P.ws.filter((x) => D.EVOLVE[x.id] && !x.evo).sort((a, b) => b.lv - a.lv)[0]; if (w) { w.lv = D.MAX_WEAPON_LV; got.push({ kind: 'e', id: w.id, rar: 3 }); } } // first boss chest ever: a taste of evolution
    for (let tries = 0; got.length < n; tries++) {
      let o = tries < 14 ? options(P, 1, false)[0] : { kind: 'gold', rar: 1 };
      if (tries < 14) {
        if (o.kind === 'e' && got.some((g) => g.kind === 'e' && g.id === o.id)) continue;
        if (o.kind === 'w') {
          const w = Wof(P, o.id), newW = got.filter((g) => g.kind === 'w' && !Wof(P, g.id) && g.id !== o.id).length;
          if (!w && P.ws.length + newW >= D.MAX_WEAPONS) continue;
          if ((w ? w.lv : 0) + got.filter((g) => g.kind === 'w' && g.id === o.id).length * 2 >= D.MAX_WEAPON_LV) continue;
        }
        if (o.kind === 'p') {
          const cur = P.ps[o.id] || 0, newP = got.filter((g) => g.kind === 'p' && !P.ps[g.id] && g.id !== o.id).length;
          if (!cur && Object.keys(P.ps).length + newP >= D.MAX_PASSIVES) continue;
          if (cur + got.filter((g) => g.kind === 'p' && g.id === o.id).length >= D.MAX_PASSIVE_LV) continue;
        }
        if (o.kind === 't' && tlOf(P, o.id) + got.filter((g) => g.kind === 't' && g.id === o.id).length >= D.MAX_TALENT_LV) continue;
      }
      if (o.kind === 'w' || o.kind === 'p') o.rar = Math.max(o.rar, epic ? 1 : 0);
      got.push(o);
    }
    return { got, coins: Math.round((epic ? 55 : 20) * (1 + rnd() * 1.5) * (n === 5 ? 2 : 1)) };
  }
  function openChest(P, epic) {
    sfx('chest'); G.chests = (G.chests || 0) + 1;
    const { got, coins } = chestRoll(P, epic);
    if (G.n === 1) return chestReels(P, epic, got, coins); // solo: full slot-machine moment
    // co-op: no pause. Apply now, show a quick popup to that player
    const cards = got.map((o) => { const c = cardInfo(P, o); apply(P, o); return c; }); G.coins += coins;
    if (P === G.p) chestMini(cards, coins, epic); else NET.send(P.id, { t: 'chest', cards, coins, epic });
    txt(P.x, P.y - 80, `${P.name}: ${got.length === 5 ? 'JACKPOT!' : 'CHEST!'}`, '#ffd23e');
  }
  let miniT = 0;
  function chestMini(cards, coins, epic) {
    const el = $('#chestmini'); el.innerHTML = `<div class="mt">${cards.length === 5 ? 'JACKPOT!' : epic ? 'EPIC CHEST!' : 'CHEST!'}</div><div class="mr">${cards.map((c) => `<div class="mi" style="--rc:${safeCol(c.col)}">${iconHTML(safeIcon(c.icon))}<span>${esc(c.name)}</span></div>`).join('')}</div><div class="mc">${iconHTML('coin', '🪙')} +${coins}</div>`;
    el.classList.add('on'); AU.play(cards.length === 5 ? 'jackpot' : 'chest'); clearTimeout(miniT); miniT = setTimeout(() => el.classList.remove('on'), 2600);
  }
  function chestReels(P, epic, got, coins) {
    G.paused = 'chest'; const run = G; if (PORTAL) PORTAL.gameplayStop();
    const n = got.length, el = $('#chest'), tt = el.querySelector('.ttl');
    tt.textContent = n === 5 ? 'JACKPOT!' : epic ? 'EPIC CHEST!' : 'TREASURE CHEST!'; tt.className = 'ttl' + (n === 5 ? ' jack' : ''); el.classList.toggle('epic', !!epic);
    el.querySelector('.chestimg').innerHTML = '<div class="rays"></div>' + iconHTML(epic ? 'chest2' : 'chest', '🎁');
    const reels = el.querySelector('.reels'); reels.innerHTML = got.map(() => '<div class="reel"><div class="spin"></div></div>').join('');
    el.querySelector('.coinwin').textContent = ''; const btn = el.querySelector('.claim'); btn.style.visibility = 'hidden'; show('#chest');
    const icons = Object.values(D.WEAPONS).map((w) => w.icon).concat(Object.values(D.PASSIVES).map((p) => p.icon));
    const fast = BOT && !window.__hold;
    [...reels.children].forEach((r, i) => {
      const sp = r.querySelector('.spin'); sp.innerHTML = '<div class="cardback">?</div>'; r.classList.add('flip'); const iv = setInterval(() => { AU.play('tick'); }, 90);
      setTimeout(() => {
        clearInterval(iv); if (G !== run || G.over) return; const o = got[i], c = cardInfo(P, o); apply(P, o);
        r.classList.add('done'); r.style.setProperty('--rc', c.col); r.innerHTML = `<div class="ic">${iconHTML(c.icon)}</div><div class="nm">${c.name}</div><div class="tag">${c.tag}</div>`;
        AU.play(o.rar >= 2 ? 'jackpot' : 'pick');
        if (i === n - 1) { lockTap(); G.coins += coins; el.querySelector('.coinwin').innerHTML = `${iconHTML('coin', '🪙')} +${coins}`; btn.style.visibility = 'visible'; AU.play('coin'); if (fast) setTimeout(closeChest, 0); }
      }, fast ? 0 : 700 + i * 380);
    });
  }
  function closeChest() { hide('#chest'); if (pendToasts.length) { const m = pendToasts.splice(0).join(' · '); setTimeout(() => toast(m), 250); } if (G && G.paused !== 'revive') { G.paused = false; if (G.players.some((P) => P.queue > 0)) { G.paused = 'level'; serveCards(); } else startGameplay(); } }
  $('#chest .claim').onclick = () => { if (tapLocked()) return; AU.play('click'); closeChest(); };

  // ================= main loop (host / solo) =================
  let lastT = performance.now(), acc = 0, fps = 60, fpsAcc = 0, fpsN = 0;
  function step(dt) {
    G.t += dt;
    for (const P of G.players) {
      let mx, my;
      if (P === G.p) [mx, my] = BOT ? botDir(P) : inputDir(); else { mx = P.ix; my = P.iy; }
      if (P.down) { P.moving = false; P.walkT = 0; P.dir = ''; P.atkT = 0; P.atkCool = 0; P.rushT = 0; P.ultT = 0; P.ultKind = ''; P.flameOn = 0; P.veilT = 0; P.shield = 0; P.surgeSpdT = 0; P.recoilT = 0; P.downT = (P.downT || 0) + dt; if (P.downT >= 22) { P.down = false; P.downT = 0; P.revT = 0; P.hp = P.st.hp * 0.3; P.inv = 2.5; txt(P.x, P.y - 70, 'BACK ON YOUR FEET!', '#4cff8a'); continue; } const helper = G.players.find((Q2) => Q2 !== P && !Q2.down && (Q2.x - P.x) ** 2 + (Q2.y - P.y) ** 2 < 70 * 70); P.revT = helper ? P.revT + dt : Math.max(0, P.revT - dt * 0.5); if (P.revT >= 2.5) { P.down = false; P.hp = P.st.hp * 0.4; P.inv = 2; txt(P.x, P.y - 70, 'REVIVED!', '#4cff8a'); sfx('level'); } continue; }
      if (P.gemGap > 0) P.gemGap -= dt; else P.gemChain = 0;
      if (P.comboT > 0) P.comboT -= dt; else P.combo = 0;
      if (P.counterCd > 0) P.counterCd -= dt;
      if (P.brothSpdT > 0) P.brothSpdT -= dt;
      if (P.flameOn > 0) P.flameOn -= dt;
      if (P.kStreakGap > 0) P.kStreakGap -= dt; else P.kStreak = 0;
      if (P.veilT > 0) { P.veilT -= dt; if (rnd() < dt * 18) part(P.x + (rnd() - 0.5) * 22, P.y - 6 + (rnd() - 0.5) * 18, -P.mx * 40, -25, 0.3, rnd() < 0.5 ? '#8b4dff' : '#e0c6ff', 4.2, 1); }
      if (P.thornCd > 0) P.thornCd -= dt;
      if (P.shieldT > 0) { P.shieldT -= dt; if (P.shieldT <= 0) P.shield = 0; } else P.shield = 0;
      if (P.kickGuardT > 0) P.kickGuardT -= dt;
      if (P.recoilT > 0) P.recoilT -= dt;
      if (P.chef === 'blaze') {
        const bSk = chefOf('blaze').skill, tc = tlOf(P, 'blaze_core');
        if (P.flameOn > 0 || P.ultT > 0) P.heat = Math.min(1, (P.heat || 0) + dt * (bSk.upRate || 0.25) * (tc >= 1 ? 1.3 : 1));
        else P.heat = Math.max(0, (P.heat || 0) - dt * (bSk.coolRate || 0.4) * (tc >= 1 ? 0.78 : 1));
        if (tc >= 3 && (P.heat || 0) >= 0.8) {
          P.hwaveT = (P.hwaveT || 0) - dt;
          if (P.hwaveT <= 0) {
            P.hwaveT = 0.8; srcW = null;
            const hr = 132 * (P.st.area || 1), hd = 6.2 * sigLvlScale();
            if (G.rings.length < 180) G.rings.push({ k: 'wave', x: P.x, y: P.y, r: hr, life: 0.26, max: 0.26 });
            for (const e of near(P.x, P.y, hr, tmp)) { hurt(P, e, hd, 0, 0, false, { sig: true }); if (e.alive) ignite(P, e, 1.6, 2.0 * sigLvlScale(), null, 'sig'); }
          }
        }
      } else if (P.chef === 'nika' && tlOf(P, 'nika_rime') >= 3) {
        P.rimeT = (P.rimeT || 0) - dt;
        if (P.rimeT <= 0) {
          P.rimeT = 0.95; srcW = null;
          const mr = 118 * (P.st.area || 1), md = 3.4 * sigLvlScale();
          for (const e of near(P.x, P.y, mr, tmp)) { hurt(P, e, md, 0, 0, false, { sig: true }); if (e.alive) e.freezeT = Math.max(e.freezeT || 0, e.boss ? 0.4 : 0.75); }
        }
      } else if (P.chef === 'volt') {
        if (P.surgeSpdT > 0) {
          P.surgeSpdT -= dt;
          if (rnd() < dt * 18) part(P.x + (rnd() - 0.5) * 26, P.y - 8 + (rnd() - 0.5) * 20, (rnd() - 0.5) * 55, -40, 0.24, rnd() < 0.5 ? '#ffe033' : '#6ef3ff', 4, 1);
        } else addVoltCoffee(P, dt * (chefOf('volt').skill.rate || 11) * (tlOf(P, 'volt_brew') >= 1 ? 1.22 : 1));
      } else if (P.chef === 'marco') {
        P.barrelT = (P.barrelT || 10) - dt;
        if (P.barrelT <= 0) {
          const tb = tlOf(P, 'marco_barrel');
          P.barrelT = (chefOf('marco').skill.autoCd || 14.0) / (tb >= 1 ? 1.25 : 1);
          const et = nearest(P.x, P.y, 350);
          if (et && G.barrels.length < 10) spawnMarcoBarrel(P, (P.x + et.x) * 0.5, (P.y + et.y) * 0.5);
          else P.barrelT = 1.4;
        }
      }
      if (P.rushT > 0) { P.rushT -= dt; if (rnd() < dt * 20) part(P.x + (rnd() - 0.5) * 24, P.y + 12 + (rnd() - 0.5) * 10, -P.mx * 60 + (rnd() - 0.5) * 40, -25 - rnd() * 35, 0.36, pick(['#ff7ad9', '#6ef3ff', '#fff3a0']), 4 + rnd() * 3, 1); }
      if (P.chef === 'rico') { const onSw = ricoSwActive(P); if (onSw && !P.onSw && G.t > (P.swTxtT || 0) && tlOf(P, 'rico_fury') < 3) { P.swTxtT = G.t + 8; txt(P.x, P.y - 74, 'SECOND WIND! +30% DMG', '#ff5a4e'); if (P === G.p) AU.play('pick'); } P.onSw = onSw; }
      const sk = chefOf(P.chef).skill, rushM = (P.rushT > 0 && P.chef === 'sofia' && sk && sk.speed ? 1 + sk.speed : 1) * (P.veilT > 0 ? 1.38 : 1) * (P.surgeSpdT > 0 ? 1.22 : 1);
      const ultSpd = (P.chef === 'rico' && P.ultT > 0 ? 1 + ((chefOf('rico').ult && chefOf('rico').ult.speed) || 0.45) : 1) * (P.brothSpdT > 0 ? 1.22 : 1);
      const spd = P.st.speed * (P.slowF || 1) * rushM * ultSpd; P.x += mx * spd * dt; P.y += my * spd * dt; if ((mx || my) && P === G.p && G.t > 1.5 && $('#hint').classList.contains('on')) { G.moved = (G.moved || 0) + dt; if (G.moved > 1.2) hide('#hint'); }
      const mv = !!(mx || my); P.moving = mv;
      if (mv) { const l = Math.hypot(mx, my), nx = mx / l, ny = my / l; P.mx = nx; P.my = ny; P.walk += dt * 12; P.walkT = (P.walkT || 0) + dt; P.dir = pickDir(P.dir, nx, ny); if (Math.abs(nx) > 0.1) P.face = nx > 0 ? 1 : -1; }
      else { P.walkT = 0; P.dir = ''; const ne = nearest(P.x, P.y, 560); if (ne && Math.abs(ne.x - P.x) > 14) P.face = ne.x > P.x ? 1 : -1; }
      P.inv -= dt; if (P.hurt > 0) P.hurt -= dt;
    }
    if (G.hurtFlash > 0) G.hurtFlash -= dt; countRun();
    buildGrid(); updateSpawns(dt);
    for (const P of G.players) if (!P.down) { updateWeapons(P, dt); updateSignature(P, dt); updateUltimate(P, dt); }
    updateHeroWorld(dt);
    updateShots(dt); updateEnemies(dt); if (G.paused === 'revive' || G.over) return; hazards(dt); if (G.paused === 'revive' || G.over) return; updatePickups(dt);
    tickFx(dt);
    { const f = G.p.down ? watchFriend() : G.p, k = Math.min(1, dt * (f === G.p ? 10 : 5)); G.cam.x += (f.x - G.cam.x) * k; G.cam.y += (f.y - G.cam.y) * k; }
    for (const P of G.players) {
      if (lvOf(P.shop, 'starter') && !P.starter && G.t >= 10 && !P.down && !G.paused) { P.starter = true; openChest(P, false); if (G.paused) return; }
      if (lvOf(P.shop, 'pulse') && G.t >= (P.pulseT || 60)) { P.pulseT = G.t + 60; for (const g of G.gems) g.mag = g.mag || P; txt(P.x, P.y - 70, 'MAGNET PULSE!', '#4cc9ff'); }
    }
    if (G.surgeT > 0) G.surgeT -= dt;
    if (!G.dmgHist) G.dmgHist = []; if (G.t >= (G.dmgHistT || 0)) { G.dmgHistT = G.t + 5; G.dmgHist.push([G.t, G.dmgSum || 0]); if (G.dmgHist.length > 7) G.dmgHist.shift(); }
    if (G.winT && G.t >= G.winT) { G.winT = 0; if (G.endless) { banner('ENDLESS! Keep cooking!', '#ffd23e', 2.5); for (const Q2 of G.players) Q2.inv = 2; } else endRun(true); }
    if (G.endless && G.t > D.RUN_TIME + 5) endlessTick(dt);
    const low = G.p.hp < G.p.st.hp * 0.3 && !G.p.down; if (low !== G.lowHp) { G.lowHp = low; if (AU.heartbeat) AU.heartbeat(low); }
    if (ROLE === 'host') { G.snapT -= dt; if (G.snapT <= 0) { G.snapT = G.en.length > 300 ? 1 / 15 : 1 / 20; sendSnap(); } const nowMs = performance.now(); for (const P of G.players) { if (!P.seenMs) P.seenMs = nowMs; if (P !== G.p && nowMs - P.seenMs > 45000) { dropPlayer(P.id, 'lost connection'); NET.kick(P.id); break; } } }
  }
  // endless mode after the final boss: everything keeps scaling, a boss every 75 s, an elite every 30 s
  function endlessTick(dt) {
    G.eT = (G.eT || 0) + dt; G.eE = (G.eE || 0) + dt;
    if (G.eE >= 30) { G.eE = 0; const [x, y] = edgePoint(); spawn(pick(G.stage.order.slice(5)), x, y, { elite: true }); }
    if (G.eT >= 75) { G.eT = 0; G.endlessLoop = (G.endlessLoop || 0) + 1; const [x, y] = edgePoint(); const b = spawn(G.stage.bosses[G.endlessLoop % 3], x, y); banner('BOSS: ' + b.d.name.toUpperCase(), '#ff3b6e', 2.2); sfx('boss'); if (AU.setTrack) AU.setTrack('boss'); }
  }
  function tickFx(dt) {
    if (G.parts && G.parts.length) {
      let w = 0;
      for (let i = 0; i < G.parts.length; i++) {
        const q = G.parts[i];
        q.life -= dt;
        if (q.life > 0) {
          if (q.grav) q.vy += q.grav * dt;
          q.x += q.vx * dt; q.y += q.vy * dt;
          const drag = Math.max(0, 1 - dt * 3); q.vx *= drag; q.vy *= drag;
          G.parts[w++] = q;
        } else if (partPool.length < 500) partPool.push(q);
      }
      G.parts.length = w;
    }
    if (G.fx && G.fx.length) {
      let w = 0;
      for (let i = 0; i < G.fx.length; i++) {
        const f = G.fx[i];
        if (f.delay > 0) { f.delay -= dt; G.fx[w++] = f; continue; }
        f.life -= dt;
        if (f.life > 0) G.fx[w++] = f;
        else if (fxPool.length < 175) { f.follow = null; f.wMul = 1; fxPool.push(f); }
      }
      G.fx.length = w;
    }
    if (G.gmarks && G.gmarks.length) {
      let w = 0;
      for (let i = 0; i < G.gmarks.length; i++) {
        const m = G.gmarks[i]; m.life -= dt;
        if (m.life > 0) G.gmarks[w++] = m;
        else if (gmarkPool.length < 80) gmarkPool.push(m);
      }
      G.gmarks.length = w;
    }
    if (G.texts && G.texts.length) {
      let w = 0;
      for (let i = 0; i < G.texts.length; i++) {
        const t = G.texts[i];
        if (t.vx !== undefined) { t.x += t.vx * dt; t.y += t.vy * dt; t.vx *= Math.max(0, 1 - dt * 6); t.vy += 195 * dt; }
        else t.y -= (t.big ? 40 : 45) * dt;
        t.life -= dt; if (t.pop > 0) t.pop -= dt;
        if (t.life > 0) G.texts[w++] = t;
      }
      G.texts.length = w;
    }
    if (G.rings && G.rings.length) {
      let w = 0;
      for (let i = 0; i < G.rings.length; i++) { const r = G.rings[i]; r.life -= dt; if (r.life > 0) G.rings[w++] = r; }
      G.rings.length = w;
    }
    if (G.pops && G.pops.length) { let w = 0; for (let i = 0; i < G.pops.length; i++) { const p = G.pops[i]; p.life -= dt; if (p.life > 0) G.pops[w++] = p; } G.pops.length = w; }
    if (G.decals) { for (const d of G.decals) d.life -= dt; if (G.decals.length && G.decals[0].life <= 0) G.decals = G.decals.filter((d) => d.life > 0); }
    if (G.banner) { G.banner.life -= dt; if (G.banner.life <= 0) G.banner = null; }
    if (G.ultBan) { G.ultBan.life -= dt; if (G.ultBan.life <= 0) G.ultBan = null; }
    if (G.cutIn) { G.cutIn.life -= dt; if (G.cutIn.life <= 0) G.cutIn = null; }
    if (G.scrFlash) { G.scrFlash.life -= dt; if (G.scrFlash.life <= 0) G.scrFlash = null; }
    if (G.hitStopCd > 0) G.hitStopCd -= dt;
    G.shake = Math.max(0, G.shake - dt * 30);
  }
  function frame(now) {
    if (!(BOT && Q.has('net'))) requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
    if (ROLE === 'guest') guestFrame(dt);
    else if (G && !G.over) {
      if (!G.paused) {
        let timeScale = 1;
        const soloSlow = G.n === 1 && !G.net && ROLE === 'solo';
        if (G.hitStop > 0) {
          G.hitStop = Math.max(0, G.hitStop - dt * SPEED);
          if (soloSlow) timeScale = 0.08;
        } else if (G.slowMo > 0) {
          const sm = clamp(G.slowMo / 0.34, 0, 1);
          G.slowMo = Math.max(0, G.slowMo - dt * SPEED);
          if (soloSlow) timeScale = 0.32 + 0.68 * (1 - sm);
        }
        acc += dt * SPEED * timeScale; let n = 0; const h = 1 / 60;
        while (acc >= h && n < 6 * SPEED) { step(h); acc -= h; n++; if (G.paused || G.over) { acc = 0; break; } }
        if (acc > h * 3) acc = 0;
      } else if (ROLE === 'host') {
        // keep guests' screens fresh and time out slow pickers
        G.snapT -= dt; if (G.snapT <= 0) { G.snapT = 1 / 10; sendSnap(); }
        if (G.paused === 'level') for (const P of G.players) if (P.opts) { P.optsT -= dt; if (P === G.p) lvTimer(P.optsT / (G.n > 1 ? 5 : 25)); if (P.optsT <= 0) { if (P === G.p) hide('#lvup'); choose(P, botChoice(P.opts.map((o) => cardInfo(P, o)))); } }
      }
    }
    tickHints(Math.max(0, dt));
    draw(); if (G && !G.over) hud(dt);
  }

  let optSet = 0, guestLv = 0;
  const lvTimer = (k) => { const el = document.querySelector('#lvtimer i'); if (el) el.style.width = `${clamp(k, 0, 1) * 100}%`; };
  // a hidden tab gets no animation frames; the host keeps the shared game running with a slow timer instead
  let hidT = 0;
  setInterval(() => {
    if (!(ROLE === 'host' && document.hidden && G && !G.over)) { hidT = performance.now(); return; }
    const now = performance.now(), el = Math.min(1, (now - hidT) / 1000); hidT = now;
    if (!G.paused) { for (let i = 0, n = Math.round(el * 60); i < n && !G.paused && !G.over; i++) step(1 / 60); }
    else { sendSnap(); if (G.paused === 'level') for (const P of G.players) if (P.opts) { P.optsT -= el; if (P.optsT <= 0) choose(P, botChoice(P.opts.map((o) => cardInfo(P, o)))); } }
  }, 250);

  // ================= co-op: snapshots =================
  const SHOTK = ['chop', 'pan', 'pepper', 'cutter', 'pin', 'blade', 'knife', 'mine', 'tong', 'tray', 'beam', 'fireball', 'candy', 'skewer', 'rcleaver', 'rwave', 'shard', 'broth', 'dough', 'rain', 'rknife', 'rfeather', 'flock', 'chiwave', 'cball', 'ghook', 'twister', 'tpick', 'icube', 'drone', 'dshot', 'plate'];
  const DROPK = ['coin', 'chicken', 'magnet', 'bomb', 'chest', 'chest2'];
  const UOK = ['oven', 'goven', 'golem', 'pot', 'dfire', 'bpool', 'crack', 'dragon', 'vortex', 'caltrop', 'frost', 'sorb', 'hook', 'pillar', 'barrel', 'ndragon'];
  function shotViews() { // what to draw for projectiles: [k, x, y, rot, size, h, evo]
    const out = []; G.trails = []; G.arcs = [];
    for (const s of G.shots) {
      if (s.k === 'tpick' && s.delay > 0) continue;
      const v = s.evo ? 1 : 0; if (s.vx !== undefined && s.k !== 'pepper' && s.k !== 'twister' && s.k !== 'tpick' && s.k !== 'icube' && !s.sig && !s.ult) G.trails.push([s.x, s.y, s.x - s.vx * 0.045, s.y - s.vy * 0.045, s.evo ? 1 : 0]);
      if (s.k === 'chop') out.push(['chop', s.x, s.y, s.a + Math.PI / 4, 34, 0, v]);
      else if (s.k === 'pan') out.push(['pan', s.x, s.y, s.rot, Math.min(s.evo ? 74 : 52, s.r * 1.65), 0, v]);
      else if (s.k === 'rcleaver') out.push(['rcleaver', s.x, s.y, s.rot, 50, 0, 1]);
      else if (s.k === 'rwave') out.push(['rwave', s.x, s.y, s.a, Math.round(s.r * 1.8), 0, v]);
      else if (s.k === 'shard') out.push(['shard', s.x, s.y, s.a + G.t * 12, Math.round(s.r * 1.6), 0, v]);
      else if (s.k === 'pepper') out.push(['pepper', s.x, s.y, s.rot, 36, s.h || 0, v]);
      else if (s.k === 'cutter') out.push(['cutter', s.x, s.y, s.rot, Math.min(52, s.r * 2.2), 0, v]);
      else if (s.k === 'pin') out.push(['pin', s.x, s.y, s.a + G.t * 10, Math.min(s.evo ? 64 : 52, s.r * 1.5), 0, v]);
      else if (s.k === 'fireball') out.push(['fireball', s.x, s.y, s.a, Math.round(40 * (s.r / 20)), 0, 1]);
      else if (s.k === 'candy') out.push(['candy', s.x, s.y, s.a, Math.round(36 * (s.r / 15)), 0, v]);
      else if (s.k === 'skewer') out.push(['skewer', s.x, s.y, s.a, Math.round(56 * (s.r / 20)), 0, 1]);
      else if (s.k === 'broth') out.push(['broth', s.x, s.y, s.a, Math.round(s.r * 0.9), 0, 0]);
      else if (s.k === 'dough') out.push(['dough', s.x, s.y, s.a + G.t * 9, s.ult || v ? 62 : Math.round(s.r * 1.8), 0, v]);
      else if (s.k === 'knife') out.push(['knife', s.x, s.y, s.a + Math.PI / 2, 30, 0, 0]);
      else if (s.k === 'mine') out.push(['mine', s.x, s.y, s.rot, s.arm > 0 ? 22 : 26 + Math.sin(G.t * 10) * 3, 0, 0]);
      else if (s.k === 'tong') out.push(['tong', s.x, s.y, s.rot, 44, 0, 0]);
      else if (s.k === 'rknife') out.push(['rknife', s.x, s.y, s.rot, Math.round(s.r * 2.0), 0, s.back ? 1 : 0]);
      else if (s.k === 'rfeather') out.push(['rfeather', s.x, s.y, s.a, 28, 0, 0]);
      else if (s.k === 'flock') out.push(['flock', s.x, s.y, s.a, 78, 0, 1]);
      else if (s.k === 'chiwave') out.push(['chiwave', s.x, s.y, s.a, Math.round(s.r * 1.85), 0, 1]);
      else if (s.k === 'cball') out.push(['cball', s.x, s.y, s.a, Math.min(44, Math.round(s.r * 1.75)), 0, v]);
      else if (s.k === 'twister') out.push(['twister', s.x, s.y, s.rot, Math.min(170, Math.round(s.r * 1.55)), 0, v]);
      else if (s.k === 'plate') out.push(['plate', s.x, s.y, s.rot, Math.min(62, Math.round(s.r * 1.95)), 0, v]);
      else if (s.k === 'tpick') out.push(['tpick', s.tx, s.ty, 1.38, v ? 46 : 36, Math.round(s.h || 0), v]);
      else if (s.k === 'icube') out.push(['icube', s.x, s.y, s.rot, v ? 40 : 32, Math.round(s.h || 0), v]);
      else if (s.k === 'dshot') out.push(['dshot', s.x, s.y, s.a, v ? 24 : 18, 0, v]);
    }
    for (const r of G.rains || []) out.push(['rain', r.tx, r.ty, 1.32, 62, Math.round(r.h), r.stuck > 0 ? 1 : 0]);
    for (const P of G.players) {
      if (P.down) continue;
      const tr = Wof(P, 'tray'); if (tr && tr.trays) for (const [bx, by, sz] of tr.trays) out.push(['tray', bx, by, G.t * 4, sz, 0, 0]);
      const mx = Wof(P, 'mixer'); if (mx && mx.beams) for (const b of mx.beams) out.push(['beam', b[0], b[1], b[2], b[3], 0, mx.lv >= 6 ? 1 : 0]);
      const dr = Wof(P, 'drone'); if (dr && dr.drones) for (const [dx, dy, ev2] of dr.drones) out.push(['drone', dx, dy, G.t * 18, ev2 ? 44 : 38, 0, ev2]);
    }
    for (const P of G.players) {
      if (P.down) continue;
      const w = Wof(P, 'cleaver');
      if (w && w.blades) {
        if (w.blades.length) G.arcs.push([P.x, P.y, Math.hypot(w.blades[0][0] - P.x, w.blades[0][1] - P.y), w.a, w.blades.length, w.evo ? 1 : 0]);
        for (const [bx, by] of w.blades) out.push(['blade', bx, by, w.spin, Math.min(w.evo ? 64 : 52, (w.evo ? 48 : 38) * P.st.area), 0, w.evo ? 1 : 0]);
      }
      if (P.chef === 'rico' && P.ultT > 0) {
        const R = ((chefOf('rico').ult && chefOf('rico').ult.r) || 216) * (P.st.area || 1) * ultAreaMul(P), ua = P.ultA || G.t * 15;
        G.arcs.push([P.x, P.y, R, ua, 4, 1]);
        for (let i = 0; i < 4; i++) {
          const ba = ua + i * TAU / 4;
          out.push(['blade', P.x + Math.cos(ba) * R, P.y + Math.sin(ba) * R, ua * 1.4, 66, 0, 1]);
        }
      }
      if (P.chef === 'viktor' && P.ultT > 0) {
        const R = ((chefOf('viktor').ult && chefOf('viktor').ult.r) || 196) * (P.st.area || 1) * ultAreaMul(P), ua = P.ultA || G.t * 8.6;
        G.arcs.push([P.x, P.y, R, ua, 4, 1]);
        for (let i = 0; i < 4; i++) {
          const ba = ua + i * TAU / 4;
          out.push(['ghook', P.x + Math.cos(ba) * R, P.y + Math.sin(ba) * R, ba + 1.15, 54, 0, 1]);
        }
      }
    }
    return out;
  }
  function heroWorldViews() {
    const out = [];
    for (const z of G.zones || []) out.push([z.kind, z.x, z.y, Math.round(z.r), clamp(z.life / (z.max || 1), 0, 1), 0]);
    for (const t of G.turrets || []) out.push([t.gold ? 'goven' : 'oven', t.x, t.y, Math.round(t.auraR || 185), clamp(t.life / (t.max || 1), 0, 1), t.flash > 0 ? 1 : 0]);
    for (const g of G.golems || []) out.push(['golem', g.x, g.y, g.face || 1, +(g.ph % TAU).toFixed(2), +(g.punchT || 0).toFixed(2)]);
    for (const d of G.dragons || []) out.push(['dragon', d.x, d.y, Math.round(d.r), clamp(d.life / (d.max || 1), 0, 1), +d.a.toFixed(2)]);
    for (const h of G.hooks || []) out.push(['hook', h.x, h.y, Math.max(0, G.players.indexOf(h.o)), +(h.a || 0).toFixed(2), h.grabbed ? 1 : 0]);
    for (const pl of G.pillars || []) out.push(['pillar', pl.x, pl.y, Math.round(pl.r), clamp(pl.life / (pl.max || 1), 0, 1), pl.flash > 0 ? 1 : 0]);
    for (const b of G.barrels || []) if (!b.dead) out.push(['barrel', b.x, b.y, Math.round(b.r), clamp(b.life / (b.max || 1), 0, 1), b.rum ? 1 : 0]);
    for (const nd of G.ndragons || []) if (nd.o && !nd.o.down) out.push(['ndragon', nd.o.x, nd.o.y, Math.round(nd.curR || nd.minR), clamp(1 - nd.t / (nd.dur || 4), 0, 1), +(nd.a || 0).toFixed(2)]);
    return out;
  }
  function activeBoss() {
    if (!G) return null;
    if (G.boss && G.boss.alive && G.boss.d && G.boss.d.final) return G.boss;
    const fb = G.en.find((e) => e.alive && e.boss && e.d && e.d.final);
    if (fb) return (G.boss = fb);
    if (G.boss && G.boss.alive) return G.boss;
    return (G.boss = G.en.find((e) => e.alive && e.boss) || null);
  }
  function sendSnap() {
    if (!NET.peers.length) return;
    const ox = Math.round(G.p.x), oy = Math.round(G.p.y), c16 = (v) => clamp(Math.round(v), -32000, 32000);
    const en = new Int16Array(G.en.length * 5), bh = []; let i = 0;
    for (const e of G.en) {
      en[i++] = e.id; en[i++] = c16(e.x - ox); en[i++] = c16(e.y - oy); en[i++] = e.ti;
      en[i++] = (e.flash > 0 ? 1 : 0) | (e.elite ? 2 : 0) | (e.face === 1 ? 4 : 0) | (e.mode === 'wind' ? 8 : 0) | (e.burnT > 0 ? 16 : 0) | (e.stunT > 0 ? 32 : 0) | (e.sugarT > 0 ? 64 : 0) | ((e.freezeT || 0) > 0 ? 128 : 0) | ((e.markT || 0) > 0 ? 256 : 0) | ((e.shockT || 0) > 0 ? 512 : 0);
      if (e.alive && (e.boss || e.elite)) bh.push([e.id, Math.max(0, Math.round(e.hp)), Math.max(1, Math.round(e.maxhp))]);
    }
    const gm = new Int16Array(G.gems.length * 3); i = 0; for (const g of G.gems) { gm[i++] = c16(g.x - ox); gm[i++] = c16(g.y - oy); gm[i++] = g.tier | (g.v > 8 ? 8 : 0); }
    const sv = shotViews(), sh = new Int16Array(sv.length * 6); i = 0; for (const s of sv) { sh[i++] = SHOTK.indexOf(s[0]) | (s[6] ? 256 : 0); sh[i++] = c16(s[1] - ox); sh[i++] = c16(s[2] - oy); sh[i++] = Math.round(((s[3] % TAU) + TAU) % TAU * 1000); sh[i++] = s[4] | 0; sh[i++] = s[5] | 0; }
    const eb = new Int16Array(G.ebul.length * 2); i = 0; for (const b of G.ebul) { eb[i++] = c16(b.x - ox); eb[i++] = c16(b.y - oy); }
    const b = activeBoss(), uo = heroWorldViews();
    const snap = {
      t: 's', T: +G.t.toFixed(2), L: G.lvl, X: +(G.xp / G.need).toFixed(3), K: G.kills, C: G.coins, Pz: G.paused ? 1 : 0, ox, oy,
      B: b ? [b.d.name, +(b.hp / b.maxhp).toFixed(3), b.id, Math.max(0, Math.round(b.hp)), Math.max(1, Math.round(b.maxhp))] : 0,
      bh,
      pl: G.players.map((P) => {
        const m15 = P.chef === 'blaze' ? Math.round(clamp(P.heat || 0, 0, 1) * 15) : P.chef === 'volt' ? Math.round(clamp((P.coffee || 0) / 100, 0, 1) * 15) : 0;
        const sh31 = Math.min(31, Math.round(clamp((P.shield || 0) / Math.max(1, P.st.hp), 0, 1) * 31));
        const ex = ((P.combo || 0) & 15) | (((P.bowl || 0) & 15) << 4) | (hearthArmor(P) > 0 ? 256 : 0) | (m15 << 9) | ((P.flameOn > 0 || P.surgeSpdT > 0) ? 8192 : 0) | (P.veilT > 0 ? 16384 : 0) | (sh31 << 15);
        const ang = P.chef === 'blaze' ? ((P.ultT > 0 ? P.ultA : P.flameA) || 0) : (P.ultA || 0);
        return [P.id, P.chef, Math.round(P.x), Math.round(P.y), Math.round(P.hp), Math.round(P.st.hp), P.face, P.down ? 1 : 0, P.inv > 0 ? 1 : 0, +P.revT.toFixed(2), P.ws.map((w) => w.id + ':' + w.lv + (w.evo ? '*' : '')).join(','), Object.entries(P.ps).map(([k, v]) => k + ':' + v).join(','), P.name, P.col, +(P.walk % 100).toFixed(2), P.queue > 0 ? 1 : 0, P.moving ? 1 : 0, P.dir || '', P.rushT > 0 ? 1 : 0, Math.round(P.ult || 0), P.ultT > 0 ? (P.ultKind || P.chef) : '', Object.entries(P.tl || {}).map(([k, v]) => k + ':' + v).join(','), ex, +ang.toFixed(2), pStars(P)];
      }),
      en: en.buffer, gm: gm.buffer, sh: sh.buffer, eb: eb.buffer,
      dr: G.drops.map((o) => [DROPK.indexOf(o.k), Math.round(o.x - ox), Math.round(o.y - oy)]),
      pu: G.puddles.map((u) => [Math.round(u.x - ox), Math.round(u.y - oy), Math.round(u.r), +(Math.min(1, u.life / 0.4, (u.max - u.life) / 0.2 + 0.2)).toFixed(2), u.deep ? 1 : 0]),
      hz: G.haz.map((h) => [Math.round(h.x - ox), Math.round(h.y - oy), Math.round(h.r), HZK.indexOf(h.kind), +(h.warn).toFixed(2), +(h.life).toFixed(2), h.max, +(h.wmax || 0).toFixed(2)]),
      uo: uo.map((u) => [UOK.indexOf(u[0]), Math.round(u[1] - ox), Math.round(u[2] - oy), u[3], +u[4].toFixed(2), +u[5].toFixed(2)]),
      ev: G.ev,
    };
    G.ev = []; NET.broadcast(snap);
  }
  // ----- guest render model -----
  let myNetId = null, lastIn = [9, 9], inT = 0;
  function guestModel() {
    return { t: 0, players: [], p: { x: 0, y: 0, hp: 1, st: { hp: 1 }, ult: 0 }, en: [], emap: new Map(), shots: [], gems: [], drops: [], puddles: [], haz: [], uo: [], slashes: [], ebul: [], parts: [], pops: [], texts: [], rings: [], fx: [], gmarks: [], pendQ: [], banner: null, ultBan: null, cutIn: null, scrFlash: null, slowMo: 0, hitStop: 0, hitStopCd: 0, shake: 0, cam: { x: 0, y: 0 }, boss: null, lvl: 1, xpk: 0, kills: 0, coins: 0, hudT: 0, net: true, n: 1, sv: [], hurtFlash: 0, guest: true, loadoutS: '' };
  }
  function onSnap(m) { try { onSnapRaw(m); } catch (err) { /* a damaged packet is skipped; the next one arrives in 50 ms */ } }
  const okBuf = (b, n) => b instanceof ArrayBuffer && b.byteLength % (2 * n) === 0;
  function onSnapRaw(m) {
    if (!m || !Array.isArray(m.pl) || !okBuf(m.en, 5) || !okBuf(m.gm, 3) || !okBuf(m.sh, 6) || !okBuf(m.eb, 2) || !Array.isArray(m.dr) || !Array.isArray(m.pu) || !Array.isArray(m.ev)) return;
    if (!G || !G.guest) return; const ox = m.ox, oy = m.oy; G.lastSnap = performance.now();
    G.t = m.T; G.lvl = m.L; G.xpk = m.X; G.kills = m.K; G.coins = m.C; G.hostPaused = m.Pz;
    const prevMe = G.p;
    G.players = m.pl.map((a, idx) => {
      const old = G.players.find((q) => q.id === a[0]);
      const mv = a[16] !== undefined ? !!a[16] : !!(old && (Math.hypot(a[2] - old.tx, a[3] - old.ty) > 1 || a[14] !== old.walk));
      const dir = a[17] === 'd' || a[17] === 'u' || a[17] === 'w' || a[17] === '' ? a[17] : (old && old.dir) || '';
      const exBits = a[22] | 0, m15 = (exBits >> 9) & 15, actBit = !!(exBits & 8192), sh31 = (exBits >> 15) & 31, ang23 = Number.isFinite(+a[23]) ? +a[23] : 0;
      return { id: a[0], chef: a[1], stars: clamp(+a[24] || 1, 1, D.MAX_STARS || 5), tx: a[2], ty: a[3], x: old ? old.x : a[2], y: old ? old.y : a[3], hp: a[4], st: { hp: a[5], area: 1 }, face: a[6], bph: old ? old.bph : idx * 1.7, down: !!a[7], inv: a[8] ? 1 : 0, revT: a[9], wsS: a[10], psS: a[11], name: a[12], col: safeCol(a[13]), walk: a[14], picking: a[15], moving: mv, dir, walkT: mv ? (old ? old.walkT || 0 : 0) : 0, rushing: !!a[18], ult: clamp(+a[19] || 0, 0, 100), ultKind: typeof a[20] === 'string' ? a[20] : '', ultT: a[20] ? 1 : 0, tlS: typeof a[21] === 'string' ? a[21] : '', combo: exBits & 15, bowl: (exBits >> 4) & 15, inHearth: !!(exBits & 256), heat: a[1] === 'blaze' ? m15 / 15 : 0, flameOn: a[1] === 'blaze' && actBit ? 0.16 : (old && a[1] === 'blaze' ? (old.flameOn || 0) : 0), flameA: a[1] === 'blaze' && !a[20] ? ang23 : (old ? old.flameA || 0 : 0), coffee: a[1] === 'volt' ? (m15 / 15) * 100 : 0, surgeSpdT: a[1] === 'volt' && actBit ? 0.2 : 0, veilT: exBits & 16384 ? 0.2 : 0, shield: (sh31 / 31) * (a[5] || 100), ultA: a[20] ? ang23 : (old ? old.ultA || 0 : 0), recoilT: old ? old.recoilT || 0 : 0, recoilA: old ? old.recoilA || 0 : 0, starA: old ? old.starA || 0 : 0, atkT: old ? old.atkT || 0 : 0, atkMax: old ? old.atkMax || 0.25 : 0.25, atkCool: old ? old.atkCool || 0 : 0, atkA: old ? old.atkA || 0 : 0, atkFace: old ? old.atkFace || a[6] || 1 : a[6] || 1, atkBig: old ? old.atkBig || 0 : 0, atkFlip: old ? old.atkFlip || 1 : 1 };
    });
    G.n = G.players.length;
    const me = G.players.find((q) => q.id === myNetId);
    if (me) {
      if (prevMe && prevMe.id === me.id && me.hp < prevMe.hp - 0.5) { G.hurtFlash = 0.25; G.shake = Math.max(G.shake, 5); AU.play('hurt'); }
      for (const m2 of (me.wsS || '').matchAll(/(\w+):\d\*/g)) if (D.EVOLVE[m2[1]]) discover(m2[1]);
      G.p = me; const ls = me.wsS + '|' + me.psS; if (ls !== G.loadoutS) { G.loadoutS = ls; renderLoadoutGuest(me); }
    }
    const en = new Int16Array(m.en), seen = new Map();
    for (let i = 0; i < en.length; i += 5) {
      const id = en[i], ti = en[i + 3], f = en[i + 4], d = D.ENEMIES[ETYPES[ti]]; if (!d) continue; let e = G.emap.get(id);
      if (!e || e.ti !== ti) e = { id, ti, d, x: en[i + 1] + ox, y: en[i + 2] + oy, ph: rnd() * TAU, r: d.r, size: d.s, boss: !!d.boss, flash: 0 };
      e.tx = en[i + 1] + ox; e.ty = en[i + 2] + oy;
      if (f & 1) {
        if (e.flash <= 0) {
          e.hitT = 0.14;
          const gp = nearestPlayer(e.tx, e.ty), ga = gp ? Math.atan2(e.ty - gp.y, e.tx - gp.x) : 0;
          e.hitX = Math.cos(ga); e.hitY = Math.sin(ga);
        }
        e.flash = 0.11;
      }
      e.elite = !!(f & 2); e.face = f & 4 ? 1 : -1; e.mode = f & 8 ? 'wind' : 'walk';
      e.burning = !!(f & 16); e.stunned = !!(f & 32); e.sugared = !!(f & 64); e.frozen = !!(f & 128); e.marked = !!(f & 256); e.shocked = !!(f & 512);
      if (e.elite) { e.size = d.s * 1.6; e.r = d.r * 1.6; }
      seen.set(id, e);
    }
    if (Array.isArray(m.bh)) {
      for (const h of m.bh) if (Array.isArray(h)) {
        const e = seen.get(h[0]);
        if (e && Number.isFinite(+h[1]) && +h[2] > 0) { e.hp = +h[1]; e.maxhp = +h[2]; }
      }
    }
    G.emap = seen; G.en = [...seen.values()];
    const be = m.B ? seen.get(m.B[2]) : null;
    if (be && m.B && !(be.maxhp > 0)) {
      be.maxhp = +m.B[4] > 0 ? +m.B[4] : (be.d.hp || 1000);
      be.hp = Number.isFinite(+m.B[3]) ? +m.B[3] : clamp(+m.B[1] || 0, 0, 1) * be.maxhp;
    }
    G.boss = m.B ? { id: m.B[2], name: m.B[0], k: m.B[1], hp: Number.isFinite(+m.B[3]) ? +m.B[3] : undefined, maxhp: +m.B[4] > 0 ? +m.B[4] : undefined, flash: be ? be.flash : 0, x: be ? be.x : undefined, y: be ? be.y : undefined, alive: true } : null;
    const gm = new Int16Array(m.gm); G.gems = []; for (let i = 0; i < gm.length; i += 3) G.gems.push({ x: gm[i] + ox, y: gm[i + 1] + oy, tier: gm[i + 2] & 7, v: gm[i + 2] & 8 ? 9 : 1 });
    const sh = new Int16Array(m.sh); G.sv = []; for (let i = 0; i < sh.length; i += 6) if (SHOTK[sh[i] & 255]) G.sv.push([SHOTK[sh[i] & 255], sh[i + 1] + ox, sh[i + 2] + oy, sh[i + 3] / 1000, sh[i + 4], sh[i + 5], (sh[i] >> 8) & 1]);
    const eb = new Int16Array(m.eb); G.ebul = []; for (let i = 0; i < eb.length; i += 2) G.ebul.push({ x: eb[i] + ox, y: eb[i + 1] + oy, r: 11 });
    G.drops = m.dr.filter((a) => Array.isArray(a) && DROPK[a[0]]).map((a) => ({ k: DROPK[a[0]], x: a[1] + ox, y: a[2] + oy }));
    G.puddles = m.pu.map((a) => ({ x: a[0] + ox, y: a[1] + oy, r: a[2], k: a[3], deep: !!a[4] }));
    G.haz = (Array.isArray(m.hz) ? m.hz : []).filter((a) => Array.isArray(a) && HZK[a[3]] && a.slice(0, 3).every(Number.isFinite)).map((a) => ({ x: a[0] + ox, y: a[1] + oy, r: clamp(a[2], 1, 400), kind: HZK[a[3]], warn: +a[4] || 0, life: +a[5] || 0, max: +a[6] || 1, wmax: +a[7] || +a[4] || 1.4 }));
    G.uo = (Array.isArray(m.uo) ? m.uo : []).filter((a) => Array.isArray(a) && UOK[a[0]]).map((a) => [UOK[a[0]], a[1] + ox, a[2] + oy, a[3], +a[4] || 0.5, +a[5] || 0]);
    if (!S.hintsSeen.includes('xp') && G.gems.length) eventHint('xp');
    if (!S.hintsSeen.includes('danger') && (G.haz.some((h) => h.warn > 0) || G.en.some((e) => e.mode === 'wind'))) eventHint('danger');
    if (G.p.ult >= 100) eventHint('ult');
    for (const e of m.ev) if (Array.isArray(e)) try { playEv(e); } catch (err) { /* ignore one bad event */ }
    if (!G.hostPaused) hide('#wait');
  }
  function playEv(a) {
    switch (a[0]) {
      case 'h': {
        const cr = !!a[4], iu = !!a[5], pd = cr || iu ? 0.2 : 0.14;
        G.texts.push({ x: a[1], y: a[2], vx: (rnd() - 0.5) * (cr || iu ? 64 : 40), vy: -(cr ? 116 : iu ? 100 : 82), v: a[3], crit: cr, ult: iu, col: '#ffe082', life: cr || iu ? 0.8 : 0.7, pop: pd, maxPop: pd });
        if ((cr || iu) && G.rings.length < 180) G.rings.push({ k: 'star', x: a[1], y: a[2] + 10, r: cr ? 36 : 28, col: cr ? '#ffd23e' : '#fff6c0', life: 0.15, max: 0.15, a: rnd() * TAU });
        AU.play(cr ? 'crit' : 'hit'); break;
      }
      case 'c': cone(a[1], a[2], a[3], a[4], a[5]); break;
      case 'b': boom(a[1], a[2], a[3]); break;
      case 'k': for (let i = 0; i < (a[3] ? 40 : 12); i++) { const r = rnd() * TAU, v = 40 + rnd() * 300; part(a[1], a[2], Math.cos(r) * v, Math.sin(r) * v, 0.45, pick(['#ffffff', '#ffd36b', '#ff8a5b']), 10, 0); } if (a[3]) G.shake = 16; break;
      case 't': G.texts.push({ x: a[1], y: a[2], s: a[3], col: a[4], life: 1.2, big: true }); break;
      case 'n': G.banner = { text: a[1], col: a[2], life: a[3] }; break;
      case 's': AU.play(a[1]); break;
      case 'w': G.rings.push({ k: 'wave', x: a[1], y: a[2], r: a[3], life: 0.4, max: 0.4 }); break;
      case 'z': { const pts = []; for (let i = 1; i + 1 < a.length; i += 2) pts.push([a[i], a[i + 1]]); if (pts.length > 1) G.rings.push({ k: 'zap', pts, life: 0.22, max: 0.22 }); break; }
      case 'd': { const d = D.ENEMIES[ETYPES[a[3]]]; if (d) deathFx(a[1], a[2], d.sprite, a[4], d.s * (a[4] === 2 ? 1.6 : 1), -1, d.r, !!d.flipSpr); break; }
      case 'a': {
        const P = G.players.find((q) => q.id === a[1]);
        if (P) {
          const ang = +a[2] || 0, big = !!a[3], sx = Number.isFinite(+a[4]) ? +a[4] : P.x, sy = Number.isFinite(+a[5]) ? +a[5] : P.y, ar = +a[6] || 1;
          if (P.chef === 'blaze') { P.flameOn = 0.28; P.flameA = ang; }
          if (P.chef === 'marco') { P.recoilT = 0.22; P.recoilA = ang; }
          triggerChefAnim(P, ang, big);
          sigFx(P.chef, sx, sy, ang, big, ar, P === G.p || (sx - G.cam.x) ** 2 + (sy - G.cam.y) ** 2 < 640 * 640);
        }
        break;
      }
      case 'f': skewerImpactFx(a[1], a[2], a[3] || 68); break;
      case 'u': {
        const P = G.players.find((q) => q.id === a[1]);
        if (P) {
          const ux = Number.isFinite(+a[2]) ? +a[2] : P.x, uy = Number.isFinite(+a[3]) ? +a[3] : P.y;
          if (P === G.p) eventHint('ult');
          AU.play('ult');
          triggerUltVisuals(P, ux, uy);
          if (P.chef === 'linh' && G.rings.length < 180) G.rings.push({ k: 'bheal', x: ux, y: uy, r: 240, life: 0.5, max: 0.5, spice: 1 });
        }
        break;
      }
      case 'sf': sofiaShatterFinaleFx(a[1] || G.cam.x, a[2] || G.cam.y); break;
      case 'q': quakeWaveFx(a[1], a[2], a[3] || 280, a[4] || 0); break;
      case 'sl': if (!G.slashes) G.slashes = []; if (G.slashes.length < 48) G.slashes.push({ x0: a[1], y0: a[2], x1: a[3], y1: a[4], w: 38, col: a[5] || 0, life: 0.22, max: 0.22 }); break;
      case 'uf':
        kenjiFinaleFx(a[2] || G.cam.x, a[3] || G.cam.y);
        for (let i = 0, n = 0; i < G.en.length && n < 24; i++) {
          const e = G.en[i];
          if (e.marked || (e.x - a[2]) ** 2 + (e.y - a[3]) ** 2 < 560 * 560) {
            if (G.rings.length < 180) G.rings.push({ k: 'xslash', x: e.x, y: e.y - e.size * 0.35, r: Math.min(76, e.r * 2.1 + 18), life: 0.3, max: 0.3 });
            if (n < 14) addFx('fx_impact', e.x, e.y - e.size * 0.35, 22, Math.min(110, e.r * 3 + 32), 0.24, { rot: n * 0.7, col: n % 2 ? '#4cc9ff' : '#ffd23e', col2: '#ffffff', mix: 0.42, blend: 'lighter', layer: 1, ease: 1, alpha: 0.92, ult: true });
            n++;
          }
        }
        break;
      case 'sp':
        if ((a[3] || 60) >= 72) glacierEruptFx(a[1], a[2], a[3]);
        else {
          if (G.rings.length < 185) G.rings.push({ k: 'ispike', x: a[1], y: a[2], r: a[3] || 60, life: 0.46, max: 0.46 });
          addFx('fx_sugar', a[1], a[2] - 8, 18, (a[3] || 56) * 1.65, 0.24, { vrot: 4, col: '#6ef3ff', col2: '#ffffff', mix: 0.38, blend: 'lighter', layer: 1, ease: 1, alpha: 0.88 });
        }
        break;
      case 'vz': { const pts = []; for (let i = 1; i + 1 < a.length; i += 2) pts.push([a[i], a[i + 1]]); if (pts.length > 1 && G.rings.length < 215) G.rings.push({ k: 'vzap', pts, life: 0.23, max: 0.23 }); break; }
      case 'vzb': { const pts = []; for (let i = 1; i + 1 < a.length; i += 2) pts.push([a[i], a[i + 1]]); if (pts.length > 1 && G.rings.length < 215) G.rings.push({ k: 'vzap', pts, big: true, life: 0.26, max: 0.26 }); break; }
      case 'tb': skyBoltFx(a[1], a[2], a[3] || 95); break;
      case 'kc': if (G.rings.length < 180) G.rings.push({ k: 'kick', x: a[1], y: a[2], a: +a[3] || 0, r: a[4] || 165, big: !!a[5], life: 0.22, max: 0.22 }); AU.play(a[5] ? 'slam' : 'slash'); break;
      case 'kcn': ketchupCone(a[1], a[2], +a[3] || 0, +a[4] || 0.45, a[5] || 170, !!a[6]); break;
      case 'mw': microwaveRingFx(a[1], a[2], a[3] || 180, !!a[4]); AU.play('zap'); break;
      case 'ic': iceCubePopFx(a[1], a[2], a[3] || 60, !!a[4]); AU.play('shatter'); break;
      case 'tp': tpickPopFx(a[1], a[2], a[3] || 36, !!a[4]); break;
      case 'gp': if (G.rings.length < 185) G.rings.push({ k: 'gpulse', x: a[1], y: a[2], r: a[3] || 150, life: 0.32, max: 0.32 }); break;
    }
  }
  function guestFrame(dt) {
    if (!G || !G.guest || G.over) return;
    if (G.lastSnap && performance.now() - G.lastSnap > 8000) { leaveRoom(); toMenu('Lost connection to the host'); return; }
    const k = Math.min(1, dt * 14);
    for (const e of G.en) {
      e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; if (!e.stunned && !e.frozen) e.ph += dt * 8; if (e.flash > 0) e.flash -= dt; if (e.hitT > 0) e.hitT -= dt;
      if ((e.boss || e.elite) && e.maxhp > 0) {
        const hk = clamp(e.hp / e.maxhp, 0, 1);
        if (e.hpLag === undefined || hk > e.hpLag) e.hpLag = hk;
        else if (e.flash <= 0 && e.hpLag > hk) e.hpLag = Math.max(hk, e.hpLag - dt * (0.45 + (e.hpLag - hk) * 2.4));
      }
    }
    for (const P of G.players) {
      P.x += (P.tx - P.x) * k; P.y += (P.ty - P.y) * k;
      if (P.moving) P.walkT = (P.walkT || 0) + dt;
      if (P.atkT > 0) P.atkT -= dt;
      if (P.atkCool > 0) P.atkCool -= dt;
      if (P.flameOn > 0) P.flameOn -= dt;
      if (P.recoilT > 0) P.recoilT -= dt;
      if (!G.hostPaused) {
        if (P.ultKind === 'rico') {
          P.ultA = (P.ultA || 0) + dt * 15;
          if (rnd() < dt * 22) { const sa = rnd() * TAU; part(P.x + Math.cos(sa) * 195, P.y - 8 + Math.sin(sa) * 145, -Math.sin(sa) * 170, Math.cos(sa) * 120, 0.24, rnd() < 0.5 ? '#ffd23e' : '#ff5a4e', 5.5, 1, 1); }
        }
        if (P.ultKind === 'kenji') {
          P.gUltTk = (P.gUltTk || 0) - dt;
          if (P.gUltTk <= 0) {
            P.gUltTk = 0.14;
            for (let s = 0; s < 3; s++) {
              const sa = rnd() * TAU, d0 = 75 + rnd() * 255, cx0 = P.x + (rnd() - 0.5) * 440, cy0 = P.y + (rnd() - 0.5) * 290;
              if (G.slashes.length < 48) G.slashes.push({ x0: cx0 - Math.cos(sa) * d0, y0: cy0 - Math.sin(sa) * d0, x1: cx0 + Math.cos(sa) * d0, y1: cy0 + Math.sin(sa) * d0, w: 30, col: s % 2 ? 1 : 0, life: 0.17, max: 0.17 });
              addFx('fx_slash', cx0, cy0 - 8, d0 * 0.85, d0 * 1.9, 0.18, { rot: sa, flipY: s === 1, col: s % 2 ? '#ffd23e' : '#4cc9ff', col2: '#ffffff', mix: 0.54, blend: 'lighter', layer: 1, alpha: 0.9, ult: true });
            }
            AU.play('slash');
          }
        }
        if (P.ultKind === 'sofia') {
          P.gUltTk = (P.gUltTk || 0) - dt; P.gUltWv = (P.gUltWv || 0.56) - dt;
          if (P.gUltWv <= 0) { P.gUltWv = 0.58; sofiaFrostWaveFx(P.x, P.y, 650, 0.84); }
          if (P.gUltTk <= 0) {
            P.gUltTk = 0.2;
            for (let i = 0; i < 3; i++) {
              const sa = rnd() * TAU, sr = 95 + rnd() * 360;
              sofiaCrystalBurstFx(P.x + Math.cos(sa) * sr, P.y + Math.sin(sa) * sr * 0.68, 0.94 + rnd() * 0.24, ((i + ((G.t * 10) | 0)) & 1) === 1);
            }
          }
        }
        if (P.ultKind === 'bruno') {
          P.gUltTk = (P.gUltTk || 0) - dt;
          if (P.gUltTk <= 0) {
            P.gUltTk = 0.55;
            addFx('fx_ring', P.x, P.y + 4, 80, 540, 0.48, { col: '#c98a5a', col2: '#ff8a2e', mix: 0.68, blend: 'source-over', layer: 0, flat: 0.68, alpha: 0.36, ult: true });
            if (G.rings.length < 215) G.rings.push({ k: 'boulders', x: P.x, y: P.y, r: 360, n: 6, seed: G.t * 13.7, life: 0.74, max: 0.74 });
          }
        }
        if (P.ultKind === 'volt') {
          P.gUltTk = (P.gUltTk || 0) - dt;
          if (P.gUltTk <= 0) {
            P.gUltTk = 0.42;
            const ba = rnd() * TAU, br = 150 + rnd() * 260, bx = P.x + Math.cos(ba) * br, by = P.y + Math.sin(ba) * br * 0.64;
            skyBoltFx(bx, by, 72, true);
            const hOff = (((G.t * 8) | 0) & 1) ? 17 : -17;
            const vpts = [[(P.x + hOff) | 0, (P.y - 18) | 0], [bx | 0, (by - 14) | 0]];
            if (G.rings.length < 215) G.rings.push({ k: 'vzap', pts: vpts, big: false, life: 0.24, max: 0.24 });
          }
        }
        if (P.ultKind === 'raven') {
          P.gUltTk = (P.gUltTk || 0) - dt;
          if (P.gUltTk <= 0) { P.gUltTk = 0.26; ravenStormTickFx(P.x, P.y, 1); }
        }
        if (P.ultKind === 'blaze') P.ultA = (P.ultA || 0) + dt * 2.8;
        if (P.ultKind === 'viktor') P.ultA = (P.ultA || 0) + dt * 8.6;
        P.starA = (P.starA || 0) + dt * 6.2;
      }
      if (P.rushing && rnd() < dt * 16) part(P.x + (rnd() - 0.5) * 24, P.y + 12, (rnd() - 0.5) * 40, -30 - rnd() * 30, 0.34, pick(['#ff7ad9', '#6ef3ff', '#fff3a0']), 4 + rnd() * 3, 1);
      if (P.veilT > 0 && rnd() < dt * 14) part(P.x + (rnd() - 0.5) * 22, P.y - 6, 0, -25, 0.28, '#b57cff', 4, 1);
      if (P.surgeSpdT > 0 && rnd() < dt * 14) part(P.x + (rnd() - 0.5) * 24, P.y - 8, (rnd() - 0.5) * 45, -35, 0.22, rnd() < 0.5 ? '#ffe033' : '#6ef3ff', 4, 1);
    }
    if (!G.hostPaused && G.pendQ) {
      for (let i = G.pendQ.length - 1; i >= 0; i--) {
        if (G.t >= G.pendQ[i].t) { const it = G.pendQ.splice(i, 1)[0]; it.fn(); }
      }
    }
    if (!G.hostPaused && G.uo) {
      const gov = G.uo.find((u) => u[0] === 'goven');
      if (gov) {
        G.gFeastT = (G.gFeastT || 0.36) - dt;
        if (G.gFeastT <= 0) { G.gFeastT = 0.46; rosaFeastBurstFx(gov[1], gov[2], 1, false); }
      }
    }
    if (G.boss) { const be = (G.boss.id !== undefined && G.emap.get(G.boss.id)) || G.en.find((e) => e.boss); if (be) { G.boss.x = be.x; G.boss.y = be.y; G.boss.flash = be.flash; } }
    if (G.haz) for (const h of G.haz) { if (h.warn > 0) h.warn = Math.max(0.001, h.warn - dt); else if (h.life > 0) { h.life = Math.max(0, h.life - dt); if (h.kind === 'roll') h.x += ((h.r & 1) ? -1 : 1) * 580 * dt; } }
    if (G.slashes) { for (const sl of G.slashes) sl.life -= dt; G.slashes = G.slashes.filter((sl) => sl.life > 0); }
    tickFx(dt); if (G.hurtFlash > 0) G.hurtFlash -= dt; countRun();
    { const f = G.p.down ? watchFriend() : G.p, k = Math.min(1, dt * (f === G.p ? 10 : 5)); G.cam.x += (f.x - G.cam.x) * k; G.cam.y += (f.y - G.cam.y) * k; }
    const [x, y] = BOT ? botDir(G.p) : inputDir(); inT -= dt;
    if (inT <= 0 || Math.abs(x - lastIn[0]) + Math.abs(y - lastIn[1]) > 0.15) { inT = 0.1; lastIn = [x, y]; NET.send('host', { t: 'in', x: +x.toFixed(2), y: +y.toFixed(2) }); }
  }

  // ================= drawing =================
  let drawAnim = true;
  function draw() {
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = G ? G.stage.bg : '#120e1c'; cx.fillRect(0, 0, cv.width, cv.height);
    if (!G) return;
    drawAnim = !((G.paused && !G.net) || (G.guest && G.hostPaused) || G.over);
    const reduce = reducedFlash(), cutIn = reduce ? null : G.cutIn;
    const z = ZOOM * DPR, sh = drawAnim && !reduce ? Math.min(8, G.shake) : 0, ox = sh ? (rnd() - 0.5) * sh : 0, oy = sh ? (rnd() - 0.5) * sh : 0;
    const camX = G.cam.x - W / 2 / ZOOM + ox, camY = G.cam.y - H / 2 / ZOOM + oy, vw = W / ZOOM, vh = H / ZOOM;
    cx.setTransform(z, 0, 0, z, -camX * z, -camY * z);
    const gp = groundPat(G.stage.ground); if (gp) { cx.fillStyle = gp; cx.fillRect(camX - 10, camY - 10, vw + 20, vh + 20); }
    drawProps(camX, camY, vw, vh, false);
    for (const d of G.decals || []) {
      const key = 'splat' + (d.n % 4);
      if (ok(key)) { cx.globalAlpha = Math.min(0.6, d.life / 4); const sp = tinted(key, d.col), r = d.r * 2.2; cx.save(); cx.translate(d.x, d.y); cx.rotate(d.rot); cx.scale(1, 0.6); cx.drawImage(sp, -r / 2, -r / 2, r, r); cx.restore(); }
      else { cx.globalAlpha = Math.min(0.55, d.life / 4); cx.fillStyle = d.col; cx.beginPath(); cx.ellipse(d.x, d.y, d.r, d.r * 0.55, 0, 0, TAU); cx.fill(); for (let i = 0; i < d.n; i++) { const a = d.rot + i * 2.1; cx.beginPath(); cx.arc(d.x + Math.cos(a) * d.r * 1.15, d.y + Math.sin(a) * d.r * 0.6, d.r * 0.22, 0, TAU); cx.fill(); } }
    }
    cx.globalAlpha = 1;
    drawGMarks(camX, camY, vw, vh);
    for (const u of G.puddles) {
      const k = u.k !== undefined ? u.k : Math.min(1, u.life / 0.4, (u.max - u.life) / 0.2 + 0.2);
      cx.globalAlpha = (u.deep ? 0.46 : 0.38) * k; const g = cx.createRadialGradient(u.x, u.y, 4, u.x, u.y, u.r);
      g.addColorStop(0, u.deep ? '#fff4a0' : '#ffe680'); g.addColorStop(0.58, u.deep ? '#ff8a1e' : '#f0a21a'); g.addColorStop(1, 'rgba(200,90,0,0)');
      cx.fillStyle = g; cx.beginPath(); cx.ellipse(u.x, u.y, u.r, u.r * 0.62, 0, 0, TAU); cx.fill();
      if (u.deep) { cx.strokeStyle = 'rgba(255,215,90,0.42)'; cx.lineWidth = 2; cx.beginPath(); cx.ellipse(u.x, u.y, u.r * 0.78, u.r * 0.48, 0, 0, TAU); cx.stroke(); }
      cx.globalAlpha = 1;
    }
    const UO = G.guest ? (G.uo || []) : heroWorldViews();
    drawHeroGround(UO);
    for (const P of G.players) if (!P.down && (P.ultKind === 'sofia' || (P.chef === 'sofia' && P.ultT > 0))) drawSofiaUltField(P);
    for (const r of G.rings) {
      if (r.k === 'boom') { const k = 1 - r.life / r.max; cx.globalAlpha = (1 - k) * 0.68; cx.strokeStyle = '#ffd36b'; cx.lineWidth = 6 * (1 - k) + 1.5; cx.beginPath(); cx.ellipse(r.x, r.y, r.r * (0.4 + k * 0.6), r.r * (0.4 + k * 0.6) * 0.7, 0, 0, TAU); cx.stroke(); cx.globalAlpha = 1; }
      else if (r.k === 'smash') drawSmashGround(r);
      else if (r.k === 'quake') {
        const k = 1 - r.life / r.max, fade = Math.pow(clamp(1 - k, 0, 1), 0.72), R = r.r * (0.24 + 0.8 * Math.pow(k, 0.52));
        cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.68); cx.lineCap = 'round';
        cx.globalAlpha = fade * 0.68;
        for (let i = 0; i < 8; i++) {
          const ca = i * TAU / 8 + 0.18, cr = R * (i % 2 ? 0.94 : 1.04);
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 7 * fade + 1.6;
          cx.beginPath(); cx.moveTo(Math.cos(ca) * R * 0.24, Math.sin(ca) * R * 0.24); cx.lineTo(Math.cos(ca + 0.1) * cr * 0.6, Math.sin(ca + 0.1) * cr * 0.6); cx.lineTo(Math.cos(ca - 0.05) * cr, Math.sin(ca - 0.05) * cr); cx.stroke();
          cx.strokeStyle = '#c98a5a'; cx.lineWidth = 3.8 * fade + 0.8; cx.stroke();
        }
        cx.globalAlpha = fade * 0.78;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 17 * fade + 3; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = '#c98a5a'; cx.lineWidth = 11 * fade + 2; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = '#ff8a2e'; cx.lineWidth = 6 * fade + 1.2; cx.beginPath(); cx.arc(0, 0, R * 0.985, 0, TAU); cx.stroke();
        cx.strokeStyle = '#ffd23e'; cx.lineWidth = 2.6 * fade + 0.6; cx.beginPath(); cx.arc(0, 0, R * 0.97, 0, TAU); cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
      } else if (r.k === 'frostwave') {
        const k = 1 - r.life / r.max, fade = Math.pow(clamp(1 - k, 0, 1), 0.72), R = r.r * (0.15 + 0.89 * Math.pow(k, 0.56));
        cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.7); cx.lineCap = 'round'; cx.lineJoin = 'round';
        cx.globalAlpha = fade * 0.3; cx.strokeStyle = '#ff58c4'; cx.lineWidth = 18 * fade + 3;
        cx.beginPath(); cx.arc(0, 0, R * 0.96, 0, TAU); cx.stroke();
        cx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const a = (r.seed || 0) + i * TAU / 24 + k * 0.36, rr = R * (i % 2 ? 1.05 : 0.95);
          i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        cx.closePath();
        cx.globalAlpha = fade * 0.78; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 12.5 * fade + 2.4; cx.stroke();
        cx.globalAlpha = fade * 0.88; cx.strokeStyle = '#42dcff'; cx.lineWidth = 6.8 * fade + 1.6; cx.stroke();
        cx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const a = (r.seed || 0) + (i + 0.5) * TAU / 24 - k * 0.32, rr = R * (i % 2 ? 0.93 : 0.85);
          i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        cx.closePath();
        cx.globalAlpha = fade * 0.76; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 10.5 * fade + 2; cx.stroke();
        cx.globalAlpha = fade * 0.88; cx.strokeStyle = '#ff58c4'; cx.lineWidth = 5.6 * fade + 1.3; cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
        for (let i = 0; i < 8; i++) {
          const ba = (r.seed || 0) + i * TAU / 8 + k * 0.42, pink = i % 2 === 1;
          drawFxUnit('fx_sugar', r.x + Math.cos(ba) * R * 0.96, r.y + Math.sin(ba) * R * 0.96 * 0.7, 78 + 38 * fade, ba + G.t * 3, pink ? '#ff4fb8' : '#32d4ff', pink ? '#ff94e2' : '#8ef4ff', 0.66 * fade, 'source-over', 0.84, false, 0.72);
        }
      } else if (r.k === 'freeze') {
        const k = 1 - r.life / r.max, fade = 1 - k, R = r.r * (0.18 + 0.85 * Math.pow(k, 0.5));
        cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.72); cx.globalAlpha = fade * 0.72;
        cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 8.5 * fade + 1.5; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = '#ffffff'; cx.lineWidth = 3.2 * fade + 0.8; cx.beginPath(); cx.arc(0, 0, R * 0.94, 0, TAU); cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
      } else if (r.k === 'bheal') {
        const k = 1 - r.life / r.max, fade = 1 - k, R = r.r * (0.35 + 0.68 * k);
        cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.68); cx.globalAlpha = fade * 0.46;
        cx.strokeStyle = r.spice ? '#ffd23e' : '#3dd9a0'; cx.lineWidth = (r.spice ? 8 : 6) * fade + 1.5;
        cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = '#e8fff5'; cx.lineWidth = 2.2 * fade; cx.beginPath(); cx.arc(0, 0, R * 0.92, 0, TAU); cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
      } else if (r.k === 'mwave') {
        const k = 1 - r.life / r.max, fade = Math.pow(clamp(1 - k, 0, 1), 0.72), R = r.r * (0.18 + 0.86 * Math.pow(k, 0.56));
        cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.68);
        cx.globalAlpha = fade * 0.58;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 11 * fade + 2.5; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = r.evo ? '#ff5af1' : '#3ef2b2'; cx.lineWidth = 6.5 * fade + 1.5; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.globalAlpha = fade * 0.68; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 2.6 * fade + 0.8; cx.setLineDash([12, 8]);
        cx.beginPath(); cx.arc(0, 0, R * 0.88, 0, TAU); cx.stroke(); cx.setLineDash([]);
        cx.restore(); cx.globalAlpha = 1;
      } else if (r.k === 'gpulse') {
        const k = 1 - r.life / r.max, fade = 1 - k, R = r.r * (0.45 + 0.6 * k);
        cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.68); cx.globalAlpha = fade * 0.52;
        cx.strokeStyle = '#b9f26a'; cx.lineWidth = 7 * fade + 1.5; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = '#fff5b8'; cx.lineWidth = 2.4 * fade; cx.beginPath(); cx.arc(0, 0, R * 0.92, 0, TAU); cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
      }
    }
    drawFxLayer(0, camX, camY, vw, vh);
    if (G.haz) { drawHaz(false); cx.globalAlpha = 1; }
    for (const g of G.gems) { const bob = Math.sin(G.t * 4 + g.x * 0.05) * 3; if (g.tier >= 3 || g.v > 8) { cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.5; cx.drawImage(glow(200, 90, 255), g.x - 22, g.y - 22 + bob, 44, 44); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; }
      if (((G.t * 3 + g.x * 0.13) % 4) < 0.18) { cx.globalCompositeOperation = 'lighter'; cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(g.x + 4, g.y - 6 + bob, 2.5, 0, TAU); cx.fill(); cx.globalCompositeOperation = 'source-over'; }
      if (ok('gem' + g.tier)) drawSprite('gem' + g.tier, g.x, g.y + bob, g.v > 8 ? 30 : 20, 1); else { cx.fillStyle = ['#3fa9ff', '#4cff8a', '#c75bff'][g.tier - 1]; cx.beginPath(); cx.arc(g.x, g.y, 6, 0, TAU); cx.fill(); } }
    for (const o of G.drops) {
      if (o.k.startsWith('chest')) { // a pillar of light so nobody misses a chest
        cx.globalCompositeOperation = 'lighter'; const pulse = 0.55 + Math.sin(G.t * 5) * 0.2, gr = cx.createLinearGradient(o.x, o.y - 260, o.x, o.y);
        gr.addColorStop(0, 'rgba(255,200,60,0)'); gr.addColorStop(1, `rgba(255,210,80,${pulse * 0.55})`); cx.fillStyle = gr; cx.fillRect(o.x - 22, o.y - 260, 44, 260);
        cx.globalCompositeOperation = 'source-over'; drawSprite(o.k, o.x, o.y - 4 - Math.abs(Math.sin(G.t * 4)) * 6, 58, 1, 0, true);
      } else if (o.k === 'coin') { const sx = Math.abs(Math.cos(G.t * 5 + o.x * 0.1)) * 0.8 + 0.2; cx.save(); cx.translate(o.x, o.y); cx.scale(sx, 1); drawSprite('coin', 0, Math.sin(G.t * 4 + o.y) * 2, 22, 1, 0, false); cx.restore(); }
      else drawSprite(o.k, o.x, o.y + Math.sin(G.t * 3) * 3, 34, 1, 0, false);
    }
    const act = [];
    for (let i = 0; i < G.en.length; i++) {
      const e = G.en[i], m = e.size + (e.boss ? 140 : 75);
      if (e.x >= camX - m && e.x <= camX + vw + m && e.y >= camY - m && e.y <= camY + vh + m) act.push(e);
    }
    act.sort((a, b) => a.y - b.y);
    for (const e of act) {
      const big = e.boss || e.elite, amp = e.boss ? 0.045 : 0.08, c2 = Math.cos(e.ph * 2);
      const bob = e.mode === 'wind' ? 0 : Math.abs(Math.sin(e.ph)) * (e.d.fly ? 5 : e.boss ? 3 : 3.8);
      let sx = 1 + c2 * amp, sy = 1 - c2 * amp;
      if (e.mode === 'wind') { sx = 1.12; sy = 0.88; } else if (e.mode === 'dash') { sx = 1.1; sy = 0.92; }
      const fl = e.flash > 0;
      const ht = e.hitT > 0 ? clamp(e.hitT / 0.16, 0, 1) : (fl ? clamp(e.flash / 0.1, 0, 1) : 0);
      if (fl || ht > 0) {
        const hk = Math.max(fl ? Math.min(1, e.flash / 0.1) : 0, ht) * (e.boss ? 0.08 : 0.17);
        sx *= 1 + hk; sy *= 1 - hk * 0.82;
      }
      const shS = 1 - bob * 0.025, fy = e.y + e.r * 0.5 - bob, baseFlip = e.face === 1 ? -1 : 1, flip = e.d && e.d.flipSpr ? -baseFlip : baseFlip;
      const jolt = ht * (e.boss ? 4.5 : e.elite ? 7.5 : 10.5) * (e.heavyHit ? 1.25 : 1);
      const hsJ = drawAnim && G.hitStop > 0 && fl ? Math.sin(e.id * 9 + G.hitStop * 420) * 3.5 : 0;
      const jx = (e.hitX || 0) * jolt + hsJ, jy = (e.hitY || 0) * jolt * 0.55;
      const tilt = ht * ((e.hitX !== undefined ? e.hitX : (e.face === 1 ? -1 : 1)) >= 0 ? 1 : -1) * (e.boss ? 0.085 : e.elite ? 0.16 : 0.25);
      cx.fillStyle = 'rgba(0,0,0,0.35)'; cx.beginPath(); cx.ellipse(e.x + jx * 0.4, e.y + e.r * 0.5, e.r * 1.05 * shS, e.r * 0.4 * shS, 0, 0, TAU); cx.fill();
      if (big) { cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.4; const gl = e.boss ? glow(255, 40, 80) : glow(255, 190, 40), r = e.size * 0.65; cx.drawImage(gl, e.x - r, e.y - r, r * 2, r * 2); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; }
      if (Math.abs(tilt) > 0.008) {
        cx.save(); cx.translate(e.x + jx, fy + jy); cx.rotate(tilt);
        drawEnemySpr(e.d.sprite, 0, 0, e.size, sx, sy, flip, false);
        if (fl) { cx.globalAlpha = (big ? 0.62 : 0.88) * Math.min(1, e.flash * 18); drawEnemySpr(e.d.sprite, 0, 0, e.size, sx, sy, flip, true); cx.globalAlpha = 1; }
        cx.restore();
      } else {
        drawEnemySpr(e.d.sprite, e.x + jx, fy + jy, e.size, sx, sy, flip, false);
        if (fl) { cx.globalAlpha = (big ? 0.62 : 0.88) * Math.min(1, e.flash * 18); drawEnemySpr(e.d.sprite, e.x + jx, fy + jy, e.size, sx, sy, flip, true); cx.globalAlpha = 1; }
      }
      if (e.burnT > 0 || e.burning) {
        cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.42 + Math.sin(G.t * 22 + e.id) * 0.1;
        const br = e.r * 1.35; cx.drawImage(e.blueBurn ? glow(70, 195, 255) : glow(255, 115, 25), e.x - br, e.y - e.size * 0.4 - br * 0.8, br * 2, br * 1.8);
        cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
        if (drawAnim && rnd() < 0.13) part(e.x + (rnd() - 0.5) * e.r * 1.1, e.y - e.size * 0.35, (rnd() - 0.5) * 24, -42 - rnd() * 32, 0.3, e.blueBurn ? (rnd() < 0.5 ? '#4cc9ff' : '#ffd23e') : (rnd() < 0.5 ? '#ff7a1e' : '#ffd23e'), 4.2 + rnd() * 3, 1);
      }
      if (e.sugarT > 0 || e.sugared) {
        cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.34;
        const sr = e.r * 1.25; cx.drawImage(glow(110, 235, 255), e.x - sr, e.y - e.size * 0.4 - sr * 0.75, sr * 2, sr * 1.7);
        cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      }
      if ((e.freezeT || 0) > 0 || e.frozen) {
        const iw = e.r * 1.18, ih = e.size * 0.92, cy0 = fy - ih * 0.5;
        cx.globalAlpha = 0.62;
        cx.fillStyle = '#7ff3ff'; cx.strokeStyle = '#ffffff'; cx.lineWidth = 2.4;
        cx.beginPath(); cx.moveTo(e.x, cy0 - ih * 0.58); cx.lineTo(e.x + iw, cy0 - ih * 0.1); cx.lineTo(e.x + iw * 0.72, fy + 2); cx.lineTo(e.x - iw * 0.72, fy + 2); cx.lineTo(e.x - iw, cy0 - ih * 0.1); cx.closePath();
        cx.fill(); cx.stroke();
        cx.fillStyle = '#ffb8ec'; cx.globalAlpha = 0.35;
        cx.beginPath(); cx.moveTo(e.x, cy0 - ih * 0.52); cx.lineTo(e.x + iw * 0.55, cy0); cx.lineTo(e.x, fy); cx.closePath(); cx.fill();
        cx.globalAlpha = 1;
      }
      if ((e.markT || 0) > 0 || e.marked) {
        const mr = Math.max(13, e.r * 0.85), my0 = fy - e.size * 0.48;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 5.2; cx.lineCap = 'round';
        cx.beginPath(); cx.moveTo(e.x - mr, my0 - mr); cx.lineTo(e.x + mr, my0 + mr); cx.moveTo(e.x + mr, my0 - mr); cx.lineTo(e.x - mr, my0 + mr); cx.stroke();
        cx.strokeStyle = ((G.t * 16) | 0) % 2 ? '#ffffff' : '#4cc9ff'; cx.lineWidth = 2.6; cx.stroke();
      }
      if ((e.shockT || 0) > 0 || e.shocked) {
        const sy0 = fy - e.size * 0.48, sr = Math.max(12, e.r * 0.88);
        cx.strokeStyle = ((G.t * 22 + e.id) | 0) % 2 ? '#ffe033' : '#6ef3ff'; cx.lineWidth = 2.6; cx.lineCap = 'round';
        cx.beginPath();
        cx.moveTo(e.x - sr * 0.7, sy0 - sr * 0.45); cx.lineTo(e.x - 2, sy0 - 2); cx.lineTo(e.x + 3, sy0 - sr * 0.3); cx.lineTo(e.x + sr * 0.75, sy0 + sr * 0.45);
        cx.stroke();
      }
      if (e.stunT > 0 || e.stunned) {
        const hy = fy - e.size * sy - 6, ow = Math.max(12, e.r * 0.7);
        for (let s = 0; s < 2; s++) {
          const sa = G.t * 8 + e.id + s * Math.PI, sx2 = e.x + Math.cos(sa) * ow, sy2 = hy + Math.sin(sa) * 4.5;
          cx.fillStyle = '#ffd23e'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.2;
          cx.beginPath(); for (let p = 0; p < 8; p++) { const pr = p % 2 ? 2.4 : 6, pa = sa + p * Math.PI / 4; p ? cx.lineTo(sx2 + Math.cos(pa) * pr, sy2 + Math.sin(pa) * pr) : cx.moveTo(sx2 + Math.cos(pa) * pr, sy2 + Math.sin(pa) * pr); }
          cx.closePath(); cx.fill(); cx.stroke();
        }
      }
    }
    if (G.pops && G.pops.length) {
      for (const p of G.pops) {
        if (p.x < camX - p.s || p.x > camX + vw + p.s || p.y < camY - p.s || p.y > camY + vh + p.s) continue;
        const k = 1 - p.life / p.max, sc = 1 + k * 0.34;
        cx.globalAlpha = (1 - k) * 0.85;
        drawEnemySpr(p.k, p.x, p.y - k * 8, p.s, sc * (1 + k * 0.1), sc * (1 - k * 0.06), p.flip, true);
      }
      cx.globalAlpha = 1;
    }
    const SV = G.guest ? G.sv : shotViews();
    cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round';
    for (const t of G.trails || []) { cx.strokeStyle = t[4] ? 'rgba(255,200,60,0.32)' : 'rgba(255,240,200,0.22)'; cx.lineWidth = t[4] ? 7 : 4.5; cx.beginPath(); cx.moveTo(t[2], t[3]); cx.lineTo(t[0], t[1]); cx.stroke(); }
    for (const a of G.arcs || []) for (let i = 0; i < a[4]; i++) { const st = a[3] + i * TAU / a[4]; for (let k = 0; k < 5; k++) { const f = 1 - k / 5; cx.strokeStyle = a[5] ? `rgba(255,200,70,${0.26 * f})` : `rgba(255,238,200,${0.18 * f})`; cx.lineWidth = (a[5] ? 11 : 7.5) * f; cx.beginPath(); cx.arc(a[0], a[1], a[2], st - 0.16 * (k + 1), st - 0.16 * k); cx.stroke(); } }
    cx.globalCompositeOperation = 'source-over';
    for (const s of SV) drawShotView(s);
    drawHeroObjects(UO);
    if (!G.guest) for (const s of G.shots) {
      if (s.k === 'pepper') { cx.strokeStyle = 'rgba(255,60,60,0.5)'; cx.lineWidth = 2; cx.beginPath(); cx.ellipse(s.tx, s.ty, s.r, s.r * 0.6, 0, 0, TAU); cx.stroke(); }
      else if (s.k === 'icube') { cx.strokeStyle = 'rgba(110,243,255,0.42)'; cx.lineWidth = 2; cx.beginPath(); cx.ellipse(s.tx, s.ty, s.r, s.r * 0.6, 0, 0, TAU); cx.stroke(); }
    }
    for (const P of G.players) drawPlayer(P);
    drawHeroTop(UO);
    for (const r of G.rings) {
      if (r.k === 'cone') { const k = r.life / r.max; cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = k * 0.34; const g = cx.createRadialGradient(r.x, r.y, 10, r.x, r.y, r.range); g.addColorStop(0, '#fff1a0'); g.addColorStop(0.5, '#ff8a1e'); g.addColorStop(1, 'rgba(255,40,0,0)'); cx.fillStyle = g; cx.beginPath(); cx.moveTo(r.x, r.y); cx.arc(r.x, r.y, r.range, r.a - r.half, r.a + r.half); cx.closePath(); cx.fill(); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; }
      else if (r.k === 'kcone') {
        const k = r.life / r.max;
        cx.save(); cx.globalAlpha = k * 0.44;
        const g = cx.createRadialGradient(r.x, r.y, 10, r.x, r.y, r.range);
        g.addColorStop(0, r.evo ? '#ffd23e' : '#ff9aa2'); g.addColorStop(0.45, r.evo ? '#ff481e' : '#e62e3a'); g.addColorStop(1, 'rgba(180,20,30,0)');
        cx.fillStyle = g; cx.beginPath(); cx.moveTo(r.x, r.y); cx.arc(r.x, r.y, r.range * (1.06 - k * 0.14), r.a - r.half, r.a + r.half); cx.closePath(); cx.fill();
        cx.globalAlpha = k * 0.62; cx.strokeStyle = r.evo ? '#ffb02e' : '#ff5a66'; cx.lineWidth = 3.2 * k + 1;
        cx.beginPath(); cx.arc(r.x, r.y, r.range * (1.02 - k * 0.14), r.a - r.half * 0.88, r.a + r.half * 0.88); cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
      }
      else if (r.k === 'slash') drawSlashRing(r);
      else if (r.k === 'smash') drawSmashTop(r);
      else if (r.k === 'kwind') {
        const k = 1 - r.life / r.max, fade = 1 - k, R = r.r * (0.55 + 0.5 * k);
        cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.76); cx.globalAlpha = fade;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 12 * fade + 2; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = '#4cc9ff'; cx.lineWidth = 7 * fade + 1; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.strokeStyle = '#ffffff'; cx.lineWidth = 2.5 * fade; cx.beginPath(); cx.arc(0, 0, R * 1.02, G.t * 10, G.t * 10 + 4.2); cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
      } else if (r.k === 'xslash') {
        const k = 1 - r.life / r.max, fade = 1 - k, R = r.r * (0.65 + 0.55 * k);
        cx.save(); cx.translate(r.x, r.y); cx.globalAlpha = fade; cx.lineCap = 'round';
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 10 * fade + 2;
        cx.beginPath(); cx.moveTo(-R, -R * 0.75); cx.lineTo(R, R * 0.75); cx.moveTo(R, -R * 0.75); cx.lineTo(-R, R * 0.75); cx.stroke();
        cx.strokeStyle = '#4cc9ff'; cx.lineWidth = 6 * fade + 1; cx.stroke();
        cx.strokeStyle = '#ffffff'; cx.lineWidth = 2.5 * fade; cx.stroke();
        cx.restore(); cx.globalAlpha = 1;
      } else if (r.k === 'whip') drawWhipRing(r);
      else if (r.k === 'kick') drawKickRing(r);
      else if (r.k === 'ispike') drawIceSpikeRing(r);
      else if (r.k === 'trident') drawIceTridentRing(r);
      else if (r.k === 'bmuzzle') drawBronzeMuzzleRing(r);
      else if (r.k === 'skybolt') drawSkyBoltRing(r);
      else if (r.k === 'boulders') {
        const k = 1 - r.life / r.max, fade = k > 0.74 ? (1 - k) / 0.26 : 1, nB = r.n || 12, sd = r.seed || 0;
        for (let i = 0; i < nB; i++) {
          const aa = i * TAU / nB + Math.sin(sd + i * 2.3) * 0.25;
          const dist = r.r * (0.28 + ((i * 37) % 68) / 100) * Math.pow(k, 0.72);
          const bx = r.x + Math.cos(aa) * dist, by = r.y + Math.sin(aa) * dist * 0.68;
          const arcK = k < 0.76 ? Math.sin((k / 0.76) * Math.PI) : Math.sin(((k - 0.76) / 0.24) * Math.PI) * 0.28;
          const hop = arcK * (78 + (i % 4) * 26), br = (11.5 + (i % 4) * 3.8) * (0.75 + 0.25 * fade);
          cx.globalAlpha = 0.32 * fade; cx.fillStyle = '#120810';
          cx.beginPath(); cx.ellipse(bx, by + 6, br * 0.95, br * 0.38, 0, 0, TAU); cx.fill();
          cx.save(); cx.translate(bx, by - hop); cx.rotate(sd + i + k * (7 + (i % 3) * 2.8) * (i % 2 ? 1 : -1));
          cx.globalAlpha = fade;
          cx.fillStyle = i % 2 ? '#b87344' : '#965830'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.4; cx.lineJoin = 'round';
          cx.beginPath();
          for (let v = 0; v < 6; v++) {
            const va = v * TAU / 6, vr = br * (v % 2 ? 0.78 : 1.08);
            v ? cx.lineTo(Math.cos(va) * vr, Math.sin(va) * vr) : cx.moveTo(Math.cos(va) * vr, Math.sin(va) * vr);
          }
          cx.closePath(); cx.fill(); cx.stroke();
          cx.fillStyle = '#f0b878';
          cx.beginPath(); cx.moveTo(-br * 0.6, -br * 0.25); cx.lineTo(0, -br * 0.82); cx.lineTo(br * 0.62, -br * 0.2); cx.lineTo(0, br * 0.08); cx.closePath(); cx.fill();
          cx.strokeStyle = i % 2 ? '#ffd23e' : '#ff6a1e'; cx.lineWidth = 2.8;
          cx.beginPath(); cx.moveTo(-br * 0.55, br * 0.32); cx.lineTo(0, br * 0.62); cx.lineTo(br * 0.58, br * 0.25); cx.stroke();
          cx.restore();
        }
        cx.globalAlpha = 1;
      } else if (r.k === 'rblade') {
        const k = 1 - r.life / r.max, fade = Math.sin(k * Math.PI);
        if (fade > 0.02) {
          const bx = r.x0 + (r.x1 - r.x0) * k, by = r.y0 + (r.y1 - r.y0) * k;
          const tx0 = bx - Math.cos(r.a) * 88, ty0 = by - Math.sin(r.a) * 88;
          cx.save(); cx.lineCap = 'round';
          cx.globalAlpha = fade * 0.58; cx.strokeStyle = r.teal ? '#3ee6d0' : '#8b4dff'; cx.lineWidth = 7 * fade + 2;
          cx.beginPath(); cx.moveTo(tx0, ty0); cx.lineTo(bx, by); cx.stroke();
          cx.strokeStyle = '#e0c6ff'; cx.lineWidth = 2.2 * fade + 0.6; cx.stroke();
          cx.restore(); cx.globalAlpha = 1;
          drawShotView(['flock', bx, by, r.a, r.sz, 0, 1]);
        }
      }
    }
    drawFxLayer(1, camX, camY, vw, vh);
    let curAdd = 0;
    cx.lineCap = 'round';
    for (let i = 0; i < G.parts.length; i++) {
      const q = G.parts[i];
      if (q.x < camX - 36 || q.x > camX + vw + 36 || q.y < camY - 36 || q.y > camY + vh + 36) continue;
      const k = q.life / q.max, wantAdd = q.add ? 1 : 0;
      if (wantAdd !== curAdd) { curAdd = wantAdd; cx.globalCompositeOperation = curAdd ? 'lighter' : 'source-over'; }
      cx.globalAlpha = Math.min(1, k * 1.4) * (q.shape === 3 ? 0.52 : 1);
      const sz = q.size * (q.shape === 3 ? (1.6 - k * 0.7) : (0.4 + k * 0.6));
      if (q.shape === 1) {
        const sp = Math.hypot(q.vx, q.vy) || 1, nx = q.vx / sp, ny = q.vy / sp, len = Math.max(sz * 1.8, Math.min(26, sp * 0.045));
        cx.strokeStyle = q.col; cx.lineWidth = Math.max(2, sz * 0.62);
        cx.beginPath(); cx.moveTo(q.x - nx * len, q.y - ny * len); cx.lineTo(q.x + nx * len * 0.35, q.y + ny * len * 0.35); cx.stroke();
      } else if (q.shape === 2) {
        const rs = sz * 1.15;
        cx.fillStyle = q.col;
        cx.beginPath(); cx.moveTo(q.x, q.y - rs); cx.lineTo(q.x + rs * 0.72, q.y); cx.lineTo(q.x, q.y + rs); cx.lineTo(q.x - rs * 0.72, q.y); cx.closePath(); cx.fill();
      } else {
        cx.fillStyle = q.col; cx.beginPath(); cx.arc(q.x, q.y, sz, 0, TAU); cx.fill();
      }
    }
    if (curAdd) cx.globalCompositeOperation = 'source-over';
    cx.globalAlpha = 1;
    for (const r of G.rings) if (r.k === 'wave') { const k = 1 - r.life / r.max; cx.globalAlpha = (1 - k) * 0.45; cx.strokeStyle = '#ff9a3e'; cx.lineWidth = 10 * (1 - k) + 2.5; cx.beginPath(); cx.ellipse(r.x, r.y, r.r * (0.25 + 0.75 * k), r.r * (0.25 + 0.75 * k) * 0.7, 0, 0, TAU); cx.stroke(); cx.strokeStyle = '#ffe0a0'; cx.lineWidth = 2.5; cx.stroke(); cx.globalAlpha = 1; }
    cx.globalCompositeOperation = 'lighter';
    for (const r of G.rings) if (r.k === 'zap') { cx.globalAlpha = r.life / r.max; cx.strokeStyle = '#7fe0ff'; cx.lineWidth = 6; cx.lineJoin = 'round'; cx.beginPath(); r.pts.forEach(([x, y], i) => { const jx = i && i < r.pts.length - 1 ? Math.sin(G.t * 53 + i * 2.3 + x * 0.1) * 7 : 0, jy = i && i < r.pts.length - 1 ? Math.cos(G.t * 47 + i * 3.1 + y * 0.1) * 7 : 0; i ? cx.lineTo(x + jx, y + jy) : cx.moveTo(x, y); }); cx.stroke(); cx.strokeStyle = '#ffffff'; cx.lineWidth = 2; cx.stroke(); }
    cx.globalCompositeOperation = 'source-over';
    for (const r of G.rings) if (r.k === 'vzap') {
      const al = clamp(r.life / r.max, 0, 1);
      cx.lineJoin = 'round'; cx.lineCap = 'round';
      if (r.big) {
        const subPts = [], altPts = [];
        for (let i = 0; i < r.pts.length - 1; i++) {
          const [x0, y0] = r.pts[i], [x1, y1] = r.pts[i + 1];
          const dx = x1 - x0, dy = y1 - y0, L2 = Math.hypot(dx, dy) || 1, nx = -dy / L2, ny = dx / L2;
          if (i === 0) { subPts.push([x0, y0]); altPts.push([x0, y0]); }
          const segs = 5;
          for (let s = 1; s < segs; s++) {
            const f = s / segs, env = Math.sin(f * Math.PI);
            const j1 = Math.sin(G.t * 48 + i * 5.1 + s * 2.7 + x0 * 0.05) * 18 * env;
            const j2 = Math.cos(G.t * 53 + i * 4.3 + s * 3.3 + y0 * 0.05) * 13 * env;
            subPts.push([x0 + dx * f + nx * j1, y0 + dy * f + ny * j1]);
            altPts.push([x0 + dx * f - nx * j2, y0 + dy * f - ny * j2]);
          }
          subPts.push([x1, y1]); altPts.push([x1, y1]);
        }
        cx.globalAlpha = al * 0.42; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 9.5 * al + 2;
        cx.beginPath(); subPts.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
        cx.globalAlpha = al * 0.88; cx.strokeStyle = '#ffe033'; cx.lineWidth = 5.4 * al + 1.4; cx.stroke();
        cx.globalAlpha = al * 0.72; cx.strokeStyle = '#fff9c4'; cx.lineWidth = 1.8 * al + 0.5; cx.stroke();
        cx.globalAlpha = al * 0.74; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 2.8 * al + 0.8;
        cx.beginPath(); altPts.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
        cx.globalAlpha = al * 0.82;
        for (let i = 1; i < r.pts.length; i++) {
          cx.fillStyle = i % 2 ? '#ffe033' : '#6ef3ff';
          cx.beginPath(); cx.arc(r.pts[i][0], r.pts[i][1], 5.5 * al + 1.5, 0, TAU); cx.fill();
        }
      } else {
        cx.globalAlpha = al * 0.88;
        const jpts = r.pts.map(([px, py], i) => (i && i < r.pts.length - 1 ? [px + Math.sin(G.t * 57 + i * 2.7 + px * 0.1) * 7, py + Math.cos(G.t * 49 + i * 3.3 + py * 0.1) * 7] : [px, py]));
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.5 * al + 1.8;
        cx.beginPath(); jpts.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
        cx.strokeStyle = '#ffe033'; cx.lineWidth = 4.8 * al + 1; cx.stroke();
        cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 2.2 * al + 0.5; cx.stroke();
        cx.fillStyle = '#ffe033';
        for (let i = 1; i < r.pts.length; i++) { cx.beginPath(); cx.arc(r.pts[i][0], r.pts[i][1], 4.2 * al + 1.2, 0, TAU); cx.fill(); }
      }
    }
    cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
    for (const r of G.rings) if (r.k === 'star') {
      const k = r.life / r.max, R2 = r.r * (1.25 - k * 0.45);
      drawFxUnit('fx_impact', r.x, r.y, R2 * 2.1, r.a, r.col || '#ffd23e', '#ffffff', k * 0.95, 'lighter', 0.38, false, 0);
    }
    cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
    for (const r of G.rings) if (r.k === 'pop') { const k = r.life / r.max; cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = k * 0.28; const gl = glow(255, 245, 200), rr = Math.min(115, r.r) * (0.95 - k * 0.25); cx.drawImage(gl, r.x - rr, r.y - rr, rr * 2, rr * 2); cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = k * 0.62; cx.strokeStyle = r.col || '#fff6c8'; cx.lineWidth = 3 * k + 1; cx.beginPath(); cx.arc(r.x, r.y, r.r * (0.45 + (1 - k) * 0.6), 0, TAU); cx.stroke(); cx.globalAlpha = 1; }
    drawProps(camX, camY, vw, vh, true);
    cx.textAlign = 'center'; cx.lineJoin = 'round';
    for (const t of G.texts) {
      const sy = (t.y - camY) * ZOOM; // fade numbers that drift up under the HUD (timer, boss bar)
      const nearMe = !t.big && Math.abs(t.x - G.p.x) < 60 && t.y > G.p.y - 110 && t.y < G.p.y + 30; // never bury the chef under numbers
      const nearBan = t.big && (G.banner || G.ultBan || G.cutIn) && sy > 95 && sy < 245;
      cx.globalAlpha = Math.min(1, t.life / 0.28) * (sy < 155 ? 0.22 : 1) * (nearMe ? 0.3 : 1) * (nearBan ? 0.32 : 1);
      if (!t.big && t.pop > 0) {
        const pk = clamp(t.pop / (t.maxPop || 0.16), 0, 1);
        const sc = 1 + Math.sin(pk * Math.PI) * (t.crit ? 0.68 : t.ult ? 0.5 : 0.36);
        cx.save(); cx.translate(t.x, t.y); cx.scale(sc, sc); cx.translate(-t.x, -t.y);
      }
      if (t.big) {
        cx.font = '22px "Lilita One", sans-serif'; cx.lineWidth = 5.5; cx.strokeStyle = '#1a0b16';
        cx.strokeText(t.s, t.x, t.y); cx.fillStyle = t.col; cx.fillText(t.s, t.x, t.y);
      } else if (t.crit) {
        const cs = t.v + '!';
        cx.font = '25px "Lilita One", sans-serif'; cx.lineWidth = 5.8; cx.strokeStyle = '#1a0b16';
        cx.strokeText(cs, t.x, t.y); cx.fillStyle = '#ffd23e'; cx.fillText(cs, t.x, t.y);
      } else {
        cx.font = (t.ult ? '18px' : '14px') + ' "Lilita One", sans-serif'; cx.lineWidth = t.ult ? 4.4 : 3.4; cx.strokeStyle = '#1a0b16';
        cx.strokeText(t.v, t.x, t.y); cx.fillStyle = t.ult ? (t.col || '#ffe580') : '#ffffff'; cx.fillText(t.v, t.x, t.y);
      }
      if (!t.big && t.pop > 0) cx.restore();
    }
    cx.globalAlpha = 1;
    for (const e of act) if (e.elite && !e.boss && e.alive !== false) drawOverheadBar(e);
    const fogWarning = drawFog(camX, camY, vw, vh);
    // Put the screen-space effects below the world-space threat indicators.
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (!reduce && G.scrFlash) {
      const sf = G.scrFlash, fk = clamp(sf.life / sf.max, 0, 1), fa = sf.peak * fk * fk;
      if (fa > 0.004) {
        const fr = Math.min(W, H) * 0.52, fg = cx.createRadialGradient(W * 0.5, H * 0.5, fr * 0.08, W * 0.5, H * 0.5, fr);
        fg.addColorStop(0, `rgba(${sf.r}, ${sf.g}, ${sf.b}, ${fa.toFixed(3)})`);
        fg.addColorStop(1, `rgba(${sf.r}, ${sf.g}, ${sf.b}, 0)`);
        cx.fillStyle = fg;
        cx.fillRect(W * 0.5 - fr, H * 0.5 - fr, fr * 2, fr * 2);
      }
    }
    cx.drawImage(vign, 0, 0, W, H);
    if (G.hurtFlash > 0) {
      const alpha = reduce ? Math.min(0.1, G.hurtFlash * 0.4) : G.hurtFlash * 0.8;
      cx.fillStyle = `rgba(255,30,60,${alpha})`; cx.fillRect(0, 0, W, H);
    }
    if (cutIn) drawCutIn(cutIn);
    else if (G.ultBan) drawUltBanner(G.ultBan);
    cx.setTransform(z, 0, 0, z, -camX * z, -camY * z);
    if (G.haz) { drawHaz(true); cx.globalAlpha = 1; }
    for (const b of G.ebul) {
      cx.fillStyle = '#1a0b16'; cx.beginPath(); cx.arc(b.x, b.y, b.r + 3, 0, TAU); cx.fill();
      cx.fillStyle = '#ff2e24'; cx.strokeStyle = '#fff0a8'; cx.lineWidth = 2.2;
      cx.beginPath(); cx.arc(b.x, b.y, b.r, 0, TAU); cx.fill(); cx.stroke();
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(b.x - b.r * 0.28, b.y - b.r * 0.28, Math.max(2.6, b.r * 0.3), 0, TAU); cx.fill();
    }
    for (const e of G.en) if (e.boss && e.alive !== false && e.mode === 'wind') {
      const P = nearestPlayer(e.x, e.y), dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy) || 1;
      const nx = dx / d, ny = dy / d, ex = e.x + nx * (d + 85), ey = e.y + ny * (d + 85), hw = Math.min(28, e.r * 0.55);
      const flash = reduce || ((G.t * 18) | 0) % 2 === 0;
      cx.save();
      cx.globalAlpha = 0.22; cx.fillStyle = '#ff2e63';
      cx.beginPath();
      cx.moveTo(e.x - ny * hw, e.y + nx * hw); cx.lineTo(ex - ny * hw, ey + nx * hw);
      cx.lineTo(ex + ny * hw, ey - nx * hw); cx.lineTo(e.x + ny * hw, e.y - nx * hw);
      cx.closePath(); cx.fill();
      cx.globalAlpha = 0.94; cx.lineCap = 'round'; cx.setLineDash([12, 8]);
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.5;
      cx.beginPath(); cx.moveTo(e.x, e.y); cx.lineTo(ex, ey); cx.stroke();
      cx.beginPath(); cx.ellipse(e.x, e.y + 8, e.r * 1.18, e.r * 0.76, 0, 0, TAU); cx.stroke();
      cx.strokeStyle = flash ? '#ffd23e' : '#ff4d7a'; cx.lineWidth = 4.2;
      cx.beginPath(); cx.moveTo(e.x, e.y); cx.lineTo(ex, ey); cx.stroke();
      cx.beginPath(); cx.ellipse(e.x, e.y + 8, e.r * 1.18, e.r * 0.76, 0, 0, TAU); cx.stroke();
      cx.setLineDash([]);
      // directional arrowhead at end of charge corridor
      const ang = Math.atan2(ny, nx);
      cx.translate(ex, ey); cx.rotate(ang);
      cx.fillStyle = flash ? '#ffd23e' : '#ff4d7a'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.2; cx.lineJoin = 'round';
      cx.beginPath(); cx.moveTo(14, 0); cx.lineTo(-10, -11); cx.lineTo(-5, 0); cx.lineTo(-10, 11); cx.closePath(); cx.fill(); cx.stroke();
      cx.restore();
      drawWarnMark(e.x, e.y - e.size * 0.88, '#ffd23e', '#e91e63', 1.12);
    }
    for (const e of act) if (e.boss && e.alive !== false) drawOverheadBar(e);
    if (fogWarning) drawFogWarning(cutIn);
    drawWind();
    // screen space
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (!G.p.down) G.myDownAt = 0; else if (!G.myDownAt) G.myDownAt = G.t;
    if (G.p.down && G.n > 1) { const secs = Math.max(1, Math.ceil(22 - (G.t - G.myDownAt))), lines = W < 600 ? ['You are down!', `Back up in ${secs}s or get revived`] : [`You are down! Back up in ${secs}s, or a friend can revive you`]; cx.font = `${Math.min(30, W / 17)}px "Lilita One", sans-serif`; cx.textAlign = 'center'; cx.lineWidth = 6; cx.strokeStyle = '#1a0b16'; cx.fillStyle = '#ffd23e'; lines.forEach((m, k) => { const y = H * 0.7 + k * Math.min(34, W / 15); cx.strokeText(m, W / 2, y); cx.fillText(m, W / 2, y); }); }
    if (G.p.hp < G.p.st.hp * 0.3 || G.p.down) { cx.strokeStyle = `rgba(255,30,60,${reduce ? 0.15 : 0.35 + Math.sin(G.t * 8) * 0.2})`; cx.lineWidth = 18; cx.strokeRect(0, 0, W, H); }
    const pointer = (wx, wy, col) => { const bx = (wx - camX) * ZOOM, by = (wy - camY) * ZOOM; if (bx >= 0 && by >= 0 && bx <= W && by <= H) return; const a = Math.atan2(by - H / 2, bx - W / 2), r = Math.min(W, H) / 2 - 40; cx.save(); cx.translate(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); cx.rotate(a); cx.fillStyle = col; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3; cx.beginPath(); cx.moveTo(18, 0); cx.lineTo(-10, -12); cx.lineTo(-10, 12); cx.closePath(); cx.fill(); cx.stroke(); cx.restore(); };
    { let anyB = false; for (const e of G.en) if (e.boss && e.alive !== false) { pointer(e.x, e.y, '#ff3b6e'); anyB = true; } if (!anyB && G.boss && G.boss.alive && G.boss.x !== undefined) pointer(G.boss.x, G.boss.y, '#ff3b6e'); }
    for (const P of G.players) if (P !== G.p) { pointer(P.x, P.y, P.down ? '#ff6b7a' : P.col); if (P.down && !G.p.down) { const bx = (P.x - camX) * ZOOM, by = (P.y - camY) * ZOOM; const a = Math.atan2(by - H / 2, bx - W / 2), r = Math.min(W, H) / 2 - 64; const off = bx < 0 || by < 0 || bx > W || by > H; const tx = off ? W / 2 + Math.cos(a) * r : bx, ty = off ? H / 2 + Math.sin(a) * r : by - 60; cx.font = '17px "Lilita One", sans-serif'; cx.textAlign = 'center'; cx.lineWidth = 5; cx.strokeStyle = '#1a0b16'; cx.strokeText('REVIVE ' + (P.name || ''), tx, ty); cx.fillStyle = '#ff6b7a'; cx.fillText('REVIVE ' + (P.name || ''), tx, ty); } }
    for (const e of G.en) if (e.elite) pointer(e.x, e.y, '#ffb400'); // elites carry chests: always show where they are
    for (const o of G.drops) if (o.k === 'chest' || o.k === 'chest2') pointer(o.x, o.y, '#ffd23e');
    if (joy.on && !joy.fixed && !BOT) {
      const dx = joy.x - joy.ox, dy = joy.y - joy.oy, d = Math.hypot(dx, dy), m = Math.min(1, 50 / (d || 1));
      cx.globalAlpha = 0.5; cx.fillStyle = '#ffffff22'; cx.strokeStyle = '#ffffff88'; cx.lineWidth = 3; cx.beginPath(); cx.arc(joy.ox, joy.oy, 54, 0, TAU); cx.fill(); cx.stroke();
      cx.globalAlpha = 0.85; cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(joy.ox + dx * m, joy.oy + dy * m, 24, 0, TAU); cx.fill(); cx.globalAlpha = 1;
    }
    if (G.banner) {
      const b = G.banner; cx.globalAlpha = clamp(Math.min(b.life * 3, 1), 0, 1);
      const fs = Math.min(38, Math.max(20, W / 17)); cx.font = `${fs}px "Lilita One", sans-serif`; cx.textAlign = 'center'; cx.lineWidth = 8; cx.strokeStyle = '#1a0b16';
      const topBoss = W <= 700 && H > 500 && $('#bossbar') && $('#bossbar').classList.contains('on');
      const by = (H < 480 ? 116 : (topBoss ? 196 : 154)) + (cutIn ? 115 : G.ultBan ? 50 : 0);
      cx.strokeText(b.text, W / 2, by); cx.fillStyle = b.col; cx.fillText(b.text, W / 2, by); cx.globalAlpha = 1;
    }
  }
  function drawCutIn(ci) {
    const prog = clamp(1 - ci.life / ci.max, 0, 1);
    const enter = 1 - Math.pow(1 - clamp(prog / 0.22, 0, 1), 3);
    const exit = clamp(ci.life / 0.16, 0, 1), al = Math.min(enter, exit);
    if (al <= 0.01) return;
    const col = ci.col || '#ffd23e', [cr, cg, cb] = hexRgb(col);
    const bh = clamp(H * 0.19, 82, 144), cy = clamp(H * 0.25, 108, 224), slant = -0.155;
    cx.save();
    cx.translate(W * 0.5, cy); cx.rotate(slant);
    const bw = W * 1.32, slideX = (1 - enter) * W * 0.45 - (1 - exit) * W * 0.22;
    // Diagonal anime action band in chef's signature color
    cx.globalAlpha = al * 0.94 * WIDE_ULT_ALPHA;
    cx.fillStyle = '#140814';
    cx.fillRect(-bw * 0.5 + slideX, -bh * 0.5 - 7, bw, 7);
    cx.fillRect(-bw * 0.5 + slideX, bh * 0.5, bw, 7);
    const bg = cx.createLinearGradient(-bw * 0.45, 0, bw * 0.45, 0);
    bg.addColorStop(0, '#180a1c');
    bg.addColorStop(0.22, `rgb(${(cr * 0.85) | 0},${(cg * 0.85) | 0},${(cb * 0.85) | 0})`);
    bg.addColorStop(0.58, col);
    bg.addColorStop(1, '#1a0c24');
    cx.fillStyle = bg; cx.fillRect(-bw * 0.5 + slideX, -bh * 0.5, bw, bh);
    // Crisp speed lines streaming across the band (frozen on pause because G.t is frozen)
    cx.save();
    cx.beginPath(); cx.rect(-bw * 0.5, -bh * 0.5, bw, bh); cx.clip();
    cx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
      const ly = -bh * 0.44 + ((i * 37) % 100) / 100 * bh * 0.88;
      const lw = 110 + (i % 4) * 85;
      const lx = (((G.t * (1250 + (i % 3) * 320) + i * 193) % (bw + 320)) - bw * 0.5 - 160);
      cx.globalAlpha = al * (0.2 + (i % 3) * 0.12) * WIDE_ULT_ALPHA;
      cx.fillStyle = i % 2 ? '#ffffff' : '#fff4b8';
      cx.fillRect(lx, ly, lw, 2 + (i % 3) * 1.4);
    }
    // Bright glow behind portrait
    const px = -Math.min(W * 0.26, 230) - (1 - enter) * 140;
    cx.globalAlpha = al * 0.65 * WIDE_ULT_ALPHA;
    cx.drawImage(glow(255, 240, 180), px - bh * 1.05, -bh * 1.05, bh * 2.1, bh * 2.1);
    cx.globalCompositeOperation = 'source-over';
    cx.restore();
    // Gold & white top/bottom speed borders
    cx.globalAlpha = al * WIDE_ULT_ALPHA;
    cx.fillStyle = '#fff5c0';
    cx.fillRect(-bw * 0.5 + slideX, -bh * 0.5 - 2, bw, 4);
    cx.fillRect(-bw * 0.5 + slideX, bh * 0.5 - 2, bw, 4);
    cx.globalAlpha = al;
    // Big chef attack sprite <chef>_a2 bursting out of the diagonal band!
    const spKey = (ci.chef.sprite || ci.chef.id) + '_a2';
    const wf = Number((window.MC_WALK || {})[(ci.chef.sprite || ci.chef.id) + '_a']) || 1;
    const portH = bh * 1.56 * wf * (1 + (1 - enter) * 0.14 + (1 - exit) * 0.06);
    const pSpr = spr(spKey, portH * DPR) || spr(ci.chef.sprite, portH * DPR);
    const portX = -Math.min(W * 0.25, 215) - (1 - enter) * 150;
    if (pSpr) {
      const pw = pSpr.width / pSpr.height * portH;
      const fSpr = flashSpr(ok(spKey) ? spKey : ci.chef.sprite, portH * DPR);
      if (fSpr) {
        cx.globalAlpha = al * 0.55;
        cx.drawImage(fSpr, portX - pw * 0.5 - 4, bh * 0.52 - portH - 3, pw + 8, portH + 6);
      }
      cx.globalAlpha = al;
      cx.drawImage(pSpr, portX - pw * 0.5, bh * 0.52 - portH, pw, portH);
    } else {
      drawChefBadge(ci.chef, portX, 0, bh * 0.52, false);
    }
    // Ultimate title & chef name callout
    const tx = Math.max(-24, portX + bh * 0.72) + (1 - enter) * 130;
    const sub = `${(ci.pName || ci.chef.name || 'CHEF').toUpperCase()} · ULTIMATE`;
    const subFs = Math.round(clamp(bh * 0.18, 13, 21));
    const ttl = `${ci.name.toUpperCase()}!`;
    const ttlFs = Math.round(clamp(Math.min(bh * 0.44, (W * 0.56) / Math.max(8, ttl.length * 0.58)), 22, 54));
    cx.textAlign = 'left'; cx.textBaseline = 'middle'; cx.lineJoin = 'round';
    cx.font = `${subFs}px "Lilita One", sans-serif`;
    cx.lineWidth = 4.5; cx.strokeStyle = '#140814';
    cx.strokeText(sub, tx, -bh * 0.24);
    cx.fillStyle = '#fff5c8'; cx.fillText(sub, tx, -bh * 0.24);
    const popSc = 1 + Math.sin(clamp(prog / 0.28, 0, 1) * Math.PI) * 0.12;
    cx.save(); cx.translate(tx, bh * 0.14); cx.scale(popSc, popSc);
    cx.font = `${ttlFs}px "Lilita One", sans-serif`;
    cx.lineWidth = Math.max(6, ttlFs * 0.18); cx.strokeStyle = '#140814';
    cx.strokeText(ttl, 0, 3);
    const tg = cx.createLinearGradient(0, -ttlFs * 0.5, 0, ttlFs * 0.5);
    tg.addColorStop(0, '#ffffff'); tg.addColorStop(0.45, '#fff3a8'); tg.addColorStop(1, '#ffc833');
    cx.fillStyle = tg; cx.fillText(ttl, 0, 0);
    cx.restore();
    cx.restore();
    cx.globalAlpha = 1; cx.textBaseline = 'alphabetic';
  }
  function drawUltBanner(ub) {
    const prog = 1 - ub.life / ub.max;
    const enter = clamp(prog / 0.14, 0, 1), exit = clamp(ub.life / 0.24, 0, 1), al = Math.min(enter, exit);
    const label = `${ub.pName ? ub.pName + ' · ' : ub.chef.name + ' · '}${ub.name.toUpperCase()}!`;
    const fs = Math.min(20, Math.max(14, W / 28));
    cx.save();
    cx.font = `${fs}px "Lilita One", sans-serif`;
    const tw = cx.measureText(label).width, pw = Math.min(W - 24, tw + 70), ph = 42;
    const topBoss = W <= 700 && H > 500 && $('#bossbar') && $('#bossbar').classList.contains('on');
    const px = (W - pw) / 2, py = (H < 480 ? 86 : (topBoss ? 164 : 116)) - (1 - enter) * 10;
    cx.globalAlpha = al * 0.94;
    cx.fillStyle = '#1a0b16'; roundPath(px - 3, py - 2, pw + 6, ph + 7, 23); cx.fill();
    cx.fillStyle = '#2d266e'; roundPath(px, py, pw, ph, 21); cx.fill();
    cx.strokeStyle = ub.col || '#ffd23e'; cx.lineWidth = 3; roundPath(px, py, pw, ph, 21); cx.stroke();
    // Chef portrait or circular colored-initial placeholder
    const ax = px + 25, ay = py + ph / 2;
    const sp = spr(ub.chef.sprite, 44 * DPR);
    if (sp) {
      const dw = sp.width / sp.height * 40;
      cx.drawImage(sp, ax - dw / 2, ay - 20, dw, 40);
    } else drawChefBadge(ub.chef, ax, ay, 18, false);
    cx.textAlign = 'left'; cx.textBaseline = 'middle';
    cx.lineWidth = 4.5; cx.strokeStyle = '#1a0b16';
    cx.strokeText(label, px + 52, ay + 1);
    cx.fillStyle = '#ffe566'; cx.fillText(label, px + 52, ay + 1);
    cx.restore(); cx.globalAlpha = 1; cx.textBaseline = 'alphabetic';
  }
  function drawChefBadge(ch, cx0, cy0, R, flash) {
    cx.save();
    // tiny chef toque bump on top
    cx.fillStyle = flash ? '#ffffff' : '#f7f3ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(2.2, R * 0.14);
    cx.beginPath(); cx.arc(cx0, cy0 - R * 0.9, R * 0.42, Math.PI * 0.85, Math.PI * 0.15); cx.fill(); cx.stroke();
    // colored circle body
    cx.fillStyle = flash ? '#ffffff' : (ch.color || '#ff5a4e');
    cx.beginPath(); cx.arc(cx0, cy0, R, 0, TAU); cx.fill(); cx.stroke();
    if (!flash) {
      cx.fillStyle = 'rgba(255,255,255,0.28)';
      cx.beginPath(); cx.ellipse(cx0 - R * 0.24, cy0 - R * 0.34, R * 0.45, R * 0.22, -0.4, 0, TAU); cx.fill();
    }
    cx.font = `${Math.max(12, Math.round(R * 1.18))}px "Lilita One", sans-serif`;
    cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.lineJoin = 'round';
    cx.lineWidth = Math.max(3, R * 0.22); cx.strokeStyle = '#1a0b16';
    const ini = chefInit(ch);
    cx.strokeText(ini, cx0, cy0 + R * 0.06);
    cx.fillStyle = flash ? (ch.color || '#ff5a4e') : '#ffffff';
    cx.fillText(ini, cx0, cy0 + R * 0.06);
    cx.restore(); cx.textBaseline = 'alphabetic';
  }
  function drawHeroGround(UO) {
    for (const u of UO) {
      const [k, x, y, r, lk] = u, fade = clamp(lk * 3.2, 0.2, 1);
      if (k === 'dfire') {
        cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.24 * fade;
        cx.drawImage(glow(255, 105, 25), x - r * 1.15, y - r * 0.8, r * 2.3, r * 1.6);
        cx.globalCompositeOperation = 'source-over';
        cx.globalAlpha = 0.42 * fade; cx.strokeStyle = '#ffb02e'; cx.lineWidth = 2;
        cx.beginPath(); cx.ellipse(x, y, r * 0.88, r * 0.56, 0, 0, TAU); cx.stroke();
      } else if (k === 'bpool' || k === 'pot') {
        if (k === 'pot') {
          drawFxUnit('fx_splash', x, y, r * 2.04, G.t * 0.9, '#3dd9a0', '#ffd23e', 0.42 * fade, 'screen', 0.45, false, 0.65);
          cx.save(); cx.translate(x, y); cx.scale(1, 0.65);
          cx.globalAlpha = 0.28 * fade; cx.fillStyle = 'rgba(61,217,160,0.34)';
          cx.beginPath(); cx.arc(0, 0, r, 0, TAU); cx.fill();
          cx.globalAlpha = 0.62 * fade; cx.strokeStyle = '#ffd23e'; cx.lineWidth = 3.2;
          cx.beginPath(); cx.arc(0, 0, r * 0.96, 0, TAU); cx.stroke();
          // Rotating 8-point Star Anise broth mandala
          cx.rotate(G.t * 0.85);
          cx.strokeStyle = '#3dd9a0'; cx.lineWidth = 2.4;
          cx.beginPath();
          for (let i = 0; i < 16; i++) { const a = i * TAU / 16, rr = r * (i % 2 ? 0.48 : 0.84); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
          cx.closePath(); cx.stroke();
          cx.strokeStyle = '#fff5c8'; cx.lineWidth = 1.8;
          cx.beginPath(); cx.arc(0, 0, r * 0.56, 0, TAU); cx.stroke();
          cx.restore();
        } else {
          cx.globalAlpha = 0.36 * fade;
          cx.fillStyle = 'rgba(61,217,160,0.22)';
          cx.beginPath(); cx.ellipse(x, y, r, r * 0.64, 0, 0, TAU); cx.fill();
          cx.strokeStyle = '#3dd9a0'; cx.lineWidth = 2; cx.stroke();
        }
      } else if (k === 'crack') {
        cx.save(); cx.translate(x, y); cx.scale(1, 0.65); cx.globalAlpha = 0.48 * fade;
        cx.fillStyle = 'rgba(65,36,18,0.34)'; cx.beginPath(); cx.arc(0, 0, r * 0.85, 0, TAU); cx.fill();
        cx.strokeStyle = '#ff9a2e'; cx.lineWidth = 2.5;
        for (let i = 0; i < 5; i++) { const a = i * TAU / 5 + 0.3; cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85); cx.stroke(); }
        cx.restore();
      } else if (k === 'oven' || k === 'goven') {
        const gold = k === 'goven';
        if (gold) {
          drawFxUnit('fx_ring', x, y + 6, r * 2.04, -G.t * 0.6, '#b57cff', '#ffd23e', 0.34 * fade, 'source-over', 0.62, false, 0.65);
          cx.save(); cx.translate(x, y + 6); cx.scale(1, 0.65);
          cx.globalAlpha = 0.62 * fade; cx.strokeStyle = '#ffd23e'; cx.lineWidth = 4;
          cx.beginPath(); cx.arc(0, 0, r, 0, TAU); cx.stroke();
          cx.rotate(-G.t * 0.7); cx.strokeStyle = '#b57cff'; cx.lineWidth = 2.6;
          cx.beginPath();
          for (let i = 0; i < 16; i++) { const a = i * TAU / 16, rr = r * (i % 2 ? 0.66 : 0.94); i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
          cx.closePath(); cx.stroke();
          cx.restore();
        } else {
          cx.globalAlpha = 0.18; cx.strokeStyle = '#b57cff'; cx.lineWidth = 2; cx.setLineDash([8, 6]);
          cx.beginPath(); cx.ellipse(x, y + 6, r, r * 0.65, 0, 0, TAU); cx.stroke(); cx.setLineDash([]);
        }
      } else if (k === 'vortex') {
        drawFxUnit('fx_vortex', x, y, r * 2.0, -G.t * 7, '#8b4dff', '#3ee6d0', 0.42 * fade, 'source-over', 0.7, false, 0.65);
      } else if (k === 'caltrop') {
        cx.save(); cx.translate(x, y); cx.scale(1, 0.65); cx.globalAlpha = 0.52 * fade;
        cx.fillStyle = 'rgba(42, 52, 68, 0.3)'; cx.beginPath(); cx.arc(0, 0, r * 0.9, 0, TAU); cx.fill();
        for (let i = 0; i < 4; i++) {
          const ca = i * 1.57 + 0.4, cx0 = Math.cos(ca) * r * 0.46, cy0 = Math.sin(ca) * r * 0.46;
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 4;
          cx.beginPath(); cx.moveTo(cx0 - 5, cy0 + 4); cx.lineTo(cx0, cy0 - 6); cx.lineTo(cx0 + 5, cy0 + 4); cx.stroke();
          cx.strokeStyle = '#d4e0ee'; cx.lineWidth = 2; cx.stroke();
        }
        cx.restore();
      } else if (k === 'frost') {
        cx.save(); cx.translate(x, y); cx.scale(1, 0.65); cx.globalAlpha = 0.36 * fade;
        cx.fillStyle = 'rgba(110, 243, 255, 0.16)';
        cx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8, rr = r * (i % 2 ? 0.84 : 1); cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } cx.closePath(); cx.fill();
        cx.strokeStyle = '#7ff3ff'; cx.lineWidth = 2.2; cx.stroke();
        cx.strokeStyle = '#ffffff'; cx.lineWidth = 1.2;
        cx.beginPath(); cx.moveTo(-r * 0.46, 0); cx.lineTo(r * 0.46, 0); cx.moveTo(0, -r * 0.46); cx.lineTo(0, r * 0.46); cx.stroke();
        cx.restore();
      } else if (k === 'sorb') {
        cx.save(); cx.translate(x, y); cx.scale(1, 0.66);
        cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.24 * fade;
        cx.drawImage(glow(255, 224, 60), -r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
        cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = 0.56 * fade;
        cx.strokeStyle = '#ffe033'; cx.lineWidth = 2.6; cx.beginPath(); cx.arc(0, 0, r * 0.86, 0, TAU); cx.stroke();
        cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 1.8;
        for (let i = 0; i < 3; i++) { const a0 = G.t * 10 + i * TAU / 3; cx.beginPath(); cx.arc(0, 0, r * 0.52, a0, a0 + 1.2); cx.stroke(); }
        cx.restore();
      }
      cx.globalAlpha = 1;
    }
  }
  function drawHeroObjects(UO) {
    for (const u of UO) {
      const [k, x, y, rOrF, lk, ex] = u;
      if (k === 'oven' || k === 'goven') {
        const gold = k === 'goven', sz = gold ? 76 : 23, pop = ex > 0 ? 1.07 : 1;
        if (gold) {
          cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.52;
          cx.drawImage(glow(255, 200, 55), x - sz * 1.75, y - sz * 1.45, sz * 3.5, sz * 2.5);
          cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
          drawFxUnit('fx_gold', x, y - sz * 0.42, sz * 2.55, G.t * 1.6, '#ffd23e', '#ffffff', 0.52, 'lighter', 0.25, false, 0);
          drawFxUnit('fx_flame', x - sz * 0.56 * pop, y - sz * 1.18 * pop, 72, -Math.PI * 0.5, '#ff8a1e', '#ffd23e', 0.88, 'lighter', 0.24, false, 0);
          drawFxUnit('fx_flame', x + sz * 0.56 * pop, y - sz * 1.18 * pop, 72, -Math.PI * 0.5, '#ff8a1e', '#ffd23e', 0.88, 'lighter', 0.24, false, 0);
        }
        cx.save(); cx.translate(x, y); cx.scale(pop, pop);
        cx.fillStyle = 'rgba(0,0,0,0.42)'; cx.beginPath(); cx.ellipse(0, 14, sz * 1.12, sz * 0.42, 0, 0, TAU); cx.fill();
        cx.lineJoin = 'round';
        if (gold) {
          // Twin ornate golden cathedral chimneys
          for (const sgn of [-1, 1]) {
            cx.fillStyle = '#e09b1e'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.8;
            roundPath(sgn * sz * 0.56 - sz * 0.14, -sz * 1.22, sz * 0.28, sz * 0.54, 4); cx.fill(); cx.stroke();
            cx.fillStyle = '#fff0a8'; roundPath(sgn * sz * 0.56 - sz * 0.17, -sz * 1.26, sz * 0.34, 8, 3); cx.fill(); cx.stroke();
          }
          // Huge golden brick dome body
          const dg = cx.createRadialGradient(-sz * 0.24, -sz * 0.55, 6, 0, -sz * 0.2, sz * 1.08);
          dg.addColorStop(0, '#fff7c2'); dg.addColorStop(0.48, '#ffd23e'); dg.addColorStop(1, '#cf8214');
          cx.fillStyle = dg; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 4.4;
          cx.beginPath(); cx.moveTo(-sz, 8); cx.lineTo(-sz, -sz * 0.22); cx.arc(0, -sz * 0.22, sz, Math.PI, 0); cx.lineTo(sz, 8); cx.closePath(); cx.fill(); cx.stroke();
          // Golden masonry arch ribs & royal purple trim band
          cx.strokeStyle = 'rgba(140, 72, 10, 0.48)'; cx.lineWidth = 2.6;
          cx.beginPath(); cx.arc(0, -sz * 0.22, sz * 0.78, Math.PI * 1.08, -Math.PI * 0.08); cx.stroke();
          cx.fillStyle = '#b57cff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.4;
          roundPath(-sz * 1.04, -4, sz * 2.08, 9, 4); cx.fill(); cx.stroke();
          // Royal hearth base slab
          cx.fillStyle = '#fff0a8'; cx.lineWidth = 4;
          roundPath(-sz * 1.14, 4, sz * 2.28, 13, 5); cx.fill(); cx.stroke();
          // Wide roaring golden furnace arch & fire
          cx.fillStyle = '#d98a16';
          cx.beginPath(); cx.moveTo(-sz * 0.62, 6); cx.arc(0, 6, sz * 0.62, Math.PI, 0); cx.closePath(); cx.fill(); cx.stroke();
          cx.fillStyle = '#240d16';
          cx.beginPath(); cx.moveTo(-sz * 0.5, 6); cx.arc(0, 6, sz * 0.5, Math.PI, 0); cx.closePath(); cx.fill(); cx.stroke();
          const flk = 0.86 + Math.sin(G.t * 20 + x) * 0.14;
          cx.fillStyle = '#ff4522'; cx.beginPath(); cx.arc(0, 5, sz * 0.44 * flk, Math.PI, 0); cx.fill();
          cx.fillStyle = '#ff9a1e'; cx.beginPath(); cx.arc(0, 5, sz * 0.32 * flk, Math.PI, 0); cx.fill();
          cx.fillStyle = '#fff6c0'; cx.beginPath(); cx.arc(0, 6, sz * 0.2 * flk, Math.PI, 0); cx.fill();
          // Golden crown crest above arch
          cx.fillStyle = '#fff6c8'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
          cx.beginPath();
          for (let s = 0; s < 8; s++) { const sa = s * TAU / 8 - Math.PI / 2, sr = s % 2 ? 6 : 14; s ? cx.lineTo(Math.cos(sa) * sr, -sz * 0.72 + Math.sin(sa) * sr) : cx.moveTo(Math.cos(sa) * sr, -sz * 0.72 + Math.sin(sa) * sr); }
          cx.closePath(); cx.fill(); cx.stroke();
          // Wide life bar under huge golden oven
          cx.fillStyle = '#1a0b16'; roundPath(-38, 20, 76, 8, 4); cx.fill();
          cx.fillStyle = '#ffd23e'; roundPath(-36, 22, Math.max(4, 72 * clamp(lk, 0, 1)), 4, 2); cx.fill();
        } else {
          // Regular Brick Oven turret
          cx.fillStyle = '#7a3e28'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
          cx.fillRect(sz * 0.32, -sz * 1.25, sz * 0.32, sz * 0.48); cx.strokeRect(sz * 0.32, -sz * 1.25, sz * 0.32, sz * 0.48);
          cx.fillStyle = '#d96b43';
          cx.beginPath(); cx.moveTo(-sz, 6); cx.lineTo(-sz, -sz * 0.18); cx.arc(0, -sz * 0.18, sz, Math.PI, 0); cx.lineTo(sz, 6); cx.closePath(); cx.fill(); cx.stroke();
          cx.fillStyle = '#8a4a32'; roundPath(-sz * 1.08, 3, sz * 2.16, 8, 3); cx.fill(); cx.stroke();
          cx.fillStyle = '#240f16'; cx.beginPath(); cx.moveTo(-sz * 0.48, 4); cx.arc(0, 4, sz * 0.48, Math.PI, 0); cx.closePath(); cx.fill(); cx.stroke();
          const flk = 0.8 + Math.sin(G.t * 18 + x) * 0.2;
          cx.fillStyle = '#ff6a1e'; cx.beginPath(); cx.arc(0, 2, sz * 0.32 * flk, Math.PI, 0); cx.fill();
          cx.fillStyle = '#fff3a0'; cx.beginPath(); cx.arc(0, 3, sz * 0.18 * flk, Math.PI, 0); cx.fill();
          cx.fillStyle = '#1a0b16'; cx.fillRect(-16, 13, 32, 5);
          cx.fillStyle = '#b57cff'; cx.fillRect(-15, 14, 30 * clamp(lk, 0, 1), 3);
        }
        cx.restore();
        if (gold) {
          drawFxUnit('fx_flame', x, y + 4, ex > 0 ? 112 : 74, Math.PI * 0.5, '#ff6a1e', '#ffd23e', ex > 0 ? 0.92 : 0.68, 'lighter', 0.24, false, 0.72);
        }
      } else if (k === 'pot') {
        const sz = 44, bob = Math.sin(G.t * 9) * 2.2;
        drawFxUnit('fx_flame', x - 18, y + 12, 46, 0, '#ff7a1e', '#ffd23e', 0.72, 'lighter', 0.25, false, 0);
        drawFxUnit('fx_flame', x + 18, y + 12, 46, Math.PI, '#ff7a1e', '#ffd23e', 0.72, 'lighter', 0.25, false, 0);
        cx.save(); cx.translate(x, y + bob);
        cx.fillStyle = 'rgba(0,0,0,0.42)'; cx.beginPath(); cx.ellipse(0, 16, 48, 17, 0, 0, TAU); cx.fill();
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 6.5; cx.lineCap = 'round';
        cx.beginPath(); cx.moveTo(-sz - 8, -9); cx.lineTo(-sz + 2, -9); cx.moveTo(sz - 2, -9); cx.lineTo(sz + 8, -9); cx.stroke();
        cx.fillStyle = '#f0a83a'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.8;
        roundPath(-sz, -24, sz * 2, 40, 12); cx.fill(); cx.stroke();
        cx.fillStyle = '#ffd97d'; cx.fillRect(-sz + 6, -10, sz * 2 - 12, 6);
        cx.fillStyle = '#fff4d2'; cx.beginPath(); cx.ellipse(0, -24, sz, 13, 0, 0, TAU); cx.fill(); cx.stroke();
        cx.fillStyle = '#3dd9a0'; cx.beginPath(); cx.ellipse(0, -24, sz * 0.86, 9.5, 0, 0, TAU); cx.fill();
        cx.fillStyle = '#ffffff';
        for (let b = 0; b < 5; b++) { const ba = G.t * 4.5 + b * 1.26; cx.beginPath(); cx.arc(Math.cos(ba) * 21, -24 + Math.sin(ba * 1.3) * 5, 3.4, 0, TAU); cx.fill(); }
        cx.restore();
      } else if (k === 'golem') {
        const face = rOrF || 1, ph = lk || 0, punch = ex || 0, bob = Math.abs(Math.sin(ph)) * 6.5;
        const pWave = punch > 0 ? Math.sin(clamp(punch / 0.24, 0, 1) * Math.PI) : 0;
        cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.46;
        cx.drawImage(glow(255, 198, 55), x - 78, y - 92, 156, 136);
        cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
        drawFxUnit('fx_gold', x, y + 6, 138, G.t * 2.2 + ph, '#ffd23e', '#b57cff', 0.46, 'lighter', 0.28, false, 0.65);
        cx.save(); cx.translate(x, y - bob);
        cx.fillStyle = 'rgba(0,0,0,0.44)'; cx.beginPath(); cx.ellipse(0, 16 + bob, 50, 17, 0, 0, TAU); cx.fill();
        cx.scale(face, 1); cx.lineJoin = 'round'; cx.lineCap = 'round';
        // Striding chunky sourdough legs
        const stride = Math.sin(ph) * 8;
        cx.fillStyle = '#b86824'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 4;
        roundPath(-28 - stride * 0.5, -10, 22, 24, 9); cx.fill(); cx.stroke();
        roundPath(6 + stride * 0.5, -10, 22, 24, 9); cx.fill(); cx.stroke();
        // Back bread-boulder arm & fist
        cx.fillStyle = '#c47229';
        cx.beginPath(); cx.arc(-34, -36 + stride * 0.4, 17, 0, TAU); cx.fill(); cx.stroke();
        // Hulking Golden Brioche Titan torso (~86x76 px)
        const tg = cx.createRadialGradient(-8, -58, 6, 0, -44, 54);
        tg.addColorStop(0, '#ffc966'); tg.addColorStop(0.58, '#e38e32'); tg.addColorStop(1, '#a8591b');
        cx.fillStyle = tg; cx.lineWidth = 4.4;
        roundPath(-42, -82, 84, 74, 24); cx.fill(); cx.stroke();
        // Braided golden crown crust top & shoulder pauldrons
        cx.fillStyle = '#ffe599';
        cx.beginPath(); cx.ellipse(0, -80, 44, 17, 0, 0, TAU); cx.fill(); cx.stroke();
        cx.beginPath(); cx.ellipse(-34, -64, 18, 13, -0.35, 0, TAU); cx.fill(); cx.stroke();
        cx.beginPath(); cx.ellipse(34, -64, 18, 13, 0.35, 0, TAU); cx.fill(); cx.stroke();
        // Glowing oven-fire chest cracks
        cx.strokeStyle = '#ff6a1e'; cx.lineWidth = 4.5;
        cx.beginPath(); cx.moveTo(-18, -36); cx.lineTo(-4, -26); cx.lineTo(14, -34); cx.moveTo(-4, -26); cx.lineTo(-2, -16); cx.stroke();
        cx.strokeStyle = '#fff5b8'; cx.lineWidth = 2; cx.stroke();
        // Fierce armored dark visor & blazing golden eyes
        cx.fillStyle = '#1a0b16'; roundPath(-6, -63, 36, 15, 7); cx.fill();
        cx.fillStyle = '#ffd23e'; cx.beginPath(); cx.arc(5, -55.5, 4.6, 0, TAU); cx.arc(20, -55.5, 4.6, 0, TAU); cx.fill();
        cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(6, -56, 2.2, 0, TAU); cx.arc(21, -56, 2.2, 0, TAU); cx.fill();
        // Giant front slamming bread-boulder fist
        const fx = 34 + pWave * 30, fy = -32 + pWave * 10;
        cx.fillStyle = '#e0892f'; cx.lineWidth = 4.2;
        cx.beginPath(); cx.arc(fx, fy, 20, 0, TAU); cx.fill(); cx.stroke();
        cx.fillStyle = '#ffe49c'; cx.beginPath(); cx.arc(fx - 4, fy - 6, 8, 0, TAU); cx.fill();
        cx.restore();
        if (pWave > 0.15) {
          drawFxUnit('fx_impact', x + face * (34 + pWave * 32), y - bob - 28, 86 * pWave, G.t * 12, '#ffd23e', '#ffffff', 0.88 * pWave, 'lighter', 0.32, false, 0);
        }
      } else if (k === 'hook') {
        const own = G.players[rOrF | 0] || G.p, ox = own ? own.x : x, oy = own ? own.y - 14 : y;
        const ang = lk || Math.atan2(y - oy, x - ox), grabbed = ex > 0;
        cx.save(); cx.lineCap = 'round';
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 7.5; cx.beginPath(); cx.moveTo(ox, oy); cx.lineTo(x, y); cx.stroke();
        cx.strokeStyle = grabbed ? '#6ef3ff' : '#c7d5e5'; cx.lineWidth = 3.8; cx.setLineDash([7, 5]);
        cx.beginPath(); cx.moveTo(ox, oy); cx.lineTo(x, y); cx.stroke(); cx.setLineDash([]);
        cx.translate(x, y); cx.rotate(ang);
        cx.fillStyle = grabbed ? '#8bf6ff' : '#d8e3f0'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.2;
        cx.beginPath(); cx.moveTo(-6, -4); cx.lineTo(14, -4); cx.quadraticCurveTo(26, -2, 22, 13); cx.quadraticCurveTo(17, 23, 5, 17); cx.lineTo(11, 11); cx.quadraticCurveTo(16, 13, 15, 5); cx.lineTo(-6, 4); cx.closePath();
        cx.fill(); cx.stroke();
        cx.restore();
      } else if (k === 'pillar') {
        const R = rOrF || 72, fade = clamp(lk * 4, 0.25, 1), fl = ex > 0;
        drawFxUnit('fx_sugar', x, y + 2, R * 1.15, G.t * 1.5, '#5fd8ff', '#ffffff', (fl ? 0.65 : 0.36) * fade, 'lighter', 0.35, false, 0.65);
        if (ok('fx_ice')) {
          drawFxUnit('fx_ice', x, y + 8, 96, 0, fl ? '#ffffff' : '#5fd8ff', '#ffffff', 0.92 * fade, fl ? 'lighter' : 'screen', fl ? 0.7 : 0.2, false, 0);
        } else {
          cx.save(); cx.translate(x, y);
          cx.globalAlpha = 0.22 * fade; cx.fillStyle = '#6ef3ff'; cx.beginPath(); cx.ellipse(0, 4, R * 0.72, R * 0.44, 0, 0, TAU); cx.fill();
          cx.globalAlpha = 0.32 * fade; cx.fillStyle = '#071524'; cx.beginPath(); cx.ellipse(0, 8, 24, 10, 0, 0, TAU); cx.fill();
          cx.globalAlpha = 0.82 * fade;
          const h = 68, w = 22;
          cx.lineJoin = 'round'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.2;
          cx.fillStyle = fl ? '#ffffff' : '#4ad6ff';
          cx.beginPath(); cx.moveTo(0, -h); cx.lineTo(w, -h * 0.46); cx.lineTo(w * 0.82, 8); cx.lineTo(-w * 0.82, 8); cx.lineTo(-w, -h * 0.46); cx.closePath(); cx.fill(); cx.stroke();
          if (!fl) {
            cx.fillStyle = '#c8f9ff';
            cx.beginPath(); cx.moveTo(0, -h + 3); cx.lineTo(w - 3, -h * 0.46); cx.lineTo(2, 6); cx.closePath(); cx.fill();
            cx.strokeStyle = '#ffffff'; cx.lineWidth = 2;
            cx.beginPath(); cx.moveTo(0, -h + 4); cx.lineTo(0, 6); cx.stroke();
          }
          cx.restore(); cx.globalAlpha = 1;
        }
      } else if (k === 'barrel') {
        const R = rOrF || 150, fuse = clamp(lk, 0, 1), rum = ex > 0, pulse = fuse < 0.42 ? 1 + Math.sin(G.t * 32) * 0.08 : 1;
        cx.save(); cx.translate(x, y);
        cx.globalAlpha = 0.22 + (1 - fuse) * 0.24; cx.strokeStyle = rum ? '#ff4522' : '#ffb02e'; cx.lineWidth = 2.5; cx.setLineDash([8, 6]);
        cx.beginPath(); cx.ellipse(0, 6, R * 0.45, R * 0.29, 0, 0, TAU); cx.stroke(); cx.setLineDash([]);
        cx.globalAlpha = 1; cx.scale(pulse, pulse);
        cx.fillStyle = 'rgba(0,0,0,0.4)'; cx.beginPath(); cx.ellipse(0, 11, 20, 8, 0, 0, TAU); cx.fill();
        cx.fillStyle = rum ? '#a8381e' : '#8c4e24'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.4;
        roundPath(-15, -20, 30, 29, 8); cx.fill(); cx.stroke();
        cx.fillStyle = rum ? '#ffd23e' : '#566375';
        cx.fillRect(-15, -13, 30, 4.5); cx.strokeRect(-15, -13, 30, 4.5);
        cx.fillRect(-15, -1, 30, 4.5); cx.strokeRect(-15, -1, 30, 4.5);
        cx.strokeStyle = '#fff0c0'; cx.lineWidth = 2.5; cx.beginPath(); cx.moveTo(0, -20); cx.quadraticCurveTo(6, -28, 10, -25); cx.stroke();
        const spR = 5 + Math.sin(G.t * 36) * 2;
        cx.fillStyle = ((G.t * 24) | 0) % 2 ? '#ffffff' : '#ffd23e';
        cx.beginPath(); cx.arc(10, -25, spR, 0, TAU); cx.fill();
        cx.restore(); cx.globalAlpha = 1;
      }
    }
  }
  function drawHeroTop(UO) {
    for (const u of UO) {
      if (u[0] === 'ndragon') {
        const [, cx0, cy0, curR, lk, ang] = u, segs = 12, fade = clamp(lk * 4, 0.25, 1);
        drawFxUnit('fx_vortex', cx0, cy0, curR * 1.55, ang * 0.6, '#f7a824', '#fff6d0', 0.24 * fade, 'lighter', 0.42, false, 0.8);
        const pts = [];
        for (let s = 0; s <= segs; s++) {
          const sr = Math.max(72, curR - s * 15), sa = ang - s * 0.34;
          pts.push([cx0 + Math.cos(sa) * sr, cy0 + Math.sin(sa) * sr * 0.8, sa]);
        }
        // Golden noodle chi ribbon linking all dragon segments
        cx.save(); cx.lineCap = 'round'; cx.lineJoin = 'round';
        cx.globalAlpha = 0.76 * fade;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 22;
        cx.beginPath(); pts.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
        cx.strokeStyle = '#f7a824'; cx.lineWidth = 15; cx.stroke();
        cx.strokeStyle = '#fff6c8'; cx.lineWidth = 6.5; cx.stroke();
        for (let s = segs; s >= 1; s--) {
          const [sx, sy, sa] = pts[s], br = 18 * (1 - s / (segs + 4));
          if (s % 3 === 0) drawFxUnit('fx_gold', sx, sy, br * 4.4, sa + G.t * 5, '#ffd23e', '#ffffff', 0.52 * fade, 'lighter', 0.3, false, 0);
          cx.fillStyle = s % 2 ? '#f4b93b' : '#ffe680';
          cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.6;
          cx.beginPath(); cx.arc(sx, sy, br, 0, TAU); cx.fill(); cx.stroke();
        }
        cx.restore();
        const [hx, hy, hsa] = pts[0], ha = hsa + Math.PI * 0.5;
        drawFxUnit('fx_gold', hx, hy, 125, ha, '#ffd23e', '#ffffff', 0.72 * fade, 'lighter', 0.28, false, 0);
        drawFxUnit('fx_dragon', hx, hy, 168, ha, '#ffd23e', '#fff9d6', 0.96 * fade, 'source-over', 0.52, Math.cos(ha) < 0, 0);
        cx.globalAlpha = 1;
        continue;
      }
      if (u[0] !== 'dragon') continue;
      const [, x, y, r, , ang] = u, segs = 8;
      for (let s = segs; s >= 1; s--) {
        const back = s * 24, wave = Math.sin(G.t * 22 - s * 0.85) * 16;
        const sx = x - Math.cos(ang) * back - Math.sin(ang) * wave, sy = y - Math.sin(ang) * back + Math.cos(ang) * wave;
        const sr = 22 * (1 - s / (segs + 2.5));
        if (s % 2 === 1) {
          drawFxUnit('fx_flame', sx, sy, sr * 4.6, ang + Math.PI + Math.cos(G.t * 22 - s * 0.85) * 0.25, '#ff5a1e', '#ffd23e', 0.72, 'lighter', 0.22, false, 0);
        }
        cx.save(); cx.globalAlpha = 0.82;
        cx.fillStyle = s % 2 ? '#ff4b1e' : '#ffa01e';
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.8;
        cx.beginPath(); cx.arc(sx, sy, sr, 0, TAU); cx.fill(); cx.stroke();
        cx.restore();
      }
      drawFxUnit('fx_gold', x, y, r * 2.1, G.t * 8, '#ff8a1e', '#fff3a0', 0.65, 'lighter', 0.3, false, 0);
      drawFxUnit('fx_dragon', x + Math.cos(ang) * 14, y + Math.sin(ang) * 14, Math.max(175, r * 2.15), ang, '#ff6a1e', '#fff3a0', 0.96, 'source-over', 0.18, Math.cos(ang) < 0, 0);
      cx.globalAlpha = 1;
    }
    if (G.slashes && G.slashes.length) {
      cx.save(); cx.lineCap = 'round';
      for (const sl of G.slashes) {
        const k = clamp(sl.life / (sl.max || 0.22), 0, 1), isRav = sl.col === 2 || sl.col === 3;
        const cMid = sl.col === 2 ? '#8b4dff' : sl.col === 3 ? '#3ee6d0' : sl.col ? '#ffd23e' : '#4cc9ff';
        const bigS = (sl.w || 30) >= 32 ? 1.25 : 1;
        cx.globalAlpha = isRav ? k * 0.76 : k;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = ((isRav ? 8.5 : 11) * k + 2) * bigS;
        cx.beginPath(); cx.moveTo(sl.x0, sl.y0); cx.lineTo(sl.x1, sl.y1); cx.stroke();
        cx.strokeStyle = cMid; cx.lineWidth = ((isRav ? 5 : 6.5) * k + 1.2) * bigS; cx.stroke();
        cx.strokeStyle = isRav ? (sl.col === 2 ? '#e0c6ff' : '#bffcf2') : '#ffffff'; cx.lineWidth = (isRav ? 1.8 : 2.8) * k * bigS; cx.stroke();
      }
      cx.restore(); cx.globalAlpha = 1;
    }
  }
  function roundPath(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    cx.beginPath();
    if (cx.roundRect) cx.roundRect(x, y, w, h, rr);
    else { cx.moveTo(x + rr, y); cx.arcTo(x + w, y, x + w, y + h, rr); cx.arcTo(x + w, y + h, x, y + h, rr); cx.arcTo(x, y + h, x, y, rr); cx.arcTo(x, y, x + w, y, rr); cx.closePath(); }
  }
  function drawOverheadBar(e) {
    const hasHp = e.maxhp > 0 && Number.isFinite(e.hp);
    const k = hasHp ? clamp(e.hp / e.maxhp, 0, 1) : (G.guest && G.boss && G.boss.id === e.id ? clamp(G.boss.k || 0, 0, 1) : 1);
    const lag = Math.max(k, e.hpLag !== undefined ? e.hpLag : k), fl = (e.flash || 0) > 0;
    if (!e.boss) {
      if (!hasHp) return;
      const bob = Math.abs(Math.sin(e.ph || 0)) * (e.d && e.d.fly ? 5 : 3.8) * 0.3, stunOff = (e.stunT > 0 || e.stunned) ? 14 : 0;
      const w = 66, h = 9, bx = e.x - w / 2, by = e.y + e.r * 0.5 - e.size - 13 - bob - stunOff;
      cx.fillStyle = '#1a0b16'; roundPath(bx - 2.5, by - 2.5, w + 5, h + 5, 6); cx.fill();
      cx.fillStyle = '#261f56'; roundPath(bx, by, w, h, 4); cx.fill();
      if (lag > k + 0.004) { cx.fillStyle = '#fff3b0'; roundPath(bx, by, Math.max(3, w * lag), h, 4); cx.fill(); }
      if (k > 0) {
        const fw = Math.max(3, w * k);
        cx.fillStyle = fl ? '#ffe58f' : '#ff9a1e'; roundPath(bx, by, fw, h, 4); cx.fill();
        cx.fillStyle = fl ? '#ffffff' : '#ffd966'; cx.fillRect(bx + 1.5, by + 1, Math.max(0, fw - 3), h * 0.36);
      }
      return;
    }
    const isFinal = !!(e.d && e.d.final), bob = e.mode === 'wind' ? 0 : Math.abs(Math.sin(e.ph || 0)) * 0.9;
    const w = isFinal ? 196 : 170, h = isFinal ? 21 : 19;
    let bx = e.x - w / 2, by = e.y + e.r * 0.5 - e.size - (isFinal ? 28 : 25) - bob;
    // a boss near the top or side edge keeps its bar inside the screen (only while some of the boss is visible)
    const vl = G.cam.x - W / 2 / ZOOM, vt = G.cam.y - H / 2 / ZOOM, vr = vl + W / ZOOM, vb = vt + H / ZOOM;
    if (e.x > vl - 40 && e.x < vr + 40 && e.y > vt - 20 && e.y < vb + e.size) {
      bx = clamp(bx, vl + 8, vr - w - 8);
      const minSy = H < 480 ? 112 : (bx < vl + 310 / ZOOM ? 158 : bx + w > vr - 220 / ZOOM ? 148 : 138);
      by = Math.max(by, vt + minSy / ZOOM);
    }
    cx.fillStyle = 'rgba(10,4,22,0.55)'; roundPath(bx - 3.5, by - 1, w + 7, h + 7, 10); cx.fill();
    cx.fillStyle = '#1a0b16'; roundPath(bx - 3.5, by - 3.5, w + 7, h + 7, 10); cx.fill();
    cx.save(); roundPath(bx, by, w, h, 7); cx.clip();
    cx.fillStyle = '#261f56'; cx.fillRect(bx, by, w, h);
    if (lag > k + 0.002) { cx.fillStyle = '#ffe89a'; cx.fillRect(bx, by, Math.max(4, w * lag), h); }
    if (k > 0) {
      const fw = Math.max(4, w * k);
      cx.fillStyle = fl ? '#ff8fa8' : isFinal ? '#e91e63' : '#ef2b48'; cx.fillRect(bx, by, fw, h);
      cx.fillStyle = fl ? '#ffd6e0' : isFinal ? '#ff7aa8' : '#ff7b8b'; cx.fillRect(bx, by, fw, h * 0.42);
      cx.fillStyle = 'rgba(0,0,0,0.22)'; cx.fillRect(bx, by + h * 0.72, fw, h * 0.28);
    }
    cx.fillStyle = 'rgba(26,11,22,0.34)';
    for (let q = 1; q <= 3; q++) cx.fillRect(bx + w * q * 0.25 - 0.75, by, 1.5, h);
    cx.restore();
    if (fl) { cx.strokeStyle = '#ffd23e'; cx.lineWidth = 2.2; roundPath(bx - 1, by - 1, w + 2, h + 2, 8); cx.stroke(); }
    const nm = (e.d && e.d.name) || 'Boss', hpStr = hasHp ? fmtHpPair(e.hp, e.maxhp) : `${Math.round(k * 100)}%`;
    cx.textAlign = 'center'; cx.lineJoin = 'round';
    cx.textBaseline = 'middle';
    cx.font = (isFinal ? '16px' : '15px') + ' "Lilita One", sans-serif';
    cx.lineWidth = 4.5; cx.strokeStyle = '#1a0b16'; cx.strokeText(hpStr, bx + w / 2, by + h * 0.53);
    cx.fillStyle = '#ffffff'; cx.fillText(hpStr, bx + w / 2, by + h * 0.53);
    cx.textBaseline = 'alphabetic';
    cx.font = (isFinal ? '19px' : '17px') + ' "Lilita One", sans-serif';
    cx.lineWidth = 5.5; cx.strokeStyle = '#1a0b16'; cx.strokeText(nm, bx + w / 2, by - 6);
    cx.fillStyle = isFinal ? '#ffd23e' : '#ff9eb5'; cx.fillText(nm, bx + w / 2, by - 6);
  }
  function drawEnemySpr(k, x, fy, h, sx, sy, flip, flash) {
    const s = flash ? flashSpr(k, h * ZOOM * DPR) : spr(k, h * ZOOM * DPR);
    if (!s) {
      const dh = h * sy, rx = h * 0.38 * sx, ry = dh * 0.38, cy = fy - dh * 0.4;
      cx.fillStyle = flash ? '#fff' : colorOf(k); cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
      cx.beginPath(); cx.ellipse(x, cy, rx, ry, 0, 0, TAU); cx.fill(); cx.stroke();
      if (!flash) {
        const dir = flip === -1 ? 1 : -1;
        cx.fillStyle = 'rgba(255,255,255,0.28)'; cx.beginPath(); cx.ellipse(x - dir * rx * 0.22, cy - ry * 0.36, rx * 0.42, ry * 0.2, 0, 0, TAU); cx.fill();
        const ex1 = x + dir * rx * 0.14, ex2 = x + dir * rx * 0.5, ey = cy - ry * 0.06, er = Math.max(2.2, h * 0.055);
        cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(ex1, ey, er, 0, TAU); cx.arc(ex2, ey, er * 0.92, 0, TAU); cx.fill();
        cx.fillStyle = '#1a0b16'; cx.beginPath(); cx.arc(ex1 + dir * 0.8, ey + 0.5, er * 0.52, 0, TAU); cx.arc(ex2 + dir * 0.8, ey + 0.5, er * 0.5, 0, TAU); cx.fill();
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = Math.max(2, h * 0.042); cx.lineCap = 'round';
        cx.beginPath(); cx.moveTo(ex1 - er, ey - er * 1.15); cx.lineTo(ex1 + er * 0.8, ey - er * 0.45); cx.moveTo(ex2 + er, ey - er * 1.15); cx.lineTo(ex2 - er * 0.8, ey - er * 0.45); cx.stroke();
      }
      return;
    }
    const dw = s.width / s.height * h * sx, dh = h * sy;
    if (flip === -1) { cx.save(); cx.translate(x, 0); cx.scale(-1, 1); cx.drawImage(s, -dw / 2, fy - dh, dw, dh); cx.restore(); }
    else cx.drawImage(s, x - dw / 2, fy - dh, dw, dh);
  }
  function drawSprite(k, x, y, h, flip, flash, glow, foot) {
    const s = flash ? flashSpr(k, h * ZOOM * DPR) : spr(k, h * ZOOM * DPR);
    if (glow) { cx.globalCompositeOperation = 'lighter'; const g = cx.createRadialGradient(x, y, 2, x, y, h); g.addColorStop(0, 'rgba(255,210,80,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, h, 0, TAU); cx.fill(); cx.globalCompositeOperation = 'source-over'; }
    if (!s) {
      const ch = k ? D.CHEFS.find((c) => k === c.sprite || k.startsWith(c.sprite + '_')) : null;
      if (ch) { drawChefBadge(ch, x, foot ? y - h * 0.44 : y, h * 0.33, !!flash); return; }
      cx.fillStyle = flash ? '#fff' : '#e8a040'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3; cx.beginPath(); cx.arc(x, foot ? y - h * 0.4 : y, h * 0.38, 0, TAU); cx.fill(); cx.stroke(); return;
    }
    const w = s.width / s.height * h;
    if (flip === -1) { cx.save(); cx.translate(x, 0); cx.scale(-1, 1); cx.drawImage(s, -w / 2, foot ? y - h : y - h / 2, w, h); cx.restore(); }
    else cx.drawImage(s, x - w / 2, foot ? y - h : y - h / 2, w, h);
  }
  function drawPlayer(P) {
    const chef = chefOf(P.chef), multi = G.n > 1, col = multi ? P.col : (chefRarity(chef).tier >= 1 ? chefRarity(chef).col : '#ffd23e'), uam = ultAreaMul(P);
    const saltW = P.ws ? Wof(P, 'salt') : (/salt:(\d)/.exec(P.wsS || '') ? { r: 80 + 20 * +/salt:(\d)/.exec(P.wsS)[1] } : null);
    if (saltW && !P.down) { const r = saltW.r || 90; cx.globalAlpha = 0.25 + Math.sin(G.t * 4) * 0.08; cx.fillStyle = '#e8f4ff'; cx.beginPath(); cx.ellipse(P.x, P.y + 6, r, r * 0.7, 0, 0, TAU); cx.fill(); cx.globalAlpha = 1; }
    const garRe = /garlic:(\d)(\*)?/.exec(P.wsS || '');
    const garW = P.ws ? Wof(P, 'garlic') : (garRe ? { r: (garRe[2] ? 168 : +garRe[1] >= 6 ? 136 : +garRe[1] >= 3 ? 110 : 88), evo: !!garRe[2] } : null);
    if (garW && !P.down) {
      const r = garW.r || 96, pulse = 0.2 + Math.sin(G.t * 5) * 0.04;
      cx.save(); cx.translate(P.x, P.y + 6); cx.scale(1, 0.7);
      cx.globalAlpha = pulse; cx.fillStyle = garW.evo ? '#e8d85c' : '#a8e85c';
      cx.beginPath(); cx.arc(0, 0, r, 0, TAU); cx.fill();
      cx.globalAlpha = pulse * 1.9; cx.strokeStyle = garW.evo ? '#ffd23e' : '#b9f26a'; cx.lineWidth = 2.6; cx.setLineDash([10, 7]);
      cx.rotate(G.t * 0.8); cx.beginPath(); cx.arc(0, 0, r * 0.97, 0, TAU); cx.stroke(); cx.setLineDash([]);
      cx.restore(); cx.globalAlpha = 1;
    }
    const fryer = P.ws ? P.ws.some((w) => w.id === 'oil' && w.evo) : /oil:\d\*/.test(P.wsS || '');
    if (fryer && !P.down) { const dm = P.chef === 'omar' ? ((chef.skill && chef.skill.evoMult) || 1.2) : 1, r = 120 * (P.st.area || 1) * dm; cx.globalAlpha = 0.45 + Math.sin(G.t * 6) * 0.1; cx.strokeStyle = '#ffb02e'; cx.lineWidth = 10; cx.beginPath(); cx.ellipse(P.x, P.y + 6, r, r * 0.7, 0, 0, TAU); cx.stroke(); cx.globalAlpha = 1; if (drawAnim && rnd() < 0.5) { const a = rnd() * TAU; part(P.x + Math.cos(a) * r, P.y + 6 + Math.sin(a) * r * 0.7, 0, -40, 0.4, '#ffe27a', 5, 1); } }
    // passive & ultimate auras
    if (!P.down && P.chef === 'rico' && ricoSwActive(P)) {
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.42 + Math.sin(G.t * 14) * 0.14;
      cx.drawImage(glow(255, 75, 50), P.x - 66, P.y - 54, 132, 108); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      if (drawAnim && rnd() < 0.22) part(P.x + (rnd() - 0.5) * 32, P.y + 6, (rnd() - 0.5) * 24, -55 - rnd() * 35, 0.32, rnd() < 0.5 ? '#ff5a4e' : '#ffd23e', 4.5, 1);
    }
    if (!P.down && (P.ultKind === 'rico' || (P.chef === 'rico' && P.ultT > 0))) {
      const ur = ((chefOf('rico').ult && chefOf('rico').ult.r) || 216) * (P.st.area || 1) * uam, ua = P.ultA || G.t * 15;
      drawFxUnit('fx_vortex', P.x, P.y - 6, ur * 2.1, ua, '#ff5a4e', '#ffd23e', 0.4, 'source-over', 0.68, false, 0.78);
      for (let i = 0; i < 4; i++) {
        const ba = ua + i * TAU / 4;
        drawFxUnit('fx_slash', P.x + Math.cos(ba) * ur * 0.44, P.y - 6 + Math.sin(ba) * ur * 0.34, ur * 1.08, ba + Math.PI * 0.45, i % 2 ? '#ffd23e' : '#ff5a4e', '#ffd23e', 0.48, 'source-over', 0.66, false, 0.78);
      }
    }
    if (!P.down && P.chef === 'kenji' && (P.combo || 0) >= 2) {
      const cn = Math.min(4, Math.ceil((P.combo || 0) / 3));
      for (let i = 0; i < cn; i++) {
        const ca = G.t * 7 + i * TAU / cn, gx = P.x + Math.cos(ca) * 38, gy = P.y - 14 + Math.sin(ca) * 20;
        cx.strokeStyle = '#4cc9ff'; cx.lineWidth = 2.6;
        cx.beginPath(); cx.moveTo(gx - 5, gy - 3); cx.lineTo(gx + 5, gy + 3); cx.stroke();
      }
    }
    if (!P.down && P.chef === 'linh' && (P.bowl || 0) > 0) {
      const bNeed = [7, 6, 5, 4][tlOf(P, 'linh_bowl')] || 7, bf = clamp((P.bowl || 0) / bNeed, 0, 1);
      cx.save(); cx.translate(P.x, P.y + 14); cx.scale(1, 0.42);
      cx.strokeStyle = '#3dd9a0'; cx.lineWidth = 4.5;
      cx.beginPath(); cx.arc(0, 0, 33, -Math.PI / 2, -Math.PI / 2 + TAU * bf); cx.stroke();
      cx.restore();
    }
    if (!P.down && (P.ultKind === 'bruno' || (P.chef === 'bruno' && P.ultT > 0))) {
      const ar = (P.st.area || 1) * uam;
      drawFxUnit('fx_ring', P.x, P.y + 4, 195 * ar, G.t * 2.2, '#c98a5a', '#ffd23e', 0.36, 'source-over', 0.68, false, 0.68);
      cx.strokeStyle = '#c98a5a'; cx.lineWidth = 4; cx.globalAlpha = 0.68 + Math.sin(G.t * 10) * 0.12;
      cx.beginPath(); cx.arc(P.x, P.y - 16, 44, 0, TAU); cx.stroke(); cx.globalAlpha = 1;
    }
    if (!P.down && (P.ultKind === 'sofia' || (P.chef === 'sofia' && P.ultT > 0))) {
      const ar = (P.st.area || 1) * uam;
      drawFxUnit('fx_ring', P.x, P.y + 2, 295 * ar, G.t * 3.2, '#ff52c0', '#3ed8ff', 0.48, 'source-over', 0.82, false, 0.7);
      drawFxUnit('fx_sugar', P.x, P.y - 4, 210 * ar, -G.t * 2.8, '#38d8ff', '#ff7ad9', 0.46, 'source-over', 0.82, false, 0.72);
    }
    if (!P.down && hearthArmor(P) > 0) {
      cx.strokeStyle = '#b57cff'; cx.lineWidth = 3; cx.globalAlpha = 0.65;
      cx.beginPath(); cx.ellipse(P.x, P.y + 14, 34, 14, 0, 0, TAU); cx.stroke(); cx.globalAlpha = 1;
    }
    if (!P.down && P.chef === 'blaze' && (P.heat || 0) > 0.03) {
      const hf = clamp(P.heat || 0, 0, 1), blueH = tlOf(P, 'blaze_jet') >= 3 && hf > 0.72;
      cx.save(); cx.translate(P.x, P.y + 14); cx.scale(1, 0.42);
      cx.strokeStyle = blueH ? '#6ef3ff' : hf > 0.72 ? '#ff2e1f' : '#ff8a1e'; cx.lineWidth = 5;
      cx.beginPath(); cx.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + TAU * hf); cx.stroke();
      cx.restore();
    }
    if (!P.down && (P.ultKind === 'blaze' || (P.chef === 'blaze' && P.ultT > 0))) {
      const bu = chefOf('blaze').ult, blen = (bu.len || 305) * (P.st.area || 1) * uam, bhw = (bu.w || 38) * 0.5 * (P.st.area || 1) * uam;
      const ua = P.ultA || G.t * 2.8, nB = bu.beams || 4;
      drawFxUnit('fx_vortex', P.x, P.y - 10, 230, ua * 2.4, '#ff4522', '#ffd23e', 0.72, 'lighter', 0.4, false, 0.78);
      drawFxUnit('fx_gold', P.x, P.y - 10, 128 + Math.sin(G.t * 36) * 14, -ua * 3, '#ffd23e', '#ffffff', 0.82, 'lighter', 0.28, false, 0);
      cx.save(); cx.translate(P.x, P.y - 10);
      cx.globalCompositeOperation = 'lighter';
      for (let b = 0; b < nB; b++) {
        const ba = ua + b * TAU / nB, flk = 0.94 + Math.sin(G.t * 38 + b * 2) * 0.06;
        cx.save(); cx.rotate(ba);
        cx.globalAlpha = 0.36; cx.fillStyle = '#ff3818';
        roundPath(18, -bhw * 1.18, blen * flk - 8, bhw * 2.36, bhw); cx.fill();
        cx.globalAlpha = 0.52; cx.fillStyle = '#ffa81e';
        roundPath(20, -bhw * 0.7, blen * 0.97 * flk - 10, bhw * 1.4, bhw * 0.7); cx.fill();
        cx.globalAlpha = 0.68; cx.fillStyle = '#fff9d0';
        roundPath(22, -bhw * 0.3, blen * 0.93 * flk - 12, bhw * 0.6, bhw * 0.3); cx.fill();
        cx.restore();
      }
      cx.restore(); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      for (let b = 0; b < nB; b++) {
        const ba = ua + b * TAU / nB, flk = 0.95 + Math.sin(G.t * 34 + b * 1.7) * 0.06;
        drawFxUnit('fx_flame', P.x + Math.cos(ba) * 16, P.y - 10 + Math.sin(ba) * 12, blen * flk * 0.98, ba, '#ff4522', '#ffd23e', 0.85, 'lighter', 0.22, false, 0);
        drawFxUnit('fx_impact', P.x + Math.cos(ba) * blen * 0.94, P.y - 10 + Math.sin(ba) * blen * 0.94, 62, G.t * 14 + b, '#ffd23e', '#ffffff', 0.74, 'lighter', 0.35, false, 0);
      }
    } else if (!P.down && P.chef === 'blaze' && (P.flameOn || 0) > 0) {
      const ba0 = chefOf('blaze').attack, tJet = tlOf(P, 'blaze_jet'), R = (ba0.range || 215) * [1, 1.18, 1.22, 1.32][tJet] * (P.st.area || 1);
      const half = (ba0.half || 0.36) * [1, 1.15, 1.4, 1.48][tJet], fa = P.flameA || 0, blue = tJet >= 3 || (P.heat || 0) > 0.85;
      const streams = tJet >= 2 ? [-half * 0.48, 0, half * 0.48] : [0], sh2 = tJet >= 2 ? half * 0.56 : half;
      const ox = P.x + Math.cos(fa) * 18, oy = P.y - 10 + Math.sin(fa) * 13;
      cx.save(); cx.globalCompositeOperation = 'lighter';
      for (const off of streams) {
        const sa = fa + off, flk = 0.92 + Math.sin(G.t * 42 + off * 5) * 0.08, rL = R * flk;
        const g = cx.createRadialGradient(ox, oy, 8, ox, oy, rL);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.28, blue ? '#6ef3ff' : '#ffe055');
        g.addColorStop(0.68, blue ? '#2e88ff' : '#ff4b1e'); g.addColorStop(1, 'rgba(255,40,0,0)');
        cx.globalAlpha = 0.38; cx.fillStyle = g;
        cx.beginPath(); cx.moveTo(ox, oy); cx.arc(ox, oy, rL, sa - sh2, sa + sh2); cx.closePath(); cx.fill();
      }
      cx.restore(); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      for (const off of streams) {
        const sa = fa + off, flk = 0.94 + Math.sin(G.t * 36 + off * 7) * 0.08;
        drawFxUnit('fx_flame', ox, oy, R * flk * 0.96, sa, blue ? '#6ef3ff' : '#ff4522', blue ? '#ffffff' : '#ffd23e', 0.84, 'lighter', blue ? 0.62 : 0.18, false, 0);
      }
      drawFxUnit('fx_gold', ox, oy, 46 + Math.sin(G.t * 48) * 6, G.t * 12, blue ? '#6ef3ff' : '#ffd23e', '#ffffff', 0.68, 'lighter', 0.38, false, 0);
    }
    if (!P.down && (P.ultKind === 'raven' || (P.chef === 'raven' && P.ultT > 0))) {
      const ar = (P.st.area || 1) * uam;
      drawFxUnit('fx_vortex', P.x, P.y - 2, 410 * ar, -G.t * 5.8, '#8b4dff', '#3ee6d0', 0.3, 'source-over', 0.72, false, 0.74);
      for (let i = 0; i < 3; i++) {
        const ba = G.t * 7.5 + i * TAU / 3, orR = 175 * ar;
        drawFxUnit('fx_slash', P.x + Math.cos(ba) * orR, P.y - 4 + Math.sin(ba) * orR * 0.7, 138 * ar, ba + Math.PI * 0.46, i % 2 ? '#3ee6d0' : '#8b4dff', '#e0c6ff', 0.44, 'source-over', 0.68, false, 0.76);
      }
    }
    if (!P.down && (P.ultKind === 'volt' || (P.chef === 'volt' && P.ultT > 0))) {
      const ar = (P.st.area || 1) * uam;
      drawFxUnit('fx_vortex', P.x, P.y + 2, 245 * ar, G.t * 7, '#ffe033', '#6ef3ff', 0.32, 'source-over', 0.68, false, 0.72);
    }
    if (!P.down && (P.ultKind === 'viktor' || (P.chef === 'viktor' && P.ultT > 0))) {
      const vu = chefOf('viktor').ult, vr = ((vu && vu.r) || 196) * (P.st.area || 1) * uam, pR = ((vu && vu.pullR) || 335) * (P.st.area || 1) * uam, ua = P.ultA || G.t * 8.6;
      drawFxUnit('fx_vortex', P.x, P.y - 4, vr * 2.08, ua, '#90a8c3', '#6ef3ff', 0.34, 'source-over', 0.66, false, 0.72);
      for (let i = 0; i < 4; i++) {
        const ba = ua + i * TAU / 4;
        drawFxUnit('fx_slash', P.x + Math.cos(ba) * vr * 0.48, P.y - 4 + Math.sin(ba) * vr * 0.36, vr * 0.98, ba + Math.PI * 0.48, '#6ef3ff', '#90a8c3', 0.42, 'source-over', 0.64, false, 0.72);
      }
      cx.save();
      cx.globalAlpha = 0.22; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 2.5; cx.setLineDash([10, 8]);
      cx.beginPath(); cx.ellipse(P.x, P.y, pR, pR * 0.7, 0, 0, TAU); cx.stroke(); cx.setLineDash([]);
      cx.globalAlpha = 0.64; cx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const ba = ua + i * TAU / 4, sx = P.x + Math.cos(ba) * 30, sy = P.y - 10 + Math.sin(ba) * 22, hx = P.x + Math.cos(ba) * vr, hy = P.y + Math.sin(ba) * vr;
        cx.strokeStyle = '#1a0b16'; cx.lineWidth = 5.6; cx.beginPath(); cx.moveTo(sx, sy); cx.lineTo(hx, hy); cx.stroke();
        cx.strokeStyle = '#8bf6ff'; cx.lineWidth = 2.8; cx.setLineDash([7, 5]);
        cx.beginPath(); cx.moveTo(sx, sy); cx.lineTo(hx, hy); cx.stroke(); cx.setLineDash([]);
      }
      cx.restore(); cx.globalAlpha = 1;
    }
    if (!P.down && (P.shield || 0) > 0.5) {
      cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 3.2; cx.globalAlpha = 0.68 + Math.sin(G.t * 10) * 0.16;
      cx.beginPath(); cx.arc(P.x, P.y - 16, 40, 0, TAU); cx.stroke(); cx.globalAlpha = 1;
    }
    if (!P.down && P.chef === 'volt') {
      if ((P.surgeSpdT || 0) > 0) {
        cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.46 + Math.sin(G.t * 20) * 0.12;
        cx.drawImage(glow(255, 224, 60), P.x - 62, P.y - 48, 124, 96);
        cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
        drawFxUnit('fx_impact', P.x - 19, P.y - 22, 24, G.t * 16, '#ffe033', '#6ef3ff', 0.62, 'lighter', 0.42, false, 0);
        drawFxUnit('fx_impact', P.x + 19, P.y - 22, 24, -G.t * 16, '#6ef3ff', '#ffe033', 0.62, 'lighter', 0.42, false, 0);
      } else if ((P.coffee || 0) > 2) {
        const cf = clamp((P.coffee || 0) / 100, 0, 1);
        cx.save(); cx.translate(P.x, P.y + 14); cx.scale(1, 0.42);
        cx.strokeStyle = '#ffe033'; cx.lineWidth = 4.5;
        cx.beginPath(); cx.arc(0, 0, 33, -Math.PI / 2, -Math.PI / 2 + TAU * cf); cx.stroke();
        cx.restore();
      }
    }
    if (!P.down && (P.veilT || 0) > 0) {
      cx.save(); cx.translate(P.x, P.y + 14); cx.scale(1, 0.42);
      cx.strokeStyle = '#b57cff'; cx.lineWidth = 4.5; cx.globalAlpha = 0.78;
      cx.beginPath(); cx.arc(0, 0, 34, 0, TAU); cx.stroke();
      cx.restore(); cx.globalAlpha = 1;
    }
    if (!P.down && (P.rushT > 0 || P.rushing)) {
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.45 + Math.sin(G.t * 16) * 0.1;
      cx.drawImage(glow(255, 110, 220), P.x - 62, P.y - 44, 124, 96); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      const tr = tlOf(P, 'sofia_rush');
      if (tr >= 2) {
        const nS = tr >= 3 ? 3 : 2, R = 88 * (P.st.area || 1);
        for (let i = 0; i < nS; i++) {
          const sa = (P.starA || G.t * 6.2) + i * TAU / nS, sx = P.x + Math.cos(sa) * R, sy = P.y + Math.sin(sa) * R * 0.78;
          cx.fillStyle = i % 2 ? '#6ef3ff' : '#ff7ad9'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.5;
          cx.beginPath(); for (let q = 0; q < 8; q++) { const qr = q % 2 ? 5 : 13, qa = sa * 2 + q * Math.PI / 4; q ? cx.lineTo(sx + Math.cos(qa) * qr, sy + Math.sin(qa) * qr) : cx.moveTo(sx + Math.cos(qa) * qr, sy + Math.sin(qa) * qr); }
          cx.closePath(); cx.fill(); cx.stroke();
        }
      }
    }
    // a light pool under the chef keeps them readable inside the swarm
    cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.35; const gl = glow(255, 220, 140); cx.drawImage(gl, P.x - 70, P.y - 50, 140, 110); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
    cx.fillStyle = 'rgba(0,0,0,0.45)'; cx.beginPath(); cx.ellipse(P.x, P.y + 14, 24, 9, 0, 0, TAU); cx.fill();
    cx.strokeStyle = col; cx.lineWidth = 3; cx.globalAlpha = 0.9; cx.beginPath(); cx.ellipse(P.x, P.y + 14, 28, 11, 0, 0, TAU); cx.stroke(); cx.globalAlpha = 1;
    if (P.down) {
      cx.globalAlpha = 0.55; cx.save(); cx.translate(P.x, P.y + 6); cx.rotate(Math.PI / 2 * (P.face || 1)); drawSprite(chef.sprite, 0, 0, 70, 1); cx.restore(); cx.globalAlpha = 1;
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8; cx.beginPath(); cx.arc(P.x, P.y - 40, 18, 0, TAU); cx.stroke(); cx.strokeStyle = '#4cff8a'; cx.lineWidth = 5; cx.beginPath(); cx.arc(P.x, P.y - 40, 18, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(P.revT / 2.5, 0, 1)); cx.stroke();
      cx.font = '15px "Lilita One", sans-serif'; cx.textAlign = 'center'; cx.lineWidth = 4; cx.strokeStyle = '#1a0b16'; cx.strokeText('HELP!', P.x, P.y - 66); cx.fillStyle = '#ff6b7a'; cx.fillText('HELP!', P.x, P.y - 66);
      return;
    }
    const hit = P.hurt !== undefined ? P.hurt > 0.1 : P.inv > 0.3, blink = P.inv > 0 && !hit && !(P.veilT > 0) && ((G.t * 20) | 0) % 2 === 0;
    if (!blink) {
      const veiled = (P.veilT || 0) > 0;
      const rec = (P.recoilT || 0) > 0 ? Math.sin(clamp(P.recoilT / 0.22, 0, 1) * Math.PI) * 9 : 0;
      if (veiled || rec > 0.05) {
        cx.save();
        if (rec > 0.05) cx.translate(-Math.cos(P.recoilA || 0) * rec, -Math.sin(P.recoilA || 0) * rec * 0.7);
        if (veiled) cx.globalAlpha = 0.44;
      }
      const sh = P.moving ? playerSheet(chef.sprite, P.dir || 'w') : null;
      const ak = P.atkT > 0 && P.atkMax ? clamp(P.atkT / P.atkMax, 0, 1) : 0;
      if (ak > 0 && hasAtk(chef.sprite)) {
        const prog = 1 - ak, afi = prog < 0.42 ? 1 : 2;
        const aa = P.atkA || 0, bigA = !!P.atkBig, af = P.atkFace || (Math.cos(aa) >= 0 ? 1 : -1);
        const shift = afi === 1 ? -3 * (1 - prog / 0.42) : Math.sin(((prog - 0.42) / 0.58) * Math.PI) * (P.chef === 'nika' ? 14 : bigA ? 11 : 7);
        const hop = afi === 2 ? Math.sin(((prog - 0.42) / 0.58) * Math.PI) * (P.chef === 'bruno' ? 9 : P.chef === 'nika' ? 1.5 : bigA ? 6 : 2.5) : 0;
        const wf = Number((window.MC_WALK || {})[chef.sprite + '_a']) || 1;
        cx.save();
        cx.translate(P.x + Math.cos(aa) * shift, P.y + 16 + Math.sin(aa) * shift * 0.72 - hop);
        drawSprite(chef.sprite + '_a' + afi, 0, 0, 86 * wf, af, hit, false, true);
        if (afi === 1) { // crisp wind-up glint at weapon hand before release
          const wk = Math.sin((prog / 0.42) * Math.PI);
          if (P.chef === 'volt') {
            drawFxUnit('fx_impact', -af * 17, -44, (bigA ? 38 : 28) * wk, G.t * 14, '#ffe033', '#6ef3ff', 0.82 * wk, 'lighter', 0.42, false, 0);
            drawFxUnit('fx_impact', af * 17, -42, (bigA ? 38 : 28) * wk, -G.t * 14, '#6ef3ff', '#ffe033', 0.82 * wk, 'lighter', 0.42, false, 0);
          } else if (P.chef === 'marco') {
            drawFxUnit('fx_impact', af * 14, -56, 38 * wk, G.t * 14, '#ffd23e', '#ff8a2e', 0.82 * wk, 'lighter', 0.42, false, 0);
          } else {
            drawFxUnit('fx_impact', -af * 16, -46, (bigA ? 42 : 30) * wk, G.t * 14, chef.color || '#ffd23e', '#ffffff', 0.78 * wk, 'lighter', 0.42, false, 0);
          }
        }
        cx.restore();
      } else if (ak > 0) {
        const punch = Math.sin(ak * Math.PI), bigA = !!P.atkBig, aa = P.atkA || 0;
        const lunge = punch * (bigA ? 14 : 10), hop = punch * (P.chef === 'bruno' ? 12 : bigA ? 9 : 4);
        const asx = 1 + punch * (bigA ? 0.16 : 0.1), asy = 1 - punch * (bigA ? 0.1 : 0.06);
        const tilt = bigA && P.chef === 'rico' ? Math.sin((1 - ak) * TAU) * 0.26 : Math.cos(aa) * punch * 0.18;
        const af = P.atkFace || P.face || 1;
        cx.save(); cx.translate(P.x + Math.cos(aa) * lunge, P.y + 16 + Math.sin(aa) * lunge * 0.75 - hop); cx.rotate(tilt); cx.scale(asx, asy);
        if (sh) {
          const fi = (((P.walkT * 10) | 0) % 4) + 1, wf = Number((window.MC_WALK || {})[sh[1]]) || 1;
          drawSprite(sh[0] + fi, 0, 0, 86 * wf, sh[2] ? P.face : 1, hit, false, true);
        } else {
          const moving = P.moving ? Math.abs(Math.sin(P.walk)) * 4 : 0;
          drawSprite(chef.sprite, 0, -moving, 86, P.moving ? P.face : af, hit, false, true);
        }
        cx.restore();
      } else if (P.moving) {
        if (sh) {
          const fi = (((P.walkT * 10) | 0) % 4) + 1, wf = Number((window.MC_WALK || {})[sh[1]]) || 1;
          drawSprite(sh[0] + fi, P.x, P.y + 16, 86 * wf, sh[2] ? P.face : 1, hit, false, true);
        } else {
          const moving = Math.abs(Math.sin(P.walk)) * 4;
          drawSprite(chef.sprite, P.x, P.y + 16 - moving, 86 * (1 + Math.sin(P.walk * 2) * 0.03), P.face, hit, false, true);
        }
      } else {
        const br = Math.sin(G.t * 3.4 + (P.bph || 0)), bsx = 1 - br * 0.015, bsy = 1 + br * 0.025;
        cx.save(); cx.translate(P.x, P.y + 16); cx.scale(bsx, bsy);
        drawSprite(chef.sprite, 0, 0, 86, P.face || 1, hit, false, true);
        cx.restore();
      }
      if (veiled || rec > 0.05) { cx.restore(); cx.globalAlpha = 1; }
    }
    const w = 52, k = clamp(P.hp / P.st.hp, 0, 1); cx.fillStyle = '#1a0b16'; cx.fillRect(P.x - w / 2 - 2, P.y + 24, w + 4, 15); cx.fillStyle = k > 0.3 ? '#ff4b5c' : '#ff2030'; cx.fillRect(P.x - w / 2, P.y + 26, w * k, 5);
    if ((P.shield || 0) > 0.5) {
      const sk2 = clamp((P.shield || 0) / Math.max(1, P.st.hp), 0, 1);
      cx.fillStyle = '#6ef3ff'; cx.fillRect(P.x - w / 2, P.y + 25, w * sk2, 2.5);
    }
    const uAct = P.ultT > 0 || !!P.ultKind, uk = uAct ? (P.ultMax > 0 ? clamp(P.ultT / P.ultMax, 0.15, 1) : 1) : clamp((P.ult || 0) / 100, 0, 1);
    cx.fillStyle = '#241d52'; cx.fillRect(P.x - w / 2, P.y + 33, w, 4);
    cx.fillStyle = uAct ? '#ffffff' : uk >= 0.995 ? '#ffd23e' : (chef.color || '#4cc9ff');
    cx.fillRect(P.x - w / 2, P.y + 33, w * uk, 4);
    const stN = pStars(P);
    if (stN > 1 || multi) {
      for (let si = 0; si < stN; si++) {
        const sx0 = P.x + (si - (stN - 1) / 2) * 9.5, sy0 = P.y + 44;
        cx.fillStyle = '#ffd23e'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 1.8;
        cx.beginPath();
        for (let q = 0; q < 10; q++) { const qr = q % 2 ? 2.1 : 4.5, qa = -Math.PI / 2 + q * Math.PI / 5; q ? cx.lineTo(sx0 + Math.cos(qa) * qr, sy0 + Math.sin(qa) * qr) : cx.moveTo(sx0 + Math.cos(qa) * qr, sy0 + Math.sin(qa) * qr); }
        cx.closePath(); cx.fill(); cx.stroke();
      }
    }
    if (multi) { const lbl = `${P.name} · ${stN}★`; cx.font = '14px "Lilita One", sans-serif'; cx.textAlign = 'center'; cx.lineWidth = 4; cx.strokeStyle = '#1a0b16'; cx.strokeText(lbl, P.x, P.y - 76); cx.fillStyle = P.col; cx.fillText(lbl, P.x, P.y - 76); }
  }

  function drawSlashRing(r) {
    const k = 1 - r.life / r.max, fade = clamp((1 - k) * 1.45, 0, 1);
    cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.82);
    if (r.big) {
      const R = r.r * (0.76 + 0.28 * Math.pow(k, 0.5)), rot = r.a + k * 4.4;
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.5 * fade;
      cx.drawImage(glow(255, 100, 50), -R * 1.15, -R * 1.15, R * 2.3, R * 2.3);
      cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = fade;
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 22 * fade + 3; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
      cx.strokeStyle = '#ff5a4e'; cx.lineWidth = 15 * fade + 2; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
      cx.strokeStyle = '#ffd23e'; cx.lineWidth = 7 * fade + 1; cx.beginPath(); cx.arc(0, 0, R * 1.01, rot, rot + 2.2); cx.stroke();
      cx.beginPath(); cx.arc(0, 0, R * 1.01, rot + Math.PI, rot + Math.PI + 2.2); cx.stroke();
      cx.strokeStyle = '#ffffff'; cx.lineWidth = 3 * fade; cx.beginPath(); cx.arc(0, 0, R * 1.03, 0, TAU); cx.stroke();
      for (let b = 0; b < 2; b++) {
        const ba = rot + b * Math.PI;
        cx.save(); cx.translate(Math.cos(ba) * R, Math.sin(ba) * R); cx.rotate(ba + Math.PI * 0.65);
        drawSprite('w_cleaver', 0, 0, 74, 1); cx.restore();
      }
    } else {
      const R = r.r * (0.86 + k * 0.18), half = 1.2, sw = r.sw || 1;
      const a0 = r.a - half, a1 = r.a + half, ox = -Math.cos(r.a) * R * 0.26, oy = -Math.sin(r.a) * R * 0.26;
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.42 * fade;
      cx.drawImage(glow(255, 110, 60), Math.cos(r.a) * R * 0.35 - R * 0.85, Math.sin(r.a) * R * 0.35 - R * 0.85, R * 1.7, R * 1.7);
      cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = fade;
      cx.beginPath(); cx.arc(0, 0, R, a0, a1); cx.arc(ox, oy, R * 0.78, a1, a0, true); cx.closePath();
      cx.fillStyle = '#ff5a4e'; cx.fill(); cx.lineWidth = 3.6; cx.strokeStyle = '#1a0b16'; cx.stroke();
      cx.beginPath(); cx.arc(0, 0, R * 0.96, a0 + 0.16, a1 - 0.16); cx.arc(ox * 0.85, oy * 0.85, R * 0.82, a1 - 0.16, a0 + 0.16, true); cx.closePath();
      cx.fillStyle = '#ffd23e'; cx.fill();
      cx.strokeStyle = '#ffffff'; cx.lineWidth = 3.2 * fade; cx.beginPath(); cx.arc(0, 0, R * 0.94, a0 + 0.22, a1 - 0.22); cx.stroke();
      const la = r.a + sw * (-half * 0.85 + Math.min(1, k * 1.35) * half * 1.7);
      cx.save(); cx.translate(Math.cos(la) * R * 0.9, Math.sin(la) * R * 0.9); cx.rotate(la + sw * 1.4);
      drawSprite('w_cleaver', 0, 0, 64, sw); cx.restore();
    }
    cx.restore(); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
  }
  function drawSmashGround(r) {
    const k = 1 - r.life / r.max, fade = clamp(1 - k, 0, 1), R = r.r * (0.36 + 0.68 * Math.pow(k, 0.52));
    cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.66);
    cx.globalAlpha = fade * 0.85;
    cx.fillStyle = 'rgba(40,22,12,0.45)'; cx.beginPath(); cx.arc(0, 0, r.r * 0.36, 0, TAU); cx.fill();
    cx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const ca = r.a + i * TAU / 6 + 0.2, cr = R * (i % 2 ? 0.82 : 0.96);
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 6 * fade + 1.5;
      cx.beginPath(); cx.moveTo(Math.cos(ca) * 10, Math.sin(ca) * 10); cx.lineTo(Math.cos(ca + 0.12) * cr * 0.55, Math.sin(ca + 0.12) * cr * 0.55); cx.lineTo(Math.cos(ca - 0.06) * cr, Math.sin(ca - 0.06) * cr); cx.stroke();
      cx.strokeStyle = '#ffd23e'; cx.lineWidth = 2.4 * fade + 0.5; cx.stroke();
    }
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = 17 * fade + 3; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
    cx.strokeStyle = '#c98a5a'; cx.lineWidth = 11 * fade + 2; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
    cx.strokeStyle = '#ffd23e'; cx.lineWidth = 5 * fade + 1; cx.beginPath(); cx.arc(0, 0, R * 0.98, 0, TAU); cx.stroke();
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawSmashTop(r) {
    const k = 1 - r.life / r.max; if (k > 0.66) return;
    const pk = k / 0.66, fade = 1 - pk;
    const drop = k < 0.18 ? (1 - k / 0.18) * 44 : Math.sin((k - 0.18) / 0.48 * Math.PI) * 14;
    cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.55 * fade;
    cx.drawImage(glow(255, 195, 65), r.x - r.r * 0.75, r.y - r.r * 0.65, r.r * 1.5, r.r * 1.3);
    cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = clamp(fade * 1.3, 0, 1);
    cx.save(); cx.translate(r.x, r.y - 12 - drop); cx.rotate(r.a * 0.25 - 0.35 + pk * 0.25);
    drawSprite('w_pin', 0, 0, 78, 1); cx.restore(); cx.globalAlpha = 1;
  }
  function drawWhipRing(r) {
    const k = 1 - r.life / r.max, fade = clamp((1 - k) * 1.4, 0, 1), sw = r.sw || 1;
    const R = r.r * (0.72 + 0.3 * Math.sin(Math.min(1, k * 1.3) * Math.PI * 0.5)), half = 1.02;
    const a0 = r.a - half * sw, a1 = r.a + half * sw * Math.min(1, k * 1.55);
    cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.82); cx.lineCap = 'round';
    if (r.big) {
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.42 * fade;
      cx.drawImage(glow(255, 200, 60), Math.cos(r.a) * R * 0.4 - R * 0.85, Math.sin(r.a) * R * 0.4 - R * 0.85, R * 1.7, R * 1.7);
      cx.globalCompositeOperation = 'source-over';
    }
    cx.globalAlpha = fade;
    const mx1 = Math.cos(a0 + (a1 - a0) * 0.45) * R * 0.56, my1 = Math.sin(a0 + (a1 - a0) * 0.45) * R * 0.56;
    const tx = Math.cos(a1) * R, ty = Math.sin(a1) * R;
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = (r.big ? 16 : 13) * fade + 2;
    cx.beginPath(); cx.moveTo(0, 0); cx.quadraticCurveTo(mx1, my1, tx, ty); cx.stroke();
    cx.strokeStyle = '#f4b93b'; cx.lineWidth = (r.big ? 10 : 7.5) * fade + 1; cx.stroke();
    cx.strokeStyle = '#fff8d4'; cx.lineWidth = 3 * fade; cx.stroke();
    // cracking whip-tip arc
    cx.strokeStyle = '#ffd23e'; cx.lineWidth = 5 * fade;
    cx.beginPath(); cx.arc(0, 0, R, Math.min(a0, a1), Math.max(a0, a1)); cx.stroke();
    cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(tx, ty, 7 * fade + 2, 0, TAU); cx.fill();
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawKickRing(r) {
    const k = 1 - r.life / r.max, fade = clamp(1 - k, 0, 1), R = r.r * (0.55 + 0.5 * k);
    if (r.big) {
      drawFxUnit('fx_vortex', r.x, r.y, R * 2.05, G.t * 11, '#ffa81e', '#fff6c8', fade * 0.75, 'lighter', 0.45, false, 0.78);
      drawFxUnit('fx_gold', r.x, r.y, R * 1.45, -G.t * 6, '#ffd23e', '#ffffff', fade * 0.65, 'lighter', 0.25, false, 0.78);
    } else {
      drawFxUnit('fx_slash', r.x + Math.cos(r.a) * R * 0.2, r.y + Math.sin(r.a) * R * 0.16, R * 1.55, r.a, '#ffd23e', '#ffffff', fade * 0.85, 'lighter', 0.45, false, 0.78);
    }
    cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.78); cx.globalAlpha = fade; cx.lineCap = 'round';
    if (r.big) {
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 17 * fade + 3; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
      cx.strokeStyle = '#ff3b3b'; cx.lineWidth = 12 * fade + 2.2; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
      cx.strokeStyle = '#ffa81e'; cx.lineWidth = 7.5 * fade + 1.5; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
      cx.strokeStyle = '#fff6c8'; cx.lineWidth = 3 * fade; cx.beginPath(); cx.arc(0, 0, R * 0.96, 0, TAU); cx.stroke();
    } else {
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 15 * fade + 2; cx.beginPath(); cx.arc(0, 0, R, r.a - 0.88, r.a + 0.88); cx.stroke();
      cx.strokeStyle = '#ff3b3b'; cx.lineWidth = 10.5 * fade + 1.4; cx.stroke();
      cx.strokeStyle = '#ffd23e'; cx.lineWidth = 6.5 * fade + 0.9; cx.stroke();
      cx.strokeStyle = '#ffffff'; cx.lineWidth = 2.6 * fade; cx.stroke();
    }
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawSofiaUltField(P) {
    const uam = ultAreaMul(P), ar = ((P.st && P.st.area) || 1) * uam, R = 470 * ar;
    const fade = P.ultT > 0 ? clamp(Math.min(1, P.ultT / 0.22), 0.38, 1) : 0.95;
    const pulse = 0.94 + Math.sin(G.t * 5.2) * 0.06;
    cx.save(); cx.translate(P.x, P.y + 4); cx.scale(1, 0.68);
    const fg = cx.createRadialGradient(0, 0, R * 0.06, 0, 0, R);
    fg.addColorStop(0, 'rgba(255, 82, 196, 0.20)');
    fg.addColorStop(0.42, 'rgba(56, 216, 255, 0.17)');
    fg.addColorStop(0.78, 'rgba(255, 88, 200, 0.16)');
    fg.addColorStop(0.95, 'rgba(56, 216, 255, 0.12)');
    fg.addColorStop(1, 'rgba(56, 216, 255, 0)');
    cx.globalAlpha = fade;
    cx.fillStyle = fg; cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.fill();
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    const rot1 = G.t * 0.42;
    cx.globalAlpha = 0.74 * fade;
    cx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = rot1 + i * TAU / 24, rr = R * (i % 2 ? 0.96 : 0.89) * pulse;
      i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    cx.closePath();
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.5; cx.stroke();
    cx.strokeStyle = '#42dcff'; cx.lineWidth = 4.4; cx.stroke();
    const rot2 = -G.t * 0.56;
    cx.globalAlpha = 0.76 * fade;
    cx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = rot2 + i * TAU / 24, rr = R * (i % 2 ? 0.82 : 0.75);
      i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    cx.closePath();
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = 7.6; cx.stroke();
    cx.strokeStyle = '#ff58c4'; cx.lineWidth = 4.0; cx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = rot1 * 0.8 + i * TAU / 6, pink = i % 2 === 1;
      const cA = Math.cos(a), sA = Math.sin(a), pX = -sA, pY = cA, armL = R * 0.86;
      cx.globalAlpha = 0.68 * fade;
      cx.beginPath();
      cx.moveTo(cA * R * 0.16, sA * R * 0.16); cx.lineTo(cA * armL, sA * armL);
      for (const [f, sp] of [[0.46, R * 0.13], [0.68, R * 0.1]]) {
        const bx0 = cA * armL * f, by0 = sA * armL * f;
        cx.moveTo(bx0 + cA * sp * 0.75 + pX * sp, by0 + sA * sp * 0.75 + pY * sp);
        cx.lineTo(bx0, by0);
        cx.lineTo(bx0 + cA * sp * 0.75 - pX * sp, by0 + sA * sp * 0.75 - pY * sp);
      }
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 7.2; cx.stroke();
      cx.strokeStyle = pink ? '#ff5ec8' : '#4ce4ff'; cx.lineWidth = 3.6; cx.stroke();
      const da = a + Math.PI / 6, dx = Math.cos(da) * R * 0.58, dy = Math.sin(da) * R * 0.58;
      const dL = R * 0.085, dW = R * 0.048, dc = Math.cos(da), ds = Math.sin(da);
      cx.globalAlpha = 0.6 * fade;
      cx.fillStyle = pink ? 'rgba(66, 220, 255, 0.42)' : 'rgba(255, 88, 196, 0.42)';
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 5;
      cx.beginPath();
      cx.moveTo(dx + dc * dL, dy + ds * dL); cx.lineTo(dx - ds * dW, dy + dc * dW);
      cx.lineTo(dx - dc * dL, dy - ds * dL); cx.lineTo(dx + ds * dW, dy - dc * dW);
      cx.closePath(); cx.fill(); cx.stroke();
      cx.strokeStyle = pink ? '#6ef3ff' : '#ff7ad9'; cx.lineWidth = 2.4; cx.stroke();
    }
    cx.globalAlpha = 0.74 * fade;
    cx.beginPath();
    for (let i = 0; i <= 12; i++) {
      const a = -rot1 * 1.4 + i * TAU / 12, rr = R * (i % 2 ? 0.34 : 0.22);
      i ? cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : cx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    cx.closePath();
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = 6.8; cx.stroke();
    cx.strokeStyle = '#ff66cc'; cx.lineWidth = 3.4; cx.stroke();
    cx.restore();
    for (let i = 0; i < 8; i++) {
      const ba = G.t * 0.65 + i * TAU / 8, pink = i % 2 === 1;
      const orR = R * (i % 2 ? 0.78 : 0.84);
      const bx = P.x + Math.cos(ba) * orR, by = P.y + 4 + Math.sin(ba) * orR * 0.68;
      const bob = Math.sin(G.t * 4.5 + i * 1.3) * 5;
      drawFxUnit('fx_sugar', bx, by, 92 * ar, ba * 2, pink ? '#ff4fb8' : '#32d4ff', pink ? '#ff94e2' : '#8ef4ff', 0.56 * fade, 'source-over', 0.84, false, 0.7);
      cx.save(); cx.translate(bx, by + 4 + bob * 0.4);
      cx.globalAlpha = 0.84 * fade; cx.lineJoin = 'round';
      const ch = (36 + (i % 2) * 6) * ar, cw = 13 * ar;
      cx.fillStyle = pink ? '#ff58c4' : '#3ed8ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
      cx.beginPath(); cx.moveTo(0, -ch); cx.lineTo(cw, -ch * 0.32); cx.lineTo(cw * 0.72, 4); cx.lineTo(-cw * 0.72, 4); cx.lineTo(-cw, -ch * 0.32); cx.closePath();
      cx.fill(); cx.stroke();
      cx.fillStyle = pink ? '#ffb2ea' : '#aef8ff';
      cx.beginPath(); cx.moveTo(0, -ch + 3); cx.lineTo(cw - 2.5, -ch * 0.32); cx.lineTo(0, 2); cx.closePath(); cx.fill();
      cx.restore();
    }
    cx.globalAlpha = 1;
  }
  function drawIceTridentRing(r) {
    const k = 1 - r.life / r.max, lunge = Math.sin(Math.min(1, k * 2.5) * Math.PI * 0.5), fade = k > 0.58 ? (1 - k) / 0.42 : 1;
    const L = r.r * (0.48 + 0.54 * lunge);
    cx.save(); cx.translate(r.x, r.y); cx.scale(1, 0.82); cx.rotate(r.a);
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    cx.globalAlpha = 0.48 * fade; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 3.2;
    for (const wy of [-16, 0, 16]) {
      cx.beginPath(); cx.moveTo(L * 0.18, wy * 0.7); cx.lineTo(L * (wy ? 0.88 : 1.02), wy); cx.stroke();
    }
    cx.globalAlpha = 0.92 * fade;
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = 9.2;
    cx.beginPath(); cx.moveTo(10, 0); cx.lineTo(L * 0.74, 0); cx.stroke();
    cx.strokeStyle = '#3ec6f0'; cx.lineWidth = 4.6; cx.stroke();
    cx.strokeStyle = '#e0ffff'; cx.lineWidth = 1.8; cx.stroke();
    for (const sgn of [-1, 1]) {
      cx.fillStyle = '#4cd4ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.8;
      cx.beginPath();
      cx.moveTo(L * 0.54, sgn * 5); cx.lineTo(L * 0.64, sgn * 19);
      cx.lineTo(L * 0.95, sgn * 15); cx.lineTo(L * 0.72, sgn * 7);
      cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = '#ccfaff';
      cx.beginPath(); cx.moveTo(L * 0.62, sgn * 9); cx.lineTo(L * 0.9, sgn * 14); cx.lineTo(L * 0.68, sgn * 15); cx.closePath(); cx.fill();
    }
    cx.fillStyle = '#86f7ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
    cx.beginPath();
    cx.moveTo(L * 0.54, 0); cx.lineTo(L * 0.69, -8.5); cx.lineTo(L * 1.1, 0); cx.lineTo(L * 0.69, 8.5);
    cx.closePath(); cx.fill(); cx.stroke();
    cx.fillStyle = '#ffffff';
    cx.beginPath(); cx.moveTo(L * 0.6, 0); cx.lineTo(L * 0.7, -5.5); cx.lineTo(L * 1.05, 0); cx.closePath(); cx.fill();
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawBronzeMuzzleRing(r) {
    const k = 1 - r.life / r.max, fade = clamp(1 - k, 0, 1), R = r.r * (0.46 + 0.64 * Math.pow(k, 0.55));
    cx.save(); cx.translate(r.x, r.y); cx.rotate(r.a); cx.lineCap = 'round';
    cx.globalAlpha = fade * 0.86;
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.4 * fade + 1.6;
    cx.beginPath(); cx.ellipse(6 + k * 14, 0, R * 0.38, R * 0.88, 0, 0, TAU); cx.stroke();
    cx.strokeStyle = '#b87333'; cx.lineWidth = 4.8 * fade + 1; cx.stroke();
    cx.strokeStyle = '#ffd23e'; cx.lineWidth = 2.2 * fade + 0.5; cx.stroke();
    for (const sy of [-0.42, 0, 0.42]) {
      cx.strokeStyle = sy === 0 ? '#ffd23e' : '#ff7a1e'; cx.lineWidth = (sy === 0 ? 4.6 : 3.2) * fade;
      cx.beginPath(); cx.moveTo(4, sy * R * 0.4); cx.lineTo(14 + R * (sy === 0 ? 0.95 : 0.72), sy * R * 0.85); cx.stroke();
    }
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawIceSpikeRing(r) {
    const k = 1 - r.life / r.max, rise = Math.min(1, k * 4.8), fade = k > 0.62 ? (1 - k) / 0.38 : 1, pk = !!r.pink;
    cx.save(); cx.translate(r.x, r.y);
    cx.globalAlpha = 0.28 * fade; cx.fillStyle = pk ? '#ff66cc' : '#7ff3ff';
    cx.beginPath(); cx.ellipse(0, 4, r.r * 0.74, r.r * 0.46, 0, 0, TAU); cx.fill();
    cx.restore(); cx.globalAlpha = 1;
    if (ok('fx_ice')) {
      drawFxUnit('fx_ice', r.x, r.y + 6, Math.min(104, r.r * 1.42) * rise, 0, pk ? '#ff52c0' : '#48e0ff', pk ? '#ffb2ea' : '#bfefff', (pk ? 0.82 : 0.76) * fade, 'source-over', pk ? 0.8 : 0.36, false, 0);
      return;
    }
    const w = Math.min(24, r.r * 0.38), h = Math.min(68, r.r * 0.94) * rise;
    cx.save(); cx.translate(r.x, r.y);
    cx.globalAlpha = 0.8 * fade; cx.lineJoin = 'round';
    for (const [ox, ang, sc] of [[-w * 0.65, -0.2, 0.66], [w * 0.65, 0.2, 0.66], [0, 0, 1]]) {
      cx.save(); cx.translate(ox, 0); cx.rotate(ang);
      const hs = h * sc, ws = w * sc;
      cx.fillStyle = pk ? '#ff58c4' : '#4ad6ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.6;
      cx.beginPath(); cx.moveTo(0, -hs); cx.lineTo(ws, -hs * 0.25); cx.lineTo(ws * 0.72, 6); cx.lineTo(-ws * 0.72, 6); cx.lineTo(-ws, -hs * 0.25); cx.closePath();
      cx.fill(); cx.stroke();
      cx.fillStyle = pk ? '#ffc4ee' : '#d4fbff';
      cx.beginPath(); cx.moveTo(0, -hs + 2); cx.lineTo(ws - 2, -hs * 0.25); cx.lineTo(0, 4); cx.closePath(); cx.fill();
      cx.restore();
    }
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawSkyBoltRing(r) {
    const al = clamp(r.life / r.max, 0, 1), k = 1 - al, sd = r.seed || 0;
    cx.save();
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    cx.globalAlpha = al * 0.68; cx.strokeStyle = '#ffe033'; cx.lineWidth = 6 * al + 1.8;
    cx.beginPath(); cx.ellipse(r.x, r.y, r.r * (0.36 + k * 0.68), r.r * (0.36 + k * 0.68) * 0.66, 0, 0, TAU); cx.stroke();
    cx.globalAlpha = al * 0.52; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 2.6 * al + 0.8;
    cx.beginPath(); cx.ellipse(r.x, r.y, r.r * (0.24 + k * 0.52), r.r * (0.24 + k * 0.52) * 0.66, 0, 0, TAU); cx.stroke();
    const s1 = Math.sin(G.t * 47 + r.x * 0.17 + sd) * 24, s2 = Math.cos(G.t * 43 + r.y * 0.19 + sd) * 26;
    const pts = [[r.x + s1 * 0.7, r.y - 430], [r.x - s2, r.y - 315], [r.x + s1, r.y - 200], [r.x - s2 * 0.65, r.y - 98], [r.x, r.y]];
    cx.globalAlpha = al * 0.48; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 13 * al + 2.4;
    cx.beginPath(); pts.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
    cx.globalAlpha = al * 0.92; cx.strokeStyle = '#ffe033'; cx.lineWidth = 8 * al + 1.6; cx.stroke();
    cx.globalAlpha = al * 0.78; cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 3.8 * al + 0.9; cx.stroke();
    cx.globalAlpha = al * 0.82; cx.strokeStyle = '#fff9c4'; cx.lineWidth = 1.8 * al + 0.5; cx.stroke();
    const fk1 = [pts[1], [pts[1][0] - 42 - s1 * 0.5, pts[1][1] + 62], [pts[1][0] - 72, pts[1][1] + 124]];
    const fk2 = [pts[2], [pts[2][0] + 44 + s2 * 0.45, pts[2][1] + 58], [pts[2][0] + 74, pts[2][1] + 116]];
    for (const fk of [fk1, fk2]) {
      cx.globalAlpha = al * 0.72; cx.strokeStyle = '#ffe033'; cx.lineWidth = 4.6 * al + 1;
      cx.beginPath(); fk.forEach(([px, py], i) => (i ? cx.lineTo(px, py) : cx.moveTo(px, py))); cx.stroke();
      cx.strokeStyle = '#6ef3ff'; cx.lineWidth = 2.2 * al + 0.5; cx.stroke();
    }
    cx.globalAlpha = al * 0.85; cx.fillStyle = '#ffe033';
    cx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + sd * 0.1, rr = (i % 2 ? 7 : 18) * (0.45 + 0.55 * al);
      i ? cx.lineTo(r.x + Math.cos(a) * rr, r.y + Math.sin(a) * rr * 0.7) : cx.moveTo(r.x + Math.cos(a) * rr, r.y + Math.sin(a) * rr * 0.7);
    }
    cx.closePath(); cx.fill();
    cx.restore(); cx.globalAlpha = 1;
  }

  const SHOTSPR = { chop: 'w_chop', pan: 'w_pan', pepper: 'w_pepper', cutter: 'w_cutter', pin: 'w_pin', blade: 'w_cleaver', rcleaver: 'w_cleaver', knife: 'w_knives', mine: 'w_popcorn', tong: 'w_tongs', tray: 'w_tray', twister: 'w_whisk', tpick: 'w_toothpick', icube: 'w_icecube', drone: 'w_drone', plate: 'w_plate' };
  function drawShotView(s) {
    const [k, x, y, rot, size, h, evo] = s;
    if (k === 'beam') { const x0 = x - Math.cos(rot) * size, y0 = y - Math.sin(rot) * size; cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round'; cx.strokeStyle = 'rgba(90,200,255,0.55)'; cx.lineWidth = 12 + Math.sin(G.t * 40) * 3; cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x, y); cx.stroke(); cx.strokeStyle = '#ffffff'; cx.lineWidth = 3; cx.stroke(); cx.drawImage(glow(120, 210, 255), x - 26, y - 26, 52, 52); cx.globalCompositeOperation = 'source-over'; return; }
    if (k === 'rcleaver') {
      drawFxUnit('fx_vortex', x, y, size * 1.45, rot, '#ff5a4e', '#ffd23e', 0.62, 'lighter', 0.5, false, 0);
      cx.save(); cx.translate(x, y); cx.rotate(rot); drawSprite('w_cleaver', 0, 0, size, 1); cx.restore();
      return;
    }
    if (k === 'rwave') {
      drawFxUnit('fx_slash', x, y, size * 1.38, rot, evo ? '#4cc9ff' : '#ff5a4e', '#fff5c8', 0.88, 'lighter', 0.52, false, 0);
      const R = size * 0.65;
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 10; cx.lineCap = 'round';
      cx.beginPath(); cx.arc(-R * 0.4, 0, R, -0.95, 0.95); cx.stroke();
      cx.strokeStyle = evo ? '#4cc9ff' : '#ff5a4e'; cx.lineWidth = 6; cx.stroke();
      cx.strokeStyle = '#fff5c8'; cx.lineWidth = 2.4; cx.stroke();
      cx.restore(); return;
    }
    if (k === 'shard') {
      const r = size * 0.48;
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = evo ? '#ffd23e' : '#c98a5a'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.8;
      cx.beginPath(); cx.moveTo(r, 0); cx.lineTo(0, r * 0.72); cx.lineTo(-r * 0.9, 0); cx.lineTo(0, -r * 0.72); cx.closePath(); cx.fill(); cx.stroke();
      cx.restore(); return;
    }
    if (k === 'broth') {
      drawFxUnit('fx_splash', x, y, size * 1.55, rot, '#3dd9a0', '#fff6d6', 0.72, 'screen', 0.38, false, 0.8);
      drawFxUnit('fx_slash', x + Math.cos(rot) * size * 0.14, y + Math.sin(rot) * size * 0.1, size * 1.5, rot, '#3dd9a0', '#fff6d6', 0.68, 'lighter', 0.56, false, 0.84);
      const R = size * 0.76;
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.globalAlpha = 0.88;
      cx.fillStyle = '#3dd9a0'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.5;
      cx.beginPath(); cx.arc(-R * 0.35, 0, R, -1.08, 1.08); cx.arc(-R * 0.15, 0, R * 0.68, 1.08, -1.08, true); cx.closePath(); cx.fill(); cx.stroke();
      cx.strokeStyle = '#fff6d6'; cx.lineWidth = 3.2;
      cx.beginPath(); cx.arc(-R * 0.32, 0, R * 0.9, -0.86, 0.86); cx.stroke();
      cx.restore(); cx.globalAlpha = 1; return;
    }
    if (k === 'dough') {
      if (evo || size >= 50) {
        drawFxUnit('fx_flame', x, y, size * 1.5, rot + Math.PI, '#ff8a1e', '#ffd23e', 0.82, 'lighter', 0.25, false, 0);
        drawFxUnit('fx_gold', x, y, size * 1.85, rot, '#ffd23e', '#ffffff', 0.76, 'lighter', 0.26, false, 0);
      } else {
        drawFxUnit('fx_gold', x, y, size * 1.25, rot, '#ffb84d', '#ffffff', 0.52, 'lighter', 0.3, false, 0);
      }
      if (ok('fx_cannon')) {
        drawFxUnit('fx_cannon', x, y, size * 1.48, rot, evo ? '#ffd23e' : '#ffb84d', '#fff4d2', 0.95, 'source-over', 0.38, false, 0);
        return;
      }
      const r = size * 0.48;
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = evo ? '#ffd23e' : '#ffb84d'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.4;
      cx.beginPath(); cx.ellipse(0, 0, r * 1.15, r * 0.9, 0, 0, TAU); cx.fill(); cx.stroke();
      cx.fillStyle = '#fff4d2'; cx.beginPath(); cx.ellipse(-r * 0.25, -r * 0.22, r * 0.45, r * 0.24, -0.3, 0, TAU); cx.fill();
      cx.restore(); return;
    }
    if (k === 'rain') {
      if (evo && h <= 2) {
        drawFxUnit('fx_gold', x, y + 2, 76, G.t * 8, '#ff8a2e', '#ffd23e', 0.62, 'lighter', 0.3, false, 0.65);
        drawShotView(['skewer', x - Math.cos(rot) * 22, y - 22, rot, size * 1.15, 0, 1]);
        return;
      }
      if (h > 4) {
        const wk = clamp(1 - h / 260, 0.2, 1);
        cx.save(); cx.translate(x, y); cx.scale(1, 0.62);
        cx.globalAlpha = 0.24 + 0.38 * wk; cx.strokeStyle = '#ff6a1e'; cx.lineWidth = 3.4;
        cx.beginPath(); cx.arc(0, 0, 36 * (1.25 - 0.35 * wk), 0, TAU); cx.stroke();
        cx.fillStyle = 'rgba(255,110,30,0.2)'; cx.fill();
        cx.restore(); cx.globalAlpha = 1;
      }
      const dx = -Math.cos(rot) * h * 0.28, dy = -h;
      if (h > 2) drawFxUnit('fx_flame', x + dx, y + dy, size * 1.38, rot + Math.PI, '#ff6a1e', '#ffd23e', 0.8, 'lighter', 0.22, false, 0);
      drawShotView(['skewer', x + dx, y + dy, rot, size * 1.14, 0, 1]);
      return;
    }
    if (k === 'fireball') {
      const r = size * 0.54;
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.74; cx.drawImage(glow(255, 120, 25), x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      if (ok('fx_cannon')) {
        drawFxUnit('fx_cannon', x, y, size * 1.42, rot, '#ff6a1e', '#fff3a0', 0.96, 'screen', 0.25, false, 0);
        return;
      }
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = '#ff3b1e'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.2; cx.lineJoin = 'round';
      cx.beginPath(); cx.moveTo(r * 0.95, 0); cx.quadraticCurveTo(r * 0.7, r * 0.85, -r * 0.2, r * 0.72); cx.lineTo(-r * 1.45, r * 0.45); cx.lineTo(-r * 0.95, r * 0.12); cx.lineTo(-r * 1.65, 0); cx.lineTo(-r * 0.95, -r * 0.12); cx.lineTo(-r * 1.45, -r * 0.45); cx.lineTo(-r * 0.2, -r * 0.72); cx.quadraticCurveTo(r * 0.7, -r * 0.85, r * 0.95, 0); cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = '#ff9a1e'; cx.beginPath(); cx.ellipse(r * 0.05, 0, r * 0.72, r * 0.48, 0, 0, TAU); cx.fill();
      cx.fillStyle = '#fff3a0'; cx.beginPath(); cx.ellipse(r * 0.22, 0, r * 0.38, r * 0.26, 0, 0, TAU); cx.fill();
      cx.restore(); return;
    }
    if (k === 'candy') {
      const L2 = size * 0.62, H2 = size * 0.26, c1 = evo ? '#36d6ff' : '#ff5ab8', c2 = evo ? '#c6f7ff' : '#ffc6f0';
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.72;
      cx.drawImage(evo ? glow(70, 220, 255) : glow(255, 105, 205), x - L2 * 1.7, y - L2 * 1.7, L2 * 3.4, L2 * 3.4);
      cx.strokeStyle = c1; cx.lineWidth = 8.5; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(x - Math.cos(rot) * L2 * 2.25, y - Math.sin(rot) * L2 * 2.25); cx.lineTo(x, y); cx.stroke();
      cx.strokeStyle = '#ffffff'; cx.lineWidth = 3; cx.stroke();
      cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      drawFxUnit('fx_sugar', x, y, size * 0.95, rot + G.t * 8, c1, c2, 0.58, 'lighter', 0.35, false, 0);
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = c1; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3; cx.lineJoin = 'round';
      cx.beginPath(); cx.moveTo(L2, 0); cx.lineTo(L2 * 0.18, H2); cx.lineTo(-L2 * 0.85, H2 * 0.55); cx.lineTo(-L2, 0); cx.lineTo(-L2 * 0.85, -H2 * 0.55); cx.lineTo(L2 * 0.18, -H2); cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = c2; cx.beginPath(); cx.moveTo(L2 * 0.72, 0); cx.lineTo(L2 * 0.1, H2 * 0.48); cx.lineTo(-L2 * 0.55, 0); cx.lineTo(L2 * 0.1, -H2 * 0.48); cx.closePath(); cx.fill();
      cx.restore(); return;
    }
    if (k === 'skewer') {
      const L2 = size * 0.58;
      drawFxUnit('fx_flame', x + Math.cos(rot) * L2 * 0.4, y + Math.sin(rot) * L2 * 0.4, size * 1.25, rot + Math.PI, '#ff5a1e', '#ffd23e', 0.74, 'lighter', 0.22, false, 0);
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.44;
      cx.drawImage(glow(255, 120, 25), x - L2 * 1.3, y - L2 * 1.3, L2 * 2.6, L2 * 2.6);
      cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = '#ff4b1e'; cx.globalAlpha = 0.88;
      cx.beginPath(); cx.moveTo(L2 * 0.95, 0); cx.quadraticCurveTo(L2 * 0.2, L2 * 0.44, -L2 * 1.25, L2 * 0.34); cx.lineTo(-L2 * 0.88, 0); cx.lineTo(-L2 * 1.25, -L2 * 0.34); cx.quadraticCurveTo(L2 * 0.2, -L2 * 0.44, L2 * 0.95, 0); cx.closePath(); cx.fill();
      cx.fillStyle = '#ffd23e'; cx.beginPath(); cx.ellipse(-L2 * 0.05, 0, L2 * 0.68, L2 * 0.2, 0, 0, TAU); cx.fill(); cx.globalAlpha = 1;
      cx.lineCap = 'round'; cx.lineJoin = 'round';
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 8.5; cx.beginPath(); cx.moveTo(-L2 * 0.82, 0); cx.lineTo(L2 * 0.88, 0); cx.stroke();
      cx.strokeStyle = '#e3ebf5'; cx.lineWidth = 4; cx.beginPath(); cx.moveTo(-L2 * 0.82, 0); cx.lineTo(L2 * 0.88, 0); cx.stroke();
      cx.fillStyle = '#e3ebf5'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
      cx.beginPath(); cx.moveTo(L2 * 1.08, 0); cx.lineTo(L2 * 0.62, L2 * 0.22); cx.lineTo(L2 * 0.72, 0); cx.lineTo(L2 * 0.62, -L2 * 0.22); cx.closePath(); cx.fill(); cx.stroke();
      cx.beginPath(); cx.arc(-L2 * 0.92, 0, L2 * 0.14, 0, TAU); cx.stroke();
      const chunks = [[-L2 * 0.36, '#c8401f', L2 * 0.21], [0, '#ffd23e', L2 * 0.19], [L2 * 0.34, '#e06a28', L2 * 0.2]];
      for (const [cx0, cc, cr] of chunks) { cx.fillStyle = cc; cx.beginPath(); cx.ellipse(cx0, 0, cr * 0.9, cr, 0.2, 0, TAU); cx.fill(); cx.stroke(); }
      cx.restore(); return;
    }
    if (k === 'rknife') {
      const R = size * 0.56;
      drawFxUnit('fx_slash', x, y, size * 1.28, rot, evo ? '#3ee6d0' : '#8b4dff', '#e0c6ff', 0.78, 'lighter', 0.55, false, 0);
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.55;
      cx.drawImage(glow(155, 85, 255), x - R * 1.7, y - R * 1.7, R * 3.4, R * 3.4);
      cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = evo ? '#e0c6ff' : '#cfd8ea'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
      cx.beginPath(); cx.arc(0, 0, R, -1.25, 1.25); cx.arc(R * 0.42, 0, R * 0.82, 1.08, -1.08, true); cx.closePath(); cx.fill(); cx.stroke();
      cx.strokeStyle = '#8b4dff'; cx.lineWidth = 2.4;
      cx.beginPath(); cx.arc(0, 0, R * 0.86, -1.0, 1.0); cx.stroke();
      cx.restore(); return;
    }
    if (k === 'rfeather') {
      const L2 = size * 0.58;
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = '#8b4dff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.6;
      cx.beginPath(); cx.moveTo(L2, 0); cx.lineTo(-L2 * 0.3, L2 * 0.34); cx.lineTo(-L2, 0); cx.lineTo(-L2 * 0.3, -L2 * 0.34); cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = '#ead6ff'; cx.beginPath(); cx.moveTo(L2 * 0.72, 0); cx.lineTo(-L2 * 0.2, L2 * 0.14); cx.lineTo(-L2 * 0.55, 0); cx.lineTo(-L2 * 0.2, -L2 * 0.14); cx.closePath(); cx.fill();
      cx.restore(); return;
    }
    if (k === 'flock') {
      const L2 = size * 0.56;
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.lineCap = 'round'; cx.lineJoin = 'round';
      cx.globalAlpha = 0.42; cx.strokeStyle = '#8b4dff'; cx.lineWidth = 6.5;
      cx.beginPath(); cx.moveTo(-L2 * 0.55, L2 * 0.72); cx.lineTo(-L2 * 1.85, L2 * 0.24);
      cx.moveTo(-L2 * 0.55, -L2 * 0.72); cx.lineTo(-L2 * 1.85, -L2 * 0.24); cx.stroke();
      cx.globalAlpha = 0.36; cx.strokeStyle = '#3ee6d0'; cx.lineWidth = 3.2;
      cx.beginPath(); cx.moveTo(-L2 * 0.8, 0); cx.lineTo(-L2 * 2.15, 0); cx.stroke();
      cx.globalAlpha = 1;
      cx.fillStyle = '#53229e'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.4;
      cx.beginPath(); cx.moveTo(L2 * 1.12, 0); cx.lineTo(L2 * 0.12, L2 * 0.38); cx.lineTo(-L2 * 0.62, L2 * 1.02); cx.lineTo(-L2 * 0.36, L2 * 0.24); cx.lineTo(-L2 * 0.94, 0); cx.lineTo(-L2 * 0.36, -L2 * 0.24); cx.lineTo(-L2 * 0.62, -L2 * 1.02); cx.lineTo(L2 * 0.12, -L2 * 0.38); cx.closePath();
      cx.fill(); cx.stroke();
      cx.strokeStyle = '#3ee6d0'; cx.lineWidth = 2.8;
      cx.beginPath(); cx.moveTo(-L2 * 0.48, L2 * 0.84); cx.lineTo(L2 * 0.92, 0); cx.lineTo(-L2 * 0.48, -L2 * 0.84); cx.stroke();
      cx.fillStyle = '#e0c6ff'; cx.beginPath(); cx.arc(L2 * 0.42, 0, 3.2, 0, TAU); cx.fill();
      cx.restore(); return;
    }
    if (k === 'chiwave') {
      drawFxUnit('fx_slash', x, y, size * 1.48, rot, '#ffa81e', '#fff6c8', 0.9, 'lighter', 0.45, false, 0);
      const R = size * 0.68;
      cx.save(); cx.translate(x, y); cx.rotate(rot); cx.lineCap = 'round';
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 12; cx.beginPath(); cx.arc(-R * 0.38, 0, R, -1.0, 1.0); cx.stroke();
      cx.strokeStyle = '#ffa81e'; cx.lineWidth = 7.5; cx.stroke();
      cx.strokeStyle = '#fff6c8'; cx.lineWidth = 3; cx.stroke();
      cx.restore(); return;
    }
    if (k === 'cball') {
      const r = size * 0.5;
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = evo ? 0.58 : 0.44;
      cx.drawImage(glow(255, 130, 30), x - r * 2.1, y - r * 2.1, r * 4.2, r * 4.2);
      cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
      if (ok('fx_cannon')) {
        drawFxUnit('fx_cannon', x, y, size * (evo ? 1.72 : 1.5), rot, evo ? '#ffd23e' : null, '#fff3a0', 0.98, 'source-over', evo ? 0.25 : 0, false, 0);
        return;
      }
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = '#ff5a1e';
      cx.beginPath(); cx.moveTo(-r * 0.1, r * 0.68); cx.quadraticCurveTo(-r * 1.0, r * 0.52, -r * 1.85, 0); cx.quadraticCurveTo(-r * 1.0, -r * 0.52, -r * 0.1, -r * 0.68); cx.closePath(); cx.fill();
      cx.fillStyle = '#ffd23e';
      cx.beginPath(); cx.moveTo(-r * 0.15, r * 0.4); cx.lineTo(-r * 1.3, 0); cx.lineTo(-r * 0.15, -r * 0.4); cx.closePath(); cx.fill();
      const mg = cx.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.1, 0, 0, r);
      if (evo) { mg.addColorStop(0, '#ffe27a'); mg.addColorStop(0.55, '#e06224'); mg.addColorStop(1, '#7a1f0e'); }
      else { mg.addColorStop(0, '#e87438'); mg.addColorStop(0.58, '#a6381c'); mg.addColorStop(1, '#4f160b'); }
      cx.fillStyle = mg; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
      cx.beginPath(); cx.arc(0, 0, r, 0, TAU); cx.fill(); cx.stroke();
      cx.fillStyle = evo ? '#fff6c8' : '#ffd27d';
      for (const [sx0, sy0, sr] of [[-r * 0.3, -r * 0.26, r * 0.18], [r * 0.24, -r * 0.18, r * 0.11], [-r * 0.08, r * 0.3, r * 0.12]]) {
        cx.beginPath(); cx.arc(sx0, sy0, sr, 0, TAU); cx.fill();
      }
      cx.fillStyle = '#48a842';
      cx.beginPath(); cx.arc(r * 0.16, r * 0.14, r * 0.11, 0, TAU); cx.arc(-r * 0.36, r * 0.12, r * 0.09, 0, TAU); cx.fill();
      cx.restore(); return;
    }
    if (k === 'ghook') {
      const R = size * 0.5;
      drawFxUnit('fx_slash', x, y, size * 1.25, rot, '#90a8c3', '#6ef3ff', 0.68, 'lighter', 0.5, false, 0);
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = '#dce6f2'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.4; cx.lineJoin = 'round';
      cx.beginPath(); cx.moveTo(-R * 0.4, -5); cx.lineTo(R * 0.45, -5); cx.quadraticCurveTo(R * 1.15, -2, R * 0.9, R * 0.75); cx.quadraticCurveTo(R * 0.55, R * 1.2, -R * 0.05, R * 0.85); cx.lineTo(R * 0.28, R * 0.52); cx.quadraticCurveTo(R * 0.55, R * 0.62, R * 0.52, R * 0.2); cx.lineTo(-R * 0.4, 5); cx.closePath();
      cx.fill(); cx.stroke();
      cx.restore(); return;
    }
    if (k === 'twister') {
      const R = size * 0.5, c1 = evo ? '#3ee6d0' : '#7fe0ff', c2 = evo ? '#c6fff6' : '#e8fbff';
      drawFxUnit('fx_vortex', x, y, size * 1.15, rot, c1, c2, 0.52, 'source-over', 0.62, false, 0.72);
      cx.save(); cx.translate(x, y);
      for (let i = 0; i < 3; i++) {
        const fy = 8 - i * (R * 0.34), rx = R * (0.28 + i * 0.24), ry = rx * 0.46;
        cx.globalAlpha = 0.68 - i * 0.1; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 5;
        cx.beginPath(); cx.ellipse(Math.sin(rot + i) * 3, fy, rx, ry, 0, rot + i, rot + i + 4.4); cx.stroke();
        cx.strokeStyle = i === 2 ? c2 : c1; cx.lineWidth = 2.6; cx.stroke();
      }
      cx.globalAlpha = 1;
      if (ok('w_whisk')) { cx.rotate(Math.sin(rot * 0.5) * 0.25); drawSprite('w_whisk', 0, -4, Math.min(44, size * 0.46), 1); }
      cx.restore(); cx.globalAlpha = 1; return;
    }
    if (k === 'plate') {
      const r = size * 0.48;
      cx.fillStyle = 'rgba(0,0,0,0.28)'; cx.beginPath(); cx.ellipse(x, y + r * 0.48, r * 0.92, r * 0.34, 0, 0, TAU); cx.fill();
      if (ok('w_plate')) {
        cx.save(); cx.translate(x, y); cx.rotate(rot); drawSprite('w_plate', 0, 0, size, 1); cx.restore();
        return;
      }
      cx.save(); cx.translate(x, y); cx.scale(1, 0.76); cx.rotate(rot);
      cx.fillStyle = evo ? '#fff6c8' : '#f2f7ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3.2;
      cx.beginPath(); cx.arc(0, 0, r, 0, TAU); cx.fill(); cx.stroke();
      cx.strokeStyle = evo ? '#ffb400' : '#4cc9ff'; cx.lineWidth = 2.6;
      cx.beginPath(); cx.arc(0, 0, r * 0.72, 0, TAU); cx.stroke();
      cx.strokeStyle = '#ffffff'; cx.lineWidth = 2.2;
      cx.beginPath(); cx.arc(0, 0, r * 0.86, 0.2, 1.8); cx.stroke();
      cx.restore(); return;
    }
    if (k === 'tpick') {
      if (h > 4) {
        const wk = clamp(1 - h / 215, 0.2, 1);
        cx.save(); cx.translate(x, y); cx.scale(1, 0.6);
        cx.globalAlpha = 0.28 * wk; cx.fillStyle = '#140812'; cx.beginPath(); cx.arc(0, 0, 14 * wk + 4, 0, TAU); cx.fill();
        cx.restore(); cx.globalAlpha = 1;
      }
      const dx = -Math.cos(rot) * h * 0.24, dy = -h, L2 = size * 0.56;
      cx.save(); cx.translate(x + dx, y + dy - 8); cx.rotate(rot);
      if (ok('w_toothpick')) { drawSprite('w_toothpick', 0, 0, size, 1); cx.restore(); return; }
      cx.lineCap = 'round'; cx.lineJoin = 'round';
      cx.fillStyle = '#f2c785'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.8;
      cx.beginPath(); cx.moveTo(L2, 0); cx.lineTo(-L2 * 0.75, L2 * 0.14); cx.lineTo(-L2, 0); cx.lineTo(-L2 * 0.75, -L2 * 0.14); cx.closePath(); cx.fill(); cx.stroke();
      if (evo) {
        cx.fillStyle = '#6ec938'; cx.beginPath(); cx.ellipse(-L2 * 0.15, 0, L2 * 0.26, L2 * 0.22, 0, 0, TAU); cx.fill(); cx.stroke();
        cx.fillStyle = '#ff4838'; cx.beginPath(); cx.arc(-L2 * 0.05, 0, L2 * 0.09, 0, TAU); cx.fill();
      }
      cx.restore(); return;
    }
    if (k === 'icube') {
      cx.fillStyle = 'rgba(0,0,0,0.26)'; cx.beginPath(); cx.ellipse(x, y + 4, 11, 4.5, 0, 0, TAU); cx.fill();
      const r = size * 0.44;
      cx.save(); cx.translate(x, y - (h || 0)); cx.rotate(rot);
      if (ok('w_icecube')) { drawSprite('w_icecube', 0, 0, size, 1); cx.restore(); return; }
      cx.fillStyle = evo ? '#5fd8ff' : '#9cf2ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
      roundPath(-r, -r, r * 2, r * 2, r * 0.34); cx.fill(); cx.stroke();
      cx.fillStyle = '#e8fcff';
      roundPath(-r * 0.66, -r * 0.66, r * 0.85, r * 0.62, r * 0.2); cx.fill();
      cx.restore(); return;
    }
    if (k === 'drone') {
      const r = size * 0.42;
      cx.fillStyle = 'rgba(0,0,0,0.25)'; cx.beginPath(); cx.ellipse(x, y + 26, r * 0.85, r * 0.32, 0, 0, TAU); cx.fill();
      cx.save(); cx.translate(x, y);
      if (ok('w_drone')) { drawSprite('w_drone', 0, 0, size, 1); cx.restore(); return; }
      cx.strokeStyle = '#1a0b16'; cx.lineWidth = 4.5; cx.lineCap = 'round';
      cx.beginPath(); cx.moveTo(-r, -r * 0.55); cx.lineTo(r, r * 0.55); cx.moveTo(r, -r * 0.55); cx.lineTo(-r, r * 0.55); cx.stroke();
      cx.strokeStyle = '#9fb3c8'; cx.lineWidth = 2.2; cx.stroke();
      for (const [rx0, ry0] of [[-r, -r * 0.55], [r, -r * 0.55], [-r, r * 0.55], [r, r * 0.55]]) {
        cx.globalAlpha = 0.55; cx.fillStyle = '#bff6ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 1.8;
        cx.beginPath(); cx.ellipse(rx0, ry0, r * 0.44, r * 0.22, rot, 0, TAU); cx.fill(); cx.stroke();
      }
      cx.globalAlpha = 1;
      cx.fillStyle = evo ? '#ffd23e' : '#ff7a2e'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.8;
      roundPath(-r * 0.52, -r * 0.44, r * 1.04, r * 0.88, 5); cx.fill(); cx.stroke();
      cx.fillStyle = '#6ef3ff'; cx.beginPath(); cx.arc(0, 0, r * 0.22, 0, TAU); cx.fill(); cx.stroke();
      cx.restore(); return;
    }
    if (k === 'dshot') {
      const L2 = size * 0.52;
      cx.save(); cx.translate(x, y); cx.rotate(rot);
      cx.fillStyle = evo ? '#ffd23e' : '#6ef3ff'; cx.strokeStyle = '#1a0b16'; cx.lineWidth = 2.4;
      roundPath(-L2, -L2 * 0.42, L2 * 2, L2 * 0.84, L2 * 0.42); cx.fill(); cx.stroke();
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(L2 * 0.3, 0, L2 * 0.22, 0, TAU); cx.fill();
      cx.restore(); return;
    }
    if (evo) { cx.globalCompositeOperation = 'lighter'; const gl = glow(255, 190, 40), r = size * 0.9; cx.drawImage(gl, x - r, y - (h || 0) - r, r * 2, r * 2); cx.globalCompositeOperation = 'source-over'; }
    if (k === 'pepper') { cx.fillStyle = 'rgba(0,0,0,0.3)'; cx.beginPath(); cx.ellipse(x, y, 12, 5, 0, 0, TAU); cx.fill(); }
    cx.save(); cx.translate(x, y - (h || 0)); cx.rotate(rot); drawSprite(SHOTSPR[k], 0, 0, size, 1); cx.restore();
    if (k === 'pan' && !(G.paused && !G.net) && rnd() < 0.5) part(x, y, 0, 0, 0.25, '#ff8a1e', 6, 1);
  }
  const CH = 400;
  function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function drawPropFallback(st, t, x, y, h) {
    const c1 = (st && st.tint) || '#4a3d8c', c2 = (st && st.bg) || '#2b2f6b', L2 = (st && st.light) || [255, 190, 90];
    cx.save(); cx.translate(x, y);
    cx.fillStyle = 'rgba(0,0,0,0.34)'; cx.beginPath(); cx.ellipse(0, 2, h * 0.34, h * 0.13, 0, 0, TAU); cx.fill();
    cx.strokeStyle = '#1a0b16'; cx.lineWidth = 3;
    if (t === 5) { // lantern post
      cx.fillStyle = c2; roundPath(-5, -h * 0.82, 10, h * 0.84, 4); cx.fill(); cx.stroke();
      cx.fillStyle = `rgb(${L2[0]},${L2[1]},${L2[2]})`; roundPath(-11, -h * 0.94, 22, 20, 6); cx.fill(); cx.stroke();
    } else if (t % 2 === 0) { // crate / table
      const w = h * 0.56, bh = h * 0.42;
      cx.fillStyle = c2; roundPath(-w / 2, -bh, w, bh, 7); cx.fill(); cx.stroke();
      cx.globalAlpha = 0.45; cx.fillStyle = c1; roundPath(-w / 2 + 4, -bh + 4, w - 8, bh * 0.4, 4); cx.fill();
    } else { // barrel / stone / bush
      cx.fillStyle = c2; cx.beginPath(); cx.ellipse(0, -h * 0.24, h * 0.3, h * 0.26, 0, 0, TAU); cx.fill(); cx.stroke();
      cx.globalAlpha = 0.4; cx.fillStyle = c1; cx.beginPath(); cx.ellipse(-h * 0.07, -h * 0.32, h * 0.16, h * 0.1, -0.3, 0, TAU); cx.fill();
    }
    cx.restore(); cx.globalAlpha = 1;
  }
  function drawProps(camX, camY, vw, vh, lights) {
    const i0 = Math.floor((camX - 200) / CH), i1 = Math.floor((camX + vw + 200) / CH), j0 = Math.floor((camY - 200) / CH), j1 = Math.floor((camY + vh + 200) / CH);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const h = hash(i, j); if (Math.abs(i) + Math.abs(j) === 0) continue;
      const n = h < 0.45 ? 1 : h < 0.85 ? 2 : 3;
      for (let q = 0; q < n; q++) {
        const hx = hash(i * 7 + q, j * 13 - q), hy = hash(i * 31 - q, j * 3 + q), x = i * CH + 60 + hx * (CH - 120), y = j * CH + 60 + hy * (CH - 120), t = Math.floor(hash(i + q * 5, j - 9) * 6);
        const pk = G.stage.props + t, ph = [110, 110, 70, 80, 70, 110][t];
        if (!lights) { if (ok(pk)) drawSprite(pk, x, y, ph, hx < 0.5 ? 1 : -1, false, false, true); else drawPropFallback(G.stage, t, x, y, ph); }
        else if (t !== 2 && t !== 3) { const L2 = G.stage.light; cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.3; cx.drawImage(glow(L2[0], L2[1], L2[2]), x - 160, y - 190, 320, 320); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; }
      }
    }
  }

  // ================= HUD / DOM =================
  const show = (s) => $(s).classList.add('on'), hide = (s) => $(s).classList.remove('on');
  function hud(dt) {
    G.hudT -= dt; if (G.hudT > 0) return; G.hudT = 0.05;
    $('#xpfill').style.width = `${(G.guest ? G.xpk : G.xp / G.need) * 100}%`; $('#lv').textContent = `LV ${G.lvl}`;
    { const P = G.p, k = clamp(P.hp / P.st.hp, 0, 1); $('#hpfill').style.width = `${k * 100}%`; $('#hptxt').textContent = `${clamp(Math.ceil(P.hp - 0.01), 0, Math.round(P.st.hp))} / ${Math.round(P.st.hp)}`; $('#hpbar').classList.toggle('low', k < 0.3);
      const hc = $('#hudchef');
      if (hc) {
        const ch = chefOf(P.chef), rar = chefRarity(ch), stN = pStars(P), hck = `${ch.id}:${stN}:${rar.id}`;
        if (G.hudChefKey !== hck) {
          G.hudChefKey = hck;
          hc.style.setProperty('--rc', rar.col);
          hc.className = `hudchef rar-${rar.id}`;
          hc.innerHTML = `<span class="hcnm">${esc(ch.name)}</span><span class="hcst">${window.MC_ICON ? MC_ICON('star') : ''}<b>${stN}</b></span>`;
        }
      }
      const ub = $('#ultbar');
      if (ub) {
        const ch = chefOf(P.chef), u = ch.ult, uAct = P.ultT > 0 || !!P.ultKind, uk = uAct ? (P.ultMax > 0 ? clamp(P.ultT / P.ultMax, 0.15, 1) : 1) : clamp((P.ult || 0) / 100, 0, 1);
        if (G.hudUltChef !== ch.id) { G.hudUltChef = ch.id; ub.style.setProperty('--uc', ch.color || '#ffd23e'); const uic = $('#ultic'); if (uic) uic.innerHTML = iconHTML((u && u.icon) || 'svg:bolt'); }
        $('#ultfill').style.width = `${uk * 100}%`;
        $('#ulttxt').textContent = uAct ? 'ULT ACTIVE!' : uk >= 0.995 ? 'ULT READY!' : `ULT ${Math.floor(uk * 100)}%`;
        ub.classList.toggle('ready', !uAct && uk >= 0.995);
        ub.classList.toggle('act', uAct);
      }
    }
    $('#time').textContent = fmtT(G.t); $('#kills').textContent = fmtN(G.kills); $('#coins').textContent = fmtN(G.coins);
    const b = G.guest ? (G.boss && G.boss.alive ? G.boss : null) : activeBoss(); $('#bossbar').classList.toggle('on', !!b);
    if (b) {
      $('#bossname').textContent = G.guest ? b.name : b.d.name;
      const k = clamp(G.guest ? (b.maxhp > 0 ? b.hp / b.maxhp : b.k) : b.hp / b.maxhp, 0, 1);
      $('#bossfill').style.width = `${k * 100}%`;
      const lagEl = $('#bosslag');
      if (lagEl) {
        if (G.hudBossId !== b.id) { G.hudBossId = b.id; lagEl.style.transition = 'none'; lagEl.style.width = `${k * 100}%`; }
        else { lagEl.style.transition = ''; lagEl.style.width = `${k * 100}%`; }
      }
      const hpEl = $('#bosshp');
      if (hpEl) hpEl.textContent = (G.guest ? b.maxhp > 0 : true) ? fmtHpPair(b.hp, b.maxhp) : `${Math.round(k * 100)}%`;
      $('#bossbar').classList.toggle('hit', (b.flash || 0) > 0);
    } else G.hudBossId = null;
    { const stIc = window.MC_ICON ? MC_ICON('star') : '';
      $('#team').innerHTML = G.n > 1 ? G.players.map((P) => `<div class="tm ${P.down ? 'dn' : ''}" style="--pc:${P.col}"><span>${esc(P.name)} <em class="tms">${stIc}${pStars(P)}</em>${P.down ? ' ✖' : ''}</span><i style="width:${clamp(P.hp / P.st.hp, 0, 1) * 100}%"></i></div>`).join('') : ''; }
    if (Q.has('fps')) $('#fps').textContent = `${fps.toFixed(0)} fps · ${G.en.length} foes · ${ROLE}`;
  }
  function renderLoadout() {
    const P = G.p; $('#loadout').innerHTML = P.ws.map((w) => `<div class="slot ${w.evo ? 'evolved' : ''}">${iconHTML(D.WEAPONS[w.id].icon)}<b>${w.evo ? '★' : w.lv}</b></div>`).join('') + '<i></i>' + Object.entries(P.ps).map(([id, lv]) => `<div class="slot s2">${iconHTML(D.PASSIVES[id].icon)}<b>${lv}</b></div>`).join('');
  }
  function renderLoadoutGuest(me) {
    const ws = me.wsS ? me.wsS.split(',').map((s) => s.split(':')) : [], ps = me.psS ? me.psS.split(',').map((s) => s.split(':')) : [];
    $('#loadout').innerHTML = ws.filter(([id]) => D.WEAPONS[id]).map(([id, lv]) => `<div class="slot ${/\*/.test(lv) ? 'evolved' : ''}">${iconHTML(D.WEAPONS[id].icon)}<b>${/\*/.test(lv) ? '★' : esc(lv)}</b></div>`).join('') + '<i></i>' + ps.filter(([id]) => D.PASSIVES[id]).map(([id, lv]) => `<div class="slot s2">${iconHTML(D.PASSIVES[id].icon)}<b>${esc(lv)}</b></div>`).join('');
  }
  function renderPauseChef() {
    const el = $('#pchef'); if (!el || !G || !G.p) return;
    const c = chefOf(G.p.chef), rar = chefRarity(c), stN = pStars(G.p), sk = c.skill, at = c.attack, ul = c.ult, tals = c.talents || [];
    const hPow = Math.round((heroPowerMul(G.p, false) - 1) * 100);
    el.style.setProperty('--cc', c.color); el.style.setProperty('--rc', rar.col);
    const talHtml = tals.length ? `<div class="ptals">${tals.map((t) => {
      const lv = tlOf(G.p, t.id), desc = t.lv[Math.max(0, Math.min(t.lv.length - 1, lv ? lv - 1 : 0))];
      return `<div class="ptal ${lv ? 'on' : ''}"><div class="pth">${iconHTML(t.icon)}<span>${esc(t.name)}</span><span class="ptp">${[1, 2, 3].map((k) => `<i class="${k <= lv ? 'f' : ''}"></i>`).join('')}</span></div><div class="ptd">${esc(desc)}</div></div>`;
    }).join('')}</div>` : '';
    el.innerHTML = `<div class="pctop"><div class="pcpic">${chefPicHTML(c)}</div><div class="pcbody"><div class="pchd"><b>${esc(c.name)}</b><span class="pcrar" style="--rc:${rar.col}">${esc(rar.name)}</span>${starPipsHTML(stN)}<span>${esc(c.title)} · ${esc(c.perk)}${hPow > 0 ? ` · +${hPow}% Skill/Ult` : ''}</span></div>${sk ? `<div class="pcrow">${iconHTML(sk.icon)}<div><b>${esc(sk.name)}:</b> ${esc(sk.desc)}</div></div>` : ''}${at ? `<div class="pcrow pca">${iconHTML(at.icon)}<div><b>${esc(at.name)} (${at.cd}s):</b> ${esc(at.desc)}</div></div>` : ''}${ul ? `<div class="pcrow pcu">${iconHTML(ul.icon)}<div><b>ULT · ${esc(ul.name)}:</b> ${esc(ul.desc)}</div></div>` : ''}</div></div>${talHtml}`;
  }
  function togglePause(force) {
    if (!G || G.over) return;
    if (G.net) { // co-op: the game keeps running, only the menu opens
      if ($('#pause').classList.contains('on') && force !== true) { hide('#pause'); return; }
      show('#pause'); soundLabel(); flashLabel(); renderPauseChef(); $('#pstats').innerHTML = '<div style="grid-column:1/-1;justify-content:center">The game keeps running in co-op!</div>'; return;
    }
    if (G.paused && G.paused !== 'pause') return;
    if (G.paused === 'pause' && force !== true) { G.paused = false; hide('#pause'); startGameplay(); return; }
    G.paused = 'pause'; show('#pause'); soundLabel(); flashLabel(); renderPauseChef(); if (PORTAL) PORTAL.gameplayStop();
    const st = G.p.st, sk = chefOf(G.p.chef).skill;
    const rm = (G.p.rushT > 0 && sk && sk.speed ? 1 + sk.speed : 1) * (G.p.chef === 'rico' && G.p.ultT > 0 ? 1.45 : 1) * (G.p.veilT > 0 ? 1.38 : 1) * (G.p.surgeSpdT > 0 ? 1.22 : 1) * (G.p.brothSpdT > 0 ? 1.22 : 1);
    const hpStr = (G.p.shield || 0) >= 1 ? `${Math.round(st.hp)} (+${Math.round(G.p.shield)})` : Math.round(st.hp);
    const dmgStr = G.p.chef === 'blaze' && (G.p.heat || 0) > 0.05 ? `${Math.round(st.dmg * 100)}% (🔥×${blazeHeatMul(G.p).toFixed(2)})` : `${Math.round(st.dmg * chefDmgMult(G.p) * 100)}%`;
    $('#pstats').innerHTML = [['Damage', dmgStr], ['Max HP', hpStr], ['Speed', `${Math.round((st.speed * rm) / 1.7)}%`], ['Luck', `+${Math.round(st.luck * 100)}%`], ['Armor', st.armor + hearthArmor(G.p)], ['Pickup', `${Math.round(st.magnet / 0.8)}%`]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  }
  $('#pausebtn').onclick = () => { AU.play('click'); togglePause(); };
  const soundLabel = () => { $('#psound').textContent = S.sfx !== false ? '🔊 Sound: ON' : '🔇 Sound: OFF'; $('#psound').classList.toggle('off', S.sfx === false); };
  const musicLabel = () => { $('#pmusic').textContent = S.music !== false ? '🎵 Music: ON' : '🎵 Music: OFF'; $('#pmusic').classList.toggle('off', S.music === false); };
  $('#pmusic').onclick = () => { S.music = S.music === false; save(); AU.setMusic(S.music); musicLabel(); };
  AU.setMusic(S.music !== false); musicLabel();
  $('#psound').onclick = () => { S.sfx = S.sfx === false; if (!S.sound) { S.sound = true; AU.setOn(true); $('#sound').textContent = '🔊'; } save(); AU.setSfx(S.sfx); soundLabel(); };
  const flashLabel = () => {
    const button = $('#preduceflash'), reduced = reducedFlash();
    button.setAttribute('aria-pressed', String(reduced));
    button.textContent = 'Reduce flashing: ' + (reduced ? 'On' : 'Off');
  };
  $('#preduceflash').onclick = () => { S.reduceFlash = !reducedFlash(); save(); flashLabel(); };
  $('#pfull').onclick = async () => {
    if (isCrazyGames()) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch (e) { /* not allowed here */ }
  };
  const updateFullscreen = () => { $('#pfull').style.display = isCrazyGames() || !document.documentElement.requestFullscreen ? 'none' : ''; };
  updateFullscreen();
  $('#resume').onclick = () => { AU.play('click'); togglePause(); };
  $('#quit').onclick = () => { hide('#pause'); if (ROLE === 'guest') { leaveRoom(); toMenu('You left the game'); } else endRun(false, true); };
  let pageFocused = true;
  const pageActive = () => !document.hidden && pageFocused;
  function pauseForInactivePage() {
    if (!pageActive() && G && !G.paused && !G.over && !BOT && !G.net) togglePause(true);
  }
  function startGameplay() {
    pauseForInactivePage();
    if (G && !G.paused && !G.over) PORTAL?.gameplayStart();
  }
  function updatePageActivity() {
    releaseAll();
    pauseForInactivePage();
    if (pageActive() && (!G || G.over || G.paused)) PORTAL?.gameplayStop();
    PORTAL?.setPageActive?.(pageActive());
  }
  document.addEventListener('visibilitychange', () => {
    if (AU.suspend) { if (document.hidden) AU.suspend('hidden'); else AU.unsuspend('hidden'); }
    updatePageActivity();
  });
  addEventListener('blur', () => { pageFocused = false; updatePageActivity(); });
  addEventListener('focus', () => { pageFocused = true; updatePageActivity(); });

  function endRun(win, quit) {
    if (!G || G.over) return; G.over = true; G.paused = 'end';
    win = win || !!G.won; // endless: beating the final boss already counts as a win
    const db = G.dmgBy || { sig: 0, ult: 0, wpn: 0 };
    const dmgBy = { sig: Math.round(db.sig || 0), ult: Math.round(db.ult || 0), wpn: Math.round(db.wpn || 0) };
    const res = { t: 'end', win, quit: !!quit, wkBy: G.wkBy || {}, dmgBy, by: G.p.lastHit || '', byId: Object.fromEntries(G.players.map((P) => [P.id, P.lastHit || ''])), T: G.t, L: G.lvl, K: G.kills, C: G.coins, n: G.n, si: G.si, ch: G.chests || 0, bk: G.bossKills || 0, en: !!G.endless };
    if (ROLE === 'host') NET.broadcast(res);
    showResult(res);
  }
  // ---------- daily quests ----------
  function today() { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
  function quests() {
    const current = S.quest?.day === today() ? S.quest.list : [];
    if (current.length < 3) {
      let h = 0; for (const c of today()) h = (h * 31 + c.charCodeAt(0)) >>> 0; // same three quests for everyone on the same day
      const pool = D.QUESTS.slice(), list = [];
      const tier = Math.min(2, Math.floor(S.wins / 2));
      for (let i = 0; i < 3; i++) { const q = pool.splice((h >>> (i * 3)) % pool.length, 1)[0]; list.push({ id: q.id, goal: q.goal[tier], prog: 0, done: false }); }
      const hard = [{ id: 'kills', goal: 6000 + 2000 * tier }, { id: 'chests', goal: 10 + 4 * tier }, { id: 'bosses', goal: 8 + 3 * tier }].map((x, j, all) => all[(j + h) % 3]).find((x) => !list.slice(0, 2).some((q) => q.id === x.id)) || { id: 'kills', goal: 8000 }; // one big quest that takes several runs
      list[2] = { ...hard, prog: 0, done: false, hard: true };
      const repaired = current.concat(list.filter((entry) => !current.some((saved) => saved.id === entry.id)));
      S.quest = { day: today(), list: repaired.slice(0, 3) }; save();
    }
    return S.quest.list;
  }
  function questText(q) { const d = D.QUESTS.find((x) => x.id === q.id); return d ? d.text(q.goal) : q.id; }
  function questReward(q) { const d = D.QUESTS.find((x) => x.id === q.id); return (d ? d.reward : 200) * (q.hard ? 2 : 1); }
  function questProgress(r) { // returns coins earned from quests finished in this run
    let got = 0; const done = [];
    for (const q of quests()) {
      if (q.done) continue;
      const add = { kills: r.K, chests: r.ch, bosses: r.bk, win: r.win ? 1 : 0 }[q.id];
      if (add !== undefined) q.prog += add; else q.prog = Math.max(q.prog, q.id === 'survive' ? Math.floor(r.T) : q.id === 'level' ? r.L : 0);
      if (q.prog >= q.goal) { q.done = true; got += questReward(q); done.push(questText(q)); }
    }
    return { got, done };
  }
  function dailyStreak() { // come back every day: 100, 200 … 700 coins
    if (BOT) return; const t = today(), d = new Date(); d.setDate(d.getDate() - 1); const y = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    const st = S.streak && typeof S.streak === 'object' ? S.streak : { last: '', n: 0 }; if (st.last === t) return;
    st.n = st.last === y ? Math.min(7, st.n + 1) : 1; st.last = t; S.streak = st; const gift = 100 * st.n; S.coins += gift;
    st.gift = gift; st.doubled = false; save(); setTimeout(() => toast(`Daily bonus · day ${st.n}: +${gift} coins!`), 600); AU.play('coin');
  }
  const canWatchAd = () => !!PORTAL?.hasAds && !PORTAL.isAdBlocked;
  document.addEventListener('click', async (e) => {
    const button = e.target.closest('#dbl'), streak = S.streak;
    if (!button || button.disabled || !streak || streak.doubled || !canWatchAd()) return;
    button.disabled = true;
    if (await PORTAL.rewarded() && S.streak === streak && !streak.doubled) {
      streak.doubled = true; S.coins += streak.gift; save(); toast(`+${streak.gift} coins!`); AU.play('coin'); $('#tcoins').textContent = fmtN(S.coins);
    }
    renderQuests();
  });
  function renderQuests() {
    const box = $('#questbox'); if (!box) return; const sn = S.streak && S.streak.n ? S.streak.n : 0;
    const canDouble = S.streak && S.streak.last === today() && !S.streak.doubled && S.streak.gift && canWatchAd();
    box.innerHTML = `<div class="qh"><span>DAILY QUESTS${sn ? ` · 🔥 Day ${sn}` : ''}</span><button type="button" class="qclose" aria-label="Close">✖</button></div>${canDouble ? `<button class="btn ad dbl" id="dbl">🎬 Double today's bonus (+${S.streak.gift})</button>` : ''}` + quests().map((q) => `<div class="q ${q.done ? 'done' : ''}"><div class="qt">${esc(questText(q))}</div><div class="qp"><i style="width:${clamp(q.prog / q.goal, 0, 1) * 100}%"></i></div><div class="qr">${q.done ? '✅' : `${iconHTML('coin', '🪙')} ${questReward(q)}`}</div></div>`).join('');
    const btn = $('#questbtn'); if (btn) { btn.textContent = '📋'; btn.title = `Daily Quests ${quests().filter((q) => q.done).length}/3`; btn.classList.toggle('dot', quests().some((q) => !q.done)); }
  }
  function showResult(r) {
    G.over = true; releaseAll(); clearHints(); AU.music(false); if (AU.heartbeat) AU.heartbeat(false); AU.play(r.win ? 'win' : 'lose'); if (PORTAL) PORTAL.gameplayStop();
    const st = D.STAGES[r.si | 0] || D.STAGES[0], n = r.n || 1, share = n > 1 && !r.win ? 0.7 : 1; // co-op: a win keeps the full team loot
    const myChefId = (G && G.p && G.p.chef) || S.chef;
    const greed = 1 + (myChefId === 'marco' ? 0.25 : 0) + 0.05 * lvx(S.shop, 'greed'), mult = greed * st.coin * (r.win ? 1.2 : 1), bonus = Math.floor(r.K / 5), surv = Math.floor(Math.min(r.T, 600));
    let earned = Math.round((r.C + bonus + surv) * share * mult * 0.68);
    const gift = !S.gift && !r.win && !r.quit ? 500 : 0; if (gift) S.gift = true;
    let qs; try { qs = questProgress(r); } catch (e) { S.quest = null; qs = questProgress(r); } // a damaged quest save must never block the results screen
    const prevBest = S.bestBy[st.id] || 0, newBest = !r.win && r.T > prevBest + 1 && prevBest > 0;
    const unlBefore = unlockedList(S); const myWk = G.guest ? ((r.wkBy || {})[myNetId] || {}) : (G.wk || {}); for (const [k, v] of Object.entries(myWk)) if (D.WEAPONS[k] && Number.isFinite(+v)) S.wk[k] = (S.wk[k] || 0) + Math.min(+v, 20000); S.bestLvl = Math.max(S.bestLvl || 0, r.L); S.bossesTotal = (S.bossesTotal || 0) + (r.bk || 0);
    S.best = Math.max(S.best, Math.min(r.T, D.RUN_TIME)); S.bestBy[st.id] = Math.max(S.bestBy[st.id] || 0, Math.min(r.T, D.RUN_TIME)); S.kills += r.K;
    if (r.en) S.bestEndless[st.id] = Math.max(S.bestEndless[st.id] || 0, r.T);
    let unlocked = null;
    if (ROLE !== 'guest' && (r.n || 1) === 1) { S.loseStreak = S.loseStreak && typeof S.loseStreak === 'object' ? S.loseStreak : {}; const ls = Math.max(0, num(S.loseStreak[st.id], 0) | 0); S.loseStreak[st.id] = r.win ? 0 : r.T >= 60 && !r.quit ? Math.min(9, ls + 1) : ls; }
    if (r.win) { S.wins++; if (!S.cleared.includes(st.id)) { S.cleared.push(st.id); const nx = D.STAGES[(r.si | 0) + 1]; if (nx) unlocked = nx; } }
    // coins are banked right away, so closing the tab or a new co-op round can never lose them
    S.played = true; S.coins += earned + gift + qs.got; if (unlocked && ROLE !== 'guest') S.stage = (r.si | 0) + 1; save();
    const el = $('#result'), tt = el.querySelector('.ttl');
    tt.textContent = r.win ? (r.en ? 'ENDLESS OVER!' : 'VICTORY!') : r.quit ? 'RUN ENDED' : (n > 1 ? 'TEAM KNOCKED OUT!' : 'KNOCKED OUT!'); tt.className = 'ttl ' + (r.win ? 'win' : 'lose');
    const newW = unlockedList(S).filter((id) => !unlBefore.includes(id));
    const newChefs = r.win ? D.CHEFS.filter((c) => c.req === st.id && !S.chefs.includes(c.id)) : [];
    if (newChefs.length) { for (const nc of newChefs) S.chefs.push(nc.id); save(); }
    const maleChefs = ['rico', 'bruno', 'omar', 'kenji', 'blaze', 'viktor', 'zhao', 'volt', 'marco'];
    const newChefMsg = newChefs.length === 1 ? `<b class="unl">NEW CHEF JOINED: ${esc(newChefs[0].name)}! Pick ${maleChefs.includes(newChefs[0].id) ? 'him' : 'her'} on the menu.</b>` : newChefs.length > 1 ? `<b class="unl">NEW CHEFS JOINED: ${newChefs.map((c) => esc(c.name)).join(' & ')}! Pick them on the menu.</b>` : '';
    const extra = [unlocked ? `<b class="unl">NEW STAGE UNLOCKED: ${esc(unlocked.name)}!</b>` : '', newW.length ? `<div class="neww"><div class="nwt">🔓 ${newW.length > 1 ? `${newW.length} NEW WEAPONS` : 'NEW WEAPON'} UNLOCKED</div><div class="nwr">${newW.slice(0, 3).map((id) => `<div class="nwc">${iconHTML(D.WEAPONS[id].icon)}<span>${esc(D.WEAPONS[id].name)}</span></div>`).join('')}${newW.length > 3 ? `<div class="nwc more">+${newW.length - 3}</div>` : ''}</div></div>` : '', newChefMsg, r.win && !r.en && S.cleared.includes(st.id) ? `<div>${window.MC_ICON ? MC_ICON('loop') : ''} Endless mode is open for this stage!</div>` : '', gift ? '<div class="unl">Welcome gift: +500 coins! Spend them in the Kitchen.</div>' : '', qs.done.length ? `<div class="qdone">${qs.done.map((q) => `<div>✅ ${esc(q)}</div>`).join('')}<b>+${fmtN(qs.got)} quest coins</b></div>` : ''].filter(Boolean).join('');
    const qLeft = quests().filter((q) => !q.done).map((q) => `${esc(questText(q))}: ${fmtN(Math.min(q.prog, q.goal))}/${fmtN(q.goal)}`);
    const extra2 = [newBest ? `<b class="unl">NEW BEST TIME: ${fmtT(r.T)}!</b>` : '', !r.win && !r.quit && (r.byId && myNetId ? r.byId[myNetId] : r.by) ? `<div>Knocked out by: <b>${esc(r.byId && myNetId ? r.byId[myNetId] : r.by)}</b></div>` : '', qLeft.length ? `<div class="qleft">📋 ${qLeft.join(' · ')}</div>` : ''].filter(Boolean).join('');
    el.querySelector('.sub').innerHTML = (extra + extra2) || (r.win ? `${esc(st.name)} is safe… for tonight.` : 'The snacks got you. Upgrade in the Kitchen and try again!');
    el.querySelector('.rows').innerHTML = [['Stage', st.name + (r.en ? ' (Endless)' : '')], ['Time', fmtT(r.T)], ['Level', r.L], ['Snacks smashed', fmtN(r.K)], ['Coins picked up', fmtN(r.C)], ['Kill + survival bonus', '+' + fmtN(bonus + surv)], ['Multiplier', `× ${mult.toFixed(1)}${n > 1 ? ' · co-op: full team loot' : ''}`]].map(([a, b]) => `<div><span>${a}</span><b>${esc(b)}</b></div>`).join('');
    { const tot = earned + gift + qs.got, earnEl = el.querySelector('.earn'); let k = 0; earnEl.innerHTML = `${iconHTML('coin', '🪙')} +<span>0</span>`; const sp = earnEl.querySelector('span'), t0 = performance.now();
      const tick = () => { const f = Math.min(1, (performance.now() - t0) / 900); sp.textContent = fmtN(tot * (1 - Math.pow(1 - f, 3))); if (f < 1) requestAnimationFrame(tick); else if (k++ === 0) AU.play('coin'); }; requestAnimationFrame(tick); }
    el.dataset.earn = earned; const x2 = el.querySelector('.x2'); x2.disabled = false;
    x2.hidden = !canWatchAd();
    el.querySelector('.ok').disabled = el.querySelector('.kitchen').disabled = false;
    el.querySelector('.kitchen').style.display = r.win && !unlocked ? 'none' : ''; el.querySelector('.kitchen').textContent = r.win && unlocked ? `▶ Next: ${unlocked.name}` : '🍳 Upgrade in Kitchen'; el.querySelector('.kitchen').classList.toggle('big', !!(r.win && unlocked)); el.querySelector('.kitchen').classList.toggle('b2', !(r.win && unlocked)); el.dataset.next = r.win && unlocked && ROLE !== 'guest' ? '1' : ''; { const kb = el.querySelector('.kitchen'), back = !r.win && (r.si | 0) > 0 && ROLE === 'solo' && r.T < 150; el.dataset.back = back ? '1' : ''; if (back) { kb.innerHTML = (window.MC_ICON ? MC_ICON('back') : '') + 'Back to Night Market'; kb.classList.add('b2'); } }
    const cf = el.querySelector('.confetti'); cf.innerHTML = r.win ? Array.from({ length: 46 }, (_, i) => `<i style="left:${(rnd() * 100).toFixed(1)}%;width:${6 + rnd() * 8 | 0}px;height:${10 + rnd() * 10 | 0}px;animation-duration:${(2 + rnd() * 2).toFixed(2)}s;animation-delay:${(rnd() * 2.5).toFixed(2)}s;--r0:${rnd() * 360 | 0}deg;--sx:${((rnd() - 0.5) * 160) | 0}px;background:${['#ffd23e', '#ff5a8a', '#4cc9ff', '#7dff6a', '#ff8a2e'][i % 5]}"></i>`).join('') : '';
    const myChef = (D.CHEFS.find((c) => c.id === (G.p && G.p.chef)) || D.CHEFS[0]), chefImg = ART[myChef.id === 'rico' && ART[r.win ? 'ricowin' : 'ricolose'] ? (r.win ? 'ricowin' : 'ricolose') : myChef.sprite];     let ch = el.querySelector('.winchef'); if (!ch) { ch = document.createElement('div'); ch.className = 'winchef'; el.querySelector('.panel').prepend(ch); } ch.innerHTML = chefImg ? `<img src="${chefImg}" alt="">` : chefPicHTML(myChef); ch.classList.toggle('lose', !r.win); ch.style.display = r.win || ART.ricolose || !chefImg ? '' : 'none';
    el.querySelector('.ok').classList.add('reward');
    hide('#hud'); hide('#lvup'); hide('#chest'); hide('#wait'); hide('#pause'); hide('#reviveask'); show('#result'); lockTap();
    const outDmg = r.dmgBy || (G && G.dmgBy ? { sig: Math.round(G.dmgBy.sig || 0), ult: Math.round(G.dmgBy.ult || 0), wpn: Math.round(G.dmgBy.wpn || 0) } : { sig: 0, ult: 0, wpn: 0 });
    if (BOT && window.__botDone) window.__botDone({ win: r.win, t: r.T, lvl: r.L, kills: r.K, coins: r.C, role: ROLE, n, stage: st.id, earned: earned + gift + qs.got, dmgBy: outDmg });
  }
  async function claim(mult, noAd) {
    if (tapLocked()) return;
    const el = $('#result'), extra = (+el.dataset.earn || 0) * (mult - 1); el.dataset.earn = 0;
    if (extra > 0) { S.coins += extra; toast(`+${fmtN(extra)} bonus coins!`); }
    save(); AU.play('coin'); hide('#result');
    G = null;
    const inRoom = coOpEnabled() && NET.mode !== 'off';
    if (canWatchAd() && mult === 1 && !noAd && !inRoom && PORTAL.name !== 'poki') await PORTAL.midgame();
    if (inRoom) { ROLE = NET.mode; if (ROLE === 'host') { lobby = lobby.filter((p) => p.id === 'host' || NET.peers.includes(p.id)); NET.broadcast({ t: 'lobby', players: lobbyPublic() }); } openLobby(); }
    else { ROLE = 'solo'; menu(); }
  }
  $('#result .ok').onclick = () => claim(1);
  // rewarded ad through src/portal.js (only shown when a portal SDK with ads is present)
  $('#result .x2').onclick = async (e) => {
    if (tapLocked() || e.currentTarget.disabled || !canWatchAd()) return;
    e.currentTarget.disabled = $('#result .ok').disabled = $('#result .kitchen').disabled = true;
    claim(await PORTAL.rewarded() ? 2 : 1, true);
  };
  $('#result .kitchen').onclick = () => { const nx = $('#result').dataset.next, bk = $('#result').dataset.back, resultSave = S; claim(1).then(() => { if (ROLE !== 'solo') return; if (bk && S === resultSave) { S.stage = 0; S.comeback = 1; save(); openStages(); return; } if (nx || bk) { openStages(); } else { renderShop(); show('#shop'); } }); };

  // ================= menus =================
  let previewChefId = null;
  function renderChefInfo(c) {
    const box = $('#chefinfo'); if (!box || !c) return;
    const own = S.chefs.includes(c.id), sk = c.skill, at = c.attack, ul = c.ult;
    const rar = chefRarity(c), stN = starOf(S.stars, c.id), mxS = D.MAX_STARS || 5;
    const idx = D.CHEFS.indexOf(c), cntTxt = idx >= 0 ? `${idx + 1} / ${D.CHEFS.length}` : `${D.CHEFS.length} Chefs`;
    box.style.setProperty('--cc', c.color); box.style.setProperty('--rc', rar.col);
    const sigB = Math.round(((1 + (rar.sigDmg || 0)) * (1 + ((D.STAR_INFO && D.STAR_INFO.sigDmgPer) || 0.08) * (own ? stN - 1 : 0)) - 1) * 100);
    const hpB = Math.round(((rar.hp || 0) + ((D.STAR_INFO && D.STAR_INFO.hpPer) || 0.06) * (own ? stN - 1 : 0)) * 100);
    const pwrTxt = `${sigB > 0 ? `+${sigB}% Skill/Ult` : 'Balanced tier'}${hpB > 0 ? ` · +${hpB}% HP` : ''}${own && stN >= 3 ? ' · Fast Ult' : ''}${own && stN >= 5 ? ' · Giant Ult' : ''}`;
    let rightHtml = '';
    if (own) {
      if (stN < mxS) {
        const sc = D.starCost(c, stN), canS = S.coins >= sc, nx = stN + 1;
        const pk = nx === 3 ? '+8% Dmg, +6% HP & Fast Ult!' : nx === 5 ? '+26% Ult, +6% HP & Giant Ult!' : '+8% Skill/Ult, +6% HP';
        rightHtml = `<button type="button" id="starup" class="btn starbtn ${canS ? 'reward can' : 'b3 lack'}" data-c="${c.id}">${window.MC_ICON ? MC_ICON('star') : ''}<span class="stlbl">${stN}→${nx} Star</span><b>${iconHTML('coin', '🪙')} ${fmtN(sc)}</b><small>${esc(pk)}</small></button>`;
      } else {
        rightHtml = `<span class="starmax">${window.MC_ICON ? MC_ICON('star') : ''} MAX 5/5</span>`;
      }
    } else {
      const stTxt = c.req ? `🔒 Beat ${D.STAGES.find((x) => x.id === c.req).name}` : `🔒 Unlock: ${fmtN(c.cost)} coins`;
      rightHtml = `<span class="cilock">${esc(stTxt)}</span>`;
    }
    box.innerHTML = `<div class="cihd"><div class="cileft"><b>${esc(c.name)} <em class="citt">· ${esc(c.title)}</em> <small class="cicnt">${esc(cntTxt)}</small></b><span class="cirar" style="--rc:${rar.col}">${esc(rar.name)}</span>${own ? starPipsHTML(stN, mxS) : ''}<span class="cipwr">${esc(pwrTxt)} · ${esc(c.perk)}</span></div><div class="ciright">${rightHtml}</div></div><div class="cisk">${sk ? `<div class="cis">${iconHTML(sk.icon)}<span><b>${esc(sk.name)}:</b> ${esc(sk.short)}</span></div>` : ''}${at ? `<div class="cis ca">${iconHTML(at.icon)}<span><b>${esc(at.name)}:</b> ${esc(at.short)}</span></div>` : ''}${ul ? `<div class="cis cu">${iconHTML(ul.icon)}<span><b>ULT ${esc(ul.name)}:</b> ${esc(ul.short)}</span></div>` : ''}</div>`;
  }
  function syncChefCarousel(scrollSel) {
    const el = $('#chefs'), wrap = $('#chefwrap'), prev = $('#chefprev'), next = $('#chefnext');
    if (!el) return;
    const vEl = wrap && wrap.scrollHeight - wrap.clientHeight > 6 ? wrap : el;
    const maxS = Math.max(0, el.scrollWidth - el.clientWidth), maxY = Math.max(0, vEl.scrollHeight - vEl.clientHeight);
    const hasScroll = maxS > 6, hasScrollY = maxY > 6;
    if (scrollSel) {
      const sel = el.querySelector('.chef.sel');
      if (sel && hasScroll) el.scrollLeft = clamp(sel.offsetLeft - (el.clientWidth - sel.offsetWidth) / 2, 0, maxS);
      if (sel && hasScrollY) {
        const vr = vEl.getBoundingClientRect(), sr = sel.getBoundingClientRect();
        if (sr.top < vr.top + 2 || sr.bottom > vr.bottom - 2) {
          const relTop = sr.top - vr.top + vEl.scrollTop;
          vEl.scrollTop = clamp(Math.round(relTop - (vEl.clientHeight - sr.height) / 2), 0, maxY);
        }
      }
    }
    const moreL = hasScroll && el.scrollLeft > 6, moreR = hasScroll && el.scrollLeft < maxS - 6;
    if (wrap) { wrap.classList.toggle('scrollable', hasScroll || hasScrollY); wrap.classList.toggle('more-l', moreL); wrap.classList.toggle('more-r', moreR); }
    if (prev) prev.disabled = !moreL;
    if (next) next.disabled = !moreR;
  }
  function refreshAccountSave() {
    if (G || BOT || !PORTAL?.useAccountSave?.(SAVE_KEY)) return false;
    loadSave(PORTAL.saveGet(SAVE_KEY));
    return true;
  }
  function menu() {
    refreshAccountSave();
    show('#title'); hide('#hud'); hide('#lobby');
    previewChefId = null;
    $('#tcoins').textContent = fmtN(S.coins); { const st0 = D.STAGES[S.stage] || D.STAGES[0], fb = D.ENEMIES[st0.bosses[2]].name, bb = S.bestBy[st0.id]; $('#tbest').textContent = bb ? `Best here: ${fmtT(bb)}${S.cleared.includes(st0.id) ? ' · Cleared ✅' : ` · Beat the ${fb}!`}` : `Survive 5:00 and beat the ${fb}!`; }
    $('#chefs').innerHTML = D.CHEFS.map((c) => {
      if (c.req && S.cleared.includes(c.req) && !S.chefs.includes(c.id)) S.chefs.push(c.id);
      const own = S.chefs.includes(c.id), sel = S.chef === c.id, rar = chefRarity(c), stN = starOf(S.stars, c.id);
      const bonTxt = rar.sigDmg ? `+${Math.round(rar.sigDmg * 100)}% Skill/Ult` : 'Balanced';
      return `<button class="chef rar-${rar.id} ${sel ? 'sel' : ''} ${own ? '' : 'lock'} ${!own && !c.req && S.coins >= c.cost ? 'canbuy' : ''}" data-c="${c.id}" style="--cc:${c.color};--rc:${rar.col}"><div class="crbar"><span class="crtag">${esc(rar.name)}</span>${own ? starPipsHTML(stN) : ''}</div><div class="ctop"><div class="pic">${chefPicHTML(c)}</div><div class="chead"><div class="nm">${esc(c.name)}</div><div class="tt">${esc(c.title)}</div><div class="cbon">${esc(bonTxt)}</div></div></div><div class="pk">${own ? esc(c.perk) : c.req ? `🔒 Beat ${esc(D.STAGES.find((x) => x.id === c.req).name)}` : (S.coins >= c.cost ? `<span class="unlockbtn">${iconHTML('coin', '🪙')} Unlock ${fmtN(c.cost)}</span>` : `${iconHTML('coin', '🪙')} ${fmtN(Math.min(S.coins, c.cost))} / ${fmtN(c.cost)}`)}</div>${!own && !c.req && S.coins < c.cost ? `<div class="cbar"><i style="width:${clamp(S.coins / c.cost, 0, 1) * 100}%"></i></div>` : ''}</button>`;
    }).join('');
    renderChefInfo(chefOf(S.chef));
    requestAnimationFrame(() => syncChefCarousel(true));
    $('#sound').textContent = S.sound ? '🔊' : '🔇'; AU.setOn(S.sound); AU.setSfx(S.sfx !== false); AU.setMusic(S.music !== false); musicLabel();
    dailyStreak(); $('#tcoins').textContent = fmtN(S.coins); renderQuests(); if (AU.setTrack) { AU.setTrack('menu'); AU.music(true); }
    const st = D.STAGES[S.stage] || D.STAGES[0]; $('#stagebtn').innerHTML = `<span class="sl">STAGE ${S.stage + 1} / ${D.STAGES.length}${S.endless && S.cleared.includes(st.id) ? ' · ENDLESS' : ''}</span> ${esc(st.name)} ${window.MC_ICON ? MC_ICON('play') : ''}`;
    const button = $('#stagebtn');
    button.style.setProperty('--sbg', `linear-gradient(135deg, ${st.bg}, ${st.tint || st.bg})`);
    const applyCover = () => {
      if (st === D.STAGES[S.stage] && ok(st.cover)) button.style.setProperty('--sbg', `url(${new URL(ART[st.cover], location.href).href})`);
    };
    loadImage(st.cover);
    if (pendingArt.has(st.cover)) pendingArt.get(st.cover).then(applyCover);
    else applyCover();
  }
  const stageOpen = (i) => i === 0 || S.cleared.includes(D.STAGES[i - 1].id);
  function renderStages() {
    const sub = $('#stages .psub');
    if (sub) sub.textContent = `${S.cleared.length} / ${D.STAGES.length} stages cleared · Win a stage to unlock the next one. Harder stages pay more coins!`;
    $('#stagegrid').innerHTML = D.STAGES.map((st, i) => {
      const open = stageOpen(i), best = S.bestBy[st.id], done = S.cleared.includes(st.id);
      const cov = ART[st.cover] ? `<img src="${ART[st.cover]}" alt="" loading="lazy" decoding="async">` : '';
      return `<button class="stg ${open ? '' : 'lock'} ${S.stage === i ? 'sel' : ''}" data-s="${i}"><div class="img" style="background-image:${cov}"></div><div class="nm"><span><b>STAGE ${i + 1} / ${D.STAGES.length}</b><i class="fl">🔥×${i + 1}</i></span>${esc(st.name)}</div>${open ? `<div class="ds">${esc(st.sub)}</div>${st.rule ? `<div class="rl">⚠ ${esc(st.ruleText)}</div>` : ''}<div class="rc">${done ? '✅ Cleared' : best ? 'Best ' + fmtT(best) : st.rec ? `Tip: ${st.rec}+ Kitchen upgrades` : 'Start here!'} · 🪙×${st.coin}</div>` : `<div class="ds">🔒 Beat ${esc(D.STAGES[i - 1].name)}</div><div class="rc">Boss: ${esc(D.ENEMIES[st.bosses[2]].name)}${st.rule ? ' · ' + esc(st.ruleText) : ''}</div>`}${done && S.stage === i ? `<span class="endless ${S.endless ? 'on' : ''}" data-e="1">∞ Endless: ${S.endless ? 'ON' : 'OFF'}${S.bestEndless[st.id] ? ' · ' + fmtT(S.bestEndless[st.id]) : ''}</span>` : ''}</button>`;
    }).join('');
  }
  function scrollStageToSel() {
    const scEl = $('#stagegrid') || $('#stages .panel'), sel = $('#stagegrid .stg.sel');
    if (!scEl || !sel) return;
    if (S.stage <= 0) { scEl.scrollTop = 0; return; }
    const pr = scEl.getBoundingClientRect(), sr = sel.getBoundingClientRect();
    const relTop = sr.top - pr.top + scEl.scrollTop;
    const target = relTop - (scEl.clientHeight - sr.height) / 2;
    scEl.scrollTop = clamp(Math.round(target), 0, Math.max(0, scEl.scrollHeight - scEl.clientHeight));
  }
  function openStages() {
    renderStages(); show('#stages');
    scrollStageToSel(); requestAnimationFrame(scrollStageToSel);
  }
  $('#stagebtn').onclick = () => { resumeGameAudio(); AU.play('click'); openStages(); };
  $('#stageclose').onclick = () => { AU.play('click'); hide('#stages'); menu(); };
  $('#stagegrid').addEventListener('click', (e) => { if (e.target.closest('.endless')) { const p = $('#stagegrid') || $('#stages .panel'), st0 = p ? p.scrollTop : 0; S.endless = !S.endless; save(); AU.play('click'); renderStages(); if (p) p.scrollTop = st0; return; } const b = e.target.closest('.stg'); if (!b) return; const i = +b.dataset.s; if (!stageOpen(i)) { toast(`Beat ${D.STAGES[i - 1].name} first!`); AU.play('hurt'); return; } S.stage = i; pendingImages(stageArt(D.STAGES[i])); save(); AU.play('pick'); hide('#stages'); menu(); });
  function toMenu(msg) { G = null; PORTAL?.gameplayStop(); ROLE = 'solo'; releaseAll(); clearHints(); AU.music(false); for (const s of ['#hud', '#lvup', '#chest', '#wait', '#pause', '#result', '#lobby']) hide(s); menu(); if (msg) toast(msg); }
  let buyAsk = null;
  $('#chefs').addEventListener('scroll', () => syncChefCarousel(false), { passive: true });
  if ($('#chefwrap')) $('#chefwrap').addEventListener('scroll', () => syncChefCarousel(false), { passive: true });
  addEventListener('resize', () => syncChefCarousel(false));
  if ($('#chefprev')) $('#chefprev').onclick = () => { const el = $('#chefs'); if (!el) return; AU.play('click'); el.scrollBy({ left: -Math.max(170, Math.round(el.clientWidth * 0.72)), behavior: 'smooth' }); };
  if ($('#chefnext')) $('#chefnext').onclick = () => { const el = $('#chefs'); if (!el) return; AU.play('click'); el.scrollBy({ left: Math.max(170, Math.round(el.clientWidth * 0.72)), behavior: 'smooth' }); };
  let hovT = 0, revT = 0;
  const hovOn = () => matchMedia('(hover: hover)').matches;
  $('#chefs').addEventListener('pointerover', (e) => {
    if (!hovOn()) return;
    const b = e.target.closest('.chef'); if (!b) return;
    const c = D.CHEFS.find((x) => x.id === b.dataset.c); if (!c) return;
    clearTimeout(revT); clearTimeout(hovT);
    hovT = setTimeout(() => renderChefInfo(c), 350); // chỉ đổi khi chuột dừng lại, để kịp đi xuống thanh thông tin
  });
  const backInfo = () => { clearTimeout(hovT); clearTimeout(revT); revT = setTimeout(() => renderChefInfo(chefOf(previewChefId || S.chef)), 2500); };
  $('#chefs').addEventListener('pointerleave', () => { if (hovOn()) backInfo(); });
  $('#chefinfo').addEventListener('pointerenter', () => { clearTimeout(hovT); clearTimeout(revT); });
  $('#chefinfo').addEventListener('pointerleave', () => { if (hovOn()) backInfo(); });
  $('#chefinfo').addEventListener('click', (e) => {
    const btn = e.target.closest('#starup'); if (!btn) return;
    const c = D.CHEFS.find((x) => x.id === btn.dataset.c); if (!c || !S.chefs.includes(c.id)) return;
    const cur = starOf(S.stars, c.id), mx = D.MAX_STARS || 5;
    if (cur >= mx) return;
    const cost = D.starCost(c, cur);
    if (S.coins < cost) { toast(`Need ${fmtN(cost)} coins (${fmtN(cost - S.coins)} more)`); AU.play('hurt'); return; }
    S.coins -= cost; S.stars[c.id] = cur + 1; S.chef = c.id; save();
    AU.play('buy'); AU.play('level');
    const nx = cur + 1, perkMsg = nx === 3 ? ' · Faster Ultimate!' : nx === 5 ? ' · Giant Ultimate!' : '';
    toast(`${c.name} is now ${nx}-Star! +8% Skill/Ult Dmg, +6% HP${perkMsg}`);
    menu(); previewChefId = c.id; renderChefInfo(c);
  });
  $('#chefs').addEventListener('click', (e) => {
    const b = e.target.closest('.chef'); if (!b) return; const c = D.CHEFS.find((x) => x.id === b.dataset.c); if (!c) return;
    previewChefId = c.id;
    renderChefInfo(c);
    if (!S.chefs.includes(c.id) && !c.req && S.coins >= c.cost && !(buyAsk && buyAsk.id === c.id && performance.now() - buyAsk.t < 4000)) { buyAsk = { id: c.id, t: performance.now() }; AU.play('click'); toast(`Tap again to unlock ${c.name} for ${fmtN(c.cost)} coins`); return; }
    if (!S.chefs.includes(c.id)) {
      if (c.req) { if (!S.cleared.includes(c.req)) { toast(`Beat ${D.STAGES.find((x) => x.id === c.req).name} to unlock ${c.name}`); AU.play('hurt'); return; } }
      else { if (S.coins < c.cost) { toast('Not enough coins'); AU.play('hurt'); return; } S.coins -= c.cost; }
      S.chefs.push(c.id); AU.play('buy'); toast(`${c.name} unlocked!`); } else AU.play('click');
    S.chef = c.id; save(); menu();
  });
  let startingRun = false;
  function waitForArt(pending, ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      Promise.all(pending).then(() => { clearTimeout(timer); resolve(); });
    });
  }
  async function startRun(list, si, beforeRun) {
    if (startingRun) return;
    unlockAudio();
    const role = ROLE, st = D.STAGES[si] || D.STAGES[0];
    const pending = pendingImages([...stageArt(st), ...list.flatMap((p) => chefArt(chefOf(p.chef)))]);
    if (pending.length) {
      startingRun = true;
      show('#stageload');
      await waitForArt(pending, 2500);
      startingRun = false;
      hide('#stageload');
    }
    if (ROLE !== role) return;
    if (beforeRun) beforeRun();
    beginRun(list, si);
  }
  function beginRun(list, si) {
    releaseAll(); clearHints(); unlockAudio(); AU.play('pick'); for (const s of ['#title', '#shop', '#lobby', '#result']) hide(s);
    const si2 = si !== undefined ? si : S.stage;
    newRun(list, si2); G.endless = !!(S.endless && S.cleared.includes(D.STAGES[si2].id)); show('#hud'); startGameplay(); if (AU.setTrack) AU.setTrack('run'); showHint(); renderLoadout(); acc = 0; lastT = performance.now();
    AU.music(true, () => (G ? G.t / D.RUN_TIME : 0));
    { const sh = S.shop, parts = []; const add = (id, per, label) => { const l = lvx(sh, id); if (l) parts.push(`+${Math.round(l * per)}% ${label}`); };
      add('might', 4, 'damage'); add('vigor', 6, 'HP'); add('swift', 3, 'speed'); add('reach', 10, 'pickup'); add('luck', 4, 'luck'); if (lvOf(sh, 'armor')) parts.push(`+${lvOf(sh, 'armor')} armor`);
      if (parts.length && G.n === 1) setTimeout(() => toast('🍳 Kitchen bonus: ' + parts.join(' · ')), 2400); } banner(G.stage.name.toUpperCase() + (G.endless ? ' ∞ ENDLESS' : '') + (list.length > 1 ? ' · Survive together!' : ''), '#ffd23e', 2.2);
  }
  const me = () => ({ id: 'host', name: S.name, chef: S.chef, stars: starOf(S.stars, S.chef), shop: S.shop, unl: unlockedList(S) });
  $('#play').onclick = async (e) => {
    const button = e.currentTarget;
    if (button.disabled) return;
    button.disabled = true;
    unlockAudio();
    try {
      if (canWatchAd() && PORTAL.name === 'poki') await PORTAL.midgame();
      if (refreshAccountSave()) menu();
      ROLE = 'solo'; await startRun([me()], S.stage);
    } finally { button.disabled = false; }
  };
  $('#sound').onclick = () => { S.sound = !S.sound; save(); AU.setOn(S.sound); $('#sound').textContent = S.sound ? '🔊' : '🔇'; };
  $('#shopbtn').onclick = () => { resumeGameAudio(); AU.play('click'); renderShop(); show('#shop'); };
  $('#shopclose').onclick = () => { AU.play('click'); hide('#shop'); menu(); };
  function renderShop() {
    $('#scoins').textContent = fmtN(S.coins);
    $('#shopgrid').innerHTML = D.SHOP.map((it) => { const lv = lvOf(S.shop, it.id), max = lv >= it.max, cost = D.shopCost(it, lv); return `<button class="up ${max ? 'max' : S.coins >= cost ? 'can' : ''}" data-u="${it.id}"><div class="ic">${iconHTML(it.icon, it.id === 'reroll' ? '📖' : '★')}</div><div class="nm">${it.name}${it.rec && !lv ? ' <span class="recb">★ Recommended</span>' : ''}</div><div class="ds">${it.desc}${lv === 0 && !['revive', 'reroll', 'armor', 'starter', 'pulse', 'choice'].includes(it.id) ? ' <i class="x2l">· 1st level ×2!</i>' : ''}</div><div class="pips">${'<i class="f"></i>'.repeat(lv)}${'<i></i>'.repeat(it.max - lv)}</div><div class="pr">${max ? 'MAX' : `${iconHTML('coin', '🪙')} ${fmtN(cost)}`}</div></button>`; }).join('');
  }
  $('#shopgrid').addEventListener('click', (e) => {
    const b = e.target.closest('.up'); if (!b) return; const it = D.SHOP.find((x) => x.id === b.dataset.u), lv = lvOf(S.shop, it.id); if (lv >= it.max) return;
    const cost = D.shopCost(it, lv); if (S.coins < cost) { toast('Not enough coins'); AU.play('hurt'); return; }
    S.coins -= cost; S.shop[it.id] = lv + 1; save(); AU.play('buy'); renderShop();
  });
  let toastT = 0; function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.toggle('top', getComputedStyle($('#title')).display !== 'none'); t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 1800); }

  // short word filter for player names shown to others
  const BAD = /^(fuck|shit|bitch|cunt|nigg\w*|fag|dick|pussy|porn|sex|rape|nazi|hitler|whore|slut|asshole|retard)(s|er|ers|ing|ed|y)?$/i; // whole words only (no 'Essex', 'Dickens')
  function cleanName(v) { let n = String(v || '').normalize('NFC').replace(/[^\p{L}\p{N} .-]/gu, '').trim().slice(0, 12); if (n.split(/[^\p{L}]+/u).some((w) => BAD.test(w.normalize('NFD').replace(/[^a-z]/gi, '')))) n = 'Chef' + (10 + ((rnd() * 89) | 0)); return n; }
  // ================= co-op lobby =================
  let lobby = []; // host: [{id,name,chef,shop}]
  function openLobby() { if (!coOpEnabled()) return; hide('#title'); show('#lobby'); $('#lname').value = S.name; renderLobby(); }
  const takeName = () => { const n = cleanName($('#lname') && $('#lname').value); if (n && n !== S.name) { S.name = n; save(); } };
  function renderLobby() {
    const inRoom = NET.mode !== 'off';
    $('#lobby .pre').style.display = inRoom ? 'none' : ''; $('#lobby .room').style.display = inRoom ? '' : 'none';
    if (!inRoom) return;
    $('#lcode').textContent = NET.code; $('#llink').value = NET.inviteLink(NET.code); if (PORTAL && PORTAL.showInviteButton && ROLE === 'host') PORTAL.showInviteButton(NET.code);
    const list = ROLE === 'host' ? lobby : (window.__lobbyGuest || []);
    const stIc = window.MC_ICON ? MC_ICON('star') : '';
    $('#lplayers').innerHTML = list.map((p, i) => { const c = D.CHEFS.find((x) => x.id === p.chef) || D.CHEFS[0], rar = chefRarity(c), stN = clamp(+p.stars || 1, 1, D.MAX_STARS || 5); return `<div class="lp" style="--pc:${PCOL[i % 4]};--rc:${rar.col}"><div class="pic">${chefPicHTML(c)}</div><b>${esc(p.name)}</b><span>${esc(c.name)} · <em class="lpst">${stIc}${stN}</em>${i === 0 ? ' · Host' : ''}</span></div>`; }).join('') + '<div class="lp empty">+</div>'.repeat(Math.max(0, MAX_PLAYERS - list.length));
    $('#lstart').style.display = ROLE === 'host' ? '' : 'none'; $('#lwait').style.display = ROLE === 'host' ? 'none' : '';
    $('#lstart').innerHTML = MC_ICON('play') + (lobby.length > 1 ? `START (${lobby.length} chefs)` : 'START');
  }
  const lobbyPublic = () => lobby.map((p) => ({ id: p.id, name: p.name, chef: p.chef, stars: clamp(+p.stars || 1, 1, D.MAX_STARS || 5) }));
  function hostMsg(id, m) {
    if (!m || !m.t) return;
    if (m.t === 'name') { const q = lobby.find((p) => p.id === id), n = cleanName(m.name); if (q && n && !(G && !G.over)) { q.name = n; NET.broadcast({ t: 'lobby', players: lobbyPublic() }); renderLobby(); } return; }
    if (m.t === 'hello') {
      if (G && !G.over) { NET.send(id, { t: 'nope', why: 'This game already started' }); return; }
      if (lobby.length >= MAX_PLAYERS) { NET.send(id, { t: 'nope', why: 'Room is full' }); return; }
      const name = cleanName(m.name) || 'Chef';
      lobby = lobby.filter((p) => p.id !== id); lobby.push({ id, name, chef: D.CHEFS.some((c) => c.id === m.chef) ? m.chef : 'rico', stars: clamp(Math.floor(+m.stars) || 1, 1, D.MAX_STARS || 5), shop: Object.fromEntries(D.SHOP.map((it) => [it.id, clamp(Math.floor(+(m.shop && m.shop[it.id])) || 0, 0, it.max)])), unl: Array.isArray(m.unl) ? m.unl.filter((x) => typeof x === 'string' && D.WEAPONS[x]) : [] });
      NET.send(id, { t: 'welcome', id }); NET.broadcast({ t: 'lobby', players: lobbyPublic() }); renderLobby(); AU.play('pick'); toast(`${name} joined!`);
      if (Q.has('wait') && lobby.length >= +Q.get('wait')) setTimeout(() => $('#lstart').click(), 300);
      return;
    }
    if (!G || G.over) return; const P = G.players.find((q) => q.id === id); if (!P) return;
    P.seenMs = performance.now();
    if (m.t === 'in') { P.ix = clamp(+m.x || 0, -1, 1); P.iy = clamp(+m.y || 0, -1, 1); }
    if ((m.t === 'pick' || m.t === 'reroll' || m.t === 'skip') && m.o !== (P.optId || 0)) return;
    if (m.t === 'pick') choose(P, clamp(m.i | 0, 0, 3));
    if (m.t === 'reroll') reroll(P);
    if (m.t === 'skip') skip(P);
  }
  function hostPeer(id, evn) { if (evn === 'close') dropPlayer(id, 'left'); }
  function dropPlayer(id, why) {
    const p = lobby.find((q) => q.id === id); lobby = lobby.filter((q) => q.id !== id);
    if (G && !G.over) { const P = G.players.find((q) => q.id === id); if (P) { G.players = G.players.filter((q) => q !== P); G.n = G.players.length; toast(`${P.name} ${why}`); checkResume(); if (!alive().length) endRun(false); } }
    else if (p) { toast(`${p.name} ${why}`); NET.broadcast({ t: 'lobby', players: lobbyPublic() }); renderLobby(); }
  }
  function guestMsg(id, m) {
    if (!m || !m.t) return;
    switch (m.t) {
      case 'welcome': myNetId = m.id; break;
      case 'nope': leaveRoom(); toMenu(m.why); break;
      case 'lobby': window.__lobbyGuest = m.players; renderLobby(); break;
      case 'start':
        for (const s of ['#lobby', '#result', '#title']) hide(s);
        clearHints(); G = guestModel(); G.lastSnap = performance.now(); G.n = m.n; G.si = m.si | 0;
        G.stage = D.STAGES[G.si] || D.STAGES[0];
        pendingImages([...stageArt(G.stage), ...(window.__lobbyGuest || []).flatMap((p) => chefArt(chefOf(p.chef)))]);
        show('#hud'); showHint(); $('#loadout').innerHTML = '';
        resumeGameAudio(); AU.music(true, () => (G ? G.t / D.RUN_TIME : 0)); break;
      case 's': onSnap(m); break;
      case 'lv': { showCards(m.cards, m.rr, m.lvl); optSet = m.o | 0; clearInterval(guestLv); const t0 = performance.now(), secs = +m.secs || 5; guestLv = setInterval(() => { const k = 1 - (performance.now() - t0) / 1000 / secs; lvTimer(k); if (k <= 0) clearInterval(guestLv); }, 100); break; }
      case 'lvdone': hide('#lvup'); break;
      case 'chest': chestMini(m.cards, m.coins, m.epic); break;
      case 'end': if (G && !G.over) showResult(m); break;
      case 'bye': leaveRoom(); toMenu('The host closed the room'); break;
    }
  }
  function guestPeer(id, evn) {
    if (evn === 'open') NET.send('host', { t: 'hello', v: 2, name: S.name, chef: S.chef, stars: starOf(S.stars, S.chef), shop: S.shop, unl: unlockedList(S) });
    if (evn === 'close') { const was = NET.mode !== 'off'; leaveRoom(); if (was) toMenu('The host left the room'); }
  }
  function leaveRoom() { if (PORTAL && PORTAL.hideInviteButton) PORTAL.hideInviteButton(); NET?.close(); lobby = []; window.__lobbyGuest = []; myNetId = null; }
  function lobbyFail(msg) { // never leave a player stuck: explain and offer solo play
    $('#lstatus').innerHTML = `${esc(msg)}<div class="row" style="justify-content:center;margin-top:6px"><button class="btn big" id="lsolo">${MC_ICON('play')}Play solo instead</button><button class="btn b2" id="lretry">${MC_ICON('reroll')}Try again</button></div>`;
    $('#lsolo').onclick = () => { hide('#lobby'); ROLE = 'solo'; startRun([me()], S.stage); };
    $('#lretry').onclick = () => { $('#lstatus').textContent = ''; renderLobby(); };
  }
  async function createRoom() { if (!coOpEnabled()) return; takeName();
    ROLE = 'host'; $('#lstatus').textContent = 'Opening room…';
    try { await NET.host({ kind: NETKIND, code: Q.get('host') || undefined, onMsg: hostMsg, onPeer: hostPeer }); lobby = [me()]; $('#lstatus').textContent = ''; renderLobby(); }
    catch (err) { ROLE = 'solo'; NET.close(); lobbyFail('Could not open a room right now (' + (err.message || err.type || 'network') + ').'); }
  }
  async function joinRoom(code) { if (!coOpEnabled()) return; takeName();
    code = String(code || '').trim().toUpperCase(); if (code.length < 4) { $('#lstatus').textContent = 'Enter the 5-letter room code'; return; }
    ROLE = 'guest'; $('#lstatus').textContent = 'Joining ' + code + '…';
    try { await NET.join({ kind: NETKIND, code, onMsg: guestMsg, onPeer: guestPeer }); $('#lstatus').textContent = ''; renderLobby(); }
    catch (err) { ROLE = 'solo'; NET.close(); lobbyFail((err.message || 'Could not join') + '. Check the code, or your network may block co-op.'); }
  }
  $('#coop').onclick = () => { resumeGameAudio(); AU.play('click'); openLobby(); };
  $('#lcreate').onclick = () => { AU.play('click'); createRoom(); };
  $('#ljoin').onclick = () => { AU.play('click'); joinRoom($('#lcodein').value); };
  const applyName = () => { const n = cleanName($('#lname').value); if (!n || n === S.name) return; S.name = n; save();
    if (ROLE === 'host') { const me0 = lobby.find((q) => q.id === 'host'); if (me0) me0.name = n; NET.broadcast({ t: 'lobby', players: lobbyPublic() }); renderLobby(); }
    else if (ROLE === 'guest') NET.send('host', { t: 'name', name: n }); };
  $('#lname').addEventListener('input', () => { clearTimeout(applyName.t); applyName.t = setTimeout(applyName, 400); });
  $('#lname').addEventListener('change', () => { applyName(); $('#lname').value = S.name; });
  $('#lcopy').onclick = async () => { try { await navigator.clipboard.writeText($('#llink').value); toast('Invite link copied!'); } catch (e) { $('#llink').select(); toast('Copy the link above'); } };
  $('#lback').onclick = () => { AU.play('click'); if (ROLE === 'host') NET.broadcast({ t: 'bye' }); leaveRoom(); toMenu(); };
  $('#lstart').onclick = () => {
    if (ROLE !== 'host') return;
    const si = S.stage, list = lobby.map((p) => ({ ...p }));
    startRun(list, si, () => NET.broadcast({ t: 'start', n: list.length, si }));
  };

  // ================= bot (automatic play for testing) =================
  function botDir(P) {
    if (P.down) return [0, 0];
    if (Q.has('dumb')) { if (!P.dd || G.t > P.ddT) { const a = rnd() * TAU; P.dd = rnd() < 0.15 ? [0, 0] : [Math.cos(a), Math.sin(a)]; P.ddT = G.t + 1.2; } return P.dd; } // clumsy new player: random direction every 1.2 s
    let fx = 0, fy = 0;
    const melee = (P.chef === 'rico' || P.chef === 'bruno' || P.chef === 'kenji' || P.chef === 'blaze' || P.chef === 'zhao' || (P.chef === 'viktor' && (P.ultT > 0 || (P.shield || 0) > 15))) && P.hp > P.st.hp * 0.42;
    const repR = P.chef === 'rico' && P.ultT > 0 ? 168 : P.chef === 'blaze' && melee ? 185 : melee ? 205 : 255;
    for (const e of G.en) { const dx = P.x - e.x, dy = P.y - e.y, d2 = dx * dx + dy * dy; if (d2 < repR * repR) { const d = Math.sqrt(d2) || 1, w = (e.boss ? 6 : e.elite ? 3 : 1) * (melee ? 2100 : 2600) / (d2 + 400); fx += dx / d * w; fy += dy / d * w; } }
    for (const b of G.ebul) { const dx = P.x - b.x, dy = P.y - b.y, d2 = dx * dx + dy * dy; if (d2 < 140 * 140) { const d = Math.sqrt(d2) || 1; fx += dx / d * 8000 / (d2 + 200); fy += dy / d * 8000 / (d2 + 200); } }
    for (const h of G.haz || []) {
      if ((h.kind === 'drop' || h.kind === 'bolt') && h.warn <= 0) continue;
      if (h.kind === 'roll') {
        const dir = (h.r & 1) ? -1 : 1;
        if ((h.warn > 0 || ((P.x - h.x) * dir > -80 && Math.abs(P.x - h.x) < 540)) && Math.abs(P.y - h.y) < 92) fy += (P.y >= h.y ? 1 : -1) * 7.5;
        continue;
      }
      if (h.kind === 'wind') { const dir = h.r >= 200 ? 1 : -1; fx -= dir * (h.warn > 0 ? 0.25 : 0.5); continue; }
      const dx = P.x - h.x, dy = P.y - h.y, d2 = dx * dx + dy * dy, R = h.r + 60;
      if (d2 < R * R) { const d = Math.sqrt(d2) || 1, w = h.kind === 'fire' || h.kind === 'drop' || h.kind === 'bolt' ? 6 : h.kind === 'spore' ? 4.8 : h.kind === 'fog' ? 0.45 : h.kind === 'tide' ? 1.2 : 1.5; fx += dx / d * w; fy += dy / d * w; }
    }
    const downed = G.players.find((q) => q !== P && q.down);
    let tgt = null, bd = 1e12;
    if (downed) { tgt = downed; bd = (downed.x - P.x) ** 2 + (downed.y - P.y) ** 2; }
    else { for (const o of G.drops) { const d = (o.x - P.x) ** 2 + (o.y - P.y) ** 2; if (d < bd) { bd = d; tgt = o; } } if (!tgt || bd > 500 * 500) for (const g of G.gems) { const d = (g.x - P.x) ** 2 + (g.y - P.y) ** 2; if (d < bd) { bd = d; tgt = g; } } }
    if (tgt && bd > 30 * 30) { const d = Math.sqrt(bd) || 1, w = downed ? 2.5 : 0.5; fx += (tgt.x - P.x) / d * w; fy += (tgt.y - P.y) / d * w; }
    if (melee && G.boss && G.boss.alive && G.boss.x !== undefined && G.boss.mode !== 'wind' && G.boss.mode !== 'dash') {
      const bdx = G.boss.x - P.x, bdy = G.boss.y - P.y, bd2 = bdx * bdx + bdy * bdy;
      if (bd2 > 185 * 185 && bd2 < 460 * 460) { const bd0 = Math.sqrt(bd2); fx += bdx / bd0 * 0.36; fy += bdy / bd0 * 0.36; }
    }
    if (P.chef === 'rosa' && G.turrets && G.turrets.length) {
      let ov = null, od = 1e12;
      for (const t of G.turrets) if (t.o === P && t.life > 1) { const d2 = (t.x - P.x) ** 2 + (t.y - P.y) ** 2; if (d2 < od) { od = d2; ov = t; } }
      if (ov && od > 120 * 120 && od < 380 * 380) { const d = Math.sqrt(od) || 1; fx += (ov.x - P.x) / d * 0.42; fy += (ov.y - P.y) / d * 0.42; }
    }
    if (G.n > 1) { const mate = G.players.find((q) => q !== P && !q.down); if (mate) { const dx = mate.x - P.x, dy = mate.y - P.y, d = Math.hypot(dx, dy); if (d > (P.chef === 'linh' && mate.hp < mate.st.hp * 0.7 ? 200 : 350)) { fx += dx / d; fy += dy / d; } } }
    fx += -fy * 0.35; fy += fx * 0.35;
    const l = Math.hypot(fx, fy); return l > 0.05 ? [fx / l, fy / l] : [0, 0];
  }
  function botChoice(cards) {
    let bi = 0, bs = -1;
    cards.forEach((c, i) => {
      const s = (c.kind === 'e' ? 22 : c.kind === 't' ? 9.5 : c.kind === 'w' ? (/LV/.test(c.tag) ? 5.5 : 4) : c.kind === 'p' ? 3.5 : 1) + (c.rar || 0);
      if (s > bs) { bs = s; bi = i; }
    });
    return bi;
  }

  // ================= boot =================
  if (testTools) {
    window.__mc = {
      get G() { return G; }, get S() { return S; }, get role() { return ROLE; }, D,
      start: () => { ROLE = 'solo'; return startRun([me()], S.stage); }, menu, endRun, claim: (m) => claim(m || 1),
      choose: (i) => (ROLE === 'guest' ? pickCard(i) : choose(G.p, i)), shop: () => { renderShop(); show('#shop'); },
      speed: (v) => { SPEED = v; }, lvup: () => { G.p.queue++; G.paused = 'level'; serveCards(); }, chest: (e) => openChest(G.p, e), pause: () => togglePause(true),
      give: (id, lv) => { if (!Wof(G.p, id)) addWeapon(G.p, id); Wof(G.p, id).lv = lv; renderLoadout(); },
      createRoom, joinRoom, openLobby, hurtPlayer: (i, d) => damagePlayer(G.players[i], d),
    };
  }
  $('#bookbtn').onclick = () => { resumeGameAudio(); AU.play('click'); renderBook(); show('#book'); };
  $('#bookclose').onclick = () => { AU.play('click'); hide('#book'); };
  document.addEventListener('pointerdown', (e) => { const qb = $('#questbox'); if (qb && qb.classList.contains('on') && !e.target.closest('#questbox, #questbtn')) qb.classList.remove('on'); });
  if ($('#questbtn')) $('#questbtn').onclick = () => { resumeGameAudio(); $('#questbox').classList.toggle('on'); };
  if ($('#questbox')) $('#questbox').addEventListener('click', (e) => { if (e.target.closest('.qclose')) { AU.play('click'); $('#questbox').classList.remove('on'); } });
  function boot() {
    // the portal SDK must be ready before we read the save (CrazyGames keeps it in SDK.data) and before loading events
    const portalReady = PORTAL ? PORTAL.init().then(() => {
      PORTAL.loadingStart();
    }).catch(() => {}) : Promise.resolve();
    const bootKeys = ['logo', 'cover', 'gem1', 'gem2', 'gem3', 'coin', 'chest', 'chest2',
      'chicken', 'magnet', 'bomb', 'ricowin', 'ricolose', 'w_cleaver', 'fx_slash', 'fx_impact',
      ...chefArt(D.CHEFS[0]), ...stageArt(D.STAGES[0])];
    const pending = pendingImages(bootKeys), bar = $('#loadbar');
    let loaded = 0;
    for (const image of pending) image.then(() => { bar.style.width = `${100 * ++loaded / pending.length}%`; });
    if (ART.coin) document.documentElement.style.setProperty('--coin', `url(${new URL(ART.coin, location.href).href})`);
    $('.logo').innerHTML = ART.logo ? '' : '<div class="txt">MIDNIGHT<br>CHEF</div>'; if (ART.logo) $('.logo').style.backgroundImage = `url(${ART.logo})`;
    Promise.all([portalReady, waitForArt(pending, 4000)]).then(() => {
      const saved = !BOT && store.get(SAVE_KEY);
      if (saved) loadSave(saved);
      if (PORTAL?.getUserName && S.name.startsWith('Chef')) {
        const loadedSave = S;
        PORTAL.getUserName().then((n) => { if (n && S === loadedSave) { S.name = cleanName(n) || S.name; if (S.played || S.runs > 0 || S.coins > 0) save(); } });
      }
      hide('#loading');
      updateFullscreen();
      const solo = !coOpEnabled();
      const soloMenu = solo || PORTAL?.name === 'poki';
      if (soloMenu) { $('#coop').style.display = 'none'; $('.tagline').innerHTML = 'Smash the snack swarm, unlock <b>24 weapons</b> and beat 16 stages!'; }
      const bg = soloMenu ? ART.cover : ART.coop || ART.cover;
      if (bg) $('.cover').style.backgroundImage = `url(${bg})`;
      const inv = !solo && PORTAL && PORTAL.getInviteRoom ? PORTAL.getInviteRoom() : null;
      const hasInvite = !solo && ((PORTAL && PORTAL.isInstantMultiplayer && !Q.get('room')) || inv || Q.get('room') || Q.get('host'));
      const neverPlayed = !S.played && S.runs === 0 && S.best === 0 && S.wins === 0 && S.kills === 0 && S.coins === 0 && !S.cleared.length && !S.gift && !S.streak && !S.quest && !D.SHOP.some(({ id }) => S.shop[id] > 0);
      if (!BOT && !TRY && !Q.has('autostart') && !hasInvite && neverPlayed) {
        if (PORTAL) PORTAL.loadingStop();
        $('#sound').textContent = S.sound ? '🔊' : '🔇';
        AU.setOn(S.sound); AU.setSfx(S.sfx !== false); AU.setMusic(S.music !== false); musicLabel();
        S.chef = 'rico'; S.stage = 0; S.played = true; save();
        ROLE = 'solo';
        beginRun([me()], 0);
        if (S.sound !== false && !audioUnlocked) show('#tapstart');
        return;
      }
      menu(); if (PORTAL) PORTAL.loadingStop();
      if (!solo && PORTAL && PORTAL.isInstantMultiplayer && !Q.get('room')) { openLobby(); createRoom(); }
      if (inv && !Q.get('room')) { openLobby(); $('#lcodein').value = inv; joinRoom(inv); }
      else if (!solo && Q.get('room')) { openLobby(); $('#lcodein').value = Q.get('room'); joinRoom(Q.get('room')); }
      else if (!solo && Q.get('host')) { openLobby(); createRoom(); }
      else if (BOT && Q.has('autostart')) window.__mc.start();
    });
  }
  // co-op bot tests run several tabs at once; background tabs get no animation frames, so drive them with a timer
  if (BOT && Q.has('net')) setInterval(() => frame(performance.now()), 16); else requestAnimationFrame(frame);
  boot();
})();
