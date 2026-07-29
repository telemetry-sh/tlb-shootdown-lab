import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS, simulate } from "./model.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = path.join(root, "public");
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml"
};

function json(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(`${JSON.stringify(payload, null, 2)}\n`);
}

async function body(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 32_768) {
      throw new RangeError("request body exceeds 32 KiB");
    }
    chunks.push(chunk);
  }
  return chunks.length === 0
    ? {}
    : JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function staticFile(requestPath, requestMethod, response) {
  const requested = requestPath === "/" ? "/index.html" : requestPath;
  const filePath = path.resolve(publicRoot, `.${decodeURIComponent(requested)}`);
  if (!filePath.startsWith(`${publicRoot}${path.sep}`)) {
    json(response, 403, { error: "forbidden" });
    return;
  }

  try {
    const details = await stat(filePath);
    if (!details.isFile()) throw new Error("not a file");
    response.writeHead(200, {
      "content-type":
        contentTypes[path.extname(filePath)] ?? "application/octet-stream",
      "content-length": details.size,
      "cache-control": "no-cache"
    });
    if (requestMethod === "HEAD") {
      response.end();
    } else {
      createReadStream(filePath).pipe(response);
    }
  } catch {
    json(response, 404, { error: "not found" });
  }
}

export function createLabServer() {
  return http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    try {
      if (request.method === "GET" && url.pathname === "/api/health") {
        json(response, 200, {
          status: "ok",
          lab: "tlb-shootdown-lab",
          runtime: process.version,
          architecture: process.arch
        });
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/simulate") {
        json(response, 200, await simulate(Object.fromEntries(url.searchParams)));
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/simulate") {
        json(response, 200, await simulate(await body(request)));
        return;
      }
      if (request.method === "GET" || request.method === "HEAD") {
        await staticFile(url.pathname, request.method, response);
        return;
      }
      json(response, 405, { error: "method not allowed" });
    } catch (error) {
      const clientError =
        error instanceof RangeError || error instanceof SyntaxError;
      json(response, clientError ? 400 : 500, {
        error: clientError ? error.message : "simulation failed"
      });
      if (!clientError) console.error(error);
    }
  });
}

async function main() {
  const command = process.argv[2] ?? "serve";
  if (command === "model") {
    process.stdout.write(`${JSON.stringify(await simulate(DEFAULTS), null, 2)}\n`);
    return;
  }
  if (command !== "serve") throw new Error(`unknown command: ${command}`);

  const port = Number.parseInt(process.env.PORT ?? "3000", 10);
  const host = process.env.HOST ?? "0.0.0.0";
  createLabServer().listen(port, host, () => {
    console.log(`tlb-shootdown-lab listening on http://${host}:${port}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
