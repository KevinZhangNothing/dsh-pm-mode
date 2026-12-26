import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  EXIT_ACK_TEXT,
  GC_INTERVAL_MS,
  MAX_ADDITIONAL_CONTEXT_CHARS,
  STATE_MAX_AGE_MS,
  buildContextOutput,
  detectEntrySignal,
  detectExitSignal,
  evaluateTransition,
  extractUserEntryNames,
  formatAdditionalContext,
  isEnglishNegatedBefore,
  isNegatedBefore,
  isQuestionContext,
  maybeGcStateDir,
  parseHookInput,
  sessionStateFileName,
  truncateAdditionalContext,
} from "../hooks/pm-hook.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const HOOK_SOURCE = path.join(PKG_DIR, "hooks", "pm-hook.mjs");
const PLUGIN_JSON_SOURCE = path.join(PKG_DIR, ".minimax-plugin", "plugin.json");
const PERSONA_MARKER = "PM_TEST_PERSONA_MARKER";

const REAL_PLUGIN = JSON.parse(fs.readFileSync(PLUGIN_JSON_SOURCE, "utf8"));
const ENTRY_NAMES = extractUserEntryNames(REAL_PLUGIN);
const ENTRY_SET = new Set(ENTRY_NAMES);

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
      // best effort
    }
    for (const name of fs.readdirSync(targetPath)) forceRemove(path.join(targetPath, name));
    fs.rmdirSync(targetPath);
    return;
  }
  try {
    fs.chmodSync(targetPath, 0o600);
  } catch {
    // best effort
  }
  fs.unlinkSync(targetPath);
}

function writeFile(absPath, content) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, "utf8");
}

function defaultPersona() {
  return `# 测试人设 ${PERSONA_MARKER}\n\n技能根目录：{{SKILLS_ROOT}}\n后台技能示例：{{SKILLS_ROOT}}/problem-statement/SKILL.md\n`;
}

function createFixture({
  persona = defaultPersona(),
  pluginJson = REAL_PLUGIN,
  writePersona = true,
  writePluginJson = true,
  extra = null,
} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mcode-hook-"));
  fs.mkdirSync(path.join(root, "hooks"), { recursive: true });
  fs.copyFileSync(HOOK_SOURCE, path.join(root, "hooks", "pm-hook.mjs"));
  if (writePersona) writeFile(path.join(root, "persona.md"), persona);
  if (writePluginJson) {
    writeFile(path.join(root, ".minimax-plugin", "plugin.json"), JSON.stringify(pluginJson, null, 2));
  }
  // Minimal on-disk skills for path readability assertions.
  for (const name of ENTRY_NAMES) {
    writeFile(path.join(root, "skills", name, "SKILL.md"), `# ${name}\n`);
  }
  writeFile(path.join(root, "skills", "problem-statement", "SKILL.md"), "# problem-statement\ncontent\n");
  writeFile(path.join(root, "skills", "problem-statement", "template.md"), "# template\n");
  if (typeof extra === "function") extra(root);
  return root;
}

function withFixture(t, options) {
  const root = createFixture(options);
  t.after(() => forceRemove(root));
  return root;
}

function baseEnv(fixtureRoot, pluginData) {
  const dataDir = pluginData ?? path.join(fixtureRoot, "plugin-data");
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LANG: process.env.LANG || "en_US.UTF-8",
    TMPDIR: process.env.TMPDIR || os.tmpdir(),
    PLUGIN_ROOT: fixtureRoot,
    CLAUDE_PLUGIN_ROOT: fixtureRoot,
    MINIMAX_PLUGIN_ROOT: fixtureRoot,
    PLUGIN_DATA: dataDir,
    CLAUDE_PLUGIN_DATA: dataDir,
    MINIMAX_PROJECT_DIR: fixtureRoot,
  };
  for (const key of Object.keys(env)) {
    if (env[key] === undefined) delete env[key];
  }
  return { env, dataDir };
}

function runHook(fixtureRoot, payload, { pluginData, timeout = 5000 } = {}) {
  const { env, dataDir } = baseEnv(fixtureRoot, pluginData);
  const input = typeof payload === "string" ? payload : JSON.stringify(payload);
  const result = spawnSync(process.execPath, [path.join(fixtureRoot, "hooks", "pm-hook.mjs")], {
    input,
    cwd: fixtureRoot,
    env,
    encoding: "utf8",
    timeout,
  });
  return { result, dataDir };
}

function promptPayload(fixtureRoot, sessionId, prompt) {
  const payload = {
    hook_event_name: "UserPromptSubmit",
    prompt,
    cwd: fixtureRoot,
  };
  if (sessionId !== undefined) payload.session_id = sessionId;
  return payload;
}

function sessionStartPayload(fixtureRoot, sessionId) {
  const payload = {
    hook_event_name: "SessionStart",
    source: "startup",
    cwd: fixtureRoot,
  };
  if (sessionId !== undefined) payload.session_id = sessionId;
  return payload;
}

function parseHookJson(result) {
  assert.equal(result.status, 0, `hook exit code must be 0; stderr=${result.stderr}`);
  assert.ok(result.stdout.length > 0, "expected JSON stdout");
  const parsed = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(parsed), ["hookSpecificOutput"]);
  const inner = parsed.hookSpecificOutput;
  assert.equal(typeof inner, "object");
  assert.deepEqual(Object.keys(inner).sort(), ["additionalContext", "hookEventName"]);
  assert.equal(typeof inner.hookEventName, "string");
  assert.equal(typeof inner.additionalContext, "string");
  return inner;
}

function assertEmptyOutput(result) {
  assert.equal(result.status, 0, `hook exit code must be 0; stderr=${result.stderr}`);
  assert.equal(result.stdout, "");
}

function assertEnabledContext(inner, { fixtureRoot, eventName = "UserPromptSubmit", header }) {
  assert.equal(inner.hookEventName, eventName);
  assert.ok(inner.additionalContext.includes(PERSONA_MARKER));
  assert.ok(inner.additionalContext.includes(path.join(fixtureRoot, "skills")));
  assert.ok(!inner.additionalContext.includes("{{SKILLS_ROOT}}"));
  assert.ok(inner.additionalContext.length < MAX_ADDITIONAL_CONTEXT_CHARS);
  if (header) assert.ok(inner.additionalContext.startsWith(header), inner.additionalContext.slice(0, 120));
}

function listStateFiles(dataDir) {
  if (!fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir).filter((name) => name.endsWith(".json"));
}

function assertHexStateFileName(name) {
  assert.match(name, /^[0-9a-f]{40}\.json$/);
}

test("pure helpers: parseHookInput, buildContextOutput, extractUserEntryNames, truncate", () => {
  assert.equal(parseHookInput(""), null);
  assert.equal(parseHookInput("not json"), null);
  assert.equal(parseHookInput("[]"), null);
  assert.equal(parseHookInput('"text"'), null);
  const parsed = parseHookInput(
    JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "/pm hi", cwd: "/w" })
  );
  assert.deepEqual(parsed, {
    eventName: "UserPromptSubmit",
    sessionId: "s1",
    prompt: "/pm hi",
    cwd: "/w",
    source: null,
  });
  const missingSession = parseHookInput(JSON.stringify({ hook_event_name: "SessionStart", source: "resume" }));
  assert.equal(missingSession.sessionId, null);
  assert.equal(missingSession.prompt, "");
  const emptySession = parseHookInput(JSON.stringify({ hook_event_name: "SessionStart", session_id: "" }));
  assert.equal(emptySession.sessionId, null);

  assert.deepEqual(buildContextOutput("UserPromptSubmit", "ctx"), {
    hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "ctx" },
  });
  assert.equal(buildContextOutput("", "ctx"), null);
  assert.equal(buildContextOutput("UserPromptSubmit", ""), null);

  assert.equal(ENTRY_NAMES.length, 24);
  assert.equal(new Set(ENTRY_NAMES).size, 24);
  for (const expected of ["pm-discover", "pm-write-prd", "prd-development"]) {
    assert.ok(ENTRY_SET.has(expected), `${expected} must be one of the 24 entries`);
  }
  for (const internal of ["problem-statement", "proto-persona"]) {
    assert.ok(!ENTRY_SET.has(internal), `${internal} must NOT be one of the 24 entries`);
  }
  assert.deepEqual(extractUserEntryNames({ skills: ["bad", "skills/a/SKILL.md", "skills/a/SKILL.md", 42] }), ["a"]);
  assert.deepEqual(extractUserEntryNames(null), []);

  assert.equal(formatAdditionalContext(defaultPersona(), "/x/skills").includes("{{SKILLS_ROOT}}"), false);
  assert.equal(formatAdditionalContext("# no placeholder\n", "/x/skills"), null);
  assert.equal(formatAdditionalContext(defaultPersona(), ""), null);
  assert.equal(formatAdditionalContext("", "/x/skills"), null);

  const longText = `${"a".repeat(100)}\n`.repeat(700);
  const truncated = truncateAdditionalContext(longText, MAX_ADDITIONAL_CONTEXT_CHARS);
  assert.ok(truncated.length < MAX_ADDITIONAL_CONTEXT_CHARS);
  assert.ok(longText.startsWith(truncated));
  assert.equal(truncated.endsWith("\n"), false);
  const shortText = "短文本\n";
  assert.equal(truncateAdditionalContext(shortText), shortText);
});

test("truncateAdditionalContext never leaves a lone high surrogate at the cut boundary", () => {
  const emoji = "😀";
  const assertWellFormed = (value) => {
    if (typeof value.isWellFormed === "function") assert.equal(value.isWellFormed(), true);
    const last = value.charCodeAt(value.length - 1);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), "must not end with a lone high surrogate");
  };

  const splitPair = truncateAdditionalContext(`ab${emoji}cd`, 4);
  assert.equal(splitPair, "ab");
  assertWellFormed(splitPair);

  const keptPair = truncateAdditionalContext(`ab${emoji}cd`, 5);
  assert.equal(keptPair, `ab${emoji}`);
  assertWellFormed(keptPair);

  const huge = `${"a".repeat(59998)}${emoji}tail`;
  assert.ok(huge.length > MAX_ADDITIONAL_CONTEXT_CHARS);
  const truncated = truncateAdditionalContext(huge);
  assert.equal(truncated.length, 59998);
  assert.equal(truncated, "a".repeat(59998));
  assertWellFormed(truncated);
});

test("maybeGcStateDir throttles via .last-gc and removes only expired 40-hex json files", (t) => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mcode-gc-"));
  t.after(() => forceRemove(stateDir));
  const dayMs = 24 * 60 * 60 * 1000;
  assert.ok(STATE_MAX_AGE_MS >= 30 * dayMs);
  assert.ok(GC_INTERVAL_MS >= 60 * 60 * 1000);

  const now = Date.now();
  const expiredTime = new Date(now - 31 * dayMs);
  const freshTime = new Date(now - 5 * dayMs);
  const markerPath = path.join(stateDir, ".last-gc");
  const expiredA = `${"a".repeat(40)}.json`;
  const expiredB = `${"b".repeat(40)}.json`;
  const freshC = `${"c".repeat(40)}.json`;
  const ordinary = "foo.json";
  const shortHex = `${"d".repeat(39)}.json`;
  const longHex = `${"e".repeat(41)}.json`;
  const tmpName = `${"f".repeat(40)}.json.tmp-123-abc`;
  const symlinkName = `${"0".repeat(40)}.json`;
  const symlinkTarget = "symlink-target.json";
  const dirName = `${"1".repeat(40)}.json`;

  const oldFiles = [expiredA, expiredB, ordinary, shortHex, longHex, tmpName, symlinkTarget];
  for (const name of oldFiles) fs.writeFileSync(path.join(stateDir, name), "old\n");
  for (const name of oldFiles) fs.utimesSync(path.join(stateDir, name), expiredTime, expiredTime);
  fs.writeFileSync(path.join(stateDir, freshC), "fresh\n");
  fs.utimesSync(path.join(stateDir, freshC), freshTime, freshTime);
  fs.mkdirSync(path.join(stateDir, dirName));
  fs.utimesSync(path.join(stateDir, dirName), expiredTime, expiredTime);
  fs.symlinkSync(symlinkTarget, path.join(stateDir, symlinkName));

  // 1) Fresh .last-gc marker throttles GC: nothing is deleted or touched.
  fs.writeFileSync(markerPath, `${now}\n`, { mode: 0o600 });
  const recentMarker = new Date(now - 30 * 1000);
  fs.utimesSync(markerPath, recentMarker, recentMarker);
  const recentMarkerStat = fs.statSync(markerPath);
  maybeGcStateDir(stateDir);
  for (const name of [expiredA, expiredB, freshC, ordinary, shortHex, longHex, tmpName, symlinkName, symlinkTarget, dirName, ".last-gc"]) {
    assert.ok(fs.lstatSync(path.join(stateDir, name)), `throttled GC must keep ${name}`);
  }
  assert.equal(fs.lstatSync(path.join(stateDir, symlinkName)).isSymbolicLink(), true);
  assert.equal(fs.statSync(markerPath).mtimeMs, recentMarkerStat.mtimeMs);

  // 2) Stale .last-gc marker triggers GC: only expired 40-hex .json files go.
  const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000);
  fs.utimesSync(markerPath, twoHoursAgo, twoHoursAgo);
  const staleMarkerStat = fs.statSync(markerPath);
  assert.ok(Date.now() - staleMarkerStat.mtimeMs > GC_INTERVAL_MS);

  maybeGcStateDir(stateDir);

  assert.equal(fs.existsSync(path.join(stateDir, expiredA)), false);
  assert.equal(fs.existsSync(path.join(stateDir, expiredB)), false);
  for (const kept of [freshC, ordinary, shortHex, longHex, tmpName, symlinkName, symlinkTarget, dirName, ".last-gc"]) {
    assert.ok(fs.lstatSync(path.join(stateDir, kept)), `GC must keep ${kept}`);
  }
  assert.equal(fs.lstatSync(path.join(stateDir, symlinkName)).isSymbolicLink(), true);
  assert.equal(fs.existsSync(path.join(stateDir, symlinkTarget)), true);
  assert.equal(fs.lstatSync(path.join(stateDir, dirName)).isDirectory(), true);
  const updatedMarkerStat = fs.statSync(markerPath);
  assert.ok(updatedMarkerStat.mtimeMs > staleMarkerStat.mtimeMs);
  assert.ok(Math.abs(Date.now() - updatedMarkerStat.mtimeMs) < 60 * 1000);
});

test("pure transition logic covers enter, active, exit and negated exit phrases", () => {
  const entries = ENTRY_SET;
  assert.equal(detectExitSignal("/pm-exit"), true);
  assert.equal(detectExitSignal("/exit-pm"), true);
  assert.equal(detectExitSignal("/pm off"), true);
  assert.equal(detectExitSignal("/pm exit"), true);
  assert.equal(detectExitSignal("退出产品经理模式"), true);
  assert.equal(detectExitSignal("请关闭PM模式"), true);
  assert.equal(detectExitSignal("不要退出产品经理模式"), false);
  assert.equal(detectExitSignal("先别关闭PM模式"), false);
  assert.equal(detectExitSignal("不退出产品经理模式"), false);
  for (const negated of [
    "我不想退出产品经理模式",
    "不要再退出产品经理模式",
    "别再关闭PM模式",
    "不用关闭PM模式",
  ]) {
    assert.equal(detectExitSignal(negated), false, negated);
  }
  assert.equal(detectExitSignal("请退出产品经理模式"), true);
  assert.equal(detectExitSignal("确认退出产品经理模式"), true);
  assert.equal(detectExitSignal("不要退出产品经理模式，现在退出产品经理模式"), true);
  assert.equal(detectExitSignal("我不想退出产品经理模式，请退出产品经理模式"), true);
  assert.equal(isNegatedBefore("我不想退出", 3), true);
  assert.equal(isNegatedBefore("不要再退出", 3), true);
  assert.equal(isNegatedBefore("确认退出", 2), false);
  assert.equal(isNegatedBefore("退出", 0), false);
  assert.equal(isNegatedBefore("不要退出，退出", 5), false);

  assert.equal(detectEntrySignal("不要退出产品经理模式 /pm", entries), false);
  assert.equal(detectEntrySignal("/pm off", entries), false);
  assert.equal(detectEntrySignal("/pm 帮我梳理需求", entries), true);
  assert.equal(detectEntrySignal("/pm-discover 做需求探索", entries), true);
  assert.equal(detectEntrySignal("进入产品经理模式", entries), true);
  assert.equal(detectEntrySignal("start PM mode", entries), true);
  assert.equal(detectEntrySignal("/problem-statement 测试", entries), false);
  assert.equal(detectEntrySignal('<skill_content name="problem-statement">x</skill_content>', entries), false);
  assert.equal(detectEntrySignal('<skill_content name="prd-development">x</skill_content>', entries), true);
  assert.equal(detectEntrySignal("# Skill: pm-write-prd\nLocation: /x/skills/pm-write-prd/SKILL.md", entries), true);
  assert.equal(detectEntrySignal("Location: /x/skills/pm-discover/SKILL.md", entries), true);
  assert.equal(detectEntrySignal("Location: /x/skills/problem-statement/SKILL.md", entries), false);
  assert.equal(detectEntrySignal("/x/skills/pm-discover/SKILL.md", entries), false);

  assert.deepEqual(
    evaluateTransition({ eventName: "UserPromptSubmit", sessionId: "s", prompt: "你好", isEnabled: false, entryNames: entries }),
    { nextEnabled: false, outputKind: "none" }
  );
  assert.deepEqual(
    evaluateTransition({ eventName: "UserPromptSubmit", sessionId: "s", prompt: "/pm", isEnabled: false, entryNames: entries }),
    { nextEnabled: true, outputKind: "entered" }
  );
  assert.deepEqual(
    evaluateTransition({ eventName: "UserPromptSubmit", sessionId: "s", prompt: "你好", isEnabled: true, entryNames: entries }),
    { nextEnabled: true, outputKind: "active" }
  );
  assert.deepEqual(
    evaluateTransition({ eventName: "UserPromptSubmit", sessionId: "s", prompt: "/pm-exit", isEnabled: true, entryNames: entries }),
    { nextEnabled: false, outputKind: "exited" }
  );
  assert.deepEqual(
    evaluateTransition({ eventName: "UserPromptSubmit", sessionId: "s", prompt: "/pm off", isEnabled: false, entryNames: entries }),
    { nextEnabled: false, outputKind: "none" }
  );
  assert.deepEqual(
    evaluateTransition({ eventName: "SessionStart", sessionId: "s", prompt: "", isEnabled: true, entryNames: entries }),
    { nextEnabled: true, outputKind: "restored" }
  );
  assert.deepEqual(
    evaluateTransition({ eventName: "SessionStart", sessionId: "s", prompt: "", isEnabled: false, entryNames: entries }),
    { nextEnabled: false, outputKind: "none" }
  );
  assert.deepEqual(
    evaluateTransition({ eventName: "SessionEnd", sessionId: "s", prompt: "/pm", isEnabled: true, entryNames: entries }),
    { nextEnabled: true, outputKind: "none" }
  );
});

test("inactive session ordinary prompt produces zero-byte stdout and no state", async (t) => {
  const fixture = withFixture(t);
  const { result, dataDir } = runHook(fixture, promptPayload(fixture, "s-normal", "今天天气怎么样"));
  assertEmptyOutput(result);
  assert.equal(fs.existsSync(dataDir), false);
});

test("/pm activates PM mode and injects persona with resolved skills root", async (t) => {
  const fixture = withFixture(t);
  const { result, dataDir } = runHook(fixture, promptPayload(fixture, "s-pm", "/pm 帮我梳理客服收件箱重构"));
  const inner = parseHookJson(result);
  assertEnabledContext(inner, {
    fixtureRoot: fixture,
    header: "[PM Mode 会话规则：PM 模式已开启。",
  });
  const files = listStateFiles(dataDir);
  assert.equal(files.length, 1);
  assertHexStateFileName(files[0]);
  const state = JSON.parse(fs.readFileSync(path.join(dataDir, files[0]), "utf8"));
  assert.equal(state.enabled, true);
  assert.equal(typeof state.updatedAt, "number");
});

test("each of the 24 entry slash commands activates PM mode", async (t) => {
  const fixture = withFixture(t);
  ENTRY_NAMES.forEach((name, index) => {
    const sessionId = `entry-${index}-${name}`;
    const { result, dataDir } = runHook(fixture, promptPayload(fixture, sessionId, `/${name} 参数`));
    const inner = parseHookJson(result);
    assertEnabledContext(inner, {
      fixtureRoot: fixture,
      header: "[PM Mode 会话规则：PM 模式已开启。",
    });
    const expectedFile = sessionStateFileName(sessionId);
    assertHexStateFileName(expectedFile);
    assert.equal(fs.existsSync(path.join(dataDir, expectedFile)), true, `state file missing for /${name}`);
  });
});

test("77 background skills never activate PM mode (slash, tag and heading)", async (t) => {
  const fixture = withFixture(t);
  for (const name of ["problem-statement", "proto-persona"]) {
    assert.ok(!ENTRY_SET.has(name));
    const sessionId = `bg-${name}`;
    const slash = runHook(fixture, promptPayload(fixture, sessionId, `/${name} 帮我写一下`));
    assertEmptyOutput(slash.result);
    const tag = runHook(fixture, promptPayload(fixture, sessionId, `<skill_content name="${name}">\n内容\n`));
    assertEmptyOutput(tag.result);
    const heading = runHook(
      fixture,
      promptPayload(fixture, sessionId, `# Skill: ${name}\nLocation: /x/skills/${name}/SKILL.md\n`)
    );
    assertEmptyOutput(heading.result);
    assert.equal(listStateFiles(slash.dataDir).length, 0);
  }
});

test("host-expanded skill envelopes activate only for the 24 user entries", async (t) => {
  const fixture = withFixture(t);
  const activateCases = [
    '<skill_content name="prd-development">\n# PRD\n</skill_content>',
    '# Skill: pm-write-prd\nLocation: /tmp/skills/pm-write-prd/SKILL.md',
    "Location: /x/skills/pm-discover/SKILL.md",
  ];
  activateCases.forEach((prompt, index) => {
    const { result } = runHook(fixture, promptPayload(fixture, `env-on-${index}`, prompt));
    const inner = parseHookJson(result);
    assertEnabledContext(inner, { fixtureRoot: fixture, header: "[PM Mode 会话规则：PM 模式已开启。" });
  });
  const inactiveCases = [
    '<skill_content name="problem-statement">\n# problem\n</skill_content>',
    "# Skill: problem-statement\nLocation: /tmp/skills/problem-statement/SKILL.md",
    "/x/skills/pm-discover/SKILL.md",
  ];
  inactiveCases.forEach((prompt, index) => {
    const { result } = runHook(fixture, promptPayload(fixture, `env-off-${index}`, prompt));
    assertEmptyOutput(result);
  });
});

test("state persists per session; later ordinary prompts stay silent and sessions are isolated", async (t) => {
  const fixture = withFixture(t);
  const first = runHook(fixture, promptPayload(fixture, "s-a", "/pm-discover 用户访谈"));
  parseHookJson(first.result);

  const followUpA = runHook(fixture, promptPayload(fixture, "s-a", "继续，先做竞品扫描"));
  assertEmptyOutput(followUpA.result);
  const statePathA = path.join(followUpA.dataDir, sessionStateFileName("s-a"));
  assert.equal(fs.existsSync(statePathA), true);
  assert.equal(JSON.parse(fs.readFileSync(statePathA, "utf8")).enabled, true);

  const followUpB = runHook(fixture, promptPayload(fixture, "s-b", "继续，先做竞品扫描"));
  assertEmptyOutput(followUpB.result);

  const files = listStateFiles(followUpA.dataDir);
  assert.equal(files.length, 1);
  assert.equal(files[0], sessionStateFileName("s-a"));
  assert.notEqual(sessionStateFileName("s-a"), sessionStateFileName("s-b"));
});

test("exit signals deactivate, clear state, return short ack, and next turn is silent", async (t) => {
  const fixture = withFixture(t);
  const exits = [
    "/pm off",
    "/pm exit",
    "/pm-exit",
    "/exit-pm",
    "退出产品经理模式",
    "请关闭PM模式",
    "请退出产品经理模式",
    "确认退出产品经理模式",
    "不要退出产品经理模式，现在退出产品经理模式",
  ];
  exits.forEach((exitPrompt, index) => {
    const sessionId = `exit-${index}`;
    const entered = runHook(fixture, promptPayload(fixture, sessionId, "/pm 开始"));
    parseHookJson(entered.result);
    const stateDir = entered.dataDir;
    assert.equal(fs.existsSync(path.join(stateDir, sessionStateFileName(sessionId))), true);

    const exited = runHook(fixture, promptPayload(fixture, sessionId, exitPrompt));
    const inner = parseHookJson(exited.result);
    assert.equal(inner.hookEventName, "UserPromptSubmit");
    assert.equal(inner.additionalContext, EXIT_ACK_TEXT);
    assert.ok(!inner.additionalContext.includes(PERSONA_MARKER));
    assert.ok(inner.additionalContext.length < 200);
    assert.equal(fs.existsSync(path.join(stateDir, sessionStateFileName(sessionId))), false);

    const after = runHook(fixture, promptPayload(fixture, sessionId, "现在随便聊聊"));
    assertEmptyOutput(after.result);
  });
});

test("negated exit phrases keep PM mode enabled with silent stdout", async (t) => {
  const fixture = withFixture(t);
  const entered = runHook(fixture, promptPayload(fixture, "s-neg", "/pm 开始"));
  parseHookJson(entered.result);
  const statePath = path.join(entered.dataDir, sessionStateFileName("s-neg"));
  for (const prompt of [
    "不要退出产品经理模式",
    "先别关闭PM模式",
    "不退出产品经理模式",
    "我不想退出产品经理模式",
    "不要再退出产品经理模式",
    "别再关闭PM模式",
    "不用关闭PM模式",
  ]) {
    const { result } = runHook(fixture, promptPayload(fixture, "s-neg", prompt));
    assertEmptyOutput(result);
    assert.equal(fs.existsSync(statePath), true);
    assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).enabled, true);
  }
});

test("SessionStart restores enabled sessions, echoes SessionStart, and atomically refreshes state", async (t) => {
  const fixture = withFixture(t);
  const sessionId = "s-resume";
  const entered = runHook(fixture, promptPayload(fixture, sessionId, "/pm 开始"));
  parseHookJson(entered.result);
  const statePath = path.join(entered.dataDir, sessionStateFileName(sessionId));
  assert.equal(fs.existsSync(statePath), true);

  const staleUpdatedAt = 12345;
  const staleDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const source of ["compact", "resume"]) {
    fs.writeFileSync(statePath, `${JSON.stringify({ enabled: true, updatedAt: staleUpdatedAt })}\n`);
    fs.utimesSync(statePath, staleDate, staleDate);
    const resumed = runHook(fixture, { ...sessionStartPayload(fixture, sessionId), source });
    const inner = parseHookJson(resumed.result);
    assertEnabledContext(inner, {
      fixtureRoot: fixture,
      eventName: "SessionStart",
      header: "[PM Mode 会话规则：会话恢复：PM 模式已恢复。",
    });
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.enabled, true);
    assert.equal(typeof state.updatedAt, "number");
    assert.ok(state.updatedAt > staleUpdatedAt);
    assert.ok(state.updatedAt >= Date.now() - 10_000);
    const stat = fs.statSync(statePath);
    assert.ok(stat.mtimeMs > staleDate.getTime());
    assert.ok(stat.mtimeMs >= Date.now() - 10_000);
  }

  const inactive = runHook(fixture, sessionStartPayload(fixture, "s-other"));
  assertEmptyOutput(inactive.result);
});

test("12 consecutive active turns inject zero persona characters and preserve state until /pm-exit", async (t) => {
  const fixture = withFixture(t);
  const sessionId = "s-active-12";
  const entered = runHook(fixture, promptPayload(fixture, sessionId, "/pm 开始"));
  const enteredInner = parseHookJson(entered.result);
  assert.ok(enteredInner.additionalContext.length > 100);
  const statePath = path.join(entered.dataDir, sessionStateFileName(sessionId));
  let totalActiveChars = 0;
  for (let i = 0; i < 12; i += 1) {
    const { result } = runHook(fixture, promptPayload(fixture, sessionId, `第 ${i + 1} 轮继续推进`));
    assertEmptyOutput(result);
    totalActiveChars += result.stdout.length;
    assert.equal(fs.existsSync(statePath), true);
  }
  assert.equal(totalActiveChars, 0);
  assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).enabled, true);

  const exited = runHook(fixture, promptPayload(fixture, sessionId, "/pm-exit"));
  const exitInner = parseHookJson(exited.result);
  assert.equal(exitInner.additionalContext, EXIT_ACK_TEXT);
  assert.equal(fs.existsSync(statePath), false);
});

test("SessionStart(compact) and same-turn UserPromptSubmit inject only once", async (t) => {
  const fixture = withFixture(t);
  const sessionId = "s-compact";
  const entered = runHook(fixture, promptPayload(fixture, sessionId, "/pm 开始"));
  parseHookJson(entered.result);

  const compacted = runHook(fixture, {
    hook_event_name: "SessionStart",
    source: "compact",
    session_id: sessionId,
    cwd: fixture,
  });
  const compactInner = parseHookJson(compacted.result);
  assertEnabledContext(compactInner, {
    fixtureRoot: fixture,
    eventName: "SessionStart",
    header: "[PM Mode 会话规则：会话恢复：PM 模式已恢复。",
  });
  assert.ok(compactInner.additionalContext.length > 100);

  const sameTurnPrompt = runHook(fixture, promptPayload(fixture, sessionId, "继续"));
  assertEmptyOutput(sameTurnPrompt.result);
  assert.equal(sameTurnPrompt.result.stdout.length, 0);
});

test("active UserPromptSubmit refreshes state file mtime without stdout", async (t) => {
  const fixture = withFixture(t);
  const sessionId = "s-mtime";
  const entered = runHook(fixture, promptPayload(fixture, sessionId, "/pm 开始"));
  parseHookJson(entered.result);
  const statePath = path.join(entered.dataDir, sessionStateFileName(sessionId));
  const old = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(statePath, old, old);
  const before = fs.statSync(statePath).mtimeMs;

  const followUp = runHook(fixture, promptPayload(fixture, sessionId, "继续"));
  assertEmptyOutput(followUp.result);

  const afterStat = fs.statSync(statePath);
  assert.ok(afterStat.mtimeMs > before);
  assert.ok(afterStat.mtimeMs >= Date.now() - 10_000);
  assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).enabled, true);
});

test("unknown hook events are ignored without touching state", async (t) => {
  const fixture = withFixture(t);
  const entered = runHook(fixture, promptPayload(fixture, "s-end", "/pm 开始"));
  const statePath = path.join(entered.dataDir, sessionStateFileName("s-end"));
  assert.equal(fs.existsSync(statePath), true);
  const ended = runHook(fixture, {
    hook_event_name: "SessionEnd",
    session_id: "s-end",
    cwd: fixture,
  });
  assertEmptyOutput(ended.result);
  assert.equal(fs.existsSync(statePath), true);
});

test("session_id path traversal is hashed into a hex filename inside PLUGIN_DATA", async (t) => {
  const fixture = withFixture(t);
  const evil = "../../etc/passwd";
  const { result, dataDir } = runHook(fixture, promptPayload(fixture, evil, "/pm 开始"));
  parseHookJson(result);
  const entries = fs.readdirSync(dataDir);
  const jsonFiles = entries.filter((name) => name.endsWith(".json"));
  assert.equal(jsonFiles.length, 1);
  assert.equal(jsonFiles[0], sessionStateFileName(evil));
  assertHexStateFileName(jsonFiles[0]);
  assert.ok(!jsonFiles[0].includes(".."));
  assert.ok(!jsonFiles[0].includes("passwd"));
  assert.equal(path.dirname(path.join(dataDir, jsonFiles[0])), dataDir);
  assert.equal(fs.existsSync(path.join(fixture, "..", "etc")), false);
  for (const name of entries) {
    assert.ok(name === ".last-gc" || /^[0-9a-f]{40}\.json$/.test(name), `unexpected file in state dir: ${name}`);
  }
});

test("missing or empty session_id uses read-only per-turn fallback without writing state", async (t) => {
  const fixture = withFixture(t);
  for (const sessionId of [undefined, "", null, 123]) {
    const payload = promptPayload(fixture, sessionId, "/pm-discover 讨论需求");
    const { result, dataDir } = runHook(fixture, payload);
    const inner = parseHookJson(result);
    assertEnabledContext(inner, { fixtureRoot: fixture, eventName: "UserPromptSubmit" });
    assert.equal(fs.existsSync(dataDir), false);
  }
  const plain = runHook(fixture, promptPayload(fixture, undefined, "普通消息"));
  assertEmptyOutput(plain.result);
  const start = runHook(fixture, sessionStartPayload(fixture, undefined));
  assertEmptyOutput(start.result);
});

test("malformed stdin degrades to exit 0 with empty stdout", async (t) => {
  const fixture = withFixture(t);
  for (const input of ["not-json{{{", "", "[]", "null", '"string"']) {
    const { result } = runHook(fixture, input);
    assertEmptyOutput(result);
  }
});

test("missing or placeholder-less persona degrades safely; /pm still works with broken plugin.json", async (t) => {
  const noPlaceholder = withFixture(t, { persona: "# 人设没有占位符\n" });
  assertEmptyOutput(runHook(noPlaceholder, promptPayload(noPlaceholder, "s-np", "/pm 开始")).result);

  const noPersona = withFixture(t, { writePersona: false });
  assertEmptyOutput(runHook(noPersona, promptPayload(noPersona, "s-nofile", "/pm 开始")).result);

  const brokenPlugin = withFixture(t, { writePluginJson: false });
  const slashEntry = runHook(brokenPlugin, promptPayload(brokenPlugin, "s-bp1", "/pm-discover 测试"));
  assertEmptyOutput(slashEntry.result);
  const pmSlash = runHook(brokenPlugin, promptPayload(brokenPlugin, "s-bp2", "/pm 测试"));
  const inner = parseHookJson(pmSlash.result);
  assertEnabledContext(inner, { fixtureRoot: brokenPlugin });
});

test("natural-language detection ignores questions and negation while positive statements and commands still work", () => {
  const exitFalse = [
    "怎样退出产品经理模式？",
    "如何关闭PM模式",
    "怎么退出产品经理模式",
    "退出产品经理模式吗？",
    "如何退出 PM 模式？",
    "退出产品经理模式可以吗？",
    "退出产品经理模式好吗？",
    "现在退出产品经理模式行不行？",
  ];
  for (const text of exitFalse) assert.equal(detectExitSignal(text), false, text);
  for (const text of [
    "退出产品经理模式",
    "请关闭PM模式",
    "我想退出产品经理模式",
    "请退出产品经理模式",
    "不要退出产品经理模式，现在退出产品经理模式",
  ]) {
    assert.equal(detectExitSignal(text), true, text);
  }

  const entryFalse = [
    "怎么进入产品经理模式？",
    "如何开启产品经理模式",
    "怎样进入产品经理模式？",
    "我不想进入产品经理模式",
    "不要用产品经理模式",
    "别用产品经理模式",
    "不用开启产品经理模式",
    "don't start PM mode",
    "I will not enter PM mode",
    "I won't start PM mode",
    "Should I enter PM mode?",
    "Can you start PM mode?",
  ];
  for (const text of entryFalse) assert.equal(detectEntrySignal(text, ENTRY_SET), false, text);
  for (const text of [
    "进入产品经理模式",
    "开启产品经理模式",
    "以产品经理模式帮我分析",
    "我不想进入产品经理模式，请进入产品经理模式",
    "进入产品经理模式，帮我分析用户为什么流失？",
    "/pm 帮我梳理",
    "/pm-write-prd 材料",
  ]) {
    assert.equal(detectEntrySignal(text, ENTRY_SET), true, text);
  }
  assert.equal(detectEntrySignal("进入产品经理模式，帮我分析用户为什么流失？", ENTRY_SET), true);
  assert.equal(detectExitSignal("请退出产品经理模式"), true);

  assert.equal(isQuestionContext("怎样退出产品经理模式？", 2, 8), true);
  assert.equal(isQuestionContext("请退出产品经理模式", 1, 8), false);
  assert.equal(isEnglishNegatedBefore("don't start PM mode", 6), true);
  assert.equal(isEnglishNegatedBefore("please start PM mode", 7), false);
});

test("subprocess: questions and negations do not toggle PM mode; explicit statements do", async (t) => {
  const fixture = withFixture(t);
  const enabledSession = "s-nl-enabled";
  const entered = runHook(fixture, promptPayload(fixture, enabledSession, "/pm 开始"));
  parseHookJson(entered.result);
  const enabledStatePath = path.join(entered.dataDir, sessionStateFileName(enabledSession));

  const question = runHook(fixture, promptPayload(fixture, enabledSession, "怎样退出产品经理模式？"));
  assertEmptyOutput(question.result);
  assert.equal(fs.existsSync(enabledStatePath), true);
  assert.equal(JSON.parse(fs.readFileSync(enabledStatePath, "utf8")).enabled, true);

  const permissiveQuestion = runHook(fixture, promptPayload(fixture, enabledSession, "退出产品经理模式可以吗？"));
  assertEmptyOutput(permissiveQuestion.result);
  assert.equal(fs.existsSync(enabledStatePath), true);

  const exited = runHook(fixture, promptPayload(fixture, enabledSession, "退出产品经理模式"));
  const exitInner = parseHookJson(exited.result);
  assert.equal(exitInner.additionalContext, EXIT_ACK_TEXT);
  assert.equal(fs.existsSync(enabledStatePath), false);

  for (const [index, prompt] of [
    "我不想进入产品经理模式",
    "怎么进入产品经理模式？",
    "I will not enter PM mode",
    "Can you start PM mode?",
  ].entries()) {
    const sessionId = `s-nl-off-${index}`;
    const statePath = path.join(entered.dataDir, sessionStateFileName(sessionId));
    const probe = runHook(fixture, promptPayload(fixture, sessionId, prompt));
    assertEmptyOutput(probe.result);
    assert.equal(fs.existsSync(statePath), false);
    const positive = runHook(fixture, promptPayload(fixture, sessionId, "进入产品经理模式"));
    const inner = parseHookJson(positive.result);
    assertEnabledContext(inner, { fixtureRoot: fixture, header: "[PM Mode 会话规则：PM 模式已开启。" });
    assert.equal(fs.existsSync(statePath), true);
  }
});

test("maybeGcStateDir skips excludeFileName even when it is expired", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mcode-gc-exclude-"));
  t.after(() => forceRemove(root));
  const stateDir = path.join(root, "state");
  fs.mkdirSync(stateDir);
  const now = Date.now();
  const expiredTime = new Date(now - 31 * 24 * 60 * 60 * 1000);
  const currentName = `${"a".repeat(40)}.json`;
  const otherName = `${"b".repeat(40)}.json`;
  for (const name of [currentName, otherName]) {
    fs.writeFileSync(path.join(stateDir, name), "old\n");
    fs.utimesSync(path.join(stateDir, name), expiredTime, expiredTime);
  }
  maybeGcStateDir(stateDir, now, { excludeFileName: currentName });
  assert.equal(fs.existsSync(path.join(stateDir, currentName)), true);
  assert.equal(fs.existsSync(path.join(stateDir, otherName)), false);
  assert.equal(fs.existsSync(path.join(stateDir, ".last-gc")), true);
});

test("maybeGcStateDir never follows a symlinked .last-gc marker", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mcode-gc-symlink-"));
  t.after(() => forceRemove(root));
  const stateDir = path.join(root, "state");
  fs.mkdirSync(stateDir);
  const external = path.join(root, "external-target.txt");
  fs.writeFileSync(external, "sensitive external content\n");
  const markerPath = path.join(stateDir, ".last-gc");
  fs.symlinkSync(external, markerPath);
  const expiredName = `${"c".repeat(40)}.json`;
  const now = Date.now();
  const expiredTime = new Date(now - 31 * 24 * 60 * 60 * 1000);
  fs.writeFileSync(path.join(stateDir, expiredName), "old\n");
  fs.utimesSync(path.join(stateDir, expiredName), expiredTime, expiredTime);

  maybeGcStateDir(stateDir, now);

  assert.equal(fs.readFileSync(external, "utf8"), "sensitive external content\n");
  assert.equal(fs.lstatSync(markerPath).isSymbolicLink(), true);
  assert.equal(fs.existsSync(path.join(stateDir, expiredName)), true);
});

test("main GC preserves the current restored session state and SessionStart refreshes mtime", async (t) => {
  const fixture = withFixture(t);
  const sessionId = "s-gc-current";
  const entered = runHook(fixture, promptPayload(fixture, sessionId, "/pm 开始"));
  parseHookJson(entered.result);
  const dataDir = entered.dataDir;
  const statePath = path.join(dataDir, sessionStateFileName(sessionId));
  const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
  fs.utimesSync(statePath, old, old);
  const markerPath = path.join(dataDir, ".last-gc");
  if (fs.existsSync(markerPath)) fs.unlinkSync(markerPath);
  const otherName = sessionStateFileName("s-gc-other");
  fs.writeFileSync(path.join(dataDir, otherName), `${JSON.stringify({ enabled: true, updatedAt: old.getTime() })}\n`);
  fs.utimesSync(path.join(dataDir, otherName), old, old);

  const resumed = runHook(fixture, {
    hook_event_name: "SessionStart",
    source: "resume",
    session_id: sessionId,
    cwd: fixture,
  });
  const inner = parseHookJson(resumed.result);
  assertEnabledContext(inner, {
    fixtureRoot: fixture,
    eventName: "SessionStart",
    header: "[PM Mode 会话规则：会话恢复：PM 模式已恢复。",
  });
  assert.equal(fs.existsSync(statePath), true);
  assert.equal(fs.existsSync(path.join(dataDir, otherName)), false);
  const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(state.enabled, true);
  assert.ok(fs.statSync(statePath).mtimeMs >= Date.now() - 10_000);

  const follow = runHook(fixture, promptPayload(fixture, sessionId, "继续"));
  assertEmptyOutput(follow.result);
  assert.equal(fs.existsSync(statePath), true);
  assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).enabled, true);
});

test("oversized persona is truncated below 60000 chars at a newline boundary", async (t) => {
  const longLine = "规则说明：保持产品经理模式并优先交付可评审产物。";
  const hugePersona = `# 超长测试人设 ${PERSONA_MARKER}\n{{SKILLS_ROOT}}\n${(longLine + "\n").repeat(2600)}`;
  assert.ok(hugePersona.length > MAX_ADDITIONAL_CONTEXT_CHARS);
  const fixture = withFixture(t, { persona: hugePersona });
  const { result } = runHook(fixture, promptPayload(fixture, "s-huge", "/pm 开始"));
  const inner = parseHookJson(result);
  assert.equal(inner.hookEventName, "UserPromptSubmit");
  assert.ok(inner.additionalContext.length < MAX_ADDITIONAL_CONTEXT_CHARS);
  assert.ok(inner.additionalContext.length > 1000);
  assert.ok(!inner.additionalContext.includes("{{SKILLS_ROOT}}"));
  assert.ok(inner.additionalContext.includes(PERSONA_MARKER));
});

test("hook latency smoke: five real subprocess runs stay far below the 3000ms MCode timeout", async (t) => {
  const fixture = withFixture(t);
  const durations = [];
  for (let i = 0; i < 5; i += 1) {
    const start = process.hrtime.bigint();
    const { result } = runHook(fixture, promptPayload(fixture, "s-perf", i === 0 ? "/pm 开始" : `继续 ${i}`));
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    durations.push(elapsedMs);
    assert.equal(result.status, 0, result.stderr);
    if (i === 0) assert.ok(result.stdout.length > 0);
    else assert.equal(result.stdout, "");
    assert.ok(elapsedMs < 1500, `run ${i} took ${elapsedMs.toFixed(1)}ms`);
  }
  assert.equal(durations.length, 5);
});
