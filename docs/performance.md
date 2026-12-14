# Performance budget

A first-time visitor to your signed-out pages downloads everything they need
before anything paints. `perf-budget.json` caps that download, and
`scripts/verify-perf-budget.mjs` enforces it. It runs in `check:web`,
`check:all` and CI. It makes its own production build and loads `/` and
`/login` in Chrome, without the dev stack.

## What is checked

For each page in `perf-budget.json`:

| Check                                                                 | Budget                                             |
| --------------------------------------------------------------------- | -------------------------------------------------- |
| JavaScript, compressed (brotli, as the platform serves it)            | `jsKb` (320 KB)                                    |
| CSS, compressed                                                       | `cssKb` (110 KB)                                   |
| HTML + CSS + JS + fonts                                               | `totalKb` (650 KB)                                 |
| Stylesheets and classic scripts in `<head>` (block first paint)       | `renderBlockingRequests` (1: the entry stylesheet) |
| Render-blocking requests to another origin                            | `crossOriginRenderBlockingRequests` (0)            |
| Google Fonts requested for a family the page never draws              | none allowed                                       |
| JS or CSS built from another template's views (not the active pack's) | none allowed                                       |

When the check fails, it prints every file the page loaded, largest first,
with its size.

## Staying inside it

- **Code-split.** Load pages with `lazy(() => import("./View/..."))` (as
  `App.tsx` does) so `/` and `/login` don't download the signed-in app.
  Don't import a page or template view from shared code (`Config/`, `main.tsx`,
  layout components). One such import pulls that page's JS and CSS into every
  visit.
- **Import from `@ui` by name.** The design system is tree-shaken (its
  `package.json` declares `sideEffects`), so only the components a page uses,
  and their styles, are bundled. Don't add bare `import "./x.css"` side
  effects to shared modules.
- **Use one theme's fonts.** Self-hosted faces go in `web/app/src/fonts.css`.
  The browser downloads only the ones the page draws. For a Google-hosted
  face:
    - Add it to `GOOGLE_FONT_FAMILIES` in the design system's
      `theme/googleFonts.ts`.
    - Call `ensureGoogleFonts(["Family"])` in the page that uses it.
      `MarketingPage` already does this for its preset's faces.
    - Never put `fonts.googleapis.com` links in `index.html`. They block first
      paint on every page.
- **Keep images out of CSS.** Large `data:` URIs inflate the render-blocking
  stylesheet. Put images in `public/` and reference them by URL.

## Raising the budget

You can raise a number on purpose: edit `perf-budget.json` and add a
`$comment` that says what grew and why (for example, "+40 KB JS: map widget on
the landing page"). Never raise it just to turn a red check green. A slower
first visit costs real users on phones.
