// DOM end-to-end test with stubbed network: canned responses built from the
// REAL verified API data (Node probe 3 Dec 2026). Live data layer is verified
// separately in Node; this tests UI -> pipeline -> memo render -> watchlist ->
// daily brief -> i18n in a real browser.
import { chromium } from 'playwright-core';
const CHROME = '/home/hatch/workspace/makefun/work/playwright/chrome-cft/chrome-linux64/chrome';
const SOL = 'So11111111111111111111111111111111111111112';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const MINT_B64 = 'AAAAAHlZUWfaSAxa4TRFAdIRt3NjQOP73wDs3mO2TciKzC8cC6XT4qvXHXoFAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

function chartPrices(n, start, end) {
  const arr = [];
  for (let i = 0; i < n; i++) arr.push([1793714400000 + i * 3600000, start + (end - start) * (i / (n - 1))]);
  return arr;
}
const handlers = [
  ['api.coingecko.com', (u) => {
    if (u.includes('/ping')) return { gecko_says: '(V3) To the Moon!' };
    if (u.includes('/simple/price')) return { solana: { usd: 65.19, usd_market_cap: 38638880796, usd_24h_vol: 5873347883, usd_24h_change: -9.97 }, bonk: { usd: 0.00000205, usd_market_cap: 180314503, usd_24h_vol: 29643208, usd_24h_change: -6.44 } };
    if (u.includes('/market_chart')) return { prices: chartPrices(721, 93.14, 65.15), market_caps: [], total_volumes: [] };
    if (u.includes('/coins/solana?')) return { id: 'solana', name: 'Solana', symbol: 'sol', categories: ['Smart Contract Platform', 'Solana Ecosystem', 'Layer 1 (L1)'], platforms: { solana: SOL } };
    if (u.includes('/coins/bonk?')) return { id: 'bonk', name: 'Bonk', symbol: 'bonk', categories: ['Solana Meme', 'Meme', 'Solana Ecosystem'], platforms: { solana: BONK } };
    if (u.includes('/categories/list')) return [{ category_id: 'smart-contract-platform', name: 'Smart Contract Platform' }, { category_id: 'solana-meme-coins', name: 'Solana Meme' }, { category_id: 'meme-token', name: 'Meme' }];
    if (u.includes('/coins/markets')) return [
      { id: 'bitcoin', name: 'Bitcoin', symbol: 'btc', current_price: 90000, market_cap: 1800000000000, price_change_percentage_24h: -2 },
      { id: 'ethereum', name: 'Ethereum', symbol: 'eth', current_price: 3000, market_cap: 360000000000, price_change_percentage_24h: -3 },
      { id: 'solana', name: 'Solana', symbol: 'sol', current_price: 65.19, market_cap: 38638880796, price_change_percentage_24h: -9.97 },
    ];
    if (u.includes('/search/trending')) return { coins: [{ item: { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', thumb: '' } }, { item: { id: 'solana', name: 'Solana', symbol: 'SOL', thumb: '' } }] };
    if (u.includes('/search?')) return { coins: [{ id: 'solana', name: 'Solana', symbol: 'SOL' }] };
    return {};
  }],
  ['api.geckoterminal.com', (u) => {
    if (u.includes('/info')) {
      const isSol = u.includes(SOL);
      return { data: { attributes: { address: isSol ? SOL : BONK, name: isSol ? 'Wrapped SOL' : 'Bonk', symbol: isSol ? 'SOL' : 'Bonk', decimals: isSol ? 9 : 5, coingecko_coin_id: isSol ? 'wrapped-solana' : 'bonk', image_url: null, description: isSol ? 'Wrapped SOL' : 'Bonk desc', websites: [] } } };
    }
    if (u.includes('/pools')) {
      if (u.includes(SOL)) return { data: [
        // Spoofed pool FIRST (as the live API returns) — the app must filter it out.
        { id: 'solana_8cMgHPCdGTUxRgxtbBWss47dVK7Qeqi6F6Y4sPmDkatZ', attributes: { name: 'MONERO / SOL', base_token_price_usd: '322.29', reserve_in_usd: '2059746202', volume_usd: { h24: '100' }, price_change_percentage: { h24: '0' }, pool_created_at: '2026-12-02T17:28:04Z' }, relationships: { dex: { data: { id: 'raydium-clmm' } } } },
        { id: 'solana_Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', attributes: { name: 'SOL / USDC', base_token_price_usd: '65.78', reserve_in_usd: '16819669', volume_usd: { h24: '6314238730' }, price_change_percentage: { h24: '-9.9' }, pool_created_at: '2026-05-01T00:00:06Z' }, relationships: { dex: { data: { id: 'orca' } } } },
      ] };
      return { data: [{ id: 'solana_31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777', attributes: { name: 'Bonk / USDC', base_token_price_usd: '0.00000206', reserve_in_usd: '191753', volume_usd: { h24: '539892' }, price_change_percentage: { h24: '-6.6' }, pool_created_at: '2026-05-01T01:08:20Z' }, relationships: { dex: { data: { id: 'meteora' } } } }] };
    }
    return {};
  }],
  ['api.mainnet-beta.solana.com', (u, body) => {
    const m = JSON.parse(body || '{}').method;
    if (m === 'getTokenSupply') return { jsonrpc: '2.0', result: { value: { amount: '8799426380196717835', decimals: 5, uiAmount: 87994263801967.17 } }, id: 1 };
    if (m === 'getAccountInfo') return { jsonrpc: '2.0', result: { value: { data: [MINT_B64, 'base64'], owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' } }, id: 1 };
    if (m === 'getTokenLargestAccounts') return { jsonrpc: '2.0', error: { code: 429, message: 'Too many requests for a specific RPC call' }, id: 1 };
    return { jsonrpc: '2.0', result: null, id: 1 };
  }],
  ['solana.publicnode.com', (u, body) => ({ jsonrpc: '2.0', error: { code: -32602, message: 'Request blocked' }, id: 1 })],
];

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)); });
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + String(e).slice(0, 200))); 
page.on('requestfailed', (r) => errors.push('REQFAIL: ' + r.url().slice(0, 100)));
for (const [host, fn] of handlers) {
  await page.route(`**://${host}/**`, async (route) => {
    const req = route.request();
    const data = fn(req.url(), req.postData());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
}
await page.goto('http://127.0.0.1:8091/', { waitUntil: 'load', timeout: 30000 });
await page.waitForTimeout(1200);
console.log('TITLE:', await page.title());
console.log('MODE BADGE:', await page.textContent('#modeBadge'));
console.log('TRENDING CHIPS:', await page.locator('.trend-chip').count());
await page.click('[data-example="So11111111111111111111111111111111111111112"]');
await page.waitForSelector('.memo', { timeout: 30000 });
console.log('MEMO RENDERED for SOL');
console.log('VERDICT:', (await page.textContent('.verdict')).trim());
console.log('CHART SVG:', await page.locator('.memo svg.chart').count());
console.log('MEMO LINKS:', await page.locator('.memo a').count());
const memoTxt = (await page.textContent('.memo')).replace(/\s+/g, ' ');
console.log('MEMO SPOT CHECKS: has $65.19:', memoTxt.includes('65.19'), '| has SOL / USDC:', memoTxt.includes('SOL / USDC'), '| NO MONERO pool as top:', !memoTxt.includes('MONERO / SOL') || memoTxt.indexOf('MONERO') > memoTxt.indexOf('Top pools'), '| has Smart Contract Platform:', memoTxt.includes('Smart Contract Platform'), '| has Renounced:', memoTxt.includes('Renounced'), '| has unavailable holder:', memoTxt.includes('unavailable'));
await page.screenshot({ path: '/tmp/solscope-sol.png', fullPage: true });
await page.click('#watchBtn');
console.log('WATCHLIST ITEMS:', await page.locator('.watch-item').count());
await page.click('#briefBtn');
await page.waitForTimeout(8000);
console.log('BRIEF:', (await page.textContent('#briefResult')).replace(/\s+/g, ' ').slice(0, 300));
await page.click('#langToggle');
await page.waitForTimeout(400);
console.log('AFTER ID TOGGLE analyze btn:', await page.textContent('#analyzeBtn'), '| watchlist h2:', await page.textContent('#watchlistPanel h2'));
await page.screenshot({ path: '/tmp/solscope-sol-id.png' });
// BONK via input + Enter
await page.fill('#tokenInput', BONK);
await page.press('#tokenInput', 'Enter');
await page.waitForFunction(() => document.querySelector('.memo') && document.querySelector('.memo').textContent.includes('Bonk'), null, { timeout: 30000 });
console.log('BONK MEMO RENDERED, verdict:', (await page.textContent('.verdict')).trim());
console.log('BONK has Solana Meme:', (await page.textContent('.memo')).includes('Solana Meme'));
await page.screenshot({ path: '/tmp/solscope-bonk.png', fullPage: true });
console.log('ERRORS:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
console.log('STUB BROWSER TEST DONE');
