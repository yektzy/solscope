# SolScope — Solana Token Due-Diligence Agent

> CoinGecko Long Tail hackathon, **AI Agents** track. Paste a Solana token
> address (or ticker) — the agent fetches live market, onchain and holder data,
> then writes a short memo in which **every figure links to its source**.
> No server, no build step, no API key required.

Live demo: https://yektzy.github.io/solscope/

## Screenshots

![SOL memo — price action, liquidity, holder concentration, security flags](screenshots/solscope-sol.png)

![BONK memo (Indonesian UI) — same memo, ID language toggle](screenshots/solscope-bonk.png)

## Run it

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

Static files only: `index.html` + `styles.css` + `app.js` + `js/` modules.
Works in any modern browser. No install, no `npm`, no backend.

## Try it

- **SOL** — `So11111111111111111111111111111111111111112`
- **BONK** — `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`

Click either chip, or paste any Solana mint address / ticker and hit **Analyze**.

## How CoinGecko API is used

CoinGecko data is the core of every memo — price, market cap, volume,
30-day price history, categories and comparables all come from the CoinGecko API.

| Call | What it powers |
|---|---|
| `GET /ping` | Connectivity check |
| `GET /simple/price` (24h change, vol, mcap) | Price panel |
| `GET /coins/{id}/market_chart?days=30` | 30-day chart + 7d/30d change, volatility, drawdown |
| `GET /coins/{id}` | Categories + Solana mint address (ticker lookup) |
| `GET /coins/categories/list` + `GET /coins/markets?category=` | Same-category top-5 comparables |
| `GET /search/trending` | Trending strip on the home screen |
| `GET /search` | Ticker → coin resolution |
| `GET /onchain/networks/solana/tokens/{address}/info` | Holder count + top-10 distribution (**Mode B only**) |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Top holders (**Mode B, Analyst+**) |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Onchain token price (**Mode B**) |
| `GET /onchain/networks/solana/tokens/{address}` | Onchain token detail (**Mode B**) |

All Pro endpoints above were **verified live 3 Dec 2026** (BONK: 1,021,266
holders, top-10 40.55%, mint authority renounced, top holder #1 10.40%).
Two data quirks the code handles: `total_reserve_in_usd` arrives with 30+
decimals (rounded in-app), and GeckoTerminal's first pool for a token can be
a spoofed pool (a "MONERO / SOL" pool priced SOL at $322 vs the real ~$65) —
the agent keeps only pools priced within 25% of the CoinGecko reference
price, then takes the largest reserve. wSOL (`So111…1112`) is mapped to the
`solana` coin so the memo shows SOL's real market cap and categories, not
wrapped-SOL's.

**Two modes, auto-detected:**

- **Mode A — keyless (default).** CoinGecko Demo API (`api.coingecko.com`)
  with no key. The app is fully usable out of the box: price, chart,
  comparables and trending all work. Keyless onchain endpoints 401/429 from
  shared IPs, so the code retries once, then degrades gracefully and says so.
- **Mode B — Pro key.** Paste a CoinGecko Pro API key in the settings panel
  (stored in `localStorage` only, sent only to `pro-api.coingecko.com`).
  Unlocks the onchain holder endpoints above. No key is ever committed —
  see `.env.example` (empty by design).

Every data panel carries the attribution **"Data by CoinGecko API"**.
All requests are cached for 5 minutes in `localStorage` and retried at most
once, so the app never hammers the API.

## How Solana is used

- **Onchain data (the meaningful integration):** Solana public JSON-RPC
  (`api.mainnet-beta.solana.com`, fallback `solana.publicnode.com`) provides
  `getTokenSupply`, `getAccountInfo` on the mint (parsed SPL Mint layout:
  mint authority renounced? freeze authority present?) and — best-effort —
  `getTokenLargestAccounts` for holder concentration. Public RPCs 429 the
  last call often; the memo then says "unavailable" with the reason instead
  of inventing a number.
- **Wallet connect:** Phantom injected provider (`window.solana`), read-only.
  Connecting personalizes the watchlist (keyed by wallet address). No signing,
  no transactions — the app works fully without a wallet.
- **Watchlist + daily brief:** watched tokens are stored in `localStorage`;
  "Run daily brief" re-runs each memo and highlights price / volume /
  reserve / verdict changes vs the last snapshot.
- **Onchain fallback data:** GeckoTerminal public API (CoinGecko's onchain
  service) supplies token info, top pools, reserve USD and 30-day pool OHLCV
  for tokens CoinGecko hasn't listed.

## The memo rubric (transparent, printed in every memo)

1. **Liquidity** — top-pool reserve USD + 24h volume; tiers >$1M / $100K–$1M / <$100K.
2. **Holder concentration** — top-10 % (Pro) or top-20 share (RPC, best-effort); flags when top-10 > 50% or holders < 1,000.
3. **Price action** — 24h / 7d / 30d change, daily volatility, drawdown from 30-day high.
4. **Security flags** — mint authority renounced? freeze authority present? pool age. No honeypot simulation in a static app — the memo says so explicitly.
5. **Comparables** — same CoinGecko category, top 5 by market cap.
6. **Verdict** — Strong / Watch / Caution / Avoid / Insufficient data, with the exact rule that fired. "Not financial advice" on every memo.

## Project structure

```
index.html          app shell
styles.css          dark, clean, mobile-first
app.js              bootstrap + UI wiring
js/
  util.js           5-min cache, fetch w/ timeout+retry, formatting, links
  coingecko.js      Demo + Pro client, mode switch, cache, retry
  geckoterminal.js  public onchain client (info, pools, OHLCV)
  solana.js         RPC client (supply, mint authorities, largest accounts)
  agent.js          resolve → fetch → analyze → memo pipeline
  memo.js           memo renderer (figures with source links, SVG chart)
  watchlist.js      Phantom connect + watchlist + daily brief
  i18n.js           EN/ID strings (EN default)
.env.example        empty key template — never commit a real key
```

## Known limits (honest)

- Keyless CoinGecko onchain endpoints and Solana `getTokenLargestAccounts`
  rate-limit on shared/public infrastructure — holder concentration is often
  "unavailable" in Mode A; a Pro key (Mode B) fixes the first half.
- `wSOL` supply via `getTokenSupply` returns 0 from public RPCs; the memo
  shows it as unavailable rather than 0.
- No honeypot simulation (static app). No LLM: the agent is a deterministic,
  auditable pipeline — reliability and grounding over flair.
