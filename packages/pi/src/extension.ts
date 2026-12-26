/**
 * pm-mode-pi — Pi extension entry point (thin assembly layer).
 *
 * All pure logic lives in `./core.mjs` (zero external deps, unit-tested with
 * `node --test`). This file only wires core logic to Pi's extension API:
 *   - `/pm` command (on / off / exit / status / entry / freeform)
 *   - `pm_skill` tool (defaultActive: false, activated only in PM mode)
 *   - `input` hook for direct `/<24 entry name>` invocation
 *   - `before_agent_start` persona section + tool injection
 *   - `session_start` state restore from the active branch's custom entries
 */
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { Type } from "typebox";
import {
  CUSTOM_ENTRY_TYPE,
  PM_COMMAND_NAME,
  PM_TOOL_NAME,
  STATUS_KEY,
  STATUS_TEXT,
  applyBeforeAgentStart,
  buildDisableNotice,
  buildEnableNotice,
  buildEntryPrompt,
  buildFreeformPrompt,
  buildStatusReport,
  completePmArgs,
  createPmStateMachine,
  createSkillLoader,
  executePmSkill,
  loadPackageData,
  parsePmCommand,
} from "./core.mjs";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function safeActiveTools(pi: any): string[] {
  try {
    const active = pi.getActiveTools();
    return Array.isArray(active) ? active : [];
  } catch {
    return [];
  }
}

function entriesFromCtx(ctx: any): any[] {
  const manager = ctx && ctx.sessionManager;
  if (!manager) return [];
  try {
    const entries = typeof manager.getBranch === "function" ? manager.getBranch() : manager.getEntries();
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

export default function pmModePi(pi: any): void {
  const data = loadPackageData({ pkgRoot: PKG_ROOT });
  const loader = createSkillLoader({ pkgRoot: PKG_ROOT, skillNames: data.skillNamesSet });

  let currentCtx: any = null;

  function notify(text: string, level: string = "info"): void {
    if (!currentCtx || !currentCtx.hasUI) return;
    try {
      currentCtx.ui?.notify?.(text, level);
    } catch {
      // notifications are best-effort
    }
  }

  function updateFooter(enabled: boolean): void {
    if (!currentCtx || !currentCtx.hasUI) return;
    try {
      currentCtx.ui?.setStatus?.(STATUS_KEY, enabled ? STATUS_TEXT : undefined);
    } catch {
      // footer status is best-effort
    }
  }

  const state = createPmStateMachine({
    userVisibleNames: data.userVisibleNames,
    userVisibleSet: data.userVisibleSet,
    getActiveTools: () => safeActiveTools(pi),
    setActiveTools: (names: string[]) => pi.setActiveTools(names),
    appendEntry: (payload: any) => pi.appendEntry(CUSTOM_ENTRY_TYPE, payload),
    onStatusChange: (enabled: boolean) => updateFooter(enabled),
  });

  pi.registerTool({
    name: PM_TOOL_NAME,
    label: "PM Skill 加载器",
    description:
      "PM 模式专属：按名称加载本包内嵌的 101 个产品经理方法技能之一（24 个用户入口 + 77 个后台方法），" +
      "返回 <skill_content> 正文与 Base directory；同名覆盖优先级：<项目>/.pi/skills > <项目>/.agents/skills > 包内默认。" +
      '参数：{ "name": "<kebab-case 技能名>" }。',
    promptSnippet: "在 PM 模式加载内嵌 PM 方法技能（技能名见系统提示的 101 技能索引）",
    promptGuidelines: [
      "在 PM 模式下需要方法、模板或流程正文时，用 pm_skill 加载内嵌技能；pm_skill 的 name 必须取自系统提示的 101 技能索引，不要用 /skill: 或宿主原生 skill 命令加载本包技能。",
      '上下文里已有某技能完整且未缺失的 <skill_content name="..."> 时，不要重复调用 pm_skill 加载同一技能。',
    ],
    parameters: Type.Object({
      name: Type.String({ description: "要加载的内嵌 PM 技能名称（见系统提示的 101 技能索引）" }),
    }),
    defaultActive: false,
    async execute(_toolCallId: string, params: any, _signal: any, _onUpdate: any, execCtx: any) {
      const workspaceDir =
        execCtx && typeof execCtx.cwd === "string" && execCtx.cwd.trim() ? execCtx.cwd : process.cwd();
      const result = executePmSkill({ data, loader, name: params && params.name, workspaceDir });
      return {
        content: [{ type: "text", text: result.text }],
        details: result.details,
        ...(result.isError ? { isError: true } : {}),
      };
    },
  });

  pi.registerCommand(PM_COMMAND_NAME, {
    description: "进入/退出 PM 模式（/pm、/pm on|off|exit|status、/pm <入口名或1-24序号> <需求>）",
    getArgumentCompletions: (prefix: string) =>
      completePmArgs(prefix, {
        userVisibleNames: data.userVisibleNames,
        descriptionByName: data.descriptionByName,
      }),
    handler: async (args: string, ctx: any) => {
      currentCtx = ctx;
      const parsed = parsePmCommand(args, { userVisibleNames: data.userVisibleNames });

      if (parsed.kind === "enable") {
        state.enable({ persist: true });
        notify(buildEnableNotice(), "info");
        return;
      }
      if (parsed.kind === "disable") {
        state.disable({ persist: true });
        notify(buildDisableNotice(), "info");
        return;
      }
      if (parsed.kind === "status") {
        notify(
          buildStatusReport({
            enabled: state.isEnabled(),
            totalSkills: data.totalSkills,
            entryCount: data.userVisibleNames.length,
          }),
          "info"
        );
        return;
      }

      // entry or freeform: enable PM mode first, then send the prompt as the extension.
      state.enable({ persist: true });
      const prompt =
        parsed.kind === "entry" ? buildEntryPrompt(parsed.name, parsed.material) : buildFreeformPrompt(parsed.text);
      const sendUserMessage =
        typeof pi.sendUserMessage === "function"
          ? pi.sendUserMessage.bind(pi)
          : ctx && typeof ctx.sendUserMessage === "function"
            ? ctx.sendUserMessage.bind(ctx)
            : null;
      if (!sendUserMessage) throw new Error("当前 Pi 宿主缺少 sendUserMessage API，无法发送 PM 入口请求");
      const idle = typeof ctx.isIdle === "function" ? ctx.isIdle() : true;
      if (!idle) await sendUserMessage(prompt, { deliverAs: "followUp" });
      else await sendUserMessage(prompt);
    },
  });

  pi.on("input", async (event: any, ctx: any) => {
    currentCtx = ctx;
    return state.handleInput({ source: event && event.source, text: event && event.text });
  });

  pi.on("before_agent_start", async (event: any, ctx: any) => {
    currentCtx = ctx;
    applyBeforeAgentStart({
      systemPromptOptions: event && event.systemPromptOptions,
      enabled: state.isEnabled(),
      personaText: data.personaText,
    });
    state.syncActiveTools();
  });

  pi.on("session_start", async (_event: any, ctx: any) => {
    currentCtx = ctx;
    state.restoreFromEntries(entriesFromCtx(ctx));
  });

  pi.on("session_tree", async (_event: any, ctx: any) => {
    currentCtx = ctx;
    state.restoreFromEntries(entriesFromCtx(ctx));
  });
}
