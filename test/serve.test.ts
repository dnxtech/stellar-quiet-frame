import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { serve } from "../scripts/static-server.ts";

const status = (port: number, path: string, host: string) =>
  new Promise<number>((resolve, reject) => {
    get({ host: "127.0.0.1", port, path, headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode!);
    }).on("error", reject);
  });

test("serves the app by either loopback name, and only its own files", async () => {
  const directory = mkdtempSync(join(tmpdir(), "quiet-frame-"));
  mkdirSync(join(directory, "data"));
  writeFileSync(join(directory, "index.html"), "hello");
  writeFileSync(join(directory, "data", "a.json"), "{}");
  const servers = await serve(directory, 0);
  const { port } = servers[0]!.address() as { port: number };
  try {
    assert.equal(await status(port, "/", `localhost:${port}`), 200);
    assert.equal(await status(port, "/", `127.0.0.1:${port}`), 200);
    assert.equal(await status(port, "/data/a.json", "localhost"), 200);
    assert.equal((await fetch(`http://localhost:${port}/`)).status, 200);
    assert.equal(await status(port, "/../package.json", "localhost"), 404);
    assert.equal(await status(port, "/%2e%2e/package.json", "localhost"), 404);
  } finally {
    servers.forEach((server) => server.close());
  }
});
