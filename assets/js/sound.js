/* The selected cbrews chain recording, once per deliberate site-wide tap.
   Original recording and CC0 provenance: assets/audio/LICENSE.txt. */
(function () {
  'use strict';
  var Audio = window.AudioContext || window.webkitAudioContext;
  var buttons = Array.from(document.querySelectorAll('[data-sound-toggle]'));
  if (!Audio || !buttons.length) return;
  var context, buffer, loading, voice = null, voices = new Set(), fadeUntil = 0;
  var enabled = true, revision = 0, pointer = new Map(), released = null;
  var preference = 'antara-portfolio-sound';
  var url = new URL('../audio/chain-jingle.wav?v=83', document.currentScript.src).href;
  try { enabled = localStorage.getItem(preference) !== 'off'; } catch (error) {}

  function update() {
    buttons.forEach(function (button) {
      button.hidden = false;
      button.setAttribute('aria-pressed', String(enabled));
      button.querySelector('[data-sound-label]').textContent = enabled ? 'Sound on' : 'Sound off';
      button.title = enabled ? 'Mute sound effects' : 'Enable sound effects';
    });
  }
  function stopAll() {
    revision++;
    voices.forEach(function (item) { item.source.stop(); });
    voice = null; fadeUntil = 0;
  }
  function prepare() {
    if (!context) context = new Audio({ latencyHint: 'interactive' });
    if (buffer) return Promise.resolve();
    if (!loading) loading = fetch(url).then(function (response) {
      if (!response.ok) throw new Error('Jingle recording unavailable');
      return response.arrayBuffer();
    }).then(function (data) { return context.decodeAudioData(data); }).then(function (decoded) {
      buffer = decoded;
    }).catch(function (error) { loading = null; throw error; });
    return loading;
  }
  function unlock() {
    try {
      var ready = prepare();
      return Promise.all([context.resume(), ready]);
    } catch (error) { return Promise.reject(error); }
  }
  function play() {
    if (!enabled || document.hidden || !buffer || context.state !== 'running') return;
    var now = context.currentTime;
    if (voice) {
      if (voice.startAt > now) {
        // Replace a pending retrigger, without leaving a playback queue.
        voice.source.stop(now);
      } else {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(1, now);
        voice.gain.gain.linearRampToValueAtTime(0, now + .006);
        voice.source.stop(now + .006);
        fadeUntil = now + .006;
      }
    }
    var source = context.createBufferSource(), gain = context.createGain();
    var startAt = Math.max(now, fadeUntil);
    var next = { source: source, gain: gain, startAt: startAt };
    source.buffer = buffer; source.connect(gain); gain.connect(context.destination);
    source.onended = function () {
      source.disconnect(); gain.disconnect(); voices.delete(next);
      if (voice === next) voice = null;
    };
    voices.add(next); voice = next;
    // The previous voice ends before the next begins: never layered jingles.
    source.start(startAt);
  }
  function tap() {
    if (!enabled || document.hidden) return;
    var current = ++revision, time = performance.now();
    if (buffer && context && context.state === 'running') { play(); return; }
    unlock().then(function () {
      // Only the newest gesture can finish unlocking; discard stale taps.
      if (current === revision && performance.now() - time < 150) play();
    }).catch(function () {});
  }
  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem(preference, enabled ? 'on' : 'off'); } catch (error) {}
    update();
    if (enabled) tap(); else stopAll();
  }
  function announceTap(event) {
    document.dispatchEvent(new CustomEvent('portfolio:tap', { detail: {
      pointerType: event.pointerType || (event.detail ? 'mouse' : 'keyboard')
    } }));
  }

  // Play on a completed pointer tap, including empty backgrounds and canvases.
  // The click fallback handles keyboard activation without replaying pointer taps.
  document.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return;
    released = null;
    var touch = { x: event.clientX, y: event.clientY, moved: false };
    pointer.set(event.pointerId, touch);
    if (pointer.size > 1) pointer.forEach(function (item) { item.moved = true; });
    if (enabled && !event.target.closest('[data-sound-toggle]')) unlock().catch(function () {});
  }, { capture: true, passive: true });
  document.addEventListener('pointermove', function (event) {
    var item = pointer.get(event.pointerId);
    if (item && Math.hypot(event.clientX - item.x, event.clientY - item.y) >= 8) item.moved = true;
  }, { capture: true, passive: true });
  function release(event) {
    var item = pointer.get(event.pointerId);
    if (!item) return;
    item.moved = item.moved || event.type === 'pointercancel' ||
      Math.hypot(event.clientX - item.x, event.clientY - item.y) >= 8;
    var handled = event.type === 'pointerup' && !item.moved && !event.target.closest('[data-sound-toggle]');
    released = { id: event.pointerId, moved: item.moved, handled: handled, at: performance.now() };
    pointer.delete(event.pointerId);
    if (handled) { announceTap(event); tap(); }
  }
  document.addEventListener('pointerup', release, { capture: true, passive: true });
  document.addEventListener('pointercancel', release, { capture: true, passive: true });
  ['scroll', 'wheel', 'dragstart'].forEach(function (name) {
    document.addEventListener(name, function () {
      pointer.forEach(function (item) { item.moved = true; });
    }, { capture: true, passive: true });
  });
  document.addEventListener('click', function (event) {
    if (event.button !== 0) return;
    var gesture = released; released = null;
    if (event.detail !== 0 && gesture && performance.now() - gesture.at < 800 && (gesture.moved || gesture.handled)) return;
    announceTap(event);
    if (event.target.closest('[data-sound-toggle]')) { toggle(); return; }
    tap();
  }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopAll(); pointer.clear(); released = null;
      if (context) context.suspend().catch(function () {});
    }
  });
  window.addEventListener('pagehide', function () { stopAll(); pointer.clear(); });
  window.addEventListener('storage', function (event) {
    if (event.key !== preference) return;
    enabled = event.newValue !== 'off'; update();
    if (!enabled) stopAll();
  });
  update();
  // Pre-decode locally for a prompt first tap; no audio starts on page load.
  prepare().catch(function () { console.warn('The tap recording could not load.'); });
})();
