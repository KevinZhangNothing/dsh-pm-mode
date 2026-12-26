#!/usr/bin/env node
/**
 * pm-mode-pi — real Pi end-to-end verification.
 *
 * Uses the real `pi` binary, a local mock OpenAI SSE server (no external API
 * calls, no keys, no cost), an isolated temporary PI_CODING_AGENT_DIR and a
 * temporary working directory. Never touches the user's ~/.pi/agent.
 *
 * Optional flags:
 *   --package-dir <dir>   Install this package directory instead of packages/pi
 *   --skip-build          Skip `node scripts/build-hosts.mjs`
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");
const DEFAULT_PKG_DIR = path.resolve(HERE, "..");
const PI_BIN = process.env.PI_BIN || "pi";

const argv = process.argv.slice(2);
let SKIP_BUILD = false;
let PACKAGE_DIR = DEFAULT_PKG_DIR;
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === "--skip-build") SKIP_BUILD = true;
  else if (arg === "--package-dir") {
    const value = argv[i + 1];
    if (!value) throw new Error("--package-dir requires a path");
    PACKAGE_DIR = path.resolve(value);
    i += 1;
  } else if (arg === "--help" || arg === "-h") {
    console.log("Usage: node e2e.mjs [--package-dir <dir>] [--skip-build]");
    process.exit(0);
  } else {
    throw new Error(`Unknown argument: ${arg}`);
  }
}
if (process.env.PM_PI_E2E_PACKAGE_DIR) PACKAGE_DIR = path.resolve(process.env.PM_PI_E2E_PACKAGE_DIR);

const INSTALL_PKG_DIR = fs.realpathSync(PACKAGE_DIR);
const PERSONA_MARKERS = [
  "产品经理模式（PM Mode）核心人设",
  "你运行在 Pi agent 中",
  "## 教练风格（Always Be Coaching）",
];
const BACKGROUND_SKILL = "problem-statement";
const REQUEST_TIMEOUT_MS = 40000;

function check(condition, message) {
  if (!condition) throw new Error(message);
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function contentToText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && part.type === "text" && typeof part.text === "string") return part.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (content && typeof content === "object" && typeof content.text === "string") return content.text;
  return "";
}
function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const idx = haystack.indexOf(needle, from);
    if (idx < 0) break;
    count += 1;
    from = idx + needle.length;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Local mock OpenAI-compatible server
// ---------------------------------------------------------------------------
function createMockServer() {
  const state = {
    mode: { type: "text", text: "MOCK_DEFAULT" },
    requests: [],
    toolCallSeq: 0,
  };

  function decideResponse(body, msgs) {
    const mode = { ...state.mode };
    const lastUserIndex = (() => {
      for (let i = msgs.length - 1; i >= 0; i -= 1) if (msgs[i] && msgs[i].role === "user") return i;
      return -1;
    })();
    const toolMsgsAfterLastUser =
      lastUserIndex >= 0 ? msgs.slice(lastUserIndex + 1).filter((m) => m && m.role === "tool") : [];

    if (mode.type === "pmSkill") {
      if (toolMsgsAfterLastUser.length === 0) {
        state.toolCallSeq += 1;
        return {
          kind: "tool_call",
          toolCall: {
            id: `call_mock_${state.toolCallSeq}`,
            name: "pm_skill",
            args: mode.args || { name: mode.name },
          },
          finishReason: "tool_calls",
        };
      }
      return { kind: "final", text: mode.finalText || "MOCK_FINAL", finishReason: "stop" };
    }
    return { kind: "text", text: mode.text || "MOCK_TEXT", finishReason: "stop" };
  }

  const server = http.createServer((req, res) => {
    if (req.method !== "POST") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
      return;
    }
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch (error) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: `bad json: ${error.message}` }));
        return;
      }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const tools = (Array.isArray(body.tools) ? body.tools : [])
        .map((t) => (t && t.function && t.function.name) || (t && t.name) || null)
        .filter(Boolean);
      const systemText = msgs
        .filter((m) => m && (m.role === "system" || m.role === "developer"))
        .map((m) => contentToText(m.content))
        .filter(Boolean)
        .join("\n\n");
      const userEntries = msgs
        .map((m, index) => ({ index, role: m && m.role, text: contentToText(m && m.content) }))
        .filter((entry) => entry.role === "user");
      const lastUser = userEntries.length > 0 ? userEntries[userEntries.length - 1] : null;
      const lastUserIndex = lastUser ? lastUser.index : -1;
      const toolMessagesAfterLastUser =
        lastUserIndex >= 0
          ? msgs
              .slice(lastUserIndex + 1)
              .filter((m) => m && m.role === "tool")
              .map((m) => contentToText(m.content))
          : [];

      const decision = decideResponse(body, msgs);
      const record = {
        index: state.requests.length,
        tools,
        systemText,
        hasPersona: PERSONA_MARKERS.every((marker) => systemText.includes(marker)),
        userTexts: userEntries.map((entry) => entry.text),
        lastUserText: lastUser ? lastUser.text : null,
        toolMessagesAfterLastUser,
        hasToolResultAfterLastUser: toolMessagesAfterLastUser.length > 0,
        mode: state.mode.type,
        responseKind: decision.kind,
        responseToolName: decision.toolCall ? decision.toolCall.name : null,
        responseText: decision.text || null,
        rawBody: body,
      };
      state.requests.push(record);

      const toolCall = decision.toolCall;
      if (body.stream) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        const writeChunk = (delta, finishReason = null) => {
          const payload = {
            id: `chatcmpl-mock-${record.index}`,
            object: "chat.completion.chunk",
            created: Math.floor(Date.now() / 1000),
            model: body.model || "mock-pi",
            choices: [{ index: 0, delta, finish_reason: finishReason }],
          };
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };
        writeChunk({ role: "assistant" });
        if (toolCall) {
          writeChunk({
            tool_calls: [
              {
                index: 0,
                id: toolCall.id,
                type: "function",
                function: { name: toolCall.name, arguments: JSON.stringify(toolCall.args) },
              },
            ],
          });
        } else {
          writeChunk({ content: decision.text });
        }
        writeChunk({}, decision.finishReason);
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }

      const message = { role: "assistant" };
      if (toolCall) {
        message.tool_calls = [
          {
            id: toolCall.id,
            type: "function",
            function: { name: toolCall.name, arguments: JSON.stringify(toolCall.args) },
          },
        ];
      } else {
        message.content = decision.text;
      }
      const payload = JSON.stringify({
        id: `chatcmpl-mock-${record.index}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: body.model || "mock-pi",
        choices: [{ index: 0, message, finish_reason: decision.finishReason }],
      });
      res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
      res.end(payload);
    });
  });

  return {
    state,
    get requests() {
      return state.requests;
    },
    setMode(mode) {
      state.mode = { ...mode };
    },
    async listen() {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      return server.address().port;
    },
    async close() {
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

// ---------------------------------------------------------------------------
// RPC client for a real `pi --mode rpc` child process
// ---------------------------------------------------------------------------
const clients = new Set();

class PiRpcClient {
  constructor({ args, cwd, env, label }) {
    this.label = label;
    this.records = [];
    this.buffer = "";
    this.stderr = "";
    this.unparsed = [];
    this.waiters = [];
    this.closed = false;
    this.exitInfo = null;
    this.nextId = 1;

    this.child = spawn(PI_BIN, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    clients.add(this);

    this.exitPromise = new Promise((resolve) => {
      this.resolveExit = resolve;
    });

    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => this.onData(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk) => {
      this.stderr += chunk;
    });
    this.child.on("error", (error) => {
      this.spawnError = error;
      this.closed = true;
      this.failAllWaiters(new Error(`failed to spawn pi: ${error.message}`));
      this.resolveExit({ code: null, signal: null, error: error.message });
    });
    // Guard stream-level errors (for example EPIPE when a child exits early) so they cannot crash cleanup.
    this.child.stdin.on("error", () => {});
    this.child.stdout.on("error", () => {});
    this.child.stderr.on("error", () => {});
    this.child.on("close", (code, signal) => {
      this.closed = true;
      this.exitInfo = { code, signal };
      this.failAllWaiters(new Error(`pi process exited (code=${code}, signal=${signal})`));
      this.resolveExit(this.exitInfo);
    });
  }

  onData(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf("\n")) >= 0) {
      let line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        this.unparsed.push(line);
        continue;
      }
      this.records.push(record);
      const recordIndex = this.records.length - 1;
      for (let i = this.waiters.length - 1; i >= 0; i -= 1) {
        const waiter = this.waiters[i];
        if (recordIndex < waiter.from) continue;
        let matched = false;
        try {
          matched = waiter.pred(record);
        } catch {
          matched = false;
        }
        if (matched) {
          clearTimeout(waiter.timer);
          this.waiters.splice(i, 1);
          waiter.resolve(record);
        }
      }
    }
  }

  failAllWaiters(error) {
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.waiters = [];
  }

  waitForRecord(pred, { from = 0, timeoutMs = REQUEST_TIMEOUT_MS, label = "record" } = {}) {
    for (let i = from; i < this.records.length; i += 1) {
      if (pred(this.records[i])) return Promise.resolve(this.records[i]);
    }
    if (this.closed || this.spawnError) {
      const tail = this.records
        .slice(-8)
        .map((r) => JSON.stringify(r).slice(0, 300))
        .join("\n");
      return Promise.reject(
        new Error(
          `pi process already closed while waiting for ${label} in ${this.label}` +
            (this.spawnError ? `: ${this.spawnError.message}` : "") +
            `\nrecent records:\n${tail}\nstderr tail:\n${this.stderr.slice(-1200)}`
        )
      );
    }
    return new Promise((resolve, reject) => {
      const waiter = { pred, from, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const idx = this.waiters.indexOf(waiter);
        if (idx >= 0) this.waiters.splice(idx, 1);
        const tail = this.records
          .slice(-12)
          .map((r) => JSON.stringify(r).slice(0, 400))
          .join("\n");
        reject(
          new Error(
            `timeout waiting for ${label} in ${this.label} after ${timeoutMs}ms (records=${this.records.length})\nrecent records:\n${tail}\nstderr tail:\n${this.stderr.slice(-1200)}`
          )
        );
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  send(command) {
    const id = command.id || `e2e-${this.label}-${this.nextId++}`;
    const payload = { ...command, id };
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
    return id;
  }

  async command(command, { from = this.records.length, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    const id = this.send(command);
    return this.waitForRecord((record) => record.type === "response" && record.id === id, {
      from,
      timeoutMs,
      label: `response:${command.type}`,
    });
  }

  async close({ timeoutMs = 8000 } = {}) {
    if (!this.closed) {
      try {
        this.child.stdin.end();
      } catch {
        // ignore
      }
      const termTimer = setTimeout(() => {
        try {
          this.child.kill("SIGTERM");
        } catch {
          // ignore
        }
      }, 2500);
      const killTimer = setTimeout(() => {
        try {
          this.child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, timeoutMs);
      await this.exitPromise;
      clearTimeout(termTimer);
      clearTimeout(killTimer);
    }
    clients.delete(this);
  }

  kill() {
    if (!this.closed) {
      try {
        this.child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    clients.delete(this);
  }

  tail(n = 15) {
    return this.records
      .slice(-n)
      .map((r) => JSON.stringify(r).slice(0, 400))
      .join("\n");
  }
}

function isolatedEnv(agentDir) {
  const env = { ...process.env };
  delete env.PI_CODING_AGENT_SESSION_DIR;
  env.PI_CODING_AGENT_DIR = agentDir;
  env.PI_OFFLINE = "1";
  env.NO_COLOR = "1";
  return env;
}

function startPiRpc({ agentDir, workDir, extraArgs = [], label }) {
  const args = [
    "--agent-dir",
    agentDir,
    "--provider",
    "mock",
    "--model",
    "mock-pi",
    "--mode",
    "rpc",
    "--no-context-files",
    ...extraArgs,
  ];
  return new PiRpcClient({ args, cwd: workDir, env: isolatedEnv(agentDir), label });
}

// ---------------------------------------------------------------------------
// Global state
// ---------------------------------------------------------------------------
let tempRoot = null;
let agentDir = null;
let workDir = null;
let mock = null;
let MANIFEST = null;
let mainClient = null;
let baseTools = null;
const stepResults = [];

function runPi(args, { cwd, agentDir: dir, timeoutMs = 90000 } = {}) {
  return spawnSync(PI_BIN, args, {
    cwd,
    env: isolatedEnv(dir),
    encoding: "utf8",
    timeout: timeoutMs,
  });
}

function readSettings(dir) {
  const settingsPath = path.join(dir, "settings.json");
  if (!fs.existsSync(settingsPath)) return null;
  return JSON.parse(fs.readFileSync(settingsPath, "utf8"));
}

function settingsDeclaresPackage(settings, dir, source) {
  const list = Array.isArray(settings?.packages) ? settings.packages : [];
  const target = path.resolve(dir, source);
  const settingsPath = path.join(dir, "settings.json");
  return list.some((entry) => {
    let raw = null;
    if (typeof entry === "string") raw = entry;
    else if (entry && typeof entry === "object" && typeof entry.source === "string") raw = entry.source;
    if (typeof raw !== "string") return false;
    if (raw === source) return true;
    if (/^(npm|git|ssh|https?):/.test(raw)) return false;
    try {
      const resolved = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(path.dirname(settingsPath), raw);
      return resolved === target;
    } catch {
      return false;
    }
  });
}

function snapshotRealSettings() {
  const file = path.join(os.homedir(), ".pi", "agent", "settings.json");
  try {
    const stat = fs.statSync(file);
    const content = fs.readFileSync(file);
    return {
      exists: true,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      sha256: crypto.createHash("sha256").update(content).digest("hex"),
    };
  } catch {
    return { exists: false };
  }
}

function realSettingsUnchanged(before) {
  const now = snapshotRealSettings();
  if (before.exists !== now.exists) return false;
  if (!before.exists) return true;
  return before.mtimeMs === now.mtimeMs && before.size === now.size && before.sha256 === now.sha256;
}

async function waitReady(client) {
  const resp = await client.command({ type: "get_state" }, { timeoutMs: 45000 });
  check(resp.success === true, `${client.label}: get_state failed: ${JSON.stringify(resp)}`);
  checkExtensionHealthy(client, client.label);
  return resp.data;
}

function isOurExtensionError(record) {
  if (!record || record.type !== "extension_error") return false;
  const where = String(record.extensionPath || "");
  if (where === "command:pm" || where === "tool:pm_skill") return true;
  if (!where) return false;
  try {
    const resolved = path.resolve(where);
    return resolved === INSTALL_PKG_DIR || resolved.startsWith(`${INSTALL_PKG_DIR}${path.sep}`);
  } catch {
    return false;
  }
}

function checkExtensionHealthy(client, context) {
  const errors = client.records.filter(isOurExtensionError);
  check(errors.length === 0, `${context}: extension_error from package: ${JSON.stringify(errors).slice(0, 600)}`);
}

async function sendNoRunCommand(client, message) {
  const from = client.records.length;
  const reqStart = mock.requests.length;
  const resp = await client.command({ type: "prompt", message }, { from });
  check(resp.success === true, `command ${JSON.stringify(message)} failed: ${JSON.stringify(resp)}`);
  check(
    resp.data && resp.data.disposition === "handled",
    `expected disposition "handled" for ${JSON.stringify(message)}, got ${JSON.stringify(resp.data)}`
  );
  await sleep(600);
  const newRecords = client.records.slice(from);
  const runActivity = newRecords.filter(
    (record) => record.type === "agent_start" || record.type === "agent_settled" || record.type === "tool_execution_start"
  );
  check(
    runActivity.length === 0,
    `command ${JSON.stringify(message)} must not start an agent run; saw ${JSON.stringify(runActivity).slice(0, 400)}`
  );
  check(
    mock.requests.length === reqStart,
    `command ${JSON.stringify(message)} must not call the model; requests ${reqStart} -> ${mock.requests.length}`
  );
  checkExtensionHealthy(client, message);
  return { resp, from };
}

async function sendPromptAndSettle(client, message, { timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const from = client.records.length;
  const resp = await client.command({ type: "prompt", message }, { from, timeoutMs });
  check(resp.success === true, `prompt ${JSON.stringify(message)} rejected: ${JSON.stringify(resp)}`);
  const earlyError = client.records.slice(from).find(isOurExtensionError);
  check(!earlyError, `extension_error while handling ${JSON.stringify(message)}: ${String(JSON.stringify(earlyError)).slice(0, 500)}`);
  const settled = await client.waitForRecord(
    (record) => record.type === "agent_settled" || isOurExtensionError(record),
    {
      from,
      timeoutMs,
      label: `agent_settled after ${JSON.stringify(message)}`,
    }
  );
  check(
    settled.type === "agent_settled",
    `extension_error while running ${JSON.stringify(message)}: ${JSON.stringify(settled).slice(0, 500)}`
  );
  const started = client.records.slice(from).some((record) => record.type === "agent_start");
  check(started, `expected agent_start for ${JSON.stringify(message)}`);
  checkExtensionHealthy(client, message);
  return { resp, from };
}

function lastAssistantTextSince(client, from) {
  const records = client.records.slice(from);
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const record = records[i];
    if (record.type === "message_end" && record.message && record.message.role === "assistant") {
      const text = contentToText(record.message.content);
      if (text.trim()) return text;
    }
  }
  return "";
}

function checkPersistedRequest(req, expectEnabled, context) {
  const hasTool = req.tools.includes("pm_skill");
  check(hasTool === expectEnabled, `${context}: tools pm_skill expected ${expectEnabled}, got [${req.tools.join(", ")}]`);
  check(req.hasPersona === expectEnabled, `${context}: system persona expected ${expectEnabled}`);
}

function checkBaseToolSet(req, context) {
  const sorted = [...req.tools].sort();
  check(
    JSON.stringify(sorted) === JSON.stringify(baseTools),
    `${context}: expected baseline tools ${JSON.stringify(baseTools)}, got ${JSON.stringify(sorted)}`
  );
}

function resolveRealPathOrAbsolute(candidate) {
  try {
    return fs.realpathSync(candidate);
  } catch {
    try {
      return path.resolve(candidate);
    } catch {
      return null;
    }
  }
}

function checkNoSkillPollution(commands, context) {
  const skillCommands = commands.filter(
    (command) => command.source === "skill" || String(command.name || "").startsWith("skill:")
  );
  const skillNames = new Set(MANIFEST.skills.map((skill) => skill.name));
  const pkgReal = fs.realpathSync(INSTALL_PKG_DIR);
  const isWithinInstalledPackage = (candidate) => {
    if (typeof candidate !== "string" || !candidate) return false;
    const resolved = resolveRealPathOrAbsolute(candidate);
    if (!resolved) return false;
    const rel = path.relative(pkgReal, resolved);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  };
  const offenders = skillCommands.filter((command) => {
    const info = command.sourceInfo || {};
    // 用户机器上的 ~/.agents/skills 等全局目录可能放有与 101 技能同名的第三方技能，
    // 它们与本包无关：只要命令带有路径元数据，就优先按真实路径是否落在包安装目录内来判定；
    // 仅当命令条目完全没有路径字段时才退回按技能名判断，避免误判用户全局同名技能。
    const pathFields = [info.path, info.baseDir].filter((value) => typeof value === "string" && value.length > 0);
    if (pathFields.length > 0) {
      return pathFields.some(isWithinInstalledPackage);
    }
    const base = String(command.name || "").replace(/^skill:/, "");
    return skillNames.has(base);
  });
  check(
    offenders.length === 0,
    `${context}: bundled skills leaked into Pi native skill commands: ${JSON.stringify(offenders.map((c) => c.name))}`
  );
  return { totalSkillCommands: skillCommands.length, offenders };
}

function checkToolEvents(client, from, { toolName, expectedArgs, needle, context }) {
  const records = client.records.slice(from);
  const starts = records.filter((record) => record.type === "tool_execution_start" && record.toolName === toolName);
  const ends = records.filter((record) => record.type === "tool_execution_end" && record.toolName === toolName);
  check(starts.length >= 1, `${context}: no tool_execution_start for ${toolName}`);
  if (expectedArgs) {
    const matched = starts.some((record) => JSON.stringify(record.args || {}) === JSON.stringify(expectedArgs));
    check(matched, `${context}: tool args mismatch; saw ${JSON.stringify(starts.map((r) => r.args))}`);
  }
  check(ends.length >= 1, `${context}: no tool_execution_end for ${toolName}`);
  const okEnd = ends.find((record) => record.isError === false);
  check(okEnd, `${context}: ${toolName} tool_execution_end reported isError: ${JSON.stringify(ends.map((r) => r.isError))}`);
  if (needle) {
    const content = okEnd.result && Array.isArray(okEnd.result.content) ? okEnd.result.content : [];
    const resultText = content.length > 0 ? content.map((block) => contentToText(block)).join("\n") : JSON.stringify(okEnd.result || {});
    check(resultText.includes(needle), `${context}: tool result missing needle ${JSON.stringify(needle)}`);
  }
}

function checkPmSkillResponse(req, { skillName, expectedFinalText, context, from, client }) {
  check(req.tools.includes("pm_skill"), `${context}: pm_skill must be in tools`);
  check(req.hasPersona, `${context}: system must contain PM persona`);
  const combinedTools = req.toolMessagesAfterLastUser.join("\n");
  check(combinedTools.length > 0, `${context}: expected tool result message`);
  check(
    combinedTools.includes(`<skill_content name="${skillName}">`),
    `${context}: tool result missing <skill_content name="${skillName}">`
  );
  check(combinedTools.includes("</skill_content>"), `${context}: tool result missing closing tag`);
  const expectedBase = `Base directory for this skill: ${path.join(INSTALL_PKG_DIR, "skills", skillName)}`;
  check(combinedTools.includes(expectedBase), `${context}: tool result missing base directory ${expectedBase}`);
  check(combinedTools.length > 1200, `${context}: tool result unexpectedly short (${combinedTools.length})`);
  check(!combinedTools.includes('license: "CC-BY-NC-SA-4.0"'), `${context}: frontmatter leaked into tool result`);
  if (from !== undefined && client) {
    checkToolEvents(client, from, {
      toolName: "pm_skill",
      expectedArgs: { name: skillName },
      needle: `<skill_content name="${skillName}">`,
      context,
    });
    const finalText = lastAssistantTextSince(client, from);
    check(finalText.includes(expectedFinalText), `${context}: assistant final text missing ${expectedFinalText}: ${finalText.slice(0, 200)}`);
  }
}

function lastPmEntry(sessionFile) {
  const lines = fs.readFileSync(sessionFile, "utf8").split("\n").filter((line) => line.trim());
  let found = null;
  for (const line of lines) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record.type === "custom" && record.customType === "pm-mode-pi") found = record;
  }
  return found;
}

async function step(name, fn) {
  const start = Date.now();
  try {
    await fn();
    const ms = Date.now() - start;
    stepResults.push({ name, ok: true, ms });
    console.log(`PASS  ${name} (${ms}ms)`);
  } catch (error) {
    const ms = Date.now() - start;
    stepResults.push({ name, ok: false, ms, error: error.message });
    console.error(`FAIL  ${name} (${ms}ms): ${error.message}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------
async function main() {
  const totalStart = Date.now();

  if (!SKIP_BUILD) {
    const build = spawnSync(process.execPath, ["scripts/build-hosts.mjs"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 120000,
    });
    check(build.status === 0, `build-hosts.mjs failed rc=${build.status}\n${build.stdout}\n${build.stderr}`);
    const lastLine = String(build.stdout || "").trim().split("\n").pop();
    console.log(`[build] ${lastLine}`);
  }

  const manifestPath = path.join(INSTALL_PKG_DIR, "pm-manifest.json");
  const personaPath = path.join(INSTALL_PKG_DIR, "persona.md");
  const skillsDir = path.join(INSTALL_PKG_DIR, "skills");
  check(fs.existsSync(manifestPath), `missing pm-manifest.json in ${INSTALL_PKG_DIR}`);
  check(fs.existsSync(personaPath), `missing persona.md in ${INSTALL_PKG_DIR}`);
  check(fs.existsSync(skillsDir), `missing skills/ in ${INSTALL_PKG_DIR}`);
  MANIFEST = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const personaText = fs.readFileSync(personaPath, "utf8");
  for (const marker of PERSONA_MARKERS) check(personaText.includes(marker), `persona.md missing marker ${marker}`);
  const userVisibleNames = MANIFEST.userVisibleNames;
  check(Array.isArray(userVisibleNames) && userVisibleNames.length === 24, "manifest must contain 24 userVisibleNames");
  check(!userVisibleNames.includes(BACKGROUND_SKILL), `${BACKGROUND_SKILL} must be a background (non-user) skill`);
  check(
    fs.existsSync(path.join(skillsDir, "problem-statement", "SKILL.md")),
    "problem-statement skill missing in package"
  );

  const realSettingsBefore = snapshotRealSettings();
  tempRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pi-e2e-")));
  agentDir = path.join(tempRoot, "agent");
  workDir = path.join(tempRoot, "work");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });

  mock = createMockServer();
  const port = await mock.listen();
  fs.writeFileSync(
    path.join(agentDir, "models.json"),
    `${JSON.stringify(
      {
        providers: {
          mock: {
            baseUrl: `http://127.0.0.1:${port}/v1`,
            api: "openai-completions",
            apiKey: "dummy",
            models: [
              {
                id: "mock-pi",
                name: "Mock Pi",
                reasoning: false,
                input: ["text"],
                contextWindow: 128000,
                maxTokens: 4096,
              },
            ],
          },
        },
      },
      null,
      2
    )}\n`,
    "utf8"
  );

  await step("0. pi install local package into isolated agent dir", async () => {
    const res = runPi(["install", INSTALL_PKG_DIR], { cwd: workDir, agentDir });
    check(
      res.status === 0,
      `pi install failed rc=${res.status}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`
    );
    const settings = readSettings(agentDir);
    check(settings && Array.isArray(settings.packages), "settings.json missing or has no packages array");
    check(
      settingsDeclaresPackage(settings, agentDir, INSTALL_PKG_DIR),
      `settings.json does not declare ${INSTALL_PKG_DIR}: ${JSON.stringify(settings.packages)}`
    );
    check(realSettingsUnchanged(realSettingsBefore), "real ~/.pi/agent/settings.json changed during install");
  });

  await step("A. package load & zero native skill pollution", async () => {
    mainClient = startPiRpc({ agentDir, workDir, label: "main" });
    await waitReady(mainClient);

    const commandsResp = await mainClient.command({ type: "get_commands" });
    check(commandsResp.success === true, `get_commands failed: ${JSON.stringify(commandsResp)}`);
    const commands = commandsResp.data.commands || [];
    const pmCommand = commands.find((command) => command.name === "pm" && command.source === "extension");
    check(pmCommand, `/pm extension command missing; commands: ${JSON.stringify(commands.map((c) => c.name))}`);
    const skillStats = checkNoSkillPollution(commands, "A");
    check(
      skillStats.offenders.length === 0,
      `expected 0 native skill commands from pm-mode-pi, got ${skillStats.offenders.length}`
    );

    mock.setMode({ type: "text", text: "PLAIN_CHAT_OK" });
    const reqStart = mock.requests.length;
    const from = mainClient.records.length;
    await sendPromptAndSettle(mainClient, "你好，随便聊聊产品以外的事");
    const reqs = mock.requests.slice(reqStart);
    check(reqs.length === 1, `plain chat expected 1 model request, got ${reqs.length}`);
    const req = reqs[0];
    check(!req.tools.includes("pm_skill"), `plain chat tools must not include pm_skill: ${req.tools.join(",")}`);
    check(!req.hasPersona, "plain chat system must not include PM persona");
    check(!req.systemText.includes("内嵌技能索引"), "plain chat system must not include PM skill index");
    check(!req.systemText.includes("pm-discover"), "plain chat system must not advertise PM skills");
    check(!req.systemText.includes("pm_skill"), "plain chat system must not mention pm_skill");
    check(req.lastUserText === "你好，随便聊聊产品以外的事", `user text mismatch: ${req.lastUserText}`);
    baseTools = [...req.tools].sort();
    for (const coreTool of ["read", "bash", "edit", "write"]) {
      check(baseTools.includes(coreTool), `baseline tools missing ${coreTool}: ${baseTools.join(",")}`);
    }
    const reply = lastAssistantTextSince(mainClient, from);
    check(reply.includes("PLAIN_CHAT_OK"), `plain assistant reply mismatch: ${reply.slice(0, 200)}`);
    console.log(
      `      baseline tools: [${baseTools.join(", ")}]; native skill commands from package: ${skillStats.offenders.length}; unrelated global skill commands: ${skillStats.totalSkillCommands}`
    );
  });

  await step("B. /pm enable -> natural language + pm_skill backend -> /pm status -> /pm off restore", async () => {
    const reqBefore = mock.requests.length;
    await sendNoRunCommand(mainClient, "/pm");
    check(mock.requests.length === reqBefore, "/pm enable must not call the model");

    mock.setMode({ type: "pmSkill", name: "problem-statement", finalText: "PM_NATURAL_OK" });
    const reqStart = mock.requests.length;
    const from = mainClient.records.length;
    await sendPromptAndSettle(mainClient, "帮我梳理客服工单标签功能");
    const reqs = mock.requests.slice(reqStart);
    check(reqs.length === 2, `expected 2 model requests (tool call + final), got ${reqs.length}`);
    const [callReq, finalReq] = reqs;
    checkPersistedRequest(callReq, true, "B tool-call request");
    check(callReq.responseKind === "tool_call" && callReq.responseToolName === "pm_skill", "first turn must request pm_skill");
    check(callReq.systemText.includes("pm_skill"), "PM system prompt must mention pm_skill when active");
    check(callReq.lastUserText === "帮我梳理客服工单标签功能", `B user text mismatch: ${callReq.lastUserText}`);
    checkPersistedRequest(finalReq, true, "B final request");
    checkPmSkillResponse(finalReq, {
      skillName: "problem-statement",
      expectedFinalText: "PM_NATURAL_OK",
      context: "B pm_skill(problem-statement)",
      from,
      client: mainClient,
    });

    const statusOut = await sendNoRunCommand(mainClient, "/pm status");
    const notify = mainClient.records
      .slice(statusOut.from)
      .find(
        (record) =>
          record.type === "extension_ui_request" &&
          record.method === "notify" &&
          typeof record.message === "string" &&
          record.message.includes("已开启") &&
          record.message.includes("24") &&
          record.message.includes("101")
      );
    check(notify, `/pm status did not emit expected notify status; records: ${mainClient.records.slice(statusOut.from).map((r) => JSON.stringify(r).slice(0, 160)).join(" | ")}`);

    await sendNoRunCommand(mainClient, "/pm off");

    mock.setMode({ type: "text", text: "PM_OFF_OK" });
    const reqStartOff = mock.requests.length;
    const fromOff = mainClient.records.length;
    await sendPromptAndSettle(mainClient, "退出后的普通对话");
    const offReqs = mock.requests.slice(reqStartOff);
    check(offReqs.length === 1, `expected 1 model request after /pm off, got ${offReqs.length}`);
    const offReq = offReqs[0];
    check(!offReq.tools.includes("pm_skill"), `tools after /pm off must not include pm_skill: ${offReq.tools.join(",")}`);
    check(!offReq.hasPersona, "system after /pm off must not include PM persona");
    check(!offReq.systemText.includes("pm_skill"), "system after /pm off must not mention pm_skill");
    checkBaseToolSet(offReq, "B after /pm off");
    const offReply = lastAssistantTextSince(mainClient, fromOff);
    check(offReply.includes("PM_OFF_OK"), `after /pm off assistant reply mismatch: ${offReply.slice(0, 200)}`);
  });

  await step("C. direct /<24 entry> transform & 77 background skill pass-through", async () => {
    mock.setMode({ type: "pmSkill", name: "pm-discover", finalText: "PM_DISCOVER_OK" });
    const reqStart = mock.requests.length;
    const from = mainClient.records.length;
    await sendPromptAndSettle(mainClient, "/pm-discover 我们只有两周验证一个想法");
    const reqs = mock.requests.slice(reqStart);
    check(reqs.length === 2, `expected 2 model requests for /pm-discover, got ${reqs.length}`);
    const [callReq, finalReq] = reqs;
    checkPersistedRequest(callReq, true, "C /pm-discover tool-call request");
    check(callReq.responseKind === "tool_call", "C /pm-discover first turn must call pm_skill");
    check(!callReq.lastUserText.startsWith("/pm-discover"), `C input must be transformed, got: ${callReq.lastUserText.slice(0, 120)}`);
    for (const needle of ["pm-discover", "pm_skill", "我们只有两周验证一个想法", "non-interactive reference"]) {
      check(callReq.lastUserText.includes(needle), `C /pm-discover transformed prompt missing ${needle}`);
    }
    checkPmSkillResponse(finalReq, {
      skillName: "pm-discover",
      expectedFinalText: "PM_DISCOVER_OK",
      context: "C /pm-discover",
      from,
      client: mainClient,
    });

    mock.setMode({ type: "pmSkill", name: "prd-development", finalText: "PRD_DRAFT_OK" });
    const reqStart2 = mock.requests.length;
    const from2 = mainClient.records.length;
    await sendPromptAndSettle(mainClient, "/prd-development 直接出草稿，假设标出来");
    const reqs2 = mock.requests.slice(reqStart2);
    check(reqs2.length === 2, `expected 2 model requests for /prd-development, got ${reqs2.length}`);
    checkPersistedRequest(reqs2[0], true, "C /prd-development tool-call request");
    for (const needle of ["prd-development", "直接出草稿，假设标出来", "pm_skill"]) {
      check(reqs2[0].lastUserText.includes(needle), `C /prd-development transformed prompt missing ${needle}`);
    }
    checkPmSkillResponse(reqs2[1], {
      skillName: "prd-development",
      expectedFinalText: "PRD_DRAFT_OK",
      context: "C /prd-development",
      from: from2,
      client: mainClient,
    });

    await sendNoRunCommand(mainClient, "/pm off");

    mock.setMode({ type: "text", text: "PASS_THROUGH_OK" });
    const reqStart3 = mock.requests.length;
    const from3 = mainClient.records.length;
    const passThroughPrompt = `/${BACKGROUND_SKILL} 测试隐藏技能不拦截`;
    await sendPromptAndSettle(mainClient, passThroughPrompt);
    const reqs3 = mock.requests.slice(reqStart3);
    check(reqs3.length === 1, `expected 1 model request for background pass-through, got ${reqs3.length}`);
    const passReq = reqs3[0];
    check(!passReq.tools.includes("pm_skill"), "background pass-through must not enable PM tools");
    check(!passReq.hasPersona, "background pass-through must not enable PM persona");
    check(
      passReq.lastUserText.includes(passThroughPrompt),
      `background skill input must pass through unchanged, got: ${passReq.lastUserText.slice(0, 160)}`
    );
    check(
      !passReq.lastUserText.includes("`pm_skill`") && !passReq.lastUserText.includes("Default entry mode"),
      "background skill input must not be transformed into an entry prompt"
    );
    const passReply = lastAssistantTextSince(mainClient, from3);
    check(passReply.includes("PASS_THROUGH_OK"), `pass-through assistant reply mismatch: ${passReply.slice(0, 200)}`);
  });

  await step("D. /pm <entry> <material> and numeric index argument", async () => {
    mock.setMode({ type: "pmSkill", name: "pm-write-prd", finalText: "PM_CMD_ENTRY_OK" });
    const reqStart = mock.requests.length;
    const from = mainClient.records.length;
    await sendPromptAndSettle(mainClient, "/pm pm-write-prd 客服共享收件箱材料");
    const reqs = mock.requests.slice(reqStart);
    check(reqs.length === 2, `expected 2 model requests for /pm pm-write-prd, got ${reqs.length}`);
    const [callReq, finalReq] = reqs;
    checkPersistedRequest(callReq, true, "D /pm <entry> tool-call request");
    for (const needle of ["pm-write-prd", "客服共享收件箱材料", "pm_skill", '{"name":"pm-write-prd"}']) {
      check(callReq.lastUserText.includes(needle), `D /pm <entry> user message missing ${needle}`);
    }
    check(
      countOccurrences(callReq.lastUserText, "请加载并执行 PM 技能") === 1,
      "D /pm <entry> prompt must not be double-transformed"
    );
    checkPmSkillResponse(finalReq, {
      skillName: "pm-write-prd",
      expectedFinalText: "PM_CMD_ENTRY_OK",
      context: "D /pm pm-write-prd",
      from,
      client: mainClient,
    });

    const indexName = userVisibleNames[0];
    mock.setMode({ type: "pmSkill", name: indexName, finalText: "PM_INDEX_OK" });
    const reqStart2 = mock.requests.length;
    const from2 = mainClient.records.length;
    await sendPromptAndSettle(mainClient, "/pm 1 快速验证想法");
    const reqs2 = mock.requests.slice(reqStart2);
    check(reqs2.length === 2, `expected 2 model requests for /pm 1, got ${reqs2.length}`);
    checkPersistedRequest(reqs2[0], true, "D /pm 1 tool-call request");
    for (const needle of [indexName, "快速验证想法", `{"name":"${indexName}"}`]) {
      check(reqs2[0].lastUserText.includes(needle), `D /pm 1 user message missing ${needle}`);
    }
    checkPmSkillResponse(reqs2[1], {
      skillName: indexName,
      expectedFinalText: "PM_INDEX_OK",
      context: "D /pm 1",
      from: from2,
      client: mainClient,
    });

    await mainClient.close();
    mainClient = null;
  });

  await step("E. cross-process persistence and /new isolation", async () => {
    // E1: enable PM, persist entry, run one turn, close.
    const e1 = startPiRpc({ agentDir, workDir, label: "E1" });
    try {
      const state1 = await waitReady(e1);
      const sessionFile1 = state1.sessionFile;
      check(typeof sessionFile1 === "string" && sessionFile1.length > 0, "E1 get_state missing sessionFile");

      await sendNoRunCommand(e1, "/pm");
      const appended = e1.records.find(
        (record) => record.type === "entry_appended" && record.entry && record.entry.customType === "pm-mode-pi"
      );
      check(
        appended && appended.entry.data && appended.entry.data.enabled === true,
        "E1 /pm did not append an enabled pm-mode-pi entry"
      );

      mock.setMode({ type: "text", text: "E_ENABLED_OK" });
      const reqStart1 = mock.requests.length;
      const from1 = e1.records.length;
      await sendPromptAndSettle(e1, "持久化验证：开启一轮");
      const req1 = mock.requests.slice(reqStart1)[0];
      checkPersistedRequest(req1, true, "E1 enabled run");
      check(lastAssistantTextSince(e1, from1).includes("E_ENABLED_OK"), "E1 assistant reply mismatch");
      for (let i = 0; i < 30 && !fs.existsSync(sessionFile1); i += 1) await sleep(100);
      check(fs.existsSync(sessionFile1), `E1 session file was not persisted: ${sessionFile1}`);
      await e1.close();
    } catch (error) {
      e1.kill();
      throw error;
    }

    const sessionFile1 = await (async () => {
      const sessionsRoot = path.join(agentDir, "sessions");
      const files = [];
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const abs = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(abs);
          else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(abs);
        }
      };
      if (fs.existsSync(sessionsRoot)) walk(sessionsRoot);
      files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      for (const file of files) {
        const entry = lastPmEntry(file);
        if (entry && entry.data && entry.data.enabled === true) return file;
      }
      throw new Error("could not find persisted enabled session file after E1");
    })();
    const persistedEntry1 = lastPmEntry(sessionFile1);
    check(persistedEntry1 && persistedEntry1.data.enabled === true, "E1 session file missing enabled pm-mode-pi entry");
    check(Array.isArray(persistedEntry1.data.toolsBefore), "E1 persisted entry missing toolsBefore snapshot");

    // E2: resume session; PM state must restore without /pm.
    const e2 = startPiRpc({ agentDir, workDir, label: "E2", extraArgs: ["--session", sessionFile1] });
    let newSessionFile = null;
    try {
      const state2 = await waitReady(e2);
      check(state2.sessionFile === sessionFile1, `E2 resumed wrong session: ${state2.sessionFile}`);
      mock.setMode({ type: "text", text: "E_RESUMED_OK" });
      const reqStart2 = mock.requests.length;
      const from2 = e2.records.length;
      await sendPromptAndSettle(e2, "恢复后的后续追问");
      const reqResumed = mock.requests.slice(reqStart2)[0];
      checkPersistedRequest(reqResumed, true, "E2 resumed session");
      check(lastAssistantTextSince(e2, from2).includes("E_RESUMED_OK"), "E2 resumed assistant reply mismatch");

      // new_session must NOT inherit PM state from the previous session.
      const newResp = await e2.command({ type: "new_session" });
      check(newResp.success === true, `new_session failed: ${JSON.stringify(newResp)}`);
      check(newResp.data && newResp.data.cancelled === false, `new_session cancelled: ${JSON.stringify(newResp.data)}`);
      let stateNew = null;
      for (let i = 0; i < 50; i += 1) {
        const resp = await e2.command({ type: "get_state" });
        if (resp.success && resp.data && resp.data.sessionFile !== sessionFile1) {
          stateNew = resp.data;
          break;
        }
        await sleep(100);
      }
      check(stateNew, "new_session did not switch to a new session file");
      newSessionFile = stateNew.sessionFile;
      check(typeof newSessionFile === "string" && newSessionFile.length > 0, "new_session get_state missing sessionFile");

      mock.setMode({ type: "text", text: "E_NEW_SESSION_OK" });
      const reqStart3 = mock.requests.length;
      const from3 = e2.records.length;
      await sendPromptAndSettle(e2, "新会话普通对话");
      const reqNew = mock.requests.slice(reqStart3)[0];
      check(!reqNew.tools.includes("pm_skill"), "new session must not inherit pm_skill tool");
      check(!reqNew.hasPersona, "new session must not inherit PM persona");
      checkBaseToolSet(reqNew, "E2 new session");
      check(lastAssistantTextSince(e2, from3).includes("E_NEW_SESSION_OK"), "E2 new session assistant reply mismatch");
      for (let i = 0; i < 30 && !fs.existsSync(newSessionFile); i += 1) await sleep(100);
      check(fs.existsSync(newSessionFile), `new session file was not persisted: ${newSessionFile}`);

      // Re-enable, confirm, then disable and persist the disabled state.
      await sendNoRunCommand(e2, "/pm");
      mock.setMode({ type: "text", text: "E_REENABLED_OK" });
      const reqStart4 = mock.requests.length;
      await sendPromptAndSettle(e2, "新会话开启后确认");
      const reqRe = mock.requests.slice(reqStart4)[0];
      checkPersistedRequest(reqRe, true, "E2 re-enabled run");
      await sendNoRunCommand(e2, "/pm off");
      const stateBeforeClose = await e2.command({ type: "get_state" });
      check(stateBeforeClose.data.sessionFile === newSessionFile, "E2 session file changed unexpectedly before close");
      await e2.close();
    } catch (error) {
      e2.kill();
      throw error;
    }
    const persistedOff = lastPmEntry(newSessionFile);
    check(
      persistedOff && persistedOff.data && persistedOff.data.enabled === false,
      `E2 session file must end with a disabled pm-mode-pi entry, got ${JSON.stringify(persistedOff)}`
    );

    // E3: resume the disabled session; PM state must stay off.
    const e3 = startPiRpc({ agentDir, workDir, label: "E3", extraArgs: ["--session", newSessionFile] });
    try {
      const state3 = await waitReady(e3);
      check(state3.sessionFile === newSessionFile, `E3 resumed wrong session: ${state3.sessionFile}`);
      mock.setMode({ type: "text", text: "E_DISABLED_RESUME_OK" });
      const reqStart5 = mock.requests.length;
      const from5 = e3.records.length;
      await sendPromptAndSettle(e3, "关闭状态恢复后的对话");
      const reqOffResume = mock.requests.slice(reqStart5)[0];
      check(!reqOffResume.tools.includes("pm_skill"), "disabled resumed session must not activate pm_skill");
      check(!reqOffResume.hasPersona, "disabled resumed session must not inject PM persona");
      checkBaseToolSet(reqOffResume, "E3 disabled resumed session");
      check(lastAssistantTextSince(e3, from5).includes("E_DISABLED_RESUME_OK"), "E3 assistant reply mismatch");
      await e3.close();
    } catch (error) {
      e3.kill();
      throw error;
    }
  });

  await step("E3. real RPC fork to pre-PM branch and switch_session back restores branch state", async () => {
    const e3 = startPiRpc({ agentDir, workDir, label: "E3-fork" });
    try {
      const state0 = await waitReady(e3);
      const sessionFile = state0.sessionFile;
      check(typeof sessionFile === "string" && sessionFile.length > 0, "E3 get_state missing sessionFile");

      mock.setMode({ type: "text", text: "E3_ANCHOR_OK" });
      const anchorReqStart = mock.requests.length;
      const anchorFrom = e3.records.length;
      await sendPromptAndSettle(e3, "PM开启前的分叉锚点材料");
      const anchorReq = mock.requests.slice(anchorReqStart)[0];
      check(!anchorReq.tools.includes("pm_skill"), "E3 anchor must run before PM is enabled");
      check(!anchorReq.hasPersona, "E3 anchor must not include PM persona");
      check(lastAssistantTextSince(e3, anchorFrom).includes("E3_ANCHOR_OK"), "E3 anchor assistant reply mismatch");

      const entriesResp = await e3.command({ type: "get_entries" });
      check(entriesResp.success === true, `get_entries failed: ${JSON.stringify(entriesResp)}`);
      const entries = Array.isArray(entriesResp.data)
        ? entriesResp.data
        : entriesResp.data && Array.isArray(entriesResp.data.entries)
          ? entriesResp.data.entries
          : [];
      check(entries.length > 0, `get_entries returned no entries: ${JSON.stringify(entriesResp).slice(0, 400)}`);
      const anchorEntry = [...entries].reverse().find((entry) => {
        if (!entry || entry.type !== "message" || !entry.message || entry.message.role !== "user") return false;
        return contentToText(entry.message.content).includes("PM开启前的分叉锚点材料");
      });
      check(
        anchorEntry && typeof anchorEntry.id === "string" && anchorEntry.id.length > 0,
        "could not locate anchor user message entry id"
      );
      const anchorEntryId = anchorEntry.id;

      for (let i = 0; i < 30 && !fs.existsSync(sessionFile); i += 1) await sleep(100);
      check(fs.existsSync(sessionFile), `E3 session file was not persisted: ${sessionFile}`);
      check(lastPmEntry(sessionFile) === null, "E3 anchor session must not contain a pm-mode-pi entry before /pm");

      await sendNoRunCommand(e3, "/pm");
      mock.setMode({ type: "text", text: "E3_PM_ON_OK" });
      const onReqStart = mock.requests.length;
      const onFrom = e3.records.length;
      await sendPromptAndSettle(e3, "开启PM后的分支消息");
      const onReq = mock.requests.slice(onReqStart)[0];
      checkPersistedRequest(onReq, true, "E3 PM-on branch");
      check(lastAssistantTextSince(e3, onFrom).includes("E3_PM_ON_OK"), "E3 PM-on assistant reply mismatch");

      const origStateResp = await e3.command({ type: "get_state" });
      check(origStateResp.success === true && origStateResp.data, "E3 get_state before fork failed");
      const origSessionFile = origStateResp.data.sessionFile;
      check(
        typeof origSessionFile === "string" && origSessionFile.length > 0,
        "E3 get_state before fork missing sessionFile"
      );
      check(fs.existsSync(origSessionFile), `E3 original session file missing: ${origSessionFile}`);
      const origPmEntry = lastPmEntry(origSessionFile);
      check(
        origPmEntry && origPmEntry.data && origPmEntry.data.enabled === true,
        "E3 original branch missing enabled pm-mode-pi entry"
      );

      const forkResp = await e3.command({ type: "fork", entryId: anchorEntryId });
      check(forkResp.success === true, `fork failed: ${JSON.stringify(forkResp)}`);
      check(forkResp.data && forkResp.data.cancelled === false, `fork cancelled: ${JSON.stringify(forkResp.data)}`);
      let forkState = null;
      for (let i = 0; i < 50; i += 1) {
        const resp = await e3.command({ type: "get_state" });
        if (
          resp.success &&
          resp.data &&
          typeof resp.data.sessionFile === "string" &&
          resp.data.sessionFile.length > 0 &&
          resp.data.sessionFile !== origSessionFile
        ) {
          forkState = resp.data;
          break;
        }
        await sleep(100);
      }
      check(forkState, "fork did not switch to a new session file");

      mock.setMode({ type: "text", text: "E3_FORK_QA_OK" });
      const forkReqStart = mock.requests.length;
      const forkFrom = e3.records.length;
      await sendPromptAndSettle(e3, "分叉分支追问");
      const forkReq = mock.requests.slice(forkReqStart)[0];
      checkPersistedRequest(forkReq, false, "E3 forked pre-PM branch");
      checkBaseToolSet(forkReq, "E3 forked pre-PM branch");
      check(lastAssistantTextSince(e3, forkFrom).includes("E3_FORK_QA_OK"), "E3 fork assistant reply mismatch");

      const switchResp = await e3.command({ type: "switch_session", sessionPath: origSessionFile });
      check(switchResp.success === true, `switch_session failed: ${JSON.stringify(switchResp)}`);
      let switchedState = null;
      for (let i = 0; i < 50; i += 1) {
        const resp = await e3.command({ type: "get_state" });
        if (resp.success && resp.data && resp.data.sessionFile === origSessionFile) {
          switchedState = resp.data;
          break;
        }
        await sleep(100);
      }
      check(switchedState, "switch_session did not return to the original session file");

      mock.setMode({ type: "text", text: "E3_BACK_QA_OK" });
      const backReqStart = mock.requests.length;
      const backFrom = e3.records.length;
      await sendPromptAndSettle(e3, "切回原分支追问");
      const backReq = mock.requests.slice(backReqStart)[0];
      checkPersistedRequest(backReq, true, "E3 switch_session back to PM branch");
      check(lastAssistantTextSince(e3, backFrom).includes("E3_BACK_QA_OK"), "E3 back assistant reply mismatch");

      await sendNoRunCommand(e3, "/pm off");
      await e3.close();
      console.log(
        "      fork->pre-PM branch clean (no pm_skill/persona), switch_session back -> PM restored (pm_skill+persona)"
      );
    } catch (error) {
      e3.kill();
      throw error;
    }
  });

  await step("F. pi remove uninstalls cleanly", async () => {
    const res = runPi(["remove", INSTALL_PKG_DIR], { cwd: workDir, agentDir });
    check(res.status === 0, `pi remove failed rc=${res.status}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
    const settings = readSettings(agentDir);
    check(settings, "settings.json missing after remove");
    check(
      !settingsDeclaresPackage(settings, agentDir, INSTALL_PKG_DIR),
      `settings.json still declares package after remove: ${JSON.stringify(settings.packages)}`
    );

    const f = startPiRpc({ agentDir, workDir, label: "F" });
    try {
      await waitReady(f);
      const commandsResp = await f.command({ type: "get_commands" });
      check(commandsResp.success === true, `F get_commands failed: ${JSON.stringify(commandsResp)}`);
      const commands = commandsResp.data.commands || [];
      check(
        !commands.some((command) => command.name === "pm" && command.source === "extension"),
        "pm extension command still registered after pi remove"
      );
      const pkgPrefix = `${INSTALL_PKG_DIR}${path.sep}`;
      const leftover = commands.filter((command) => {
        const info = command.sourceInfo || {};
        return [info.path, info.baseDir].some((candidate) => {
          if (typeof candidate !== "string" || !candidate) return false;
          const resolved = path.resolve(candidate);
          return resolved === INSTALL_PKG_DIR || resolved.startsWith(pkgPrefix);
        });
      });
      check(leftover.length === 0, `package resources still listed after pi remove: ${JSON.stringify(leftover.map((c) => c.name))}`);
      checkNoSkillPollution(commands, "F after remove");

      mock.setMode({ type: "text", text: "F_UNINSTALLED_OK" });
      const reqStart = mock.requests.length;
      const from = f.records.length;
      await sendPromptAndSettle(f, "卸载后普通对话");
      const req = mock.requests.slice(reqStart)[0];
      check(!req.tools.includes("pm_skill"), "pm_skill tool still present after uninstall");
      check(!req.hasPersona, "PM persona still present after uninstall");
      checkBaseToolSet(req, "F after remove");
      check(lastAssistantTextSince(f, from).includes("F_UNINSTALLED_OK"), "F assistant reply mismatch");
      await f.close();
    } catch (error) {
      f.kill();
      throw error;
    }
  });

  await step("G. isolation invariants (real settings, repo cleanliness)", async () => {
    check(realSettingsUnchanged(realSettingsBefore), "real ~/.pi/agent/settings.json was modified during e2e");
    check(!fs.existsSync(path.join(REPO_ROOT, ".pi")), "repository must not contain a .pi directory after e2e");
    const strayJsonl = [];
    const scanRepo = (dir, depth) => {
      if (depth > 4) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) scanRepo(abs, depth + 1);
        else if (entry.isFile() && entry.name.endsWith(".jsonl")) strayJsonl.push(abs);
      }
    };
    scanRepo(REPO_ROOT, 0);
    check(strayJsonl.length === 0, `unexpected session jsonl files in repo: ${strayJsonl.join(", ")}`);
  });

  const elapsed = Date.now() - totalStart;
  console.log(`\nE2E PASS: ${stepResults.filter((r) => r.ok).length}/${stepResults.length} steps, ${elapsed}ms total`);
}

let cleanupPromise = null;

function cleanup() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    for (const client of [...clients]) {
      try {
        client.kill();
      } catch {
        // ignore
      }
    }
    if (mock) {
      try {
        await mock.close();
      } catch {
        // ignore
      }
    }
    if (tempRoot) {
      try {
        const chmodTree = (dir) => {
          try {
            fs.chmodSync(dir, 0o700);
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
              const abs = path.join(dir, entry.name);
              if (entry.isDirectory()) chmodTree(abs);
              else if (entry.isFile()) fs.chmodSync(abs, 0o600);
            }
          } catch {
            // ignore
          }
        };
        chmodTree(tempRoot);
        fs.rmSync(tempRoot, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  })();
  return cleanupPromise;
}

function printDiagnostics(error) {
  if (stepResults.length > 0) {
    console.error("\nStep results so far:");
    for (const result of stepResults) {
      console.error(`  ${result.ok ? "PASS" : "FAIL"} ${result.name} (${result.ms}ms)${result.ok ? "" : `: ${result.error}`}`);
    }
  }
  if (mock) {
    const recent = mock.requests.slice(-10);
    console.error(`\nMock requests (last ${recent.length} of ${mock.requests.length}):`);
    for (const req of recent) {
      console.error(
        `  #${req.index} mode=${req.mode} kind=${req.responseKind} tools=[${req.tools.join(",")}] persona=${req.hasPersona} user=${JSON.stringify(
          String(req.lastUserText || "").slice(0, 120)
        )} toolMsgs=${req.toolMessagesAfterLastUser.length} text=${JSON.stringify(String(req.responseText || "").slice(0, 80))}`
      );
    }
  }
  for (const client of clients) {
    console.error(`\nPi process ${client.label} stderr tail:\n${client.stderr.slice(-2000)}`);
    console.error(`Pi process ${client.label} records tail:\n${client.tail(10)}`);
    if (client.unparsed.length > 0) console.error(`Unparsed stdout lines: ${client.unparsed.slice(-5).join("\n")}`);
  }
  if (tempRoot) console.error(`\nTemp root: ${tempRoot}`);
  console.error(`\nFailure detail: ${error && error.stack ? error.stack : error}`);
}

async function handleSignal(signalName, exitCode) {
  console.error(`\n[e2e] received ${signalName}, cleaning up...`);
  try {
    await cleanup();
  } catch {
    // ignore
  }
  process.exit(exitCode);
}

const onSigint = () => {
  void handleSignal("SIGINT", 130);
};
const onSigterm = () => {
  void handleSignal("SIGTERM", 143);
};
process.once("SIGINT", onSigint);
process.once("SIGTERM", onSigterm);

try {
  await main();
} catch (error) {
  console.error(`\nE2E FAILED: ${error && error.message ? error.message : error}`);
  printDiagnostics(error);
  process.exitCode = 1;
} finally {
  await cleanup();
  process.removeListener("SIGINT", onSigint);
  process.removeListener("SIGTERM", onSigterm);
}
