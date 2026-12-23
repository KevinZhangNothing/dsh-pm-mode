#!/usr/bin/env node
/** Real DSH schema, Loader, Config, and scope-isolated skill runtime validator for dsh-pm-mode. */
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

function resolveDshPkg() {
  if (process.env.DSH_INSTALL_DIR && fs.existsSync(path.join(process.env.DSH_INSTALL_DIR, "package.json"))) {
    return path.join(process.env.DSH_INSTALL_DIR, "package.json");
  }
  const fallback = "/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/package.json";
  if (fs.existsSync(fallback)) return fallback;
  throw new Error("Cannot locate DSH install dir; set DSH_INSTALL_DIR");
}

const req = createRequire(resolveDshPkg());
const { Context } = await import(req.resolve("@deepseek-ai/cordis"));
const scopeMod = await import(req.resolve("@deepseek-ai/dsh-scope"));
const loaderPkg = await import(req.resolve("@deepseek-ai/cordis-plugin-loader"));
const { EntryTree, Group, validateOptions, interpolate } = loaderPkg;
const Loader = loaderPkg.default;
const YAML = req("yaml");
const boot = await import(req.resolve("@deepseek-ai/dsh-app-boot"));
const presetReg = await import(req.resolve("@deepseek-ai/dsh-agent-preset-registry"));
const presetPkg = await import(req.resolve("@deepseek-ai/dsh-agent-preset"));
const skMod = await import(req.resolve("@deepseek-ai/dsh-skill"));
const SkillDefault = skMod.default;
const SpMod = await import(req.resolve("@deepseek-ai/dsh-system-prompt"));
const ToolsMod = await import(req.resolve("@deepseek-ai/dsh-tools"));
const pkgInfo = JSON.parse(fs.readFileSync(resolveDshPkg(), "utf8"));

const errors = [];
const fail = (m) => errors.push(m);

const customTags = [{
  tag: "tag:yaml.org,2002:js",
  identify: (v) => v && typeof v === "object" && "__jsExpr" in v,
  resolve: (src) => ({ __jsExpr: src }),
}];
const patch = YAML.parse(fs.readFileSync(path.join(ROOT, "cordis.patch.yml"), "utf8"), { schema: "core", customTags });
const rows = patch.flatMap((e) => e.insert || []);
const pmRow = rows.find((r) => r.id === "preset-pm");
if (!pmRow) { console.error("FATAL: preset-pm row missing"); process.exit(1); }
const cfg = pmRow.config;

// 1. Manifest compatibility
const ourPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const incompat = boot.evaluatePluginCompatibility(ourPkg, new Set());
if (incompat !== undefined) fail("engines.dsh incompatibility: " + JSON.stringify(incompat));

// 2. Official preset schemas and entry list problem
try { (presetPkg.Config ?? presetPkg.default.Config)(cfg); } catch (e) { fail("AgentPreset.Config rejected: " + e.message); }
const listProb = presetReg.entryListProblem(cfg.plugins);
if (listProb !== undefined) fail("entryListProblem: " + listProb);

// 3. Per-plugin Config schema + unknown-key check (schema.dict) after interpolating !!js
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-pm-validate-"));
try {
  // Simulate a real installed profile layout with symlink node_modules/dsh-pm-mode
  const fakeProfile = path.join(tmpRoot, "profiles", "pm-test");
  fs.mkdirSync(path.join(fakeProfile, "node_modules"), { recursive: true });
  fs.symlinkSync(ROOT, path.join(fakeProfile, "node_modules", "dsh-pm-mode"), "dir");
  fs.writeFileSync(path.join(fakeProfile, "cordis.yml"), "[]\n");
  const fakeBaseUrl = pathToFileURL(path.join(fakeProfile, "cordis.yml")).href;

  const leafConfigs = [];
  const checkRowList = async (list, label) => {
    for (const row of list) {
      if (!row || typeof row !== "object") { fail(label + ": non-object row"); continue; }
      const rowProblems = validateOptions(row, EntryTree.sep, true);
      if (rowProblems && rowProblems.length) fail(label + "/" + row.id + " validateOptions: " + JSON.stringify(rowProblems));
      if (row.group === true) {
        await checkRowList(row.config || [], label + "/" + row.id);
        continue;
      }
      leafConfigs.push(row);
      // Evaluate row-level !!js and config !!js against realistic ctx { baseUrl }
      let evaluatedRow;
      const ctxProxy = { baseUrl: fakeBaseUrl };
      const evalExpr = (expr) => new Function("ctx", "expr", "with (ctx) { return eval(expr) }")(ctxProxy, expr);
      try {
        const interp = (val) => {
          if (val && typeof val === "object" && "__jsExpr" in val) return evalExpr(val.__jsExpr);
          if (Array.isArray(val)) return val.map(interp);
          if (val && typeof val === "object") return Object.fromEntries(Object.entries(val).map(([k, v]) => [k, interp(v)]));
          return val;
        };
        evaluatedRow = interp(row);
      } catch (e) {
        fail(label + "/" + row.id + " !!js evaluation failed: " + e.message);
        continue;
      }
      if (row.id === "tool-bash" && evaluatedRow.disabled !== (process.platform === "win32")) fail("tool-bash disabled mismatch");
      if (row.id === "tool-pwsh" && evaluatedRow.disabled !== (process.platform !== "win32")) fail("tool-pwsh disabled mismatch");
      if (evaluatedRow.disabled === true) continue;
      if (row.id === "tool-subagent" || row.id === "tool-subagent-fork") {
        if ("toolFilter" in (row.config || {}) || "persona" in (row.config || {})) fail(row.id + " contains forbidden config toolFilter/persona (throws on load in 0.3.0-rc.4)");
      }
      // Config schema check
      let mod;
      try {
        const pkgPath = req.resolve(row.name + "/package.json");
        const pkgJson = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
        // import via resolved entry (resolve exports "." or main)
        let entryPath;
        try { entryPath = req.resolve(row.name); } catch { entryPath = path.join(path.dirname(pkgPath), pkgJson.main || "lib/index.js"); }
        mod = await import(pathToFileURL(entryPath).href);
      } catch (e) {
        fail(row.id + " (" + row.name + ") module import failed: " + e.message);
        continue;
      }
      const schema = mod.Config ?? mod.default?.Config;
      if (schema && evaluatedRow.config) {
        try { schema(evaluatedRow.config); } catch (e) { fail(row.id + " Config schema error: " + e.message); }
        if (schema.dict) {
          const allowed = new Set(Object.keys(schema.dict));
          for (const k of Object.keys(row.config)) {
            if (!allowed.has(k)) fail(row.id + " config has unknown key not in schema.dict: " + k);
          }
        }
      }
      if (row.id === "skill-filesystem") {
        const resolvedDir = evalExpr(row.config.bundledSkillDir.__jsExpr);
        if (typeof resolvedDir !== "string" || !fs.existsSync(path.join(resolvedDir, "pm-write-prd", "SKILL.md"))) {
          fail("bundledSkillDir resolved to invalid path: " + resolvedDir);
        }
      }
    }
  };
  await checkRowList(cfg.plugins, "plugins");
  console.log("Schema/entryListProblem/!!js checks on " + leafConfigs.length + " leaf rows: " + (errors.length === 0 ? "OK" : "FAILED"));

  // 4. Real EntryTree mount with real SystemPrompt, Tools, SkillRegistry (validates real activate behavior)
  const ctx = new Context();
  await ctx.plugin(Loader);
  ctx.loader.builtins.group = Group;
  ctx.loader.internal = { import: async (name) => import(pathToFileURL(req.resolve(name)).href) };
  await ctx.plugin(SpMod.default, {});
  await ctx.plugin(ToolsMod.default, {});
  await ctx.plugin(SkillDefault);
  ctx.provide("workingDirectory", { defaultDirectory: tmpRoot, ensure: async () => tmpRoot, host: async () => undefined });
  ctx.provide("agents", { get: () => undefined });
  const logs = [];
  ctx.logger.exporter({ levels: { default: 5 }, export: ({ type, args }) => { if (type === "error") logs.push(args.map(a => a?.message || String(a)).join(" ")); } });

  const presetKey = {};
  const presetScope = scopeMod.createScope(ctx, presetKey);
  presetScope.ctx = presetScope.ctx.extend({ baseUrl: pathToFileURL(path.join(ROOT, "cordis.patch.yml")).href, loader: ctx.loader });
  const entries = boot.prepareProfileEntries(presetScope.ctx, cfg.plugins, presetScope.ctx.baseUrl);
  const tree = new EntryTree(presetScope.ctx);
  presetScope.ctx.effect(() => () => { tree.root.stop(); });
  await tree.root.update(entries);
  await tree.await();
  await new Promise((r) => setTimeout(r, 1200));
  await tree.await();

  const coreIds = new Set(["persona", "tool-fs", "skill-filesystem", "tool-skill", "present", "tool-todo"]);
  const seenCore = new Set();
  for (const entry of tree.entries()) {
    if (coreIds.has(entry.options.id)) {
      seenCore.add(entry.options.id);
      if (!entry.fiber) { fail("core row no fiber: " + entry.options.id); continue; }
      try { await entry.fiber.await(); } catch (e) { fail("core row " + entry.options.id + " failed activation: " + (e?.message || e)); }
    }
  }
  for (const id of coreIds) if (!seenCore.has(id)) fail("core row missing from mounted tree: " + id);

  // Check bundled skills scoped to presetKey: all 101 bundled present, 24 userInvocable, 101 modelInvocable; global scope has 0 bundled
  const allInScope = await ctx.skills.list({ cwd: tmpRoot, scope: presetKey });
  const bundledInScope = allInScope.filter((s) => typeof s.path === "string" && s.path.startsWith(ROOT + path.sep));
  const userInv = bundledInScope.filter((s) => skMod.isUserInvocable(s));
  const modelInv = bundledInScope.filter((s) => skMod.isModelInvocable(s));
  if (bundledInScope.length !== 101 || userInv.length !== 24 || modelInv.length !== 101) {
    fail("Scoped bundled counts wrong: total=" + bundledInScope.length + " userInv=" + userInv.length + " modelInv=" + modelInv.length);
  }
  const allGlobal = await ctx.skills.list({ cwd: tmpRoot });
  const leakedToGlobal = allGlobal.filter((s) => typeof s.path === "string" && s.path.startsWith(ROOT + path.sep));
  if (leakedToGlobal.length !== 0) fail("Bundled skills leaked to global scope: " + leakedToGlobal.length);
  const leakedSvc = presetReg.leakedServices(ctx, presetScope.ctx.fiber);
  if (leakedSvc.length !== 0) fail("leakedServices not empty: " + leakedSvc.join(","));
  if (logs.length !== 0) fail("Runtime error logs during EntryTree mount: " + logs.slice(0, 5).join(" | "));

  await tree.root.stop();
  await presetScope.dispose();
  await ctx.fiber.dispose();
  console.log("Real EntryTree + scope skill runtime check: bundled total=" + bundledInScope.length + " userInvocable=" + userInv.length + " modelInvocable=" + modelInv.length + ", globalLeak=0");
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

if (errors.length) {
  console.error("DSH NATIVE VALIDATION FAILED (" + errors.length + "):");
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
console.log("DSH NATIVE VALIDATION PASSED (target DSH " + pkgInfo.version + ")");