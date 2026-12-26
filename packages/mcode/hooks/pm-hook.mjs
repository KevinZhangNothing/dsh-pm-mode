#!/usr/bin/env node
/**
 * PM Mode hook for MiniMax Code (Preview).
 *
 * Single-file, pure ESM, zero third-party dependencies. The hook is invoked by
 * MCode as a command handler for SessionStart and UserPromptSubmit:
 *   node "${PLUGIN_ROOT}/hooks/pm-hook.mjs"
 *
 * Contract notes (verified against MCode 0.7.4):
 * - stdin is a JSON object: { ...payload, hook_event_name, session_id, cwd, ... }
 * - stdout is parsed only when non-empty:
 *     { "hookSpecificOutput": { "hookEventName": "<same event>", "additionalContext": "<text>" } }
 * - empty stdout (zero bytes) is a clean no-op.
 * - exit code must be 0; all failures degrade to empty stdout.
 * - the process cwd is the user workspace, so all plugin paths are derived from
 *   import.meta.url and all session state lives in PLUGIN_DATA.
 * - the hook is strictly local: no network, no child processes, no reads of
 *   pm-manifest.json (that file is not part of the published package files).
 * - context injection strategy: the full PM persona is injected only on the
 *   turn that enters PM mode (`entered`) and on `SessionStart` for an already
 *   enabled session (`restored`, covering startup, resume, and post-compact
 *   recovery where MCode emits `SessionStart` with `source: "compact"`).
 *   Ordinary `UserPromptSubmit` prompts in an enabled session return empty
 *   stdout and only refresh the state file mtime, because MCode persists
 *   `UserPromptSubmit` additionalContext into the user message history; naive
 *   per-turn injection would accumulate ~15k chars per turn (O(N^2) growth) and
 *   could double-inject in the same turn right after `SessionStart`.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const HOOK_DIR = path.dirname(fileURLToPath(import.meta.url));
export const HOOK_PATH = fileURLToPath(import.meta.url);
export const PLUGIN_ROOT = path.resolve(HOOK_DIR, "..");
export const SKILLS_DIR = path.join(PLUGIN_ROOT, "skills");
export const PLUGIN_JSON_PATH = path.join(PLUGIN_ROOT, ".minimax-plugin", "plugin.json");
export const PERSONA_PATH = path.join(PLUGIN_ROOT, "persona.md");

export const SKILLS_ROOT_PLACEHOLDER = "{{SKILLS_ROOT}}";
export const MAX_ADDITIONAL_CONTEXT_CHARS = 60000;
export const EXPECTED_USER_ENTRY_COUNT = 24;
export const TOTAL_SKILL_COUNT = 101;

export const GC_MARKER_NAME = ".last-gc";
export const GC_INTERVAL_MS = 60 * 60 * 1000;
export const STATE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const STATE_FILE_RE = /^[0-9a-f]{40}\.json$/;

export const EXIT_ACK_TEXT =
  "用户已退出产品经理模式，本轮起恢复默认助手行为，不再套用 PM 教练与主流程规则。";

const MODE_HEADERS = {
  entered:
    "[PM Mode 会话规则：PM 模式已开启。以下产品经理模式人设与索引在本会话持续生效；用户可随时说“退出产品经理模式”或输入 /pm-exit 退出。]",
  restored:
    "[PM Mode 会话规则：会话恢复：PM 模式已恢复。以下产品经理模式人设与索引在本会话持续生效；用户可随时说“退出产品经理模式”或输入 /pm-exit 退出。]",
};

const SKILL_PATH_RE = /^skills\/([a-z0-9]+(?:-[a-z0-9]+)*)\/SKILL\.md$/;
const EXIT_SLASH_RE = /^\/(?:pm-exit|exit-pm)(?:\s|$)/i;
const EXIT_PM_OFF_RE = /^\/pm\s+(?:off|exit)(?:\s|$)/i;
const EXIT_NL_RE = /(?:退出|关闭)\s*(?:产品经理模式|PM\s*模式)/giu;
const EXIT_NEGATION_RE = /(?:不|别|勿|未|没|无)[^，。！!；;]{0,4}$/u;
const NEGATION_WINDOW_CHARS = 8;
const ENGLISH_NEGATION_WINDOW_CHARS = 24;
const ENGLISH_NEGATION_RE =
  /\b(?:don'?t|do not|doesn'?t|does not|didn'?t|did not|won'?t|will not|never|no need to|not)\s+(?:\w+\s+){0,2}$/i;
const QUESTION_BEFORE_WINDOW_CHARS = 12;
const QUESTION_AFTER_WINDOW_CHARS = 8;
const QUESTION_BEFORE_RE =
  /(?:怎么|怎样|如何|为什么|为啥|能否|能不能|可不可以|是否|想不想|要不要)[^，。！？!?；;\n]{0,6}$/u;
const QUESTION_BEFORE_EN_RE =
  /\b(?:how|why|how do I|how can I|can I|could I|should I|can you|could you|would you)\b[^.!?;\n]{0,24}$/i;
const QUESTION_AFTER_RE = /^\s*(?:可以吗|行不行|吗|嘛|呢|行吗|好吗|？|\?)/u;
const ENTER_PM_SLASH_RE = /^\/pm(?:\s|$)/;
const ENTER_SLASH_RE = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\s|$)/;
const ENTER_NL_RE =
  /进入产品经理模式|开启产品经理模式|启动产品经理模式|以产品经理模式|用产品经理模式|产品经理模式帮我|产品经理模式：|enter PM mode|start PM mode/i;
const ENTER_NL_GLOBAL_RE = new RegExp(ENTER_NL_RE.source, "gi");
const SKILL_CONTENT_TAG_RE = /<skill_content\s+name=["']?([a-z0-9-]+)/gi;
const SKILL_HEADING_RE = /^#\s*Skill:\s*([a-z0-9-]+)\b/gim;
const SKILL_LOCATION_RE = /Location:\s*[^\n]*\/skills\/([a-z0-9-]+)\/SKILL\.md/gi;

function writeStderrOnce(message) {
  try {
    process.stderr.write(`[pm-hook] ${message}\n`);
  } catch {
    // stderr is best-effort only; never affect the hook result.
  }
}

function errorMessage(error) {
  if (error && typeof error === "object" && typeof error.message === "string") return error.message;
  return String(error);
}

/**
 * Parse raw stdin text into the normalized hook payload.
 * Returns null when stdin is not a JSON object (caller treats it as a no-op).
 */
export function parseHookInput(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const eventName = typeof parsed.hook_event_name === "string" ? parsed.hook_event_name : "";
  const rawSessionId = typeof parsed.session_id === "string" ? parsed.session_id : "";
  const sessionId = rawSessionId.length > 0 ? rawSessionId : null;
  const prompt = typeof parsed.prompt === "string" ? parsed.prompt : "";
  const cwd = typeof parsed.cwd === "string" ? parsed.cwd : null;
  const source = typeof parsed.source === "string" ? parsed.source : null;
  return { eventName, sessionId, prompt, cwd, source };
}

/**
 * Build a minimal hookSpecificOutput document for the given event.
 * Only `hookSpecificOutput` is emitted at top level; `systemMessage` is never
 * emitted so MCode does not surface hook UI noise.
 */
export function buildContextOutput(eventName, text) {
  if (typeof eventName !== "string" || eventName.length === 0) return null;
  if (typeof text !== "string" || text.length === 0) return null;
  return {
    hookSpecificOutput: {
      hookEventName: eventName,
      additionalContext: text,
    },
  };
}

/**
 * Extract the 24 user-entry skill names from `.minimax-plugin/plugin.json`.
 * Deduplicates while preserving plugin.json order; ignores malformed entries.
 */
export function extractUserEntryNames(pluginJson) {
  const list = pluginJson && Array.isArray(pluginJson.skills) ? pluginJson.skills : [];
  const seen = new Set();
  const names = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const match = SKILL_PATH_RE.exec(item);
    if (!match) continue;
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

export function loadEntryNamesFromPluginRoot(pluginRoot = PLUGIN_ROOT) {
  try {
    const raw = fs.readFileSync(path.join(pluginRoot, ".minimax-plugin", "plugin.json"), "utf8");
    return new Set(extractUserEntryNames(JSON.parse(raw)));
  } catch {
    return new Set();
  }
}

function toEntrySet(entryNames) {
  if (entryNames instanceof Set) return entryNames;
  if (Array.isArray(entryNames)) return new Set(entryNames);
  return new Set();
}

export function isNegatedBefore(text, matchIndex) {
  const source = String(text ?? "");
  const numeric = Number(matchIndex);
  const index = Number.isFinite(numeric) ? Math.max(0, Math.min(source.length, Math.trunc(numeric))) : 0;
  if (index <= 0) return false;
  const window = source.slice(Math.max(0, index - NEGATION_WINDOW_CHARS), index);
  return EXIT_NEGATION_RE.test(window);
}

export function isEnglishNegatedBefore(text, matchIndex) {
  const source = String(text ?? "");
  const numeric = Number(matchIndex);
  const index = Number.isFinite(numeric) ? Math.max(0, Math.min(source.length, Math.trunc(numeric))) : 0;
  if (index <= 0) return false;
  const window = source.slice(Math.max(0, index - ENGLISH_NEGATION_WINDOW_CHARS), index);
  return ENGLISH_NEGATION_RE.test(window);
}

/**
 * Detect question phrasing around a natural-language match so that asking how
 * to enter/exit (e.g. 「怎样退出产品经理模式？」/「怎么进入产品经理模式？」)
 * does not toggle the mode. Explicit slash commands bypass this check.
 */
export function isQuestionContext(text, matchIndex, matchLength = 0) {
  const source = String(text ?? "");
  const numericIndex = Number(matchIndex);
  const index = Number.isFinite(numericIndex) ? Math.max(0, Math.min(source.length, Math.trunc(numericIndex))) : 0;
  const numericLength = Number(matchLength);
  const length = Number.isFinite(numericLength) ? Math.max(0, Math.trunc(numericLength)) : 0;
  const before = source.slice(Math.max(0, index - QUESTION_BEFORE_WINDOW_CHARS), index);
  if (QUESTION_BEFORE_RE.test(before)) return true;
  if (QUESTION_BEFORE_EN_RE.test(before)) return true;
  const after = source.slice(index + length, index + length + QUESTION_AFTER_WINDOW_CHARS);
  return QUESTION_AFTER_RE.test(after);
}

export function detectExitSignal(prompt) {
  const text = String(prompt ?? "").trim();
  if (!text) return false;
  if (EXIT_SLASH_RE.test(text)) return true;
  if (EXIT_PM_OFF_RE.test(text)) return true;
  EXIT_NL_RE.lastIndex = 0;
  let match;
  while ((match = EXIT_NL_RE.exec(text)) !== null) {
    if (match[0].length === 0) {
      EXIT_NL_RE.lastIndex += 1;
      continue;
    }
    if (isNegatedBefore(text, match.index)) continue;
    if (isQuestionContext(text, match.index, match[0].length)) continue;
    return true;
  }
  return false;
}

/**
 * Expanded-skill envelope detection: hosts may turn `/name` into a Skill block
 * before calling UserPromptSubmit. Only names in the 24-entry set activate PM
 * mode; the 77 internal helpers never do.
 */
export function detectExpandedSkillEnvelope(prompt, entryNames) {
  const text = String(prompt ?? "");
  if (!text) return false;
  const entries = toEntrySet(entryNames);
  if (entries.size === 0) return false;
  for (const match of text.matchAll(SKILL_CONTENT_TAG_RE)) {
    if (entries.has(match[1])) return true;
  }
  for (const match of text.matchAll(SKILL_HEADING_RE)) {
    if (entries.has(match[1])) return true;
  }
  for (const match of text.matchAll(SKILL_LOCATION_RE)) {
    if (entries.has(match[1])) return true;
  }
  return false;
}

export function detectEntrySignal(prompt, entryNames) {
  const text = String(prompt ?? "").trim();
  if (!text) return false;
  if (detectExitSignal(text)) return false;
  const entries = toEntrySet(entryNames);
  if (ENTER_PM_SLASH_RE.test(text)) return true;
  const slash = ENTER_SLASH_RE.exec(text);
  if (slash && entries.has(slash[1])) return true;
  ENTER_NL_GLOBAL_RE.lastIndex = 0;
  for (const match of text.matchAll(ENTER_NL_GLOBAL_RE)) {
    if (match[0].length === 0) continue;
    if (isNegatedBefore(text, match.index)) continue;
    if (isEnglishNegatedBefore(text, match.index)) continue;
    if (isQuestionContext(text, match.index, match[0].length)) continue;
    return true;
  }
  if (detectExpandedSkillEnvelope(text, entries)) return true;
  return false;
}

/**
 * Pure state transition decision. Exit wins over entry; an already-enabled
 * session stays enabled (active) on every turn until an exit signal arrives.
 * ``active`` is the steady-state signal: it refreshes the state file mtime in
 * main() but intentionally produces no stdout context (the persona was already
 * injected on entry or SessionStart and must not accumulate per turn in the
 * persisted user message history).
 */
export function evaluateTransition({ eventName, sessionId, prompt, isEnabled = false, entryNames } = {}) {
  void sessionId;
  const enabled = Boolean(isEnabled);
  if (eventName === "SessionStart") {
    return enabled
      ? { nextEnabled: true, outputKind: "restored" }
      : { nextEnabled: false, outputKind: "none" };
  }
  if (eventName !== "UserPromptSubmit") {
    return { nextEnabled: enabled, outputKind: "none" };
  }
  const text = String(prompt ?? "").trim();
  const hasExit = detectExitSignal(text);
  if (enabled && hasExit) return { nextEnabled: false, outputKind: "exited" };
  if (!enabled && !hasExit && detectEntrySignal(text, entryNames)) {
    return { nextEnabled: true, outputKind: "entered" };
  }
  if (enabled) return { nextEnabled: true, outputKind: "active" };
  return { nextEnabled: false, outputKind: "none" };
}

/**
 * Cap additionalContext below the MCode native limit (65,536 chars). When the
 * text is too long, cut at the last newline boundary before the limit.
 */
export function truncateAdditionalContext(text, maxChars = MAX_ADDITIONAL_CONTEXT_CHARS) {
  const value = String(text ?? "");
  const limit = Number.isInteger(maxChars) && maxChars > 0 ? maxChars : MAX_ADDITIONAL_CONTEXT_CHARS;
  if (value.length < limit) return value;
  let cut = value.slice(0, limit - 1);
  const newlineIndex = cut.lastIndexOf("\n");
  if (newlineIndex > 0) cut = cut.slice(0, newlineIndex);
  const lastCodeUnit = cut.charCodeAt(cut.length - 1);
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) cut = cut.slice(0, -1);
  return cut;
}

/**
 * Replace {{SKILLS_ROOT}}, prepend the mode header, and enforce the length
 * guard. Returns null (degrade to empty stdout) when the template is missing
 * the placeholder or a placeholder survives replacement.
 */
export function formatAdditionalContext(
  personaTemplate,
  skillsRoot,
  { mode = "entered", maxChars = MAX_ADDITIONAL_CONTEXT_CHARS } = {}
) {
  if (typeof personaTemplate !== "string" || personaTemplate.trim().length === 0) return null;
  if (typeof skillsRoot !== "string" || skillsRoot.trim().length === 0) return null;
  if (!personaTemplate.includes(SKILLS_ROOT_PLACEHOLDER)) return null;
  const replaced = personaTemplate.split(SKILLS_ROOT_PLACEHOLDER).join(skillsRoot);
  if (replaced.includes(SKILLS_ROOT_PLACEHOLDER)) return null;
  const header = Object.prototype.hasOwnProperty.call(MODE_HEADERS, mode) ? MODE_HEADERS[mode] : MODE_HEADERS.entered;
  return truncateAdditionalContext(`${header}\n\n${replaced}`, maxChars);
}

export function resolveStateDir(env = process.env) {
  const pluginData = typeof env.PLUGIN_DATA === "string" && env.PLUGIN_DATA.trim() ? env.PLUGIN_DATA.trim() : "";
  const claudePluginData =
    typeof env.CLAUDE_PLUGIN_DATA === "string" && env.CLAUDE_PLUGIN_DATA.trim() ? env.CLAUDE_PLUGIN_DATA.trim() : "";
  if (pluginData) return pluginData;
  if (claudePluginData) return claudePluginData;
  return path.join(os.homedir(), ".minimax", "v2", "plugin-data", "pm-mode-sessions");
}

export function sessionStateFileName(sessionId) {
  const digest = crypto.createHash("sha256").update(String(sessionId), "utf8").digest("hex");
  return `${digest.slice(0, 40)}.json`;
}

export function readSessionState(stateDir, sessionId) {
  try {
    const filePath = path.join(stateDir, sessionStateFileName(sessionId));
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return {
      enabled: parsed.enabled === true,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function writeSessionState(stateDir, sessionId, now = Date.now()) {
  const fileName = sessionStateFileName(sessionId);
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const finalPath = path.join(stateDir, fileName);
  const suffix = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  const tmpPath = path.join(stateDir, `${fileName}.tmp-${suffix}`);
  const payload = `${JSON.stringify({ enabled: true, updatedAt: now })}\n`;
  let fd;
  try {
    fd = fs.openSync(tmpPath, "wx", 0o600);
    fs.writeFileSync(fd, payload);
    fs.closeSync(fd);
    fd = undefined;
    fs.chmodSync(tmpPath, 0o600);
    fs.renameSync(tmpPath, finalPath);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failures during error cleanup
      }
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failures
    }
    throw error;
  }
  return finalPath;
}

export function removeSessionState(stateDir, sessionId) {
  const filePath = path.join(stateDir, sessionStateFileName(sessionId));
  try {
    fs.unlinkSync(filePath);
    return true;
  } catch (error) {
    if (error && error.code === "ENOENT") return false;
    throw error;
  }
}

/**
 * Lazy garbage collection for expired session state files. At most one
 * lstatSync of the `.last-gc` marker per hook invocation; errors are swallowed.
 * Only real regular files named `<40 hex>.json` are considered, and
 * `options.excludeFileName` (string or Set of strings) protects the current
 * session state from being GC'd. If `.last-gc` is a symlink, the GC pass is
 * skipped entirely (the marker is never followed); otherwise the marker is
 * written atomically via a temp file + rename so a pre-existing symlink cannot
 * redirect writes to an external target.
 */
export function maybeGcStateDir(stateDir, now = Date.now(), options = {}) {
  try {
    const exclude = new Set();
    const rawExclude = options && typeof options === "object" ? options.excludeFileName : undefined;
    if (typeof rawExclude === "string" && rawExclude.length > 0) {
      exclude.add(rawExclude);
    } else if (rawExclude instanceof Set) {
      for (const name of rawExclude) {
        if (typeof name === "string" && name.length > 0) exclude.add(name);
      }
    }
    const markerPath = path.join(stateDir, GC_MARKER_NAME);
    let lastGc = null;
    try {
      const markerStat = fs.lstatSync(markerPath);
      if (markerStat.isSymbolicLink()) return;
      lastGc = markerStat.mtimeMs;
    } catch (error) {
      if (!error || error.code !== "ENOENT") return;
    }
    if (lastGc !== null && now - lastGc < GC_INTERVAL_MS) return;
    let entries;
    try {
      entries = fs.readdirSync(stateDir, { withFileTypes: true });
    } catch {
      return;
    }
    const cutoff = now - STATE_MAX_AGE_MS;
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink() || !STATE_FILE_RE.test(entry.name)) continue;
      if (exclude.has(entry.name)) continue;
      const filePath = path.join(stateDir, entry.name);
      try {
        const stat = fs.lstatSync(filePath);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        if (stat.mtimeMs < cutoff) fs.unlinkSync(filePath);
      } catch {
        // per-file failures must not abort the main hook flow
      }
    }
    const markerSuffix = `${process.pid}-${crypto.randomBytes(8).toString("hex")}`;
    const markerTmpPath = path.join(stateDir, `${GC_MARKER_NAME}.tmp-${markerSuffix}`);
    let fd;
    try {
      fd = fs.openSync(markerTmpPath, "wx", 0o600);
      fs.writeFileSync(fd, `${now}\n`);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(markerTmpPath, markerPath);
    } catch {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {
          // ignore close failures during marker cleanup
        }
      }
      try {
        fs.unlinkSync(markerTmpPath);
      } catch {
        // ignore marker temp cleanup failures
      }
    }
  } catch {
    // GC is best-effort only
  }
}

function readStdinText() {
  try {
    if (process.stdin.isTTY) return "";
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function readPersonaTemplate(pluginRoot = PLUGIN_ROOT) {
  try {
    return fs.readFileSync(path.join(pluginRoot, "persona.md"), "utf8");
  } catch {
    return null;
  }
}

function main() {
  try {
    const input = parseHookInput(readStdinText());
    if (!input) return 0;
    const { eventName, sessionId, prompt } = input;
    if (eventName !== "UserPromptSubmit" && eventName !== "SessionStart") return 0;

    const stateDir = resolveStateDir(process.env);
    const entryNames = loadEntryNamesFromPluginRoot(PLUGIN_ROOT);
    const hasSession = typeof sessionId === "string" && sessionId.length > 0;
    const existingState = hasSession ? readSessionState(stateDir, sessionId) : null;
    const isEnabled = Boolean(existingState && existingState.enabled === true);
    const transition = evaluateTransition({
      eventName,
      sessionId,
      prompt,
      isEnabled,
      entryNames,
    });

    if (hasSession) {
      try {
        if (eventName === "UserPromptSubmit") {
          if (transition.outputKind === "entered" || transition.outputKind === "active") {
            writeSessionState(stateDir, sessionId);
          } else if (transition.outputKind === "exited") {
            removeSessionState(stateDir, sessionId);
          }
        } else if (eventName === "SessionStart" && transition.outputKind === "restored") {
          // Refresh state mtime so a just-restored 30-day-old state is not GC'd.
          writeSessionState(stateDir, sessionId);
        }
      } catch (error) {
        writeStderrOnce(`state persistence skipped: ${errorMessage(error)}`);
      }
      maybeGcStateDir(stateDir, Date.now(), hasSession ? { excludeFileName: sessionStateFileName(sessionId) } : {});
    }

    if (transition.outputKind === "none" || transition.outputKind === "active") return 0;

    let output;
    if (transition.outputKind === "exited") {
      const doc = buildContextOutput(eventName, EXIT_ACK_TEXT);
      if (!doc) return 0;
      output = JSON.stringify(doc);
    } else {
      const template = readPersonaTemplate(PLUGIN_ROOT);
      if (template === null) {
        writeStderrOnce("persona.md unreadable; skipped context injection");
        return 0;
      }
      const additionalContext = formatAdditionalContext(template, path.join(PLUGIN_ROOT, "skills"), {
        mode: transition.outputKind,
      });
      if (additionalContext === null) {
        writeStderrOnce("persona template is missing the skills-root placeholder; skipped context injection");
        return 0;
      }
      const doc = buildContextOutput(eventName, additionalContext);
      if (!doc) return 0;
      output = JSON.stringify(doc);
    }

    process.stdout.write(output);
    return 0;
  } catch (error) {
    writeStderrOnce(`unexpected failure: ${errorMessage(error)}`);
    return 0;
  }
}

function isMainModule() {
  const entry = process.argv[1] || "";
  if (!entry) return false;
  const selfPath = fileURLToPath(import.meta.url);
  if (path.resolve(entry) === selfPath) return true;
  try {
    return fs.realpathSync(entry) === fs.realpathSync(selfPath);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const code = main();
  process.exitCode = code;
}
