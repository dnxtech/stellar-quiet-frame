/** The panel about one frame: the claim, its reasons, its limit and its links. */

import { contractPage, ledgerUrl, transactionPage } from "../core/config.ts";
import { neighbours } from "../core/explain.ts";
import type { Capture, Frame, Header, Reference, Update } from "../core/types.ts";
import { limit, name, reasons, title } from "../core/wording.ts";
import { el, link, when } from "./dom.ts";

const headerLink = (ledger: number, text = `Ledger header ${ledger}`) =>
  link(ledgerUrl(ledger), `${text} on Horizon`);

function updateLink(update: Update): Node[] {
  if (!update.txHash) return [];
  return [link(transactionPage(update.txHash), `Transaction of ${name(update)}`)];
}

function evidence(frame: Frame, capture: Capture): Node[] {
  const items: Node[] = [headerLink(frame.ledger)];
  const { previous, next } = neighbours(capture, frame.ledger);
  if (frame.verdict.kind !== "update") {
    if (previous) {
      items.push(
        headerLink(previous.ledger, `Observed before: header ${previous.ledger}`),
      );
    }
    if (next) {
      items.push(headerLink(next.ledger, `Observed after: header ${next.ledger}`));
    }
  }
  for (const update of [...frame.recorded, ...frame.absent]) {
    items.push(...updateLink(update));
  }
  items.push(link(contractPage(capture.contract), "The contract on Stellar Expert"));
  return items;
}

function facts(header: Header, reference: Reference): Node[] {
  const from =
    reference.origin === "live"
      ? `Live lookup, ${when(reference.readAt)}`
      : `Saved reference, read ${when(reference.readAt)}`;
  const rows: [string, string][] = [
    ["Header from", from],
    ["Closed", when(header.closedAt)],
    ["Transactions", `${header.successful} successful, ${header.failed} failed`],
    ["Ledger hash", header.hash],
  ];
  return [
    el(
      "dl",
      {},
      ...rows.flatMap(([term, value]) => [el("dt", {}, term), el("dd", {}, value)]),
    ),
  ];
}

export function detail(
  frame: Frame,
  capture: Capture,
  reference: Reference | null,
): Node[] {
  return [
    el("h3", {}, `Ledger ${frame.ledger}: ${title(frame, capture)}`),
    ...reasons(frame, capture, reference).map((line) => el("p", {}, line)),
    el("p", {}, el("strong", {}, "Still unknown: "), limit(frame)),
    ...(frame.header && reference ? facts(frame.header, reference) : []),
    el("ul", {}, ...evidence(frame, capture).map((item) => el("li", {}, item))),
  ];
}
