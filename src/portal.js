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
  const ADS_ENABLED = window.MC_ADS_ENABLED === true; // CrazyGames Basic Launch default
  const MIDGAME_GAP_MS = 3 * 60 * 1000; // our own limit: at most one midgame per 3 minutes
  const AD_START_TIMEOUT_MS = 8000;
  const AD_PLAY_TIMEOUT_MS = 120000;
  const INIT_SAFETY_MS = 8000;

  const safe = (fn, dflt) => { try { const v = fn(); return v === undefined ? dflt : v; } catch (e) { return dflt; } };
  const withTimeout = (p, ms, dflt) => new Promise((res) => {
    let done = false; const fin = (v) => { if (!done) { done = true; clearTimeout(timer); res(v); } };
    const timer = setTimeout(() => fin(dflt), ms);
    try { Promise.resolve(p).then(fin, () => fin(dflt)); } catch (e) { fin(dflt); }
  });
  // call an SDK method that may throw or return a promise; resolves true on success, false on throw/reject/timeout
  const callOk = (fn, ms) => withTimeout(new Promise((res) => { try { Promise.resolve(fn()).then(() => res(true), () => res(false)); } catch (e) { res(false); } }), ms, false);
  const qs = () => safe(() => new URLSearchParams(location.search), new URLSearchParams());
  const cg = () => safe(() => window.CrazyGames && window.CrazyGames.SDK, null);
  const poki = () => safe(() => window.PokiSDK, null);

  // SDK settings and ad callbacks can overlap. Keep sound suspended until both release it.
  let adPlaying = false, sdkMuted = false, audioMuted = false, prevOn = null;
  function syncAudioMute() {
    const mute = sdkMuted || adPlaying, A = window.MC_AUDIO;
    if (!A || mute === audioMuted) return;
    audioMuted = mute;
    if (typeof A.suspend === 'function' && typeof A.unsuspend === 'function') {
      safe(() => mute ? A.suspend('portal') : A.unsuspend('portal'));
    } else if (typeof A.setOn === 'function') {
      if (mute) { prevOn = safe(() => A.on, true); safe(() => A.setOn(false)); }
      else { safe(() => A.setOn(prevOn)); prevOn = null; }
    }
  }
  function setAdPlaying(playing) {
    adPlaying = playing;
    safe(() => playing ? document.body.classList.add('ad-on') : document.body.classList.remove('ad-on'));
    syncAudioMute();
  }
  function updateSdkSettings(settings) {
    if (typeof settings?.muteAudio !== 'boolean') return;
    sdkMuted = settings.muteAudio;
    syncAudioMute();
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

  let initP = null, playing = false, loadingDone = false, lastMidgame = -Infinity, adBusy = false;
  let retryAdsAt = -Infinity, adsDisabled = false;
  let saveProfile = null, profileChanged = false, userName = null;
  const pendingSaves = new Map();
  const profileOf = (user) => user === null ? 'guest'
    : typeof user?.username === 'string' && user.username ? 'user:' + user.username : null;
  const fallbackKey = (key) => 'mc:crazygames:' + JSON.stringify([saveProfile, key]);
  const readSave = (raw) => {
    const data = safe(() => JSON.parse(raw), null);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  };
  function revision(value) {
    if (typeof value === 'string' && value.trim()) value = Number(value);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  function newerSave(local, cloud) {
    if (!local) return false;
    if (!cloud) return true;
    const lr = revision(local.runs) ?? 0, cr = revision(cloud.runs) ?? 0;
    if (lr < cr) return false;
    const lt = revision(local.savedAt) ?? 0, ct = revision(cloud.savedAt);
    // A newer or equally dated SDK save vetoes a replay, even if the local run count is higher.
    if (ct !== null && ct >= lt) return false;
    return lr > cr || lt > (ct ?? 0);
  }
  const cachedSave = (slot) => readSave(safe(() => localStorage.getItem(slot), null));
  const cacheSave = (slot, value, pending) => safe(() => localStorage.setItem(slot, JSON.stringify({ value, pending })));
  const sdkSave = (key) => safe(() => cg().data.getItem(key), undefined);

  function writeSdkSave(key, slot, value, replay) {
    const previous = pendingSaves.get(key);
    const attempt = Promise.resolve(previous).then(async () => {
      const current = () => !profileChanged && pendingSaves.get(key) === attempt;
      try {
        if (!current()) return;
        const cached = cachedSave(slot);
        if ((replay || cached) && (cached?.pending !== true || cached.value !== value)) return;
        const cloud = sdkSave(key);
        if (cloud === undefined) return; // Reconcile again when the SDK save can be read.
        const newer = newerSave(readSave(value), readSave(cloud));
        if (newer && await cg().data.setItem(key, value) === false) throw new Error('SDK Data returned false');
        const latest = cachedSave(slot);
        if (current() && latest?.pending === true && latest.value === value) {
          cacheSave(slot, newer ? value : cloud, false);
        }
      } catch (error) {
        console.warn('CrazyGames SDK Data save failed; using localStorage.', error);
      } finally {
        if (pendingSaves.get(key) === attempt) pendingSaves.delete(key);
      }
    });
    pendingSaves.set(key, attempt);
  }

  const P = {
    name: 'none',
    get hasAds() {
      if (P.isAdBlocked || adsDisabled) return false;
      if (P.name === 'poki') return typeof poki()?.rewardedBreak === 'function';
      if (P.name !== 'crazygames' || !ADS_ENABLED) return false;
      return safe(() => {
        const sdk = cg(), ad = sdk.ad;
        return sdk.environment !== 'disabled' && !sdk.adsDisabled && !sdk.game?.adsDisabled
          && !ad?.adsDisabled && typeof ad?.requestAd === 'function';
      }, false);
    },
    get adPlaying() { return adPlaying; },
    get audioMuted() { return sdkMuted || adPlaying; },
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
              P.name = 'crazygames';
              P.isInstantMultiplayer = !!safe(() => sdk.game.isInstantMultiplayer, false);
              safe(() => sdk.game.addSettingsChangeListener(updateSdkSettings));
              updateSdkSettings(safe(() => sdk.game.settings, null));
              let authUser;
              safe(() => sdk.user.addAuthListener((user) => {
                authUser = user;
                // SDK Data reloads the page on login. Until then, this game still holds the old save.
                if (profileOf(user) !== saveProfile) profileChanged = true;
              }));
              const available = safe(() => sdk.user.isUserAccountAvailable, undefined);
              const initialUser = available === false ? null : await withTimeout(safe(() => sdk.user.getUser()), 5000, undefined);
              const user = authUser === undefined ? initialUser : authUser;
              saveProfile = profileOf(user);
              userName = saveProfile && user?.username || null;
              profileChanged = false;
              if (ADS_ENABLED) {
                P.isAdBlocked = true;
                const ab = await withTimeout(Promise.resolve(safe(() => sdk.ad.hasAdblock(), false)), 3000, false);
                P.isAdBlocked = !!ab;
              }
            }
          } else if (poki()) {
            const sdk = poki();
            // Poki: continue to the game whether init succeeds or fails (catch = ad blocker).
            const ok = await callOk(() => sdk.init(), INIT_SAFETY_MS);
            P.name = 'poki'; P.isAdBlocked = !ok;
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
      if (!P.hasAds || adBusy || now < retryAdsAt || (P.name !== 'poki' && now - lastMidgame < MIDGAME_GAP_MS)) return Promise.resolve();
      lastMidgame = now;
      return runAd((finish, fail, startAd) => {
        if (P.name === 'crazygames') {
          return cg().ad.requestAd('midgame', { adStarted: startAd, adFinished: () => finish(), adError: fail });
        } else {
          return Promise.resolve(poki().commercialBreak(startAd)).then(() => finish());
        }
      }, undefined);
    },

    // Rewarded. Resolves true only when the reward should be granted.
    rewarded() {
      if (!P.hasAds || adBusy || Date.now() < retryAdsAt) return Promise.resolve(false);
      return runAd((finish, fail, startAd) => {
        if (P.name === 'crazygames') {
          return cg().ad.requestAd('rewarded', { adStarted: startAd, adFinished: () => finish(P.hasAds), adError: fail });
        } else {
          return Promise.resolve(poki().rewardedBreak(startAd)).then((ok) => ok === true ? finish(true) : fail());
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

    getUserName() { return Promise.resolve(profileChanged ? null : userName); },

    // ---------- save storage ----------
    saveGet(key) {
      if (P.name !== 'crazygames') return safe(() => localStorage.getItem(key), null);
      if (profileChanged) return null;
      const cloud = sdkSave(key);
      const cloudData = readSave(cloud);
      if (!saveProfile) return cloudData ? cloud : null;
      const slot = fallbackKey(key), cached = cachedSave(slot);
      if (cloud === undefined) return cached?.value ?? null;
      if (cached?.pending === true && newerSave(readSave(cached.value), cloudData)) {
        if (!pendingSaves.has(key)) writeSdkSave(key, slot, cached.value, true);
        return cached.value;
      }
      if (!pendingSaves.has(key)) cacheSave(slot, cloudData ? cloud : null, false);
      return cloudData ? cloud : null;
    },
    saveSet(key, value) {
      const v = String(value);
      if (P.name !== 'crazygames') { safe(() => localStorage.setItem(key, v)); return; }
      if (!saveProfile || profileChanged) return;
      const slot = fallbackKey(key);
      cacheSave(slot, v, true);
      writeSdkSave(key, slot, v, false);
    },
    saveRemove(key) {
      if (P.name !== 'crazygames') { safe(() => localStorage.removeItem(key)); return; }
      if (!saveProfile || profileChanged) return;
      safe(() => localStorage.removeItem(fallbackKey(key)));
      const removal = Promise.resolve(pendingSaves.get(key)).then(() => {
        if (!profileChanged) return cg().data.removeItem(key);
      }).catch(() => {});
      pendingSaves.set(key, removal);
      removal.then(() => { if (pendingSaves.get(key) === removal) pendingSaves.delete(key); });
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
        clearTimeout(timer);
        if (adPlaying) setAdPlaying(false);
        if (wasPlaying) P.gameplayStart();
        res(v === undefined ? dflt : v);
      };
      const fail = (error) => {
        if (done) return;
        if (error === 'adsDisabled' || error?.code === 'adsDisabled' || error?.adsDisabled === true) adsDisabled = true;
        else retryAdsAt = Date.now() + MIDGAME_GAP_MS;
        finish(dflt);
      };
      let timer = setTimeout(fail, AD_START_TIMEOUT_MS);
      const startAd = () => {
        if (done || adPlaying) return;
        clearTimeout(timer);
        timer = setTimeout(fail, AD_PLAY_TIMEOUT_MS);
        setAdPlaying(true);
      };
      try {
        const result = start(finish, fail, startAd);
        const check = (v) => { if (v === false || typeof v === 'string' || v?.code || v?.adsDisabled === true) fail(v); };
        if (typeof result?.then === 'function') Promise.resolve(result).then(check, fail);
        else check(result);
      } catch (e) { fail(e); }
    });
  }

  window.MC_PORTAL = P;
  if (!window.MC_ADS) window.MC_ADS = P;
})();
