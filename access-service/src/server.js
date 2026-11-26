const { createServer } = require("node:http");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { randomBytes } = require("node:crypto");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { FetchRequest, JsonRpcProvider } = require("ethers");
const { createWorkflow, limit } = require("./workflow");
const { createIpfs, readBytes } = require("./ipfs");
const { ServiceError, requireThat } = require("./errors");

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(data));
}

async function json(request) {
  requireThat(request.headers["content-type"]?.split(";")[0] === "application/json", 415, "unsupported_content_type");
  const bytes = await readBytes(request.iterator({ destroyOnReturn: false }), 8192);
  let data;
  try { data = JSON.parse(bytes); } catch { throw new ServiceError(400, "invalid_json"); }
  requireThat(data && typeof data === "object" && !Array.isArray(data), 400, "invalid_json");
  return data;
}

async function file(request) {
  const contentType = request.headers["content-type"];
  requireThat(contentType?.startsWith("multipart/form-data;"), 415, "unsupported_content_type");
  const bytes = await readBytes(request.iterator({ destroyOnReturn: false }), limit + 8192);
  let fields;
  try {
    fields = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new ServiceError(400, "invalid_multipart");
  }
  const entry = fields.get("file");
  requireThat([...fields].length === 1 && entry instanceof File, 400, "file_required");
  requireThat(entry.size <= limit, 413, "body_too_large");
  return Buffer.from(await entry.arrayBuffer());
}

function createHttpServer(workflow, origin) {
  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Vary", "Origin");
    try {
      const suppliedOrigin = request.headers.origin;
      requireThat(!suppliedOrigin || suppliedOrigin === origin, 403, "origin_denied");
      if (suppliedOrigin) response.setHeader("Access-Control-Allow-Origin", origin);
      if (request.method === "OPTIONS" && suppliedOrigin) {
        response.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
        }).end();
        return;
      }
      const path = request.url.split("?")[0];
      const token = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if (request.method === "GET" && path === "/uploads") {
        return sendJson(response, 200, await workflow.uploads(token));
      }
      requireThat(request.method === "POST", 404, "route_not_found");
      if (path === "/auth/challenge") return sendJson(response, 200, await workflow.challenge((await json(request)).wallet));
      if (path === "/auth/verify") return sendJson(response, 200, await workflow.verify(await json(request)));
      if (path === "/uploads") {
        workflow.session(token);
        const bytes = await file(request);
        try {
          return sendJson(response, 201, await workflow.upload(token, bytes));
        } finally {
          bytes.fill(0);
        }
      }
      const upload = path.match(/^\/uploads\/([a-f0-9-]{36})\/finalize$/);
      if (upload) return sendJson(response, 200, await workflow.finalize(token, upload[1], await json(request)));
      const record = path.match(/^\/records\/([0-9]{1,78})\/deliver$/);
      if (record) {
        const { bytes, finish } = await workflow.deliver(token, record[1], await json(request));
        const complete = (outcome) => {
          bytes.fill(0);
          try { finish(outcome); } catch { console.error("Unable to save delivery transport outcome."); }
        };
        if (response.destroyed) return complete("interrupted");
        response.on("finish", () => complete("sent"));
        response.on("close", () => { if (!response.writableFinished) complete("interrupted"); });
        response.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="record-${record[1]}.bin"`,
          "Content-Length": bytes.length,
        }).end(bytes);
        return;
      }
      throw new ServiceError(404, "route_not_found");
    } catch (error) {
      const expected = error instanceof ServiceError;
      if (!expected) console.error("Unexpected service failure.");
      if (!response.destroyed && !response.headersSent) {
        if (!request.complete) response.setHeader("Connection", "close");
        sendJson(response, expected ? error.status : 500, { error: expected ? error.code : "internal_error" });
      }
    }
  });
}

async function main() {
  const origin = process.env.MEDICAL_FRONTEND_ORIGIN || "http://127.0.0.1:5173";
  if (new URL(origin).origin !== origin || !/^https?:\/\//.test(origin)) throw new Error("Invalid frontend origin.");
  const data = process.env.MEDICAL_SERVICE_DATA || join(process.env.LOCALAPPDATA || homedir(), "CareLedger", "service");
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const dbPath = join(data, "records.sqlite");
  const keyPath = join(data, "wrapping.key");
  if (!existsSync(keyPath)) {
    if (existsSync(dbPath)) throw new Error("Restore wrapping.key for the existing service database.");
    writeFileSync(keyPath, randomBytes(32), { flag: "wx", mode: 0o600 });
  }
  const masterKey = readFileSync(keyPath);
  const manifest = JSON.parse(readFileSync(process.env.MEDICAL_MANIFEST || join(__dirname, "../../deployment.json"), "utf8"));
  const rpc = new FetchRequest(process.env.MEDICAL_RPC_URL || "http://127.0.0.1:8545");
  rpc.timeout = 5000;
  const provider = new JsonRpcProvider(rpc, undefined, { cacheTimeout: -1, batchMaxCount: 1 });
  const ipfs = createIpfs(process.env.MEDICAL_IPFS_URL || "http://127.0.0.1:5001");
  const workflow = await createWorkflow({ manifest, provider, ipfs, dbPath, masterKey, origin });
  const server = createHttpServer(workflow, origin);
  let cleaning;
  const cleanup = () => {
    if (!cleaning) cleaning = workflow.cleanup().catch(() => console.error("Pending IPFS cleanup will retry."))
      .finally(() => { cleaning = undefined; });
  };
  const timer = setInterval(cleanup, 60_000).unref();
  server.on("error", (error) => {
    console.error(error.code || "Unable to start access service.");
    clearInterval(timer);
    workflow.close();
    provider.destroy();
    process.exitCode = 1;
  });
  server.listen(Number(process.env.MEDICAL_SERVICE_PORT || 3001), "127.0.0.1", () => {
    console.log(`Access service listening at http://127.0.0.1:${server.address().port}`);
    cleanup();
  });
  const stop = () => {
    clearInterval(timer);
    server.close(async () => {
      await cleaning;
      workflow.close();
      provider.destroy();
    });
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

if (require.main === module) main().catch((error) => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});

module.exports = { createHttpServer };
