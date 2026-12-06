(function () {
  'use strict';
  var root = document.documentElement;
  var wave = document.querySelector('.page-wave');
  var gold = wave.querySelector('.page-wave__layer--gold');
  var red = wave.querySelector('.page-wave__layer--red');
  var reduced = matchMedia('(prefers-reduced-motion: reduce)');
  var order = { home: 0, work: 1, contact: 2 };
  var busy = false, animations = [], warmed = new Set(), revision = 0;
  var incoming = root.classList.contains('wave-enter');
  var focusOnArrival = incoming;

  function clearWave() {
    revision++;
    animations.forEach(function (animation) { animation.cancel(); });
    animations = [];
    root.classList.remove('wave-enter', 'wave-moving');
    clearTimeout(window.pageWaveFailsafe);
    busy = false;
  }
  function translate(amount) { return 'translate3d(0,' + amount + 'vh,0)'; }
  function move(layer, from, to, delay) {
    var animation = layer.animate([
      { transform: translate(from) }, { transform: translate(to) }
    ], { duration: 360, delay: delay, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'both' });
    animations.push(animation);
    return animation.finished.catch(function () {});
  }
  function reveal(direction) {
    if (reduced.matches) { clearWave(); return Promise.resolve(); }
    busy = true;
    var current = ++revision;
    root.classList.add('wave-moving');
    var destination = direction === 'back' ? 120 : -120;
    // Red leaves first, exposing a narrow gold edge before the page appears.
    return Promise.all([move(red, 0, destination, 0), move(gold, 0, destination, 55)]).then(function () {
      if (current !== revision) return;
      clearWave();
      if (focusOnArrival) document.querySelector('.page-main').focus({ preventScroll: true });
    });
  }
  function localLink(event) {
    var link = event.target.closest('a[data-page-link]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return null;
    var url = new URL(link.href);
    return url.origin === location.origin ? { link: link, url: url } : null;
  }
  function prefetch(event) {
    var target = localLink(event);
    if (!target || target.url.pathname === location.pathname || warmed.has(target.url.href)) return;
    warmed.add(target.url.href);
    var hint = document.createElement('link');
    hint.rel = 'prefetch'; hint.href = target.url.href; hint.as = 'document';
    document.head.appendChild(hint);
  }
  document.addEventListener('pointerover', prefetch, { passive: true });
  document.addEventListener('focusin', prefetch);
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var target = localLink(event);
    if (!target) return;
    if (target.url.pathname === location.pathname) { event.preventDefault(); return; }
    if (reduced.matches || !Element.prototype.animate) return;
    event.preventDefault();
    if (busy) return;
    busy = true;
    var current = ++revision;
    var direction = order[target.link.dataset.pageLink] < order[document.body.dataset.page] ? 'back' : 'forward';
    var start = direction === 'back' ? -120 : 120;
    root.classList.add('wave-moving');
    document.dispatchEvent(new Event('portfolio:page-leave'));
    Promise.all([move(gold, start, 0, 0), move(red, start, 0, 55)]).then(function () {
      if (current !== revision) return;
      try {
        sessionStorage.setItem('portfolio-page-wave', JSON.stringify({ to: target.url.pathname, direction: direction, at: Date.now() }));
      } catch (error) {}
      location.assign(target.url.href);
      window.pageWaveFailsafe = setTimeout(clearWave, 4000);
    });
  });
  // Native back/forward navigation remains native. A restored document must
  // release the outgoing wave, including browsers using a back-forward cache.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) {
      clearWave(); focusOnArrival = false;
      root.classList.add('wave-enter'); reveal('back');
    }
  });
  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && busy) clearWave();
  });
  reduced.addEventListener('change', function () { if (reduced.matches) clearWave(); });

  if (document.body.dataset.page === 'home') {
    try { sessionStorage.setItem('portfolio-page-hero-seen', 'yes'); } catch (error) {}
  }
  if (incoming) {
    // Let cached artwork and the project canvas get their first layout while
    // fully covered. Never wait for the decorative six-second home intro.
    var images = Array.from(document.querySelectorAll('.page-main img')).slice(0, 16);
    var ready = Promise.all(images.map(function (img) { return img.decode ? img.decode().catch(function () {}) : Promise.resolve(); }));
    Promise.race([ready, new Promise(function (resolve) { setTimeout(resolve, 450); })]).then(function () {
      requestAnimationFrame(function () { requestAnimationFrame(function () { reveal(root.dataset.waveDirection || 'forward'); }); });
    });
  }
})();
