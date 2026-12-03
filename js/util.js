// util.js — shared helpers: 5-min localStorage cache, fetch with timeout +
// one retry, number formatting, escaping, source links.
// No dependencies; works in browser and in Node (falls back to in-memory store).
export const CACHE_TTL_MS = 5 * 60 * 1000;

const memStore = new Map();
function storage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* private mode */ }
  return {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, v),
    removeItem: (k) => memStore.delete(k),
  };
}

export function cacheGet(key) {
  try {
    const raw = storage().getItem('solscope_cache_' + key);
    if (!raw) return null;
    const { at, value } = JSON.parse(raw);
    if (Date.now() - at > CACHE_TTL_MS) { storage().removeItem('solscope_cache_' + key); return null; }
    return value;
  } catch { return null; }
}

export function cacheSet(key, value) {
  try {
    storage().setItem('solscope_cache_' + key, JSON.stringify({ at: Date.now(), value }));
  } catch { /* storage full/blocked — ignore, app still works */ }
}

export function lsGet(key, fallback = null) {
  try {
    const v = storage().getItem('solscope_' + key);
    return v === null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}

export function lsSet(key, value) {
  try { storage().setItem('solscope_' + key, JSON.stringify(value)); } catch { /* ignore */ }
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** Fetch JSON with 8s timeout and exactly 1 retry (600ms backoff).
 *  Returns { ok, status, data, error }. Never throws for HTTP errors. */
export async function fetchJSON(url, opts = {}, { retries = 1 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(8000) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      if (!res.ok) {
        // 429 / 401 from a shared-egress IP: back off once, then degrade.
        if ((res.status === 429 || res.status === 401) && attempt < retries) {
          await sleep(600 * (attempt + 1));
          continue;
        }
        return { ok: false, status: res.status, data, error: `HTTP ${res.status}` };
      }
      return { ok: true, status: res.status, data, error: null };
    } catch (e) {
      if (attempt < retries) { await sleep(600 * (attempt + 1)); continue; }
      return { ok: false, status: 0, data: null, error: String(e && e.message || e) };
    }
  }
  return { ok: false, status: 0, data: null, error: 'unreachable' };
}

export function fmtUSD(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'unavailable';
  if (n === 0) return '$0';
  if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(2) + 'K';
  if (Math.abs(n) >= 1) return '$' + n.toFixed(digits);
  return '$' + n.toPrecision(3);
}

export function fmtNum(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'unavailable';
  return Math.round(n).toLocaleString('en-US');
}

export function fmtPct(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'unavailable';
  const sign = n > 0 ? '+' : '';
  return sign + n.toFixed(digits) + '%';
}

export function fmtPrice(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'unavailable';
  if (n >= 1) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (n >= 0.01) return '$' + n.toFixed(4);
  return '$' + n.toPrecision(3);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function shortAddr(a) {
  return a ? a.slice(0, 4) + '…' + a.slice(-4) : 'unavailable';
}

export const LINKS = {
  coingeckoCoin: (id) => `https://www.coingecko.com/en/coins/${encodeURIComponent(id)}`,
  geckoTerminalToken: (addr) => `https://www.geckoterminal.com/solana/tokens/${addr}`,
  geckoTerminalPool: (addr) => `https://www.geckoterminal.com/solana/pools/${addr}`,
  solscanToken: (addr) => `https://solscan.io/token/${addr}`,
  solscanAccount: (addr) => `https://solscan.io/account/${addr}`,
};
