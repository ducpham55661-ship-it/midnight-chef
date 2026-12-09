// Midnight Chef: portal adapter. window.MC_PORTAL (also aliased to window.MC_ADS if not already set).
// Auto-detects CrazyGames HTML5 SDK v3 or Poki SDK at runtime; falls back to 'none' (local testing).
// No method ever throws; every async method resolves (never rejects), even with no SDK or SDK errors.
//
// Method names checked against the official docs (03/12/2026):
//  CrazyGames SDK v3 (script https://sdk.crazygames.com/crazygames-sdk-v3.js)
//   - https://docs.crazygames.com/sdk/intro/      await SDK.init(); SDK.environment = 'local' | 'crazygames' | 'disabled' (disabled: calls throw)
//   - https://docs.crazygames.com/sdk/video-ads/  SDK.ad.requestAd('midgame'|'rewarded', { adStarted, adFinished, adError }); await SDK.ad.hasAdblock()
//   - https://docs.crazygames.com/sdk/game/       SDK.game.loadingStart/loadingStop/gameplayStart/gameplayStop/happytime(),
//                                                 inviteLink({..}) -> url, getInviteParam(name) -> string|null,
//                                                 showInviteButton({..}) -> url, hideInviteButton(), isInstantMultiplayer (bool prop)
//   - https://docs.crazygames.com/sdk/user/       SDK.user.isUserAccountAvailable (prop); await SDK.user.getUser() -> { username, .. } | null
//   - https://docs.crazygames.com/sdk/data/       SDK.data.getItem(key) / setItem(key, value) / removeItem(key) (localStorage-like, sync)
//  Poki SDK v2 (script https://game-cdn.poki.com/scripts/v2/poki-sdk.js)
//   - https://developers.poki.com/guide/sdk-html5 (sdk.poki.com/html5 redirects here)
//     PokiSDK.init() -> Promise; gameLoadingFinished(); gameplayStart(); gameplayStop();
//     commercialBreak(onStartCb) -> Promise; rewardedBreak(onStartCb) -> Promise<success>;
//     shareableURL(params) -> Promise<url>; getURLParam(name)
//
// Script tags: each portal build adds the official SDK <script> in <head> (see dong-goi.mjs). For testing only,
// add ?portal=crazygames or ?portal=poki to the URL: init() then injects that official SDK script itself.
// Without that param nothing is loaded from outside.
(() => {
  'use strict';
  const SRC = {
    crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
    poki: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
  };
  const MIDGAME_GAP_MS = 3 * 60 * 1000; // our own limit: at most one midgame per 3 minutes
  const AD_SAFETY_MS = 120000; // resolve anyway if an SDK never calls back
  const INIT_SAFETY_MS = 8000;

  const safe = (fn, dflt) => { try { const v = fn(); return v === undefined ? dflt : v; } catch (e) { return dflt; } };
  const withTimeout = (p, ms, dflt) => new Promise((res) => {
    let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    setTimeout(() => fin(dflt), ms);
    try { Promise.resolve(p).then(fin, () => fin(dflt)); } catch (e) { fin(dflt); }
  });
  // call an SDK method that may throw or return a promise; resolves true on success, false on throw/reject/timeout
  const callOk = (fn, ms) => withTimeout(new Promise((res) => { try { Promise.resolve(fn()).then(() => res(true), () => res(false)); } catch (e) { res(false); } }), ms, false);
  const qs = () => safe(() => new URLSearchParams(location.search), new URLSearchParams());
  const cg = () => safe(() => window.CrazyGames && window.CrazyGames.SDK, null);
  const poki = () => safe(() => window.PokiSDK, null);

  // ---------- audio mute around ads ----------
  let muted = false, prevOn = null;
  function muteAudio() {
    if (muted) return; muted = true; safe(() => document.body.classList.add('ad-on')); // no taps on the game while an ad runs
    const A = window.MC_AUDIO; if (!A) return;
    if (typeof A.suspend === 'function') { safe(() => A.suspend()); return; }
    if (typeof A.setOn === 'function') { prevOn = safe(() => A.on, true); safe(() => A.setOn(false)); }
  }
  function unmuteAudio() {
    if (!muted) return; muted = false; safe(() => document.body.classList.remove('ad-on'));
    const A = window.MC_AUDIO; if (!A) return;
    if (typeof A.unsuspend === 'function') { safe(() => A.unsuspend()); return; }
    if (typeof A.setOn === 'function' && prevOn !== null) { safe(() => A.setOn(prevOn)); prevOn = null; }
  }

  function loadScript(url) {
    return withTimeout(new Promise((res) => {
      try {
        const s = document.createElement('script'); s.src = url; s.async = false;
        s.onload = () => res(true); s.onerror = () => res(false);
        (document.head || document.documentElement).appendChild(s);
      } catch (e) { res(false); }
    }), INIT_SAFETY_MS, false);
  }

  let initP = null, playing = false, loadingDone = false, lastMidgame = 0, adBusy = false;

  const P = {
    name: 'none',
    hasAds: false,
    get adPlaying() { return muted; },
    isAdBlocked: false,
    isInstantMultiplayer: false,

    init() {
      if (initP) return initP;
      initP = (async () => {
        try {
          const want = (qs().get('portal') || '').toLowerCase();
          if (SRC[want] && !(want === 'crazygames' ? cg() : poki())) await loadScript(SRC[want]);
          if (cg()) {
            const sdk = cg();
            const ok = await callOk(() => sdk.init(), INIT_SAFETY_MS);
            const env = safe(() => sdk.environment, 'crazygames');
            if (ok && env !== 'disabled') {
              P.name = 'crazygames'; P.hasAds = true;
              P.isInstantMultiplayer = !!safe(() => sdk.game.isInstantMultiplayer, false);
              const ab = await withTimeout(Promise.resolve(safe(() => sdk.ad.hasAdblock(), false)).catch(() => false), 3000, false);
              P.isAdBlocked = !!ab; if (P.isAdBlocked) P.hasAds = false;
            }
          } else if (poki()) {
            const sdk = poki();
            // Poki: continue to the game whether init succeeds or fails (catch = ad blocker).
            const ok = await callOk(() => sdk.init(), INIT_SAFETY_MS);
            P.name = 'poki'; P.hasAds = ok; P.isAdBlocked = !ok;
          }
        } catch (e) { /* stay 'none' */ }
      })();
      return initP;
    },

    loadingStart() {
      if (P.name === 'crazygames') safe(() => cg().game.loadingStart());
    },
    loadingStop() {
      if (loadingDone) return; loadingDone = true;
      if (P.name === 'crazygames') safe(() => cg().game.loadingStop());
      else if (P.name === 'poki') safe(() => poki().gameLoadingFinished());
    },

    gameplayStart() {
      if (playing) return; playing = true;
      if (P.name === 'crazygames') safe(() => cg().game.gameplayStart());
      else if (P.name === 'poki') safe(() => poki().gameplayStart());
    },
    gameplayStop() {
      if (!playing) return; playing = false;
      if (P.name === 'crazygames') safe(() => cg().game.gameplayStop());
      else if (P.name === 'poki') safe(() => poki().gameplayStop());
    },
    get isPlaying() { return playing; },

    happytime() {
      if (P.name === 'crazygames') safe(() => cg().game.happytime());
    },

    // Interstitial. Resolves when the ad is over (or skipped / rate-limited / no SDK).
    midgame() {
      const now = Date.now();
      // Poki paces commercialBreak itself, so only CrazyGames gets our own 3-minute gap
      if (!P.hasAds || adBusy || (P.name !== 'poki' && lastMidgame && now - lastMidgame < MIDGAME_GAP_MS)) return Promise.resolve();
      lastMidgame = now;
      return runAd((finish) => {
        muteAudio(); // mute before asking, not only when the ad starts
        if (P.name === 'crazygames') {
          cg().ad.requestAd('midgame', { adStarted: muteAudio, adFinished: () => finish(), adError: () => finish() });
        } else {
          Promise.resolve(poki().commercialBreak(muteAudio)).then(() => finish(), () => finish());
        }
      }, undefined);
    },

    // Rewarded. Resolves true only when the reward should be granted.
    rewarded() {
      if (!P.hasAds || adBusy) return Promise.resolve(false);
      return runAd((finish) => {
        muteAudio();
        if (P.name === 'crazygames') {
          cg().ad.requestAd('rewarded', { adStarted: muteAudio, adFinished: () => finish(true), adError: () => finish(false) });
        } else {
          Promise.resolve(poki().rewardedBreak(muteAudio)).then((ok) => finish(ok === true), () => finish(false));
        }
      }, false);
    },

    // ---------- multiplayer invites ----------
    inviteLink(code) {
      if (P.name !== 'crazygames' || !code) return null;
      const u = safe(() => cg().game.inviteLink({ room: String(code) }), null);
      return typeof u === 'string' ? u : null;
    },
    shareLink(code) {
      if (!code) return Promise.resolve(null);
      if (P.name === 'crazygames') return Promise.resolve(P.inviteLink(code));
      if (P.name === 'poki') {
        return withTimeout(Promise.resolve(safe(() => poki().shareableURL({ room: String(code) }), null)).then((u) => (typeof u === 'string' ? u : null), () => null), 5000, null);
      }
      return Promise.resolve(safe(() => { const u = new URL(location.href); u.search = ''; u.searchParams.set('room', String(code)); return u.href; }, null));
    },
    getInviteRoom() {
      let r = null;
      if (P.name === 'crazygames') r = safe(() => cg().game.getInviteParam('room'), null);
      else if (P.name === 'poki') r = safe(() => poki().getURLParam('room'), null);
      if (!r) r = qs().get('room');
      return r ? String(r) : null;
    },
    showInviteButton(code) {
      if (P.name !== 'crazygames' || !code) return null;
      const u = safe(() => cg().game.showInviteButton({ room: String(code) }), null);
      return typeof u === 'string' ? u : null;
    },
    hideInviteButton() {
      if (P.name === 'crazygames') safe(() => cg().game.hideInviteButton());
    },

    getUserName() {
      if (P.name !== 'crazygames') return Promise.resolve(null);
      if (!safe(() => cg().user.isUserAccountAvailable, false)) return Promise.resolve(null);
      return withTimeout(Promise.resolve(safe(() => cg().user.getUser(), null))
        .then((u) => (u && typeof u.username === 'string' && u.username) || null, () => null), 5000, null);
    },

    // ---------- save storage ----------
    saveGet(key) {
      if (P.name === 'crazygames' && safe(() => cg().data, null)) {
        const v = safe(() => cg().data.getItem(key), null);
        return v === null || v === undefined ? null : String(v);
      }
      return safe(() => localStorage.getItem(key), null);
    },
    saveSet(key, value) {
      const v = String(value);
      if (P.name === 'crazygames' && safe(() => cg().data, null)) { safe(() => cg().data.setItem(key, v)); return; }
      safe(() => localStorage.setItem(key, v));
    },
    saveRemove(key) {
      if (P.name === 'crazygames' && safe(() => cg().data, null)) { safe(() => cg().data.removeItem(key)); return; }
      safe(() => localStorage.removeItem(key));
    },

    isMobile() {
      return safe(() => {
        const t = cg() && cg().user && cg().user.systemInfo && cg().user.systemInfo.device && cg().user.systemInfo.device.type;
        if (P.name === 'crazygames' && t) return t !== 'desktop';
        if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return true;
        return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0);
      }, false);
    },
  };

  // Shared ad runner: stops gameplay during the ad, mutes, restores both, always resolves.
  function runAd(start, dflt) {
    adBusy = true;
    const wasPlaying = playing; P.gameplayStop();
    return new Promise((res) => {
      let done = false;
      const finish = (v) => {
        if (done) return; done = true; adBusy = false;
        unmuteAudio(); if (wasPlaying) P.gameplayStart();
        res(v === undefined ? dflt : v);
      };
      setTimeout(() => finish(dflt), AD_SAFETY_MS);
      try { start(finish); } catch (e) { finish(dflt); }
    });
  }

  window.MC_PORTAL = P;
  if (!window.MC_ADS) window.MC_ADS = P;
})();
