// solana.js — Solana public JSON-RPC client (no key).
// Endpoints rotate on failure: api.mainnet-beta.solana.com, then
// solana.publicnode.com. getTokenLargestAccounts 429s frequently on both
// public endpoints, so it is best-effort: backoff, then "unavailable".
// Mint parsing follows the SPL Token Mint layout (82 bytes):
//   mint_authority: COption<Pubkey> (4B tag + 32B) | supply: u64 (8B) |
//   decimals: u8 | is_initialized: bool | freeze_authority: COption<Pubkey>
import { cacheGet, cacheSet, fetchJSON, sleep } from './util.js';

const RPCS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana.publicnode.com',
];

async function rpcCall(method, params) {
  for (let i = 0; i < RPCS.length; i++) {
    const url = RPCS[i];
    const r = await fetchJSON(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }, { retries: 0 });
    if (r.ok && r.data && !r.data.error) return { ok: true, data: r.data.result, rpc: url };
    // 429 on a specific call: wait, then try the next endpoint.
    if (r.data && r.data.error && r.data.error.code === 429) {
      await sleep(900);
      continue;
    }
    if (r.ok && r.data && r.data.error) {
      return { ok: false, error: r.data.error.message || 'RPC error', rpc: url };
    }
  }
  return { ok: false, error: 'All public RPC endpoints rate-limited or unreachable', rpc: null };
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58Encode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
}

function parseMint(base64data) {
  const bin = atob(base64data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bytes.length < 82) return { ok: false, error: `Mint account is ${bytes.length} bytes, expected 82` };
  const u32 = (o) => bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24);
  const u64 = (o) => {
    let v = 0n;
    for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(bytes[o + i]);
    return v;
  };
  const mintOpt = u32(0);
  const freezeOpt = u32(46);
  return {
    ok: true,
    mintAuthority: mintOpt === 1 ? base58Encode(bytes.slice(4, 36)) : null,
    mintAuthorityRenounced: mintOpt === 0,
    supplyRaw: u64(36).toString(),
    decimals: bytes[44],
    initialized: bytes[45] === 1,
    freezeAuthority: freezeOpt === 1 ? base58Encode(bytes.slice(50, 82)) : null,
    freezeAuthorityPresent: freezeOpt === 1,
  };
}

export const sol = {
  async getTokenSupply(address) {
    const key = `sol:supply:${address}`;
    const cached = cacheGet(key);
    if (cached !== null) return { ...cached, source: 'cache' };
    const r = await rpcCall('getTokenSupply', [address]);
    if (!r.ok) return { ok: false, error: r.error, source: 'solana-rpc' };
    const v = r.data && r.data.value;
    const out = { ok: true, source: 'solana-rpc', uiAmount: v ? v.uiAmount : null, decimals: v ? v.decimals : null, raw: v ? v.amount : null };
    if (out.uiAmount) cacheSet(key, { ok: true, uiAmount: out.uiAmount, decimals: out.decimals, raw: out.raw });
    return out;
  },

  async getMintInfo(address) {
    const key = `sol:mint:${address}`;
    const cached = cacheGet(key);
    if (cached !== null) return { ...cached, source: 'cache' };
    const r = await rpcCall('getAccountInfo', [address, { encoding: 'base64' }]);
    if (!r.ok) return { ok: false, error: r.error, source: 'solana-rpc' };
    const acc = r.data && r.data.value;
    if (!acc || !acc.data || !acc.data[0]) return { ok: false, error: 'Mint account not found on-chain', source: 'solana-rpc' };
    const parsed = parseMint(acc.data[0]);
    if (!parsed.ok) return { ok: false, error: parsed.error, source: 'solana-rpc' };
    const out = { ok: true, source: 'solana-rpc', ...parsed };
    cacheSet(key, { ok: true, mintAuthority: out.mintAuthority, mintAuthorityRenounced: out.mintAuthorityRenounced, supplyRaw: out.supplyRaw, decimals: out.decimals, initialized: out.initialized, freezeAuthority: out.freezeAuthority, freezeAuthorityPresent: out.freezeAuthorityPresent });
    return out;
  },

  /** Best-effort: public RPCs 429 this call often. One round across the two
   *  endpoints only (a retry loop cost ~9s in testing) — returns null-ish on
   *  failure so the memo can say "unavailable" instead of fabricating. */
  async getTokenLargestAccounts(address) {
    const key = `sol:largest:${address}`;
    const cached = cacheGet(key);
    if (cached !== null) return { ...cached, source: 'cache' };
    const r = await rpcCall('getTokenLargestAccounts', [address, { commitment: 'confirmed' }]);
    if (r.ok) {
      const accounts = (r.data && r.data.value) || [];
      const out = { ok: true, source: 'solana-rpc', accounts };
      cacheSet(key, { ok: true, accounts });
      return out;
    }
    return { ok: false, error: 'getTokenLargestAccounts rate-limited on public RPCs (429); try again later or add a CoinGecko Pro key for top-holder data', source: 'solana-rpc' };
  },
};
