/** The shipped recording must keep showing what the README says it shows. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import deployment from "../deployment.json" with { type: "json" };
import { explain } from "../src/core/explain.ts";
import { parseCapture, parseReference } from "../src/core/parse.ts";
import { title } from "../src/core/wording.ts";

const load = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const options = { numberedContracts: [deployment.contractId] };
const dropped = deployment.beats.find((b) => b.n === deployment.droppedUpdate)!;

test("the demonstration capture holds every published update but one", () => {
  const capture = parseCapture(load("demo-capture"));
  assert.equal(capture.contract, deployment.contractId);
  assert.deepEqual(
    capture.updates.map((u) => [u.n, u.ledger, u.txHash]),
    deployment.beats
      .filter((b) => b.n !== dropped.n)
      .map((b) => [b.n, b.ledger, b.txHash]),
  );
});

test("one blank is missing and every other blank is a real quiet ledger", () => {
  const capture = parseCapture(load("demo-capture"));
  const result = explain(capture, parseReference(load("demo-reference")), options);
  for (const frame of result.frames) {
    if (frame.recorded.length) continue;
    assert.equal(
      title(frame, capture),
      frame.ledger === dropped.ledger
        ? "Missing from this capture · deliberately omitted"
        : "Ledger closed · nothing from this publisher",
    );
  }
});

test("the empty control ledgers read as 0 transactions", () => {
  const capture = parseCapture(load("empty-capture"));
  const result = explain(capture, parseReference(load("empty-reference")), options);
  for (const frame of result.frames) {
    assert.equal(title(frame, capture), "Ledger closed · 0 transactions");
  }
});
