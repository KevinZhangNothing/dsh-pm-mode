#!/usr/bin/env node
/**
 * Offline, dependency-free validator for the multi-host PM Mode artifacts.
 * Uses only Node built-in modules. Exits 1 with all errors printed when any check fails.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { BANNED_SUBSTRINGS, TEXT_SCAN_EXTENSIONS } from "./build-hosts.mjs";

export { BANNED_SUBSTRINGS };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, "..");

const HOSTS = ["opencode", "pi", "mcode"];
const PACKAGE_NAMES = { opencode: "pm-mode-opencode", pi: "pm-mode-pi", mcode: "pm-mode-mcode" };
const TEXT_SCAN_EXTENSION_SET = new Set(TEXT_SCAN_EXTENSIONS);
const LIFECYCLE_SCRIPTS = new Set([
  "preinstall",
  "install",
  "postinstall",
  "preuninstall",
  "uninstall",
  "postuninstall",
  "prepublish",
  "prepublishOnly",
  "prepare",
  "prepack",
  "postpack",
  "preversion",
  "version",
  "postversion",
  "pretest",
  "posttest",
  "publish",
  "postpublish",
  "prestart",
  "poststart",
  "prerestart",
  "postrestart",
  "prestop",
  "poststop",
]);
const PACKAGE_FILES = {
  opencode: [
    "src",
    "skills",
    "persona.md",
    "pm-manifest.json",
    "README.md",
    "LICENSE.md",
    "LICENSE-MIT",
    "LICENSE-CC-BY-NC-SA-4.0",
    "THIRD_PARTY_NOTICES.md",
  ],
  pi: [
    "src",
    "skills",
    "persona.md",
    "pm-manifest.json",
    "README.md",
    "LICENSE.md",
    "LICENSE-MIT",
    "LICENSE-CC-BY-NC-SA-4.0",
    "THIRD_PARTY_NOTICES.md",
  ],
  mcode: [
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
  ],
};
const SOURCE_ENTRIES = {
  opencode: ["src/index.mjs"],
  pi: ["src/extension.ts"],
  mcode: ["hooks/pm-hook.mjs", "scripts/install.mjs"],
};
const HOST_MARKERS = {
  opencode: "你运行在 OpenCode 中",
  pi: "你运行在 Pi agent 中",
  mcode: "你运行在 MiniMax Code 中",
};

function readJson(absPath, errors, label) {
  try {
    return JSON.parse(fs.readFileSync(absPath, "utf8"));
  } catch (error) {
    errors.push(`${label}: cannot read/parse JSON: ${error.message}`);
    return null;
  }
}

function isSymlink(absPath) {
  try {
    return fs.lstatSync(absPath).isSymbolicLink();
  } catch {
    return false;
  }
}

function listDirs(absDir) {
  return fs
    .readdirSync(absDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

function walkAllFiles(absDir, relBase = "") {
  const files = [];
  const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const entry of entries) {
    const abs = path.join(absDir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      files.push({ abs, rel, symlink: true });
    } else if (entry.isDirectory()) {
      files.push(...walkAllFiles(abs, rel));
    } else if (entry.isFile()) {
      files.push({ abs, rel, symlink: false });
    }
  }
  return files;
}

function parseScalar(raw) {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      throw new Error(`invalid double-quoted scalar: ${value.slice(0, 80)}`);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function parseGeneratedFrontmatter(raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return { error: "missing generated YAML frontmatter delimiters" };
  const top = {};
  const metadata = {};
  const topKeys = [];
  const metadataKeys = [];
  let inMetadata = false;
  try {
    for (const line of m[1].split("\n")) {
      if (!line.trim()) continue;
      if (line.startsWith("  ")) {
        if (!inMetadata) throw new Error("indented metadata line outside metadata mapping");
        const idx = line.indexOf(":", 2);
        if (idx < 0) throw new Error(`invalid metadata line: ${line}`);
        const key = line.slice(2, idx).trim();
        metadata[key] = parseScalar(line.slice(idx + 1));
        metadataKeys.push(key);
        continue;
      }
      const idx = line.indexOf(":");
      if (idx < 0) throw new Error(`invalid frontmatter line: ${line}`);
      const key = line.slice(0, idx).trim();
      const rest = line.slice(idx + 1).trim();
      if (key === "metadata") {
        if (rest !== "") throw new Error("metadata must be a nested mapping");
        inMetadata = true;
      } else {
        inMetadata = false;
        top[key] = parseScalar(rest);
      }
      topKeys.push(key);
    }
  } catch (error) {
    return { error: error.message };
  }
  return { top, metadata, topKeys, metadataKeys, body: raw.slice(m[0].length) };
}

function parseRootManifest(root, errors) {
  const rootManifestPath = path.join(root, "skills.manifest.json");
  if (!fs.existsSync(rootManifestPath)) {
    errors.push("missing root skills.manifest.json");
    return null;
  }
  const manifest = readJson(rootManifestPath, errors, "skills.manifest.json");
  if (!manifest) return null;
  if (manifest.totalSkills !== 101 || manifest.userInvocableCount !== 24 || manifest.modelOnlyCount !== 77) {
    errors.push("root skills.manifest.json must declare 101 skills (24 user-invocable, 77 model-only)");
  }
  if (!Array.isArray(manifest.skills) || manifest.skills.length !== 101) {
    errors.push("root skills.manifest.json skills[] must contain 101 entries");
  }
  if (!Array.isArray(manifest.userVisibleNames) || manifest.userVisibleNames.length !== 24) {
    errors.push("root skills.manifest.json userVisibleNames must contain 24 names");
  }
  return manifest;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

// Deliberately does not hash skills/ or cordis.patch.yml: upstream syncs and
// DSH version updates may legitimately change them; their semantics are
// validated by scripts/validate.py and scripts/validate-dsh.mjs.
const ROOT_PACKAGE_GUARDRAILS = Object.freeze({
  name: "dsh-pm-mode",
  version: "0.1.0",
  license: "CC-BY-NC-SA-4.0",
  type: "module",
  private: false,
  engines: { node: ">=22.19.0", dsh: "^0.3.0-rc.4" },
  dsh: { bundle: { patch: "./cordis.patch.yml" } },
  exports: {
    "./package.json": "./package.json",
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg",
    "./skills/*": "./skills/*",
  },
  files: [
    "package.json",
    "cordis.patch.yml",
    "locale/zh.json",
    "locale/en.json",
    "icon.svg",
    "README.md",
    "README.en.md",
    "CHANGELOG.md",
    "LICENSE",
    "LICENSING.md",
    "THIRD_PARTY_NOTICES.md",
    "skills",
    "skills.manifest.json",
    "upstream.lock.json",
    "scripts/sync-skills.py",
    "scripts/curated_metadata.py",
    "scripts/validate.py",
    "scripts/validate-dsh.mjs",
  ],
  scripts: {
    sync: "python3 scripts/sync-skills.py",
    validate: "python3 scripts/validate.py",
    "build:hosts": "node scripts/build-hosts.mjs",
    "validate:hosts": "node scripts/validate-hosts.mjs",
    "test:hosts": "node --test tests/*.test.mjs packages/*/test/*.test.mjs",
    "pack:release": "node scripts/pack-release.mjs",
  },
});

function validateRootPackage(root, errors) {
  const pkgPath = path.join(root, "package.json");
  const pkg = readJson(pkgPath, errors, "root package.json");
  if (!pkg) return;
  const guard = ROOT_PACKAGE_GUARDRAILS;
  for (const scalarKey of ["name", "version", "license", "type", "private"]) {
    if (pkg[scalarKey] !== guard[scalarKey]) {
      errors.push(`root package.json ${scalarKey} must be ${JSON.stringify(guard[scalarKey])}, got ${JSON.stringify(pkg[scalarKey])}`);
    }
  }
  for (const objectKey of ["engines", "dsh", "exports", "scripts"]) {
    if (canonicalJson(pkg[objectKey]) !== canonicalJson(guard[objectKey])) {
      errors.push(`root package.json ${objectKey} must exactly equal baseline ${JSON.stringify(guard[objectKey])}`);
    }
  }
  if (JSON.stringify(pkg.files) !== JSON.stringify(guard.files)) {
    errors.push(`root package.json files must exactly equal baseline ${JSON.stringify(guard.files)}`);
  }
  for (const key of ["workspaces", "dependencies", "devDependencies", "peerDependencies"]) {
    if (key in pkg) errors.push(`root package.json must not define ${key}`);
  }
  const scripts = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
  for (const key of Object.keys(scripts)) {
    if (LIFECYCLE_SCRIPTS.has(key)) errors.push(`root package.json must not define lifecycle script: ${key}`);
  }

  const patchPath = path.join(root, "cordis.patch.yml");
  if (!fs.existsSync(patchPath)) {
    errors.push("cordis.patch.yml is missing");
  } else {
    const patchText = fs.readFileSync(patchPath, "utf8");
    if (!patchText.includes("preset-pm")) errors.push("cordis.patch.yml must still declare preset-pm");
    if (!patchText.includes("bundledSkillDir")) errors.push("cordis.patch.yml must still configure bundledSkillDir");
    if (!patchText.includes("resolve('dsh-pm-mode/package.json')")) {
      errors.push("cordis.patch.yml bundledSkillDir expression must keep resolve('dsh-pm-mode/package.json')");
    }
  }

  const skillsDir = path.join(root, "skills");
  if (!fs.existsSync(skillsDir)) {
    errors.push("root skills/ directory is missing");
  } else {
    const dirs = listDirs(skillsDir);
    if (dirs.length !== 101) errors.push(`root skills/ must contain exactly 101 directories, got ${dirs.length}`);
    const flatMd = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md"));
    if (flatMd.length > 0) errors.push(`root skills/ contains stray markdown files: ${flatMd.map((e) => e.name).join(", ")}`);
    for (const dir of dirs) {
      if (!fs.existsSync(path.join(skillsDir, dir, "SKILL.md"))) errors.push(`root skills/${dir}/SKILL.md is missing`);
    }
  }

  const rootMit = path.join(root, "LICENSE-MIT");
  if (!fs.existsSync(rootMit)) {
    errors.push("root LICENSE-MIT is missing");
  } else {
    const mitText = fs.readFileSync(rootMit, "utf8");
    for (const marker of ["MIT License", "Copyright (c) 2026 Kevin Zhang", "Permission is hereby granted, free of charge"]) {
      if (!mitText.includes(marker)) errors.push(`root LICENSE-MIT is missing marker: ${marker}`);
    }
  }
  const rootLicense = path.join(root, "LICENSE");
  if (!fs.existsSync(rootLicense)) {
    errors.push("root LICENSE is missing");
  } else if (!fs.readFileSync(rootLicense, "utf8").startsWith("Attribution-NonCommercial-ShareAlike 4.0 International")) {
    errors.push("root LICENSE must remain the CC BY-NC-SA 4.0 legal text");
  }
  const rootNoticesPath = path.join(root, "THIRD_PARTY_NOTICES.md");
  if (fs.existsSync(rootNoticesPath)) {
    const rootNotices = fs.readFileSync(rootNoticesPath, "utf8");
    if (!rootNotices.includes("基于上游")) {
      errors.push("root THIRD_PARTY_NOTICES.md must state that LICENSING.md is based on upstream with modifications");
    }
    if (
      rootNotices.includes("LICENSING.md](./LICENSING.md)（与上游") ||
      rootNotices.includes("LICENSING.md) 一致") ||
      rootNotices.includes("与上游 [LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md) 一致")
    ) {
      errors.push("root THIRD_PARTY_NOTICES.md still claims LICENSING.md is identical to upstream");
    }
    if (!rootNotices.includes("完整法律文本见本包根目录的 [LICENSE](./LICENSE)")) {
      errors.push("root THIRD_PARTY_NOTICES.md must keep the root LICENSE link sentence");
    }
  } else {
    errors.push("root THIRD_PARTY_NOTICES.md is missing");
  }

  const gitignorePath = path.join(root, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    errors.push("root .gitignore is missing");
  } else {
    const gitignore = fs.readFileSync(gitignorePath, "utf8");
    if (!gitignore.includes("!.gitignore")) {
      errors.push("root .gitignore must contain the !.gitignore negation rule");
    }
    for (const requiredRule of ["packages/*/skills/", "packages/*/persona.md", "packages/*/pm-manifest.json", "release/", "*.pyc"]) {
      if (!gitignore.includes(requiredRule)) errors.push(`root .gitignore is missing rule: ${requiredRule}`);
    }
    for (const line of gitignore.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
      const stripped = trimmed.replace(/^\//, "");
      if (stripped === "skills" || stripped === "skills/" || stripped.startsWith("skills/") || stripped === "**/skills/" || stripped === "skills/**") {
        errors.push(`root .gitignore must not ignore root skills/: ${trimmed}`);
      }
    }
  }
}

function validatePackageManifest(root, host, errors) {
  const pkgDir = path.join(root, "packages", host);
  const pkgPath = path.join(pkgDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    errors.push(`packages/${host}/package.json is missing`);
    return null;
  }
  const pkg = readJson(pkgPath, errors, `packages/${host}/package.json`);
  if (!pkg) return null;
  const label = `packages/${host}/package.json`;

  if (pkg.name !== PACKAGE_NAMES[host]) errors.push(`${label}: name must be ${PACKAGE_NAMES[host]}`);
  if (pkg.version !== "0.1.0") errors.push(`${label}: version must be 0.1.0`);
  if (pkg.private !== false) errors.push(`${label}: private must be false`);
  if (pkg.type !== "module") errors.push(`${label}: type must be module`);
  if (pkg.license !== "SEE LICENSE IN LICENSE.md") errors.push(`${label}: license must be SEE LICENSE IN LICENSE.md`);
  if (typeof pkg.description !== "string" || !pkg.description.trim()) errors.push(`${label}: description missing`);
  if (typeof pkg.author !== "string" || !pkg.author.includes("Kevin Zhang")) errors.push(`${label}: author missing`);
  if (pkg?.repository?.type !== "git" || typeof pkg?.repository?.url !== "string") errors.push(`${label}: repository missing`);
  if (pkg?.repository?.directory !== `packages/${host}`) errors.push(`${label}: repository.directory must be packages/${host}`);
  if (!pkg.homepage) errors.push(`${label}: homepage missing`);
  if (!pkg?.bugs?.url) errors.push(`${label}: bugs.url missing`);
  if (pkg?.publishConfig?.access !== "public") errors.push(`${label}: publishConfig.access must be public`);
  if ("engines" in pkg) errors.push(`${label}: must not define engines`);
  if ("dependencies" in pkg) errors.push(`${label}: must not define dependencies`);
  if ("devDependencies" in pkg) errors.push(`${label}: must not define devDependencies`);
  if ("workspaces" in pkg) errors.push(`${label}: must not define workspaces`);
  if (!Array.isArray(pkg.keywords) || pkg.keywords.length === 0) errors.push(`${label}: keywords missing`);

  const scripts = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : null;
  if (!scripts) {
    errors.push(`${label}: scripts missing`);
  } else {
    for (const key of Object.keys(scripts)) {
      if (LIFECYCLE_SCRIPTS.has(key)) errors.push(`${label}: must not define lifecycle script ${key}`);
    }
    if (JSON.stringify(scripts) !== JSON.stringify({ test: "node --test test/*.test.mjs" })) {
      errors.push(`${label}: scripts must be exactly {"test": "node --test test/*.test.mjs"}`);
    }
  }

  const files = Array.isArray(pkg.files) ? pkg.files : [];
  let expectedFiles = PACKAGE_FILES[host];
  let actualFiles = [...files];
  if (host === "mcode") {
    // "scripts" is equivalent to the explicit install script entry.
    actualFiles = files.map((f) => (f === "scripts" ? "scripts/install.mjs" : f));
  }
  if (JSON.stringify(actualFiles) !== JSON.stringify(expectedFiles)) {
    errors.push(`${label}: files must be exactly ${JSON.stringify(expectedFiles)}, got ${JSON.stringify(files)}`);
  }
  if (host !== "mcode" && !files.includes("pm-manifest.json")) {
    errors.push(`${label}: files must include pm-manifest.json for ${host}`);
  }

  if (host === "opencode") {
    if (pkg.main !== "./src/index.mjs") errors.push(`${label}: main must be ./src/index.mjs`);
    const expectedExports = { ".": "./src/index.mjs", "./package.json": "./package.json" };
    if (JSON.stringify(pkg.exports) !== JSON.stringify(expectedExports)) {
      errors.push(`${label}: exports must be ${JSON.stringify(expectedExports)}`);
    }
    if ("peerDependencies" in pkg) errors.push(`${label}: must not define peerDependencies`);
    for (const kw of ["opencode-plugin", "product-manager", "pm-mode", "skills", "prd", "roadmap"]) {
      if (!Array.isArray(pkg.keywords) || !pkg.keywords.includes(kw)) errors.push(`${label}: keywords missing ${kw}`);
    }
  } else if (host === "pi") {
    if ("exports" in pkg) errors.push(`${label}: must not define exports`);
    if ("main" in pkg) errors.push(`${label}: must not define main`);
    if (!Array.isArray(pkg.keywords) || !pkg.keywords.includes("pi-package")) errors.push(`${label}: keywords must include pi-package`);
    const expectedPi = { extensions: ["./src/extension.ts"], skills: [], prompts: [] };
    if (JSON.stringify(pkg.pi) !== JSON.stringify(expectedPi)) {
      errors.push(`${label}: pi must be ${JSON.stringify(expectedPi)}, got ${JSON.stringify(pkg.pi)}`);
    }
    const expectedPeers = { "@earendil-works/pi-coding-agent": "*", typebox: "*" };
    if (JSON.stringify(pkg.peerDependencies) !== JSON.stringify(expectedPeers)) {
      errors.push(`${label}: peerDependencies must be ${JSON.stringify(expectedPeers)}`);
    }
  } else if (host === "mcode") {
    if (!String(pkg.description).includes("Preview")) errors.push(`${label}: description must mention Preview`);
    if ("exports" in pkg) errors.push(`${label}: must not define exports`);
    if ("peerDependencies" in pkg) errors.push(`${label}: must not define peerDependencies`);
  }

  for (const srcRel of SOURCE_ENTRIES[host]) {
    const abs = path.join(pkgDir, srcRel);
    let st = null;
    try {
      st = fs.lstatSync(abs);
    } catch {
      st = null;
    }
    if (!st) {
      // Pending implementation entries are allowed in this phase.
      continue;
    }
    if (st.isSymbolicLink()) {
      errors.push(`packages/${host}/${srcRel} must not be a symlink`);
    } else if (!st.isFile()) {
      errors.push(`packages/${host}/${srcRel} must be a regular file`);
    } else if (fs.readFileSync(abs, "utf8").trim().length === 0) {
      errors.push(`packages/${host}/${srcRel} exists but is empty`);
    }
  }

  // Every non-dot files entry must exist on disk unless it is only backed by a pending source entry.
  for (const entry of files) {
    if (typeof entry !== "string" || entry.startsWith(".")) continue;
    const normalized = entry.replace(/^\.\//, "").replace(/\/+$/, "");
    const abs = path.join(pkgDir, normalized);
    if (fs.existsSync(abs)) continue;
    const pendingBases = SOURCE_ENTRIES[host].filter((s) => s === normalized || s.startsWith(`${normalized}/`));
    if (pendingBases.length > 0) {
      const allMissing = pendingBases.every((s) => !fs.existsSync(path.join(pkgDir, s)));
      if (allMissing) continue;
      errors.push(`packages/${host}/${entry}: parent path exists in files list but directory is missing`);
      continue;
    }
    errors.push(`packages/${host}/${entry}: listed in package.json files but missing on disk`);
  }
  return pkg;
}

function validateSkills(root, host, rootManifest, errors) {
  const pkgDir = path.join(root, "packages", host);
  const skillsDir = path.join(pkgDir, "skills");
  const relPrefix = `packages/${host}/skills`;
  if (!fs.existsSync(skillsDir)) {
    errors.push(`${relPrefix}/ is missing (run node scripts/build-hosts.mjs)`);
    return;
  }
  if (isSymlink(skillsDir)) {
    errors.push(`${relPrefix}/ must not be a symlink`);
    return;
  }
  const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  const rootFiles = entries.filter((e) => e.isFile());
  if (rootFiles.length > 0) {
    errors.push(`${relPrefix}/ must not contain flat files: ${rootFiles.map((e) => e.name).join(", ")}`);
  }
  const dirs = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const expectedNames = rootManifest ? rootManifest.skills.map((s) => s.name).sort() : [];
  if (dirs.length !== 101) errors.push(`${relPrefix}/ must contain exactly 101 skill directories, got ${dirs.length}`);
  if (expectedNames.length > 0 && JSON.stringify(dirs) !== JSON.stringify(expectedNames)) {
    errors.push(`${relPrefix}/ directory names differ from root skills.manifest.json`);
  }
  const userSet = new Set(rootManifest?.userVisibleNames || []);
  const rootByName = new Map((rootManifest?.skills || []).map((s) => [s.name, s]));

  const allFiles = walkAllFiles(skillsDir);
  for (const f of allFiles) {
    if (f.symlink) {
      errors.push(`${relPrefix}/${f.rel} is a symlink`);
      continue;
    }
    const base = path.basename(f.rel);
    if (base === ".DS_Store" || base.endsWith(".pyc") || f.rel.split("/").includes("__pycache__")) {
      errors.push(`${relPrefix}/${f.rel} is a forbidden artifact`);
    }
  }

  const mdLinkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g;
  for (const dir of dirs) {
    const skillDir = path.join(skillsDir, dir);
    const smdPath = path.join(skillDir, "SKILL.md");
    if (!fs.existsSync(smdPath)) {
      errors.push(`${relPrefix}/${dir}/SKILL.md is missing`);
      continue;
    }
    const raw = fs.readFileSync(smdPath, "utf8");
    const parsed = parseGeneratedFrontmatter(raw);
    if (parsed.error) {
      errors.push(`${relPrefix}/${dir}/SKILL.md: ${parsed.error}`);
    } else {
      const expectedTier = userSet.has(dir) ? "user-entry" : "internal-helper";
      if (JSON.stringify(parsed.topKeys) !== JSON.stringify(["name", "description", "license", "metadata"])) {
        errors.push(`${relPrefix}/${dir}/SKILL.md: frontmatter keys must be name, description, license, metadata (got ${parsed.topKeys.join(", ")})`);
      }
      if (JSON.stringify(parsed.metadataKeys) !== JSON.stringify(["source", "license", "tier"])) {
        errors.push(`${relPrefix}/${dir}/SKILL.md: metadata keys must be source, license, tier (got ${parsed.metadataKeys.join(", ")})`);
      }
      if (parsed.top.name !== dir) errors.push(`${relPrefix}/${dir}/SKILL.md: frontmatter name must equal directory name`);
      const desc = parsed.top.description;
      if (typeof desc !== "string" || desc.length < 10 || desc.length > 1024) {
        errors.push(`${relPrefix}/${dir}/SKILL.md: description length must be within 10..1024`);
      }
      if (typeof desc !== "string" || !/[\u4e00-\u9fff]/.test(desc)) {
        errors.push(`${relPrefix}/${dir}/SKILL.md: description must contain Chinese`);
      }
      if (parsed.top.license !== "CC-BY-NC-SA-4.0") errors.push(`${relPrefix}/${dir}/SKILL.md: license must be CC-BY-NC-SA-4.0`);
      for (const [k, v] of Object.entries(parsed.metadata)) {
        if (typeof v !== "string") errors.push(`${relPrefix}/${dir}/SKILL.md: metadata.${k} must be a string`);
      }
      if (parsed.metadata.source !== "deanpeters/Product-Manager-Skills") {
        errors.push(`${relPrefix}/${dir}/SKILL.md: metadata.source mismatch`);
      }
      if (parsed.metadata.license !== "CC-BY-NC-SA-4.0") errors.push(`${relPrefix}/${dir}/SKILL.md: metadata.license mismatch`);
      if (parsed.metadata.tier !== expectedTier) {
        errors.push(`${relPrefix}/${dir}/SKILL.md: metadata.tier must be ${expectedTier}`);
      }
      if (/^\s*user-invocable\s*:/m.test(raw.match(/^---\n[\s\S]*?\n---\n/)?.[0] || "")) {
        errors.push(`${relPrefix}/${dir}/SKILL.md: frontmatter must not contain user-invocable`);
      }
      const rootEntry = rootByName.get(dir);
      if (rootEntry && desc !== rootEntry.description) {
        errors.push(`${relPrefix}/${dir}/SKILL.md: description differs from skills.manifest.json`);
      }
      if (parsed.body.trim().length <= 300) errors.push(`${relPrefix}/${dir}/SKILL.md: body unexpectedly short`);
    }
  }

  for (const f of allFiles) {
    const isMarkdown = f.rel.endsWith(".md");
    const ext = path.extname(f.rel).toLowerCase();
    if (!isMarkdown && !TEXT_SCAN_EXTENSION_SET.has(ext)) continue;
    const text = fs.readFileSync(f.abs, "utf8");
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      for (const needle of BANNED_SUBSTRINGS) {
        if (lines[i].includes(needle)) {
          errors.push(`${relPrefix}/${f.rel}:${i + 1} contains forbidden substring ${JSON.stringify(needle)}`);
        }
      }
      if (isMarkdown && lines[i].includes("本预设")) {
        errors.push(`${relPrefix}/${f.rel}:${i + 1} contains residual "本预设" reference`);
      }
    }
    if (!isMarkdown) continue;
    for (const m of text.matchAll(mdLinkRe)) {
      const target = m[1];
      if (target.startsWith("http://") || target.startsWith("https://") || target.startsWith("#") || target.startsWith("mailto:")) {
        continue;
      }
      const pathPart = target.split("#")[0];
      if (!pathPart || /[<>*{}]/.test(pathPart)) continue;
      const resolved = path.normalize(path.join(path.dirname(f.abs), pathPart));
      if (!fs.existsSync(resolved)) {
        errors.push(`${relPrefix}/${f.rel}: broken relative markdown link: ${target}`);
      }
    }
  }
}

function validatePmManifest(root, host, rootManifest, errors) {
  const pkgDir = path.join(root, "packages", host);
  const manifestPath = path.join(pkgDir, "pm-manifest.json");
  const label = `packages/${host}/pm-manifest.json`;
  if (host === "mcode") {
    if (isSymlink(manifestPath) || fs.existsSync(manifestPath)) {
      errors.push(`${label} must not exist for mcode (MCode does not generate or pack pm-manifest.json)`);
    }
    if (!rootManifest) {
      errors.push(`${label}: root skills.manifest.json is required to validate MCode skills without pm-manifest.json`);
      return;
    }
    const visible = new Set(rootManifest.userVisibleNames || []);
    const expectedSkills = [...(rootManifest.skills || [])]
      .map((s) => ({
        name: s.name,
        description: s.description,
        userInvocable: visible.has(s.name),
        tier: visible.has(s.name) ? "user-entry" : "internal-helper",
      }))
      .sort((a, b) => {
        if (a.name < b.name) return -1;
        if (a.name > b.name) return 1;
        return 0;
      });
    const userCount = expectedSkills.filter((s) => s.userInvocable).length;
    if (expectedSkills.length !== 101 || visible.size !== 24 || userCount !== 24 || expectedSkills.length - userCount !== 77) {
      errors.push(`${label}: root skills.manifest.json userVisibleNames/skills must yield 101 skills (24 user-entry, 77 internal-helper)`);
    }
    const skillsDir = path.join(pkgDir, "skills");
    if (fs.existsSync(skillsDir)) {
      const actualDirs = fs
        .readdirSync(skillsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort();
      if (JSON.stringify(actualDirs) !== JSON.stringify(expectedSkills.map((s) => s.name))) {
        errors.push(`${label}: MCode skills directories differ from root skills.manifest.json`);
      }
      for (const expectedSkill of expectedSkills) {
        const skillMdPath = path.join(skillsDir, expectedSkill.name, "SKILL.md");
        if (!fs.existsSync(skillMdPath)) continue;
        const parsed = parseGeneratedFrontmatter(fs.readFileSync(skillMdPath, "utf8"));
        if (parsed.error) continue;
        if (parsed.top.description !== expectedSkill.description) {
          errors.push(`${label}: MCode skill ${expectedSkill.name} description differs from root skills.manifest.json`);
        }
        if (parsed.metadata.tier !== expectedSkill.tier) {
          errors.push(`${label}: MCode skill ${expectedSkill.name} tier differs from root skills.manifest.json (userInvocable derived from userVisibleNames)`);
        }
      }
    } else {
      errors.push(`${label}: packages/mcode/skills is missing`);
    }
    return;
  }
  if (!fs.existsSync(manifestPath)) {
    errors.push(`${label} is missing`);
    return;
  }
  if (isSymlink(manifestPath)) errors.push(`${label} must not be a symlink`);
  const pm = readJson(manifestPath, errors, label);
  if (!pm) return;
  if (pm.schemaVersion !== 1) errors.push(`${label}: schemaVersion must be 1`);
  if (pm.totalSkills !== 101) errors.push(`${label}: totalSkills must be 101`);
  if (pm.userInvocableCount !== 24) errors.push(`${label}: userInvocableCount must be 24`);
  if (pm.modelOnlyCount !== 77) errors.push(`${label}: modelOnlyCount must be 77`);
  if (!Array.isArray(pm.userVisibleNames) || pm.userVisibleNames.length !== 24) {
    errors.push(`${label}: userVisibleNames must contain 24 names`);
  }
  if (rootManifest && JSON.stringify(pm.userVisibleNames) !== JSON.stringify(rootManifest.userVisibleNames)) {
    errors.push(`${label}: userVisibleNames must match root skills.manifest.json order and names`);
  }
  if (!Array.isArray(pm.skills) || pm.skills.length !== 101) {
    errors.push(`${label}: skills must contain 101 entries`);
    return;
  }
  const names = pm.skills.map((s) => s.name);
  const sorted = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (JSON.stringify(names) !== JSON.stringify(sorted)) errors.push(`${label}: skills must be sorted by name`);
  if (new Set(names).size !== 101) errors.push(`${label}: skills contains duplicate names`);
  const userVisibleSet = new Set(pm.userVisibleNames);
  const rootByName = new Map((rootManifest?.skills || []).map((s) => [s.name, s]));
  let userCount = 0;
  for (const s of pm.skills) {
    if (!s || typeof s !== "object") {
      errors.push(`${label}: skills contains a non-object entry`);
      continue;
    }
    const keys = Object.keys(s).sort();
    if (JSON.stringify(keys) !== JSON.stringify(["description", "name", "tier", "userInvocable"])) {
      errors.push(`${label}: skill ${s.name} keys must be name, description, userInvocable, tier`);
    }
    if (typeof s.name !== "string" || typeof s.description !== "string") {
      errors.push(`${label}: skill entry has invalid name/description`);
      continue;
    }
    if (typeof s.userInvocable !== "boolean") errors.push(`${label}: skill ${s.name} userInvocable must be boolean`);
    const expectedUser = userVisibleSet.has(s.name);
    if (s.userInvocable !== expectedUser) errors.push(`${label}: skill ${s.name} userInvocable inconsistent with userVisibleNames`);
    const expectedTier = expectedUser ? "user-entry" : "internal-helper";
    if (s.tier !== expectedTier) errors.push(`${label}: skill ${s.name} tier must be ${expectedTier}`);
    if (s.userInvocable) userCount += 1;
    const ref = rootByName.get(s.name);
    if (ref) {
      if (s.description !== ref.description) errors.push(`${label}: skill ${s.name} description differs from root manifest`);
      if (s.userInvocable !== ref.userInvocable) errors.push(`${label}: skill ${s.name} userInvocable differs from root manifest`);
      if (s.tier !== ref.tier) errors.push(`${label}: skill ${s.name} tier differs from root manifest`);
    } else {
      errors.push(`${label}: unknown skill ${s.name}`);
    }
  }
  if (userCount !== 24) errors.push(`${label}: expected 24 userInvocable skills, got ${userCount}`);
}

function validatePersona(root, host, rootManifest, errors) {
  const pkgDir = path.join(root, "packages", host);
  const personaPath = path.join(pkgDir, "persona.md");
  const label = `packages/${host}/persona.md`;
  if (!fs.existsSync(personaPath)) {
    errors.push(`${label} is missing`);
    return;
  }
  if (isSymlink(personaPath)) errors.push(`${label} must not be a symlink`);
  const persona = fs.readFileSync(personaPath, "utf8");
  if (!persona.trim()) {
    errors.push(`${label} is empty`);
    return;
  }

  const corePath = path.join(root, "src", "persona", "core.md");
  const overlayPath = path.join(root, "src", "persona", "hosts", `${host}.md`);
  for (const [srcLabel, srcPath] of [
    ["core", corePath],
    ["overlay", overlayPath],
  ]) {
    if (!fs.existsSync(srcPath)) {
      errors.push(`missing src/persona source for ${host}: ${srcLabel}`);
      continue;
    }
    const srcText = fs.readFileSync(srcPath, "utf8");
    for (const line of srcText.split(/\r?\n/)) {
      if (/^#{1,2}\s+/.test(line) && !persona.includes(line.trim())) {
        errors.push(`${label}: missing ${srcLabel} heading from source: ${line.trim()}`);
      }
    }
  }
  if (!persona.includes(HOST_MARKERS[host])) {
    errors.push(`${label}: missing host identity marker for ${host}`);
  }
  for (const heading of [
    "## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）",
    "### 24 个用户入口",
    "### 77 个后台方法（由模型按需加载，不向用户推荐斜杠命令）",
  ]) {
    if (!persona.includes(heading)) errors.push(`${label}: missing index heading ${heading}`);
  }
  for (const name of rootManifest?.skills?.map((s) => s.name) || []) {
    if (!persona.includes(`\`${name}\``)) errors.push(`${label}: missing skill ID in index: ${name}`);
  }
  const lines = persona.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const needle of BANNED_SUBSTRINGS) {
      if (lines[i].includes(needle)) errors.push(`${label}:${i + 1} contains forbidden substring ${JSON.stringify(needle)}`);
    }
    if (lines[i].includes("本预设")) errors.push(`${label}:${i + 1} contains residual "本预设" reference`);
  }
  if (host === "mcode") {
    if (!persona.includes("{{SKILLS_ROOT}}")) errors.push(`${label}: must contain the {{SKILLS_ROOT}} placeholder`);
    const chars = Array.from(persona).length;
    if (chars >= 40000) errors.push(`${label}: must be < 40000 characters, got ${chars}`);
    if (!persona.includes("宿主入口 /")) errors.push(`${label}: missing MCode slash hint 宿主入口 /<name>`);
  } else {
    if (!persona.includes("可用 /")) errors.push(`${label}: missing slash hint 可用 /<name>`);
    if (!persona.includes("`pm_skill`")) errors.push(`${label}: must map skill loading to pm_skill`);
  }
}

function validateLicenses(root, host, upstreamLock, errors) {
  const pkgDir = path.join(root, "packages", host);
  const prefix = `packages/${host}`;
  const rootMit = path.join(root, "LICENSE-MIT");
  const rootCc = path.join(root, "LICENSE");
  const checks = [
    ["LICENSE-MIT", rootMit],
    ["LICENSE-CC-BY-NC-SA-4.0", rootCc],
  ];
  for (const [name, rootSource] of checks) {
    const abs = path.join(pkgDir, name);
    if (!fs.existsSync(abs)) {
      errors.push(`${prefix}/${name} is missing`);
      continue;
    }
    if (isSymlink(abs)) errors.push(`${prefix}/${name} must not be a symlink`);
    if (fs.existsSync(rootSource)) {
      const a = fs.readFileSync(abs);
      const b = fs.readFileSync(rootSource);
      if (!a.equals(b)) errors.push(`${prefix}/${name} must be byte-identical to root ${path.basename(rootSource)}`);
    }
  }
  const mitPath = path.join(pkgDir, "LICENSE-MIT");
  if (fs.existsSync(mitPath)) {
    const mit = fs.readFileSync(mitPath, "utf8");
    if (!mit.includes("MIT License") || !mit.includes("Permission is hereby granted")) {
      errors.push(`${prefix}/LICENSE-MIT lacks MIT license markers`);
    }
  }

  const ccUrl = "https://creativecommons.org/licenses/by-nc-sa/4.0/";
  const licenseMdPath = path.join(pkgDir, "LICENSE.md");
  if (!fs.existsSync(licenseMdPath)) {
    errors.push(`${prefix}/LICENSE.md is missing`);
  } else {
    const text = fs.readFileSync(licenseMdPath, "utf8");
    for (const marker of [ccUrl, "deanpeters/Product-Manager-Skills", "CC BY-NC-SA 4.0", "LICENSE-MIT", "MIT", "非商业"]) {
      if (!text.includes(marker)) errors.push(`${prefix}/LICENSE.md missing marker: ${marker}`);
    }
    if (upstreamLock?.upstreamCommit && !text.includes(upstreamLock.upstreamCommit)) {
      errors.push(`${prefix}/LICENSE.md must mention upstream commit ${upstreamLock.upstreamCommit}`);
    }
  }
  const noticesPath = path.join(pkgDir, "THIRD_PARTY_NOTICES.md");
  if (!fs.existsSync(noticesPath)) {
    errors.push(`${prefix}/THIRD_PARTY_NOTICES.md is missing`);
  } else {
    const text = fs.readFileSync(noticesPath, "utf8");
    for (const marker of [ccUrl, "deanpeters/Product-Manager-Skills", "CC BY-NC-SA 4.0", "LICENSE-MIT", "MIT"]) {
      if (!text.includes(marker)) errors.push(`${prefix}/THIRD_PARTY_NOTICES.md missing marker: ${marker}`);
    }
  }
  const readmePath = path.join(pkgDir, "README.md");
  if (!fs.existsSync(readmePath)) {
    errors.push(`${prefix}/README.md is missing`);
  } else if (fs.readFileSync(readmePath, "utf8").trim().length < 200) {
    errors.push(`${prefix}/README.md is unexpectedly short`);
  }
}

function fileCoveredByPackageFiles(relPath, filesList) {
  const normalized = relPath.replace(/^\.\//, "").replace(/\\/g, "/");
  for (const entry of filesList || []) {
    if (typeof entry !== "string") continue;
    const covered = entry.replace(/^\.\//, "").replace(/\/+$/, "");
    if (normalized === covered || normalized.startsWith(`${covered}/`)) return true;
  }
  return false;
}

function validatePackageDocLinks(root, host, errors) {
  const pkgDir = path.join(root, "packages", host);
  const pkgJsonPath = path.join(pkgDir, "package.json");
  if (!fs.existsSync(pkgJsonPath)) return;
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
  } catch {
    return;
  }
  const filesList = Array.isArray(pkg.files) ? pkg.files : [];
  const prefix = `packages/${host}`;
  const mdLinkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g;
  for (const doc of ["LICENSE.md", "THIRD_PARTY_NOTICES.md", "README.md"]) {
    const docPath = path.join(pkgDir, doc);
    if (!fs.existsSync(docPath)) continue;
    const text = fs.readFileSync(docPath, "utf8");
    for (const m of text.matchAll(mdLinkRe)) {
      const target = m[1];
      if (/^(https?:|#|mailto:)/i.test(target)) continue;
      const pathPart = target.split("#")[0];
      if (!pathPart) continue;
      const resolved = path.resolve(pkgDir, pathPart);
      const rel = path.relative(pkgDir, resolved);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        errors.push(`${prefix}/${doc}: relative link escapes package directory: ${target}`);
        continue;
      }
      if (!fs.existsSync(resolved)) {
        errors.push(`${prefix}/${doc}: broken relative markdown link: ${target}`);
        continue;
      }
      if (fs.statSync(resolved).isFile() && !fileCoveredByPackageFiles(rel, filesList)) {
        errors.push(`${prefix}/${doc}: linked file is not covered by package.json files: ${target}`);
      }
    }
    if (text.includes("本预设")) errors.push(`${prefix}/${doc}: contains residual "本预设" reference`);
  }
  const noticesPath = path.join(pkgDir, "THIRD_PARTY_NOTICES.md");
  if (fs.existsSync(noticesPath)) {
    const notices = fs.readFileSync(noticesPath, "utf8");
    if (/\]\(\.\/LICENSE(?:#[^)]*)?\)/.test(notices)) {
      errors.push(`${prefix}/THIRD_PARTY_NOTICES.md: residual ./LICENSE link`);
    }
    if (/\]\(\.\/LICENSING\.md(?:#[^)]*)?\)/.test(notices) || notices.includes("./LICENSING.md")) {
      errors.push(`${prefix}/THIRD_PARTY_NOTICES.md: residual ./LICENSING.md reference`);
    }
  }
}

function validateMCodeArtifacts(root, rootManifest, errors) {
  const pkgDir = path.join(root, "packages", "mcode");
  const pluginPath = path.join(pkgDir, ".minimax-plugin", "plugin.json");
  if (!fs.existsSync(pluginPath)) {
    errors.push("packages/mcode/.minimax-plugin/plugin.json is missing");
  } else {
    const plugin = readJson(pluginPath, errors, "packages/mcode/.minimax-plugin/plugin.json");
    if (plugin) {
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
      for (const key of Object.keys(plugin)) {
        if (!allowedKeys.has(key)) errors.push(`MCode plugin.json has disallowed key: ${key}`);
      }
      if ("commands" in plugin) errors.push("MCode plugin.json must not define commands");
      const required = [
        "schemaVersion",
        "name",
        "displayName",
        "version",
        "description",
        "author",
        "icon",
        "category",
        "exampleQueries",
        "apps",
        "mcpServers",
        "skills",
        "hooks",
      ];
      for (const key of required) {
        if (!(key in plugin)) errors.push(`MCode plugin.json missing required key: ${key}`);
      }
      if (plugin.schemaVersion !== 1) errors.push("MCode plugin.json schemaVersion must be 1");
      if (!/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(String(plugin.name))) {
        errors.push(`MCode plugin.json name fails schema regex: ${plugin.name}`);
      }
      if (plugin.name !== "pm-mode") errors.push("MCode plugin.json name must be pm-mode");
      if (typeof plugin.displayName !== "string" || !plugin.displayName.trim()) errors.push("MCode plugin.json displayName missing");
      if (!/^\d+\.\d+\.\d+(?:[-+].*)?$/.test(String(plugin.version))) errors.push("MCode plugin.json version must be semver");
      if (plugin.version !== "0.1.0") errors.push("MCode plugin.json version must be 0.1.0");
      if (typeof plugin.description !== "string" || !plugin.description.trim()) errors.push("MCode plugin.json description missing");
      if (typeof plugin.author !== "string" || !plugin.author.trim()) errors.push("MCode plugin.json author missing");
      if (!/^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(?:png|jpe?g|webp)$/.test(String(plugin.icon))) {
        errors.push(`MCode plugin.json icon fails schema regex: ${plugin.icon}`);
      }
      if (plugin.icon !== "icon.png") errors.push("MCode plugin.json icon must be icon.png");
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
      if (!categories.includes(plugin.category)) errors.push(`MCode plugin.json category not in whitelist: ${plugin.category}`);
      if (!Array.isArray(plugin.exampleQueries) || plugin.exampleQueries.length !== 3) {
        errors.push("MCode plugin.json exampleQueries must contain exactly 3 items");
      } else if (!plugin.exampleQueries.every((q) => typeof q === "string" && q.trim().length > 0 && /[\u4e00-\u9fff]/.test(q))) {
        errors.push("MCode plugin.json exampleQueries must be non-empty Chinese strings");
      }
      if (!Array.isArray(plugin.apps) || plugin.apps.length !== 0) errors.push("MCode plugin.json apps must be []");
      if (!Array.isArray(plugin.mcpServers) || plugin.mcpServers.length !== 0) errors.push("MCode plugin.json mcpServers must be []");
      if (JSON.stringify(plugin.hooks) !== JSON.stringify(["hooks/hooks.json"])) {
        errors.push('MCode plugin.json hooks must be ["hooks/hooks.json"]');
      }
      if (!Array.isArray(plugin.skills) || plugin.skills.length !== 24) {
        errors.push("MCode plugin.json skills must contain exactly 24 paths");
      } else {
        const seen = new Set();
        const names = [];
        for (const skillPath of plugin.skills) {
          if (typeof skillPath !== "string" || !/^skills\/[A-Za-z0-9._-]+\/SKILL\.md$/.test(skillPath)) {
            errors.push(`MCode plugin.json skills path invalid: ${JSON.stringify(skillPath)}`);
            continue;
          }
          if (seen.has(skillPath)) errors.push(`MCode plugin.json skills has duplicate path: ${skillPath}`);
          seen.add(skillPath);
          names.push(skillPath.split("/")[1]);
        }
        const expected = rootManifest?.userVisibleNames || [];
        if (JSON.stringify([...names].sort()) !== JSON.stringify([...expected].sort())) {
          errors.push("MCode plugin.json skills set must equal skills.manifest.json userVisibleNames");
        }
      }
    }
  }

  const hooksPath = path.join(pkgDir, "hooks", "hooks.json");
  if (!fs.existsSync(hooksPath)) {
    errors.push("packages/mcode/hooks/hooks.json is missing");
  } else {
    const hooksDoc = readJson(hooksPath, errors, "packages/mcode/hooks/hooks.json");
    if (hooksDoc) {
      if (JSON.stringify(Object.keys(hooksDoc)) !== JSON.stringify(["hooks"])) {
        errors.push("MCode hooks.json top-level must only contain hooks");
      }
      const hooksObj = hooksDoc.hooks;
      if (!hooksObj || typeof hooksObj !== "object" || Array.isArray(hooksObj)) {
        errors.push("MCode hooks.json hooks must be an object");
      } else {
        const allowedEvents = new Set(["SessionStart", "SessionEnd", "UserPromptSubmit"]);
        for (const event of Object.keys(hooksObj)) {
          if (!allowedEvents.has(event)) errors.push(`MCode hooks.json event not allowed: ${event}`);
        }
        for (const event of ["SessionStart", "UserPromptSubmit"]) {
          if (!(event in hooksObj)) errors.push(`MCode hooks.json missing declared event: ${event}`);
        }
        for (const [event, groups] of Object.entries(hooksObj)) {
          if (!Array.isArray(groups) || groups.length === 0) {
            errors.push(`MCode hooks.json ${event} must be a non-empty array`);
            continue;
          }
          for (const group of groups) {
            if (!group || typeof group !== "object" || Array.isArray(group)) {
              errors.push(`MCode hooks.json ${event} group must be an object`);
              continue;
            }
            for (const key of Object.keys(group)) {
              if (key !== "hooks") errors.push(`MCode hooks.json ${event} group has disallowed key: ${key}`);
            }
            if (!Array.isArray(group.hooks) || group.hooks.length === 0) {
              errors.push(`MCode hooks.json ${event} group.hooks must be non-empty`);
              continue;
            }
            for (const handler of group.hooks) {
              if (!handler || typeof handler !== "object" || Array.isArray(handler)) {
                errors.push(`MCode hooks.json ${event} handler must be an object`);
                continue;
              }
              for (const key of Object.keys(handler)) {
                if (!["type", "command", "timeout"].includes(key)) {
                  errors.push(`MCode hooks.json ${event} handler has disallowed key: ${key}`);
                }
              }
              if (handler.type !== "command") errors.push(`MCode hooks.json ${event} handler type must be command`);
              if (!Number.isInteger(handler.timeout) || handler.timeout < 1 || handler.timeout > 10) {
                errors.push(`MCode hooks.json ${event} handler timeout must be an integer in 1..10 seconds`);
              }
              if (typeof handler.command !== "string" || !handler.command.trim()) {
                errors.push(`MCode hooks.json ${event} handler command must be non-empty`);
              } else if (!handler.command.includes("hooks/pm-hook.mjs")) {
                errors.push(`MCode hooks.json ${event} handler command must reference hooks/pm-hook.mjs`);
              }
            }
          }
        }
      }
    }
  }

  const iconPath = path.join(pkgDir, "icon.png");
  if (!fs.existsSync(iconPath)) {
    errors.push("packages/mcode/icon.png is missing");
  } else if (isSymlink(iconPath)) {
    errors.push("packages/mcode/icon.png must not be a symlink");
  } else {
    const bytes = fs.readFileSync(iconPath);
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (bytes.length < 8 || !bytes.subarray(0, 8).equals(magic)) {
      errors.push("packages/mcode/icon.png does not have a valid PNG magic header");
    }
    const sourceIcon = path.join(root, "assets", "icon-180.png");
    if (fs.existsSync(sourceIcon) && !bytes.equals(fs.readFileSync(sourceIcon))) {
      errors.push("packages/mcode/icon.png must be a byte copy of assets/icon-180.png");
    }
  }

  const markerPath = path.join(pkgDir, ".pm-mode-package.json");
  if (!fs.existsSync(markerPath)) {
    errors.push("packages/mcode/.pm-mode-package.json is missing");
  } else {
    const marker = readJson(markerPath, errors, "packages/mcode/.pm-mode-package.json");
    if (marker) {
      const expected = { package: "pm-mode-mcode", version: "0.1.0", markerVersion: 1 };
      if (JSON.stringify(marker) !== JSON.stringify(expected)) {
        errors.push(`packages/mcode/.pm-mode-package.json must equal ${JSON.stringify(expected)}`);
      }
    }
  }
}

function validateHosts(root = DEFAULT_ROOT) {
  const errors = [];
  const pending = [];
  validateRootPackage(root, errors);
  const rootManifest = parseRootManifest(root, errors);
  const lockPath = path.join(root, "upstream.lock.json");
  const upstreamLock = fs.existsSync(lockPath) ? readJson(lockPath, errors, "upstream.lock.json") : null;
  if (!upstreamLock) errors.push("upstream.lock.json is missing");

  for (const host of HOSTS) {
    validatePackageManifest(root, host, errors);
    validateSkills(root, host, rootManifest, errors);
    validatePmManifest(root, host, rootManifest, errors);
    validatePersona(root, host, rootManifest, errors);
    validateLicenses(root, host, upstreamLock, errors);
    validatePackageDocLinks(root, host, errors);
    for (const srcRel of SOURCE_ENTRIES[host]) {
      const abs = path.join(root, "packages", host, srcRel);
      if (!fs.existsSync(abs)) pending.push(`packages/${host}/${srcRel}`);
    }
  }
  validateMCodeArtifacts(root, rootManifest, errors);

  return { errors, pending };
}

const IS_MAIN = (() => {
  const entry = process.argv[1] || "";
  if (!entry) return false;
  const selfPath = fileURLToPath(import.meta.url);
  if (path.resolve(entry) === selfPath) return true;
  try {
    return fs.realpathSync(entry) === fs.realpathSync(selfPath);
  } catch {
    return false;
  }
})();

if (IS_MAIN) {
  const { errors, pending } = validateHosts(DEFAULT_ROOT);
  if (errors.length > 0) {
    console.error(`validate-hosts FAILED (${errors.length} error(s)):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log("validate-hosts PASS:");
  console.log("  - root DSH guardrails OK (package.json, cordis.patch.yml preset-pm, 101 skills, LICENSE untouched)");
  console.log("  - packages/{opencode,pi}: package.json, 101 skills, pm-manifest.json, persona.md, licenses OK");
  console.log("  - packages/mcode: package.json, 101 skills (root manifest), no pm-manifest.json residue, persona.md, licenses OK");
  console.log("  - MCode: plugin.json schema, hooks.json, icon.png, .pm-mode-package.json OK");
  if (pending.length > 0) {
    console.log(`  - pending source entries (not implemented yet): ${pending.join(", ")}`);
  } else {
    console.log("  - pending source entries: none");
  }
}
