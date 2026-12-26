#!/usr/bin/env node
/**
 * Offline end-to-end verification for the MiniMax Code (MCode) Preview plugin.
 *
 * Runs against real MCode CLI 0.7.4 without login and without network model calls:
 * - uses temporary MINIMAX_DATA_DIR roots only (never the real ~/.minimax);
 * - verifies plugin discovery, hook snapshot materialization, disable/enable,
 *   uninstall reflection, snapshot hook execution with the real MCode env/stdin
 *   protocol, and npm tarball self-contained installation;
 * - cleans up temporary roots (restoring write permission on read-only MCode
 *   snapshots first) and verifies the real ~/.minimax was not modified.
 *
 * Usage: node packages/mcode/e2e/e2e.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(E2E_DIR, "..");
const REPO_ROOT = path.resolve(PKG_DIR, "..", "..");
const INSTALL_SCRIPT = path.join(PKG_DIR, "scripts", "install.mjs");
const BUILD_SCRIPT = path.join(REPO_ROOT, "scripts", "build-hosts.mjs");
const PLUGIN_JSON_PATH = path.join(PKG_DIR, ".minimax-plugin", "plugin.json");
const MCODE_BIN = process.env.MCODE_BIN || "mcode";
const NPM_BIN = process.platform === "win32" ? "npm.cmd" : "npm";
const PLUGIN_ID = "pm-mode@local";
const EXPECTED_SKILL_COUNT = 101;
const EXPECTED_ENTRY_COUNT = 24;
const HOOK_ERROR_TOKENS = ["HOOK_SCHEMA_INVALID", "HOOK_EVENT_UNSUPPORTED", "HOOK_HANDLER_UNSUPPORTED"];

function errorMessage(error) {
  if (error && typeof error === "object" && typeof error.message === "string") return error.message;
  return String(error);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function forceRemove(targetPath) {
  let st;
  try {
    st = fs.lstatSync(targetPath);
  } catch {
    return;
  }
  if (st.isSymbolicLink()) {
    fs.unlinkSync(targetPath);
    return;
  }
  if (st.isDirectory()) {
    try {
      fs.chmodSync(targetPath, 0o700);
    } catch {
      // best effort before descending
    }
    for (const name of fs.readdirSync(targetPath)) forceRemove(path.join(targetPath, name));
    fs.rmdirSync(targetPath);
    return;
  }
  try {
    fs.chmodSync(targetPath, 0o600);
  } catch {
    // best effort before unlink
  }
  fs.unlinkSync(targetPath);
}

function spawnNode(scriptPath, args, options = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
    timeout: options.timeout ?? 60000,
    cwd: options.cwd,
    env: options.env,
    input: options.input,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function runChecked(result, label) {
  if (result.error) throw new Error(`${label} failed to start: ${result.error.message}`);
  if (result.status !== 0) {
    const stderr = String(result.stderr || "").trim().split("\n").slice(-8).join("\n");
    const stdout = String(result.stdout || "").trim().split("\n").slice(-8).join("\n");
    throw new Error(`${label} exited ${result.status}\nstdout: ${stdout}\nstderr: ${stderr}`);
  }
  return result;
}

function statOrMissing(absPath) {
  try {
    const st = fs.statSync(absPath);
    return { exists: true, mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return { exists: false, mtimeMs: null, size: null };
  }
}

function walkTree(rootDir) {
  const out = { files: [], dirs: [], symlinks: [] };
  function walk(absPath, rel) {
    const st = fs.lstatSync(absPath);
    if (st.isSymbolicLink()) {
      out.symlinks.push(rel);
      return;
    }
    if (st.isDirectory()) {
      if (rel) out.dirs.push({ rel, abs: absPath, mode: st.mode & 0o777 });
      for (const name of fs.readdirSync(absPath)) walk(path.join(absPath, name), rel ? `${rel}/${name}` : name);
      return;
    }
    if (st.isFile()) out.files.push({ rel, abs: absPath, mode: st.mode & 0o777 });
  }
  walk(rootDir, "");
  return out;
}

function countSkillFiles(dir) {
  const skillsDir = path.join(dir, "skills");
  if (!fs.existsSync(skillsDir)) return 0;
  return fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(skillsDir, entry.name, "SKILL.md"))).length;
}

function readEntryNames() {
  const plugin = JSON.parse(fs.readFileSync(PLUGIN_JSON_PATH, "utf8"));
  return plugin.skills.map((item) => item.split("/")[1]);
}

function assertInstalledPlugin(targetDir, entryNames) {
  const st = fs.lstatSync(targetDir);
  assert(!st.isSymbolicLink() && st.isDirectory(), `target must be a real directory: ${targetDir}`);
  const tree = walkTree(targetDir);
  assertEqual(tree.symlinks.length, 0, "installed tree must not contain symlinks");
  for (const dir of tree.dirs) {
    assertEqual(dir.mode, 0o755, `dir mode ${dir.rel}`);
  }
  for (const file of tree.files) {
    assertEqual(file.mode, 0o644, `file mode ${file.rel}`);
    fs.accessSync(file.abs, fs.constants.R_OK | fs.constants.W_OK);
  }
  assertEqual(countSkillFiles(targetDir), EXPECTED_SKILL_COUNT, "installed SKILL.md count");
  const plugin = JSON.parse(fs.readFileSync(path.join(targetDir, ".minimax-plugin", "plugin.json"), "utf8"));
  assertEqual(plugin.name, "pm-mode", "installed plugin.json name");
  for (const name of entryNames) {
    assert(fs.existsSync(path.join(targetDir, "skills", name, "SKILL.md")), `missing entry skill file: ${name}`);
  }
  assert(fs.existsSync(path.join(targetDir, "hooks", "pm-hook.mjs")), "installed hook missing");
  assert(fs.existsSync(path.join(targetDir, "hooks", "hooks.json")), "installed hooks.json missing");
  assert(fs.existsSync(path.join(targetDir, "persona.md")), "installed persona.md missing");
  return tree;
}

function runMcode(args, { dataDir, cwd, timeout = 60000 }) {
  const result = spawnSync(MCODE_BIN, args, {
    cwd,
    env: { ...process.env, MINIMAX_DATA_DIR: dataDir },
    encoding: "utf8",
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`mcode ${args.join(" ")} failed to start: ${result.error.message}`);
  return result;
}

function parseJsonStdout(result, label) {
  runChecked(result, label);
  const text = String(result.stdout || "").trim();
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} did not return JSON: ${errorMessage(error)}; first 300 chars: ${text.slice(0, 300)}`);
  }
}

function findPluginEntry(json, pluginId) {
  const buckets = [];
  if (Array.isArray(json)) buckets.push(json);
  if (json && typeof json === "object") {
    for (const key of ["installed", "available", "plugins"]) {
      if (Array.isArray(json[key])) buckets.push(json[key]);
    }
  }
  for (const list of buckets) {
    for (const entry of list) {
      if (entry && entry.pluginId === pluginId) return entry;
    }
  }
  return null;
}

function readTail(absPath, maxBytes) {
  const st = fs.statSync(absPath);
  const length = Math.min(st.size, maxBytes);
  const start = st.size - length;
  const buffer = Buffer.alloc(length);
  const fd = fs.openSync(absPath, "r");
  try {
    if (length > 0) fs.readSync(fd, buffer, 0, length, start);
  } finally {
    fs.closeSync(fd);
  }
  return buffer.toString("utf8");
}

function collectFiles(rootDir, predicate) {
  const out = [];
  function walk(absDir) {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(absDir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile() && predicate(abs)) out.push(abs);
    }
  }
  walk(rootDir);
  return out.sort();
}

function findSnapshotRoot(mcHome) {
  const cacheDir = path.join(mcHome, "v2", "plugin-hook-cache");
  if (!fs.existsSync(cacheDir)) return null;
  const candidates = fs
    .readdirSync(cacheDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => path.join(cacheDir, entry.name))
    .filter(
      (dir) =>
        fs.existsSync(path.join(dir, "hooks", "pm-hook.mjs")) && fs.existsSync(path.join(dir, "persona.md"))
    )
    .sort();
  return candidates.length > 0 ? candidates[0] : null;
}

function snapshotHookEnv(snapshotRoot, hookDataDir, workspace) {
  const env = {};
  for (const key of ["PATH", "HOME", "LANG", "TMPDIR"]) {
    if (typeof process.env[key] === "string") env[key] = process.env[key];
  }
  env.PLUGIN_ROOT = snapshotRoot;
  env.CLAUDE_PLUGIN_ROOT = snapshotRoot;
  env.MINIMAX_PLUGIN_ROOT = snapshotRoot;
  env.PLUGIN_DATA = hookDataDir;
  env.CLAUDE_PLUGIN_DATA = hookDataDir;
  env.MINIMAX_PROJECT_DIR = workspace;
  return env;
}

function runHookScript(hookScript, { env, cwd, payload }) {
  return spawnNode(hookScript, [], {
    env,
    cwd,
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    timeout: 10000,
  });
}

function parseHookStdout(result, label) {
  runChecked(result, label);
  assert(result.stdout.length > 0, `${label}: expected JSON stdout`);
  const parsed = JSON.parse(result.stdout);
  const keys = Object.keys(parsed);
  assertEqual(keys.length, 1, `${label}: top-level keys`);
  assertEqual(keys[0], "hookSpecificOutput", `${label}: top-level key`);
  const inner = parsed.hookSpecificOutput;
  assert(inner && typeof inner === "object", `${label}: hookSpecificOutput must be an object`);
  assertEqual(typeof inner.hookEventName, "string", `${label}: hookEventName type`);
  assertEqual(typeof inner.additionalContext, "string", `${label}: additionalContext type`);
  return inner;
}

function listSessionStateFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => /^[0-9a-f]{40}\.json$/.test(name));
}

function findLingeringProcessPids(needle) {
  const ps = spawnSync("ps", ["-ax", "-o", "pid=,command="], { encoding: "utf8", timeout: 10000 });
  if (ps.error || ps.status !== 0) return [];
  const pids = [];
  for (const line of String(ps.stdout || "").split("\n")) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number.parseInt(match[1], 10);
    const command = match[2];
    if (pid === process.pid) continue;
    if (command.includes(needle)) pids.push(pid);
  }
  return pids;
}

function sleepSync(ms) {
  const shared = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(shared, 0, 0, ms);
}

function cleanupLingeringProcesses(tmpRoot) {
  const killed = [];
  const initial = findLingeringProcessPids(tmpRoot);
  if (initial.length === 0) return killed;
  for (const pid of initial) {
    try {
      process.kill(pid, "SIGTERM");
      killed.push(pid);
    } catch {
      // process may have exited already
    }
  }
  sleepSync(300);
  for (const pid of findLingeringProcessPids(tmpRoot)) {
    try {
      process.kill(pid, "SIGKILL");
      if (!killed.includes(pid)) killed.push(pid);
    } catch {
      // ignore
    }
  }
  return killed;
}

function main() {
  const results = [];
  let currentStep = null;
  const pass = (name, detail = "") => {
    results.push({ name, ok: true, detail });
    console.log(`[PASS] ${name}${detail ? ` — ${detail}` : ""}`);
  };
  const fail = (name, detail = "") => {
    results.push({ name, ok: false, detail });
    console.error(`[FAIL] ${name}${detail ? ` — ${detail}` : ""}`);
  };
  const step = (name, fn) => {
    currentStep = name;
    const detail = fn();
    currentStep = null;
    pass(name, typeof detail === "string" ? detail : "");
    return detail;
  };

  const realMinimaxDir = path.join(os.homedir(), ".minimax");
  const realPluginDir = path.join(realMinimaxDir, "plugins", "pm-mode");
  const realConfigPath = path.join(realMinimaxDir, "config.yaml");
  const baseline = {
    pluginExists: fs.existsSync(realPluginDir),
    config: statOrMissing(realConfigPath),
  };
  let tmpRoot = null;

  try {
    const entryNames = readEntryNames();
    step("baseline real user MCode data directory", () => {
      assert(!baseline.pluginExists, `pre-existing ${realPluginDir} must not exist before e2e`);
      assertEqual(entryNames.length, EXPECTED_ENTRY_COUNT, "package plugin.json entries");
      assert(fs.existsSync(BUILD_SCRIPT), `missing build script: ${BUILD_SCRIPT}`);
      assert(fs.existsSync(INSTALL_SCRIPT), `missing install script: ${INSTALL_SCRIPT}`);
      return `~/.minimax/plugins/pm-mode absent; config.yaml ${
        baseline.config.exists ? `stat mtimeMs=${Math.trunc(baseline.config.mtimeMs)} size=${baseline.config.size}` : "absent"
      }`;
    });

    tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pm-mcode-e2e-")));
    const workspace = path.join(tmpRoot, "workspace");
    const mcHome = path.join(tmpRoot, "mc-home");
    fs.mkdirSync(workspace, { recursive: true });

    step("build host artifacts (node scripts/build-hosts.mjs)", () => {
      const result = spawnNode(BUILD_SCRIPT, [], { cwd: REPO_ROOT, timeout: 120000 });
      runChecked(result, "build-hosts.mjs");
      const lines = String(result.stdout || "").trim().split(/\r?\n/);
      return lines.filter((line) => line.includes("wrote packages/mcode")).slice(-1)[0] || "build OK";
    });

    step("installer --dry-run writes nothing", () => {
      const dryHome = path.join(tmpRoot, "dry-home");
      const result = spawnNode(INSTALL_SCRIPT, ["--install", "--dry-run", "--data-dir", dryHome], {
        cwd: workspace,
        timeout: 60000,
      });
      runChecked(result, "installer --dry-run");
      assert(!fs.existsSync(dryHome), "dry-run must not create the data directory");
      assert(/files to copy: \d+/.test(result.stdout), "dry-run should report planned file count");
      const match = /files to copy: (\d+)/.exec(result.stdout);
      return `data dir not created; planned files=${match ? match[1] : "?"}`;
    });

    let targetDir = path.join(mcHome, "plugins", "pm-mode");
    step("installer --install copies plugin safely (101 skills, 24 entries)", () => {
      const result = spawnNode(INSTALL_SCRIPT, ["--install", "--data-dir", mcHome], { cwd: workspace, timeout: 60000 });
      runChecked(result, "installer --install");
      const tree = assertInstalledPlugin(targetDir, entryNames);
      const pluginsEntries = fs.readdirSync(path.join(mcHome, "plugins"));
      assertEqual(JSON.stringify(pluginsEntries), JSON.stringify(["pm-mode"]), "plugins directory residue");
      return `files=${tree.files.length}, skills=${countSkillFiles(targetDir)}, entries=${entryNames.length}, no symlinks, writable`;
    });

    step("mcode plugin list --available --json discovers pm-mode@local (skillCount 24)", () => {
      const list = parseJsonStdout(
        runMcode(["plugin", "list", "--available", "--json"], { dataDir: mcHome, cwd: workspace }),
        "mcode plugin list --available --json"
      );
      const entry = findPluginEntry(list, PLUGIN_ID);
      assert(entry, `plugin ${PLUGIN_ID} not found in mcode plugin list output`);
      assertEqual(entry.installed, true, "installed");
      assertEqual(entry.enabled, true, "enabled");
      assertEqual(entry.capabilities?.skillCount, 24, "capabilities.skillCount");
      assertEqual(entry.capabilities?.appCount, 0, "capabilities.appCount");
      assertEqual(entry.capabilities?.mcpServerCount, 0, "capabilities.mcpServerCount");
      return `pluginId=${entry.pluginId} installed=${entry.installed} enabled=${entry.enabled} skillCount=${entry.capabilities.skillCount} appCount=${entry.capabilities.appCount} mcpServerCount=${entry.capabilities.mcpServerCount}`;
    });

    let snapshotRoot = null;
    step("MCode materializes read-only plugin-hook-cache snapshot (101 skills)", () => {
      snapshotRoot = findSnapshotRoot(mcHome);
      assert(snapshotRoot, "plugin-hook-cache snapshot with hooks/pm-hook.mjs and persona.md not found");
      const hooksDoc = JSON.parse(fs.readFileSync(path.join(snapshotRoot, "hooks", "hooks.json"), "utf8"));
      const events = Object.keys(hooksDoc.hooks || {}).sort();
      assertEqual(JSON.stringify(events), JSON.stringify(["SessionStart", "UserPromptSubmit"]), "snapshot hook events");
      const skillCount = countSkillFiles(snapshotRoot);
      assertEqual(skillCount, EXPECTED_SKILL_COUNT, "snapshot SKILL.md count");
      const persona = fs.readFileSync(path.join(snapshotRoot, "persona.md"), "utf8");
      assert(persona.includes("{{SKILLS_ROOT}}"), "snapshot persona.md must keep the placeholder template");
      const snapshotStat = fs.lstatSync(snapshotRoot);
      return `snapshot=${path.basename(snapshotRoot)}, skills=${skillCount}, events=${events.join("/")}, mode=${(snapshotStat.mode & 0o777).toString(8)}`;
    });

    step("MCode logs contain no pm-mode hook schema/event/handler errors", () => {
      const logFiles = collectFiles(mcHome, (abs) => abs.endsWith(".log") || abs.endsWith(".jsonl"));
      let tokenHits = 0;
      const related = [];
      for (const abs of logFiles) {
        const text = readTail(abs, 2 * 1024 * 1024);
        for (const line of text.split(/\r?\n/)) {
          for (const token of HOOK_ERROR_TOKENS) {
            if (!line.includes(token)) continue;
            tokenHits += 1;
            if (/pm-mode|pm-mode@local|pm-hook/.test(line)) {
              related.push(`${path.relative(mcHome, abs)}: ${line.slice(0, 240)}`);
            }
          }
        }
      }
      assertEqual(related.length, 0, `related hook error log lines: ${related.join(" | ")}`);
      return `scanned ${logFiles.length} log file(s), ${tokenHits} hook-error token hit(s), 0 related to pm-mode`;
    });

    step("mcode plugin disable/enable toggles enabled state", () => {
      runChecked(runMcode(["plugin", "disable", PLUGIN_ID], { dataDir: mcHome, cwd: workspace }), "mcode plugin disable");
      const disabled = parseJsonStdout(
        runMcode(["plugin", "list", "--json"], { dataDir: mcHome, cwd: workspace }),
        "mcode plugin list --json (disabled)"
      );
      const disabledEntry = findPluginEntry(disabled, PLUGIN_ID);
      assert(disabledEntry, "plugin missing after disable");
      assertEqual(disabledEntry.enabled, false, "enabled after disable");

      runChecked(runMcode(["plugin", "enable", PLUGIN_ID], { dataDir: mcHome, cwd: workspace }), "mcode plugin enable");
      const enabled = parseJsonStdout(
        runMcode(["plugin", "list", "--json"], { dataDir: mcHome, cwd: workspace }),
        "mcode plugin list --json (enabled)"
      );
      const enabledEntry = findPluginEntry(enabled, PLUGIN_ID);
      assert(enabledEntry, "plugin missing after enable");
      assertEqual(enabledEntry.enabled, true, "enabled after enable");
      return `enabled ${disabledEntry.enabled} -> ${enabledEntry.enabled}`;
    });

    step("hook from materialized snapshot runs the full state machine with minimal env", () => {
      assert(snapshotRoot, "snapshot root missing");
      const hookData = path.join(mcHome, "hook-test-data");
      const hookScript = path.join(snapshotRoot, "hooks", "pm-hook.mjs");
      const env = snapshotHookEnv(snapshotRoot, hookData, workspace);
      const skillsRoot = path.join(snapshotRoot, "skills");
      const sessionId = "e2e-session-1";
      const basePayload = { session_id: sessionId, cwd: workspace };

      const inactive = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "UserPromptSubmit", prompt: "今天天气怎么样" },
      });
      runChecked(inactive, "snapshot hook inactive prompt");
      assertEqual(inactive.stdout, "", "inactive prompt stdout must be empty");

      const entered = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: {
          ...basePayload,
          hook_event_name: "UserPromptSubmit",
          prompt: "/pm-write-prd 客服收件箱",
        },
      });
      const enteredInner = parseHookStdout(entered, "snapshot hook /pm-write-prd");
      assertEqual(enteredInner.hookEventName, "UserPromptSubmit", "entered event name");
      assert(enteredInner.additionalContext.includes(skillsRoot), "additionalContext must reference snapshot skills root");
      assert(!enteredInner.additionalContext.includes("{{SKILLS_ROOT}}"), "placeholder must be replaced");
      assert(enteredInner.additionalContext.length < 60000, "additionalContext must stay below 60000 chars");
      assert(enteredInner.additionalContext.startsWith("[PM Mode 会话规则：PM 模式已开启。"), "entered header");
      assertEqual(listSessionStateFiles(hookData).length, 1, "state file count after enter");

      const problemStatement = path.join(skillsRoot, "problem-statement", "SKILL.md");
      const problemTemplate = path.join(skillsRoot, "problem-statement", "template.md");
      const protoPersona = path.join(skillsRoot, "proto-persona", "SKILL.md");
      const psStat = fs.lstatSync(problemStatement);
      assert(psStat.isFile() && !psStat.isSymbolicLink(), "problem-statement/SKILL.md must be a real file");
      const psText = fs.readFileSync(problemStatement, "utf8");
      assert(psText.trim().length > 100, "problem-statement/SKILL.md must be readable and non-empty");
      assert(fs.readFileSync(problemTemplate, "utf8").trim().length > 0, "problem-statement/template.md must exist");
      assert(fs.readdirSync(path.join(skillsRoot, "problem-statement")).includes("examples"), "problem-statement/examples missing");
      assert(fs.readFileSync(protoPersona, "utf8").trim().length > 100, "proto-persona/SKILL.md must be readable");

      const followUp = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "UserPromptSubmit", prompt: "继续，按 PRD 主流程推进" },
      });
      runChecked(followUp, "snapshot hook follow-up");
      assertEqual(followUp.stdout, "", "active follow-up stdout must be empty");
      assertEqual(listSessionStateFiles(hookData).length, 1, "state file must remain after active follow-up");

      for (let i = 0; i < 6; i += 1) {
        const round = runHookScript(hookScript, {
          env,
          cwd: workspace,
          payload: { ...basePayload, hook_event_name: "UserPromptSubmit", prompt: `继续第 ${i + 1} 轮` },
        });
        runChecked(round, `snapshot hook active round ${i + 1}`);
        assertEqual(round.stdout, "", `active round ${i + 1} stdout must be empty`);
      }
      assertEqual(listSessionStateFiles(hookData).length, 1, "state file must remain after 6 active rounds");

      const compacted = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "SessionStart", source: "compact" },
      });
      const compactInner = parseHookStdout(compacted, "snapshot hook SessionStart(compact)");
      assertEqual(compactInner.hookEventName, "SessionStart", "compact SessionStart event name");
      assert(compactInner.additionalContext.includes(skillsRoot), "compact SessionStart must inject skills root");
      assert(
        compactInner.additionalContext.startsWith("[PM Mode 会话规则：会话恢复：PM 模式已恢复。"),
        "compact SessionStart header"
      );
      assert(compactInner.additionalContext.length < 60000, "compact SessionStart context stays below 60000 chars");
      const compactSameTurn = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "UserPromptSubmit", prompt: "继续，压缩后继续推进" },
      });
      runChecked(compactSameTurn, "snapshot hook same-turn prompt after compact");
      assertEqual(compactSameTurn.stdout, "", "same-turn UserPromptSubmit after SessionStart must not double-inject");

      const restored = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "SessionStart", source: "resume" },
      });
      const restoredInner = parseHookStdout(restored, "snapshot hook SessionStart");
      assertEqual(restoredInner.hookEventName, "SessionStart", "SessionStart event name must echo SessionStart");
      assert(restoredInner.additionalContext.includes(skillsRoot), "SessionStart must inject skills root");
      assert(restoredInner.additionalContext.startsWith("[PM Mode 会话规则：会话恢复：PM 模式已恢复。"), "SessionStart header");

      const questionProbe = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "UserPromptSubmit", prompt: "怎样退出产品经理模式？" },
      });
      runChecked(questionProbe, "snapshot hook question probe");
      assertEqual(questionProbe.stdout, "", "question prompt must not exit or inject");
      assertEqual(listSessionStateFiles(hookData).length, 1, "state file must remain after question prompt");

      const negatedProbe = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: {
          session_id: "e2e-session-2",
          cwd: workspace,
          hook_event_name: "UserPromptSubmit",
          prompt: "我不想进入产品经理模式",
        },
      });
      runChecked(negatedProbe, "snapshot hook negated entry probe");
      assertEqual(negatedProbe.stdout, "", "negated entry prompt must be empty");
      assertEqual(listSessionStateFiles(hookData).length, 1, "negated entry must not create a state file");

      const exited = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "UserPromptSubmit", prompt: "/pm-exit" },
      });
      const exitedInner = parseHookStdout(exited, "snapshot hook /pm-exit");
      assertEqual(exitedInner.hookEventName, "UserPromptSubmit", "exit event name");
      assert(exitedInner.additionalContext.length < 200, "exit ack should be short");
      assert(!exitedInner.additionalContext.includes("核心人设"), "exit ack must not include persona");
      assertEqual(listSessionStateFiles(hookData).length, 0, "state file must be removed after exit");

      const afterExit = runHookScript(hookScript, {
        env,
        cwd: workspace,
        payload: { ...basePayload, hook_event_name: "UserPromptSubmit", prompt: "现在帮我写一段代码" },
      });
      runChecked(afterExit, "snapshot hook after exit");
      assertEqual(afterExit.stdout, "", "post-exit prompt stdout must be empty");

      return `inactive=empty, /pm-write-prd -> ${enteredInner.additionalContext.length} chars referencing ${skillsRoot}, active silent & non-accumulating, SessionStart(compact/resume) restores once with no double injection, question/negation ignored, /pm-exit clears, next=empty; problem-statement/SKILL.md readable (${Buffer.byteLength(psText)} bytes)`;
    });

    step("re-running installer --install is idempotent with no residue", () => {
      const result = spawnNode(INSTALL_SCRIPT, ["--install", "--data-dir", mcHome], { cwd: workspace, timeout: 60000 });
      runChecked(result, "installer upgrade install");
      const entries = fs.readdirSync(path.join(mcHome, "plugins")).sort();
      assertEqual(JSON.stringify(entries), JSON.stringify(["pm-mode"]), "plugins dir residue after upgrade");
      assertEqual(countSkillFiles(targetDir), EXPECTED_SKILL_COUNT, "skills after upgrade");
      return "upgrade exit 0; plugins/ contains only pm-mode";
    });

    step("installer --uninstall removes plugin and mcode plugin list drops pm-mode@local", () => {
      const result = spawnNode(INSTALL_SCRIPT, ["--uninstall", "--data-dir", mcHome], { cwd: workspace, timeout: 60000 });
      runChecked(result, "installer --uninstall");
      assert(!fs.existsSync(targetDir), "target directory must be removed");
      const list = parseJsonStdout(
        runMcode(["plugin", "list", "--json"], { dataDir: mcHome, cwd: workspace }),
        "mcode plugin list --json after uninstall"
      );
      const entry = findPluginEntry(list, PLUGIN_ID);
      assertEqual(entry, null, "pm-mode@local must no longer be listed after uninstall");
      return "target removed; pm-mode@local absent from mcode plugin list --json";
    });

    step("npm tarball is self-contained: pack, extract, install, mcode list, hook run", () => {
      const packDir = path.join(tmpRoot, "pack");
      const unpackedDir = path.join(packDir, "unpacked");
      fs.mkdirSync(unpackedDir, { recursive: true });
      const pack = spawnSync(NPM_BIN, ["pack", "--pack-destination", packDir], {
        cwd: PKG_DIR,
        encoding: "utf8",
        timeout: 120000,
        maxBuffer: 64 * 1024 * 1024,
      });
      runChecked(pack, "npm pack");
      const tarballs = fs.readdirSync(packDir).filter((name) => name.endsWith(".tgz"));
      assertEqual(tarballs.length, 1, "expected exactly one npm tarball");
      const tarballPath = path.join(packDir, tarballs[0]);
      runChecked(
        spawnSync("tar", ["-xzf", tarballPath, "-C", unpackedDir], {
          encoding: "utf8",
          timeout: 60000,
          maxBuffer: 64 * 1024 * 1024,
        }),
        "tar extract tarball"
      );
      const pkgRoot = path.join(unpackedDir, "package");
      assert(fs.existsSync(path.join(pkgRoot, "scripts", "install.mjs")), "tarball missing scripts/install.mjs");
      assert(fs.existsSync(path.join(pkgRoot, "hooks", "pm-hook.mjs")), "tarball missing hooks/pm-hook.mjs");
      assertEqual(countSkillFiles(pkgRoot), EXPECTED_SKILL_COUNT, "tarball skill count");

      const tarHome = path.join(tmpRoot, "mc-tar-home");
      const tarEnv = {};
      for (const key of ["PATH", "HOME", "LANG", "TMPDIR"]) {
        if (typeof process.env[key] === "string") tarEnv[key] = process.env[key];
      }
      const tarInstall = spawnNode(path.join(pkgRoot, "scripts", "install.mjs"), ["--install", "--data-dir", tarHome], {
        cwd: workspace,
        env: tarEnv,
        timeout: 60000,
      });
      runChecked(tarInstall, "tarball install script");
      const tarTarget = path.join(tarHome, "plugins", "pm-mode");
      assertInstalledPlugin(tarTarget, entryNames);

      const tarList = parseJsonStdout(
        runMcode(["plugin", "list", "--available", "--json"], { dataDir: tarHome, cwd: workspace }),
        "mcode plugin list for tarball install"
      );
      const tarEntry = findPluginEntry(tarList, PLUGIN_ID);
      assert(tarEntry, "pm-mode@local missing for tarball install");
      assertEqual(tarEntry.installed, true, "tarball installed");
      assertEqual(tarEntry.enabled, true, "tarball enabled");
      assertEqual(tarEntry.capabilities?.skillCount, 24, "tarball skillCount");

      const tarHookData = path.join(tmpRoot, "tar-hook-data");
      const tarHookEnv = snapshotHookEnv(tarTarget, tarHookData, workspace);
      const tarHookScript = path.join(tarTarget, "hooks", "pm-hook.mjs");
      const tarHookResult = runHookScript(tarHookScript, {
        env: tarHookEnv,
        cwd: workspace,
        payload: {
          hook_event_name: "UserPromptSubmit",
          session_id: "tar-session-1",
          prompt: "/pm 测试独立安装",
          cwd: workspace,
        },
      });
      const tarInner = parseHookStdout(tarHookResult, "tarball hook run");
      assertEqual(tarInner.hookEventName, "UserPromptSubmit", "tarball hook event name");
      const tarSkillsRoot = path.join(tarTarget, "skills");
      assert(tarInner.additionalContext.includes(tarSkillsRoot), "tarball hook must reference installed skills dir");
      assert(!tarInner.additionalContext.includes("{{SKILLS_ROOT}}"), "tarball hook must replace placeholder");
      assert(fs.existsSync(path.join(tarSkillsRoot, "problem-statement", "SKILL.md")), "installed snapshot skill missing");
      return `tarball=${tarballs[0]}, mcode skillCount=${tarEntry.capabilities.skillCount}, hook context=${tarInner.additionalContext.length} chars referencing ${tarSkillsRoot}`;
    });
  } catch (error) {
    if (currentStep) {
      fail(currentStep, errorMessage(error));
      currentStep = null;
    } else {
      fail("e2e unexpected error", errorMessage(error));
    }
  } finally {
    if (tmpRoot) {
      try {
        const killed = cleanupLingeringProcesses(tmpRoot);
        forceRemove(tmpRoot);
        assert(!fs.existsSync(tmpRoot), `temporary root still exists: ${tmpRoot}`);
        const killedNote = killed.length > 0 ? `terminated lingering pids ${killed.join(",")}` : "no lingering processes";
        pass("cleanup temporary MCode root (chmod restore + remove)", `${killedNote}; temp root removed`);
      } catch (error) {
        fail("cleanup temporary MCode root (chmod restore + remove)", errorMessage(error));
      }
    }
    try {
      const pluginExists = fs.existsSync(realPluginDir);
      const configNow = statOrMissing(realConfigPath);
      assert(!pluginExists, `unexpected ${realPluginDir} exists after e2e`);
      assertEqual(configNow.exists, baseline.config.exists, "~/.minimax/config.yaml existence");
      if (baseline.config.exists) {
        assertEqual(configNow.size, baseline.config.size, "~/.minimax/config.yaml size");
        assertEqual(configNow.mtimeMs, baseline.config.mtimeMs, "~/.minimax/config.yaml mtimeMs");
      }
      pass(
        "real ~/.minimax untouched",
        `plugins/pm-mode absent; config.yaml ${
          configNow.exists ? `unchanged (size=${configNow.size}, mtimeMs=${Math.trunc(configNow.mtimeMs)})` : "absent both before and after"
        }`
      );
    } catch (error) {
      fail("real ~/.minimax untouched", errorMessage(error));
    }
  }

  const failed = results.filter((entry) => !entry.ok);
  console.log("\n=== E2E summary ===");
  for (const entry of results) {
    console.log(`${entry.ok ? "PASS" : "FAIL"}  ${entry.name}${entry.detail ? ` — ${entry.detail}` : ""}`);
  }
  console.log(`${results.length - failed.length}/${results.length} steps passed`);
  return failed.length === 0 ? 0 : 1;
}

process.exitCode = main();
