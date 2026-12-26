import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  PACKAGE_SPECS,
  SOURCE_ENTRIES,
  assertPackedTarball,
  assertSafeOutputDir,
  assertSourceEntriesExist,
  computeSha256,
  formatSha256Line,
  normalizeTarballEntry,
  parsePackReleaseArgs,
  preparePackTarget,
  resolveNpmInvocation,
  validateTarballEntries,
  writeSha256Sums,
} from "../scripts/pack-release.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

function makeEntries(packageName, extra = []) {
  const spec = PACKAGE_SPECS.find((s) => s.packageName === packageName);
  assert.ok(spec, `unknown spec ${packageName}`);
  const base = spec.required.map((rel) => `package/${rel}`);
  const skills = [];
  for (let i = 0; i < 101; i += 1) {
    const name = `skill-${String(i).padStart(3, "0")}`;
    skills.push(`package/skills/${name}/SKILL.md`);
  }
  return [...base, ...skills, ...extra];
}

function expectedNames() {
  return Array.from({ length: 101 }, (_, i) => `skill-${String(i).padStart(3, "0")}`);
}

function removeTempTree(targetPath) {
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
    for (const name of fs.readdirSync(targetPath)) removeTempTree(path.join(targetPath, name));
    fs.rmdirSync(targetPath);
    return;
  }
  fs.unlinkSync(targetPath);
}

test("writeSha256Sums replaces a symlinked SHA256SUMS.txt without touching the external victim", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-sec-"));
  const victimDir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-victim-"));
  try {
    const outDir = path.join(tmp, "out");
    const outReal = assertSafeOutputDir(outDir);
    assert.equal(outReal, fs.realpathSync(outDir));
    const victim = path.join(victimDir, "victim.txt");
    fs.writeFileSync(victim, "VICTIM-SHA-SENTINEL\n");
    const sumsLink = path.join(outDir, "SHA256SUMS.txt");
    fs.symlinkSync(victim, sumsLink, "file");

    const sumsPath = writeSha256Sums(outDir, ["abc123  pkg-0.1.0.tgz"]);
    assert.equal(sumsPath, path.join(outDir, "SHA256SUMS.txt"));
    assert.equal(fs.readFileSync(victim, "utf8"), "VICTIM-SHA-SENTINEL\n");
    const st = fs.lstatSync(sumsPath);
    assert.ok(st.isFile() && !st.isSymbolicLink());
    assert.equal(st.mode & 0o777, 0o644);
    assert.equal(fs.readFileSync(sumsPath, "utf8"), "abc123  pkg-0.1.0.tgz\n");
  } finally {
    removeTempTree(tmp);
    removeTempTree(victimDir);
  }
});

test("assertSafeOutputDir refuses symlinked or non-directory output paths without touching external files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-sec-"));
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-victim-"));
  try {
    const sentinel = path.join(external, "sentinel.txt");
    fs.writeFileSync(sentinel, "EXTERNAL-SENTINEL\n");
    const link = path.join(tmp, "out-link");
    fs.symlinkSync(external, link, "dir");
    assert.throws(() => assertSafeOutputDir(link), /symlinked output directory/);
    assert.equal(fs.readFileSync(sentinel, "utf8"), "EXTERNAL-SENTINEL\n");
    assert.deepEqual(fs.readdirSync(external), ["sentinel.txt"]);

    const notADir = path.join(tmp, "out-file");
    fs.writeFileSync(notADir, "not a directory\n");
    assert.throws(() => assertSafeOutputDir(notADir), /non-directory output path/);
    assert.equal(fs.readFileSync(notADir, "utf8"), "not a directory\n");
  } finally {
    removeTempTree(tmp);
    removeTempTree(external);
  }
});

test("preparePackTarget unlinks symlinked tarball targets safely and assertPackedTarball rejects symlinks", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-sec-"));
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-victim-"));
  try {
    const outDir = assertSafeOutputDir(path.join(tmp, "out"));
    const victim = path.join(external, "victim.tgz");
    fs.writeFileSync(victim, "VICTIM-TGZ-SENTINEL\n");
    const target = path.join(outDir, "pkg-0.1.0.tgz");
    fs.symlinkSync(victim, target, "file");
    preparePackTarget(target);
    assert.equal(fs.readFileSync(victim, "utf8"), "VICTIM-TGZ-SENTINEL\n");
    assert.throws(() => fs.lstatSync(target), (error) => error.code === "ENOENT");

    fs.symlinkSync(path.join(external, "missing-target.tgz"), target, "file");
    preparePackTarget(target);
    assert.throws(() => fs.lstatSync(target), (error) => error.code === "ENOENT");

    fs.mkdirSync(target);
    assert.throws(() => preparePackTarget(target), /non-regular pack target/);
    fs.rmdirSync(target);

    const outsideSymlink = path.join(outDir, "evil.tgz");
    fs.symlinkSync(victim, outsideSymlink, "file");
    assert.throws(() => assertPackedTarball(outsideSymlink, outDir), /symlinked packed tarball/);
    const okFile = path.join(outDir, "ok.tgz");
    fs.writeFileSync(okFile, "tar-ish\n");
    assert.equal(assertPackedTarball(okFile, outDir), fs.realpathSync(okFile));
    assert.throws(() => assertPackedTarball(okFile, external), /resolves outside output directory/);
  } finally {
    removeTempTree(tmp);
    removeTempTree(external);
  }
});

test("parsePackReleaseArgs handles --help, default out dir, --out and errors", () => {
  assert.deepEqual(parsePackReleaseArgs([], { repoRoot: ROOT, cwd: ROOT }), {
    help: false,
    outDir: path.join(ROOT, "release"),
  });
  assert.equal(parsePackReleaseArgs(["--help"], { repoRoot: ROOT, cwd: ROOT }).help, true);
  assert.equal(parsePackReleaseArgs(["-h"], { repoRoot: ROOT, cwd: ROOT }).help, true);
  assert.equal(
    parsePackReleaseArgs(["--out", "dist-out"], { repoRoot: ROOT, cwd: ROOT }).outDir,
    path.resolve(ROOT, "dist-out")
  );
  assert.equal(
    parsePackReleaseArgs(["--out=/tmp/custom"], { repoRoot: ROOT, cwd: ROOT }).outDir,
    path.resolve("/tmp/custom")
  );
  assert.throws(() => parsePackReleaseArgs(["--out"], { repoRoot: ROOT, cwd: ROOT }), /requires a directory/);
  assert.throws(() => parsePackReleaseArgs(["--nope"], { repoRoot: ROOT, cwd: ROOT }), /unknown argument/);
});

test("resolveNpmInvocation prefers an existing npm_execpath JS CLI without a shell", () => {
  const execPath = "/opt/node/bin/node";
  const npmCli = "/opt/node/lib/node_modules/npm/bin/npm-cli.js";
  for (const cli of [npmCli, "/opt/npm/npm-cli.cjs", "/opt/npm/npm-cli.mjs"]) {
    const invocation = resolveNpmInvocation({
      env: { npm_execpath: cli },
      execPath,
      platform: "linux",
      exists: (candidate) => candidate === cli,
    });
    assert.deepEqual(invocation, { command: execPath, argsPrefix: [cli] });
    assert.equal(invocation.shell, undefined);
  }
});

test("resolveNpmInvocation derives npm-cli.js or falls back to npm, and win32 fallback uses shell", () => {
  const execPath = "/opt/node/bin/node";
  const posixCandidate = path.resolve(path.dirname(execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
  const windowsCandidate = path.join(path.dirname(execPath), "node_modules", "npm", "bin", "npm-cli.js");

  let invocation = resolveNpmInvocation({
    env: {},
    execPath,
    platform: "linux",
    exists: (candidate) => candidate === posixCandidate,
  });
  assert.deepEqual(invocation, { command: execPath, argsPrefix: [posixCandidate] });
  assert.equal(invocation.shell, undefined);

  invocation = resolveNpmInvocation({
    env: { npm_execpath: "/missing/npm-cli.js" },
    execPath,
    platform: "linux",
    exists: (candidate) => candidate === windowsCandidate,
  });
  assert.deepEqual(invocation, { command: execPath, argsPrefix: [windowsCandidate] });

  invocation = resolveNpmInvocation({ env: {}, execPath, platform: "linux", exists: () => false });
  assert.deepEqual(invocation, { command: "npm", argsPrefix: [] });
  assert.equal(invocation.shell, undefined);

  invocation = resolveNpmInvocation({ env: {}, execPath, platform: "win32", exists: () => false });
  assert.deepEqual(invocation, { command: "npm.cmd", argsPrefix: [], shell: true });
});

test("SHA-256 helpers use standard shasum format", () => {
  const mitPath = path.join(ROOT, "LICENSE-MIT");
  const expected = crypto.createHash("sha256").update(fs.readFileSync(mitPath)).digest("hex");
  assert.equal(computeSha256(mitPath), expected);
  assert.equal(formatSha256Line("abc123", "pkg-0.1.0.tgz"), "abc123  pkg-0.1.0.tgz");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-"));
  try {
    const file = path.join(tmp, "file.tgz");
    fs.writeFileSync(file, "hello\n");
    assert.equal(computeSha256(file), crypto.createHash("sha256").update("hello\n").digest("hex"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("normalizeTarballEntry strips package/ prefix and trailing slashes", () => {
  assert.equal(normalizeTarballEntry("package/"), "");
  assert.equal(normalizeTarballEntry("package"), "");
  assert.equal(normalizeTarballEntry("package/cordis.patch.yml"), "cordis.patch.yml");
  assert.equal(normalizeTarballEntry("./package/src/index.mjs"), "src/index.mjs");
  assert.equal(normalizeTarballEntry("package/skills/foo/"), "skills/foo");
});

test("validateTarballEntries accepts the four valid synthetic tarballs", () => {
  for (const spec of PACKAGE_SPECS) {
    const errors = validateTarballEntries(spec.packageName, makeEntries(spec.packageName), {
      expectedSkillNames: expectedNames(),
    });
    assert.deepEqual(errors, [], `${spec.packageName} should pass`);
  }
});

test("pm-mode-mcode tarball does not require pm-manifest.json but still requires its runtime entry files", () => {
  const mcodeEntries = makeEntries("pm-mode-mcode");
  assert.ok(!mcodeEntries.includes("package/pm-manifest.json"));
  assert.deepEqual(validateTarballEntries("pm-mode-mcode", mcodeEntries, { expectedSkillNames: expectedNames() }), []);

  for (const required of [
    "package/.minimax-plugin/plugin.json",
    "package/hooks/pm-hook.mjs",
    "package/hooks/hooks.json",
    "package/scripts/install.mjs",
    "package/icon.png",
    "package/.pm-mode-package.json",
    "package/persona.md",
    "package/LICENSE.md",
    "package/THIRD_PARTY_NOTICES.md",
    "package/LICENSE-MIT",
    "package/LICENSE-CC-BY-NC-SA-4.0",
  ]) {
    const missingOne = mcodeEntries.filter((entry) => entry !== required);
    assert.ok(
      validateTarballEntries("pm-mode-mcode", missingOne).some((error) => error.includes(`missing required entry: ${required}`)),
      `mcode validation should reject tarball missing ${required}`
    );
  }

  for (const packageName of ["pm-mode-opencode", "pm-mode-pi"]) {
    const entries = makeEntries(packageName);
    assert.ok(entries.includes("package/pm-manifest.json"));
    const missingManifest = entries.filter((entry) => entry !== "package/pm-manifest.json");
    assert.ok(
      validateTarballEntries(packageName, missingManifest).some((error) => error.includes("missing required entry: package/pm-manifest.json")),
      `${packageName} should still require pm-manifest.json`
    );
  }
});

test("validateTarballEntries rejects missing license/source files, pycache and forbidden root paths", () => {
  const missingLicense = makeEntries("pm-mode-opencode").filter((e) => e !== "package/LICENSE-MIT");
  assert.ok(validateTarballEntries("pm-mode-opencode", missingLicense).some((e) => e.includes("missing required entry: package/LICENSE-MIT")));

  const missingSource = makeEntries("pm-mode-opencode").filter((e) => e !== "package/src/index.mjs");
  assert.ok(validateTarballEntries("pm-mode-opencode", missingSource).some((e) => e.includes("src/index.mjs")));

  const missingPi = makeEntries("pm-mode-pi").filter((e) => e !== "package/src/extension.ts");
  assert.ok(validateTarballEntries("pm-mode-pi", missingPi).some((e) => e.includes("src/extension.ts")));

  const missingMc = makeEntries("pm-mode-mcode").filter(
    (e) => e !== "package/hooks/pm-hook.mjs" && e !== "package/scripts/install.mjs"
  );
  const mcErrors = validateTarballEntries("pm-mode-mcode", missingMc);
  assert.ok(mcErrors.some((e) => e.includes("hooks/pm-hook.mjs")));
  assert.ok(mcErrors.some((e) => e.includes("scripts/install.mjs")));

  const withPycache = makeEntries("pm-mode-pi", [
    "package/skills/foo/__pycache__/x.pyc",
    "package/skills/foo/helper.pyc",
    "package/node_modules/left-pad/index.js",
  ]);
  const artifactErrors = validateTarballEntries("pm-mode-pi", withPycache);
  assert.ok(artifactErrors.some((e) => e.includes("__pycache__")));
  assert.ok(artifactErrors.some((e) => e.includes(".pyc")));
  assert.ok(artifactErrors.some((e) => e.includes("node_modules")));

  const rootWithPackages = makeEntries("dsh-pm-mode", [
    "package/packages/opencode/package.json",
    "package/src/persona/core.md",
    "package/docs/pm/README.md",
    "package/scripts/build-hosts.mjs",
  ]);
  const rootErrors = validateTarballEntries("dsh-pm-mode", rootWithPackages);
  for (const needle of ["package/packages/", "package/src/", "package/docs/", "package/scripts/build-hosts.mjs"]) {
    assert.ok(rootErrors.some((e) => e.includes(needle)), `expected root tarball error for ${needle}`);
  }

  const wrongCount = makeEntries("pm-mode-pi").filter((e) => !e.endsWith("/skill-000/SKILL.md"));
  assert.ok(validateTarballEntries("pm-mode-pi", wrongCount).some((e) => e.includes("exactly 101")));

  const wrongNames = validateTarballEntries("pm-mode-pi", makeEntries("pm-mode-pi"), {
    expectedSkillNames: expectedNames().map((n) => `${n}-x`),
  });
  assert.ok(wrongNames.some((e) => e.includes("skill names differ")));
});

test("pack-release --help works and assertSourceEntriesExist enforces all four adapter entries", () => {
  const help = spawnSync(process.execPath, [path.join(ROOT, "scripts", "pack-release.mjs"), "--help"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: node scripts\/pack-release\.mjs/);
  assert.match(help.stdout, /--out <dir>/);

  assert.deepEqual(SOURCE_ENTRIES, [
    "packages/opencode/src/index.mjs",
    "packages/pi/src/extension.ts",
    "packages/mcode/hooks/pm-hook.mjs",
    "packages/mcode/scripts/install.mjs",
  ]);
  assert.deepEqual(assertSourceEntriesExist(ROOT), SOURCE_ENTRIES);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-pack-sources-"));
  try {
    for (const rel of SOURCE_ENTRIES) {
      if (rel === "packages/mcode/scripts/install.mjs") continue;
      const abs = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, "export const ok = true;\n");
    }
    assert.throws(
      () => assertSourceEntriesExist(tmp),
      (error) => {
        assert.match(error.message, /packages\/mcode\/scripts\/install\.mjs/);
        return true;
      }
    );
  } finally {
    removeTempTree(tmp);
  }
});

test("validateTarballEntries requires LICENSE but not LICENSE-MIT for the root DSH tarball (npm does not auto-include LICENSE-MIT)", () => {
  const entries = makeEntries("dsh-pm-mode", ["package/scripts/validate.py"]);
  assert.ok(!entries.includes("package/LICENSE-MIT"));
  assert.deepEqual(validateTarballEntries("dsh-pm-mode", entries, { expectedSkillNames: expectedNames() }), []);

  const missingLicense = entries.filter((entry) => entry !== "package/LICENSE");
  const errors = validateTarballEntries("dsh-pm-mode", missingLicense, { expectedSkillNames: expectedNames() });
  assert.ok(errors.some((error) => error.includes("missing required entry: package/LICENSE")));
});
