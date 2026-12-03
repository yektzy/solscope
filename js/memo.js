// memo.js — renders the due-diligence memo. Every figure links to its source.
// Missing data renders as "unavailable" + the reason, never a fabricated number.
import { fmtUSD, fmtNum, fmtPct, fmtPrice, esc, shortAddr, LINKS } from './util.js';
import { t } from './i18n.js';

const VERDICT_META = {
  strong: { label: 'Strong', cls: 'v-strong', icon: '●' },
  watch: { label: 'Watch', cls: 'v-watch', icon: '●' },
  caution: { label: 'Caution', cls: 'v-caution', icon: '▲' },
  avoid: { label: 'Avoid', cls: 'v-avoid', icon: '✕' },
  insufficient: { label: 'Insufficient data', cls: 'v-insufficient', icon: '?' },
};

export function verdictLabel(v) {
  const key = 'verdict_' + v;
  const translated = t(key);
  return translated === key ? (VERDICT_META[v] ? VERDICT_META[v].label : v) : translated;
}

function link(url, text) {
  if (!url) return esc(text);
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
}

function fig(value, url, note) {
  if (value === null || value === undefined || value === 'unavailable') {
    return `<span class="unavail">unavailable${note ? ` — ${esc(note)}` : ''}</span>`;
  }
  return link(url, value);
}

/** Hand-rolled SVG line chart (no chart library). */
export function renderChart(series, height = 180) {
  if (!series || series.length < 2) return `<p class="muted">${esc(t('chart_unavailable'))}</p>`;
  const W = 640; const H = height; const PAD = 8;
  const prices = series.map((p) => p.price);
  const min = Math.min(...prices); const max = Math.max(...prices);
  const span = max - min || 1;
  const x = (i) => PAD + (i / (series.length - 1)) * (W - PAD * 2);
  const y = (p) => PAD + (1 - (p - min) / span) * (H - PAD * 2);
  const pts = series.map((p, i) => `${x(i).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ');
  const first = series[0].price; const last = series[series.length - 1].price;
  const up = last >= first;
  const color = up ? '#22c55e' : '#ef4444';
  const area = `${PAD},${H - PAD} ${pts} ${x(series.length - 1).toFixed(1)},${H - PAD}`;
  const d0 = new Date(series[0].ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const d1 = new Date(series[series.length - 1].ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `
  <svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Price chart, ${series.length} points">
    <polygon points="${area}" fill="${color}" opacity="0.12"/>
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2"/>
    <circle cx="${x(series.length - 1)}" cy="${y(last)}" r="3.5" fill="${color}"/>
  </svg>
  <div class="chart-axis"><span>${esc(d0)}</span><span>${esc(t('chart_30d'))}</span><span>${esc(d1)}</span></div>`;
}

export function renderMemo(report) {
  const f = report.facts;
  const v = VERDICT_META[report.verdict.verdict] || VERDICT_META.insufficient;
  const cgUrl = report.sources.coingeckoCoin;
  const gtUrl = report.sources.geckoTerminalToken;
  const poolUrl = report.sources.geckoTerminalPool;
  const solscanUrl = report.sources.solscanToken;
  const fetched = new Date(report.fetchedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

  const holderLine = f.holderCount !== null
    ? fig(fmtNum(f.holderCount), report.mode === 'B' ? cgUrl : solscanUrl)
    : fig(null, null, f.holderNote || 'not reported by any public source in Mode A');
  const top10Line = f.top10Share !== null
    ? fig(f.top10Share.toFixed(1) + '%', report.mode === 'B' ? cgUrl : solscanUrl)
    : (f.top20Share !== null
      ? fig('top-20: ' + f.top20Share.toFixed(1) + '%', solscanUrl, 'top-10 needs a CoinGecko Pro key')
      : fig(null, null, f.holderNote || (report.mode === 'B' ? 'not returned by CoinGecko Pro onchain info' : 'holder distribution unavailable in Mode A')));

  const securityRows = `
    <tr><td>${esc(t('m_mint'))}</td><td>${f.mintAuthorityRenounced === null
      ? fig(null, null, f.mintError || 'mint data unavailable')
      : (f.mintAuthorityRenounced
        ? `<span class="good">${esc(t('m_renounced'))}</span>`
        : `<span class="bad">${esc(t('m_not_renounced'))}</span> ${f.mintAuthority ? link(LINKS.solscanAccount(f.mintAuthority), shortAddr(f.mintAuthority)) : ''}`)}</td>
      <td>${link(solscanUrl, 'Solscan')}</td></tr>
    <tr><td>${esc(t('m_freeze'))}</td><td>${f.freezeAuthorityPresent === null
      ? fig(null, null, f.mintError || 'mint data unavailable')
      : (f.freezeAuthorityPresent
        ? `<span class="bad">${esc(t('m_freeze_yes'))}</span> ${f.freezeAuthority ? link(LINKS.solscanAccount(f.freezeAuthority), shortAddr(f.freezeAuthority)) : ''}`
        : `<span class="good">${esc(t('m_freeze_no'))}</span>`)}</td>
      <td>${link(solscanUrl, 'Solscan')}</td></tr>
    <tr><td>${esc(t('m_pool_age'))}</td><td>${f.poolCreatedAt ? esc(new Date(f.poolCreatedAt).toLocaleDateString('en-US', { dateStyle: 'medium' })) : fig(null, null, 'no pool found')}</td>
      <td>${poolUrl ? link(poolUrl, 'GeckoTerminal') : '—'}</td></tr>
    <tr><td>${esc(t('m_honeypot'))}</td><td class="muted">${esc(t('m_honeypot_note'))}</td><td>—</td></tr>`;

  const compRows = report.comparables && report.comparables.rows
    ? report.comparables.rows.map((r) => `<tr>
        <td>${link(LINKS.coingeckoCoin(r.id), r.name)} <span class="muted">${esc(r.symbol.toUpperCase())}</span></td>
        <td>${fig(fmtPrice(r.current_price), LINKS.coingeckoCoin(r.id))}</td>
        <td>${fig(fmtUSD(r.market_cap), LINKS.coingeckoCoin(r.id))}</td>
        <td>${fig(fmtPct(r.price_change_percentage_24h), LINKS.coingeckoCoin(r.id))}</td>
      </tr>`).join('')
    : `<tr><td colspan="4" class="muted">${esc(t('m_comp_none'))}</td></tr>`;

  const poolRows = report.pools.length > 0
    ? report.pools.map((p) => `<tr>
        <td>${link(LINKS.geckoTerminalPool(p.address), p.name)}</td>
        <td>${fig(fmtPrice(p.priceUsd), LINKS.geckoTerminalPool(p.address))}</td>
        <td>${fig(fmtUSD(p.reserveUsd), LINKS.geckoTerminalPool(p.address))}</td>
        <td>${fig(fmtUSD(p.vol24h), LINKS.geckoTerminalPool(p.address))}</td>
      </tr>`).join('')
    : `<tr><td colspan="4" class="muted">${esc(t('m_pools_none'))}</td></tr>`;

  return `
  <article class="memo" id="memo">
    <header class="memo-head">
      <div>
        <h2>${report.imageUrl ? `<img class="token-icon" src="${esc(report.imageUrl)}" alt="">` : ''}${esc(report.name || report.symbol || shortAddr(report.address))} <span class="muted">${esc(report.symbol || '')}</span></h2>
        <p class="muted mono">${link(solscanUrl, shortAddr(report.address))} · ${esc(t('fetched'))} ${esc(fetched)}</p>
      </div>
      <div class="verdict ${v.cls}" title="${esc(report.verdict.rule)}">${v.icon} ${esc(verdictLabel(report.verdict.verdict))}</div>
    </header>
    <p class="verdict-rule"><strong>${esc(t('m_rule'))}:</strong> ${esc(report.verdict.rule)}</p>
    ${report.description ? `<p class="desc">${esc(report.description.slice(0, 400))}${report.description.length > 400 ? '…' : ''}</p>` : ''}

    <section class="panel">
      <h3>${esc(t('m_price'))} <span class="attr">Data by CoinGecko API</span></h3>
      ${renderChart(report.chartSeries)}
      <table class="facts">
        <tr><td>${esc(t('m_price_usd'))}</td><td>${fig(fmtPrice(f.priceUsd), cgUrl || gtUrl)}</td><td>${cgUrl ? link(cgUrl, 'CoinGecko') : link(gtUrl, 'GeckoTerminal')}</td></tr>
        <tr><td>${esc(t('m_change24'))}</td><td>${fig(fmtPct(f.change24h), cgUrl || gtUrl)}</td><td>${cgUrl ? link(cgUrl, 'CoinGecko') : link(gtUrl, 'GeckoTerminal')}</td></tr>
        <tr><td>${esc(t('m_change7'))}</td><td>${fig(f.change7d === null ? null : fmtPct(f.change7d), cgUrl || poolUrl, f.statsSource ? undefined : 'no price series available')}</td><td>${f.statsSource === 'coingecko' ? link(cgUrl, 'CoinGecko') : (poolUrl ? link(poolUrl, 'GeckoTerminal') : '—')}</td></tr>
        <tr><td>${esc(t('m_change30'))}</td><td>${fig(f.change30d === null ? null : fmtPct(f.change30d), cgUrl || poolUrl, f.statsSource ? undefined : 'no price series available')}</td><td>${f.statsSource === 'coingecko' ? link(cgUrl, 'CoinGecko') : (poolUrl ? link(poolUrl, 'GeckoTerminal') : '—')}</td></tr>
        <tr><td>${esc(t('m_vol24'))}</td><td>${fig(fmtUSD(f.vol24hUsd), cgUrl || poolUrl)}</td><td>${cgUrl ? link(cgUrl, 'CoinGecko') : link(gtUrl, 'GeckoTerminal')}</td></tr>
        <tr><td>${esc(t('m_mcap'))}</td><td>${fig(fmtUSD(f.mcapUsd), cgUrl || poolUrl)}</td><td>${cgUrl ? link(cgUrl, 'CoinGecko') : link(gtUrl, 'GeckoTerminal')}</td></tr>
        <tr><td>${esc(t('m_drawdown'))}</td><td>${fig(f.drawdown30d === null ? null : fmtPct(f.drawdown30d), cgUrl || poolUrl)}</td><td>${f.statsSource === 'coingecko' ? link(cgUrl, 'CoinGecko') : (poolUrl ? link(poolUrl, 'GeckoTerminal') : '—')}</td></tr>
        <tr><td>${esc(t('m_volatility'))}</td><td>${fig(f.volatilityDailyPct === null ? null : f.volatilityDailyPct.toFixed(2) + '% / day', cgUrl || poolUrl)}</td><td>${f.statsSource === 'coingecko' ? link(cgUrl, 'CoinGecko') : (poolUrl ? link(poolUrl, 'GeckoTerminal') : '—')}</td></tr>
        <tr><td>${esc(t('m_supply'))}</td><td>${f.supplyUi !== null ? fig(fmtNum(f.supplyUi), solscanUrl) : fig(null, null, f.supplyError || 'RPC returned no supply')}</td><td>${link(solscanUrl, 'Solscan')}</td></tr>
      </table>
    </section>

    <section class="panel">
      <h3>${esc(t('m_liquidity'))} <span class="attr">GeckoTerminal (CoinGecko onchain)</span></h3>
      <p>${esc(t('m_liq_tier'))}: <strong>${esc(f.liquidity.label)}</strong> — ${esc(t('m_liq_rule'))}</p>
      <table class="facts">
        <tr><td>${esc(t('m_top_pool'))}</td><td>${report.topPool ? link(LINKS.geckoTerminalPool(report.topPool.address), report.topPool.name) : fig(null, null, 'no pool found')}</td><td>${poolUrl ? link(poolUrl, 'GeckoTerminal') : '—'}</td></tr>
        <tr><td>${esc(t('m_reserve'))}</td><td>${fig(fmtUSD(f.topPoolReserveUsd), poolUrl)}</td><td>${poolUrl ? link(poolUrl, 'GeckoTerminal') : '—'}</td></tr>
        <tr><td>${esc(t('m_pool_count'))}</td><td>${fig(fmtNum(f.poolCount), gtUrl)}</td><td>${link(gtUrl, 'GeckoTerminal')}</td></tr>
      </table>
      <h4>${esc(t('m_top_pools'))}</h4>
      <table class="facts"><thead><tr><th>${esc(t('m_pool'))}</th><th>${esc(t('m_price_usd'))}</th><th>${esc(t('m_reserve'))}</th><th>${esc(t('m_vol24'))}</th></tr></thead><tbody>${poolRows}</tbody></table>
    </section>

    <section class="panel">
      <h3>${esc(t('m_holders'))} <span class="attr">${report.mode === 'B' ? 'Data by CoinGecko API' : 'Solana RPC'}</span></h3>
      <table class="facts">
        <tr><td>${esc(t('m_holder_count'))}</td><td>${holderLine}</td><td>${report.mode === 'B' ? (cgUrl ? link(cgUrl, 'CoinGecko') : '—') : link(solscanUrl, 'Solscan')}</td></tr>
        <tr><td>${esc(t('m_top10'))}</td><td>${top10Line}</td><td>${report.mode === 'B' ? (cgUrl ? link(cgUrl, 'CoinGecko') : '—') : link(solscanUrl, 'Solscan')}</td></tr>
      </table>
      <p class="muted small">${esc(t('m_holder_note'))}</p>
    </section>

    <section class="panel">
      <h3>${esc(t('m_security'))} <span class="attr">Solana RPC</span></h3>
      <table class="facts">${securityRows}</table>
    </section>

    <section class="panel">
      <h3>${esc(t('m_comparables'))} <span class="attr">Data by CoinGecko API</span></h3>
      ${report.comparables ? `<p class="muted small">${esc(t('m_comp_cat'))}: ${link(`https://www.coingecko.com/en/categories/${esc(report.comparables.categoryId)}`, report.comparables.category)} — ${esc(t('m_comp_top5'))}</p>` : ''}
      <table class="facts"><thead><tr><th>${esc(t('m_token'))}</th><th>${esc(t('m_price_usd'))}</th><th>${esc(t('m_mcap'))}</th><th>${esc(t('m_change24'))}</th></tr></thead><tbody>${compRows}</tbody></table>
    </section>

    <footer class="memo-foot">
      <p class="muted small">${esc(t('m_disclaimer'))}</p>
      <p class="muted small">${esc(t('m_sources'))}: ${cgUrl ? link(cgUrl, 'CoinGecko') + ' · ' : ''}${link(gtUrl, 'GeckoTerminal')} · ${link(solscanUrl, 'Solscan')} · ${esc(t('mode'))} ${report.mode === 'B' ? 'B (Pro key)' : 'A (keyless)'} · ${esc(t('fetched'))} ${esc(fetched)}</p>
    </footer>
  </article>`;
}
