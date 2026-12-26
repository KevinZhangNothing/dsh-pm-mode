#!/usr/bin/env node
/**
 * Offline, dependency-free local installer for the PM Mode (Preview) plugin
 * of MiniMax Code (MCode).
 *
 * MCode's public build scans direct real subdirectories of <dataDir>/plugins
 * as native local plugins and copies them into a read-only hook snapshot under
 * <dataDir>/v2/plugin-hook-cache. This script performs a safe, auditable copy
 * of the package whitelist into <dataDir>/plugins/pm-mode with ownership
 * checks, atomic replacement and no automatic calls to `mcode`.
 *
 * Only Node built-in modules are used.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const DEFAULT_SOURCE_DIR = path.resolve(path.dirname(SCRIPT_PATH), "..");

export const PLUGIN_NAME = "pm-mode";
export const PLUGIN_ID = "pm-mode@local";
export const PLUGIN_DIR_NAME = "pm-mode";
export const PACKAGE_MARKER_NAME = ".pm-mode-package.json";
export const PACKAGE_MARKER_ID = "pm-mode-mcode";
export const EXPECTED_SKILL_COUNT = 101;

/** Files and directories copied into <dataDir>/plugins/pm-mode. */
export const WHITELIST_ENTRIES = Object.freeze([
  ".minimax-plugin",
  "hooks",
  "skills",
  "icon.png",
  "persona.md",
  ".pm-mode-package.json",
  "README.md",
  "LICENSE.md",
  "LICENSE-MIT",
  "LICENSE-CC-BY-NC-SA-4.0",
  "THIRD_PARTY_NOTICES.md",
]);

export const USAGE = `Usage: node scripts/install.mjs [options]

Install, upgrade, preview or remove the PM Mode (Preview) plugin for MiniMax Code.
The plugin is copied into <dataDir>/plugins/pm-mode (MCode's native local plugin
directory). This script never calls mcode, never edits config.yaml or sqlite,
and never touches MCode's own v2/plugin-hook-cache directory.

Options:
  --install             Install or upgrade the plugin (default when --dry-run is given)
  --uninstall           Remove the installed plugin (mutually exclusive with --install)
  --dry-run             Print the plan without creating or modifying anything
  --data-dir <path>     MCode data directory
                        (precedence: --data-dir > MINIMAX_DATA_DIR > ~/.minimax)
  --source <dir>        Source plugin directory (default: package root next to scripts/)
  --help, -h            Show this help and exit 0

Examples:
  node scripts/install.mjs --install
  node scripts/install.mjs --install --dry-run
  node scripts/install.mjs --install --data-dir /tmp/mcode-home
  node scripts/install.mjs --uninstall --data-dir=/tmp/mcode-home

Exit codes:
  0  success (including idempotent uninstall when nothing is installed, and --help)
  1  validation or ownership failure (nothing was modified)
  2  invalid arguments or usage error
`;

const IGNORED_NAMES = new Set(["__pycache__", ".DS_Store"]);

function isIgnoredName(name) {
  return IGNORED_NAMES.has(name) || name.endsWith(".pyc");
}

function errorMessage(error) {
  if (error && typeof error === "object" && typeof error.message === "string") return error.message;
  return String(error);
}

function readJsonFile(absPath) {
  return JSON.parse(fs.readFileSync(absPath, "utf8"));
}

function isRegularFileNoSymlink(absPath) {
  try {
    const st = fs.lstatSync(absPath);
    return st.isFile() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

export function formatCommandPrefix(dataDir, platform = process.platform) {
  const defaultDataDir = path.join(os.homedir(), ".minimax");
  if (path.resolve(dataDir) === path.resolve(defaultDataDir)) return "";
  if (platform === "win32") return "";
  return `MINIMAX_DATA_DIR=${JSON.stringify(dataDir)} `;
}

export function formatWindowsEnvHint(dataDir, platform = process.platform) {
  if (platform !== "win32") return "";
  const defaultDataDir = path.join(os.homedir(), ".minimax");
  if (path.resolve(dataDir) === path.resolve(defaultDataDir)) return "";
  const quoted = `'${String(dataDir).replace(/'/g, "''")}'`;
  return `  # PowerShell: $env:MINIMAX_DATA_DIR = ${quoted}  (run this first when using a non-default data dir)`;
}

/**
 * Parse CLI arguments. Throws Error on invalid usage; caller maps that to exit 2.
 */
export function parseInstallArgs(argv, { env = process.env, cwd = process.cwd(), homedir = os.homedir() } = {}) {
  const args = Array.isArray(argv) ? argv : [];
  let wantInstall = false;
  let wantUninstall = false;
  let dryRun = false;
  let help = false;
  let dataDirArg = null;
  let sourceArg = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--install") {
      wantInstall = true;
    } else if (arg === "--uninstall") {
      wantUninstall = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--data-dir") {
      if (i + 1 >= args.length) throw new Error("--data-dir requires a directory path");
      i += 1;
      dataDirArg = args[i];
    } else if (arg.startsWith("--data-dir=")) {
      const value = arg.slice("--data-dir=".length);
      if (!value) throw new Error("--data-dir requires a directory path");
      dataDirArg = value;
    } else if (arg === "--source") {
      if (i + 1 >= args.length) throw new Error("--source requires a directory path");
      i += 1;
      sourceArg = args[i];
    } else if (arg.startsWith("--source=")) {
      const value = arg.slice("--source=".length);
      if (!value) throw new Error("--source requires a directory path");
      sourceArg = value;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  if (help) {
    return { help: true, action: "help", dryRun, dataDir: null, sourceDir: null };
  }
  if (wantInstall && wantUninstall) {
    throw new Error("--install and --uninstall are mutually exclusive");
  }

  let action;
  if (wantUninstall) action = "uninstall";
  else if (wantInstall) action = "install";
  else if (dryRun) action = "install";
  else action = "help";

  const envDataDir =
    typeof env.MINIMAX_DATA_DIR === "string" && env.MINIMAX_DATA_DIR.trim() ? env.MINIMAX_DATA_DIR.trim() : null;
  const dataDir = path.resolve(cwd, dataDirArg ?? envDataDir ?? path.join(homedir, ".minimax"));
  const sourceDir = path.resolve(cwd, sourceArg ?? DEFAULT_SOURCE_DIR);

  return { help: false, action, dryRun, dataDir, sourceDir };
}

export function planPaths({ dataDir, sourceDir }) {
  const resolvedDataDir = path.resolve(dataDir);
  const resolvedSourceDir = path.resolve(sourceDir);
  const pluginsDir = path.join(resolvedDataDir, "plugins");
  const targetDir = path.join(pluginsDir, PLUGIN_DIR_NAME);
  return {
    dataDir: resolvedDataDir,
    sourceDir: resolvedSourceDir,
    pluginsDir,
    targetDir,
  };
}

/**
 * Preflight the source tree. Runs for both real installs and --dry-run.
 * Rejects symlinks anywhere in the whitelisted trees and validates structure.
 */
export function preflightSource(sourceDir, { whitelist = WHITELIST_ENTRIES } = {}) {
  const errors = [];
  const resolvedSource = path.resolve(sourceDir);
  let rootStat = null;
  try {
    rootStat = fs.lstatSync(resolvedSource);
  } catch {
    errors.push(`source directory not found: ${resolvedSource}`);
    return { ok: false, errors, fileCount: 0, entryNames: [] };
  }
  if (rootStat.isSymbolicLink()) {
    errors.push(`source directory must not be a symlink: ${resolvedSource}`);
    return { ok: false, errors, fileCount: 0, entryNames: [] };
  }
  if (!rootStat.isDirectory()) {
    errors.push(`source path is not a directory: ${resolvedSource}`);
    return { ok: false, errors, fileCount: 0, entryNames: [] };
  }

  const symlinks = [];
  const missing = [];
  let fileCount = 0;

  function scanTree(absPath, relPath) {
    const st = fs.lstatSync(absPath);
    if (st.isSymbolicLink()) {
      symlinks.push(relPath);
      return;
    }
    if (st.isDirectory()) {
      const names = fs.readdirSync(absPath).sort();
      for (const name of names) {
        if (isIgnoredName(name)) continue;
        scanTree(path.join(absPath, name), `${relPath}/${name}`);
      }
      return;
    }
    if (st.isFile()) {
      fileCount += 1;
    }
  }

  for (const rel of whitelist) {
    const abs = path.join(resolvedSource, rel);
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch {
      missing.push(rel);
      continue;
    }
    if (st.isSymbolicLink()) {
      symlinks.push(rel);
      continue;
    }
    if (!st.isDirectory() && !st.isFile()) {
      errors.push(`unsupported source entry type: ${rel}`);
      continue;
    }
    scanTree(abs, rel);
  }

  if (missing.length > 0) {
    errors.push(
      `source is missing required entries: ${missing.join(", ")} (run "npm run build:hosts" in the repository first)`
    );
  }
  if (symlinks.length > 0) {
    errors.push(`source contains symlinks (refusing to install): ${symlinks.join(", ")}`);
  }

  const entryNames = [];
  const pluginJsonPath = path.join(resolvedSource, ".minimax-plugin", "plugin.json");
  if (isRegularFileNoSymlink(pluginJsonPath)) {
    try {
      const plugin = readJsonFile(pluginJsonPath);
      if (!plugin || plugin.name !== PLUGIN_NAME) {
        errors.push(`.minimax-plugin/plugin.json must declare name "${PLUGIN_NAME}"`);
      } else if (Array.isArray(plugin.skills)) {
        const re = /^skills\/([a-z0-9]+(?:-[a-z0-9]+)*)\/SKILL\.md$/;
        const seen = new Set();
        for (const item of plugin.skills) {
          if (typeof item !== "string") continue;
          const match = re.exec(item);
          if (match && !seen.has(match[1])) {
            seen.add(match[1]);
            entryNames.push(match[1]);
          }
        }
      }
    } catch (error) {
      errors.push(`cannot parse .minimax-plugin/plugin.json: ${errorMessage(error)}`);
    }
  } else if (!missing.includes(".minimax-plugin")) {
    errors.push(".minimax-plugin/plugin.json is missing or not a regular file");
  }

  for (const rel of ["hooks/hooks.json", "hooks/pm-hook.mjs"]) {
    if (!isRegularFileNoSymlink(path.join(resolvedSource, rel))) {
      errors.push(`source is missing required regular file: ${rel}`);
    }
  }

  const markerPath = path.join(resolvedSource, PACKAGE_MARKER_NAME);
  if (isRegularFileNoSymlink(markerPath)) {
    try {
      const marker = readJsonFile(markerPath);
      if (!marker || marker.package !== PACKAGE_MARKER_ID) {
        errors.push(`${PACKAGE_MARKER_NAME} must declare package "${PACKAGE_MARKER_ID}"`);
      }
    } catch (error) {
      errors.push(`cannot parse ${PACKAGE_MARKER_NAME}: ${errorMessage(error)}`);
    }
  }

  const skillsDir = path.join(resolvedSource, "skills");
  if (!missing.includes("skills") && !symlinks.includes("skills")) {
    try {
      const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
      const skillNames = [];
      for (const entry of entries) {
        if (isIgnoredName(entry.name)) continue;
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        const skillFile = path.join(skillsDir, entry.name, "SKILL.md");
        if (isRegularFileNoSymlink(skillFile)) skillNames.push(entry.name);
      }
      if (skillNames.length !== EXPECTED_SKILL_COUNT) {
        errors.push(
          `skills/ must contain exactly ${EXPECTED_SKILL_COUNT} <name>/SKILL.md files, found ${skillNames.length}`
        );
      }
    } catch (error) {
      errors.push(`cannot read skills/: ${errorMessage(error)}`);
    }
  }

  return { ok: errors.length === 0, errors, fileCount, entryNames };
}

/**
 * Ownership check for an existing target directory. Requires both the marker
 * file with package "pm-mode-mcode" and plugin.json with name "pm-mode".
 * Symlinks and non-directories are never considered owned.
 */
export function checkOwnership(targetDir) {
  let st;
  try {
    st = fs.lstatSync(targetDir);
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return { exists: false, isDirectory: false, isSymlink: false, owned: false, markerOk: false, pluginOk: false };
    }
    throw error;
  }
  if (st.isSymbolicLink()) {
    return { exists: true, isDirectory: false, isSymlink: true, owned: false, markerOk: false, pluginOk: false };
  }
  if (!st.isDirectory()) {
    return { exists: true, isDirectory: false, isSymlink: false, owned: false, markerOk: false, pluginOk: false };
  }
  let markerOk = false;
  let pluginOk = false;
  const markerPath = path.join(targetDir, PACKAGE_MARKER_NAME);
  if (isRegularFileNoSymlink(markerPath)) {
    try {
      const marker = readJsonFile(markerPath);
      markerOk = Boolean(marker && marker.package === PACKAGE_MARKER_ID);
    } catch {
      markerOk = false;
    }
  }
  const pluginJsonPath = path.join(targetDir, ".minimax-plugin", "plugin.json");
  if (isRegularFileNoSymlink(pluginJsonPath)) {
    try {
      const plugin = readJsonFile(pluginJsonPath);
      pluginOk = Boolean(plugin && plugin.name === PLUGIN_NAME);
    } catch {
      pluginOk = false;
    }
  }
  return {
    exists: true,
    isDirectory: true,
    isSymlink: false,
    owned: markerOk && pluginOk,
    markerOk,
    pluginOk,
  };
}

/**
 * Recursively normalize permissions: directories 0755, files 0644. Refuses
 * any symlink found in the tree.
 */
export function normalizeTreePermissions(rootDir) {
  let files = 0;
  let dirs = 0;
  function walk(absPath) {
    const st = fs.lstatSync(absPath);
    if (st.isSymbolicLink()) throw new Error(`refusing symlink in copied tree: ${absPath}`);
    if (st.isDirectory()) {
      fs.chmodSync(absPath, 0o755);
      dirs += 1;
      for (const name of fs.readdirSync(absPath).sort()) {
        walk(path.join(absPath, name));
      }
      return;
    }
    if (st.isFile()) {
      fs.chmodSync(absPath, 0o644);
      files += 1;
    }
  }
  walk(rootDir);
  return { files, dirs };
}

function copyFilter(src) {
  const base = path.basename(src);
  if (isIgnoredName(base)) return false;
  if (fs.lstatSync(src).isSymbolicLink()) {
    throw new Error(`refusing to copy symlink: ${src}`);
  }
  return true;
}

/**
 * Copy the whitelisted source entries into destDir, skipping __pycache__,
 * *.pyc and .DS_Store, then normalize permissions. No symlinks are copied.
 */
export function copyPluginTree(sourceDir, destDir, { whitelist = WHITELIST_ENTRIES } = {}) {
  const resolvedSource = path.resolve(sourceDir);
  const resolvedDest = path.resolve(destDir);
  fs.mkdirSync(resolvedDest, { recursive: true, mode: 0o755 });
  for (const rel of whitelist) {
    const src = path.join(resolvedSource, rel);
    const st = fs.lstatSync(src);
    if (st.isSymbolicLink()) throw new Error(`refusing to copy symlink: ${rel}`);
    const dest = path.join(resolvedDest, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o755 });
    fs.cpSync(src, dest, { recursive: true, dereference: false, filter: copyFilter });
  }
  const { files, dirs } = normalizeTreePermissions(resolvedDest);
  return { fileCount: files, dirCount: Math.max(0, dirs - 1) };
}

/**
 * Recursively remove a tree, restoring owner write permission first so that
 * read-only snapshots/copies can be deleted. Never follows symlinks.
 */
export function removeTreeForce(targetPath) {
  let st;
  try {
    st = fs.lstatSync(targetPath);
  } catch (error) {
    if (error && error.code === "ENOENT") return;
    throw error;
  }
  if (st.isSymbolicLink()) {
    fs.unlinkSync(targetPath);
    return;
  }
  if (st.isDirectory()) {
    try {
      fs.chmodSync(targetPath, 0o700);
    } catch {
      // best effort; rmdir will surface real permission errors
    }
    for (const name of fs.readdirSync(targetPath)) {
      removeTreeForce(path.join(targetPath, name));
    }
    fs.rmdirSync(targetPath);
    return;
  }
  try {
    fs.chmodSync(targetPath, 0o600);
  } catch {
    // best effort before unlink
  }
  fs.unlinkSync(targetPath);
}

/**
 * Read-only validation that <dataDir>/plugins is either absent (allowed unless
 * mustExist) or a real directory. Never follows a symlinked plugins directory,
 * so uninstall/dry-run cannot be redirected into an external directory.
 */
export function assertRealPluginsDir(pluginsDir, { mustExist = false } = {}) {
  let st = null;
  try {
    st = fs.lstatSync(pluginsDir);
  } catch (error) {
    if (error && error.code === "ENOENT") {
      if (mustExist) throw new Error(`plugins directory does not exist: ${pluginsDir}`);
      return { exists: false };
    }
    throw error;
  }
  if (st.isSymbolicLink()) throw new Error(`refusing symlinked plugins directory: ${pluginsDir}`);
  if (!st.isDirectory()) throw new Error(`plugins path exists but is not a directory: ${pluginsDir}`);
  return { exists: true };
}

function ensureRealPluginsDir(pluginsDir) {
  const { exists } = assertRealPluginsDir(pluginsDir);
  if (exists) return;
  fs.mkdirSync(pluginsDir, { recursive: true, mode: 0o755 });
  assertRealPluginsDir(pluginsDir, { mustExist: true });
  try {
    fs.chmodSync(pluginsDir, 0o755);
  } catch {
    // keep going; permissions are not critical for the parent directory
  }
}

function writeLine(stream, line) {
  stream.write(`${line}\n`);
}

export const STALE_ARTIFACT_RE = /^\.pm-mode\.(?:staging|backup)-\d+-[0-9a-f]{16}$/;
export const STALE_ARTIFACT_MAX_AGE_MS = 5 * 60 * 1000;

function pathExistsNoFollow(targetPath) {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove stale `.pm-mode.staging-*` / `.pm-mode.backup-*` directories left
 * behind by a killed installer (e.g. SIGKILL). Only strictly matched names are
 * considered, symlinks and non-directories are never touched, and candidates
 * younger than maxAgeMs are kept so a concurrently running installer is safe.
 * When an expired verified backup is found while targetDir is missing and
 * restoreMissingTarget is true, the backup is restored to targetDir instead of
 * being deleted; uninstall passes restoreMissingTarget=false so it never
 * resurrects a backup into the target it is about to remove.
 */
export function cleanupStaleStagingAndBackups(
  pluginsDir,
  {
    targetDir = null,
    restoreMissingTarget = true,
    now = Date.now(),
    maxAgeMs = STALE_ARTIFACT_MAX_AGE_MS,
    stdout = process.stdout,
    stderr = process.stderr,
  } = {}
) {
  const result = { cleaned: [], recovered: [], kept: [] };
  let entries;
  try {
    entries = fs.readdirSync(pluginsDir, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries) {
    if (!STALE_ARTIFACT_RE.test(entry.name)) continue;
    const candidate = path.join(pluginsDir, entry.name);
    let stat;
    try {
      stat = fs.lstatSync(candidate);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
    if (now - stat.mtimeMs < maxAgeMs) {
      result.kept.push(entry.name);
      continue;
    }
    const isBackup = entry.name.startsWith(".pm-mode.backup-");
    if (
      isBackup &&
      restoreMissingTarget &&
      targetDir &&
      !pathExistsNoFollow(targetDir) &&
      checkOwnership(candidate).owned
    ) {
      try {
        fs.renameSync(candidate, targetDir);
        result.recovered.push(entry.name);
        writeLine(stdout, `[install] recovered interrupted backup -> ${targetDir} (from ${entry.name})`);
        continue;
      } catch (error) {
        result.kept.push(entry.name);
        writeLine(
          stderr,
          `[install] WARNING: failed to recover interrupted backup ${candidate} -> ${targetDir}: ${errorMessage(error)}; keeping backup`
        );
        continue;
      }
    }
    try {
      removeTreeForce(candidate);
      result.cleaned.push(entry.name);
      writeLine(
        stdout,
        `[install] cleaned stale ${isBackup ? "backup" : "staging"} leftover: ${entry.name}`
      );
    } catch (error) {
      result.kept.push(entry.name);
      writeLine(stderr, `[install] WARNING: failed to remove stale leftover ${candidate}: ${errorMessage(error)}`);
    }
  }
  return result;
}

function printOwnershipRefusal(stream, targetDir, ownership) {
  if (ownership.isSymlink) {
    writeLine(stream, `[install] ERROR: refusing to touch symlinked target: ${targetDir}`);
    return;
  }
  if (!ownership.isDirectory) {
    writeLine(stream, `[install] ERROR: target exists but is not a directory: ${targetDir}`);
    return;
  }
  writeLine(
    stream,
    `[install] ERROR: existing directory is not a verified pm-mode install (markerOk=${ownership.markerOk}, pluginOk=${ownership.pluginOk}): ${targetDir}`
  );
  writeLine(
    stream,
    `[install] refusing to overwrite or remove it; remove it manually after confirming it is yours.`
  );
}

export function installPlugin({
  sourceDir,
  dataDir,
  dryRun = false,
  platform = process.platform,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  const paths = planPaths({ dataDir, sourceDir });
  const preflight = preflightSource(paths.sourceDir);
  if (!preflight.ok) {
    for (const error of preflight.errors) writeLine(stderr, `[install] preflight error: ${error}`);
    return 1;
  }
  try {
    assertRealPluginsDir(paths.pluginsDir);
  } catch (error) {
    writeLine(stderr, `[install] ERROR: ${errorMessage(error)}`);
    return 1;
  }
  let ownership = checkOwnership(paths.targetDir);
  if (ownership.exists && !ownership.owned) {
    printOwnershipRefusal(stderr, paths.targetDir, ownership);
    return 1;
  }

  if (dryRun) {
    writeLine(stdout, `[dry-run] action: install`);
    writeLine(stdout, `[dry-run] source: ${paths.sourceDir}`);
    writeLine(stdout, `[dry-run] target: ${paths.targetDir}`);
    writeLine(stdout, `[dry-run] files to copy: ${preflight.fileCount}`);
    writeLine(stdout, `[dry-run] native entries: ${preflight.entryNames.length}`);
    writeLine(
      stdout,
      `[dry-run] existing target: ${ownership.exists ? "verified pm-mode install (would be replaced atomically)" : "none"}`
    );
    writeLine(stdout, `[dry-run] no files or directories were created or modified`);
    return 0;
  }

  cleanupStaleStagingAndBackups(paths.pluginsDir, { targetDir: paths.targetDir, stdout, stderr });
  ownership = checkOwnership(paths.targetDir);
  if (ownership.exists && !ownership.owned) {
    printOwnershipRefusal(stderr, paths.targetDir, ownership);
    return 1;
  }

  const suffix = `${process.pid}-${crypto.randomBytes(8).toString("hex")}`;
  const stagingDir = path.join(paths.pluginsDir, `.pm-mode.staging-${suffix}`);
  const backupDir = path.join(paths.pluginsDir, `.pm-mode.backup-${suffix}`);
  let stagingCreated = false;
  let backupMoved = false;
  let copied = { fileCount: 0, dirCount: 0 };

  try {
    ensureRealPluginsDir(paths.pluginsDir);
    fs.mkdirSync(stagingDir, { mode: 0o755 });
    stagingCreated = true;
    copied = copyPluginTree(paths.sourceDir, stagingDir);

    if (ownership.exists) {
      fs.renameSync(paths.targetDir, backupDir);
      backupMoved = true;
    }
    try {
      fs.renameSync(stagingDir, paths.targetDir);
      stagingCreated = false;
    } catch (renameError) {
      if (backupMoved) {
        try {
          fs.renameSync(backupDir, paths.targetDir);
          backupMoved = false;
        } catch (restoreError) {
          writeLine(
            stderr,
            `[install] ERROR: failed to restore backup ${backupDir} -> ${paths.targetDir}: ${errorMessage(restoreError)}`
          );
        }
      }
      throw renameError;
    }

    if (backupMoved) {
      const backupToRemove = backupDir;
      backupMoved = false;
      try {
        removeTreeForce(backupToRemove);
      } catch (cleanupError) {
        writeLine(stderr, `[install] ERROR: installed but failed to remove backup ${backupToRemove}: ${errorMessage(cleanupError)}`);
        return 1;
      }
    }

    const prefix = formatCommandPrefix(paths.dataDir, platform);
    const windowsEnvHint = formatWindowsEnvHint(paths.dataDir, platform);
    writeLine(stdout, `[install] installed ${PLUGIN_NAME} (Preview) for MiniMax Code`);
    writeLine(stdout, `  source:   ${paths.sourceDir}`);
    writeLine(stdout, `  target:   ${paths.targetDir}`);
    writeLine(stdout, `  files:    ${copied.fileCount} copied (${preflight.fileCount} source files)`);
    writeLine(stdout, `  entries:  ${preflight.entryNames.length} native skills in .minimax-plugin/plugin.json`);
    writeLine(stdout, `  skills:   ${EXPECTED_SKILL_COUNT} skills on disk (24 entries + 77 internal helpers)`);
    writeLine(stdout, `Next steps (run these yourself; the installer never calls mcode):`);
    if (windowsEnvHint) writeLine(stdout, windowsEnvHint);
    writeLine(stdout, `  ${prefix}mcode plugin list --available --json   # expect ${PLUGIN_ID}, enabled: true, skillCount: 24`);
    writeLine(stdout, `  ${prefix}mcode plugin disable ${PLUGIN_ID}`);
    writeLine(stdout, `  ${prefix}mcode plugin enable ${PLUGIN_ID}`);
    writeLine(stdout, `  # If MCode is running, open a new session or restart MCode to rescan local plugins.`);
    writeLine(stdout, `  # In a session enter PM mode with /pm <request>, /pm-discover ..., or "进入产品经理模式".`);
    writeLine(stdout, `  node ${JSON.stringify(SCRIPT_PATH)} --uninstall --data-dir ${JSON.stringify(paths.dataDir)}`);
    return 0;
  } catch (error) {
    if (stagingCreated) {
      try {
        removeTreeForce(stagingDir);
      } catch {
        // best effort cleanup of our own staging path only
      }
    }
    if (backupMoved) {
      try {
        if (!fs.existsSync(paths.targetDir)) {
          fs.renameSync(backupDir, paths.targetDir);
          backupMoved = false;
        }
      } catch {
        // keep backup intact for manual recovery
      }
      if (backupMoved) {
        writeLine(stderr, `[install] ERROR: backup preserved at ${backupDir}`);
      }
    }
    writeLine(stderr, `[install] ERROR: install failed: ${errorMessage(error)}`);
    return 1;
  }
}

export function uninstallPlugin({ dataDir, dryRun = false, stdout = process.stdout, stderr = process.stderr } = {}) {
  const paths = planPaths({ dataDir, sourceDir: DEFAULT_SOURCE_DIR });
  try {
    assertRealPluginsDir(paths.pluginsDir);
  } catch (error) {
    writeLine(stderr, `[install] ERROR: ${errorMessage(error)}`);
    return 1;
  }
  let ownership;
  try {
    ownership = checkOwnership(paths.targetDir);
  } catch (error) {
    writeLine(stderr, `[install] ERROR: cannot inspect target ${paths.targetDir}: ${errorMessage(error)}`);
    return 1;
  }
  if (ownership.exists && !ownership.owned) {
    printOwnershipRefusal(stderr, paths.targetDir, ownership);
    return 1;
  }
  if (!dryRun) {
    cleanupStaleStagingAndBackups(paths.pluginsDir, {
      targetDir: paths.targetDir,
      restoreMissingTarget: false,
      stdout,
      stderr,
    });
  }
  if (!ownership.exists) {
    writeLine(stdout, `[uninstall] ${PLUGIN_NAME} is not installed at ${paths.targetDir}; nothing to uninstall`);
    return 0;
  }
  if (dryRun) {
    writeLine(stdout, `[dry-run] action: uninstall`);
    writeLine(stdout, `[dry-run] target: ${paths.targetDir}`);
    writeLine(stdout, `[dry-run] verified pm-mode install (would be removed)`);
    writeLine(stdout, `[dry-run] no files or directories were created or modified`);
    return 0;
  }
  try {
    removeTreeForce(paths.targetDir);
  } catch (error) {
    writeLine(stderr, `[install] ERROR: failed to remove ${paths.targetDir}: ${errorMessage(error)}`);
    return 1;
  }
  writeLine(stdout, `[uninstall] removed ${paths.targetDir}`);
  writeLine(
    stdout,
    `[uninstall] note: MCode's own read-only v2/plugin-hook-cache snapshots are managed by MCode and were not touched; they expire on MCode's next scan.`
  );
  return 0;
}

export function runCli(
  argv = process.argv.slice(2),
  { env = process.env, cwd = process.cwd(), homedir = os.homedir(), stdout = process.stdout, stderr = process.stderr } = {}
) {
  let parsed;
  try {
    parsed = parseInstallArgs(argv, { env, cwd, homedir });
  } catch (error) {
    writeLine(stderr, `[install] ERROR: ${errorMessage(error)}`);
    stderr.write(USAGE);
    return 2;
  }
  if (parsed.help || parsed.action === "help") {
    stdout.write(USAGE);
    return 0;
  }
  if (parsed.action === "install") {
    return installPlugin({ sourceDir: parsed.sourceDir, dataDir: parsed.dataDir, dryRun: parsed.dryRun, stdout, stderr });
  }
  return uninstallPlugin({ dataDir: parsed.dataDir, dryRun: parsed.dryRun, stdout, stderr });
}

function isMainModule() {
  const entry = process.argv[1] || "";
  if (!entry) return false;
  if (path.resolve(entry) === SCRIPT_PATH) return true;
  try {
    return fs.realpathSync(entry) === fs.realpathSync(SCRIPT_PATH);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  process.exitCode = runCli(process.argv.slice(2));
}
