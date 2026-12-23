/**
 * Decides what each frame of a capture can honestly claim.
 *
 * A blank frame is never read as zero by default. It is called quiet only when
 * something positive says so: a ledger header with no transactions, an unbroken
 * run of update numbers around it, or a complete second look that found nothing.
 */

import type { Capture, Frame, Gap, Proof, Reference, Update } from "./types.ts";

export interface Explanation {
  frames: Frame[];
  /** Whether update numbers could be used as evidence. */
  numbered: boolean;
  gaps: Gap[];
  notes: string[];
}

export interface Options {
  /** Contracts known to number their updates, such as the one deployed here. */
  numberedContracts: string[];
}

export function explain(
  capture: Capture,
  reference: Reference | null,
  options: Options,
): Explanation {
  const notes: string[] = [];
  const usable = usableReference(capture, reference, notes);
  let numbered = canUseNumbers(capture, usable, options, notes);
  if (numbered && usable && contradicted(capture, usable)) {
    numbered = false;
    notes.push(
      "The capture holds an update the reference does not, so its numbers prove nothing.",
    );
  }
  const gaps = numbered ? findGaps(capture) : [];
  const headers = new Map(usable?.headers.map((h) => [h.sequence, h]));

  const frames: Frame[] = [];
  for (let ledger = capture.interval.first; ledger <= capture.interval.last; ledger++) {
    const recorded = capture.updates.filter((u) => u.ledger === ledger);
    const header = headers.get(ledger) ?? null;
    const covered = usable?.covered ?? null;
    const referenced =
      usable && covered && ledger >= covered.first && ledger <= covered.last
        ? usable.updates.filter((u) => u.ledger === ledger)
        : null;
    frames.push({ ledger, recorded, header, ...judge(ledger, recorded, referenced) });
  }

  function judge(
    ledger: number,
    recorded: Update[],
    referenced: Update[] | null,
  ): Pick<Frame, "absent" | "verdict"> {
    const header = headers.get(ledger) ?? null;
    const zero = header !== null && header.successful + header.failed === 0;
    const unknown = (reason: string, absent: Update[] = []) => ({
      absent,
      verdict: { kind: "unknown" as const, reason },
    });

    if (zero && (recorded.length > 0 || (referenced?.length ?? 0) > 0)) {
      return unknown(
        "The ledger header reports no transactions, yet an update is listed.",
      );
    }

    if (referenced) {
      const { absent, extra } = compare(recorded, referenced);
      if (extra.length > 0) {
        return unknown("The capture holds an update the reference does not.", absent);
      }
      if (absent.length > 0) {
        const deliberate = absent.every((u) => declaredOmitted(capture, u));
        return { absent, verdict: { kind: "missing", deliberate } };
      }
    }

    if (recorded.length > 0) {
      return { absent: [], verdict: { kind: "update", checked: referenced !== null } };
    }

    const proofs: Proof[] = [];
    if (zero) proofs.push("transactions");
    if (numbered && unbrokenAround(capture, ledger)) proofs.push("numbering");
    if (referenced && header) proofs.push("reference");
    if (proofs.length > 0) {
      return {
        absent: [],
        verdict: { kind: "quiet", zeroTransactions: zero, proofs },
      };
    }

    if (referenced) {
      return unknown(
        "No ledger header could be read, so it is not shown to have closed.",
      );
    }
    const gap = gaps.find(
      (g) => ledger >= (g.after?.ledger ?? -Infinity) && ledger <= g.before.ledger,
    );
    if (gap) {
      const which = gap.numbers.map((n) => `#${n}`).join(", ");
      const where = gap.after
        ? `between ledgers ${gap.after.ledger} and ${gap.before.ledger}`
        : `at or before ledger ${gap.before.ledger}`;
      const declared = gap.numbers.every((n) => declaredOmitted(capture, { ledger, n }));
      const note = declared ? " The capture says it left it out on purpose." : "";
      return unknown(
        `Update ${which} is missing somewhere ${where}. The capture alone cannot say which blank it belongs to.${note}`,
      );
    }
    if (usable) {
      return unknown("The reference does not cover this ledger.");
    }
    return unknown(
      "A capture alone cannot tell a quiet ledger from one the recorder missed.",
    );
  }

  return { frames, numbered, gaps, notes };
}

/** A reference about something else must never settle anything. */
function usableReference(
  capture: Capture,
  reference: Reference | null,
  notes: string[],
): Reference | null {
  if (!reference) return null;
  if (
    reference.network !== capture.network ||
    reference.contract !== capture.contract ||
    reference.publisher !== capture.publisher
  ) {
    notes.push(
      "The reference is about a different network, contract or publisher and was not used.",
    );
    return null;
  }
  notes.push(...reference.problems);
  return reference;
}

/**
 * Numbers are evidence only for one publisher of a contract known to number
 * without gaps, and only if the capture's own numbers rise with its ledgers.
 */
function canUseNumbers(
  capture: Capture,
  reference: Reference | null,
  options: Options,
  notes: string[],
): boolean {
  const known =
    reference?.numbered || options.numberedContracts.includes(capture.contract);
  if (!known || !capture.publisher || capture.updates.length === 0) return false;
  let previous: Update | null = null;
  for (const update of byNumber(capture.updates)) {
    if (
      update.n === undefined ||
      update.publisher !== capture.publisher ||
      (previous && (previous.n === update.n || previous.ledger > update.ledger))
    ) {
      notes.push(
        "The capture's update numbers are incomplete or out of order, so they prove nothing.",
      );
      return false;
    }
    previous = update;
  }
  return true;
}

/** True when the capture lists something the reference shows never happened. */
function contradicted(capture: Capture, reference: Reference): boolean {
  const { covered } = reference;
  if (!covered) return false;
  return capture.updates.some(
    (update) =>
      update.ledger >= covered.first &&
      update.ledger <= covered.last &&
      !reference.updates.some(
        (other) => other.ledger === update.ledger && same(update, other),
      ),
  );
}

const byNumber = (updates: Update[]) => [...updates].sort((a, b) => a.n! - b.n!);

/** True when the updates on both sides of a ledger carry consecutive numbers. */
function unbrokenAround(capture: Capture, ledger: number): boolean {
  const ordered = byNumber(capture.updates);
  const next = ordered.find((u) => u.ledger > ledger);
  if (!next) return false;
  const previous = ordered.filter((u) => u.ledger < ledger).at(-1);
  // Nothing can precede a publisher's first update.
  return previous ? next.n === previous.n! + 1 : next.n === 1;
}

function findGaps(capture: Capture): Gap[] {
  const gaps: Gap[] = [];
  let after: Update | null = null;
  for (const before of byNumber(capture.updates)) {
    const from: number | null = after ? after.n! + 1 : before.n === 1 ? 1 : null;
    if (from !== null && before.n! > from) {
      const numbers = Array.from({ length: before.n! - from }, (_, i) => from + i);
      gaps.push({ numbers, after, before });
    }
    after = before;
  }
  return gaps;
}

/** Matches two lists of updates made in the same ledger. */
function compare(recorded: Update[], referenced: Update[]) {
  const absent = [...referenced];
  const extra: Update[] = [];
  for (const update of recorded) {
    const index = absent.findIndex((other) => same(update, other));
    if (index < 0) extra.push(update);
    else absent.splice(index, 1);
  }
  return { absent, extra };
}

/** Compares by the strongest identifier both sides carry. */
function same(a: Update, b: Update): boolean {
  if (a.publisher !== undefined && b.publisher !== undefined) {
    if (a.publisher !== b.publisher) return false;
  }
  if (a.n !== undefined && b.n !== undefined) return a.n === b.n;
  if (a.id !== undefined && b.id !== undefined) return a.id === b.id;
  if (a.txHash !== undefined && b.txHash !== undefined) return a.txHash === b.txHash;
  return true;
}

export function declaredOmitted(capture: Capture, update: Update): boolean {
  return capture.deliberateOmissions.some(
    (omission) =>
      (omission.n !== undefined && omission.n === update.n) ||
      (omission.id !== undefined && omission.id === update.id),
  );
}

/** The captured updates closest to a ledger on each side. */
export function neighbours(capture: Capture, ledger: number) {
  const ordered = [...capture.updates].sort((a, b) => a.ledger - b.ledger);
  return {
    previous: ordered.filter((u) => u.ledger < ledger).at(-1) ?? null,
    next: ordered.find((u) => u.ledger > ledger) ?? null,
  };
}
