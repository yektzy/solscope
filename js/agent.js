// agent.js — deterministic due-diligence pipeline (no LLM, no server):
//   resolve → fetch (parallel, per-source timeout 8s, 1 retry, 5-min cache)
//   → analyze (transparent rubric) → report object (memo.js renders it).
// Every figure in the report carries its source + URL. Missing data is
// reported as unavailable with the reason — never fabricated.
import { cg, getMode } from './coingecko.js';
import { gt } from './geckoterminal.js';
import { sol } from './solana.js';
import { LINKS } from './util.js';

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Category preference for comparables: the token's own niche first, and
 *  generic "* Ecosystem" buckets last (they mix stablecoins and unrelated
 *  tokens — e.g. solana-ecosystem's top-5 is USDT/USDC/SOL/USDS/LINK). */
const CATEGORY_PRIORITY = [
  'Solana Meme', 'Meme', 'Dog-Themed',
  'Smart Contract Platform', 'Layer 1 (L1)',
  'Solana Ecosystem', 'Made in USA',
];

function pickCategory(categories, catMap) {
  if (!categories || categories.length === 0) return null;
  const withId = categories
    .map((n) => ({ name: n, id: catMap.get(n) }))
    .filter((c) => c.id);
  if (withId.length === 0) return null;
  for (const pref of CATEGORY_PRIORITY) {
    const hit = withId.find((c) => c.name === pref);
    if (hit) return hit;
  }
  return withId.find((c) => !/ecosystem/i.test(c.name)) || withId[0];
}

/** Pools priced sanely vs the reference price (see selectTopPool).
 *  Without a reference price every pool is kept. */
function sanePools(pools, refPriceUsd) {
  if (!pools || pools.length === 0) return [];
  if (!refPriceUsd || refPriceUsd <= 0) return pools;
  const sane = pools.filter((p) => {
    const price = Number(p.attributes && p.attributes.base_token_price_usd);
    return price > 0 && Math.abs(price / refPriceUsd - 1) < 0.25;
  });
  return sane.length > 0 ? sane : pools;
}

/** Pick the top pool. GeckoTerminal's first pool can be a spoofed / thin
 *  pool (verified 3 Dec 2026: a "MONERO / SOL" pool priced SOL at $322 vs
 *  the real ~$65, with a $2B "reserve"). When a reference price is known,
 *  keep only pools priced within 25% of it, then take the largest reserve. */
function selectTopPool(pools, refPriceUsd) {
  const candidates = sanePools(pools, refPriceUsd);
  if (candidates.length === 0) return null;
  return candidates.reduce((best, p) => {
    const r = Number((p.attributes && p.attributes.reserve_in_usd) || 0);
    const br = Number((best.attributes && best.attributes.reserve_in_usd) || 0);
    return r > br ? p : best;
  });
}

/** Normalize a distribution value to percent. CoinGecko returns percents
 *  (top_10 40.55, buckets summing to 100) but fractions are normalized too:
 *  the bucket sum decides — sum > 1.5 means the values are already percents. */
export function distToPct(value, bucketSum) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  const pct = bucketSum > 1.5 ? Number(value) : Number(value) * 100;
  return Math.round(pct * 100) / 100;
}

function stdev(xs) {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const v = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(v);
}

/** Price-action stats from a [[ts, price], ...] series (CoinGecko market_chart). */
export function priceStats(prices) {
  if (!prices || prices.length < 2) return null;
  const vals = prices.map((p) => p[1]);
  const first = vals[0];
  const last = vals[vals.length - 1];
  const high = Math.max(...vals);
  const pick = (daysBack) => {
    const target = prices[prices.length - 1][0] - daysBack * 86400000;
    let best = prices[0];
    for (const p of prices) if (Math.abs(p[0] - target) < Math.abs(best[0] - target)) best = p;
    return best[1];
  };
  // Daily returns from daily closes (sample every ~24h).
  const daily = [];
  let lastTs = -Infinity;
  for (const [ts, price] of prices) {
    if (ts - lastTs >= 20 * 3600000) { daily.push(price); lastTs = ts; }
  }
  const returns = [];
  for (let i = 1; i < daily.length; i++) returns.push((daily[i] - daily[i - 1]) / daily[i - 1]);
  return {
    change24h: ((last - pick(1)) / pick(1)) * 100,
    change7d: ((last - pick(7)) / pick(7)) * 100,
    change30d: ((last - first) / first) * 100,
    drawdownFromHigh30d: ((last - high) / high) * 100,
    volatilityDailyPct: stdev(returns) === null ? null : stdev(returns) * 100,
    points: prices.length,
    startPrice: first,
    endPrice: last,
    high30d: high,
  };
}

/** Price-action stats from GeckoTerminal daily OHLCV rows. */
export function ohlcvStats(rows) {
  if (!rows || rows.length < 2) return null;
  const closes = rows.map((r) => r[4]);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const high = Math.max(...rows.map((r) => r[2]));
  const pick = (n) => closes[Math.max(0, closes.length - 1 - n)];
  const returns = [];
  for (let i = 1; i < closes.length; i++) returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
  return {
    change24h: ((last - pick(1)) / pick(1)) * 100,
    change7d: closes.length >= 7 ? ((last - pick(7)) / pick(7)) * 100 : null,
    change30d: ((last - first) / first) * 100,
    drawdownFromHigh30d: ((last - high) / high) * 100,
    volatilityDailyPct: stdev(returns) === null ? null : stdev(returns) * 100,
    points: rows.length,
    startPrice: first,
    endPrice: last,
    high30d: high,
  };
}

function liquidityTier(reserveUsd) {
  if (reserveUsd === null || reserveUsd === undefined) return { tier: 'unknown', label: 'Unknown' };
  if (reserveUsd > 1_000_000) return { tier: 'high', label: 'High (>$1M)' };
  if (reserveUsd >= 100_000) return { tier: 'medium', label: 'Medium ($100K–$1M)' };
  return { tier: 'low', label: 'Low (<$100K)' };
}

/** Transparent verdict. Returns { verdict, rule } — the exact rule is printed. */
export function decideVerdict(f) {
  if (f.priceUsd === null && f.topPool === null) {
    return { verdict: 'insufficient', rule: 'No price from CoinGecko or any GeckoTerminal pool — cannot evaluate.' };
  }
  if ((f.mintAuthorityPresent && f.freezeAuthorityPresent)) {
    return { verdict: 'avoid', rule: 'Mint authority NOT renounced AND freeze authority present — issuer can mint and freeze.' };
  }
  if (f.top10Share !== null && f.top10Share >= 70) {
    return { verdict: 'avoid', rule: `Top-10 holders own ${f.top10Share.toFixed(1)}% of supply (≥70%).` };
  }
  const cautions = [];
  if (f.top10Share !== null && f.top10Share > 50) cautions.push(`top-10 holders own ${f.top10Share.toFixed(1)}% (>50%)`);
  if (f.holderCount !== null && f.holderCount < 1000) cautions.push(`only ${f.holderCount.toLocaleString('en-US')} holders (<1,000)`);
  if (f.topPoolReserveUsd !== null && f.topPoolReserveUsd < 100_000) cautions.push(`top-pool reserve ${f.topPoolReserveUsd < 1000 ? '<$1K' : '$' + Math.round(f.topPoolReserveUsd).toLocaleString('en-US')} (<$100K)`);
  if (f.drawdown30d !== null && f.drawdown30d < -50) cautions.push(`30-day drawdown ${f.drawdown30d.toFixed(1)}% (<-50%)`);
  if (f.mintAuthorityPresent) cautions.push('mint authority NOT renounced');
  if (f.freezeAuthorityPresent) cautions.push('freeze authority present');
  if (cautions.length > 0) {
    return { verdict: 'caution', rule: 'Caution flag(s): ' + cautions.join('; ') + '.' };
  }
  const strong = f.topPoolReserveUsd !== null && f.topPoolReserveUsd >= 1_000_000
    && f.vol24hUsd !== null && f.vol24hUsd >= 1_000_000
    && (f.holderCount === null || f.holderCount >= 1000)
    && (f.top10Share === null || f.top10Share <= 50)
    && f.mintAuthorityRenounced === true && f.freezeAuthorityPresent === false
    && (f.change30d === null || f.change30d >= -20);
  if (strong) {
    return { verdict: 'strong', rule: 'Liquidity >$1M, 24h volume >$1M, mint renounced, no freeze authority, no concentration flag.' };
  }
  return { verdict: 'watch', rule: 'No avoid/caution flag fired, but not all Strong criteria are met (see gaps in the memo).' };
}

/** Resolve user input: Solana address, or ticker/name via CoinGecko search. */
export async function resolveInput(input, onStep) {
  const q = (input || '').trim();
  if (!q) throw new Error('Enter a Solana token address or a ticker (e.g. SOL, BONK).');
  if (BASE58_RE.test(q)) {
    onStep && onStep('resolve', `Address detected: ${q.slice(0, 4)}…${q.slice(-4)}`);
    return { address: q, coinId: null, via: 'address' };
  }
  onStep && onStep('resolve', `Looking up "${q}" on CoinGecko…`);
  const s = await cg.search(q);
  if (!s.ok || !s.data || !s.data.coins || s.data.coins.length === 0) {
    throw new Error(`CoinGecko search found nothing for "${q}". Try a full Solana mint address.`);
  }
  const coinId = s.data.coins[0].id;
  onStep && onStep('resolve', `Matched CoinGecko coin: ${coinId}`);
  const d = await cg.coinDetail(coinId);
  const mint = d.ok && d.data && d.data.platforms && d.data.platforms.solana;
  if (!mint) throw new Error(`"${q}" matched ${coinId}, but it has no Solana mint address on CoinGecko. Paste the mint address directly.`);
  return { address: mint, coinId, via: 'ticker' };
}

/** Full pipeline. onStep(stage, message) reports progress to the UI. */
export async function runAnalysis(input, onStep) {
  const t0 = Date.now();
  const mode = getMode();
  const steps = [];
  const step = (stage, msg) => { steps.push({ stage, msg }); onStep && onStep(stage, msg); };

  const { address, coinId: resolvedCoinId } = await resolveInput(input, step);

  // --- Fetch: GeckoTerminal first (it also yields the CoinGecko coin id) ---
  step('fetch', 'Fetching token info + pools from GeckoTerminal…');
  const [gtInfo, gtPools] = await Promise.all([gt.tokenInfo(address), gt.tokenPools(address)]);
  const gtAttr = gtInfo.ok && gtInfo.data && gtInfo.data.data ? gtInfo.data.data.attributes : null;
  let coinId = resolvedCoinId || (gtAttr && gtAttr.coingecko_coin_id) || null;
  // wSOL is 1:1 wrapped SOL — the memo is about SOL itself, so use the
  // 'solana' coin (real mcap ~$38B, real categories) instead of
  // 'wrapped-solana' (wSOL mcap ~$900M, wrong category set).
  if (coinId === 'wrapped-solana') coinId = 'solana';
  const pools = gtPools.ok && gtPools.data && gtPools.data.data ? gtPools.data.data : [];
  let topPool = null; let topPoolAttr = null; let topPoolAddress = null;

  // --- CoinGecko (listed coins) ---
  let cgPrice = null; let cgChart = null; let cgDetail = null; let comparables = null;
  if (coinId) {
    step('fetch', `Fetching CoinGecko price + 30d chart for ${coinId}…`);
    const [p, c, d] = await Promise.all([
      cg.simplePrice(coinId), cg.marketChart(coinId, 30), cg.coinDetail(coinId),
    ]);
    cgPrice = p.ok && p.data && p.data[coinId] ? p.data[coinId] : null;
    cgChart = c.ok && c.data && c.data.prices ? c.data.prices : null;
    cgDetail = d.ok && d.data ? d.data : null;
    if (!cgPrice) step('warn', `CoinGecko price unavailable for ${coinId} (${p.error || 'HTTP ' + p.status}) — using pool price.`);
    // Comparables: the token's own niche category first (see pickCategory).
    const cats = (cgDetail && cgDetail.categories) || [];
    if (cats.length > 0) {
      const list = await cg.categoriesList();
      const catMap = new Map((list.ok && list.data ? list.data : []).map((x) => [x.name, x.category_id]));
      const picked = pickCategory(cats, catMap);
      if (picked) {
        const m = await cg.marketsByCategory(picked.id, 5);
        if (m.ok && m.data) comparables = { category: picked.name, categoryId: picked.id, rows: m.data };
      }
    }
  } else {
    step('warn', 'No CoinGecko coin id for this token — price/chart come from pools only.');
  }

  // Mode B fallback: Pro onchain token_price for tokens with no CoinGecko
  // price (unlisted). Response shape varies, so parse defensively; NOTE the
  // verified quirk: total_reserve_in_usd arrives with 30+ decimals — round it.
  let proReserveUsd = null;
  if (!cgPrice && mode === 'B') {
    const tp = await cg.onchainTokenPrice(address);
    const entry = tp.ok && tp.data
      ? (tp.data.data && tp.data.data.attributes) || (tp.data.data && tp.data.data[address]) || tp.data[address] || null
      : null;
    if (entry && entry.usd !== undefined) {
      cgPrice = {
        usd: Number(entry.usd),
        usd_market_cap: entry.usd_market_cap !== undefined ? Number(entry.usd_market_cap) : undefined,
        usd_24h_vol: entry.usd_24h_vol !== undefined ? Number(entry.usd_24h_vol) : undefined,
        usd_24h_change: entry.usd_24h_change !== undefined ? Number(entry.usd_24h_change) : undefined,
      };
      if (entry.total_reserve_in_usd !== undefined) proReserveUsd = Math.round(Number(entry.total_reserve_in_usd) * 100) / 100;
      step('fetch', 'Price filled from CoinGecko Pro onchain token_price.');
    }
  }

  // Top pool: sanity-filtered against the reference price (see selectTopPool).
  topPool = selectTopPool(pools, cgPrice ? cgPrice.usd : null);
  topPoolAttr = topPool ? topPool.attributes : null;
  topPoolAddress = topPool ? String(topPool.id).replace(/^solana_/, '') : null;

  // --- Solana RPC: supply + mint authorities (security flags) ---
  step('fetch', 'Reading mint + supply from Solana RPC…');
  const [supply, mint] = await Promise.all([sol.getTokenSupply(address), sol.getMintInfo(address)]);

  // --- Holder concentration: Pro top_holders (Mode B) else RPC largest accounts ---
  step('fetch', 'Checking holder concentration…');
  let holderCount = null; let top10Share = null; let top20Share = null; let holderNote = null;
  let proMintAuthority = null; // CoinGecko info mint_authority ("no" = renounced)
  if (mode === 'B') {
    const info = await cg.onchainTokenInfo(address);
    const attr = info.ok && info.data && info.data.data ? info.data.data.attributes : null;
    if (attr) {
      // Verified shape (3 Dec 2026, BONK): holders = { count: 1021266,
      // distribution_percentage: { top_10: 40.55, 11_20: 9.86, 21_40: 11.70,
      // rest: 37.89 } } — values in percent, buckets summing to 100.
      // Defensive: holders may be a plain number and distribution may be
      // fractions; distToPct normalizes via the bucket sum.
      const h = attr.holders;
      const dist = (h && typeof h === 'object' ? h.distribution_percentage : attr.distribution_percentage) || {};
      if (h && typeof h === 'object' && typeof h.count === 'number') holderCount = h.count;
      else if (typeof h === 'number') holderCount = h;
      else if (typeof attr.holder_count === 'number') holderCount = attr.holder_count;
      if (dist.top_10 !== undefined && dist.top_10 !== null) {
        const parts = ['top_10', '11_20', '21_40', 'rest']
          .map((k) => Number(dist[k])).filter((v) => Number.isFinite(v));
        const bucketSum = parts.reduce((a, b) => a + b, 0);
        top10Share = distToPct(dist.top_10, bucketSum);
      }
      // mint_authority: "no" means renounced (verified). Cross-check only —
      // the Solana RPC mint parse stays the primary source.
      if (attr.mint_authority !== undefined) proMintAuthority = attr.mint_authority;
    }
    if (top10Share === null) {
      const th = await cg.onchainTopHolders(address);
      if (th.ok && th.data && Array.isArray(th.data.data) && th.data.data.length > 0) {
        const hs = th.data.data.slice(0, 10);
        const pcts = hs.map((x) => Number(x.attributes && x.attributes.percentage)).filter((v) => Number.isFinite(v));
        const sum = pcts.reduce((a, b) => a + b, 0);
        // #1 holder 10.40% etc. — same percent-vs-fraction ambiguity, same fix.
        top10Share = Math.round((sum > 1.5 ? sum : sum * 100) * 100) / 100;
      }
    }
    if (holderCount === null && top10Share === null) holderNote = 'CoinGecko Pro onchain info returned no holder data for this token.';
    else if (top10Share === null) holderNote = 'CoinGecko Pro onchain info returned no holder distribution for this token.';
  }
  if (holderCount === null && top10Share === null) {
    const largest = await sol.getTokenLargestAccounts(address);
    if (largest.ok && largest.accounts && largest.accounts.length > 0) {
      const total = supply.ok && supply.uiAmount ? supply.uiAmount : null;
      if (total) {
        const decimals = supply.decimals ?? 0;
        const shares = largest.accounts.map((a) => Number(a.uiAmount || 0) / total * 100);
        top20Share = shares.slice(0, 20).reduce((a, b) => a + b, 0);
        holderNote = `Top-20 share from Solana RPC largest accounts (holder count unavailable in Mode A).`;
      }
    } else {
      holderNote = largest.error || 'Holder data unavailable.';
    }
  }

  // --- Price action: CoinGecko chart if listed, else pool OHLCV ---
  let stats = null; let statsSource = null; let chartSeries = null;
  if (cgChart) {
    stats = priceStats(cgChart);
    statsSource = 'coingecko';
    chartSeries = cgChart.map(([ts, price]) => ({ ts, price }));
  } else if (topPoolAddress) {
    step('fetch', 'Fetching 30d pool OHLCV from GeckoTerminal…');
    const o = await gt.poolOhlcvDay(topPoolAddress, 30);
    const rows = o.ok && o.data && o.data.data ? o.data.data.attributes.ohlcv_list : null;
    if (rows) {
      stats = ohlcvStats(rows);
      statsSource = 'geckoterminal-ohlcv';
      chartSeries = rows.map(([ts, , , , close]) => ({ ts: ts * 1000, price: close }));
    }
  }

  // --- Assemble figures ---
  const priceUsd = cgPrice ? cgPrice.usd : (topPoolAttr ? Number(topPoolAttr.base_token_price_usd) : null);
  const change24h = cgPrice && cgPrice.usd_24h_change !== undefined ? cgPrice.usd_24h_change
    : (topPoolAttr && topPoolAttr.price_change_percentage && topPoolAttr.price_change_percentage.h24 !== undefined
      ? Number(topPoolAttr.price_change_percentage.h24) : (stats ? stats.change24h : null));
  const vol24hUsd = cgPrice && cgPrice.usd_24h_vol !== undefined ? cgPrice.usd_24h_vol
    : (topPoolAttr && topPoolAttr.volume_usd ? Number(topPoolAttr.volume_usd.h24) : null);
  const mcapUsd = cgPrice && cgPrice.usd_market_cap !== undefined ? cgPrice.usd_market_cap
    : (topPoolAttr && topPoolAttr.fdv_usd ? Number(topPoolAttr.fdv_usd) : null);
  const topPoolReserveUsd = topPoolAttr && topPoolAttr.reserve_in_usd !== undefined ? Number(topPoolAttr.reserve_in_usd)
    : proReserveUsd;

  // Security flags: Solana RPC mint parse is primary; CoinGecko Pro info
  // mint_authority ("no" = renounced) fills in only if the RPC parse failed.
  const mintRenounced = mint.ok ? mint.mintAuthorityRenounced
    : (proMintAuthority === 'no' ? true : (proMintAuthority ? false : null));
  const freezePresent = mint.ok ? mint.freezeAuthorityPresent : null;

  const facts = {
    priceUsd, change24h, vol24hUsd, mcapUsd,
    topPoolReserveUsd,
    liquidity: liquidityTier(topPoolReserveUsd),
    holderCount, top10Share, top20Share, holderNote,
    mintAuthorityRenounced: mintRenounced,
    mintAuthorityPresent: mintRenounced === null ? null : !mintRenounced,
    mintAuthority: mint.ok ? mint.mintAuthority : (proMintAuthority && proMintAuthority !== 'no' ? proMintAuthority : null),
    freezeAuthorityPresent: freezePresent,
    freezeAuthority: mint.ok ? mint.freezeAuthority : null,
    mintError: mint.ok ? null : (proMintAuthority !== null ? null : mint.error),
    supplyUi: supply.ok && supply.uiAmount ? supply.uiAmount : null,
    supplyError: supply.ok ? null : supply.error,
    decimals: gtAttr ? gtAttr.decimals : (mint.ok ? mint.decimals : null),
    change7d: stats ? stats.change7d : null,
    change30d: stats ? stats.change30d : null,
    drawdown30d: stats ? stats.drawdownFromHigh30d : null,
    volatilityDailyPct: stats ? stats.volatilityDailyPct : null,
    statsSource,
    poolCreatedAt: topPoolAttr ? topPoolAttr.pool_created_at : null,
    poolCount: pools.length,
  };
  const verdict = decideVerdict(facts);

  step('done', `Memo ready in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);

  return {
    address,
    coinId,
    name: gtAttr ? gtAttr.name : (cgDetail ? cgDetail.name : null),
    symbol: gtAttr ? gtAttr.symbol : (cgDetail ? cgDetail.symbol : null),
    imageUrl: gtAttr ? (gtAttr.image_url || null) : null,
    description: gtAttr ? (gtAttr.description || null) : null,
    websites: gtAttr ? (gtAttr.websites || []) : [],
    fetchedAt: new Date().toISOString(),
    mode,
    durationMs: Date.now() - t0,
    facts,
    verdict,
    topPool: topPool ? { address: topPoolAddress, name: topPoolAttr.name, dex: (topPool.relationships && topPool.relationships.dex && topPool.relationships.dex.data.id) || null, reserveUsd: topPoolReserveUsd, vol24h: vol24hUsd, priceUsd: topPoolAttr ? Number(topPoolAttr.base_token_price_usd) : null, createdAt: topPoolAttr.pool_created_at } : null,
    pools: sanePools(pools, cgPrice ? cgPrice.usd : null).slice(0, 5).map((p) => ({ address: String(p.id).replace(/^solana_/, ''), name: p.attributes.name, reserveUsd: Number(p.attributes.reserve_in_usd || 0), vol24h: Number((p.attributes.volume_usd || {}).h24 || 0), priceUsd: Number(p.attributes.base_token_price_usd || 0) })),
    comparables,
    chartSeries,
    sources: {
      coingeckoCoin: coinId ? LINKS.coingeckoCoin(coinId) : null,
      geckoTerminalToken: LINKS.geckoTerminalToken(address),
      geckoTerminalPool: topPoolAddress ? LINKS.geckoTerminalPool(topPoolAddress) : null,
      solscanToken: LINKS.solscanToken(address),
    },
    steps,
    raw: {
      gtInfoOk: gtInfo.ok, gtPoolsOk: gtPools.ok,
      cgPriceOk: !!cgPrice, cgChartOk: !!cgChart,
      mintOk: mint.ok, supplyOk: supply.ok,
    },
  };
}
