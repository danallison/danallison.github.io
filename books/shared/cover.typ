// Paperback cover for "You are loved. You are free." books: back, spine and front on one
// sheet, with bleed. Built by scripts/build_book.py (build_cover), which passes the resolved
// cover data as JSON in sys.inputs.cover (sizes in inches, drawing sizes already computed).
//
// Positions and font sizes match the Volume 1 cover (Lulu, 2025), measured from the trim
// edges. Baselines are used for text, as in interior.typ.
//
// With c.template (IngramSpark), the page is the size of the printer's cover template, with the
// artwork where the template's bleed area is and the template's black trim and fold marks. The
// template itself isn't embedded: its coloured guides and sample images fail IngramSpark's checks.

#let c = json(bytes(sys.inputs.cover))
#let bleed = c.bleed * 1in
#let w = c.trim.width * 1in
#let h = c.trim.height * 1in
#let spine = c.spine * 1in
#let margin = 0.55in       // from the trim edges to the text and face mark
#let title-margin = 0.57in // from the front's right trim edge to the right-aligned title
#let mark-size = 0.425in   // face mark beside the author name (its frame; ink is 0.41")
#let cap-height = 0.175in  // of 15pt Libre Baskerville; centres the face mark on the text

#set document(title: c.title + " Volume " + str(c.volume) + " (cover)", author: c.author)
#let sheet-w = 2 * w + spine + 2 * bleed
#let sheet-h = h + 2 * bleed
#let tpl = c.at("template", default: none)
#set page(width: if tpl == none { sheet-w } else { tpl.width * 1in },
          height: if tpl == none { sheet-h } else { tpl.height * 1in }, margin: 0pt)
#set text(font: "Libre Baskerville", size: 15pt, lang: "en", hyphenate: false,
          top-edge: "baseline", bottom-edge: "baseline")

#let back-x = bleed
#let spine-x = bleed + w
#let front-x = bleed + w + spine

// A drawing with its ink box centred at (cx, cy), moved by its dx/dy. Not clipped.
#let drawing(d, cx, cy) = {
  let (x, y, cw, ch) = d.crop
  let full-w = d.width * 1in / cw
  let full-h = d.height * 1in / ch
  place(top + left,
        dx: cx - d.width * 1in / 2 - x * full-w + d.dx * 1in,
        dy: cy - d.height * 1in / 2 - y * full-h + d.dy * 1in,
        image(d.path, width: full-w, height: full-h))
}

// Text whose baseline sits at (x, y). With `width`, the text is aligned within that width.
#let line-at(x, y, body, width: auto, alignment: left) = place(top + left, dx: x, dy: y,
  block(width: width, align(alignment, body)))

#let mark(size) = image(c.face_mark, width: size)

#let artwork = [

// ---- Front ----

#line-at(front-x, bleed + 0.731in, width: w - title-margin, alignment: right, c.title)
#line-at(front-x, bleed + 1.009in, width: w - title-margin, alignment: right,
         text(weight: "bold")[Volume #c.volume])
#drawing(c.front, front-x + w / 2, bleed + h / 2)
#let author-baseline = bleed + h - 0.674in
#place(top + left, dx: front-x + margin,
       dy: author-baseline - cap-height / 2 - mark-size / 2, mark(mark-size))
#line-at(front-x + margin + mark-size + 0.155in, author-baseline, c.author)

// ---- Back ----

#drawing(c.back, back-x + w / 2, bleed + h / 2)

// ---- Barcode (IngramSpark only; KDP prints its own in this area) ----

// ISBN as EAN-13 plus the 5-digit add-on, at 85% of nominal size (0.28 mm modules), on white,
// filling the barcode area. Bar patterns come from scripts/barcode.py.
#if c.at("barcode_bars", default: none) != none {
  let b = c.barcode
  let code = c.barcode_bars
  let x = 0.011in                       // module (narrowest bar)
  let bx = spine-x - (b.inset + b.width) * 1in
  let by = bleed + h - (b.inset + b.height) * 1in
  let main-x = bx + (b.width * 1in - 167 * x) / 2 + 11 * x  // 11X quiet zone, 5X after the add-on
  let addon-x = main-x + 104 * x        // 9X gap after the main symbol
  let bars-top = by + 0.21in
  let bar-h = 0.76in
  let guard-h = bar-h + 5 * x
  let bars(pattern, x0, y0, height) = {
    let i = 0
    while i < pattern.len() {
      if pattern.at(i) == "1" {
        let j = i
        while j < pattern.len() and pattern.at(j) == "1" { j += 1 }
        place(top + left, dx: x0 + i * x, dy: y0, rect(width: (j - i) * x, height: height, fill: black))
        i = j
      } else { i += 1 }
    }
  }
  let digits(body, cx, y) = place(top + left, dx: cx - 1in, dy: y,
    block(width: 2in, align(center, text(font: "DejaVu Sans Mono", size: 8pt, body))))
  place(top + left, dx: bx, dy: by, rect(width: b.width * 1in, height: b.height * 1in, fill: white))
  digits(text(size: 7.5pt)[ISBN #code.isbn], main-x + 47.5 * x, by + 0.15in)
  bars(code.main, main-x, bars-top, bar-h)
  bars(code.guards, main-x, bars-top, guard-h)
  let below = bars-top + bar-h + 0.115in
  digits(code.digits.at(0), main-x - 6 * x, below)
  digits(code.digits.slice(1, 7), main-x + 24 * x, below)
  digits(code.digits.slice(7), main-x + 71 * x, below)
  digits(text(tracking: 0.03in, code.addon), addon-x + 23.5 * x, bars-top + 0.1in)
  bars(code.addon_bars, addon-x, bars-top + 0.14in, guard-h - 0.14in)
}

// ---- Spine (reads top to bottom) ----

// Laid out horizontally as a strip the length of the spine, then rotated a quarter turn
// clockwise: the strip's top edge becomes the spine's front-cover side.
#let spine-mark = calc.min(mark-size, spine - 0.145in)  // keeps 1/16" clear of each fold
#let strip = block(width: h, height: spine, {
  let base = spine / 2 + cap-height / 2 - 0.006in
  line-at(margin, base, [#text(size: 16.5pt, c.title)#box(width: 0.02in) #text(weight: "bold")[Volume #c.volume]])
  context {
    let name-w = measure(c.author).width
    let name-x = h - margin - name-w
    line-at(name-x, base, c.author)
    place(top + left, dx: name-x - 0.167in - spine-mark, dy: (spine - spine-mark) / 2,
          mark(spine-mark))
  }
})
#place(top + left, dx: spine-x, dy: bleed, rotate(90deg, reflow: true, strip))

// ---- Guides (proof only) ----

#if c.guides {
  let thin = 0.5pt
  let trim = (paint: rgb("#e0457b"), thickness: thin)
  let fold = (paint: rgb("#e0457b"), thickness: thin, dash: "dashed")
  let safe = (paint: rgb("#4da3ff"), thickness: thin, dash: "dotted")
  place(top + left, dx: bleed, dy: bleed, rect(width: 2 * w + spine, height: h, stroke: trim))
  for x in (spine-x, front-x) {
    place(top + left, dx: x, dy: 0pt, line(length: h + 2 * bleed, angle: 90deg, stroke: fold))
  }
  for x in (back-x, front-x) {
    place(top + left, dx: x + 0.125in, dy: bleed + 0.125in,
          rect(width: w - 0.25in, height: h - 0.25in, stroke: safe))
  }
  place(top + left, dx: spine-x + 0.0625in, dy: bleed + 0.125in,
        rect(width: spine - 0.125in, height: h - 0.25in, stroke: safe))
  if c.barcode != none {
    let b = c.barcode
    place(top + left, dx: spine-x - (b.inset + b.width) * 1in, dy: bleed + h - (b.inset + b.height) * 1in,
          rect(width: b.width * 1in, height: b.height * 1in, fill: rgb(255, 200, 0, 60),
               stroke: (paint: rgb("#d08a00"), thickness: thin),
               align(center + horizon, text(size: 8pt, top-edge: "cap-height", fill: rgb("#a06000"))[barcode])))
  }
}

]

#if tpl == none {
  artwork
} else {
  let ox = tpl.x * 1in
  let oy = tpl.y * 1in
  // White a point past the bleed edge (so it would cover the template's guides if laid on it).
  place(top + left, dx: ox - 1pt, dy: oy - 1pt, rect(width: sheet-w + 2pt, height: sheet-h + 2pt, fill: white))
  place(top + left, dx: ox, dy: oy, block(width: sheet-w, height: sheet-h, artwork))
  // The template's marks: 0.3" hairlines outside the bleed, at the trim (left and right of the
  // top and bottom trim lines) and below the bottom edge at each trim and fold line.
  let mark = (paint: black, thickness: 0.25pt)
  let len = 0.3in
  for y in (oy + bleed, oy + bleed + h) {
    place(top + left, dx: ox - len, dy: y, line(length: len, stroke: mark))
    place(top + left, dx: ox + sheet-w, dy: y, line(length: len, stroke: mark))
  }
  for x in (bleed, bleed + w, bleed + w + spine, bleed + 2 * w + spine) {
    place(top + left, dx: ox + x, dy: oy + sheet-h, line(length: len, angle: 90deg, stroke: mark))
  }
}
