"""Generate printer-style test PDFs: interiors with and without bleed, and one-page cover spreads."""
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor, white, black
import pikepdf
import re

TRIM_W, TRIM_H, BLEED = 148 * mm, 210 * mm, 3 * mm
PAGES = 120


def interior(path, trimbox=True, pages=PAGES, trim_w=TRIM_W, trim_h=TRIM_H, bleed=BLEED, gutter_bleed=True):
    """gutter_bleed=False: bleed on the outer edge only, as some printers ask, so right-hand pages have it on
    the right and left-hand pages on the left, each with its own TrimBox."""
    TRIM_W, TRIM_H, BLEED = trim_w, trim_h, bleed  # shadow the A5 defaults for this file
    W, H = TRIM_W + (2 if gutter_bleed else 1) * BLEED, TRIM_H + 2 * BLEED
    c = canvas.Canvas(path, pagesize=(W, H))
    for n in range(1, pages + 1):
        recto = n % 2 == 1
        x0, y0 = (0 if recto and not gutter_bleed else BLEED), BLEED  # trim origin
        if trimbox:
            c.setTrimBox((x0, y0, x0 + TRIM_W, y0 + TRIM_H))
        inner = 18 * mm
        outer = 14 * mm
        left = x0 + (inner if recto else outer)
        right = x0 + TRIM_W - (outer if recto else inner)
        if n == 1:
            c.setFont("Times-Bold", 26)
            c.drawCentredString(x0 + TRIM_W / 2, y0 + TRIM_H * 0.62, "The Test Book")
            c.setFont("Times-Italic", 13)
            c.drawCentredString(x0 + TRIM_W / 2, y0 + TRIM_H * 0.56, "a typesetting dummy")
        elif n in (40, 41):
            # full-bleed spread image across the gutter
            c.setFillColor(HexColor("#2b5d7c"))
            c.rect(0, 0, W, H, fill=1, stroke=0)
            c.setFillColor(HexColor("#e8b04a"))
            cx = W if n == 40 else 0
            c.circle(cx, H * 0.55, 60 * mm, fill=1, stroke=0)
            c.setFillColor(white)
            c.setFont("Helvetica-Bold", 14)
            c.drawCentredString(x0 + TRIM_W / 2, y0 + 12 * mm, f"full-bleed spread  –  page {n}")
        else:
            c.setFont("Times-Italic", 9)
            head = "The Test Book" if not recto else f"Chapter {1 + n // 20}"
            c.drawCentredString((left + right) / 2, y0 + TRIM_H - 12 * mm, head)
            c.setFont("Times-Roman", 10.5)
            y = y0 + TRIM_H - 22 * mm
            words = ("Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod "
                     "tempor incididunt ut labore et dolore magna aliqua").split()
            i = n
            while y > y0 + 22 * mm:
                line, k = [], 0
                while c.stringWidth(" ".join(line + [words[(i + k) % len(words)]]), "Times-Roman", 10.5) < right - left:
                    line.append(words[(i + k) % len(words)])
                    k += 1
                c.drawString(left, y, " ".join(line))
                i += k
                y -= 13.5
            c.setFont("Times-Roman", 10)
            px = right if recto else left
            (c.drawRightString if recto else c.drawString)(px, y0 + 10 * mm, str(n))
            # thumb tab bleeding off the outer edge
            c.setFillColor(HexColor("#c0392b"))
            ty = y0 + TRIM_H - (30 + (n // 20) * 22) * mm
            if recto:
                c.rect(x0 + TRIM_W - 5 * mm, ty, 5 * mm + BLEED, 16 * mm, fill=1, stroke=0)
            else:
                c.rect(0, ty, BLEED + 5 * mm, 16 * mm, fill=1, stroke=0)
            c.setFillColor(black)
        c.showPage()
    c.save()


def cover(path, spine_mm, inside=False, trimbox=True, trim_h=TRIM_H, extra_pages=0, inside_bleed=True):
    """A paperback cover spread for the A5 interior: page 1 outside, page 2 (inside=True) the inside spread.
    trim_h other than the interior's makes a cover that doesn't fit; extra_pages makes a file that isn't a cover;
    inside_bleed=False gives the inside spread no bleed, as some printers ask: page 2 is smaller than page 1."""
    TRIM_H = trim_h  # shadow the A5 default for this file
    S = spine_mm * mm
    W, H = 2 * BLEED + 2 * TRIM_W + S, TRIM_H + 2 * BLEED
    c = canvas.Canvas(path, pagesize=(W, H))
    if trimbox:
        c.setTrimBox((BLEED, BLEED, W - BLEED, H - BLEED))
    back_x = BLEED
    spine_x = BLEED + TRIM_W
    front_x = spine_x + S
    c.setFillColor(HexColor("#1f3a2e"))
    c.rect(0, 0, W, H, fill=1, stroke=0)
    # spine band in a different colour so misfits are obvious
    c.setFillColor(HexColor("#d9a441"))
    c.rect(spine_x, 0, S, H, fill=1, stroke=0)
    c.setFillColor(HexColor("#1f3a2e"))
    c.saveState()
    c.translate(spine_x + S / 2, BLEED + TRIM_H - 15 * mm)
    c.rotate(-90)
    c.setFont("Helvetica-Bold", min(10, spine_mm * 1.6))
    c.drawString(0, -min(10, spine_mm * 1.6) * 0.35, "THE TEST BOOK  ·  A. Author")
    c.restoreState()
    # front
    c.setStrokeColor(HexColor("#d9a441"))
    c.setLineWidth(1.2)
    c.rect(front_x + 8 * mm, BLEED + 8 * mm, TRIM_W - 16 * mm, TRIM_H - 16 * mm, stroke=1, fill=0)
    c.setFillColor(white)
    c.setFont("Times-Bold", 30)
    c.drawCentredString(front_x + TRIM_W / 2, BLEED + TRIM_H * 0.6, "The Test Book")
    c.setFont("Times-Italic", 14)
    c.drawCentredString(front_x + TRIM_W / 2, BLEED + TRIM_H * 0.52, "A. Author")
    c.setFillColor(HexColor("#d9a441"))
    c.circle(front_x + TRIM_W / 2, BLEED + TRIM_H * 0.3, 18 * mm, fill=1, stroke=0)
    # back
    c.setFillColor(white)
    c.setFont("Times-Italic", 11)
    for i, t in enumerate(["A book for testing a 3D preview.", "The spine is %.1f mm wide." % spine_mm,
                           "Bleed is 3 mm on every edge."]):
        c.drawString(back_x + 16 * mm, BLEED + TRIM_H - (30 + 7 * i) * mm, t)
    c.setFillColor(white)
    c.rect(back_x + TRIM_W - 50 * mm, BLEED + 14 * mm, 36 * mm, 20 * mm, fill=1, stroke=0)
    c.setFillColor(black)
    c.setFont("Helvetica", 7)
    c.drawCentredString(back_x + TRIM_W - 32 * mm, BLEED + 22 * mm, "BARCODE")
    c.showPage()
    if inside:
        if not inside_bleed:
            c.setPageSize((W - 2 * BLEED, H - 2 * BLEED))
            if trimbox:
                c.setTrimBox((0, 0, W - 2 * BLEED, H - 2 * BLEED))
            c.translate(-BLEED, -BLEED)  # draw as on page 1, the bleed falling off the page
        c.setFillColor(HexColor("#f3ead8"))
        c.rect(0, 0, W, H, fill=1, stroke=0)
        c.setFillColor(HexColor("#555555"))
        c.setFont("Times-Italic", 11)
        c.drawCentredString(BLEED + TRIM_W / 2, H / 2, "inside front cover")
        c.drawCentredString(front_x + TRIM_W / 2, H / 2, "inside back cover")
        c.showPage()
    for _ in range(extra_pages):
        c.drawString(BLEED + 10 * mm, H / 2, "not a cover page")
        c.showPage()
    c.save()


def case_wrap(path, spine_mm, square=3 * mm, hinge=7 * mm, wrap=15 * mm):
    """A hardcover case wrap for the A5 interior, one page: wrap, back board, hinge, spine, hinge, front board,
    wrap, with 3 mm bleed beyond the wrap. Hinge and board together are trim + square wide, the boards trim +
    2 x square tall. Thin lines mark the board edges and hinges, so where they land in 3D shows, and a pale mark
    on the wrap over each board's head and under its tail, at its hinge end and on the far half of the default
    2.5 mm board's thickness, shows which way the wrap runs round the board's edges; pale blue marks on the
    turn-ins show which way each is folded in."""
    S = spine_mm * mm
    TW, TH = 2 * wrap + 2 * (TRIM_W + square) + S, 2 * wrap + TRIM_H + 2 * square  # the cover's trim
    W, H = TW + 2 * BLEED, TH + 2 * BLEED
    c = canvas.Canvas(path, pagesize=(W, H))
    c.setTrimBox((BLEED, BLEED, W - BLEED, H - BLEED))
    board_w, board_h = TRIM_W + square - hinge, TRIM_H + 2 * square
    y0 = BLEED + wrap  # bottom of the boards
    spine_x = W / 2 - S / 2
    back_x = spine_x - hinge - board_w
    front_x = spine_x + S + hinge
    c.setFillColor(HexColor("#5a1f24"))  # the wrap, in the boards' colour, as printers ask
    c.rect(0, 0, W, H, fill=1, stroke=0)
    c.setFillColor(HexColor("#d9a441"))
    c.rect(spine_x, 0, S, H, fill=1, stroke=0)
    c.setFillColor(HexColor("#e8d9b0"))
    for x in (back_x + board_w - 30 * mm, front_x):
        for y in (y0 + board_h + 1.25 * mm, y0 - 2.5 * mm):
            c.rect(x, y, 30 * mm, 1.25 * mm, fill=1, stroke=0)
    # The turn-ins, a square past the board's 2.5 mm edge: a pale mark on their outer half at the hinge end of
    # head and tail, and at the head end of the fore-edge, so a turn-in mirrored the wrong way shows.
    c.setFillColor(HexColor("#c7d8e8"))
    for x in (back_x + board_w - 30 * mm, front_x):
        for y in (y0 + board_h + 4 * mm, y0 - 5.5 * mm):
            c.rect(x, y, 30 * mm, 1.5 * mm, fill=1, stroke=0)
    for x in (back_x - 5.5 * mm, front_x + board_w + 4 * mm):
        c.rect(x, y0 + board_h - 30 * mm, 1.5 * mm, 30 * mm, fill=1, stroke=0)
    c.setStrokeColor(white)
    c.setLineWidth(0.5)
    for x in (back_x, back_x + board_w, front_x, front_x + board_w):
        c.line(x, 0, x, H)
    for y in (y0, y0 + board_h):
        c.line(0, y, W, y)
    c.saveState()
    c.translate(spine_x + S / 2, y0 + board_h - 15 * mm)
    c.rotate(-90)
    c.setFillColor(HexColor("#5a1f24"))
    c.setFont("Helvetica-Bold", min(10, spine_mm * 1.6))
    c.drawString(0, -min(10, spine_mm * 1.6) * 0.35, "THE TEST BOOK  ·  A. Author")
    c.restoreState()
    c.setFillColor(white)
    c.setFont("Times-Bold", 30)
    c.drawCentredString(front_x + board_w / 2, y0 + board_h * 0.6, "The Test Book")
    c.setFont("Times-Italic", 14)
    c.drawCentredString(front_x + board_w / 2, y0 + board_h * 0.52, "Hardcover")
    c.setFillColor(HexColor("#d9a441"))
    c.circle(front_x + board_w / 2, y0 + board_h * 0.3, 18 * mm, fill=1, stroke=0)
    c.setFillColor(white)
    c.setFont("Times-Italic", 11)
    c.drawString(back_x + 16 * mm, y0 + board_h - 30 * mm, "The spine is %.2f mm wide." % spine_mm)
    c.showPage()
    c.save()


def add_trimbox_incrementally(src, dst):
    """Append an incremental update that gives page 1 a TrimBox, the way an editor saves changes.
    The old page object stays in the file; a reader must use the newer one from the update."""
    with pikepdf.open(src) as pdf:
        page = pdf.pages[0].obj
        num, mb = page.objgen[0], [float(v) for v in page.MediaBox]
        body = page.unparse(resolved=True).decode("latin-1")
        size, root = len(pdf.objects) + 1, pdf.Root.objgen[0]
    data = open(src, "rb").read()
    prev = int(data[data.rindex(b"startxref") + 9:].split()[0])
    trim = f"/TrimBox [ {BLEED} {BLEED} {mb[2] - BLEED} {mb[3] - BLEED} ]"
    obj = f"{num} 0 obj\n{body[:-2]}{trim} >>\nendobj\n".encode("latin-1")
    xref_at = len(data) + 1
    update = b"\n" + obj + f"xref\n{num} 1\n{len(data) + 1:010d} 00000 n \ntrailer\n<< /Size {size} /Root {root} 0 R /Prev {prev} >>\nstartxref\n{xref_at + len(obj)}\n%%EOF\n".encode()
    open(dst, "wb").write(data + update)


def swap_trimbox_corners(src, dst):
    """Write each TrimBox as [x1 y1 x0 y0]: the spec allows a rectangle's corners in either order."""
    with pikepdf.open(src) as pdf:
        for page in pdf.pages:
            t = page.obj.TrimBox
            page.obj.TrimBox = pikepdf.Array([t[2], t[3], t[0], t[1]])
        pdf.save(dst)


def overlong_lengths(src, dst):
    """Make each object and xref stream's /Length one byte too long, counting the EOL before `endstream`,
    as some producers do. The digit count stays the same, so no byte offset moves."""
    def bump(m):
        n = str(int(m[2]) + 1).encode()
        assert len(n) == len(m[2]), "a length crosses a power of ten; pick another source file"
        return m[1] + n
    data, count = re.subn(rb"(/Type /(?:ObjStm|XRef) /Length )(\d+)", bump, open(src, "rb").read())
    assert count >= 2, "no object or xref stream found"
    open(dst, "wb").write(data)


def rotate_page(src, dst, index):
    """Give one page /Rotate 90, as some tools do for a landscape page: rotated pages must be rejected."""
    with pikepdf.open(src) as pdf:
        pdf.pages[index].obj.Rotate = 90
        pdf.save(dst)


def concatenate(dst, *srcs):
    """One file of the pages of `srcs` in order, as a print PDF with the cover in front of the interior."""
    parts = [pikepdf.open(src) for src in srcs]  # open until saved: the pages are copied then
    with pikepdf.new() as pdf:
        for part in parts:
            pdf.pages.extend(part.pages)
        pdf.save(dst)
    for part in parts:
        part.close()


def replace_page(src, other, dst, index):
    """Swap one page for the same page of another file, so the file has a page of another size."""
    with pikepdf.open(src) as pdf, pikepdf.open(other) as o:
        pdf.pages[index] = o.pages[index]
        pdf.save(dst)


def inset_trimbox(src, dst, index, by):
    """Move one page's TrimBox `by` further in on every edge: the page keeps its size, its trim is smaller."""
    with pikepdf.open(src) as pdf:
        t = [float(v) for v in pdf.pages[index].obj.TrimBox]
        pdf.pages[index].obj.TrimBox = pikepdf.Array([t[0] + by, t[1] + by, t[2] - by, t[3] - by])
        pdf.save(dst)


def keep_first_trimbox(src, dst):
    """Drop the TrimBox from every page but page 1, as some tools write it."""
    with pikepdf.open(src) as pdf:
        for page in pdf.pages[1:]:
            del page.obj.TrimBox
        pdf.save(dst)


if __name__ == "__main__":
    import sys
    out = sys.argv[1] if len(sys.argv) > 1 else "tests/fixtures/out"
    import os
    os.makedirs(out, exist_ok=True)
    interior(f"{out}/interior.pdf")
    interior(f"{out}/interior_no_trimbox.pdf", trimbox=False)  # exercises the 3 mm bleed fallback
    interior(f"{out}/interior_odd.pdf", pages=121)  # odd page count: 61 sheets, last leaf blank on the back
    interior(f"{out}/interior_170x240_5mm.pdf", trim_w=170 * mm, trim_h=240 * mm, bleed=5 * mm)  # non-ISO, non-3 mm
    interior(f"{out}/interior_no_bleed.pdf", bleed=0)  # TrimBox equals the page
    interior(f"{out}/interior_no_gutter_bleed.pdf", gutter_bleed=False)  # bleed on the outer edge only
    interior(f"{out}/interior_1000.pdf", pages=1000)  # a long book: rendered on demand, must stay smooth
    interior(f"{out}/interior_2.pdf", pages=2)  # one leaf: while it turns, both stacks are empty
    # Same interior re-saved the way many modern tools write PDFs: compressed object streams and an xref stream.
    with pikepdf.open(f"{out}/interior.pdf") as pdf:
        pdf.save(f"{out}/interior_objstreams.pdf", object_stream_mode=pikepdf.ObjectStreamMode.generate)
    add_trimbox_incrementally(f"{out}/interior_no_trimbox.pdf", f"{out}/interior_incremental.pdf")
    swap_trimbox_corners(f"{out}/interior.pdf", f"{out}/interior_trimbox_swapped.pdf")
    overlong_lengths(f"{out}/interior_objstreams.pdf", f"{out}/interior_overlong_length.pdf")
    rotate_page(f"{out}/interior.pdf", f"{out}/interior_rotated.pdf", 59)  # mid-book, so checking page 1 is not enough
    with pikepdf.new() as pdf:  # a page tree with /Count 0: pdf.js opens it, the viewer must refuse it
        pdf.save(f"{out}/no_pages.pdf")
    # Owner password only: pdf.js opens it, our TrimBox reader refuses it, so it exercises the 3 mm fallback.
    with pikepdf.open(f"{out}/interior.pdf") as pdf:
        pdf.save(f"{out}/interior_encrypted.pdf", encryption=pikepdf.Encryption(owner="o", user=""))
    # 120 pages = 60 sheets; default paper 117 um -> 7.02 mm, plus 2 x 0.3 mm cover card = 7.6 mm
    cover(f"{out}/cover.pdf", 7.6, inside=True)
    cover(f"{out}/cover_wrong_spine.pdf", 12.0)
    cover(f"{out}/cover_no_trimbox.pdf", 7.6, trimbox=False)  # bleed falls back to 3 mm
    cover(f"{out}/cover_tall.pdf", 7.6, trim_h=TRIM_H + 4 * mm)  # 4 mm taller than the interior: height difference reported
    cover(f"{out}/cover_short.pdf", 7.6, trim_h=TRIM_H - 4 * mm)  # 4 mm shorter: bare card at head and tail
    cover(f"{out}/cover_three_pages.pdf", 7.6, inside=True, extra_pages=1)  # not a cover file: taken as an interior
    cover(f"{out}/cover_inside_no_bleed.pdf", 7.6, inside=True, inside_bleed=False)  # page 2 smaller than page 1
    # ...and without TrimBoxes: both pages take the 3 mm default, so the inside's trim comes out 6 mm smaller
    cover(f"{out}/cover_inside_no_bleed_no_trimbox.pdf", 7.6, inside=True, inside_bleed=False, trimbox=False)
    # 1000 pages = 500 sheets x 117 um = 58.5 mm, plus 2 x 0.3 mm card = 59.1 mm
    cover(f"{out}/cover_1000.pdf", 59.1)
    # Hardcover case wraps: 60 sheets x 117 um = 7.02 mm block + 2 flyleaves (0.234 mm) + 2 x 2.5 mm board = 12.25 mm
    case_wrap(f"{out}/cover_hardcover.pdf", 12.25)
    case_wrap(f"{out}/cover_hardcover_wrong_spine.pdf", 18.0)
    # Case C: cover and interior in one file, the cover first (outside only, or outside and inside)
    concatenate(f"{out}/combined.pdf", f"{out}/cover.pdf", f"{out}/interior.pdf")
    concatenate(f"{out}/combined_outside_only.pdf", f"{out}/cover_wrong_spine.pdf", f"{out}/interior.pdf")
    concatenate(f"{out}/combined_hardcover.pdf", f"{out}/cover_hardcover.pdf", f"{out}/interior.pdf")
    replace_page(f"{out}/interior.pdf", f"{out}/interior_170x240_5mm.pdf", f"{out}/interior_mixed.pdf", 6)  # page 7 larger
    inset_trimbox(f"{out}/interior.pdf", f"{out}/interior_mixed_trim.pdf", 6, 5 * mm)  # page 7 trimmed 10 mm smaller
    # Page 1's 5 mm bleed applies to the pages without a TrimBox, not the 3 mm default: not mixed sizes
    keep_first_trimbox(f"{out}/interior_170x240_5mm.pdf", f"{out}/interior_5mm_trimbox_page1.pdf")
    print("ok")
