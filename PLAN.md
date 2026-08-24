# Plan: "Bertold Goltz" Artwork Portfolio Site

## Context

You want a personal website to showcase your artwork, hosted on **nearlyfreespeech.net (NFS)**, that is **cheap/free to run** and **easy to update**.

The source images live in `C:\Users\andre\Pictures\I Can't Draw`. Investigation found the real challenge:

- **~765 image files totaling ~7.5 GB** (449 JPG, 294 PNG, 21 BMP, 1 JPEG, plus 26 PSD source files).
- A **2 GB `apophysis.zip`** and a 47 MB PSD that must be excluded.
- Heavy clutter: multiple render variants per piece (`_1`, `_2`, `_3`), `.flame` fractal sources, `.psd`/`.pdf` files, and `Thumbs.db` junk.
- Five natural collections: `initial occurrences`, `daylight`, `twilight` (the "I Can't Draw" series), `apophysis` (fractals, nested one-folder-per-artwork), and `i can't work` (commercial/design projects, nested).

Serving 7.5 GB of full-res images directly would be slow and rack up storage/bandwidth. So the site is built around a **local build pipeline** that: (1) auto-curates one pick per artwork, (2) generates web-optimized images + thumbnails, (3) uploads full-res originals to free object storage, and (4) deploys a static site to NFS — all driven by a few `npm run` commands.

### Decisions (confirmed with you)
- **Curation:** one auto-selected pick per artwork; overridable via a config file.
- **Site name:** **Bertold Goltz**.
- **Update workflow:** drop files into a folder, run build + deploy scripts (command-line).
- **Resolution:** web-optimized images on the site **+** full-res originals on **Cloudflare R2** (free tier: 10 GB, zero egress), linked as "Download original".

---

## Architecture

A **Node.js static-site build pipeline** (no server, no CMS). Source images stay where they are; the pipeline reads them and emits a static `dist/` folder that is SFTP'd to NFS. Originals go to R2. This keeps hosting to a static file host (pennies/month) and makes updates a repeatable command.

```
bertoldgoltz/
├── package.json            # scripts: scan, build, upload-originals, deploy, publish
├── config.js               # source path, site name, collection order/titles, R2 + NFS targets
├── .env                    # SECRETS (gitignored): NFS SSH creds, R2 keys
├── .gitignore
├── content/
│   └── artworks.json       # generated manifest; you edit picks/titles/order/hidden here
├── scripts/
│   ├── scan.js             # walk source, group into artworks, write/merge artworks.json
│   ├── build.js            # curate + sharp-optimize + render HTML + gallery.json
│   ├── upload-originals.js # push curated originals to R2, record public URLs
│   └── deploy.js           # SFTP dist/ -> NFS web root
├── src/                    # site source
│   ├── template.js         # page rendering (plain template literals — no framework)
│   ├── styles.css          # dark, image-first, responsive masonry grid
│   ├── gallery.js          # lazy grid + lightbox + "download original"
│   └── favicon / about copy
├── .cache/                 # per-image content hashes for incremental builds
└── dist/                   # BUILD OUTPUT (uploaded to NFS)
    ├── index.html          # landing + collection cards
    ├── <collection>.html   # one page per collection
    ├── about.html
    ├── data/gallery.json
    └── img/{thumbs,web}/…  # generated webp + jpg fallbacks
```

### Tech choices
- **Image processing:** [`sharp`](https://sharp.pixelplumbing.com/) — fast, prebuilt Windows binaries. Generates WebP + JPG fallback, strips EXIF.
  - **BMP caveat:** sharp cannot decode BMP. The 21 `.bmp` files are pre-converted via `jimp` (pure-JS, decodes BMP) piped into sharp. Handled in `build.js`.
- **NFS deploy:** [`ssh2-sftp-client`](https://www.npmjs.com/package/ssh2-sftp-client) — cross-platform, no rsync needed on Windows. Mirrors `dist/` to `/home/public`.
- **R2 uploads:** `@aws-sdk/client-s3` pointed at the R2 S3-compatible endpoint (HEAD-check to skip already-uploaded originals).
- **Templating:** plain JS template literals in `src/template.js` — transparent, zero framework churn, matches the "run a script" workflow.
- **Frontend:** vanilla HTML/CSS/JS. Responsive CSS grid/masonry, `loading="lazy"`, `srcset` + explicit `width`/`height` (no layout shift), a lightweight custom lightbox with a "Download original" link.

---

## Curation logic (`scan.js` → `content/artworks.json`)

Goal: **one pick per artwork**, with a hand-editable manifest as the safety net.

1. **Recursively walk** the source root. **Skip:** `Thumbs.db`, `*.db`, `*.ini`, `*.flame`, `*.psd`, `*.pdf`, hidden/dotfiles, and `apophysis.zip`.
2. **Group files into artworks** per collection type:
   - **Nested folders** (`apophysis/*`, most of `i can't work/*`): each subfolder = one artwork. Primary = the image whose filename matches the folder, else the highest-resolution image; the rest become `variants`.
   - **Flat folders** (`daylight`, `twilight`, `initial occurrences`): each finished image is a candidate. Collapse variants that share a base name after stripping `_\d+` suffixes and trailing parentheticals (`(base)`, `(cropped)`, `(uncropped)`, `(clean)`, `, II`). Primary chosen by preference: no-suffix > highest resolution.
3. **Emit `content/artworks.json`** — one entry per artwork:
   ```json
   {
     "id": "twilight/a-troubled-mind",
     "collection": "twilight",
     "title": "A Troubled Mind",          // cleaned from filename; edit freely
     "primary": "twilight/a troubled mind.jpg",
     "original": "twilight/a troubled mind.jpg",
     "variants": [],
     "order": 0,
     "hidden": false
   }
   ```
4. **Re-running `scan` merges**: preserves your manual edits (title/pick/order/hidden), appends newly found artworks, and flags entries whose source files went missing. You edit this file to fix any wrong auto-picks, retitle, reorder, or hide pieces — heuristics for the flat folders and `i can't work` will need a pass here.

---

## Image optimization (`build.js`)

For each non-hidden artwork, generate (skipping unchanged files via `.cache/` content hashes so rebuilds are fast):

| Output   | Long-edge | Formats            | Use                 |
|----------|-----------|--------------------|---------------------|
| thumb    | ~600 px   | WebP q72 + JPG q78 | grid                |
| display  | ~2000 px  | WebP q80 + JPG q82 | lightbox            |

- EXIF stripped; `srcset`/`sizes` for responsive delivery; explicit dimensions recorded in `gallery.json`.
- Expected total optimized payload on NFS: **~150–300 MB** (down from 7.5 GB).

---

## Originals on R2 (`upload-originals.js`)

- Upload each curated artwork's **full-res original** to the R2 bucket under a stable, slugified key. HEAD-check first to avoid re-uploading.
- Record the public URL (bucket `r2.dev` domain or a custom domain) back into `gallery.json`, powering the lightbox's **Download original** link.
- Curated picks (+ optionally variants) fit comfortably under the **10 GB free tier**; egress is always free.

---

## Hosting on NearlyFreeSpeech (`deploy.js`)

- Create an NFS **"Static/generic" site**; add your domain/alias; web root is `/home/public`.
- SSH endpoint looks like `username_sitename@ssh.phx.nearlyfreespeech.net`. Store creds in `.env`.
- `deploy.js` SFTP-mirrors `dist/` → `/home/public` (uploads changed files only).
- **Cost:** storage billed per MB-month → a few cents/month for ~200 MB; bandwidth currently unbilled by NFS (≈$0.10/GiB if reinstated). Fund the prepaid NFS balance once. R2 originals: free.

---

## Update workflow (what you run day-to-day)

```
# 1. Add new artwork into the source folder (or a dedicated /incoming)
npm run scan               # refresh content/artworks.json  (then edit titles/picks if needed)
npm run build              # regenerate dist/ (incremental)
npm run upload-originals   # push new full-res originals to R2
npm run deploy             # SFTP dist/ -> NFS
# …or the whole chain:
npm run publish            # scan-check + build + upload-originals + deploy
```

To preview before deploying: open `dist/index.html` directly in a browser.

---

## Build order (implementation steps)

1. `npm init` + install `sharp`, `jimp`, `ssh2-sftp-client`, `@aws-sdk/client-s3`, `dotenv`. Add `config.js`, `.gitignore`, `.env.example`.
2. `scripts/scan.js` — walker, grouping/variant heuristics, `artworks.json` writer/merger.
3. `src/` — `template.js`, `styles.css`, `gallery.js`, favicon, About copy.
4. `scripts/build.js` — curation load, sharp/jimp pipeline (incl. BMP path), HTML render, `gallery.json`, asset copy, `.cache/` incremental logic.
5. `scripts/upload-originals.js` — R2 client + HEAD-skip + URL recording.
6. `scripts/deploy.js` — SFTP mirror.
7. `package.json` scripts + `README.md` with the update workflow and one-time NFS/R2 setup notes.

---

## Verification

- **Curation:** run `npm run scan`; inspect `content/artworks.json` — confirm one pick per artwork, junk/source files excluded, sensible titles. Spot-fix the flat-folder and `i can't work` entries.
- **Build/local preview:** `npm run build`, open `dist/index.html` in a browser. Verify: grid loads lazily, collection navigation works, lightbox opens full display image, "Download original" link resolves, layout is responsive (resize to mobile width), no horizontal scroll.
- **Performance sanity:** run Chrome Lighthouse on the local page — expect large images to be WebP and lazy-loaded.
- **Originals:** run `npm run upload-originals`; open one recorded R2 URL and confirm the full-res file downloads.
- **Deploy:** run `npm run deploy` to NFS; load the live site URL, confirm images and lightbox work over the network.
- **Incremental rebuild:** re-run `npm run build` with no source changes — confirm it skips unchanged images quickly.

---

## Open items to confirm during implementation
- **Domain:** custom domain vs. the free NFS subdomain (affects NFS site config + R2 custom domain). Placeholder used until you decide.
- **`i can't work` collection:** commercial/design projects with multiple deliverables + PDFs per folder — may warrant per-project mini-galleries rather than a single pick; will surface these in `artworks.json` for your call.
- **About page copy / artist statement:** placeholder text unless you provide it.
