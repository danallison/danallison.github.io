"""Tests for reading IngramSpark cover templates (build_book.read_cover_template)."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from build_book import REPO, read_cover_template

# Values printed on each template: spine width and the 15" x 12" document size.
TEMPLATES = [('volume-1', 0.559), ('volume-2', 0.444)]


@pytest.mark.parametrize('volume, spine', TEMPLATES)
def test_reads_spine_and_page(volume, spine):
    t = read_cover_template(REPO / 'books' / volume / 'ingram-cover-template.pdf')
    assert t['spine'] == spine
    assert (t['width'], t['height']) == (15.0, 12.0)
    assert t['trim_height'] == pytest.approx(8.27, abs=0.001)
    assert t['trim_width'] == pytest.approx(2 * 5.83 + spine, abs=0.001)
    # The bleed area starts at the top of the page.
    assert t['trim_top'] == pytest.approx(0.125, abs=0.002)


def test_rejects_other_pdfs(tmp_path):
    pdf = tmp_path / 'other.pdf'
    pdf.write_bytes(b'%PDF-1.4\n1 0 obj << /MediaBox [0 0 612 792] >> endobj\n%%EOF')
    with pytest.raises(ValueError):
        read_cover_template(pdf)


def test_strip_icc_keeps_pdf_valid_and_gray():
    import re
    from build_book import compile_cover, resolve_cover
    import yaml
    book = yaml.safe_load((REPO / 'books' / 'volume-2' / 'book.yml').read_text())
    pdf = compile_cover({**resolve_cover(book, 'ingram'), 'template': None})
    plain = re.sub(rb'stream\r?\n.*?endstream', b'', pdf, flags=re.S)
    assert b'/ICCBased' not in plain
    assert b'/DeviceGray' in plain
    # The cross-reference offsets still point at their objects.
    xref = int(re.search(rb'startxref\s+(\d+)', pdf).group(1))
    assert pdf[xref:xref + 4] == b'xref'
    table = pdf[xref:].split(b'trailer')[0].split(b'\n')[2:]
    for num, line in enumerate(table, start=0):
        if line.endswith(b' n') or line.rstrip().endswith(b'n'):
            offset = int(line.split()[0])
            assert re.match(rb'\d+ 0 obj', pdf[offset:offset + 20]), num
