// Plain template-literal HTML rendering — no framework, no build step beyond
// what build.js already does for images. Grid pages embed their own artwork
// JSON inline (rather than fetch()'ing a .json file) so the site also works
// when opened directly from disk via file:// during local preview.

const FAVICON = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='16' fill='%23111'/%3E%3Ctext x='50' y='68' font-size='60' text-anchor='middle' fill='%23e8b34a' font-family='Georgia,serif'%3EB%3C/text%3E%3C/svg%3E`;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// depth = how many directory levels below dist root this page lives at
// (0 for dist/foo.html, 1 for dist/apophysis/foo.html, ...).
function pageShell({ title, siteName, description, activeSection, bodyHtml, extraHead = '', depth = 0 }) {
  const prefix = depth > 0 ? '../'.repeat(depth) : '';

  const navItem = (id, label, href) =>
    `<a href="${prefix}${href}" class="nav-link${activeSection === id ? ' active' : ''}">${label}</a>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="icon" href="${FAVICON}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cinzel:wght@400;600;700&family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,500&display=swap">
<link rel="stylesheet" href="${prefix}styles.css">
${extraHead}
</head>
<body>
  <header class="site-header">
    <a class="site-title" href="${prefix}index.html">${escapeHtml(siteName)}</a>
    <nav class="site-nav">
        ${navItem('home', 'Home', 'index.html')}
        ${navItem('images', 'Images', 'images.html')}
        ${navItem('about', 'About', 'about.html')}
    </nav>
  </header>
  <main>
${bodyHtml}
  </main>
  <footer class="site-footer">
    <p>&copy; ${new Date().getFullYear()} ${escapeHtml(siteName)}</p>
  </footer>
  <script src="${prefix}gallery.js"></script>
</body>
</html>
`;
}

// items: [{ href, title, count, cover: {thumb:{jpg,webp,width,height}} | null }]
function renderCardGrid(items) {
  return items
    .map((item) => {
      const coverImg = item.cover
        ? `<img src="${item.cover.thumb.jpg}" srcset="${item.cover.thumb.webp} 1x" width="${item.cover.thumb.width}" height="${item.cover.thumb.height}" alt="${escapeHtml(item.title)}" loading="lazy">`
        : '<div class="cover-placeholder"></div>';
      return `      <a class="collection-card" href="${item.href}">
        <div class="collection-cover">${coverImg}</div>
        <div class="collection-meta">
          <h2>${escapeHtml(item.title)}</h2>
          <span class="collection-count">${item.count} piece${item.count === 1 ? '' : 's'}</span>
        </div>
      </a>`;
    })
    .join('\n');
}

// artworks: [{ id, title, thumb, display, originalUrl }]
// Image paths on artwork records are stored dist-root-relative; prefix them
// for pages that live below dist root (e.g. dist/apophysis/<folder>.html).
// Produces a self-contained grid + lightbox + embedded data block. The
// lightbox element IDs are page-unique, so only one of these belongs per page.
function buildGalleryMarkup(artworks, depth = 0) {
  const prefix = depth > 0 ? '../'.repeat(depth) : '';
  const withPrefixedPaths = artworks.map((a) => ({
    ...a,
    thumb: { ...a.thumb, jpg: prefix + a.thumb.jpg, webp: prefix + a.thumb.webp },
    display: { ...a.display, jpg: prefix + a.display.jpg, webp: prefix + a.display.webp },
  }));

  const dataJson = JSON.stringify(
    withPrefixedPaths.map((a) => ({
      id: a.id,
      title: a.title,
      thumb: a.thumb,
      display: a.display,
      originalUrl: a.originalUrl || null,
    }))
  );

  const gridItems = withPrefixedPaths
    .map(
      (a, i) => `        <button type="button" class="grid-item" data-index="${i}" aria-label="Open ${escapeHtml(a.title)}">
          <img src="${a.thumb.jpg}" srcset="${a.thumb.webp} 1x" width="${a.thumb.width}" height="${a.thumb.height}" alt="${escapeHtml(a.title)}" loading="lazy">
        </button>`
    )
    .join('\n');

  return `    <section class="grid" id="gallery-grid">
${gridItems}
    </section>
    <div id="lightbox" class="lightbox" hidden>
      <button type="button" class="lightbox-close" aria-label="Close">&times;</button>
      <button type="button" class="lightbox-prev" aria-label="Previous">&#8249;</button>
      <button type="button" class="lightbox-next" aria-label="Next">&#8250;</button>
      <div class="lightbox-content">
        <img id="lightbox-img" alt="">
        <div class="lightbox-caption">
          <span id="lightbox-title"></span>
          <a id="lightbox-download" href="#" download target="_blank" rel="noopener">Download original</a>
        </div>
      </div>
    </div>
    <script type="application/json" id="gallery-data">${dataJson}</script>`;
}

// Empty grid + the full artwork pool embedded as JSON. gallery.js picks a
// fresh random 10 from the pool on every page load (client-side, so it's
// different every visit — a static build can't do that server-side).
function buildRandomSection(pool) {
  const dataJson = JSON.stringify(
    pool.map((a) => ({
      id: a.id,
      title: a.title,
      thumb: a.thumb,
      display: a.display,
      originalUrl: a.originalUrl || null,
    }))
  );
  return `    <section class="collection-header">
      <h2>Random Selection</h2>
    </section>
    <section class="grid" id="random-grid"></section>
    <script type="application/json" id="random-pool-data">${dataJson}</script>`;
}

function renderHomePage({ siteName, siteTagline, recentArtworks = [], allArtworks = [] }) {
  const recentSection =
    recentArtworks.length > 0
      ? `    <section class="collection-header">
      <h2>Recently Added</h2>
    </section>
${buildGalleryMarkup(recentArtworks, 0)}`
      : '';

  const randomSection = allArtworks.length > 0 ? buildRandomSection(allArtworks) : '';

  const bodyHtml = `    <section class="hero">
      <h1>${escapeHtml(siteName)}</h1>
      <p class="tagline">${escapeHtml(siteTagline)}</p>
      <a class="cta-button" href="images.html">View Images</a>
    </section>
${recentSection}
${randomSection}`;

  return pageShell({
    title: siteName,
    siteName,
    description: `${siteName} — ${siteTagline}`,
    activeSection: 'home',
    bodyHtml,
    depth: 0,
  });
}

function renderImagesHubPage({ siteName, groups }) {
  const bodyHtml = `    <section class="collection-header">
      <h1>Images</h1>
    </section>
    <section class="collection-grid">
${renderCardGrid(groups)}
    </section>`;

  return pageShell({
    title: `Images — ${siteName}`,
    siteName,
    description: `Browse all artwork by ${siteName}.`,
    activeSection: 'images',
    bodyHtml,
    depth: 0,
  });
}

function renderDrawingsHubPage({ siteName, items }) {
  const bodyHtml = `    <section class="collection-header">
      <p class="breadcrumb"><a href="images.html">&larr; Images</a></p>
      <h1>Drawings</h1>
    </section>
    <section class="collection-grid">
${renderCardGrid(items)}
    </section>`;

  return pageShell({
    title: `Drawings — ${siteName}`,
    siteName,
    description: `Drawings by ${siteName}.`,
    activeSection: 'images',
    bodyHtml,
    depth: 0,
  });
}

function renderFolderHubPage({ siteName, title, items, depth = 0 }) {
  const bodyHtml = `    <section class="collection-header">
      <p class="breadcrumb"><a href="${depth > 0 ? '../' : ''}images.html">&larr; Images</a></p>
      <h1>${escapeHtml(title)}</h1>
      <p class="collection-count">${items.length} folder${items.length === 1 ? '' : 's'}</p>
    </section>
    <section class="collection-grid">
${renderCardGrid(items)}
    </section>`;

  return pageShell({
    title: `${title} — ${siteName}`,
    siteName,
    description: `${title} by ${siteName}.`,
    activeSection: 'images',
    bodyHtml,
    depth,
  });
}

// artworks: [{ id, title, thumb, display, originalUrl }]
// breadcrumb: optional { href, label } shown above the title
function renderGridPage({ siteName, title, artworks, breadcrumb, depth = 0 }) {
  const breadcrumbHtml = breadcrumb
    ? `<p class="breadcrumb"><a href="${breadcrumb.href}">&larr; ${escapeHtml(breadcrumb.label)}</a></p>`
    : '';

  const bodyHtml = `    <section class="collection-header">
      ${breadcrumbHtml}
      <h1>${escapeHtml(title)}</h1>
      <p class="collection-count">${artworks.length} piece${artworks.length === 1 ? '' : 's'}</p>
    </section>
${buildGalleryMarkup(artworks, depth)}`;

  return pageShell({
    title: `${title} — ${siteName}`,
    siteName,
    description: `${title} — a collection of ${artworks.length} artworks by ${siteName}.`,
    activeSection: 'images',
    bodyHtml,
    depth,
  });
}

function renderAboutPage({ siteName, aboutHtml }) {
  const bodyHtml = `    <section class="about">
      <h1>About</h1>
${aboutHtml}
    </section>`;

  return pageShell({
    title: `About — ${siteName}`,
    siteName,
    description: `About ${siteName}.`,
    activeSection: 'about',
    bodyHtml,
    depth: 0,
  });
}

module.exports = {
  renderHomePage,
  renderImagesHubPage,
  renderDrawingsHubPage,
  renderFolderHubPage,
  renderGridPage,
  renderAboutPage,
  escapeHtml,
};
