#!/usr/bin/env node
/**
 * Captures one read-only RPC read of the snapshot's example public account
 * (the deepest pool in the sample — not a personal wallet) into
 * data/example-wallet.json. Wallet Lens uses it only as a labelled fallback
 * if the public RPC refuses the visitor's browser.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const S = JSON.parse(await readFile(join(ROOT, "data", "snapshot.json"), "utf8"));
const address = S.example_account.address;

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message);
  return json.result;
}

const [slot, balance, spl, t22] = await Promise.all([
  rpc("getSlot", []),
  rpc("getBalance", [address]),
  rpc("getTokenAccountsByOwner", [address, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]),
  rpc("getTokenAccountsByOwner", [address, { programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" }, { encoding: "jsonParsed" }]).catch(() => ({ value: [] })),
]);

const accounts = [...(spl.value || []), ...(t22.value || [])].map((v) => {
  const info = v.account.data.parsed.info;
  return { mint: info.mint, amount: Number(info.tokenAmount.uiAmount || 0), decimals: info.tokenAmount.decimals };
}).filter((a) => a.amount > 0);

await writeFile(join(ROOT, "data", "example-wallet.json"), JSON.stringify({
  address, label: S.example_account.label,
  captured_at: new Date().toISOString(), rpc: RPC,
  slot, lamports: balance.value, accounts,
}, null, 2));
console.log(`example wallet captured: slot ${slot}, ${accounts.length} non-empty token accounts`);
