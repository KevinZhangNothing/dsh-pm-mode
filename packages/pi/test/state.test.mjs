import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CUSTOM_ENTRY_TYPE,
  EMPTY_ARGS_HINT,
  PM_TOOL_NAME,
  createPmStateMachine,
  loadPackageData,
} from "../src/core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const DATA = loadPackageData({ pkgRoot: PKG_DIR });
const BASE_TOOLS = ["read", "bash", "edit", "write"];

function createHarness({ active = BASE_TOOLS, customType = CUSTOM_ENTRY_TYPE } = {}) {
  let activeTools = [...active];
  const calls = { setActiveTools: [], appendEntry: [], status: [] };
  const sm = createPmStateMachine({
    userVisibleNames: DATA.userVisibleNames,
    userVisibleSet: DATA.userVisibleSet,
    customType,
    getActiveTools: () => [...activeTools],
    setActiveTools: (names) => {
      calls.setActiveTools.push([...names]);
      activeTools = [...names];
    },
    appendEntry: (payload) => {
      calls.appendEntry.push({
        enabled: payload.enabled,
        toolsBefore: payload.toolsBefore === undefined ? undefined : [...payload.toolsBefore],
      });
    },
    onStatusChange: (enabled) => calls.status.push(enabled),
  });
  return {
    sm,
    calls,
    getActive: () => [...activeTools],
    setActiveExternally: (names) => {
      activeTools = [...names];
    },
  };
}

test("enable snapshots toolsBefore once, activates pm_skill and persists once", () => {
  const h = createHarness();
  assert.equal(h.sm.isEnabled(), false);
  assert.deepEqual(h.sm.getState(), { enabled: false, toolsBefore: undefined });

  assert.equal(h.sm.enable(), true);
  assert.equal(h.sm.isEnabled(), true);
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, PM_TOOL_NAME]);
  assert.deepEqual(h.calls.setActiveTools, [[...BASE_TOOLS, PM_TOOL_NAME]]);
  assert.deepEqual(h.calls.appendEntry, [{ enabled: true, toolsBefore: BASE_TOOLS }]);
  assert.deepEqual(h.calls.status, [true]);
  assert.deepEqual(h.sm.getState(), { enabled: true, toolsBefore: BASE_TOOLS });

  // Re-enabling keeps state and does not overwrite toolsBefore or duplicate entries.
  h.setActiveExternally([...BASE_TOOLS, "grep", PM_TOOL_NAME]);
  assert.equal(h.sm.enable(), false);
  assert.deepEqual(h.sm.getState(), { enabled: true, toolsBefore: BASE_TOOLS });
  assert.equal(h.calls.appendEntry.length, 1);
  assert.equal(h.calls.setActiveTools.length, 1);
  assert.deepEqual(h.calls.status, [true]);

  // If pm_skill was externally removed while enabled, enable re-adds it without touching others.
  h.setActiveExternally([...BASE_TOOLS, "grep"]);
  assert.equal(h.sm.enable(), true);
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, "grep", PM_TOOL_NAME]);
  assert.deepEqual(h.sm.getState(), { enabled: true, toolsBefore: BASE_TOOLS });
  assert.equal(h.calls.appendEntry.length, 2);
});

test("disable restores toolsBefore, clears snapshot and is idempotent", () => {
  const h = createHarness();
  h.sm.enable();
  h.calls.setActiveTools.length = 0;

  assert.equal(h.sm.disable(), true);
  assert.equal(h.sm.isEnabled(), false);
  assert.deepEqual(h.getActive(), BASE_TOOLS);
  assert.deepEqual(h.calls.setActiveTools, [BASE_TOOLS]);
  assert.deepEqual(h.calls.appendEntry.at(-1), { enabled: false, toolsBefore: undefined });
  assert.deepEqual(h.calls.status, [true, false]);
  assert.deepEqual(h.sm.getState(), { enabled: false, toolsBefore: undefined });

  // Second disable changes nothing and does not persist a duplicate entry.
  const entriesBefore = h.calls.appendEntry.length;
  const setsBefore = h.calls.setActiveTools.length;
  assert.equal(h.sm.disable(), false);
  assert.equal(h.calls.appendEntry.length, entriesBefore);
  assert.equal(h.calls.setActiveTools.length, setsBefore);
  assert.deepEqual(h.calls.status, [true, false]);

  // Re-enable after disable snapshots the restored tool set again.
  assert.equal(h.sm.enable(), true);
  assert.deepEqual(h.sm.getState(), { enabled: true, toolsBefore: BASE_TOOLS });
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, PM_TOOL_NAME]);
});

test("disable while already off still reconciles a stray active pm_skill", () => {
  const h = createHarness({ active: [...BASE_TOOLS, PM_TOOL_NAME, "grep"] });
  assert.equal(h.sm.isEnabled(), false);
  assert.equal(h.sm.disable(), true);
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, "grep"]);
  assert.deepEqual(h.calls.appendEntry, [{ enabled: false, toolsBefore: undefined }]);
  assert.deepEqual(h.calls.status, [false]);
});

test("restoreFromEntries resets stale memory before reading the active branch", () => {
  const h = createHarness();
  h.sm.enable();
  assert.equal(h.sm.isEnabled(), true);
  h.calls.setActiveTools.length = 0;
  h.calls.status.length = 0;
  const entriesBefore = h.calls.appendEntry.length;

  // Simulate session_start on a fresh session with no entries: must NOT leak previous state.
  const res = h.sm.restoreFromEntries([]);
  assert.equal(res.enabled, false);
  assert.equal(res.restored, false);
  assert.equal(h.sm.isEnabled(), false);
  assert.deepEqual(h.sm.getState(), { enabled: false, toolsBefore: undefined });
  assert.deepEqual(h.getActive(), BASE_TOOLS);
  assert.deepEqual(h.calls.setActiveTools, [BASE_TOOLS]);
  assert.deepEqual(h.calls.status, [false]);
  assert.equal(h.calls.appendEntry.length, entriesBefore, "restore must not append duplicate entries");

  // Non-array entries also reset.
  h.sm.enable();
  const res2 = h.sm.restoreFromEntries(null);
  assert.equal(res2.enabled, false);
  assert.equal(h.sm.isEnabled(), false);
});

test("restoreFromEntries restores the last pm-mode-pi custom entry idempotently", () => {
  const h = createHarness({ active: [...BASE_TOOLS, "grep"] });
  const entries = [
    { type: "message", message: { role: "user", content: "hi" } },
    { type: "custom", customType: "other-ext", data: { enabled: false } },
    { type: "custom", customType: CUSTOM_ENTRY_TYPE, data: { enabled: true, toolsBefore: ["read", "bash"] } },
    { type: "custom", customType: CUSTOM_ENTRY_TYPE, data: { enabled: true, toolsBefore: ["read", "bash", "edit"] } },
    { type: "message", message: { role: "assistant", content: "ok" } },
  ];
  const res = h.sm.restoreFromEntries(entries);
  assert.equal(res.restored, true);
  assert.equal(res.enabled, true);
  assert.equal(h.sm.isEnabled(), true);
  assert.deepEqual(h.sm.getState(), { enabled: true, toolsBefore: ["read", "bash", "edit"] });
  // Only adds pm_skill; keeps the current session's other tools (does not reset to toolsBefore).
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, "grep", PM_TOOL_NAME]);
  assert.deepEqual(h.calls.setActiveTools, [[...BASE_TOOLS, "grep", PM_TOOL_NAME]]);
  assert.deepEqual(h.calls.status, [true]);
  assert.equal(h.calls.appendEntry.length, 0);

  // Later disable restores the persisted snapshot.
  assert.equal(h.sm.disable(), true);
  assert.deepEqual(h.getActive(), ["read", "bash", "edit"]);
  assert.deepEqual(h.calls.appendEntry.at(-1), { enabled: false, toolsBefore: undefined });
  assert.deepEqual(h.sm.getState(), { enabled: false, toolsBefore: undefined });
});

test("branch switching restores PM state from the active branch entries (session_tree)", () => {
  const h = createHarness();
  const branchEnabled = [
    { type: "message", message: { role: "user", content: "hi" } },
    { type: "custom", customType: CUSTOM_ENTRY_TYPE, data: { enabled: true, toolsBefore: ["read", "bash"] } },
  ];
  const branchNoPm = [{ type: "message", message: { role: "user", content: "earlier on another branch" } }];
  const branchDisabled = [
    ...branchEnabled,
    { type: "message", message: { role: "assistant", content: "ok" } },
    { type: "custom", customType: CUSTOM_ENTRY_TYPE, data: { enabled: false } },
  ];

  // Branch A: PM enabled; restore only aligns pm_skill and keeps other active tools.
  h.setActiveExternally([...BASE_TOOLS, "grep"]);
  const onA = h.sm.restoreFromEntries(branchEnabled);
  assert.equal(onA.enabled, true);
  assert.equal(h.sm.isEnabled(), true);
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, "grep", PM_TOOL_NAME]);
  assert.deepEqual(h.sm.getState().toolsBefore, ["read", "bash"]);
  assert.equal(h.calls.appendEntry.length, 0, "branch restore must not persist duplicate entries");

  // /tree switch to a branch with no PM entry: PM turns off and removes pm_skill.
  const onB = h.sm.restoreFromEntries(branchNoPm);
  assert.equal(onB.enabled, false);
  assert.equal(onB.restored, false);
  assert.equal(h.sm.isEnabled(), false);
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, "grep"]);
  assert.equal(h.sm.getState().toolsBefore, undefined);
  assert.equal(h.calls.appendEntry.length, 0);
  assert.deepEqual(h.calls.status, [true, false]);

  // /tree switch back to branch A: PM turns on again and pm_skill is restored.
  h.calls.setActiveTools.length = 0;
  const backToA = h.sm.restoreFromEntries(branchEnabled);
  assert.equal(backToA.enabled, true);
  assert.equal(h.sm.isEnabled(), true);
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, "grep", PM_TOOL_NAME]);
  assert.deepEqual(h.calls.setActiveTools, [[...BASE_TOOLS, "grep", PM_TOOL_NAME]]);
  assert.deepEqual(h.sm.getState().toolsBefore, ["read", "bash"]);
  assert.equal(h.calls.appendEntry.length, 0);

  // Switch to a branch that ends with a disabled entry: PM turns off again.
  const onC = h.sm.restoreFromEntries(branchDisabled);
  assert.equal(onC.enabled, false);
  assert.deepEqual(h.getActive(), [...BASE_TOOLS, "grep"]);
  assert.equal(h.calls.appendEntry.length, 0);

  // A later explicit /pm off on branch A restores that branch's persisted snapshot.
  h.sm.restoreFromEntries(branchEnabled);
  assert.equal(h.sm.disable(), true);
  assert.deepEqual(h.getActive(), ["read", "bash"]);
  assert.deepEqual(h.calls.appendEntry.at(-1), { enabled: false, toolsBefore: undefined });
});

test("restoreFromEntries uses the latest entry and handles malformed data safely", () => {
  const h = createHarness({ active: [...BASE_TOOLS, PM_TOOL_NAME] });
  const disabled = h.sm.restoreFromEntries([
    { type: "custom", customType: CUSTOM_ENTRY_TYPE, data: { enabled: true, toolsBefore: ["read"] } },
    { type: "custom", customType: CUSTOM_ENTRY_TYPE, data: { enabled: false } },
  ]);
  assert.equal(disabled.enabled, false);
  assert.equal(h.sm.isEnabled(), false);
  assert.deepEqual(h.getActive(), BASE_TOOLS);
  assert.deepEqual(h.calls.status, [false]);

  const malformed = h.sm.restoreFromEntries([
    { type: "custom", customType: CUSTOM_ENTRY_TYPE, data: { enabled: true, toolsBefore: "read,write" } },
  ]);
  assert.equal(malformed.enabled, true);
  assert.equal(h.sm.getState().toolsBefore, undefined);
  assert.equal(h.sm.isEnabled(), true);
  assert.ok(h.getActive().includes(PM_TOOL_NAME));

  const nullData = h.sm.restoreFromEntries([{ type: "custom", customType: CUSTOM_ENTRY_TYPE, data: null }]);
  assert.equal(nullData.enabled, false);
  assert.equal(h.sm.isEnabled(), false);
});

test("handleInput transforms only the 24 user entry names and auto-enables PM", () => {
  const h = createHarness();

  // Extension-sourced messages are never intercepted (prevents self-loops).
  assert.deepEqual(h.sm.handleInput({ source: "extension", text: "/pm-discover 材料" }), { action: "continue" });
  assert.equal(h.sm.isEnabled(), false);

  // 77 background skill names and the /pm command are not intercepted.
  const background = DATA.skillNames.find((name) => !DATA.userVisibleSet.has(name));
  assert.ok(background);
  assert.deepEqual(h.sm.handleInput({ source: "rpc", text: `/${background} 测试隐藏技能不拦截` }), {
    action: "continue",
  });
  assert.equal(h.sm.isEnabled(), false);
  assert.equal(h.calls.appendEntry.length, 0);
  assert.equal(h.calls.setActiveTools.length, 0);

  for (const text of ["/pm 帮我梳理", "/pm-discover", "/unknown-command x", "plain text", "/PM-DISCOVER x", "/pm_discover x"]) {
    const res = h.sm.handleInput({ source: "interactive", text });
    if (text === "/pm-discover") {
      // Valid entry with no material still transforms.
      assert.equal(res.action, "transform");
      assert.ok(res.text.includes(EMPTY_ARGS_HINT));
      break;
    }
    assert.deepEqual(res, { action: "continue" }, text);
  }

  // Fresh harness for the main happy path.
  const h2 = createHarness();
  const transformed = h2.sm.handleInput({
    source: "rpc",
    text: "  /pm-discover 我们只有两周验证一个想法\n第二行 1,3  ",
  });
  assert.equal(transformed.action, "transform");
  assert.ok(transformed.text.includes("pm-discover"));
  assert.ok(transformed.text.includes("`pm_skill`"));
  assert.ok(transformed.text.includes('{"name":"pm-discover"}'));
  assert.ok(transformed.text.includes("我们只有两周验证一个想法\n第二行 1,3"));
  assert.ok(!transformed.text.startsWith("/pm-discover"));
  assert.equal(h2.sm.isEnabled(), true);
  assert.deepEqual(h2.getActive(), [...BASE_TOOLS, PM_TOOL_NAME]);
  assert.deepEqual(h2.calls.appendEntry, [{ enabled: true, toolsBefore: BASE_TOOLS }]);
  assert.deepEqual(h2.calls.status, [true]);

  // While enabled, background skill names still pass through untouched.
  assert.deepEqual(h2.sm.handleInput({ source: "rpc", text: `/${background} x` }), { action: "continue" });
  // Another user entry reuses the existing PM state without overwriting toolsBefore or duplicating entries.
  const second = h2.sm.handleInput({ source: "rpc", text: "/prd-development 直接出草稿，假设标出来" });
  assert.equal(second.action, "transform");
  assert.ok(second.text.includes('{"name":"prd-development"}'));
  assert.ok(second.text.includes("直接出草稿，假设标出来"));
  assert.deepEqual(h2.sm.getState(), { enabled: true, toolsBefore: BASE_TOOLS });
  assert.equal(h2.calls.appendEntry.length, 1);
  assert.equal(h2.calls.setActiveTools.length, 1);
});

test("createPmStateMachine requires getActiveTools and setActiveTools", () => {
  assert.throws(() => createPmStateMachine({}));
  assert.throws(() => createPmStateMachine({ getActiveTools: () => [] }));
});
