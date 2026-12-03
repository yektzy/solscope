# PLAN — CoinGecko Long Tail, AI Agents track

## Concept
**Solana token due-diligence agent.** User pastes a Solana token address (or ticker).
The agent fetches price history, liquidity, holder concentration, security flags and
same-category comparables, then writes a short memo in which **every figure links to
its source data**. Supporting features: Phantom wallet connect for a personal watchlist;
"Daily brief" mode re-runs memos for watched tokens and highlights what changed.
UI in English (international judges) with an ID/EN toggle. Name candidate:
**SolScope** (decision pending — see § Decisions).

This is idea #1 from the track page, built fresh from zero. Token Radar (Paduka's
earlier project) is NOT reused — only its patterns (static hosting, client-side
fetching) inform the approach.

## Rules (verified from the track page, 3 Dec 2026)
- Built during the hackathon (1–15 Dec 2026). Submit: live app/demo link + public
  GitHub repo + demo video ≤ 3 min + README (setup, `.env.example`, "How CoinGecko
  API is used", "How Solana is used", 2–4 screenshots/GIFs).
- CoinGecko API data must be core. Never commit API keys (leaked key = out).
  Attribution "Data by CoinGecko API" wherever data is shown.
- Solana integration must be meaningful: onchain data (network=solana) + wallet connect.
- Judging: Usefulness, CoinGecko data at work, Execution (judge can run it from the
  README), Solana integration, Design/demo. Track lens: acts reliably on its own +
  answers grounded in data.
- Prizes (this track): 1st $3,000 / 2nd $2,000 / 3rd $1,250 USDC + 1-year Lite plan.
- Deadline: 15 Dec 2026 23:59 UTC = **16 Dec 06:59 WIB**. Results 22 Dec.
- Analyst API key (500k calls, 500 RPM, until 31 Dec): access form SUBMITTED
  3 Dec 20:55 WIB by parent; key arrives by email to Paduka (not yet received
  3 Dec 20:55). Never commit it; test use only via local `.env` / in-app key field.

## Endpoint matrix — verified live 3 Dec 2026 (curl from this VM)
### CoinGecko Demo API — `api.coingecko.com/api/v3`, NO key
| Endpoint | Status |
|---|---|
| `GET /ping` | ✅ `{"gecko_says":"(V3) To the Moon!"}` |
| `GET /simple/price?ids=solana,bonk&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true` | ✅ price, mcap, 24h vol, 24h change |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=30` | ✅ full price series (listed coins only) |
| `GET /coins/categories/list` | ✅ |
| `GET /search/trending` | ✅ |
| `GET /onchain/networks/solana/tokens/{address}` | ⚠️ WORKED ONCE for SOL, then 401 "Requests without API key are not allowed" for SOL and BONK — shared-egress-IP rate limit suspected. Treat as key-gated in practice; code must retry once, then degrade gracefully + cache. |

### CoinGecko Pro API — `pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key` (Analyst key, arriving by email)
- `GET /onchain/simple/networks/solana/token_price/{addresses}` (24h change/vol/mcap flags)
- `GET /onchain/networks/solana/tokens/{address}/info` — FREE tier with key; returns holder count + `distribution_percentage` (top_10, rest) + socials/websites/description.
- `GET /onchain/networks/solana/tokens/{address}/top_holders` — **Analyst+ only** (docs, updated 20 Nov 2026); max 40 holders on Solana; Beta; 60s cache.
- `GET /onchain/networks/solana/tokens/{address}/pools`, `/onchain/networks/solana/pools/{address}`, `/onchain/.../ohlcv/{timeframe}`, `/onchain/networks/solana/pools/megafilter` (Analyst exclusive), token trades.
- Docs: Top Holders page https://docs.coingecko.com/reference/top-token-holders-token-address ; overview https://docs.coingecko.com/reference/endpoint-overview ; holder guide https://www.coingecko.com/learn/get-token-holders

### CoinGecko Pro API — VERIFIED 3 Dec 2026 ~21:01 WIB via helper `custom.coingecko/bin/client.py` (key stored as custom.coingecko, never shown/stored in files)
Key: Analyst plan, 500k calls, 500 RPM, until 31 Dec 2026. All calls below returned OK.
| Endpoint (Pro) | Verified result (BONK, 3 Des 2026) |
|---|---|
| `GET /onchain/simple/networks/solana/token_price/{SOL,BONK}` + include flags | ✅ BONK $0.0000020446, mcap $179.9M, 24h vol $1.36M, 24h −6.6%; SOL $63.06, mcap $878.9M, 24h vol $2.65B, 24h −12.6%. NOTE: `total_reserve_in_usd` comes back with absurd precision (30+ decimals) — round in app. |
| `GET /onchain/networks/solana/tokens/{address}` | ✅ price_usd, fdv_usd, market_cap_usd, total_reserve_in_usd, volume_usd.h24, coingecko_coin_id, total_supply |
| `GET /onchain/networks/solana/tokens/{address}/info` | ✅ **holders: count 1,021,266; distribution top_10 40.55%, 11–20 9.86%, 21–40 11.70%, rest 37.89%** (updated 13:58:27Z); **mint_authority: "no"** (renounced — security signal straight from CoinGecko); gt_score 61.996, gt_verified true, gt_score_details {pool 62.9, transaction 100, creation 100, info 100, holders 75}, categories, socials, description |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10` | ✅ 10 holders; #1 10.40% ($18.78M), #2 9.49%, #3 4.84%; last_updated_at present |
| `GET /onchain/networks/solana/tokens/{address}/pools` | ✅ 20 pools |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day?limit=7` | ✅ ohlcv_list: 7 daily candles [ts, open, high, low, close, volume] |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart?days=30` | ✅ token_holders_list: 24 points (4 Nov 1,027,299 → 3 Des 1,021,312) |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=90` | ✅ prices, market_caps, total_volumes |
| `GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=5` | ✅ comparables source (USDT, USDC, SOL, USDS, LINK by mcap). NOTE: category includes stablecoins — for memecoin comparables prefer the token's own categories from token_info, else top pools of same DEX. |
| `GET /onchain/pools/megafilter?page=1&networks=solana&fdv_usd_min=1000000&h24_volume_usd_min=100000` | ✅ 20 pools (name, fdv, volume buckets m5–h24, reserve, price_change, transactions, pool_created_at). **Correct path is `/onchain/pools/megafilter` (NOT `/onchain/networks/solana/pools/megafilter` — that 404s); `page` param is required.** Megafilter is Analyst+; useful for the "new-pool scout" stretch, not core to the memo. |
- **Key handling (HARD RULE):** the Analyst key lives ONLY in the secure connector (custom.coingecko). It must NEVER be committed, pasted into a file, `.env`, log, or the repo. Dev-testing of Pro endpoints happens ONLY via the helper above. The submitted public app runs Mode A (keyless: Demo API + GeckoTerminal + Solana RPC); Mode B unlocks Pro endpoints only when the USER pastes their own key into the in-app field (localStorage only, sent only to pro-api.coingecko.com).

### GeckoTerminal public API — `api.geckoterminal.com/api/v2`, NO key (CoinGecko's own onchain service)
- `GET /networks/solana/tokens/{address}/info` ✅ description, websites, socials, `coingecko_coin_id`
- `GET /networks/solana/tokens/{address}/pools?page=1` ✅ top pools: price, fdv, mcap, price_change m5–h24, transactions, reserve
- `GET /networks/solana/pools/{pool}/ohlcv/{day|hour}` — standard endpoint, verify in build
- Attribution: label as GeckoTerminal (CoinGecko onchain) where its data is shown.

### Solana public RPC — `https://api.mainnet-beta.solana.com` (JSON-RPC, CORS-enabled)
- `getTokenSupply` ✅ (BONK: 87,994,263,801,967.17, 5 decimals)
- `getTokenLargestAccounts` ⚠️ 429 "Too many requests for a specific RPC call" — use with backoff + fallback RPCs (`https://solana.publicnode.com`), cache aggressively.
- `getAccountInfo` on mint (parse Mint layout: mint_authority, freeze_authority) — verify in build; this is the security-flags source when no Pro key.
- `getTokenAccountsByOwner` works from this VM (verified earlier for other work).

## Architecture
- **Static single-page app, no build step**: `index.html` + `styles.css` + `app.js`
  (+ small `js/` modules if needed). Hosted later on GitHub Pages (repo created by
  parent via browser task; DO NOT create the GitHub repo yourself).
- **No server, no LLM dependency.** The "agent" is a deterministic pipeline:
  `resolve → fetch (parallel, per-source timeout 8s, 1 retry, 5-min localStorage cache)
  → analyze (transparent rubric) → memo (every figure hyperlinked to its source)`.
  Reliability + grounding beat LLM flair for this track's lens. Optional stretch:
  if the user pastes their own OpenAI/Anthropic key (localStorage only), offer an
  "AI narrative polish" pass over the memo — never required, never committed.
- **Two data modes** (auto-detected, shown in UI):
  - **Mode A — no key:** CoinGecko Demo keyless endpoints + GeckoTerminal public API
    + Solana public RPC. Fully working out of the box for judges.
  - **Mode B — user key:** in-app key field (stored in localStorage only, never
    sent anywhere except api/pro-api CoinGecko) switches CoinGecko calls to
    `pro-api.coingecko.com` + `x-cg-pro-api-key`, unlocking token_price, token
    info (holders), top_holders, pools, OHLCV, megafilter. Each figure is labeled
    with its source.
- **Wallet:** Phantom injected provider (`window.solana`) directly — connect only,
  read-only. Watchlist stored in localStorage (per wallet address when connected,
  else local). No signing, no transactions. Graceful when Phantom is absent.
- **Charts:** hand-rolled SVG line chart (no chart lib) for price history; pool
  OHLCV table for unlisted tokens.
- **i18n:** EN default, ID toggle (small dictionary, no lib).

## Memo rubric (transparent, v1 — all thresholds shown in the memo)
1. **Liquidity** — top-pool reserve USD + 24h volume; tiers: >$1M / $100k–1M / <$100k.
2. **Holder concentration** — top-10 % (Pro info) or top-20 accounts share (RPC,
   best-effort); holder count. Flags when top-10 > 50% or count < 1,000.
3. **Price action** — 24h / 7d / 30d change, volatility (stdev of daily returns),
   drawdown from 30d high. Listed coins: `market_chart`; unlisted: pool OHLCV.
4. **Security flags** — mint authority renounced? freeze authority present?
   (RPC mint parse). Pool age (created_at). Report only what data shows; no
   honeypot simulation in a static app — say so explicitly.
5. **Comparables** — same CoinGecko category top-5 by mcap (listed) or top pools
   of the same DEX (unlisted). Table: price, mcap, 24h change.
6. **Verdict** — 5-point scale (Strong / Watch / Caution / Avoid / Insufficient
   data) with the exact rule that fired, printed in the memo. "Not financial
   advice" disclaimer on every memo.
- Every figure links to: CoinGecko coin page, GeckoTerminal pool page, or
  Solscan explorer. "Data by CoinGecko API" attribution on all data panels.

## File structure (target)
```
~/workspace/coingecko-longtail/
  PLAN.md            (this file)
  index.html         (app shell)
  styles.css         (dark, clean, mobile-first)
  app.js             (bootstrap + UI wiring; or js/*.js modules)
  js/coingecko.js    (Demo + Pro client, mode switch, cache, retry)
  js/geckoterminal.js (public onchain client)
  js/solana.js       (RPC client: supply, largest accounts, mint authority)
  js/agent.js        (resolve → fetch → analyze → memo pipeline)
  js/memo.js         (memo renderer: figures with source links, rubric, verdict)
  js/watchlist.js    (Phantom connect + watchlist + daily brief)
  js/i18n.js         (EN/ID strings)
  .env.example       (COINGECKO_API_KEY=  + how to get one; NO real key)
  README.md          (setup, how to run, How CoinGecko API is used,
                      How Solana is used, screenshots)
  demo/              (test tokens: SOL + BONK + one fresh memecoin)
```

## Milestones
- **M1 (this session):** scaffold + pipeline end-to-end, works keyless for SOL
  (So11111111111111111111111111111111111111112) and BONK
  (DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263). Memo renders with real,
  source-linked figures. Verify in a real browser (local server + Playwright /
  stock Chrome) if feasible, else Node fetch tests + DOM smoke test.
- **M2:** polish UI, watchlist + daily brief, ID toggle, error/rate-limit states,
  README + screenshots. (Follow-up session.)
- **M3 (parent):** GitHub repo + Pages deploy, demo video ≤ 3 min, Superteam submit.

## Decisions needed from parent (do NOT guess — list in report)
1. Project name (candidate: **SolScope**).
2. Whether the optional AI-narrative stretch (user's own LLM key) is wanted.
3. Analyst Pro key: when it arrives by email, who pastes it where (test use only).

## Risks
- CoinGecko keyless rate limits (shared IP): mitigate with cache + graceful
  degradation + clear "rate limited, retry in X" state. Never hammer.
- Solana public RPC 429s: backoff + fallback RPC + cache; holder data degrades
  to "unavailable" rather than fabricated.
- Judges run keyless: Mode A must be complete, not a demo stub.
- No fabricated results, ever: every number shows its source + fetch time.
