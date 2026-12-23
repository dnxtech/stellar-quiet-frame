/** Bundles the web app and its built-in data into dist/. */
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export async function buildWeb(): Promise<string> {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const out = join(root, "dist");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  for (const file of ["index.html", "styles.css"]) {
    cpSync(join(root, "src", "web", file), join(out, file));
  }
  cpSync(join(root, "data"), join(out, "data"), { recursive: true });
  await build({
    entryPoints: [join(root, "src", "web", "main.ts")],
    outfile: join(out, "app.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    sourcemap: true,
    logLevel: "warning",
  });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildWeb();
