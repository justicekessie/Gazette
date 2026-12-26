# Document templates

Ghazette's house style for printed documents: briefs, letters, submissions and
memoranda. A document made from this template and the application look like the
same institution, because both read their colours and faces from the same
tokens.

| File | What it is |
|---|---|
| `letterhead.css` | The stylesheet. Tokens carried over from `web/src/app/globals.css` |
| `letterhead.html` | The template. Every block is a worked example of one part of the style |
| `ghana-row.webp` | One row of the sign-in skin, cut from `web/public/ghana-skin.webp` |
| `fonts.css`, `fonts/` | Static cuts of Inter, Newsreader and UnifrakturMaguntia |

## Making a document

1. Copy `letterhead.html` and rename it for what you are writing.
2. Replace the content and delete the blocks you do not need.
3. Open it in a browser. Print, or save as PDF, for A4.

No build step, no dependencies and no network: the three fonts are served with
the document from `fonts/`.

They are **static** cuts, one file per weight, and that is deliberate. Chromium
cannot embed a variable-font instance in a PDF; it falls back to Type 3 glyph
procedures, which print soft and distort at small sizes. Google Fonts serves
Inter and Newsreader as variable fonts, so a document that loads them from
there prints badly however good it looks on screen. The files here come from
`@fontsource` 5.3.1 and are licensed under the OFL.

## What the style gives you

- **The Ghana stripe** across the top of every sheet, and under the `h1`.
- **The masthead** in UnifrakturMaguntia, with the knot mark from
  `web/public/gazette.png`. The template reaches it by relative path, so the
  mark is never duplicated into this folder.
- **Newsreader** for body text, the application's editorial face, and **Inter**
  for tables, captions, notes and anything in small print.
- **A4 print rules.** One `.sheet` is one page. The page itself carries no
  margin: the sheet's 14mm by 15mm padding is the margin, because Chrome clips
  anything outside the page's content box and a real page margin would cut the
  full-bleed art row off at the text block. Backgrounds and the stripe are set
  to print rather than drop out.
- **Status pills** (`.state.built`, `.partial`, `.no`, `.stop`) matching the
  application's own pill colours.
- **One row of the skin.** `ghana-row.webp` is a horizontal cut of the sign-in
  and registration artwork (`web/public/ghana-skin.webp`): atumpan drums, the
  Independence Arch, aben horns, adinkra and leaves. The cut is snapped to the
  pattern's quietest rows, so as little as possible is sliced through. It goes
  below the sources, as the last thing on the last sheet, and runs full bleed
  from one paper edge to the other rather than sitting inside the text block.
- **A dark-mode desk.** The sheet stays paper in either theme; only the
  background around it darkens.

## The name

The application is **Ghazette**, a distortion of *gazette* with Ghana folded
into the first syllable. The `.namenote` block states it once, under the
masthead, for readers who meet the name cold.

Lowercase *gazette* keeps its ordinary meaning: the official publication a bill
appears in before it reaches Parliament. Do not rename that, or *gazetted*.

## Conventions

- The letterhead block goes on the first sheet only. Later sheets start straight
  into an `h2`.
- Every sheet carries a `.foot` with the mark and a page number. A sheet taller
  than one page silently becomes two, and the numbers then lie: check the
  printed PDF's page count against the labels before sending.
- Print runs a tighter type scale than the screen, set in the `@media print`
  block. A sheet fits one A4 page at up to about 1,100px measured in print
  media at 794px wide; past that, cut words rather than shrink the scale
  further.
- Anything the sender must replace before sending is wrapped in `.fill`, which
  renders in gold and is hard to miss.
- `.docmeta .site` puts an address line under the date. Give it link text, not
  a bare URL. On paper the address is then invisible, so put it in the body too
  if the document is meant to be printed and passed on.
- `.note` is for a caveat worth flagging. Used more than once or twice in a
  document, it stops working.
- Keep the independence disclaimer on any document that goes outside the
  project.

## Changing the style

Edit `letterhead.css`, not the copies. If a token changes in
`web/src/app/globals.css`, change it here too: the two files are kept in step by
hand, not by a build.
