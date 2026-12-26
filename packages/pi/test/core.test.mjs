import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  EMPTY_ARGS_HINT,
  applyBeforeAgentStart,
  buildEntryPrompt,
  buildFreeformPrompt,
  buildStatusReport,
  collectSkillFiles,
  completePmArgs,
  createSkillLoader,
  executePmSkill,
  formatSkillEnvelope,
  loadPackageData,
  parsePmCommand,
  resolveSkillLocation,
  shortDescription,
  stripFrontmatter,
  suggestSkillNames,
} from "../src/core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const DATA = loadPackageData({ pkgRoot: PKG_DIR });
const LOADER = createSkillLoader({ pkgRoot: PKG_DIR, skillNames: DATA.skillNamesSet });

function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return fs.realpathSync(dir);
}

function writeOverrideSkill(rootDir, subDir, name, marker) {
  const dir = path.join(rootDir, subDir, "skills", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "SKILL.md"),
    `---\nname: "${name}"\ndescription: "override ${marker}"\nlicense: "CC-BY-NC-SA-4.0"\nmetadata:\n  source: "test"\n---\n\n# Override ${marker}\n\nBODY_${marker}_ONLY\n`,
    "utf8"
  );
  return dir;
}

test("loadPackageData classifies 101 skills into 24 user entries and 77 background methods", () => {
  assert.equal(DATA.totalSkills, 101);
  assert.equal(DATA.skillNames.length, 101);
  assert.equal(new Set(DATA.skillNames).size, 101);
  assert.equal(DATA.userVisibleNames.length, 24);
  assert.equal(DATA.userVisibleSet.size, 24);
  assert.equal(DATA.modelOnlyCount, 77);

  for (const name of DATA.userVisibleNames) {
    assert.ok(DATA.skillNamesSet.has(name), `user visible name must be whitelisted: ${name}`);
  }
  const userEntries = DATA.manifest.skills.filter((s) => s.userInvocable);
  const background = DATA.manifest.skills.filter((s) => !s.userInvocable);
  assert.equal(userEntries.length, 24);
  assert.equal(background.length, 77);
  assert.deepEqual(
    userEntries.map((s) => s.name).sort(),
    [...DATA.userVisibleNames].sort()
  );
  const backgroundNames = background.map((s) => s.name);
  assert.equal(backgroundNames.filter((name) => DATA.userVisibleSet.has(name)).length, 0);
  for (const name of backgroundNames) assert.equal(DATA.userVisibleSet.has(name), false);
});

test("all 101 skills build valid envelopes with stripped frontmatter and existing support files", () => {
  const workspaceDir = makeTempDir("pm-pi-core-empty-");
  try {
    for (const name of DATA.skillNames) {
      const raw = fs.readFileSync(path.join(PKG_DIR, "skills", name, "SKILL.md"), "utf8");
      const result = executePmSkill({ data: DATA, loader: LOADER, name, workspaceDir });
      assert.equal(result.isError, false, `${name} must load`);
      assert.equal(result.details.ok, true);
      assert.equal(result.details.name, name);
      assert.equal(result.details.source, "bundled");

      const expectedDir = path.join(PKG_DIR, "skills", name);
      assert.equal(result.details.skillDir, expectedDir);
      assert.ok(result.text.startsWith(`<skill_content name="${name}">\n# Skill: ${name}\n\n`), name);
      assert.ok(result.text.endsWith("</skill_content>"), name);
      assert.ok(result.text.includes(`\nBase directory for this skill: ${expectedDir}\n`), name);
      assert.ok(
        result.text.includes("Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory."),
        name
      );
      // Frontmatter removed and body preserved.
      const body = stripFrontmatter(raw);
      assert.ok(body.length > 300, `${name} body unexpectedly short`);
      assert.ok(result.text.includes(body), `${name} envelope must contain full stripped body`);
      assert.ok(!result.text.includes("license: \"CC-BY-NC-SA-4.0\""), `${name} leaked frontmatter license`);
      assert.ok(!result.text.includes("metadata:\n  source:"), `${name} leaked frontmatter metadata`);
      assert.ok(result.text.length > 320, `${name} envelope too short`);

      const filesMatch = result.text.match(/<skill_files>\n([\s\S]*?)\n<\/skill_files>/);
      if (filesMatch) {
        const listed = filesMatch[1].split("\n").filter(Boolean);
        assert.ok(listed.length > 0 && listed.length <= 10, `${name} skill_files count`);
        const skillDir = path.join(PKG_DIR, "skills", name);
        for (const rel of listed) {
          assert.ok(!path.isAbsolute(rel), `${name} relative path expected: ${rel}`);
          assert.ok(!rel.includes("\\") && !rel.includes(".."), `${name} unsafe path: ${rel}`);
          assert.ok(fs.statSync(path.join(skillDir, rel)).isFile(), `${name} support file exists: ${rel}`);
        }
        if (fs.existsSync(path.join(skillDir, "template.md"))) {
          assert.equal(listed[0], "template.md", `${name} template.md must be listed first`);
        }
      }
    }
  } finally {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("invalid and unknown skill names return PM_SKILL_ERROR without throwing", () => {
  const workspaceDir = makeTempDir("pm-pi-core-bad-");
  try {
    const badNames = [
      "",
      "   ",
      null,
      undefined,
      "../problem-statement",
      "pm/discover",
      "PM-DISCOVER",
      "problem_statement",
      "unknown-skill-xyz",
      "-leading",
      "trailing-",
      "double--dash",
    ];
    for (const bad of badNames) {
      const result = executePmSkill({ data: DATA, loader: LOADER, name: bad, workspaceDir });
      assert.equal(result.isError, true, `must reject ${JSON.stringify(bad)}`);
      assert.equal(result.details.ok, false);
      assert.ok(result.text.startsWith("PM_SKILL_ERROR:"), `must use error prefix for ${JSON.stringify(bad)}`);
    }

    const near = executePmSkill({ data: DATA, loader: LOADER, name: "problem-stat", workspaceDir });
    assert.equal(near.isError, true);
    assert.ok(near.details.suggestions.includes("problem-statement"));
    assert.ok(near.details.suggestions.length <= 5);
    assert.ok(near.text.includes("problem-statement"));
    assert.ok(near.text.includes("101"));

    const pathLike = executePmSkill({ data: DATA, loader: LOADER, name: "../problem-statement", workspaceDir });
    assert.ok(pathLike.details.suggestions.length <= 5);
    assert.equal(suggestSkillNames("", DATA.skillNames).length, 0);
    assert.ok(suggestSkillNames("pm-dis", DATA.skillNames, 5).includes("pm-discover"));
    assert.ok(suggestSkillNames("zzzzzzzz", DATA.skillNames).length === 0);
  } finally {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test("override priority: .pi/skills > .agents/skills > bundled, with fallback on deletion", () => {
  const ws = makeTempDir("pm-pi-core-override-");
  try {
    const bundled = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(bundled.details.source, "bundled");
    assert.ok(bundled.text.includes("Articulate a problem from the user's perspective"));

    const agentsDir = writeOverrideSkill(ws, ".agents", "problem-statement", "AGENTS");
    const agents = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(agents.details.source, "project-agents");
    assert.equal(agents.details.skillDir, fs.realpathSync(agentsDir));
    assert.ok(agents.text.includes("BODY_AGENTS_ONLY"));
    assert.ok(!agents.text.includes("license:"));
    assert.ok(!agents.text.includes("Articulate a problem"));

    const piDir = writeOverrideSkill(ws, ".pi", "problem-statement", "PI");
    fs.writeFileSync(path.join(piDir, "template.md"), "# template\n", "utf8");
    fs.mkdirSync(path.join(piDir, "examples"), { recursive: true });
    fs.writeFileSync(path.join(piDir, "examples", "a.md"), "a\n", "utf8");

    const pi = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(pi.details.source, "project-pi");
    assert.equal(pi.details.skillDir, fs.realpathSync(piDir));
    assert.ok(pi.text.includes("BODY_PI_ONLY"));
    assert.ok(pi.text.includes("<skill_files>\ntemplate.md\nexamples/a.md\n</skill_files>"));
    assert.equal(pi.details.files[0], "template.md");

    // Removing .pi/skills override falls back to .agents/skills.
    fs.rmSync(path.join(ws, ".pi"), { recursive: true, force: true });
    const backToAgents = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(backToAgents.details.source, "project-agents");
    assert.ok(backToAgents.text.includes("BODY_AGENTS_ONLY"));

    // Removing .agents/skills override falls back to bundled.
    fs.rmSync(path.join(ws, ".agents"), { recursive: true, force: true });
    const backToBundled = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(backToBundled.details.source, "bundled");
    assert.ok(backToBundled.text.includes("Articulate a problem from the user's perspective"));

    // Override directories for non-whitelisted names are never loaded.
    writeOverrideSkill(ws, ".pi", "my-custom-skill", "CUSTOM");
    const unknown = executePmSkill({ data: DATA, loader: LOADER, name: "my-custom-skill", workspaceDir: ws });
    assert.equal(unknown.isError, true);
    assert.ok(unknown.text.startsWith("PM_SKILL_ERROR:"));
    assert.ok(!unknown.text.includes("BODY_CUSTOM_ONLY"));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("symlink escapes in override roots are skipped and fall back safely", () => {
  const root = makeTempDir("pm-pi-core-symlink-");
  const ws = path.join(root, "ws");
  const outside = path.join(root, "outside");
  fs.mkdirSync(path.join(ws, ".pi", "skills"), { recursive: true });
  fs.mkdirSync(path.join(ws, ".agents", "skills"), { recursive: true });
  fs.mkdirSync(path.join(outside, "skill-dir"), { recursive: true });
  const outsideSkill = path.join(outside, "skill-dir", "SKILL.md");
  fs.writeFileSync(outsideSkill, "---\nname: problem-statement\n---\n\nESCAPED_BODY_ONLY\n", "utf8");

  try {
    // Directory symlink escaping the override root.
    fs.symlinkSync(path.join(outside, "skill-dir"), path.join(ws, ".pi", "skills", "problem-statement"), "dir");
    const dirEscape = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(dirEscape.isError, false);
    assert.equal(dirEscape.details.source, "bundled");
    assert.ok(!dirEscape.text.includes("ESCAPED_BODY_ONLY"));
    assert.ok(!dirEscape.details.skillDir.includes("outside"));

    // File symlink escaping inside a real override directory.
    fs.rmSync(path.join(ws, ".pi", "skills", "problem-statement"), { recursive: true, force: true });
    const realDir = path.join(ws, ".pi", "skills", "problem-statement");
    fs.mkdirSync(realDir, { recursive: true });
    fs.symlinkSync(outsideSkill, path.join(realDir, "SKILL.md"), "file");
    const fileEscape = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(fileEscape.details.source, "bundled");
    assert.ok(!fileEscape.text.includes("ESCAPED_BODY_ONLY"));

    // A valid .agents override is still used after the .pi symlink escape is skipped.
    const agentsDir = writeOverrideSkill(ws, ".agents", "problem-statement", "AGENTS_SAFE");
    const fallbackToAgents = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(fallbackToAgents.details.source, "project-agents");
    assert.ok(fallbackToAgents.text.includes("BODY_AGENTS_SAFE_ONLY"));

    // Broken symlink in .agents override also falls back to bundled.
    fs.rmSync(agentsDir, { recursive: true, force: true });
    fs.mkdirSync(agentsDir, { recursive: true });
    fs.symlinkSync(path.join(outside, "does-not-exist.md"), path.join(agentsDir, "SKILL.md"), "file");
    const broken = executePmSkill({ data: DATA, loader: LOADER, name: "problem-statement", workspaceDir: ws });
    assert.equal(broken.details.source, "bundled");
    assert.ok(!broken.text.includes("ESCAPED_BODY_ONLY"));

    // resolveSkillLocation rejects invalid names before touching the filesystem.
    assert.throws(() => resolveSkillLocation({ name: "../x", workspaceDir: ws, pkgRoot: PKG_DIR, skillNames: DATA.skillNamesSet }));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("collectSkillFiles ignores hidden/cache/symlink entries and caps the sample", () => {
  const dir = makeTempDir("pm-pi-core-files-");
  const outside = path.join(dir, "outside.md");
  const skillDir = path.join(dir, "skill");
  try {
    fs.mkdirSync(path.join(skillDir, "examples"), { recursive: true });
    fs.mkdirSync(path.join(skillDir, "__pycache__"), { recursive: true });
    fs.writeFileSync(outside, "outside\n", "utf8");
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "skill\n", "utf8");
    fs.writeFileSync(path.join(skillDir, "template.md"), "template\n", "utf8");
    fs.writeFileSync(path.join(skillDir, "notes.txt"), "notes\n", "utf8");
    fs.writeFileSync(path.join(skillDir, ".hidden.md"), "hidden\n", "utf8");
    fs.writeFileSync(path.join(skillDir, "foo.pyc"), "pyc\n", "utf8");
    fs.writeFileSync(path.join(skillDir, "__pycache__", "x.pyc"), "cache\n", "utf8");
    fs.writeFileSync(path.join(skillDir, "examples", "a.md"), "a\n", "utf8");
    fs.writeFileSync(path.join(skillDir, "examples", "b.md"), "b\n", "utf8");
    fs.symlinkSync(outside, path.join(skillDir, "link.md"), "file");

    const files = collectSkillFiles(skillDir);
    assert.equal(files[0], "template.md");
    assert.ok(files.includes("notes.txt"));
    assert.ok(files.includes("examples/a.md"));
    assert.ok(files.includes("examples/b.md"));
    for (const excluded of ["SKILL.md", ".hidden.md", "foo.pyc", "link.md"]) {
      assert.ok(!files.includes(excluded), `must exclude ${excluded}`);
    }
    assert.ok(!files.some((f) => f.includes("__pycache__")));

    // Cap maxSample and maxCollect.
    assert.deepEqual(collectSkillFiles(skillDir, { maxSample: 2 }), ["template.md", "examples/a.md"]);
    const capped = collectSkillFiles(skillDir, { maxCollect: 2, maxSample: 10 });
    assert.ok(capped.length <= 2);

    // Many files: sample never exceeds 10 and stays template.md first.
    for (let i = 0; i < 20; i += 1) {
      fs.writeFileSync(path.join(skillDir, `pad-${String(i).padStart(2, "0")}.md`), `${i}\n`, "utf8");
    }
    const bounded = collectSkillFiles(skillDir);
    assert.equal(bounded.length, 10);
    assert.equal(bounded[0], "template.md");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("formatSkillEnvelope renders optional skill_files block and stripped body", () => {
  const noFiles = formatSkillEnvelope({ name: "demo-skill", body: "BODY", skillDir: "/tmp/demo-skill", files: [] });
  assert.equal(
    noFiles,
    [
      '<skill_content name="demo-skill">',
      "# Skill: demo-skill",
      "",
      "BODY",
      "",
      "Base directory for this skill: /tmp/demo-skill",
      "Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.",
      "</skill_content>",
    ].join("\n")
  );
  const withFiles = formatSkillEnvelope({
    name: "demo-skill",
    body: "BODY",
    skillDir: "/tmp/demo-skill",
    files: ["template.md", "examples/a.md"],
  });
  assert.ok(withFiles.includes("<skill_files>\ntemplate.md\nexamples/a.md\n</skill_files>\n</skill_content>"));
  assert.equal(stripFrontmatter('---\nname: "x"\n---\n\nHello\n'), "Hello");
  assert.equal(stripFrontmatter("---\r\nname: x\r\n---\r\nBody\r\n"), "Body");
  assert.equal(stripFrontmatter("no frontmatter"), "no frontmatter");
});

test("stripFrontmatter supports BOM, empty frontmatter, EOF closing delimiter and keeps later --- rules", () => {
  // Normal and CRLF frontmatter are stripped once at the start.
  assert.equal(stripFrontmatter("---\nname: x\n---\n# Body"), "# Body");
  assert.equal(stripFrontmatter("---\r\nname: x\r\n---\r\n# Body\r\n"), "# Body");

  // UTF-8 BOM before the opening delimiter is tolerated.
  assert.equal(stripFrontmatter("\uFEFF---\nname: x\n---\n# Body"), "# Body");
  assert.equal(stripFrontmatter("\uFEFF---\r\nname: x\r\n---\r\n# Body"), "# Body");

  // Empty frontmatter block.
  assert.equal(stripFrontmatter("---\n---\n# Body"), "# Body");
  assert.equal(stripFrontmatter("---\r\n---\r\n# Body"), "# Body");

  // Closing delimiter at EOF without trailing newline.
  assert.equal(stripFrontmatter("---\nname: x\n---"), "");
  assert.equal(stripFrontmatter("\uFEFF---\nname: x\n---"), "");

  // A later --- horizontal rule in the body is not removed.
  assert.equal(
    stripFrontmatter("---\nname: x\n---\nline1\n\n---\n\nline2"),
    "line1\n\n---\n\nline2"
  );
  assert.equal(
    stripFrontmatter("---\n---\nline1\n---\nline2"),
    "line1\n---\nline2"
  );
});

test("buildEntryPrompt embeds skill load instructions and verbatim material", () => {
  const material = "客服工单\n第二行\n用户回复 1,3";
  const prompt = buildEntryPrompt("pm-discover", material);
  assert.ok(prompt.includes("pm-discover"));
  assert.ok(prompt.includes("`pm_skill`"));
  assert.ok(prompt.includes('{"name":"pm-discover"}'));
  assert.ok(prompt.includes('<skill_content name="pm-discover">'));
  assert.ok(prompt.includes("non-interactive reference"));
  assert.ok(prompt.includes("1–2 轮"));
  assert.ok(prompt.includes("已给信息不要重问"));
  assert.ok(prompt.includes("进度标签"));
  assert.ok(prompt.includes(material));

  const empty = buildEntryPrompt("prd-development", "   \n  ");
  assert.ok(empty.includes('{"name":"prd-development"}'));
  assert.ok(empty.includes(EMPTY_ARGS_HINT));
  assert.ok(empty.includes("Default entry mode"));

  const freeform = buildFreeformPrompt("帮我梳理一下这个客户反馈\n第二行 1,3");
  assert.ok(freeform.includes("帮我梳理一下这个客户反馈\n第二行 1,3"));
  assert.ok(freeform.includes("`pm_skill`"));
  assert.ok(freeform.includes("`pm-skills-navigator`"));
  assert.ok(freeform.includes("已开启 PM 模式"));
});

test("parsePmCommand resolves control words, entry names, indices and freeform text", () => {
  const opts = { userVisibleNames: DATA.userVisibleNames };
  assert.deepEqual(parsePmCommand("", opts), { kind: "enable" });
  assert.deepEqual(parsePmCommand("   ", opts), { kind: "enable" });
  assert.deepEqual(parsePmCommand("on", opts), { kind: "enable" });
  assert.deepEqual(parsePmCommand("ON", opts), { kind: "enable" });
  assert.deepEqual(parsePmCommand("off", opts), { kind: "disable" });
  assert.deepEqual(parsePmCommand("exit", opts), { kind: "disable" });
  assert.deepEqual(parsePmCommand(" Exit ", opts), { kind: "disable" });
  assert.deepEqual(parsePmCommand("status", opts), { kind: "status" });
  assert.deepEqual(parsePmCommand(" Status ", opts), { kind: "status" });

  const byName = parsePmCommand("pm-discover 我们只有两周验证一个想法", opts);
  assert.equal(byName.kind, "entry");
  assert.equal(byName.name, "pm-discover");
  assert.equal(byName.material, "我们只有两周验证一个想法");
  assert.equal(byName.via, "name");

  const multiline = parsePmCommand("prd-development 第一行\n第二行 1,3", opts);
  assert.equal(multiline.kind, "entry");
  assert.equal(multiline.name, "prd-development");
  assert.equal(multiline.material, "第一行\n第二行 1,3");

  const noMaterial = parsePmCommand("pm-write-prd", opts);
  assert.equal(noMaterial.kind, "entry");
  assert.equal(noMaterial.name, "pm-write-prd");
  assert.equal(noMaterial.material, "");

  const first = parsePmCommand("1 快速验证想法", opts);
  assert.equal(first.kind, "entry");
  assert.equal(first.via, "index");
  assert.equal(first.index, 1);
  assert.equal(first.name, DATA.userVisibleNames[0]);
  assert.equal(first.material, "快速验证想法");

  const last = parsePmCommand("24 最后一项材料", opts);
  assert.equal(last.kind, "entry");
  assert.equal(last.index, 24);
  assert.equal(last.name, DATA.userVisibleNames[23]);
  assert.equal(last.material, "最后一项材料");

  // Out-of-range indices and background skill names are treated as freeform requests.
  for (const raw of ["25 越界序号", "0 零序号", "problem-statement 测试", "帮我梳理一下这个客户反馈"]) {
    const parsed = parsePmCommand(raw, opts);
    assert.equal(parsed.kind, "freeform", raw);
    assert.equal(parsed.text, raw, raw);
  }
});

test("completePmArgs returns on/off/status plus 24 entries filtered by prefix", () => {
  const opts = { userVisibleNames: DATA.userVisibleNames, descriptionByName: DATA.descriptionByName };
  const all = completePmArgs("", opts);
  assert.equal(all.length, 27);
  assert.deepEqual(all.slice(0, 3).map((i) => i.value), ["on", "off", "status"]);
  for (const item of all) {
    assert.equal(item.value, item.label);
    assert.ok(typeof item.description === "string" && item.description.length > 0);
  }
  const entryValues = all.slice(3).map((i) => i.value);
  assert.deepEqual(entryValues, DATA.userVisibleNames);
  assert.ok(all.find((i) => i.value === "pm-discover").description.includes("PM") || /[\u4e00-\u9fff]/.test(all.find((i) => i.value === "pm-discover").description));

  const pmPrefix = completePmArgs("pm-", opts).map((i) => i.value);
  assert.deepEqual(pmPrefix, DATA.userVisibleNames.filter((n) => n.startsWith("pm-")));
  assert.deepEqual(completePmArgs("off", opts).map((i) => i.value), ["off"]);
  assert.deepEqual(completePmArgs("status", opts).map((i) => i.value), ["status"]);
  assert.deepEqual(completePmArgs("zzz", opts), []);
  assert.equal(completePmArgs(undefined, opts).length, 27);
  const shortPm = shortDescription(DATA.descriptionByName.get("pm-discover"));
  assert.ok(shortPm.length > 0 && shortPm.length <= 56 && /[\u4e00-\u9fff]/.test(shortPm));
  assert.ok(shortDescription(`a very long sentence ${"x".repeat(100)}`).length <= 56);
});

test("buildStatusReport reports state and 24/101 counts", () => {
  const on = buildStatusReport({ enabled: true, totalSkills: 101, entryCount: 24 });
  assert.ok(on.includes("已开启"));
  assert.ok(on.includes("24"));
  assert.ok(on.includes("101"));
  assert.ok(on.includes("/pm off"));
  const off = buildStatusReport({ enabled: false, totalSkills: 101, entryCount: 24 });
  assert.ok(off.includes("未开启"));
  assert.ok(off.includes("24"));
  assert.ok(off.includes("101"));
  assert.ok(off.includes("/pm"));
});

test("applyBeforeAgentStart toggles persona section and pm_skill declaration", () => {
  const base = ["read", "bash", "edit", "write"];
  const opts = { sections: { preamble: "base" }, selectedTools: [...base] };
  const persona = "# PERSONA_MARKER\n你运行在 Pi agent 中";

  const on1 = applyBeforeAgentStart({ systemPromptOptions: opts, enabled: true, personaText: persona });
  assert.equal(on1.sectionSet, true);
  assert.equal(on1.selectedToolAdded, true);
  assert.equal(opts.sections["pm-mode"], persona);
  assert.deepEqual(opts.selectedTools, [...base, "pm_skill"]);

  const on2 = applyBeforeAgentStart({ systemPromptOptions: opts, enabled: true, personaText: persona });
  assert.equal(on2.selectedToolAdded, false);
  assert.equal(opts.selectedTools.filter((n) => n === "pm_skill").length, 1);

  const off1 = applyBeforeAgentStart({ systemPromptOptions: opts, enabled: false, personaText: persona });
  assert.equal(off1.sectionDeleted, true);
  assert.equal(off1.selectedToolsRemoved, 1);
  assert.equal("pm-mode" in opts.sections, false);
  assert.deepEqual(opts.selectedTools, base);

  const off2 = applyBeforeAgentStart({ systemPromptOptions: opts, enabled: false, personaText: persona });
  assert.equal(off2.sectionDeleted, false);
  assert.equal(off2.selectedToolsRemoved, 0);

  // Removes duplicate stale declarations.
  const dup = { sections: { "pm-mode": "stale" }, selectedTools: ["read", "pm_skill", "pm_skill"] };
  applyBeforeAgentStart({ systemPromptOptions: dup, enabled: false, personaText: persona });
  assert.deepEqual(dup.selectedTools, ["read"]);
  assert.equal("pm-mode" in dup.sections, false);

  // Tolerates missing/partial options.
  assert.doesNotThrow(() => applyBeforeAgentStart({ systemPromptOptions: undefined, enabled: true, personaText: persona }));
  assert.doesNotThrow(() => applyBeforeAgentStart({ systemPromptOptions: {}, enabled: true, personaText: persona }));
  assert.doesNotThrow(() =>
    applyBeforeAgentStart({ systemPromptOptions: { sections: null, selectedTools: null }, enabled: false, personaText: persona })
  );
});
