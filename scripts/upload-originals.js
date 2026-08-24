// Uploads each curated artwork's full-resolution original to Cloudflare R2,
// under the same deterministic key that build.js already used to compute
// "Download original" URLs. Skips objects that already exist with a
// matching size, so re-runs only push new/changed files.
const fs = require('fs');
const path = require('path');
const { S3Client, PutObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const config = require('../config');
const { extOf, r2KeyFor } = require('./util');
const { createProgressBar } = require('./progress');

const CONTENT_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
};

function requireR2Config() {
  const missing = [];
  if (!config.r2.accountId) missing.push('R2_ACCOUNT_ID');
  if (!config.r2.accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!config.r2.secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
  if (missing.length > 0) {
    console.error(`Missing R2 credentials: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env and fill in your Cloudflare R2 credentials, then re-run.');
    process.exit(1);
  }
}

async function main() {
  requireR2Config();

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${config.r2.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.r2.accessKeyId,
      secretAccessKey: config.r2.secretAccessKey,
    },
  });

  const raw = JSON.parse(fs.readFileSync(config.artworksFile, 'utf8'));
  const active = raw.filter((a) => !a.hidden && a.available !== false);

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  let bytes = 0;

  const bar = createProgressBar(active.length, 'Uploading    ');

  for (const artwork of active) {
    const sourceAbs = path.join(config.sourceRoot, artwork.primary.split('/').join(path.sep));
    if (!fs.existsSync(sourceAbs)) {
      console.warn(`\nSkipping ${artwork.id}: source file not found (${sourceAbs})`);
      failed += 1;
      bar.tick();
      continue;
    }

    const key = r2KeyFor(artwork);
    const stat = fs.statSync(sourceAbs);

    try {
      const head = await client.send(new HeadObjectCommand({ Bucket: config.r2.bucket, Key: key }));
      if (head.ContentLength === stat.size) {
        skipped += 1;
        bar.tick();
        continue;
      }
    } catch (err) {
      if (err.name !== 'NotFound' && err.$metadata?.httpStatusCode !== 404) {
        console.warn(`\nWarning checking ${key}: ${err.message}`);
      }
      // Not found (or check failed) — fall through to upload.
    }

    try {
      await client.send(
        new PutObjectCommand({
          Bucket: config.r2.bucket,
          Key: key,
          Body: fs.createReadStream(sourceAbs),
          ContentType: CONTENT_TYPES[extOf(sourceAbs)] || 'application/octet-stream',
          ContentLength: stat.size,
        })
      );
      uploaded += 1;
      bytes += stat.size;
      bar.tick(`${(stat.size / 1048576).toFixed(1)} MB`);
    } catch (err) {
      failed += 1;
      console.error(`\nFailed to upload ${key}: ${err.message}`);
      bar.tick();
    }
  }

  bar.done();
  console.log('');
  console.log(`Uploaded: ${uploaded} (${(bytes / 1048576).toFixed(1)} MB)`);
  console.log(`Already up to date: ${skipped}`);
  if (failed > 0) console.log(`Failed: ${failed}`);
  if (!config.r2.publicBaseUrl) {
    console.log('\nNote: R2_PUBLIC_BASE_URL is not set in .env — "Download original" links will not appear until it is.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
