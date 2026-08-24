// Reads content/artworks.json, generates optimized web images (thumb +
// display, WebP + JPG fallback) for every curated primary image, and
// renders the static site into dist/. Re-runnable: unchanged source images
// are skipped via a content-signature cache in .cache/.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const config = require('../config');
const { extOf, r2KeyFor, slugify } = require('./util');
const { createProgressBar } = require('./progress');
const {
  renderHomePage,
  renderImagesHubPage,
  renderDrawingsHubPage,
  renderFolderHubPage,
  renderGridPage,
  renderAboutPage,
} = require('../src/template');

const CACHE_FILE = path.join(config.cacheDir, 'build-cache.json');

function loadCache() {
  if (!fs.existsSync(CACHE_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch (_) {
    return {};
  }
}

function saveCache(cache) {
  fs.mkdirSync(config.cacheDir, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

async function loadSharpBase(sourceAbs) {
  if (extOf(sourceAbs) === '.bmp') {
    const Jimp = require('jimp');
    const img = await Jimp.read(sourceAbs);
    const buffer = await img.getBufferAsync(Jimp.MIME_PNG);
    return sharp(buffer).rotate();
  }
  return sharp(sourceAbs).rotate();
}

async function renderSize(base, sizeCfg, outWebp, outJpg) {
  const resized = base.clone().resize({ width: sizeCfg.width, withoutEnlargement: true });
  const webpInfo = await resized
    .clone()
    .webp({ quality: sizeCfg.webpQuality })
    .toFile(outWebp);
  await resized
    .clone()
    .flatten({ background: '#0d0d0f' })
    .jpeg({ quality: sizeCfg.jpgQuality })
    .toFile(outJpg);
  return { width: webpInfo.width, height: webpInfo.height };
}

function distRelative(absPath) {
  return path.relative(config.distDir, absPath).split(path.sep).join('/');
}

async function processArtwork(artwork, cache, stats) {
  const sourceAbs = path.join(config.sourceRoot, artwork.primary.split('/').join(path.sep));
  if (!fs.existsSync(sourceAbs)) {
    stats.missing.push(artwork.id);
    return null;
  }

  const slug = artwork.id.slice(artwork.collection.length + 1);
  const outDir = path.join(config.distDir, 'img', artwork.collection);
  fs.mkdirSync(outDir, { recursive: true });

  const paths = {
    thumbWebp: path.join(outDir, `${slug}-thumb.webp`),
    thumbJpg: path.join(outDir, `${slug}-thumb.jpg`),
    displayWebp: path.join(outDir, `${slug}-display.webp`),
    displayJpg: path.join(outDir, `${slug}-display.jpg`),
  };

  const srcStat = fs.statSync(sourceAbs);
  const cacheKey = artwork.id;
  const cached = cache[cacheKey];
  const allOutputsExist = Object.values(paths).every((p) => fs.existsSync(p));

  let thumbDims;
  let displayDims;

  if (
    cached &&
    cached.primary === artwork.primary &&
    cached.mtimeMs === srcStat.mtimeMs &&
    cached.size === srcStat.size &&
    allOutputsExist
  ) {
    thumbDims = cached.thumbDims;
    displayDims = cached.displayDims;
    stats.cached += 1;
  } else {
    const base = await loadSharpBase(sourceAbs);
    thumbDims = await renderSize(base, config.sizes.thumb, paths.thumbWebp, paths.thumbJpg);
    displayDims = await renderSize(base, config.sizes.display, paths.displayWebp, paths.displayJpg);
    cache[cacheKey] = {
      primary: artwork.primary,
      mtimeMs: srcStat.mtimeMs,
      size: srcStat.size,
      thumbDims,
      displayDims,
    };
    stats.processed += 1;
  }

  const originalUrl = config.r2.publicBaseUrl
    ? `${config.r2.publicBaseUrl.replace(/\/$/, '')}/${r2KeyFor(artwork)}`
    : null;

  return {
    id: artwork.id,
    collection: artwork.collection,
    folder: artwork.folder,
    title: artwork.title,
    order: artwork.order,
    mtimeMs: srcStat.mtimeMs,
    thumb: {
      webp: distRelative(paths.thumbWebp),
      jpg: distRelative(paths.thumbJpg),
      width: thumbDims.width,
      height: thumbDims.height,
    },
    display: {
      webp: distRelative(paths.displayWebp),
      jpg: distRelative(paths.displayJpg),
      width: displayDims.width,
      height: displayDims.height,
    },
    originalUrl,
  };
}

async function main() {
  const raw = JSON.parse(fs.readFileSync(config.artworksFile, 'utf8'));
  const active = raw.filter((a) => !a.hidden && a.available !== false);
  const skippedHidden = raw.filter((a) => a.hidden).length;
  const skippedUnavailable = raw.filter((a) => a.available === false && !a.hidden).length;

  fs.mkdirSync(config.distDir, { recursive: true });
  fs.mkdirSync(path.join(config.distDir, 'data'), { recursive: true });

  const cache = loadCache();
  const stats = { processed: 0, cached: 0, missing: [] };

  const processed = [];
  const bar = createProgressBar(active.length, 'Building     ');
  for (const artwork of active) {
    const result = await processArtwork(artwork, cache, stats);
    if (result) processed.push(result);
    bar.tick(artwork.title.slice(0, 30));
  }
  bar.done();
  saveCache(cache);

  // Copy static assets.
  fs.copyFileSync(path.join(__dirname, '..', 'src', 'styles.css'), path.join(config.distDir, 'styles.css'));
  fs.copyFileSync(path.join(__dirname, '..', 'src', 'gallery.js'), path.join(config.distDir, 'gallery.js'));

  // Group by collection, in configured collection order and artwork order.
  const byCollection = new Map(config.collections.map((c) => [c.id, []]));
  for (const a of processed) {
    if (!byCollection.has(a.collection)) byCollection.set(a.collection, []);
    byCollection.get(a.collection).push(a);
  }
  for (const list of byCollection.values()) {
    list.sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
  }

  // Write combined data file (debugging / potential external use).
  fs.writeFileSync(
    path.join(config.distDir, 'data', 'gallery.json'),
    JSON.stringify(processed, null, 2)
  );

  const recentArtworks = [...processed].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 10);

  fs.writeFileSync(
    path.join(config.distDir, 'index.html'),
    renderHomePage({ siteName: config.siteName, siteTagline: config.siteTagline, recentArtworks, allArtworks: processed })
  );

  fs.writeFileSync(
    path.join(config.distDir, 'about.html'),
    renderAboutPage({ siteName: config.siteName, aboutHtml: config.aboutHtml })
  );

  // Flat-grid and folder-browsable collections, per config.imagesNav.
  const imagesGroups = [];

  for (const nav of config.imagesNav) {
    if (nav.kind === 'group') {
      // Order sub-collections by recency of their newest piece (each
      // collection's artworks are already newest-first internally).
      const sortedCollectionIds = [...nav.collectionIds].sort((cidA, cidB) => {
        const mtimeA = (byCollection.get(cidA) || [])[0]?.mtimeMs ?? 0;
        const mtimeB = (byCollection.get(cidB) || [])[0]?.mtimeMs ?? 0;
        return mtimeB - mtimeA;
      });
      const items = sortedCollectionIds.map((cid) => {
        const collection = config.collections.find((c) => c.id === cid);
        const artworks = byCollection.get(cid) || [];
        fs.writeFileSync(
          path.join(config.distDir, `${cid}.html`),
          renderGridPage({
            siteName: config.siteName,
            title: collection.title,
            artworks,
            breadcrumb: { href: `${nav.id}.html`, label: nav.title },
          })
        );
        return { href: `${cid}.html`, title: collection.title, count: artworks.length, cover: artworks[0] || null };
      });
      fs.writeFileSync(
        path.join(config.distDir, `${nav.id}.html`),
        renderDrawingsHubPage({ siteName: config.siteName, items })
      );
      const totalCount = items.reduce((sum, it) => sum + it.count, 0);
      imagesGroups.push({ href: `${nav.id}.html`, title: nav.title, count: totalCount, cover: items[0]?.cover || null });
    } else if (nav.kind === 'flat') {
      const collection = config.collections.find((c) => c.id === nav.collectionId);
      const artworks = byCollection.get(nav.collectionId) || [];
      fs.writeFileSync(
        path.join(config.distDir, `${nav.id}.html`),
        renderGridPage({
          siteName: config.siteName,
          title: collection.title,
          artworks,
          breadcrumb: { href: 'images.html', label: 'Images' },
        })
      );
      imagesGroups.push({ href: `${nav.id}.html`, title: nav.title, count: artworks.length, cover: artworks[0] || null });
    } else if (nav.kind === 'folders') {
      const artworks = byCollection.get(nav.collectionId) || [];
      const byFolder = new Map();
      for (const a of artworks) {
        const key = a.folder || '(unfiled)';
        if (!byFolder.has(key)) byFolder.set(key, []);
        byFolder.get(key).push(a);
      }

      const folderDir = path.join(config.distDir, nav.id);
      fs.mkdirSync(folderDir, { recursive: true });

      const usedSlugs = new Set();
      // Order folders by recency of their newest piece (each folder's
      // artworks are already newest-first internally).
      const folderNames = [...byFolder.keys()].sort(
        (a, b) => (byFolder.get(b)[0]?.mtimeMs ?? 0) - (byFolder.get(a)[0]?.mtimeMs ?? 0)
      );
      const items = folderNames.map((folderName) => {
        let slug = slugify(folderName);
        let n = 2;
        while (usedSlugs.has(slug)) {
          slug = `${slugify(folderName)}-${n}`;
          n += 1;
        }
        usedSlugs.add(slug);

        const folderArtworks = byFolder.get(folderName);
        fs.writeFileSync(
          path.join(folderDir, `${slug}.html`),
          renderGridPage({
            siteName: config.siteName,
            title: folderName,
            artworks: folderArtworks,
            breadcrumb: { href: '../' + `${nav.id}.html`, label: nav.title },
            depth: 1,
          })
        );
        return {
          href: `${nav.id}/${slug}.html`,
          title: folderName,
          count: folderArtworks.length,
          cover: folderArtworks[0] || null,
        };
      });

      fs.writeFileSync(
        path.join(config.distDir, `${nav.id}.html`),
        renderFolderHubPage({ siteName: config.siteName, title: nav.title, items })
      );
      const totalCount = artworks.length;
      imagesGroups.push({ href: `${nav.id}.html`, title: nav.title, count: totalCount, cover: items[0]?.cover || null });
    }
  }

  imagesGroups.sort((a, b) => (b.cover?.mtimeMs ?? 0) - (a.cover?.mtimeMs ?? 0));

  fs.writeFileSync(
    path.join(config.distDir, 'images.html'),
    renderImagesHubPage({ siteName: config.siteName, groups: imagesGroups })
  );

  console.log(`Processed: ${stats.processed} new/changed, ${stats.cached} cached, ${stats.missing.length} missing source files`);
  console.log(`Skipped: ${skippedHidden} hidden, ${skippedUnavailable} unavailable`);
  console.log(`Site artworks: ${processed.length}`);
  for (const g of imagesGroups) console.log(`  ${g.title}: ${g.count}`);
  if (stats.missing.length > 0) {
    console.log('\nMissing source files (primary file not found on disk):');
    for (const id of stats.missing) console.log('  - ' + id);
  }
  console.log(`\nOutput: ${config.distDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
