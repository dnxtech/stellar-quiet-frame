/** `npm start`: build the web app and serve it. */
import { buildWeb } from "./build-web.ts";
import { serve } from "./static-server.ts";

const port = Number(process.env.PORT ?? 4305);
await serve(await buildWeb(), port);
console.log(`Quiet Frame is running at http://localhost:${port}`);
