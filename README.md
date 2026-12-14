# Trade desk: a live web trading terminal on Spaceboy

A Bloomberg-style dark terminal for the web: live prices for about twenty made-up tickers, a candlestick chart, an order book, a blotter of your orders and fills, and a news ticker. Orders you place match against a simulated market on the backend, and every signed-in trader's screen updates live, so several traders see each other's fills on the tape.

Built with Spaceboy — https://spaceboy.ai

All instruments, prices and news are simulated. Nothing here is financial data or advice.

## What is in here

- `firebase/functions/src/Services/Market/` — the simulated market: `MarketEngine.ts` (matching, prices, candles), `MarketHeadlines.ts`, `MarketService.ts`. Migrations are in `firebase/functions/migrations/`.
- `Graphql/` — the API schema for instruments, orders, fills, candles and news.
- `web/app/src/View/Desk/` — the terminal UI (chart, order book, blotter, panels).
- `web/app/src/Live/useLive.ts` — live updates: the page follows topics through the Spaceboy live channel instead of polling.
- Everything else (sign-in, Postgres, other domains, mobile apps) comes from the Spaceboy full-stack starter. The starter's original README is `docs/STARTER-README.md`.

## Run it yourself

Needs Node.js 20+ and git.

```bash
npx @spaceboy-ai/cli start
```

`start` logs you in (you approve a link once), creates a project and downloads the full-stack starter. Then give your coding agent this repo's URL and ask it to build the same app, or copy the files above into your project and ship them:

```bash
spaceboy push --no-wait --json
spaceboy deploys wait <deployId> --json
```

A push takes about five minutes and prints your development URL. To run locally instead: `npm install && npm run dev:up`. Agent docs: https://spaceboy.ai/llms.txt

## Honest note

This is a demo built by a coding agent (Claude) from one prompt, then tidied for publishing. The market is a toy simulation, not a real exchange engine; it has had no load or correctness review beyond the included tests. It is meant to show what an agent can build on Spaceboy, not to be traded on.

License: MIT
