# 3d-book-viewer

A browser-based viewer that shows any book, supplied as its print-ready PDF,
as the physical object it will become: right size, right thickness, cover
wrapped around the right spine, and pages you can turn in 3D. It reads the
**same PDFs you send to the printer** and nothing is uploaded anywhere.

> **Status: planning.** No viewer code yet. See [`docs/PLAN.md`](docs/PLAN.md)
> for the draft design and open questions.

## Planned features

- Works for any book: interior PDF plus cover PDF, interior only (shown as
  the bound page block, as if the cover were removed), or one combined PDF.
- Paperback and hardcover.
- European defaults (ISO 216 sizes, 3 mm bleed, paper in g/m²), all editable
  through a setup wizard.
- Rotate the book to check the front, spine, back and page edges.
- Open the book and turn pages with a 3D page-curl animation.
- Checks the cover's spine width against page count × paper thickness, and
  shows a misfit the way it would look in print.
- Runs in current Firefox, Chrome, Edge and Safari on any OS. Nothing to
  install: it's a web page, and your PDFs stay on your computer.

## Repository layout

```
docs/PLAN.md                    draft design, maths and open questions
src/                            viewer source (to come)
tests/fixtures/make_test_pdfs.py  generates printer-style test PDFs
```

Generate the test PDFs (needs Python with `reportlab`):

```
python3 tests/fixtures/make_test_pdfs.py   # writes tests/fixtures/out/
```

## License

GPL-3.0. Bundled third-party code keeps its own license (pdf.js: Apache-2.0).
