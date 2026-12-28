#!/usr/bin/env python3
"""Run the shared stress gate for this repo's browser arms.

    python3 tools/stress-gate.py capture <threeblood|r188> <out.png> [--seconds 10] [--view close]
    python3 tools/stress-gate.py measure <threeblood|r188> --run <n> [--now] [--settle 60] [--profile 15]

ROWS, commit root and assets come from this repo; gate.py comes from THREERUST (~/projects/threerust).
"""
import importlib.util
import os
import shlex
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
THREERUST = os.path.expanduser(os.environ.get("THREERUST", "~/projects/threerust"))


def load_gate():
    path = os.path.join(THREERUST, "tools/gate.py")
    spec = importlib.util.spec_from_file_location("threerust_gate", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gate = load_gate()


def launcher(arm):
    node = shutil.which("node") or "node"
    arm_script = os.path.join(ROOT, "test/reference/arm.mjs")
    directory = os.path.join(tempfile.gettempdir(), f"threeblood-stress-gate-{os.getuid()}")
    os.makedirs(directory, exist_ok=True)
    path = os.path.join(directory, arm)
    text = f"#!/bin/sh\nexec {shlex.quote(node)} {shlex.quote(arm_script)} {arm} \"$@\"\n"
    current = open(path).read() if os.path.exists(path) else None
    if current != text:
        temp = f"{path}.{os.getpid()}"
        with open(temp, "w") as handle:
            handle.write(text)
        os.chmod(temp, 0o755)
        os.replace(temp, path)
    return path


def runnable(pid):
    children = {}
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/stat") as handle:
                ppid = int(handle.read().rsplit(")", 1)[1].split()[1])
        except (OSError, IndexError, ValueError):
            continue
        children.setdefault(ppid, []).append(int(entry))
    count = 0
    stack = [pid]
    while stack:
        current = stack.pop()
        for stat in os.listdir(f"/proc/{current}/task") if os.path.isdir(f"/proc/{current}/task") else []:
            try:
                with open(f"/proc/{current}/task/{stat}/stat") as handle:
                    if handle.read().rsplit(")", 1)[1].split()[0] in ("R", "D"):
                        count += 1
            except (OSError, IndexError):
                pass
        stack.extend(children.get(current, ()))
    return count


gate.ROOT = ROOT
gate.ROWS = os.path.join(ROOT, "docs/performance/rows")
gate.ARMS["threeblood"] = launcher("threeblood")
gate.ARMS["r188"] = launcher("r188")
gate.runnable = runnable

if __name__ == "__main__":
    sys.exit(gate.main(sys.argv[1:]))
