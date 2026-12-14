#!/usr/bin/env node
/**
 * Tidepool Signal Desk — snapshot builder.
 *
 * Turns the raw, keyless CoinGecko + GeckoTerminal responses in data/raw/
 * into one self-contained data/snapshot.json that the static app renders
 * with no API key and no network at all.
 *
 * Every number the UI shows is derived here, in the open, from that raw
 * snapshot: ecosystem breadth, pool fragility components, DEX
 * concentration, the new-pool funnel, narrative rotation, and a ranked
 * signal queue where each signal carries its own evidence.
 *
 * Scoring philosophy (also shown in the app's Methodology panel):
 *  - components are capped, so one absurd memecoin cannot buy the board;
 *  - reserve and turnover use log scales, because liquidity is log-normal;
 *  - "fragile" describes market structure at snapshot time. It is never a
 *    safety verdict, a scam label, or financial advice.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const raw = async (name) => JSON.parse(await readFile(join(ROOT, "data", "raw", `${name}.json`), "utf8"));
const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 2) => (v === null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};
const pct = (a, q) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[clamp(Math.floor(q * s.length), 0, s.length - 1)] : null;
};
/** Log-scale ramp: value<=lo → 0, value>=hi → max (or inverted). */
function logRamp(value, lo, hi, max, invert = false) {
  if (value === null || !Number.isFinite(value)) return max * 0.5;
  if (value <= 0) return invert ? max : 0;
  const t = clamp((Math.log10(value) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)), 0, 1);
  return round((invert ? 1 - t : t) * max, 1);
}

const turn = (v) => v === null ? "—" : v > 10000 ? "over 10,000×" : v > 100 ? `${Math.round(v).toLocaleString("en-US")}×` : `${v.toFixed(2)}×`;
const manifest = await raw("manifest");
const marketsRaw = await raw("cg-markets-solana");
const categoriesRaw = await raw("cg-categories");
const trendingRaw = await raw("cg-trending");
const globalRaw = await raw("cg-global");
const dexesRaw = await raw("gt-dexes");

const snapshotAt = manifest.finished_at;
const NOW = new Date(snapshotAt).getTime();

/* ---------------- CoinGecko market layer ---------------- */

// Stablecoins and tokenised cash would flatten every breadth statistic, so
// the breadth universe excludes them by curated id patterns. They stay in
// the token table; they just do not vote on market direction.
const STABLE_LIKE = /(^|-)usd|tether|(^|-)dai($|-)|eurc|buidl|ustb|usyc|ousg|jaaa|pax-gold|syrup|usdy|onyc|wylds|prime$|cash|treasury|money-market|government|securities-fund|aaa-clo/;
const downsample = (a, n = 42) =>
  !a?.length ? [] : a.filter((_, i) => i % Math.ceil(a.length / n) === 0).map((v) => Number(v));

const markets = marketsRaw.map((c) => ({
  id: c.id,
  symbol: c.symbol?.toUpperCase(),
  name: c.name,
  image: c.image,
  rank: c.market_cap_rank,
  price: num(c.current_price),
  market_cap: num(c.market_cap),
  fdv: num(c.fully_diluted_valuation),
  volume_24h: num(c.total_volume),
  change_1h: round(num(c.price_change_percentage_1h_in_currency)),
  change_24h: round(num(c.price_change_percentage_24h_in_currency)),
  change_7d: round(num(c.price_change_percentage_7d_in_currency)),
  change_30d: round(num(c.price_change_percentage_30d_in_currency)),
  ath_change: round(num(c.ath_change_percentage), 1),
  stable_like: STABLE_LIKE.test(c.id),
  sparkline_7d: downsample(c.sparkline_in_7d?.price),
}));

const universe = markets.filter((c) => !c.stable_like);
function breadthFor(key) {
  const rows = universe.filter((c) => c[key] !== null);
  const vals = rows.map((c) => c[key]);
  const up = vals.filter((v) => v > 0.1).length;
  const down = vals.filter((v) => v < -0.1).length;
  const mcap = rows.reduce((s, c) => s + (c.market_cap || 0), 0);
  return {
    tokens: rows.length,
    up,
    down,
    flat: rows.length - up - down,
    advancers_share: round((up / rows.length) * 100, 1),
    median: round(median(vals)),
    p25: round(pct(vals, 0.25)),
    p75: round(pct(vals, 0.75)),
    // Market-cap-weighted move, capped per token at ±100% so one microcap
    // rocket cannot impersonate the whole ecosystem.
    mcap_weighted: round(rows.reduce((s, c) => s + (c.market_cap || 0) * clamp(c[key], -100, 100), 0) / mcap),
    best: [...rows].sort((a, b) => b[key] - a[key]).slice(0, 5).map((c) => ({ symbol: c.symbol, name: c.name, change: c[key], volume_24h: c.volume_24h })),
    worst: [...rows].sort((a, b) => a[key] - b[key]).slice(0, 5).map((c) => ({ symbol: c.symbol, name: c.name, change: c[key], volume_24h: c.volume_24h })),
  };
}
const breadth = { "1h": breadthFor("change_1h"), "24h": breadthFor("change_24h"), "7d": breadthFor("change_7d") };
const sol = markets.find((c) => c.id === "solana");

/* Narrative rotation. These are global CoinGecko categories, shown as the
   weather system Solana is trading inside — the UI says so explicitly. */
const NARRATIVES = [
  ["artificial-intelligence", "AI"],
  ["ai-agents", "AI Agents"],
  ["depin", "DePIN"],
  ["payment-solutions", "Payments"],
  ["real-world-assets-rwa", "RWA"],
  ["decentralized-finance-defi", "DeFi"],
  ["solana-meme-coins", "Solana Meme"],
  ["gaming", "Gaming"],
  ["liquid-staking", "Liquid Staking"],
  ["infrastructure", "Infrastructure"],
];
const narratives = NARRATIVES.map(([id, label]) => {
  const c = categoriesRaw.find((x) => x.id === id);
  return c && {
    id, label,
    market_cap: num(c.market_cap),
    volume_24h: num(c.volume_24h),
    change_24h: round(num(c.market_cap_change_24h)),
    turnover: c.market_cap ? round((num(c.volume_24h) / num(c.market_cap)) * 100, 2) : null,
    top_coins: c.top_3_coins_id || [],
    updated_at: c.updated_at,
  };
}).filter(Boolean).sort((a, b) => b.change_24h - a.change_24h);

/* ---------------- GeckoTerminal pool layer ---------------- */

const POOL_FILES = [
  ["gt-pools-1", "top"], ["gt-pools-2", "top"], ["gt-pools-3", "top"],
  ["gt-trending-pools", "trending"],
  ["gt-new-pools-1", "new"], ["gt-new-pools-2", "new"],
  ["gt-volume-pools-1", "volume"],
  ["gt-dex-orca", "dex-sample"], ["gt-dex-raydium-clmm", "dex-sample"],
  ["gt-dex-meteora", "dex-sample"], ["gt-dex-raydium", "dex-sample"],
];
const dexNames = Object.fromEntries(dexesRaw.data.map((d) => [d.id, d.attributes.name]));
const poolMap = new Map();
const tokenMap = new Map();

for (const [file, tag] of POOL_FILES) {
  let doc;
  try { doc = await raw(file); } catch { continue; }
  const included = new Map((doc.included || []).map((x) => [x.id, x]));
  for (const x of doc.included || []) {
    if (x.type !== "token") continue;
    const a = x.attributes;
    if (!tokenMap.has(a.address)) {
      tokenMap.set(a.address, {
        mint: a.address, symbol: a.symbol, name: a.name, decimals: a.decimals,
        image: a.image_url, coingecko_id: a.coingecko_coin_id || null,
      });
    }
  }
  for (const p of doc.data) {
    const a = p.attributes;
    const baseId = p.relationships?.base_token?.data?.id;
    const quoteId = p.relationships?.quote_token?.data?.id;
    const base = included.get(baseId)?.attributes;
    const quote = included.get(quoteId)?.attributes;
    const dex = p.relationships?.dex?.data?.id || "unknown";
    const prev = poolMap.get(a.address);
    const tx = a.transactions?.h24 || {};
    poolMap.set(a.address, {
      address: a.address,
      name: a.name,
      dex, dex_name: dexNames[dex] || dex,
      created_at: a.pool_created_at,
      age_hours: a.pool_created_at ? round((NOW - new Date(a.pool_created_at).getTime()) / 3.6e6, 1) : null,
      base: base ? { mint: base.address, symbol: base.symbol, name: base.name, coingecko_id: base.coingecko_coin_id || null, image: base.image_url } : null,
      quote: quote ? { mint: quote.address, symbol: quote.symbol, name: quote.name, coingecko_id: quote.coingecko_coin_id || null } : null,
      base_price_usd: num(a.base_token_price_usd),
      quote_price_usd: num(a.quote_token_price_usd),
      reserve_usd: num(a.reserve_in_usd) ?? 0,
      fdv_usd: num(a.fdv_usd),
      market_cap_usd: num(a.market_cap_usd),
      volume: Object.fromEntries(Object.entries(a.volume_usd || {}).map(([k, v]) => [k, num(v)])),
      price_change: Object.fromEntries(Object.entries(a.price_change_percentage || {}).map(([k, v]) => [k, num(v)])),
      tx_24h: { buys: tx.buys ?? null, sells: tx.sells ?? null, buyers: tx.buyers ?? null, sellers: tx.sellers ?? null, traders: tx.unique_traders ?? null },
      tx_1h: { buys: a.transactions?.h1?.buys ?? null, sells: a.transactions?.h1?.sells ?? null, traders: a.transactions?.h1?.unique_traders ?? null },
      tags: [...new Set([...(prev?.tags || []), tag])],
    });
  }
}

function fragility(p) {
  const turnover = p.reserve_usd > 0 ? (p.volume.h24 || 0) / p.reserve_usd : null;
  const components = [
    {
      key: "reserve", label: "Reserve depth", max: 30,
      points: p.reserve_usd <= 0 ? 30 : logRamp(p.reserve_usd, 1_000, 5_000_000, 30, true),
      detail: p.reserve_usd <= 0 ? "Reserve reported as $0 at snapshot" : `$${Math.round(p.reserve_usd).toLocaleString("en-US")} reserve (log scale, $1k→$5M)`,
    },
    {
      key: "turnover", label: "Turnover stress", max: 25,
      points: turnover === null ? 25 : logRamp(turnover, 0.25, 20, 25),
      detail: turnover === null ? "24h volume with no reported reserve" : `${turn(turnover)} reserve traded in 24h (score capped at 20×)`,
    },
    {
      key: "age", label: "Pool age", max: 15,
      points: p.age_hours === null ? 8 : logRamp(p.age_hours, 24, 24 * 180, 15, true),
      detail: p.age_hours === null ? "Creation time unavailable" : p.age_hours < 48 ? `${p.age_hours.toFixed(1)} hours old` : `${(p.age_hours / 24).toFixed(0)} days old`,
    },
    {
      key: "traders", label: "Trader breadth", max: 15,
      points: p.tx_24h.traders === null ? 8 : logRamp(p.tx_24h.traders, 20, 5_000, 15, true),
      detail: p.tx_24h.traders === null ? "Trader count unavailable" : `${p.tx_24h.traders.toLocaleString("en-US")} unique traders in 24h`,
    },
    {
      key: "whiplash", label: "Price whiplash", max: 15,
      points: round(clamp(Math.abs(p.price_change.h24 || 0) / 200, 0, 1) * 10 + clamp(Math.abs(p.price_change.h1 || 0) / 40, 0, 1) * 5, 1),
      detail: `${(p.price_change.h24 ?? 0).toFixed(1)}% in 24h, ${(p.price_change.h1 ?? 0).toFixed(1)}% in the last hour (both capped)`,
    },
  ];
  const score = round(components.reduce((s, c) => s + c.points, 0), 0);
  return {
    score,
    band: score >= 75 ? "Brittle" : score >= 55 ? "Thin" : score >= 35 ? "Working" : "Deep",
    turnover_24h: turnover === null ? null : round(turnover, 2),
    components,
  };
}

/* Reserve sanity guard: a pool cannot credibly hold many times its base
   token's fully diluted value — when GeckoTerminal reports that (a stale
   or manipulated quote price), the reserve figure is an upstream pricing
   anomaly, not depth. Flag it, keep the pool visible, but exclude its
   reserve from totals, DEX geography, deepest-pool and funded signals.
   Observed 14 Dec 2026: PUNCH / STONK reported $66.55M reserve against
   $268k FDV (248x); every other sampled pool was under 2x. */
const reserveAnomaly = (p) => p.fdv_usd > 0 && p.reserve_usd > 20 * p.fdv_usd;
const pools = [...poolMap.values()].map((p) => ({ ...p, reserve_anomaly: reserveAnomaly(p), fragility: fragility(p) }))
  .sort((a, b) => (b.volume.h24 || 0) - (a.volume.h24 || 0));
const sanePools = pools.filter((p) => !p.reserve_anomaly);

/* DEX weather, sampled pools only — labelled as a sample everywhere. */
const dexAgg = new Map();
for (const p of pools) {
  const d = dexAgg.get(p.dex) || { dex: p.dex, name: p.dex_name, pools: 0, reserve_usd: 0, volume_24h: 0, traders_24h: 0, fragile: 0 };
  d.pools += 1; d.reserve_usd += p.reserve_anomaly ? 0 : p.reserve_usd; d.volume_24h += p.volume.h24 || 0;
  d.traders_24h += p.tx_24h.traders || 0; if (p.fragility.score >= 55) d.fragile += 1;
  dexAgg.set(p.dex, d);
}
const totalReserve = sanePools.reduce((s, p) => s + p.reserve_usd, 0);
const totalVolume = pools.reduce((s, p) => s + (p.volume.h24 || 0), 0);
const dexes = [...dexAgg.values()].map((d) => ({
  ...d,
  reserve_share: round((d.reserve_usd / totalReserve) * 100, 1),
  volume_share: round((d.volume_24h / totalVolume) * 100, 1),
  churn: d.reserve_usd ? round(d.volume_24h / d.reserve_usd, 2) : null,
})).sort((a, b) => b.reserve_usd - a.reserve_usd);

/* New-pool funnel: the newest pools GeckoTerminal returned, staged by
   whether any real market has formed yet. A snapshot, not survival data. */
const newPools = pools.filter((p) => p.tags.includes("new"));
const funnel = {
  sampled: newPools.length,
  window: newPools.length ? {
    newest: newPools.map((p) => p.created_at).sort().at(-1),
    oldest: newPools.map((p) => p.created_at).sort()[0],
  } : null,
  median_reserve: round(median(newPools.map((p) => p.reserve_usd)), 0),
  stages: [
    ["New pools sampled", newPools.length],
    ["Any 24h volume", newPools.filter((p) => (p.volume.h24 || 0) > 0).length],
    ["Volume ≥ $1,000", newPools.filter((p) => (p.volume.h24 || 0) >= 1_000).length],
    ["Reserve ≥ $1,000", newPools.filter((p) => p.reserve_usd >= 1_000).length],
    ["Reserve ≥ $2,500", newPools.filter((p) => p.reserve_usd >= 2_500).length],
    ["50+ unique traders", newPools.filter((p) => (p.tx_24h.traders || 0) >= 50).length],
  ].map(([label, count]) => ({ label, count, share: newPools.length ? round((count / newPools.length) * 100, 0) : 0 })),
};

/* Token index for Wallet Lens: mint → best-known price and the deepest
   sampled pool that trades it. Mint is the key, never the symbol. */
for (const p of sanePools) {
  for (const [side, price] of [[p.base, p.base_price_usd], [p.quote, p.quote_price_usd]]) {
    if (!side?.mint) continue;
    const t = tokenMap.get(side.mint) || { mint: side.mint, symbol: side.symbol, name: side.name, coingecko_id: side.coingecko_id };
    if (!t.deepest_pool || p.reserve_usd > t.deepest_pool.reserve_usd) {
      t.price_usd = price;
      t.deepest_pool = { address: p.address, name: p.name, dex_name: p.dex_name, reserve_usd: p.reserve_usd, fragility: p.fragility.score, band: p.fragility.band };
    }
    tokenMap.set(side.mint, t);
  }
}

/* ---------------- Signal queue ---------------- */

const money = (v) => v === null ? "—" : v > 0 && v < 0.01 ? "<$0.01" : v > 0 && v < 1 ? `$${v.toFixed(2)}` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : Math.abs(v) >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(0)}`;
const poolLinks = (p) => [
  { label: "GeckoTerminal pool", url: `https://www.geckoterminal.com/solana/pools/${p.address}` },
  { label: "Solana Explorer", url: `https://explorer.solana.com/address/${p.address}` },
  ...(p.base?.coingecko_id ? [{ label: "CoinGecko token", url: `https://www.coingecko.com/en/coins/${p.base.coingecko_id}` }] : []),
];
const signals = [];
const add = (s) => signals.push({ id: `sig-${signals.length + 1}`, ...s, score: round(s.components.reduce((a, c) => a + c.points, 0), 0) });
const comp = (magnitude, relevance, evidence, novelty) => [
  { label: "Magnitude", points: round(clamp(magnitude, 0, 40), 1), max: 40 },
  { label: "Market relevance", points: round(clamp(relevance, 0, 30), 1), max: 30 },
  { label: "Evidence completeness", points: round(clamp(evidence, 0, 15), 1), max: 15 },
  { label: "Novelty", points: round(clamp(novelty, 0, 15), 1), max: 15 },
];

// 1. Liquidity that vanished under heavy volume.
for (const p of pools.filter((p) => p.reserve_usd < 1_000 && (p.volume.h24 || 0) > 1_000_000).slice(0, 2)) {
  add({
    type: "Vanishing liquidity", tone: "alarm", pool: p.address,
    title: `${p.name} on ${p.dex_name} traded ${money(p.volume.h24)} in 24h. The pool now reports ${money(p.reserve_usd)} of reserve.`,
    summary: `On ${p.dex_name}, ${p.tx_24h.traders?.toLocaleString("en-US") ?? "an unreported number of"} unique traders pushed ${money(p.volume.h24)} through this pool in a day, yet at snapshot time its reported reserve is ${money(p.reserve_usd)}. Whatever the story — drained, migrated, or a reporting gap — the exit door shown by the data is effectively shut.`,
    components: comp(18 + logRamp(p.volume.h24, 1e6, 5e7, 22), 14 + logRamp(p.volume.h24, 1e6, 5e7, 14), 12, 14),
    evidence: [
      ["24h volume", money(p.volume.h24)], ["Reserve at snapshot", money(p.reserve_usd)],
      ["Unique traders 24h", p.tx_24h.traders?.toLocaleString("en-US") ?? "—"],
      ["Buys / sells 24h", `${p.tx_24h.buys ?? "—"} / ${p.tx_24h.sells ?? "—"}`],
      ["Price change 24h", `${(p.price_change.h24 ?? 0).toFixed(1)}%`],
      ["Pool age", p.age_hours < 48 ? `${p.age_hours.toFixed(1)}h` : `${(p.age_hours / 24).toFixed(0)}d`],
      ["Fragility", `${p.fragility.score}/100 · ${p.fragility.band}`],
    ],
    links: poolLinks(p),
  });
}

// 2. Extreme turnover where a real reserve still exists.
for (const p of pools.filter((p) => p.reserve_usd >= 25_000 && p.fragility.turnover_24h >= 8)
  .sort((a, b) => b.fragility.turnover_24h - a.fragility.turnover_24h).slice(0, 3)) {
  add({
    type: "Turnover stress", tone: "heat", pool: p.address,
    title: `${p.name} on ${p.dex_name} turned its entire reserve over ${p.fragility.turnover_24h.toFixed(1)} times in 24 hours.`,
    summary: `${money(p.volume.h24)} of volume against ${money(p.reserve_usd)} of reserve on ${p.dex_name}. That is not depth absorbing flow; that is the same shallow water being stirred all day. Price moved ${(p.price_change.h24 ?? 0).toFixed(1)}% over the same window.`,
    components: comp(14 + logRamp(p.fragility.turnover_24h, 8, 200, 24), 10 + logRamp(p.volume.h24, 2.5e5, 5e7, 16), 14, 11),
    evidence: [
      ["Turnover 24h", `${p.fragility.turnover_24h.toFixed(2)}× reserve`], ["24h volume", money(p.volume.h24)],
      ["Reserve", money(p.reserve_usd)], ["Unique traders 24h", p.tx_24h.traders?.toLocaleString("en-US") ?? "—"],
      ["Price 1h / 24h", `${(p.price_change.h1 ?? 0).toFixed(1)}% / ${(p.price_change.h24 ?? 0).toFixed(1)}%`],
      ["Fragility", `${p.fragility.score}/100 · ${p.fragility.band}`],
    ],
    links: poolLinks(p),
  });
}

// 3. Breadth versus SOL itself.
{
  const b = breadth["24h"];
  const gap = round((sol?.change_24h ?? 0) - (b.median ?? 0));
  add({
    type: "Breadth check", tone: b.advancers_share >= 50 ? "calm" : "heat",
    title: `Only ${b.advancers_share}% of Solana tokens rose in 24h — the median token did ${b.median}%, SOL did ${sol?.change_24h}%.`,
    summary: `Across ${b.tokens} non-stable Solana-ecosystem tokens on CoinGecko, ${b.up} advanced and ${b.down} fell. The market-cap-weighted move was ${b.mcap_weighted}%, so the headline index and the typical token are telling ${Math.abs(gap) < 1 ? "roughly the same story" : "two different stories"} today. Breadth is the difference between a rally and a few large tokens leaning on the scale.`,
    components: comp(12 + clamp(Math.abs(50 - b.advancers_share), 0, 40) * 0.6, 28, 15, 10),
    evidence: [
      ["Universe", `${b.tokens} non-stable Solana tokens`], ["Advancers / decliners", `${b.up} / ${b.down}`],
      ["Median 24h", `${b.median}%`], ["Interquartile range", `${b.p25}% to ${b.p75}%`],
      ["Mcap-weighted 24h", `${b.mcap_weighted}%`], ["SOL 24h", `${sol?.change_24h}%`],
      ["7d advancers", `${breadth["7d"].advancers_share}%`],
    ],
    links: [{ label: "CoinGecko Solana ecosystem", url: "https://www.coingecko.com/en/categories/solana-ecosystem" }],
  });
}

// 4. Where the sampled reserves actually sit.
{
  const top = dexes[0], churn = [...dexes].filter((d) => d.churn).sort((a, b) => b.churn - a.churn)[0];
  add({
    type: "Liquidity geography", tone: "calm",
    title: `${top.name} holds ${top.reserve_share}% of sampled Solana DEX reserve; ${churn.name} churns hardest at ${churn.churn}× a day.`,
    summary: `In a ${pools.length}-pool sample worth ${money(totalReserve)} of reserve and ${money(totalVolume)} of 24h volume, depth and activity live in different places. ${top.name} is the reservoir. ${churn.name} is the rapids: ${money(churn.volume_24h)} traded over ${money(churn.reserve_usd)} of reserve. Sample, not census — the method is in the README.`,
    components: comp(16 + clamp(top.reserve_share, 0, 60) * 0.3, 26, 12, 12),
    evidence: dexes.slice(0, 5).map((d) => [d.name, `${money(d.reserve_usd)} reserve · ${d.reserve_share}% · ${d.churn ?? "—"}× churn`]),
    links: [{ label: "GeckoTerminal Solana", url: "https://www.geckoterminal.com/solana/pools" }],
  });
}

// 5. Narrative rotation.
{
  const best = narratives[0], worst = narratives.at(-1);
  add({
    type: "Narrative rotation", tone: "heat",
    title: `${best.label} is weathering the day best (${best.change_24h}%); ${worst.label} is the cold front (${worst.change_24h}%).`,
    summary: `Global CoinGecko categories, read as the weather Solana trades inside: a ${(best.change_24h - worst.change_24h).toFixed(1)}-point spread between the strongest and weakest narrative in 24h. Solana Meme itself sits at ${narratives.find((n) => n.id === "solana-meme-coins")?.change_24h}%. Rotation this wide usually means attention, not money, is doing the moving.`,
    components: comp(10 + clamp(best.change_24h - worst.change_24h, 0, 12) * 2, 22, 13, 12),
    evidence: narratives.map((n) => [n.label, `${n.change_24h}% · ${money(n.volume_24h)} volume · ${n.turnover}% turnover`]),
    links: [{ label: "CoinGecko categories", url: "https://www.coingecko.com/en/categories" }],
  });
}

// 6. The new-pool funnel.
{
  const s = funnel.stages;
  add({
    type: "Birth rate", tone: "calm",
    title: `${s[0].count} brand-new Solana pools sampled; median reserve ${money(funnel.median_reserve)}, only ${s.at(-1).count} drew 50+ traders.`,
    summary: `The newest pools GeckoTerminal returned are mostly puddles: ${s[3].count} of ${s[0].count} hold at least $1,000 of reserve and ${s[4].count} clear $2,500. This is a snapshot of the birth ward, not a survival study — but it prices how thin the long tail starts.`,
    components: comp(18, 20, 13, 14),
    evidence: s.map((x) => [x.label, `${x.count} · ${x.share}%`]),
    links: [{ label: "GeckoTerminal new pools", url: "https://www.geckoterminal.com/solana/pools?sort=pool_created_at" }],
  });
}

// 7. Young pool that actually caught liquidity.
for (const p of sanePools.filter((p) => p.age_hours !== null && p.age_hours < 24 * 7 && p.reserve_usd >= 100_000)
  .sort((a, b) => b.reserve_usd - a.reserve_usd).slice(0, 2)) {
  add({
    type: "New and funded", tone: "calm", pool: p.address,
    title: `${p.name} is ${p.age_hours < 48 ? `${p.age_hours.toFixed(0)} hours` : `${(p.age_hours / 24).toFixed(1)} days`} old and already holds ${money(p.reserve_usd)}.`,
    summary: `Most new Solana pools start as puddles. This ${p.dex_name} pool attracted ${money(p.reserve_usd)} of reserve and ${money(p.volume.h24)} of 24h volume with ${p.tx_24h.traders?.toLocaleString("en-US") ?? "—"} unique traders. Young is still fragile — fragility ${p.fragility.score}/100 — but somebody showed up with real water.`,
    components: comp(12 + logRamp(p.reserve_usd, 1e5, 5e6, 20), 12 + logRamp(p.volume.h24 || 1, 1e5, 2e7, 14), 14, 13),
    evidence: [
      ["Reserve", money(p.reserve_usd)], ["24h volume", money(p.volume.h24)],
      ["Age", p.age_hours < 48 ? `${p.age_hours.toFixed(1)}h` : `${(p.age_hours / 24).toFixed(1)}d`],
      ["Unique traders 24h", p.tx_24h.traders?.toLocaleString("en-US") ?? "—"],
      ["Price 24h", `${(p.price_change.h24 ?? 0).toFixed(1)}%`], ["Fragility", `${p.fragility.score}/100 · ${p.fragility.band}`],
    ],
    links: poolLinks(p),
  });
}

// 8. Whiplash: big 6h move reversing in the last hour.
for (const p of pools.filter((p) => p.reserve_usd >= 50_000 && Math.abs(p.price_change.h6 || 0) >= 40 && Math.sign(p.price_change.h1 || 0) === -Math.sign(p.price_change.h6 || 0) && Math.abs(p.price_change.h1 || 0) >= 8)
  .sort((a, b) => Math.abs(b.price_change.h6) - Math.abs(a.price_change.h6)).slice(0, 2)) {
  add({
    type: "Whiplash", tone: "alarm", pool: p.address,
    title: `${p.name} moved ${(p.price_change.h6).toFixed(0)}% in six hours, then ${(p.price_change.h1).toFixed(0)}% the other way in one.`,
    summary: `A ${money(p.reserve_usd)} pool on ${p.dex_name} with ${money(p.volume.h24)} of daily volume is repricing faster than its depth can justify. Reversals like this are where screenshots lie and evidence drawers earn their keep.`,
    components: comp(14 + clamp(Math.abs(p.price_change.h6) / 10, 0, 20), 10 + logRamp(p.volume.h24 || 1, 1e5, 2e7, 14), 14, 12),
    evidence: [
      ["Price 1h / 6h / 24h", `${(p.price_change.h1 ?? 0).toFixed(1)}% / ${(p.price_change.h6 ?? 0).toFixed(1)}% / ${(p.price_change.h24 ?? 0).toFixed(1)}%`],
      ["Reserve", money(p.reserve_usd)], ["24h volume", money(p.volume.h24)],
      ["Turnover", `${p.fragility.turnover_24h}×`], ["Fragility", `${p.fragility.score}/100 · ${p.fragility.band}`],
    ],
    links: poolLinks(p),
  });
}

signals.sort((a, b) => b.score - a.score);
signals.forEach((s, i) => { s.rank = i + 1; });

const deepest = [...sanePools].sort((a, b) => b.reserve_usd - a.reserve_usd)[0];

const snapshot = {
  meta: {
    product: "Tidepool Signal Desk",
    snapshot_started_at: manifest.started_at,
    snapshot_at: snapshotAt,
    keyless: manifest.keyless,
    attribution: "Data by CoinGecko API · Pool data via GeckoTerminal · Wallet reads via public Solana RPC",
    counts: {
      markets: markets.length, breadth_universe: universe.length,
      pools: pools.length, new_pools: newPools.length,
      dexes_sampled: dexes.length, tokens_mapped: tokenMap.size, signals: signals.length,
    },
    totals: { sampled_reserve_usd: round(totalReserve, 0), sampled_volume_24h: round(totalVolume, 0) },
    sources: manifest.calls.map((c) => ({ name: c.name, host: c.host, url: c.url, at: c.at || null, status: c.status, rows: c.rows ?? null })),
    caveats: [
      "Pool set is a structured sample (top, trending, new, highest-volume, and four major DEXes), not a census of every Solana pool.",
      "The keyless GeckoTerminal API sorts pools only by 24h volume or transaction count, so depth was sampled per DEX.",
      "Narrative categories are global CoinGecko categories; Solana breadth is computed separately from the Solana-ecosystem token set.",
      "Fragility describes market structure at snapshot time. It is not a safety rating and not financial advice.",
      "Reserve sanity guard: pools reporting reserve above 20x their base token FDV are flagged as upstream pricing anomalies and excluded from reserve totals, DEX shares and deepest-pool picks (their volume still counts).",
    ],
  },
  global: {
    total_market_cap_usd: globalRaw.data?.total_market_cap?.usd ?? null,
    total_volume_usd: globalRaw.data?.total_volume?.usd ?? null,
    market_cap_change_24h: round(globalRaw.data?.market_cap_change_percentage_24h_usd),
    sol_dominance: round(globalRaw.data?.market_cap_percentage?.sol),
    active_cryptocurrencies: globalRaw.data?.active_cryptocurrencies ?? null,
  },
  sol,
  breadth,
  narratives,
  markets,
  pools,
  dexes,
  funnel,
  signals,
  trending_coins: (trendingRaw.coins || []).slice(0, 10).map((c) => ({
    id: c.item.id, symbol: c.item.symbol, name: c.item.name, rank: c.item.market_cap_rank,
    in_solana_universe: markets.some((m) => m.id === c.item.id),
  })),
  token_index: Object.fromEntries(tokenMap),
  example_account: {
    address: deepest.address,
    label: `Example public account — ${deepest.name} on ${deepest.dex_name}, the deepest pool in this snapshot. Not a personal wallet.`,
  },
};

await writeFile(join(ROOT, "data", "snapshot.json"), JSON.stringify(snapshot));
console.log(`snapshot.json: ${markets.length} markets, ${pools.length} pools, ${dexes.length} DEXes, ${signals.length} signals, ${tokenMap.size} mints mapped`);
console.log(signals.map((s) => `${s.rank}. [${s.score}] ${s.type}: ${s.title}`).join("\n"));
