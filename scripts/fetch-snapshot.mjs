#!/usr/bin/env node
/**
 * Tidepool Signal Desk — snapshot fetcher.
 *
 * Pulls one polite, keyless snapshot from the public CoinGecko and
 * GeckoTerminal APIs and caches the raw responses in data/raw/.
 *
 * Rate-limit etiquette (keyless tier is roughly 5 calls/min/IP per host):
 *   - calls to the same host are spaced 15 seconds apart;
 *   - there are no retries at all;
 *   - if a host answers 429, we stop calling that host immediately and
 *     keep whatever we already have, recording the gap in the manifest.
 *
 * No API key is required or read. If you have a CoinGecko Demo key you may
 * export COINGECKO_DEMO_KEY and it will be sent as a header (never logged,
 * never written to disk), but the bundled demo snapshot was produced
 * without one.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data", "raw");
const GAP_MS = 15_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CG = "https://api.coingecko.com/api/v3";
const GT = "https://api.geckoterminal.com/api/v2";
const INCLUDE = "include=base_token,quote_token,dex";

const PLAN = [
  // --- CoinGecko (market / ecosystem layer) ---
  { host: "coingecko", name: "cg-categories-list", url: `${CG}/coins/categories/list` },
  {
    host: "coingecko",
    name: "cg-markets-solana",
    url:
      `${CG}/coins/markets?vs_currency=usd&category=solana-ecosystem` +
      `&order=market_cap_desc&per_page=250&page=1&sparkline=true` +
      `&price_change_percentage=1h,24h,7d,30d`,
  },
  { host: "coingecko", name: "cg-categories", url: `${CG}/coins/categories` },
  { host: "coingecko", name: "cg-trending", url: `${CG}/search/trending` },
  { host: "coingecko", name: "cg-global", url: `${CG}/global` },
  // --- GeckoTerminal (on-chain DEX pool layer) ---
  { host: "geckoterminal", name: "gt-dexes", url: `${GT}/networks/solana/dexes?page=1` },
  { host: "geckoterminal", name: "gt-pools-1", url: `${GT}/networks/solana/pools?page=1&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-pools-2", url: `${GT}/networks/solana/pools?page=2&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-pools-3", url: `${GT}/networks/solana/pools?page=3&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-trending-pools", url: `${GT}/networks/solana/trending_pools?page=1&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-new-pools-1", url: `${GT}/networks/solana/new_pools?page=1&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-new-pools-2", url: `${GT}/networks/solana/new_pools?page=2&${INCLUDE}` },
  // The default pool ordering leans trending, and the keyless API only
  // sorts by 24h volume or tx count (reserve sort returns 400). So the
  // deep end of the market is sampled per major DEX instead.
  { host: "geckoterminal", name: "gt-volume-pools-1", url: `${GT}/networks/solana/pools?page=1&sort=h24_volume_usd_desc&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-dex-orca", url: `${GT}/networks/solana/dexes/orca/pools?page=1&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-dex-raydium-clmm", url: `${GT}/networks/solana/dexes/raydium-clmm/pools?page=1&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-dex-meteora", url: `${GT}/networks/solana/dexes/meteora/pools?page=1&${INCLUDE}` },
  { host: "geckoterminal", name: "gt-dex-raydium", url: `${GT}/networks/solana/dexes/raydium/pools?page=1&${INCLUDE}` },
];

// `node scripts/fetch-snapshot.mjs --only=gt-deep-pools-1,gt-deep-pools-2`
// re-fetches a subset without spending the whole rate-limit budget.
const onlyArg = process.argv.find((a) => a.startsWith("--only="));
const ONLY = onlyArg ? new Set(onlyArg.slice(7).split(",")) : null;

async function main() {
  await mkdir(RAW, { recursive: true });
  const manifest = {
    started_at: new Date().toISOString(),
    gap_ms: GAP_MS,
    keyless: !process.env.COINGECKO_DEMO_KEY,
    calls: [],
  };
  const blocked = new Set();
  const lastCallAt = new Map();
  const plan = ONLY ? PLAN.filter((s) => ONLY.has(s.name)) : PLAN;

  for (const step of plan) {
    if (blocked.has(step.host)) {
      manifest.calls.push({ ...step, status: "skipped-host-rate-limited" });
      console.log(`skip  ${step.name} (host rate-limited earlier)`);
      continue;
    }
    const last = lastCallAt.get(step.host);
    if (last) {
      const wait = GAP_MS - (Date.now() - last);
      if (wait > 0) await sleep(wait);
    }
    lastCallAt.set(step.host, Date.now());

    const headers = { accept: "application/json" };
    if (step.host === "coingecko" && process.env.COINGECKO_DEMO_KEY) {
      headers["x-cg-demo-api-key"] = process.env.COINGECKO_DEMO_KEY;
    }
    const at = new Date().toISOString();
    try {
      const res = await fetch(step.url, { headers });
      const text = await res.text();
      if (res.status === 429) {
        blocked.add(step.host);
        manifest.calls.push({ ...step, at, status: 429, note: "rate limited; host abandoned for this run" });
        console.log(`429   ${step.name} — stopping all further ${step.host} calls`);
        continue;
      }
      if (!res.ok) {
        manifest.calls.push({ ...step, at, status: res.status, note: text.slice(0, 200) });
        console.log(`${res.status}   ${step.name}`);
        continue;
      }
      const json = JSON.parse(text);
      await writeFile(join(RAW, `${step.name}.json`), JSON.stringify(json));
      const rows = Array.isArray(json) ? json.length : Array.isArray(json.data) ? json.data.length : null;
      manifest.calls.push({ ...step, at, status: 200, rows, bytes: text.length });
      console.log(`ok    ${step.name}  rows=${rows} bytes=${text.length}`);
    } catch (err) {
      manifest.calls.push({ ...step, at, status: "network-error", note: String(err).slice(0, 200) });
      console.log(`err   ${step.name}: ${err}`);
    }
  }

  manifest.finished_at = new Date().toISOString();
  if (ONLY) {
    // Merge into the previous manifest so provenance stays complete.
    try {
      const prev = JSON.parse(await readFile(join(RAW, "manifest.json"), "utf8"));
      const byName = new Map(prev.calls.map((c) => [c.name, c]));
      for (const c of manifest.calls) byName.set(c.name, c);
      manifest.started_at = prev.started_at;
      manifest.calls = [...byName.values()];
    } catch { /* no previous manifest; keep this one */ }
  }
  await writeFile(join(RAW, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`\nManifest written. ${manifest.calls.filter((c) => c.status === 200).length}/${manifest.calls.length} calls ok.`);
}

main();
