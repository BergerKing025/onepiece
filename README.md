# One Piece Log

A phone-first web app for rating One Piece chapters and exploring the results. Built from your
"One Piece Chapter Tracking" spreadsheet (1,205 chapters, 11 sagas, 36 arcs, 284 characters).
No build step, no accounts, no server. It's plain HTML, CSS and JavaScript.

## Put it on your iPhone (about 5 minutes)

1. Create a new repository on github.com (for example `onepiece-log`). Public is fine; a private repo needs a paid plan for Pages.
2. Upload everything in this folder to the repository root (use **Add file > Upload files**, drag the contents in, commit).
3. In the repo, open **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, then Save.
4. After a minute, GitHub shows your address: `https://<your-username>.github.io/onepiece-log/`.
5. Open that address in **Safari** on your iPhone, tap **Share > Add to Home Screen**. It now opens full screen like an app, and works offline after the first load.

## Using it

- **Stats**: average rating, progress, your favorite sagas, arcs and volumes, rating distribution, top chapters, and a button to jump to the next unrated chapter.
- **Volumes**: scroll the covers (filter by saga). Tap one for its chapters, your ratings and the cast of that volume.
- **Rate**: every chapter, searchable by title, number or character. Tap to rate in half-point steps (1 to 11).
- **Crew**: pick a character to see their chapters, plus saga, arc and across-the-series appearance charts.
- **Insights**: a character-by-saga (or by-arc) heatmap, who dominates each saga or arc, and which characters show up in your best chapters.
- **Settings (gear)**: toggle whether cover-story characters count, back up or restore ratings.

## Your ratings and backups

Ratings are saved in the browser on your phone (localStorage); your 362 spreadsheet ratings are the starting values.
They are **not** uploaded anywhere, so they won't appear on another device by themselves.
Use **Settings > Copy backup** now and then (it includes your chapter edits too) (paste it into Notes), and **Restore backup** on a new phone.
Deleting the home-screen app or clearing Safari website data erases the saved ratings, so keep a backup.

## Adding images

Upload picture files into the repo; no code changes needed. PNG, JPG, WEBP and GIF all work.

- **Characters:** put files in `images/characters/`. Capital letters, spaces, punctuation and parentheses don't matter, so `MONKEY D. LUFFY.png`, `luffy.jpg` and `ALBER (KING).png` all work.
  A file matches a character when the character's name appears in the file name, so alternate names are fine: `ALBER (KING).png` shows on King, `BABE (Mr. 4).png` on Mr. 4. When several files could fit, the closest one wins.
- **Different spelling:** if the app spells a name differently from your file (the app says "Baby 5", the file says `BABY FIVE.png`), add a line to `images/aliases.json`:
  `"Baby 5": ["Baby Five"]`. You can also name an exact file: `"Baby 5": "BABY FIVE.png"`. A few are already filled in (Kouzuki/Kozuki, Perospero, Mansherry and others).
- **Volume covers:** put files in `images/volumes/`. Any file name containing the volume number works: `vol-12.jpg`, `VOLUME_12.png`, `12.webp`.
- **Squares work best** for characters (faces are cropped to a circle, slightly above center).
- **Pictures for characters that aren't in the app yet** (for example Aladdin and Amazon) are kept. They appear as soon as you put that character in a chapter's cast (Edit chapter details).

The app finds pictures through `images/index.json`, a list of file names. A small GitHub Action (`.github/workflows/image-index.yml`) rebuilds it automatically whenever you upload into `images/`. Give it a minute, then reopen the app twice.
The `index.json` in this download already lists the 348 file names you sent, so pictures show up as soon as the files are uploaded, even if the Action doesn't run.
- The GitHub website accepts up to 100 files per upload, so upload in batches.
- If the Action doesn't run, check **Settings > Actions > General > Workflow permissions** and choose "Read and write permissions".
- If a picture with an accent in its name (for example `CORAZŌN`) doesn't show, let the Action rebuild the index; it reads the exact names GitHub stored.
- Without the Action, run `python3 scripts/build_images.py` and upload the updated `images/index.json`.

## Adding and editing chapters in the app

- **New chapter:** Rate tab > **Add a new chapter**. It suggests the next number and copies the saga and arc from the latest chapter. Add the cast (tap Add or press return; **Copy cast from chapter N** reuses the previous chapter's cast). New saga, arc or character names are created just by typing them. After saving, the rating sheet opens so you can rate it straight away.
- **Fix a chapter:** open any chapter, then **Edit chapter details** (title, date, volume, saga, arc, cast, cover story).
- **New volume released:** Volumes tab > **Add a volume** (or **Add chapters to this volume** on a volume page). Enter the volume number and its first and last chapter; the chapters are assigned in one go. It pre-fills with the next volume and the first uncollected chapters.
- Edits are stored on your phone like ratings, are included in the backup, and can be undone (**Reset to original details** on a chapter, **Discard my chapter edits** in Settings).
- If you later rebuild `data.json` with the same chapter numbers, the spreadsheet version of that chapter replaces the one you added in the app. Your per-chapter edits still apply on top.

## Adding new chapters in the spreadsheet instead

1. Add rows to the **Chapters** sheet of your spreadsheet (same columns as now).
2. Run `python3 scripts/build_data.py "One Piece Chapter Tracking.xlsx"` (needs `pip install openpyxl`) to regenerate `data.json`.
3. Upload the new `data.json` to GitHub. Open the app twice to pick it up. Ratings you made in the app are kept.

## Files

`index.html`, `styles.css`, `app.js` (the app) · `data.json` (generated) · `images/` (pictures + `index.json`) · `sw.js` + `manifest.webmanifest` (offline and home-screen install) · `icons/` · `scripts/build_data.py`
