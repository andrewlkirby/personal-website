// Walks the source image folders and builds/updates content/artworks.json —
// one curated entry per artwork. Safe to re-run: existing manual edits
// (title, primary pick, order, hidden) are preserved; only file-existence
// and the auto-computed variant lists are refreshed.
const fs = require('fs');
const path = require('path');
const config = require('../config');
const {
  walkEntries,
  isIgnoredName,
  isImageFile,
  extOf,
  slugify,
  cleanTitle,
  splitTrailingTag,
} = require('./util');
const { createProgressBar } = require('./progress');

const usedIds = new Set();
const notes = []; // review call-outs printed at the end

function toRelPath(absPath) {
  return path.relative(config.sourceRoot, absPath).split(path.sep).join('/');
}

function makeId(collectionId, title) {
  let base = `${collectionId}/${slugify(title)}`;
  let id = base;
  let n = 2;
  while (usedIds.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  usedIds.add(id);
  return id;
}

// Every image file directly inside a folder becomes its own artwork — no
// grouping/collapsing. Browsing a folder should show everything in it.
function listFolderImages(dirPath, files, collection, labelParts) {
  return files.map((filename) => {
    const titleSource = path.basename(filename, extOf(filename));
    const title = cleanTitle(titleSource);
    const id = makeId(collection.id, labelParts.join('-') + '-' + titleSource);
    return {
      id,
      collection: collection.id,
      folder: labelParts[0],
      title,
      primary: toRelPath(path.join(dirPath, filename)),
      original: toRelPath(path.join(dirPath, filename)),
      variants: [],
      sourceKind: 'folder-file',
      mtimeMs: fs.statSync(path.join(dirPath, filename)).mtimeMs,
      order: null,
      hidden: false,
    };
  });
}

// Recursively handles one directory as either:
//  - a pure grouping folder (no images directly, only subfolders) -> recurse
//  - a folder with images -> every image file becomes its own artwork
async function handleFolder(dirPath, collection, labelParts) {
  const entries = walkEntries(dirPath).filter((e) => !isIgnoredName(e.name, config));
  const subdirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);
  const imageFiles = files.filter((f) => isImageFile(f, config));

  const results = [];

  if (imageFiles.length === 0 && subdirs.length > 0) {
    for (const sub of subdirs) {
      results.push(...(await handleFolder(path.join(dirPath, sub), collection, [...labelParts, sub])));
    }
    return results;
  }

  if (imageFiles.length === 0) {
    notes.push(`[${collection.id}] "${labelParts.join(' / ')}" has no usable image files — skipped (source files only).`);
    return results;
  }

  results.push(...listFolderImages(dirPath, imageFiles, collection, labelParts));

  for (const sub of subdirs) {
    results.push(...(await handleFolder(path.join(dirPath, sub), collection, [...labelParts, sub])));
  }

  return results;
}

function groupFlatFiles(dirPath, files) {
  const groups = new Map(); // key -> [{filename, base, tag}]
  for (const filename of files) {
    const noExt = path.basename(filename, extOf(filename));
    const { base, tag } = splitTrailingTag(noExt);
    const key = base.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ filename, base, tag });
  }
  return groups;
}

function handleFlatFiles(dirPath, files, collection, labelParts = []) {
  const results = [];
  const groups = groupFlatFiles(dirPath, files);
  const prefix = labelParts.length > 0 ? labelParts.join(' — ') + ' — ' : '';

  for (const [, entries] of groups) {
    let primaryEntry;
    if (entries.length === 1) {
      primaryEntry = entries[0];
    } else {
      primaryEntry =
        entries.find((e) => e.tag === null) ||
        entries.find((e) => /clean/i.test(e.tag || '')) ||
        entries[0];
    }
    const variantEntries = entries.filter((e) => e !== primaryEntry);
    const titleSource = entries.length === 1
      ? path.basename(primaryEntry.filename, extOf(primaryEntry.filename))
      : primaryEntry.base;
    const title = cleanTitle(prefix + titleSource);
    const id = makeId(collection.id, prefix + titleSource);

    if (variantEntries.length > 0) {
      notes.push(
        `[${collection.id}] "${title}" -> picked "${primaryEntry.filename}" over ${variantEntries.length} variant(s): ${variantEntries.map((e) => e.filename).join(', ')}`
      );
    }

    results.push({
      id,
      collection: collection.id,
      folder: labelParts.length > 0 ? labelParts[0] : null,
      title,
      primary: toRelPath(path.join(dirPath, primaryEntry.filename)),
      original: toRelPath(path.join(dirPath, primaryEntry.filename)),
      variants: variantEntries.map((e) => toRelPath(path.join(dirPath, e.filename))),
      sourceKind: entries.length === 1 ? 'single-file' : 'file-group',
      mtimeMs: fs.statSync(path.join(dirPath, primaryEntry.filename)).mtimeMs,
      order: null,
      hidden: false,
    });
  }

  return results;
}

async function scanCollection(collection) {
  const dirPath = path.join(config.sourceRoot, collection.dir);
  if (!fs.existsSync(dirPath)) {
    notes.push(`[${collection.id}] source folder not found: ${dirPath}`);
    return [];
  }
  const entries = walkEntries(dirPath).filter((e) => !isIgnoredName(e.name, config));
  const subdirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);
  const imageFiles = files.filter((f) => isImageFile(f, config));

  const results = [];
  for (const sub of subdirs) {
    results.push(...(await handleFolder(path.join(dirPath, sub), collection, [sub])));
  }
  results.push(...handleFlatFiles(dirPath, imageFiles, collection));

  // Default ordering for fresh entries: newest source file first.
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  results.forEach((r, i) => {
    r.order = i;
  });

  return results;
}

function loadExisting() {
  if (!fs.existsSync(config.artworksFile)) return new Map();
  const raw = JSON.parse(fs.readFileSync(config.artworksFile, 'utf8'));
  return new Map(raw.map((a) => [a.id, a]));
}

function fileExists(relPath) {
  return fs.existsSync(path.join(config.sourceRoot, relPath.split('/').join(path.sep)));
}

function merge(freshList, existingMap) {
  const freshIds = new Set(freshList.map((a) => a.id));
  const merged = [];
  let newCount = 0;

  for (const fresh of freshList) {
    const existing = existingMap.get(fresh.id);
    if (!existing) {
      merged.push({ ...fresh, available: true });
      newCount += 1;
      continue;
    }
    // Preserve user-owned fields; refresh computed/structural fields.
    const primaryStillPresent = fileExists(existing.primary);
    merged.push({
      ...fresh,
      title: existing.title,
      order: existing.order,
      hidden: existing.hidden,
      primary: primaryStillPresent ? existing.primary : fresh.primary,
      original: existing.original || fresh.original,
      available: primaryStillPresent || fileExists(fresh.primary),
    });
  }

  let missingCount = 0;
  for (const [id, existing] of existingMap) {
    if (!freshIds.has(id)) {
      merged.push({ ...existing, available: false });
      missingCount += 1;
    }
  }

  return { merged, newCount, missingCount };
}

async function main() {
  fs.mkdirSync(config.contentDir, { recursive: true });

  let allFresh = [];
  const bar = createProgressBar(config.collections.length, 'Scanning     ');
  for (const collection of config.collections) {
    const artworks = await scanCollection(collection);
    allFresh = allFresh.concat(artworks);
    bar.tick(collection.title);
    console.log(`\n${collection.title}: ${artworks.length} artworks`);
  }
  bar.done();

  const existingMap = loadExisting();
  const { merged, newCount, missingCount } = merge(allFresh, existingMap);

  merged.sort((a, b) => {
    if (a.collection !== b.collection) return a.collection.localeCompare(b.collection);
    return (a.order ?? 0) - (b.order ?? 0);
  });

  fs.writeFileSync(config.artworksFile, JSON.stringify(merged, null, 2) + '\n');

  console.log('');
  console.log(`Total artworks: ${merged.length}`);
  console.log(`New: ${newCount}  Missing/removed from source: ${missingCount}`);
  console.log(`Written to ${config.artworksFile}`);

  if (notes.length > 0) {
    console.log('\nReview notes (auto-picks / skipped folders — edit content/artworks.json to override):');
    for (const n of notes) console.log('  - ' + n);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
