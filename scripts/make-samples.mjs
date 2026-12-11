#!/usr/bin/env node
/** Writes real Media Studio output for the bundled snapshot into samples/. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeBrief, makeThread, signalsCsv, poolsCsv } from "../src/brief.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const S = JSON.parse(await readFile(join(ROOT, "data", "snapshot.json"), "utf8"));
const day = S.meta.snapshot_at.slice(0, 10);
await mkdir(join(ROOT, "samples"), { recursive: true });
await writeFile(join(ROOT, "samples", `daily-brief-${day}.md`), makeBrief(S) + "\n");
await writeFile(join(ROOT, "samples", `thread-draft-${day}.txt`),
  makeThread(S).map((p, i) => `— Post ${i + 1} —\n${p}`).join("\n\n") + "\n");
await writeFile(join(ROOT, "samples", `signals-${day}.csv`), signalsCsv(S) + "\n");
await writeFile(join(ROOT, "samples", `pools-${day}.csv`), poolsCsv(S) + "\n");
console.log(`samples written for ${day} (snapshot ${S.meta.snapshot_at})`);
