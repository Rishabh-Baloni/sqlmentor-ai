# Third-party notices

Runtime dependencies from `package-lock.json` (development tools and platform-specific optional packages are not listed). Licence texts ship inside each package under `node_modules/`. This list is a record, not a legal review.

SQLite itself is in the public domain; `@sqlite.org/sqlite-wasm` packaging is Apache-2.0. The shipped JavaScript and WASM include Emscripten code (MIT or NCSA).

The shipped SQLite WASM and its JavaScript glue include Emscripten code (MIT or NCSA); the Emscripten licence (version 5.0.5) and the Apache-2.0 text are copied in `licences/`. `client-only@0.0.1` declares MIT but ships no licence file.

| Package | Version | Licence |
|---|---|---|
| @codemirror/autocomplete | 6.20.4 | MIT |
| @codemirror/commands | 6.11.2 | MIT |
| @codemirror/lang-sql | 6.10.0 | MIT |
| @codemirror/language | 6.13.1 | MIT |
| @codemirror/lint | 6.9.8 | MIT |
| @codemirror/search | 6.7.3 | MIT |
| @codemirror/state | 6.7.6 | MIT |
| @codemirror/streamparser | 6.0.0 | MIT |
| @codemirror/theme-one-dark | 6.1.3 | MIT |
| @codemirror/view | 6.44.2 | MIT |
| @lezer/common | 1.5.7 | MIT |
| @lezer/highlight | 1.2.5 | MIT |
| @lezer/lr | 1.4.13 | MIT |
| @marijn/find-cluster-break | 1.0.4 | MIT |
| @next/env | 16.5.1 | MIT |
| @next/safe-image-optimization | 0.0.5 | MIT |
| @sqlite.org/sqlite-wasm | 3.54.1-build1 | Apache-2.0 |
| @swc/helpers | 0.5.24 | Apache-2.0 |
| baseline-browser-mapping | 2.11.43 | Apache-2.0 |
| caniuse-lite | 1.0.30001832 | CC-BY-4.0 |
| client-only | 0.0.1 | MIT |
| codemirror | 6.0.2 | MIT |
| crelt | 1.0.7 | MIT |
| nanoid | 3.3.20 | MIT |
| next | 16.5.1 | MIT |
| picocolors | 1.1.1 | ISC |
| postcss | 8.5.23 | MIT |
| react | 19.2.3 | MIT |
| react-dom | 19.2.3 | MIT |
| scheduler | 0.27.0 | MIT |
| source-map-js | 1.3.0 | BSD-3-Clause |
| style-mod | 4.1.5 | MIT |
| styled-jsx | 5.1.6 | MIT |
| w3c-keyname | 2.2.8 | MIT |

## Fonts
Loaded through `next/font/google`, which downloads the font files at build time and serves them from this app's own origin. All are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org).

| Font | Licence |
|---|---|
| Outfit | OFL-1.1 |
| Commissioner | OFL-1.1 |
| Geist Mono | OFL-1.1 |

## SQLMentor AI additions
This project reuses source from the author's previous SQLMentor project (`src/engine/`, `src/grading/compare|evaluate|feedback`, `src/content/setupSql.ts`, `src/components/SqlEditor|ResultsTable|theme|useExecution`, and the exercise bank in `src/content/bank.json`). The notices above (SQLite, Emscripten, CodeMirror, fonts) still apply to the shipped SQLite WASM and editor. New runtime dependencies, all permissively licensed (verify in each package's licence file): ai, @ai-sdk/groq, @ai-sdk/react, zod, convex, @convex-dev/auth, @auth/core, lucide-react (ISC, interface icons). This list is a record, not a legal review.


Provenance: the reused code and question content listed above were written by the same author as this project (previous SQLMentor repository). The question bank additions in this project were authored for it and are verified by the project's own evaluator. No third-party question sets or images are included.
