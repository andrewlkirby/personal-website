# Bertold Goltz — artwork portfolio

A static site build pipeline: curates one image per artwork from
`C:\Users\andre\Pictures\I Can't Draw`, generates web-optimized images,
uploads full-resolution originals to Cloudflare R2, and deploys the static
site to NearlyFreeSpeech.NET (NFS) over SFTP.

## One-time setup

1. **Install dependencies** (already done if you're reading this after the initial build):
   ```
   npm install
   ```

2. **Cloudflare R2** (hosts full-resolution originals, free up to 10 GB, zero egress fees):
   - Create a Cloudflare account, enable R2, create a bucket (e.g. `bertoldgoltz-originals`).
   - Create an R2 API token (Account Home → R2 → Manage API Tokens) with read/write access to the bucket. Note the Account ID, Access Key ID, and Secret Access Key.
   - Enable public access on the bucket (Settings → Public Access → allow r2.dev subdomain, or connect a custom domain). Note the public URL.
   - Copy `.env.example` to `.env` and fill in `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`.

3. **NearlyFreeSpeech.NET**:
   - Create a site (Sites → Create/Attach a New Site), type "Static or php-fpm site". Add your domain/alias if you have one.
   - In the site's SSH/SFTP settings, note the SFTP hostname (e.g. `ssh.phx.nearlyfreespeech.net`) and your site username, and set an SFTP password.
   - Fund the account's prepaid balance (a few dollars covers a long time at this site's size).
   - Fill in `NFS_SFTP_HOST`, `NFS_SFTP_USER`, `NFS_SFTP_PASSWORD` in `.env`. `NFS_REMOTE_PATH` defaults to `/home/public`, which is correct for NFS's standard web root.

4. **Never commit `.env`** — it's already in `.gitignore`.

## Day-to-day: adding or updating artwork

1. Drop new images into the relevant folder under `C:\Users\andre\Pictures\I Can't Draw` (or edit/replace existing ones).
2. Re-scan to update the curated manifest:
   ```
   npm run scan
   ```
   This prints notes about new artworks, auto-picked primaries among variants, and any folders it couldn't confidently curate — review those and hand-edit `content/artworks.json` if needed (see below).
3. Build the optimized site:
   ```
   npm run build
   ```
   Only new/changed images are re-processed (see `.cache/`). Preview by opening `dist/index.html` directly in a browser, or serve `dist/` locally.
4. Push full-resolution originals to R2 (skips files already uploaded):
   ```
   npm run upload-originals
   ```
5. Deploy to NFS (skips files that haven't changed):
   ```
   npm run deploy
   ```

Or run the whole chain at once:
```
npm run publish
```

## Hand-curating `content/artworks.json`

`npm run scan` auto-picks one primary image per artwork and lists the rest
as `variants`. It's safe to re-run — your edits to existing entries are
preserved. Per artwork you can edit:

- `title` — display title.
- `primary` — path (relative to the source root) to use instead of the auto-pick. Must be one of `primary` or an entry in `variants`.
- `order` — sort position within its collection (lower = earlier).
- `hidden` — set `true` to exclude a piece from the site entirely.

Fields you generally shouldn't hand-edit: `id`, `collection`, `variants`,
`available` (all recomputed by `scan`).

Two collections are worth a manual pass after the first scan:
- **`i-cant-work`** — commercial/design projects; scan splits each project folder's deliverables into separate pieces, which may not match how you want them grouped/titled.
- Any folder scan's output notes flagged as having "no usable image files" (source-only folders — PSD/PDF with no exported image).

## Project layout

```
config.js                site name, source path, collections, R2/NFS settings, About text
content/artworks.json    curated manifest (hand-editable, safe to re-scan)
scripts/scan.js          source folder -> content/artworks.json
scripts/build.js         content/artworks.json -> dist/ (optimized images + HTML)
scripts/upload-originals.js  full-res originals -> Cloudflare R2
scripts/deploy.js        dist/ -> NFS via SFTP
src/                     site template, styles, gallery/lightbox script
dist/                    build output (not committed — regenerate with npm run build)
```

## Costs

- **R2**: free under 10 GB storage; egress is always free. This site's curated originals should fit comfortably.
- **NFS**: no minimum; storage billed in fractions of a cent per MB per month (~350 MB optimized site ≈ pennies/month). Bandwidth is currently unbilled by NFS.
