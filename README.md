# Smart dark mode

A Tampermonkey userscript that turns light websites dark and leaves sites that are already dark alone.

![The same test pages with no script, with the original one-line script, and with Smart dark mode](docs/before-after.png)

I tried a lot of dark mode extensions for Chrome, and every one of them broke somewhere: a site that was already dark came out white, images turned into negatives, or something looked off and I had no way to see why or fix it. This is one file you can read top to bottom, change yourself, and keep working the way you like.

It started from Michael Wang's one-line [Dark mode](https://greasyfork.org/scripts/472251) script (`filter: invert(1) hue-rotate(180deg)` on the whole page), which is a great idea with a few gaps. Those gaps are what this project fills.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) for your browser.
2. Open [smart-dark-mode.user.js](https://raw.githubusercontent.com/danieldanilov/smart-dark-mode/main/smart-dark-mode.user.js). Tampermonkey shows an install page; click **Install**.
3. In Chrome and other Chromium browsers, open Tampermonkey's Dashboard, go to **Settings**, set **Config mode** to **Advanced**, and under **Security** set **Content Script API** to **UserScripts API Dynamic**. Then click that section's **Save** button: without it the change looks done but is thrown away, and the setting is back on the old value next time you open it. Reload the settings page to check it stuck.

Step 3 is what stops the white flash when you click between pages. In Tampermonkey's default mode, the script isn't injected with the page: Tampermonkey fetches it from its background worker after the page starts loading, so on a fast site the browser paints the page white before the script gets to run ([Tampermonkey's docs](https://www.tampermonkey.net/documentation.php?locale=en&q=content_script_api) say that mode has no real `document-start`). The Dynamic mode injects the script itself, before anything paints.

Tampermonkey checks this repo for new versions, so you get fixes automatically. If you'd rather keep your own edits, set `@downloadURL` and `@updateURL` to `none` in the script's header, and it stops checking.

## Using it

It works on its own: light pages turn dark, and dark pages stay as they are. When a site needs something else, open the Tampermonkey menu on that site and pick one:

- **Auto (detect)**: the default.
- **Always dark**: forces dark mode, even when the site looks dark already.
- **Never**: leaves the site exactly as it is.

The choice is saved per site, and it applies right away in every open tab.

## What it does differently

| Problem | One-line invert script | Smart dark mode |
|---|---|---|
| Site that's already dark | Turns it light gray | Looks at the colours actually painted at five points of the screen and leaves dark pages alone, including `oklch()` colours, `color-scheme: dark` and dark wrapper elements |
| Site with no background colour of its own | Page stays white and the text turns light gray, so you can't read it | Paints the background before inverting, so the whole page goes dark |
| Site that switches theme after loading, or an app that renders late | Stays inverted | Watches for theme changes and new content, then checks again |
| Popup with a dark see-through backdrop | n/a | The backdrop is ignored, so opening a popup doesn't switch dark mode off |
| Images | Contrast washed out; an `<img>` inside `<picture>` gets flipped twice; CSS background images stay as negatives | Exact inverse filter on images, video and canvas, plus background images (lazy-loaded ones too), with nothing flipped twice |
| Artwork layer with the headline on top (a hero picture in its own div) | Fine, only because it never flips background images back (which leaves photos set that way as negatives) | A picture with text drawn over it stays inverted, so the text stays readable, even when the text sits in a different element |
| Section that's dark by design on a light page (a dark band, footer or wide code block) | Turns light | Keeps its own dark look |
| White flash on load | Yes | Decides right before the first paint, and **Always dark** sites start dark before anything paints (needs install step 3) |
| Fullscreen video | Can show inverted | Switches off while fullscreen |
| Printing | Prints inverted | Screen only |
| Per-site control | None | Auto, Always dark or Never, from the Tampermonkey menu |

## Settings

These are at the top of the script.

| Setting | Default | What it does |
|---|---|---|
| `CONTRAST` | `0.8` | Softens the inverted page. `1` gives pure black and white. |
| `KEEP_HUES` | `true` | `true` keeps page colours meaning what they meant: blue links stay blue, red errors stay red. The cost is that strongly saturated reds, purples and yellows inside images shift a little. `false` brings images back with exact colours, but page accents flip to their opposite (blue links turn orange). |
| `DARK_BELOW` | `0.4` | How dark a background has to be (relative luminance, 0 to 1) to count as dark. |
| `OPAQUE` | `0.9` | Backgrounds less opaque than this count as see-through, like a popup's backdrop. |

Why `KEEP_HUES` is a trade-off: images are shown correctly by flipping them a second time, so the two flips cancel out. The colour shift that keeps links blue pushes very saturated colours outside what a screen can show between those two flips, and that part gets lost. Mid-saturation colours (most photos) come back exact either way. The test suite measures both modes.

## What it can't fix

A filter on the whole page can't reach these, so use **Never** on the site:

- Dark logos on transparent backgrounds come back dark (images show their true colours) and can disappear on the dark page.
- Emoji inside text get their brightness flipped.
- Embedded `about:blank` or `srcdoc` iframes (some email viewers, ad slots) stay light, because Tampermonkey doesn't run inside them.
- A dark gradient hero with no solid background colour behind it can be read as light.

## How it works

1. **Detect.** Just before the first paint, it reads the background colour actually painted at five points of the screen, skipping images and see-through layers, and takes a majority vote. When nothing on the page sets a background, it works out what the browser paints by default (`color-scheme` included).
2. **Invert.** On a light page it sets `invert(1) hue-rotate(180deg) contrast(0.8)` on `<html>` and paints the page's background colour first, since the filter doesn't reach the browser's own canvas.
3. **Flip media back.** Images, video, canvas, iframes and elements with a picture as their CSS background get the exact inverse filter, contrast first. Anything already inside a flipped element is skipped. A background picture with text drawn over it is left inverted, because there it's a backdrop: that's text inside the element, or, for a layer positioned on its own, text from any element that sits over its box. Large sections painted dark on purpose (at least half the screen wide and 120px tall, solid colour or gradient) get flipped back too, so they keep their own look.
4. **Keep watching.** Theme attributes on `<html>` and `<body>`, content mounting in the first seconds, client-side navigation, the system's dark mode setting and fullscreen all trigger a fresh check.

## Tests

The tests run every page in [`tests/`](tests) in headless Chrome and check what the script did: whether each page was inverted, whether the empty area of a page comes out dark, and the actual pixel colours of every kind of image against the page with no script.

```bash
npm install
npm test
```

`npm test` lints with the same ESLint rules as Tampermonkey's editor, then runs the suite. It uses the Chrome you already have; set `CHROME_PATH` to point it at another Chromium.

```bash
npm run test:original
```

That runs the same suite against the original one-line script, so you can see which checks it fails.

To look at a test page yourself, serve the repo (for example `python3 -m http.server`) and open `/tests/<page>.html`. Add `?v=none` for the page with no script, `?v=orig` for the original script, or `?v=exact` (only through `npm test`'s server) for `KEEP_HUES = false`.

## Credits

Based on [Dark mode](https://greasyfork.org/scripts/472251) by Michael Wang. MIT licensed, see [LICENSE](LICENSE).
