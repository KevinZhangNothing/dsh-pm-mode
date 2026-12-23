#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Validate dsh-pm-mode bundle: Python checks + (when DSH runtime is locatable) real DSH schema/EntryTree checks."""

import os
import re
import json
import shlex
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
SKILL_NAME_RE = re.compile(r'^[a-z0-9]+(?:-[a-z0-9]+)*$')

class DshYamlLoader(yaml.SafeLoader):
    pass

def _js_constructor(loader, node):
    return {'__js_expr__': loader.construct_scalar(node)}

DshYamlLoader.add_constructor('tag:yaml.org,2002:js', _js_constructor)

def load_yaml(path):
    return yaml.load(path.read_text(encoding='utf-8'), Loader=DshYamlLoader)

def parse_skill_md(path):
    raw = path.read_text(encoding='utf-8')
    m = re.match(r'^---\r?\n(.*?)\r?\n---\r?\n?(.*)$', raw, re.S)
    if not m:
        raise AssertionError(f'{path}: missing YAML frontmatter delimiters')
    meta = yaml.safe_load(m.group(1))
    assert isinstance(meta, dict), f'{path}: frontmatter is not a mapping'
    return meta, m.group(2)

def file_covered_by_files(rel_str, files_list):
    rel_str = rel_str.replace(os.sep, '/')
    for entry in files_list:
        e = entry.rstrip('/')
        if rel_str == e or rel_str.startswith(e + '/'):
            return True
        if e.endswith('*'):
            import fnmatch
            if fnmatch.fnmatch(rel_str, e) or fnmatch.fnmatch(rel_str, e.replace('*', '/*')):
                return True
    return False

def iter_plugin_ids(rows):
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        if row.get('id') is not None:
            yield row.get('id'), row
        if row.get('group') is True and isinstance(row.get('config'), list):
            yield from iter_plugin_ids(row['config'])

def find_electron_node():
    env_node = os.environ.get('DSH_NODE_EXECUTABLE')
    if env_node and Path(env_node).exists():
        return env_node
    cand = '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness'
    return cand if Path(cand).exists() else None

def main():
    errors = []
    def check(cond, msg):
        if not cond:
            errors.append(msg)

    # 1. package.json & files / npm packaging hygiene
    pkg = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))
    check(pkg.get('name') == 'dsh-pm-mode', 'package.json name must be dsh-pm-mode')
    check(pkg.get('dsh', {}).get('bundle', {}).get('patch') == './cordis.patch.yml', 'dsh.bundle.patch must be ./cordis.patch.yml')
    for ex in ('./package.json', './icon', './locale/*.json'):
        check(ex in pkg.get('exports', {}), f'package.json exports missing {ex}')
    check(isinstance(pkg.get('engines', {}).get('dsh'), str) and pkg['engines']['dsh'], 'engines.dsh missing')
    files_list = pkg.get('files', [])
    for entry in files_list:
        # glob patterns with * are checked by npm itself
        if '*' not in entry and not (ROOT / entry).exists():
            errors.append(f'package.json files entry does not exist on disk: {entry}')
    check('scripts' not in files_list, 'files must not include whole scripts/ dir (avoids __pycache__); list .py files explicitly')
    for pyrel in ('scripts/sync-skills.py', 'scripts/curated_metadata.py', 'scripts/validate.py'):
        check(file_covered_by_files(pyrel, files_list), f'{pyrel} not covered by package.json files')
    for pyc in (ROOT / 'scripts').rglob('__pycache__'):
        errors.append(f'unwanted __pycache__ directory present in scripts/: {pyc}')

    # 2. Icon validation via real XML parser
    icon_rel = pkg.get('icon', 'icon.svg')
    icon = ROOT / icon_rel
    check(icon.is_file(), 'icon file missing')
    if icon.is_file():
        ibytes = icon.read_bytes()
        check(len(ibytes) < 256 * 1024, 'icon exceeds 256 KiB limit')
        try:
            root_el = ET.fromstring(ibytes.decode('utf-8'))
            check(root_el.tag.endswith('svg'), 'icon root tag is not svg')
            check(root_el.attrib.get('width') == '36' and root_el.attrib.get('height') == '36' and root_el.attrib.get('viewBox') == '0 0 36 36', 'icon must be width=36 height=36 viewBox=0 0 36 36')
            banned_tags = {'script', 'foreignobject', 'image', 'text', 'style', 'animate', 'animatetransform', 'animatemotion', 'set'}
            grad_ids = set()
            referenced_grads = set()
            for el in root_el.iter():
                local = el.tag.split('}')[-1].lower()
                check(local not in banned_tags, f'icon contains disallowed tag <{local}>')
                if local in ('lineargradient', 'radialgradient'):
                    gid = el.attrib.get('id')
                    if gid:
                        grad_ids.add(gid)
                for ak, av in el.attrib.items():
                    ak_local = ak.split('}')[-1].lower()
                    check(not ak_local.startswith('on'), f'icon has event handler attribute {ak}')
                    if ak_local in ('href',):
                        check(av.startswith('#'), f'icon href must be local fragment only, got {av}')
                    for gm in re.finditer(r'url\(#([^)]+)\)', av):
                        referenced_grads.add(gm.group(1))
                    check('url(http' not in av.lower(), 'icon has remote url() reference')
            for gid in referenced_grads:
                check(gid in grad_ids, f'icon references undefined gradient id #{gid}')
        except Exception as e:
            errors.append(f'icon XML parse failed: {e}')

    # 3. Locale metadata (meta.detail optional per plugin-details.md; when present must exist and be packed)
    for loc in ('zh.json', 'en.json'):
        lp = ROOT / 'locale' / loc
        check(lp.is_file(), f'missing locale/{loc}')
        if lp.is_file():
            meta = json.loads(lp.read_text(encoding='utf-8')).get('meta', {})
            for key in ('title', 'description'):
                check(bool(meta.get(key)), f'locale/{loc} meta.{key} missing')
            detail = meta.get('detail')
            if detail is not None:
                check(isinstance(detail, str) and not detail.startswith('/') and '..' not in detail.split('/'), f'locale/{loc} detail unsafe path: {detail}')
                check(detail.endswith(('.md', '.markdown')), f'locale/{loc} detail must be .md: {detail}')
                check((ROOT / detail).is_file(), f'locale/{loc} detail file missing: {detail}')
                check(file_covered_by_files(detail, files_list), f'locale/{loc} detail file not included in package.json files: {detail}')
    check('docs' not in ' '.join(files_list), 'package.json files still references non-existent docs')

    # 4. cordis.patch.yml preset row checks
    patch_doc = load_yaml(ROOT / 'cordis.patch.yml')
    check(isinstance(patch_doc, list) and len(patch_doc) >= 1, 'cordis.patch.yml must be a non-empty list')
    inserted = []
    for entry in patch_doc:
        inserted.extend(entry.get('insert', []))
    pm_rows = [r for r in inserted if r.get('id') == 'preset-pm']
    check(len(pm_rows) == 1, 'expected exactly one preset-pm row in cordis.patch.yml')
    prefix_text = ''
    if pm_rows:
        row = pm_rows[0]
        check(row.get('name') == '@deepseek-ai/dsh-agent-preset', 'preset-pm must use @deepseek-ai/dsh-agent-preset')
        cfg = row.get('config', {})
        check(cfg.get('id') == 'pm', 'preset id must be pm')
        check(isinstance(cfg.get('name'), str) and cfg['name'], 'preset name missing')
        plugins = cfg.get('plugins', [])
        check(isinstance(plugins, list) and plugins, 'preset plugins empty')
        flat_ids = [pid for pid, _ in iter_plugin_ids(plugins)]
        check(len(flat_ids) == len(set(flat_ids)), f'duplicate non-empty plugin ids (including groups): {flat_ids}')
        by_id = {p.get('id'): p for p in plugins if p.get('id')}
        for required in ('persona', 'tool-fs', 'skill-filesystem', 'tool-skill', 'tool-ask-user', 'tool-web'):
            check(required in by_id, f'preset plugins missing {required}')
        prefix_text = by_id.get('persona', {}).get('config', {}).get('prefix', '')
        check(isinstance(prefix_text, str) and len(prefix_text) > 500, 'persona prefix missing')
        check('{{' not in prefix_text and '}}' not in prefix_text, 'persona prefix contains {{ }} tokens')
        sfs_cfg = by_id.get('skill-filesystem', {}).get('config', {})
        bundled_expr = sfs_cfg.get('bundledSkillDir', {})
        expr = bundled_expr.get('__js_expr__', '') if isinstance(bundled_expr, dict) else ''
        check('createRequire(baseUrl)' in expr and "resolve('dsh-pm-mode/package.json')" in expr, f'bundledSkillDir expr missing createRequire(baseUrl).resolve(package.json): {expr}')
        for sid in ('tool-subagent', 'tool-subagent-fork'):
            for pid, prow in iter_plugin_ids(plugins):
                if pid == sid:
                    pcfg = prow.get('config', {})
                    check('toolFilter' not in pcfg and 'persona' not in pcfg, f'{pid} must NOT set toolFilter/persona (rejected on load by dsh-tool-subagent 0.3.0-rc.4)')

    # 5. Skills & manifest consistency
    manifest = json.loads((ROOT / 'skills.manifest.json').read_text(encoding='utf-8'))
    skills_dir = ROOT / 'skills'
    dirs = sorted(d.name for d in skills_dir.iterdir() if d.is_dir())
    root_md = [p.name for p in skills_dir.glob('*.md')]
    check(not root_md, f'unexpected flat markdown files in skills/: {root_md}')
    check(len(dirs) == manifest['totalSkills'] == 101, f'expected 101 skills, got {len(dirs)} (manifest {manifest["totalSkills"]})')
    manifest_by_name = {e['name']: e for e in manifest['skills']}
    check(set(manifest_by_name) == set(dirs), 'manifest names != skills/ directory names')
    user_visible = set(manifest['userVisibleNames'])
    check(len(user_visible) == manifest['userInvocableCount'] == 24, 'userVisibleNames must be 24')
    check(manifest['modelOnlyCount'] == 77, 'modelOnlyCount must be 77')

    persona_pm = re.search(r'仅限以下 24 个可见入口：([^）]+)', prefix_text)
    check(persona_pm is not None, 'persona must contain explicit 24-entry list matching 仅限以下 24 个可见入口：...')
    if persona_pm:
        listed = [x.strip() for x in persona_pm.group(1).split('、') if x.strip()]
        check(set(listed) == user_visible and len(listed) == 24, f'persona 24-entry list differs from manifest userVisibleNames: {set(listed) ^ user_visible}')

    excluded = set(manifest['excludedUpstream'])
    banned_substrings = sorted(excluded) + [
        'catalog/skills-by-bundle.md', 'pm-skills.config.yaml', 'apply-entry-mode.py',
        'check-bundles.py', 'package-claude-skills.sh', 'build-codex-skills.sh', 'validate-skills.sh',
        'CONTRIBUTING.md', 'facilitation-scope.md', 'ASCII only', 'On the first turn', 'Suggested filename:', 'Suggested placement:', 'entry-mode choice',
    ]
    bundled_set = set(dirs)
    skills_root_path_re = re.compile(r'(?<![\w./-])skills/([a-z0-9-]+)(?:/[^\s\)\]\]"\'>,]*)?')
    md_link_re = re.compile(r'\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)')

    for name in dirs:
        smd = skills_dir / name / 'SKILL.md'
        check(smd.is_file(), f'missing SKILL.md in {name}')
        if not smd.is_file():
            continue
        try:
            meta, body = parse_skill_md(smd)
        except Exception as e:
            errors.append(str(e))
            continue
        check(meta.get('name') == name, f'{name}: frontmatter name mismatch')
        check(bool(SKILL_NAME_RE.match(str(meta.get('name', '')))), f'{name}: invalid kebab-case name')
        desc = meta.get('description', '')
        check(isinstance(desc, str) and 10 <= len(desc) <= 500, f'{name}: description length outside 10..500')
        check(bool(re.search(r'[\u4e00-\u9fff]', desc)), f'{name}: description lacks Chinese trigger text')
        for legacy in ('disableModelInvocation', 'modelInvocable', 'userInvocable'):
            check(legacy not in meta, f'{name}: legacy frontmatter key {legacy}')
        check(meta.get('disable-model-invocation') is not True, f'{name}: disable-model-invocation must not be true')
        uinv = meta.get('user-invocable', True)
        check(isinstance(uinv, bool), f'{name}: user-invocable must be boolean')
        check(uinv == (name in user_visible), f'{name}: user-invocable inconsistent with manifest')
        check(manifest_by_name[name]['userInvocable'] == uinv, f'{name}: manifest userInvocable mismatch with SKILL.md')
        md_meta = meta.get('metadata', {})
        check(isinstance(md_meta, dict) and md_meta.get('license') == 'CC-BY-NC-SA-4.0', f'{name}: metadata.license missing/wrong')
        check(len(body.strip()) > 300, f'{name}: skill body too short')

        if name == 'incoming-request-advisor':
            check('**Default entry mode:** Context dump' in body, 'incoming-request-advisor must keep Context dump default entry mode')

        for f in (skills_dir / name).rglob('*'):
            if not f.is_file() or f.suffix not in ('.md', '.py', '.html'):
                continue
            txt = f.read_text(encoding='utf-8', errors='replace')
            for bad in banned_substrings:
                check(bad not in txt, f'{f.relative_to(ROOT)} contains forbidden repo/maintenance string: {bad}')
            for m in skills_root_path_re.finditer(txt):
                if m.group(1) in bundled_set:
                    errors.append(f'{f.relative_to(ROOT)} has unrewritten repo-root skills/ path: {m.group(0)}')

            if f.suffix == '.md':
                for m in md_link_re.finditer(txt):
                    u = m.group(1)
                    if u.startswith(('http://', 'https://', '#', 'mailto:')):
                        continue
                    path_part = u.split('#')[0]
                    if not path_part or '<' in path_part or '>' in path_part or '*' in path_part or '{' in path_part:
                        continue
                    target = Path(os.path.normpath(str(f.parent / path_part)))
                    check(target.exists(), f'{f.relative_to(ROOT)} broken relative markdown link: {u}')

            if f.suffix == '.py':
                # Every bundled python script must compile AND run --help cleanly (exit 0)
                compile(txt, str(f), 'exec')
                r = subprocess.run([sys.executable, str(f), '--help'], capture_output=True, text=True, cwd=str(tempfile.gettempdir()), timeout=20)
                check(r.returncode == 0, f'{f.relative_to(ROOT)} --help failed rc={r.returncode}: {r.stderr[:200]}')

    # Execute every literal 'python3 <BASE_DIR>/...' command found in SKILL.md fences with <BASE_DIR> replaced by real absolute skill dir
    cmd_re = re.compile(r'(?m)^python3 <BASE_DIR>/(scripts/[A-Za-z0-9_.\-]+\.py)([^\n]*)$')
    executed_cmds = 0
    for name in dirs:
        p = skills_dir / name / 'SKILL.md'
        txt = p.read_text(encoding='utf-8')
        for m in cmd_re.finditer(txt):
            script_rel = m.group(1)
            script_abs = skills_dir / name / script_rel
            check(script_abs.is_file(), f'{name}: python command script missing: {script_rel}')
            if not script_abs.is_file():
                continue
            # Replace unescaped quotes check and run safely
            full_cmd = f'{shlex.quote(sys.executable)} {shlex.quote(str(script_abs))}' + m.group(2)
            r = subprocess.run(full_cmd, shell=True, capture_output=True, text=True, cwd=str(tempfile.gettempdir()), timeout=30)
            executed_cmds += 1
            check(r.returncode == 0, f'{name}: example command failed rc={r.returncode}: {full_cmd}\n{r.stderr[:300]}')

    # License links
    notices = (ROOT / 'THIRD_PARTY_NOTICES.md').read_text(encoding='utf-8') if (ROOT / 'THIRD_PARTY_NOTICES.md').is_file() else ''
    check('https://creativecommons.org/licenses/by-nc-sa/4.0/' in notices, 'THIRD_PARTY_NOTICES.md must link CC BY-NC-SA 4.0 URI')
    check((ROOT / 'LICENSE').is_file(), 'LICENSE file missing')
    check((ROOT / 'README.md').is_file(), 'README.md missing')

    if errors:
        print(f'PYTHON VALIDATION FAILED ({len(errors)} error(s)):', file=sys.stderr)
        for e in errors[:80]:
            print('  - ' + e, file=sys.stderr)
        return 1
    print(f'Python validation passed: {len(dirs)} skills (24 user-visible, 77 model-only), {executed_cmds} example commands executed rc=0, all links & metadata OK.')

    # 6. Real DSH native schema / Config / EntryTree / SkillRegistry check via Electron node
    node_bin = find_electron_node()
    if node_bin and (ROOT / 'scripts' / 'validate-dsh.mjs').is_file():
        env = dict(os.environ)
        env['ELECTRON_RUN_AS_NODE'] = '1'
        r = subprocess.run([node_bin, str(ROOT / 'scripts' / 'validate-dsh.mjs')], env=env, capture_output=True, text=True, timeout=120)
        sys.stdout.write(r.stdout)
        if r.returncode != 0:
            sys.stderr.write(r.stderr)
            print('DSH NATIVE VALIDATION FAILED (rc=' + str(r.returncode) + ')', file=sys.stderr)
            return 1
    else:
        print('NOTE: Electron Node not found; skipped validate-dsh.mjs (set DSH_NODE_EXECUTABLE to run it).')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())