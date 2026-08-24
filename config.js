require('dotenv').config();
const path = require('path');

module.exports = {
  siteName: 'Bertold Goltz',
  siteTagline: 'Artwork',
  siteUrl: process.env.SITE_URL || 'https://bertoldgoltz.com',

  // Where the raw source images live on this machine.
  sourceRoot: 'C:\\Users\\andre\\Pictures\\I Can\'t Draw',

  // Output paths.
  contentDir: path.join(__dirname, 'content'),
  artworksFile: path.join(__dirname, 'content', 'artworks.json'),
  cacheDir: path.join(__dirname, '.cache'),
  distDir: path.join(__dirname, 'dist'),

  // Collections, in display order. `dir` is relative to sourceRoot.
  // `layout` = 'nested' means each subfolder is one artwork;
  // 'flat' means each image (after variant-collapsing) is one artwork.
  collections: [
    { id: 'initial-occurrences', dir: 'initial occurrences', title: 'Initial Occurrences', layout: 'flat' },
    { id: 'daylight', dir: 'daylight', title: 'Daylight', layout: 'flat' },
    { id: 'twilight', dir: 'twilight', title: 'Twilight', layout: 'flat' },
    { id: 'apophysis', dir: 'apophysis', title: 'Apophysis (Fractals)', layout: 'nested' },
  ],

  // Site navigation/browsing structure. Top nav is Home / Images / About;
  // "Images" hub links to these three groups.
  //   type 'group'   -> hub page linking to a few flat-grid collections
  //   type 'flat'    -> a single flat-grid collection
  //   type 'folders' -> browse the collection's artworks grouped by their
  //                     top-level source folder (folder hub -> per-folder grid)
  imagesNav: [
    { kind: 'group', id: 'drawings', title: 'Drawings', collectionIds: ['initial-occurrences', 'daylight', 'twilight'] },
    { kind: 'folders', id: 'apophysis', title: 'Apophysis Images', collectionId: 'apophysis' },
  ],

  // Filenames/extensions to ignore everywhere.
  ignoreNames: new Set(['thumbs.db', 'desktop.ini']),
  ignoreExtensions: new Set(['.db', '.ini', '.flame', '.psd', '.pdf', '.zip', '.docx', '.xlsx']),
  imageExtensions: new Set(['.jpg', '.jpeg', '.png', '.bmp', '.gif']),

  // Image output sizes.
  sizes: {
    thumb: { width: 600, webpQuality: 72, jpgQuality: 78 },
    display: { width: 2000, webpQuality: 80, jpgQuality: 82 },
  },

  // Rendered as-is (raw HTML) on the About page. Edit freely.
  aboutHtml: `
      <p>Over two decades of artistic excellence.</p>
      <p>Majestic, excelsior, splendid.</p>
  `,

  r2: {
    accountId: process.env.R2_ACCOUNT_ID,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucket: process.env.R2_BUCKET || 'bertoldgoltz-originals',
    publicBaseUrl: process.env.R2_PUBLIC_BASE_URL,
  },

  nfs: {
    host: process.env.NFS_SFTP_HOST,
    user: process.env.NFS_SFTP_USER,
    password: process.env.NFS_SFTP_PASSWORD,
    remotePath: process.env.NFS_REMOTE_PATH || '/home/public',
  },
};
