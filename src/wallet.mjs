/**
 * Wallet Lens live reads — keyless, read-only, with a provider fallback chain.
 *
 * Why a chain at all: Solana's own public endpoint
 * (api.mainnet-beta.solana.com) answers servers fine but returns
 * HTTP 403 "Access forbidden" to unrecognised browser origins, which is
 * exactly what a static GitHub Pages demo is. Most other keyless endpoints
 * block the indexed getTokenAccountsByOwner method, demand a key, or are
 * permanently rate-limited. Every provider below was verified on
 * 11 Dec 2026 with a real browser-shaped request (Origin + Referer of the
 * live demo) for the methods this file calls:
 *
 *   1. Pocket Network public RPC — full JSON-RPC, but it is a decentralised
 *      gateway and some nodes run without account secondary indexes, so
 *      getTokenAccountsByOwner intermittently answers -32010. Tried twice,
 *      because the retry usually lands on a different node.
 *   2. Jupiter lite holdings (lite-api.jup.ag, no key) — native balance plus
 *      every token account with its program id, SPL and Token-2022 alike.
 *      The live slot comes from a light public RPC that only has to answer
 *      getSlot.
 *   3. rpc.aex402.com public RPC — CORS-open; its SPL index is flaky, so it
 *      sits behind the two reliable reads, not in front of them.
 *   4. Solana Labs public RPC — last, for origins it does accept.
 *
 * A provider only counts as success when slot (RPC path), balance and BOTH
 * token programs came back. Partial reads are treated as failures and the
 * chain moves on, so the UI never silently drops Token-2022 holdings.
 * No API key anywhere, no wallet connection, no signing, no transaction.
 */

const SPL_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const WALLET_PROVIDERS = [
  { kind: "rpc", name: "Pocket Network RPC", url: "https://solana.api.pocket.network/", attempts: 2 },
  { kind: "jupiter", name: "Jupiter lite holdings", url: "https://lite-api.jup.ag/ultra/v1/holdings/" },
  { kind: "rpc", name: "rpc.aex402.com RPC", url: "https://rpc.aex402.com/" },
  { kind: "rpc", name: "Solana Labs public RPC", url: "https://api.mainnet-beta.solana.com" },
];

/* Light endpoints that only need to answer getSlot for the Jupiter path.
   Both verified CORS-open from the demo origin; neither serves indexed
   token-account calls keyless, which is why they are not full providers. */
export const SLOT_ENDPOINTS = [
  { name: "rpcnode.dev", url: "https://public-solana-mainnet.rpcnode.dev" },
  { name: "PublicNode", url: "https://solana-rpc.publicnode.com" },
];

async function fetchJson(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...options, signal: controller.signal });
    let json = null;
    try { json = await res.json(); } catch { /* handled below */ }
    if (json === null) throw new Error(`HTTP ${res.status}, not JSON`);
    return { status: res.status, json };
  } catch (err) {
    if (err?.name === "AbortError") throw new Error(`timed out after ${Math.round(timeoutMs / 1000)}s`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function rpcCall(fetchImpl, url, method, params, timeoutMs) {
  const { status, json } = await fetchJson(fetchImpl, url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }, timeoutMs);
  if (json.error) {
    const e = json.error;
    throw new Error(`${method}: ${typeof e === "string" ? e : e.message || JSON.stringify(e)}`);
  }
  if (status < 200 || status >= 300 || !("result" in json)) {
    throw new Error(`${method}: HTTP ${status}`);
  }
  return json.result;
}

const tokenAccounts = (fetchImpl, url, address, programId, timeoutMs) =>
  rpcCall(fetchImpl, url, "getTokenAccountsByOwner",
    [address, { programId }, { encoding: "jsonParsed" }], timeoutMs);

async function readViaRpc(fetchImpl, provider, address, timeoutMs) {
  const [slot, balance, spl, t22] = await Promise.all([
    rpcCall(fetchImpl, provider.url, "getSlot", [], timeoutMs),
    rpcCall(fetchImpl, provider.url, "getBalance", [address], timeoutMs),
    tokenAccounts(fetchImpl, provider.url, address, SPL_PROGRAM, timeoutMs),
    tokenAccounts(fetchImpl, provider.url, address, TOKEN_2022_PROGRAM, timeoutMs),
  ]);
  const accounts = [...(spl.value || []), ...(t22.value || [])]
    .map((v) => v?.account?.data?.parsed?.info)
    .filter((info) => info?.mint)
    .map((info) => ({ mint: info.mint, amount: Number(info.tokenAmount?.uiAmount || 0) }));
  return { slot, lamports: balance.value, accounts, source: `${provider.name}, just now` };
}

async function readViaJupiter(fetchImpl, provider, address, timeoutMs, slotEndpoints) {
  const { status, json } = await fetchJson(fetchImpl,
    provider.url + encodeURIComponent(address),
    { headers: { accept: "application/json" } }, timeoutMs);
  if (status < 200 || status >= 300 || typeof json.tokens !== "object" || json.tokens === null) {
    throw new Error(`holdings: HTTP ${status}`);
  }
  const accounts = Object.entries(json.tokens).flatMap(([mint, list]) =>
    (Array.isArray(list) ? list : []).map((a) => ({ mint, amount: Number(a.uiAmount || 0) })));

  let slot = null, slotName = null;
  for (const endpoint of slotEndpoints) {
    try {
      slot = await rpcCall(fetchImpl, endpoint.url, "getSlot", [], Math.min(timeoutMs, 6000));
      slotName = endpoint.name;
      break;
    } catch { /* a missing slot never sinks a good holdings read */ }
  }
  return {
    slot,
    lamports: Number(json.amount || 0),
    accounts,
    source: `${provider.name}${slotName ? ` + ${slotName} slot` : ""}, just now`,
  };
}

/**
 * Read one public address through the fallback chain.
 * Returns { slot|null, lamports, accounts: [{mint, amount}], source }.
 * Throws one honest error naming every provider that refused.
 */
export async function readWalletLive(address, {
  fetchImpl = (...args) => fetch(...args),
  timeoutMs = 10000,
  providers = WALLET_PROVIDERS,
  slotEndpoints = SLOT_ENDPOINTS,
} = {}) {
  const failures = [];
  for (const provider of providers) {
    const attempts = provider.attempts || 1;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return provider.kind === "jupiter"
          ? await readViaJupiter(fetchImpl, provider, address, timeoutMs, slotEndpoints)
          : await readViaRpc(fetchImpl, provider, address, timeoutMs);
      } catch (err) {
        if (attempt === attempts) {
          failures.push(`${provider.name} (${String(err?.message || err).slice(0, 110)})`);
        }
      }
    }
  }
  throw new Error(`every keyless provider refused — ${failures.join("; ")}`);
}
