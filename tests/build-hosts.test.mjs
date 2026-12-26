import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  BANNED_SUBSTRINGS,
  EXPECTED_NOTICE_REPLACEMENT_COUNTS,
  EXPECTED_REPLACEMENT_COUNTS,
  ROOT_NOTICES_LICENSE_SENTENCE,
  buildPackageLicenseMd,
  buildPackageNotices,
  buildPmManifest,
  rewriteRootNoticesForPackage,
  findBannedSubstrings,
  loadSourceArtifacts,
  neutralizeMarkdown,
  parseBuildArgs,
  parseSourceFrontmatter,
  renderPersona,
  renderSkillMarkdown,
  serializeSkillFrontmatter,
  shortChineseDescription,
} from "../scripts/build-hosts.mjs";
import { BANNED_SUBSTRINGS as VALIDATOR_BANNED_SUBSTRINGS } from "../scripts/validate-hosts.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

function walkFiles(absDir, relBase = "") {
  const out = [];
  const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const entry of entries) {
    const abs = path.join(absDir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`unexpected symlink: ${abs}`);
    if (entry.isDirectory()) out.push(...walkFiles(abs, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

function sha256File(absPath) {
  return crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
}

function hashTree(absDir) {
  const result = {};
  if (!fs.existsSync(absDir)) return result;
  for (const rel of walkFiles(absDir)) {
    result[rel] = sha256File(path.join(absDir, rel));
  }
  return result;
}

function runScript(scriptPath, args, cwd) {
  return spawnSync(process.execPath, [scriptPath, ...args], { cwd, encoding: "utf8" });
}

function removeTree(targetPath) {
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
      fs.chmodSync(targetPath, 0o755);
    } catch {
      // best effort before cleanup
    }
    for (const name of fs.readdirSync(targetPath)) removeTree(path.join(targetPath, name));
    fs.rmdirSync(targetPath);
    return;
  }
  try {
    fs.chmodSync(targetPath, 0o644);
  } catch {
    // best effort before cleanup
  }
  fs.unlinkSync(targetPath);
}

function makeSandbox() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-build-"));
  fs.cpSync(path.join(ROOT, "skills"), path.join(tmp, "skills"), { recursive: true });
  fs.cpSync(path.join(ROOT, "src", "persona"), path.join(tmp, "src", "persona"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "assets"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "assets", "icon-180.png"), path.join(tmp, "assets", "icon-180.png"));
  fs.mkdirSync(path.join(tmp, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "scripts", "build-hosts.mjs"), path.join(tmp, "scripts", "build-hosts.mjs"));
  for (const rel of [
    "skills.manifest.json",
    "upstream.lock.json",
    "LICENSE",
    "LICENSE-MIT",
    "THIRD_PARTY_NOTICES.md",
  ]) {
    fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel));
  }
  return tmp;
}

test("neutralization replacement counts match the locked expectations (49/6/6 and workshop/navigator/guided rules)", () => {
  const skillsDir = path.join(ROOT, "skills");
  const mdFiles = walkFiles(skillsDir).filter((rel) => rel.endsWith(".md"));
  assert.equal(mdFiles.length, 307);
  const totals = Object.fromEntries(Object.keys(EXPECTED_REPLACEMENT_COUNTS).map((k) => [k, 0]));
  for (const rel of mdFiles) {
    const text = fs.readFileSync(path.join(skillsDir, rel), "utf8");
    const { text: out, counts } = neutralizeMarkdown(text, rel);
    assert.deepEqual(Object.keys(counts), Object.keys(EXPECTED_REPLACEMENT_COUNTS));
    for (const key of Object.keys(EXPECTED_REPLACEMENT_COUNTS)) totals[key] += counts[key];
    for (const bad of BANNED_SUBSTRINGS) assert.ok(!out.includes(bad), `${rel} still contains ${bad}`);
  }
  assert.deepEqual(totals, { ...EXPECTED_REPLACEMENT_COUNTS });
  assert.equal(totals.defaultEntry, 49);
  assert.equal(totals.pmParams, 6);
  assert.equal(totals.pmAttribution, 6);
  assert.equal(totals.navigatorPresetRefs, 2);
  assert.equal(totals.skillResourcesRef, 1);
  assert.equal(totals.pmAskToolRef, 6);
  assert.equal(totals.guidedCardParagraph, 1);
  assert.deepEqual(BANNED_SUBSTRINGS, ["DSH", "DeepSeek", "dsh-pm-mode", "ask_user_question", "skill_resources"]);
  assert.deepEqual(BANNED_SUBSTRINGS, VALIDATOR_BANNED_SUBSTRINGS);
});

test("neutralizeMarkdown produces the expected host-neutral text for special files", () => {
  const workshop = fs.readFileSync(path.join(ROOT, "skills", "workshop-facilitation", "SKILL.md"), "utf8");
  const wOut = neutralizeMarkdown(workshop, "workshop-facilitation/SKILL.md").text;
  assert.ok(wOut.includes("- **Default entry mode (PM Mode rule):**"));
  assert.ok(!wOut.includes("DSH preset rule"));
  assert.ok(wOut.includes("Precedence in PM Mode:"));
  assert.ok(wOut.includes("- **Session heads-up + default mode (PM Mode rule):**"));
  assert.ok(wOut.includes("   **Interaction channel:** Default to plain chat text with numbered options"));
  assert.ok(wOut.includes("treat returned labels rather than numeric strings as the user's choice"));
  assert.ok(!wOut.includes("ask_user_question"));
  assert.ok(wOut.includes("**Default entry mode:** Guided · set by PM Mode; the user choice in the session always wins. （PM Mode 通用规则："));

  const guided = fs.readFileSync(
    path.join(ROOT, "skills", "workshop-facilitation", "references", "guided-context-capture.md"),
    "utf8"
  );
  const gOut = neutralizeMarkdown(guided, "workshop-facilitation/references/guided-context-capture.md").text;
  assert.ok(gOut.startsWith("# Guided Context Capture（引导式上下文采集 — PM Mode 用户说明）"));
  assert.ok(gOut.includes("已按 PM Mode「产品经理模式」的运行方式调整"));
  assert.ok(gOut.includes("## Default Entry Mode 与优先级\n"));
  assert.ok(gOut.includes("PM 模式不会在同一个开场消息里"));
  assert.ok(gOut.includes("PM 模式**不使用**任何外部 YAML 配置文件"));
  assert.ok(gOut.includes("在 PM 模式中的三种工作节奏"));
  assert.ok(gOut.includes("仅当你明确要求“给我弹窗/卡片点选”且当前宿主提供并允许相应工具时，才会调用宿主提问卡片/表单工具"));
  assert.ok(!gOut.includes("ask_user_question"));
  assert.ok(!gOut.includes("预设"));
  for (const bad of BANNED_SUBSTRINGS) assert.ok(!gOut.includes(bad));

  const discover = fs.readFileSync(path.join(ROOT, "skills", "pm-discover", "SKILL.md"), "utf8");
  const dOut = neutralizeMarkdown(discover, "pm-discover/SKILL.md").text;
  assert.ok(dOut.includes("- 参数与上下文获取：若用户通过斜杠命令或入口触发本流程并附带要求，原始用户消息与紧随的参数/技能文本（含 ARGUMENTS: 后的内容）已给出这些信息"));
  assert.ok(dOut.includes("默认**不调用**宿主提问卡片/表单工具"));
  assert.ok(!dOut.includes("ask_user_question"));
  assert.ok(dOut.includes("针对 PM Mode 的技能加载与连续编排方式做了适配。"));
  assert.ok(!dOut.includes("DSH"));

  const writePrd = fs.readFileSync(path.join(ROOT, "skills", "pm-write-prd", "SKILL.md"), "utf8");
  const pOut = neutralizeMarkdown(writePrd, "pm-write-prd/SKILL.md").text;
  assert.ok(pOut.includes("路径按该技能的 Base directory 解析"));
  assert.ok(!pOut.includes("skill_resources"));

  const navigator = fs.readFileSync(path.join(ROOT, "skills", "pm-skills-navigator", "SKILL.md"), "utf8");
  const navResult = neutralizeMarkdown(navigator, "pm-skills-navigator/SKILL.md");
  const nOut = navResult.text;
  assert.ok(nOut.includes("**PM Mode 端到端主流程优先分流表"));
  assert.ok(nOut.includes("**PM Mode 路线输出格式（遵循当前宿主 persona 给出的调用语法）：**"));
  assert.ok(!nOut.includes("**DSH "));
  assert.equal(navResult.counts.navigatorPresetRefs, 2);
  assert.ok(nOut.includes("下方地图已覆盖本包内嵌的方法"));
  assert.ok(nOut.includes("随本包内嵌的方法地图"));
  assert.ok(!nOut.includes("本预设"));
});

test("parseBuildArgs supports --check, repeatable/comma --host and rejects invalid hosts", () => {
  assert.deepEqual(parseBuildArgs([]), { check: false, help: false, hosts: ["opencode", "pi", "mcode"] });
  assert.deepEqual(parseBuildArgs(["--check"]), { check: true, help: false, hosts: ["opencode", "pi", "mcode"] });
  assert.deepEqual(parseBuildArgs(["--host", "mcode"]), { check: false, help: false, hosts: ["mcode"] });
  assert.deepEqual(parseBuildArgs(["--host", "opencode,pi"]), { check: false, help: false, hosts: ["opencode", "pi"] });
  assert.deepEqual(parseBuildArgs(["--host", "pi", "--host", "mcode"]), { check: false, help: false, hosts: ["pi", "mcode"] });
  assert.throws(() => parseBuildArgs(["--host", "dsh"]), /invalid --host value/);
  assert.throws(() => parseBuildArgs(["--host"]), /requires a value/);
  assert.throws(() => parseBuildArgs(["--bogus"]), /unknown argument/);
});

test("source artifacts: 101 skills, manifest 24/77, frontmatter valid via python3 yaml.safe_load and metadata strings", () => {
  const source = loadSourceArtifacts(ROOT);
  assert.equal(source.dirs.length, 101);
  assert.equal(source.userVisibleNames.length, 24);
  assert.equal(source.mdEntries.length, 307);
  assert.deepEqual(source.totals, { ...EXPECTED_REPLACEMENT_COUNTS });
  for (const entry of source.mdEntries) {
    const violations = findBannedSubstrings(entry.text, entry.relPath);
    assert.deepEqual(violations, [], `banned strings in ${entry.relPath}`);
    assert.ok(!entry.text.includes("本预设"), `residual 本预设 in ${entry.relPath}`);
  }
  const generatedNavigator = source.skillFiles.get("skills/pm-skills-navigator/SKILL.md").content;
  assert.ok(generatedNavigator.includes("下方地图已覆盖本包内嵌的方法"));
  assert.ok(generatedNavigator.includes("（下表为随本包内嵌的方法地图。"));
  assert.ok(!generatedNavigator.includes("本预设"));

  const pmManifest = buildPmManifest(source.manifest);
  assert.equal(pmManifest.schemaVersion, 1);
  assert.equal(pmManifest.totalSkills, 101);
  assert.equal(pmManifest.userInvocableCount, 24);
  assert.equal(pmManifest.modelOnlyCount, 77);
  assert.deepEqual(pmManifest.userVisibleNames, source.manifest.userVisibleNames);
  assert.equal(pmManifest.skills.length, 101);
  assert.equal(pmManifest.skills.filter((s) => s.userInvocable).length, 24);
  const sorted = [...pmManifest.skills].map((s) => s.name);
  assert.deepEqual(sorted, [...sorted].sort());

  const items = [];
  for (const skill of source.manifest.skills) {
    const rel = `skills/${skill.name}/SKILL.md`;
    const content = source.skillFiles.get(rel).content;
    assert.ok(typeof content === "string");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
    assert.ok(fmMatch, `generated frontmatter missing for ${skill.name}`);
    items.push({ name: skill.name, tier: skill.tier, frontmatter: fmMatch[1] });
    const parsed = parseSourceFrontmatter(content);
    assert.ok(parsed.body.trim().length > 300);
    assert.ok(content.includes(`\nname: "`));
  }
  const yamlScript = [
    "import sys, json, yaml",
    "items = json.load(sys.stdin)",
    "assert len(items) == 101, len(items)",
    "for it in items:",
    "    d = yaml.safe_load(it['frontmatter'])",
    "    assert set(d.keys()) == {'name', 'description', 'license', 'metadata'}, (it['name'], d.keys())",
    "    assert d['name'] == it['name'], (it['name'], d['name'])",
    "    assert d['license'] == 'CC-BY-NC-SA-4.0'",
    "    assert isinstance(d['description'], str) and len(d['description']) >= 10",
    "    assert 'user-invocable' not in d",
    "    m = d['metadata']",
    "    assert set(m.keys()) == {'source', 'license', 'tier'}, (it['name'], m)",
    "    assert all(isinstance(v, str) for v in m.values()), (it['name'], m)",
    "    assert m['source'] == 'deanpeters/Product-Manager-Skills'",
    "    assert m['license'] == 'CC-BY-NC-SA-4.0'",
    "    assert m['tier'] == it['tier'], (it['name'], m['tier'], it['tier'])",
    "print('yaml-safe-load-ok', len(items))",
  ].join("\n");
  const yamlCheck = spawnSync("python3", ["-B", "-c", yamlScript], {
    input: JSON.stringify(items),
    encoding: "utf8",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  });
  assert.equal(yamlCheck.status, 0, yamlCheck.stderr);
  assert.match(yamlCheck.stdout, /yaml-safe-load-ok 101/);

  const tricky = '引号 "测试" 与反斜杠 \\ 以及换行\n第二行';
  const trickyFrontmatter = serializeSkillFrontmatter({ name: "tricky-skill", description: tricky, tier: "internal-helper" });
  const escapeScript = [
    "import sys, json, yaml",
    "item = json.load(sys.stdin)",
    "d = yaml.safe_load(item['frontmatter'])",
    "assert d['description'] == item['description'], (d['description'], item['description'])",
    "print('yaml-escape-ok')",
  ].join("\n");
  const escapeCheck = spawnSync("python3", ["-B", "-c", escapeScript], {
    input: JSON.stringify({ description: tricky, frontmatter: trickyFrontmatter.match(/^---\n([\s\S]*?)\n---\n/)[1] }),
    encoding: "utf8",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  });
  assert.equal(escapeCheck.status, 0, escapeCheck.stderr);
  assert.match(escapeCheck.stdout, /yaml-escape-ok/);
});

test("renderSkillMarkdown preserves body and rewrites frontmatter only", () => {
  const skill = "acquisition-channel-advisor";
  const raw = fs.readFileSync(path.join(ROOT, "skills", skill, "SKILL.md"), "utf8");
  const source = loadSourceArtifacts(ROOT);
  const info = source.manifestByName.get(skill);
  const rendered = renderSkillMarkdown(raw, { name: skill, description: info.description, tier: info.tier });
  const sourceBody = parseSourceFrontmatter(raw).body;
  assert.ok(rendered.endsWith(sourceBody));
  assert.ok(rendered.startsWith("---\nname: \"acquisition-channel-advisor\"\n"));
  assert.ok(rendered.includes('  tier: "internal-helper"\n---\n'));
  assert.ok(!rendered.includes("user-invocable"));
});

test("persona generation includes core + host overlay + 101-skill index and MCode stays under 40000 chars", () => {
  const source = loadSourceArtifacts(ROOT);
  const lengths = {};
  for (const host of ["opencode", "pi", "mcode"]) {
    const persona = renderPersona(ROOT, host, source.manifest);
    lengths[host] = Array.from(persona).length;
    assert.ok(persona.includes("## 教练风格（Always Be Coaching）"));
    assert.ok(persona.includes("## 内嵌技能索引（101 个：24 个用户入口 + 77 个后台方法）"));
    assert.ok(persona.includes("### 24 个用户入口"));
    assert.ok(persona.includes("### 77 个后台方法（由模型按需加载，不向用户推荐斜杠命令）"));
    for (const name of source.manifest.skills.map((s) => s.name)) {
      assert.ok(persona.includes(`\`${name}\``), `${host} persona missing ${name}`);
    }
    for (const bad of BANNED_SUBSTRINGS) assert.ok(!persona.includes(bad), `${host} persona contains ${bad}`);
    assert.ok(persona.includes("不要主动扫描仓库"));
    assert.ok(persona.includes("直接引用的原话不受此短字数限制"));
    assert.ok(persona.includes("以该技能正文的 `Default entry mode` 行为准"));
    assert.ok(persona.includes("此开场规则优先于任何技能正文里残留的"));
    if (host === "mcode") {
      assert.ok(persona.includes("{{SKILLS_ROOT}}"));
      assert.ok(lengths[host] < 40000, `MCode persona too long: ${lengths[host]}`);
    } else {
      assert.ok(persona.includes("`pm_skill`"));
      assert.ok(persona.includes("可用 /"));
    }
  }
  assert.ok(lengths.opencode < lengths.mcode + 5000);
  assert.ok(shortChineseDescription(source.manifest.skills[0].description, 40).length <= 41);
  for (const skill of source.manifest.skills) {
    const short = shortChineseDescription(skill.description, 40);
    assert.ok(short.length > 0 && short.length <= 41);
    assert.ok(/[\u4e00-\u9fff]/.test(short), `short description lost Chinese for ${skill.name}`);
  }
});

test("license index and third-party notices contain required license boundaries", () => {
  const source = loadSourceArtifacts(ROOT);
  for (const host of ["opencode", "pi", "mcode"]) {
    const license = buildPackageLicenseMd(host, source.upstreamLock);
    const notices = buildPackageNotices(ROOT, host);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "packages", host, "package.json"), "utf8"));
    const files = Array.isArray(pkg.files) ? pkg.files : [];
    const coveredByPackageFiles = (relPath) => {
      for (const entry of files) {
        if (typeof entry !== "string") continue;
        const covered = entry.replace(/^\.\//, "").replace(/\/+$/, "");
        if (relPath === covered || relPath.startsWith(`${covered}/`)) return true;
      }
      return false;
    };

    assert.ok(license.includes("https://creativecommons.org/licenses/by-nc-sa/4.0/"));
    assert.ok(license.includes("deanpeters/Product-Manager-Skills"));
    assert.ok(license.includes(source.upstreamLock.upstreamCommit));
    assert.ok(license.includes("LICENSE-MIT"));
    assert.ok(license.includes("非商业"));

    if (host === "mcode") {
      assert.ok(!license.includes("pm-manifest.json"), "mcode LICENSE.md must not list pm-manifest.json");
      assert.ok(!notices.includes("pm-manifest.json"), "mcode THIRD_PARTY_NOTICES.md must not list pm-manifest.json");
    } else {
      assert.ok(license.includes("pm-manifest.json"), `${host} LICENSE.md should list pm-manifest.json`);
      assert.ok(notices.includes("pm-manifest.json"), `${host} THIRD_PARTY_NOTICES.md should list pm-manifest.json`);
      assert.ok(coveredByPackageFiles("pm-manifest.json"), `${host} package files must cover pm-manifest.json`);
    }
    for (const listed of ["skills", "persona.md", "THIRD_PARTY_NOTICES.md", "LICENSE-MIT", "LICENSE-CC-BY-NC-SA-4.0"]) {
      assert.ok(coveredByPackageFiles(listed), `${host} package files must cover ${listed}`);
    }
    for (const marker of ["`skills/`", "`persona.md`", "`THIRD_PARTY_NOTICES.md`"]) {
      assert.ok(license.includes(marker), `${host} LICENSE.md should list ${marker}`);
    }
    assert.ok(license.includes("不随根 DSH tarball 分发"));
    assert.ok(notices.includes("不随根 DSH tarball 分发"));
  }
});

test("root licensing and notices keep original DSH bundle scripts under CC and new multi-host tooling under MIT", () => {
  const licensing = fs.readFileSync(path.join(ROOT, "LICENSING.md"), "utf8");
  const notices = fs.readFileSync(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
  for (const script of ["scripts/sync-skills.py", "scripts/curated_metadata.py", "scripts/validate.py", "scripts/validate-dsh.mjs"]) {
    assert.ok(licensing.includes(script), `LICENSING.md should name original DSH script ${script}`);
    assert.ok(notices.includes(script), `THIRD_PARTY_NOTICES.md should name original DSH script ${script}`);
  }
  for (const tool of ["scripts/build-hosts.mjs", "scripts/validate-hosts.mjs", "scripts/pack-release.mjs"]) {
    assert.ok(licensing.includes(tool), `LICENSING.md should name MIT tool ${tool}`);
    assert.ok(notices.includes(tool), `THIRD_PARTY_NOTICES.md should name MIT tool ${tool}`);
  }
  assert.ok(licensing.includes("CC BY-NC-SA 4.0"));
  assert.ok(licensing.includes("LICENSE-MIT"));
  assert.ok(licensing.includes("NonCommercial"));
  assert.ok(licensing.includes("ShareAlike"));
  assert.ok(notices.includes("不包含 `LICENSE-MIT`"));
});

test("package THIRD_PARTY_NOTICES rewrites root license links once and leaves no broken local references", () => {
  const rootNotices = fs.readFileSync(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
  assert.equal(rootNotices.split(ROOT_NOTICES_LICENSE_SENTENCE).length - 1, 1, "root notices must contain the license sentence anchor exactly once");
  assert.ok(rootNotices.includes("基于上游 [LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md) 编写，并补充了多宿主适配代码 MIT 许可边界说明，已做修改"));
  assert.ok(rootNotices.includes("[LICENSE](./LICENSE)"));
  assert.ok(rootNotices.includes("[LICENSING.md](./LICENSING.md)"));
  assert.ok(!rootNotices.includes("LICENSING.md)（与上游"));
  assert.ok(!rootNotices.includes("LICENSING.md) 一致"));
  assert.ok(!rootNotices.includes("LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md) 一致"));
  assert.ok(!rootNotices.includes("随包附带的 [LICENSING.md"));

  const rewritten = rewriteRootNoticesForPackage(rootNotices);
  assert.equal(rewritten.counts.licenseSentence, EXPECTED_NOTICE_REPLACEMENT_COUNTS.licenseSentence);
  assert.equal(rewritten.counts.licenseSentence, 1);
  assert.ok(rewritten.text.includes("完整 CC 法律文本见本包 [LICENSE-CC-BY-NC-SA-4.0](./LICENSE-CC-BY-NC-SA-4.0)"));
  assert.ok(rewritten.text.includes("[LICENSE.md](./LICENSE.md)"));
  assert.ok(!/\]\(\.\/LICENSE(?:#[^)]*)?\)/.test(rewritten.text));
  assert.ok(!rewritten.text.includes("./LICENSING.md"));
  assert.ok(!rewritten.text.includes("随包附带的 [LICENSING.md"));
  assert.ok(!rewritten.text.includes("LICENSING.md)（与上游"));
  assert.ok(!rewritten.text.includes("与上游 [LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md) 一致"));

  const sample = "[a](./LICENSE) [b](./LICENSE#sec) [c](./LICENSING.md) [d](./LICENSE-CC-BY-NC-SA-4.0) [e](./LICENSE-MIT)";
  const fallback = rewriteRootNoticesForPackage(sample);
  assert.equal(
    fallback.text,
    "[a](./LICENSE-CC-BY-NC-SA-4.0) [b](./LICENSE-CC-BY-NC-SA-4.0#sec) [c](./LICENSE.md) [d](./LICENSE-CC-BY-NC-SA-4.0) [e](./LICENSE-MIT)"
  );

  for (const host of ["opencode", "pi", "mcode"]) {
    const notices = buildPackageNotices(ROOT, host);
    assert.ok(notices.includes("非上游官方出品"));
    assert.ok(notices.includes("宿主中立措辞与 frontmatter 调整"));
    assert.ok(notices.includes("./LICENSE-CC-BY-NC-SA-4.0"));
    assert.ok(notices.includes("./LICENSE.md"));
    assert.ok(!/\]\(\.\/LICENSE(?:#[^)]*)?\)/.test(notices));
    assert.ok(!notices.includes("./LICENSING.md"));
    assert.ok(!notices.includes("随包附带的 [LICENSING.md"));
    assert.ok(!notices.includes("与上游 [LICENSING.md](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSING.md) 一致"));
  }
});

test("CLI build in a temp sandbox is deterministic, supports --check/tamper/stale detection and --host filtering", () => {
  const tmp = makeSandbox();
  const script = path.join(tmp, "scripts", "build-hosts.mjs");
  try {
    const first = runScript(script, [], tmp);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /defaultEntry=49/);
    assert.match(first.stdout, /pmParams=6/);
    assert.match(first.stdout, /pmAttribution=6/);
    assert.match(first.stdout, /build PASS \(opencode, pi, mcode\)/);

    for (const host of ["opencode", "pi", "mcode"]) {
      const skillsDir = path.join(tmp, "packages", host, "skills");
      const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory());
      assert.equal(dirs.length, 101, `${host} generated skill dirs`);
      assert.ok(fs.existsSync(path.join(tmp, "packages", host, "persona.md")));
      if (host === "mcode") {
        assert.ok(!fs.existsSync(path.join(tmp, "packages", host, "pm-manifest.json")));
      } else {
        assert.ok(fs.existsSync(path.join(tmp, "packages", host, "pm-manifest.json")));
      }
      assert.ok(fs.existsSync(path.join(tmp, "packages", host, "LICENSE-MIT")));
      assert.ok(fs.existsSync(path.join(tmp, "packages", host, "LICENSE-CC-BY-NC-SA-4.0")));
      // No symlinks anywhere in generated output
      for (const rel of walkFiles(path.join(tmp, "packages", host, "skills"))) {
        assert.ok(fs.lstatSync(path.join(skillsDir, rel)).isFile());
      }
    }
    assert.ok(fs.existsSync(path.join(tmp, "packages", "mcode", "icon.png")));
    assert.equal(
      fs.readFileSync(path.join(tmp, "packages", "mcode", ".pm-mode-package.json"), "utf8"),
      '{"package":"pm-mode-mcode","version":"0.1.0","markerVersion":1}\n'
    );
    assert.ok(fs.existsSync(path.join(tmp, "packages", "mcode", ".minimax-plugin", "plugin.json")) === false);

    for (const host of ["opencode", "pi", "mcode"]) {
      for (const rel of walkFiles(path.join(tmp, "packages", host)).filter((r) => r.endsWith(".md"))) {
        const text = fs.readFileSync(path.join(tmp, "packages", host, rel), "utf8");
        assert.ok(!text.includes("本预设"), `${host}/${rel} contains residual 本预设`);
      }
      const notices = fs.readFileSync(path.join(tmp, "packages", host, "THIRD_PARTY_NOTICES.md"), "utf8");
      assert.ok(!notices.includes("随包附带的 [LICENSING.md"));
      assert.ok(!notices.includes("./LICENSING.md"));
      assert.ok(!/\]\(\.\/LICENSE(?:#[^)]*)?\)/.test(notices));
      for (const match of notices.matchAll(/\]\((\.\/[^)\s]+)\)/g)) {
        const linkPath = match[1].split("#")[0].replace(/^\.\//, "");
        assert.ok(fs.existsSync(path.join(tmp, "packages", host, linkPath)), `${host} notices local link missing: ${match[1]}`);
      }
    }

    const hashesAfterFirst = hashTree(path.join(tmp, "packages"));
    const second = runScript(script, [], tmp);
    assert.equal(second.status, 0, second.stderr);
    const hashesAfterSecond = hashTree(path.join(tmp, "packages"));
    assert.deepEqual(hashesAfterSecond, hashesAfterFirst, "build output must be byte-identical across runs");

    const checkOk = runScript(script, ["--check"], tmp);
    assert.equal(checkOk.status, 0, checkOk.stderr);
    assert.match(checkOk.stdout, /check PASS \(opencode, pi, mcode\)/);

    // Tamper with a generated file -> --check must fail
    const personaPath = path.join(tmp, "packages", "opencode", "persona.md");
    fs.appendFileSync(personaPath, "\nTAMPERED\n");
    const checkDiff = runScript(script, ["--check"], tmp);
    assert.equal(checkDiff.status, 1);
    assert.match(checkDiff.stderr, /DIFF packages\/opencode\/persona\.md/);

    // Rebuild only opencode restores the tampered file; full check passes again
    const restore = runScript(script, ["--host", "opencode"], tmp);
    assert.equal(restore.status, 0, restore.stderr);
    const checkAfterRestore = runScript(script, ["--check"], tmp);
    assert.equal(checkAfterRestore.status, 0, checkAfterRestore.stderr);

    // Stale extra generated file under skills/ -> --check must fail
    const stalePath = path.join(tmp, "packages", "pi", "skills", "stale-file.txt");
    fs.writeFileSync(stalePath, "stale\n");
    const checkStale = runScript(script, ["--check"], tmp);
    assert.equal(checkStale.status, 1);
    assert.match(checkStale.stderr, /STALE packages\/pi\/skills\/stale-file\.txt/);
    const restorePi = runScript(script, ["--host", "pi"], tmp);
    assert.equal(restorePi.status, 0, restorePi.stderr);
    assert.ok(!fs.existsSync(stalePath));
    assert.equal(runScript(script, ["--check"], tmp).status, 0);

    // Relative markdown links in generated skills all resolve
    const mdLinkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g;
    for (const rel of walkFiles(path.join(tmp, "packages", "mcode", "skills")).filter((r) => r.endsWith(".md"))) {
      const abs = path.join(tmp, "packages", "mcode", "skills", rel);
      const text = fs.readFileSync(abs, "utf8");
      for (const bad of BANNED_SUBSTRINGS) assert.ok(!text.includes(bad), `${rel} contains ${bad}`);
      for (const m of text.matchAll(mdLinkRe)) {
        const target = m[1];
        if (/^(https?:|#|mailto:)/.test(target)) continue;
        const pathPart = target.split("#")[0];
        if (!pathPart || /[<>*{}]/.test(pathPart)) continue;
        const resolved = path.normalize(path.join(path.dirname(abs), pathPart));
        assert.ok(fs.existsSync(resolved), `broken relative link in ${rel}: ${target}`);
      }
    }

    // Invalid host fails with exit 1
    const invalidHost = runScript(script, ["--host", "nope"], tmp);
    assert.equal(invalidHost.status, 1);
    assert.match(invalidHost.stderr, /invalid --host value/);
  } finally {
    removeTree(tmp);
  }
});

test("CLI --host filter builds only the selected host in a fresh sandbox", () => {
  const tmp = makeSandbox();
  const script = path.join(tmp, "scripts", "build-hosts.mjs");
  try {
    const onlyMc = runScript(script, ["--host", "mcode"], tmp);
    assert.equal(onlyMc.status, 0, onlyMc.stderr);
    assert.ok(fs.existsSync(path.join(tmp, "packages", "mcode", "persona.md")));
    assert.ok(!fs.existsSync(path.join(tmp, "packages", "opencode")));
    assert.ok(!fs.existsSync(path.join(tmp, "packages", "pi")));
    const checkMc = runScript(script, ["--check", "--host", "mcode"], tmp);
    assert.equal(checkMc.status, 0, checkMc.stderr);

    const comma = runScript(script, ["--host", "opencode,pi"], tmp);
    assert.equal(comma.status, 0, comma.stderr);
    assert.ok(fs.existsSync(path.join(tmp, "packages", "opencode", "persona.md")));
    assert.ok(fs.existsSync(path.join(tmp, "packages", "pi", "persona.md")));
    assert.ok(fs.existsSync(path.join(tmp, "packages", "mcode", "persona.md")));
    assert.equal(runScript(script, ["--check"], tmp).status, 0);
  } finally {
    removeTree(tmp);
  }
});

test("CLI refuses a symlinked packages/<host> directory and leaves external files untouched", () => {
  const tmp = makeSandbox();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-victim-"));
  try {
    fs.mkdirSync(path.join(tmp, "packages"), { recursive: true });
    const externalPersona = path.join(external, "persona.md");
    fs.writeFileSync(externalPersona, "EXTERNAL-PERSONA-SENTINEL\n");
    const externalSentinel = path.join(external, "sentinel.txt");
    fs.writeFileSync(externalSentinel, "SENTINEL\n");
    fs.symlinkSync(external, path.join(tmp, "packages", "opencode"), "dir");

    const result = runScript(path.join(tmp, "scripts", "build-hosts.mjs"), ["--host", "opencode"], tmp);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /symlink/i);
    assert.equal(fs.readFileSync(externalPersona, "utf8"), "EXTERNAL-PERSONA-SENTINEL\n");
    assert.equal(fs.readFileSync(externalSentinel, "utf8"), "SENTINEL\n");
    assert.ok(fs.existsSync(externalSentinel));
    assert.ok(!fs.existsSync(path.join(external, "skills")));
  } finally {
    removeTree(tmp);
    removeTree(external);
  }
});

test("CLI atomically replaces a symlinked top-level generated file without following it", () => {
  const tmp = makeSandbox();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-victim-"));
  try {
    const victim = path.join(external, "victim.txt");
    fs.writeFileSync(victim, "VICTIM-SENTINEL\n");
    const pkgDir = path.join(tmp, "packages", "opencode");
    fs.mkdirSync(pkgDir, { recursive: true });
    const personaPath = path.join(pkgDir, "persona.md");
    fs.symlinkSync(victim, personaPath, "file");

    const result = runScript(path.join(tmp, "scripts", "build-hosts.mjs"), ["--host", "opencode"], tmp);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(victim, "utf8"), "VICTIM-SENTINEL\n");
    const st = fs.lstatSync(personaPath);
    assert.ok(st.isFile() && !st.isSymbolicLink());
    const persona = fs.readFileSync(personaPath, "utf8");
    assert.ok(persona.includes("你运行在 OpenCode 中"));
    assert.ok(persona.includes("## 教练风格（Always Be Coaching）"));
    assert.equal(runScript(path.join(tmp, "scripts", "build-hosts.mjs"), ["--check", "--host", "opencode"], tmp).status, 0);
  } finally {
    removeTree(tmp);
    removeTree(external);
  }
});

test("CLI refuses a symlinked skills directory without deleting its external target", () => {
  const tmp = makeSandbox();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-victim-"));
  try {
    const externalSkills = path.join(external, "skills");
    fs.mkdirSync(externalSkills, { recursive: true });
    const sentinel = path.join(externalSkills, "sentinel.txt");
    fs.writeFileSync(sentinel, "SKILLS-SENTINEL\n");
    const pkgDir = path.join(tmp, "packages", "opencode");
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.symlinkSync(externalSkills, path.join(pkgDir, "skills"), "dir");

    const result = runScript(path.join(tmp, "scripts", "build-hosts.mjs"), ["--host", "opencode"], tmp);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /symlink/i);
    assert.equal(fs.readFileSync(sentinel, "utf8"), "SKILLS-SENTINEL\n");
    assert.ok(fs.existsSync(sentinel));
    assert.ok(fs.lstatSync(path.join(pkgDir, "skills")).isSymbolicLink());
  } finally {
    removeTree(tmp);
    removeTree(external);
  }
});

test("CLI --check reports stale top-level package files while ignoring .DS_Store", () => {
  const tmp = makeSandbox();
  const script = path.join(tmp, "scripts", "build-hosts.mjs");
  try {
    const build = runScript(script, [], tmp);
    assert.equal(build.status, 0, build.stderr);
    assert.equal(runScript(script, ["--check"], tmp).status, 0);

    const staleTop = path.join(tmp, "packages", "pi", "old-generated-topfile");
    fs.writeFileSync(staleTop, "stale\n");
    fs.writeFileSync(path.join(tmp, "packages", "pi", ".DS_Store"), "finder-metadata\n");
    const checkFail = runScript(script, ["--check"], tmp);
    assert.equal(checkFail.status, 1);
    assert.ok(
      checkFail.stderr.includes("STALE top-level packages/pi/old-generated-topfile"),
      `expected stale top-level report, got: ${checkFail.stderr}`
    );
    assert.ok(!checkFail.stderr.includes(".DS_Store"), `expected .DS_Store to be ignored, got: ${checkFail.stderr}`);

    fs.rmSync(staleTop);
    const checkPass = runScript(script, ["--check"], tmp);
    assert.equal(checkPass.status, 0, checkPass.stderr);
  } finally {
    removeTree(tmp);
  }
});

test("root .gitignore force-tracks itself and ignores generated outputs without ignoring root skills", () => {
  const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  assert.ok(gitignore.includes("!.gitignore"));
  for (const rule of ["packages/*/skills/", "packages/*/persona.md", "packages/*/pm-manifest.json", "release/", "*.pyc"]) {
    assert.ok(gitignore.includes(rule), `.gitignore missing ${rule}`);
  }
  for (const line of gitignore.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
    const stripped = trimmed.replace(/^\//, "");
    assert.ok(
      !(stripped === "skills" || stripped === "skills/" || stripped.startsWith("skills/") || stripped === "**/skills/" || stripped === "skills/**"),
      `root .gitignore must not ignore root skills/: ${trimmed}`
    );
  }
});

test("yamlQuote escapes Unicode line separators for Python yaml.safe_load round-trip", () => {
  const tricky = '引号"与\\反斜杠: # 注释\n换行\u0085下一行\u2028分隔\u2029段';
  const frontmatter = serializeSkillFrontmatter({ name: "unicode-sep-skill", description: tricky, tier: "internal-helper" });
  assert.ok(frontmatter.includes("\\u0085"));
  assert.ok(frontmatter.includes("\\u2028"));
  assert.ok(frontmatter.includes("\\u2029"));
  const fmBody = frontmatter.match(/^---\n([\s\S]*?)\n---\n/)[1];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pm-mode-yaml-"));
  try {
    const pyScript = [
      "import sys, json, yaml",
      "item = json.load(sys.stdin)",
      "d = yaml.safe_load(item['frontmatter'])",
      "assert d['description'] == item['description'], (repr(d['description']), repr(item['description']))",
      "print('yaml-unicode-ok')",
    ].join("\n");
    const result = spawnSync("python3", ["-B", "-c", pyScript], {
      cwd: tmp,
      input: JSON.stringify({ description: tricky, frontmatter: fmBody }),
      encoding: "utf8",
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /yaml-unicode-ok/);
  } finally {
    removeTree(tmp);
  }
});

test("defaultEntry regex rejects unexpected trailing text and reports file-level count distribution", () => {
  const tmp = makeSandbox();
  try {
    const skillPath = path.join(tmp, "skills", "launch-plan", "SKILL.md");
    const original = fs.readFileSync(skillPath, "utf8");
    const mutated = original.replace(/^(\*\*Default entry mode:\*\*.*)$/m, "$1 IMPORTANT NEW RULE");
    assert.notEqual(mutated, original);
    fs.writeFileSync(skillPath, mutated);
    const result = runScript(path.join(tmp, "scripts", "build-hosts.mjs"), ["--host", "opencode"], tmp);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /replacement count mismatch for defaultEntry: expected 49, got 48/);
    assert.ok(result.stderr.includes("skills/launch-plan/SKILL.md"));
    assert.match(result.stderr, /candidate files with 0 replacements/);
  } finally {
    removeTree(tmp);
  }
});

test("banned substring scan covers non-markdown skill text assets", () => {
  const tmp = makeSandbox();
  try {
    const htmlPath = path.join(tmp, "skills", "now-next-later-roadmap", "assets", "roadmap-visual.html");
    fs.appendFileSync(htmlPath, "\n<!-- DSH 专用说明 -->\n");
    const result = runScript(path.join(tmp, "scripts", "build-hosts.mjs"), ["--host", "opencode"], tmp);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes("skills/now-next-later-roadmap/assets/roadmap-visual.html"));
    assert.match(result.stderr, /DSH/);
  } finally {
    removeTree(tmp);
  }
});

test("banned substring scan rejects bare DeepSeek in markdown", () => {
  const tmp = makeSandbox();
  try {
    const mdPath = path.join(tmp, "skills", "launch-plan", "SKILL.md");
    fs.appendFileSync(mdPath, "\nDeepSeek\n");
    const result = runScript(path.join(tmp, "scripts", "build-hosts.mjs"), ["--host", "opencode"], tmp);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes("skills/launch-plan/SKILL.md"));
    assert.match(result.stderr, /DeepSeek/);
  } finally {
    removeTree(tmp);
  }
});

test("mcode build removes stale pm-manifest.json and check reports stale manifest and unexpected skill dirs", () => {
  const tmp = makeSandbox();
  const script = path.join(tmp, "scripts", "build-hosts.mjs");
  try {
    const firstBuild = runScript(script, ["--host", "mcode"], tmp);
    assert.equal(firstBuild.status, 0, firstBuild.stderr);
    const staleManifest = path.join(tmp, "packages", "mcode", "pm-manifest.json");
    assert.ok(!fs.existsSync(staleManifest));

    fs.writeFileSync(staleManifest, '{"stale":true}\n');
    const emptyDir = path.join(tmp, "packages", "mcode", "skills", "old-empty");
    fs.mkdirSync(emptyDir, { recursive: true });
    const checkFail = runScript(script, ["--check", "--host", "mcode"], tmp);
    assert.equal(checkFail.status, 1);
    assert.match(checkFail.stderr, /STALE packages\/mcode\/pm-manifest\.json/);
    assert.match(checkFail.stderr, /STALE dir packages\/mcode\/skills\/old-empty/);

    const rebuild = runScript(script, ["--host", "mcode"], tmp);
    assert.equal(rebuild.status, 0, rebuild.stderr);
    assert.ok(!fs.existsSync(staleManifest));
    assert.ok(!fs.existsSync(emptyDir));
    const checkPass = runScript(script, ["--check", "--host", "mcode"], tmp);
    assert.equal(checkPass.status, 0, checkPass.stderr);
  } finally {
    removeTree(tmp);
  }
});
