#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Two-stage deterministic builder for dsh-pm-mode bundled skills (CC BY-NC-SA 4.0)."""

import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml

SCRIPT_DIR = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(SCRIPT_DIR))
from curated_metadata import EXCLUDED_UPSTREAM, FLOW_SPECS, USER_VISIBLE_UPSTREAM, ZH_INFO  # noqa: E402

BUNDLE_ROOT = SCRIPT_DIR.parent
DEFAULT_SOURCE = 'https://github.com/deanpeters/Product-Manager-Skills'
UPSTREAM_LICENSE = 'CC-BY-NC-SA-4.0'
BT = chr(96)


def resolve_source(source_arg, ref):
    p = Path(source_arg).expanduser().resolve()
    if p.exists():
        if not (p / 'skills').is_dir():
            raise SystemExit('Source directory does not contain skills/: ' + str(p))
        sha = 'unknown'
        try:
            sha = subprocess.check_output(['git', '-C', str(p), 'rev-parse', 'HEAD'], text=True, stderr=subprocess.DEVNULL).strip()
        except Exception:
            pass
        return p, sha, None
    tmp = tempfile.TemporaryDirectory(prefix='pm-skills-upstream-')
    dest = Path(tmp.name) / 'repo'
    cmd = ['git', 'clone', '--depth', '1']
    if ref and ref != 'main':
        cmd += ['--branch', ref]
    cmd += [source_arg, str(dest)]
    subprocess.run(cmd, check=True)
    sha = subprocess.check_output(['git', '-C', str(dest), 'rev-parse', 'HEAD'], text=True).strip()
    return dest, sha, tmp


def split_frontmatter(text):
    m = re.match(r'^---\r?\n(.*?)\r?\n---\r?\n?', text, re.S)
    if not m:
        raise ValueError('Markdown file missing YAML frontmatter')
    data = yaml.safe_load(m.group(1)) or {}
    if not isinstance(data, dict):
        raise ValueError('Frontmatter must be a mapping')
    body = text[m.end():].lstrip('\n')
    return data, body


def dump_frontmatter(data, body):
    fm = yaml.safe_dump(data, sort_keys=False, allow_unicode=True, width=10000).strip()
    return '---\n' + fm + '\n---\n\n' + body.rstrip() + '\n'


def rel_posix(target, start_dir):
    r = os.path.relpath(str(target), str(start_dir)).replace(os.sep, '/')
    if not r.startswith('.'):
        return './' + r
    return r


SKILLS_FILE_RE = re.compile(r'(?<![\w./-])skills/([a-z0-9-]+)/([A-Za-z0-9_.\-/]+)')
PARENT_SKILLS_FILE_RE = re.compile(r'(?:\.\./)+skills/([a-z0-9-]+)/([A-Za-z0-9_.\-/]+)')
BARE_SKILL_DIR_RE = re.compile(r'(?<![\w./-])skills/([a-z0-9-]+)(?![\w/-])')


def _clean_sub(raw_sub):
    tail = ''
    sub = raw_sub
    while sub and sub[-1] in '.,;':
        tail = sub[-1] + tail
        sub = sub[:-1]
    return sub, tail


def rewrite_repo_paths(text, current_file, skills_out, bundled_names):
    # Safe because Stage 1 has already populated ALL skill directories in skills_out.
    def repl_file(m):
        name = m.group(1)
        sub, tail = _clean_sub(m.group(2))
        if name not in bundled_names:
            return m.group(0)
        target = skills_out / name / sub
        if sub and not target.exists():
            return m.group(0)
        return rel_posix(target, current_file.parent) + tail

    def repl_dir(m):
        name = m.group(1)
        if name in bundled_names:
            return rel_posix(skills_out / name, current_file.parent)
        return m.group(0)

    text = PARENT_SKILLS_FILE_RE.sub(repl_file, text)
    text = SKILLS_FILE_RE.sub(repl_file, text)
    text = BARE_SKILL_DIR_RE.sub(repl_dir, text)
    return text


def transform_bash_fences(text, fn):
    out, in_fence, active = [], False, False
    for line in text.splitlines():
        st = line.lstrip()
        if st.startswith('~~~') or st.startswith(BT * 3):
            if not in_fence:
                in_fence = True
                lang = st.lstrip(BT + '~').strip().lower()
                active = lang in ('bash', 'sh', 'shell')
            else:
                in_fence, active = False, False
            out.append(line)
            continue
        out.append(fn(line) if active else line)
    return '\n'.join(out)




def _fence_kind(line):
    st = line.lstrip()
    if st.startswith("~~~"):
        return "multi", st.lstrip("~").strip()
    if st.startswith(BT * 3):
        rest = st[3:]
        if rest.rstrip().endswith(BT * 3) and len(rest.rstrip()) >= 3:
            return "single-line", None
        return "multi", rest.lstrip(BT).strip()
    return None, None


def clean_common_body(body, dst_dir, skills_out, bundled_names):
    out_lines, in_fence = [], False
    for line in body.splitlines():
        st = line.strip()
        kind, lang = _fence_kind(line)
        if kind == "single-line":
            fixed_line = line.rstrip()[:-(3)].rstrip() + chr(10) + BT * 3
            out_lines.append(fixed_line.replace(chr(92) + "n", chr(10)))
            continue
        if kind == "multi":
            if not in_fence:
                in_fence = True
            elif lang == "":
                in_fence = False
            else:
                out_lines.append(BT * 3)
                in_fence = True
            out_lines.append(line)
            continue
        if in_fence and st.endswith(BT * 3) and len(st) > 3:
            # Closing fence embedded at end of line after literal \n (upstream storyboard line 198)
            fixed_line = st[:-3].rstrip().replace(chr(92) + "n", chr(10)) + chr(10) + BT * 3
            out_lines.append(fixed_line)
            in_fence = False
            continue
        if not in_fence:
            if st.startswith("**Suggested filename:**") or st.startswith("**Suggested placement:**"):
                continue
            if st.startswith("**Skill type:**") and st.split("**")[-1].strip() in ("Component", "Interactive", "Workflow"):
                continue
            if st.startswith("- [If Dean has") and st.endswith("]"):
                continue
        out_lines.append(line)
    text = chr(10).join(out_lines)
    while (chr(10) * 3) in text:
        text = text.replace(chr(10) * 3, chr(10) * 2)
    def repl_default(m):
        line = m.group(0)
        mm = re.search(r'\*\*Default entry mode:\*\*\s*([^·\n]+)', line)
        raw_mode = mm.group(1).strip().lower() if mm else 'guided'
        mode_label = 'Context dump' if 'context' in raw_mode else ('Best guess' if 'best' in raw_mode else 'Guided')
        return (
            '**Default entry mode:** ' + mode_label + ' · set by the dsh-pm-mode preset; the user choice in the session always wins. '
            '（DSH 适配说明：无需读取任何配置文件；此默认值只决定本技能独立运行时的首轮节奏，不要先列编号模式菜单再立刻提问，首轮一句话告知默认方式后即可直接开始；'
            '用户当前会话内的明确选择优先。若本技能是被 pm-* 等主流程作为参考加载的，不执行本行开场规则与任何提问/确认脚本，直接按主流程连续推进。）'
        )

    text = re.sub(r'\*\*Default entry mode:\*\*[^\n]+', repl_default, text)
    text = re.sub(
        r'- \*\*Default entry mode \(configurable\):\*\*[^\n]+',
        lambda _: (
            '- **Default entry mode (DSH preset rule):** Each skill running this protocol carries a Default entry mode line. '
            'Precedence in dsh-pm-mode: explicit choice by the user in the session, then an active parent orchestrator flow (such as pm-*) running in reference-only mode, then the skill default line (Guided for almost all skills, Context dump for incoming-request-advisor). '
            'When chained inside a parent flow, do NOT offer entry modes or pause for confirmation.'
        ),
        text,
    )
    text = re.sub(
        r'python3\s+(scripts/[A-Za-z0-9_.\-]+\.py)',
        lambda m: ('python3 <BASE_DIR>/' + m.group(1)) if (dst_dir / m.group(1)).is_file() else m.group(0),
        text,
    )
    text = text.replace('in ' + BT + 'skills/*-workshop/SKILL.md' + BT, 'in sibling ' + BT + '../<name>/SKILL.md' + BT + ' packages matching *-workshop')
    text = rewrite_repo_paths(text, dst_dir / 'SKILL.md', skills_out, bundled_names)
    text = transform_bash_fences(text, lambda l: l.replace(chr(92) + chr(34), chr(34)))
    return text


def adapt_workshop_facilitation(body):
    lines = []
    for l in body.splitlines():
        if l.startswith('- **Session heads-up'):
            l = (
                '- **Session heads-up + default mode (DSH rule):** State time/question estimate and the default opening mode in one short sentence, then begin immediately. '
                'Never print a numbered 1/2/3 mode menu and then immediately ask a numbered 1/2/3 first question in the same message (a reply of 2 is ambiguous). '
                'Tell the user once that they can switch anytime by saying “直接粘贴材料 / Context dump” or “直接出草稿 / Best guess”, or simply paste materials.'
            )
        lines.append(l)
    body = '\n'.join(lines)

    lines, out, i, replaced = body.splitlines(), [], 0, False
    while i < len(lines):
        if lines[i].startswith('2. Offer all three entry modes'):
            out += [
                '2. Open directly in the skill Default entry mode in this same turn — do NOT list a numbered mode menu before asking the question:',
                '   - Default Guided: one short sentence stating the default and that the user can switch anytime, then immediately ask the first question with Context Q1/Y and numbered options.',
                '   - Default Context dump: invite the user to paste what they already know (or, if they already pasted context, show the Known / Assumed / Missing / Conflicting read first and ask only the highest-value gap).',
                '   - Default Best guess: if nothing was supplied ask for a one-sentence minimum, then draft with every inference labeled.',
                '   - Inline invocation context counts as already-answered input: credit what the user gave in the invocation message itself and open at the first real gap with an honest progress label (e.g. Context Q2/6).',
                '   - **Interaction channel (DSH rule):** Default to plain chat text with numbered options (1., 2., 3. plus Other) so the user can reply 1, 1,3 or free text and ask meta questions mid-flow in chat. Do NOT call ask_user_question by default in Guided mode (it blocks the input box and steer messages until submitted, never returns 1,3, and requires multi_select: true for multi-select). Only use ask_user_question when the user explicitly asks for clickable cards or at an isolated single-choice decision point — and then: one question per call, no manual numeric prefixes on labels, recommended label first with (Recommended), progress in header, core question within the first 40 chars of question (never put required info in detail), treat returned selected as labels, and treat selected: [] with no custom as an explicit skip (mark an assumption or note it and move on without re-asking).',
            ]
            i += 1
            while i < len(lines) and (lines[i].startswith('   - ') or lines[i].strip() == ''):
                i += 1
            replaced = True
            continue
        out.append(lines[i])
        i += 1
    body = '\n'.join(out)
    if not replaced:
        raise RuntimeError('Could not locate upstream workshop-facilitation Application item 2')

    start = body.find('**Opening:**')
    end = body.find('**User:** *(pastes notes')
    if start != -1 and end != -1 and end > start:
        body = body[:start] + '\n'.join([
            '**Opening（默认 Guided：一句话告知默认节奏后直接问 Q1，不混排 1/2/3 模式菜单）：**',
            '“这次梳理大约 7–10 分钟、8 个左右问题，我们一次问一个。如果你想直接粘贴已有材料，或让我先出一版草稿，随时说一声即可切换。”',
            '',
            'Context Q1/8 **目前推动你重新做这次定位最直接的原因是什么？**',
            '1. 增长明显放缓，原有渠道拉不动新客',
            '2. 客户觉得我们和竞品没差别，只能靠价格竞争',
            '3. 准备进入新客群或新细分市场',
            '4. Other（直接补充你的具体情况）',
            '',
            '**User（在聊天里插话）:** “大概还剩几个问题？”',
            '**Facilitator（文本协议下可在下一轮即时回应）:** “核心大约还有 7 个问题。回到刚才这题，你的情况主要是 1、2、3 里的哪种（可多选，如回复 1,2）？”',
            '',
            '**User（或直接改选 Context dump）：** “我直接把背景贴给你吧。”',
            '**Facilitator:** “好，直接贴上来即可；我会先整理已知/假设/缺失/冲突，再只问最关键的缺口。”',
            '', '',
        ]) + body[end:]
    return body


def adapt_navigator(body, user_visible_names):
    lines = []
    for l in body.splitlines():
        if l.startswith('- **Not a catalog.**'):
            l = '- **Not a flat catalog.** 无需查阅外部目录文件；下方地图已覆盖本预设内嵌的方法，随时可通过 skill 工具按名称加载。'
        lines.append(l)
    body = '\n'.join(lines)
    body = re.sub(r'This block is generated from[^\n]*\n[^\n]*check-bundles[^\n]*', '（下表为随本预设内嵌的方法地图。Core 行为共享协议与后台辅助技能，由模型按需自动加载，不要求用户手动输入。）', body)
    body = re.sub(r'\*\*Core\*\*[^\n]+', '**Core**（共享协议与后台辅助，由模型自动调用）: [' + BT + 'workshop-facilitation' + BT + '](../workshop-facilitation/SKILL.md), [' + BT + 'autonomous-investigation' + BT + '](../autonomous-investigation/SKILL.md)，以及 ' + BT + 'pm-skills-navigator' + BT + '（本技能）', body)
    body = body.replace(
        '1. [' + BT + 'skill' + BT + '](../skill/SKILL.md): [why this one first, one line]\n2. [' + BT + 'skill' + BT + '](../skill/SKILL.md): [what it adds]\n3. [' + BT + 'skill' + BT + '](../skill/SKILL.md): [optional; what it adds]',
        '1. <skill-name>: [why this one first, one line]\n2. <skill-name>: [what it adds]\n3. <skill-name>: [optional; what it adds]'
    )
    names_md = '、'.join(BT + n + BT for n in user_visible_names)
    dsh_rule = '\n'.join([
        '**DSH 端到端主流程优先分流表（先判是否需要跑完整流程，再看下方原子技能地图）：**',
        '当用户想系统解决一个端到端问题、拿到一套完整交付物，或明确说想把一整套流程跑一遍时，优先推荐下面 6 个主流程中**最匹配的一个**（给一句推荐理由和第一段可直接使用的提示词），不要只丢三个零散技能又劝用户不要串着跑：',
        '- 有想法或方向，但缺用户证据、不知先验证什么 → ' + BT + '/pm-discover' + BT + '（技能 ' + BT + 'pm-discover' + BT + '）',
        '- 需求方向已较明确，要产出可评审的 PRD 与用户故事 → ' + BT + '/pm-write-prd' + BT + '（技能 ' + BT + 'pm-write-prd' + BT + '）',
        '- 候选需求太多、要排优先级或做功能/渠道/定价投资取舍 → ' + BT + '/pm-prioritize' + BT + '（技能 ' + BT + 'pm-prioritize' + BT + '）',
        '- 定位模糊、战略复盘、要定做什么和不做什么 → ' + BT + '/pm-strategy' + BT + '（技能 ' + BT + 'pm-strategy' + BT + '）',
        '- 要把战略和项目排成季度/半年路线图或 Now/Next/Later 切片 → ' + BT + '/pm-plan-roadmap' + BT + '（技能 ' + BT + 'pm-plan-roadmap' + BT + '）',
        '- PM 晋升总监或 VP/CPO、准备上任过渡与 30-60-90 计划 → ' + BT + '/pm-leadership-transition' + BT + '（技能 ' + BT + 'pm-leadership-transition' + BT + '）',
        '仅当用户只想解决一个具体单点问题（如只写一句定位、只拆一个故事）时，才推荐下方地图里的单个原子技能。推荐的路线是建议而非命令：绝不把列出的 2–3 个技能当成用户必须按顺序全跑一遍的流水线（用户明确要求串联执行时，应建议对应的 ' + BT + '/pm-*' + BT + ' 主流程或先征得用户同意再连续执行）。',
        '',
        '**DSH 环境输出规则（在 DSH 中输出路线时遵循以下格式）：**',
        '- 推荐技能写成代码格式（反引号包裹技能名），不要写成指向 ../xxx/SKILL.md 的 Markdown 文件链接（用户在聊天里点不开技能原文）。',
        '- 仅当技能属于以下 24 个用户可见入口时，在技能名后附上用户可直接输入的斜杠命令（例如写：' + BT + 'prd-development' + BT + '（可输入 ' + BT + '/prd-development' + BT + ' 或回复 1 由我直接运行））。24 个入口为：',
        '  ' + names_md,
        '- 其余技能属于模型后台辅助技能（不在用户的 / 菜单中，但模型可通过 skill 工具自动加载），只写技能名本身，并向用户说明“选定后由我直接调用”，不要编造 /技能名 斜杠命令让用户输入。',
    ])
    marker = 'Then offer numbered next steps:'
    if marker in body and 'DSH 端到端主流程优先分流表' not in body:
        body = body.replace(marker, dsh_rule + '\n\n' + marker, 1)

    start = body.find('Then offer numbered next steps:')
    end = body.find('\n---', start) if start != -1 else -1
    if start != -1 and end != -1:
        body = body[:start] + '\n'.join([
            'Then offer numbered next steps (localize into the user\'s language; Chinese template below):',
            '',
            '"下一步你想怎么走？',
            '',
            '1. **现在就开始第一步**（用上面那段提示词，由我直接运行）',
            '2. **看同阶段的其他方法**，或看看前一/后一阶段能补什么',
            '3. **先补跳过的一环**（如果你担心漏掉了前置步骤）',
            '4. **换个问题重新导航**',
            '',
            '回复编号 1、2、3、4（或说明你的想法），选定后我就开始执行。"',
        ]) + body[end:]

    example_replacements = [
        ('problem-framing-canvas', [
            '1. ' + BT + 'problem-framing-canvas' + BT + '（可输入 ' + BT + '/problem-framing-canvas' + BT + ' 或回复 1 由我直接运行）：先把“调度员不用”这个问题框定清楚',
            '2. ' + BT + 'discovery-interview-prep' + BT + '（可输入 ' + BT + '/discovery-interview-prep' + BT + ' 或回复 2 由我直接运行）：规划与 5 位调度员访谈的准备',
            '3. ' + BT + 'prd-development' + BT + '（可输入 ' + BT + '/prd-development' + BT + ' 或回复 3 由我直接运行）：等拿到问题证据后再写 PRD',
            '',
            '如果用户希望把“问题框定 → 访谈准备 → 机会树与验证”打包成一次连续流程跑完，也可以直接推荐 ' + BT + '/pm-discover' + BT + '（由模型连续推进、不中途逐段停下）。'
        ]),
        ('lifecycle-play-advisor', [
            '1. ' + BT + 'lifecycle-play-advisor' + BT + '（可输入 ' + BT + '/lifecycle-play-advisor' + BT + ' 或回复 1 由我直接运行）：判断该延展、替代还是退市',
            '2. ' + BT + 'incoming-request-advisor' + BT + '（可输入 ' + BT + '/incoming-request-advisor' + BT + ' 或回复 2 由我直接运行）：在回复经销商前先读懂对方诉求',
            '3. ' + BT + 'pol-probe-advisor' + BT + '（后台辅助技能，选定后由我直接调用，无需输入斜杠命令）：若决定延展，低成本验证变体假设'
        ]),
    ]
    for first_name, lines_new in example_replacements:
        m = re.search(r'1\. \[' + BT + first_name + BT + r'\]\([^\n]*\n2\. \[[^\n]*\n3\. \[[^\n]*', body)
        if m:
            body = body.replace(m.group(0), '\n'.join(lines_new))
    return body


def adapt_incoming_request(text):
    text = text.replace(
        'Every bullet in the breakdown is 4 to 8 words, ASCII only, short and scannable — as if written on a sticky note. Direct quotes from the message are verbatim and exempt from the length rule.',
        "Every bullet in the breakdown is short and scannable like a sticky note: in Chinese, about 10–20 characters; in English, 4 to 8 words; otherwise follow the user's language. Direct quotes from the message are verbatim and exempt from the length rule."
    )
    text = text.replace(
        'Apply the Sticky-Note Rule (4–8 word bullets, ASCII only; verbatim quotes exempt).',
        "Apply the Sticky-Note Rule (concise bullets: Chinese 10–20 字 or English 4–8 words, in the user's language; verbatim quotes exempt)."
    )
    text = text.replace(
        'Keep every bullet to 4-8 words, ASCII only; verbatim quotes from the message are exempt.',
        "Keep every bullet sticky-note short (Chinese 10–20 字, English 4–8 words, following the user's language); verbatim quotes from the message are exempt."
    )
    start = text.find('### Step 4 — Open the conversation live')
    end = text.find('## Examples', start) if start != -1 else -1
    if start != -1 and end != -1:
        text = text[:start] + '\n'.join([
            '### Step 4 — Offer next actions (no second round of questions)',
            '',
            "Deliver the breakdown directly. **Do not** ask another 1–3 clarifying questions after rendering (unresolved gaps are already recorded under Gaps and Ambiguities and Assumptions to Validate; list them briefly for the user's reference instead of demanding answers now). Then offer exactly these **4 mutually exclusive, single-choice** next actions:",
            '',
            '1. **Draft a reply to the sender** (Recommended) — write a ready-to-send reply in an appropriate tone',
            '2. **Build a meeting agenda for this ask** — turn the request into a focused 30-minute discussion agenda',
            '3. **Reframe the ask as a discovery framing** — restate it as a testable user problem hypothesis',
            '4. **Draft a counter-proposal that protects the outcome** — propose alternative scope/timing that serves the real JTBD',
            '',
            'Ask the user to reply with one of 1, 2, 3, or 4, or describe an adjustment. Do NOT ask for combinations like 1 and 3 on this mutually-exclusive menu (if the user voluntarily combines them, blend naturally and say what you chose to prioritize).',
            '', '',
        ]) + text[end:]
    cut = text.find('Two questions sharpen this:')
    if cut != -1:
        quote = 'Priya — yes, we will have something demoable by the 30th. Proposing we show a working summarization slice on one real document type (support tickets), with a clear here-is-what-is-next framing rather than implying it is done. That gets leadership a credible on-screen story without locking full scope before discovery closes. I will send the one-pager by EOD. Sound right?'
        text = text[:cut] + '\n'.join([
            '上面已把未明确的点列入 Gaps / Assumptions；你可以直接补充，也可以不补充、直接选下一步（回复一个编号即可）：',
            '',
            '1. **Draft a reply to Priya** (Recommended)',
            '2. **Build a meeting agenda for this ask**',
            '3. **Reframe the ask as a discovery framing**',
            '4. **Draft a counter-proposal that protects the outcome**',
            '',
            'Reply with 1, 2, 3, or 4, or describe what you would like to adjust.',
            '', '---', '', '**User:**', '', '> 4', '', '---', '', '**Agent:**', '',
            'Selected option 4: drafting a counter-proposal that protects the outcome while giving Priya a credible update for leadership.',
            '', '> ' + quote, ''
        ])
    return text


def build_guided_context_capture():
    return '\n'.join([
        '# Guided Context Capture（引导式上下文采集 — DSH 用户说明）',
        '',
        '> 改编自 Dean Peters / Product-Manager-Skills 的 docs/guided-context-capture.md（CC BY-NC-SA 4.0），已按 DeepSeek Harness「产品经理模式」预设的运行方式调整（去除原仓库配置文件与维护脚本内容）。',
        '',
        'Guided Context Capture is how interactive skills gather context and hand the decision back to you. You can show up with a complete brief, a messy paste, or nothing at all, and the skill meets you where you are: it never asks you for something you already gave it, and it never presents a guess as a fact.',
        '',
        '协议的执行规则以 [workshop-facilitation/SKILL.md](../SKILL.md) 为准，本页向 PM 用户解释这套规则为什么这样设计、用起来是什么体验。',
        '',
        '## Why It Exists',
        '',
        'A product manager should not need a perfect brief before getting useful help, nor be pushed through a questionnaire when the answer is already in a pasted doc or earlier artifact. Most AI-assisted workflows fail one of two ways: **the interrogation** (ten questions dumped at once, half already answered) and **the confident fabrication** (silently filling gaps and presenting guesses as facts).',
        '',
        'Guided Context Capture keeps incomplete context usable without letting hidden assumptions pass as evidence, and helps you see which parts of your thinking are supported, inferred, or still open.',
        '',
        '## How It Behaves in PM Mode（在 PM 预设中的三种工作节奏）',
        '',
        '| 模式 | 适合什么时候 | 你会看到什么 |',
        '|---|---|---|',
        '| **Guided（默认，多数工作坊）** | 想一步步把问题想清楚、顺便学习方法论 | 首轮一句话告知问题量后直接问第一题；聊天正文显示进度标签 Context Qx/Y、一个问题、编号选项（支持回 1、1,3），中途可随时插话问“还剩几个”或要求回到上一题 |',
        '| **Context dump（incoming-request-advisor 默认）** | 手头已有会议纪要、聊天记录、截图或文档，想直接让它消化 | 先给出 **已知 / 假设 / 缺失 / 冲突**（Known / Assumed / Missing / Conflicting）摘要，区分原始材料陈述与推断，然后只问最改变结论的少量缺口；材料足够就直接出结果 |',
        '| **Best guess（随时一句话切换）** | 赶时间先要一版草稿看结构 | 立即给出完整草稿，推断处用 🔶 **假设** 标注、未确认事项用 🔵 **待确认** 标注，末尾给出按影响大小排序的 Assumptions to Validate |',
        '',
        '**开场不会给你两套数字选**：预设不会在同一个开场消息里先列 1/2/3 模式菜单、再马上列 1/2/3 问题选项。默认直接开始，你想换方式时直接用中文说一句（如“我直接贴材料”“先出草稿”）即可。',
        '',
        '**默认用文本对话而非弹窗卡片**：Guided 默认在聊天正文输出编号选项，这样你能随时插话讨论、回复组合编号或暂停继续。如果你明确要求“给我弹窗/卡片点选”，才会调用 ask_user_question 卡片；卡片弹出期间你的输入框消息要等卡片关闭后才被看到，卡片上点“跳过”表示你主动跳过本题（会标为假设或待确认并继续）。',
        '',
        '## Context Dump 摘要示例',
        '',
        '> **我从你的材料里读到的：**',
        '> - **已知（Known）**：目标用户是中型现场服务公司的调度员（来自你的笔记）；计划 Q2 上线（来自你的笔记）。',
        '> - **假设（Assumed）**：“减少未到场”指的是技师未到场而非客户未到场——这是我的推断，若不对请纠正。🔶',
        '> - **缺失（Missing）**：成功指标与当前基线；范围由谁拍板。🔵',
        '> - **冲突（Conflicting）**：笔记里同时写了“先做 SMB”和“我们的企业试点客户”。v1 先做哪一类？🔵',
        '',
        '## Default Entry Mode 与优先级（DSH 规则）',
        '',
        '本预设**不使用**任何外部 YAML 配置文件。每个技能正文里的那一行 Default entry mode 就是它独立运行时的默认开场方式：',
        '',
        '- 绝大多数技能默认为 **Guided**；incoming-request-advisor 默认为 **Context dump**（因为你贴进来的那条消息本身就是上下文，若空参调用它会直接请你贴消息，而不是先问抽象问题）。',
        '- **优先级从高到低**：你在当前会话里的明确选择（如“别问了直接写”） › 正在运行的 pm-* 主流程（连续推进、不中途确认） › 该技能自己的 Default entry mode 行 › Guided。',
        '- 在 pm-* 等主流程中被加载的子技能只提供框架与模板参考，不会单独再开一场引导工作坊。',
        '',
        '## Grounding Options When Domain Context Is Thin',
        '',
        'When the runtime has web search and domain context is thin, options should reflect real roles, products, and workflows grounded in search rather than invented specifics. When search is unavailable or domain context is insufficient, say clearly that options are typical examples and invite correction.',
        '',
        'Worked inline-input transcript: [inline-input-flow.md](../examples/inline-input-flow.md)。',
        ''
    ])


def stage1_copy_all(src_skills, stage_skills, upstream_names):
    for name in upstream_names:
        shutil.copytree(src_skills / name, stage_skills / name, ignore=shutil.ignore_patterns('__pycache__', '.DS_Store', '*.pyc'))
    ref_dst = stage_skills / 'workshop-facilitation' / 'references' / 'guided-context-capture.md'
    ref_dst.parent.mkdir(parents=True, exist_ok=True)
    ref_dst.write_text(build_guided_context_capture(), encoding='utf-8')


def fix_python_scripts(dst_dir):
    for p in dst_dir.rglob('*.py'):
        raw = p.read_text(encoding='utf-8')
        fixed = raw.replace('0-100%).', '0-100 percent).').replace('0-100%)', '0-100 percent)')
        if fixed != raw:
            p.write_text(fixed, encoding='utf-8')


def delink_broken_on_disk(text, current_file):
    def repl(m):
        label, url = m.group(1), m.group(2)
        u = url.strip().split()[0].strip('<>')
        if u.startswith(('http://', 'https://', '#', 'mailto:')):
            return m.group(0)
        target_str = u.split('#')[0]
        if not target_str or '<' in target_str or '*' in target_str:
            return m.group(0)
        target = Path(os.path.normpath(str(current_file.parent / target_str)))
        return m.group(0) if target.exists() else label
    return re.sub(r'\[([^\]]+)\]\(([^)]+)\)', repl, text)


def build_upstream_stage2(name, stage_skills, bundled_names, user_visible_names, user_visible_set):
    dst_dir = stage_skills / name
    skill_md = dst_dir / 'SKILL.md'
    meta, body = split_frontmatter(skill_md.read_text(encoding='utf-8'))
    if name == 'workshop-facilitation':
        body = body.replace('[docs/guided-context-capture.md](../../docs/guided-context-capture.md)', '[guided-context-capture.md](./references/guided-context-capture.md)')
        body = adapt_workshop_facilitation(body)
    if name == 'pm-skills-navigator':
        body = adapt_navigator(body, user_visible_names)
    if name == 'incoming-request-advisor':
        body = adapt_incoming_request(body)
    body = clean_common_body(body, dst_dir, stage_skills, bundled_names)

    full_desc = ZH_INFO[name] + ' ' + str(meta.get('description', '')).strip()
    if len(full_desc) > 490:
        full_desc = full_desc[:487].rsplit(' ', 1)[0] + '...'
    user_visible = name in user_visible_set
    fm = {'name': name, 'description': full_desc}
    if not user_visible:
        fm['user-invocable'] = False
    md_meta = {'source': 'deanpeters/Product-Manager-Skills', 'license': UPSTREAM_LICENSE, 'tier': 'user-entry' if user_visible else 'internal-helper'}
    for k in ('type', 'theme', 'intent', 'best_for', 'scenarios', 'estimated_time', 'sources'):
        if k in meta and meta[k] is not None:
            md_meta[k] = meta[k]
    fm['metadata'] = md_meta
    skill_md.write_text(dump_frontmatter(fm, body), encoding='utf-8')

    fix_python_scripts(dst_dir)
    for p in dst_dir.rglob('*'):
        if not p.is_file() or p == skill_md or p.suffix != '.md':
            continue
        raw = p.read_text(encoding='utf-8')
        fixed = rewrite_repo_paths(raw, p, stage_skills, bundled_names)
        if name == 'incoming-request-advisor':
            fixed = adapt_incoming_request(fixed)
        fixed = transform_bash_fences(fixed, lambda l: l.replace(chr(92) + chr(34), chr(34)))
        fixed = fixed.replace('entry-mode choice', 'one-sentence default-mode note (and switching options)')
        fixed = delink_broken_on_disk(fixed, p)
        if fixed != raw:
            p.write_text(fixed, encoding='utf-8')
    return {'name': name, 'tier': 'user-entry' if user_visible else 'internal-helper', 'userInvocable': user_visible, 'modelInvocable': True, 'origin': 'upstream-skill', 'description': full_desc}


def flow_frontmatter_and_body(spec, command_file):
    cmd_meta, _ = split_frontmatter(command_file.read_text(encoding='utf-8'))
    orig_desc = str(cmd_meta.get('description', '')).strip()
    new_name, zh_title, src_cmd = spec['name'], spec['zh_title'], spec['source_cmd']
    desc = spec['zh_desc'] + ' ' + orig_desc
    if len(desc) > 490:
        desc = desc[:487].rsplit(' ', 1)[0] + '...'

    ordered_uses = []
    for step in spec['steps_zh']:
        for m in re.finditer('加载 ' + BT + '([a-z0-9-]+)' + BT, step):
            if m.group(1) not in ordered_uses:
                ordered_uses.append(m.group(1))
    uses_set = ordered_uses if set(ordered_uses) == set(spec['uses']) else list(spec['uses'])
    fm = {
        'name': new_name, 'description': desc,
        'metadata': {'source': 'deanpeters/Product-Manager-Skills', 'license': UPSTREAM_LICENSE, 'tier': 'user-entry', 'type': 'orchestrated-workflow', 'sourceCommand': 'commands/' + src_cmd + '.md', 'uses': uses_set, 'outputs': spec['outputs']},
    }

    hint_clean = spec['argument_hint'].strip(chr(34))
    b = ['# ' + zh_title + '（原 /' + src_cmd + '）', '', spec['intro_zh'], '', '## 适用场景与调用示例', '']
    b.append('- 斜杠调用：' + BT + '/' + new_name + ' ' + hint_clean + BT)
    b.append('- 自然语言示例：“' + spec['example_prompt_zh'] + '”')
    b += [
        '', '## 输入与开场方式', '',
        '- **建议输入：** ' + spec['argument_hint'] + '。',
        '- **Default entry mode:** Guided（默认文本对话推进；首轮一句话告知本流程将问最多 1–2 轮关键缺口后连续交付，用户可随时说“直接出草稿”跳过提问，或说“每步等我确认”改为分步确认）。',
        '- 参数与上下文获取：DSH 在用户输入 /' + new_name + ' 某段要求 时，把这条原始用户消息完整保留，并在其后追加 <skill_content> 技能正文（中间可能夹一条技能目录系统消息）。因此本流程的参数就在**该条用户消息里 /' + new_name + ' 后面的文字**以及你紧邻收到的其他用户消息/粘贴材料中，**不存在额外的参数变量行**。先消化这些已给信息，绝不重问主题。',
        '- 缺口收集：若信息不足以推进且用户没有要求直接出草稿，**最多用 1–2 轮**在聊天正文用编号选项集中问清最影响方向的关键边界（支持回复 1、1,3，默认**不调用** ask_user_question 阻塞卡片），随后进入无停顿连续执行。',
        '', '## 执行工作流', '',
        "> **串联与覆盖规则（优先级高于子技能的一切交互/确认条款，包括其 If there is a conflict, follow this file's workflow logic 条款）**：你是一个连续编排的主流程，而不是依次开 4–5 场独立工作坊。执行下面各步骤时，子技能仅以**方法参考（non-interactive reference）**身份提供框架结构、模板字段、维度口径与自检标准：",
        '> - **不执行**子技能的 Step 0 背景收集表单、Question 1..N / up to N adaptive questions 追问序列、Decision Point 分支停顿、Before moving on 对外确认、workshop-facilitation 的成稿前确认，也不重新询问开场模式或重问已知背景。',
        '> - **不替子技能重跑其内嵌子技能编排**：若子技能内部 Phase 又要求加载本流程其他步骤已经做过的技能，直接复用本流程已产出的成果（本会话上下文里已有某技能的完整 <skill_content> 时，绝不重复调用 skill 工具加载同名技能）。',
        '> - 每一步产出的结论直接作为下一步输入。全部步骤完成后，**一次性交付下方全部交付物**，并在末尾统一附上检查点核对结果与待确认的 🔵 清单（仅当用户明确要求“每一步都停下来让我确认”时才分步停顿）。',
        ''
    ]
    for i, step in enumerate(spec['steps_zh'], 1):
        b.append(str(i) + '. ' + step)
    b += ['', '## 检查点（交付前逐项核对）', '']
    b += ['- ' + cp for cp in spec['checkpoints_zh']]
    b += ['', '## 交付物', '']
    b += ['- ' + out for out in spec['outputs']]
    b += ['', '## 后续建议', '']
    b += ['- ' + ns for ns in spec['next_steps_zh']]
    b += ['', '---', '', '> 改编自 Product-Manager-Skills 的 ' + src_cmd + ' 流程（Dean Peters，CC BY-NC-SA 4.0），针对 DeepSeek Harness 的技能加载与连续编排方式做了适配。']
    return fm, '\n'.join(b)


def compare_dirs(a, b):
    diffs = []
    files_a = {p.relative_to(a).as_posix(): p for p in a.rglob('*') if p.is_file()} if a.exists() else {}
    files_b = {p.relative_to(b).as_posix(): p for p in b.rglob('*') if p.is_file()}
    for k in sorted(set(files_a) - set(files_b)):
        diffs.append('extra file: ' + k)
    for k in sorted(set(files_b) - set(files_a)):
        diffs.append('missing file: ' + k)
    for k in sorted(set(files_a) & set(files_b)):
        if files_a[k].read_bytes() != files_b[k].read_bytes():
            diffs.append('content differs: ' + k)
    return diffs


def run(source_arg, ref, check):
    repo_root, sha, tmp = resolve_source(source_arg, ref)
    try:
        src_skills = repo_root / 'skills'
        out_skills = BUNDLE_ROOT / 'skills'
        with tempfile.TemporaryDirectory(prefix='dsh-pm-mode-build-') as staging:
            stage = Path(staging)
            stage_skills = stage / 'skills'
            stage_skills.mkdir(parents=True)
            upstream_names = sorted(d for d in os.listdir(src_skills) if (src_skills / d / 'SKILL.md').is_file() and d not in EXCLUDED_UPSTREAM)
            flow_names = [f['name'] for f in FLOW_SPECS]
            bundled_names = set(upstream_names) | set(flow_names)
            user_visible_names = sorted(set(USER_VISIBLE_UPSTREAM) | set(flow_names))
            user_visible_set = set(user_visible_names)

            # STAGE 1: materialize every directory & file before any path rewrite
            stage1_copy_all(src_skills, stage_skills, upstream_names)
            for spec in FLOW_SPECS:
                cmd_file = repo_root / 'commands' / (spec['source_cmd'] + '.md')
                if not cmd_file.is_file():
                    raise SystemExit('Missing upstream command file: ' + str(cmd_file))
                fm, body = flow_frontmatter_and_body(spec, cmd_file)
                dst_dir = stage_skills / spec['name']
                dst_dir.mkdir(parents=True, exist_ok=True)
                (dst_dir / 'SKILL.md').write_text(dump_frontmatter(fm, body), encoding='utf-8')

            # STAGE 2: uniform transformations on fully-populated staging tree
            entries = []
            for name in upstream_names:
                entries.append(build_upstream_stage2(name, stage_skills, bundled_names, user_visible_names, user_visible_set))
            for spec in FLOW_SPECS:
                dst_md = stage_skills / spec['name'] / 'SKILL.md'
                fmeta, fbody = split_frontmatter(dst_md.read_text(encoding='utf-8'))
                fbody = rewrite_repo_paths(fbody, dst_md, stage_skills, bundled_names)
                dst_md.write_text(dump_frontmatter(fmeta, fbody), encoding='utf-8')
                entries.append({'name': spec['name'], 'tier': 'user-entry', 'userInvocable': True, 'modelInvocable': True, 'origin': 'upstream-command', 'sourceCommand': 'commands/' + spec['source_cmd'] + '.md', 'description': fmeta['description']})

            entries.sort(key=lambda e: e['name'])
            visible_count = sum(1 for e in entries if e['userInvocable'])
            hidden_count = len(entries) - visible_count
            manifest = {'schemaVersion': 1, 'totalSkills': len(entries), 'userInvocableCount': visible_count, 'modelOnlyCount': hidden_count, 'userVisibleNames': user_visible_names, 'excludedUpstream': sorted(EXCLUDED_UPSTREAM), 'skills': entries}
            (stage / 'skills.manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            lock = {
                'upstreamRepo': 'https://github.com/deanpeters/Product-Manager-Skills', 'upstreamCommit': sha,
                'syncedAt': datetime.date.today().isoformat(), 'license': UPSTREAM_LICENSE,
                'attribution': 'Dean Peters (https://github.com/deanpeters)',
                'bundledUpstreamSkills': len(upstream_names), 'generatedFlowsFromCommands': len(FLOW_SPECS),
                'excludedUpstreamSkills': sorted(EXCLUDED_UPSTREAM),
            }
            (stage / 'upstream.lock.json').write_text(json.dumps(lock, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            if (repo_root / 'LICENSE').is_file():
                shutil.copy2(repo_root / 'LICENSE', stage / 'LICENSE')

            if check:
                diff = compare_dirs(out_skills, stage_skills)
                for fname in ('skills.manifest.json', 'upstream.lock.json'):
                    cur = BUNDLE_ROOT / fname
                    if not cur.is_file() or cur.read_text(encoding='utf-8') != (stage / fname).read_text(encoding='utf-8'):
                        diff.append(fname + ' differs')
                if diff:
                    print('OUT OF DATE (' + str(len(diff)) + ' issues):', file=sys.stderr)
                    for d in diff[:30]:
                        print('  ' + d, file=sys.stderr)
                    return 1
                print('OK: skills/ and manifests match source (' + str(len(entries)) + ' skills).')
                return 0

            if out_skills.exists():
                shutil.rmtree(out_skills)
            shutil.copytree(stage_skills, out_skills)
            for fname in ('skills.manifest.json', 'upstream.lock.json', 'LICENSE'):
                if (stage / fname).exists():
                    shutil.copy2(stage / fname, BUNDLE_ROOT / fname)
            print(f'Synced {len(entries)} skills ({visible_count} user-visible, {hidden_count} model-only) from {sha}.')
            return 0
    finally:
        if tmp is not None:
            tmp.cleanup()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--source', default=DEFAULT_SOURCE, help='Local checkout path or git URL of Product-Manager-Skills')
    ap.add_argument('--ref', default='main', help='Branch/tag for git clone when --source is a URL')
    ap.add_argument('--check', action='store_true', help='Verify committed files match source without writing')
    args = ap.parse_args()
    return run(args.source, args.ref, args.check)


if __name__ == '__main__':
    raise SystemExit(main())
