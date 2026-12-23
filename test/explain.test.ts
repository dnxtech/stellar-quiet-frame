import assert from "node:assert/strict";
import { test } from "node:test";
import { explain, type Explanation } from "../src/core/explain.ts";
import { title } from "../src/core/wording.ts";
import { beat, captureOf, CONTRACT, header, headers, referenceOf } from "./fixtures.ts";

const numbered = { numberedContracts: [CONTRACT] };
const unnumbered = { numberedContracts: [] };
const at = (result: Explanation, ledger: number) =>
  result.frames.find((f) => f.ledger === ledger)!;
const kinds = (result: Explanation) => result.frames.map((f) => f.verdict.kind);

/** #1 and #2 recorded, #3 lost at ledger 15, #4 recorded. */
const published = [beat(1, 10), beat(2, 12), beat(3, 15), beat(4, 17)];
const lossy = captureOf(published.filter((u) => u.n !== 3));

test("a capture alone, without numbers, claims nothing about its blanks", () => {
  const result = explain(lossy, null, unnumbered);
  assert.equal(result.numbered, false);
  for (const frame of result.frames) {
    assert.equal(
      frame.verdict.kind,
      frame.recorded.length ? "update" : "unknown",
      `ledger ${frame.ledger}`,
    );
  }
});

test("unbroken numbers prove quiet, and a skipped number is not placed", () => {
  const result = explain(lossy, null, numbered);
  assert.deepEqual(at(result, 11).verdict, {
    kind: "quiet",
    zeroTransactions: false,
    proofs: ["numbering"],
  });
  assert.equal(title(at(result, 11), lossy), "Quiet · no update number is skipped");
  for (const ledger of [13, 14, 15, 16]) {
    const { verdict } = at(result, ledger);
    assert.equal(verdict.kind, "unknown", `ledger ${ledger}`);
    assert.match(verdict.kind === "unknown" ? verdict.reason : "", /#3 is missing/);
  }
  // Nothing bounds the frames after the last update.
  assert.equal(at(result, 19).verdict.kind, "unknown");
  assert.deepEqual(
    result.gaps.map((g) => g.numbers),
    [[3]],
  );
});

test("a reference tells the lost update apart from the quiet ledgers", () => {
  const result = explain(lossy, referenceOf(published), numbered);
  assert.equal(at(result, 15).verdict.kind, "missing");
  assert.deepEqual(at(result, 15).absent, [published[2]]);
  assert.equal(title(at(result, 15), lossy), "Missing from this capture");
  assert.equal(
    title(at(result, 14), lossy),
    "Ledger closed · nothing from this publisher",
  );
  assert.equal(kinds(result).filter((k) => k === "missing").length, 1);
  assert.equal(kinds(result).includes("unknown"), false);
});

test("an omission is called deliberate only when the capture declared that one", () => {
  const declared = (n: number) =>
    captureOf(lossy.updates, { deliberateOmissions: [{ n, note: "dropped" }] });
  const reference = referenceOf(published);
  const right = explain(declared(3), reference, numbered);
  assert.equal(
    title(at(right, 15), lossy),
    "Missing from this capture · deliberately omitted",
  );
  const wrong = explain(declared(9), reference, numbered);
  assert.equal(title(at(wrong, 15), lossy), "Missing from this capture");
});

test("a declaration alone never makes a frame missing", () => {
  const capture = captureOf(published, {
    deliberateOmissions: [{ n: 9, note: "dropped" }],
  });
  const result = explain(capture, referenceOf(published), numbered);
  assert.equal(kinds(result).includes("missing"), false);
});

test("0 transactions is claimed only from a header that reports zero of both", () => {
  const empty = referenceOf([], { headers: headers(0) });
  const result = explain(captureOf([]), empty, numbered);
  assert.equal(title(at(result, 10), captureOf([])), "Ledger closed · 0 transactions");

  const failedOnly = referenceOf([], {
    headers: [{ ...header(10, 0), failed: 1 }],
  });
  const other = explain(captureOf([]), failedOnly, numbered);
  assert.equal(
    title(at(other, 10), captureOf([])),
    "Ledger closed · nothing from this publisher",
  );
});

test("without a header, a reference cannot call a ledger closed or zero", () => {
  const result = explain(captureOf([]), referenceOf([], { headers: [] }), numbered);
  assert.deepEqual(new Set(kinds(result)), new Set(["unknown"]));
});

test("ledgers outside the reference's coverage stay unverified", () => {
  const partial = referenceOf([], { covered: { first: 14, last: 19 } });
  const result = explain(captureOf([]), partial, numbered);
  assert.equal(at(result, 13).verdict.kind, "unknown");
  assert.equal(at(result, 14).verdict.kind, "quiet");
});

test("a capture that lists something that never happened is not believed", () => {
  const invented = captureOf([beat(1, 10), beat(2, 11)]);
  const result = explain(invented, referenceOf(published), numbered);
  assert.equal(at(result, 11).verdict.kind, "unknown");
  assert.equal(at(result, 12).verdict.kind, "missing");
  assert.equal(result.numbered, false);
});

test("a capture of a whole contract speaks for the contract", () => {
  const whole = captureOf([]);
  const reference = referenceOf([]);
  delete whole.publisher;
  delete reference.publisher;
  const result = explain(whole, reference, unnumbered);
  assert.equal(
    title(at(result, 10), whole),
    "Ledger closed · nothing from this contract",
  );
});

test("a header with no transactions contradicts a listed update", () => {
  const result = explain(
    captureOf([beat(1, 10)]),
    referenceOf([beat(1, 10)], { headers: headers(0) }),
    numbered,
  );
  assert.equal(at(result, 10).verdict.kind, "unknown");
});

test("a second update lost within a recorded ledger shows as partly missing", () => {
  const both = [beat(1, 10), beat(2, 10)];
  const result = explain(captureOf([both[0]!]), referenceOf(both), numbered);
  assert.equal(title(at(result, 10), captureOf([])), "Partly missing from this capture");
});

test("a reference about another publisher or contract is ignored", () => {
  const other = referenceOf(published, { publisher: "someone else" });
  const result = explain(lossy, other, unnumbered);
  assert.equal(at(result, 15).verdict.kind, "unknown");
  assert.match(result.notes.join(" "), /was not used/);
});

test("numbers that run against the ledgers prove nothing", () => {
  const result = explain(captureOf([beat(2, 10), beat(1, 14)]), null, numbered);
  assert.equal(result.numbered, false);
  assert.equal(at(result, 12).verdict.kind, "unknown");
});

test("before a publisher's first update is quiet by its number", () => {
  const result = explain(captureOf([beat(1, 13)]), null, numbered);
  assert.equal(at(result, 10).verdict.kind, "quiet");
});
