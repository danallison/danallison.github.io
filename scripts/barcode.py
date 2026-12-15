"""ISBN barcodes for book covers: EAN-13 with a 5-digit add-on (the "Bookland" layout).

encode() returns the bar patterns that books/shared/cover.typ draws; decode_ean13() reads a
row of a rendered barcode back, so the preflight check can confirm the printed bars encode the
book's ISBN. The add-on 90000 means "no suggested retail price" (US convention); the price
lives in the retailer listings, so it can change without changing the cover.

Patterns are strings of '1' (bar) and '0' (space), one character per module (narrowest bar).
"""

L_CODES = ['0001101', '0011001', '0010011', '0111101', '0100011',
           '0110001', '0101111', '0111011', '0110111', '0001011']
R_CODES = [''.join('1' if b == '0' else '0' for b in code) for code in L_CODES]
G_CODES = [code[::-1] for code in R_CODES]
CODES = {'L': L_CODES, 'G': G_CODES, 'R': R_CODES}

# EAN-13: the first digit isn't drawn as bars; it sets which of the left six digits use G codes.
EAN13_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
                'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
# EAN-5: the add-on's checksum sets its parity pattern (it has no check digit of its own).
EAN5_PARITY = ['GGLLL', 'GLGLL', 'GLLGL', 'GLLLG', 'LGGLL',
               'LLGGL', 'LLLGG', 'LGLGL', 'LGLLG', 'LLGLG']

NO_PRICE = '90000'


def ean13(digits: str) -> str:
    """The 95-module pattern for a 13-digit EAN (an ISBN-13 without hyphens)."""
    assert len(digits) == 13 and digits.isdigit(), digits
    d = [int(c) for c in digits]
    left = ''.join(CODES[p][n] for p, n in zip(EAN13_PARITY[d[0]], d[1:7]))
    right = ''.join(R_CODES[n] for n in d[7:])
    return '101' + left + '01010' + right + '101'


def ean5(digits: str) -> str:
    """The 47-module pattern for a 5-digit add-on."""
    assert len(digits) == 5 and digits.isdigit(), digits
    d = [int(c) for c in digits]
    parity = EAN5_PARITY[(3 * (d[0] + d[2] + d[4]) + 9 * (d[1] + d[3])) % 10]
    return '1011' + '01'.join(CODES[p][n] for p, n in zip(parity, d))


def encode(isbn: str, addon: str = NO_PRICE) -> dict:
    """Bar patterns and human-readable text for an ISBN barcode."""
    digits = isbn.replace('-', '')
    main = ean13(digits)
    # The start, centre and end guard bars are drawn longer than the rest.
    guards = ''.join(c if i < 3 or 45 <= i < 50 or i >= 92 else '0' for i, c in enumerate(main))
    return {'isbn': isbn, 'digits': digits, 'main': main, 'guards': guards, 'addon': addon,
            'addon_bars': ean5(addon)}


def decode_ean13(row: list) -> str:
    """Decode a scanline across an EAN-13 (a list of booleans, True for dark), or raise
    ValueError. The row may include the quiet zones and an add-on to the right."""
    runs = []  # [dark, length]
    for dark in row:
        if runs and runs[-1][0] == dark:
            runs[-1][1] += 1
        else:
            runs.append([dark, 1])
    while runs and not runs[0][0]:
        runs.pop(0)
    # Start guard, 6 digits x 4 runs, centre guard (5), 6 x 4, end guard: 59 runs.
    if len(runs) < 59:
        raise ValueError('too few bars for an EAN-13')
    runs = runs[:59]
    module = sum(n for _, n in runs) / 95
    widths = [max(1, round(n / module)) for _, n in runs]
    if widths[:3] != [1, 1, 1] or widths[27:32] != [1] * 5 or widths[56:59] != [1, 1, 1]:
        raise ValueError(f'guard bars not found (module {module:.2f} px)')

    def digit(chunk, first_dark):
        bits = ''.join(('1' if (i % 2 == 0) == first_dark else '0') * w for i, w in enumerate(chunk))
        for kind, codes in CODES.items():
            if bits in codes:
                return kind, codes.index(bits)
        raise ValueError(f'unreadable digit {bits}')

    left = [digit(widths[3 + 4 * i: 7 + 4 * i], False) for i in range(6)]
    right = [digit(widths[32 + 4 * i: 36 + 4 * i], True) for i in range(6)]
    parity = ''.join(kind for kind, _ in left)
    if parity not in EAN13_PARITY or any(kind != 'R' for kind, _ in right):
        raise ValueError(f'bad parity {parity}')
    digits = str(EAN13_PARITY.index(parity)) + ''.join(str(n) for _, n in left + right)
    total = sum(int(c) * (1 if i % 2 == 0 else 3) for i, c in enumerate(digits))
    if total % 10:
        raise ValueError(f'check digit wrong in {digits}')
    return digits
