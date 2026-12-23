/**
 * Publishes a run of beats while a recorder follows the contract, the way a
 * data artist's own recorder would. The recorder can be told to discard one
 * update as it arrives; the capture says that it did.
 */

import type { Keypair } from "@stellar/stellar-sdk";
import { capture } from "../net/observe.ts";
import type { Network } from "../net/testnet.ts";
import type { Capture, Update } from "../core/types.ts";
import { beat, server } from "./writer.ts";

export interface Step {
  tone: number;
  /** Ledgers to let pass after the previous beat before sending this one. */
  quiet: number;
}

export interface Beat {
  n: number;
  tone: number;
  ledger: number;
  txHash: string;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const latest = async () => (await server.getLatestLedger()).sequence;

export async function perform(options: {
  network: Network;
  signer: Keypair;
  contractId: string;
  steps: Step[];
  /** Position in `steps` (counting from 1) of the update to discard. */
  drop: number | null;
  log: (line: string) => void;
}): Promise<{ beats: Beat[]; capture: Capture }> {
  const { network, signer, contractId, steps, drop, log } = options;
  const publisher = signer.publicKey();
  const first = (await latest()) + 1;

  const recorded: Update[] = [];
  let discarded: number | null = null;
  let dropNumber: number | null = null;
  let recordedTo = first - 1;
  let stopAt = Infinity;

  async function follow() {
    while (recordedTo < stopAt) {
      await pause(2000);
      const upTo = Math.min(await latest(), stopAt);
      if (upTo <= recordedTo) continue;
      const interval = { first: recordedTo + 1, last: upTo };
      const { updates, covered } = await network.events(contractId, interval);
      if (!covered || covered.last < upTo) continue;
      for (const update of updates) {
        if (update.publisher !== publisher) continue;
        if (update.n === dropNumber) discarded = update.n!;
        else recorded.push(update);
      }
      recordedTo = upTo;
    }
  }

  const beats: Beat[] = [];
  let following: Promise<void> | null = null;
  for (const [index, step] of steps.entries()) {
    const previous = beats.at(-1);
    while (previous && (await latest()) < previous.ledger + step.quiet) {
      await pause(1000);
    }
    const sent = await beat(signer, contractId, step.tone);
    const n = Number(sent.returnValue!.value);
    beats.push({ n, tone: step.tone, ledger: sent.ledger, txHash: sent.hash });
    log(`beat #${n} in ledger ${sent.ledger}${drop === index + 1 ? " (to drop)" : ""}`);
    // Following starts after the first beat has shown the publisher's numbering,
    // and reads from `first`, so nothing before it is skipped.
    if (!following) {
      if (drop !== null) dropNumber = n + drop - 1;
      following = follow();
    }
  }
  stopAt = beats.at(-1)!.ledger + 2;
  await following;

  const result = capture(
    { contract: contractId, publisher, interval: { first, last: stopAt } },
    recorded,
    "RPC getEvents, polled while the updates were published",
  );
  if (discarded !== null) {
    result.deliberateOmissions.push({
      n: discarded,
      note: `The recorder was told to discard update #${discarded} as it arrived.`,
    });
  }
  return { beats, capture: result };
}
