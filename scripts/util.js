const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

function walkEntries(dir) {
  return fs.readdirSync(dir, { withFileTypes: true });
}

function isIgnoredName(name, config) {
  const lower = name.toLowerCase();
  if (config.ignoreNames.has(lower)) return true;
  if (lower.startsWith('.')) return true;
  return false;
}

function extOf(name) {
  return path.extname(name).toLowerCase();
}

function isImageFile(name, config) {
  return config.imageExtensions.has(extOf(name));
}

function isIgnoredExt(name, config) {
  return config.ignoreExtensions.has(extOf(name));
}

// Returns { width, height } or null if it can't be read.
async function getImageDimensions(filePath) {
  try {
    const meta = await sharp(filePath).metadata();
    if (meta.width && meta.height) return { width: meta.width, height: meta.height };
  } catch (_) {
    // sharp can't decode this format (e.g. BMP) — fall back to jimp.
  }
  try {
    const Jimp = require('jimp');
    const img = await Jimp.read(filePath);
    return { width: img.bitmap.width, height: img.bitmap.height };
  } catch (_) {
    return null;
  }
}

function slugify(str) {
  return String(str)
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-') || 'untitled';
}

// Turn a filename base (no extension) into a display title.
// Words that already contain an uppercase letter are left alone (preserves
// acronyms / stylized caps); otherwise the first letter is capitalized.
function cleanTitle(rawBase) {
  let s = rawBase.replace(/_/g, ' ').replace(/\s{2,}/g, ' ').trim();
  s = s.replace(/[.\s]+$/g, '').trim();
  if (!s) return rawBase;
  return s
    .split(' ')
    .map((word) => {
      if (!word) return word;
      if (/[A-Z]/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

// Strip a single trailing "(...)" or "[...]" tag from a name (no extension).
// Returns { base, tag } — tag is null if there was no trailing bracket/paren.
function splitTrailingTag(nameNoExt) {
  const m = nameNoExt.match(/^(.*?)\s*[\(\[]([^()[\]]+)[\)\]]$/);
  if (!m) return { base: nameNoExt, tag: null };
  return { base: m[1].trim(), tag: m[2].trim() };
}

// Deterministic R2 object key for an artwork's full-resolution original.
// Shared by build.js (to embed a predictable download URL at build time,
// before the upload has necessarily happened) and upload-originals.js
// (to know exactly where to put the file).
function r2KeyFor(artwork) {
  const slug = artwork.id.slice(artwork.collection.length + 1);
  const ext = extOf(artwork.primary);
  return `${artwork.collection}/${slug}${ext}`;
}

module.exports = {
  walkEntries,
  isIgnoredName,
  isIgnoredExt,
  isImageFile,
  extOf,
  getImageDimensions,
  slugify,
  cleanTitle,
  splitTrailingTag,
  r2KeyFor,
};
