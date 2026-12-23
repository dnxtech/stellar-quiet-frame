/** The exact claims shown for a frame, shared by the app and the command line. */

import type { Explanation } from "./explain.ts";
import { declaredOmitted, neighbours } from "./explain.ts";
import type { Capture, Frame, Reference, Update } from "./types.ts";

export const name = (update: Update) =>
  update.n === undefined ? "an update" : `update #${update.n}`;

/** A capture that follows one publisher can only speak for that publisher. */
const scope = (capture: Capture) => (capture.publisher ? "publisher" : "contract");

export function title(frame: Frame, capture: Capture): string {
  const { verdict } = frame;
  switch (verdict.kind) {
    case "update":
      return "Update in this capture";
    case "quiet":
      if (verdict.zeroTransactions) return "Ledger closed · 0 transactions";
      return verdict.proofs.includes("reference")
        ? `Ledger closed · nothing from this ${scope(capture)}`
        : "Quiet · no update number is skipped";
    case "missing": {
      const what = frame.recorded.length > 0 ? "Partly missing" : "Missing";
      const why = verdict.deliberate ? " · deliberately omitted" : "";
      return `${what} from this capture${why}`;
    }
    case "unknown":
      return "Cannot verify";
  }
}

const source = (reference: Reference) =>
  reference.origin === "live" ? "live lookup" : "saved reference";

/** Why the title may be claimed, one sentence per piece of evidence. */
export function reasons(
  frame: Frame,
  capture: Capture,
  reference: Reference | null,
): string[] {
  const { verdict, header } = frame;
  if (verdict.kind === "unknown") return [verdict.reason];

  if (verdict.kind === "missing") {
    const list = frame.absent.map(name).join(", ");
    const lines = [
      `The ${source(reference!)} holds ${list} for this ledger. The capture does not.`,
      "What is missing is missing from this file, not from Stellar.",
    ];
    for (const omission of capture.deliberateOmissions) {
      if (frame.absent.some((u) => declaredOmitted(capture, u))) {
        lines.push(`The capture says: “${omission.note}”`);
        break;
      }
    }
    return lines;
  }

  if (verdict.kind === "update") {
    const lines = [
      `The capture holds ${frame.recorded.map(name).join(", ")} for this ledger.`,
    ];
    lines.push(
      verdict.checked
        ? `The ${source(reference!)} lists the same.`
        : "Nothing else was consulted, so this rests on the capture alone.",
    );
    return lines;
  }

  return verdict.proofs.map((proof) => {
    if (proof === "transactions") {
      return "The ledger header reports 0 successful and 0 failed transactions, so no contract published anything.";
    }
    if (proof === "numbering") {
      const { previous, next } = neighbours(capture, frame.ledger);
      const after = next!;
      return previous
        ? `The capture holds #${previous.n} (ledger ${previous.ledger}) and #${after.n} (ledger ${after.ledger}). This contract numbers every update, so none was made in between.`
        : `The capture holds #1 at ledger ${after.ledger}. Nothing can come before a publisher's first update.`;
    }
    const total = header!.successful + header!.failed;
    const whose = total === 0 ? "" : `, with ${total} transactions in it`;
    return `The ${source(reference!)} lists this ${scope(capture)}'s updates for the ledger and finds none. The ledger closed${whose}.`;
  });
}

/** What the frame still does not tell you. */
export function limit(frame: Frame): string {
  const { verdict } = frame;
  switch (verdict.kind) {
    case "update":
      return verdict.checked
        ? "A match shows the capture agrees with the reference, not that the value means what you think."
        : "Whether the capture is right.";
    case "quiet":
      return "Whether someone tried to publish and failed. A failed call publishes nothing.";
    case "missing":
      return "Why the recorder does not have it, unless the capture says.";
    case "unknown":
      return "Whether anything happened. Do not draw this frame as a zero.";
  }
}

export function summary(explanation: Explanation, capture: Capture): string[] {
  const count = (kind: Frame["verdict"]["kind"]) =>
    explanation.frames.filter((f) => f.verdict.kind === kind).length;
  const lines = [
    `${explanation.frames.length} frames: ${count("update")} recorded, ${count("quiet")} quiet, ${count("missing")} missing, ${count("unknown")} cannot verify.`,
  ];

  if (explanation.numbered) {
    const numbers = capture.updates.map((u) => u.n!);
    const skipped = explanation.gaps.flatMap((g) => g.numbers).map((n) => `#${n}`);
    lines.push(
      `Numbers in this capture run #${Math.min(...numbers)} to #${Math.max(...numbers)} and skip ${skipped.join(", ") || "none"}.`,
    );
  } else {
    lines.push("Update numbers are not used as evidence here.");
  }

  const omitted = capture.deliberateOmissions.length;
  if (omitted > 0) {
    lines.push(
      `This capture declares ${omitted} deliberate omission${omitted > 1 ? "s" : ""}.`,
    );
  }
  return [...lines, ...explanation.notes];
}
