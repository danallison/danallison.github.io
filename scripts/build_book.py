#!/usr/bin/env python3
"""Build a book interior or cover PDF from books/<name>/book.yml.

Requirements:
    pip install typst pyyaml
    ImageMagick (brew install imagemagick), to find each drawing's ink bounds

Usage:
    python build_book.py NAME [--bleed INCHES] [--output PATH]
    python build_book.py NAME --cover PRINTER [--spine INCHES] [--bleed INCHES] [--guides] [--output PATH]

Arguments:
    NAME      Book directory under books/ (e.g. volume-1)
    --cover   Build the paperback cover for a printer (kdp or ingram) instead of the interior
    --spine   Cover spine width in inches (default: from book.yml, else interior pages x paper)
    --guides  Draw trim, fold, safe-area and barcode guides on the cover (for checking only)
    --bleed   Bleed added to every edge, in inches (interior default: 0, as KDP and IngramSpark
              take interiors without bleed; cover default: 0.125)
    --output  Output PDF path (default: book-files/NAME/interior.pdf, interior-bleed.pdf with
              bleed, or cover-PRINTER.pdf)

Each drawing is sized and centered by its ink (ignoring the blank paper around it), scaled
to fit a box so it fills either the box's width or its height. Nothing is clipped. book.yml
drawings entries are either a drawing id or a mapping with `id` and one of `width` (inches),
`height` (inches), or `scale` (multiplier on the default size), plus optional `dx`/`dy`
(inches; nudge right/down from centered, for drawings that look off-center). Optional `sizing:` keys:
`max_width`, `max_height` (the box, in inches) and `crop` (false to place whole photos, as
Volume 1 does).

ISBNs are set by `isbn: {paperback: ..., ebook: ...}` in book.yml. Every one that's set is
listed on the copyright page (of the print book and the ebook), and each is checked for typos.

The cover is set by `cover:` in book.yml: `front` and `back` drawings (entries like the ones
above, always sized by their ink), plus optional `spine: {kdp: ..., ingram: ...}` widths,
`sizing: {front: {...}, back: {...}}` boxes, and `barcode: false` to leave no barcode area.
KDP prints its own barcode in that area, so the KDP cover leaves it blank; the IngramSpark cover
gets the paperback ISBN's barcode (EAN-13 with the 90000 "no price" add-on; see barcode.py).
`template: {ingram: {path: ..., pages: N}}` builds the IngramSpark cover to the cover template
IngramSpark emails (requested for N interior pages): the page is the template's size, with the
artwork where the template's bleed area is, its trim and fold marks, and its spine width. The
template itself isn't embedded (its guide colours and sample images fail IngramSpark's checks). The build stops if the interior's page
count no longer matches N, since the spine would be wrong; request a new template then.
"""

import argparse
import base64
import concurrent.futures
import json
import os
import re
import subprocess
import sys
import zlib
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).parent))
from barcode import encode as encode_barcode
from convert_to_png import find_magick, svg_size

REPO = Path(__file__).resolve().parent.parent
TEMPLATE = REPO / 'books' / 'shared' / 'interior.typ'
FONTS = REPO / 'books' / 'shared' / 'fonts'
INK_CACHE = REPO / 'book-files' / '.ink-bounds.json'

COVER_TEMPLATE = REPO / 'books' / 'shared' / 'cover.typ'

# Spine width per interior page on white paper, in inches. KDP's is from its help pages;
# IngramSpark's may differ slightly, so set its exact width from the cover template it emails
# (`cover: {spine: {ingram: ...}}` in book.yml).
SPINE_PER_PAGE = {'kdp': 0.002252, 'ingram': 0.002252}
# Kept clear in the bottom corner of the back cover, by the spine (inches).
BARCODE_AREA = {'width': 2.0, 'height': 1.2, 'inset': 0.25}
# Printers that need the barcode on the cover file (KDP adds its own in the area above).
BARCODE_PRINTERS = ('ingram',)
# Boxes the cover drawings' ink is fitted into. The front leaves ~0.6" to the title and the
# author line; the back is kept short enough to clear the barcode area when centred.
COVER_SIZING = {'front': {'max_width': 4.2, 'max_height': 5.0},
                'back': {'max_width': 4.2, 'max_height': 4.9}}

# Box each drawing's ink is fitted into. Leaves at least 1.1" to the page edges and about
# 1" between the drawing and the running header and page number.
DEFAULT_SIZING = {'max_width': 3.5, 'max_height': 5.0, 'crop': True}


def ink_bounds(svg: Path) -> list:
    """Return the ink's bounding box as fractions of the SVG frame: [x, y, width, height].

    Specks smaller than ~2pt across (stray marks on the paper) are ignored so they don't
    stretch the box.
    """
    out = subprocess.run(
        [find_magick(), '-density', '72', str(svg), '-background', 'white', '-flatten',
         '-threshold', '50%', '-define', 'connected-components:area-threshold=8',
         '-define', 'connected-components:mean-color=true', '-connected-components', '8',
         '-trim', '-format', '%w %h %X %Y %W %H', 'info:'],
        capture_output=True, text=True, check=True).stdout.split()
    w, h, x, y, fw, fh = (float(v) for v in out)
    return [x / fw, y / fh, w / fw, h / fh]


def load_ink_bounds(svgs: list) -> dict:
    """Ink bounds for each SVG path, cached by modification time (ImageMagick takes ~1s each)."""
    try:
        cache = json.loads(INK_CACHE.read_text())
    except (FileNotFoundError, ValueError):
        cache = {}
    key = lambda svg: str(svg.relative_to(REPO))
    stale = [svg for svg in svgs if cache.get(key(svg), {}).get('mtime') != svg.stat().st_mtime]
    if stale:
        print(f"Measuring ink bounds of {len(stale)} drawings...")
        with concurrent.futures.ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as ex:
            for svg, bounds in zip(stale, ex.map(ink_bounds, stale)):
                cache[key(svg)] = {'mtime': svg.stat().st_mtime, 'bounds': bounds}
        INK_CACHE.parent.mkdir(parents=True, exist_ok=True)
        INK_CACHE.write_text(json.dumps(cache, indent=1))
    return {svg: cache[key(svg)]['bounds'] for svg in svgs}


def resolve_image(path: str, entry: dict, sizing: dict, crop: list = None) -> dict:
    """Compute the placed size of one image (its ink, if `crop` is given) from the entry's overrides."""
    sw, sh = svg_size(REPO / path.lstrip('/'))
    if crop:
        sw, sh = sw * crop[2], sh * crop[3]
    aspect = sw / sh
    if 'width' in entry:
        w = entry['width']
    elif 'height' in entry:
        w = entry['height'] * aspect
    else:
        w = min(sizing['max_width'], sizing['max_height'] * aspect) * entry.get('scale', 1.0)
    return {'path': path, 'width': round(w, 4), 'height': round(w / aspect, 4), 'crop': crop,
            'dx': entry.get('dx', 0), 'dy': entry.get('dy', 0)}


ISBN_FORMATS = ('paperback', 'hardcover', 'ebook')


def isbn_list(book: dict) -> list:
    """The book's ISBNs as [(format, isbn)] in ISBN_FORMATS order, after checking each one."""
    isbns = book.get('isbn') or {}
    unknown = set(isbns) - set(ISBN_FORMATS)
    if unknown:
        raise ValueError(f"Unknown ISBN format(s): {', '.join(sorted(unknown))} (use {', '.join(ISBN_FORMATS)})")
    out = []
    for fmt in ISBN_FORMATS:
        isbn = str(isbns.get(fmt) or '').strip()
        if not isbn:
            continue
        digits = isbn.replace('-', '').replace(' ', '')
        if not (len(digits) == 13 and digits.isdigit() and
                sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(digits)) % 10 == 0):
            raise ValueError(f"The {fmt} ISBN {isbn} isn't a valid ISBN-13 (check for a typo)")
        out.append((fmt, isbn))
    return out


def resolve_book(book: dict) -> dict:
    sizing = {**DEFAULT_SIZING, **book.get('sizing', {})}
    entries = [{'id': e} if isinstance(e, str) else e for e in book['drawings']]
    svgs = [REPO / 'svgs' / f"{e['id']}.svg" for e in entries]
    missing = [str(svg.relative_to(REPO)) for svg in svgs if not svg.exists()]
    if missing:
        raise FileNotFoundError(f"Missing SVGs: {', '.join(missing)}")
    bounds = load_ink_bounds(svgs) if sizing['crop'] else {}

    drawings = [{'id': e['id'], **resolve_image(f"/svgs/{e['id']}.svg", e, sizing, bounds.get(svg))}
                for e, svg in zip(entries, svgs)]
    resolved = {**book, 'drawings': drawings, 'isbns': isbn_list(book)}
    if book.get('end_mark'):
        resolved['end_mark'] = resolve_image('/' + book['end_mark']['path'], book['end_mark'], sizing)
    return resolved


def page_count(pdf: bytes) -> int:
    """Number of pages in a PDF written by Typst."""
    return int(re.search(rb'/Type\s*/Pages\s*/Count\s+(\d+)', pdf).group(1))


def strip_icc(pdf: bytes) -> bytes:
    """Replace the gray ICC profile Typst attaches to its colors with plain DeviceGray, as
    IngramSpark asks (a profile can make black print as dark gray). Edits are made in place
    with the same byte lengths, so the cross-reference table stays valid. Raises ValueError
    if the PDF uses a color profile that isn't gray."""
    out = bytearray(pdf)
    plain = re.sub(rb'stream\r?\n.*?endstream', lambda m: b' ' * len(m.group(0)), pdf, flags=re.S)
    profiles = set()
    for m in re.finditer(rb'\[\s*/ICCBased\s+(\d+)\s+0\s+R\s*\]', plain):
        obj = m.group(1)
        head = re.search(rb'(?<![\d])' + obj + rb'\s+0\s+obj\s*<<(.*?)>>', plain, re.S)
        if not head or not re.search(rb'/N\s*1\b', head.group(1)):
            raise ValueError(f'object {obj.decode()} is a non-gray color profile; the PDF has color in it')
        out[m.start():m.end()] = b'/DeviceGray'.ljust(m.end() - m.start())
        profiles.add(obj)
    for obj in profiles:
        # Blank the profile object itself (it's no longer referenced): "N 0 obj <<>> endobj".
        m = re.search(rb'(?<![\d])' + obj + rb'\s+0\s+obj', plain)
        end = plain.index(b'endobj', m.end())
        out[m.end():end] = b'\n<<>>\n'.ljust(end - m.end())
    return bytes(out)


def compile_interior(resolved: dict, bleed: float = 0.0, **kwargs):
    """Compile the interior (PDF bytes, or PNG pages with format='png' and ppi), ending on a
    blank page if needed so the page count is even, as IngramSpark requires."""
    import typst

    args = dict(root=str(REPO), font_paths=[str(FONTS)])
    inputs = {'book': json.dumps(resolved), 'bleed': str(bleed)}
    pad = page_count(typst.compile(str(TEMPLATE), **args, sys_inputs=inputs)) % 2 == 1
    out = typst.compile(str(TEMPLATE), **args, **kwargs, sys_inputs={**inputs, 'pad': str(pad).lower()})
    return strip_icc(out) if isinstance(out, bytes) else out


def compile_cover(cover: dict, **kwargs):
    """Compile a resolved cover (PDF bytes, or PNG with format='png' and ppi)."""
    import typst

    out = typst.compile(str(COVER_TEMPLATE), root=str(REPO), font_paths=[str(FONTS)],
                        sys_inputs={'cover': json.dumps(cover)}, **kwargs)
    return strip_icc(out) if isinstance(out, bytes) else out


def build(name: str, bleed: float = 0.0, output: Path = None) -> Path:
    book = yaml.safe_load((REPO / 'books' / name / 'book.yml').read_text())
    if output is None:
        output = REPO / 'book-files' / name / ('interior-bleed.pdf' if bleed else 'interior.pdf')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(compile_interior(resolve_book(book), bleed))
    return output


def read_cover_template(path: Path) -> dict:
    """Read an IngramSpark cover template PDF: its page size, and the trim and spine folds from
    its trim marks. Returns inches, measured from the page's top-left corner."""
    data = path.read_bytes()
    size = re.search(rb'/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]', data)
    page_w, page_h = (float(v) / 72 for v in size.groups()[2:])
    xs, ys = set(), set()
    for m in re.finditer(rb'<<(.*?)>>\s*stream\r?\n', data, re.S):
        if b'/Subtype /Image' in m.group(1):
            continue
        raw = data[m.end():data.find(b'endstream', m.end())].strip()
        try:
            if b'ASCII85Decode' in m.group(1):
                raw = base64.a85decode(raw[:-2] if raw.endswith(b'~>') else raw)
            text = zlib.decompress(raw).decode('latin1')
        except (ValueError, zlib.error):
            continue
        # Trim and fold marks: short straight lines ("x1 y1 m x2 y2 l S").
        for x1, y1, x2, y2 in re.findall(r'([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l S', text):
            if y1 == y2:
                ys.add(float(y1))
            elif x1 == x2:
                xs.add(float(x1))
    if len(xs) != 4 or len(ys) != 2:
        raise ValueError(f"Couldn't find the trim marks in {path} (expected an IngramSpark template)")
    left, fold1, fold2, right = (x / 72 for x in sorted(xs))
    bottom, top = (y / 72 for y in sorted(ys))
    return {'width': page_w, 'height': page_h, 'trim_left': left, 'trim_top': page_h - top,
            'trim_width': right - left, 'trim_height': top - bottom, 'spine': round(fold2 - fold1, 4)}


def resolve_cover(book: dict, printer: str, spine: float = None, bleed: float = 0.125,
                  guides: bool = False) -> dict:
    """Resolve cover drawing sizes and spine width for one printer."""
    cover = {k: {'id': v} if k in ('front', 'back') and isinstance(v, str) else v
             for k, v in book['cover'].items()}
    pages = page_count(compile_interior(resolve_book(book)))
    template = None
    if cover.get('template', {}).get(printer):
        entry = cover['template'][printer]
        if entry.get('pages') != pages:
            raise ValueError(f"The {printer} cover template is for {entry.get('pages')} pages, but the "
                             f"interior has {pages}; request a new template for {pages} pages")
        t = read_cover_template(REPO / entry['path'])
        template = {'path': '/' + entry['path'], 'width': t['width'], 'height': t['height'],
                    'x': t['trim_left'] - bleed, 'y': t['trim_top'] - bleed}
        spine = spine or t['spine']
        trim = book['trim']
        if abs(t['trim_width'] - (2 * trim['width'] + spine)) > 0.005 or abs(t['trim_height'] - trim['height']) > 0.005:
            raise ValueError(f"The {printer} cover template's trim ({t['trim_width']:.3f}\" x "
                             f"{t['trim_height']:.3f}\") doesn't match this book's")
    if spine is None:
        spine = cover.get('spine', {}).get(printer) or round(pages * SPINE_PER_PAGE[printer], 4)

    svgs = {side: REPO / 'svgs' / f"{cover[side]['id']}.svg" for side in ('front', 'back')}
    bounds = load_ink_bounds(list(svgs.values()))
    sizing = {side: {**COVER_SIZING[side], **cover.get('sizing', {}).get(side, {})} for side in svgs}
    resolved = {
        'title': book['title'], 'volume': book['volume'], 'author': book['author'],
        'trim': book['trim'], 'pages': pages, 'spine': spine, 'bleed': bleed, 'guides': guides,
        'face_mark': '/books/shared/face-mark.svg',
        'barcode': BARCODE_AREA if cover.get('barcode', True) else None,
        'barcode_bars': None, 'template': template,
    }
    if resolved['barcode'] and printer in BARCODE_PRINTERS:
        paperback = dict(isbn_list(book)).get('paperback')
        if paperback:
            resolved['barcode_bars'] = encode_barcode(paperback)
    for side, svg in svgs.items():
        resolved[side] = resolve_image(f"/svgs/{cover[side]['id']}.svg", cover[side], sizing[side],
                                       bounds[svg])
    return resolved


def barcode_overlap(cover: dict) -> bool:
    """Whether the back drawing's ink box runs into the barcode area."""
    if not cover['barcode']:
        return False
    b, d, t = cover['barcode'], cover['back'], cover['trim']
    left, bottom = t['width'] / 2 - d['width'] / 2 + d['dx'], t['height'] / 2 + d['height'] / 2 + d['dy']
    right = left + d['width']
    return right > t['width'] - b['inset'] - b['width'] and bottom > t['height'] - b['inset'] - b['height']


def build_cover(name: str, printer: str, spine: float = None, bleed: float = 0.125,
                guides: bool = False, output: Path = None) -> Path:
    book = yaml.safe_load((REPO / 'books' / name / 'book.yml').read_text())
    cover = resolve_cover(book, printer, spine, bleed, guides)
    print(f"{cover['pages']} interior pages, spine {cover['spine']:.4f}\", "
          f"cover {2 * cover['trim']['width'] + cover['spine'] + 2 * bleed:.4f}\" x "
          f"{cover['trim']['height'] + 2 * bleed:.4f}\""
          + (f", on the {cover['template']['width']:g}\" x {cover['template']['height']:g}\" template"
             if cover['template'] else ''))
    if barcode_overlap(cover):
        print("Warning: the back drawing overlaps the barcode area (shrink or move it in book.yml)")
    if cover['barcode'] and printer in BARCODE_PRINTERS and not cover['barcode_bars']:
        print(f"Warning: no paperback ISBN in book.yml, so the {printer} cover has no barcode")

    if output is None:
        output = REPO / 'book-files' / name / f"cover-{printer}{'-guides' if guides else ''}.pdf"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(compile_cover(cover))
    return output


def main():
    parser = argparse.ArgumentParser(description='Build a book interior or cover PDF')
    parser.add_argument('name', help='Book directory under books/ (e.g. volume-1)')
    parser.add_argument('--cover', choices=sorted(SPINE_PER_PAGE), help='Build the cover for this printer')
    parser.add_argument('--spine', type=float, help='Cover spine width in inches')
    parser.add_argument('--guides', action='store_true', help='Draw guides on the cover')
    parser.add_argument('--bleed', type=float, help='Bleed in inches (interior: 0, cover: 0.125)')
    parser.add_argument('--output', type=Path, help='Output PDF path')
    args = parser.parse_args()

    if args.cover:
        bleed = 0.125 if args.bleed is None else args.bleed
        out = build_cover(args.name, args.cover, args.spine, bleed, args.guides, args.output)
    else:
        out = build(args.name, args.bleed or 0.0, args.output)
    print(f"Wrote {out.relative_to(REPO) if out.is_relative_to(REPO) else out}")


if __name__ == '__main__':
    main()
