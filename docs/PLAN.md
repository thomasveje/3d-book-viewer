# 3D Book Viewer — plan

> **Status:** M1 to M6 are done and live, so v1 is complete (section 10). This file
> holds the design and the decisions as they are now, never how they were (git
> keeps the history); a PR that changes either updates it. Open questions are
> collected at the end.

## 1. Goal

Let anyone who has a print-ready PDF see the book **as the physical object it
will become**, before it is printed: the right trim size, the right thickness,
the cover wrapping the right spine, and spreads reading correctly across the
gutter. The book can be rotated, looked at from the front, spine, back and
edges, and opened and paged through with page-turn animations.

Fidelity to the printed result is the point. Anything that does not help
answer "is this what I will get from the printer?" is out of scope for v1.

The viewer is **generic**: it works for any book supplied as PDF. It does not
assume a particular book, trim size, typesetting tool or printer. Typesetting
itself is out of scope: the user brings finished PDFs.

### Inputs

The viewer reads **the same PDFs the printer gets**, unchanged. Three cases:

| Case | Files | What the viewer does |
|---|---|---|
| A. Interior + cover | Interior PDF (one page per book page, usually with bleed) and cover PDF (page 1: the outside spread back · spine · front with bleed or wrap; optional page 2: the inside spread) | Wraps the supplied cover around the block and checks the spine. |
| B. Interior only | Interior PDF, no cover | Renders the book **as if its cover had been removed**: just the bound page block. Page 1 of the PDF (title page, first chapter, whatever the PDF starts with) is the front, the last page is the back (blank paper when the page count is odd: the last leaf has an unprinted back), and the spine is the bare block. Thickness = block only. |
| C. One combined PDF | Cover spread page(s) first, then the interior, in one file | Detected by page size (section 4): the first page, or first two, wider than the rest by a spine are the cover, the rest the interior. Shown as such in the panel ("book.pdf, pages 1–2") and confirmed in the wizard, never assumed silently. |

Both ways of supplying the cover are supported: as **its own file** (case A)
or as **the first page(s) of one full print PDF** (case C). A separate cover
file can be loaded together with the interior or later, and can be added,
replaced or removed at any time without reloading the interior; without a
cover the book is shown as in case B.

### Hard requirements
- **Generic.** No assumptions about a specific book. Every value is detected
  from the PDF where possible, otherwise taken from a default, and always editable.
- **Private.** PDFs never leave the user's computer. No uploads, no
  server-side processing, no third-party CDN at runtime.
- **True 3D**, not a flat 2D flipbook with a fake 3D animation: the book has a
  width (spine), the page block shows its edges, the camera can orbit.
- **Cross-browser, any OS.** Current Firefox, Chrome and Edge must work;
  Safari should (see section 8).
- **Least friction to start.** No install step for the user (see section 8).
- Free/open source (repo is GPL-3.0).

## 2. Defaults and the setup wizard

Defaults follow European practice. Where a real standard exists it is named;
the rest are typical values from European book printers, clearly labelled as
defaults and always editable.

| Setting | Default | Basis |
|---|---|---|
| Units | millimetres; paper in g/m² | SI, European norm |
| Trim size | detected from the PDF; size presets ISO 216 A4, A5, A6, B5, B6 plus common trade formats (e.g. 125×200, 135×215, 170×240) | ISO 216 |
| Bleed | 3 mm on every edge | Common European prepress practice (PDF/X, ISO 15930, carries the TrimBox/BleedBox) |
| Paper | 90 g/m² uncoated, volume 1.3 → 117 µm per sheet | Typical book paper; caliper (µm) = g/m² × volume |
| Cover card (paperback) | 300 g/m² ≈ 0.3 mm | Typical |
| Hardcover case | 2.5 mm greyboard, 3 mm square (overhang), 7 mm hinge, 15 mm wrap, 0 mm spine allowance | Typical European case binding |
| Spine tolerance | OK within ±0.5 mm, warn up to ±1 mm, error beyond; the printer's own entered in the cover settings (decision 2026-12-11, Thomas) | Typical printer tolerance |

These are starting points only. A user whose printer publishes its own
values (spine calculator, cover template) enters those instead.

**Presets** (`book.js`), in the panel and the wizard, are starting points
too: picking one fills the fields, and a field typed differently turns the
select to "Other".
- *Trim sizes:* those in the table, exactly 125×200, 135×215 and 170×240 for
  the trade formats. A detected trim within 0.5 mm of one is named ("148 ×
  210 mm, A5"); the sizes are listed portrait and turned for a landscape
  page ("210 × 148 mm, A5"). Picking one sets the bleed that trims the page
  to it, shared evenly left and right, and head and tail; picking the file's
  own size gives back the bleed read from it (from the TrimBox, per page). A
  size more than 0.5 mm larger than the page can't be picked (a page up to
  that much smaller, as one rounded to whole points is, trims to it with no
  bleed).
- *Papers (decision 2026-12-11, Thomas):* uncoated only: offset 80 g/m² at
  volume 1.3 (104 µm) and 90 g/m² at 1.3 (117 µm, the default), book paper 80
  g/m² at 1.5 (120 µm) and bulky book paper 80 g/m² at 1.8 (144 µm), as on
  common cream book papers' data sheets. No coated papers. Papers of the
  user's own, kept as presets, can come later.

### Wizard

A native `<dialog>` over the view, one step at a time, with Back, Next and
**Skip: use detected + defaults** on every step; Escape closes it like Skip,
Enter in a field is Next. Each step shows the panel's own sections, moved into
the dialog while it is open and back after, so the wizard and the panel are one
set of fields and whatever is set in one shows in the other. **Setup…** under
the drop zone reopens it on step 1.

**When it opens (decision 2026-12-11, Thomas):** for the first files of a
visit, when the files change what the book is made of (a cover joins an
interior, a combined file comes, …), and when two files make no book
together. A file that replaces one of the same kind goes straight in, so the
edit, export, drop loop stays one step; the panel says what the files were
taken as ("Interior and cover (case A).").

1. **Files:** each file of the last drop still in use (a removed cover leaves
   the list, a combined file without its cover is an interior) with its page
   count and page size and the role guessed (section 4): interior, cover, or
   interior and cover in one file, which a select changes (cover only for one
   or two pages, combined only for a file that starts with a cover spread), and
   the case in words.
2. **Detected geometry:** the interior's and the cover's measurements with
   their flags (odd page count, mixed page sizes, the spine check), trim size
   and bleed.
3. **Binding:** paperback or hardcover, guessed from the cover (section 3)
   and said to be guessed; paperback: card thickness; hardcover: board
   thickness, square, hinge, wrap and the printer's spine allowance; then spine
   in 3D from paper or cover, and the tolerance. Without a cover, a line says
   binding applies once a cover is added.
4. **Paper:** preset, g/m² and volume, or caliper in µm directly, with the
   interior's measurements, block thickness included. Without an interior, a
   line says paper applies once one is added.
5. **Result:** the check report (section 3) and **Show the book**.

**Remembered settings:** the paper (g/m², volume, caliper), the card
thickness, the hardcover's case (board, square, hinge, wrap, allowance) and
the spine tolerance belong to the user and their printer, not to a file, so
they are kept in this browser's `localStorage` (`settings.js`) and the panel has a
**Reset to defaults** button. Storage that is missing, blocked or full just
means the defaults: the viewer works without it. Not remembered: bleed and
trim (detected per file), the binding (guessed per cover), the reader's place, and the spine in 3D, which
starts on the paper calculation every time so a cover that doesn't fit shows
as it will print.

## 3. The spine-width problem

The spine width is the thickness of the book block (plus the cover material):

```
sheets          = ceil(pages / 2)            # one sheet = 2 pages
sheet thickness = caliper in µm              # from the printer / paper data sheet
                = g/m² × volume (bulk)       # if only grammage and volume are known
block           = sheets × caliper / 1000    # mm

paperback spine ≈ block + 2 × cover card thickness
hardcover spine ≈ block + 2 × flyleaf + 2 × board thickness + printer's allowance
```

Example: 240 pages on 90 g/m², volume 1.3 → 117 µm/sheet → 120 × 0.117 ≈ 14.0 mm.

The printer's own spine calculator is authoritative (they know the exact paper
batch). The viewer **checks** the cover against the paper calculation, it does
not replace the printer.

### What the viewer does with it
1. **Designed spine** is read from the cover PDF (cases A and C), whose own
   bleed comes from its TrimBox like an interior's (3 mm without one):
   - paperback: `cover trim width − 2 × trim width`
   - hardcover: `cover trim width − 2 × wrap − 2 × (trim width + square)`.
     The case wrap is wrap · back board · hinge · spine · hinge · front board ·
     wrap. Each board starts at the joint, a hinge from the spine, and stands a
     square past the fore-edge, so hinge and board are trim + square wide, as on
     most printers' templates (decision 2026-12-12, Thomas: otherwise the
     boards would stand hinge + square past the fore-edge); the boards
     are trim height + 2 × square tall, the cover that plus 2 × wrap. Printers'
     numbers differ, so each is a setting.
   - The binding is guessed from the cover (`classify.js`) and can be changed:
     a cover spread more than 10 mm taller than the trim is a case wrap, so a
     hardcover. A cover with an inside spread is a paperback's, never a
     hardcover's: a case wrap is one page, as the endpapers cover the inside
     of the case (decision 2026-12-12, Thomas), and the panel says so.
2. **Expected spine** is calculated from page count × paper caliper.
   A hardcover's endpapers are plain for now (decision 2026-12-12, Thomas:
   simple first): one folded sheet of the interior's paper at each end, a
   pastedown on the board and a flyleaf on the block, the flyleaves counted
   in the spine, the pastedowns with the boards.
3. Report the difference using the tolerance above, and the cover's height
   against the trim height (a case wrap's less its wraps, against the boards' height).
4. Choice of what the 3D model's thickness is based on:
   - *paper calculation* (default). The cover is wrapped around the
     **physical** block, so a wrong spine shows up exactly as it would in print:
     spine artwork creeping onto the front/back, or front artwork wrapping onto
     the spine.
   - *cover spine*, to see the design as intended: the paper is drawn
     designed spine − 2 × card thick (a hardcover's less its allowance too,
     shared by the block's sheets and its flyleaves), and the panel says the
     block thickness
     in 3D comes from the cover. The check itself stays the paper's. Without a
     cover the paper is used; with one whose spine is too narrow for the card
     (or a hardcover's boards),
     too, and the panel says why.

   A switch under the cover settings, "Spine in 3D from", picks between them.
5. Case B (no cover): there is nothing to check. The block thickness is the
   expected block from the paper calculation (no cover material).

## 4. Reading the PDFs

- **PDF engine:** pdf.js (`pdfjs-dist`, Apache-2.0), bundled into the viewer so
  nothing is fetched at runtime.
- **Trim size** = interior page size − 2 × interior bleed.
- **Bleed detection:** read `/TrimBox` from the PDF. PDF/X
  files are required to have a TrimBox, so most printer-ready exports have it.
  Bleed per edge = distance from the page box (pdf.js `view`) to the TrimBox.
  Fall back to the 3 mm default, and always allow manual override. Crop
  marks/slug count as extra "bleed". Each page is cropped by its own TrimBox:
  some printers want no bleed at the gutter, so right- and left-hand pages have
  it on opposite sides. A page without a TrimBox uses page 1's. The panel shows
  page 1's bleed, and an edited bleed applies to every edge of every page.
- **Reading the TrimBox (decision 2026-11-28):** pdf.js does not expose page
  boxes other than the crop box, so a small reader of our own
  (`src/pdf/boxes.js`) finds each page's TrimBox: xref tables and streams,
  compressed object streams (Flate via the built-in `DecompressionStream`) and
  incremental updates. No pdf-lib: it is unmaintained, and extracting its box
  code would mean vendoring most of its parser. If our reader fails (e.g. an
  encrypted PDF), the 3 mm default is used and shown as a default.
- **Rotated pages (decision 2026-11-28):** a page with `/Rotate` ≠ 0 is
  rejected with a message, not supported. Print PDFs almost never use it, and
  supporting it would mean mapping every size and bleed edge through the rotation.
- **Cover files:** page 1 is the outside spread (back · spine · front), an
  optional page 2 the inside spread; a file with more pages can't be taken as a
  cover. A cover and interior in one file (case C) is split as it is read. A
  combined file replaces both book and cover; removing its cover or replacing
  its interior keeps the other part. Rotated pages are refused
  as for interiors. The spine check and the cover's regions are pure functions
  in `cover.js`.
- **Classifying files** (wizard step 1): by page size alone, never by file
  name, in pure functions in `classify.js`. `read.js` opens every page anyway
  (to refuse rotated ones) and keeps each page's size. A page is a **cover
  spread** for an interior of trim w × h when its trim (by its own TrimBox, or
  the 3 mm default) is more than 0.5 mm wider than 2 × w, leaving a spine, and within 10 mm of h
  in height, or 10 to 80 mm taller (a hardcover's case wrap, taller by its
  squares and wraps); how well it fits is the spine check's to say. A file whose first
  page, or first two pages, are cover spreads for the page after them is
  combined (case C): those pages are its cover, the rest its interior. Otherwise
  a file of one or two pages wider than tall is a cover, and any other file an
  interior. Files dropped together make case A (an interior and a cover), B
  (an interior) or C (a combined file); any other mix is left to the user.
- **Flags:** an odd page count (the last leaf has a blank back) and, in an
  interior, the pages whose page size or trim differs from page 1's by more
  than 0.5 mm (mixed page sizes, listed in the panel). The book is drawn at
  page 1's size, each page cropped to its own TrimBox or, without one, page
  1's; the flag measures pages the same way. It describes the file: a bleed
  typed in the panel does not clear it.
- **Rendering:** each page is rendered to a canvas at a chosen quality (e.g.
  1400 px trim height normal / 2200 px high), cropped to the trim box via
  viewport offsets, and uploaded as a mipmapped WebGL texture. Pages render
  with pdf.js's print intent, so annotations show as they would print, and the
  texture is multiplied by the paper colour, as ink sits on the paper. The
  canvas is not opaque, so text gets grey anti-aliasing: sub-pixel (coloured)
  anti-aliasing would show as colour fringes on the 3D page.
- **Support files:** pdf.js loads extra files at runtime when rendering:
  `wasm/` (JPEG 2000 images, ICC colour), `cmaps/` (fonts without a built-in
  encoding), `iccs/` and `standard_fonts/` (fonts the PDF doesn't embed). They
  ship in `pdfjs-dist` and are copied into the build (under `pdfjs/`, by a small
  plugin in `vite.config.js` that also serves them in dev) and passed to
  `getDocument` (`wasmUrl`, `cMapUrl`, `iccUrl`, `standardFontDataUrl`), so they
  come from the same site, never a CDN. Without them such pages render wrong
  without an error. Fonts the PDF doesn't embed always use pdf.js's own
  substitutes (`useSystemFonts: false`), never the computer's fonts, so a page
  looks the same on every machine.
- **The document stays open:** reading the measurements and rendering
  pages use one pdf.js document, opened once per file and destroyed only when
  neither the book nor the cover uses it any more: a combined file is one
  document for both, its interior's pages counted from the first after the
  cover. pdf.js takes the file's bytes without a copy, so they can't be read a
  second time.
- Only pages near the current spread are rendered: the spread in view first,
  then page 1 and the last page (under the two stacks), then the leaves that turn
  next either way from the spread paging is heading for. While a leaf turns, its
  two pages and the page it uncovers count as in view, asked for as each turn
  starts, so flipping through shows each leaf's pages as soon as they render; a
  leaf that turns faster than its pages render shows bare paper. `pages.js`
  keeps them as textures in an LRU cache of 40, renders one page at a time in that order, cancels a render no longer wanted and
  disposes what falls out, never a page still wanted, so memory stays the same for a
  1000-page book. A page that fails is reported once and not retried until the
  pages are rendered afresh.
- **Cover pages** are rendered once each when the cover is loaded or its bleed
  edited, each cropped to its own trim, and kept while it is loaded, outside the
  page cache. Every panel shows its region of the page through its own texture
  offset and repeat, so each page is uploaded once. Each texture has a border of
  blank card, so a region reaching past the artwork shows bare card there.
  Until they arrive, a new cover is bare card; one rendered afresh keeps its
  pages until the new ones replace them.
  A cover page that fails is reported, the cover left bare card, until the
  cover is rendered afresh.
- Known limitation: pdf.js shows CMYK colours approximately. This is fine for
  layout, not a colour proof.

### Cover spread regions (mm from the bottom left of the cover's trim)
```
xc = cover trim width / 2,  S = spine as drawn in 3D,  g = hinge (0 for paperback)
Wb = board width (= trim width for paperback, trim + square − hinge for hardcover)
Hb = board height (= trim height for paperback, trim + 2 × square for hardcover)

back cover    [xc − S/2 − g − Wb , xc − S/2 − g]   fore-edge on the left
hinges        [xc − S/2 − g, xc − S/2] and [xc + S/2, xc + S/2 + g]
spine         [xc − S/2          , xc + S/2    ]
front cover   [xc + S/2 + g      , xc + S/2 + g + Wb]
vertical      [(cover trim height − Hb) / 2, (cover trim height + Hb) / 2]
```
The regions are centred on the spread at true size, never stretched: a spine
narrower than designed takes the front and back into the spine artwork (and
cuts as much off their fore-edges), and a cover taller than the trim is cut at
head and tail, as in print. A spine wider than designed or a cover shorter than
the trim takes the regions past the cover's artwork: there the card is bare
(paper white), as in print. The inside spread (cover page 2) is mirrored:
inside front cover on the **left**, inside back cover on the **right**, its
regions measured on its own trim size and bleed, which a file may give
different from page 1's (reported as mixed page sizes). A cover bleed typed in
the panel applies to page 2 only when it is the same size as page 1. Without an inside spread the
inside of the cover is plain (paper white for paperback; on a hardcover the
endpaper pastedown, with the wrap's turn-ins round it, section 5).
Hardcover board edges are textured from the wrap strip just outside each board
(that's the material that physically folds around the edge).

## 5. The 3D model

Coordinates in millimetres. The book lies on a "table" (z up), spine along the y
axis at x = 0, head of the pages toward +y.

The book is a stack of **items**: `0 = front cover`, `1…N = paper leaves`,
`N+1 = back cover`. State `k` = how many items have been turned to the left.
In case B (no cover) items 0 and N+1 are simply absent: the outer faces of the
block are page 1 and the last page, and the spine is the glued edge of the
block (paper colour, fine stripe pattern like the other edges). A hardcover
has a plain **flyleaf** (its endpaper, section 3) between each board and the
block: items 1 and N+2 of N+4, paper leaves with blank faces, drawn and turned
like the others; the pastedown is the inside face of the board. The spread
label calls a flyleaf's faces "Endpaper" ("Inside front cover · Endpaper",
"Endpaper · p. 1").

- k = 0: closed, front cover up. k = last (N+2, or N+4 on a hardcover): closed, back cover up.
- Unturned items stack on the right (back cover at the bottom, front cover on
  top while the book is closed), turned ones on the left (front cover at the
  bottom, back cover on top once the book is closed back up). Stack heights
  follow from the thickness of each item: a sheet's caliper, or what the
  cover's spine leaves each sheet when the spine is taken from the cover
  (section 3), the card's for a paperback cover. Each side is one box over all
  its items; it is drawn as its layers (cover, paper, cover), each bent at the
  spine in proportion like the leaves.
- The paper on each side is drawn as **one block** (top face = the visible
  page, side faces = the stacked paper edges, drawn with a fine stripe
  pattern). Only the leaf being turned is drawn separately. This keeps the number of
  draw calls and textures small no matter how many pages there are.
- **Bound at the spine (decision 2026-12-10, Thomas):** every leaf is glued
  to the spine, a strip as wide as the block is thick, so the two blocks are
  joined there, not two stacks of paper side by side (that left the side of
  the unturned leaves standing as a wall in the gutter). Seen from the tail:
  - The **gutter** is the point on the spine between the two top pages, at
    height (R − L)² / (L + R) for blocks L and R thick: on top of the block
    when it is closed or just opened, on the table in the middle, sliding
    between as the leaves turn.
  - Both **top pages** run from the gutter to their own height, each in a
    quarter sine over 2 × the height it climbs or falls (at most the page
    width, so it lies flat by the fore-edge), then lie flat. Just
    past the front, the first leaf climbs from the table to the top of the
    block; in the middle both pages rise out of a valley.
  - From the gutter the **spine** runs in a straight line down to each
    block's bottom leaf, as long as that block is thick: straight down when
    the block is thinner than the gutter is high, else slanting out to the
    table. The leaves between top and bottom follow in proportion.
  - Closed, the same rules give the square block.
  - This is a fixed shape, not paper physics (see the simplification below).
- **Page turn:** the leaf is a strip of ~40 segments bent along a curve. Base
  angle goes 0→π, plus a curl that's largest mid-turn, so paper bends and the
  leading edge goes first. The hinge stays at the gutter, and the leaf
  takes the shape of the top page it lifts off, blended into the one it lands
  on, so it never cuts into either stack. The book is bound as if that part
  of the leaf already lay on the left, so the gutter slides with the turn and
  the leaf and both stacks start and end where they lie at rest.
  The leaf is a surface with the front page on one side and the back page on
  the other; while it turns the stacks are drawn without it. A turn takes
  0.7 s, eased at both ends; while more turns are queued each runs faster, up
  to four times. The slider, Home and End jump without turning the leaves in
  between; so do the keys and buttons when the system asks for reduced motion.
  Covers use the same code with a third of the curl (paperback card) and the
  card's thickness; a hardcover's board turns straight, as board doesn't bend,
  board-sized where it lies, its hinge following its joint (drawn as one
  surface while it turns, not a block board thick: its upper face, the outer
  one as it lifts and the inner one as it lands; the hinge still runs to the
  outer face, sunk as at rest, so it doesn't jump as a turn starts or ends). A curled leaf turning back
  to the right curls the other way, so the fore-edge leads that way too.
- **Modules:** the stacks and their layers, the binding at the spine, the
  cover's spine panel and the turning leaf's curve are pure functions in
  `geometry.js`; which faces each item carries (pages, or the four cover
  faces), which show on each face of the book (settled or mid-turn), the
  spread label and where the reader is once a cover is added, removed or bound another way are in
  `book.js`. Both count items, covers included when there is one. Both are
  unit-tested without WebGL.
- **Cover (paperback):** each cover is a card as large as the trim, a layer of
  its side bent like the leaves, with plain card edges. Its faces show the
  cover's regions (section 4): outer front and back from cover page 1, inside
  front and back from page 2, plain card without one. The regions are those of
  a spine as thick as block and card as drawn (section 3): by the paper
  calculation, a cover designed for other paper shows its spine artwork on the
  front and back, or front and back artwork on the spine; from the cover's
  spine, it lands as designed. A click on a cover turns it like a page.
- **Cover (hardcover):** each board is a layer of its side like a card, but
  board thick, trim + 2 × square tall and trim + square − hinge wide, from a
  hinge past the spine to a square past the fore-edge: it stands past the
  pages at head, tail and fore-edge. Its faces show the board regions
  (section 4) and its edges the wrap folded round them, the strips of the
  spread just outside each board, as thick as the board. Inside, each board
  shows its pastedown, plain endpaper, and round it the turn-ins it leaves
  bare, a square wide at head, tail and fore-edge: the wrap folded over the
  board, beyond the strip round its edge (`cover.js` gives the rectangles,
  drawn from the outside's artwork into one texture of both insides).
- **Spine:** the cover's spine panel is always as long as the book is thick
  (block, a hardcover's flyleaves and 2 × card or board), front cover's edge
  first, and as tall as the boards. The spine region it shows is that book's
  spine as the check counts it (`cover.js`), the flyleaves as thick as the
  sheets drawn, at true size. A paperback's panel follows the glued edge of
  the block, from the left side's bottom leaf up to the gutter and down to the
  right side's: upright at the spine when the book is closed, folded flat under
  the gutter when it lies open in the middle. It hides the faces of the layers
  at the spine.
- **Case spine:** a hardcover's case is stiff and the block hangs free in it (a
  hollow back), so its spine panel doesn't follow the block: it is straight,
  centred between the block's edges at the spine and lying along the line
  between them (never below the table), upright when closed and flat under an
  open book, where the block's own spine shows above it (decision 2026-12-13,
  Thomas: folded into the gutter with the block, the case looked like two
  halves joined by a strip of paper). Closed, it hides the block's spine. It
  runs on over each hinge to the board's edge, sunk half a board into the
  joint on the way, and the hinges show their regions plus half the printer's
  allowance each: the case's slack at the joints. The boards are placed from
  the block, not the case, so open off the middle the case spine can run past
  a board's joint, by up to about 15% of the book's thickness less the hinge
  (from about 48 mm thick with the default hinge). That strip lies under the
  board on the table, in its outer face, and the hinges' artwork stretches or
  squeezes with the gap they span (a 7 mm hinge on a 67 mm book from almost
  nothing to about 13 mm). Barely open, the panel is lifted to stay above the
  table, off the line between the block's edges, so they poke through it (up
  to 0.3 mm on a 12 mm book, 3 mm on a 67 mm one); sliding it along that line
  instead would double the overshoot at the other end. All three are left as
  they are (decision 2026-12-14, Thomas: no warning about the hinge and no
  wider hinge drawn, as real hinges would be flagged and the artwork moved;
  cutting the strip made the panel jump mid-turn, and drawing it behind the
  board changed nothing visible. Open to change, e.g. by placing the boards
  from the case).
- **Reader's place:** adding a cover, or changing the binding, keeps the same
  leaves turned, and a closed book stays closed on the same side; removing it
  does the reverse, so a book open on the inside front cover or a flyleaf
  closes on page 1.
- **Edges:** the cut edges of the block show fine lines parallel to the pages
  0.5 mm apart (one line per 0.1 mm sheet would blur to flat colour at
  normal viewing distance).
- **Shading (decision 2026-11-29):** even ambient light (not a sky/ground
  light: that left the head white and the tail grey) plus a directional light that
  moves with the camera, so the face looked at square on shows paper and page
  at their own colour and faces seen at an angle shade off. On an open book
  the pages darken toward the gutter, with up to 20% less light at the spine
  (about 10% darker on screen, in sRGB) and none taken beyond 12 mm, as the
  paper there curves away from the light (decision 2026-11-30, Thomas). A
  turning leaf carries the shading of the page it lifts off and fades to that
  of the page it lands on, measured from its hinge, so the gutter doesn't
  flash as a turn starts or ends; while a leaf turns the stacks count as
  open, so opening or closing the book fades the shading in or out too.
  No shadow under the book: it doesn't change what the printer delivers.

### Simplification to revisit
The binding above is a fixed shape: straight spine arms, one curve for every
paper, and the gutter's height from the two block thicknesses alone. A page
keeps its full width across the table where it climbs or falls, so it is
drawn longer than the paper is: about 2 mm on a 120-page A5 book just past the
front, up to about 17 mm on a 1000-page one. A real
open book's spine curves, how far the paper bends depends on its stiffness and
grain, and thick books visibly bulge, which hides part of the inner margin.
Since the goal is to show what the printed book looks like, how much of the
gutter disappears matters; this is the first candidate after v1.

## 6. Rendering technology

**Decision (2026-11-28): three.js** (MIT), bundled into the build like pdf.js.
Compared with plain WebGL2 it costs ~700 kB but gives cameras, orbit controls,
raycasting, shadows and materials out of the box.

## 7. Interaction & UI

**Decision (2026-11-30):** one meaning per gesture. **Click a page to turn it, drag
anywhere to rotate the book.** Flipbooks usually turn a page by dragging its
corner, but on a 3D view that fights with rotating for the same gesture, so it
is not offered.

- **Click zones are the pages themselves**, found by raycasting, so they follow
  the book however it is turned: a click on the right page (page 1 when closed)
  turns forward, on the left page back. A press that moves less than 5 px is a
  click; more is a drag (orbit). Wheel or pinch zooms.
- **Showing which is which:** over a page the cursor is a pointer; everywhere
  else it is a grab hand, grabbing while dragging. Nothing on the book moves
  before the click: no tint, no overlay, no lift. Lifting the page under the
  pointer was tried and dropped (Thomas, 2026-12-05): the whole page popping out
  looked awful.
- **Keys:** ← and → turn a leaf, Home and End go to the front and the back;
  not while typing in a panel field.
- Clicks and key presses during a turn queue up, and queued turns run faster.
  A held key's repeats add turns only while fewer than four are queued, so the
  book stops soon after the key is let go; also Enter held on a focused ‹ or ›.
- **Bar under the book:** ‹ and › buttons, a slider that jumps straight to any
  spread, and the label: "p. 1", "pp. 42–43", "p. 120", or "Blank back" for an
  odd book closed back up; with a cover, "Front cover", "Inside back cover" and
  so on. Before the first turn a one-line hint shows above the bar: "Click a
  page to turn it · drag to rotate · ← → keys".
- **View presets:** **Front** (square on to page 1, under the left stack once
  the book is open), **Spine** (only while closed), **Back** (the last page) and
  **Open** (straight down on the whole book). Each frames the book as it is
  bent at the spine, a hardcover's boards included: open in the middle it is as wide as both pages plus the
  block thickness, and a square each side on a hardcover. While leaves turn, a preset frames
  the book as it lies once they reach the target. The camera only moves when the
  user moves it or picks a preset, never because a page turned (Thomas,
  2026-11-30).
- **Loading files (decision 2026-12-11, Thomas):** one drop zone takes one or
  two PDFs, dropped anywhere on the page or picked; each is classified by page
  size (section 4) and the wizard shows the guess and corrects it. An interior
  replaces the book and keeps the cover, a cover joins or replaces the cover
  and keeps the book, a combined file replaces both. A cover can come before
  the interior and has a **Remove cover** button. A file that can't be read is
  said under the drop zone and changes nothing; of more than two files, only
  the first two are read (said too). The cover's section, right under the
  interior's measurements so the check shows without scrolling, gives its trim
  size and bleed (with the inside spread's trim size when it differs from the
  outside's, flagged as mixed page sizes) and, once there is an interior, the spine check: OK / warning /
  error first, in words and colour, with how much the cover's spine is too wide
  or too narrow, then the designed and expected spine and the cover's height
  against the trim (same tolerance). The settings follow, in the wizard's
  groups: interior (trim size, bleed), cover (its own bleed), binding (paperback
  or hardcover; card thickness in mm, 0.3 mm default, Thomas 2026-12-10, or
  the hardcover's case, section 2; spine in 3D from, and
  the tolerance: OK within and warning up to, in mm) and paper.
- Side panel: everything from the wizard (section 2), editable live, plus the
  **check report:** trim size, page count, sheets, designed vs expected spine,
  cover height vs trim, odd page count, mixed page sizes.
- Quality: normal / high.

## 8. Packaging and browser support

**Least friction** for the user means: nothing to install. **Decision
(2026-11-28): a hosted static page** (GitHub Pages) is the main way to use it.
Open a URL, drop in the PDFs. All processing happens in the browser; the PDFs
are never uploaded. Everything the page needs (three.js, pdf.js and its worker)
is served from the same site, no third-party CDN.

A single offline file (`dist/book3d.html`, everything inlined) is a possible
later extra, not a v1 requirement.

Source lives in `src/` (HTML, CSS, JS modules); a build step produces the static site in `dist/`.

**App state:** `main.js` keeps one state object (the open document,
measurements, bleed, paper, the cover's open document, measurements and rendered pages, card, leaves turned, the spread paging is heading for and
the leaf turning) and one update function that draws the panel and the page bar
from it; the 3D scene's two stacks and the turning leaf are fed from the same
function. While a leaf turns, each animation frame moves the leaf and bends
the two stacks to the moving gutter, nothing else. The
scene draws once per task, after all the changes in it. Page textures are
not: rendering is slow, so pages come from the page cache (section 4), which
is cleared only when the file or the bleed changes (not on paper edits); clearing
cancels the render in progress. Until the new pages arrive the book shows bare
paper, also while a bleed is typed: never a crop that doesn't match the bleed shown
(decided 2026-12-01). A render that fails is said in the panel, not left as bare
paper. The scene gets its own module;
the geometry it is built from stays in pure, unit-tested functions.

**Browsers:** current versions of Firefox, Chrome and Edge (required) and Safari
(should work; WebGL2 and pdf.js both support it). Any OS. Minimum: WebGL2;
without it the panel still works and the view says WebGL2 is missing.
Touch (pinch/drag) on tablets is nice to have, not required for v1.

## 9. Testing

- `tests/fixtures/make_test_pdfs.py` generates printer-style test PDFs
  (A5 interior with 3 mm bleed, 120 pages; a cover with a correct 7.6 mm spine (60 sheets × 117 µm + 2 × 0.3 mm card) and
  inside cover; a cover with a wrong 12 mm spine, one without a TrimBox (3 mm fallback), one 4 mm taller than the trim (its height difference reported) and one 4 mm shorter, a three-page file (not offered as a cover, so taken as an interior), one whose inside spread has no bleed (page 2 smaller than page 1, measured on its own), the same without TrimBoxes (mixed page sizes reported) and the correct cover for the 1000-page interior (59.1 mm spine); full-bleed spread and edge tabs
  to check cropping). All fixtures carry a TrimBox except
  `interior_no_trimbox.pdf`, which tests the 3 mm fallback. For classifying:
  the cover with its inside spread followed by the interior in one file, the
  same with the outside spread only (case C), and an interior whose page 7 is
  another size, and one whose page 7 is the same size with a smaller TrimBox
  (both mixed page sizes), and a 5 mm bleed interior with a TrimBox on page 1
  only (not mixed). Further interiors: an odd page count (121), a non-ISO trim with 5 mm bleed (170×240), no bleed, bleed on the outer edge only (none at the gutter), one saved with compressed object streams and an xref stream, and one whose TrimBox was added by an incremental update, one with a rotated page (must be rejected), a file with no pages (refused), a 1000-page one (rendered on demand, must stay smooth), and a two-page one (a single leaf; loaded as a cover, it is too narrow to have a spine). Hardcover case wraps for the A5 interior: one with the right 12.25 mm spine (7.02 mm block + 2 × 0.117 mm flyleaf + 2 × 2.5 mm board) and one with an 18 mm spine, and the right one in front of the interior in one file (case C). CI generates them before the tests.
- Unit tests for detection, classification and its flags, the spine check and the cover regions, paperback and hardcover.
- Headless Firefox has no WebGL on Linux, so Firefox runs headed there, under
  `xvfb-run` (CI and `tests/e2e/update_baselines.sh`).
  Its parallel workers share one X display, so a window opening elsewhere can send
  a real pointer event into another test; in Firefox, pointer steps in the e2e
  tests are retried until they show (the other browsers run each step once, so a
  click that only works some of the time fails there).
- Screenshot tests with Playwright in **Chromium, Firefox and WebKit** (WebKit
  stands in for Safari) of fixed states: closed front, spine, back, head, open
  spread, mid-turn, interior-only (coverless block); with a cover its front,
  spine and back, inside front and back covers, the front cover mid-turn, and
  the wrong-spine cover from the front (its spine artwork creeping on) and the
  spine, and drawn from the cover's spine, front and spine again (no creep);
  an inside spread without bleed (the same as with), and a cover shorter
  than the trim (bare card at head and tail); and the panel's spine check in
  its colours; and a combined file, whose inside front cover and page 1 look
  exactly as from the two files. A hardcover: its front, spine and back
  boards, the squares and the wrap round the boards at head and tail, the
  inside front cover (pastedown and turn-ins) with its flyleaf, the front
  board mid-turn, and the wrong-spine case wrap from the front and the spine,
  from the paper (its spine artwork creeping onto the boards) and from the
  cover's spine (no creep).
- The wizard: every fixture case (A in either order, B, C with one or two cover
  pages, odd page count, mixed page sizes, a cover alone) is classified and
  flagged; it opens again only when the case changes; roles change in step 1;
  screenshots of the steps (panels, so made in the CI image like the spine
  check's).
- The 1000-page fixture checks that a long book costs no more than a short one:
  jumping through it keeps at most 40 page textures, and a spread in its middle,
  settled and mid-turn, takes the same draw calls as one in the 120-page book,
  with and without a cover.
  Frame rate itself is not tested: in CI, software WebGL shares the CPU with the
  other test workers, so it measures the machine more than the viewer.

## 10. Milestones

Agreed 2026-11-28. Milestones are sequential, and this table is the only
record of them (no GitHub milestones); PRs name the milestone they belong to,
e.g. "M1: …". **Every milestone ends live on the
hosted page** and passing in Chromium, Firefox and WebKit, so each step is a
usable viewer, not a half-built part.

The page block comes before covers: every case needs the block, and covers
are added on top of it.

| # | Milestone | Scope | Done when |
|---|---|---|---|
| M1 | Read the PDF | Drop an interior PDF; show page count, trim size, bleed (TrimBox or 3 mm fallback), sheets and expected block thickness from default paper. Paper and bleed editable. No 3D yet. | Every fixture is detected correctly (unit tests) and it works live in all three browsers. |
| M2 | Closed book, interior only (case B) | The bare block in 3D at true size and thickness: page 1 is the front, the last page the back, striped edges. Orbit camera, Front / Spine / Back presets. Page rendering set up for the rest of v1: pdf.js support files served from the site, and the document kept open after reading (section 4). One app state feeding panel and scene (section 8). | Screenshot tests of front, spine and back pass; an A5, 120-page fixture measures 148 × 210 × 7.0 mm in the model. |
| M3 | Open and page through | Spreads across the gutter, page turn with curl, click / arrow keys, spread slider, "pp. 42–43" label. Pages rendered on demand with a texture cache. | Screenshots of an open spread and a mid-turn pass; the full-bleed spread lines up across the gutter; a 1000-page PDF stays smooth. |
| M4 | Paperback with cover (case A) | Cover PDF wrapped around the physical block, inside cover included. Cover loaded separately from the interior: added, replaced or removed at any time without reloading the interior. Spine check report; switch between paper-based and cover-based spine. | Correct-spine fixture reports OK; wrong-spine fixture reports an error and the artwork visibly creeps in 3D; adding, swapping and removing a cover on a loaded interior works (e2e test). |
| M5 | Wizard | File classification incl. combined PDF (case C), the five wizard steps (section 2), settings remembered in the browser. | Every fixture case (A, B, C, odd page count, mixed sizes) is classified and flagged correctly. |
| M6 | Hardcover | Boards, square, hinge, wrap, board edges, hardcover spine check. | A hardcover fixture wraps correctly and its spine check passes. |

M1–M6 together are v1. **After v1:** a realistic gutter (curved spine, hidden
inner margin; see section 5), and endpapers of the user's own choosing (their
own paper, colour or printed artwork; Thomas 2026-12-12).

## 11. Open questions

None at the moment.
