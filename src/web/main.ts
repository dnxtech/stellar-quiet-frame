/** The app: open an interval, look at its blanks, then ask what they mean. */

import deployment from "../../deployment.json" with { type: "json" };
import { contractPage, MAX_FRAMES } from "../core/config.ts";
import { explain, type Explanation } from "../core/explain.ts";
import {
  account,
  contract,
  parseCapture,
  parseInterval,
  parseReference,
} from "../core/parse.ts";
import type { Capture, Frame, Reference, Update } from "../core/types.ts";
import { name, summary, title } from "../core/wording.ts";
import { around, liveReference, recordAround, recordNow } from "../net/observe.ts";
import { Testnet } from "../net/testnet.ts";
import { detail } from "./detail.ts";
import { byId, el, when } from "./dom.ts";

type Source = "demo" | "empty" | "file" | "contract" | "transaction";
type Judge = "alone" | "saved" | "live";

/** Where the capture came from, as the screen words it. */
type Origin = "SAVED CAPTURE" | "YOUR CAPTURE FILE" | "CAPTURE RECORDED JUST NOW";

interface Sheet {
  heading: string;
  kind: Origin;
  original: Capture;
  capture: Capture;
  saved: Reference | null;
  live: Reference | null;
  judge: Judge;
  explained: boolean;
  selected: number | null;
}

const network = new Testnet();
let sheet: Sheet | null = null;
/** Counts requests, so a slow answer never replaces a newer choice. */
let generation = 0;
let timer: number | undefined;

const isBeacon = async (address: string) =>
  (await network.wasmHash(address)) === deployment.wasmHash;
const status = (message: string) => (byId("status").textContent = message);
const reason = (error: unknown) =>
  error instanceof Error ? error.message.split("\n")[0]! : String(error);

function references(current: Sheet): Reference | null {
  if (current.judge === "saved") return current.saved;
  return current.judge === "live" ? current.live : null;
}

function judged(current: Sheet): Explanation {
  return explain(current.capture, references(current), {
    numberedContracts: [deployment.contractId],
  });
}

function against(current: Sheet): string {
  const { kind } = current;
  if (!current.explained) return `${kind}. Its blanks have not been explained yet.`;
  const reference = references(current);
  if (!reference) return `${kind}, judged from the capture alone. No ledger was read.`;
  return reference.origin === "live"
    ? `${kind}, judged against a LIVE LOOKUP made ${when(reference.readAt)} (${reference.sources.join(" and ") || "ledger headers only"}).`
    : `${kind}, judged against a SAVED REFERENCE read ${when(reference.readAt)}.`;
}

function frameButton(frame: Frame, current: Sheet): HTMLElement {
  const { explained } = current;
  const cell = el("span", { class: "cell" });
  const tone = frame.recorded.find((u) => u.tone !== undefined)?.tone;
  if (frame.recorded.length > 0) {
    const light = el("i");
    light.style.backgroundColor = `hsl(${tone ?? 45} 75% 62%)`;
    cell.append(light);
  }
  const numbers = frame.recorded
    .map((u) => (u.n === undefined ? "" : `#${u.n}`))
    .join(" ")
    .trim();
  const recorded = frame.recorded.length > 0;
  const label =
    explained && !(frame.verdict.kind === "update")
      ? title(frame, current.capture)
      : recorded
        ? numbers || "update"
        : "blank";
  const button = el(
    "button",
    {
      type: "button",
      class: explained ? `frame sheet-${frame.verdict.kind}` : "frame",
      "data-ledger": String(frame.ledger),
      "aria-pressed": String(current.selected === frame.ledger),
    },
    el("span", {}, String(frame.ledger)),
    cell,
    el("span", { class: "verdict" }, label),
  );
  button.addEventListener("click", () => {
    current.selected = frame.ledger;
    render();
  });
  return el("li", {}, button);
}

function render(): void {
  const current = sheet;
  byId("sheet").hidden = !current;
  if (!current) return;
  stop();
  const { capture } = current;
  const explanation = judged(current);

  byId("sheet-title").textContent = current.heading;
  byId("provenance").textContent = [
    `Ledgers ${capture.interval.first} to ${capture.interval.last}.`,
    `Recorded ${capture.recordedAt ? when(capture.recordedAt) : "at an unstated time"} from ${capture.recordedFrom}.`,
    `Contract ${capture.contract}.`,
  ].join(" ");
  byId("against").textContent = against(current);
  byId("explain").hidden = current.explained;
  byId("judge").hidden = !current.explained;
  byId("judge-saved").hidden = !current.saved;
  for (const radio of document.querySelectorAll<HTMLInputElement>("[name=judge]")) {
    radio.checked = radio.value === current.judge;
  }
  byId("frames").replaceChildren(
    ...explanation.frames.map((frame) => frameButton(frame, current)),
  );
  byId("summary").replaceChildren(
    ...(current.explained
      ? summary(explanation, capture).map((line) => el("li", {}, line))
      : []),
  );

  const selected = explanation.frames.find((f) => f.ledger === current.selected);
  const panel = byId("detail");
  if (selected && current.explained) {
    panel.replaceChildren(
      ...detail(selected, capture, references(current)),
      ...selected.recorded.filter((u) => u.n !== undefined || u.id).map(dropButton),
    );
  } else {
    panel.replaceChildren();
  }

  byId("restore").hidden = current.capture === current.original;
  const download = byId<HTMLAnchorElement>("download");
  URL.revokeObjectURL(download.href);
  download.href = URL.createObjectURL(
    new Blob([JSON.stringify(capture, null, 2)], { type: "application/json" }),
  );
}

/** Lets anyone break a good capture and see how the view reports it. */
function dropButton(update: Update): HTMLElement {
  const button = el(
    "button",
    { type: "button", class: "drop" },
    `Leave ${name(update)} out of the capture`,
  );
  button.addEventListener("click", () => {
    if (!sheet) return;
    const { capture } = sheet;
    const which = update.n === undefined ? { id: update.id! } : { n: update.n };
    sheet.capture = {
      ...capture,
      updates: capture.updates.filter((u) => u !== update),
      deliberateOmissions: [
        ...capture.deliberateOmissions,
        { ...which, note: "Removed on purpose in this browser to try the view." },
      ],
    };
    render();
  });
  return button;
}

/** Asks for a live lookup once per sheet, then shows it. */
async function useLive(current: Sheet): Promise<void> {
  if (current.live) return render();
  const request = ++generation;
  byId("against").textContent = "Looking the ledgers up on Testnet…";
  byId("explain").setAttribute("disabled", "");
  try {
    const found = await liveReference(network, current.original, deployment);
    if (request !== generation) return;
    current.live = found;
    status(found.problems.join(" "));
    render();
  } catch (error) {
    if (request !== generation) return;
    status(`Cannot verify: the live lookup failed (${reason(error)}).`);
    current.judge = "alone";
    render();
  } finally {
    byId("explain").removeAttribute("disabled");
  }
}

interface Opened {
  heading: string;
  kind: Origin;
  capture: Capture;
  saved?: Reference;
}

function show({ heading, kind, capture, saved }: Opened): void {
  sheet = {
    heading,
    kind,
    original: capture,
    capture,
    saved: saved ?? null,
    live: null,
    judge: saved ? "saved" : "live",
    explained: false,
    selected: null,
  };
  status("");
  render();
}

const json = async (path: string): Promise<unknown> => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
};

/** Runs one request to open a sheet, reporting why if it cannot. */
async function open(work: () => Promise<Opened>) {
  const request = ++generation;
  sheet = null;
  render();
  status("Opening…");
  try {
    const opened = await work();
    if (request === generation) show(opened);
  } catch (error) {
    if (request === generation) status(`Cannot verify: ${reason(error)}`);
  }
}

const builtIn = (file: "demo" | "empty", heading: string) =>
  open(async () => ({
    heading,
    kind: "SAVED CAPTURE",
    capture: parseCapture(await json(`data/${file}-capture.json`)),
    saved: parseReference(await json(`data/${file}-reference.json`)),
  }));

function choose(source: Source): void {
  for (const button of document.querySelectorAll<HTMLElement>("[data-source]")) {
    button.setAttribute("aria-pressed", String(button.dataset.source === source));
  }
  for (const form of document.querySelectorAll<HTMLElement>(".ask")) {
    form.hidden = form.dataset.for !== source;
  }
  if (source === "demo") {
    void builtIn("demo", "Demonstration capture: one update deliberately left out");
  } else if (source === "empty") {
    void builtIn("empty", "Empty ledgers: nothing happened anywhere on Testnet");
  } else {
    generation++;
    sheet = null;
    status("");
    render();
  }
}

const value = (id: string) => byId<HTMLInputElement>(id).value.trim();

function onSubmit(source: Source, handler: () => void): void {
  document
    .querySelector<HTMLFormElement>(`[data-for=${source}]`)!
    .addEventListener("submit", (event) => {
      event.preventDefault();
      handler();
    });
}

onSubmit("file", () => {});

byId<HTMLInputElement>("file").addEventListener("change", (event) => {
  const [file] = (event.target as HTMLInputElement).files ?? [];
  if (!file) return;
  void open(async () => {
    if (file.size > 1_000_000) throw new Error("The file is larger than 1 MB.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error("The file is not valid JSON.");
    }
    return {
      heading: `Your capture: ${file.name}`,
      kind: "YOUR CAPTURE FILE",
      capture: parseCapture(parsed),
    };
  });
});

onSubmit("contract", () => {
  void open(async () => {
    const address = contract(value("contract"));
    const publisher = value("publisher") ? account(value("publisher")) : null;
    const length = Number(value("length"));
    if (!Number.isInteger(length) || length < 1 || length > MAX_FRAMES) {
      throw new Error(`Choose between 1 and ${MAX_FRAMES} frames.`);
    }
    const latest = await network.latestLedger();
    let interval;
    if (value("first")) {
      const first = Number(value("first"));
      interval = parseInterval({
        first,
        last: Math.min(latest, first + length - 1),
      });
    } else {
      status("Looking for the contract's latest event…");
      const found = await network.latestEventLedger(address);
      if (found === null) {
        throw new Error(
          "RPC holds no recent event from this contract. Give a first ledger to open one anyway.",
        );
      }
      interval = around(found, length, latest);
    }
    if (publisher && !(await isBeacon(address))) {
      throw new Error("Only the beacon has publishers. Leave that field blank.");
    }
    const capture = await recordNow(network, {
      contract: address,
      ...(publisher ? { publisher } : {}),
      interval,
    });
    return {
      heading: "Your contract",
      kind: "CAPTURE RECORDED JUST NOW",
      capture,
    };
  });
});

onSubmit("transaction", () => {
  void open(async () => {
    const hash = value("hash").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      throw new Error("A transaction hash is 64 hexadecimal characters.");
    }
    const { publisher, ...found } = await network.transaction(hash);
    const capture = await recordAround(
      network,
      publisher && (await isBeacon(found.contract)) ? { ...found, publisher } : found,
    );
    const outcome = found.successful ? "succeeded" : "failed and published nothing";
    return {
      heading: `Around your transaction: ${found.method} in ledger ${found.ledger}, which ${outcome}`,
      kind: "CAPTURE RECORDED JUST NOW",
      capture,
    };
  });
});

for (const button of document.querySelectorAll<HTMLElement>("[data-source]")) {
  button.addEventListener("click", () => choose(button.dataset.source as Source));
}

byId("explain").addEventListener("click", () => {
  if (!sheet) return;
  sheet.explained = true;
  if (sheet.judge === "live") void useLive(sheet);
  else render();
});

byId("judge").addEventListener("change", (event) => {
  if (!sheet) return;
  sheet.judge = (event.target as HTMLInputElement).value as Judge;
  status("");
  if (sheet.judge === "live") void useLive(sheet);
  else render();
});

byId("restore").addEventListener("click", () => {
  if (!sheet) return;
  sheet.capture = sheet.original;
  render();
});

function stop(): void {
  window.clearInterval(timer);
  timer = undefined;
  byId("play").textContent = "Play the capture";
  byId("lamp").style.backgroundColor = "transparent";
  byId("caption").textContent = "";
}

/** Plays what a viewer of the animation would see, frame by frame. */
byId("play").addEventListener("click", () => {
  if (timer !== undefined) return stop();
  if (!sheet) return;
  const current = sheet;
  const { frames } = judged(current);
  const buttons = document.querySelectorAll(".frame");
  let index = 0;
  const step = () => {
    buttons.forEach((b, i) => b.classList.toggle("playing", i === index));
    const frame = frames[index];
    if (!frame) {
      buttons.forEach((b) => b.classList.remove("playing"));
      return stop();
    }
    const tone = frame.recorded.find((u) => u.tone !== undefined)?.tone;
    byId("lamp").style.backgroundColor = frame.recorded.length
      ? `hsl(${tone ?? 45} 75% 62%)`
      : "transparent";
    byId("caption").textContent = current.explained
      ? `${frame.ledger}: ${title(frame, current.capture)}`
      : String(frame.ledger);
    index++;
  };
  byId("play").textContent = "Stop";
  timer = window.setInterval(step, 450);
  step();
});

const beacon = byId<HTMLAnchorElement>("beacon-link");
beacon.href = contractPage(deployment.contractId);
beacon.textContent = deployment.contractId;
choose("demo");
