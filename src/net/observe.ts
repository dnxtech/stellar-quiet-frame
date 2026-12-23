/** Builds captures and references from the network. */

import { MAX_FRAMES, NETWORK_PASSPHRASE } from "../core/config.ts";
import {
  CAPTURE_FORMAT,
  REFERENCE_FORMAT,
  type Capture,
  type Header,
  type Interval,
  type Reference,
  type Update,
} from "../core/types.ts";
import type { Events, KnownTransaction, Network } from "./testnet.ts";

/** The code hash of the beacon this repository deploys. */
export interface Beacon {
  wasmHash: string;
}

interface Stream {
  contract: string;
  publisher?: string;
  interval: Interval;
}

const own = (stream: Stream, updates: Update[]) =>
  stream.publisher ? updates.filter((u) => u.publisher === stream.publisher) : updates;

const publisherOf = (stream: Stream) =>
  stream.publisher ? { publisher: stream.publisher } : {};

const message = (error: unknown) =>
  error instanceof Error ? error.message.split("\n")[0]! : String(error);

/** Reads ledger headers a few at a time, to stay within Horizon's limits. */
async function headersFor(network: Network, interval: Interval) {
  const sequences = Array.from(
    { length: interval.last - interval.first + 1 },
    (_, index) => interval.first + index,
  );
  const headers: Header[] = [];
  const failed: number[] = [];
  const width = 6;
  for (let start = 0; start < sequences.length; start += width) {
    await Promise.all(
      sequences.slice(start, start + width).map(async (sequence) => {
        try {
          headers.push(await network.header(sequence));
        } catch {
          failed.push(sequence);
        }
      }),
    );
  }
  headers.sort((a, b) => a.sequence - b.sequence);
  return {
    headers,
    problems: failed.length
      ? [`Ledger headers could not be read for ${failed.length} ledger(s).`]
      : [],
  };
}

/**
 * Looks at a capture's interval again. For the beacon, its storage gives the
 * list of updates and events add the transaction hashes. For any other
 * contract, only RPC events can say what was published.
 */
export async function liveReference(
  network: Network,
  capture: Stream,
  beacon: Beacon,
): Promise<Reference> {
  const { contract, interval, publisher } = capture;
  const problems: string[] = [];
  const attempt = async (what: string, read: () => Promise<Events>): Promise<Events> => {
    try {
      return await read();
    } catch (error) {
      problems.push(`${what} could not be read: ${message(error)}.`);
      return { updates: [], covered: null, problems: [] };
    }
  };

  let numbered = false;
  try {
    numbered = (await network.wasmHash(contract)) === beacon.wasmHash;
  } catch (error) {
    problems.push(`The contract's code could not be read: ${message(error)}.`);
  }

  const [events, stored, ledgers] = await Promise.all([
    attempt("RPC events", () => network.events(contract, interval)),
    numbered && publisher
      ? attempt("Contract storage", () =>
          network.beaconUpdates(contract, publisher, interval),
        )
      : null,
    headersFor(network, interval),
  ]);

  const sources: string[] = [];
  let { covered } = events;
  let updates = own(capture, events.updates);
  if (publisher && !numbered) {
    // Another contract's events name no publisher, so filtering them by one
    // would turn real activity into apparent quiet.
    covered = null;
    problems.push("Updates cannot be told apart by publisher outside the beacon.");
  }
  if (covered) sources.push("RPC contract events");
  if (stored?.covered) {
    sources.push("the beacon's contract storage");
    const hashes = new Map(updates.map((u) => [u.n, u]));
    updates = stored.updates.map((u) => ({ ...hashes.get(u.n), ...u }));
    covered = stored.covered;
    // Storage does not need RPC to have kept the events.
    problems.push(...stored.problems);
  } else {
    problems.push(...events.problems, ...(stored?.problems ?? []));
  }

  return {
    format: REFERENCE_FORMAT,
    network: NETWORK_PASSPHRASE,
    contract,
    ...publisherOf(capture),
    origin: "live",
    readAt: new Date().toISOString(),
    numbered,
    covered,
    updates,
    headers: ledgers.headers,
    sources,
    problems: [...problems, ...ledgers.problems],
  };
}

/** Records what RPC holds for an interval right now. */
export async function recordNow(network: Network, stream: Stream): Promise<Capture> {
  const events = await network.events(stream.contract, stream.interval);
  if (!events.covered) throw new Error(events.problems.join(" "));
  return capture(stream, own(stream, events.updates), "RPC getEvents");
}

export function capture(
  stream: Stream,
  updates: Update[],
  recordedFrom: string,
): Capture {
  return {
    format: CAPTURE_FORMAT,
    network: NETWORK_PASSPHRASE,
    contract: stream.contract,
    ...publisherOf(stream),
    interval: stream.interval,
    recordedAt: new Date().toISOString(),
    recordedFrom,
    deliberateOmissions: [],
    updates,
  };
}

/** An interval of the requested length around one ledger, ending no later than now. */
export function around(ledger: number, length: number, latest: number): Interval {
  const size = Math.min(Math.max(length, 1), MAX_FRAMES);
  const last = Math.min(latest, ledger + Math.floor(size / 2));
  return { first: Math.max(1, last - size + 1), last };
}

/**
 * Opens the ledgers around one transaction. If RPC has dropped their events,
 * the transaction itself is all the capture can hold.
 */
export async function recordAround(
  network: Network,
  transaction: KnownTransaction,
): Promise<Capture> {
  const stream: Stream = {
    contract: transaction.contract,
    ...(transaction.publisher ? { publisher: transaction.publisher } : {}),
    interval: around(transaction.ledger, 17, await network.latestLedger()),
  };
  const events = await network.events(stream.contract, stream.interval);
  if (events.covered && events.covered.first <= transaction.ledger) {
    return capture(stream, own(stream, events.updates), "RPC getEvents");
  }
  const known: Update[] = transaction.successful
    ? [
        {
          ledger: transaction.ledger,
          txHash: transaction.hash,
          ...publisherOf(stream),
        },
      ]
    : [];
  return capture(stream, known, "Horizon, from the one transaction you gave");
}
