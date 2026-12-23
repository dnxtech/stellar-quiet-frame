/** The two file formats the app reads, and the verdict it reaches per frame. */

export const CAPTURE_FORMAT = "quiet-frame/capture@1";
export const REFERENCE_FORMAT = "quiet-frame/reference@1";

export interface Interval {
  first: number;
  last: number;
}

/** One thing a contract published. */
export interface Update {
  ledger: number;
  /** RPC event id. */
  id?: string;
  txHash?: string;
  /** The next three are only present for a numbering (beacon) contract. */
  publisher?: string;
  n?: number;
  tone?: number;
}

/** An update the recorder says it left out on purpose. */
export interface Omission {
  n?: number;
  id?: string;
  note: string;
}

/** What a recorder actually received. The only thing an animation plays. */
export interface Capture {
  format: typeof CAPTURE_FORMAT;
  network: string;
  contract: string;
  /** Set when the capture follows a single publisher's stream. */
  publisher?: string;
  interval: Interval;
  /** Absent when the file does not say. */
  recordedAt?: string;
  recordedFrom: string;
  deliberateOmissions: Omission[];
  updates: Update[];
}

/** A closed ledger as Horizon reports it. */
export interface Header {
  sequence: number;
  hash: string;
  closedAt: string;
  successful: number;
  failed: number;
}

/** A second look at the same interval, to judge the capture against. */
export interface Reference {
  format: typeof REFERENCE_FORMAT;
  network: string;
  contract: string;
  publisher?: string;
  /** Looked up just now, or read from a file written earlier. */
  origin: "live" | "saved";
  readAt: string;
  /** True once the contract's code was confirmed to number its updates. */
  numbered: boolean;
  /** Ledgers for which `updates` is the complete list. */
  covered: Interval | null;
  updates: Update[];
  headers: Header[];
  /** How the updates were obtained, in words. */
  sources: string[];
  /** What could not be read, in words. */
  problems: string[];
}

export type Proof = "transactions" | "numbering" | "reference";

export type Verdict =
  /** The capture holds an update for this ledger. */
  | { kind: "update"; checked: boolean }
  /** The ledger closed and the contract published nothing. */
  | { kind: "quiet"; zeroTransactions: boolean; proofs: Proof[] }
  /** Something was published that the capture does not hold. */
  | { kind: "missing"; deliberate: boolean }
  | { kind: "unknown"; reason: string };

export interface Frame {
  ledger: number;
  /** Updates the capture holds. */
  recorded: Update[];
  /** Updates the reference holds and the capture does not. */
  absent: Update[];
  header: Header | null;
  verdict: Verdict;
}

/** A run of numbers the capture skips, and the ledgers it could belong to. */
export interface Gap {
  numbers: number[];
  after: Update | null;
  before: Update;
}
