/* About: native photo browsing and a keyboard-accessible reading gallery. */
(function () {
  'use strict';
  var section = document.querySelector('.about');
  var rail = document.querySelector('.about__photo-rail');
  var album = document.querySelector('.about-album');
  if (!section || !rail || !album) return;
  var reduced = matchMedia('(prefers-reduced-motion: reduce)');
  var drag = null, suppressClick = false;
  rail.addEventListener('pointerdown', function (event) {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, start: rail.scrollLeft, moved: false };
    rail.classList.add('is-pointer');
  });
  rail.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(event.clientX - drag.x) > 6) {
      drag.moved = true;
      rail.setPointerCapture(event.pointerId);
      rail.classList.add('is-dragging');
    }
    if (drag.moved) rail.scrollLeft = drag.start + drag.x - event.clientX;
  });
  function release(event) {
    if (!drag || event.pointerId !== drag.id) return;
    var id = drag.id;
    suppressClick = drag.moved;
    drag = null;
    rail.classList.remove('is-dragging');
    if (rail.hasPointerCapture(id)) rail.releasePointerCapture(id);
    // A click follows pointerup. Dragging must never open the image.
    setTimeout(function () { suppressClick = false; }, 0);
  }
  rail.addEventListener('pointerup', release);
  rail.addEventListener('pointercancel', release);
  rail.addEventListener('lostpointercapture', release);
  rail.addEventListener('pointerleave', function (event) { if (drag && !drag.moved) release(event); });
  rail.addEventListener('dragstart', function (event) { event.preventDefault(); });
  rail.addEventListener('blur', function () { rail.classList.remove('is-pointer'); });
  rail.addEventListener('wheel', function (event) {
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey) event.stopPropagation();
  }, { passive: true });
  rail.addEventListener('keydown', function (event) {
    rail.classList.remove('is-pointer');
    var destination;
    if (event.key === 'ArrowRight') destination = rail.scrollLeft + rail.clientWidth * .65;
    else if (event.key === 'ArrowLeft') destination = rail.scrollLeft - rail.clientWidth * .65;
    else if (event.key === 'Home') destination = 0;
    else if (event.key === 'End') destination = rail.scrollWidth - rail.clientWidth;
    else return;
    event.preventDefault();
    rail.scrollTo({ left: destination, behavior: reduced.matches ? 'instant' : 'smooth' });
  });

  var photoNames = ['cafe', 'doorway', 'sketchbook', 'courtyard', 'coast', 'balcony'];
  var captions = ['A slow morning', 'Colour, everywhere', 'Things in progress', 'A little green', 'Away from the screen', 'Looking a little closer'];
  var collections = {
    personal: {
      title: 'A few frames in between.',
      description: 'A space for the people, places and everyday moments behind the work. These are placeholder photographs while the personal album takes shape.',
      photos: photoNames.map(function (name, i) { return { src: 'assets/img/about-placeholders/' + name + '.jpg', caption: captions[i] + ' · Placeholder photo' }; })
    },
    lettering: {
      title: 'Drawn to letterforms.',
      description: 'An exploration of Devanagari-inspired shapes, warm colours and the personality of a word. These are the original letterforms from this portfolio.',
      photos: [
        { src: 'assets/img/designer-colour.svg', caption: 'Designer · Lettering study' },
        { src: 'assets/img/creator-word.svg', caption: 'Creator · Lettering study' },
        { src: 'assets/img/builder-word.svg', caption: 'Builder · Lettering study' }
      ]
    },
    illustration: {
      title: 'Room for a little play.',
      description: 'The girls, flowers and small details that make this portfolio feel like mine. A closer look at the illustrations behind the landing page.',
      photos: [
        { src: 'assets/img/photo-main.png', caption: 'The lotus illustration' },
        { src: 'assets/img/photo-detail.png', caption: 'The winking illustration' }
      ]
    }
  };
  var current = null, index = 0, opener = null, priorOverflow = '';
  var image = album.querySelector('.about-album__image');
  var caption = album.querySelector('.about-album__caption');
  var thumbnails = album.querySelector('.about-album__thumbnails');
  var prev = album.querySelector('[data-about-prev]');
  var next = album.querySelector('[data-about-next]');
  function showPhoto(nextIndex, animate) {
    index = Math.max(0, Math.min(current.photos.length - 1, nextIndex));
    var photo = current.photos[index];
    image.src = photo.src;
    image.alt = photo.caption;
    caption.textContent = photo.caption;
    album.querySelector('.about-album__count').textContent = (index + 1) + ' / ' + current.photos.length;
    prev.disabled = index === 0;
    next.disabled = index === current.photos.length - 1;
    Array.prototype.forEach.call(thumbnails.children, function (button, i) {
      button.setAttribute('aria-current', String(i === index));
    });
    if (animate && !reduced.matches) image.animate([{ opacity: .35, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 260, easing: 'ease-out' });
  }
  function openAlbum(button) {
    current = collections[button.dataset.aboutOpen];
    if (!current) return;
    opener = button;
    album.querySelector('#about-album-title').textContent = current.title;
    album.querySelector('.about-album__description').textContent = current.description;
    thumbnails.replaceChildren();
    current.photos.forEach(function (photo, i) {
      var thumb = document.createElement('button');
      thumb.type = 'button';
      thumb.setAttribute('aria-label', 'View ' + photo.caption);
      var img = document.createElement('img');
      img.src = photo.src; img.alt = ''; img.decoding = 'async';
      thumb.appendChild(img);
      thumb.addEventListener('click', function () { showPhoto(i, true); });
      thumbnails.appendChild(thumb);
    });
    showPhoto(Number(button.dataset.aboutIndex) || 0, false);
    priorOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    album.showModal();
  }
  section.addEventListener('click', function (event) {
    var button = event.target.closest('[data-about-open]');
    if (!button) return;
    if (suppressClick) { event.preventDefault(); return; }
    openAlbum(button);
  });
  album.querySelector('.about-album__close').addEventListener('click', function () { album.close(); });
  album.addEventListener('close', function () {
    document.body.style.overflow = priorOverflow;
    if (opener) opener.focus({ preventScroll: true });
  });
  // Keep the page's custom wheel handling outside this native modal.
  album.addEventListener('wheel', function (event) { event.stopPropagation(); }, { passive: true });
  prev.addEventListener('click', function () { showPhoto(index - 1, true); });
  next.addEventListener('click', function () { showPhoto(index + 1, true); });
  album.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowLeft') { event.preventDefault(); showPhoto(index - 1, true); }
    if (event.key === 'ArrowRight') { event.preventDefault(); showPhoto(index + 1, true); }
  });
  var touch = null;
  album.querySelector('.about-album__image-wrap').addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'touch') touch = { x: event.clientX, y: event.clientY };
  });
  album.querySelector('.about-album__image-wrap').addEventListener('pointerup', function (event) {
    if (!touch) return;
    var dx = event.clientX - touch.x, dy = event.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) showPhoto(index + (dx < 0 ? 1 : -1), true);
  });
  album.querySelector('.about-album__image-wrap').addEventListener('pointercancel', function () { touch = null; });
})();
