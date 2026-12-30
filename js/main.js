// ---------------------------------------------------------------
// Product photo lightbox
//
// Each clickable photo is a <button class="product-photo"> with a
// data-images attribute listing one or more filenames, separated
// by commas: data-images="a.jpg,b.jpg,c.jpg"
//
// A piece with just one photo still works fine — clicking it opens
// the lightbox showing that single image, with the arrow buttons
// hidden since there's nowhere else to go.
// ---------------------------------------------------------------

const overlay = document.querySelector('.lightbox-overlay');

// Only run this script's logic on pages that actually have a
// lightbox in their HTML (every category page will, but this
// guards against errors if it's ever missing).
if (overlay) {
  const imgEl = overlay.querySelector('.lightbox-img');
  const counterEl = overlay.querySelector('.lightbox-counter');
  const prevBtn = overlay.querySelector('.lightbox-prev');
  const nextBtn = overlay.querySelector('.lightbox-next');
  const closeBtn = overlay.querySelector('.lightbox-close');

  let currentImages = [];
  let currentIndex = 0;

  // Balloons: a product-photo button can list photos that have a hook:
  //   data-balloons="images/a.jpg 590 472, images/b.jpg 975 512"
  // The two numbers are where the top of the hook is in that photo, in
  // the photo's own pixels (across, down). While the mouse is over the
  // photo (or after a tap on a phone) two balloons float up from there.
  let balloonHooks = {};
  imgEl.insertAdjacentHTML('afterend', `
    <svg class="lightbox-balloons" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="balloon-navy" cx="35%" cy="28%" r="75%">
          <stop offset="0" stop-color="#7f93cf"/><stop offset=".28" stop-color="#34477f"/><stop offset="1" stop-color="#141c3b"/>
        </radialGradient>
        <radialGradient id="balloon-silver" cx="35%" cy="28%" r="75%">
          <stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#cfd3da"/><stop offset="1" stop-color="#7d838f"/>
        </radialGradient>
      </defs>
      <g class="balloon-spot">
      <g class="balloon"><g class="balloon-sway">
        <path class="balloon-string" d="M155 -160 C 145 -92, 50 -82, 0 0"/>
        <path d="M155 -176 l-13 20 h26 z" fill="#8b919c"/>
        <ellipse cx="155" cy="-302" rx="106" ry="128" fill="url(#balloon-silver)"/>
        <ellipse cx="116" cy="-360" rx="17" ry="28" fill="#fff" opacity=".75" transform="rotate(28 116 -360)"/>
      </g></g>
      <g class="balloon balloon-late"><g class="balloon-sway">
        <path class="balloon-string" d="M-110 -136 C -105 -72, -30 -72, 0 0"/>
        <path d="M-110 -154 l-14 21 h28 z" fill="#1a2447"/>
        <ellipse cx="-110" cy="-294" rx="118" ry="142" fill="url(#balloon-navy)"/>
        <ellipse cx="-154" cy="-358" rx="18" ry="31" fill="#fff" opacity=".55" transform="rotate(28 -154 -358)"/>
      </g></g>
      </g>
    </svg>`);
  const balloonsEl = overlay.querySelector('.lightbox-balloons');
  const balloonSpot = balloonsEl.querySelector('.balloon-spot');

  // Lay the balloon drawing exactly over the photo, inside its border.
  function placeBalloons() {
    const hook = balloonHooks[currentImages[currentIndex]];
    const show = !overlay.hidden && hook !== undefined;
    balloonsEl.style.display = show ? 'block' : 'none';
    if (!show) return;
    // Size the balloons to fit in the space above the hook (the drawing
    // is 440 tall).
    const [x, y] = hook;
    balloonsEl.setAttribute('viewBox', `0 0 ${imgEl.naturalWidth} ${imgEl.naturalHeight}`);
    balloonSpot.setAttribute('transform', `translate(${x} ${y}) scale(${(y * 0.94) / 440})`);
    balloonsEl.style.left = `${imgEl.offsetLeft + imgEl.clientLeft}px`;
    balloonsEl.style.top = `${imgEl.offsetTop + imgEl.clientTop}px`;
    balloonsEl.style.width = `${imgEl.clientWidth}px`;
    balloonsEl.style.height = `${imgEl.clientHeight}px`;
  }

  imgEl.addEventListener('load', placeBalloons);
  window.addEventListener('resize', placeBalloons);

  function render() {
    balloonsEl.style.display = 'none'; // back once the new photo loads
    imgEl.src = currentImages[currentIndex];
    counterEl.textContent = currentImages.length > 1
      ? `${currentIndex + 1} / ${currentImages.length}`
      : '';
    // Hide the arrows entirely when there's only one photo —
    // nothing to navigate to.
    const multiple = currentImages.length > 1;
    prevBtn.hidden = !multiple;
    nextBtn.hidden = !multiple;
  }

  function open(images) {
    currentImages = images;
    currentIndex = 0;
    render();
    overlay.hidden = false;
  }

  function close() {
    overlay.hidden = true;
  }

  function showPrev() {
    currentIndex = (currentIndex - 1 + currentImages.length) % currentImages.length;
    render();
  }

  function showNext() {
    currentIndex = (currentIndex + 1) % currentImages.length;
    render();
  }

  // Event delegation: one listener on the whole page catches clicks
  // on ANY product-photo button, present now or added later, rather
  // than wiring up each one individually.
  document.addEventListener('click', (event) => {
    const photoBtn = event.target.closest('[data-images]');
    if (photoBtn) {
      const images = photoBtn.dataset.images.split(',').map((s) => s.trim());
      balloonHooks = {};
      (photoBtn.dataset.balloons || '').split(',').forEach((entry) => {
        const [photo, x, y] = entry.trim().split(/\s+/);
        if (photo) balloonHooks[photo] = [Number(x), Number(y)];
      });
      open(images);
    }
  });

  closeBtn.addEventListener('click', close);
  prevBtn.addEventListener('click', showPrev);
  nextBtn.addEventListener('click', showNext);

  // Click the dark background (not the image itself) to close.
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  // Keyboard support: Escape closes, arrow keys navigate.
  document.addEventListener('keydown', (event) => {
    if (overlay.hidden) return;
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowLeft') showPrev();
    if (event.key === 'ArrowRight') showNext();
  });
}

// ---------------------------------------------------------------
// Home page logo animation: replay on hover
//
// The hero logo is an SVG written straight into index.html. Its own
// CSS "draws" the spiral line by line when the page loads; here we
// restart that drawing each time the mouse moves onto the logo.
// ---------------------------------------------------------------

const heroLogo = document.querySelector('svg.hero-motif');

if (heroLogo) {
  // Swapping in a fresh copy of the logo's insides makes the browser
  // start the drawing animation again from the beginning.
  const logoMarkup = heroLogo.innerHTML;
  heroLogo.addEventListener('mouseenter', () => {
    heroLogo.innerHTML = logoMarkup;
  });
}
