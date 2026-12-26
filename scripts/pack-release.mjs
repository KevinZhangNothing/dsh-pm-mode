#!/usr/bin/env node
/**
 * Release packer for PM Mode: builds + validates hosts, checks that all adapter
 * source entries exist, packs the 4 packages with `npm pack`, validates tarball
 * contents with `tar -tzf`, and writes release/SHA256SUMS.txt.
 *
 * Only Node built-in modules are used.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeFileAtomicNoFollow } from "./build-hosts.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, "..");

export function resolveNpmInvocation({
  env = process.env,
  execPath = process.execPath,
  platform = process.platform,
  exists = (candidate) => fs.existsSync(candidate),
} = {}) {
  const npmExecPath = env.npm_execpath;
  if (
    typeof npmExecPath === "string" &&
    npmExecPath.length > 0 &&
    /\.(?:js|cjs|mjs)$/i.test(npmExecPath) &&
    exists(npmExecPath)
  ) {
    return { command: execPath, argsPrefix: [npmExecPath] };
  }
  const nodeDir = path.dirname(execPath);
  const posixCandidate = path.resolve(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
  const windowsCandidate = path.join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js");
  for (const candidate of [posixCandidate, windowsCandidate]) {
    if (exists(candidate)) return { command: execPath, argsPrefix: [candidate] };
  }
  if (platform === "win32") return { command: "npm.cmd", argsPrefix: [], shell: true };
  return { command: "npm", argsPrefix: [] };
}

export const SOURCE_ENTRIES = [
  "packages/opencode/src/index.mjs",
  "packages/pi/src/extension.ts",
  "packages/mcode/hooks/pm-hook.mjs",
  "packages/mcode/scripts/install.mjs",
];

export function assertSourceEntriesExist(repoRoot) {
  const missing = [];
  for (const rel of SOURCE_ENTRIES) {
    const abs = path.join(repoRoot, rel);
    let ok = false;
    try {
      const st = fs.lstatSync(abs);
      ok = st.isFile() && !st.isSymbolicLink() && fs.readFileSync(abs, "utf8").trim().length > 0;
    } catch {
      ok = false;
    }
    if (!ok) missing.push(rel);
  }
  if (missing.length > 0) {
    throw new Error(`missing adapter source entries: ${missing.join(", ")}`);
  }
  return SOURCE_ENTRIES;
}

function lstatOrNull(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function assertSafeOutputDir(outDir) {
  const resolved = path.resolve(outDir);
  let st = lstatOrNull(resolved);
  if (st) {
    if (st.isSymbolicLink()) throw new Error(`refusing to use symlinked output directory: ${resolved}`);
    if (!st.isDirectory()) throw new Error(`refusing to use non-directory output path: ${resolved}`);
  } else {
    fs.mkdirSync(resolved, { recursive: true, mode: 0o755 });
    st = fs.lstatSync(resolved);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error(`output directory is not a real directory after creation: ${resolved}`);
    }
  }
  const real = fs.realpathSync(resolved);
  const realSt = fs.lstatSync(real);
  if (realSt.isSymbolicLink() || !realSt.isDirectory()) {
    throw new Error(`output directory realpath is not a directory: ${resolved} -> ${real}`);
  }
  return real;
}

export function preparePackTarget(tarballPath) {
  const resolved = path.resolve(tarballPath);
  const st = lstatOrNull(resolved);
  if (!st) return;
  if (st.isSymbolicLink()) {
    fs.unlinkSync(resolved);
    return;
  }
  if (!st.isFile()) {
    throw new Error(`refusing to overwrite non-regular pack target: ${resolved}`);
  }
  fs.unlinkSync(resolved);
}

export function assertPackedTarball(tarballPath, allowedRootReal) {
  const resolved = path.resolve(tarballPath);
  const st = fs.lstatSync(resolved);
  if (st.isSymbolicLink()) throw new Error(`refusing symlinked packed tarball: ${resolved}`);
  if (!st.isFile()) throw new Error(`packed tarball is not a regular file: ${resolved}`);
  const real = fs.realpathSync(resolved);
  const rel = path.relative(allowedRootReal, real);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`packed tarball resolves outside output directory: ${resolved} -> ${real}`);
  }
  return real;
}

export function writeSha256Sums(outDir, lines) {
  const resolvedOutDir = path.resolve(outDir);
  const outRootReal = assertSafeOutputDir(resolvedOutDir);
  const sumsPath = path.join(resolvedOutDir, "SHA256SUMS.txt");
  const content = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  writeFileAtomicNoFollow(sumsPath, content, 0o644, { allowedRootReal: outRootReal });
  return sumsPath;
}

export const PACKAGE_SPECS = [
  {
    packageName: "dsh-pm-mode",
    dir: ".",
    required: ["package.json", "cordis.patch.yml", "README.md", "LICENSE", "skills.manifest.json", "upstream.lock.json"],
    requiredAny: [],
  },
  {
    packageName: "pm-mode-opencode",
    dir: "packages/opencode",
    required: [
      "package.json",
      "src/index.mjs",
      "persona.md",
      "pm-manifest.json",
      "LICENSE.md",
      "THIRD_PARTY_NOTICES.md",
      "LICENSE-MIT",
      "LICENSE-CC-BY-NC-SA-4.0",
    ],
    requiredAny: [],
  },
  {
    packageName: "pm-mode-pi",
    dir: "packages/pi",
    required: [
      "package.json",
      "src/extension.ts",
      "persona.md",
      "pm-manifest.json",
      "LICENSE.md",
      "THIRD_PARTY_NOTICES.md",
      "LICENSE-MIT",
      "LICENSE-CC-BY-NC-SA-4.0",
    ],
    requiredAny: [],
  },
  {
    packageName: "pm-mode-mcode",
    dir: "packages/mcode",
    // MCode runtime reads 24 entries from .minimax-plugin/plugin.json and the 101
    // index from persona.md; pm-manifest.json is intentionally not packed.
    required: [
      "package.json",
      ".minimax-plugin/plugin.json",
      ".pm-mode-package.json",
      "icon.png",
      "hooks/pm-hook.mjs",
      "hooks/hooks.json",
      "scripts/install.mjs",
      "persona.md",
      "LICENSE.md",
      "THIRD_PARTY_NOTICES.md",
      "LICENSE-MIT",
      "LICENSE-CC-BY-NC-SA-4.0",
    ],
    requiredAny: [],
  },
];

const USAGE = `Usage: node scripts/pack-release.mjs [options]

Options:
  --out <dir>   Destination directory for tarballs and SHA256SUMS.txt
                (default: <repo>/release)
  --help, -h    Show this help and exit

Flow:
  1. node scripts/build-hosts.mjs
  2. node scripts/validate-hosts.mjs
  3. Require all adapter source entries (OpenCode, Pi, MCode hook + installer)
  4. npm pack each of the 4 packages into the destination directory
  5. Validate tarball entries with tar -tzf
  6. Write <out>/SHA256SUMS.txt in "shasum -a 256" format
`;

export function parsePackReleaseArgs(argv, { cwd = process.cwd(), repoRoot = DEFAULT_ROOT } = {}) {
  let help = false;
  let outDir = path.resolve(repoRoot, "release");
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--out") {
      if (i + 1 >= argv.length) throw new Error("--out requires a directory");
      i += 1;
      outDir = path.resolve(cwd, argv[i]);
    } else if (arg.startsWith("--out=")) {
      const value = arg.slice("--out=".length);
      if (!value) throw new Error("--out requires a directory");
      outDir = path.resolve(cwd, value);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { help, outDir };
}

export function computeSha256(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

export function formatSha256Line(hex, basename) {
  return `${hex}  ${basename}`;
}

export function normalizeTarballEntry(entry) {
  let s = String(entry).trim();
  s = s.replace(/^\.\//, "");
  if (s === "package" || s === "package/") return "";
  if (s.startsWith("package/")) s = s.slice("package/".length);
  return s.replace(/\/+$/, "");
}

function forbiddenArtifactReason(entry) {
  const segments = entry.split("/");
  if (segments.includes("__pycache__")) return "__pycache__";
  if (entry.endsWith(".pyc")) return ".pyc";
  if (segments.includes("node_modules")) return "node_modules";
  return null;
}

export function validateTarballEntries(packageName, entries, { expectedSkillNames = null } = {}) {
  const errors = [];
  const normalized = [];
  for (const raw of entries) {
    const entry = normalizeTarballEntry(raw);
    if (!entry) continue;
    normalized.push(entry);
    const reason = forbiddenArtifactReason(entry);
    if (reason) errors.push(`${packageName}: tarball contains forbidden artifact (${reason}): ${entry}`);
  }

  const skillNames = [];
  for (const entry of normalized) {
    const m = entry.match(/^skills\/([^/]+)\/SKILL\.md$/);
    if (m) skillNames.push(m[1]);
  }
  const uniqueSkillNames = new Set(skillNames);
  if (skillNames.length !== 101 || uniqueSkillNames.size !== 101) {
    errors.push(`${packageName}: expected exactly 101 skills/<name>/SKILL.md entries, got ${skillNames.length} (${uniqueSkillNames.size} unique)`);
  }
  if (expectedSkillNames) {
    const expectedSet = new Set(expectedSkillNames);
    if (expectedSet.size !== uniqueSkillNames.size || [...expectedSet].some((name) => !uniqueSkillNames.has(name))) {
      errors.push(`${packageName}: tarball skill names differ from skills.manifest.json`);
    }
  }

  const spec = PACKAGE_SPECS.find((s) => s.packageName === packageName);
  if (!spec) {
    errors.push(`unknown package name for tarball validation: ${packageName}`);
    return errors;
  }
  const fileSet = new Set(normalized);
  for (const required of spec.required) {
    if (!fileSet.has(required)) errors.push(`${packageName}: tarball is missing required entry: package/${required}`);
  }
  for (const alternatives of spec.requiredAny) {
    if (!alternatives.some((alt) => fileSet.has(alt))) {
      errors.push(`${packageName}: tarball is missing one of required entries: ${alternatives.join(", ")}`);
    }
  }

  if (packageName === "dsh-pm-mode") {
    const forbiddenPrefixes = ["packages/", "src/", "docs/", "tests/", "release/"];
    for (const entry of normalized) {
      for (const prefix of forbiddenPrefixes) {
        if (entry === prefix.slice(0, -1) || entry.startsWith(prefix)) {
          errors.push(`${packageName}: root tarball must not contain multi-host path: package/${entry}`);
        }
      }
      if (/^scripts\/(build-hosts|validate-hosts|pack-release)\.mjs$/.test(entry)) {
        errors.push(`${packageName}: root tarball must not contain multi-host tooling: package/${entry}`);
      }
    }
    for (const required of ["cordis.patch.yml", "package.json", "LICENSE"]) {
      if (!fileSet.has(required)) errors.push(`${packageName}: root tarball missing ${required}`);
    }
  }

  if (packageName === "pm-mode-opencode" && !fileSet.has("src/index.mjs")) {
    errors.push(`${packageName}: tarball missing package/src/index.mjs`);
  }
  if (packageName === "pm-mode-pi" && !fileSet.has("src/extension.ts")) {
    errors.push(`${packageName}: tarball missing package/src/extension.ts`);
  }
  if (packageName === "pm-mode-mcode") {
    for (const required of [
      ".minimax-plugin/plugin.json",
      "icon.png",
      "hooks/pm-hook.mjs",
      "hooks/hooks.json",
      "scripts/install.mjs",
    ]) {
      if (!fileSet.has(required)) errors.push(`${packageName}: tarball missing package/${required}`);
    }
  }

  return errors;
}

function runChild(command, args, options, label) {
  const result = spawnSync(command, args, options);
  if (result.error) {
    return { ok: false, message: `${label} failed to start: ${result.error.message}` };
  }
  if (result.status !== 0) {
    return { ok: false, message: `${label} exited with status ${result.status}` };
  }
  return { ok: true, stdout: result.stdout || "", stderr: result.stderr || "" };
}

function fail(stderr, message) {
  stderr.write(`[pack-release] ERROR: ${message}\n`);
  return 1;
}

export function runPackRelease(repoRoot = DEFAULT_ROOT, argv = [], { stdout = process.stdout, stderr = process.stderr, cwd = process.cwd() } = {}) {
  let args;
  try {
    args = parsePackReleaseArgs(argv, { cwd, repoRoot });
  } catch (error) {
    return fail(stderr, error.message);
  }
  if (args.help) {
    stdout.write(USAGE);
    return 0;
  }

  const build = runChild(
    process.execPath,
    [path.join(repoRoot, "scripts", "build-hosts.mjs")],
    { cwd: repoRoot, stdio: "inherit" },
    "build-hosts.mjs"
  );
  if (!build.ok) return fail(stderr, build.message);

  const validate = runChild(
    process.execPath,
    [path.join(repoRoot, "scripts", "validate-hosts.mjs")],
    { cwd: repoRoot, stdio: "inherit" },
    "validate-hosts.mjs"
  );
  if (!validate.ok) return fail(stderr, validate.message);

  try {
    assertSourceEntriesExist(repoRoot);
  } catch (error) {
    stderr.write(`[pack-release] ERROR: ${error.message}\n`);
    return 1;
  }

  const npmInvocation = resolveNpmInvocation();
  let outDirReal;
  try {
    outDirReal = assertSafeOutputDir(args.outDir);
  } catch (error) {
    return fail(stderr, error.message);
  }
  const tarballs = [];
  for (const spec of PACKAGE_SPECS) {
    const pkgDir = path.resolve(repoRoot, spec.dir);
    const pkgJsonPath = path.join(pkgDir, "package.json");
    if (!fs.existsSync(pkgJsonPath)) return fail(stderr, `missing package.json in ${spec.dir}`);
    let pkg;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    } catch (error) {
      return fail(stderr, `cannot parse ${pkgJsonPath}: ${error.message}`);
    }
    if (pkg.name !== spec.packageName) {
      return fail(stderr, `package.json name mismatch in ${spec.dir}: expected ${spec.packageName}, got ${pkg.name}`);
    }
    const tarballName = `${pkg.name}-${pkg.version}.tgz`;
    const tarballPath = path.join(outDirReal, tarballName);
    try {
      preparePackTarget(tarballPath);
    } catch (error) {
      return fail(stderr, error.message);
    }

    const pack = spawnSync(
      npmInvocation.command,
      [...npmInvocation.argsPrefix, "pack", "--pack-destination", outDirReal],
      {
        cwd: pkgDir,
        encoding: "utf8",
        shell: npmInvocation.shell === true,
      }
    );
    if (pack.error) return fail(stderr, `npm pack failed in ${spec.dir}: ${pack.error.message}`);
    if (pack.status !== 0) {
      stderr.write(pack.stderr || "");
      stderr.write(pack.stdout || "");
      return fail(stderr, `npm pack failed in ${spec.dir} with status ${pack.status}`);
    }
    let packedTarballPath = tarballPath;
    let directStat = null;
    try {
      directStat = lstatOrNull(tarballPath);
    } catch (error) {
      return fail(stderr, error.message);
    }
    if (!directStat) {
      const candidate = String(pack.stdout || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => path.resolve(outDirReal, path.basename(line)))
        .find((candidatePath) => {
          try {
            return lstatOrNull(candidatePath) !== null;
          } catch {
            return false;
          }
        });
      if (!candidate) {
        return fail(stderr, `npm pack did not produce expected tarball ${tarballPath}`);
      }
      packedTarballPath = candidate;
    }
    let validatedTarballPath;
    try {
      validatedTarballPath = assertPackedTarball(packedTarballPath, outDirReal);
    } catch (error) {
      return fail(stderr, error.message);
    }
    tarballs.push({ spec, tarballPath: validatedTarballPath });
  }

  let manifestNames = [];
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "skills.manifest.json"), "utf8"));
    manifestNames = manifest.skills.map((s) => s.name);
  } catch (error) {
    return fail(stderr, `cannot read skills.manifest.json: ${error.message}`);
  }

  const validationErrors = [];
  for (const { spec, tarballPath } of tarballs) {
    const tar = spawnSync("tar", ["-tzf", tarballPath], { encoding: "utf8" });
    if (tar.error) {
      if (tar.error.code === "ENOENT") {
        validationErrors.push(
          `${spec.packageName}: tar command not found; install a tar implementation (available on Linux/macOS CI) and rerun pack-release`
        );
      } else {
        validationErrors.push(`${spec.packageName}: tar failed to start: ${tar.error.message}`);
      }
      continue;
    }
    if (tar.status !== 0) {
      validationErrors.push(`${spec.packageName}: tar -tzf failed: ${(tar.stderr || "").trim()}`);
      continue;
    }
    const entries = String(tar.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    validationErrors.push(
      ...validateTarballEntries(spec.packageName, entries, { expectedSkillNames: manifestNames })
    );
  }
  if (validationErrors.length > 0) {
    stderr.write(`[pack-release] tarball validation FAILED (${validationErrors.length} error(s)):\n`);
    for (const error of validationErrors) stderr.write(`  - ${error}\n`);
    return 1;
  }

  const shaLines = [];
  const summaryRows = [];
  for (const { tarballPath } of tarballs) {
    const hex = computeSha256(tarballPath);
    const basename = path.basename(tarballPath);
    shaLines.push(formatSha256Line(hex, basename));
    summaryRows.push({ path: tarballPath, bytes: fs.statSync(tarballPath).size, hex });
  }
  let sumsPath;
  try {
    sumsPath = writeSha256Sums(outDirReal, shaLines);
  } catch (error) {
    return fail(stderr, error.message);
  }
  summaryRows.push({ path: sumsPath, bytes: fs.statSync(sumsPath).size, hex: null });

  stdout.write("[pack-release] release artifacts:\n");
  for (const row of summaryRows) {
    stdout.write(`  ${row.path} (${row.bytes} bytes${row.hex ? `, sha256 ${row.hex}` : ""})\n`);
  }
  stdout.write(`[pack-release] PASS: ${tarballs.length} tarballs + SHA256SUMS.txt written\n`);
  return 0;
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
  process.exitCode = runPackRelease(DEFAULT_ROOT, process.argv.slice(2));
}
