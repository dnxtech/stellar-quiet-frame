/** Turns contract events into updates. */

import { scValToNative, type xdr } from "@stellar/stellar-sdk";
import type { Update } from "./types.ts";

export interface RawEvent {
  ledger: number;
  id: string;
  txHash: string;
  topic: xdr.ScVal[];
  value: xdr.ScVal;
}

/**
 * Every event is an update. A `beat` event shaped like the beacon's also yields
 * its publisher, number and tone; whether those numbers can be trusted is
 * decided later, from the contract they came from.
 */
export function toUpdate(event: RawEvent): Update {
  const update: Update = { ledger: event.ledger, id: event.id, txHash: event.txHash };
  const [name, publisher] = event.topic.map(native);
  const data = native(event.value) as { n?: unknown; tone?: unknown } | null;
  if (
    name === "beat" &&
    typeof publisher === "string" &&
    typeof data?.n === "number" &&
    typeof data.tone === "number"
  ) {
    update.publisher = publisher;
    update.n = data.n;
    update.tone = data.tone;
  }
  return update;
}

function native(value: xdr.ScVal): unknown {
  try {
    return scValToNative(value);
  } catch {
    return undefined;
  }
}
