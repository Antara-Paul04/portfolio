/* Runs before the first paint to carry the covered wave between documents. */
(function () {
  'use strict';
  var root = document.documentElement;
  try {
    var pending = JSON.parse(sessionStorage.getItem('portfolio-page-wave') || 'null');
    sessionStorage.removeItem('portfolio-page-wave');
    if (pending && pending.to === location.pathname && Date.now() - pending.at < 12000 &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.add('wave-enter');
      root.dataset.waveDirection = pending.direction;
      // A failed script or interrupted navigation must never hide the page.
      window.pageWaveFailsafe = setTimeout(function () { root.classList.remove('wave-enter', 'wave-moving'); }, 4000);
    }
    if (sessionStorage.getItem('portfolio-page-hero-seen') === 'yes') root.classList.add('hero-seen');
  } catch (error) { /* Ordinary links still work when storage is unavailable. */ }
})();
