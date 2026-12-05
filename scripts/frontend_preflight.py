#!/usr/bin/env python3
"""Run the shared local/CI checks and require their exact Git tree before push."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import os
import re
from pathlib import Path
import signal
import subprocess
import sys
import time

PLAN = 'scripts/frontend-checks.json'


def git(root, *args):
    return subprocess.check_output(['git', *args], cwd=root).decode().strip()


def validate_plan(root, plan):
    output = Path(plan.get('evidenceDirectory', '.preflight/evidence'))
    if output.is_absolute() or '..' in output.parts:
        raise ValueError('Evidence must stay inside the repository')
    files = set(plan.get('lintFiles', []) + plan.get('requiredFiles', []))
    check_batches(plan.get('checks', []))
    for check in plan.get('checks', []):
        command = check.get('command', [])
        if not command or not all(isinstance(part, str) for part in command):
            raise ValueError('Each check needs an argument array')
        files.update(part for part in command if part.startswith('scripts/') and '*' not in part)
    for name in files:
        path = Path(name)
        if path.is_absolute() or '..' in path.parts or not (root / path).is_file():
            raise ValueError(f'Required file missing or outside repository: {name}')


def receipt_path(root, revision):
    common = Path(git(root, 'rev-parse', '--git-common-dir'))
    if not common.is_absolute():
        common = root / common
    tree = git(root, 'rev-parse', f'{revision}^{{tree}}')
    return common.resolve() / 'frontend-preflight' / f'{tree}.json'


def require_clean(root):
    if git(root, 'status', '--porcelain', '--untracked-files=all'):
        raise ValueError('Commit source changes before preflight; the working tree must be clean')


BLOG_REF = 'refs/heads/release/blog-only-'
BLOG_PATH = re.compile(r'src/content/blog/([a-z0-9]+(?:-[a-z0-9]+)*)/(?:[a-z]{2,3}(?:-[A-Z]{2})?\.md|publication\.json)')


def blog_scope(root, ref):
    if not ref.startswith(BLOG_REF):
        return []
    commit, *parents = git(root, 'rev-list', '--parents', '-n', '1', 'HEAD').split()
    if len(parents) != 1:
        raise ValueError('Blog-only preflight requires a single-parent release commit')
    marker = git(root, 'log', '-1', '--format=%(trailers:key=Blog-Production-Baseline,valueonly)', commit)
    if marker != parents[0]:
        raise ValueError('Blog-only preflight requires the declared production baseline as its parent')
    diff = git(root, 'diff', '--no-renames', '--name-status', parents[0], commit)
    slugs = set()
    for line in diff.splitlines():
        status, _, name = line.partition('\t')
        match = BLOG_PATH.fullmatch(name)
        entry = git(root, 'ls-tree', commit, '--', name) if match else ''
        if status not in ('A', 'M') or not match or not entry.startswith('100644 blob '):
            raise ValueError(f'Blog-only preflight rejects this change: {line}')
        slugs.add(match[1])
    if not slugs:
        raise ValueError('Blog-only preflight requires a blog content change')
    return sorted(slugs)


COPY_RELEASE_REF = 'refs/heads/release/participant-availability-copy-20261205'


def availability_copy_scope(root, ref):
    if ref != COPY_RELEASE_REF:
        return False
    baseline = git(root, 'log', '-1', '--format=%(trailers:key=Availability-Copy-Baseline,valueonly)', 'HEAD')
    return bool(baseline and baseline == git(root, 'rev-parse', 'HEAD^'))


def current_ref(root):
    return os.environ.get('GITHUB_REF') or git(root, 'rev-parse', '--symbolic-full-name', 'HEAD')



def verify_receipt(root, revision, ref=None):
    require_clean(root)
    commit = git(root, 'rev-parse', f'{revision}^{{commit}}')
    if commit != git(root, 'rev-parse', 'HEAD'):
        raise ValueError('Check out the commit being pushed and run preflight there')
    path = receipt_path(root, commit)
    if not path.is_file():
        raise ValueError('No passing preflight for this source. Run: python3 scripts/frontend_preflight.py run')
    receipt = json.loads(path.read_text())
    if receipt.get('schema') not in (1, 2, 3) or receipt.get('conclusion') != 'success' or receipt.get('tree') != git(root, 'rev-parse', 'HEAD^{tree}'):
        raise ValueError('Invalid preflight receipt; rerun the local checks')
    release_ref = current_ref(root) if ref is None else ref
    slugs = blog_scope(root, release_ref)
    if receipt.get('schema') == 2 and (not slugs or receipt.get('scope') != 'blog-only'
                                       or receipt.get('blogSlugs') != slugs or receipt.get('commit') != commit):
        raise ValueError('Blog-only receipt cannot authorize this release ref or content')
    if receipt.get('schema') == 3 and (not availability_copy_scope(root, release_ref)
                                       or receipt.get('scope') != 'availability-copy' or receipt.get('commit') != commit):
        raise ValueError('Availability copy receipt is only valid for its original release')
    return receipt


def check_batches(checks):
    batches = []
    for index, check in enumerate(checks, start=1):
        if check.get('parallelWithPrevious', False):
            if not batches or len(batches[-1]) != 1:
                raise ValueError('A parallel check needs one preceding unpaired check')
            batches[-1].append((index, check))
        else:
            batches.append([(index, check)])
    return batches


def execute_check(root, check, env, log):
    command = check['command']
    if command[0] == 'pnpm':
        command = ['corepack', 'pnpm@10.23.0', *command[1:]]
    started = time.monotonic()
    with log.open('w') as stream:
        process = subprocess.Popen(command, cwd=root, env=env, stdout=stream, stderr=subprocess.STDOUT,
                                   start_new_session=True)
        try:
            result = process.wait(timeout=check.get('timeoutSeconds', 900))
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
            result = 124
    return {'name': check['name'], 'command': command, 'exitCode': result,
            'seconds': round(time.monotonic() - started, 2), 'log': str(log)}


def execute_checks(root, checks, env, logs):
    results = []
    logs.mkdir(parents=True, exist_ok=True)
    for batch in check_batches(checks):
        started = time.monotonic()
        for index, check in batch:
            print(f'[{index}/{len(checks)}] {check["name"]}', flush=True)
        if len(batch) == 2:
            with ThreadPoolExecutor(max_workers=2) as pool:
                tasks = [pool.submit(execute_check, root, check, env, logs / f'{index:02d}.log')
                         for index, check in batch]
                completed = [task.result() for task in tasks]
            print(f'Parallel checks completed in {time.monotonic() - started:.2f}s', flush=True)
        else:
            index, check = batch[0]
            completed = [execute_check(root, check, env, logs / f'{index:02d}.log')]
        for check in completed:
            if check['exitCode']:
                log = Path(check['log'])
                print('\n'.join(log.read_text(errors='replace').splitlines()[-45:]), file=sys.stderr)
                raise ValueError(f'{check["name"]} failed ({check["exitCode"]}). Fix the cause before pushing. Log: {log}')
        results.extend(completed)
    return results


def run(root, base=None):
    require_clean(root)
    plan = json.loads((root / PLAN).read_text())
    validate_plan(root, plan)
    ref = current_ref(root)
    slugs = blog_scope(root, ref)
    copy_release = availability_copy_scope(root, ref)
    configured_base = git(root, 'rev-parse', f'{plan["baseRevision"]}^{{commit}}')
    base = git(root, 'rev-parse', f'{base}^{{commit}}') if base else configured_base
    if base != configured_base:
        raise ValueError('Update baseRevision in frontend-checks.json so local and CI lint the same changes')
    tree = git(root, 'rev-parse', 'HEAD^{tree}')
    receipt = receipt_path(root, 'HEAD')
    receipt.unlink(missing_ok=True)
    node = subprocess.check_output(['node', '--version'], text=True).strip()
    if not node.startswith('v20.'):
        raise ValueError(f'Use Node.js 20, matching CI (current: {node})')
    changed = git(root, 'diff', '--name-only', '--diff-filter=ACMR', base, 'HEAD').splitlines()
    lint = sorted(set(plan['lintFiles']) | {name for name in changed if name.endswith(('.js', '.jsx', '.mjs', '.ts', '.tsx', '.astro'))})
    validate_plan(root, {'lintFiles': lint})
    checks = [
        {'name': 'Frozen dependencies (pnpm 10.23.0)', 'command': ['pnpm', 'install', '--frozen-lockfile']},
        {'name': 'ESLint (CI targets and changed source)', 'command': ['pnpm', 'exec', 'eslint', *lint]},
        *plan['checks'],
    ]
    if slugs:
        checks = [
            checks[0],
            next(check for check in plan['checks'] if check['command'] == ['pnpm', 'build']),
            {'name': 'Install Chromium', 'command': ['pnpm', 'exec', 'playwright', 'install', 'chromium']},
            {'name': 'Published blog (22 locales)', 'command': ['node', 'scripts/test-blog-release.mjs', *slugs]},
        ]
    if copy_release:
        copy_checks = {
            ('pnpm', 'check:i18n'),
            ('pnpm', 'astro', 'sync'),
            ('pnpm', 'check:types'),
            ('pnpm', 'build'),
        }
        checks = checks[:2] + [check for check in plan['checks'] if tuple(check['command']) in copy_checks]
    env = {**os.environ, 'CI': 'true', 'FORCE_COLOR': '1', 'ASTRO_TELEMETRY_DISABLED': '1'}
    logs = root / '.preflight' / tree
    started = time.monotonic()
    results = execute_checks(root, checks, env, logs)
    checks_seconds = round(time.monotonic() - started, 2)
    require_clean(root)
    if git(root, 'rev-parse', 'HEAD^{tree}') != tree:
        raise ValueError('Source changed during preflight; rerun the checks')
    data = {'schema': 3 if copy_release else (2 if slugs else 1), 'conclusion': 'success', 'commit': git(root, 'rev-parse', 'HEAD'), 'tree': tree,
            'base': base, 'node': node, 'scope': 'availability-copy' if copy_release else ('blog-only' if slugs else 'full'), 'blogSlugs': slugs, 'completedAtUTC': datetime.now(timezone.utc).isoformat(),
            'checksSeconds': checks_seconds, 'checks': results}
    receipt.parent.mkdir(parents=True, exist_ok=True)
    receipt.write_text(json.dumps(data, indent=2) + '\n')
    print(f'Preflight passed for tree {tree}. Receipt: {receipt}', flush=True)


def hook(root):
    zero = '0' * 40
    for line in sys.stdin:
        local_ref, local_sha, remote_ref, remote_sha = line.split()
        if local_sha != zero:
            verify_receipt(root, local_sha, remote_ref)
            print(f'Preflight verified: {local_ref} -> {remote_ref}')


def install_hook(root):
    previous = git(root, 'config', '--get', 'core.hooksPath') if subprocess.run(
        ['git', 'config', '--get', 'core.hooksPath'], cwd=root, stdout=subprocess.DEVNULL).returncode == 0 else ''
    hooks = root / '.githooks'
    if previous and Path(previous).resolve() != hooks.resolve():
        raise ValueError(f'Existing hooksPath must be preserved and integrated: {previous}')
    default_hook = Path(git(root, 'rev-parse', '--git-path', 'hooks/pre-push'))
    if not default_hook.is_absolute():
        default_hook = root / default_hook
    if not previous and default_hook.exists():
        raise ValueError(f'Existing pre-push hook must be preserved and integrated: {default_hook}')
    subprocess.run(['git', 'config', 'core.hooksPath', str(hooks.resolve())], cwd=root, check=True)
    print(f'Installed pre-push verification for this repository and its worktrees: {hooks}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['run', 'verify', 'hook', 'install-hook'])
    parser.add_argument('--root', type=Path, default=Path.cwd())
    parser.add_argument('--base')
    parser.add_argument('--revision', default='HEAD')
    args = parser.parse_args()
    root = args.root.resolve()
    try:
        if args.action == 'run':
            run(root, args.base)
        elif args.action == 'verify':
            verify_receipt(root, args.revision)
            print('Preflight receipt matches the source being pushed')
        elif args.action == 'hook':
            hook(root)
        else:
            install_hook(root)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(f'Preflight blocked: {error}', file=sys.stderr)
        raise SystemExit(1)


if __name__ == '__main__':
    main()
