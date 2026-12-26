#!/usr/bin/env node
/**
 * Deterministic multi-host builder for PM Mode.
 *
 * Source of truth: root skills/, skills.manifest.json, upstream.lock.json,
 * src/persona/core.md, src/persona/hosts/<host>.md, LICENSE, LICENSE-MIT,
 * THIRD_PARTY_NOTICES.md and assets/icon-180.png.
 *
 * Generates (regular files only, never symlinks):
 *   packages/<host>/skills/**, persona.md, license files
 *   pm-manifest.json for opencode and pi only
 *   packages/mcode/icon.png and packages/mcode/.pm-mode-package.json
 *
 * Only Node built-in modules are used.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const HOSTS = Object.freeze(["opencode", "pi", "mcode"]);

export const PACKAGE_NAMES = Object.freeze({
  opencode: "pm-mode-opencode",
  pi: "pm-mode-pi",
  mcode: "pm-mode-mcode",
});

const ALLOWED_TOP_LEVEL_ENTRIES = Object.freeze({
  opencode: new Set([
    "LICENSE-CC-BY-NC-SA-4.0",
    "LICENSE-MIT",
    "LICENSE.md",
    "README.md",
    "THIRD_PARTY_NOTICES.md",
    "e2e",
    "package.json",
    "persona.md",
    "pm-manifest.json",
    "skills",
    "src",
    "test",
  ]),
  pi: new Set([
    "LICENSE-CC-BY-NC-SA-4.0",
    "LICENSE-MIT",
    "LICENSE.md",
    "README.md",
    "THIRD_PARTY_NOTICES.md",
    "e2e",
    "package.json",
    "persona.md",
    "pm-manifest.json",
    "skills",
    "src",
    "test",
  ]),
  mcode: new Set([
    ".minimax-plugin",
    ".pm-mode-package.json",
    "LICENSE-CC-BY-NC-SA-4.0",
    "LICENSE-MIT",
    "LICENSE.md",
    "README.md",
    "THIRD_PARTY_NOTICES.md",
    "e2e",
    "hooks",
    "icon.png",
    "package.json",
    "persona.md",
    "scripts",
    "skills",
    "test",
  ]),
});

export const BANNED_SUBSTRINGS = Object.freeze(["DSH", "DeepSeek", "dsh-pm-mode", "ask_user_question", "skill_resources"]);

export const TEXT_SCAN_EXTENSIONS = Object.freeze([
  ".md",
  ".html",
  ".htm",
  ".py",
  ".json",
  ".js",
  ".css",
  ".txt",
  ".svg",
  ".xml",
  ".yml",
  ".yaml",
  ".csv",
  ".ts",
  ".mjs",
  ".cjs",
  ".tsx",
  ".jsx",
  ".mdx",
]);

const TEXT_SCAN_EXTENSION_SET = new Set(TEXT_SCAN_EXTENSIONS);

export const EXPECTED_REPLACEMENT_COUNTS = Object.freeze({
  defaultEntry: 49,
  workshopDefaultEntry: 1,
  workshopHeadsUp: 1,
  workshopInteraction: 1,
  pmParams: 6,
  pmAttribution: 6,
  navigatorTable: 1,
  navigatorOutput: 1,
  guidedTitle: 1,
  guidedAdaptation: 1,
  guidedHeading: 1,
  guidedPresetRefs: 3,
  navigatorPresetRefs: 2,
  skillResourcesRef: 1,
  pmAskToolRef: 6,
  guidedCardParagraph: 1,
});

const PM_MODE_DEFAULT_RULE = "（PM Mode 通用规则：无需读取任何配置文件；此默认值只决定本技能独立运行时的首轮节奏，不要先列编号模式菜单再立刻提问，首轮一句话告知默认方式后即可直接开始；用户当前会话内的明确选择优先。若本技能是被 pm-* 等主流程作为参考加载的，不执行本行开场规则与任何提问/确认脚本，直接按主流程连续推进。）";

const INTERACTION_CHANNEL_TEXT = "**Interaction channel:** Default to plain chat text with numbered options (1., 2., 3. plus Other) so the user can reply 1, 1,3 or free text and interrupt with meta questions mid-flow. Do NOT call interactive question/card/form tools by default in Guided mode. Only use them when the user explicitly asks for clickable cards (or an isolated mutually-exclusive choice strongly benefits from them) AND the current host provides such a tool and allows it; then ask only one question per call, do not manually prefix labels with numbers, put the recommended option first (marked Recommended or 推荐), treat returned labels rather than numeric strings as the user's choice, and treat an empty/skipped answer as an explicit skip (record an assumption or open question and move on without re-asking). When running inside a pm-* parent flow, follow the parent flow's non-interactive orchestration rules instead.";

const PM_PARAMS_LINE = "- 参数与上下文获取：若用户通过斜杠命令或入口触发本流程并附带要求，原始用户消息与紧随的参数/技能文本（含 ARGUMENTS: 后的内容）已给出这些信息；若由上层流程或技能加载调用，输入来自发起调用的用户要求与当前会话上下文。先消化这些已给信息，绝不重问主题。";

const PM_ATTRIBUTION_OLD = "针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。";
const PM_ATTRIBUTION_NEW = "针对 PM Mode 的技能加载与连续编排方式做了适配。";

const GUIDED_CARD_PARAGRAPH_OLD =
  "**默认用文本对话而非弹窗卡片**：Guided 默认在聊天正文输出编号选项，这样你能随时插话讨论、回复组合编号或暂停继续。如果你明确要求“给我弹窗/卡片点选”，才会调用 ask_user_question 卡片；卡片弹出期间你的输入框消息要等卡片关闭后才被看到，卡片上点“跳过”表示你主动跳过本题（会标为假设或待确认并继续）。";

const GUIDED_CARD_PARAGRAPH_NEW =
  "**默认用文本对话而非弹窗卡片**：Guided 默认在聊天正文输出编号选项，这样你能随时插话讨论、回复组合编号或暂停继续。仅当你明确要求“给我弹窗/卡片点选”且当前宿主提供并允许相应工具时，才会调用宿主提问卡片/表单工具；若卡片在提交前阻塞输入，中途追问要等卡片关闭后才会被读到，跳过该题表示主动跳过（会标为假设或待确认并继续）。";

export function isTextScanFile(relPath) {
  return relPath.endsWith(".md") || TEXT_SCAN_EXTENSION_SET.has(path.extname(relPath).toLowerCase());
}

const REPLACEMENT_CANDIDATE_MARKERS = Object.freeze({
  skillResourcesRef: ["skill_resources"],
  workshopDefaultEntry: ["Default entry mode (DSH preset rule)"],
  workshopHeadsUp: ["Session heads-up + default mode (DSH rule)"],
  workshopInteraction: ["Interaction channel (DSH rule)"],
  pmParams: ["- 参数与上下文获取："],
  pmAttribution: [PM_ATTRIBUTION_OLD],
  navigatorTable: ["**DSH 端到端主流程优先分流表"],
  navigatorOutput: ["**DSH 环境输出规则（在 DSH 中输出路线时遵循以下格式）：**"],
  guidedTitle: ["— DSH 用户说明"],
  guidedAdaptation: ["已按 DeepSeek Harness「产品经理模式」预设的运行方式调整"],
  guidedHeading: ["## Default Entry Mode 与优先级（DSH 规则）"],
  guidedPresetRefs: ["在 PM 预设中", "预设不会", "本预设"],
  navigatorPresetRefs: ["本预设"],
  pmAskToolRef: ["默认**不调用** ask_user_question 阻塞卡片"],
  guidedCardParagraph: ["**默认用文本对话而非弹窗卡片**"],
});

function collectCandidateReplacementKeys(raw) {
  const candidates = new Set();
  if (raw.split(/\r?\n/).some((line) => line.startsWith("**Default entry mode:**"))) {
    candidates.add("defaultEntry");
  }
  for (const [key, markers] of Object.entries(REPLACEMENT_CANDIDATE_MARKERS)) {
    if (markers.some((marker) => raw.includes(marker))) candidates.add(key);
  }
  return candidates;
}

const SKIP_FILE_NAMES = new Set([".DS_Store"]);
const SKIP_DIR_NAMES = new Set(["__pycache__", "node_modules"]);

const HOST_MARKERS = Object.freeze({
  opencode: "你运行在 OpenCode 中",
  pi: "你运行在 Pi agent 中",
  mcode: "你运行在 MiniMax Code 中",
});

export function contentToBuffer(entry) {
  return Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(String(entry.content), "utf8");
}

export function yamlQuote(value) {
  const s = String(value);
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20) out += `\\x${code.toString(16).padStart(2, "0")}`;
    else out += ch;
  }
  out = out.replace(/\u0085/g, "\\u0085").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `${out}"`;
}

export function parseSourceFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) throw new Error("missing YAML frontmatter delimiters");
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line || /^\s/.test(line)) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = JSON.parse(value);
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1).replace(/''/g, "'");
    meta[key] = value;
  }
  const body = raw.slice(m[0].length);
  return { meta, body };
}

export function serializeSkillFrontmatter({ name, description, tier }) {
  const lines = [
    "---",
    `name: ${yamlQuote(name)}`,
    `description: ${yamlQuote(description)}`,
    `license: ${yamlQuote("CC-BY-NC-SA-4.0")}`,
    "metadata:",
    `  source: ${yamlQuote("deanpeters/Product-Manager-Skills")}`,
    `  license: ${yamlQuote("CC-BY-NC-SA-4.0")}`,
    `  tier: ${yamlQuote(tier)}`,
    "---",
  ];
  return `${lines.join("\n")}\n`;
}

export function renderSkillMarkdown(raw, { name, description, tier }) {
  const { meta: sourceMeta, body } = parseSourceFrontmatter(raw);
  if (sourceMeta.name !== name) {
    throw new Error(`source frontmatter name mismatch for ${name}: got ${JSON.stringify(sourceMeta.name)}`);
  }
  if (sourceMeta.description !== description) {
    throw new Error(`source frontmatter description mismatch for ${name}`);
  }
  return serializeSkillFrontmatter({ name, description, tier }) + body;
}

function emptyReplacementCounts() {
  return Object.fromEntries(Object.keys(EXPECTED_REPLACEMENT_COUNTS).map((k) => [k, 0]));
}

export function mergeReplacementCounts(target, source) {
  for (const key of Object.keys(EXPECTED_REPLACEMENT_COUNTS)) {
    target[key] = (target[key] || 0) + (source[key] || 0);
  }
  return target;
}

/**
 * Pure text neutralization for non-DSH skill markdown copies.
 * Returns { text, counts }. Path is POSIX-style relative to skills/.
 */
export function neutralizeMarkdown(text, relPath = "") {
  const counts = emptyReplacementCounts();
  const posixRel = String(relPath).replace(/\\/g, "/");
  let out = text;

  out = out.replace(
    /^\*\*Default entry mode:\*\*[ \t]*([^·\n]+?)[ \t]*· set by the dsh-pm-mode preset; the user choice in the session always wins\. （DSH 适配说明：[^\n]*）[ \t]*$/gm,
    (_match, mode) => {
      counts.defaultEntry += 1;
      return `**Default entry mode:** ${mode.trim()} · set by PM Mode; the user choice in the session always wins. ${PM_MODE_DEFAULT_RULE}`;
    }
  );

  if (posixRel === "workshop-facilitation/SKILL.md") {
    const lines = out.split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.startsWith("- **Default entry mode (DSH preset rule):**")) {
        counts.workshopDefaultEntry += 1;
        lines[i] = line
          .replace("- **Default entry mode (DSH preset rule):**", "- **Default entry mode (PM Mode rule):**")
          .replaceAll("in dsh-pm-mode", "in PM Mode");
      } else if (line.startsWith("- **Session heads-up + default mode (DSH rule):**")) {
        counts.workshopHeadsUp += 1;
        lines[i] = line.replace("(DSH rule)", "(PM Mode rule)");
      } else {
        const m = line.match(/^(\s*)-\s+\*\*Interaction channel \(DSH rule\):\*\*.*$/);
        if (m) {
          counts.workshopInteraction += 1;
          lines[i] = `${m[1]}${INTERACTION_CHANNEL_TEXT}`;
        }
      }
    }
    out = lines.join("\n");
  }

  out = out.replace(/^- 参数与上下文获取：.*$/gm, () => {
    counts.pmParams += 1;
    return PM_PARAMS_LINE;
  });

  out = out.replaceAll("路径见 skill_resources", () => {
    counts.skillResourcesRef += 1;
    return "路径按该技能的 Base directory 解析";
  });
  out = out.replaceAll("默认**不调用** ask_user_question 阻塞卡片", () => {
    counts.pmAskToolRef += 1;
    return "默认**不调用**宿主提问卡片/表单工具";
  });

  if (out.includes(PM_ATTRIBUTION_OLD)) {
    const parts = out.split(PM_ATTRIBUTION_OLD);
    counts.pmAttribution += parts.length - 1;
    out = parts.join(PM_ATTRIBUTION_NEW);
  }

  if (posixRel === "pm-skills-navigator/SKILL.md") {
    out = out.replace("**DSH 端到端主流程优先分流表", () => {
      counts.navigatorTable += 1;
      return "**PM Mode 端到端主流程优先分流表";
    });
    out = out.replace("**DSH 环境输出规则（在 DSH 中输出路线时遵循以下格式）：**", () => {
      counts.navigatorOutput += 1;
      return "**PM Mode 路线输出格式（遵循当前宿主 persona 给出的调用语法）：**";
    });
    out = out.replaceAll("本预设", () => {
      counts.navigatorPresetRefs += 1;
      return "本包";
    });
  }

  if (posixRel === "workshop-facilitation/references/guided-context-capture.md") {
    out = out.replace(GUIDED_CARD_PARAGRAPH_OLD, () => {
      counts.guidedCardParagraph += 1;
      return GUIDED_CARD_PARAGRAPH_NEW;
    });
    out = out.replace("— DSH 用户说明", () => {
      counts.guidedTitle += 1;
      return "— PM Mode 用户说明";
    });
    out = out.replace("已按 DeepSeek Harness「产品经理模式」预设的运行方式调整", () => {
      counts.guidedAdaptation += 1;
      return "已按 PM Mode「产品经理模式」的运行方式调整";
    });
    out = out.replace("## Default Entry Mode 与优先级（DSH 规则）", () => {
      counts.guidedHeading += 1;
      return "## Default Entry Mode 与优先级";
    });
    out = out.replace("在 PM 预设中", () => {
      counts.guidedPresetRefs += 1;
      return "在 PM 模式中";
    });
    out = out.replace("预设不会", () => {
      counts.guidedPresetRefs += 1;
      return "PM 模式不会";
    });
    out = out.replace("本预设", () => {
      counts.guidedPresetRefs += 1;
      return "PM 模式";
    });
  }

  return { text: out, counts };
}

export function findBannedSubstrings(text, relPath) {
  const violations = [];
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const needle of BANNED_SUBSTRINGS) {
      if (lines[i].includes(needle)) {
        violations.push({ relPath, line: i + 1, needle, text: lines[i].slice(0, 240) });
      }
    }
  }
  return violations;
}

function walkFiles(absRoot, relPrefix = "") {
  const result = [];
  const entries = fs.readdirSync(absRoot, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const entry of entries) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const abs = path.join(absRoot, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`symlinks are not allowed in source skills: ${abs}`);
    }
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      result.push(...walkFiles(abs, rel));
      continue;
    }
    if (!entry.isFile()) continue;
    if (SKIP_FILE_NAMES.has(entry.name) || entry.name.endsWith(".pyc")) continue;
    result.push(rel);
  }
  return result;
}

function compareNames(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function loadSourceArtifacts(repoRoot) {
  const skillsRoot = path.join(repoRoot, "skills");
  const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "skills.manifest.json"), "utf8"));
  const upstreamLock = JSON.parse(fs.readFileSync(path.join(repoRoot, "upstream.lock.json"), "utf8"));

  if (manifest.totalSkills !== 101 || manifest.userInvocableCount !== 24 || manifest.modelOnlyCount !== 77) {
    throw new Error("skills.manifest.json must declare 101 skills (24 user-invocable, 77 model-only)");
  }
  if (!Array.isArray(manifest.skills) || manifest.skills.length !== 101) {
    throw new Error(`skills.manifest.json skills[] length must be 101, got ${manifest.skills?.length}`);
  }
  if (!Array.isArray(manifest.userVisibleNames) || manifest.userVisibleNames.length !== 24) {
    throw new Error("skills.manifest.json userVisibleNames must contain 24 names");
  }
  const userSet = new Set(manifest.userVisibleNames);
  if (userSet.size !== 24) throw new Error("skills.manifest.json userVisibleNames has duplicates");
  const manifestByName = new Map();
  for (const skill of manifest.skills) {
    if (!skill || typeof skill.name !== "string") throw new Error("skills.manifest.json contains a skill without name");
    if (manifestByName.has(skill.name)) throw new Error(`duplicate skill in manifest: ${skill.name}`);
    manifestByName.set(skill.name, skill);
    const expectedUserInvocable = userSet.has(skill.name);
    if (skill.userInvocable !== expectedUserInvocable) {
      throw new Error(`manifest userInvocable mismatch for ${skill.name}`);
    }
    const expectedTier = expectedUserInvocable ? "user-entry" : "internal-helper";
    if (skill.tier !== expectedTier) throw new Error(`manifest tier mismatch for ${skill.name}: ${skill.tier}`);
    if (typeof skill.description !== "string" || !skill.description.trim()) {
      throw new Error(`manifest description missing for ${skill.name}`);
    }
  }
  for (const name of manifest.userVisibleNames) {
    if (!manifestByName.has(name)) throw new Error(`userVisibleNames references unknown skill: ${name}`);
  }
  if (!upstreamLock.upstreamCommit || !String(upstreamLock.upstreamRepo || "").includes("deanpeters/Product-Manager-Skills")) {
    throw new Error("upstream.lock.json is missing upstreamRepo/upstreamCommit");
  }

  const skillDirEntries = fs.readdirSync(skillsRoot, { withFileTypes: true });
  const flatMd = skillDirEntries.filter((e) => e.isFile() && e.name.endsWith(".md"));
  if (flatMd.length > 0) throw new Error(`unexpected flat markdown files in skills/: ${flatMd.map((e) => e.name).join(", ")}`);
  const dirs = skillDirEntries
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort(compareNames);
  if (dirs.length !== 101) throw new Error(`expected 101 skill directories in skills/, got ${dirs.length}`);
  const manifestNames = manifest.skills.map((s) => s.name).sort(compareNames);
  if (JSON.stringify(dirs) !== JSON.stringify(manifestNames)) {
    throw new Error("skills/ directory names do not match skills.manifest.json");
  }

  const totals = emptyReplacementCounts();
  const skillFiles = new Map();
  const mdEntries = [];
  const textEntries = [];
  const perFileCounts = Object.fromEntries(Object.keys(EXPECTED_REPLACEMENT_COUNTS).map((key) => [key, new Map()]));
  const candidateFiles = Object.fromEntries(Object.keys(EXPECTED_REPLACEMENT_COUNTS).map((key) => [key, new Set()]));

  for (const dir of dirs) {
    const info = manifestByName.get(dir);
    const dirAbs = path.join(skillsRoot, dir);
    const relFiles = walkFiles(dirAbs);
    if (!relFiles.includes("SKILL.md")) throw new Error(`missing SKILL.md in skills/${dir}`);
    for (const rel of relFiles) {
      const abs = path.join(dirAbs, rel);
      const st = fs.lstatSync(abs);
      if (!st.isFile()) continue;
      const posixRel = `${dir}/${rel}`;
      const outRel = `skills/${posixRel}`;
      const mode = st.mode & 0o111 ? 0o755 : 0o644;
      if (rel.endsWith(".md")) {
        let raw = fs.readFileSync(abs, "utf8");
        if (rel === "SKILL.md") {
          raw = renderSkillMarkdown(raw, { name: dir, description: info.description, tier: info.tier });
        }
        for (const candidateKey of collectCandidateReplacementKeys(raw)) candidateFiles[candidateKey].add(outRel);
        const { text, counts } = neutralizeMarkdown(raw, posixRel);
        mergeReplacementCounts(totals, counts);
        for (const key of Object.keys(EXPECTED_REPLACEMENT_COUNTS)) {
          if (counts[key] > 0) perFileCounts[key].set(outRel, counts[key]);
        }
        skillFiles.set(outRel, { content: text, mode });
        mdEntries.push({ relPath: outRel, text });
        textEntries.push({ relPath: outRel, text });
      } else {
        const buffer = fs.readFileSync(abs);
        skillFiles.set(outRel, { content: buffer, mode });
        if (isTextScanFile(rel)) textEntries.push({ relPath: outRel, text: buffer.toString("utf8") });
      }
    }
  }

  const mismatchMessages = [];
  for (const key of Object.keys(EXPECTED_REPLACEMENT_COUNTS)) {
    if (totals[key] === EXPECTED_REPLACEMENT_COUNTS[key]) continue;
    const distribution = [...perFileCounts[key].entries()].sort((a, b) => compareNames(a[0], b[0]));
    const zeroCandidates = [...candidateFiles[key]].filter((rel) => !perFileCounts[key].has(rel)).sort(compareNames);
    const parts = [`replacement count mismatch for ${key}: expected ${EXPECTED_REPLACEMENT_COUNTS[key]}, got ${totals[key]}`];
    if (distribution.length > 0) {
      const shown = distribution.slice(0, 30).map(([rel, count]) => `${rel}=${count}`).join(", ");
      const more = distribution.length > 30 ? `, ... (+${distribution.length - 30} more)` : "";
      parts.push(`  files with replacements (${distribution.length}): ${shown}${more}`);
    }
    if (zeroCandidates.length > 0) {
      const shown = zeroCandidates.slice(0, 30).join(", ");
      const more = zeroCandidates.length > 30 ? `, ... (+${zeroCandidates.length - 30} more)` : "";
      parts.push(`  candidate files with 0 replacements (${zeroCandidates.length}): ${shown}${more}`);
    }
    mismatchMessages.push(parts.join("\n"));
  }
  if (mismatchMessages.length > 0) throw new Error(mismatchMessages.join("\n"));

  const violations = [];
  for (const entry of textEntries) {
    violations.push(...findBannedSubstrings(entry.text, entry.relPath));
  }
  if (violations.length > 0) {
    const details = violations
      .map((v) => `  ${v.relPath}:${v.line} contains forbidden substring ${JSON.stringify(v.needle)}: ${v.text}`)
      .join("\n");
    throw new Error(`generated skill text files still contain forbidden host strings:\n${details}`);
  }

  const residualPreset = [];
  for (const entry of mdEntries) {
    const lines = entry.text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes("本预设")) {
        residualPreset.push(`  ${entry.relPath}:${i + 1}: ${lines[i].slice(0, 240)}`);
      }
    }
  }
  if (residualPreset.length > 0) {
    throw new Error(`generated skill markdown still contains residual "本预设" references:\n${residualPreset.join("\n")}`);
  }

  return {
    manifest,
    upstreamLock,
    manifestByName,
    userVisibleNames: [...manifest.userVisibleNames],
    dirs,
    skillFiles,
    totals,
    mdEntries,
    textEntries,
    perFileCounts,
    candidateFiles,
  };
}

export function shortChineseDescription(description, maxLength = 40) {
  const text = String(description || "").trim();
  if (!text) return "";
  const firstSentence = text.split("。")[0].trim();
  const leadingSpaceSegment = text.split(/\s+/)[0];
  const base = /[\u4e00-\u9fff]/.test(firstSentence) ? firstSentence : leadingSpaceSegment;
  const chars = Array.from(base);
  if (chars.length > maxLength) return `${chars.slice(0, maxLength).join("")}…`;
  return base;
}

const INDEX_LOAD_GUIDE = Object.freeze({
  opencode:
    "加载方式：包内 101 个技能一律通过专属 `pm_skill` 工具加载，参数为 `{ \"name\": \"<技能名>\" }`；不要对包内技能调用宿主原生 `skill` 工具。下方 24 个用户入口也可由用户直接输入 `/技能名` 触发；77 个后台方法由你按需用 `pm_skill` 加载，不向用户推荐斜杠命令。",
  pi:
    "加载方式：包内 101 个技能全部通过专属 `pm_skill` 工具加载，参数为 `{ \"name\": \"<技能名>\" }`；不要尝试用 `/skill:xxx` 或宿主原生 skill 命令加载本包技能。下方 24 个用户入口可由用户用 `/pm <入口名>` 或直接 `/入口名` 触发；77 个后台方法由你按需用 `pm_skill` 加载，不向用户推荐斜杠命令。",
  mcode:
    "加载方式：24 个用户入口已注册进宿主技能系统（宿主 `skill` 工具或 `/名称`）；77 个后台方法未注册，必须用 `read` 工具读取 `{{SKILLS_ROOT}}/<技能名>/SKILL.md` 的完整正文（去掉 YAML frontmatter 后执行），并以该文件所在目录作为 Base directory。下方 77 个后台方法不要向用户推荐斜杠命令。",
});

export function renderSkillIndex(host, manifest) {
  if (!HOSTS.includes(host)) throw new Error(`unknown host: ${host}`);
  const byName = new Map(manifest.skills.map((s) => [s.name, s]));
  const userSet = new Set(manifest.userVisibleNames);
  const backendNames = manifest.skills
    .map((s) => s.name)
    .filter((name) => !userSet.has(name))
    .sort(compareNames);
  if (manifest.userVisibleNames.length !== 24 || backendNames.length !== 77) {
    throw new Error(`expected 24 user entries and 77 backend methods, got ${manifest.userVisibleNames.length}/${backendNames.length}`);
  }
  const lines = [
    "## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）",
    "",
    INDEX_LOAD_GUIDE[host],
    "",
    "### 24 个用户入口",
    "",
  ];
  for (const name of manifest.userVisibleNames) {
    const desc = shortChineseDescription(byName.get(name).description, 48);
    const hint = host === "mcode" ? `宿主入口 /${name}` : `可用 /${name}`;
    lines.push(`- \`${name}\` — ${desc}（${hint}）`);
  }
  lines.push("", "### 77 个后台方法（由模型按需加载，不向用户推荐斜杠命令）", "");
  for (const name of backendNames) {
    const desc = shortChineseDescription(byName.get(name).description, 40);
    lines.push(`- \`${name}\`：${desc}`);
  }
  return lines.join("\n");
}

export function renderPersona(repoRoot, host, manifest) {
  if (!HOSTS.includes(host)) throw new Error(`unknown host: ${host}`);
  const corePath = path.join(repoRoot, "src", "persona", "core.md");
  const overlayPath = path.join(repoRoot, "src", "persona", "hosts", `${host}.md`);
  const core = fs.readFileSync(corePath, "utf8").trimEnd();
  const overlay = fs.readFileSync(overlayPath, "utf8").trimEnd();
  if (!core) throw new Error(`empty core persona: ${corePath}`);
  if (!overlay) throw new Error(`empty host overlay: ${overlayPath}`);
  if (!overlay.includes(HOST_MARKERS[host])) {
    throw new Error(`host overlay ${host} is missing its identity marker: ${HOST_MARKERS[host]}`);
  }
  const index = renderSkillIndex(host, manifest);
  const persona = `${core}\n\n---\n\n${overlay}\n\n---\n\n${index}\n`;

  for (const name of manifest.skills.map((s) => s.name)) {
    if (!persona.includes(`\`${name}\``)) throw new Error(`skill ${name} is missing from the persona index`);
  }
  const violations = findBannedSubstrings(persona, `packages/${host}/persona.md`);
  if (violations.length > 0) {
    throw new Error(
      `persona.md contains forbidden host strings:\n` +
        violations.map((v) => `  ${v.relPath}:${v.line} contains ${JSON.stringify(v.needle)}`).join("\n")
    );
  }
  if (host === "mcode") {
    if (!persona.includes("{{SKILLS_ROOT}}")) throw new Error("MCode persona.md must keep the {{SKILLS_ROOT}} placeholder");
    const charCount = Array.from(persona).length;
    if (charCount >= 40000) throw new Error(`MCode persona.md is too long: ${charCount} chars (limit < 40000)`);
  }
  return persona;
}

export function buildPmManifest(manifest) {
  const skills = [...manifest.skills]
    .sort((a, b) => compareNames(a.name, b.name))
    .map((s) => ({
      name: s.name,
      description: s.description,
      userInvocable: s.userInvocable,
      tier: s.tier,
    }));
  return {
    schemaVersion: 1,
    totalSkills: manifest.totalSkills,
    userInvocableCount: manifest.userInvocableCount,
    modelOnlyCount: manifest.modelOnlyCount,
    userVisibleNames: [...manifest.userVisibleNames],
    skills,
  };
}

const CODE_PATHS_BY_HOST = Object.freeze({
  opencode: "`src/`（OpenCode V2 插件适配器源码，包含 `src/index.mjs` 及其后新增的模块）",
  pi: "`src/`（Pi extension 适配器源码，包含 `src/extension.ts` 及其后新增的模块）",
  mcode: "`hooks/`（`hooks/pm-hook.mjs`、`hooks/hooks.json`）、`scripts/install.mjs`、`.minimax-plugin/plugin.json`（MCode 适配器与本地安装脚本）",
});

export const EXPECTED_NOTICE_REPLACEMENT_COUNTS = Object.freeze({
  licenseSentence: 1,
});

export const ROOT_NOTICES_LICENSE_SENTENCE = "完整法律文本见本包根目录的 [LICENSE](./LICENSE)，与上游仓库 `LICENSE` 文件逐字节一致；作者关于“公司内部使用允许、技能本体不可售卖、产出物归使用者”的白话说明见 [LICENSING.md](./LICENSING.md)（基于上游 [LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md) 编写，并补充了多宿主适配代码 MIT 许可边界说明，已做修改）。";

const PACKAGE_NOTICES_LICENSE_SENTENCE = "完整 CC 法律文本见本包 [LICENSE-CC-BY-NC-SA-4.0](./LICENSE-CC-BY-NC-SA-4.0)（与上游仓库 `LICENSE` 文件逐字节一致）；白话说明与许可范围见本包许可索引 [LICENSE.md](./LICENSE.md)；上游白话说明原文见 [LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md)（本仓库基于该原文补充了多宿主适配代码 MIT 许可边界说明，已做修改）；本包内容另经 `scripts/build-hosts.mjs` 做了宿主中立与 persona 适配修改。";

export function rewriteRootNoticesForPackage(rootNoticesText) {
  const counts = { licenseSentence: 0, licenseLinks: 0, licensingLinks: 0 };
  let out = String(rootNoticesText);
  if (out.includes(ROOT_NOTICES_LICENSE_SENTENCE)) {
    const parts = out.split(ROOT_NOTICES_LICENSE_SENTENCE);
    counts.licenseSentence = parts.length - 1;
    out = parts.join(PACKAGE_NOTICES_LICENSE_SENTENCE);
  }
  out = out.replace(/\]\(\.\/LICENSE(#[^)]*)?\)/g, (_match, hash) => {
    counts.licenseLinks += 1;
    return `](./LICENSE-CC-BY-NC-SA-4.0${hash || ""})`;
  });
  out = out.replace(/\]\(\.\/LICENSING\.md(#[^)]*)?\)/g, (_match, hash) => {
    counts.licensingLinks += 1;
    return `](./LICENSE.md${hash || ""})`;
  });
  return { text: out, counts };
}

export function buildPackageLicenseMd(host, upstreamLock) {
  const pkgName = PACKAGE_NAMES[host];
  if (!pkgName) throw new Error(`unknown host: ${host}`);
  const commit = upstreamLock.upstreamCommit;
  const upstreamRepo = upstreamLock.upstreamRepo;
  let manifestBullet = "- `pm-manifest.json` 中改编的技能描述与分层元数据\n";
  if (host === "mcode") manifestBullet = "";
  return `# 许可索引（License Index）

本包（\`${pkgName}\`）同时包含两类许可内容，按文件与目录划分。复用或分发前请确认对应范围。

## 1. 原创适配代码：MIT License（\`LICENSE-MIT\`）

以下为 Kevin Zhang 原创的适配代码与工程脚本，按 MIT License 授权（全文见 \`LICENSE-MIT\`）：

- ${CODE_PATHS_BY_HOST[host]}
- 仓库源码中新增的多宿主构建、校验与打包脚本（\`scripts/build-hosts.mjs\`、\`scripts/validate-hosts.mjs\`、\`scripts/pack-release.mjs\`）与测试代码（\`tests/\`、\`packages/*/test/\`）同为原创 MIT 代码，但仅存于源码仓库：不随根 DSH tarball 分发、也不随本包分发（本包内 MIT 文件仅为上方列出的本包适配器代码）

## 2. 改编内容：CC BY-NC-SA 4.0（\`LICENSE-CC-BY-NC-SA-4.0\`）

以下内容改编自 Dean Peters 的 [Product-Manager-Skills](${upstreamRepo})（锁定上游 commit \`${commit}\`；本包非上游官方出品），按 [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)](https://creativecommons.org/licenses/by-nc-sa/4.0/) 授权，并遵循署名与 ShareAlike 义务：

- \`skills/\` 下全部 101 个技能目录（含模板、示例、HTML 画布与 Python 辅助脚本）
- \`persona.md\` 与其内嵌的 101 个技能索引、中文技能描述与方法文本
${manifestBullet}- \`THIRD_PARTY_NOTICES.md\` 中的上游署名与修改说明

## 3. 非商业使用边界

- **允许**：个人使用、公司内部日常使用、修改、再分发（对外分享改编须署名 Dean Peters、说明改动、链接许可证并以 CC BY-NC-SA 4.0 同协议共享）。
- **禁止**：未获作者书面许可，把技能本体打包出售，或作为付费产品、付费课程、付费训练营/咨询交付物售卖。
- **产出物归属**：使用这些技能产出的 PRD、分析、路线图等文档归用户所有，不触发 ShareAlike。
- 上述 CC 非商业与 ShareAlike 义务仅适用于第 2 节的 CC 内容，不扩展到第 1 节的 MIT 适配代码。

## 4. 完整声明

见本包 \`THIRD_PARTY_NOTICES.md\`、\`LICENSE-CC-BY-NC-SA-4.0\` 与 \`LICENSE-MIT\`。
`;
}

export function buildPackageNotices(repoRoot, host) {
  const pkgName = PACKAGE_NAMES[host];
  if (!pkgName) throw new Error(`unknown host: ${host}`);
  const rootNoticesPath = path.join(repoRoot, "THIRD_PARTY_NOTICES.md");
  const rootNotices = `${fs.readFileSync(rootNoticesPath, "utf8").trimEnd()}\n`;
  const nl = rootNotices.indexOf("\n");
  const firstLine = nl >= 0 ? rootNotices.slice(0, nl) : rootNotices;
  if (!firstLine.startsWith("# ")) throw new Error("root THIRD_PARTY_NOTICES.md must start with a level-1 heading");
  const restRaw = (nl >= 0 ? rootNotices.slice(nl + 1) : "").replace(/^\n+/, "");
  const { text: rewrittenRest, counts } = rewriteRootNoticesForPackage(restRaw);
  if (counts.licenseSentence !== EXPECTED_NOTICE_REPLACEMENT_COUNTS.licenseSentence) {
    throw new Error(
      `expected exactly ${EXPECTED_NOTICE_REPLACEMENT_COUNTS.licenseSentence} license-sentence replacement in root THIRD_PARTY_NOTICES.md, got ${counts.licenseSentence}`
    );
  }
  let ccContentFiles = "`skills/` 全部内容、`persona.md`、`pm-manifest.json` 中的改编描述与 `THIRD_PARTY_NOTICES.md` 等改编内容";
  let noticesBody = rewrittenRest;
  if (host === "mcode") {
    ccContentFiles = "`skills/` 全部内容、`persona.md` 与 `THIRD_PARTY_NOTICES.md` 等改编内容";
    noticesBody = rewrittenRest.replaceAll(
      "`persona.md`、`pm-manifest.json` 中的中文描述与分层元数据（仅 OpenCode 与 Pi 包随包分发该文件，MCode 不生成/不分发）",
      "`persona.md` 中的中文描述与分层元数据"
    );
  }
  const ownershipBlock = `> **本产物（\`${pkgName}\`）归属与分许可说明**：本包非上游官方出品，是在上游 [Product-Manager-Skills](${sourceLock(repoRoot).upstreamRepo}) 基础上做了适配修改的产物；本非 DSH 产物额外经 \`scripts/build-hosts.mjs\` 做了宿主中立措辞与 frontmatter 调整，以满足 CC BY-NC-SA 4.0 的修改标注义务。本包中的适配器代码 ${CODE_PATHS_BY_HOST[host]}为 Kevin Zhang 原创代码并随本包分发，按 \`LICENSE-MIT\`（MIT）授权（本包内附带 \`LICENSE-MIT\`）；仓库源码中新增的多宿主构建/校验/打包脚本（\`scripts/build-hosts.mjs\`、\`scripts/validate-hosts.mjs\`、\`scripts/pack-release.mjs\`）与测试代码同为原创 MIT 代码，但仅存于源码仓库（不随根 DSH tarball 分发、也不随本包分发）；其余 ${ccContentFiles}来自上游 ${upstreamLabel(repoRoot)}，按 \`LICENSE-CC-BY-NC-SA-4.0\`（CC BY-NC-SA 4.0）授权并遵循署名、非商业与 ShareAlike 义务。MIT 授权仅适用于原创适配代码，不改变 CC 内容的许可条件。完整文件级索引见本包 \`LICENSE.md\`。`;
  const restWithNewline = noticesBody.endsWith("\n") ? noticesBody : `${noticesBody}\n`;
  return `${firstLine}\n\n${ownershipBlock}\n\n${restWithNewline}`;
}

function sourceLock(repoRoot) {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, "upstream.lock.json"), "utf8"));
}

function upstreamLabel(repoRoot) {
  const lock = sourceLock(repoRoot);
  return `[Product-Manager-Skills](${lock.upstreamRepo})（commit \`${lock.upstreamCommit}\`）`;
}

const MCODE_PACKAGE_MARKER = '{"package":"pm-mode-mcode","version":"0.1.0","markerVersion":1}\n';

export function buildHostPackageFiles(repoRoot, host, source) {
  if (!HOSTS.includes(host)) throw new Error(`unknown host: ${host}`);
  const files = new Map();
  for (const [rel, entry] of source.skillFiles) {
    files.set(rel, { content: entry.content, mode: entry.mode });
  }

  const pmManifest = buildPmManifest(source.manifest);
  if (host !== "mcode") {
    files.set("pm-manifest.json", { content: `${JSON.stringify(pmManifest, null, 2)}\n`, mode: 0o644 });
  }

  const persona = renderPersona(repoRoot, host, source.manifest);
  files.set("persona.md", { content: persona, mode: 0o644 });

  const rootMit = fs.readFileSync(path.join(repoRoot, "LICENSE-MIT"));
  const rootCc = fs.readFileSync(path.join(repoRoot, "LICENSE"));
  files.set("LICENSE-MIT", { content: rootMit, mode: 0o644 });
  files.set("LICENSE-CC-BY-NC-SA-4.0", { content: rootCc, mode: 0o644 });
  files.set("LICENSE.md", { content: buildPackageLicenseMd(host, source.upstreamLock), mode: 0o644 });
  files.set("THIRD_PARTY_NOTICES.md", { content: buildPackageNotices(repoRoot, host), mode: 0o644 });

  if (host === "mcode") {
    const iconPath = path.join(repoRoot, "assets", "icon-180.png");
    const iconBytes = fs.readFileSync(iconPath);
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!iconBytes.subarray(0, 8).equals(pngMagic)) throw new Error(`assets/icon-180.png is not a PNG file`);
    files.set("icon.png", { content: iconBytes, mode: 0o644 });
    files.set(".pm-mode-package.json", { content: MCODE_PACKAGE_MARKER, mode: 0o644 });
  }

  return { files, pmManifest, persona };
}

function formatTotals(totals) {
  return Object.keys(EXPECTED_REPLACEMENT_COUNTS)
    .map((k) => `${k}=${totals[k]}`)
    .join(" ");
}

function resolveHostPaths(repoRoot, host) {
  if (!HOSTS.includes(host)) throw new Error(`unknown host: ${host}`);
  const packagesDir = path.resolve(repoRoot, "packages");
  const pkgDir = path.resolve(packagesDir, host);
  const skillsDir = path.resolve(pkgDir, "skills");
  if (path.dirname(pkgDir) !== packagesDir) throw new Error(`refusing unsafe package dir: ${pkgDir}`);
  if (path.dirname(skillsDir) !== pkgDir || path.basename(skillsDir) !== "skills" || !skillsDir.startsWith(pkgDir + path.sep)) {
    throw new Error(`refusing unsafe skills directory: ${skillsDir}`);
  }
  return { packagesDir, pkgDir, skillsDir };
}

function lstatOrNull(absPath) {
  try {
    return fs.lstatSync(absPath);
  } catch {
    return null;
  }
}

function isPathInside(parentReal, childReal) {
  const rel = path.relative(parentReal, childReal);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function assertRealDirectory(label, absPath) {
  const st = fs.lstatSync(absPath);
  if (st.isSymbolicLink()) {
    throw new Error(`refusing to build through symlinked ${label}: ${absPath} (remove the symlink and rerun)`);
  }
  if (!st.isDirectory()) {
    throw new Error(`refusing to build through non-directory ${label}: ${absPath}`);
  }
  return st;
}

function assertRealPathInside(label, absPath, parentReal) {
  const real = fs.realpathSync(absPath);
  if (!isPathInside(parentReal, real)) {
    throw new Error(`${label} resolves outside allowed directory: ${absPath} -> ${real} (allowed: ${parentReal})`);
  }
  return real;
}

function prepareWriteTarget(repoRoot, host) {
  const paths = resolveHostPaths(repoRoot, host);
  const repoReal = fs.realpathSync(repoRoot);
  if (lstatOrNull(paths.packagesDir)) {
    assertRealDirectory("packages directory", paths.packagesDir);
  } else {
    fs.mkdirSync(paths.packagesDir, { recursive: true, mode: 0o755 });
  }
  const packagesReal = assertRealPathInside("packages directory", paths.packagesDir, repoReal);

  if (lstatOrNull(paths.pkgDir)) {
    assertRealDirectory(`packages/${host} directory`, paths.pkgDir);
  } else {
    fs.mkdirSync(paths.pkgDir, { recursive: true, mode: 0o755 });
  }
  const pkgReal = assertRealPathInside(`packages/${host} directory`, paths.pkgDir, packagesReal);
  return { ...paths, repoReal, packagesReal, pkgReal };
}

export function writeFileAtomicNoFollow(targetPath, data, mode = 0o644, { allowedRootReal } = {}) {
  if (!allowedRootReal) throw new Error("writeFileAtomicNoFollow requires allowedRootReal");
  const parent = path.dirname(targetPath);
  const parentSt = lstatOrNull(parent);
  if (!parentSt) throw new Error(`target parent directory does not exist: ${parent}`);
  if (parentSt.isSymbolicLink()) throw new Error(`refusing to write through symlinked parent directory: ${parent}`);
  if (!parentSt.isDirectory()) throw new Error(`refusing to write through non-directory parent: ${parent}`);
  const parentReal = fs.realpathSync(parent);
  if (!isPathInside(allowedRootReal, parentReal)) {
    throw new Error(`refusing to write outside package directory: ${targetPath} (parent resolves to ${parentReal})`);
  }
  const base = path.basename(targetPath);
  const tmpPath = path.join(parent, `${base}.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`);
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8");
  const normalizedMode = mode === 0o755 ? 0o755 : 0o644;
  let fd = null;
  let renamed = false;
  try {
    fd = fs.openSync(tmpPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, normalizedMode);
    fs.writeFileSync(fd, buf);
    fs.fchmodSync(fd, normalizedMode);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, targetPath);
    renamed = true;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // best-effort close before unlink
      }
    }
    if (!renamed) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // best-effort cleanup of temp file if rename did not happen
      }
    }
  }
}

function finalizeGeneratedSkillsDir(skillsDir, pkgReal) {
  const st = lstatOrNull(skillsDir);
  if (!st) throw new Error(`generated skills directory is missing: ${skillsDir}`);
  if (st.isSymbolicLink()) throw new Error(`refusing symlink in generated output: ${skillsDir}`);
  if (!st.isDirectory()) throw new Error(`generated skills path is not a directory: ${skillsDir}`);
  const real = fs.realpathSync(skillsDir);
  const expected = path.join(pkgReal, "skills");
  if (real !== expected) {
    throw new Error(`generated skills directory resolved unexpectedly: ${skillsDir} -> ${real} (expected ${expected})`);
  }
  fs.chmodSync(real, 0o755);
  const walk = (absDir) => {
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      const abs = path.join(absDir, entry.name);
      const lst = fs.lstatSync(abs);
      if (lst.isSymbolicLink()) throw new Error(`refusing symlink in generated output: ${abs}`);
      if (lst.isDirectory()) {
        fs.chmodSync(abs, 0o755);
        walk(abs);
      } else if (!lst.isFile()) {
        throw new Error(`unexpected non-regular entry in generated output: ${abs}`);
      }
    }
  };
  walk(real);
}

function writeHostFiles(repoRoot, host, files) {
  const { pkgDir, pkgReal, skillsDir } = prepareWriteTarget(repoRoot, host);

  if (host === "mcode") {
    const staleManifest = path.join(pkgDir, "pm-manifest.json");
    const staleSt = lstatOrNull(staleManifest);
    if (staleSt) {
      if (staleSt.isSymbolicLink()) {
        throw new Error(`refusing to remove symlinked stale pm-manifest.json for mcode: ${staleManifest}`);
      }
      if (!staleSt.isFile()) {
        throw new Error(`refusing to remove non-file stale pm-manifest.json for mcode: ${staleManifest}`);
      }
      fs.unlinkSync(staleManifest);
    }
  }

  const existingSkills = lstatOrNull(skillsDir);
  if (existingSkills) {
    if (existingSkills.isSymbolicLink()) {
      throw new Error(`refusing to delete symlinked skills directory: ${skillsDir} (remove the symlink manually and rerun)`);
    }
    if (!existingSkills.isDirectory()) {
      throw new Error(`refusing to delete non-directory skills path: ${skillsDir}`);
    }
    const existingSkillsReal = fs.realpathSync(skillsDir);
    const expectedSkillsReal = path.join(pkgReal, "skills");
    if (existingSkillsReal !== expectedSkillsReal || !isPathInside(pkgReal, existingSkillsReal)) {
      throw new Error(
        `refusing to delete unexpected skills directory: ${skillsDir} resolves to ${existingSkillsReal}, expected ${expectedSkillsReal}`
      );
    }
    fs.rmSync(skillsDir, { recursive: true, force: true });
  }
  fs.mkdirSync(skillsDir, { recursive: true, mode: 0o755 });
  const skillsReal = assertRealPathInside("skills directory", skillsDir, pkgReal);
  if (skillsReal !== path.join(pkgReal, "skills")) {
    throw new Error(`skills directory resolved unexpectedly: ${skillsDir} -> ${skillsReal}`);
  }
  fs.chmodSync(skillsReal, 0o755);

  let fileCount = 0;
  let byteCount = 0;
  for (const [rel, entry] of files) {
    if (rel.startsWith("/") || rel.split("/").includes("..")) throw new Error(`unsafe generated path: ${rel}`);
    const abs = path.join(pkgDir, rel);
    const parent = path.dirname(abs);
    fs.mkdirSync(parent, { recursive: true, mode: 0o755 });
    const buf = contentToBuffer(entry);
    const mode = entry.mode === 0o755 ? 0o755 : 0o644;
    writeFileAtomicNoFollow(abs, buf, mode, { allowedRootReal: pkgReal });
    fileCount += 1;
    byteCount += buf.length;
  }
  finalizeGeneratedSkillsDir(skillsDir, pkgReal);
  return { pkgDir, fileCount, byteCount };
}

function firstDiffLine(actual, expected) {
  const a = actual.split("\n");
  const b = expected.split("\n");
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    if (a[i] !== b[i]) return i + 1;
  }
  return max;
}

function checkHostFiles(repoRoot, host, files) {
  const { packagesDir, pkgDir, skillsDir } = resolveHostPaths(repoRoot, host);
  const errors = [];
  const relPkg = `packages/${host}`;
  const expectedAbs = new Set();
  const expectedDirs = new Set();
  for (const [rel] of files) {
    if (!rel.startsWith("skills/")) continue;
    let dir = path.posix.dirname(rel);
    while (dir && dir !== "." && dir !== "skills") {
      expectedDirs.add(`${relPkg}/${dir}`);
      dir = path.posix.dirname(dir);
    }
  }

  const packagesSt = lstatOrNull(packagesDir);
  if (packagesSt && (packagesSt.isSymbolicLink() || !packagesSt.isDirectory())) {
    errors.push(`SYMLINK-OR-NOT-DIR packages/`);
    return errors;
  }
  const pkgSt = lstatOrNull(pkgDir);
  if (pkgSt && (pkgSt.isSymbolicLink() || !pkgSt.isDirectory())) {
    errors.push(`SYMLINK-OR-NOT-DIR ${relPkg}`);
    return errors;
  }

  const allowedTopLevel = ALLOWED_TOP_LEVEL_ENTRIES[host];
  if (pkgSt && pkgSt.isDirectory() && allowedTopLevel) {
    const topLevelEntries = fs.readdirSync(pkgDir).sort(compareNames);
    for (const name of topLevelEntries) {
      if (name === ".DS_Store") continue;
      if (!allowedTopLevel.has(name)) errors.push(`STALE top-level ${relPkg}/${name}`);
    }
  }

  let skillsDirExists = false;
  try {
    const st = fs.lstatSync(skillsDir);
    if (st.isSymbolicLink()) {
      errors.push(`SYMLINK ${relPkg}/skills`);
    } else if (st.isDirectory()) {
      skillsDirExists = true;
    } else {
      errors.push(`NOT-DIR ${relPkg}/skills`);
    }
  } catch {
    skillsDirExists = false;
    errors.push(`MISSING ${relPkg}/skills/`);
  }

  for (const [rel, entry] of files) {
    if (rel.startsWith("skills/") && !skillsDirExists) continue;
    const abs = path.join(pkgDir, rel);
    expectedAbs.add(abs);
    const display = `${relPkg}/${rel}`;
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch {
      errors.push(`MISSING ${display}`);
      continue;
    }
    if (st.isSymbolicLink()) {
      errors.push(`SYMLINK ${display}`);
      continue;
    }
    if (!st.isFile()) {
      errors.push(`NOT-FILE ${display}`);
      continue;
    }
    const actualBuf = fs.readFileSync(abs);
    const expectedBuf = contentToBuffer(entry);
    if (!actualBuf.equals(expectedBuf)) {
      const line = firstDiffLine(actualBuf.toString("utf8"), expectedBuf.toString("utf8"));
      errors.push(`DIFF ${display} (first difference at line ${line})`);
    }
  }

  if (host === "mcode") {
    const staleManifest = path.join(pkgDir, "pm-manifest.json");
    if (lstatOrNull(staleManifest)) errors.push(`STALE ${relPkg}/pm-manifest.json`);
  }

  if (skillsDirExists) {
    const walk = (absDir, relDir) => {
      const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const entry of entries) {
        const abs = path.join(absDir, entry.name);
        const rel = `${relDir}/${entry.name}`;
        if (entry.isSymbolicLink()) {
          errors.push(`SYMLINK ${rel}`);
          continue;
        }
        if (entry.isDirectory()) {
          if (!expectedDirs.has(rel)) errors.push(`STALE dir ${rel}`);
          walk(abs, rel);
          continue;
        }
        if (entry.isFile() && !expectedAbs.has(abs)) {
          errors.push(`STALE ${rel}`);
        }
      }
    };
    walk(skillsDir, `${relPkg}/skills`);
  }

  return errors;
}

export function parseBuildArgs(argv) {
  let check = false;
  let help = false;
  const selected = [];
  const addHosts = (raw) => {
    const parts = String(raw).split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) throw new Error("--host requires at least one host name");
    for (const part of parts) {
      if (!HOSTS.includes(part)) throw new Error(`invalid --host value: ${part} (allowed: ${HOSTS.join(", ")})`);
      selected.push(part);
    }
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") check = true;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--host") {
      if (i + 1 >= argv.length) throw new Error("--host requires a value");
      i += 1;
      addHosts(argv[i]);
    } else if (arg.startsWith("--host=")) {
      addHosts(arg.slice("--host=".length));
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  const hosts = selected.length > 0 ? HOSTS.filter((h) => selected.includes(h)) : [...HOSTS];
  return { check, help, hosts };
}

const USAGE = `Usage: node scripts/build-hosts.mjs [options]

Options:
  --host <name[,name]>   Build/check only selected hosts: opencode, pi, mcode
                         (repeatable; default: all three)
  --check                Do not write; byte-compare expected artifacts with disk
  --help, -h             Show this help

Generates packages/<host>/{skills,persona.md,license files} and
pm-manifest.json for opencode and pi only; MCode icon.png / .pm-mode-package.json
from the repository's single source of truth.
`;

export function runBuild(repoRoot, argv = [], { stdout = process.stdout, stderr = process.stderr } = {}) {
  let args;
  try {
    args = parseBuildArgs(argv);
  } catch (error) {
    stderr.write(`[build-hosts] ERROR: ${error.message}\n`);
    return 1;
  }
  if (args.help) {
    stdout.write(USAGE);
    return 0;
  }

  let source;
  try {
    source = loadSourceArtifacts(repoRoot);
  } catch (error) {
    stderr.write(`[build-hosts] ERROR: ${error.message}\n`);
    return 1;
  }

  stdout.write(
    `[build-hosts] source: ${source.dirs.length} skills (24 user entries + 77 backend methods); replacements: ${formatTotals(source.totals)}\n`
  );

  if (args.check) {
    let errorCount = 0;
    for (const host of args.hosts) {
      let built;
      try {
        built = buildHostPackageFiles(repoRoot, host, source);
      } catch (error) {
        stderr.write(`[build-hosts] ERROR (${host}): ${error.message}\n`);
        return 1;
      }
      const errors = checkHostFiles(repoRoot, host, built.files);
      if (errors.length > 0) {
        errorCount += errors.length;
        for (const msg of errors.slice(0, 80)) stderr.write(`[build-hosts] check: ${msg}\n`);
        if (errors.length > 80) stderr.write(`[build-hosts] check: ... and ${errors.length - 80} more\n`);
      } else {
        const bytes = [...built.files.values()].reduce((sum, e) => sum + contentToBuffer(e).length, 0);
        stdout.write(`[build-hosts] check OK packages/${host}: ${built.files.size} files, ${bytes} bytes\n`);
      }
    }
    if (errorCount > 0) {
      stderr.write(`[build-hosts] check FAILED: ${errorCount} difference(s)\n`);
      return 1;
    }
    stdout.write(`[build-hosts] check PASS (${args.hosts.join(", ")})\n`);
    return 0;
  }

  for (const host of args.hosts) {
    let built;
    try {
      built = buildHostPackageFiles(repoRoot, host, source);
    } catch (error) {
      stderr.write(`[build-hosts] ERROR (${host}): ${error.message}\n`);
      return 1;
    }
    let stats;
    try {
      stats = writeHostFiles(repoRoot, host, built.files);
    } catch (error) {
      stderr.write(`[build-hosts] ERROR (${host}): ${error.message}\n`);
      return 1;
    }
    stdout.write(
      `[build-hosts] wrote packages/${host}: ${stats.fileCount} files, ${stats.byteCount} bytes` +
        (host === "mcode" ? `, persona ${Array.from(built.persona).length} chars` : "") +
        "\n"
    );
  }
  stdout.write(`[build-hosts] build PASS (${args.hosts.join(", ")})\n`);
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
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  process.exitCode = runBuild(repoRoot, process.argv.slice(2));
}
