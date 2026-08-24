(function () {
  const dataEl = document.getElementById('gallery-data');
  if (!dataEl) return; // index/about pages have no gallery

  const artworks = JSON.parse(dataEl.textContent);
  const grid = document.getElementById('gallery-grid');
  const lightbox = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  const titleEl = document.getElementById('lightbox-title');
  const downloadEl = document.getElementById('lightbox-download');
  const closeBtn = lightbox.querySelector('.lightbox-close');
  const prevBtn = lightbox.querySelector('.lightbox-prev');
  const nextBtn = lightbox.querySelector('.lightbox-next');

  let currentIndex = -1;
  let lastFocused = null;

  function show(index) {
    const n = artworks.length;
    currentIndex = ((index % n) + n) % n;
    const a = artworks[currentIndex];
    img.src = a.display.jpg;
    img.alt = a.title;
    titleEl.textContent = a.title;
    if (a.originalUrl) {
      downloadEl.href = a.originalUrl;
      downloadEl.hidden = false;
    } else {
      downloadEl.hidden = true;
    }
  }

  function open(index) {
    lastFocused = document.activeElement;
    show(index);
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('lightbox-open');
    closeBtn.focus();
  }

  function close() {
    lightbox.hidden = true;
    document.body.style.overflow = '';
    document.body.classList.remove('lightbox-open');
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  function handleGridClick(e) {
    const btn = e.target.closest('.grid-item');
    if (!btn) return;
    open(Number(btn.dataset.index));
  }

  grid.addEventListener('click', handleGridClick);

  // Optional random section (currently just the home page): a larger pool
  // is embedded separately, and on every page load we shuffle it and render
  // a fresh random set of thumbnails — so it's genuinely different each visit,
  // not just fixed at build time. Picks feed into the same lightbox/artworks
  // array as everything else, just appended after it.
  const poolEl = document.getElementById('random-pool-data');
  const randomGrid = document.getElementById('random-grid');
  if (poolEl && randomGrid) {
    function sampleRandom(arr, n) {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy.slice(0, n);
    }

    const pool = JSON.parse(poolEl.textContent);
    const shownIds = new Set(artworks.map((a) => a.id));
    const candidates = pool.filter((a) => !shownIds.has(a.id));
    const picked = sampleRandom(candidates, Math.min(10, candidates.length));

    for (const a of picked) {
      const index = artworks.length;
      artworks.push(a);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'grid-item';
      btn.dataset.index = String(index);
      btn.setAttribute('aria-label', 'Open ' + a.title);

      const imgEl = document.createElement('img');
      imgEl.src = a.thumb.jpg;
      imgEl.srcset = a.thumb.webp + ' 1x';
      imgEl.width = a.thumb.width;
      imgEl.height = a.thumb.height;
      imgEl.alt = a.title;
      imgEl.loading = 'lazy';

      btn.appendChild(imgEl);
      randomGrid.appendChild(btn);
    }

    randomGrid.addEventListener('click', handleGridClick);
  }

  closeBtn.addEventListener('click', close);
  prevBtn.addEventListener('click', () => show(currentIndex - 1));
  nextBtn.addEventListener('click', () => show(currentIndex + 1));

  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) close();
  });

  document.addEventListener('keydown', (e) => {
    if (lightbox.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(currentIndex - 1);
    else if (e.key === 'ArrowRight') show(currentIndex + 1);
  });
})();
