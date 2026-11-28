# 3d-book-viewer

An offline viewer that shows a book you are typesetting as a real 3D object, with
thickness, spine and page-turn animation. It reads the **same PDFs you send to
the printer**: the cover as one wide spread and the interior with bleed.

> **Status: planning.** No viewer code yet. See [`docs/PLAN.md`](docs/PLAN.md)
> for the draft design and open questions.

## Planned features

- Runs entirely offline from a single HTML file. Your PDFs never leave your computer.
- Rotate the book to check the front, spine, back and page edges.
- Open the book and turn pages with a 3D page-curl animation.
- Checks the cover's spine width against page count × paper thickness, and
  shows a misfit the way it would look in print.
- Paperback and hardcover.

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
