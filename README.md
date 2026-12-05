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
- **Studies**: many studies, each with chapters; edit names and game headers; copy or download PGN. Saved in the browser (localStorage) as PGN.

Keyboard: ← → move, ↑ ↓ start/end, `f` flip, `e` engine on/off.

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
| `src/pdfbook.js` | Opens PDFs, extracts page text, draws pages (pdf.js, loaded on demand) |
| `src/main.js` | UI (board via chessground) |
| `build.mjs` | esbuild bundle + copies the engine files |

## Roadmap

1. **Done**: web MVP (PGN, analysis, review, studies).
2. **Done**: PDF books with a text layer: notation to chapters, figurine fonts, read-along page links.
3. **Diagram recognition**: detect board diagrams in PDF pages and convert them to FEN, so lines that start from a diagram can be placed.
4. **Scanned books**: text recognition (OCR) for PDFs that are photos of pages.
5. **Explanations**: an AI model explains a position or move, grounded in Stockfish lines so it does not invent moves.
6. **Apps**: Capacitor for Android and iPhone, Tauri for Windows and macOS, all from this codebase. Native multi-threaded Stockfish on desktop.
7. **Sync**: optional account to keep studies on every device.

## Licence

GPL-3.0-or-later. Built on [Stockfish](https://github.com/official-stockfish/Stockfish)
(GPL-3.0, via [stockfish.js](https://github.com/nmrugg/stockfish.js)),
[chessops](https://github.com/niklasf/chessops) and
[chessground](https://github.com/lichess-org/chessground) (both GPL-3.0) and
[pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0).
Piece set: cburnett. Sample game: Morphy vs Duke Karl / Count Isouard, Paris 1858 (public domain).
