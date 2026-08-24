// Mirrors dist/ to the NearlyFreeSpeech.NET web root over SFTP. Skips
// remote files whose size already matches the local file, so repeat
// deploys after a small edit only push what changed.
const fs = require('fs');
const path = require('path');
const Client = require('ssh2-sftp-client');
const config = require('../config');
const { createProgressBar } = require('./progress');

function requireNfsConfig() {
  const missing = [];
  if (!config.nfs.host) missing.push('NFS_SFTP_HOST');
  if (!config.nfs.user) missing.push('NFS_SFTP_USER');
  if (!config.nfs.password) missing.push('NFS_SFTP_PASSWORD');
  if (missing.length > 0) {
    console.error(`Missing NFS SFTP credentials: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env and fill in your NearlyFreeSpeech.NET SFTP credentials, then re-run.');
    process.exit(1);
  }
}

function walkLocal(dir, base) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkLocal(abs, base));
    } else {
      const rel = path.relative(base, abs).split(path.sep).join('/');
      results.push({ abs, rel });
    }
  }
  return results;
}

async function main() {
  requireNfsConfig();

  if (!fs.existsSync(config.distDir)) {
    console.error(`${config.distDir} does not exist — run "npm run build" first.`);
    process.exit(1);
  }

  const files = walkLocal(config.distDir, config.distDir);
  const sftp = new Client();

  await sftp.connect({
    host: config.nfs.host,
    port: 22,
    username: config.nfs.user,
    password: config.nfs.password,
  });

  const ensuredDirs = new Set();
  let uploaded = 0;
  let skipped = 0;
  let bytes = 0;

  const bar = createProgressBar(files.length, 'Deploying    ');

  try {
    for (const file of files) {
      const remotePath = `${config.nfs.remotePath}/${file.rel}`;
      const remoteDir = remotePath.slice(0, remotePath.lastIndexOf('/'));

      if (!ensuredDirs.has(remoteDir)) {
        try {
          await sftp.mkdir(remoteDir, true);
        } catch (_) {
          // Already exists — fine.
        }
        ensuredDirs.add(remoteDir);
      }

      const localSize = fs.statSync(file.abs).size;
      let remoteSize = null;
      try {
        const stat = await sftp.stat(remotePath);
        remoteSize = stat.size;
      } catch (_) {
        remoteSize = null; // doesn't exist remotely yet
      }

      if (remoteSize === localSize) {
        skipped += 1;
        bar.tick();
        continue;
      }

      await sftp.put(file.abs, remotePath);
      uploaded += 1;
      bytes += localSize;
      bar.tick(file.rel.slice(-30));
    }
  } finally {
    bar.done();
    await sftp.end();
  }

  console.log(`Uploaded: ${uploaded} files (${(bytes / 1048576).toFixed(1)} MB)`);
  console.log(`Already up to date: ${skipped}`);
  console.log(`Deployed to ${config.nfs.host}:${config.nfs.remotePath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
