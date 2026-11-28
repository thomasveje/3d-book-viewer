# 3D Book Viewer — draft plan

> **Status: DRAFT.** Nothing is built yet. This file collects the thinking so far,
> so it can be reviewed and changed before any viewer code is written.
> Open questions are collected at the end.

## 1. Goal

Preview a book that is being typeset for print, as a **real 3D object**: a
book with actual thickness that can be rotated, looked at from the spine,
front, back and edges, and opened and paged through with page-turn
animations.

The viewer must read **the same PDFs the printer gets**, unchanged:

| File | What it contains |
|---|---|
| Cover PDF | Page 1: the whole outside of the cover as **one wide spread** (back · spine · front), including bleed (paperback) or wrap (hardcover). Optional page 2: the inside of the cover (inside front · spine · inside back). |
| Interior PDF | One PDF page per book page, usually with bleed on every side. |

### Hard requirements
- **Offline.** No uploads, no CDN, no server. Opening a local file must be enough.
- **True 3D**, not a flat 2D flipbook with a fake 3D animation: the book has a
  width (spine), the page block shows its edges, the camera can orbit.
- Free/open source (repo is GPL-3.0).

## 2. The spine-width problem

The spine width is the thickness of the book block (plus the cover material):

```
sheets          = ceil(pages / 2)            # one sheet = 2 pages
sheet thickness = caliper in µm              # from the printer / paper data sheet
                = g/m² × volume (bulk)       # if only grammage and volume are known
block           = sheets × caliper / 1000    # mm

paperback spine ≈ block + 2 × cover card thickness (≈ 0.25–0.35 mm)
hardcover spine ≈ block + 2 × board thickness (+ printer's allowance)
```

Example: 240 pages on 90 g/m², volume 1.3 → 117 µm/sheet → 120 × 0.117 ≈ 14.0 mm.

The printer's own spine calculator is authoritative (they know the exact paper
batch). The viewer should **check** the cover against that, not replace it.

### What the viewer does with it
1. **Designed spine** is read from the cover PDF:
   - paperback: `cover width − 2 × bleed − 2 × trim width`
   - hardcover: `cover width − 2 × wrap − 2 × board width − 2 × hinge`
2. **Expected spine** is calculated from page count × paper caliper (if given).
3. Report the difference (OK within ±0.5 mm, warn up to ±1 mm, error beyond).
4. Choice of what the 3D model's thickness is based on:
   - *cover spine* (default when no paper data is entered), or
   - *paper calculation*. Then the cover is wrapped around the **physical**
     block, so a wrong spine shows up exactly as it would in print: spine
     artwork creeping onto the front/back, or front artwork wrapping onto the spine.

## 3. Reading the PDFs

- **PDF engine:** pdf.js (`pdfjs-dist`, Apache-2.0), vendored into the repo and
  inlined into the final HTML so it works from `file://`.
- **Trim size** = interior page size − 2 × interior bleed.
- **Bleed detection:** try to read `/TrimBox` from the raw PDF bytes (works
  for uncompressed page dictionaries, e.g. typical InDesign PDF/X-1a and
  PDF/X-4 exports). Bleed = (rendered page size − TrimBox size) / 2. Fall back to
  3 mm, and always allow manual override. Crop marks/slug just count as
  extra "bleed" for this purpose.
- **Rendering:** each page is rendered to a canvas at a chosen quality (e.g.
  1400 px trim height normal / 2200 px high), cropped to the trim box via
  viewport offsets, and uploaded as a mipmapped WebGL texture.
- Only pages near the current spread are rendered; an LRU cache (~40 textures)
  keeps memory in check, so 500-page books are fine.
- Known limitation: pdf.js shows CMYK colours approximately. This is fine for layout,
  not a colour proof.

### Cover spread regions (mm from the left edge of the spread)
```
xc = cover width / 2,  S = physical spine,  g = hinge (0 for paperback)
Wb = board width (= trim width for paperback, trim + overhang for hardcover)

back cover    [xc − S/2 − g − Wb , xc − S/2 − g]   fore-edge on the left
spine         [xc − S/2          , xc + S/2    ]
front cover   [xc + S/2 + g      , xc + S/2 + g + Wb]
vertical      [edge, edge + board height]          edge = bleed or wrap
```
The inside spread (cover page 2) is mirrored: inside front cover on the
**left**, inside back cover on the **right**.
Hardcover board edges are textured from the wrap strip just outside each board
(that's the material that physically folds around the edge).

## 4. The 3D model

Coordinates in millimetres. The book lies on a "table" (z up), spine along the y
axis at x = 0, head of the pages toward +y.

The book is a stack of **items**: `0 = front cover`, `1…N = paper leaves`,
`N+1 = back cover`. State `k` = how many items have been turned to the left.

- k = 0: closed, front cover up. k = N+2: closed, back cover up.
- Unturned items stack on the right (back cover at the bottom), turned ones on the left
  (front cover at the bottom). Stack heights follow from the thickness of each item.
- The paper on each side is drawn as **one block** (top face = the visible
  page, side faces = the stacked paper edges, drawn with a fine stripe
  pattern). Only the leaf being turned is drawn separately. This keeps the number of
  draw calls and textures small no matter how many pages there are.
- **Page turn:** the leaf is a strip of ~40 segments bent along a curve. Base
  angle goes 0→π, plus a curl that's largest mid-turn, so paper bends and the
  leading edge goes first. The hinge height moves from the right stack to the left
  stack, with a small lift mid-turn so the leaf never cuts into the stack.
  Covers use the same code with no curl (hardcover) or a little curl
  (paperback card).
- **Spine:** a strip between the outer spine edges of the two covers. Upright
  when the book is closed, shrinking as the front cover opens.
- **Shading:** simple directional light + ambient, darker toward the gutter on
  pages, soft shadow under the book.

### Simplification to revisit
The gutter has zero width: both page blocks hinge on the same line, and the spine
folds away when the book is open. A real open book has the spine lying flat under
a curved gutter, and thick books visibly bulge. That could be modelled later
(curved gutter strip, spine under the book) if v1 doesn't look right.

## 5. Rendering technology

Two candidates:

| | Plain WebGL2 (own code) | three.js (MIT, vendored) |
|---|---|---|
| Size | small | +~700 kB |
| Effort | more maths (matrices, meshes, picking) | less: cameras, controls, raycasting, shadows built in |
| Quality ceiling | fine for this | real shadows, materials, easier to polish |

Both work offline once vendored.

**Decision (2026-11-28): three.js**, vendored into the repo (MIT) and inlined
into the single-file build like pdf.js.

## 6. Interaction & UI

- Drag = orbit, wheel/pinch = zoom, click right/left half of the book (raycast onto
  the book plane) or ←/→ keys = turn a page. Fast clicking queues turns and speeds them up.
- Slider to jump to any spread; label like "pp. 42–43", "Front cover", "Inside back cover".
- View presets: **Front**, **Spine**, **Back**, **Open**.
- Side panel:
  - load cover PDF / interior PDF (or drag & drop both; the landscape one is the cover)
  - binding: paperback / hardcover (board thickness, overhang, hinge, wrap)
  - bleed for cover and interior (auto-detected, editable)
  - paper: caliper in µm, or g/m² × volume
  - thickness from: cover spine / paper
  - **check report:** trim size, page count, sheets, designed vs expected spine,
    cover height vs trim, odd page count warning
  - quality: normal / high
- Settings remembered in `localStorage` (wrapped in try/catch).

## 7. Packaging

- Source in `src/` (HTML, CSS, JS modules).
- A small build script inlines everything (including pdf.js + worker as
  base64 → Blob URLs) into **one self-contained `dist/book3d.html`**, which can
  be opened directly from disk in Chrome/Firefox/Edge/Safari. Needs testing:
  module worker from a Blob URL on `file://`, with fallback to pdf.js's
  main-thread "fake worker".
- Dev mode: open `src/index.html` through a tiny local server.

## 8. Testing

- `tests/fixtures/make_test_pdfs.py` generates printer-style test PDFs
  (A5 interior with 3 mm bleed, 120 pages; a cover with a correct 6.0 mm spine and
  inside cover; a cover with a wrong 12 mm spine; full-bleed spread and edge tabs
  to check cropping).
- Headless Chrome (Playwright) screenshots of fixed states: closed front, spine,
  back, open spread, mid-turn, wrong-spine mismatch.
- Unit checks for the spine/region maths.

## 9. Milestones (proposal)

1. Skeleton, fixtures, spine/region maths with tests. *(no 3D yet)*
2. Closed book as a 3D box with cover spread mapped and orbit camera.
3. Open book, page blocks, page textures from the interior PDF.
4. Page-turn animation with curl, picking, slider, presets.
5. Check report + mismatch visualisation, hardcover.
6. Single-file build, cross-browser test, README with screenshots.

## 10. Open questions for Thomas

1. Paperback, hardcover, or both?
2. Trim size, rough page count, paper (grammage/volume or caliper), and which printer?
   (Their cover template/spine calculator defines the exact layout.)
3. Which tool you typeset in (InDesign, Affinity, Scribus, LaTeX, …)? Affects
   bleed/TrimBox detection.
4. Which OS and browser you'll use it on.
5. ~~Plain WebGL vs three.js~~ → three.js (section 5).
6. Single offline HTML file, or is a small local app (e.g. `npx`/Python server) OK?
7. The "more input on what I need to build": features, priorities, things
   you've seen elsewhere that you want (e.g. standing book view, export of
   images/video, showing crop marks/safe areas, endpapers, ribbon, dust jacket…).
