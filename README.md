# Fianchetto

A free, open-source chess study app: import PGN, analyse with Stockfish, review games
and build studies. Web first; the same code is planned to ship on Android, iPhone,
Windows and macOS.

## What works today (web)

- **Board**: drag or tap moves, legal-move hints, promotion picker, flip, coordinates, draw arrows and circles (right-click / long-press).
- **PGN import**: paste text, open or drop `.pgn` files (many games at once), or paste a FEN.
  Variations, comments, NAGs, `[%cal]`/`[%csl]` arrows and `[%eval]` evaluations are kept.
- **Move tree**: unlimited variations, comments, NAG buttons (`! ? !! ?? !? ?!` and position signs), make main line, delete from here.
- **Stockfish 17.1** (lite NNUE, WebAssembly, runs on the device): up to 5 lines, depth limit, eval bar, best-move arrows, click a line to play it.
- **Game review**: evaluates the whole main line, re-checks every flagged move deeper, marks inaccuracies / mistakes / blunders, shows the better move, accuracy per player and an evaluation graph.
- **PDF chess books** (Book tab): open a PDF, read it page by page, and turn the games in it into a study.
  Every move is checked for legality, the author's notes become comments, side lines become variations
  (with or without brackets), and each chapter links back to its page in the book.
  Works with English, German, French, Spanish/Italian and Dutch notation (auto-detected), Unicode figurines,
  and figurine fonts the PDF does not name: the piece is worked out from the legal moves, the printed `+`/`#`,
  and look-ahead over the following moves.
- **Diagrams in PDF books**: every page is looked at, board diagrams are found and read square by square
  by a small neural network that runs in the app (offline). A diagram either confirms the position the
  game has reached, or starts a new chapter from that position, so lines that begin with a diagram
  (fragments, exercises) are kept. Side to move comes from the next printed move number, checked against
  the moves that follow. Misread squares can be fixed with **Edit position**.
- **Scanned books**: PDFs that are scans with a machine-read text layer (common for older books) are
  read too: misread move numbers, squares and piece symbols are decoded using chess legality, the
  symbols each book's scan uses for each piece are learned per book, and the diagrams resynchronise the text.
- **Explain** (Analysis tab): "Explain this position", "Why this move?" or ask your own question, in English
  or Arabic. The AI gets the position, the moves, Stockfish's best lines and the book's notes, and has two
  tools that run on your device: `check_line` (legality of a variation) and `evaluate` (Stockfish), so it
  checks every variation before writing it. Inside Claude it uses Claude directly; elsewhere it uses your
  own Anthropic API key, stored only in your browser. An answer can be added to the move's comment.
- **Classes** (website and apps): teachers create classes, students join with a 6-letter code or a link.
  Teachers turn any position, study chapter or book diagram into puzzle homework with a due date.
  Students solve on the board (the app plays the replies; hints and "show solution" available).
  Teachers see a grid per homework: solved or not, time taken (measured by the database), wrong moves tried,
  hints used. Leaderboard with points (3 clean / 2 after a mistake / 1 with a hint), weekly points and streaks.
- **Studies**: many studies, each with chapters; edit names and game headers; copy or download PGN. Saved in the browser (localStorage) as PGN.

Keyboard: ← → move, ↑ ↓ start/end, `f` flip, `e` engine on/off.

## Get the app

| Platform | How |
| --- | --- |
| Website | **https://3assan.github.io/Chessstudy/** (works offline after the first visit) |
| iPhone / iPad | Open the website in Safari, Share → **Add to Home Screen** |
| Android | Download the `.apk` from [Releases](../../releases) and open it (allow installing from your browser), or add the website to the home screen from Chrome |
| Windows | Download the `.msi` or `-setup.exe` from [Releases](../../releases). The installer is not code-signed yet, so Windows may warn: choose *More info → Run anyway* |
| Mac | Download the `.dmg` from [Releases](../../releases). The app is not notarized yet: the first time, right-click the app → *Open* |

Builds are made by GitHub Actions: **Website** on every push to `main`, **Android** and **Desktop** when a
tag like `v0.2.0` is pushed (or by hand from the Actions tab).

## Build

```bash
npm install
npm run build      # writes dist/ (index.html, app.js, app.css, engine/)
npm test           # PGN tree and book-notation tests
npx serve dist     # any static server works; open http://localhost:3000
```

## Project layout

| Path | What it does |
| --- | --- |
| `src/tree.js` | Game tree, move playing, PGN import/export (uses chessops) |
| `src/engine.js` | Stockfish in a Web Worker over UCI |
| `src/review.js` | Win-chance model, move classification, accuracy |
| `src/storage.js` | Studies on the device |
| `src/notation.js` | Reads chess notation out of book text and builds game trees |
| `src/pdfbook.js` | Opens PDFs, page text, page images, diagram reading (pdf.js, loaded on demand) |
| `src/pagetext.js` | Text lines in reading order, with markers where diagrams stand |
| `src/diagram.js` | Finds board frames in a page image, cuts squares, rule-aware board decoding |
| `src/cloud.js`, `src/classroom.js`, `src/config.js` | Classes: Supabase calls, Classes tab, puzzle solving |
| `supabase/migrations/` | Database tables and security rules for classes |
| `src/ai.js` | Asks an AI model (Claude in the artifact, or your API key) with on-device tools |
| `src/squarenet.js` | The square classifier (plain JavaScript forward pass) |
| `models/squarenet.json` | Trained weights (int8) |
| `tools/train/` | Training data generator (Lichess piece sets, print-like hatching and scan noise) and trainer (PyTorch) |
| `tools/eval_diagrams.mjs`, `tools/book_pipeline.mjs` | Measure the diagram reader and run the whole book reader in Node |
| `src/main.js` | UI (board via chessground) |
| `build.mjs` | esbuild bundle, copies engine/pdf.js/model files, writes the offline service worker |
| `public/` | Web manifest and app icons |
| `capacitor.config.json`, `assets/` | Android app (Capacitor) |
| `src-tauri/` | Windows / Mac / Linux app (Tauri) |
| `.github/workflows/` | Website, Android and Desktop builds |

## Roadmap

1. **Done**: web MVP (PGN, analysis, review, studies).
2. **Done**: PDF books with a text layer: notation to chapters, figurine fonts, read-along page links.
3. **Done (first version)**: diagram reading and scanned books with a text layer.
4. **Next**: better accuracy on noisy scans; OCR for scans with no text layer at all; boards printed without a frame.
5. **Done (first version)**: explanations grounded in Stockfish and legality checks.
6. **Done (first version)**: installable website (offline), Android APK, Windows and Mac installers. Next: signed builds, store releases, native multi-threaded Stockfish on desktop.
7. **Sync**: optional account to keep studies on every device.

## Licence

GPL-3.0-or-later. Built on [Stockfish](https://github.com/official-stockfish/Stockfish)
(GPL-3.0, via [stockfish.js](https://github.com/nmrugg/stockfish.js)),
[chessops](https://github.com/niklasf/chessops) and
[chessground](https://github.com/lichess-org/chessground) (both GPL-3.0) and
[pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0).
Piece set: cburnett. Sample game: Morphy vs Duke Karl / Count Isouard, Paris 1858 (public domain).

## Setting up classes (Supabase)

1. Create a free project at [supabase.com](https://supabase.com).
2. SQL Editor → New query → paste `supabase/migrations/0001_classroom.sql` → Run.
3. Authentication → URL Configuration: set **Site URL** to your website address (for example
   `https://3assan.github.io/Chessstudy/`) and add it to **Redirect URLs**.
4. Optional, for "Continue with Google": Authentication → Providers → Google (needs a Google Cloud OAuth client).
5. Put the project URL and the anon/publishable key in `src/config.js` (both are public by design; the
   row-level security rules in the migration decide who can read or write what). Never put the service-role key in the app.

Tests: `node test/sql/classroom.test.mjs` checks the security rules in an in-memory Postgres (PGlite);
`node test/ui/build-test.mjs` builds the app against a fake backend for browser tests.

## Retraining the diagram model

```bash
pip install torch cairosvg numpy pillow
git clone --depth 1 --filter=blob:none --sparse https://github.com/lichess-org/lila && (cd lila && git sparse-checkout set public/piece)
python3 tools/train/make_data.py lila/public/piece 100000 d1.npz 1
python3 tools/train/make_data.py lila/public/piece 100000 d2.npz 2
python3 tools/train/train.py d1.npz d2.npz model.json
node tools/pack_model.mjs model.json models/squarenet.json
```

The model never sees a real book while training: it learns from generated squares only.

### Opening book

Game review marks opening theory as **Book** and names the opening, using the
[lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) list (CC0),
kept in `data/openings/`. `npm run openings` rebuilds `public/openings.json` from it.

### Themes

The palette button in the header picks light/dark, the app colour, the board colours and one of
eight piece sets (from Lichess; authors and licences in `public/pieces/LICENSES.md`).
