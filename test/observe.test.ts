/** The network layer's decisions, with a stand-in for Testnet. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { around, liveReference, recordAround } from "../src/net/observe.ts";
import type { KnownTransaction, Network } from "../src/net/testnet.ts";
import { beat, CONTRACT, header, INTERVAL, PUBLISHER } from "./fixtures.ts";

const beacon = { wasmHash: "beacon" };
const stream = { contract: CONTRACT, publisher: PUBLISHER, interval: INTERVAL };
const stored = [beat(1, 10), beat(2, 15)];

function network(overrides: Partial<Network> = {}): Network {
  return {
    latestLedger: async () => 100,
    header: async (sequence) => header(sequence),
    wasmHash: async () => "beacon",
    events: async () => ({
      updates: [],
      covered: null,
      problems: ["RPC keeps events for ledgers 50 to 100 only."],
    }),
    beaconUpdates: async () => ({ updates: stored, covered: INTERVAL, problems: [] }),
    latestEventLedger: async () => null,
    transaction: async () => {
      throw new Error("not used");
    },
    ...overrides,
  };
}

test("contract storage still answers after RPC has dropped the events", async () => {
  const reference = await liveReference(network(), stream, beacon);
  assert.equal(reference.origin, "live");
  assert.equal(reference.numbered, true);
  assert.deepEqual(reference.covered, INTERVAL);
  assert.deepEqual(reference.updates, stored);
  assert.equal(reference.headers.length, 10);
  assert.deepEqual(reference.sources, ["the beacon's contract storage"]);
  assert.deepEqual(reference.problems, []);
});

test("events add transaction hashes to stored updates", async () => {
  const reference = await liveReference(
    network({
      events: async () => ({
        updates: [{ ...stored[0]!, txHash: "aa".repeat(32) }],
        covered: INTERVAL,
        problems: [],
      }),
    }),
    stream,
    beacon,
  );
  assert.equal(reference.updates[0]!.txHash, "aa".repeat(32));
  assert.equal(reference.updates[1]!.txHash, undefined);
});

test("another contract has no storage fallback, so nothing is covered", async () => {
  const reference = await liveReference(
    network({ wasmHash: async () => "something else" }),
    stream,
    beacon,
  );
  assert.equal(reference.numbered, false);
  assert.equal(reference.covered, null);
  assert.match(reference.problems.join(" "), /RPC keeps events/);
});

test("another contract's events are never filtered down to false quiet", async () => {
  const reference = await liveReference(
    network({
      wasmHash: async () => "something else",
      events: async () => ({
        updates: [{ ledger: 12 }],
        covered: INTERVAL,
        problems: [],
      }),
    }),
    stream,
    beacon,
  );
  assert.equal(reference.covered, null);
});

test("failed reads are reported, never turned into empty results", async () => {
  const down = async () => {
    throw new Error("offline");
  };
  const reference = await liveReference(
    network({ header: down, events: down, wasmHash: down }),
    stream,
    beacon,
  );
  assert.equal(reference.covered, null);
  assert.equal(reference.headers.length, 0);
  assert.match(reference.problems.join(" "), /offline/);
  assert.match(reference.problems.join(" "), /10 ledger\(s\)/);
});

test("an interval is centred on its ledger but never runs past the latest", () => {
  assert.deepEqual(around(50, 10, 100), { first: 46, last: 55 });
  assert.deepEqual(around(99, 10, 100), { first: 91, last: 100 });
});

test("an old transaction opens with only what Horizon knows", async () => {
  const transaction: KnownTransaction = {
    hash: "cd".repeat(32),
    ledger: 30,
    successful: true,
    contract: CONTRACT,
    method: "beat",
    publisher: PUBLISHER,
  };
  const capture = await recordAround(network(), transaction);
  assert.deepEqual(capture.updates, [
    { ledger: 30, txHash: transaction.hash, publisher: PUBLISHER },
  ]);
  assert.match(capture.recordedFrom, /Horizon/);

  const failed = await recordAround(network(), { ...transaction, successful: false });
  assert.deepEqual(failed.updates, []);
});
