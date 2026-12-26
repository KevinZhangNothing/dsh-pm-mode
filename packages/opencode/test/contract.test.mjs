import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const ROOT = path.resolve(PKG_DIR, "..", "..");
const BANNED = ["DSH", "DeepSeek Harness", "dsh-pm-mode"];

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
  let inMetadata = false;
  for (const line of m[1].split("\n")) {
    if (line.startsWith("  ")) {
      const idx = line.indexOf(":", 2);
      metadata[line.slice(2, idx)] = scalar(line.slice(idx + 1));
      continue;
    }
    const idx = line.indexOf(":");
    const key = line.slice(0, idx);
    const rest = line.slice(idx + 1);
    if (key === "metadata") {
      inMetadata = true;
      continue;
    }
    inMetadata = false;
    top[key] = scalar(rest);
  }
  return { top, metadata, inMetadata, body: raw.slice(m[0].length) };
}

test("package.json declares the pm-mode-opencode plugin contract", () => {
  const pkg = readJson(path.join(PKG_DIR, "package.json"));
  assert.equal(pkg.name, "pm-mode-opencode");
  assert.equal(pkg.version, "0.1.0");
  assert.equal(pkg.private, false);
  assert.equal(pkg.type, "module");
  assert.equal(pkg.license, "SEE LICENSE IN LICENSE.md");
  assert.equal(pkg.main, "./src/index.mjs");
  assert.deepEqual(pkg.exports, { ".": "./src/index.mjs", "./package.json": "./package.json" });
  assert.deepEqual(pkg.files, [
    "src",
    "skills",
    "persona.md",
    "pm-manifest.json",
    "README.md",
    "LICENSE.md",
    "LICENSE-MIT",
    "LICENSE-CC-BY-NC-SA-4.0",
    "THIRD_PARTY_NOTICES.md",
  ]);
  assert.deepEqual(pkg.scripts, { test: "node --test test/*.test.mjs" });
  for (const key of ["dependencies", "devDependencies", "peerDependencies", "engines", "workspaces"]) {
    assert.ok(!(key in pkg), `must not declare ${key}`);
  }
  for (const lifecycle of ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack"]) {
    assert.ok(!(lifecycle in (pkg.scripts || {})), `must not declare lifecycle script ${lifecycle}`);
  }
  assert.equal(pkg.repository.directory, "packages/opencode");
  assert.equal(pkg.publishConfig.access, "public");
  for (const kw of ["opencode-plugin", "product-manager", "pm-mode", "skills", "prd", "roadmap"]) {
    assert.ok(pkg.keywords.includes(kw));
  }
  if (fs.existsSync(path.join(PKG_DIR, "src", "index.mjs"))) {
    assert.ok(fs.readFileSync(path.join(PKG_DIR, "src", "index.mjs"), "utf8").trim().length > 0);
  }
});

test("generated skills match the 101-skill manifest and 24 user entries", () => {
  const rootManifest = readJson(path.join(ROOT, "skills.manifest.json"));
  const pmManifest = readJson(path.join(PKG_DIR, "pm-manifest.json"));
  assert.equal(pmManifest.schemaVersion, 1);
  assert.equal(pmManifest.totalSkills, 101);
  assert.equal(pmManifest.userInvocableCount, 24);
  assert.equal(pmManifest.modelOnlyCount, 77);
  assert.deepEqual(pmManifest.userVisibleNames, rootManifest.userVisibleNames);
  assert.equal(pmManifest.skills.length, 101);
  assert.deepEqual(
    pmManifest.skills.map((s) => s.name),
    [...pmManifest.skills.map((s) => s.name)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  );
  assert.equal(pmManifest.skills.filter((s) => s.userInvocable).length, 24);
  for (const skill of pmManifest.skills) {
    const ref = rootManifest.skills.find((s) => s.name === skill.name);
    assert.ok(ref, `unknown skill ${skill.name}`);
    assert.equal(skill.description, ref.description);
    assert.equal(skill.userInvocable, ref.userInvocable);
    assert.equal(skill.tier, ref.tier);
  }

  const skillsDir = path.join(PKG_DIR, "skills");
  const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  assert.equal(dirs.length, 101);
  assert.deepEqual([...dirs].sort(), pmManifest.skills.map((s) => s.name));
  assert.equal(fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isFile()).length, 0);

  const userSet = new Set(pmManifest.userVisibleNames);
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
    assert.ok(typeof parsed.top.description === "string" && parsed.top.description.length >= 10);
    assert.ok(/[\u4e00-\u9fff]/.test(parsed.top.description));
    assert.ok(!("user-invocable" in parsed.top));
    assert.ok(parsed.body.trim().length > 300);
  }
});

test("persona, licenses and README satisfy the OpenCode package contract", () => {
  const rootManifest = readJson(path.join(ROOT, "skills.manifest.json"));
  const persona = fs.readFileSync(path.join(PKG_DIR, "persona.md"), "utf8");
  assert.ok(persona.trim().length > 1000);
  assert.ok(persona.includes("## 教练风格（Always Be Coaching）"));
  assert.ok(persona.includes("你运行在 OpenCode 中"));
  assert.ok(persona.includes("`pm_skill`"));
  assert.ok(persona.includes("## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）"));
  assert.ok(persona.includes("可用 /"));
  for (const name of rootManifest.skills.map((s) => s.name)) assert.ok(persona.includes(`\`${name}\``));
  for (const bad of BANNED) assert.ok(!persona.includes(bad));

  assert.ok(fs.readFileSync(path.join(PKG_DIR, "LICENSE-MIT")).equals(fs.readFileSync(path.join(ROOT, "LICENSE-MIT"))));
  assert.ok(
    fs.readFileSync(path.join(PKG_DIR, "LICENSE-CC-BY-NC-SA-4.0")).equals(fs.readFileSync(path.join(ROOT, "LICENSE")))
  );
  const licenseMd = fs.readFileSync(path.join(PKG_DIR, "LICENSE.md"), "utf8");
  assert.ok(licenseMd.includes("https://creativecommons.org/licenses/by-nc-sa/4.0/"));
  assert.ok(licenseMd.includes("deanpeters/Product-Manager-Skills"));
  assert.ok(licenseMd.includes("LICENSE-MIT"));
  assert.ok(licenseMd.includes("src/"));
  const notices = fs.readFileSync(path.join(PKG_DIR, "THIRD_PARTY_NOTICES.md"), "utf8");
  assert.ok(notices.includes("https://creativecommons.org/licenses/by-nc-sa/4.0/"));
  assert.ok(notices.includes("deanpeters/Product-Manager-Skills"));
  assert.ok(notices.includes("MIT"));
  const readme = fs.readFileSync(path.join(PKG_DIR, "README.md"), "utf8");
  assert.ok(readme.length > 200);
  assert.ok(readme.includes("pm-mode-opencode"));
});
