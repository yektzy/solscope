// app.js — bootstrap + UI wiring. Static app, ES modules, no build step.
import { cg, getApiKey, setApiKey, getMode } from './js/coingecko.js';
import { runAnalysis } from './js/agent.js';
import { renderMemo } from './js/memo.js';
import { t, getLang, setLang } from './js/i18n.js';
import {
  getWatchlist, addToWatchlist, removeFromWatchlist,
  connectPhantom, disconnectPhantom, getWalletAddress, runDailyBrief,
} from './js/watchlist.js';
import { fmtPrice, fmtPct, esc } from './js/util.js';

const $ = (id) => document.getElementById(id);
const SOL = 'So11111111111111111111111111111111111111112';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

let currentReport = null;

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $('langToggle').textContent = getLang() === 'en' ? 'ID' : 'EN';
  document.documentElement.lang = getLang();
}

function renderMode() {
  const mode = getMode();
  const badge = $('modeBadge');
  badge.textContent = mode === 'B' ? 'Mode B · Pro' : 'Mode A · keyless';
  badge.classList.toggle('mode-b', mode === 'B');
  $('modeNote').textContent = t(mode === 'B' ? 'mode_b' : 'mode_a');
  $('apiKeyInput').value = getApiKey();
}

function logStep(stage, msg) {
  const list = $('stepsList');
  const li = document.createElement('li');
  li.className = 'step-' + stage;
  li.textContent = msg;
  list.appendChild(li);
  $('stepsPanel').hidden = false;
}

function showError(msg) {
  const el = $('errorBox');
  el.hidden = false;
  el.innerHTML = `<strong>${esc(t('err_generic'))}:</strong> ${esc(msg)}<br><span class="muted">${esc(t('err_try_again'))}</span>`;
}

async function analyze(input) {
  const q = (input || '').trim() || $('tokenInput').value.trim();
  if (!q) return;
  $('errorBox').hidden = true;
  $('result').innerHTML = '';
  $('stepsList').innerHTML = '';
  $('stepsPanel').hidden = false;
  $('analyzeBtn').disabled = true;
  $('analyzeBtn').textContent = t('analyzing');
  $('watchBtn').hidden = true;
  try {
    const report = await runAnalysis(q, logStep);
    currentReport = report;
    $('result').innerHTML = renderMemo(report);
    $('watchBtn').hidden = false;
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    showError(String(e && e.message || e));
  } finally {
    $('analyzeBtn').disabled = false;
    $('analyzeBtn').textContent = t('analyze');
  }
}

function renderWatchlist() {
  const list = getWatchlist();
  const box = $('watchlistItems');
  if (list.length === 0) {
    box.innerHTML = `<p class="muted">${esc(t('watch_empty'))}</p>`;
    $('briefBtn').disabled = true;
    return;
  }
  $('briefBtn').disabled = false;
  box.innerHTML = list.map((w) => `
    <div class="watch-item" data-addr="${esc(w.address)}">
      <button class="watch-name" data-act="open">${esc(w.symbol || w.name || w.address.slice(0, 6))}</button>
      <span class="muted small">${esc(w.name || '')}</span>
      <span class="muted small mono">${esc(w.address.slice(0, 4))}…${esc(w.address.slice(-4))}</span>
      ${w.lastSnapshot && w.lastSnapshot.priceUsd !== null ? `<span class="small">${fmtPrice(w.lastSnapshot.priceUsd)} (${fmtPct(w.lastSnapshot.change24h)})</span>` : ''}
      <button class="link-btn" data-act="remove" title="Remove">✕</button>
    </div>`).join('');
  box.querySelectorAll('.watch-item').forEach((el) => {
    el.querySelector('[data-act="open"]').addEventListener('click', () => analyze(el.dataset.addr));
    el.querySelector('[data-act="remove"]').addEventListener('click', () => { removeFromWatchlist(el.dataset.addr); renderWatchlist(); });
  });
}

function renderWallet() {
  const addr = getWalletAddress();
  const btn = $('walletBtn');
  if (addr) {
    btn.textContent = `${t('wallet_connected')}: ${addr.slice(0, 4)}…${addr.slice(-4)} ✕`;
    btn.onclick = () => { disconnectPhantom(); renderWallet(); renderWatchlist(); };
  } else {
    btn.textContent = t('connect_wallet');
    btn.onclick = async () => {
      const r = await connectPhantom();
      if (!r.ok) showError(r.error);
      renderWallet(); renderWatchlist();
    };
  }
}

async function runBrief() {
  const box = $('briefResult');
  box.hidden = false;
  box.innerHTML = `<h3>${esc(t('brief_title'))}</h3><p class="muted">${esc(t('analyzing'))}</p>`;
  const results = await runDailyBrief((w, status) => {
    box.innerHTML = `<h3>${esc(t('brief_title'))}</h3><p class="muted">${esc(w.symbol || w.address.slice(0, 6))}: ${esc(status)}…</p>`;
  });
  if (results.length === 0) { box.innerHTML = `<h3>${esc(t('brief_title'))}</h3><p class="muted">${esc(t('brief_none'))}</p>`; return; }
  box.innerHTML = `<h3>${esc(t('brief_title'))}</h3>` + results.map((r) => {
    if (!r.ok) return `<div class="brief-item"><strong>${esc(r.watch.symbol || r.watch.address.slice(0, 6))}</strong> — <span class="bad">${esc(r.error)}</span></div>`;
    const c = r.changes;
    const pct = (v) => (v === null || v === undefined ? '—' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%');
    const flag = c.verdictChanged ? ` <span class="bad">verdict: ${esc(c.prevVerdict || '?')} → ${esc(r.report.verdict.verdict)}</span>` : '';
    return `<div class="brief-item"><strong>${esc(r.watch.symbol || r.watch.name)}</strong> — ${fmtPrice(r.report.facts.priceUsd)}
      <span class="muted small">(${esc(t('brief_change'))}: price ${pct(c.priceChangePct)}, vol ${pct(c.volChangePct)}, reserve ${pct(c.reserveChangePct)})</span>${flag}
      <button class="link-btn" data-addr="${esc(r.watch.address)}">view memo →</button></div>`;
  }).join('');
  box.querySelectorAll('[data-addr]').forEach((b) => b.addEventListener('click', () => analyze(b.dataset.addr)));
  renderWatchlist();
}

async function loadTrending() {
  try {
    const r = await cg.trending();
    const coins = r.ok && r.data && r.data.coins ? r.data.coins.slice(0, 8) : [];
    if (coins.length === 0) { $('trendingPanel').hidden = true; return; }
    $('trendingList').innerHTML = coins.map((c) => {
      const item = c.item || {};
      return `<a class="trend-chip" href="https://www.coingecko.com/en/coins/${esc(item.id || '')}" target="_blank" rel="noopener">${item.thumb ? `<img src="${esc(item.thumb)}" alt="" loading="lazy">` : ''}${esc(item.name || '?')} <span class="muted">${esc(item.symbol || '')}</span></a>`;
    }).join('');
  } catch { $('trendingPanel').hidden = true; }
}

function init() {
  applyI18n();
  renderMode();
  renderWallet();
  renderWatchlist();
  loadTrending();

  $('analyzeBtn').addEventListener('click', () => analyze());
  $('tokenInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') analyze(); });
  document.querySelectorAll('[data-example]').forEach((b) =>
    b.addEventListener('click', () => { $('tokenInput').value = b.dataset.example; analyze(b.dataset.example); }));
  $('langToggle').addEventListener('click', () => {
    setLang(getLang() === 'en' ? 'id' : 'en');
    applyI18n(); renderMode(); renderWallet(); renderWatchlist();
    if (currentReport) $('result').innerHTML = renderMemo(currentReport);
  });
  $('saveKeyBtn').addEventListener('click', () => {
    setApiKey($('apiKeyInput').value.trim());
    $('keyMsg').textContent = getApiKey() ? t('key_saved') : t('key_removed');
    renderMode();
  });
  $('clearKeyBtn').addEventListener('click', () => {
    setApiKey(''); $('apiKeyInput').value = '';
    $('keyMsg').textContent = t('key_removed');
    renderMode();
  });
  $('watchBtn').addEventListener('click', () => {
    if (!currentReport) return;
    addToWatchlist(currentReport);
    $('watchMsg').textContent = t('watch_added');
    renderWatchlist();
  });
  $('briefBtn').addEventListener('click', runBrief);
}

document.addEventListener('DOMContentLoaded', init);
