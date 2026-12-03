// geckoterminal.js — GeckoTerminal public API (CoinGecko's onchain service).
// No key required. https://api.geckoterminal.com/api/v2
// Attribution: label its data as "GeckoTerminal (CoinGecko onchain)".
import { cacheGet, cacheSet, fetchJSON } from './util.js';

const BASE = 'https://api.geckoterminal.com/api/v2';

async function gtGet(path, cacheKey) {
  const cached = cacheGet(cacheKey);
  if (cached !== null) return { ...cached, source: 'cache' };
  const r = await fetchJSON(BASE + path, { headers: { accept: 'application/json' } });
  const out = { ok: r.ok, status: r.status, data: r.data, error: r.error, source: 'geckoterminal' };
  if (r.ok) cacheSet(cacheKey, { ok: true, status: r.status, data: r.data, error: null });
  return out;
}

export const gt = {
  /** Token info: name, symbol, decimals, description, websites, socials,
   *  coingecko_coin_id (links the token to its CoinGecko coin page). */
  tokenInfo: (address) => gtGet(
    `/networks/solana/tokens/${address}/info`,
    `gt:info:${address}`,
  ),

  /** Top pools for a token, sorted by reserve. Attributes include price USD,
   *  fdv/mcap, 24h volume, price changes m5–h24, reserve USD, created_at. */
  tokenPools: (address, page = 1) => gtGet(
    `/networks/solana/tokens/${address}/pools?page=${page}`,
    `gt:pools:${address}:${page}`,
  ),

  /** Daily OHLCV for a pool. NOTE: pool address WITHOUT the `solana_` prefix.
   *  Returns { ohlcv_list: [[ts, open, high, low, close, volume], ...] }. */
  poolOhlcvDay: (poolAddress, limit = 30) => gtGet(
    `/networks/solana/pools/${poolAddress}/ohlcv/day?aggregate=1&limit=${limit}`,
    `gt:ohlcv:${poolAddress}:${limit}`,
  ),
};
