# Float Words · 浮词小世界

English | [简体中文](README.zh-CN.md)

Float Words is an offline English vocabulary gallery. Pan and zoom through words from your reading, open the original sentences and annotations, and filter a library by source, difficulty, part of speech, rarity, or tags. The interface and demo glosses are in Simplified Chinese. The gallery uses WebGL2 with a Canvas 2D fallback.

| Bookshelf and gallery | Source and vocabulary filters |
| --- | --- |
| ![The bookshelf groups demo articles by source type.](docs/assets/bookshelf.png) | ![The filter drawer narrows the gallery by source, difficulty, and more.](docs/assets/filter_drawer.png) |

## Run locally

Use Node.js 22 LTS or 24 LTS. From the repository root, run:

```bash
npm ci
npm run dev
```

Open the address printed by Vite. To test and build:

```bash
npm test
npm run build
```

| Build output | Use |
| --- | --- |
| `dist/float-words-demo.html` | Open directly in a browser to explore four sample decks offline. |
| `dist/float-words-shell.html` | Reusable template for building an offline gallery from your own decks. |
| `dist/index.html` | Static site entry point. Run `npm run preview` to serve it locally. |

Words shared by several articles appear once in the gallery. Each occurrence keeps its source, original sentence, and part of speech. The gallery shows up to 80 words per screen. The test suite exercises pagination and filtering with a synthetic library of 100 articles.

Use `F` to switch between the overview and opening view, `+` or `-` to zoom, and `0` to reset the view. In a word sheet, `←` and `→` move between words. `Esc` closes the open menu or sheet.

## Build a gallery from a word deck

After building the HTML template, use Python 3.10 or later to insert one or more decks. The resulting HTML opens offline.

```bash
python scripts/stamp-decks.py --decks-dir demo-decks --out dist/my-library.html
```

Use `--deck path/to/passage.bundle.json` for a single deck and repeat the flag to select multiple decks. Pass `--overwrite` to regenerate an existing gallery. Each deck follows the [study-bundle schema](schema/study-bundle.v1.schema.json). The companion `handwritten-study-pdf` project can render the same JSON as a reading PDF.

## Browser checks

```bash
python -m pip install playwright
python -m playwright install chromium
python scripts/qa_float_html.py dist/float-words-demo.html --out-dir tmp/qa_pngs --expect-decks 4
```

## GitHub Pages

Pushing to `main` runs the build and tests. To publish the demo separately, set **Settings → Pages → Source** to **GitHub Actions**, then manually run **CI & GitHub Pages** for `main` from the Actions tab.

## License and demo material

The project is licensed under [MIT](LICENSE). It includes abridged excerpts from Henry David Thoreau’s *Walden* (1854) and Francis Bacon’s *Of Studies* (1625). The English originals are in the public domain. The other two sample decks are written for the demo. [Walden](https://www.gutenberg.org/ebooks/205) · [The Essays of Francis Bacon](https://www.gutenberg.org/ebooks/575)
