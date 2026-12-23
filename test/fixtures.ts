/** Small hand-written captures and references for the tests. */
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "../src/core/config.ts";
import {
  CAPTURE_FORMAT,
  REFERENCE_FORMAT,
  type Capture,
  type Header,
  type Reference,
  type Update,
} from "../src/core/types.ts";

export const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 1));
export const PUBLISHER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
export const INTERVAL = { first: 10, last: 19 };

export const beat = (n: number, ledger: number): Update => ({
  ledger,
  publisher: PUBLISHER,
  n,
  tone: n * 30,
});

export function captureOf(updates: Update[], extra: Partial<Capture> = {}): Capture {
  return {
    format: CAPTURE_FORMAT,
    network: NETWORK_PASSPHRASE,
    contract: CONTRACT,
    publisher: PUBLISHER,
    interval: INTERVAL,
    recordedAt: "2026-01-01T00:00:00Z",
    recordedFrom: "a test",
    deliberateOmissions: [],
    updates,
    ...extra,
  };
}

export const header = (sequence: number, transactions = 3): Header => ({
  sequence,
  hash: sequence.toString(16).padStart(64, "0"),
  closedAt: "2026-01-01T00:00:00Z",
  successful: transactions,
  failed: 0,
});

export const headers = (transactions = 3): Header[] =>
  Array.from({ length: INTERVAL.last - INTERVAL.first + 1 }, (_, i) =>
    header(INTERVAL.first + i, transactions),
  );

export function referenceOf(
  updates: Update[],
  extra: Partial<Reference> = {},
): Reference {
  return {
    format: REFERENCE_FORMAT,
    network: NETWORK_PASSPHRASE,
    contract: CONTRACT,
    publisher: PUBLISHER,
    origin: "saved",
    readAt: "2026-01-01T00:00:00Z",
    numbered: true,
    covered: INTERVAL,
    updates,
    headers: headers(),
    sources: ["a test"],
    problems: [],
    ...extra,
  };
}
