/**
 * Deploys the beacon to public Testnet, publishes the demonstration run while a
 * recorder follows it, and writes deployment.json, the built-in data files and
 * the deployment section of README.md.
 * Run with `npm run deploy`. Needs the Stellar CLI to build the contract.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Address, xdr } from "@stellar/stellar-sdk";
import { capture, liveReference } from "../src/net/observe.ts";
import { Testnet } from "../src/net/testnet.ts";
import { perform, type Step } from "../src/node/perform.ts";
import { create, server, testnetKey, upload } from "../src/node/writer.ts";
import { deploymentBlock, replaceBlock } from "./readme-block.ts";

/** Published beats; the fourth is the one the recorder is told to discard. */
const SCENARIO: Step[] = [
  { tone: 18, quiet: 0 },
  { tone: 52, quiet: 0 },
  { tone: 130, quiet: 3 },
  { tone: 190, quiet: 2 },
  { tone: 230, quiet: 2 },
  { tone: 275, quiet: 0 },
  { tone: 330, quiet: 3 },
];
const DROPPED = 4;
/** Ledgers from just after a Testnet reset, with nothing in them at all. */
const EMPTY = { first: 128, last: 132 };

const root = fileURLToPath(new URL("..", import.meta.url));
const save = (path: string, value: unknown) =>
  writeFileSync(join(root, path), `${JSON.stringify(value, null, 2)}\n`);

execFileSync("stellar", ["contract", "build"], { cwd: root, stdio: "inherit" });
const targetDir = process.env.CARGO_TARGET_DIR ?? join(root, "target");
const wasm = readFileSync(
  join(targetDir, "wasm32v1-none", "release", "quiet_beacon.wasm"),
);

const network = new Testnet();
const signer = await testnetKey();
const uploaded = await upload(signer, wasm);
const created = await create(signer, uploaded.wasmHash);
console.log(`Deployed ${created.contractId}`);

const run = await perform({
  network,
  signer,
  contractId: created.contractId,
  steps: SCENARIO,
  drop: DROPPED,
  log: console.log,
});

const wasmHash = uploaded.wasmHash.toString("hex");
const beacon = { wasmHash };
const stream = { contract: created.contractId, publisher: signer.publicKey() };

async function savedReference(interval: { first: number; last: number }) {
  const reference = await liveReference(network, { ...stream, interval }, beacon);
  const expected = interval.last - interval.first + 1;
  if (!reference.covered || reference.headers.length !== expected) {
    throw new Error(`Incomplete reference: ${reference.problems.join(" ")}`);
  }
  return reference;
}

const demoReference = await savedReference(run.capture.interval);
const emptyCapture = capture(
  { ...stream, interval: EMPTY },
  [],
  "no recorder: these ledgers predate the beacon, so the capture is empty",
);
const emptyReference = await savedReference(EMPTY);

/** Lowest ledger to which the contract's instance and code are kept alive. */
async function liveUntil(): Promise<number> {
  const instance = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(created.contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const code = xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({
      hash: new xdr.Hash(uploaded.wasmHash as never),
    }),
  );
  const { entries } = await server.getLedgerEntries(instance, code);
  if (entries.length !== 2) throw new Error("Contract entries not found");
  return Math.min(...entries.map((e) => e.liveUntilLedgerSeq!));
}

save("data/demo-capture.json", run.capture);
save("data/demo-reference.json", demoReference);
save("data/empty-capture.json", emptyCapture);
save("data/empty-reference.json", emptyReference);
const deployment = {
  network: "testnet",
  deployedAt: new Date().toISOString(),
  contractId: created.contractId,
  wasmHash,
  publisher: signer.publicKey(),
  uploadTx: uploaded.hash,
  createTx: created.hash,
  liveUntilLedger: await liveUntil(),
  droppedUpdate: run.capture.deliberateOmissions[0]?.n,
  interval: run.capture.interval,
  beats: run.beats,
};
save("deployment.json", deployment);
const readme = join(root, "README.md");
writeFileSync(
  readme,
  replaceBlock(readFileSync(readme, "utf8"), deploymentBlock(deployment)),
);
console.log("Wrote deployment.json, data/ and the deployment section of README.md.");
