/** The part of README.md that records what is on Testnet, written from deployment.json. */

interface Deployment {
  contractId: string;
  wasmHash: string;
  publisher: string;
  uploadTx: string;
  createTx: string;
  liveUntilLedger: number;
  droppedUpdate: number | undefined;
  interval: { first: number; last: number };
  beats: { n: number; tone: number; ledger: number; txHash: string }[];
}

const START = "<!-- deployment:start -->";
const END = "<!-- deployment:end -->";
const EXPLORER = "https://stellar.expert/explorer/testnet";

const tx = (hash: string) => `[\`${hash}\`](${EXPLORER}/tx/${hash})`;

export function deploymentBlock(d: Deployment): string {
  return [
    START,
    "",
    `- Beacon contract: [\`${d.contractId}\`](${EXPLORER}/contract/${d.contractId})`,
    `- Code hash: \`${d.wasmHash}\``,
    `- Upload: ${tx(d.uploadTx)}`,
    `- Create: ${tx(d.createTx)}`,
    `- Publisher of the demonstration updates: \`${d.publisher}\``,
    `- Demonstration interval: ledgers ${d.interval.first} to ${d.interval.last}`,
    `- Contract and code kept alive to at least ledger ${d.liveUntilLedger} (about 120 days from deployment)`,
    "",
    "| Update | Ledger | Transaction |",
    "| --- | --- | --- |",
    ...d.beats.map(
      (b) =>
        `| #${b.n}${b.n === d.droppedUpdate ? " (left out of the capture)" : ""} | [${b.ledger}](https://horizon-testnet.stellar.org/ledgers/${b.ledger}) | ${tx(b.txHash)} |`,
    ),
    "",
    END,
  ].join("\n");
}

export function replaceBlock(readme: string, block: string): string {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start < 0 || end < start) throw new Error("README.md has no deployment section");
  return readme.slice(0, start) + block + readme.slice(end + END.length);
}
