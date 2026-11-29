# CLAUDE.md

3D Book Viewer: shows any book, from its print-ready PDF, as the physical
object it will become (size, thickness, cover on the right spine, spreads across
the gutter). Design and decisions live in `docs/PLAN.md`; read it before
changing behaviour, and keep it current (see Workflow).

## Non-negotiables
- **Fidelity to print is the point.** Judge every feature by "does this help
  show what the printer will deliver?". No decorative extras.
- **Generic.** Never assume a specific book, trim size, typesetting tool or
  printer. Detect from the PDF, fall back to a default, always let the user edit.
- **Private.** PDFs are processed in the browser only. No uploads, no
  server-side code, no third-party CDN at runtime: everything is bundled.
- **European defaults** (ISO 216 sizes, 3 mm bleed, paper in g/m² × volume).
  Label typical values as defaults, not standards.
- **Browsers:** current Firefox, Chrome, Edge must work; Safari should.
  WebGL2 is the minimum. Any OS.
- **License:** GPL-3.0. Only add dependencies with compatible licenses
  (three.js MIT, pdf.js Apache-2.0).

## Conventions
- Units are millimetres everywhere in the model; convert from PDF points
  (1 pt = 25.4/72 mm) at the edge. Coordinate system: see PLAN.md section 5.
- Keep geometry and spine maths as pure functions in their own modules so they
  can be unit-tested without WebGL or a browser.
- Plain JavaScript ES modules, no framework.
- Ponytail is enabled for this repo (`.claude/settings.json`): write the
  simplest thing that works.

## Commands
```
npm ci                  # install
npm run dev             # dev server (src/)
npm test                # unit tests (Vitest, tests/unit/)
npm run test:e2e        # build + Playwright in Chromium, Firefox, WebKit (tests/e2e/); on Linux: xvfb-run -a npm run test:e2e
npm run build           # static site in dist/ (deployed to GitHub Pages from main)
pip install -r tests/fixtures/requirements.txt
python tests/fixtures/make_test_pdfs.py   # test PDFs in tests/fixtures/out/ (python3 on Linux/macOS)
```

## Workflow
- Work on a branch and open a PR to `main`; CI must be green.
- One concern per PR: unrelated changes (e.g. a CI fix and a docs change) go in separate PRs.
- `docs/PLAN.md` describes the viewer as it is and will be, never as it was:
  git keeps the history. A PR that changes something the plan describes
  rewrites that part in the same PR, so the plan reads true after the merge.
  - Keep a decision's date and reason; keep a rejected option only if it stops
    it being proposed again.
  - Name modules and data flow, not function names.
  - Drop milestone tags like "(M2)" once that milestone is done.
- Add or update tests with every behaviour change: unit tests for maths and
  detection, a Playwright screenshot for anything visual.
- Reference screenshots are generated on Linux (in CI or a Linux container),
  never on Windows or macOS: Playwright stores them per OS and fonts/WebGL
  render differently, so CI has no baseline for anything made elsewhere.
  CI runs in `mcr.microsoft.com/playwright:v1.65.1-noble`; to make or update
  baselines locally, run `tests/e2e/update_baselines.sh` in the same image
  (the extra `-v /work/node_modules` keeps the container's Linux packages out
  of your own `node_modules`):
  `docker run --rm -v "${PWD}:/work" -v /work/node_modules -w /work mcr.microsoft.com/playwright:v1.65.1-noble sh tests/e2e/update_baselines.sh`
  In Git Bash, put `MSYS_NO_PATHCONV=1 ` in front, or it rewrites `/work` into a
  Windows path; PowerShell and Linux/macOS shells work as written.
  On a Linux host, run `npm ci` on the host first, or Docker creates an empty
  root-owned `node_modules/` there.
  Keep that tag equal to the `@playwright/test` version in package.json.
  Baselines are committed next to their spec (`*.spec.js-snapshots/`).
- New input edge cases get a fixture in `tests/fixtures/make_test_pdfs.py`.
