/**
 * pm-mode-opencode — PM Mode plugin for OpenCode V2 (verified against OpenCode v2.6.7).
 *
 * Registers:
 *   1. a `pm` primary agent whose system prompt is the generated `persona.md`
 *      (core persona + OpenCode host overlay + 101-skill index);
 *   2. a dedicated `pm_skill` tool (`namespace: "pm"`, name `"skill"`) that loads
 *      one of the 101 bundled PM skills by name and returns a `<skill_content>`
 *      envelope compatible with OpenCode's native skill format;
 *   3. a `context` session hook that removes the `pm_skill` declaration from every
 *      non-PM agent's model request;
 *   4. the 24 user-facing entry skills as `/name` slash commands that switch the
 *      session to the `pm` agent and inject the skill text as a user message.
 *
 * Design decision — why NOT `ctx.skill.transform`:
 *   On OpenCode v2.6.7 the global skill registry still lets non-PM sessions load
 *   bundled skills through `POST /api/experimental/session/{id}/skill` and the
 *   `skills: [{ id }]` prompt attachment path (returning 200/204 without ever
 *   invoking `ctx.permission.hook("evaluate")`, which only runs for tool-execution
 *   permission checks). Therefore this plugin never registers anything into the
 *   global skill registry. Hard isolation is enforced instead by:
 *     - keeping the 101 skills out of the global registry and in a dedicated tool;
 *     - deleting the `pm_skill` tool declaration in the `context` hook for any
 *       agent other than `pm`;
 *     - rejecting calls inside `pm_skill.execute` when `context.agent !== agentId`.
 *   This also avoids collisions with same-named native project/global skills.
 *
 * Only Node built-in modules are used so the plugin runs inside OpenCode's
 * embedded runtime without third-party dependencies.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const PLUGIN_ID = "pm-mode-opencode";
export const DEFAULT_AGENT_ID = "pm";
export const AGENT_ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
/** OpenCode built-in / reserved agent ids that must never be overwritten. */
export const RESERVED_AGENT_IDS = new Set(["build", "plan", "general", "explore", "compaction", "title", "summary"]);
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PM_TOOL_NAMESPACE = "pm";
export const PM_TOOL_NAME = "skill";
/** Tool name as exposed to the model: namespace + "_" + name. */
export const PM_TOOL_KEY = "pm_skill";
export const PM_AGENT_COLOR = "#4D6BFE";
export const PM_AGENT_DESCRIPTION = "产品经理模式（PM Mode）：产品教练工作台，24 个精选入口与 101 个分层 PM 方法";
export const PM_NAMESPACE_DESCRIPTION = "PM Mode（产品经理模式）专属工具命名空间，仅 pm 主代理可见可用。";
export const PM_SKILL_TOOL_DESCRIPTION =
  "仅 PM 模式（pm 主代理）可用：按名称加载本包内嵌的 101 个产品经理方法技能之一（24 个用户入口 + 77 个后台方法），" +
  "返回 `<skill_content>` 正文与 Base directory；同名项目/全局覆盖技能（项目 .opencode/skills、.agents/skills、用户 $XDG_CONFIG_HOME/opencode/skills，默认 ~/.config/opencode/skills）优先于包内默认版本。" +
  "参数：{ name: 技能名（kebab-case，例如 \"prd-development\"、\"problem-statement\"） }。";
export const EMPTY_ARGS_HINT = "（用户未附额外材料，按该技能的 Default entry mode 与 PM 模式规则开始。）";

export const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PKG_ROOT = path.resolve(MODULE_DIR, "..");

const BUILD_HINT =
  "请先在仓库根目录运行 `npm run build:hosts` 重新生成 OpenCode 插件产物（源码安装时必需）；" +
  "若使用发布 tarball 安装，请重新下载并解压完整包（应包含 pm-manifest.json、persona.md 与 skills/）。";

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Synchronously read and validate the generated package assets.
 * Throws an actionable error when assets are missing/corrupt.
 */
export function loadPackageData({ pkgRoot = PKG_ROOT } = {}) {
  const manifestPath = path.join(pkgRoot, "pm-manifest.json");
  const personaPath = path.join(pkgRoot, "persona.md");
  const skillsRoot = path.join(pkgRoot, "skills");

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`pm-mode-opencode 缺少 pm-manifest.json（${manifestPath}）。${BUILD_HINT}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw new Error(`pm-mode-opencode 的 pm-manifest.json 无法解析（${manifestPath}）：${error.message}。${BUILD_HINT}`);
  }
  if (!manifest || typeof manifest !== "object") {
    throw new Error(`pm-mode-opencode 的 pm-manifest.json 内容无效（${manifestPath}）。${BUILD_HINT}`);
  }
  if (manifest.totalSkills !== 101) {
    throw new Error(
      `pm-mode-opencode 的 pm-manifest.json 中 totalSkills 必须为 101，实际为 ${JSON.stringify(manifest.totalSkills)}（${manifestPath}）。${BUILD_HINT}`
    );
  }
  if (!Array.isArray(manifest.userVisibleNames) || manifest.userVisibleNames.length !== 24) {
    throw new Error(
      `pm-mode-opencode 的 pm-manifest.json 中 userVisibleNames 必须是长度 24 的数组（${manifestPath}）。${BUILD_HINT}`
    );
  }
  if (!Array.isArray(manifest.skills) || manifest.skills.length !== 101) {
    throw new Error(
      `pm-mode-opencode 的 pm-manifest.json 中 skills 必须是长度 101 的数组（${manifestPath}）。${BUILD_HINT}`
    );
  }

  const skillNames = [];
  const skillNamesSet = new Set();
  const descriptionByName = new Map();
  for (const entry of manifest.skills) {
    if (!entry || typeof entry.name !== "string" || !SKILL_NAME_RE.test(entry.name)) {
      throw new Error(
        `pm-mode-opencode 的 pm-manifest.json 含非法技能名：${JSON.stringify(entry && entry.name)}（${manifestPath}）。${BUILD_HINT}`
      );
    }
    if (skillNamesSet.has(entry.name)) {
      throw new Error(`pm-mode-opencode 的 pm-manifest.json 含重复技能名：${entry.name}。${BUILD_HINT}`);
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
        `pm-mode-opencode 的 pm-manifest.json 中 userVisibleNames 含未知技能：${JSON.stringify(name)}。${BUILD_HINT}`
      );
    }
    if (userVisibleSet.has(name)) {
      throw new Error(`pm-mode-opencode 的 pm-manifest.json 中 userVisibleNames 含重复技能：${name}。${BUILD_HINT}`);
    }
    userVisibleNames.push(name);
    userVisibleSet.add(name);
  }

  if (!fs.existsSync(personaPath)) {
    throw new Error(`pm-mode-opencode 缺少 persona.md（${personaPath}）。${BUILD_HINT}`);
  }
  const personaText = fs.readFileSync(personaPath, "utf8");
  if (!personaText.trim()) {
    throw new Error(`pm-mode-opencode 的 persona.md 为空（${personaPath}）。${BUILD_HINT}`);
  }
  if (!personaText.includes("## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）")) {
    throw new Error(`pm-mode-opencode 的 persona.md 缺少「内嵌技能索引」段落，产物可能已损坏（${personaPath}）。${BUILD_HINT}`);
  }

  const missing = [];
  for (const name of skillNames) {
    const skillFile = path.join(skillsRoot, name, "SKILL.md");
    if (!fs.existsSync(skillFile)) missing.push(name);
  }
  if (missing.length > 0) {
    const sample = missing.slice(0, 5).join(", ");
    throw new Error(
      `pm-mode-opencode 缺少 ${missing.length} 个内置技能文件（例如 ${sample}${missing.length > 5 ? " 等" : ""}），` +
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
  };
}

/** Strip a leading YAML frontmatter block and trim surrounding whitespace. */
export function stripFrontmatter(raw) {
  return String(raw ?? "")
    .replace(FRONTMATTER_RE, "")
    .trim();
}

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
 */
export function collectSkillFiles(skillDir, { maxCollect = 200, maxSample = 10 } = {}) {
  const collected = [];

  function walk(dirAbs, relBase) {
    if (collected.length >= maxCollect) return;
    let entries;
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => compareStrings(a.name, b.name));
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
  // Ensure a root template.md is always present in the sample when it exists.
  // Use lstat so a symlinked template.md is skipped consistently with walk().
  if (!sorted.includes("template.md")) {
    try {
      const st = fs.lstatSync(path.join(skillDir, "template.md"));
      if (st.isFile() && !st.isSymbolicLink()) sorted.unshift("template.md");
    } catch {
      // no template.md
    }
  }
  if (sorted.includes("template.md")) {
    sorted = ["template.md", ...sorted.filter((rel) => rel !== "template.md")];
  }
  return sorted.slice(0, maxSample);
}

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
 * Resolve the OpenCode user config home: `$XDG_CONFIG_HOME` when set to a
 * non-empty, non-whitespace string, otherwise `<homeDir>/.config`.
 */
export function resolveUserConfigHome({ env = process.env, homeDir = os.homedir() } = {}) {
  const xdg = env && typeof env.XDG_CONFIG_HOME === "string" ? env.XDG_CONFIG_HOME : "";
  if (xdg.trim()) return path.resolve(xdg.trim());
  return path.join(path.resolve(homeDir), ".config");
}

/**
 * Resolve which SKILL.md to load for a skill name.
 *
 * Override priority (project/user first, bundled last):
 *   1. <workspaceDir>/.opencode/skills/<name>/SKILL.md
 *   2. <workspaceDir>/.agents/skills/<name>/SKILL.md
 *   3. <configHome>/opencode/skills/<name>/SKILL.md
 *      (configHome = $XDG_CONFIG_HOME or ~/.config)
 *   4. <pkgRoot>/skills/<name>/SKILL.md
 *
 * Override candidates are validated with `realpathSync` so symlinks escaping the
 * allowed root are skipped. `homeDir`/`configHome`/`workspaceDir`/`pkgRoot` are
 * injectable for offline unit tests; runtime passes the real values.
 */
export function resolveSkillLocation({
  name,
  workspaceDir,
  homeDir = os.homedir(),
  configHome = undefined,
  pkgRoot = PKG_ROOT,
  skillNames = null,
} = {}) {
  if (typeof name !== "string" || !SKILL_NAME_RE.test(name)) {
    throw new Error(`非法 PM 技能名：${JSON.stringify(name)}`);
  }
  if (skillNames && typeof skillNames.has === "function" && !skillNames.has(name)) {
    throw new Error(`未知 PM 技能：${JSON.stringify(name)}`);
  }

  const roots = [];
  if (typeof workspaceDir === "string" && workspaceDir.trim()) {
    const ws = path.resolve(workspaceDir);
    roots.push({ source: "project-opencode", label: "项目 .opencode/skills", dir: path.join(ws, ".opencode", "skills") });
    roots.push({ source: "project-agents", label: "项目 .agents/skills", dir: path.join(ws, ".agents", "skills") });
  }
  const userConfigHome =
    typeof configHome === "string" && configHome.trim()
      ? path.resolve(configHome.trim())
      : resolveUserConfigHome({ homeDir });
  roots.push({
    source: "user-opencode",
    label: "用户 $XDG_CONFIG_HOME/opencode/skills（默认 ~/.config/opencode/skills）",
    dir: path.join(userConfigHome, "opencode", "skills"),
  });
  roots.push({ source: "bundled", label: "包内默认技能", dir: path.join(pkgRoot, "skills"), bundled: true });

  for (const root of roots) {
    // Project override roots must also stay inside the workspace after
    // resolving symlinks: a project `.opencode/skills` (or `.agents/skills`)
    // symlink pointing outside the workspace is rejected. Symlinks pointing to
    // another directory inside the same workspace remain allowed.
    // User-level overrides (`~/.config/opencode/skills` -> dotfiles repo) and
    // the bundled package root intentionally keep the existing behavior.
    if (root.source === "project-opencode" || root.source === "project-agents") {
      let wsReal;
      let rootReal;
      try {
        wsReal = fs.realpathSync(path.resolve(workspaceDir));
        rootReal = fs.realpathSync(root.dir);
      } catch {
        continue; // unreadable workspace or override root -> skip this root
      }
      const rel = path.relative(wsReal, rootReal);
      if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
    }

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
    if (!contained) continue; // symlink escape or broken link -> skip this override
    return {
      source: root.source,
      label: root.label,
      skillDir: path.dirname(contained.realFile),
      skillFile: contained.realFile,
    };
  }

  throw new Error(`找不到 PM 技能 ${name} 的 SKILL.md（已检查项目覆盖、用户覆盖与包内默认目录）`);
}

/** Render the native-style `<skill_content>` envelope for a loaded skill. */
export function formatSkillEnvelope({ name, body, skillDir, files = [] } = {}) {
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
 * Pure-ish skill loader factory with injectable package root, known skill names,
 * home directory and config home (so unit tests never read the developer's real
 * HOME/XDG_CONFIG_HOME).
 */
export function createSkillLoader({
  pkgRoot = PKG_ROOT,
  skillNames,
  homeDir = os.homedir(),
  configHome = undefined,
} = {}) {
  if (!skillNames || typeof skillNames.has !== "function") {
    throw new Error("createSkillLoader requires a skillNames Set");
  }
  const knownNames = skillNames;
  const resolvedConfigHome =
    typeof configHome === "string" && configHome.trim()
      ? path.resolve(configHome.trim())
      : resolveUserConfigHome({ homeDir });

  function resolveLocation({ name, workspaceDir } = {}) {
    return resolveSkillLocation({
      name,
      workspaceDir,
      homeDir,
      configHome: resolvedConfigHome,
      pkgRoot,
      skillNames: knownNames,
    });
  }

  function readSkill({ name, workspaceDir } = {}) {
    const location = resolveLocation({ name, workspaceDir });
    let raw;
    try {
      raw = fs.readFileSync(location.skillFile, "utf8");
    } catch (error) {
      throw new Error(`无法读取技能 ${name}（${location.skillFile}）：${error.message}`);
    }
    const body = stripFrontmatter(raw);
    if (!body) {
      throw new Error(`技能 ${name} 正文为空（${location.skillFile}）`);
    }
    const files = collectSkillFiles(location.skillDir);
    return { name, body, files, ...location };
  }

  function buildEnvelope({ name, workspaceDir } = {}) {
    const record = readSkill({ name, workspaceDir });
    return { ...record, envelope: formatSkillEnvelope(record) };
  }

  return {
    resolveLocation,
    readSkill,
    buildEnvelope,
    pkgRoot,
    homeDir,
    configHome: resolvedConfigHome,
    skillNames: knownNames,
  };
}

/** Extract a workspace directory from the different `ctx.session.get` shapes. */
export function extractSessionDirectory(result) {
  if (!result || typeof result !== "object") return null;
  const candidates = [
    result.location && result.location.directory,
    result.data && result.data.location && result.data.location.directory,
    result.directory,
    result.data && result.data.directory,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate;
  }
  return null;
}

/** Resolve the active workspace directory for a session, with safe fallbacks. */
export async function resolveWorkspaceDirectory(ctx, sessionID) {
  if (sessionID && ctx && ctx.session && typeof ctx.session.get === "function") {
    try {
      const result = await ctx.session.get({ sessionID });
      const dir = extractSessionDirectory(result);
      if (dir) return dir;
    } catch {
      // fall through to ctx.location / process.cwd()
    }
  }
  const ctxDir = ctx && ctx.location && typeof ctx.location.directory === "string" ? ctx.location.directory : "";
  if (ctxDir.trim()) return ctxDir;
  return process.cwd();
}

function commonPrefixLength(a, b) {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a[i] === b[i]) i += 1;
  return i;
}

/** Suggest at most `limit` similar skill names for a misspelled/unknown name. */
export function suggestSkillNames(rawName, skillNames, limit = 5) {
  const raw = String(rawName || "").trim().toLowerCase();
  if (!raw) return [];
  const scored = [];
  for (const candidate of skillNames) {
    let score = 0;
    if (candidate === raw) score += 100;
    if (candidate.startsWith(raw)) score += 20;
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

/** Build the slash-command description from a manifest description. */
export function commandDescriptionFromManifest(description) {
  const text = String(description ?? "").trim();
  if (!text) return "";
  const sentenceEnd = text.indexOf("。");
  if (sentenceEnd > 0 && /[\u4e00-\u9fff]/.test(text.slice(0, sentenceEnd))) {
    return text.slice(0, sentenceEnd + 1).trim();
  }
  const spaceIdx = text.search(/\s/);
  return (spaceIdx > 0 ? text.slice(0, spaceIdx) : text).trim();
}

/**
 * Resolve and validate `options.agentId` (default "pm").
 * Reserved OpenCode built-in ids are rejected so the plugin never overwrites
 * `build`/`plan`/etc.; explicitly invalid values throw actionable config errors.
 */
export function resolveAgentId(options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  if (!Object.prototype.hasOwnProperty.call(opts, "agentId") || opts.agentId === undefined) {
    return DEFAULT_AGENT_ID;
  }
  const value = opts.agentId;
  if (typeof value !== "string") {
    const kind = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    throw new Error(
      `pm-mode-opencode 配置错误：options.agentId 必须是字符串（默认 "${DEFAULT_AGENT_ID}"），实际为 ${kind}。`
    );
  }
  const agentId = value.trim();
  if (!agentId) {
    throw new Error(
      `pm-mode-opencode 配置错误：options.agentId 不能为空字符串。请使用默认 "${DEFAULT_AGENT_ID}" 或其他自定义 id（例如 "pm-coach"）。`
    );
  }
  if (RESERVED_AGENT_IDS.has(agentId)) {
    throw new Error(
      `pm-mode-opencode 配置错误：options.agentId 不能设为 OpenCode 内置保留 agent id "${agentId}"` +
        `（保留 id：${[...RESERVED_AGENT_IDS].join(", ")}）。请使用默认 "${DEFAULT_AGENT_ID}" 或其他自定义 id（例如 "pm-coach"）。`
    );
  }
  if (!AGENT_ID_RE.test(agentId)) {
    throw new Error(
      `pm-mode-opencode 配置错误：options.agentId ${JSON.stringify(agentId)} 格式非法，必须匹配 /^[a-z][a-z0-9-]{0,63}$/` +
        `（小写字母开头，仅允许小写字母、数字和连字符，最长 64 字符）。`
    );
  }
  return agentId;
}

/**
 * Render the generated persona persona.md for a concrete PM agent id.
 * Replaces the `{{PM_AGENT_ID}}` placeholder in the OpenCode host overlay and
 * guards against any leftover placeholder (would indicate a stale/misspelled
 * generated persona.md).
 */
export function renderPersonaForAgent(personaText, agentId) {
  const rendered = String(personaText).split("{{PM_AGENT_ID}}").join(String(agentId));
  if (rendered.includes("{{PM_AGENT_ID}}")) {
    throw new Error(
      "pm-mode-opencode 内部错误：persona.md 渲染后仍残留 {{PM_AGENT_ID}} 占位符，请运行 npm run build:hosts -- --host opencode 重新生成 OpenCode 产物。"
    );
  }
  return rendered;
}

export default {
  id: PLUGIN_ID,
  async setup(ctx) {
    const options = ctx && ctx.options && typeof ctx.options === "object" ? ctx.options : {};
    const agentId = resolveAgentId(options);

    const data = loadPackageData({ pkgRoot: PKG_ROOT });
    const renderedPersona = renderPersonaForAgent(data.personaText, agentId);
    const homeDir = os.homedir();
    const configHome = resolveUserConfigHome({ homeDir });
    const loader = createSkillLoader({
      pkgRoot: PKG_ROOT,
      skillNames: data.skillNamesSet,
      homeDir,
      configHome,
    });

    // 1. Register (or update) the configured PM primary agent (default "pm").
    //    Only this agent id is updated: never modifies any other agent, never
    //    changes the default agent selection, and never sets a model/permissions.
    await ctx.agent.transform((editor) => {
      editor.update(agentId, (ag) => {
        ag.description = PM_AGENT_DESCRIPTION;
        ag.mode = "primary";
        ag.system = renderedPersona;
        ag.hidden = false;
        ag.color = PM_AGENT_COLOR;
      });
    });

    // 2. Register the dedicated pm_skill tool. Deliberately NOT via ctx.skill.transform.
    await ctx.tool.transform((editor) => {
      editor.namespace({ name: PM_TOOL_NAMESPACE, description: PM_NAMESPACE_DESCRIPTION });
      editor.add({
        name: PM_TOOL_NAME,
        description: PM_SKILL_TOOL_DESCRIPTION,
        input: {
          type: "object",
          properties: { name: { type: "string" } },
          required: ["name"],
          additionalProperties: false,
        },
        options: { namespace: PM_TOOL_NAMESPACE, codemode: false },
        execute: async (input, context) => {
          // Hard gate: only the PM agent may load bundled PM skills.
          if (!context || context.agent !== agentId) {
            const who = context && typeof context.agent === "string" ? context.agent : "未知（非 PM）";
            return {
              content: `PM_SKILL_ERROR: 拒绝访问：pm_skill 仅限 PM 模式（agent=${agentId}）调用，当前调用 agent 为 ${who}，不会加载任何 PM 技能正文。`,
            };
          }
          let requested = "";
          try {
            requested = input && typeof input.name === "string" ? input.name.trim() : "";
            if (!requested) {
              return {
                content:
                  "PM_SKILL_ERROR: 缺少技能名参数 name。请从系统提示的 101 个技能索引中选择准确的技能名后调用 pm_skill，例如 {\"name\":\"problem-statement\"}。",
              };
            }
            if (!SKILL_NAME_RE.test(requested) || !data.skillNamesSet.has(requested)) {
              const suggestions = suggestSkillNames(requested, data.skillNames);
              const hint = suggestions.length > 0 ? ` 名称相近的技能：${suggestions.join("、")}。` : "";
              return {
                content: `PM_SKILL_ERROR: 未知或非法的 PM 技能名 ${JSON.stringify(requested)}。请从系统提示的 101 个技能索引中选择准确的 kebab-case 技能名（例如 \"prd-development\"）。${hint}`,
              };
            }
            const workspaceDir = await resolveWorkspaceDirectory(ctx, context.sessionID);
            const record = loader.readSkill({ name: requested, workspaceDir });
            return { content: formatSkillEnvelope(record) };
          } catch (error) {
            return {
              content: `PM_SKILL_ERROR: 加载 PM 技能 ${requested || "(未提供名称)"} 失败：${error && error.message ? error.message : String(error)}。下一步：确认技能名后重试；若文件缺失请在仓库根运行 npm run build:hosts。`,
            };
          }
        },
      });
    });

    // 3. Hide the pm_skill declaration from every non-PM agent's model request.
    await ctx.session.hook("context", (ev) => {
      if (!ev || typeof ev !== "object") return;
      if (ev.agent !== agentId && ev.tools && typeof ev.tools === "object") {
        delete ev.tools[PM_TOOL_KEY];
      }
    });

    // 4. Register the 24 user-facing entry commands.
    await ctx.command.transform((editor) => {
      for (const name of data.userVisibleNames) {
        const description = commandDescriptionFromManifest(data.descriptionByName.get(name));
        editor.add({
          name,
          description,
          execute: async ({ sessionID, prompt, delivery } = {}) => {
            try {
              const workspaceDir = await resolveWorkspaceDirectory(ctx, sessionID);
              const record = loader.readSkill({ name, workspaceDir });
              const envelope = formatSkillEnvelope(record);

              let rawText = prompt && typeof prompt.text === "string" ? prompt.text : "";
              if (rawText.startsWith(`/${name}`)) {
                rawText = rawText.slice(name.length + 1);
              }
              rawText = rawText.trim();
              const argsText = rawText || EMPTY_ARGS_HINT;
              const finalText =
                `${envelope}\n\n` +
                `本次用户通过 /${name} 命令触发了 PM 技能。上面的 <skill_content> 为本次注入的 PM 技能正文，` +
                `请严格按当前 PM 人设与主流程规则执行，用户参数如下：\n${argsText}`;

              await ctx.session.switchAgent({ sessionID, agent: agentId });
              const payload = { sessionID, text: finalText };
              if (prompt && Array.isArray(prompt.files) && prompt.files.length > 0) {
                payload.files = prompt.files;
              }
              if (typeof delivery === "string" && delivery) {
                payload.delivery = delivery;
              }
              await ctx.session.prompt(payload);
            } catch (error) {
              // Never call session.prompt on failure (would waste a model turn).
              // OpenCode's command runner does not swallow execute() rejections:
              // rethrowing surfaces the failure to the caller/UI instead of a silent 200.
              // If the failure happens after switchAgent (e.g. session.prompt fails),
              // the session may already be on the PM agent; that state is safe to retry.
              if (ctx.logger && typeof ctx.logger.warn === "function") {
                ctx.logger.warn(
                  `[pm-mode-opencode] 命令 /${name} 执行失败：${error && error.message ? error.message : String(error)}`
                );
              }
              throw error instanceof Error ? error : new Error(String(error));
            }
          },
        });
      }
    });
  },
};
