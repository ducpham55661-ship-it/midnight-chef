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
  const SDK_REQUEST_TIMEOUT_MS = 5000;
  const PROFILE_RETRY_MS = [2000, 6000, 15000];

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

  let initP = null, playing = false, wantsGameplay = false, pageActive = !document.hidden;
  let loadingDone = false, lastMidgame = -Infinity, adBusy = false;
  let retryAdsAt = -Infinity, adsDisabled = false;
  let identifiedProfile = null, userName = null, warnedAboutSave = false;
  const saveProfiles = new Map(), pendingSaves = new Map(), memorySaves = new Map();
  const profileOf = (user) => user === null ? 'guest'
    : typeof user?.username === 'string' && user.username ? 'user:' + user.username : null;
  const fallbackKey = (profile, key) => 'mc:crazygames:' + JSON.stringify([profile, key]);
  const guestSdkKey = (key) => 'mc:guest:' + key;

  function watchProfile(sdk) {
    let generation = 0, retry;
    function identify(user) {
      const profile = profileOf(user);
      if (!profile) return false;
      generation++;
      clearTimeout(retry);
      identifiedProfile = profile;
      userName = user?.username ?? null;
      return true;
    }
    function lookup(attempt) {
      const started = generation;
      let timer = setTimeout(() => finish(undefined), SDK_REQUEST_TIMEOUT_MS);
      function finish(user) {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        if (started !== generation || identify(user)) return;
        if (attempt < PROFILE_RETRY_MS.length) {
          retry = setTimeout(() => lookup(attempt + 1), PROFILE_RETRY_MS[attempt]);
        }
      }
      Promise.resolve(safe(() => sdk.user.getUser())).then(finish, () => finish(undefined));
    }
    safe(() => sdk.user.addAuthListener(identify));
    if (identifiedProfile) return;
    if (safe(() => sdk.user.isUserAccountAvailable) === false) identify(null);
    else lookup(0);
  }

  const readSave = (raw) => {
    const data = safe(() => JSON.parse(raw), null);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  };
  function revision(value) {
    if (typeof value === 'string' && value.trim()) value = Number(value);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  function newerSave(value, stored) {
    if (value == null || value === stored) return false;
    const local = readSave(value), cloud = readSave(stored);
    if (!local) return !cloud;
    if (!cloud) return true;
    const lr = revision(local.runs) ?? 0, cr = revision(cloud.runs) ?? 0;
    if (lr !== cr) return lr > cr;
    return (revision(local.savedAt) ?? 0) > (revision(cloud.savedAt) ?? 0);
  }
  const readCache = (slot) => safe(() => localStorage.getItem(slot), undefined);
  const cachedSave = (slot) => memorySaves.get(slot) ?? readSave(readCache(slot));
  function cacheSave(slot, value, pending, guestImport = false) {
    const record = { value, pending, guestImport };
    if (safe(() => { localStorage.setItem(slot, JSON.stringify(record)); return true; }, false)) {
      memorySaves.delete(slot);
      return true;
    }
    memorySaves.set(slot, record);
    return false;
  }
  const hasSdkData = () => P.name === 'crazygames' && safe(() => {
    const data = cg()?.data;
    return typeof data?.getItem === 'function' && typeof data.setItem === 'function';
  }, false);
  const sdkSave = (key) => safe(() => {
    if (!hasSdkData()) return undefined;
    const value = cg().data.getItem(key);
    return value === null || typeof value === 'string' ? value : undefined;
  });
  const canUseSdk = (profile) => profile === identifiedProfile || (profile === 'guest' && !identifiedProfile);
  const shouldReplay = (cached, cloud) => (!cached.guestImport || cloud === null) && newerSave(cached.value, cloud);
  function profileSave(profile, key) {
    if (!canUseSdk(profile)) return undefined;
    if (profile !== 'guest') return sdkSave(key);
    const cloud = sdkSave(guestSdkKey(key));
    // Older guest saves used the account key. Only read it after the SDK confirms guest status.
    if (identifiedProfile === 'guest' && cloud !== undefined) {
      const legacy = sdkSave(key);
      if (legacy != null && (cloud === null || (readSave(legacy) && readSave(cloud) && newerSave(legacy, cloud)))) return legacy;
    }
    return cloud;
  }
  function warnAboutSave() {
    if (warnedAboutSave) return;
    warnedAboutSave = true;
    console.warn('Game save could not be persisted.');
  }

  function tryGuestImport(key, profile) {
    const slot = fallbackKey(profile, key), raw = readCache(slot), account = readSave(raw);
    // Both stores must be readable before the account can be verified empty.
    if (raw === undefined || (raw !== null && !account) || account?.value != null
      || memorySaves.get(slot)?.value != null || profileSave(profile, key) !== null) return false;
    const guest = cachedSave(fallbackKey('guest', key));
    const cloud = sdkSave(guestSdkKey(key));
    const value = newerSave(guest?.value, cloud) ? guest.value : cloud;
    saveProfiles.set(key, profile);
    if (value != null) saveForProfile(profile, key, value, true);
    return true;
  }
  function saveOwner(key) {
    if (!saveProfiles.has(key)) {
      const profile = identifiedProfile ?? 'guest';
      if (profile === 'guest' || !tryGuestImport(key, profile)) saveProfiles.set(key, profile);
    }
    return saveProfiles.get(key);
  }
  function saveForProfile(profile, key, value, guestImport) {
    const slot = fallbackKey(profile, key);
    cacheSave(slot, value, true, guestImport ?? (cachedSave(slot)?.guestImport === true));
    writeSdkSave(profile, key, slot, value);
  }

  function writeSdkSave(profile, key, slot, value) {
    const previous = pendingSaves.get(slot);
    const attempt = Promise.resolve(previous).then(async () => {
      const current = () => pendingSaves.get(slot) === attempt;
      let persisted = false;
      try {
        if (!current()) return;
        const cached = cachedSave(slot);
        if (cached?.pending !== true || cached.value !== value) return;
        const cloud = profileSave(profile, key);
        if (cloud === undefined) return; // Keep the pending save until the SDK can be read.
        const newer = shouldReplay(cached, cloud);
        if (newer) {
          const result = cg().data.setItem(profile === 'guest' ? guestSdkKey(key) : key, value);
          if (await withTimeout(result, SDK_REQUEST_TIMEOUT_MS, false) === false) return;
        }
        persisted = true;
        const latest = cachedSave(slot);
        if (current() && latest?.pending === true && latest.value === value) {
          cacheSave(slot, newer ? value : cloud, false);
        } else if (newer && cached.guestImport && latest?.guestImport) {
          // This import reached the account while a later edit was queued.
          cacheSave(slot, latest.value, true);
        }
      } catch (error) {
        // Leave the cache pending if SDK Data throws.
      } finally {
        if (current()) {
          if (!persisted && memorySaves.get(slot)?.pending) warnAboutSave();
          pendingSaves.delete(slot);
        }
      }
    });
    pendingSaves.set(slot, attempt);
  }

  function syncGameplay() {
    const active = wantsGameplay && pageActive && !adBusy;
    if (playing === active) return;
    playing = active;
    const event = active ? 'gameplayStart' : 'gameplayStop';
    if (P.name === 'crazygames') safe(() => cg().game[event]());
    else if (P.name === 'poki') safe(() => poki()[event]());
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
              watchProfile(sdk);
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
      wantsGameplay = true;
      syncGameplay();
    },
    gameplayStop() {
      wantsGameplay = false;
      syncGameplay();
    },
    setPageActive(active) { pageActive = active; syncGameplay(); },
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

    getUserName() { return Promise.resolve(userName); },

    // ---------- save storage ----------
    useAccountSave(key) {
      // The game calls this between runs, when it can replace the in-memory guest save.
      if (saveProfiles.get(key) !== 'guest' || !identifiedProfile || identifiedProfile === 'guest') return false;
      const cloud = profileSave(identifiedProfile, key);
      const cached = cachedSave(fallbackKey(identifiedProfile, key));
      if (cloud === undefined && cached?.value == null) return false;
      if (cloud === null && cached?.value == null && tryGuestImport(key, identifiedProfile)) return true;
      saveProfiles.set(key, identifiedProfile);
      return true;
    },
    saveGet(key) {
      const local = readCache(key);
      if (P.name !== 'crazygames') return local ?? null;
      const profile = saveOwner(key);
      const cloud = profileSave(profile, key);
      const slot = fallbackKey(profile, key), cached = cachedSave(slot);
      const replay = cached?.value != null && (cached.pending === true || cloud === null || readSave(cached.value))
        && shouldReplay(cached, cloud);
      const selected = cloud === undefined || replay ? cached?.value : cloud;
      // The plain key is also used before SDK Data is available. Keep it for the next outage.
      if (readSave(local) && newerSave(local, selected)) {
        if (cloud !== undefined) saveForProfile(profile, key, local, false);
        return local;
      }
      if (cloud === undefined) return selected ?? null;
      if (replay) {
        if (!pendingSaves.has(slot)) saveForProfile(profile, key, cached.value);
        return cached.value;
      }
      if (!pendingSaves.has(slot)) cacheSave(slot, cloud, false);
      return cloud;
    },
    saveSet(key, value) {
      const v = String(value);
      if (!hasSdkData()) {
        if (!safe(() => { localStorage.setItem(key, v); return true; }, false)) warnAboutSave();
        return;
      }
      saveForProfile(saveOwner(key), key, v);
    },
    saveRemove(key) {
      if (!safe(() => { localStorage.removeItem(key); return true; }, false)) warnAboutSave();
      if (P.name !== 'crazygames') return;
      const profile = saveOwner(key), slot = fallbackKey(profile, key);
      const removed = safe(() => { localStorage.removeItem(slot); return true; }, false);
      memorySaves.delete(slot);
      const removal = Promise.resolve(pendingSaves.get(slot)).then(async () => {
        if (!hasSdkData() || !canUseSdk(profile)) return removed;
        const result = cg().data.removeItem(profile === 'guest' ? guestSdkKey(key) : key);
        if (await withTimeout(result, SDK_REQUEST_TIMEOUT_MS, false) === false) return false;
        if (profile === 'guest' && identifiedProfile === 'guest') {
          return withTimeout(cg().data.removeItem(key), SDK_REQUEST_TIMEOUT_MS, false);
        }
        return true;
      }).catch(() => false);
      pendingSaves.set(slot, removal);
      removal.then((ok) => {
        if (ok === false) warnAboutSave();
        if (pendingSaves.get(slot) === removal) pendingSaves.delete(slot);
      });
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
    syncGameplay();
    return new Promise((res) => {
      let done = false;
      const finish = (v) => {
        if (done) return; done = true; adBusy = false;
        clearTimeout(timer);
        if (adPlaying) setAdPlaying(false);
        syncGameplay();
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
