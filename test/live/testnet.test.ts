/**
 * Against public Testnet. These rely only on what lasts: ledger headers from
 * Horizon and the beacon's stored updates, not on RPC still keeping events.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import deployment from "../../deployment.json" with { type: "json" };
import { explain } from "../../src/core/explain.ts";
import { parseCapture } from "../../src/core/parse.ts";
import { title } from "../../src/core/wording.ts";
import { liveReference } from "../../src/net/observe.ts";
import { Testnet } from "../../src/net/testnet.ts";

const network = new Testnet();
const capture = parseCapture(
  JSON.parse(
    readFileSync(new URL("../../data/demo-capture.json", import.meta.url), "utf8"),
  ),
);
const dropped = deployment.beats.find((b) => b.n === deployment.droppedUpdate)!;

test("the deployed code is the beacon", async () => {
  assert.equal(await network.wasmHash(deployment.contractId), deployment.wasmHash);
});

test("the beacon's storage holds every update of the demonstration", async () => {
  const stored = await network.beaconUpdates(
    deployment.contractId,
    deployment.publisher,
    deployment.interval,
  );
  assert.deepEqual(
    stored.updates.map((u) => [u.n, u.ledger, u.tone]),
    deployment.beats.map((b) => [b.n, b.ledger, b.tone]),
  );
});

test("a live lookup finds the omitted update and the quiet ledgers", async () => {
  const reference = await liveReference(network, capture, deployment);
  const result = explain(capture, reference, {
    numberedContracts: [deployment.contractId],
  });
  assert.equal(
    title(
      result.frames.find((f) => f.ledger === dropped.ledger)!,
      capture,
    ),
    "Missing from this capture · deliberately omitted",
  );
  assert.equal(result.frames.filter((f) => f.verdict.kind === "unknown").length, 0);
});

test("the dropped update's transaction is still on Horizon", async () => {
  const found = await network.transaction(dropped.txHash);
  assert.equal(found.ledger, dropped.ledger);
  assert.equal(found.contract, deployment.contractId);
  assert.equal(found.publisher, deployment.publisher);
});
