/**
 * The real built app in the installed Google Chrome, with Testnet blocked: the
 * demonstration must work from its saved files alone.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import deployment from "../../deployment.json" with { type: "json" };
import { buildWeb } from "../../scripts/build-web.ts";
import { serve } from "../../scripts/static-server.ts";

let servers: Server[];
let browser: Browser;
let url: string;

before(async () => {
  servers = await serve(await buildWeb(), 0);
  const { port } = servers[0]!.address() as { port: number };
  url = `http://localhost:${port}/`;
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
  servers?.forEach((server) => server.close());
});

async function withPage(run: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route(/stellar\.org/, (route) => route.abort());
  try {
    await page.goto(url);
    await page.waitForSelector(".frame");
    await run(page);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const dropped = deployment.beats.find((b) => b.n === deployment.droppedUpdate)!;
const frame = (ledger: number) => `.frame[data-ledger="${ledger}"]`;
const text = async (page: Page, selector: string) =>
  (await page.textContent(selector)) ?? "";

/** Everything a viewer can see of a frame, apart from its ledger number. */
const appearance = (page: Page, ledger: number) =>
  page.$eval(frame(ledger), (button) => {
    const cell = button.querySelector(".cell")!;
    const style = getComputedStyle(cell);
    return [
      button.className,
      cell.innerHTML,
      style.background,
      style.border,
      button.querySelector(".verdict")!.textContent,
    ].join("/");
  });

test("two blanks look identical until they are explained", async () => {
  await withPage(async (page) => {
    const quiet = dropped.ledger - 1;
    assert.equal(await appearance(page, quiet), await appearance(page, dropped.ledger));
    assert.match(await text(page, "#against"), /SAVED CAPTURE.*not been explained/);

    await page.click("#explain");
    assert.notEqual(
      await appearance(page, quiet),
      await appearance(page, dropped.ledger),
    );
    assert.match(
      await text(page, frame(quiet)),
      /Ledger closed · nothing from this publisher/,
    );
    assert.match(
      await text(page, frame(dropped.ledger)),
      /Missing from this capture · deliberately omitted/,
    );
    assert.match(await text(page, "#against"), /SAVED REFERENCE/);
  });
});

test("the gap links to its neighbouring headers and the lost transaction", async () => {
  await withPage(async (page) => {
    await page.click("#explain");
    await page.click(frame(dropped.ledger));
    const links = await page.$$eval("#detail a", (all) =>
      all.map((a) => a.getAttribute("href") ?? ""),
    );
    const index = deployment.beats.indexOf(dropped);
    for (const neighbour of [
      deployment.beats[index - 1]!,
      deployment.beats[index + 1]!,
    ]) {
      assert.ok(
        links.includes(`https://horizon-testnet.stellar.org/ledgers/${neighbour.ledger}`),
      );
    }
    assert.ok(links.some((link) => link.endsWith(`/tx/${dropped.txHash}`)));
  });
});

test("from the capture alone, the gap cannot be placed", async () => {
  await withPage(async (page) => {
    await page.click("#explain");
    await page.check('input[value="alone"]');
    assert.match(await text(page, frame(dropped.ledger)), /Cannot verify/);
    assert.match(await text(page, frame(dropped.ledger - 1)), /Cannot verify/);
    await page.click(frame(dropped.ledger));
    assert.match(await text(page, "#detail"), /Update #4 is missing somewhere/);
  });
});

test("a live lookup that fails says so and claims no zero", async () => {
  await withPage(async (page) => {
    await page.click("#explain");
    await page.check('input[value="live"]');
    await page.waitForFunction(() =>
      document.querySelector("#against")?.textContent?.includes("LIVE LOOKUP"),
    );
    assert.match(await text(page, "#status"), /could not be read/);
    assert.match(await text(page, frame(dropped.ledger)), /Cannot verify/);
    assert.doesNotMatch(await text(page, "#frames"), /0 transactions/);
  });
});

test("the control ledgers read as 0 transactions", async () => {
  await withPage(async (page) => {
    await page.click('[data-source="empty"]');
    await page.waitForSelector(frame(128));
    await page.click("#explain");
    assert.match(await text(page, frame(130)), /Ledger closed · 0 transactions/);
  });
});

test("your own capture file is checked, and a broken one is explained", async () => {
  await withPage(async (page) => {
    await page.click('[data-source="file"]');
    const upload = (body: string) =>
      page.setInputFiles("#file", {
        name: "mine.json",
        mimeType: "application/json",
        buffer: Buffer.from(body),
      });
    await upload("not json");
    await page.waitForFunction(() =>
      document.querySelector("#status")?.textContent?.includes("not valid JSON"),
    );
    const example = await (await fetch(`${url}data/demo-capture.json`)).text();
    await upload(example);
    await page.waitForSelector(".frame");
    assert.match(await text(page, "#sheet-title"), /mine\.json/);
    assert.match(await text(page, "#against"), /YOUR CAPTURE FILE/);
  });
});

test("an update can be left out, downloaded and put back", async () => {
  await withPage(async (page) => {
    await page.click("#explain");
    const first = deployment.beats[0]!;
    await page.click(frame(first.ledger));
    await page.click(".drop");
    assert.match(await text(page, frame(first.ledger)), /Missing.*deliberately omitted/);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#download"),
    ]);
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const saved = JSON.parse(Buffer.concat(chunks).toString()) as {
      deliberateOmissions: { n: number }[];
    };
    assert.deepEqual(
      saved.deliberateOmissions.map((o) => o.n),
      [deployment.droppedUpdate, first.n],
    );

    await page.click("#restore");
    assert.match(await text(page, frame(first.ledger)), /#1/);
  });
});

test("fits a phone screen without sideways scrolling", async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.click("#explain");
    await page.click(frame(dropped.ledger));
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(width <= 360, `page is ${width}px wide`);
  });
});
