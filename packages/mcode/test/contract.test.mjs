import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const ROOT = path.resolve(PKG_DIR, "..", "..");
const BANNED = ["DSH", "DeepSeek Harness", "dsh-pm-mode"];
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readJson(abs) {
  return JSON.parse(fs.readFileSync(abs, "utf8"));
}

function walkFiles(absDir, relBase = "") {
  const out = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`unexpected symlink: ${abs}`);
    if (entry.isDirectory()) out.push(...walkFiles(abs, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

function scalar(raw) {
  const v = raw.trim();
  if (v.startsWith('"') && v.endsWith('"')) return JSON.parse(v);
  return v;
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const top = {};
  const metadata = {};
  for (const line of m[1].split("\n")) {
    if (line.startsWith("  ")) {
      const idx = line.indexOf(":", 2);
      metadata[line.slice(2, idx)] = scalar(line.slice(idx + 1));
      continue;
    }
    const idx = line.indexOf(":");
    const key = line.slice(0, idx);
    const rest = line.slice(idx + 1);
    if (key === "metadata") continue;
    top[key] = scalar(rest);
  }
  return { top, metadata, body: raw.slice(m[0].length) };
}

test("package.json declares the Preview pm-mode-mcode package contract", () => {
  const pkg = readJson(path.join(PKG_DIR, "package.json"));
  assert.equal(pkg.name, "pm-mode-mcode");
  assert.equal(pkg.version, "0.1.0");
  assert.equal(pkg.private, false);
  assert.equal(pkg.type, "module");
  assert.equal(pkg.license, "SEE LICENSE IN LICENSE.md");
  assert.ok(pkg.description.includes("Preview"));
  assert.deepEqual(pkg.files, [
    ".minimax-plugin/plugin.json",
    ".pm-mode-package.json",
    "hooks",
    "scripts/install.mjs",
    "skills",
    "icon.png",
    "persona.md",
    "README.md",
    "LICENSE.md",
    "LICENSE-MIT",
    "LICENSE-CC-BY-NC-SA-4.0",
    "THIRD_PARTY_NOTICES.md",
  ]);
  assert.ok(!pkg.files.includes("pm-manifest.json"));
  assert.ok(!fs.existsSync(path.join(PKG_DIR, "pm-manifest.json")));
  assert.deepEqual(pkg.scripts, { test: "node --test test/*.test.mjs" });
  for (const key of ["exports", "dependencies", "devDependencies", "peerDependencies", "engines", "workspaces"]) {
    assert.ok(!(key in pkg), `must not declare ${key}`);
  }
  assert.equal(pkg.repository.directory, "packages/mcode");
  assert.equal(pkg.publishConfig.access, "public");
  assert.ok(fs.existsSync(path.join(PKG_DIR, ".minimax-plugin", "plugin.json")));
  assert.ok(fs.existsSync(path.join(PKG_DIR, "hooks", "hooks.json")));
  for (const pendingEntry of ["hooks/pm-hook.mjs", "scripts/install.mjs"]) {
    if (fs.existsSync(path.join(PKG_DIR, pendingEntry))) {
      assert.ok(fs.readFileSync(path.join(PKG_DIR, pendingEntry), "utf8").trim().length > 0);
    }
  }
});

test("MCode plugin.json and hooks.json follow the strict 0.7.4 schema", () => {
  const rootManifest = readJson(path.join(ROOT, "skills.manifest.json"));
  const plugin = readJson(path.join(PKG_DIR, ".minimax-plugin", "plugin.json"));
  const allowedKeys = new Set([
    "$schema",
    "schemaVersion",
    "name",
    "displayName",
    "version",
    "description",
    "author",
    "icon",
    "darkIcon",
    "category",
    "exampleQueries",
    "apps",
    "mcpServers",
    "skills",
    "hooks",
    "hostBindings",
    "agents",
  ]);
  for (const key of Object.keys(plugin)) assert.ok(allowedKeys.has(key), `disallowed plugin.json key: ${key}`);
  assert.ok(!("commands" in plugin));
  assert.equal(plugin.schemaVersion, 1);
  assert.equal(plugin.name, "pm-mode");
  assert.match(plugin.name, /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/);
  assert.ok(typeof plugin.displayName === "string" && plugin.displayName.length > 0);
  assert.equal(plugin.version, "0.1.0");
  assert.ok(typeof plugin.description === "string" && plugin.description.includes("Preview"));
  assert.equal(plugin.author, "Kevin Zhang (https://github.com/KevinZhangNothing)");
  assert.equal(plugin.icon, "icon.png");
  assert.match(plugin.icon, /^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(?:png|jpe?g|webp)$/);
  const categories = [
    "Office",
    "Studio",
    "Design & Sites",
    "Code",
    "Business",
    "Sales",
    "Productivity",
    "Science & Healthcare",
    "Education",
    "Other",
  ];
  assert.ok(categories.includes(plugin.category));
  assert.equal(plugin.category, "Productivity");
  assert.ok(Array.isArray(plugin.exampleQueries) && plugin.exampleQueries.length === 3);
  for (const q of plugin.exampleQueries) {
    assert.ok(typeof q === "string" && q.trim().length > 0 && /[\u4e00-\u9fff]/.test(q));
  }
  assert.deepEqual(plugin.apps, []);
  assert.deepEqual(plugin.mcpServers, []);
  assert.deepEqual(plugin.hooks, ["hooks/hooks.json"]);
  assert.ok(Array.isArray(plugin.skills) && plugin.skills.length === 24);
  const seen = new Set();
  const names = [];
  for (const skillPath of plugin.skills) {
    assert.match(skillPath, /^skills\/[A-Za-z0-9._-]+\/SKILL\.md$/);
    assert.ok(!seen.has(skillPath), `duplicate skill path: ${skillPath}`);
    seen.add(skillPath);
    names.push(skillPath.split("/")[1]);
  }
  assert.deepEqual([...names].sort(), [...rootManifest.userVisibleNames].sort());

  const hooksDoc = readJson(path.join(PKG_DIR, "hooks", "hooks.json"));
  assert.deepEqual(Object.keys(hooksDoc), ["hooks"]);
  assert.deepEqual(Object.keys(hooksDoc.hooks).sort(), ["SessionStart", "UserPromptSubmit"]);
  for (const event of Object.keys(hooksDoc.hooks)) {
    const groups = hooksDoc.hooks[event];
    assert.ok(Array.isArray(groups) && groups.length === 1);
    for (const group of groups) {
      assert.deepEqual(Object.keys(group), ["hooks"]);
      for (const handler of group.hooks) {
        assert.deepEqual(Object.keys(handler).sort(), ["command", "timeout", "type"]);
        assert.equal(handler.type, "command");
        assert.ok(Number.isInteger(handler.timeout) && handler.timeout >= 1 && handler.timeout <= 10);
        assert.ok(typeof handler.command === "string" && handler.command.includes("hooks/pm-hook.mjs"));
        for (const bannedKey of ["async", "args", "shell", "if", "matcher"]) {
          assert.ok(!(bannedKey in handler));
        }
      }
    }
  }
});

test("generated skills match the root 101-skill manifest and 24 user entries without pm-manifest.json", () => {
  assert.ok(!fs.existsSync(path.join(PKG_DIR, "pm-manifest.json")));
  const rootManifest = readJson(path.join(ROOT, "skills.manifest.json"));
  const plugin = readJson(path.join(PKG_DIR, ".minimax-plugin", "plugin.json"));
  const userSet = new Set(rootManifest.userVisibleNames);
  assert.equal(rootManifest.skills.length, 101);
  assert.equal(userSet.size, 24);
  assert.equal(rootManifest.skills.filter((s) => userSet.has(s.name)).length, 24);
  assert.equal(rootManifest.skills.filter((s) => !userSet.has(s.name)).length, 77);
  assert.deepEqual(
    plugin.skills.map((p) => p.split("/")[1]).sort(),
    [...rootManifest.userVisibleNames].sort()
  );

  const skillsDir = path.join(PKG_DIR, "skills");
  const dirs = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  assert.equal(dirs.length, 101);
  assert.deepEqual(dirs, rootManifest.skills.map((s) => s.name).sort());
  assert.equal(fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isFile()).length, 0);
  const rootByName = new Map(rootManifest.skills.map((s) => [s.name, s]));

  const mdLinkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g;
  for (const rel of walkFiles(skillsDir).filter((r) => r.endsWith(".md"))) {
    const abs = path.join(skillsDir, rel);
    const text = fs.readFileSync(abs, "utf8");
    for (const bad of BANNED) assert.ok(!text.includes(bad), `${rel} contains ${bad}`);
    for (const m of text.matchAll(mdLinkRe)) {
      const target = m[1];
      if (/^(https?:|#|mailto:)/.test(target)) continue;
      const pathPart = target.split("#")[0];
      if (!pathPart || /[<>*{}]/.test(pathPart)) continue;
      assert.ok(fs.existsSync(path.normalize(path.join(path.dirname(abs), pathPart))), `broken link in ${rel}: ${target}`);
    }
  }
  for (const dir of dirs) {
    const smd = path.join(skillsDir, dir, "SKILL.md");
    assert.ok(fs.existsSync(smd));
    const parsed = parseFrontmatter(fs.readFileSync(smd, "utf8"));
    assert.ok(parsed, `${dir} missing frontmatter`);
    assert.deepEqual(Object.keys(parsed.top).sort(), ["description", "license", "name"]);
    assert.deepEqual(Object.keys(parsed.metadata).sort(), ["license", "source", "tier"]);
    assert.equal(parsed.top.name, dir);
    assert.equal(parsed.top.license, "CC-BY-NC-SA-4.0");
    assert.equal(parsed.metadata.source, "deanpeters/Product-Manager-Skills");
    assert.equal(parsed.metadata.license, "CC-BY-NC-SA-4.0");
    assert.equal(parsed.metadata.tier, userSet.has(dir) ? "user-entry" : "internal-helper");
    const rootEntry = rootByName.get(dir);
    assert.ok(rootEntry, `missing root manifest entry for ${dir}`);
    assert.equal(parsed.top.description, rootEntry.description);
    assert.ok(typeof parsed.top.description === "string" && parsed.top.description.length >= 10);
    assert.ok(/[\u4e00-\u9fff]/.test(parsed.top.description));
    assert.ok(!("user-invocable" in parsed.top));
    assert.ok(parsed.body.trim().length > 300);
  }
});

test("MCode persona keeps {{SKILLS_ROOT}}, stays < 40000 chars; icon and marker files are valid", () => {
  const rootManifest = readJson(path.join(ROOT, "skills.manifest.json"));
  const persona = fs.readFileSync(path.join(PKG_DIR, "persona.md"), "utf8");
  assert.ok(persona.includes("你运行在 MiniMax Code 中"));
  assert.ok(persona.includes("{{SKILLS_ROOT}}"));
  assert.ok(persona.includes("宿主入口 /"));
  assert.ok(Array.from(persona).length < 40000);
  assert.ok(persona.includes("## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）"));
  for (const name of rootManifest.skills.map((s) => s.name)) assert.ok(persona.includes(`\`${name}\``));
  for (const bad of BANNED) assert.ok(!persona.includes(bad));

  const iconPath = path.join(PKG_DIR, "icon.png");
  assert.ok(fs.existsSync(iconPath));
  assert.ok(!fs.lstatSync(iconPath).isSymbolicLink());
  assert.ok(!fs.lstatSync(path.join(PKG_DIR, "icon.png")).isDirectory());
  const icon = fs.readFileSync(iconPath);
  assert.ok(icon.length > 8 && icon.subarray(0, 8).equals(PNG_MAGIC));
  assert.ok(icon.equals(fs.readFileSync(path.join(ROOT, "assets", "icon-180.png"))));

  const markerRaw = fs.readFileSync(path.join(PKG_DIR, ".pm-mode-package.json"), "utf8");
  assert.equal(markerRaw, '{"package":"pm-mode-mcode","version":"0.1.0","markerVersion":1}\n');
  assert.deepEqual(JSON.parse(markerRaw), { package: "pm-mode-mcode", version: "0.1.0", markerVersion: 1 });

  assert.ok(fs.readFileSync(path.join(PKG_DIR, "LICENSE-MIT")).equals(fs.readFileSync(path.join(ROOT, "LICENSE-MIT"))));
  assert.ok(
    fs.readFileSync(path.join(PKG_DIR, "LICENSE-CC-BY-NC-SA-4.0")).equals(fs.readFileSync(path.join(ROOT, "LICENSE")))
  );
  const licenseMd = fs.readFileSync(path.join(PKG_DIR, "LICENSE.md"), "utf8");
  assert.ok(licenseMd.includes("https://creativecommons.org/licenses/by-nc-sa/4.0/"));
  assert.ok(licenseMd.includes("deanpeters/Product-Manager-Skills"));
  assert.ok(licenseMd.includes("LICENSE-MIT"));
  assert.ok(licenseMd.includes("hooks/pm-hook.mjs"));
  assert.ok(licenseMd.includes("scripts/install.mjs"));
  const notices = fs.readFileSync(path.join(PKG_DIR, "THIRD_PARTY_NOTICES.md"), "utf8");
  assert.ok(notices.includes("https://creativecommons.org/licenses/by-nc-sa/4.0/"));
  assert.ok(notices.includes("deanpeters/Product-Manager-Skills"));
  assert.ok(notices.includes("MIT"));
  const readme = fs.readFileSync(path.join(PKG_DIR, "README.md"), "utf8");
  assert.ok(readme.length > 200);
  assert.ok(readme.includes("Preview"));
  assert.ok(readme.includes("scripts/install.mjs"));
});
