/**
 * pm-mode-pi — pure core logic for the Pi PM Mode extension.
 *
 * Zero external dependencies: only Node built-ins. Everything here is either a
 * pure function or a small injectable state machine so that:
 *   - `src/extension.ts` stays a thin assembly layer around Pi APIs;
 *   - `node --test` can exercise the full contract offline without typebox or
 *     `@earendil-works/pi-coding-agent` installed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGE_NAME = "pm-mode-pi";
export const CUSTOM_ENTRY_TYPE = "pm-mode-pi";
export const PM_TOOL_NAME = "pm_skill";
export const PM_COMMAND_NAME = "pm";
export const PERSONA_SECTION_KEY = "pm-mode";
export const STATUS_KEY = "pm-mode-pi";
export const STATUS_TEXT = "📋 PM 模式";
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const INPUT_ENTRY_RE = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\s+([\s\S]*))?$/;
// Strips a leading YAML frontmatter block, tolerating an optional UTF-8 BOM,
// an empty frontmatter block, and a closing delimiter at EOF without newline.
// Used with a non-global String#replace so only the leading block is removed.
export const FRONTMATTER_RE = /^(?:\uFEFF)?---\r?\n(?:[\s\S]*?\r?\n)??---(?:\r?\n|$)/;
export const EMPTY_ARGS_HINT = "（用户未附额外材料，按技能 Default entry mode 与当前上下文已有信息处理）";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PKG_ROOT = path.resolve(MODULE_DIR, "..");

const BUILD_HINT =
  "请先在仓库根目录运行 `npm run build:hosts` 重新生成 Pi 包产物（源码安装时必需）；" +
  "若使用发布 tarball 安装，请重新下载并解压完整包（应包含 pm-manifest.json、persona.md 与 skills/）。";

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function sameToolList(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Synchronously read and validate the generated package assets.
 * @param {{ pkgRoot?: string }} [options]
 * @returns {any}
 */
export function loadPackageData({ pkgRoot = PKG_ROOT } = {}) {
  const manifestPath = path.join(pkgRoot, "pm-manifest.json");
  const personaPath = path.join(pkgRoot, "persona.md");
  const skillsRoot = path.join(pkgRoot, "skills");

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`${PACKAGE_NAME} 缺少 pm-manifest.json（${manifestPath}）。${BUILD_HINT}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${PACKAGE_NAME} 的 pm-manifest.json 无法解析（${manifestPath}）：${message}。${BUILD_HINT}`);
  }
  if (!manifest || typeof manifest !== "object") {
    throw new Error(`${PACKAGE_NAME} 的 pm-manifest.json 内容无效（${manifestPath}）。${BUILD_HINT}`);
  }
  if (manifest.totalSkills !== 101) {
    throw new Error(
      `${PACKAGE_NAME} 的 pm-manifest.json 中 totalSkills 必须为 101，实际为 ${JSON.stringify(manifest.totalSkills)}（${manifestPath}）。${BUILD_HINT}`
    );
  }
  if (!Array.isArray(manifest.userVisibleNames) || manifest.userVisibleNames.length !== 24) {
    throw new Error(
      `${PACKAGE_NAME} 的 pm-manifest.json 中 userVisibleNames 必须是长度 24 的数组（${manifestPath}）。${BUILD_HINT}`
    );
  }
  if (!Array.isArray(manifest.skills) || manifest.skills.length !== 101) {
    throw new Error(
      `${PACKAGE_NAME} 的 pm-manifest.json 中 skills 必须是长度 101 的数组（${manifestPath}）。${BUILD_HINT}`
    );
  }

  const skillNames = [];
  const skillNamesSet = new Set();
  const descriptionByName = new Map();
  for (const entry of manifest.skills) {
    if (!entry || typeof entry.name !== "string" || !SKILL_NAME_RE.test(entry.name)) {
      throw new Error(
        `${PACKAGE_NAME} 的 pm-manifest.json 含非法技能名：${JSON.stringify(entry && entry.name)}（${manifestPath}）。${BUILD_HINT}`
      );
    }
    if (skillNamesSet.has(entry.name)) {
      throw new Error(`${PACKAGE_NAME} 的 pm-manifest.json 含重复技能名：${entry.name}。${BUILD_HINT}`);
    }
    skillNames.push(entry.name);
    skillNamesSet.add(entry.name);
    descriptionByName.set(entry.name, typeof entry.description === "string" ? entry.description : "");
  }

  const userVisibleNames = [];
  const userVisibleSet = new Set();
  for (const name of manifest.userVisibleNames) {
    if (typeof name !== "string" || !skillNamesSet.has(name)) {
      throw new Error(
        `${PACKAGE_NAME} 的 pm-manifest.json 中 userVisibleNames 含未知技能：${JSON.stringify(name)}。${BUILD_HINT}`
      );
    }
    if (userVisibleSet.has(name)) {
      throw new Error(`${PACKAGE_NAME} 的 pm-manifest.json 中 userVisibleNames 含重复技能：${name}。${BUILD_HINT}`);
    }
    userVisibleNames.push(name);
    userVisibleSet.add(name);
  }

  if (!fs.existsSync(personaPath)) {
    throw new Error(`${PACKAGE_NAME} 缺少 persona.md（${personaPath}）。${BUILD_HINT}`);
  }
  const personaText = fs.readFileSync(personaPath, "utf8");
  if (!personaText.trim()) {
    throw new Error(`${PACKAGE_NAME} 的 persona.md 为空（${personaPath}）。${BUILD_HINT}`);
  }
  if (!personaText.includes("## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）")) {
    throw new Error(
      `${PACKAGE_NAME} 的 persona.md 缺少「内嵌技能索引」段落，产物可能已损坏（${personaPath}）。${BUILD_HINT}`
    );
  }

  const missing = [];
  for (const name of skillNames) {
    const skillFile = path.join(skillsRoot, name, "SKILL.md");
    if (!fs.existsSync(skillFile)) missing.push(name);
  }
  if (missing.length > 0) {
    const sample = missing.slice(0, 5).join(", ");
    throw new Error(
      `${PACKAGE_NAME} 缺少 ${missing.length} 个内置技能文件（例如 ${sample}${missing.length > 5 ? " 等" : ""}），` +
        `预期目录：${skillsRoot}。${BUILD_HINT}`
    );
  }

  return {
    pkgRoot,
    skillsRoot,
    manifest,
    personaText,
    skillNames,
    skillNamesSet,
    userVisibleNames,
    userVisibleSet,
    descriptionByName,
    totalSkills: 101,
    userInvocableCount: 24,
    modelOnlyCount: 77,
  };
}

/**
 * Strip a leading YAML frontmatter block and trim surrounding whitespace.
 * @param {unknown} raw
 * @returns {string}
 */
export function stripFrontmatter(raw) {
  return String(raw ?? "")
    .replace(FRONTMATTER_RE, "")
    .trim();
}

/**
 * @param {string} name
 * @returns {boolean}
 */
function isIgnoredSupportName(name) {
  if (!name) return true;
  if (name.startsWith(".")) return true; // hidden files/directories and .DS_Store
  if (name === "__pycache__") return true;
  if (name === "SKILL.md") return true;
  if (name.endsWith(".pyc")) return true;
  return false;
}

/**
 * Collect a deterministic sample of support files inside a skill directory.
 * Ignores SKILL.md, hidden entries, __pycache__, .pyc and symlinks; collects at
 * most `maxCollect` files, sorts them with `template.md` first, returns up to
 * `maxSample` POSIX-style relative paths.
 * @param {string} skillDir
 * @param {{ maxCollect?: number, maxSample?: number }} [options]
 * @returns {string[]}
 */
export function collectSkillFiles(skillDir, { maxCollect = 200, maxSample = 10 } = {}) {
  /** @type {string[]} */
  const collected = [];

  /**
   * @param {string} dirAbs
   * @param {string} relBase
   */
  function walk(dirAbs, relBase) {
    if (collected.length >= maxCollect) return;
    let entries;
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((/** @type {any} */ a, /** @type {any} */ b) => compareStrings(a.name, b.name));
    for (const entry of entries) {
      if (collected.length >= maxCollect) return;
      if (entry.isSymbolicLink()) continue;
      if (isIgnoredSupportName(entry.name)) continue;
      const abs = path.join(dirAbs, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile()) {
        collected.push(rel);
      }
    }
  }

  walk(skillDir, "");
  let sorted = [...new Set(collected)].sort(compareStrings);
  if (!sorted.includes("template.md")) {
    try {
      const stat = fs.lstatSync(path.join(skillDir, "template.md"));
      if (stat.isFile() && !stat.isSymbolicLink()) sorted.unshift("template.md");
    } catch {
      // no template.md
    }
  }
  if (sorted.includes("template.md")) {
    sorted = ["template.md", ...sorted.filter((rel) => rel !== "template.md")];
  }
  return sorted.slice(0, Math.min(maxSample, maxCollect));
}

/**
 * @param {string} rootDir
 * @param {string} candidateFile
 * @returns {{ realRoot: string, realFile: string } | null}
 */
function realpathWithinRoot(rootDir, candidateFile) {
  let realRoot;
  let realFile;
  try {
    realRoot = fs.realpathSync(rootDir);
    realFile = fs.realpathSync(candidateFile);
  } catch {
    return null;
  }
  const rel = path.relative(realRoot, realFile);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return { realRoot, realFile };
}

/**
 * Resolve which SKILL.md to load for a whitelisted skill name.
 *
 * Override priority (project first, bundled last):
 *   1. <workspaceDir>/.pi/skills/<name>/SKILL.md
 *   2. <workspaceDir>/.agents/skills/<name>/SKILL.md
 *   3. <pkgRoot>/skills/<name>/SKILL.md
 *
 * Override candidates must be regular files whose realpath stays inside the
 * corresponding override root (blocks symlink escapes; failures fall back).
 * @param {{ name: string, workspaceDir?: string, pkgRoot?: string, skillNames?: Set<string> | null }} options
 * @returns {{ source: string, label: string, skillDir: string, skillFile: string }}
 */
export function resolveSkillLocation({ name, workspaceDir, pkgRoot = PKG_ROOT, skillNames = null } = /** @type {any} */ ({})) {
  if (typeof name !== "string" || !SKILL_NAME_RE.test(name)) {
    throw new Error(`非法 PM 技能名：${JSON.stringify(name)}`);
  }
  if (skillNames && typeof skillNames.has === "function" && !skillNames.has(name)) {
    throw new Error(`未知 PM 技能：${JSON.stringify(name)}`);
  }

  const roots = [];
  if (typeof workspaceDir === "string" && workspaceDir.trim()) {
    const ws = path.resolve(workspaceDir);
    roots.push({ source: "project-pi", label: "项目 .pi/skills", dir: path.join(ws, ".pi", "skills") });
    roots.push({ source: "project-agents", label: "项目 .agents/skills", dir: path.join(ws, ".agents", "skills") });
  }
  roots.push({ source: "bundled", label: "包内默认技能", dir: path.join(pkgRoot, "skills"), bundled: true });

  for (const root of roots) {
    const candidateDir = path.join(root.dir, name);
    const candidateFile = path.join(candidateDir, "SKILL.md");
    let stat;
    try {
      stat = fs.statSync(candidateFile);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;

    if (root.bundled) {
      return {
        source: root.source,
        label: root.label,
        skillDir: candidateDir,
        skillFile: candidateFile,
      };
    }

    const contained = realpathWithinRoot(root.dir, candidateFile);
    if (!contained) continue; // symlink escape or broken link -> try next candidate
    return {
      source: root.source,
      label: root.label,
      skillDir: path.dirname(contained.realFile),
      skillFile: contained.realFile,
    };
  }

  throw new Error(`找不到 PM 技能 ${name} 的 SKILL.md（已检查项目 .pi/skills、.agents/skills 与包内默认目录）`);
}

/**
 * Render the native-style `<skill_content>` envelope for a loaded skill.
 * @param {{ name: string, body: string, skillDir: string, files?: string[] }} options
 * @returns {string}
 */
export function formatSkillEnvelope({ name, body, skillDir, files = [] } = /** @type {any} */ ({})) {
  const head = [
    `<skill_content name="${name}">`,
    `# Skill: ${name}`,
    "",
    body,
    "",
    `Base directory for this skill: ${skillDir}`,
    "Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.",
  ];
  const sample = Array.isArray(files) ? files.filter((rel) => typeof rel === "string" && rel) : [];
  if (sample.length > 0) {
    return `${head.join("\n")}\n\n<skill_files>\n${sample.join("\n")}\n</skill_files>\n</skill_content>`;
  }
  return `${head.join("\n")}\n</skill_content>`;
}

/**
 * Pure-ish skill loader factory with injectable package root and known skill names.
 * @param {{ pkgRoot?: string, skillNames: Set<string> }} options
 * @returns {{ resolveLocation: Function, readSkill: Function, buildEnvelope: Function, pkgRoot: string, skillNames: Set<string> }}
 */
export function createSkillLoader({ pkgRoot = PKG_ROOT, skillNames } = /** @type {any} */ ({})) {
  if (!skillNames || typeof skillNames.has !== "function") {
    throw new Error("createSkillLoader requires a skillNames Set");
  }
  const knownNames = skillNames;

  /**
   * @param {{ name: string, workspaceDir?: string }} [options]
   * @returns {{ source: string, label: string, skillDir: string, skillFile: string }}
   */
  function resolveLocation({ name, workspaceDir } = /** @type {any} */ ({})) {
    return resolveSkillLocation({ name, workspaceDir, pkgRoot, skillNames: knownNames });
  }

  /**
   * @param {{ name: string, workspaceDir?: string }} [options]
   * @returns {{ name: string, body: string, files: string[], source: string, label: string, skillDir: string, skillFile: string }}
   */
  function readSkill({ name, workspaceDir } = /** @type {any} */ ({})) {
    const location = resolveLocation({ name, workspaceDir });
    let raw;
    try {
      raw = fs.readFileSync(location.skillFile, "utf8");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`无法读取技能 ${name}（${location.skillFile}）：${message}`);
    }
    const body = stripFrontmatter(raw);
    if (!body) {
      throw new Error(`技能 ${name} 正文为空（${location.skillFile}）`);
    }
    const files = collectSkillFiles(location.skillDir);
    return { name, body, files, ...location };
  }

  /**
   * @param {{ name: string, workspaceDir?: string }} [options]
   * @returns {{ name: string, body: string, files: string[], source: string, label: string, skillDir: string, skillFile: string, envelope: string }}
   */
  function buildEnvelope({ name, workspaceDir } = /** @type {any} */ ({})) {
    const record = readSkill({ name, workspaceDir });
    return { ...record, envelope: formatSkillEnvelope(record) };
  }

  return { resolveLocation, readSkill, buildEnvelope, pkgRoot, skillNames: knownNames };
}

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function commonPrefixLength(a, b) {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a[i] === b[i]) i += 1;
  return i;
}

/**
 * Suggest at most `limit` similar skill names for a misspelled/unknown name.
 * @param {unknown} rawName
 * @param {Iterable<string>} skillNames
 * @param {number} [limit]
 * @returns {string[]}
 */
export function suggestSkillNames(rawName, skillNames, limit = 5) {
  const raw = String(rawName || "").trim().toLowerCase();
  if (!raw) return [];
  /** @type {[number, string][]} */
  const scored = [];
  for (const candidate of skillNames) {
    let score = 0;
    if (candidate === raw) score += 100;
    if (candidate.startsWith(raw)) score += 20;
    if (raw.startsWith(candidate)) score += 12;
    if (candidate.includes(raw)) score += 8;
    if (raw.length >= 3 && candidate.includes(raw.slice(0, Math.min(4, raw.length)))) score += 4;
    const prefix = commonPrefixLength(raw, candidate);
    if (prefix >= 2) score += prefix;
    const firstSegment = raw.split("-")[0];
    if (firstSegment.length >= 3 && candidate.split("-")[0] === firstSegment) score += 6;
    if (score > 0) scored.push([score, candidate]);
  }
  scored.sort((a, b) => b[0] - a[0] || compareStrings(a[1], b[1]));
  return scored.slice(0, limit).map((item) => item[1]);
}

/**
 * Validate `name` and load one whitelisted skill. Never throws: errors are
 * returned as `PM_SKILL_ERROR:` text so the model can self-correct.
 * @param {{ data?: any, loader?: any, name?: unknown, workspaceDir?: string }} [options]
 * @returns {{ isError: boolean, text: string, details: any }}
 */
export function executePmSkill({ data, loader, name, workspaceDir } = /** @type {any} */ ({})) {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) {
    return {
      isError: true,
      text:
        'PM_SKILL_ERROR: 缺少技能名参数 name。请从系统提示的 101 个技能索引中选择准确的 kebab-case 技能名后调用 pm_skill，例如 {"name":"problem-statement"}。',
      details: { ok: false, reason: "missing-name" },
    };
  }
  const knownSet = data?.skillNamesSet;
  const knownList = data?.skillNames || (loader?.skillNames ? [...loader.skillNames] : []);
  if (!SKILL_NAME_RE.test(trimmed) || (knownSet && !knownSet.has(trimmed))) {
    const suggestions = suggestSkillNames(trimmed, knownList);
    const hint =
      suggestions.length > 0
        ? `名称相近的技能：${suggestions.join("、")}。`
        : "也可以查看系统提示末尾的内嵌技能索引（101 个技能）。";
    return {
      isError: true,
      text: `PM_SKILL_ERROR: 未知或非法的 PM 技能名 ${JSON.stringify(trimmed)}。请从系统提示的 101 技能索引中选择准确的 kebab-case 技能名（例如 "prd-development" 或 "problem-statement"）。${hint}`,
      details: { ok: false, reason: "invalid-skill", name: trimmed, suggestions },
    };
  }

  const activeLoader = loader || createSkillLoader({ pkgRoot: data?.pkgRoot || PKG_ROOT, skillNames: knownSet || new Set(knownList) });
  let record;
  try {
    record = activeLoader.readSkill({ name: trimmed, workspaceDir });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      text: `PM_SKILL_ERROR: 无法加载 PM 技能 ${JSON.stringify(trimmed)}：${message}`,
      details: { ok: false, reason: "load-failed", name: trimmed },
    };
  }
  return {
    isError: false,
    text: formatSkillEnvelope(record),
    details: {
      ok: true,
      name: trimmed,
      source: record.source,
      label: record.label,
      skillDir: record.skillDir,
      skillFile: record.skillFile,
      files: record.files,
    },
  };
}

/**
 * Build the user request that loads and runs one of the 24 entry skills.
 * @param {string} name
 * @param {string} [rest]
 * @returns {string}
 */
export function buildEntryPrompt(name, rest = "") {
  const material = String(rest ?? "").trim();
  const body = material || EMPTY_ARGS_HINT;
  return [
    `请加载并执行 PM 技能 \`${name}\`：`,
    "",
    `1. 使用 \`pm_skill\` 工具加载技能：参数为 {"name":"${name}"}。例外：如果当前上下文里已经有该技能完整且未缺失的 \`<skill_content name="${name}">\`，则直接复用，不要重复加载。`,
    `2. 严格遵循 PM 模式人设规则与该技能正文执行任务。若该技能是 \`pm-*\` 或其他多步主流程，其中引用的子技能只作为 non-interactive reference（非交互方法参考），不要照搬子技能自身的连续提问流程；最多在开场集中问 1–2 轮最影响结果的关键缺口，材料足够时直接产出；最后一次性交付全部产物。`,
    "3. 用户已提供的材料/参数如下（已给信息不要重问；进度标签从这些信息实际已答的位置起算）：",
    "",
    "<user_material>",
    body,
    "</user_material>",
  ].join("\n");
}

/**
 * Build the user request for free-form `/pm <自然语言处境>`.
 * @param {unknown} text
 * @returns {string}
 */
export function buildFreeformPrompt(text) {
  const content = String(text ?? "").trim();
  return [
    "用户已开启 PM 模式（PM Mode），并给出以下处境/需求：",
    "",
    "<user_request>",
    content,
    "</user_request>",
    "",
    "请按 PM 模式人设处理：先给判断、取舍与下一步，再解释依据。按需求路由到合适的 PM 方法技能，并用 `pm_skill` 工具加载对应技能（参数 {\"name\":\"<技能名>\"}）；如果拿不准该用哪个技能，先用 `pm_skill` 加载 `pm-skills-navigator` 分流。用户已经给出的信息不要重问；需要补充时按 PM 人设的提问协议处理。",
  ].join("\n");
}

/**
 * @typedef {{ kind: "enable" } | { kind: "disable" } | { kind: "status" } | { kind: "entry", name: string, material: string, via: "name" | "index", index?: number } | { kind: "freeform", text: string }} ParsedPmCommand
 */

/**
 * Parse `/pm` command arguments.
 *
 * - "" / "on"                  -> { kind: "enable" }
 * - "off" / "exit"             -> { kind: "disable" }
 * - "status"                   -> { kind: "status" }
 * - "<入口名> [材料]"          -> { kind: "entry", name, material, via: "name" }
 * - "<1..24 序号> [材料]"      -> { kind: "entry", name, material, via: "index", index }
 * - 其他任意非空参数           -> { kind: "freeform", text }（包含 0/25 越界序号、
 *                                  77 个后台技能名、以及自然语言需求，均按自然语言处理并开启 PM）
 * @param {unknown} args
 * @param {{ userVisibleNames?: string[] }} [options]
 * @returns {ParsedPmCommand}
 */
export function parsePmCommand(args, { userVisibleNames = [] } = {}) {
  const raw = typeof args === "string" ? args.trim() : "";
  if (!raw) return { kind: "enable" };
  const lower = raw.toLowerCase();
  if (lower === "on") return { kind: "enable" };
  if (lower === "off" || lower === "exit") return { kind: "disable" };
  if (lower === "status") return { kind: "status" };

  const match = raw.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!match) return { kind: "freeform", text: raw };
  const first = match[1];
  const material = (match[2] ?? "").trim();

  if (/^\d+$/.test(first)) {
    const index = Number(first);
    if (Number.isInteger(index) && index >= 1 && index <= userVisibleNames.length) {
      return { kind: "entry", name: userVisibleNames[index - 1], material, via: "index", index };
    }
    return { kind: "freeform", text: raw };
  }

  if (userVisibleNames.includes(first)) {
    return { kind: "entry", name: first, material, via: "name" };
  }
  return { kind: "freeform", text: raw };
}

/**
 * Shorten a manifest description to its first Chinese sentence (capped).
 * @param {unknown} raw
 * @param {number} [maxChars]
 * @returns {string}
 */
export function shortDescription(raw, maxChars = 56) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const zhEnd = text.indexOf("。");
  let head = zhEnd > 0 && /[\u4e00-\u9fff]/.test(text.slice(0, zhEnd)) ? text.slice(0, zhEnd + 1).trim() : text;
  const spaceIdx = head.search(/\s/);
  if (zhEnd <= 0 && spaceIdx > 0) head = head.slice(0, spaceIdx);
  if (head.length > maxChars) head = `${head.slice(0, maxChars - 1)}…`;
  return head;
}

const CONTROL_COMPLETIONS = [
  { value: "on", label: "on", description: "开启 PM 模式" },
  { value: "off", label: "off", description: "退出 PM 模式并恢复原工具集" },
  { value: "status", label: "status", description: "查看 PM 模式当前状态与入口/技能数量" },
];

/**
 * Argument completions for `/pm` (on/off/status + 24 user entry names).
 * @param {unknown} prefix
 * @param {{ userVisibleNames?: string[], descriptionByName?: Map<string, string> | Record<string, string> }} [options]
 * @returns {{ value: string, label: string, description: string }[]}
 */
export function completePmArgs(prefix, { userVisibleNames = [], descriptionByName = new Map() } = /** @type {any} */ ({})) {
  const query = String(prefix ?? "").trim();
  const items = [...CONTROL_COMPLETIONS];
  for (const name of userVisibleNames) {
    const desc = shortDescription(descriptionByName instanceof Map ? descriptionByName.get(name) : descriptionByName?.[name]);
    items.push({ value: name, label: name, description: desc || `PM 入口技能 ${name}` });
  }
  return items.filter((item) => item.value.startsWith(query));
}

/**
 * Status text for `/pm status`.
 * @param {{ enabled: boolean, totalSkills?: number, entryCount?: number }} options
 * @returns {string}
 */
export function buildStatusReport({ enabled, totalSkills = 101, entryCount = 24 } = /** @type {any} */ ({})) {
  const stateLine = enabled ? "PM 模式当前状态：已开启" : "PM 模式当前状态：未开启";
  const counts = `- 用户入口：${entryCount} 个；内嵌技能：${totalSkills} 个（${entryCount} 个用户入口 + ${totalSkills - entryCount} 个后台方法，均由 pm_skill 工具加载）`;
  if (enabled) {
    return [
      stateLine,
      counts,
      "- 使用：直接描述产品问题，或用 /pm <入口名或1-24序号> <需求>、直接 /<入口名> <需求> 执行入口技能",
      "- 退出：/pm off（或 /pm exit）",
    ].join("\n");
  }
  return [
    stateLine,
    counts,
    "- 进入：/pm（或 /pm <入口名或1-24序号> <需求>，或直接 /<入口名> <需求>）",
  ].join("\n");
}

/** @returns {string} */
export function buildEnableNotice() {
  return `已进入 PM 模式：直接描述你的产品问题即可；指定入口可用 /pm <入口名或1-24序号> <需求> 或直接 /<入口名> <需求>；退出用 /pm off。`;
}

/** @returns {string} */
export function buildDisableNotice() {
  return "已退出 PM 模式，已恢复进入前的工具集。可随时用 /pm 重新进入。";
}

/**
 * Mutate `before_agent_start` systemPromptOptions for the current PM state:
 * write/delete `sections["pm-mode"]` and add/remove `pm_skill` in `selectedTools`.
 * @param {{ systemPromptOptions?: any, enabled: boolean, personaText?: string, toolName?: string }} options
 * @returns {{ sectionSet: boolean, sectionDeleted: boolean, selectedToolAdded: boolean, selectedToolsRemoved: number }}
 */
export function applyBeforeAgentStart({ systemPromptOptions, enabled, personaText, toolName = PM_TOOL_NAME } = /** @type {any} */ ({})) {
  const result = { sectionSet: false, sectionDeleted: false, selectedToolAdded: false, selectedToolsRemoved: 0 };
  const opts = systemPromptOptions;
  if (!opts || typeof opts !== "object") return result;

  const sections = opts.sections;
  if (sections && typeof sections === "object") {
    if (enabled) {
      sections[PERSONA_SECTION_KEY] = String(personaText ?? "");
      result.sectionSet = true;
    } else if (Object.prototype.hasOwnProperty.call(sections, PERSONA_SECTION_KEY)) {
      delete sections[PERSONA_SECTION_KEY];
      result.sectionDeleted = true;
    }
  }

  const selected = opts.selectedTools;
  if (Array.isArray(selected)) {
    if (enabled) {
      if (!selected.includes(toolName)) {
        selected.push(toolName);
        result.selectedToolAdded = true;
      }
    } else {
      for (let i = selected.length - 1; i >= 0; i -= 1) {
        if (selected[i] === toolName) {
          selected.splice(i, 1);
          result.selectedToolsRemoved += 1;
        }
      }
    }
  }
  return result;
}

/**
 * PM mode state machine with injectable Pi side effects.
 * Owns `enabled` / `toolsBefore` state, active-tool reconciliation,
 * persistence payloads, footer status callbacks and the `/name` input hook.
 * @param {{
 *   getActiveTools: () => string[],
 *   setActiveTools: (names: string[]) => void,
 *   appendEntry?: (payload: { enabled: boolean, toolsBefore: string[] | undefined }) => void,
 *   onStatusChange?: (enabled: boolean) => void,
 *   userVisibleNames?: string[],
 *   userVisibleSet?: Set<string> | null,
 *   customType?: string,
 *   toolName?: string
 * }} options
 * @returns {{
 *   enable: (options?: { persist?: boolean }) => boolean,
 *   disable: (options?: { persist?: boolean }) => boolean,
 *   syncActiveTools: () => boolean,
 *   restoreFromEntries: (entries: unknown) => { enabled: boolean, toolsBefore: string[] | undefined, restored: boolean },
 *   handleInput: (event?: { source?: string, text?: unknown }) => { action: "continue" | "transform", text?: string },
 *   isEnabled: () => boolean,
 *   getState: () => { enabled: boolean, toolsBefore: string[] | undefined }
 * }}
 */
export function createPmStateMachine({
  getActiveTools,
  setActiveTools,
  appendEntry,
  onStatusChange,
  userVisibleNames = [],
  userVisibleSet = null,
  customType = CUSTOM_ENTRY_TYPE,
  toolName = PM_TOOL_NAME,
} = /** @type {any} */ ({})) {
  if (typeof getActiveTools !== "function" || typeof setActiveTools !== "function") {
    throw new Error("createPmStateMachine requires getActiveTools and setActiveTools callbacks");
  }
  const userSet = userVisibleSet instanceof Set ? userVisibleSet : new Set(userVisibleNames);

  let enabled = false;
  /** @type {string[] | undefined} */
  let toolsBefore;

  const readActive = () => {
    const active = getActiveTools();
    return Array.isArray(active) ? [...active] : [];
  };
  const persist = () => {
    if (typeof appendEntry === "function") {
      appendEntry({ enabled, toolsBefore: toolsBefore === undefined ? undefined : [...toolsBefore] });
    }
  };
  const emitStatus = () => {
    if (typeof onStatusChange === "function") {
      try {
        onStatusChange(enabled);
      } catch {
        // UI status is best-effort; never let it break mode switching.
      }
    }
  };

  /** @returns {boolean} */
  function syncActiveTools() {
    const current = readActive();
    if (enabled) {
      if (current.includes(toolName)) return false;
      setActiveTools([...current, toolName]);
      return true;
    }
    if (!current.includes(toolName)) return false;
    setActiveTools(current.filter((name) => name !== toolName));
    return true;
  }

  /**
   * @param {{ persist?: boolean }} [options]
   * @returns {boolean}
   */
  function enable({ persist: shouldPersist = true } = {}) {
    let stateChanged = false;
    let mutated = false;
    const current = readActive();
    if (!enabled) {
      toolsBefore = current.filter((name) => name !== toolName);
      enabled = true;
      stateChanged = true;
      const next = [...new Set([...current.filter((name) => name !== toolName), toolName])];
      if (!sameToolList(current, next)) {
        setActiveTools(next);
        mutated = true;
      }
    } else if (!current.includes(toolName)) {
      setActiveTools([...current, toolName]);
      mutated = true;
    }
    if (stateChanged || mutated) {
      if (shouldPersist) persist();
      emitStatus();
    }
    return stateChanged || mutated;
  }

  /**
   * @param {{ persist?: boolean }} [options]
   * @returns {boolean}
   */
  function disable({ persist: shouldPersist = true } = {}) {
    const wasEnabled = enabled;
    const current = readActive();
    const base = toolsBefore !== undefined ? [...toolsBefore] : current;
    const next = base.filter((name) => name !== toolName);
    enabled = false;
    toolsBefore = undefined;
    let mutated = false;
    if (!sameToolList(current, next)) {
      setActiveTools(next);
      mutated = true;
    }
    if (wasEnabled || mutated) {
      if (shouldPersist) persist();
      emitStatus();
    }
    return wasEnabled || mutated;
  }

  /**
   * Reset in-memory state unconditionally, then restore the last persisted
   * `pm-mode-pi` custom entry from the active branch. Reconciles active tools
   * idempotently (only adding/removing `pm_skill`, never resetting other tools).
   */
  /**
   * @param {unknown} entries
   * @returns {{ enabled: boolean, toolsBefore: string[] | undefined, restored: boolean }}
   */
  function restoreFromEntries(entries) {
    enabled = false;
    toolsBefore = undefined;
    let restored = false;
    if (Array.isArray(entries)) {
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const entry = entries[i];
        if (!entry || entry.type !== "custom" || entry.customType !== customType) continue;
        restored = true;
        const data = entry.data;
        if (data && typeof data === "object") {
          enabled = data.enabled === true;
          if (
            Array.isArray(data.toolsBefore) &&
            data.toolsBefore.every((/** @type {unknown} */ name) => typeof name === "string")
          ) {
            toolsBefore = data.toolsBefore.filter((/** @type {string} */ name) => name !== toolName);
          } else {
            toolsBefore = undefined;
          }
        }
        break;
      }
    }
    syncActiveTools();
    emitStatus();
    return { enabled, toolsBefore: toolsBefore === undefined ? undefined : [...toolsBefore], restored };
  }

  /**
   * @param {{ source?: string, text?: unknown }} [event]
   * @returns {{ action: "continue" | "transform", text?: string }}
   */
  function handleInput({ source, text } = {}) {
    if (source === "extension") return { action: "continue" };
    const raw = typeof text === "string" ? text.trim() : "";
    const match = raw.match(INPUT_ENTRY_RE);
    if (!match) return { action: "continue" };
    const name = match[1];
    if (!userSet.has(name)) return { action: "continue" };
    const material = (match[2] ?? "").trim();
    enable({ persist: true });
    return { action: "transform", text: buildEntryPrompt(name, material) };
  }

  return {
    enable,
    disable,
    syncActiveTools,
    restoreFromEntries,
    handleInput,
    isEnabled: () => enabled,
    getState: () => ({ enabled, toolsBefore: toolsBefore === undefined ? undefined : [...toolsBefore] }),
  };
}
