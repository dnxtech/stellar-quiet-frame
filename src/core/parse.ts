/**
 * Reads capture and reference files. These come from other people's machines,
 * so every field is checked and anything unexpected is refused with a reason.
 */

import { StrKey, xdr } from "@stellar/stellar-sdk";
import { MAX_FRAMES, NETWORK_PASSPHRASE } from "./config.ts";
import { toUpdate } from "./events.ts";
import {
  CAPTURE_FORMAT,
  REFERENCE_FORMAT,
  type Capture,
  type Header,
  type Interval,
  type Omission,
  type Reference,
  type Update,
} from "./types.ts";

export class FileError extends Error {}

type Json = Record<string, unknown>;

/**
 * Accepts this app's capture format, or the saved JSON answer of an RPC
 * `getEvents` call, which is what a simple recorder is likely to have kept.
 */
export function parseCapture(value: unknown): Capture {
  const root = object(value, "The file");
  if (root.format === CAPTURE_FORMAT) return parseOwnFormat(root);
  const result = isObject(root.result) ? root.result : root;
  if (Array.isArray(result.events)) return fromGetEvents(result.events);
  throw new FileError(
    `This is neither a ${CAPTURE_FORMAT} file nor an RPC getEvents answer.`,
  );
}

function parseOwnFormat(root: Json): Capture {
  const network = text(root.network, "network");
  if (network !== NETWORK_PASSPHRASE) {
    throw new FileError("Only Stellar Testnet captures can be checked.");
  }
  const interval = parseInterval(root.interval);
  const publisher = root.publisher === undefined ? undefined : account(root.publisher);
  const updates = list(root.updates, "updates").map(parseUpdate);
  for (const update of updates) {
    if (update.ledger < interval.first || update.ledger > interval.last) {
      throw new FileError(`Ledger ${update.ledger} is outside the capture's interval.`);
    }
    if (publisher && update.publisher !== publisher) {
      throw new FileError("An update belongs to a different publisher than the capture.");
    }
  }
  return {
    format: CAPTURE_FORMAT,
    network,
    contract: contract(root.contract),
    ...(publisher ? { publisher } : {}),
    interval,
    ...(root.recordedAt === undefined
      ? {}
      : { recordedAt: time(root.recordedAt, "recordedAt") }),
    recordedFrom: text(root.recordedFrom, "recordedFrom"),
    deliberateOmissions: list(root.deliberateOmissions ?? [], "deliberateOmissions").map(
      parseOmission,
    ),
    updates,
  };
}

function fromGetEvents(events: unknown[]): Capture {
  if (events.length === 0) {
    throw new FileError("The getEvents answer holds no events, so it names no contract.");
  }
  const contracts = new Set<string>();
  const updates = events.map((item) => {
    const event = object(item, "An event");
    contracts.add(contract(event.contractId));
    try {
      return toUpdate({
        ledger: sequence(event.ledger),
        id: text(event.id, "id"),
        txHash: hash(event.txHash, "txHash"),
        topic: list(event.topic, "topic").map((t) =>
          xdr.ScVal.fromXDR(text(t, "topic"), "base64"),
        ),
        value: xdr.ScVal.fromXDR(text(event.value, "value"), "base64"),
      });
    } catch (error) {
      if (error instanceof FileError) throw error;
      throw new FileError("An event's topic or value is not valid base64 XDR.");
    }
  });
  if (contracts.size !== 1) {
    throw new FileError("The events come from several contracts. Keep one contract.");
  }
  const ledgers = updates.map((u) => u.ledger);
  const publishers = new Set(updates.map((u) => u.publisher));
  const [publisher] = publishers.size === 1 ? publishers : [];
  return {
    format: CAPTURE_FORMAT,
    network: NETWORK_PASSPHRASE,
    contract: [...contracts][0]!,
    ...(publisher ? { publisher } : {}),
    interval: parseInterval({
      first: Math.min(...ledgers),
      last: Math.max(...ledgers),
    }),
    recordedFrom: "a saved getEvents answer",
    deliberateOmissions: [],
    updates,
  };
}

export function parseReference(value: unknown): Reference {
  const root = object(value, "The reference");
  if (root.format !== REFERENCE_FORMAT) throw new FileError("Not a reference file.");
  const publisher = root.publisher === undefined ? undefined : account(root.publisher);
  return {
    format: REFERENCE_FORMAT,
    network: text(root.network, "network"),
    contract: contract(root.contract),
    ...(publisher ? { publisher } : {}),
    // A file is always a saved observation, whatever it says about itself.
    origin: "saved",
    readAt: time(root.readAt, "readAt"),
    numbered: root.numbered === true,
    covered: root.covered === null ? null : parseInterval(root.covered),
    updates: list(root.updates, "updates").map(parseUpdate),
    headers: list(root.headers, "headers").map(parseHeader),
    sources: list(root.sources, "sources").map((s) => text(s, "sources")),
    problems: list(root.problems, "problems").map((s) => text(s, "problems")),
  };
}

function parseUpdate(value: unknown): Update {
  const item = object(value, "An update");
  const update: Update = { ledger: sequence(item.ledger) };
  if (item.id !== undefined) update.id = text(item.id, "id");
  if (item.txHash !== undefined) update.txHash = hash(item.txHash, "txHash");
  if (item.publisher !== undefined) update.publisher = account(item.publisher);
  if (item.n !== undefined) update.n = sequence(item.n);
  if (item.tone !== undefined) update.tone = count(item.tone, "tone");
  return update;
}

function parseOmission(value: unknown): Omission {
  const item = object(value, "An omission");
  return {
    ...(item.n === undefined ? {} : { n: sequence(item.n) }),
    ...(item.id === undefined ? {} : { id: text(item.id, "id") }),
    note: text(item.note, "note"),
  };
}

/** Also used on Horizon answers, after their field names are mapped. */
export function parseHeader(value: unknown): Header {
  const item = object(value, "A ledger header");
  return {
    sequence: sequence(item.sequence),
    hash: hash(item.hash, "hash"),
    closedAt: time(item.closedAt, "closedAt"),
    successful: count(item.successful, "successful"),
    failed: count(item.failed, "failed"),
  };
}

export function parseInterval(value: unknown): Interval {
  const item = object(value, "The interval");
  const first = sequence(item.first);
  const last = sequence(item.last);
  if (last < first) throw new FileError("The interval ends before it starts.");
  if (last - first + 1 > MAX_FRAMES) {
    throw new FileError(`The interval is longer than ${MAX_FRAMES} ledgers.`);
  }
  return { first, last };
}

const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function object(value: unknown, what: string): Json {
  if (!isObject(value)) throw new FileError(`${what} is not a JSON object.`);
  return value;
}

function list(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value) || value.length > 5000) {
    throw new FileError(`"${field}" must be a list of at most 5000 entries.`);
  }
  return value;
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 500) {
    throw new FileError(`"${field}" must be a short, non-empty string.`);
  }
  return value;
}

function count(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new FileError(`"${field}" must be a whole number, zero or more.`);
  }
  return value;
}

function sequence(value: unknown): number {
  const number = count(value, "ledger or update number");
  if (number < 1 || number > 0xffff_ffff) {
    throw new FileError("A ledger or update number is out of range.");
  }
  return number;
}

function time(value: unknown, field: string): string {
  const string = text(value, field);
  if (!/^\d{4}-\d\d-\d\dT[\d:.]+(Z|\+00:00)$/.test(string) || isNaN(Date.parse(string))) {
    throw new FileError(`"${field}" must be a UTC time.`);
  }
  return string;
}

function hash(value: unknown, field: string): string {
  const string = text(value, field).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(string)) {
    throw new FileError(`"${field}" must be 64 hexadecimal characters.`);
  }
  return string;
}

export function contract(value: unknown): string {
  if (typeof value !== "string" || !StrKey.isValidContract(value)) {
    throw new FileError("That is not a contract address (they start with C).");
  }
  return value;
}

export function account(value: unknown): string {
  if (typeof value !== "string" || !StrKey.isValidEd25519PublicKey(value)) {
    throw new FileError("That is not an account address (they start with G).");
  }
  return value;
}
