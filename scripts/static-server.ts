/** A static file server for the built app, reachable from this computer only. */
import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type RequestListener, type Server } from "node:http";
import { extname, join, relative } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function handler(directory: string): RequestListener {
  // Only files that exist when the server starts can ever be served.
  const files = new Set(
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(directory, join(entry.parentPath, entry.name))),
  );
  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const name = path === "/" ? "index.html" : path.slice(1);
    if (!files.has(name)) {
      response.writeHead(404).end("Not found");
      return;
    }
    try {
      const body = await readFile(join(directory, name));
      response.writeHead(200, {
        "Content-Type": TYPES[extname(name)]!,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(body);
    } catch {
      response.writeHead(500).end("Could not read that file");
    }
  };
}

function listen(server: Server, port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

/** Listens on both loopback addresses, since `localhost` may mean either. */
export async function serve(directory: string, port: number): Promise<Server[]> {
  const handle = handler(directory);
  const servers = [await listen(createServer(handle), port, "127.0.0.1")];
  const { port: chosen } = servers[0]!.address() as { port: number };
  try {
    servers.push(await listen(createServer(handle), chosen, "::1"));
  } catch (error) {
    // Some machines have no IPv6 loopback; 127.0.0.1 is enough there.
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") throw error;
  }
  return servers;
}
