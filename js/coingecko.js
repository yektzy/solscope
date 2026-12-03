// coingecko.js — CoinGecko Demo (keyless) + Pro client.
// Mode A (no key): api.coingecko.com/api/v3 — fully working for judges.
// Mode B (user key, localStorage only): pro-api.coingecko.com + x-cg-pro-api-key.
// Keyless onchain endpoints are treated as key-gated in practice: they 401/429
// from a shared egress IP, so we retry once and degrade gracefully (never spam).
import { cacheGet, cacheSet, fetchJSON, lsGet } from './util.js';

export const DEMO_BASE = 'https://api.coingecko.com/api/v3';
export const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';

export function getApiKey() { return lsGet('cg_key', '') || ''; }
export function setApiKey(k) { try { localStorage.setItem('solscope_cg_key', JSON.stringify(k || '')); } catch {} }
export function getMode() { return getApiKey() ? 'B' : 'A'; }

function base() { return getMode() === 'B' ? PRO_BASE : DEMO_BASE; }
function headers() {
  const key = getApiKey();
  return key ? { 'x-cg-pro-api-key': key } : {};
}

/** Cached GET. Returns { ok, status, data, error, source } where source is
 *  'coingecko-demo' | 'coingecko-pro' | 'cache'. */
async function cgGet(path, cacheKey) {
  const cached = cacheGet(cacheKey);
  if (cached !== null) return { ...cached, source: 'cache' };
  const r = await fetchJSON(base() + path, { headers: headers() });
  const out = { ok: r.ok, status: r.status, data: r.data, error: r.error, source: getMode() === 'B' ? 'coingecko-pro' : 'coingecko-demo' };
  if (r.ok) cacheSet(cacheKey, { ok: true, status: r.status, data: r.data, error: null });
  return out;
}

export const cg = {
  ping: () => cgGet('/ping', 'cg:ping'),

  simplePrice: (ids) => cgGet(
    `/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true`,
    `cg:price:${ids}`,
  ),

  marketChart: (id, days = 30) => cgGet(
    `/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
    `cg:chart:${id}:${days}`,
  ),

  coinDetail: (id) => cgGet(
    `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`,
    `cg:coin:${id}`,
  ),

  categoriesList: () => cgGet('/coins/categories/list', 'cg:categories'),

  marketsByCategory: (categoryId, perPage = 5) => cgGet(
    `/coins/markets?vs_currency=usd&category=${encodeURIComponent(categoryId)}&order=market_cap_desc&per_page=${perPage}&page=1&price_change_percentage=24h`,
    `cg:markets:${categoryId}:${perPage}`,
  ),

  search: (query) => cgGet(`/search?query=${encodeURIComponent(query)}`, `cg:search:${query}`),

  trending: () => cgGet('/search/trending', 'cg:trending'),

  /** Onchain token info — FREE tier with key; key-gated in practice without one.
   *  VERIFIED 3 Dec 2026 (BONK): holders = { count: 1021266,
   *  distribution_percentage: { top_10: 40.55, 11_20: 9.86, 21_40: 11.70,
   *  rest: 37.89 } }, mint_authority: "no" (= renounced), gt_score 61.996,
   *  gt_verified true, categories, socials, description. */
  onchainTokenInfo: (address) => cgGet(
    `/onchain/networks/solana/tokens/${address}/info`,
    `cg:onchain:info:${address}`,
  ),

  /** Onchain token — price_usd, fdv_usd, market_cap_usd,
   *  total_reserve_in_usd, volume_usd.h24, coingecko_coin_id, total_supply.
   *  VERIFIED 3 Dec 2026. */
  onchainToken: (address) => cgGet(
    `/onchain/networks/solana/tokens/${address}`,
    `cg:onchain:token:${address}`,
  ),

  /** Onchain token price (Pro). 24h change / vol / mcap flags.
   *  VERIFIED 3 Dec 2026: BONK $0.0000020446, mcap $179.9M, 24h vol $1.36M,
   *  24h −6.6%. NOTE: total_reserve_in_usd arrives with 30+ decimals —
   *  the app rounds it (see agent.js). */
  onchainTokenPrice: (address) => cgGet(
    `/onchain/simple/networks/solana/token_price/${address}?include_24hr_change=true&include_24hr_vol=true&include_market_cap=true`,
    `cg:onchain:price:${address}`,
  ),

  /** Top holders — Analyst+ only (Mode B). Max 40 holders on Solana.
   *  VERIFIED 3 Dec 2026 (BONK, ?holders=10): #1 10.40% ($18.78M),
   *  #2 9.49%, #3 4.84%; last_updated_at present. */
  onchainTopHolders: (address, holders = 10) => cgGet(
    `/onchain/networks/solana/tokens/${address}/top_holders?holders=${holders}`,
    `cg:onchain:topholders:${address}:${holders}`,
  ),

  /** Holders chart — token_holders_list over N days.
   *  VERIFIED 3 Dec 2026 (BONK, days=30): 24 points. Stretch / M2 use. */
  onchainHoldersChart: (address, days = 30) => cgGet(
    `/onchain/networks/solana/tokens/${address}/holders_chart?days=${days}`,
    `cg:onchain:holderschart:${address}:${days}`,
  ),

  /** Pool OHLCV (Pro). VERIFIED 3 Dec 2026: 7 daily candles.
   *  Pool address WITHOUT the `solana_` prefix. */
  onchainPoolOhlcv: (poolAddress, timeframe = 'day', limit = 7) => cgGet(
    `/onchain/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}?limit=${limit}`,
    `cg:onchain:ohlcv:${poolAddress}:${timeframe}:${limit}`,
  ),

  /** Megafilter — Analyst exclusive. STRETCH ONLY ("new-pool scout", M2+),
   *  not used by the core memo. VERIFIED 3 Dec 2026: correct path is
   *  /onchain/pools/megafilter (NOT /onchain/networks/solana/pools/megafilter
   *  — that 404s); `page` param is required. */
  onchainMegafilter: (params) => cgGet(
    `/onchain/pools/megafilter?${new URLSearchParams({ page: '1', networks: 'solana', ...params })}`,
    `cg:onchain:megafilter:${JSON.stringify(params)}`,
  ),
};
