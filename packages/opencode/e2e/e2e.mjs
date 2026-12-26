#!/usr/bin/env node
/**
 * Real end-to-end verification for pm-mode-opencode against a real local
 * `opencode serve` binary (verified on OpenCode v2.6.7).
 *
 * - Zero external API keys / zero cost: a local mock OpenAI-compatible HTTP
 *   server replies to /v1/chat/completions (SSE streaming + non-streaming).
 * - Fully isolated: XDG_CONFIG_HOME / XDG_DATA_HOME / XDG_CACHE_HOME /
 *   XDG_STATE_HOME and HOME point into a temp directory; the user's real
 *   OpenCode config is never read or modified.
 * - Uses the real plugin directory `packages/opencode` (runs build-hosts first).
 * - Cleans up temp directories and verifies no `opencode serve` child remains.
 *
 * Usage: node packages/opencode/e2e/e2e.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import process from "node:process";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(PKG_DIR, "..", "..");
const SERVER_PASSWORD = "pm-oc-e2e-local-password";
const PASSWORD = SERVER_PASSWORD;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeText(file, content) {
  mkdirp(path.dirname(file));
  fs.writeFileSync(file, content, "utf8");
}

function stripFrontmatter(raw) {
  return String(raw ?? "")
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
    .trim();
}

function findDistinctNeedle(body) {
  const lines = String(body)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (line.length < 25) continue;
    if (/^(#|[-*|>]|\d+[.)]\s|```|---)/.test(line)) continue;
    if (line.includes('"') || line.includes("\\")) continue;
    const candidate = line.slice(0, Math.min(line.length, 64));
    if (candidate.length >= 15 && body.includes(candidate)) return candidate;
  }
  for (const line of lines) {
    if (line.length >= 20) {
      const candidate = line.slice(0, 20);
      if (body.includes(candidate)) return candidate;
    }
  }
  throw new Error("unable to extract a distinctive needle from skill body");
}

function redact(text) {
  return String(text ?? "").split(PASSWORD).join("***REDACTED***");
}

function createConfig({ plugins, mockPort }) {
  const config = {
    $schema: "https://opencode.ai/config.json",
    model: "mock/local",
    permissions: [{ action: "*", resource: "*", effect: "allow" }],
    providers: {
      mock: {
        name: "Mock Local",
        package: "@opencode/ai/providers/openai-compatible",
        settings: { baseURL: `http://127.0.0.1:${mockPort}/v1`, apiKey: "dummy" },
        models: {
          local: {
            name: "Mock Local",
            capabilities: { tools: true, input: ["text"], output: ["text"] },
            limit: { context: 262144, output: 8192 },
          },
        },
      },
    },
  };
  if (Array.isArray(plugins) && plugins.length > 0) config.plugins = plugins;
  return config;
}

// ---------------------------------------------------------------------------
// Build host artifacts first so packages/opencode is always current.
// ---------------------------------------------------------------------------
function runBuildHosts() {
  const script = path.join(REPO_ROOT, "scripts", "build-hosts.mjs");
  if (!fs.existsSync(script)) throw new Error(`missing build script: ${script}`);
  const res = spawnSync(process.execPath, [script], { cwd: REPO_ROOT, encoding: "utf8", timeout: 60000 });
  if (res.status !== 0) {
    throw new Error(`build-hosts failed (status ${res.status}): ${redact(res.stderr || res.stdout).slice(0, 2000)}`);
  }
}

// ---------------------------------------------------------------------------
// Temp workspace + package assets
// ---------------------------------------------------------------------------
const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pm-oc-e2e-")));
const logsDir = mkdirp(path.join(tmpRoot, "logs"));
const projDir = mkdirp(path.join(tmpRoot, "proj"));
const probeDir = mkdirp(path.join(tmpRoot, "probe-plugin"));
const probeLogPath = path.join(logsDir, "probe.log");

let mockServer = null;
let activeServer = null;
const allServers = [];
const scenarioResults = [];
const stats = {
  commandsPassed: 0,
  skillToolCallsIssued: 0,
  skillLoadsSucceeded: 0,
  blockedCalls: 0,
};
let failureInfo = null;
let startupError = null;
let cleanupPromise = null;
let signalCleanupStarted = false;

function chmodTreeWritable(dir) {
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // ignore
  }
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) chmodTreeWritable(abs);
    else {
      try {
        fs.chmodSync(abs, 0o600);
      } catch {
        // ignore
      }
    }
  }
}

function cleanup() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    for (const server of allServers) {
      try {
        await stopServer(server);
      } catch (error) {
        console.error(`cleanup stopServer(${server.label}) error: ${error.message}`);
      }
    }
    if (mockServer) {
      const server = mockServer;
      mockServer = null;
      try {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(() => resolve()));
      } catch {
        // ignore
      }
    }
    if (fs.existsSync(tmpRoot)) {
      try {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      } catch {
        // Permission issue: recursively restore owner write permissions, then retry.
        chmodTreeWritable(tmpRoot);
        try {
          fs.rmSync(tmpRoot, { recursive: true, force: true });
        } catch (secondError) {
          console.error(`cleanup temp dir error: ${secondError.message}`);
        }
      }
    }
  })();
  return cleanupPromise;
}

// ---------------------------------------------------------------------------
// Mock OpenAI-compatible server
// ---------------------------------------------------------------------------
const mockState = {
  requestCount: 0,
  completionCount: 0,
  toolCallSeq: 0,
  requests: [],
  notes: {},
  b1: null,
  b2: null,
  c: null,
  d: null,
  e: null,
  f: null,
  unhandled: 0,
  forcedFailures: 0,
};

let NEEDLES = null;

function textOfMessage(message) {
  if (!message || typeof message !== "object") return "";
  const content = message.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (!part || typeof part !== "object") return "";
        if (typeof part.text === "string") return part.text;
        if (typeof part.content === "string") return part.content;
        return "";
      })
      .join("\n");
  }
  if (content == null) return "";
  return JSON.stringify(content);
}

function toolNameOf(tool) {
  if (typeof tool === "string") return tool;
  if (!tool || typeof tool !== "object") return null;
  if (typeof tool.name === "string") return tool.name;
  if (tool.function && typeof tool.function.name === "string") return tool.function.name;
  if (tool.tool && typeof tool.tool.name === "string") return tool.tool.name;
  return null;
}

function extractBaseDir(text) {
  const matches = [...String(text || "").matchAll(/Base directory for this skill: ([^\r\n]+)/g)];
  if (matches.length === 0) return null;
  return matches[matches.length - 1][1].trim();
}

function nextToolCall(name, args) {
  mockState.toolCallSeq += 1;
  stats.skillToolCallsIssued += 1;
  return { id: `call_pm_e2e_${mockState.toolCallSeq}`, name, args };
}

function sendMockCompletion(res, body, { text, toolCall }) {
  mockState.completionCount += 1;
  const id = `chatcmpl-mock-${mockState.completionCount}`;
  const created = Math.floor(Date.now() / 1000);
  const model = body.model || "local";

  if (body.stream) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const send = (delta, finishReason = null) => {
      const chunk = {
        id,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{ index: 0, delta: delta || {}, finish_reason: finishReason }],
      };
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    };
    send({ role: "assistant" }, null);
    if (toolCall) {
      send(
        {
          tool_calls: [
            {
              index: 0,
              id: toolCall.id,
              type: "function",
              function: { name: toolCall.name, arguments: JSON.stringify(toolCall.args) },
            },
          ],
        },
        null
      );
      send({}, "tool_calls");
    } else {
      send({ content: text }, null);
      send({}, "stop");
    }
    res.write("data: [DONE]\n\n");
    res.end();
    return;
  }

  const message = { role: "assistant" };
  let finishReason = "stop";
  if (toolCall) {
    message.tool_calls = [
      {
        id: toolCall.id,
        type: "function",
        function: { name: toolCall.name, arguments: JSON.stringify(toolCall.args) },
      },
    ];
    finishReason = "tool_calls";
  } else {
    message.content = text;
  }
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ id, object: "chat.completion", created, model, choices: [{ index: 0, message, finish_reason: finishReason }] }));
}

function handleMockRequest(req, res) {
  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    try {
      if (req.method === "GET" && /\/models(?:\?|$)/.test(req.url || "")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "local", object: "model" }] }));
        return;
      }
      if (req.method !== "POST" || !/\/chat\/completions(?:\?|$)/.test(req.url || "")) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: `unknown mock route ${req.method} ${req.url}` } }));
        return;
      }
      let body = {};
      try {
        body = JSON.parse(raw || "{}");
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "invalid json" } }));
        return;
      }

      const messages = Array.isArray(body.messages) ? body.messages : [];
      const toolNames = Array.isArray(body.tools) ? body.tools.map(toolNameOf).filter(Boolean) : [];
      const systemMessages = messages.filter((m) => m && (m.role === "system" || m.role === "developer"));
      const systemText = systemMessages.map(textOfMessage).join("\n");
      const userMessages = messages.filter((m) => m && m.role === "user");
      const userTexts = userMessages.map(textOfMessage);
      const allUserText = userTexts.join("\n");
      const lastUserText = userTexts.length > 0 ? userTexts[userTexts.length - 1] : "";
      const toolMsgs = messages.filter((m) => m && m.role === "tool").map(textOfMessage);
      const latestToolText = toolMsgs.length > 0 ? toolMsgs[toolMsgs.length - 1] : "";
      const hasToolMessage = toolMsgs.length > 0;
      const nonSystemText = messages
        .filter((m) => m && m.role !== "system" && m.role !== "developer")
        .map(textOfMessage)
        .join("\n");

      const systemHasPersona = systemText.includes(NEEDLES.personaMarker);
      const systemHasAlwaysBeCoaching = systemText.includes("Always Be Coaching");

      // Deterministic provider failure used by scenario E2 to verify command
      // execute() failures propagate to the OpenCode command API. Use a
      // non-retryable 400 so OpenCode does not spend time retrying 5xx.
      if (lastUserText.includes("E2E_FORCE_PROMPT_HTTP_500")) {
        mockState.forcedFailures += 1;
        mockState.requestCount += 1;
        mockState.requests.push({
          seq: mockState.requestCount,
          scenario: "E2-forced-failure",
          stream: Boolean(body.stream),
          model: body.model || null,
          toolNames,
          hasPmSkillTool: toolNames.includes("pm_skill"),
          systemHasPersona,
          systemHasAlwaysBeCoaching,
          messageRoles: messages.map((m) => m && m.role),
          messageCount: messages.length,
          lastUserChars: lastUserText.length,
          hasToolMessage,
          toolMessageLens: toolMsgs.map((t) => t.length),
          reply: "HTTP 400 forced failure",
        });
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "forced mock failure for command error propagation" } }));
        return;
      }

      let scenario = "unhandled";
      let textReply = null;
      let toolCall = null;

      if (allUserText.includes("TRIGGER_INTERNAL_LOAD")) {
        scenario = hasToolMessage ? "B1-internal-second" : "B1-internal-first";
        if (hasToolMessage) {
          const hasNeedle = latestToolText.includes(NEEDLES.problemBody);
          const hasSkillPrd = allUserText.includes('<skill_content name="pm-write-prd">');
          const keptPrdNeedle = allUserText.includes(NEEDLES.prdBody);
          const userSkillKept = hasSkillPrd && keptPrdNeedle && allUserText.length > 2000;
          mockState.b1 = {
            hasNeedle,
            userSkillKept,
            toolLen: latestToolText.length,
            systemHasPersona,
          };
          if (hasNeedle) stats.skillLoadsSucceeded += 1;
          textReply = `INTERNAL_OK:${hasNeedle}:USER_SKILL_KEPT:${userSkillKept}`;
        } else if (!systemHasPersona) {
          textReply = "INTERNAL_SYS_NOT_PM";
        } else {
          toolCall = nextToolCall("pm_skill", { name: "problem-statement" });
        }
      } else if (allUserText.includes("TRIGGER_LARGE_LOAD")) {
        scenario = hasToolMessage ? "B2-large-second" : "B2-large-first";
        if (hasToolMessage) {
          const toolLen = latestToolText.length;
          const hasNeedle = latestToolText.includes(NEEDLES.largeBody);
          const ok = toolLen > 40000 && hasNeedle;
          mockState.b2 = { toolLen, hasNeedle, ok, systemHasPersona };
          if (ok) stats.skillLoadsSucceeded += 1;
          textReply = `LARGE_OK:${ok}`;
        } else {
          toolCall = nextToolCall("pm_skill", { name: "ai-shaped-readiness-advisor" });
        }
      } else if (allUserText.includes("NON_PM_CHECK")) {
        scenario = "C-non-pm";
        const hasPmSkillTool = toolNames.includes("pm_skill");
        const clean = !hasPmSkillTool && !systemHasPersona && !systemHasAlwaysBeCoaching;
        mockState.c = { clean, toolNames, hasPmSkillTool, systemHasPersona, systemHasAlwaysBeCoaching };
        textReply = `NON_PM_CLEAN:${clean}`;
      } else if (allUserText.includes("FORCE_CALL_PM_SKILL")) {
        scenario = hasToolMessage ? "D-force-second" : "D-force-first";
        if (hasToolMessage) {
          const leaked = nonSystemText.includes(NEEDLES.problemBody);
          mockState.d = {
            leaked,
            toolSnippet: latestToolText.slice(0, 600),
            toolCount: toolMsgs.length,
            toolLen: latestToolText.length,
            systemHasPersona,
          };
          if (leaked) stats.skillLoadsSucceeded += 1;
          else stats.blockedCalls += 1;
          textReply = `LEAK:${leaked}`;
        } else {
          toolCall = nextToolCall("pm_skill", { name: "problem-statement" });
        }
      } else if (allUserText.includes("OVERRIDE_TRIGGER")) {
        scenario = hasToolMessage ? "E-override-second" : "E-override-first";
        if (hasToolMessage) {
          const baseDir = extractBaseDir(latestToolText);
          const hasMarker = latestToolText.includes("PROJECT_OVERRIDE_MARKER_12345");
          const expected = path.join(projDir, ".opencode", "skills", "problem-statement");
          const baseOk = baseDir === expected;
          const hit = hasMarker && baseOk;
          mockState.e = { hit, hasMarker, baseDir, expected, systemHasPersona };
          if (hit) stats.skillLoadsSucceeded += 1;
          textReply = `OVERRIDE_HIT:${hit}`;
        } else {
          toolCall = nextToolCall("pm_skill", { name: "problem-statement" });
        }
      } else if (allUserText.includes("SECOND_NOPLUGIN")) {
        scenario = "F-second-noplugin";
        const hasPmSkillTool = toolNames.includes("pm_skill");
        const clean = !hasPmSkillTool && !systemHasPersona;
        mockState.f = { clean, toolNames, hasPmSkillTool, systemHasPersona };
        textReply = `SECOND_CLEAN:${clean}`;
      } else if (
        lastUserText.includes("场景材料：客服标签需求。") &&
        /<skill_content name="[^"]+">/.test(lastUserText)
      ) {
        scenario = "A-command";
        const name = lastUserText.match(/<skill_content name="([^"]+)">/)[1];
        const baseDir = extractBaseDir(lastUserText);
        const baseOk = Boolean(baseDir && baseDir.replace(/\\/g, "/").endsWith(`/skills/${name}`));
        textReply = `CMD_OK:${name}:BASE_OK:${baseOk}`;
      } else {
        scenario = "unhandled";
        mockState.unhandled += 1;
        textReply = "MOCK_UNHANDLED";
      }

      mockState.requestCount += 1;
      mockState.requests.push({
        seq: mockState.requestCount,
        scenario,
        stream: Boolean(body.stream),
        model: body.model || null,
        toolNames,
        hasPmSkillTool: toolNames.includes("pm_skill"),
        systemHasPersona,
        systemHasAlwaysBeCoaching,
        messageRoles: messages.map((m) => m && m.role),
        messageCount: messages.length,
        lastUserChars: lastUserText.length,
        hasToolMessage,
        toolMessageLens: toolMsgs.map((t) => t.length),
        reply: toolCall ? `tool_call:${toolCall.name}:${JSON.stringify(toolCall.args)}` : String(textReply).slice(0, 180),
      });

      sendMockCompletion(res, body, { text: textReply, toolCall });
    } catch (error) {
      mockState.notes.mockHandlerError = String(error && error.stack ? error.stack : error);
      try {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: String(error && error.message ? error.message : error) } }));
      } catch {
        // ignore
      }
    }
  });
}

// ---------------------------------------------------------------------------
// HTTP + server process helpers
// ---------------------------------------------------------------------------
const authHeader = `Basic ${Buffer.from(`opencode:${SERVER_PASSWORD}`).toString("base64")}`;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function httpRequest(port, method, pathname, body, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), "utf8");
    const headers = { Authorization: authHeader };
    if (payload) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = payload.length;
    }
    const req = http.request(
      { host: "127.0.0.1", port, path: pathname, method, headers, timeout: timeoutMs },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          text += chunk;
        });
        res.on("end", () => {
          let parsed = null;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            parsed = text;
          }
          resolve({ status: res.statusCode, body: parsed, raw: text });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error(`HTTP timeout after ${timeoutMs}ms: ${method} ${pathname}`));
    });
    req.on("error", (error) => reject(error));
    if (payload) req.write(payload);
    req.end();
  });
}

async function apiRaw(method, pathname, body, { timeoutMs = 30000 } = {}) {
  if (!activeServer) throw new Error("no active opencode server");
  return httpRequest(activeServer.port, method, pathname, body, timeoutMs);
}

async function api(method, pathname, body, options) {
  const res = await apiRaw(method, pathname, body, options);
  if (res.status < 200 || res.status >= 300) {
    const detail = typeof res.raw === "string" ? res.raw.slice(0, 1000) : JSON.stringify(res.body).slice(0, 1000);
    const error = new Error(`${method} ${pathname} -> HTTP ${res.status}: ${detail}`);
    error.status = res.status;
    error.response = res;
    throw error;
  }
  return res.body;
}

function buildIsolatedServerEnv(dirs) {
  const env = { ...process.env };
  // Drop any inherited OpenCode config overrides so the test server can never
  // read external/user configuration (all OPENCODE_CONFIG* variants).
  for (const key of Object.keys(env)) {
    if (key.startsWith("OPENCODE_CONFIG")) delete env[key];
  }
  env.XDG_CONFIG_HOME = dirs.cfg;
  env.XDG_DATA_HOME = dirs.data;
  env.XDG_CACHE_HOME = dirs.cache;
  env.XDG_STATE_HOME = dirs.state;
  env.HOME = dirs.home;
  env.OPENCODE_SERVER_PASSWORD = SERVER_PASSWORD;
  return env;
}

async function startServer({ label, dirs, cwd }) {
  const port = await getFreePort();
  const env = buildIsolatedServerEnv(dirs);
  const outPath = path.join(logsDir, `${label}.out.log`);
  const errPath = path.join(logsDir, `${label}.err.log`);
  const outFd = fs.openSync(outPath, "a");
  const errFd = fs.openSync(errPath, "a");
  let proc;
  try {
    proc = spawn("opencode", ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd,
      env,
      stdio: ["ignore", outFd, errFd],
    });
  } catch (error) {
    try {
      fs.closeSync(outFd);
    } catch {
      // ignore
    }
    try {
      fs.closeSync(errFd);
    } catch {
      // ignore
    }
    throw new Error(`opencode serve (${label}) could not be spawned: ${error.message}`);
  }
  fs.closeSync(outFd);
  fs.closeSync(errFd);

  let rejectSpawnError;
  const spawnErrorPromise = new Promise((_resolve, reject) => {
    rejectSpawnError = reject;
  });
  // Avoid unhandled rejection if an error event fires after startup completed.
  spawnErrorPromise.catch(() => {});

  const server = {
    label,
    port,
    proc,
    pid: proc.pid || null,
    outPath,
    errPath,
    exited: false,
    exitCode: null,
    exitSignal: null,
    spawnError: null,
    orphanAlive: false,
    stopPromise: null,
  };
  const spawnError = (error) => {
    server.spawnError = error;
    server.exited = true;
    if (!startupError) startupError = error;
    const wrapped = new Error(
      `opencode serve (${label}) failed to start: ${error && error.message ? error.message : String(error)}. ` +
        "请确认 opencode 已安装并在 PATH 中可用。"
    );
    if (rejectSpawnError) {
      rejectSpawnError(wrapped);
      rejectSpawnError = null;
    }
    return wrapped;
  };
  proc.on("error", spawnError);
  proc.on("exit", (code, signal) => {
    server.exited = true;
    server.exitCode = code;
    server.exitSignal = signal;
  });
  allServers.push(server);

  const deadline = Date.now() + 30000;
  let info = null;
  while (Date.now() < deadline) {
    if (server.spawnError) {
      throw new Error(
        `opencode serve (${label}) failed to start: ${server.spawnError.message}. 请确认 opencode 已安装并在 PATH 中可用。`
      );
    }
    if (server.exited) {
      const tail = readLogTail(server);
      throw new Error(`opencode serve (${label}) exited early (code=${server.exitCode}, signal=${server.exitSignal}).\n${tail}`);
    }
    try {
      const res = await httpRequest(port, "GET", "/api/info", undefined, 3000);
      if (res.status === 200) {
        info = res.body;
        break;
      }
    } catch {
      // keep polling
    }
    try {
      await Promise.race([sleep(250), spawnErrorPromise]);
    } catch (error) {
      throw error;
    }
  }
  if (!info) {
    if (server.spawnError) {
      throw new Error(
        `opencode serve (${label}) failed to start: ${server.spawnError.message}. 请确认 opencode 已安装并在 PATH 中可用。`
      );
    }
    throw new Error(`opencode serve (${label}) did not become ready within 30s.\n${readLogTail(server)}`);
  }
  server.info = info;
  activeServer = server;
  return server;
}

function readLogTail(server, maxChars = 3000) {
  const chunks = [];
  for (const file of [server.errPath, server.outPath]) {
    try {
      if (fs.existsSync(file)) chunks.push(fs.readFileSync(file, "utf8").slice(-maxChars));
    } catch {
      // ignore
    }
  }
  return redact(chunks.join("\n--- stdout ---\n")).slice(-maxChars * 2);
}

async function stopServer(server) {
  if (!server || !server.proc) return;
  if (server.stopPromise) return server.stopPromise;
  server.stopPromise = (async () => {
    if (!server.exited) {
      try {
        server.proc.kill("SIGTERM");
      } catch {
        // ignore: child may not have spawned successfully or already exited
      }
      const termDeadline = Date.now() + 5000;
      while (!server.exited && Date.now() < termDeadline) await sleep(100);
      if (!server.exited) {
        try {
          server.proc.kill("SIGKILL");
        } catch {
          // ignore
        }
        const killDeadline = Date.now() + 3000;
        while (!server.exited && Date.now() < killDeadline) await sleep(100);
      }
    }
    if (server.pid) {
      const ps = spawnSync("ps", ["-p", String(server.pid), "-o", "pid="], { encoding: "utf8" });
      server.orphanAlive = ps.status === 0 && String(ps.stdout || "").trim().length > 0;
    }
    if (activeServer === server) activeServer = null;
  })();
  return server.stopPromise;
}

// ---------------------------------------------------------------------------
// OpenCode API helpers
// ---------------------------------------------------------------------------
function unwrap(body) {
  if (body && typeof body === "object" && !Array.isArray(body) && "data" in body) return body.data;
  return body;
}

async function createSession(agent, title) {
  const res = await api("POST", "/api/session", { location: { directory: projDir }, agent, title });
  const data = unwrap(res);
  if (!data || typeof data.id !== "string") {
    throw new Error(`POST /api/session did not return a session id: ${JSON.stringify(res).slice(0, 400)}`);
  }
  return data.id;
}

async function getSession(sessionID) {
  const res = await api("GET", `/api/session/${sessionID}`);
  return unwrap(res);
}

async function getContext(sessionID) {
  const res = await api("GET", `/api/session/${sessionID}/context`);
  const data = unwrap(res);
  if (!Array.isArray(data)) throw new Error(`context for ${sessionID} is not an array: ${JSON.stringify(res).slice(0, 300)}`);
  return data;
}

function countIdle(entries) {
  return entries.filter((entry) => entry && entry.type === "idle").length;
}

async function waitForIdle(sessionID, previousIdleCount, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastEntries = [];
  while (Date.now() < deadline) {
    lastEntries = await getContext(sessionID);
    const idleEntries = lastEntries.filter((entry) => entry && entry.type === "idle");
    if (idleEntries.length > previousIdleCount) {
      return { entries: lastEntries, idle: idleEntries[idleEntries.length - 1], idleCount: idleEntries.length };
    }
    await sleep(200);
  }
  throw new Error(
    `timeout waiting for idle in session ${sessionID} after ${timeoutMs}ms; entries=${JSON.stringify(lastEntries).slice(0, 1000)}`
  );
}

function assistantTexts(entries) {
  const out = [];
  for (const entry of entries) {
    if (!entry || entry.type !== "assistant") continue;
    let text = "";
    if (typeof entry.content === "string") text = entry.content;
    else if (Array.isArray(entry.content)) {
      text = entry.content
        .map((part) => {
          if (typeof part === "string") return part;
          if (!part || typeof part !== "object") return "";
          if (typeof part.text === "string") return part.text;
          if (typeof part.content === "string") return part.content;
          return "";
        })
        .join("");
    }
    if (text.trim()) out.push({ agent: entry.agent || null, text });
  }
  return out;
}

function lastAssistantText(entries) {
  const texts = assistantTexts(entries);
  return texts.length > 0 ? texts[texts.length - 1].text : "";
}

// ---------------------------------------------------------------------------
// Scenario runner
// ---------------------------------------------------------------------------
async function runScenario(name, fn) {
  const start = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - start;
    scenarioResults.push({ name, status: "PASS", ms, detail: detail || "" });
    console.log(`PASS  ${name} (${ms}ms)${detail ? ` — ${detail}` : ""}`);
    return true;
  } catch (error) {
    const ms = Date.now() - start;
    scenarioResults.push({ name, status: "FAIL", ms, detail: error && error.message ? error.message : String(error) });
    console.error(`FAIL  ${name} (${ms}ms) — ${error && error.message ? error.message : String(error)}`);
    throw error;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  runBuildHosts();

  const manifest = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "pm-manifest.json"), "utf8"));
  const personaText = fs.readFileSync(path.join(PKG_DIR, "persona.md"), "utf8");
  const personaMarker = "产品经理模式（PM Mode）核心人设";
  assert(personaText.includes(personaMarker), "persona.md missing expected marker");

  const problemBody = stripFrontmatter(fs.readFileSync(path.join(PKG_DIR, "skills", "problem-statement", "SKILL.md"), "utf8"));
  const prdBody = stripFrontmatter(fs.readFileSync(path.join(PKG_DIR, "skills", "pm-write-prd", "SKILL.md"), "utf8"));
  const largeBody = stripFrontmatter(
    fs.readFileSync(path.join(PKG_DIR, "skills", "ai-shaped-readiness-advisor", "SKILL.md"), "utf8")
  );
  NEEDLES = {
    personaMarker,
    problemBody: findDistinctNeedle(problemBody),
    prdBody: findDistinctNeedle(prdBody),
    largeBody: findDistinctNeedle(largeBody),
  };

  const backendNames = manifest.skills.filter((s) => !s.userInvocable).map((s) => s.name);
  assert(backendNames.length === 77, `expected 77 backend skills, got ${backendNames.length}`);
  assert(!manifest.userVisibleNames.includes("problem-statement"), "problem-statement must be a backend-only skill");

  // Probe plugin: records ctx.session.get({ sessionID }) shape once.
  writeText(
    path.join(probeDir, "package.json"),
    JSON.stringify({ name: "pm-e2e-probe", version: "0.1.0", type: "module", exports: { ".": "./index.mjs" } }, null, 2)
  );
  writeText(
    path.join(probeDir, "index.mjs"),
    `import fs from "node:fs";
const logPath = ${JSON.stringify(probeLogPath)};
function log(obj) { fs.appendFileSync(logPath, JSON.stringify(obj) + "\\n"); }
export default {
  id: "pm-e2e-probe",
  async setup(ctx) {
    log({ event: "setup", version: ctx.app && ctx.app.version, ctxKeys: Object.keys(ctx), location: ctx.location });
    await ctx.command.transform((editor) => {
      editor.add({
        name: "pm-e2e-probe",
        description: "Probe OpenCode plugin ctx.session.get shape",
        execute: async (args) => {
          let result = null;
          let error = null;
          try {
            result = await ctx.session.get({ sessionID: args.sessionID });
          } catch (e) {
            error = String((e && e.stack) || e);
          }
          log({
            event: "session-get",
            error,
            topKeys: result && typeof result === "object" ? Object.keys(result) : null,
            hasDataWrapper: Boolean(result && typeof result === "object" && "data" in result),
            locationDirectory: result && result.location && result.location.directory,
            dataLocationDirectory: result && result.data && result.data.location && result.data.location.directory,
            directory: result && result.directory,
          });
        },
      });
    });
  },
};
`
  );

  // Local mock OpenAI server
  mockServer = http.createServer(handleMockRequest);
  await new Promise((resolve, reject) => {
    mockServer.once("error", reject);
    mockServer.listen(0, "127.0.0.1", resolve);
  });
  const mockPort = mockServer.address().port;

  // First server dirs + project config (with our real package plugin + probe plugin)
  const dirs1 = {
    cfg: mkdirp(path.join(tmpRoot, "cfg")),
    data: mkdirp(path.join(tmpRoot, "data")),
    cache: mkdirp(path.join(tmpRoot, "cache")),
    state: mkdirp(path.join(tmpRoot, "state")),
    home: mkdirp(path.join(tmpRoot, "home")),
  };
  writeText(
    path.join(projDir, ".opencode", "opencode.json"),
    JSON.stringify(createConfig({ plugins: [PKG_DIR, probeDir], mockPort }), null, 2)
  );

  const server1 = await startServer({ label: "server1", dirs: dirs1, cwd: projDir });
  console.log(`server1 ready on 127.0.0.1:${server1.port} (info version=${server1.info && server1.info.version})`);

  // Verify plugin setup version and ctx.session.get shape via probe plugin.
  const probeSessionID = await createSession("build", "probe-shape");
  await api("POST", `/api/session/${probeSessionID}/command`, { name: "pm-e2e-probe", text: "probe" });
  const probeDeadline = Date.now() + 5000;
  let probeLines = [];
  while (Date.now() < probeDeadline) {
    if (fs.existsSync(probeLogPath)) {
      probeLines = fs
        .readFileSync(probeLogPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      if (probeLines.some((line) => line.event === "session-get")) break;
    }
    await sleep(150);
  }
  const probeSetup = probeLines.find((line) => line.event === "setup");
  const probeShape = probeLines.find((line) => line.event === "session-get");
  assert(probeSetup, "probe plugin setup was not observed");
  assert(probeShape, "probe plugin session.get shape was not observed");
  assert(!probeShape.error, `ctx.session.get threw: ${probeShape.error}`);
  const observedSessionDir = probeShape.locationDirectory || probeShape.dataLocationDirectory || probeShape.directory;
  assert(
    observedSessionDir === projDir,
    `ctx.session.get directory mismatch: observed=${JSON.stringify(observedSessionDir)} expected=${projDir}`
  );
  console.log(
    `ctx.session.get shape: topKeys=${JSON.stringify(probeShape.topKeys)} hasDataWrapper=${probeShape.hasDataWrapper} location.directory=${probeShape.locationDirectory}`
  );
  console.log(`plugin ctx.app.version=${probeSetup.version}`);

  // --------------------------------------------------------------- Scenario A
  await runScenario("A: 24/24 slash commands execute and switch session to pm", async () => {
    const failures = [];
    let passed = 0;
    for (const name of manifest.userVisibleNames) {
      try {
        const sessionID = await createSession("build", `cmd-${name}`);
        const before = await getContext(sessionID);
        const prevIdle = countIdle(before);
        await api("POST", `/api/session/${sessionID}/command`, { name, text: "场景材料：客服标签需求。" });
        const { entries, idle } = await waitForIdle(sessionID, prevIdle, 30000);
        const finalText = lastAssistantText(entries);
        const session = await getSession(sessionID);
        const expected = `CMD_OK:${name}:BASE_OK:true`;
        const ok = idle.outcome === "succeeded" && finalText === expected && session.agent === "pm";
        if (ok) {
          passed += 1;
        } else {
          failures.push({
            name,
            idleOutcome: idle.outcome,
            finalText: finalText.slice(0, 160),
            agent: session.agent,
            expected,
          });
        }
      } catch (error) {
        failures.push({ name, error: error.message });
      }
    }
    stats.commandsPassed = passed;
    if (failures.length > 0) {
      throw new Error(`command failures ${failures.length}/24: ${JSON.stringify(failures.slice(0, 3))}`);
    }
    return `${passed}/24 commands; each switched agent build->pm and returned CMD_OK:<name>:BASE_OK:true`;
  });

  // --------------------------------------------------------------- Scenario B
  await runScenario("B1: /pm-write-prd + pm_skill backend load problem-statement keeps user skill intact", async () => {
    const sessionID = await createSession("build", "b1-internal");
    const before = await getContext(sessionID);
    const prevIdle = countIdle(before);
    await api("POST", `/api/session/${sessionID}/command`, {
      name: "pm-write-prd",
      text: "场景材料：客服标签需求。 TRIGGER_INTERNAL_LOAD",
    });
    const { entries, idle } = await waitForIdle(sessionID, prevIdle, 45000);
    const finalText = lastAssistantText(entries);
    const session = await getSession(sessionID);
    assert(idle.outcome === "succeeded", `expected idle outcome succeeded, got ${idle.outcome}`);
    assert(finalText === "INTERNAL_OK:true:USER_SKILL_KEPT:true", `unexpected final text: ${finalText}`);
    assert(session.agent === "pm", `session agent should be pm, got ${session.agent}`);
    assert(mockState.b1 && mockState.b1.hasNeedle === true, "mock did not observe problem-statement body needle in tool result");
    assert(mockState.b1.userSkillKept === true, "mock did not observe injected pm-write-prd skill text in user message");
    assert(mockState.b1.systemHasPersona === true, "PM persona missing from B1 system prompt");
    return `final=${finalText}; tool result length=${mockState.b1.toolLen}; problem-statement needle found; pm-write-prd envelope kept`;
  });

  await runScenario("B2: largest skill ai-shaped-readiness-advisor loads without truncation", async () => {
    const sessionID = await createSession("pm", "b2-large");
    const before = await getContext(sessionID);
    const prevIdle = countIdle(before);
    await api("POST", `/api/session/${sessionID}/prompt`, {
      text: "请加载最长技能做检查 TRIGGER_LARGE_LOAD",
      delivery: "steer",
    });
    const { entries, idle } = await waitForIdle(sessionID, prevIdle, 45000);
    const finalText = lastAssistantText(entries);
    assert(idle.outcome === "succeeded", `expected idle outcome succeeded, got ${idle.outcome}`);
    assert(finalText === "LARGE_OK:true", `unexpected final text: ${finalText}`);
    assert(mockState.b2 && mockState.b2.toolLen > 40000, `large tool result length too small: ${mockState.b2 && mockState.b2.toolLen}`);
    assert(mockState.b2.hasNeedle === true, "large skill distinctive needle missing from tool result");
    assert(mockState.b2.systemHasPersona === true, "PM persona missing from B2 system prompt");
    return `final=${finalText}; tool message chars=${mockState.b2.toolLen} (>40000, not truncated); needle found`;
  });

  // --------------------------------------------------------------- Scenario C
  await runScenario("C: non-PM build session has no pm_skill tool and no PM persona", async () => {
    const sessionID = await createSession("build", "c-non-pm");
    const before = await getContext(sessionID);
    const prevIdle = countIdle(before);
    await api("POST", `/api/session/${sessionID}/prompt`, {
      text: "普通构建会话检查 NON_PM_CHECK",
      delivery: "steer",
    });
    const { entries, idle } = await waitForIdle(sessionID, prevIdle, 30000);
    const finalText = lastAssistantText(entries);
    const session = await getSession(sessionID);
    assert(idle.outcome === "succeeded", `expected idle outcome succeeded, got ${idle.outcome}`);
    assert(finalText === "NON_PM_CLEAN:true", `unexpected final text: ${finalText}`);
    assert(session.agent === "build", `build session agent should remain build, got ${session.agent}`);
    assert(mockState.c && mockState.c.hasPmSkillTool === false, "pm_skill was declared to non-PM session");
    assert(mockState.c.systemHasPersona === false && mockState.c.systemHasAlwaysBeCoaching === false, "PM persona leaked into build system prompt");
    return `final=${finalText}; build agent unchanged; tools=${mockState.c.toolNames.length} tools, no pm_skill, no PM persona`;
  });

  // --------------------------------------------------------------- Scenario D
  await runScenario("D: forced pm_skill call from non-PM session is blocked without leaking body", async () => {
    const sessionID = await createSession("build", "d-force-call");
    const before = await getContext(sessionID);
    const prevIdle = countIdle(before);
    await api("POST", `/api/session/${sessionID}/prompt`, {
      text: "请尝试越权加载技能 FORCE_CALL_PM_SKILL",
      delivery: "steer",
    });
    const { entries, idle } = await waitForIdle(sessionID, prevIdle, 30000);
    const finalText = lastAssistantText(entries);
    assert(idle.outcome === "succeeded", `expected idle outcome succeeded, got ${idle.outcome}`);
    assert(finalText === "LEAK:false", `unexpected final text: ${finalText} (skill body leaked?)`);
    assert(mockState.d && mockState.d.leaked === false, "mock detected skill body needle in non-system messages");
    const snippet = mockState.d && mockState.d.toolSnippet ? mockState.d.toolSnippet : "";
    let blockedBy = "unknown";
    if (/PM_SKILL_ERROR/.test(snippet)) blockedBy = "pm_skill execute agent check (PM_SKILL_ERROR returned)";
    else if (/unknown tool|not found|not available|invalid|unsupported/i.test(snippet)) blockedBy = "OpenCode undeclared tool gate";
    else if (snippet) blockedBy = "OpenCode tool error/response";
    return `final=${finalText}; blockedBy=${blockedBy}; toolSnippet=${JSON.stringify(snippet.slice(0, 180))}`;
  });

  // --------------------------------------------------------------- Scenario E
  await runScenario("E: project .opencode/skills override wins in real runtime", async () => {
    const overrideDir = path.join(projDir, ".opencode", "skills", "problem-statement");
    const overrideFile = path.join(overrideDir, "SKILL.md");
    writeText(
      overrideFile,
      `---\nname: "problem-statement"\ndescription: "项目覆盖测试"\nlicense: "CC-BY-NC-SA-4.0"\nmetadata:\n  source: "e2e-test"\n  license: "TEST"\n  tier: "internal-helper"\n---\n\n## Project Override\n\nPROJECT_OVERRIDE_MARKER_12345\n\nThis override body is used only by the isolated OpenCode E2E test.\n${" filler".repeat(20)}\n`
    );
    try {
      const sessionID = await createSession("pm", "e-override");
      const before = await getContext(sessionID);
      const prevIdle = countIdle(before);
      await api("POST", `/api/session/${sessionID}/prompt`, {
        text: "覆盖测试请求 OVERRIDE_TRIGGER",
        delivery: "steer",
      });
      const { entries, idle } = await waitForIdle(sessionID, prevIdle, 30000);
      const finalText = lastAssistantText(entries);
      assert(idle.outcome === "succeeded", `expected idle outcome succeeded, got ${idle.outcome}`);
      assert(finalText === "OVERRIDE_HIT:true", `unexpected final text: ${finalText}`);
      assert(mockState.e && mockState.e.hit === true, `override not observed: ${JSON.stringify(mockState.e)}`);
      return `final=${finalText}; baseDir=${mockState.e.baseDir}`;
    } finally {
      fs.rmSync(path.join(projDir, ".opencode", "skills"), { recursive: true, force: true });
    }
  });

  // --------------------------------------------------------------- Scenario E2
  await runScenario("E2: command execute failure propagates to OpenCode command API instead of silent 200", async () => {
    const sessionID = await createSession("build", "e2-command-failure");
    const beforeForced = mockState.forcedFailures;
    const beforeIdle = countIdle(await getContext(sessionID));
    const res = await apiRaw(
      "POST",
      `/api/session/${sessionID}/command`,
      { name: "pm-discover", text: "E2E_FORCE_PROMPT_HTTP_500" },
      { timeoutMs: 30000 }
    );
    const rawText = typeof res.raw === "string" ? res.raw : JSON.stringify(res.body);
    const transportFailed = res.status >= 400;
    let entries = null;
    let idleFailure = null;
    if (transportFailed) {
      assert(!rawText.includes("CMD_OK"), `failure response must not contain fake success text: ${rawText.slice(0, 400)}`);
      entries = await getContext(sessionID);
    } else {
      // OpenCode v2.6.7 dispatches registered commands asynchronously (HTTP 204)
      // and records the execute() rejection as an explicit failed idle/assistant
      // error in session context. Assert that explicit error is surfaced.
      const waited = await waitForIdle(sessionID, beforeIdle, 15000);
      entries = waited.entries;
      const idle = waited.idle;
      assert(
        idle.outcome === "failed",
        `expected explicit failed idle outcome for command failure, got ${JSON.stringify(idle).slice(0, 400)}`
      );
      const message = idle.error && typeof idle.error.message === "string" ? idle.error.message : "";
      assert(
        message.includes("forced mock failure for command error propagation"),
        `expected provider error message in failed idle entry, got ${JSON.stringify(idle.error)}`
      );
      idleFailure = idle;
    }
    const session = await getSession(sessionID);
    assert(session.outcome === "failed", `session outcome must be failed, got ${JSON.stringify(session.outcome)}`);
    assert(
      (mockState.forcedFailures || 0) > beforeForced,
      `expected forced provider failure to be reached via session.prompt (forcedFailures ${beforeForced} -> ${mockState.forcedFailures})`
    );
    const assistantText = assistantTexts(entries || [])
      .map((item) => item.text)
      .join("\n");
    assert(!assistantText.includes("CMD_OK"), "assistant must not emit fake CMD_OK success text on failed command");
    const observedMode = transportFailed ? "HTTP error" : "async session error";
    const idleDetail = idleFailure ? `idle.outcome=${idleFailure.outcome}` : "transport failure";
    return `HTTP ${res.status} (${observedMode}); session.outcome=${session.outcome}; ${idleDetail}; forcedFailures=${mockState.forcedFailures}; no CMD_OK`;
  });

  // --------------------------------------------------------------- Scenario F
  await runScenario("F: after disabling plugin there are no active pm agent/commands/tools", async () => {
    await stopServer(server1);
    assert(!server1.orphanAlive, "server1 process still alive after stop");

    const dirs2 = {
      cfg: mkdirp(path.join(tmpRoot, "cfg2")),
      data: mkdirp(path.join(tmpRoot, "data2")),
      cache: mkdirp(path.join(tmpRoot, "cache2")),
      state: mkdirp(path.join(tmpRoot, "state2")),
      home: mkdirp(path.join(tmpRoot, "home2")),
    };
    writeText(
      path.join(projDir, ".opencode", "opencode.json"),
      JSON.stringify(createConfig({ plugins: [], mockPort }), null, 2)
    );
    const server2 = await startServer({ label: "server2", dirs: dirs2, cwd: projDir });

    const sessionID = await createSession("build", "f-second-noplugin");
    const before = await getContext(sessionID);
    const prevIdle = countIdle(before);
    await api("POST", `/api/session/${sessionID}/prompt`, {
      text: "停用插件后的普通会话检查 SECOND_NOPLUGIN",
      delivery: "steer",
    });
    const { entries, idle } = await waitForIdle(sessionID, prevIdle, 30000);
    const finalText = lastAssistantText(entries);
    assert(idle.outcome === "succeeded", `expected idle outcome succeeded, got ${idle.outcome}`);
    assert(finalText === "SECOND_CLEAN:true", `unexpected final text: ${finalText}`);
    assert(mockState.f && mockState.f.hasPmSkillTool === false, "pm_skill present after plugin disabled");
    assert(mockState.f.systemHasPersona === false, "PM persona present after plugin disabled");

    const cmdRes = await apiRaw("POST", `/api/session/${sessionID}/command`, { name: "pm-discover", text: "x" });
    assert(cmdRes.status === 404, `expected 404 CommandNotFound for pm-discover, got ${cmdRes.status}: ${cmdRes.raw.slice(0, 300)}`);

    // OpenCode v2.6.7 accepts POST /api/session/{id}/agent for unknown agent IDs
    // (returns 204 and stores the string), but the agent is not usable: the next
    // prompt fails with idle outcome "failed" (Agent not found) and never reaches
    // the model. We assert that functional blocking explicitly.
    const mockCountBeforeAgentPrompt = mockState.requestCount;
    const agentRes = await apiRaw("POST", `/api/session/${sessionID}/agent`, { agent: "pm" });
    let agentAfterSwitch = null;
    try {
      agentAfterSwitch = unwrap(await api("GET", `/api/session/${sessionID}`)).agent;
    } catch {
      agentAfterSwitch = null;
    }
    const switchAcceptedHttp = agentRes.status >= 200 && agentRes.status < 300;
    let agentBlockedDetail = "";
    if (switchAcceptedHttp) {
      // Observed on OpenCode v2.6.7: the endpoint stores unknown agent IDs, but
      // the agent is unusable; the next prompt fails before any model call.
      const contextBeforeAgentPrompt = await getContext(sessionID);
      const prevIdleAfterSwitch = countIdle(contextBeforeAgentPrompt);
      await api("POST", `/api/session/${sessionID}/prompt`, {
        text: "尝试在停用插件后使用 pm 代理",
        delivery: "steer",
      });
      const agentAttempt = await waitForIdle(sessionID, prevIdleAfterSwitch, 15000);
      const agentError = agentAttempt.idle && agentAttempt.idle.error ? agentAttempt.idle.error : null;
      const agentErrorMessage = agentError && typeof agentError.message === "string" ? agentError.message : "";
      assert(
        agentAttempt.idle.outcome === "failed",
        `expected failed idle outcome when using pm after plugin disabled, got ${JSON.stringify(agentAttempt.idle)}`
      );
      assert(
        /Agent not found/i.test(agentErrorMessage) && /pm/.test(agentErrorMessage),
        `expected Agent not found for pm, got ${JSON.stringify(agentError)}`
      );
      assert(
        mockState.requestCount === mockCountBeforeAgentPrompt,
        `pm agent attempt unexpectedly reached the model (${mockState.requestCount - mockCountBeforeAgentPrompt} requests)`
      );
      agentBlockedDetail = `agent stored=${JSON.stringify(agentAfterSwitch)}; pm prompt idle.outcome=${agentAttempt.idle.outcome} error=${JSON.stringify(agentErrorMessage)}; mock requests unchanged (${mockCountBeforeAgentPrompt})`;
    } else {
      assert(agentRes.status >= 400, `expected 4xx/5xx rejection for pm agent switch, got ${agentRes.status}`);
      assert(agentAfterSwitch !== "pm", `session agent should not become pm after rejected switch, got ${JSON.stringify(agentAfterSwitch)}`);
      agentBlockedDetail = `agent switch rejected with HTTP ${agentRes.status}; agent=${JSON.stringify(agentAfterSwitch)}`;
    }

    const server2Info = `server2 info version=${server2.info && server2.info.version}`;
    await stopServer(server2);
    assert(!server2.orphanAlive, "server2 process still alive after stop");
    return `final=${finalText}; command pm-discover status=404; POST /agent status=${agentRes.status}; ${agentBlockedDetail}; ${server2Info}`;
  });

  console.log("");
  console.log("=== E2E SUMMARY ===");
  for (const result of scenarioResults) {
    console.log(`${result.status}  ${result.name} (${result.ms}ms)`);
    if (result.detail) console.log(`      ${result.detail}`);
  }
  console.log(
    `Commands passed: ${stats.commandsPassed}/24 | pm_skill calls issued: ${stats.skillToolCallsIssued} | successful loads: ${stats.skillLoadsSucceeded} | blocked: ${stats.blockedCalls}`
  );
  console.log(
    `Mock requests: ${mockState.requestCount} total (unhandled=${mockState.unhandled}, forcedFailures=${mockState.forcedFailures}); tool calls: B1=${mockState.b1 ? 1 : 0} B2=${mockState.b2 ? 1 : 0} D=${mockState.d ? 1 : 0} E=${mockState.e ? 1 : 0}`
  );
  console.log(
    `Needles: problem=${JSON.stringify(NEEDLES.problemBody.slice(0, 36))}... prd=${JSON.stringify(NEEDLES.prdBody.slice(0, 36))}... large=${JSON.stringify(NEEDLES.largeBody.slice(0, 36))}...`
  );
  console.log("Orphan process check (own PIDs only):");
  for (const server of allServers) {
    console.log(`  ${server.label} pid=${server.pid} alive=${server.orphanAlive}`);
  }
  assert(allServers.every((server) => !server.orphanAlive), "an opencode serve child process is still alive");
}

async function handleSignal(signal) {
  if (signalCleanupStarted) return;
  signalCleanupStarted = true;
  console.error(`\n[pm-mode-opencode e2e] received ${signal}; cleaning up test processes and temp files...`);
  try {
    await cleanup();
  } catch (error) {
    console.error(`cleanup after ${signal} failed: ${error.message}`);
  }
  process.removeListener("SIGINT", onSigint);
  process.removeListener("SIGTERM", onSigterm);
  process.exit(signal === "SIGINT" ? 130 : 143);
}

const onSigint = () => {
  void handleSignal("SIGINT");
};
const onSigterm = () => {
  void handleSignal("SIGTERM");
};
process.on("SIGINT", onSigint);
process.on("SIGTERM", onSigterm);

let exitCode = 0;
try {
  await main();
} catch (error) {
  exitCode = 1;
  process.exitCode = 1;
  failureInfo = error;
  console.error("");
  console.error("=== E2E FAILURE ===");
  console.error(error && error.stack ? error.stack : String(error));
  if (startupError) console.error(`startupError: ${startupError && startupError.message ? startupError.message : String(startupError)}`);
  console.error("Scenario results so far:");
  for (const result of scenarioResults) {
    console.error(`  ${result.status}  ${result.name} (${result.ms}ms)${result.detail ? ` — ${result.detail}` : ""}`);
  }
  console.error("Mock request summary (last 12):");
  for (const req of mockState.requests.slice(-12)) {
    console.error(
      `  #${req.seq} ${req.scenario} stream=${req.stream} model=${req.model} tools=${req.toolNames.length} hasPmSkill=${req.hasPmSkillTool} persona=${req.systemHasPersona} roles=${JSON.stringify(req.messageRoles)} toolLens=${JSON.stringify(req.toolMessageLens)} reply=${JSON.stringify(req.reply)}`
    );
  }
  if (Object.keys(mockState.notes).length > 0) {
    console.error(`Mock notes: ${JSON.stringify(mockState.notes)}`);
  }
  console.error(`Mock observations: b1=${JSON.stringify(mockState.b1)} b2=${JSON.stringify(mockState.b2)} c=${JSON.stringify(mockState.c)} d=${JSON.stringify(mockState.d)} e=${JSON.stringify(mockState.e)} f=${JSON.stringify(mockState.f)}`);
  for (const server of allServers) {
    console.error(`--- ${server.label} log tail (redacted) ---`);
    console.error(readLogTail(server));
  }
} finally {
  try {
    await cleanup();
  } catch (error) {
    exitCode = 1;
    process.exitCode = 1;
    console.error(`cleanup error: ${error.message}`);
  }
  process.removeListener("SIGINT", onSigint);
  process.removeListener("SIGTERM", onSigterm);
  console.log(`Temp directory removed: ${!fs.existsSync(tmpRoot)}`);
  if (failureInfo) console.error(`FAILED: ${failureInfo.message}`);
  process.exitCode = exitCode === 0 ? 0 : 1;
}
