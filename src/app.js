/**
 * Tidepool Signal Desk — static app.
 * Everything except Wallet Lens renders from data/snapshot.json: one
 * timestamped, keyless CoinGecko + GeckoTerminal snapshot bundled with the
 * repo. No API key, no polling, no account. Wallet Lens is the single live
 * call, read-only against public Solana RPC, and only when asked.
 */
import { money, stamp, headline, makeBrief, makeThread, signalsCsv, poolsCsv } from "./brief.mjs";

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pctFmt = (v, d = 1) => v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${Number(v).toFixed(d)}%`;
const cls = (v) => v > 0 ? "up" : v < 0 ? "down" : "muted";
const BAND_COLORS = { Deep: "#35d0ba", Working: "#7fd8b4", Thin: "#f2b04e", Brittle: "#ff6f5e" };
const turnFmt = (v) => v === null || v === undefined ? "∞" : v > 10000 ? ">10,000×" : v > 100 ? `${Math.round(v).toLocaleString("en-US")}×` : `${v}×`;
const SOLANA_RPC = "https://api.mainnet-beta.solana.com";

let S = null;

async function boot() {
  const res = await fetch("data/snapshot.json");
  S = await res.json();
  renderTicker(); renderHero(); renderSignals(); renderWeather(); renderDexes();
  renderFragility(); renderBreadth(); renderFunnel(); renderWallet(); renderStudio(); renderMethod();
  if (new URLSearchParams(location.search).get("wallet") === "example") {
    $("#wallet-input").value = S.example_account.address;
    readWallet(S.example_account.address);
  }
}

/* ---------- masthead + hero ---------- */

function renderTicker() {
  const b = S.breadth["24h"];
  const items = [
    `SOL <b>$${S.sol.price}</b> <span class="${cls(S.sol.change_24h)}">${pctFmt(S.sol.change_24h)} 24h</span>`,
    `Breadth <b>${b.advancers_share}% advancing</b>`,
    `Pools sampled <b>${S.meta.counts.pools}</b>`,
    `Sampled reserve <b>${money(S.meta.totals.sampled_reserve_usd)}</b>`,
    `24h DEX volume <b>${money(S.meta.totals.sampled_volume_24h)}</b>`,
    `Brittle pools <b>${S.pools.filter((p) => p.fragility.band === "Brittle").length}</b>`,
    `New pools <b>${S.funnel.sampled}</b>`,
    `<span class="dot">●</span> Snapshot, not a stream — ${stamp(S.meta.snapshot_at)}`,
  ];
  $("#ticker").innerHTML = `<div class="ticker-inner">${items.map((i) => `<span>${i}</span>`).join("")}</div>`;
}

function renderHero() {
  const b = S.breadth["24h"];
  $("#hero-dek").innerHTML =
    `Today: <strong>${esc(headline(S).toLowerCase())}</strong>. Tidepool turns CoinGecko market data and ` +
    `GeckoTerminal pool data into ranked, explained signals — vanishing liquidity, turnover stress, breadth, ` +
    `narrative rotation — then publishes the brief for you.`;
  $("#snapshot-note").innerHTML =
    `<b>SNAPSHOT</b> ${esc(stamp(S.meta.snapshot_at))} · keyless public APIs · ${S.meta.counts.pools} pools · ` +
    `${S.meta.counts.markets} tokens · runs offline from the repo<br>Data by CoinGecko API · pools via GeckoTerminal`;
  const top = S.signals[0];
  $("#hero-brief").innerHTML = `
    <div class="brief-kicker"><span>Today at the desk</span><span>${new Date(S.meta.snapshot_at).toUTCString().slice(5, 16)}</span></div>
    <h3>${esc(headline(S))}</h3>
    <div class="gauge-row">
      <div class="gauge"><div class="g-label">Tokens advancing · 24h</div>
        <div class="g-value ${b.advancers_share >= 50 ? "up" : "down"}">${b.advancers_share}%</div>
        <div class="g-sub">${b.up} up · ${b.down} down · ${b.tokens} tracked</div></div>
      <div class="gauge"><div class="g-label">SOL</div>
        <div class="g-value">$${S.sol.price}</div>
        <div class="g-sub"><span class="${cls(S.sol.change_24h)}">${pctFmt(S.sol.change_24h)} 24h</span> · <span class="${cls(S.sol.change_7d)}">${pctFmt(S.sol.change_7d)} 7d</span></div></div>
      <div class="gauge"><div class="g-label">Sampled reserve</div>
        <div class="g-value">${money(S.meta.totals.sampled_reserve_usd)}</div>
        <div class="g-sub">${S.meta.counts.pools} pools · ${S.meta.counts.dexes_sampled} DEXes</div></div>
      <div class="gauge"><div class="g-label">Churn · sample</div>
        <div class="g-value">${(S.meta.totals.sampled_volume_24h / S.meta.totals.sampled_reserve_usd).toFixed(1)}×</div>
        <div class="g-sub">${money(S.meta.totals.sampled_volume_24h)} traded in 24h</div></div>
    </div>
    <div class="brief-top">
      <span class="score-pill">${top.score}<small>signal</small></span>
      <p><span class="type ${top.tone}" style="font-family:var(--mono);font-size:.66rem;letter-spacing:.2em;text-transform:uppercase">No. 1 · ${esc(top.type)}</span><br>
      <strong style="color:var(--paper)">${esc(top.title)}</strong></p>
    </div>`;
}

/* ---------- signals ---------- */

function renderSignals() {
  $("#signal-list").innerHTML = S.signals.map((s, i) => `
    <li><button class="signal ${i === 0 ? "active" : ""}" data-signal="${i}">
      <span class="rank">${s.rank}</span>
      <span><span class="type ${s.tone}">${esc(s.type)}</span>
      <span class="title" style="display:block">${esc(s.title)}</span></span>
      <span class="score-pill">${s.score}<small>/ 100</small></span>
    </button></li>`).join("");
  document.querySelectorAll("[data-signal]").forEach((el) =>
    el.addEventListener("click", () => selectSignal(Number(el.dataset.signal))));
  selectSignal(0);
}

function componentsHtml(components, details = false) {
  return components.map((c) => `
    <div class="comp-row"><span>${esc(c.label)}</span>
      <span class="bar"><i style="width:${(c.points / c.max) * 100}%"></i></span>
      <span class="pts">${c.points} / ${c.max}</span></div>
    ${details && c.detail ? `<p class="comp-detail">${esc(c.detail)}</p>` : ""}`).join("");
}

function selectSignal(i) {
  const s = S.signals[i];
  document.querySelectorAll("[data-signal]").forEach((el) => el.classList.toggle("active", Number(el.dataset.signal) === i));
  const pool = s.pool ? S.pools.find((p) => p.address === s.pool) : null;
  $("#evidence").innerHTML = `
    <span class="type ${s.tone}">Signal ${s.rank} · ${esc(s.type)} · score ${s.score}/100</span>
    <h3>${esc(s.title)}</h3>
    <p class="summary">${esc(s.summary)}</p>
    <h4>Evidence</h4>
    <table class="ev-table">${s.evidence.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table>
    <div class="comp"><h4>Why it ranks here</h4>${componentsHtml(s.components)}</div>
    ${pool ? `<div class="comp"><h4>Pool fragility · ${pool.fragility.score}/100 · ${pool.fragility.band}</h4>${componentsHtml(pool.fragility.components)}</div>` : ""}
    <div class="ev-links">${(s.links || []).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noreferrer">${esc(l.label)} ↗</a>`).join("")}</div>
    <p class="fineprint" style="margin-top:16px">Snapshot ${esc(stamp(S.meta.snapshot_at))}. Data by CoinGecko API · pools via GeckoTerminal.</p>`;
}

/* ---------- weather map ---------- */

function renderWeather() {
  const W = 1160, H = 520, M = { l: 74, r: 30, t: 34, b: 56 };
  const plotted = S.pools.filter((p) => p.reserve_usd > 0 && p.fragility.turnover_24h !== null);
  const drained = S.pools.length - plotted.length;
  const x = (v) => M.l + ((Math.log10(Math.max(v, 300)) - 2.4) / (7.4 - 2.4)) * (W - M.l - M.r);
  const y = (v) => M.t + (1 - (Math.log10(Math.min(Math.max(v, 0.01), 500)) + 2) / 4.7) * (H - M.t - M.b);
  const r = (v) => 4 + Math.min(15, Math.sqrt((v || 0) / 1e6) * 3.2);
  const xTicks = [[1e3, "$1k"], [1e4, "$10k"], [1e5, "$100k"], [1e6, "$1M"], [1e7, "$10M"]];
  const yTicks = [[0.01, "0.01×"], [0.1, "0.1×"], [1, "1×"], [10, "10×"], [100, "100×"]];
  const labelled = new Set([
    [...plotted].sort((a, b) => b.reserve_usd - a.reserve_usd)[0]?.address,
    [...plotted].sort((a, b) => b.fragility.turnover_24h - a.fragility.turnover_24h)[0]?.address,
    [...plotted].sort((a, b) => (b.volume.h24 || 0) - (a.volume.h24 || 0))[0]?.address,
    [...plotted].filter((p) => p.reserve_usd > 2e6).sort((a, b) => (b.fragility.turnover_24h || 0) - (a.fragility.turnover_24h || 0))[0]?.address,
  ]);
  $("#weather-chart").innerHTML = `
  <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter plot of pool reserve against 24 hour turnover">
    <defs><linearGradient id="sea" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="rgba(255,111,94,.10)"/><stop offset=".55" stop-color="rgba(242,176,78,.05)"/>
      <stop offset="1" stop-color="rgba(53,208,186,.10)"/></linearGradient></defs>
    <rect x="${M.l}" y="${M.t}" width="${W - M.l - M.r}" height="${H - M.t - M.b}" fill="url(#sea)" rx="14"/>
    <g class="axis">
      ${xTicks.map(([v, l]) => `<line x1="${x(v)}" y1="${M.t}" x2="${x(v)}" y2="${H - M.b}"/><text x="${x(v)}" y="${H - M.b + 22}" text-anchor="middle">${l}</text>`).join("")}
      ${yTicks.map(([v, l]) => `<line x1="${M.l}" y1="${y(v)}" x2="${W - M.r}" y2="${y(v)}"/><text x="${M.l - 10}" y="${y(v) + 4}" text-anchor="end">${l}</text>`).join("")}
      <text x="${(W + M.l) / 2}" y="${H - 8}" text-anchor="middle">RESERVE IN POOL →</text>
      <text x="18" y="${H / 2}" text-anchor="middle" transform="rotate(-90 18 ${H / 2})">24H TURNOVER · VOLUME ÷ RESERVE</text>
    </g>
    <text class="zone-label" x="${M.l + 18}" y="${M.t + 26}">The rapids</text>
    <text class="zone-label" x="${W - M.r - 18}" y="${H - M.b - 16}" text-anchor="end">Deep water</text>
    <text class="zone-label" x="${M.l + 18}" y="${H - M.b - 16}">Puddles</text>
    ${plotted.map((p) => `<circle class="pool-dot" data-pool="${esc(p.address)}" cx="${x(p.reserve_usd).toFixed(1)}" cy="${y(p.fragility.turnover_24h).toFixed(1)}"
        r="${r(p.volume.h24).toFixed(1)}" fill="${BAND_COLORS[p.fragility.band]}" fill-opacity=".78">
        <title>${esc(p.name)} · ${esc(p.dex_name)}</title></circle>`).join("")}
    ${plotted.filter((p) => labelled.has(p.address)).map((p) =>
      `<text class="dot-label" x="${(x(p.reserve_usd) + r(p.volume.h24) + 5).toFixed(1)}" y="${(y(p.fragility.turnover_24h) + 3).toFixed(1)}">${esc(p.name)} · ${esc(p.dex_name)}</text>`).join("")}
  </svg>
  <p class="weather-tip" id="weather-tip">Hover or tap a pool. ${drained ? `${drained} sampled pool${drained > 1 ? "s" : ""} reported $0 reserve and cannot be plotted — they lead the Signal Queue instead.` : ""}</p>`;
  $("#weather-legend").innerHTML =
    Object.entries(BAND_COLORS).map(([b, c]) => `<span><i style="background:${c}"></i>${b} · ${S.pools.filter((p) => p.fragility.band === b).length}</span>`).join("") +
    `<span>bubble = 24h volume</span><span>Data by CoinGecko API · GeckoTerminal</span>`;
  document.querySelectorAll(".pool-dot").forEach((el) => {
    const show = () => {
      const p = S.pools.find((q) => q.address === el.dataset.pool);
      $("#weather-tip").innerHTML =
        `<b>${esc(p.name)}</b> on ${esc(p.dex_name)} — reserve <b>${money(p.reserve_usd)}</b> · 24h volume <b>${money(p.volume.h24)}</b> · ` +
        `turnover <b>${turnFmt(p.fragility.turnover_24h)}</b> · fragility <b>${p.fragility.score}/100 ${p.fragility.band}</b> · ` +
        `${p.tx_24h.traders?.toLocaleString("en-US") ?? "—"} traders · <a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noreferrer">verify ↗</a>`;
    };
    el.addEventListener("mouseenter", show);
    el.addEventListener("click", show);
  });
}

function renderDexes() {
  $("#dex-grid").innerHTML = S.dexes.slice(0, 8).map((d) => `
    <article class="dex-card">
      <h3>${esc(d.name)}</h3>
      <p class="dex-meta">${d.pools} POOLS SAMPLED · ${d.fragile} THIN OR BRITTLE</p>
      <div class="share-bar"><i style="width:${d.reserve_share}%"></i></div>
      <div class="share-bar vol"><i style="width:${d.volume_share}%"></i></div>
      <div class="dex-nums">
        <div><span>Reserve</span><b>${money(d.reserve_usd)}</b></div>
        <div><span>Share</span><b>${d.reserve_share}%</b></div>
        <div><span>24h volume</span><b>${money(d.volume_24h)}</b></div>
        <div><span>Churn</span><b>${d.churn ?? "—"}×</b></div>
      </div>
    </article>`).join("") +
    `<p class="fineprint" style="grid-column:1/-1">Teal bar: share of sampled reserve. Amber: share of sampled 24h volume. A structured sample of ${S.meta.counts.pools} pools, not a census of Solana. Data by CoinGecko API · pools via GeckoTerminal.</p>`;
}

/* ---------- fragility ---------- */

let fragBand = "All", fragLimit = 15;
function renderFragility() {
  const bands = ["All", "Brittle", "Thin", "Working", "Deep"];
  $("#frag-filters").innerHTML = bands.map((b) =>
    `<button class="chip ${b === fragBand ? "active" : ""}" data-band="${b}">${b}${b === "All" ? ` · ${S.pools.length}` : ` · ${S.pools.filter((p) => p.fragility.band === b).length}`}</button>`).join("");
  document.querySelectorAll("[data-band]").forEach((el) => el.addEventListener("click", () => {
    fragBand = el.dataset.band; fragLimit = 15; renderFragility();
  }));
  $("#frag-search").oninput = () => { fragLimit = 15; drawFragTable(); };
  drawFragTable();
}

function drawFragTable() {
  const q = ($("#frag-search").value || "").toLowerCase();
  const rows = S.pools
    .filter((p) => fragBand === "All" || p.fragility.band === fragBand)
    .filter((p) => !q || `${p.name} ${p.dex_name} ${p.base?.symbol || ""}`.toLowerCase().includes(q))
    .sort((a, b) => b.fragility.score - a.fragility.score || (b.volume.h24 || 0) - (a.volume.h24 || 0));
  $("#frag-table").innerHTML = `
  <table class="pools"><thead><tr>
    <th>Pool</th><th>Fragility</th><th>Band</th><th>Reserve</th><th>24h volume</th><th>Turnover</th><th>Traders</th><th>Age</th><th>Price 24h</th>
  </tr></thead><tbody>
  ${rows.slice(0, fragLimit).map((p) => `
    <tr class="pool-row" data-pool="${esc(p.address)}" tabindex="0">
      <td><span class="pool-name">${esc(p.name)}</span><div class="pool-sub">${esc(p.dex_name)} · ${esc(p.address.slice(0, 6))}…${esc(p.address.slice(-4))} · ${p.tags.map(esc).join(" · ")}</div></td>
      <td><span class="frag-score"><span class="frag-meter"><i style="width:${p.fragility.score}%;background:${BAND_COLORS[p.fragility.band]}"></i></span><b>${p.fragility.score}</b></span></td>
      <td><span class="band ${p.fragility.band}">${p.fragility.band}</span></td>
      <td>${money(p.reserve_usd)}</td><td>${money(p.volume.h24)}</td>
      <td>${turnFmt(p.fragility.turnover_24h)}</td>
      <td>${p.tx_24h.traders?.toLocaleString("en-US") ?? "—"}</td>
      <td>${p.age_hours === null ? "—" : p.age_hours < 48 ? p.age_hours.toFixed(1) + "h" : (p.age_hours / 24).toFixed(0) + "d"}</td>
      <td class="${cls(p.price_change.h24)}">${pctFmt(p.price_change.h24)}</td>
    </tr>`).join("") || `<tr><td colspan="9" style="text-align:left" class="muted">No sampled pool matches.</td></tr>`}
  </tbody></table>
  ${rows.length > fragLimit ? `<button class="btn btn-ghost btn-small show-more" id="frag-more">Show more · ${rows.length - fragLimit} remaining</button>` : ""}
  <p class="fineprint" style="padding:6px 12px 12px">Click a pool to open its score. Thresholds: reserve log scale $1k–$5M, turnover capped at 20×, age 1–180 days, traders 20–5,000, whiplash capped at 200% / 24h. Data by CoinGecko API · pools via GeckoTerminal.</p>`;
  $("#frag-more")?.addEventListener("click", () => { fragLimit += 20; drawFragTable(); });
  document.querySelectorAll(".pool-row").forEach((el) => {
    const toggle = () => {
      const next = el.nextElementSibling;
      if (next?.classList.contains("detail")) { next.remove(); return; }
      document.querySelectorAll("tr.detail").forEach((d) => d.remove());
      const p = S.pools.find((q) => q.address === el.dataset.pool);
      el.insertAdjacentHTML("afterend", `<tr class="detail"><td colspan="9"><div class="detail-grid">
        <div><h4>Why ${p.fragility.score}/100 · ${p.fragility.band}</h4>${componentsHtml(p.fragility.components, true)}</div>
        <div><h4>Pool facts</h4>
          <table class="ev-table">
            <tr><td>Base mint</td><td>${esc(p.base?.mint?.slice(0, 10) || "—")}…</td></tr>
            <tr><td>FDV</td><td>${money(p.fdv_usd)}</td></tr>
            <tr><td>Buys / sells 24h</td><td>${p.tx_24h.buys ?? "—"} / ${p.tx_24h.sells ?? "—"}</td></tr>
            <tr><td>Volume 1h / 6h</td><td>${money(p.volume.h1)} / ${money(p.volume.h6)}</td></tr>
            <tr><td>Price 1h / 6h / 24h</td><td>${pctFmt(p.price_change.h1)} / ${pctFmt(p.price_change.h6)} / ${pctFmt(p.price_change.h24)}</td></tr>
            <tr><td>Created</td><td>${esc(p.created_at?.slice(0, 10) || "—")}</td></tr>
          </table>
          <div class="ev-links">
            <a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noreferrer">GeckoTerminal ↗</a>
            <a href="https://explorer.solana.com/address/${esc(p.address)}" target="_blank" rel="noreferrer">Solana Explorer ↗</a>
            ${p.base?.coingecko_id ? `<a href="https://www.coingecko.com/en/coins/${esc(p.base.coingecko_id)}" target="_blank" rel="noreferrer">CoinGecko ↗</a>` : ""}
          </div>
        </div></div></td></tr>`);
    };
    el.addEventListener("click", toggle);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") toggle(); });
  });
}

/* ---------- breadth, narratives, distribution ---------- */

function renderBreadth() {
  $("#breadth-panel").innerHTML = `
    <h3 class="sub">How broad is the move?</h3>
    <p class="sub-dek">${S.meta.counts.breadth_universe} non-stable Solana-ecosystem tokens, each one vote. Stablecoins and tokenised cash excluded.</p>
    ${["1h", "24h", "7d"].map((w) => { const b = S.breadth[w]; return `
      <div class="breadth-row">
        <div class="b-head"><span class="b-window">Last ${w}</span><b class="${b.advancers_share >= 50 ? "up" : "down"}">${b.advancers_share}% advancing</b></div>
        <div class="tide-bar"><span class="adv" style="width:${(b.up / b.tokens) * 100}%"></span><span class="flat" style="width:${(b.flat / b.tokens) * 100}%"></span><span class="dec" style="width:${(b.down / b.tokens) * 100}%"></span></div>
        <div class="b-stats"><span>median <b>${pctFmt(b.median, 2)}</b></span><span>IQR <b>${b.p25}% … ${b.p75}%</b></span>
        <span>mcap-weighted <b>${pctFmt(b.mcap_weighted, 2)}</b></span><span>${b.up}↑ ${b.flat}→ ${b.down}↓</span></div>
      </div>`; }).join("")}
    <p class="fineprint">Market-cap weighting caps each token at ±100%. Data by CoinGecko API.</p>`;

  const max = Math.max(...S.narratives.map((n) => Math.abs(n.change_24h)), 1);
  $("#narrative-panel").innerHTML = `
    <h3 class="sub">Narrative rotation · 24h</h3>
    <p class="sub-dek">Global CoinGecko categories — AI, DePIN, payments, RWA and friends — read as the weather Solana trades inside.</p>
    ${S.narratives.map((n) => {
      const w = (Math.abs(n.change_24h) / max) * 50;
      return `<div class="narr-row"><span>${esc(n.label)}</span>
        <span class="narr-track"><span class="zero" style="left:50%"></span>
        <span class="narr-fill" style="${n.change_24h >= 0 ? `left:50%;width:${w}%;background:linear-gradient(90deg,var(--tide-dim),var(--tide))` : `right:50%;width:${w}%;background:linear-gradient(90deg,var(--coral),#c74a5e)`}"></span></span>
        <span class="narr-nums"><b class="${cls(n.change_24h)}">${pctFmt(n.change_24h, 2)}</b><br>${money(n.volume_24h)} vol</span></div>`;
    }).join("")}
    <p class="fineprint">Category market-cap change, 24h. Data by CoinGecko API.</p>`;

  const edges = [-500, ...Array.from({ length: 21 }, (_, i) => -20 + i * 2), 500]; // 2-point bins, tails folded in
  const vals = S.markets.filter((c) => !c.stable_like && c.change_24h !== null).map((c) => c.change_24h);
  const bins = edges.slice(0, -1).map((lo, i) => ({ lo, hi: edges[i + 1], n: vals.filter((v) => v >= lo && v < edges[i + 1]).length }));
  const peak = Math.max(...bins.map((b) => b.n), 1);
  const liquid = S.markets.filter((c) => !c.stable_like && c.change_24h !== null && (c.volume_24h || 0) >= 250_000);
  const mover = (c) => `<div class="mover"><span><b>${esc(c.symbol)}</b> <span class="muted">${esc(c.name)}</span></span>
    <span class="mono"><span class="${cls(c.change_24h)}">${pctFmt(c.change_24h)}</span> · ${money(c.volume_24h)}</span></div>`;
  $("#distribution-panel").innerHTML = `
    <h3 class="sub">The shape of the day</h3>
    <p class="sub-dek">Distribution of 24h returns across ${vals.length} non-stable Solana tokens. A healthy rally is a hill on the right; today, judge for yourself.</p>
    <div class="hist">${bins.map((b) => `<span class="col" title="${b.lo}% to ${b.hi}%: ${b.n} tokens"><i style="height:${(b.n / peak) * 100}%;background:${b.hi <= 0 ? "linear-gradient(180deg,#ff6f5e,#8f3542)" : "linear-gradient(180deg,#35d0ba,#1d7f71)"}"></i></span>`).join("")}</div>
    <div class="hist-axis"><span>≤−20%</span><span>−14%</span><span>−8%</span><span>−2%</span><span>+4%</span><span>+10%</span><span>+16%</span><span>≥+20%</span></div>
    <div class="movers">
      <div><h4>Strongest liquid tokens · ≥$250k volume</h4>${[...liquid].sort((a, b) => b.change_24h - a.change_24h).slice(0, 5).map(mover).join("")}</div>
      <div><h4>Weakest liquid tokens</h4>${[...liquid].sort((a, b) => a.change_24h - b.change_24h).slice(0, 5).map(mover).join("")}</div>
    </div>
    <p class="fineprint" style="margin-top:14px">Data by CoinGecko API · Solana-ecosystem category, top ${S.meta.counts.markets} by market cap.</p>`;
}

/* ---------- funnel ---------- */

function renderFunnel() {
  $("#funnel-panel").innerHTML = `
    <h3 class="sub">New-pool funnel</h3>
    <p class="sub-dek">${S.funnel.sampled} newest pools · ${esc(S.funnel.window.oldest?.slice(0, 16).replace("T", " "))} → ${esc(S.funnel.window.newest?.slice(0, 16).replace("T", " "))} UTC · median reserve ${money(S.funnel.median_reserve)}</p>
    ${S.funnel.stages.map((x) => `
      <div class="funnel-stage"><div class="f-head"><span>${esc(x.label)}</span><b>${x.count} · ${x.share}%</b></div>
      <div class="funnel-bar"><i style="width:${Math.max(x.share, 1.5)}%"></i></div></div>`).join("")}
    <p class="fineprint">One snapshot of the birth ward, not cohort survival. Data by CoinGecko API · pools via GeckoTerminal.</p>`;
  const newborns = S.pools.filter((p) => p.tags.includes("new")).sort((a, b) => (a.age_hours ?? 9e9) - (b.age_hours ?? 9e9)).slice(0, 9);
  $("#newborn-panel").innerHTML = `
    <h3 class="sub">Fresh out of the water</h3>
    <p class="sub-dek">The youngest pools in the snapshot. Names are shown as reported; impersonators are common down here, which is exactly the point.</p>
    ${newborns.map((p) => `<div class="newborn">
      <span><b>${esc(p.name)}</b><br><span class="fineprint">${esc(p.dex_name)} · fragility ${p.fragility.score} · ${p.fragility.band}</span></span>
      <span class="mono">${p.age_hours !== null && p.age_hours < 1 ? Math.max(1, Math.round(p.age_hours * 60)) + " min old" : (p.age_hours?.toFixed(1) ?? "—") + "h old"}<br>${money(p.reserve_usd)} reserve · ${money(p.volume.h24)} vol</span>
    </div>`).join("")}`;
}

/* ---------- wallet lens ---------- */

async function rpc(method, params) {
  const res = await fetch(SOLANA_RPC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || method);
  return json.result;
}

function renderWallet() {
  $("#wallet-example-note").textContent = S.example_account.label + " Live read via public Solana RPC; holdings are priced only where this snapshot maps the mint.";
  $("#wallet-example").addEventListener("click", () => {
    $("#wallet-input").value = S.example_account.address;
    readWallet(S.example_account.address);
  });
  $("#wallet-form").addEventListener("submit", (e) => {
    e.preventDefault();
    readWallet($("#wallet-input").value.trim());
  });
}

async function readWallet(address) {
  const out = $("#wallet-result");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
    out.innerHTML = `<div class="notice"><b>That is not a Solana address.</b> Paste a public base58 address, 32–44 characters. Never paste a seed phrase or private key anywhere — including here.</div>`;
    return;
  }
  out.innerHTML = `<p class="muted mono" style="margin-top:20px">Reading ${esc(address.slice(0, 8))}… from public Solana RPC…</p>`;
  try {
    const [slot, balance, spl, t22] = await Promise.all([
      rpc("getSlot", []),
      rpc("getBalance", [address]),
      rpc("getTokenAccountsByOwner", [address, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]),
      rpc("getTokenAccountsByOwner", [address, { programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" }, { encoding: "jsonParsed" }]).catch(() => ({ value: [] })),
    ]);
    const accounts = [...(spl.value || []), ...(t22.value || [])].map((v) => {
      const info = v.account.data.parsed.info;
      return { mint: info.mint, amount: Number(info.tokenAmount.uiAmount || 0) };
    });
    showWallet(address, slot, balance.value, accounts, "public Solana RPC, just now");
  } catch (err) {
    if (address === S.example_account.address) {
      try {
        const c = await (await fetch("data/example-wallet.json")).json();
        showWallet(address, c.slot, c.lamports, c.accounts,
          `RPC refused this browser — labelled fallback read captured ${stamp(c.captured_at)}`);
        return;
      } catch { /* fall through to the notice */ }
    }
    out.innerHTML = `<div class="notice"><b>Public RPC did not answer.</b> ${esc(String(err).slice(0, 160))}<br>
      The snapshot side of Tidepool is unaffected. Try again in a moment, use the example account (it has a labelled fallback read), or point the app at your own RPC — see .env.example in the repo.</div>`;
  }
}

function showWallet(address, slot, lamports, accounts, sourceNote) {
  const out = $("#wallet-result");
  const solAmount = lamports / 1e9;
  const byMint = new Map();
  for (const a of accounts) byMint.set(a.mint, (byMint.get(a.mint) || 0) + a.amount);
  const holdings = [...byMint].map(([mint, amount]) => ({ mint, amount })).map((a) => {
    const known = S.token_index[a.mint];
    return {
      mint: a.mint, amount: a.amount,
      symbol: known?.symbol || null, name: known?.name || null,
      price: known?.price_usd ?? null,
      value: known?.price_usd ? a.amount * known.price_usd : null,
      pool: known?.deepest_pool || null,
    };
  }).filter((h) => h.amount > 0);
  const priced = holdings.filter((h) => h.value !== null).sort((a, b) => b.value - a.value);
  const unpriced = holdings.filter((h) => h.value === null);
  const tokenValue = priced.reduce((s, h) => s + h.value, 0);
  const fragileValue = priced.filter((h) => h.pool && h.pool.fragility >= 55).reduce((s, h) => s + h.value, 0);
  out.innerHTML = `
    <div class="wallet-stats">
      <div class="gauge"><div class="g-label">Live slot</div><div class="g-value" style="font-size:1.2rem">${slot.toLocaleString("en-US")}</div><div class="g-sub">${esc(sourceNote)}</div></div>
      <div class="gauge"><div class="g-label">SOL balance</div><div class="g-value">${solAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })}</div><div class="g-sub">≈ ${money(solAmount * S.sol.price)} at snapshot SOL</div></div>
      <div class="gauge"><div class="g-label">Priced tokens</div><div class="g-value">${money(tokenValue)}</div><div class="g-sub">${priced.length} mints mapped to snapshot pools</div></div>
      <div class="gauge"><div class="g-label">Behind thin doors</div><div class="g-value ${fragileValue ? "down" : "up"}">${tokenValue ? ((fragileValue / tokenValue) * 100).toFixed(1) : "0"}%</div><div class="g-sub">of priced value in Thin/Brittle pools</div></div>
      <div class="gauge"><div class="g-label">Unpriced</div><div class="g-value">${unpriced.length}</div><div class="g-sub">mints with no sampled pool — not assumed worthless</div></div>
    </div>
    ${priced.length ? `<table class="wallet-table"><thead><tr><th>Token</th><th>Amount</th><th>Snapshot price</th><th>Value</th><th>Deepest sampled pool</th><th>Exit</th></tr></thead>
    <tbody>${priced.slice(0, 12).map((h) => `<tr>
      <td><b>${esc(h.symbol || "?")}</b> <span class="muted">${esc(h.name || "")}</span><div class="pool-sub">${esc(h.mint.slice(0, 8))}…${esc(h.mint.slice(-4))}</div></td>
      <td>${h.amount.toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
      <td>$${Number(h.price).toPrecision(4)}</td><td><b>${money(h.value)}</b></td>
      <td>${h.pool ? `${esc(h.pool.name)}<br><span class="muted">${esc(h.pool.dex_name)} · ${money(h.pool.reserve_usd)}</span>` : "—"}</td>
      <td>${h.pool ? `<span class="band ${h.pool.band}">${h.pool.band} ${h.pool.fragility}</span>` : "—"}</td>
    </tr>`).join("")}</tbody></table>` : `<div class="notice"><b>No priced holdings mapped.</b> This account's mints do not appear in the ${S.meta.counts.pools}-pool snapshot sample. That is a coverage statement, not a valuation.</div>`}
    <p class="fineprint" style="margin-top:14px">Read-only: getSlot, getBalance, getTokenAccountsByOwner. Prices and fragility are from the ${esc(stamp(S.meta.snapshot_at))} snapshot, so values are indicative. Data by CoinGecko API · pools via GeckoTerminal · <a href="https://explorer.solana.com/address/${esc(address)}" target="_blank" rel="noreferrer">verify on Solana Explorer ↗</a></p>`;
}

/* ---------- media studio ---------- */

function download(name, content, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

function renderStudio() {
  const brief = makeBrief(S);
  const thread = makeThread(S).map((p, i) => `— Post ${i + 1} —\n${p}`).join("\n\n");
  const out = $("#studio-output");
  out.textContent = brief;
  let current = brief;
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
    current = t.dataset.tab === "brief" ? brief : thread;
    out.textContent = current;
  }));
  $("#copy-studio").addEventListener("click", async (e) => {
    await navigator.clipboard.writeText(current);
    e.target.textContent = "Copied ✓"; setTimeout(() => (e.target.textContent = "Copy"), 1600);
  });
  const day = S.meta.snapshot_at.slice(0, 10);
  const exportsMap = {
    brief: () => download(`tidepool-brief-${day}.md`, brief, "text/markdown"),
    thread: () => download(`tidepool-thread-${day}.txt`, thread),
    signals: () => download(`tidepool-signals-${day}.csv`, signalsCsv(S), "text/csv"),
    pools: () => download(`tidepool-pools-${day}.csv`, poolsCsv(S), "text/csv"),
    json: () => download(`tidepool-snapshot-${day}.json`, JSON.stringify(S, null, 2), "application/json"),
  };
  document.querySelectorAll("[data-export]").forEach((b) => b.addEventListener("click", () => exportsMap[b.dataset.export]()));
  $("#download-card").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = $("#share-card").toDataURL("image/png");
    a.download = `tidepool-card-${day}.png`; a.click();
  });
  document.fonts?.ready.then(drawCard);
  drawCard();
}

function wrap(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = text.split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    if (ctx.measureText(line ? line + " " + w : w).width > maxWidth && line) { lines.push(line); line = w; }
    else line = line ? line + " " + w : w;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) shown[maxLines - 1] = shown[maxLines - 1].replace(/\s+\S*$/, "") + "…";
  shown.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight));
  return y + shown.length * lineHeight;
}

function drawCard() {
  const c = $("#share-card"), ctx = c.getContext("2d");
  const b = S.breadth["24h"];
  const g = ctx.createLinearGradient(0, 0, 1200, 675);
  g.addColorStop(0, "#0c2730"); g.addColorStop(.6, "#081a20"); g.addColorStop(1, "#061318");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1200, 675);
  // tide lines
  for (const [yy, color, width, alpha] of [[636, "#35d0ba", 3, .55], [656, "#f2b04e", 2.4, .5]]) {
    ctx.beginPath(); ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = width;
    for (let x = 0; x <= 1200; x += 8) ctx.lineTo(x, yy + Math.sin(x / 90) * 13);
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  ctx.fillStyle = "#35d0ba"; ctx.font = "600 19px 'IBM Plex Mono', monospace";
  ctx.fillText("T I D E P O O L   S I G N A L   D E S K", 64, 76);
  ctx.fillStyle = "#6d8883"; ctx.font = "500 17px 'IBM Plex Mono', monospace";
  ctx.fillText(stamp(S.meta.snapshot_at).toUpperCase(), 64, 106);
  ctx.fillStyle = "#eaf3ef"; ctx.font = "800 50px Fraunces, Georgia, serif";
  let y = wrap(ctx, headline(S), 64, 172, 740, 58, 3);
  // big breadth number
  ctx.textAlign = "right";
  ctx.fillStyle = b.advancers_share >= 50 ? "#4ade80" : "#ff6f5e";
  ctx.font = "600 104px 'IBM Plex Mono', monospace";
  ctx.fillText(`${b.advancers_share}%`, 1136, 196);
  ctx.fillStyle = "#9db4ae"; ctx.font = "500 18px Inter, sans-serif";
  ctx.fillText("of Solana tokens", 1136, 230); ctx.fillText("advancing · 24h", 1136, 256);
  ctx.textAlign = "left";
  y = Math.max(y + 18, 308);
  for (const s of S.signals.slice(0, 3)) {
    ctx.fillStyle = s.tone === "alarm" ? "#ff6f5e" : s.tone === "heat" ? "#f2b04e" : "#35d0ba";
    ctx.font = "600 17px 'IBM Plex Mono', monospace";
    ctx.fillText(`${s.rank} · ${s.type.toUpperCase()} · ${s.score}/100`, 64, y);
    ctx.fillStyle = "#dbe8e3"; ctx.font = "600 24px Inter, sans-serif";
    y = wrap(ctx, s.title, 64, y + 30, 1072, 30, 2) + 12;
  }
  ctx.fillStyle = "#9db4ae"; ctx.font = "500 17px 'IBM Plex Mono', monospace";
  ctx.fillText(`SOL $${S.sol.price} (${S.sol.change_24h}% 24h) · ${S.meta.counts.pools} pools · ${money(S.meta.totals.sampled_reserve_usd)} sampled reserve`, 64, 600);
  ctx.fillStyle = "#6d8883";
  ctx.fillText("Data by CoinGecko API · pools via GeckoTerminal · not financial advice", 64, 624);
}

/* ---------- method ---------- */

function renderMethod() {
  const ok = S.meta.sources.filter((s) => s.status === 200);
  $("#method-grid").innerHTML = `
    <article class="method-card"><h3>CoinGecko, at work</h3>
      <p>Market layer from the keyless CoinGecko API: <code>/coins/markets</code> for the Solana-ecosystem universe with 1h/24h/7d/30d moves and sparklines, <code>/coins/categories</code> for narrative rotation, <code>/search/trending</code> and <code>/global</code> for context. Breadth, medians and distributions are computed here, not copied from a chart.</p></article>
    <article class="method-card"><h3>GeckoTerminal pools</h3>
      <p>On-chain layer: top, trending, new and highest-volume Solana pools plus Orca, Raydium, Raydium CLMM and Meteora samples — ${S.meta.counts.pools} unique pools, ${S.meta.counts.tokens_mapped} mints. The keyless API sorts only by volume or transactions, so depth is sampled per DEX and labelled a sample.</p></article>
    <article class="method-card"><h3>Solana, read-only</h3>
      <p>Wallet Lens calls <code>getSlot</code>, <code>getBalance</code> and <code>getTokenAccountsByOwner</code> on public Solana RPC, then joins mints to snapshot pools. No wallet connection, no signing, no transaction has ever been sent by this app.</p></article>
    <article class="method-card"><h3>Scores with caps</h3>
      <ul><li>Reserve: log scale, $1k → $5M, 30 pts</li><li>Turnover stress: capped at 20×, 25 pts</li>
      <li>Age: 1 → 180 days, 15 pts</li><li>Trader breadth: 20 → 5,000, 15 pts</li>
      <li>Whiplash: capped at 200%/24h, 15 pts</li></ul>
      <p>One absurd memecoin cannot buy the board.</p></article>
    <article class="method-card"><h3>Snapshot-first engineering</h3>
      <p>${ok.length} polite keyless calls, 15 seconds apart per host, zero retries, host abandoned on 429. The processed snapshot ships in the repo, so the demo survives rate limits, dead wifi and judging-day traffic. Re-run <code>npm run snapshot:fetch</code> to refresh.</p></article>
    <article class="method-card"><h3>Honest edges</h3>
      <ul>${S.meta.caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></article>`;
}

boot().catch((err) => {
  document.querySelector("main").innerHTML = `<p class="loading">Snapshot failed to load (${esc(String(err))}).<br>Serve the repo over HTTP — <span class="mono">npm start</span> — rather than opening the file directly.</p>`;
});
