import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import plugin, {
  AGENT_ID_RE,
  DEFAULT_AGENT_ID,
  EMPTY_ARGS_HINT,
  PM_AGENT_COLOR,
  PM_TOOL_KEY,
  PKG_ROOT,
  RESERVED_AGENT_IDS,
  collectSkillFiles,
  commandDescriptionFromManifest,
  createSkillLoader,
  extractSessionDirectory,
  formatSkillEnvelope,
  loadPackageData,
  renderPersonaForAgent,
  resolveAgentId,
  resolveSkillLocation,
  resolveUserConfigHome,
  resolveWorkspaceDirectory,
  stripFrontmatter,
  suggestSkillNames,
} from "../src/index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const SKILLS_ROOT = path.join(PKG_DIR, "skills");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "pm-manifest.json"), "utf8"));
const ALL_SKILLS = MANIFEST.skills.map((s) => s.name);
const SKILL_SET = new Set(ALL_SKILLS);
const USER_VISIBLE = MANIFEST.userVisibleNames;

let tmpRoot;
let isolatedHome;
let emptyWorkspace;
let originalHomeEnv;
let originalXdgConfigHome;

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeFileEnsured(file, content) {
  mkdirp(path.dirname(file));
  fs.writeFileSync(file, content, "utf8");
}

function skillMarkdown(name, marker, { withFrontmatter = true } = {}) {
  const body = `\n## Override Marker\n\n${marker}\n\nUnique line for ${name}: ${marker}-SECOND-LINE.\n\nRepeated enough to clear the length floor. `.repeat(4);
  if (!withFrontmatter) return body;
  return `---\nname: "${name}"\ndescription: "override ${name}"\nlicense: "CC-BY-NC-SA-4.0"\nmetadata:\n  source: "unit-test"\n  license: "UNIT"\n  tier: "user-entry"\n---\n${body}`;
}

before(() => {
  tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pm-oc-unit-")));
  isolatedHome = mkdirp(path.join(tmpRoot, "home"));
  emptyWorkspace = mkdirp(path.join(tmpRoot, "workspace"));
  originalHomeEnv = process.env.HOME;
  process.env.HOME = isolatedHome;
  originalXdgConfigHome = process.env.XDG_CONFIG_HOME;
  delete process.env.XDG_CONFIG_HOME;
});

after(() => {
  if (originalHomeEnv === undefined) delete process.env.HOME;
  else process.env.HOME = originalHomeEnv;
  if (originalXdgConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = originalXdgConfigHome;
  if (tmpRoot && fs.existsSync(tmpRoot)) {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

async function setupPlugin({ options, sessionGetResult, workspaceDir = emptyWorkspace, promptError, switchAgentError } = {}) {
  const state = {
    agents: new Map(),
    buildSnapshot: null,
    agentUpdates: [],
    defaultCalls: 0,
    namespaceCalls: [],
    toolDefs: [],
    hooks: [],
    commands: [],
    switchAgentCalls: [],
    promptCalls: [],
    sessionGetCalls: [],
    warnings: [],
    callOrder: [],
    skillTransformCalls: 0,
  };

  const ctx = {
    options,
    location: { directory: workspaceDir },
    logger: { warn: (...args) => state.warnings.push(args.map(String).join(" ")) },
    skill: {
      transform: async () => {
        state.skillTransformCalls += 1;
        throw new Error("ctx.skill.transform must never be called by pm-mode-opencode");
      },
    },
    agent: {
      transform: async (fn) => {
        const agents = new Map([
          [
            "build",
            {
              id: "build",
              description: "Build agent",
              mode: "primary",
              system: "You are build.",
              hidden: false,
              color: "#000000",
              permissions: { edit: "allow", bash: "ask" },
            },
          ],
        ]);
        state.buildSnapshot = JSON.parse(JSON.stringify(agents.get("build")));
        const editor = {
          update: (id, updater) => {
            state.agentUpdates.push(id);
            const current = agents.has(id) ? structuredClone(agents.get(id)) : {};
            updater(current);
            agents.set(id, current);
          },
          default: () => {
            state.defaultCalls += 1;
          },
        };
        await fn(editor);
        state.agents = agents;
      },
    },
    tool: {
      transform: async (fn) => {
        const editor = {
          namespace: (ns) => state.namespaceCalls.push(ns),
          add: (def) => state.toolDefs.push(def),
        };
        await fn(editor);
      },
    },
    session: {
      hook: async (name, cb) => {
        state.hooks.push({ name, cb });
      },
      get: async (arg) => {
        state.sessionGetCalls.push(arg);
        if (typeof sessionGetResult === "function") return sessionGetResult(arg);
        if (sessionGetResult === undefined) {
          return { data: { location: { directory: workspaceDir } } };
        }
        return sessionGetResult;
      },
      switchAgent: async (arg) => {
        state.callOrder.push("switchAgent");
        state.switchAgentCalls.push(arg);
        if (switchAgentError) throw switchAgentError;
      },
      prompt: async (arg) => {
        state.callOrder.push("prompt");
        state.promptCalls.push(arg);
        if (promptError) throw promptError;
      },
    },
    command: {
      transform: async (fn) => {
        const editor = {
          add: (def) => state.commands.push(def),
        };
        await fn(editor);
      },
    },
  };

  await plugin.setup(ctx);
  return { ctx, state };
}

function getToolDef(state) {
  const def = state.toolDefs.find((t) => t.name === "skill");
  assert.ok(def, "pm_skill tool definition must be registered");
  return def;
}

function getCommands(state) {
  assert.equal(state.commands.length, 24);
  return state.commands;
}

function resetSessionCalls(state) {
  state.switchAgentCalls.length = 0;
  state.promptCalls.length = 0;
  state.sessionGetCalls.length = 0;
  state.callOrder.length = 0;
  state.warnings.length = 0;
}

test("default export is a plain { id, setup } object and src imports only Node built-ins", () => {
  assert.equal(typeof plugin, "object");
  assert.equal(plugin.id, "pm-mode-opencode");
  assert.equal(typeof plugin.setup, "function");
  assert.equal(PKG_ROOT, PKG_DIR);
  assert.ok(AGENT_ID_RE.test("pm"));
  assert.equal(DEFAULT_AGENT_ID, "pm");
  assert.equal(PM_TOOL_KEY, "pm_skill");

  const src = fs.readFileSync(path.join(PKG_DIR, "src", "index.mjs"), "utf8");
  const specifiers = [...src.matchAll(/^import\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(specifiers.length >= 4, "expected node built-in imports");
  for (const spec of specifiers) {
    assert.ok(spec.startsWith("node:"), `external import not allowed: ${spec}`);
  }
  assert.ok(!src.includes("@opencode/plugin"));
});

test("setup registers pm agent, never calls default(), leaves build untouched, and never calls ctx.skill.transform", async () => {
  const { state } = await setupPlugin();
  assert.deepEqual(state.agentUpdates, ["pm"]);
  assert.equal(state.defaultCalls, 0);
  assert.equal(state.skillTransformCalls, 0);

  const build = state.agents.get("build");
  assert.deepEqual(build, state.buildSnapshot, "build agent must not be modified");
  assert.equal(state.agents.size, 2);

  const pm = state.agents.get("pm");
  assert.ok(pm, "pm agent must be created");
  assert.equal(pm.description, "产品经理模式（PM Mode）：产品教练工作台，24 个精选入口与 101 个分层 PM 方法");
  assert.equal(pm.mode, "primary");
  assert.equal(pm.hidden, false);
  assert.equal(pm.color, PM_AGENT_COLOR);
  assert.ok(pm.system.length > 1000);
  assert.ok(pm.system.includes("## 教练风格（Always Be Coaching）"));
  assert.ok(pm.system.includes("你运行在 OpenCode 中"));
  assert.ok(pm.system.includes("## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）"));
  assert.ok(pm.system.includes("`pm_skill`"));
  for (const name of ALL_SKILLS) assert.ok(pm.system.includes(`\`${name}\``), `persona missing ${name}`);
  assert.ok(!("model" in pm), "pm agent must inherit the session model");
  assert.ok(!("permissions" in pm), "pm agent must not override permissions");
});

test("setup registers the pm_skill tool definition with the expected schema and namespace", async () => {
  const { state } = await setupPlugin();
  assert.equal(state.namespaceCalls.length, 1);
  assert.equal(state.namespaceCalls[0].name, "pm");
  assert.ok(typeof state.namespaceCalls[0].description === "string" && state.namespaceCalls[0].description.length > 0);
  const def = getToolDef(state);
  assert.equal(def.name, "skill");
  assert.deepEqual(def.options, { namespace: "pm", codemode: false });
  assert.deepEqual(def.input, {
    type: "object",
    properties: { name: { type: "string" } },
    required: ["name"],
    additionalProperties: false,
  });
  assert.ok(def.description.includes("pm_skill") || def.description.includes("PM"));
  assert.ok(def.description.includes("101"));
  assert.equal(typeof def.execute, "function");
});

test("context hook keeps pm_skill for pm and removes it for build and any other agent", async () => {
  const { state } = await setupPlugin();
  const hookEntry = state.hooks.find((h) => h.name === "context");
  assert.ok(hookEntry, "context hook must be registered");
  assert.equal(state.hooks.length, 1);
  const hook = hookEntry.cb;

  const pmEv = { agent: "pm", tools: { pm_skill: { description: "x" }, bash: {} } };
  hook(pmEv);
  assert.ok("pm_skill" in pmEv.tools);
  assert.ok("bash" in pmEv.tools);

  const buildEv = { agent: "build", tools: { pm_skill: { description: "x" }, bash: {}, read: {} } };
  hook(buildEv);
  assert.ok(!("pm_skill" in buildEv.tools));
  assert.deepEqual(Object.keys(buildEv.tools).sort(), ["bash", "read"]);

  const otherEv = { agent: "plan", tools: { pm_skill: {} } };
  hook(otherEv);
  assert.ok(!("pm_skill" in otherEv.tools));

  // Defensive: malformed events must not throw.
  assert.doesNotThrow(() => hook({ agent: "build", tools: null }));
  assert.doesNotThrow(() => hook(null));
});

test("pm_skill rejects non-PM callers without leaking any skill body", async () => {
  const { state } = await setupPlugin();
  const def = getToolDef(state);

  for (const agent of ["build", "plan", "pm-spike", undefined, "PM"]) {
    const res = await def.execute({ name: "problem-statement" }, { agent, sessionID: "sess-1" });
    assert.equal(typeof res, "object");
    assert.equal(typeof res.content, "string");
    assert.ok(res.content.startsWith("PM_SKILL_ERROR"), `expected rejection for agent=${agent}`);
    assert.ok(!res.content.includes("<skill_content"));
    assert.ok(!res.content.includes("Articulate a problem from the user's perspective"));
  }

  const noCtx = await def.execute({ name: "problem-statement" });
  assert.ok(noCtx.content.startsWith("PM_SKILL_ERROR"));
  assert.ok(!noCtx.content.includes("<skill_content"));
});

test("pm_skill rejects invalid and unknown names with PM_SKILL_ERROR and never throws", async () => {
  const { state } = await setupPlugin();
  const def = getToolDef(state);
  const invalidNames = [
    "../problem-statement",
    "../../etc/passwd",
    "A",
    "",
    "   ",
    "problem_statement",
    "problem-statement/evil",
    "problem statement",
    "unknown-skill-name",
    "prd-development-xx",
  ];
  for (const name of invalidNames) {
    const res = await def.execute({ name }, { agent: "pm", sessionID: "sess-1" });
    assert.ok(res.content.startsWith("PM_SKILL_ERROR"), `expected error for ${JSON.stringify(name)}, got ${res.content.slice(0, 80)}`);
    assert.ok(!res.content.includes("<skill_content"));
  }
  const missing = await def.execute({}, { agent: "pm", sessionID: "sess-1" });
  assert.ok(missing.content.startsWith("PM_SKILL_ERROR"));
  const nonString = await def.execute({ name: 123 }, { agent: "pm", sessionID: "sess-1" });
  assert.ok(nonString.content.startsWith("PM_SKILL_ERROR"));

  const suggestions = suggestSkillNames("prd-developmen", ALL_SKILLS);
  assert.ok(suggestions.includes("prd-development"));
  assert.ok(suggestions.length <= 5);
  const near = await def.execute({ name: "prd-developmen" }, { agent: "pm", sessionID: "sess-1" });
  assert.ok(near.content.startsWith("PM_SKILL_ERROR"));
  assert.ok(near.content.includes("prd-development"));
});

test("pm_skill loads all 101 bundled skills with envelope, stripped frontmatter, base directory and real support files", async () => {
  const { state } = await setupPlugin();
  const def = getToolDef(state);
  let resolvedCount = 0;

  for (const name of ALL_SKILLS) {
    const res = await def.execute({ name }, { agent: "pm", sessionID: "sess-1", messageID: "m1", id: "call1", tool: "pm_skill" });
    const content = res.content;
    assert.ok(typeof content === "string");
    assert.ok(content.startsWith(`<skill_content name="${name}">\n# Skill: ${name}\n\n`), `bad envelope header for ${name}`);
    assert.ok(content.endsWith("</skill_content>"), `bad envelope footer for ${name}`);
    assert.ok(!content.startsWith("---"), `frontmatter leaked for ${name}`);
    assert.ok(content.length > 300, `too short for ${name}: ${content.length}`);
    const expectedBase = `Base directory for this skill: ${path.join(SKILLS_ROOT, name)}`;
    assert.ok(content.includes(expectedBase), `missing base directory for ${name}`);
    assert.ok(
      content.includes("Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.")
    );
    assert.ok(content.includes("\n# Skill: "));
    resolvedCount += 1;

    const filesMatch = content.match(/<skill_files>\n([\s\S]*?)\n<\/skill_files>/);
    if (filesMatch) {
      const rels = filesMatch[1].split("\n");
      assert.ok(rels.length > 0 && rels.length <= 10);
      for (const rel of rels) {
        assert.ok(!path.isAbsolute(rel));
        assert.ok(!rel.includes("\\"), `posix separators only: ${rel}`);
        assert.ok(fs.statSync(path.join(SKILLS_ROOT, name, rel)).isFile(), `missing support file ${name}/${rel}`);
      }
    }
    if (fs.existsSync(path.join(SKILLS_ROOT, name, "template.md"))) {
      assert.ok(filesMatch, `${name} should list template.md`);
      assert.equal(filesMatch[1].split("\n")[0], "template.md", `${name} template.md should be first`);
    }
  }
  assert.equal(resolvedCount, 101);

  const problem = await def.execute({ name: "problem-statement" }, { agent: "pm", sessionID: "sess-1" });
  assert.ok(problem.content.includes("<skill_files>\ntemplate.md\n"));
  assert.ok(problem.content.includes("examples/sample.md"));
});

test("skill loader applies project/user override priority and realpath containment", () => {
  const ws = mkdirp(path.join(tmpRoot, "override-ws"));
  const home = mkdirp(path.join(tmpRoot, "override-home"));
  const loader = createSkillLoader({ pkgRoot: PKG_DIR, skillNames: SKILL_SET, homeDir: home });

  // 1. Project .opencode override beats .agents and bundled.
  const opencodeFile = path.join(ws, ".opencode", "skills", "prd-development", "SKILL.md");
  writeFileEnsured(opencodeFile, skillMarkdown("prd-development", "PROJECT_OPENCODE_MARKER"));
  const agentsFile = path.join(ws, ".agents", "skills", "prd-development", "SKILL.md");
  writeFileEnsured(agentsFile, skillMarkdown("prd-development", "PROJECT_AGENTS_MARKER"));
  const homeFile = path.join(home, ".config", "opencode", "skills", "prd-development", "SKILL.md");
  writeFileEnsured(homeFile, skillMarkdown("prd-development", "USER_HOME_MARKER"));

  let rec = loader.readSkill({ name: "prd-development", workspaceDir: ws });
  assert.equal(rec.source, "project-opencode");
  assert.equal(rec.skillDir, fs.realpathSync(path.dirname(opencodeFile)));
  assert.ok(rec.body.includes("PROJECT_OPENCODE_MARKER"));
  assert.ok(!rec.body.includes("PROJECT_AGENTS_MARKER"));
  assert.ok(!rec.body.includes("---"));
  const env = formatSkillEnvelope(rec);
  assert.ok(env.includes(`Base directory for this skill: ${fs.realpathSync(path.dirname(opencodeFile))}`));

  // 2. Removing .opencode override falls back to .agents override (before user home).
  fs.rmSync(opencodeFile);
  rec = loader.readSkill({ name: "prd-development", workspaceDir: ws });
  assert.equal(rec.source, "project-agents");
  assert.ok(rec.body.includes("PROJECT_AGENTS_MARKER"));

  // 3. Removing .agents override falls back to injected user home override.
  fs.rmSync(agentsFile);
  rec = loader.readSkill({ name: "prd-development", workspaceDir: ws });
  assert.equal(rec.source, "user-opencode");
  assert.equal(rec.skillDir, fs.realpathSync(path.dirname(homeFile)));
  assert.ok(rec.body.includes("USER_HOME_MARKER"));

  // 4. Removing user override falls back to the bundled skill.
  fs.rmSync(homeFile);
  rec = loader.readSkill({ name: "prd-development", workspaceDir: ws });
  assert.equal(rec.source, "bundled");
  assert.equal(rec.skillDir, path.join(SKILLS_ROOT, "prd-development"));
  const bundledRaw = fs.readFileSync(path.join(SKILLS_ROOT, "prd-development", "SKILL.md"), "utf8");
  assert.equal(rec.body, stripFrontmatter(bundledRaw));

  // 5. User-global override works when project has nothing.
  const homeProblemFile = path.join(home, ".config", "opencode", "skills", "problem-statement", "SKILL.md");
  writeFileEnsured(homeProblemFile, skillMarkdown("problem-statement", "USER_HOME_OVERRIDE"));
  rec = loader.readSkill({ name: "problem-statement", workspaceDir: emptyWorkspace });
  assert.equal(rec.source, "user-opencode");
  assert.ok(rec.body.includes("USER_HOME_OVERRIDE"));
  fs.rmSync(homeProblemFile);

  // 6. Symlink escaping the allowed root is skipped -> falls back to bundled.
  const outsideDir = mkdirp(path.join(tmpRoot, "outside", "prd-development"));
  fs.writeFileSync(path.join(outsideDir, "SKILL.md"), skillMarkdown("prd-development", "ESCAPE_MARKER"), "utf8");
  const escapeLink = path.join(ws, ".opencode", "skills", "prd-development");
  fs.rmSync(escapeLink, { recursive: true, force: true });
  mkdirp(path.dirname(escapeLink));
  fs.symlinkSync(outsideDir, escapeLink, "dir");
  rec = loader.readSkill({ name: "prd-development", workspaceDir: ws });
  assert.equal(rec.source, "bundled");
  assert.ok(!rec.body.includes("ESCAPE_MARKER"));

  const located = resolveSkillLocation({
    name: "prd-development",
    workspaceDir: ws,
    homeDir: home,
    pkgRoot: PKG_DIR,
    skillNames: SKILL_SET,
  });
  assert.equal(located.source, "bundled");

  // 7. Unknown names are rejected by the loader and non-kebab names never hit the filesystem.
  assert.throws(() => loader.readSkill({ name: "not-a-skill", workspaceDir: ws }), /未知 PM 技能/);
  assert.throws(() => loader.readSkill({ name: "../x", workspaceDir: ws }), /非法 PM 技能名/);
});

test("stripFrontmatter / collectSkillFiles / formatSkillEnvelope handle edge cases", () => {
  assert.equal(stripFrontmatter("---\r\nname: x\r\n---\r\nbody\r\n"), "body");
  assert.equal(stripFrontmatter("---\nname: x\n---\n\nbody"), "body");
  assert.equal(stripFrontmatter("no frontmatter"), "no frontmatter");

  const dir = mkdirp(path.join(tmpRoot, "collect-skill"));
  writeFileEnsured(path.join(dir, "SKILL.md"), "skip");
  writeFileEnsured(path.join(dir, "template.md"), "tpl");
  writeFileEnsured(path.join(dir, "examples", "sample.md"), "sample");
  writeFileEnsured(path.join(dir, "__pycache__", "x.pyc"), "pyc");
  writeFileEnsured(path.join(dir, "script.pyc"), "pyc");
  writeFileEnsured(path.join(dir, ".hidden.md"), "hidden");
  writeFileEnsured(path.join(dir, ".git", "config"), "hidden dir");
  const files = collectSkillFiles(dir);
  assert.deepEqual(files, ["template.md", "examples/sample.md"]);

  const noFilesDir = mkdirp(path.join(tmpRoot, "collect-empty"));
  writeFileEnsured(path.join(noFilesDir, "SKILL.md"), "only");
  assert.deepEqual(collectSkillFiles(noFilesDir), []);
  const noFilesEnv = formatSkillEnvelope({
    name: "demo",
    body: "BODY",
    skillDir: "/abs/demo",
    files: collectSkillFiles(noFilesDir),
  });
  assert.ok(!noFilesEnv.includes("<skill_files>"));
  assert.ok(noFilesEnv.endsWith("</skill_content>"));
  assert.ok(noFilesEnv.includes("Base directory for this skill: /abs/demo"));
});

test("collectSkillFiles rejects a symlinked template.md and keeps a real template.md first", () => {
  const root = mkdirp(path.join(tmpRoot, "collect-symlink"));
  const outside = path.join(root, "outside-template.md");
  writeFileEnsured(outside, "OUTSIDE_TEMPLATE\n");

  const symlinkSkillDir = mkdirp(path.join(root, "symlink-skill"));
  writeFileEnsured(path.join(symlinkSkillDir, "SKILL.md"), "skill");
  writeFileEnsured(path.join(symlinkSkillDir, "notes.md"), "notes");
  fs.symlinkSync(outside, path.join(symlinkSkillDir, "template.md"), "file");
  const symlinkFiles = collectSkillFiles(symlinkSkillDir);
  assert.ok(!symlinkFiles.includes("template.md"), `symlinked template.md must be excluded: ${symlinkFiles}`);
  assert.ok(symlinkFiles.includes("notes.md"));

  const realSkillDir = mkdirp(path.join(root, "real-skill"));
  writeFileEnsured(path.join(realSkillDir, "SKILL.md"), "skill");
  writeFileEnsured(path.join(realSkillDir, "template.md"), "template");
  writeFileEnsured(path.join(realSkillDir, "notes.md"), "notes");
  const realFiles = collectSkillFiles(realSkillDir);
  assert.equal(realFiles[0], "template.md");
  assert.ok(realFiles.includes("notes.md"));

  // readSkill must not report the symlinked template.md either.
  const ws = mkdirp(path.join(root, "workspace"));
  const overrideDir = path.join(ws, ".opencode", "skills", "problem-statement");
  writeFileEnsured(path.join(overrideDir, "SKILL.md"), skillMarkdown("problem-statement", "SYMLINK_TPL_MARKER"));
  writeFileEnsured(path.join(overrideDir, "notes.md"), "notes");
  fs.symlinkSync(outside, path.join(overrideDir, "template.md"), "file");
  const loader = createSkillLoader({ pkgRoot: PKG_DIR, skillNames: SKILL_SET, homeDir: mkdirp(path.join(root, "home")) });
  const record = loader.readSkill({ name: "problem-statement", workspaceDir: ws });
  assert.equal(record.source, "project-opencode");
  assert.ok(!record.files.includes("template.md"), `readSkill files must exclude symlinked template.md: ${record.files}`);
  assert.ok(record.files.includes("notes.md"));
});

test("project skill roots reject symlinks escaping the workspace while allowing in-workspace and user dotfiles symlinks", () => {
  const root = mkdirp(path.join(tmpRoot, "root-symlinks"));
  const home = mkdirp(path.join(root, "home"));
  const loader = createSkillLoader({ pkgRoot: PKG_DIR, skillNames: SKILL_SET, homeDir: home });

  // 1. Project .opencode/skills symlinked to an outside directory is rejected -> falls back to bundled.
  const wsOutside = mkdirp(path.join(root, "ws-outside"));
  const outsideSkills = mkdirp(path.join(root, "outside-skills"));
  writeFileEnsured(
    path.join(outsideSkills, "problem-statement", "SKILL.md"),
    skillMarkdown("problem-statement", "OUTSIDE_WORKSPACE_LINK_MARKER")
  );
  mkdirp(path.join(wsOutside, ".opencode"));
  fs.symlinkSync(outsideSkills, path.join(wsOutside, ".opencode", "skills"), "dir");
  let rec = loader.readSkill({ name: "problem-statement", workspaceDir: wsOutside });
  assert.equal(rec.source, "bundled");
  assert.ok(!rec.body.includes("OUTSIDE_WORKSPACE_LINK_MARKER"));

  // 2. Project .opencode/skills symlinked to another directory inside the workspace is allowed.
  const wsInside = mkdirp(path.join(root, "ws-inside"));
  const insideSkills = mkdirp(path.join(wsInside, "custom-skills"));
  writeFileEnsured(
    path.join(insideSkills, "problem-statement", "SKILL.md"),
    skillMarkdown("problem-statement", "INSIDE_WORKSPACE_LINK_MARKER")
  );
  mkdirp(path.join(wsInside, ".opencode"));
  fs.symlinkSync(insideSkills, path.join(wsInside, ".opencode", "skills"), "dir");
  rec = loader.readSkill({ name: "problem-statement", workspaceDir: wsInside });
  assert.equal(rec.source, "project-opencode");
  assert.ok(rec.body.includes("INSIDE_WORKSPACE_LINK_MARKER"));

  // 3. User-level configHome/opencode/skills symlinked to an external dotfiles repo stays allowed.
  const configHome = mkdirp(path.join(root, "config-home"));
  const dotfilesSkills = mkdirp(path.join(root, "dotfiles-skills"));
  writeFileEnsured(
    path.join(dotfilesSkills, "problem-statement", "SKILL.md"),
    skillMarkdown("problem-statement", "DOTFILES_LINK_MARKER")
  );
  mkdirp(path.join(configHome, "opencode"));
  fs.symlinkSync(dotfilesSkills, path.join(configHome, "opencode", "skills"), "dir");
  const userLoader = createSkillLoader({
    pkgRoot: PKG_DIR,
    skillNames: SKILL_SET,
    homeDir: mkdirp(path.join(root, "home2")),
    configHome,
  });
  const wsEmpty = mkdirp(path.join(root, "ws-empty"));
  rec = userLoader.readSkill({ name: "problem-statement", workspaceDir: wsEmpty });
  assert.equal(rec.source, "user-opencode");
  assert.ok(rec.body.includes("DOTFILES_LINK_MARKER"));
});

test("session directory extraction supports wrapped and unwrapped shapes with safe fallbacks", async () => {
  assert.equal(extractSessionDirectory({ location: { directory: "/a" } }), "/a");
  assert.equal(extractSessionDirectory({ data: { location: { directory: "/b" } } }), "/b");
  assert.equal(extractSessionDirectory({ directory: "/c" }), "/c");
  assert.equal(extractSessionDirectory({ data: { directory: "/d" } }), "/d");
  assert.equal(extractSessionDirectory({ location: { directory: "" } }), null);
  assert.equal(extractSessionDirectory(null), null);
  assert.equal(extractSessionDirectory({}), null);

  const viaGet = await resolveWorkspaceDirectory(
    { session: { get: async (arg) => (arg.sessionID === "s1" ? { data: { location: { directory: "/from-session" } } } : {}) } },
    "s1"
  );
  assert.equal(viaGet, "/from-session");

  const viaLocation = await resolveWorkspaceDirectory(
    { session: { get: async () => Promise.reject(new Error("boom")) }, location: { directory: "/from-location" } },
    "s1"
  );
  assert.equal(viaLocation, "/from-location");

  const viaCwd = await resolveWorkspaceDirectory({}, "s1");
  assert.equal(viaCwd, process.cwd());
});

test("all 24 user commands are registered with manifest names/descriptions and execute switchAgent then prompt", async () => {
  const { state } = await setupPlugin();
  const commands = getCommands(state);
  assert.deepEqual(
    commands.map((c) => c.name).sort(),
    [...USER_VISIBLE].sort()
  );
  assert.equal(new Set(commands.map((c) => c.name)).size, 24);
  for (const cmd of commands) {
    assert.equal(typeof cmd.description, "string");
    assert.ok(cmd.description.trim().length > 0, `${cmd.name} description empty`);
    assert.ok(/[\u4e00-\u9fff]/.test(cmd.description), `${cmd.name} description should be Chinese`);
    const manifestSkill = MANIFEST.skills.find((s) => s.name === cmd.name);
    assert.ok(manifestSkill);
    assert.ok(manifestSkill.description.length > 0);
    assert.equal(typeof cmd.execute, "function");
  }

  const byName = new Map(commands.map((c) => [c.name, c]));
  for (const name of USER_VISIBLE) {
    resetSessionCalls(state);
    const cmd = byName.get(name);
    const args = `请处理材料 ABC-123，优先级 1,3；这是 ${name} 的中文参数。`;
    const files = [{ path: "upload/notes.md", content: "材料正文" }];
    const sessionID = `session-${name}`;
    await cmd.execute({ sessionID, prompt: { text: `/${name} ${args}`, files }, delivery: "steer" });

    assert.deepEqual(state.switchAgentCalls, [{ sessionID, agent: "pm" }], `${name} switchAgent`);
    assert.equal(state.promptCalls.length, 1, `${name} prompt count`);
    assert.deepEqual(state.callOrder, ["switchAgent", "prompt"], `${name} call order`);
    assert.equal(state.warnings.length, 0, `${name} unexpected warnings`);

    const payload = state.promptCalls[0];
    assert.equal(payload.sessionID, sessionID);
    assert.equal(payload.delivery, "steer");
    assert.deepEqual(payload.files, files);
    assert.ok(payload.text.includes(`<skill_content name="${name}">`), `${name} envelope`);
    assert.ok(payload.text.includes(`Base directory for this skill: ${path.join(SKILLS_ROOT, name)}`), `${name} base dir`);
    assert.ok(payload.text.includes(args), `${name} args preserved`);
    assert.ok(payload.text.includes(`用户参数如下：\n${args}`), `${name} prefix stripped`);
    assert.ok(!payload.text.includes(`/${name} ${args}`), `${name} duplicate slash prefix not stripped`);
    assert.ok(payload.text.includes("PM 人设"), `${name} guardrail prefix`);
  }
});

test("commands handle empty args, optional files/delivery, workspace overrides and session.get failures", async () => {
  const { state } = await setupPlugin();
  const byName = new Map(getCommands(state).map((c) => [c.name, c]));

  resetSessionCalls(state);
  await byName.get("pm-discover").execute({ sessionID: "s-empty", prompt: { text: "/pm-discover   " } });
  assert.equal(state.promptCalls.length, 1);
  assert.ok(state.promptCalls[0].text.includes(EMPTY_ARGS_HINT));
  assert.ok(!("files" in state.promptCalls[0]));
  assert.ok(!("delivery" in state.promptCalls[0]));
  assert.deepEqual(state.switchAgentCalls, [{ sessionID: "s-empty", agent: "pm" }]);

  resetSessionCalls(state);
  await byName.get("prd-development").execute({ sessionID: "s-noprompt", prompt: undefined, delivery: "" });
  assert.equal(state.promptCalls.length, 1);
  assert.ok(state.promptCalls[0].text.includes(EMPTY_ARGS_HINT));
  assert.ok(!("delivery" in state.promptCalls[0]));

  // Command execution respects project-level same-name override.
  const overrideWs = mkdirp(path.join(tmpRoot, "cmd-override-ws"));
  const overrideFile = path.join(overrideWs, ".opencode", "skills", "prd-development", "SKILL.md");
  writeFileEnsured(overrideFile, skillMarkdown("prd-development", "CMD_OVERRIDE_MARKER_777"));
  const { state: overrideState } = await setupPlugin({
    sessionGetResult: { location: { directory: overrideWs } },
  });
  const overrideCmd = getCommands(overrideState).find((c) => c.name === "prd-development");
  await overrideCmd.execute({ sessionID: "s-override", prompt: { text: "/prd-development 参数" }, delivery: "queue" });
  assert.equal(overrideState.promptCalls.length, 1);
  const overrideText = overrideState.promptCalls[0].text;
  assert.ok(overrideText.includes("CMD_OVERRIDE_MARKER_777"));
  assert.ok(
    overrideText.includes(
      `Base directory for this skill: ${fs.realpathSync(path.dirname(overrideFile))}`
    )
  );
  assert.ok(overrideText.includes(`用户参数如下：\n参数`));

  // If session.get throws, commands fall back to ctx.location.directory.
  const fallbackWs = mkdirp(path.join(tmpRoot, "cmd-fallback-ws"));
  writeFileEnsured(
    path.join(fallbackWs, ".opencode", "skills", "pm-write-prd", "SKILL.md"),
    skillMarkdown("pm-write-prd", "FALLBACK_OVERRIDE_MARKER")
  );
  const { state: fallbackState } = await setupPlugin({
    workspaceDir: fallbackWs,
    sessionGetResult: async () => {
      throw new Error("session.get unavailable");
    },
  });
  const fallbackCmd = getCommands(fallbackState).find((c) => c.name === "pm-write-prd");
  await fallbackCmd.execute({ sessionID: "s-fallback", prompt: { text: "/pm-write-prd hello" } });
  assert.equal(fallbackState.promptCalls.length, 1);
  assert.ok(fallbackState.promptCalls[0].text.includes("FALLBACK_OVERRIDE_MARKER"));
  assert.deepEqual(fallbackState.switchAgentCalls, [{ sessionID: "s-fallback", agent: "pm" }]);
});

test("command execute failures propagate to OpenCode instead of being silently swallowed", async () => {
  // session.prompt rejects -> execute must reject, log a warning, and not mask the failure.
  const promptFailure = new Error("forced prompt failure for propagation test");
  const { state } = await setupPlugin({ promptError: promptFailure });
  const cmd = getCommands(state).find((c) => c.name === "pm-discover");
  await assert.rejects(
    () => cmd.execute({ sessionID: "s-fail", prompt: { text: "/pm-discover 材料" } }),
    /forced prompt failure for propagation test/
  );
  assert.equal(state.switchAgentCalls.length, 1, "switchAgent should have run before prompt failed");
  assert.equal(state.promptCalls.length, 1, "prompt should have been attempted once");
  assert.equal(state.warnings.length, 1, "failure should be logged via logger.warn");
  assert.match(state.warnings[0], /命令 \/pm-discover 执行失败/);
  assert.match(state.warnings[0], /forced prompt failure for propagation test/);

  // switchAgent rejects -> execute rejects with that error and never calls session.prompt.
  const switchFailure = new Error("forced switchAgent failure");
  const { state: switchState } = await setupPlugin({ switchAgentError: switchFailure });
  const cmdSwitch = getCommands(switchState).find((c) => c.name === "pm-discover");
  await assert.rejects(
    () => cmdSwitch.execute({ sessionID: "s-switch-fail", prompt: { text: "/pm-discover 材料" } }),
    /forced switchAgent failure/
  );
  assert.equal(switchState.switchAgentCalls.length, 1);
  assert.equal(switchState.promptCalls.length, 0, "session.prompt must not be called when switchAgent fails");
  assert.match(switchState.warnings[0], /命令 \/pm-discover 执行失败/);

  // readSkill fails before switchAgent (empty override body) -> rejects and calls neither switchAgent nor prompt.
  const wsEmptyBody = mkdirp(path.join(tmpRoot, "cmd-empty-body-ws"));
  writeFileEnsured(
    path.join(wsEmptyBody, ".opencode", "skills", "pm-discover", "SKILL.md"),
    '---\nname: "pm-discover"\ndescription: "empty"\n---\n   \n'
  );
  const { state: readFailState } = await setupPlugin({
    sessionGetResult: { location: { directory: wsEmptyBody } },
  });
  const cmdReadFail = getCommands(readFailState).find((c) => c.name === "pm-discover");
  await assert.rejects(
    () => cmdReadFail.execute({ sessionID: "s-read-fail", prompt: { text: "/pm-discover 材料" } }),
    /正文为空/
  );
  assert.equal(readFailState.switchAgentCalls.length, 0, "switchAgent must not run when skill loading fails");
  assert.equal(readFailState.promptCalls.length, 0, "session.prompt must not run when skill loading fails");
  assert.match(readFailState.warnings[0], /命令 \/pm-discover 执行失败/);
});

test("RESERVED_AGENT_IDS covers OpenCode built-in agents and resolveAgentId validates options", () => {
  assert.deepEqual([...RESERVED_AGENT_IDS].sort(), [
    "build",
    "compaction",
    "explore",
    "general",
    "plan",
    "summary",
    "title",
  ]);
  assert.equal(RESERVED_AGENT_IDS.size, 7);
  assert.equal(resolveAgentId(), "pm");
  assert.equal(resolveAgentId({}), "pm");
  assert.equal(resolveAgentId({ agentId: undefined }), "pm");
  assert.equal(resolveAgentId({ agentId: "pm" }), "pm");
  assert.equal(resolveAgentId({ agentId: "pm-coach" }), "pm-coach");
  assert.equal(resolveAgentId({ agentId: "  pm-coach  " }), "pm-coach");

  for (const reserved of RESERVED_AGENT_IDS) {
    assert.throws(
      () => resolveAgentId({ agentId: reserved }),
      (error) => {
        assert.match(error.message, /配置错误/);
        assert.match(error.message, /内置保留/);
        assert.ok(error.message.includes(reserved));
        assert.ok(error.message.includes("pm-coach"));
        return true;
      }
    );
  }
  for (const invalid of ["", "   ", "PM", "PM_BAD", "pm_coach", "1pm", "-pm", "a".repeat(65), "pm coach", "pm.coach"]) {
    assert.ok(!AGENT_ID_RE.test(invalid), `regex should reject ${invalid}`);
    assert.throws(
      () => resolveAgentId({ agentId: invalid }),
      (error) => {
        assert.match(error.message, /配置错误/);
        return true;
      }
    );
  }
  for (const nonString of [123, null, true, {}, []]) {
    assert.throws(
      () => resolveAgentId({ agentId: nonString }),
      (error) => {
        assert.match(error.message, /配置错误/);
        assert.match(error.message, /必须是字符串/);
        return true;
      }
    );
  }
});

test("options.agentId defaults to pm and custom ids are used consistently", async () => {
  const { state: defaultState } = await setupPlugin();
  assert.deepEqual(defaultState.agentUpdates, ["pm"]);
  assert.ok(defaultState.agents.has("pm"));
  assert.ok(!defaultState.agents.has("pm-coach"));

  const { state: explicitPm } = await setupPlugin({ options: { agentId: "pm" } });
  assert.deepEqual(explicitPm.agentUpdates, ["pm"]);
  assert.ok(explicitPm.agents.has("pm"));

  const { state: undefinedPm } = await setupPlugin({ options: { agentId: undefined } });
  assert.deepEqual(undefinedPm.agentUpdates, ["pm"]);

  const defaultSystem = defaultState.agents.get("pm").system;
  assert.ok(defaultSystem.includes("`pm` 主代理"));
  assert.ok(defaultSystem.includes("选择 `pm`"));
  assert.ok(defaultSystem.includes("切换到 `pm`"));
  assert.ok(!defaultSystem.includes("{{PM_AGENT_ID}}"));

  const { state } = await setupPlugin({ options: { agentId: "pm-coach" } });
  assert.deepEqual(state.agentUpdates, ["pm-coach"]);
  assert.ok(state.agents.has("pm-coach"));
  assert.ok(!state.agents.has("pm"));
  const customSystem = state.agents.get("pm-coach").system;
  assert.ok(customSystem.includes("`pm-coach` 主代理"));
  assert.ok(customSystem.includes("选择 `pm-coach`"));
  assert.ok(customSystem.includes("切换到 `pm-coach`"));
  assert.ok(customSystem.includes("`pm-coach` agent"));
  assert.ok(customSystem.includes("非 `pm-coach` 代理"));
  assert.ok(!customSystem.includes("{{PM_AGENT_ID}}"));
  assert.ok(!customSystem.includes("`pm` 主代理"));
  assert.ok(!customSystem.includes("选择 `pm`"));
  assert.ok(!customSystem.includes("切换到 `pm`"));
  assert.ok(!customSystem.includes("`pm` agent"));
  assert.ok(customSystem.includes("/pm-discover"));
  assert.ok(customSystem.includes("/pm-write-prd"));
  assert.ok(customSystem.includes("`pm_skill`"));

  const hook = state.hooks.find((h) => h.name === "context").cb;
  const pmEv = { agent: "pm", tools: { pm_skill: {} } };
  hook(pmEv);
  assert.ok(!("pm_skill" in pmEv.tools), "old default pm must not be treated as the configured agent id");
  const customEv = { agent: "pm-coach", tools: { pm_skill: {} } };
  hook(customEv);
  assert.ok("pm_skill" in customEv.tools);

  const def = getToolDef(state);
  const rejected = await def.execute({ name: "problem-statement" }, { agent: "pm", sessionID: "s1" });
  assert.ok(rejected.content.startsWith("PM_SKILL_ERROR"));
  const allowed = await def.execute({ name: "problem-statement" }, { agent: "pm-coach", sessionID: "s1" });
  assert.ok(allowed.content.startsWith('<skill_content name="problem-statement">'));

  resetSessionCalls(state);
  const cmd = getCommands(state).find((c) => c.name === "swot-analysis");
  await cmd.execute({ sessionID: "s-custom", prompt: { text: "/swot-analysis 参数" } });
  assert.deepEqual(state.switchAgentCalls, [{ sessionID: "s-custom", agent: "pm-coach" }]);
});

test("renderPersonaForAgent replaces {{PM_AGENT_ID}} and guards against leftover placeholders", () => {
  const template = "身份来自插件注册的 `{{PM_AGENT_ID}}` 主代理；选择 `{{PM_AGENT_ID}}`；命令 `/pm-discover` 不变。";
  assert.equal(
    renderPersonaForAgent(template, "pm"),
    "身份来自插件注册的 `pm` 主代理；选择 `pm`；命令 `/pm-discover` 不变。"
  );
  assert.equal(
    renderPersonaForAgent(template, "pm-coach"),
    "身份来自插件注册的 `pm-coach` 主代理；选择 `pm-coach`；命令 `/pm-discover` 不变。"
  );
  assert.equal(renderPersonaForAgent("plain persona without placeholder", "pm-coach"), "plain persona without placeholder");

  const data = loadPackageData();
  assert.ok(data.personaText.includes("{{PM_AGENT_ID}}"), "generated persona.md should contain the agent-id placeholder");
  assert.ok(!data.personaText.includes("`pm` 主代理"), "generated persona.md must not hardcode `pm` as the agent id");
  assert.ok(data.personaText.includes("你运行在 OpenCode 中"));
  assert.ok(data.personaText.includes("`pm_skill`"));

  const renderedDefault = renderPersonaForAgent(data.personaText, "pm");
  assert.ok(renderedDefault.includes("`pm` 主代理"));
  assert.ok(renderedDefault.includes("选择 `pm`"));
  assert.ok(renderedDefault.includes("切换到 `pm`"));
  assert.ok(!renderedDefault.includes("{{PM_AGENT_ID}}"));

  const renderedCustom = renderPersonaForAgent(data.personaText, "pm-coach");
  assert.ok(renderedCustom.includes("`pm-coach` 主代理"));
  assert.ok(renderedCustom.includes("选择 `pm-coach`"));
  assert.ok(renderedCustom.includes("切换到 `pm-coach`"));
  assert.ok(renderedCustom.includes("`pm-coach` agent"));
  assert.ok(renderedCustom.includes("非 `pm-coach` 代理"));
  assert.ok(!renderedCustom.includes("{{PM_AGENT_ID}}"));
  assert.ok(!renderedCustom.includes("`pm` 主代理"));
  assert.ok(!renderedCustom.includes("选择 `pm`"));
  assert.ok(!renderedCustom.includes("切换到 `pm`"));
  assert.ok(renderedCustom.includes("/pm-discover"));
  assert.ok(renderedCustom.includes("`pm_skill`"));

  // Defensive: a broken placeholder left in the input must throw instead of leaking.
  assert.throws(() => renderPersonaForAgent("x {{PM_AGENT_ID}}", "{{PM_AGENT_ID}}"), /PM_AGENT_ID/);
  // Legacy text without placeholder renders unchanged.
  const legacy = "你运行在 OpenCode 中，身份来自插件注册的 `pm` 主代理。";
  assert.equal(renderPersonaForAgent(legacy, "pm-coach"), legacy);
});

test("setup rejects reserved or invalid options.agentId with clear configuration errors", async () => {
  for (const reserved of RESERVED_AGENT_IDS) {
    await assert.rejects(
      () => setupPlugin({ options: { agentId: reserved } }),
      (error) => {
        assert.match(error.message, /配置错误/);
        assert.match(error.message, /内置保留/);
        assert.ok(error.message.includes(reserved));
        assert.ok(error.message.includes("pm-coach"));
        return true;
      }
    );
  }
  for (const invalid of ["", "   ", "PM_BAD", "pm_coach", "1pm", "-pm", "pm coach", 123, null, true, {}]) {
    await assert.rejects(
      () => setupPlugin({ options: { agentId: invalid } }),
      (error) => {
        assert.match(error.message, /配置错误/);
        assert.match(error.message, /agentId/);
        return true;
      }
    );
  }
});

test("resolveUserConfigHome honors XDG_CONFIG_HOME and falls back to <homeDir>/.config", () => {
  const home = mkdirp(path.join(tmpRoot, "xdg-home-pure"));
  assert.equal(
    resolveUserConfigHome({ env: { XDG_CONFIG_HOME: "/tmp/pm-xdg-custom" }, homeDir: home }),
    path.resolve("/tmp/pm-xdg-custom")
  );
  assert.equal(
    resolveUserConfigHome({ env: { XDG_CONFIG_HOME: "  /tmp/pm-xdg-trimmed  " }, homeDir: home }),
    path.resolve("/tmp/pm-xdg-trimmed")
  );
  assert.equal(
    resolveUserConfigHome({ env: { XDG_CONFIG_HOME: "" }, homeDir: home }),
    path.join(path.resolve(home), ".config")
  );
  assert.equal(
    resolveUserConfigHome({ env: { XDG_CONFIG_HOME: "   " }, homeDir: home }),
    path.join(path.resolve(home), ".config")
  );
  assert.equal(resolveUserConfigHome({ env: {}, homeDir: home }), path.join(path.resolve(home), ".config"));
  assert.equal(resolveUserConfigHome({ homeDir: home }), path.join(path.resolve(home), ".config"));
});

test("user-level skill overrides follow XDG_CONFIG_HOME with <home>/.config fallback", async () => {
  const customConfigHome = mkdirp(path.join(tmpRoot, "xdg-custom-config"));
  const otherHome = mkdirp(path.join(tmpRoot, "xdg-other-home"));
  const customSkillFile = path.join(customConfigHome, "opencode", "skills", "prd-development", "SKILL.md");
  writeFileEnsured(customSkillFile, skillMarkdown("prd-development", "XDG_CUSTOM_MARKER"));
  const customSkillDir = fs.realpathSync(path.dirname(customSkillFile));

  // 1. Injected configHome works through both loader and resolveSkillLocation.
  const loaderInjected = createSkillLoader({
    pkgRoot: PKG_DIR,
    skillNames: SKILL_SET,
    homeDir: otherHome,
    configHome: customConfigHome,
  });
  assert.equal(loaderInjected.configHome, path.resolve(customConfigHome));
  let rec = loaderInjected.readSkill({ name: "prd-development", workspaceDir: emptyWorkspace });
  assert.equal(rec.source, "user-opencode");
  assert.equal(rec.skillDir, customSkillDir);
  assert.ok(rec.body.includes("XDG_CUSTOM_MARKER"));
  assert.ok(rec.label.includes("XDG_CONFIG_HOME"));

  const located = resolveSkillLocation({
    name: "prd-development",
    workspaceDir: emptyWorkspace,
    homeDir: otherHome,
    configHome: customConfigHome,
    pkgRoot: PKG_DIR,
    skillNames: SKILL_SET,
  });
  assert.equal(located.source, "user-opencode");
  assert.equal(located.skillDir, customSkillDir);
  assert.ok(located.label.includes("XDG_CONFIG_HOME"));

  // 2. XDG_CONFIG_HOME env is honored by the loader and by plugin setup (tool execute).
  const previousXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = customConfigHome;
  try {
    const loaderEnv = createSkillLoader({ pkgRoot: PKG_DIR, skillNames: SKILL_SET, homeDir: otherHome });
    assert.equal(loaderEnv.configHome, path.resolve(customConfigHome));
    rec = loaderEnv.readSkill({ name: "prd-development", workspaceDir: emptyWorkspace });
    assert.equal(rec.source, "user-opencode");
    assert.equal(rec.skillDir, customSkillDir);
    assert.ok(rec.body.includes("XDG_CUSTOM_MARKER"));

    const { state } = await setupPlugin();
    const def = getToolDef(state);
    const res = await def.execute({ name: "prd-development" }, { agent: "pm", sessionID: "s-xdg" });
    assert.ok(res.content.startsWith('<skill_content name="prd-development">'));
    assert.ok(res.content.includes("XDG_CUSTOM_MARKER"));
    assert.ok(res.content.includes(`Base directory for this skill: ${customSkillDir}`));
  } finally {
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
  }

  // 3. Without XDG_CONFIG_HOME (or with blank value) fall back to <homeDir>/.config.
  const homeSkillFile = path.join(otherHome, ".config", "opencode", "skills", "prd-development", "SKILL.md");
  writeFileEnsured(homeSkillFile, skillMarkdown("prd-development", "HOME_FALLBACK_MARKER"));
  const loaderFallback = createSkillLoader({ pkgRoot: PKG_DIR, skillNames: SKILL_SET, homeDir: otherHome });
  assert.equal(loaderFallback.configHome, path.join(path.resolve(otherHome), ".config"));
  rec = loaderFallback.readSkill({ name: "prd-development", workspaceDir: emptyWorkspace });
  assert.equal(rec.source, "user-opencode");
  assert.equal(rec.skillDir, fs.realpathSync(path.dirname(homeSkillFile)));
  assert.ok(rec.body.includes("HOME_FALLBACK_MARKER"));
});

test("loadPackageData fails with actionable npm run build:hosts guidance on missing/corrupt artifacts", () => {
  const empty = mkdirp(path.join(tmpRoot, "pkg-empty"));
  assert.throws(() => loadPackageData({ pkgRoot: empty }), /npm run build:hosts/);

  const corrupt = mkdirp(path.join(tmpRoot, "pkg-corrupt"));
  fs.writeFileSync(path.join(corrupt, "pm-manifest.json"), "{ not json", "utf8");
  assert.throws(() => loadPackageData({ pkgRoot: corrupt }), /pm-manifest\.json.*npm run build:hosts/s);

  const fakeNames = Array.from({ length: 101 }, (_, i) => `fake-skill-${String(i).padStart(3, "0")}`);
  const fakeManifest = {
    schemaVersion: 1,
    totalSkills: 101,
    userInvocableCount: 24,
    modelOnlyCount: 77,
    userVisibleNames: fakeNames.slice(0, 24),
    skills: fakeNames.map((name, i) => ({
      name,
      description: `描述${i}。 English.`,
      userInvocable: i < 24,
      tier: i < 24 ? "user-entry" : "internal-helper",
    })),
  };
  const wrongTotal = mkdirp(path.join(tmpRoot, "pkg-wrong-total"));
  fs.writeFileSync(path.join(wrongTotal, "pm-manifest.json"), JSON.stringify({ ...fakeManifest, totalSkills: 100 }), "utf8");
  assert.throws(() => loadPackageData({ pkgRoot: wrongTotal }), /totalSkills.*101.*npm run build:hosts/s);

  const badPersona = mkdirp(path.join(tmpRoot, "pkg-bad-persona"));
  fs.writeFileSync(path.join(badPersona, "pm-manifest.json"), JSON.stringify(fakeManifest), "utf8");
  fs.writeFileSync(path.join(badPersona, "persona.md"), "no index heading", "utf8");
  assert.throws(() => loadPackageData({ pkgRoot: badPersona }), /内嵌技能索引.*npm run build:hosts/s);

  const missingSkills = mkdirp(path.join(tmpRoot, "pkg-missing-skills"));
  fs.writeFileSync(path.join(missingSkills, "pm-manifest.json"), JSON.stringify(fakeManifest), "utf8");
  fs.writeFileSync(
    path.join(missingSkills, "persona.md"),
    "# persona\n\n## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）\n",
    "utf8"
  );
  assert.throws(() => loadPackageData({ pkgRoot: missingSkills }), /缺少 101 个内置技能文件.*npm run build:hosts/s);

  // Real package data loads cleanly.
  const real = loadPackageData();
  assert.equal(real.skillNamesSet.size, 101);
  assert.equal(real.userVisibleNames.length, 24);
  assert.equal(real.totalSkills, 101);
});

test("commandDescriptionFromManifest keeps the Chinese summary intact", () => {
  assert.equal(commandDescriptionFromManifest("中文描述第一句。 English description."), "中文描述第一句。");
  assert.equal(commandDescriptionFromManifest("中文没有句号 English"), "中文没有句号");
  assert.equal(commandDescriptionFromManifest("EnglishOnly text"), "EnglishOnly");
  assert.equal(commandDescriptionFromManifest(""), "");
  for (const name of USER_VISIBLE) {
    const s = MANIFEST.skills.find((x) => x.name === name);
    const desc = commandDescriptionFromManifest(s.description);
    assert.ok(desc.length > 0);
    assert.ok(/[\u4e00-\u9fff]/.test(desc), `description for ${name} should contain Chinese`);
  }
});
