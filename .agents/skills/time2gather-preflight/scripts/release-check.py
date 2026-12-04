#!/usr/bin/env python3
"""Run Time2Gather release checks and return a compact report."""

import argparse
import json
import re
from pathlib import Path
import subprocess
from tempfile import mkdtemp, TemporaryFile
import time


def capture(command):
    with TemporaryFile() as log:
        result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT)
        log.seek(max(0, log.tell() - 6000))
        return result.returncode, log.read().decode(errors="replace")


def summarize_failure(output, log=None):
    output = re.sub(r'\x1b\[[0-9;]*m', '', output)
    lines = output.splitlines()
    summary = next((line for line in reversed(lines) if line.startswith('Preflight blocked:')), '')
    if summary and '. Log: ' in summary:
        summary, filename = summary.rsplit('. Log: ', 1)
        log = Path(filename).resolve()
    error_pattern = re.compile(
        r'(?:^|\s)(?:[A-Za-z]*Error:|FAIL(?:ED)?\b|Error \[[^]]+\]:|error TS\d+|::error::)',
    )
    if log and log.is_file():
        with log.open(errors='replace') as stream:
            first_error = next((line.strip() for line in stream if error_pattern.search(line)), '')
        first_error = re.sub(r'\x1b\[[0-9;]*m', '', first_error)
    else:
        first_error = next((line for line in lines if error_pattern.search(line)), '')
    if not summary and not first_error:
        first_error = next((line for line in reversed(lines) if line.strip()), '')
    if summary:
        print(summary[:500])
    if first_error:
        print(first_error[:500])
    if log:
        print(f'전체 로그 | {log}')


def local_preflight():
    runner = ["python3", "scripts/frontend_preflight.py"]
    exit_code, log = capture([*runner, "run"])
    if exit_code:
        return exit_code, log
    exit_code, verification = capture([*runner, "verify"])
    if exit_code:
        return exit_code, verification
    git_dir = subprocess.check_output(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True,
    ).strip()
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip()
    receipt = json.loads((Path(git_dir) / "frontend-preflight" / f"{tree}.json").read_text())
    slowest = sorted(receipt["checks"], key=lambda check: check["seconds"], reverse=True)[:3]
    return 0, verification.rstrip() + "\n" + "\n".join(
        f'{check["name"]} | {check["seconds"]:.1f}초' for check in slowest
    )


def watch_ci(run_id):
    repo = "piggmme/time2gather-fe"
    log_dir = Path(mkdtemp(prefix=f'time2gather-ci-{run_id}-'))
    watch_log = log_dir / 'watch.log'
    with watch_log.open('w') as stream:
        result = subprocess.run(
            ['gh', 'run', 'watch', run_id, '-R', repo, '--compact', '--exit-status', '--interval', '60'],
            stdout=stream, stderr=subprocess.STDOUT,
        )
    if result.returncode:
        failed_log = log_dir / 'failed.log'
        with failed_log.open('w') as stream:
            logs = subprocess.run(
                ['gh', 'run', 'view', run_id, '-R', repo, '--log-failed'],
                stdout=stream, stderr=subprocess.STDOUT,
            )
        print(f'GitHub Actions 검사 실패 | 실행 {run_id}')
        return result.returncode, '', failed_log if not logs.returncode and failed_log.stat().st_size else watch_log
    exit_code, output = capture([
        'gh', 'run', 'view', run_id, '-R', repo, '--json', 'conclusion,headSha,url',
    ])
    watch_log.unlink()
    log_dir.rmdir()
    return exit_code, output, None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("run", help="Run and verify local frontend preflight")
    ci = commands.add_parser("ci", help="Wait for a frontend GitHub Actions run")
    ci.add_argument("run_id", type=int)
    args = parser.parse_args()

    started = time.monotonic()
    if args.command == "run":
        exit_code, result = local_preflight()
        log = None
    else:
        exit_code, result, log = watch_ci(str(args.run_id))
    print(f"종료 코드 {exit_code} | {time.monotonic() - started:.1f}초", flush=True)
    if exit_code:
        summarize_failure(result, log)
    else:
        print(result.rstrip())
    return exit_code if exit_code >= 0 else 128 - exit_code


if __name__ == "__main__":
    raise SystemExit(main())
