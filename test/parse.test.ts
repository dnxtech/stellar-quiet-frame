import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { MAX_FRAMES } from "../src/core/config.ts";
import { FileError, parseCapture, parseReference } from "../src/core/parse.ts";
import { beat, captureOf, CONTRACT, PUBLISHER, referenceOf } from "./fixtures.ts";

const good = captureOf([beat(1, 10)], {
  deliberateOmissions: [{ n: 2, note: "dropped" }],
});

test("a capture survives a round trip through JSON", () => {
  assert.deepEqual(parseCapture(JSON.parse(JSON.stringify(good))), good);
});

test("bad capture files are refused with a reason", () => {
  const cases: [unknown, RegExp][] = [
    [null, /not a JSON object/],
    [{ hello: 1 }, /neither/],
    [{ ...good, network: "Public Global Stellar Network ; September 2015" }, /Testnet/],
    [{ ...good, contract: PUBLISHER }, /contract address/],
    [{ ...good, interval: { first: 20, last: 10 } }, /ends before/],
    [{ ...good, interval: { first: 1, last: MAX_FRAMES + 1 } }, /longer than/],
    [{ ...good, updates: [beat(1, 99)] }, /outside/],
    [{ ...good, updates: [{ ...beat(1, 10), publisher: undefined }] }, /publisher/],
    [{ ...good, updates: [{ ledger: 10.5 }] }, /whole number/],
    [{ ...good, updates: "none" }, /must be a list/],
    [{ ...good, recordedAt: "yesterday" }, /UTC time/],
  ];
  for (const [value, message] of cases) {
    assert.throws(
      () => parseCapture(value),
      (error: unknown) => error instanceof FileError && message.test(error.message),
      String(message),
    );
  }
});

const event = (ledger: number, n: number, contractId = CONTRACT) => ({
  ledger,
  contractId,
  id: `event-${n}`,
  txHash: "ab".repeat(32),
  topic: [
    xdr.ScVal.scvSymbol("beat").toXDR("base64"),
    nativeToScVal(PUBLISHER, { type: "address" }).toXDR("base64"),
  ],
  value: nativeToScVal(
    { n, tone: 40 },
    { type: { n: ["symbol", "u32"], tone: ["symbol", "u32"] } },
  ).toXDR("base64"),
});

test("a saved getEvents answer works as a capture", () => {
  const capture = parseCapture({ result: { events: [event(10, 1), event(14, 3)] } });
  assert.equal(capture.contract, CONTRACT);
  assert.equal(capture.publisher, PUBLISHER);
  assert.deepEqual(capture.interval, { first: 10, last: 14 });
  assert.deepEqual(
    capture.updates.map((u) => [u.ledger, u.n, u.tone]),
    [
      [10, 1, 40],
      [14, 3, 40],
    ],
  );
  assert.equal(capture.recordedAt, undefined);
});

test("events from two contracts, or broken XDR, are refused", () => {
  const other = event(11, 2, "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");
  assert.throws(() => parseCapture({ events: [event(10, 1), other] }), /several/);
  assert.throws(
    () => parseCapture({ events: [{ ...event(10, 1), value: "not xdr" }] }),
    /base64 XDR/,
  );
  assert.throws(() => parseCapture({ events: [] }), /no events/);
});

test("a reference file is always treated as saved, never as live", () => {
  const claimed = referenceOf([], { origin: "live" });
  assert.equal(parseReference(claimed).origin, "saved");
});

test("the shipped data files parse", () => {
  const load = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
  for (const name of ["demo", "empty"]) {
    parseCapture(load(`${name}-capture`));
    parseReference(load(`${name}-reference`));
  }
});
