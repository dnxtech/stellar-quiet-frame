/**
 * Makes a capture file you can open in the app.
 *
 *   npm run record -- --demo [--drop 3]
 *       Publishes a few beats from a fresh throwaway account on the deployed
 *       beacon, records them, and discards one, so the file has a real gap.
 *
 *   npm run record -- --contract C... [--ledgers 40] [--publisher G...]
 *       Records what RPC holds for the latest ledgers of any contract.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import deployment from "../deployment.json" with { type: "json" };
import { MAX_FRAMES } from "../src/core/config.ts";
import { account, contract } from "../src/core/parse.ts";
import { recordNow } from "../src/net/observe.ts";
import { Testnet } from "../src/net/testnet.ts";
import { perform } from "../src/node/perform.ts";
import { testnetKey } from "../src/node/writer.ts";

const { values } = parseArgs({
  options: {
    demo: { type: "boolean" },
    drop: { type: "string", default: "3" },
    contract: { type: "string" },
    publisher: { type: "string" },
    ledgers: { type: "string", default: "40" },
    out: { type: "string", default: "my-capture.json" },
  },
});

const network = new Testnet();

async function demo() {
  const tones = [30, 100, 170, 240, 310];
  const drop = Number(values.drop);
  if (!Number.isInteger(drop) || drop < 1 || drop > tones.length) {
    throw new Error(`--drop takes a number from 1 to ${tones.length}`);
  }
  const run = await perform({
    network,
    signer: await testnetKey(),
    contractId: deployment.contractId,
    steps: tones.map((tone, i) => ({ tone, quiet: i % 2 === 0 ? 2 : 0 })),
    drop,
    log: console.log,
  });
  return run.capture;
}

async function existing() {
  const length = Number(values.ledgers);
  if (!Number.isInteger(length) || length < 1 || length > MAX_FRAMES) {
    throw new Error(`--ledgers takes a number from 1 to ${MAX_FRAMES}`);
  }
  const address = contract(values.contract);
  if (values.publisher && (await network.wasmHash(address)) !== deployment.wasmHash) {
    throw new Error("Only the beacon has publishers. Drop --publisher.");
  }
  const last = await network.latestLedger();
  return recordNow(network, {
    contract: address,
    ...(values.publisher ? { publisher: account(values.publisher) } : {}),
    interval: { first: last - length + 1, last },
  });
}

if (!values.demo && !values.contract) {
  console.error("Use --demo, or --contract C... (see the top of scripts/record.ts).");
  process.exit(1);
}
const result = values.demo ? await demo() : await existing();
writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
console.log(`Wrote ${values.out}: ${result.updates.length} update(s).`);
