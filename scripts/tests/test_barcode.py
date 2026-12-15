"""Tests for scripts/barcode.py (ISBN barcodes for the IngramSpark cover)."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from barcode import decode_ean13, ean5, ean13, encode

ISBNS = ['979-8-9829619-0-7', '979-8-9829619-2-1', '978-0-306-40615-7', '978-1-4028-9462-6']


def row(pattern, px=3, quiet=11):
    """A scanline for a module pattern, `px` pixels per module, with quiet zones."""
    return [False] * quiet * px + [c == '1' for c in pattern for _ in range(px)] + [False] * quiet * px


def test_ean13_structure():
    p = ean13('9798982961907')
    assert len(p) == 95
    assert p[:3] == '101' and p[45:50] == '01010' and p[-3:] == '101'


def test_ean13_known_left_half():
    # 9780306406157: first digit 9 → parity LGGLGL; digit 7 in L is 0111011, 8 in G is 0001001.
    p = ean13('9780306406157')
    assert p[3:10] == '0111011'
    assert p[10:17] == '0001001'


@pytest.mark.parametrize('isbn', ISBNS)
def test_round_trip(isbn):
    code = encode(isbn)
    assert decode_ean13(row(code['main'])) == isbn.replace('-', '')


def test_round_trip_with_addon_and_uneven_pixels():
    code = encode(ISBNS[0])
    line = row(code['main'] + '0' * 9 + code['addon_bars'], px=7)
    assert decode_ean13(line) == '9798982961907'


def test_guards_are_the_long_bars():
    code = encode(ISBNS[0])
    assert code['guards'].count('1') == 6
    assert all(code['main'][i] == '1' for i, c in enumerate(code['guards']) if c == '1')


def test_ean5_no_price():
    # 90000: checksum (3*9) % 10 = 7 → parity LGLGL.
    p = ean5('90000')
    assert len(p) == 47
    assert p[:4] == '1011'           # start guard
    assert p[4:11] == '0001011'      # 9 in L
    assert p[11:13] == '01'          # separator
    assert p[13:20] == '0100111'     # 0 in G


def test_decode_rejects_a_flipped_bar():
    p = list(ean13('9798982961907'))
    p[20] = '1' if p[20] == '0' else '0'
    with pytest.raises(ValueError):
        decode_ean13(row(''.join(p)))
