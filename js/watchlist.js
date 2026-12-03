// watchlist.js — Phantom wallet connect (read-only, optional) + localStorage
// watchlist + daily brief (re-run memos for watched tokens, highlight changes).
// The app works fully without a wallet; the watchlist is keyed by wallet
// address when connected, otherwise by a local key.
import { lsGet, lsSet } from './util.js';
import { runAnalysis } from './agent.js';
import { t } from './i18n.js';

export const WATCH_KEY = 'watchlist_v1';
export const WALLET_KEY = 'wallet_address';

export function getWalletAddress() { return lsGet(WALLET_KEY, null); }
export function getWatchlist() { return lsGet(WATCH_KEY, []) || []; }
export function saveWatchlist(list) { lsSet(WATCH_KEY, list); }

export function addToWatchlist(report) {
  const list = getWatchlist();
  const existing = list.find((w) => w.address === report.address);
  const snapshot = {
    priceUsd: report.facts.priceUsd,
    change24h: report.facts.change24h,
    vol24hUsd: report.facts.vol24hUsd,
    topPoolReserveUsd: report.facts.topPoolReserveUsd,
    verdict: report.verdict.verdict,
    fetchedAt: report.fetchedAt,
  };
  if (existing) {
    existing.symbol = report.symbol || existing.symbol;
    existing.name = report.name || existing.name;
    existing.lastSnapshot = snapshot;
  } else {
    list.push({
      address: report.address,
      symbol: report.symbol || '',
      name: report.name || '',
      coinId: report.coinId || null,
      addedAt: new Date().toISOString(),
      wallet: getWalletAddress(),
      lastSnapshot: snapshot,
    });
  }
  saveWatchlist(list);
  return list;
}

export function removeFromWatchlist(address) {
  saveWatchlist(getWatchlist().filter((w) => w.address !== address));
  return getWatchlist();
}

/** Phantom injected provider, read-only connect. No signing, no transactions. */
export async function connectPhantom() {
  const provider = typeof window !== 'undefined' ? window.solana : null;
  if (!provider || !provider.isPhantom) {
    return { ok: false, error: t('wallet_missing') };
  }
  try {
    const res = await provider.connect({ onlyIfTrusted: false });
    const addr = res.publicKey.toString();
    lsSet(WALLET_KEY, addr);
    return { ok: true, address: addr };
  } catch (e) {
    return { ok: false, error: t('wallet_error') + ' ' + String(e && e.message || e) };
  }
}

export function disconnectPhantom() {
  try {
    if (window.solana && window.solana.disconnect) window.solana.disconnect();
  } catch {}
  lsSet(WALLET_KEY, null);
}

/** Daily brief: re-run the memo for every watched token and diff the snapshot.
 *  onProgress(token, status) reports each run to the UI. */
export async function runDailyBrief(onProgress) {
  const list = getWatchlist();
  const results = [];
  for (const w of list) {
    onProgress && onProgress(w, 'running');
    try {
      const report = await runAnalysis(w.address, () => {});
      const prev = w.lastSnapshot || {};
      const now = report.facts;
      const diff = (key) => {
        const a = prev[key]; const b = now[key];
        if (a === null || a === undefined || b === null || b === undefined) return null;
        return ((b - a) / Math.abs(a)) * 100;
      };
      const changes = {
        priceChangePct: diff('priceUsd'),
        volChangePct: diff('vol24hUsd'),
        reserveChangePct: diff('topPoolReserveUsd'),
        verdictChanged: prev.verdict !== undefined && prev.verdict !== report.verdict.verdict,
        prevVerdict: prev.verdict || null,
      };
      w.lastSnapshot = {
        priceUsd: now.priceUsd, change24h: now.change24h, vol24hUsd: now.vol24hUsd,
        topPoolReserveUsd: now.topPoolReserveUsd, verdict: report.verdict.verdict, fetchedAt: report.fetchedAt,
      };
      results.push({ watch: w, report, changes, ok: true });
      onProgress && onProgress(w, 'done');
    } catch (e) {
      results.push({ watch: w, error: String(e && e.message || e), ok: false });
      onProgress && onProgress(w, 'error');
    }
  }
  saveWatchlist(list);
  return results;
}
