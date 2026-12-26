import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  EXPECTED_SKILL_COUNT,
  USAGE,
  assertRealPluginsDir,
  checkOwnership,
  cleanupStaleStagingAndBackups,
  copyPluginTree,
  formatCommandPrefix,
  formatWindowsEnvHint,
  installPlugin,
  parseInstallArgs,
  planPaths,
  preflightSource,
  removeTreeForce,
} from "../scripts/install.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(HERE, "..");
const INSTALL_SCRIPT = path.join(PKG_DIR, "scripts", "install.mjs");
const PLUGIN_JSON_SOURCE = path.join(PKG_DIR, ".minimax-plugin", "plugin.json");

const REAL_PLUGIN = JSON.parse(fs.readFileSync(PLUGIN_JSON_SOURCE, "utf8"));
const ENTRY_NAMES = REAL_PLUGIN.skills.map((p) => p.split("/")[1]);
const MARKER_TEXT = '{"package":"pm-mode-mcode","version":"0.1.0","markerVersion":1}\n';
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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
  fs.writeFileSync(absPath, content);
}

function defaultSkillNames() {
  const helpers = Array.from({ length: 77 }, (_, i) => `helper-${String(i + 1).padStart(3, "0")}`);
  return [...ENTRY_NAMES, ...helpers];
}

function createSourceFixture({
  root,
  skillNames = defaultSkillNames(),
  omitSkills = false,
  omitWhitelist = [],
  pluginName = "pm-mode",
  extra = null,
} = {}) {
  const sourceDir = path.join(root, "source");
  fs.mkdirSync(sourceDir, { recursive: true });
  const omitted = new Set(omitWhitelist);
  const skills = [...skillNames];

  writeFile(
    path.join(sourceDir, ".minimax-plugin", "plugin.json"),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        name: pluginName,
        displayName: "Fixture PM Mode",
        version: "0.1.0",
        skills: ENTRY_NAMES.map((name) => `skills/${name}/SKILL.md`),
      },
      null,
      2
    )}\n`
  );
  writeFile(
    path.join(sourceDir, "hooks", "hooks.json"),
    `${JSON.stringify({ hooks: { UserPromptSubmit: [] } }, null, 2)}\n`
  );
  writeFile(path.join(sourceDir, "hooks", "pm-hook.mjs"), "#!/usr/bin/env node\n// fixture hook\n");
  writeFile(path.join(sourceDir, "icon.png"), PNG_MAGIC);
  writeFile(path.join(sourceDir, "persona.md"), `# Fixture persona\n\n技能根目录：{{SKILLS_ROOT}}\n`);
  writeFile(path.join(sourceDir, ".pm-mode-package.json"), MARKER_TEXT);
  writeFile(path.join(sourceDir, "README.md"), "# Fixture README v1\n");
  writeFile(path.join(sourceDir, "LICENSE.md"), "# Fixture License\n");
  writeFile(path.join(sourceDir, "LICENSE-MIT"), "MIT License\n");
  writeFile(path.join(sourceDir, "LICENSE-CC-BY-NC-SA-4.0"), "CC BY-NC-SA 4.0\n");
  writeFile(path.join(sourceDir, "THIRD_PARTY_NOTICES.md"), "# Notices\n");
  for (const rel of omitted) removeTreeForce(path.join(sourceDir, rel));

  if (!omitSkills) {
    for (const name of skills) {
      writeFile(path.join(sourceDir, "skills", name, "SKILL.md"), `---\nname: ${name}\n---\n# ${name}\n`);
    }
    const first = skills[0];
    if (first) {
      writeFile(path.join(sourceDir, "skills", first, "template.md"), "# template\n");
      writeFile(path.join(sourceDir, "skills", first, "__pycache__", "junk.pyc"), "pyc");
      writeFile(path.join(sourceDir, "skills", first, "cached.pyc"), "pyc");
      writeFile(path.join(sourceDir, "skills", first, ".DS_Store"), "ds");
    }
  }
  writeFile(path.join(sourceDir, "extra-not-copied.txt"), "must not be copied\n");
  if (typeof extra === "function") extra(sourceDir);
  return sourceDir;
}

function makeTempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mcode-install-"));
  t.after(() => forceRemove(root));
  return root;
}

function runCli(args, { cwd, env = {} } = {}) {
  const childEnv = { ...process.env, ...env };
  if (!Object.prototype.hasOwnProperty.call(env, "MINIMAX_DATA_DIR")) {
    childEnv.MINIMAX_DATA_DIR = "";
  }
  return spawnSync(process.execPath, [INSTALL_SCRIPT, ...args], {
    cwd: cwd ?? os.tmpdir(),
    env: childEnv,
    encoding: "utf8",
    timeout: 20000,
  });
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
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(skillsDir, entry.name, "SKILL.md")))
    .length;
}

function assertInstalledTree(targetDir, { expectSkills = EXPECTED_SKILL_COUNT } = {}) {
  const st = fs.lstatSync(targetDir);
  assert.equal(st.isSymbolicLink(), false);
  assert.equal(st.isDirectory(), true);
  const tree = walkTree(targetDir);
  assert.deepEqual(tree.symlinks, []);
  for (const dir of tree.dirs) {
    assert.equal(dir.mode, 0o755, `dir mode ${dir.rel}: ${dir.mode.toString(8)}`);
  }
  for (const file of tree.files) {
    assert.equal(file.mode, 0o644, `file mode ${file.rel}: ${file.mode.toString(8)}`);
    fs.accessSync(file.abs, fs.constants.R_OK | fs.constants.W_OK);
  }
  assert.equal(countSkillFiles(targetDir), expectSkills);
  const plugin = JSON.parse(fs.readFileSync(path.join(targetDir, ".minimax-plugin", "plugin.json"), "utf8"));
  assert.equal(plugin.name, "pm-mode");
  for (const name of ENTRY_NAMES) {
    assert.ok(fs.existsSync(path.join(targetDir, "skills", name, "SKILL.md")), `missing entry skill ${name}`);
  }
  assert.equal(fs.readFileSync(path.join(targetDir, ".pm-mode-package.json"), "utf8"), MARKER_TEXT);
  assert.ok(fs.existsSync(path.join(targetDir, "hooks", "pm-hook.mjs")));
  assert.ok(fs.existsSync(path.join(targetDir, "hooks", "hooks.json")));
  assert.ok(fs.existsSync(path.join(targetDir, "persona.md")));
  assert.ok(fs.readFileSync(path.join(targetDir, "icon.png")).subarray(0, 8).equals(PNG_MAGIC));
  for (const file of tree.files) {
    assert.ok(!file.rel.includes("__pycache__"), `copied __pycache__: ${file.rel}`);
    assert.ok(!file.rel.endsWith(".pyc"), `copied .pyc: ${file.rel}`);
    assert.ok(!file.rel.endsWith(".DS_Store"), `copied .DS_Store: ${file.rel}`);
    assert.notEqual(file.rel, "extra-not-copied.txt");
  }
}

function listPluginsDirEntries(dataDir) {
  const pluginsDir = path.join(dataDir, "plugins");
  if (!fs.existsSync(pluginsDir)) return [];
  return fs.readdirSync(pluginsDir).sort();
}

function captureStream() {
  let text = "";
  return {
    write(chunk) {
      text += String(chunk);
      return true;
    },
    get text() {
      return text;
    },
  };
}

const OLD_MTIME = new Date(Date.now() - 60 * 60 * 1000);

function makeStaleArtifactDir(
  pluginsDir,
  name,
  { mtime = OLD_MTIME, complete = false, withMarker = false, markerText = MARKER_TEXT, sentinel = "leftover\n" } = {}
) {
  const dir = path.join(pluginsDir, name);
  fs.mkdirSync(dir, { recursive: true });
  if (complete) {
    writeFile(path.join(dir, ".minimax-plugin", "plugin.json"), JSON.stringify({ schemaVersion: 1, name: "pm-mode" }));
    if (withMarker) writeFile(path.join(dir, ".pm-mode-package.json"), markerText);
  }
  writeFile(path.join(dir, "sentinel.txt"), sentinel);
  fs.utimesSync(dir, mtime, mtime);
  return dir;
}

function artifactName(kind, pid, hexChar) {
  return `.pm-mode.${kind}-${pid}-${hexChar.repeat(16)}`;
}

test("parseInstallArgs handles flags, precedence, defaults and errors", () => {
  const cwd = "/tmp/work";
  const homedir = "/home/tester";
  const defaults = parseInstallArgs(["--install"], { cwd, homedir, env: {} });
  assert.equal(defaults.action, "install");
  assert.equal(defaults.dryRun, false);
  assert.equal(defaults.dataDir, path.join(homedir, ".minimax"));
  assert.equal(defaults.sourceDir, path.resolve(PKG_DIR));

  const noArgs = parseInstallArgs([], { cwd, homedir, env: {} });
  assert.equal(noArgs.action, "help");
  assert.equal(noArgs.help, false);

  const dryOnly = parseInstallArgs(["--dry-run"], { cwd, homedir, env: {} });
  assert.equal(dryOnly.action, "install");
  assert.equal(dryOnly.dryRun, true);

  const help = parseInstallArgs(["--help"], { cwd, homedir, env: {} });
  assert.equal(help.help, true);
  assert.equal(help.action, "help");
  assert.equal(parseInstallArgs(["-h"], { cwd, homedir, env: {} }).help, true);

  const uninstall = parseInstallArgs(["--uninstall"], { cwd, homedir, env: {} });
  assert.equal(uninstall.action, "uninstall");

  const envDir = parseInstallArgs(["--install"], { cwd, homedir, env: { MINIMAX_DATA_DIR: "/tmp/env home" } });
  assert.equal(envDir.dataDir, path.resolve(cwd, "/tmp/env home"));

  const argWins = parseInstallArgs(["--install", "--data-dir=/tmp/arg-home"], {
    cwd,
    homedir,
    env: { MINIMAX_DATA_DIR: "/tmp/env-home" },
  });
  assert.equal(argWins.dataDir, path.resolve(cwd, "/tmp/arg-home"));

  const spaced = parseInstallArgs(["--install", "--data-dir", "/tmp/space home", "--source", "/tmp/src"], {
    cwd,
    homedir,
    env: {},
  });
  assert.equal(spaced.dataDir, path.resolve(cwd, "/tmp/space home"));
  assert.equal(spaced.sourceDir, path.resolve(cwd, "/tmp/src"));

  assert.throws(() => parseInstallArgs(["--install", "--uninstall"], { cwd, homedir, env: {} }), /mutually exclusive/);
  assert.throws(() => parseInstallArgs(["--bogus"], { cwd, homedir, env: {} }), /unknown argument/);
  assert.throws(() => parseInstallArgs(["--data-dir"], { cwd, homedir, env: {} }), /requires a directory/);
  assert.throws(() => parseInstallArgs(["--source="], { cwd, homedir, env: {} }), /requires a directory/);
  assert.throws(() => parseInstallArgs(["positional"], { cwd, homedir, env: {} }), /unknown argument/);
});

test("planPaths and checkOwnership pure helpers agree with installed layout", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const paths = planPaths({ dataDir: path.join(root, "data"), sourceDir });
  assert.equal(paths.pluginsDir, path.join(root, "data", "plugins"));
  assert.equal(paths.targetDir, path.join(paths.pluginsDir, "pm-mode"));

  const preflight = preflightSource(sourceDir);
  assert.equal(preflight.ok, true, preflight.errors.join("; "));
  assert.equal(preflight.entryNames.length, 24);
  // 101 SKILL.md + 1 template.md + 11 whitelisted top-level/hook files (filtered extras excluded)
  assert.equal(preflight.fileCount, 101 + 1 + 11);

  const missing = checkOwnership(paths.targetDir);
  assert.equal(missing.exists, false);
  assert.equal(missing.owned, false);

  fs.mkdirSync(paths.targetDir, { recursive: true });
  assert.equal(checkOwnership(paths.targetDir).owned, false);

  copyPluginTree(sourceDir, paths.targetDir);
  const checked = checkOwnership(paths.targetDir);
  assert.equal(checked.exists, true);
  assert.equal(checked.owned, true);
  assert.equal(countSkillFiles(paths.targetDir), 101);

  removeTreeForce(paths.targetDir);
  assert.equal(fs.existsSync(paths.targetDir), false);
  removeTreeForce(paths.targetDir);
});

test("--help exits 0 with usage; invalid arguments exit 2", () => {
  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes("Usage: node scripts/install.mjs"));
  assert.ok(help.stdout.includes("--install"));
  assert.ok(help.stdout.includes("--uninstall"));
  assert.ok(help.stdout.includes("Exit codes"));
  assert.equal(USAGE.includes("--dry-run"), true);

  const noArgs = runCli([]);
  assert.equal(noArgs.status, 0);
  assert.ok(noArgs.stdout.includes("Usage: node scripts/install.mjs"));

  const unknown = runCli(["--nope"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown argument: --nope/);
  assert.ok(unknown.stderr.includes("Usage: node scripts/install.mjs"));

  const both = runCli(["--install", "--uninstall"]);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /mutually exclusive/);

  const missingValue = runCli(["--install", "--data-dir"]);
  assert.equal(missingValue.status, 2);
  assert.match(missingValue.stderr, /--data-dir requires/);
});

test("--dry-run performs source preflight and writes nothing at all", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dryHome = path.join(root, "dry-home");

  const res = runCli(["--install", "--dry-run", "--source", sourceDir, "--data-dir", dryHome]);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.includes("files to copy:"));
  assert.ok(res.stdout.includes(path.join(dryHome, "plugins", "pm-mode")));
  assert.ok(res.stdout.includes("no files or directories were created or modified"));
  assert.equal(fs.existsSync(dryHome), false);

  const dryOnlyHome = path.join(root, "dry-only-home");
  const dryOnly = runCli(["--dry-run", "--source", sourceDir, "--data-dir", dryOnlyHome]);
  assert.equal(dryOnly.status, 0, dryOnly.stderr);
  assert.equal(fs.existsSync(dryOnlyHome), false);

  const envHome = path.join(root, "env-home");
  const viaEnv = runCli(["--dry-run", "--source", sourceDir], { env: { MINIMAX_DATA_DIR: envHome } });
  assert.equal(viaEnv.status, 0, viaEnv.stderr);
  assert.ok(viaEnv.stdout.includes(path.join(envHome, "plugins", "pm-mode")));
  assert.equal(fs.existsSync(envHome), false);

  const argHome = path.join(root, "arg-home");
  const argWins = runCli(["--dry-run", "--source", sourceDir, "--data-dir", argHome], {
    env: { MINIMAX_DATA_DIR: envHome },
  });
  assert.equal(argWins.status, 0, argWins.stderr);
  assert.ok(argWins.stdout.includes(path.join(argHome, "plugins", "pm-mode")));
  assert.equal(fs.existsSync(envHome), false);
  assert.equal(fs.existsSync(argHome), false);

  const badSource = createSourceFixture({ root: path.join(root, "bad"), omitSkills: true });
  const failingDryRun = runCli(["--install", "--dry-run", "--source", badSource, "--data-dir", path.join(root, "bad-home")]);
  assert.equal(failingDryRun.status, 1);
  assert.equal(fs.existsSync(path.join(root, "bad-home")), false);
});

test("--install copies the whitelist as real writable files with 101 skills", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const targetDir = path.join(dataDir, "plugins", "pm-mode");

  const res = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.includes("installed pm-mode"));
  assert.ok(res.stdout.includes("101 skills on disk"));
  assert.ok(res.stdout.includes("mcode plugin list --available --json"));
  assert.deepEqual(listPluginsDirEntries(dataDir), ["pm-mode"]);
  assertInstalledTree(targetDir);

  const installedFiles = walkTree(targetDir);
  assert.ok(installedFiles.files.some((f) => f.rel === "README.md"));
  assert.ok(installedFiles.files.length >= 101 + 11);
  assert.equal(checkOwnership(targetDir).owned, true);
});

test("re-running --install upgrades atomically and leaves no staging or backup residue", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const targetDir = path.join(dataDir, "plugins", "pm-mode");

  const first = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(first.status, 0, first.stderr);
  assertInstalledTree(targetDir);

  writeFile(path.join(targetDir, "junk-from-old-version.txt"), "junk");
  fs.chmodSync(path.join(targetDir, "hooks", "pm-hook.mjs"), 0o444);
  writeFile(path.join(sourceDir, "README.md"), "# Fixture README v2\n");

  const second = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(second.status, 0, second.stderr);
  assertInstalledTree(targetDir);
  assert.equal(fs.readFileSync(path.join(targetDir, "README.md"), "utf8"), "# Fixture README v2\n");
  assert.equal(fs.existsSync(path.join(targetDir, "junk-from-old-version.txt")), false);
  assert.deepEqual(listPluginsDirEntries(dataDir), ["pm-mode"]);
});

test("ownership protection: foreign dirs without matching marker and plugin name are never overwritten or removed", (t) => {
  const scenarios = [
    { name: "foreign plugin name, no marker", pluginName: "other-plugin", marker: null },
    { name: "correct plugin name, no marker", pluginName: "pm-mode", marker: null },
    { name: "foreign plugin name, marker present", pluginName: "other-plugin", marker: MARKER_TEXT },
  ];
  for (const scenario of scenarios) {
    const root = makeTempRoot(t);
    const sourceDir = createSourceFixture({ root });
    const dataDir = path.join(root, "data-home");
    const targetDir = path.join(dataDir, "plugins", "pm-mode");
    writeFile(
      path.join(targetDir, ".minimax-plugin", "plugin.json"),
      JSON.stringify({ schemaVersion: 1, name: scenario.pluginName })
    );
    if (scenario.marker !== null) writeFile(path.join(targetDir, ".pm-mode-package.json"), scenario.marker);
    writeFile(path.join(targetDir, "sentinel.txt"), "keep me\n");

    const install = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
    assert.equal(install.status, 1, `${scenario.name}: install must refuse`);
    assert.match(install.stderr, /not a verified pm-mode install|refusing/);
    assert.equal(fs.readFileSync(path.join(targetDir, "sentinel.txt"), "utf8"), "keep me\n");
    assert.equal(fs.existsSync(path.join(targetDir, "skills")), false);
    assert.deepEqual(listPluginsDirEntries(dataDir), ["pm-mode"]);

    const uninstall = runCli(["--uninstall", "--data-dir", dataDir]);
    assert.equal(uninstall.status, 1, `${scenario.name}: uninstall must refuse`);
    assert.match(uninstall.stderr, /not a verified pm-mode install|refusing/);
    assert.equal(fs.readFileSync(path.join(targetDir, "sentinel.txt"), "utf8"), "keep me\n");
    assert.equal(fs.existsSync(targetDir), true);
  }
});

test("ownership protection: symlinked target is refused and external directory stays intact", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  fs.mkdirSync(path.join(dataDir, "plugins"), { recursive: true });
  const externalDir = path.join(root, "external-dir");
  writeFile(path.join(externalDir, "sentinel.txt"), "external\n");
  writeFile(path.join(externalDir, ".pm-mode-package.json"), MARKER_TEXT);
  writeFile(path.join(externalDir, ".minimax-plugin", "plugin.json"), JSON.stringify({ name: "pm-mode" }));
  const targetDir = path.join(dataDir, "plugins", "pm-mode");
  fs.symlinkSync(externalDir, targetDir);

  const install = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(install.status, 1);
  assert.match(install.stderr, /symlink/i);
  assert.equal(fs.lstatSync(targetDir).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(externalDir, "sentinel.txt"), "utf8"), "external\n");

  const uninstall = runCli(["--uninstall", "--data-dir", dataDir]);
  assert.equal(uninstall.status, 1);
  assert.match(uninstall.stderr, /symlink/i);
  assert.equal(fs.lstatSync(targetDir).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(externalDir, "sentinel.txt"), "utf8"), "external\n");

  const dry = runCli(["--install", "--dry-run", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(dry.status, 1);
  assert.equal(fs.lstatSync(targetDir).isSymbolicLink(), true);
});

test("--uninstall removes only the owned plugin directory; repeat uninstall is idempotent", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const targetDir = path.join(dataDir, "plugins", "pm-mode");

  const install = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(install.status, 0, install.stderr);
  writeFile(path.join(dataDir, "v2", "plugin-hook-cache", "fake-snapshot", "keep.txt"), "mcode owns this\n");

  const dry = runCli(["--uninstall", "--dry-run", "--data-dir", dataDir]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(fs.existsSync(targetDir), true);

  const uninstall = runCli(["--uninstall", "--data-dir", dataDir]);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.ok(uninstall.stdout.includes("removed"));
  assert.equal(fs.existsSync(targetDir), false);
  assert.deepEqual(listPluginsDirEntries(dataDir), []);
  assert.equal(fs.readFileSync(path.join(dataDir, "v2", "plugin-hook-cache", "fake-snapshot", "keep.txt"), "utf8"), "mcode owns this\n");

  const again = runCli(["--uninstall", "--data-dir", dataDir]);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /not installed/i);

  const neverInstalled = path.join(root, "never-installed");
  const noop = runCli(["--uninstall", "--data-dir", neverInstalled]);
  assert.equal(noop.status, 0, noop.stderr);
  assert.equal(fs.existsSync(neverInstalled), false);
});

test("--uninstall restores write permission on read-only owned installs before deleting", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const targetDir = path.join(dataDir, "plugins", "pm-mode");
  assert.equal(runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]).status, 0);

  const tree = walkTree(targetDir);
  for (const dir of tree.dirs.sort((a, b) => b.rel.length - a.rel.length)) fs.chmodSync(dir.abs, 0o555);
  for (const file of tree.files) fs.chmodSync(file.abs, 0o444);
  fs.chmodSync(targetDir, 0o555);

  const uninstall = runCli(["--uninstall", "--data-dir", dataDir]);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.equal(fs.existsSync(targetDir), false);
});

test("source preflight failures exit 1 and leave no partial install", (t) => {
  const cases = [
    {
      name: "missing skills",
      build: (root) => createSourceFixture({ root, omitSkills: true }),
      pattern: /skills/,
    },
    {
      name: "missing whitelisted file",
      build: (root) => createSourceFixture({ root, omitWhitelist: ["README.md"] }),
      pattern: /npm run build:hosts/,
    },
    {
      name: "wrong plugin name",
      build: (root) => createSourceFixture({ root, pluginName: "other-plugin" }),
      pattern: /plugin\.json must declare name "pm-mode"/,
    },
    {
      name: "wrong skill count",
      build: (root) => createSourceFixture({ root, skillNames: defaultSkillNames().slice(0, 100) }),
      pattern: /exactly 101/,
    },
    {
      name: "symlink inside source tree",
      build: (root) => {
        const outside = path.join(root, "outside.txt");
        writeFile(outside, "outside\n");
        return createSourceFixture({
          root,
          extra: (sourceDir) => {
            fs.symlinkSync(outside, path.join(sourceDir, "skills", ENTRY_NAMES[0], "escape.md"));
          },
        });
      },
      pattern: /symlink/i,
    },
  ];

  for (const testCase of cases) {
    const root = makeTempRoot(t);
    const sourceDir = testCase.build(root);
    const dataDir = path.join(root, "data-home");
    const res = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
    assert.equal(res.status, 1, `${testCase.name}: expected exit 1, stderr=${res.stderr}`);
    assert.match(res.stderr, testCase.pattern, testCase.name);
    assert.equal(fs.existsSync(dataDir), false, `${testCase.name}: must not create data dir`);
    assert.equal(fs.existsSync(path.join(dataDir, "plugins", "pm-mode")), false);
  }
});

test("symlinked <dataDir>/plugins parent is refused by install, dry-run and uninstall", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const externalDir = path.join(root, "external-plugins");
  const externalPlugin = path.join(externalDir, "pm-mode");
  writeFile(path.join(externalPlugin, ".pm-mode-package.json"), MARKER_TEXT);
  writeFile(
    path.join(externalPlugin, ".minimax-plugin", "plugin.json"),
    JSON.stringify({ schemaVersion: 1, name: "pm-mode" })
  );
  writeFile(path.join(externalPlugin, "sentinel.txt"), "external keep me\n");
  fs.mkdirSync(dataDir, { recursive: true });
  const pluginsLink = path.join(dataDir, "plugins");
  fs.symlinkSync(externalDir, pluginsLink);

  assert.equal(fs.lstatSync(pluginsLink).isSymbolicLink(), true);
  assert.throws(() => assertRealPluginsDir(pluginsLink), /symlink/i);
  assert.throws(() => assertRealPluginsDir(pluginsLink, { mustExist: true }), /symlink/i);
  assert.deepEqual(assertRealPluginsDir(path.join(root, "absent-plugins")), { exists: false });
  assert.throws(() => assertRealPluginsDir(path.join(root, "absent-plugins"), { mustExist: true }), /does not exist/);

  for (const args of [
    ["--uninstall", "--data-dir", dataDir],
    ["--uninstall", "--dry-run", "--data-dir", dataDir],
    ["--install", "--dry-run", "--source", sourceDir, "--data-dir", dataDir],
    ["--install", "--source", sourceDir, "--data-dir", dataDir],
  ]) {
    const res = runCli(args);
    assert.equal(res.status, 1, `${args.join(" ")} must refuse symlinked plugins parent; stderr=${res.stderr}`);
    assert.match(res.stderr, /symlink/i);
    assert.equal(fs.lstatSync(pluginsLink).isSymbolicLink(), true);
    assert.equal(fs.readFileSync(path.join(externalPlugin, "sentinel.txt"), "utf8"), "external keep me\n");
    assert.equal(fs.existsSync(path.join(externalPlugin, "skills")), false);
  }
});

test("copyPluginTree refuses nested symlinks instead of dereferencing them", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const preflight = preflightSource(sourceDir);
  assert.equal(preflight.ok, true, preflight.errors.join("; "));

  const outsideFile = path.join(root, "outside-secret.txt");
  writeFile(outsideFile, "do not copy me\n");
  const lateLink = path.join(sourceDir, "skills", ENTRY_NAMES[0], "late-link.md");
  fs.symlinkSync(outsideFile, lateLink);

  const destDir = path.join(root, "copied");
  assert.throws(() => copyPluginTree(sourceDir, destDir), /symlink/i);
  assert.equal(fs.existsSync(path.join(destDir, "skills", ENTRY_NAMES[0], "late-link.md")), false);
  assert.equal(fs.readFileSync(outsideFile, "utf8"), "do not copy me\n");
});

test("source path symlink or missing source directory is rejected before any write", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const linkSource = path.join(root, "source-link");
  fs.symlinkSync(sourceDir, linkSource);
  const dataDir = path.join(root, "data-home");

  const viaLink = runCli(["--install", "--source", linkSource, "--data-dir", dataDir]);
  assert.equal(viaLink.status, 1);
  assert.match(viaLink.stderr, /symlink/i);
  assert.equal(fs.existsSync(dataDir), false);

  const missing = runCli(["--install", "--source", path.join(root, "does-not-exist"), "--data-dir", dataDir]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /not found/);
  assert.equal(fs.existsSync(dataDir), false);
});

test("formatCommandPrefix and Windows env hint avoid POSIX inline env syntax on win32", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const customDir = path.join(root, "custom-data");
  const defaultDir = path.join(os.homedir(), ".minimax");

  assert.equal(formatCommandPrefix(customDir, "win32"), "");
  assert.ok(formatCommandPrefix(customDir, "darwin").includes("MINIMAX_DATA_DIR="));
  assert.equal(formatCommandPrefix(defaultDir, "win32"), "");
  assert.equal(formatCommandPrefix(defaultDir, "darwin"), "");
  assert.ok(formatWindowsEnvHint(customDir, "win32").includes("$env:MINIMAX_DATA_DIR"));
  assert.equal(formatWindowsEnvHint(customDir, "darwin"), "");
  assert.equal(formatWindowsEnvHint(defaultDir, "win32"), "");

  const weirdDir = "C:\\Users\\O'Brien\\$data\\mcode";
  const weirdHint = formatWindowsEnvHint(weirdDir, "win32");
  assert.ok(
    weirdHint.includes("$env:MINIMAX_DATA_DIR = 'C:\\Users\\O''Brien\\$data\\mcode'"),
    weirdHint
  );
  assert.ok(!weirdHint.includes("\\\\"), weirdHint);
  assert.ok(!weirdHint.includes('"'), weirdHint);

  const out = captureStream();
  const err = captureStream();
  const code = installPlugin({
    sourceDir,
    dataDir: customDir,
    platform: "win32",
    stdout: out,
    stderr: err,
  });
  assert.equal(code, 0, err.text);
  assert.ok(out.text.includes("$env:MINIMAX_DATA_DIR"));
  assert.ok(out.text.includes("mcode plugin list --available --json"));
  assert.ok(!out.text.split("\n").some((line) => /^\s*MINIMAX_DATA_DIR=/.test(line)));
});

test("dry-run install leaves pre-existing stale staging residue untouched", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const pluginsDir = path.join(dataDir, "plugins");
  fs.mkdirSync(pluginsDir, { recursive: true });
  const stale = makeStaleArtifactDir(pluginsDir, artifactName("staging", 1234, "a"));

  const dry = runCli(["--install", "--dry-run", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(fs.existsSync(stale), true);
  assert.deepEqual(listPluginsDirEntries(dataDir), [path.basename(stale)]);
});

test("install cleans stale staging and backup leftovers when a new target exists", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const targetDir = path.join(dataDir, "plugins", "pm-mode");
  assert.equal(runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]).status, 0);

  const pluginsDir = path.join(dataDir, "plugins");
  const staleStaging = makeStaleArtifactDir(pluginsDir, artifactName("staging", 1234, "b"));
  const staleBackup = makeStaleArtifactDir(pluginsDir, artifactName("backup", 1234, "c"), { complete: true });

  const res = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.includes("[install] cleaned stale staging leftover:"), res.stdout);
  assert.ok(res.stdout.includes(path.basename(staleStaging)));
  assert.ok(res.stdout.includes("[install] cleaned stale backup leftover:"));
  assert.ok(res.stdout.includes(path.basename(staleBackup)));
  assert.equal(fs.existsSync(staleStaging), false);
  assert.equal(fs.existsSync(staleBackup), false);
  assert.deepEqual(listPluginsDirEntries(dataDir), ["pm-mode"]);
  assertInstalledTree(targetDir);
});

test("recent staging leftovers within the safety window are not cleaned", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const pluginsDir = path.join(dataDir, "plugins");
  fs.mkdirSync(pluginsDir, { recursive: true });
  const fresh = makeStaleArtifactDir(pluginsDir, artifactName("staging", 4321, "d"), {
    mtime: new Date(),
    sentinel: "fresh staging\n",
  });

  const res = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.readFileSync(path.join(fresh, "sentinel.txt"), "utf8"), "fresh staging\n");
  assert.deepEqual(listPluginsDirEntries(dataDir), [path.basename(fresh), "pm-mode"].sort());
});

test("symlinked staging leftovers are never followed or removed", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const pluginsDir = path.join(dataDir, "plugins");
  fs.mkdirSync(pluginsDir, { recursive: true });
  const externalDir = path.join(root, "external-target");
  writeFile(path.join(externalDir, "keep.txt"), "external keep\n");
  const linkName = artifactName("staging", 9999, "e");
  const linkPath = path.join(pluginsDir, linkName);
  fs.symlinkSync(externalDir, linkPath);
  fs.utimesSync(externalDir, new Date(0), new Date(0));

  const res = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.lstatSync(linkPath).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(externalDir, "keep.txt"), "utf8"), "external keep\n");
  assert.equal(fs.existsSync(path.join(dataDir, "plugins", "pm-mode")), true);
});

test("similarly named directories that fail the strict leftover regex are never touched", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const pluginsDir = path.join(dataDir, "plugins");
  fs.mkdirSync(pluginsDir, { recursive: true });
  const names = [".pm-mode.staging-manual", ".pm-mode.other-123", ".pm-mode.staging-1-abc"];
  for (const name of names) makeStaleArtifactDir(pluginsDir, name);

  const res = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
  assert.equal(res.status, 0, res.stderr);
  for (const name of names) {
    const dir = path.join(pluginsDir, name);
    assert.equal(fs.existsSync(dir), true, `${name} must be untouched`);
    assert.equal(fs.readFileSync(path.join(dir, "sentinel.txt"), "utf8"), "leftover\n");
  }
});

test("stale complete backup is restored to a missing target instead of deleted", (t) => {
  const root = makeTempRoot(t);
  const dataDir = path.join(root, "data-home");
  const pluginsDir = path.join(dataDir, "plugins");
  fs.mkdirSync(pluginsDir, { recursive: true });
  const targetDir = path.join(pluginsDir, "pm-mode");
  const backupName = artifactName("backup", 777, "f");
  const backupDir = makeStaleArtifactDir(pluginsDir, backupName, {
    complete: true,
    withMarker: true,
    sentinel: "backup content\n",
  });
  const out = captureStream();
  const err = captureStream();

  const result = cleanupStaleStagingAndBackups(pluginsDir, {
    targetDir,
    now: Date.now(),
    maxAgeMs: 5 * 60 * 1000,
    stdout: out,
    stderr: err,
  });
  assert.deepEqual(result.recovered, [backupName]);
  assert.equal(err.text, "");
  assert.ok(out.text.includes("[install] recovered interrupted backup ->"));
  assert.equal(fs.existsSync(backupDir), false);
  assert.equal(fs.readFileSync(path.join(targetDir, "sentinel.txt"), "utf8"), "backup content\n");
  assert.equal(checkOwnership(targetDir).owned, true);
});

test("stale backup without a valid ownership marker is never restored into a missing target", (t) => {
  const scenarios = [
    { name: "missing marker", withMarker: false },
    { name: "wrong marker package", withMarker: true, markerText: '{"package":"other","version":"0.1.0","markerVersion":1}\n' },
  ];
  for (const scenario of scenarios) {
    const root = makeTempRoot(t);
    const sourceDir = createSourceFixture({ root });
    const dataDir = path.join(root, "data-home");
    const pluginsDir = path.join(dataDir, "plugins");
    fs.mkdirSync(pluginsDir, { recursive: true });
    const targetDir = path.join(pluginsDir, "pm-mode");
    const backupName = artifactName("backup", 888, "a");
    const backupDir = makeStaleArtifactDir(pluginsDir, backupName, {
      complete: true,
      withMarker: scenario.withMarker,
      markerText: scenario.markerText,
      sentinel: "untrusted backup content\n",
    });

    const res = runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]);
    assert.equal(res.status, 0, `${scenario.name}: ${res.stderr}`);
    assert.equal(fs.existsSync(backupDir), false, `${scenario.name}: backup should be cleaned, not restored`);
    assert.equal(fs.existsSync(targetDir), true, `${scenario.name}: install must create target`);
    assert.equal(checkOwnership(targetDir).owned, true, `${scenario.name}: target must be a verified install`);
    assert.equal(fs.existsSync(path.join(targetDir, "sentinel.txt")), false, `${scenario.name}: backup must not be restored`);
    assertInstalledTree(targetDir);
  }
});

test("uninstall with missing target cleans stale leftovers without restoring backups; dry-run writes nothing", (t) => {
  for (const dryRun of [true, false]) {
    const root = makeTempRoot(t);
    const dataDir = path.join(root, "data-home");
    const pluginsDir = path.join(dataDir, "plugins");
    fs.mkdirSync(pluginsDir, { recursive: true });
    const targetDir = path.join(pluginsDir, "pm-mode");
    const staleStaging = makeStaleArtifactDir(pluginsDir, artifactName("staging", 1357, "2"));
    const staleBackup = makeStaleArtifactDir(pluginsDir, artifactName("backup", 1357, "3"), {
      complete: true,
      withMarker: true,
      sentinel: "backup must not resurrect\n",
    });
    const beforeEntries = listPluginsDirEntries(dataDir);

    const args = dryRun ? ["--uninstall", "--dry-run", "--data-dir", dataDir] : ["--uninstall", "--data-dir", dataDir];
    const res = runCli(args);
    assert.equal(res.status, 0, `dryRun=${dryRun}: ${res.stderr}`);
    assert.equal(fs.existsSync(targetDir), false, `dryRun=${dryRun}: must not restore backup into target`);
    if (dryRun) {
      assert.equal(fs.existsSync(staleStaging), true);
      assert.equal(fs.existsSync(staleBackup), true);
      assert.deepEqual(listPluginsDirEntries(dataDir), beforeEntries);
      assert.equal(res.stdout.includes("cleaned stale"), false);
    } else {
      assert.equal(fs.existsSync(staleStaging), false);
      assert.equal(fs.existsSync(staleBackup), false);
      assert.deepEqual(listPluginsDirEntries(dataDir), []);
      assert.ok(res.stdout.includes("cleaned stale staging leftover:"));
      assert.ok(res.stdout.includes("cleaned stale backup leftover:"));
      assert.match(res.stdout, /not installed/i);
    }
  }
});

test("uninstall cleans stale staging leftovers and dry-run uninstall leaves them untouched", (t) => {
  const root = makeTempRoot(t);
  const sourceDir = createSourceFixture({ root });
  const dataDir = path.join(root, "data-home");
  const targetDir = path.join(dataDir, "plugins", "pm-mode");
  assert.equal(runCli(["--install", "--source", sourceDir, "--data-dir", dataDir]).status, 0);
  const pluginsDir = path.join(dataDir, "plugins");
  const stale = makeStaleArtifactDir(pluginsDir, artifactName("staging", 2468, "1"));

  const dry = runCli(["--uninstall", "--dry-run", "--data-dir", dataDir]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(fs.existsSync(stale), true);
  assert.equal(fs.existsSync(targetDir), true);

  const uninstall = runCli(["--uninstall", "--data-dir", dataDir]);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.ok(uninstall.stdout.includes("[install] cleaned stale staging leftover:"));
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(targetDir), false);
  assert.deepEqual(listPluginsDirEntries(dataDir), []);
});
