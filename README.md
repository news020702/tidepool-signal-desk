# Tidepool Signal Desk

### Solana liquidity, read like weather.

Dashboards give you 500 numbers. Tidepool tells you **where the water is**: which Solana pools drained under heavy volume, which ones are being stirred far beyond their depth, whether the market is really moving or three large tokens are leaning on the scale, how narratives are rotating — and then it publishes the daily brief, thread, card and data files for you.

> **Live demo:** https://news020702.github.io/tidepool-signal-desk/ · **Video demo (≤3 min):** _recorded from the 14 December 2026 snapshot; link added on submission_
>
> Built from scratch during the Superteam **Long Tail: Analytics, Data & Media with CoinGecko Data** hackathon (build window 1–15 December 2026; this project started **11 December 2026**). Original code and design, developed with AI assistance; the submission is owned and operated by a real person. Every number in the demo comes from one timestamped, keyless API snapshot committed in this repo — nothing is fabricated, and there is no API key anywhere in this codebase.

![Tidepool Signal Desk](screenshots/01-hero.png)

**Today's snapshot, as an example of what the desk finds** (14 Dec 2026, 02:10 UTC): only **21.5%** of tracked Solana tokens rose in 24h while SOL fell 0.76%; a PumpSwap pool (USQR / SOL) traded **$29.65M in a day and now reports $0.05 of reserve**; another (XPAY / SOL) turned its entire reserve over **116.4 times in 24 hours**; Orca holds 31.5% of sampled DEX reserve while PumpSwap churns 31.6× a day. The refresh also caught an upstream pricing anomaly — a pool reporting $66.55M of reserve against $268k FDV — which the builder now flags and excludes from reserve totals instead of presenting as depth. Each of those is a ranked signal with an evidence drawer, not a cell in a table.

---

## Run it in one step

Requires Node 18+. No dependencies, no build step, no API key, no account.

```bash
git clone <this-repo> && cd tidepool && npm start
# → http://localhost:4173
```

That serves the full app from the bundled snapshot in `data/snapshot.json`. It works offline except for Wallet Lens (live keyless provider chain, with a labelled fallback) and web fonts (system fallbacks included).

**Deploy:** it is a plain static site. Point GitHub Pages, Netlify, Vercel or Cloudflare Pages at the repo root; there is nothing to build and no environment variable is required.

**Optional configuration** is documented in [`.env.example`](.env.example) (no real keys): a CoinGecko Demo key only raises fetcher rate limits, and `SOLANA_RPC_URL` only points the local example-wallet capture script at another RPC. The demo needs neither.

### Refresh the snapshot

```bash
npm run snapshot:fetch   # polite keyless pull: 15s between calls per host, no retries, host abandoned on 429
npm run snapshot:build   # recompute breadth, fragility, signals → data/snapshot.json
node scripts/capture-example-wallet.mjs
node scripts/make-samples.mjs
```

---

## What it does

| Section | The question it answers |
| --- | --- |
| **01 · Signal Queue** | What actually happened today, ranked — vanishing liquidity, turnover stress, breadth breaks, whiplash, narrative rotation, the birth rate — each with raw evidence, score components and on-chain verification links. |
| **02 · Liquidity Weather Map** | Every sampled pool plotted by reserve against 24h turnover (log/log), bubble = volume, colour = fragility, plus per-DEX reserve share vs. churn. Depth and activity are not the same address. |
| **03 · Pool Fragility** | A 0–100 market-structure score for all 195 pools: reserve depth, turnover stress, age, trader breadth, price whiplash. Log scales, hard caps, every component openable per pool. Never a safety or scam verdict. |
| **04 · Breadth & Narrative Weather** | 1h/24h/7d advancers, median and IQR returns, market-cap-weighted moves, the full return distribution, and global category rotation (AI, AI Agents, DePIN, Payments, RWA, DeFi, Solana Meme, Gaming, Liquid Staking, Infrastructure). |
| **05 · The Birth Ward** | The newest pools staged by whether a real market has formed yet — median new-pool reserve was $1.3k in the bundled snapshot. |
| **06 · Wallet Lens** | Paste any public Solana address; read it live through a keyless RPC/holdings fallback chain and map its mints to snapshot pools to see which exit doors are deep, thin or missing. Read-only, no connect, no signing. |
| **07 · Media Studio** | One click to a publishable daily brief (Markdown), thread draft, 1200×675 visual card (PNG), signals CSV, pools CSV and the full snapshot JSON — timestamp and attribution baked in. |
| **08 · Method** | Sources, thresholds, sampling limits and caveats, in the open. |

![The Signal Queue with its evidence drawer](screenshots/02-signal-queue.png)

![Liquidity Weather Map](screenshots/03-weather-map.png)

![Media Studio](screenshots/06-media-studio.png)

More screenshots, including Pool Fragility and Wallet Lens, are in [`screenshots/`](screenshots/). Real generated output for the bundled snapshot is in [`samples/`](samples/) — start with [`samples/daily-brief-2026-12-14.md`](samples/daily-brief-2026-12-14.md).

---

## How Coingecko API is used

CoinGecko is the market brain of the product, and GeckoTerminal (CoinGecko's on-chain DEX data) is the plumbing. The bundled snapshot was produced **keyless** from the public APIs; a Demo key is supported by the fetcher but never required and never shipped to the browser.

**CoinGecko API** (`api.coingecko.com/api/v3`)

- `GET /coins/markets?category=solana-ecosystem` — the 250-token Solana universe with price, market cap, FDV, volume, 1h/24h/7d/30d changes and 7-day sparklines. Ecosystem breadth, medians, IQRs, market-cap-weighted moves, the return distribution and liquid movers are all computed from this in `scripts/build-snapshot.mjs`.
- `GET /coins/categories` and `GET /coins/categories/list` — narrative rotation across AI, AI Agents, DePIN, Payments, RWA, DeFi, Solana Meme, Gaming, Liquid Staking and Infrastructure, with the category IDs verified rather than assumed.
- `GET /search/trending` and `GET /global` — attention and macro context.

**GeckoTerminal API** (`api.geckoterminal.com/api/v2`, network `solana`)

- `GET /networks/solana/pools` (top pages, plus `sort=h24_volume_usd_desc`), `/trending_pools`, `/new_pools`, `/dexes`, and `/dexes/{orca,raydium-clmm,meteora,raydium}/pools` — 195 unique pools after de-duplication by address, with reserves, multi-window volume, transactions, unique traders, price changes, pool age, FDV and base/quote mint identity.
- The keyless API only sorts pools by 24h volume or transaction count (a reserve sort returns 400 — we asked), so the deep end of the market is sampled per major DEX and labelled as a structured sample everywhere it appears.
- Mint addresses are the identity key; CoinGecko coin IDs from pool metadata are used for enrichment and verification links, never symbol matching.

**Rate-limit engineering.** Keyless access is roughly 5 calls/min/IP, so Tidepool is snapshot-first by design: the fetcher spaces calls 15 seconds apart per host, makes zero retries, abandons a host on 429 and records provenance in a manifest. The app itself makes no CoinGecko calls per visitor, so the demo cannot be rate-limited to death on judging day, and the snapshot time is printed on every panel instead of pretending to be a stream.

Attribution — **Data by CoinGecko API** — appears in the hero, on every data panel, in the footer, and inside every brief, thread and visual card the Media Studio generates.

## How Solana is used

Solana is not a logo on this project; it is the subject, the data and a live integration.

1. **Solana on-chain market structure** is the entire analytics layer: 195 Solana DEX pools across 11 venues (Orca, Raydium, Raydium CLMM, Meteora, PumpSwap, Pump.fun and others), their reserves, turnover, trader counts, ages and fragility, plus the new-pool birth funnel that only makes sense on a chain where pools are born every minute.
2. **Wallet Lens reads Solana mainnet live**, keyless, through a provider fallback chain (`src/wallet.mjs`): Pocket Network public RPC first — `getSlot`, `getBalance`, and `getTokenAccountsByOwner` for both the SPL Token and Token-2022 programs — then Jupiter lite holdings (native balance plus every token account, with the slot read from a light public RPC), then two more public RPCs. The chain exists because we measured the alternative: Solana's own public endpoint (`api.mainnet-beta.solana.com`) answers servers but returns HTTP 403 "Access forbidden" to unrecognised browser origins, PublicNode and rpcnode.dev block indexed token-account calls keyless, OnFinality's shared quota is exhausted, and Ankr/dRPC/Tatum gate these methods behind keys or paid plans. Pocket is decentralised and some of its nodes run without account secondary indexes, so it gets two attempts before the chain moves on; a provider only counts when balance and **both** token programs came back, so Token-2022 holdings are never silently dropped. The provider that answered is printed next to the numbers. Holdings are aggregated by mint, priced where this snapshot maps the mint, and reported as what share of priced value sits behind Thin or Brittle exit doors — while listing unpriced mints honestly instead of calling them worthless.
3. **Verification is one click away**: every signal and pool links to Solana Explorer and GeckoTerminal, so a judge can check any claim on-chain in seconds.

Safety posture: public addresses only. No wallet connection, no signing, no transaction has ever been sent by this app, no seed phrase or private key is requested anywhere, and the bundled example account is the deepest Orca SOL/USDC pool in the snapshot — a public pool account, not a person's wallet. If every keyless provider refuses a visitor's browser, the example falls back to a clearly labelled captured read (`data/example-wallet.json`); arbitrary addresses get an honest error, never invented balances.

---

## Methodology

**Pool Fragility (0–100, higher = more fragile)** — components capped so one absurd memecoin cannot buy the board:

| Component | Points | Scale |
| --- | ---: | --- |
| Reserve depth | 30 | Log, $1k → $5M; $0 reserve scores full points |
| Turnover stress | 25 | 24h volume ÷ reserve, log, capped at 20× |
| Pool age | 15 | Log, 1 → 180 days |
| Trader breadth | 15 | Unique 24h traders, log, 20 → 5,000 |
| Price whiplash | 15 | \|24h\| capped at 200% (10) + \|1h\| capped at 40% (5) |

Bands: Deep <35, Working 35–54, Thin 55–74, Brittle ≥75. Fragility describes plumbing at snapshot time. It is **not** a safety rating, a scam detector, or financial advice — a drained-looking pool may have migrated, and the evidence drawer says exactly that.

**Signal score (0–100):** magnitude 40, market relevance 30, evidence completeness 15, novelty 15, each capped per signal type in `scripts/build-snapshot.mjs`. Signal detectors: vanishing liquidity (≥$1M volume, <$1k reserve), turnover stress (≥8× on ≥$25k reserve), breadth check, liquidity geography, narrative rotation, new-pool funnel, young-and-funded pools, and 6h/1h whiplash reversals.

**Breadth:** non-stable Solana-ecosystem tokens only (stablecoins and tokenised cash excluded by curated ID patterns, because USDT does not get a vote on market direction); advancers are >+0.1%, market-cap weighting caps each token at ±100%.

**Honest edges**

- The pool set is a structured sample, not a census of every Solana pool; shares are "of sampled reserve" and say so.
- Narrative categories are global CoinGecko categories; Solana breadth is computed separately. The UI labels the difference.
- The new-pool funnel is one snapshot of the birth ward, not cohort survival analysis.
- Wallet values use snapshot prices for mapped mints only; coverage limits are printed next to the numbers.
- Keyless public RPC is shared infrastructure with no SLA: nodes rotate, indexes come and go, and rate limits bite. The fallback chain and the labelled example read exist for exactly that; a production version would use a dedicated RPC key held server-side.
- Reserve sanity guard: a pool reporting reserve above 20× its base token's FDV is flagged as an upstream pricing anomaly and excluded from reserve totals, DEX shares and deepest-pool picks (volume still counts). Two pools tripped it in the 14 Dec snapshot.
- One snapshot cannot show reserve *changes* over time; the fetcher is built to be re-run, and diffing snapshots is the obvious next chapter.

## Architecture

```text
scripts/fetch-snapshot.mjs        polite keyless CoinGecko + GeckoTerminal pull → data/raw/ (gitignored)
scripts/build-snapshot.mjs        breadth, fragility, DEX geography, funnel, signals → data/snapshot.json
scripts/capture-example-wallet.mjs  one read-only RPC read → data/example-wallet.json
scripts/make-samples.mjs          real Media Studio output → samples/
src/brief.mjs                     brief / thread / CSV generators, shared by browser and Node
src/app.js · src/styles.css       zero-dependency static app, hand-rolled SVG charts and canvas card
index.html                        deploy the repo root anywhere static
```

No framework, no bundler, no runtime dependencies — the whole product is auditable in an afternoon and will still run in five years.

## Why people would share this

Because "SOL down 5%" is a weather report nobody forwards, and "**a pool traded $40.5M yesterday and now holds thirty cents**" is a story everybody does. Tidepool's job is to find that sentence every day, prove it, and hand you the brief, the thread and the card before your coffee cools.

---

MIT licensed. Data by CoinGecko API · Pool data via GeckoTerminal · Wallet reads via public Solana RPC. Research tooling, not financial advice.
