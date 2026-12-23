/**
 * Judges a capture file from the command line.
 *
 *   npm run check -- my-capture.json            against a live lookup
 *   npm run check -- my-capture.json --alone    from the capture alone
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import deployment from "../deployment.json" with { type: "json" };
import { explain } from "../src/core/explain.ts";
import { FileError, parseCapture } from "../src/core/parse.ts";
import { summary, title } from "../src/core/wording.ts";
import { liveReference } from "../src/net/observe.ts";
import { Testnet } from "../src/net/testnet.ts";

const { values, positionals } = parseArgs({
  options: { alone: { type: "boolean" } },
  allowPositionals: true,
});
const [file] = positionals;
if (!file) {
  console.error("Usage: npm run check -- capture.json [--alone]");
  process.exit(1);
}

try {
  const capture = parseCapture(JSON.parse(readFileSync(file, "utf8")));
  const reference = values.alone
    ? null
    : await liveReference(new Testnet(), capture, deployment);
  const explanation = explain(capture, reference, {
    numberedContracts: [deployment.contractId],
  });
  console.log(
    reference
      ? `Judged against a LIVE LOOKUP made ${reference.readAt}`
      : "Judged from the SAVED CAPTURE alone",
  );
  for (const frame of explanation.frames) {
    console.log(`  ledger ${frame.ledger}  ${title(frame, capture)}`);
  }
  console.log(summary(explanation, capture).join("\n"));
} catch (error) {
  if (!(error instanceof FileError || error instanceof SyntaxError)) throw error;
  console.error(`Cannot read ${file}: ${error.message}`);
  process.exit(1);
}
