"""Verify changed-lane receipts and the independently emitted Vitest JUnit census.

Only scheduling changes: duplicate testcase names are a multiset, not a set.
"""
import collections
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import xml.etree.ElementTree as ET


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load(path):
    return json.loads(pathlib.Path(path).read_text(encoding="utf-8"))


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def digest(value):
    return hashlib.sha256(value).hexdigest()


def js_sorted(rows):
    # Match the existing JavaScript planner's UTF-16 code-unit ordering.
    return sorted(rows, key=lambda value: value.encode("utf-16-be", "surrogatepass"))


def xml_counter(path):
    root = ET.parse(path).getroot()
    require(root.tag == "testsuites", "unexpected JUnit document")
    counter = collections.Counter()
    for suite in root.findall("testsuite"):
        for case in suite.findall("testcase"):
            status = ("failed" if case.find("failure") is not None else
                      "error" if case.find("error") is not None else
                      "skipped" if case.find("skipped") is not None else "passed")
            counter[(suite.attrib["name"], case.attrib["classname"], case.attrib["name"], status)] += 1
    return counter


def xml_name(name):
    # XML 1.0 attribute normalization, not a lossy name-deduplication rule.
    return name.replace("\r\n", "\n").replace("\r", " ").replace("\n", " ").replace("\t", " ")


def multiset_digest(counter):
    rows = [compact([*key, count]) for key, count in counter.items()]
    return digest(b"\n".join(sorted(rows)) + b"\n")


def validate_plan(envelope, expected):
    m = envelope["manifest"]
    require(m["schema"] == 1 and digest(compact(m)) == envelope["sha256"], "invalid manifest digest/schema")
    for key, value in expected.items():
        require(m["identity"][key] == value, "foreign manifest " + key)
    selected = m["selected"]
    require(selected == js_sorted(set(selected)) and len(m["lanes"]) <= min(len(selected), 4),
            "duplicate roster or invalid lane count")
    for key in selected:
        project, pool, path = json.loads(key)
        require(isinstance(project, str) and isinstance(pool, str) and pool and
                isinstance(path, str) and path and "\\" not in path and
                not any(p in ("", ".", "..") for p in path.split("/")) and
                compact([project, pool, path]).decode() == key, "invalid specification identity")
    union = []
    for i, lane in enumerate(m["lanes"], 1):
        require(lane["index"] == i and lane["keys"] and lane["keys"] == js_sorted(set(lane["keys"])),
                "missing, duplicate or empty assigned lane")
        union.extend(lane["keys"])
    require(js_sorted(union) == selected, "omitted, duplicate or foreign specification")
    return m


def verify_lanes(plan_path, lanes_root, expected):
    envelope = load(plan_path)
    m = validate_plan(envelope, expected)
    bundle = pathlib.Path(plan_path).parent / "mcp-server.js"
    require(digest(bundle.read_bytes()) == m["mcpSha"], "MCP artifact digest mismatch")
    lanes_root = pathlib.Path(lanes_root)
    expected_dirs = {f"changed-node-lane-{expected['run']}-{expected['attempt']}-{lane['index']}"
                     for lane in m["lanes"]}
    actual_dirs = {p.name for p in lanes_root.iterdir()} if lanes_root.exists() else set()
    require(expected_dirs == actual_dirs, "missing/extra lane artifact")
    executed = collections.Counter()
    junit = collections.Counter()
    selected_paths = [json.loads(key)[2] for key in m["selected"]]
    # Existing JUnit format has path/classname, not project/pool. Do not silently
    # collapse two project/pool specs with the same path.
    require(len(set(selected_paths)) == len(selected_paths), "ambiguous JUnit specification paths")
    for lane in m["lanes"]:
        i = lane["index"]
        directory = lanes_root / f"changed-node-lane-{expected['run']}-{expected['attempt']}-{i}"
        result = load(directory / "receipt.json")
        require(result["schema"] == 1 and result["identity"] == m["identity"] and
                result["manifestSha256"] == envelope["sha256"] and result["index"] == i and
                result["count"] == len(m["lanes"]), "foreign lane receipt")
        require(result["assignment"] == lane["keys"] and
                js_sorted(row["key"] for row in result["modules"]) == lane["keys"], "actual execution roster differs")
        require(digest((directory / "junit.xml").read_bytes()) == result["junitSha256"], "JUnit digest mismatch")
        lane_cases = collections.Counter()
        for row in result["modules"]:
            path = json.loads(row["key"])[2]
            require(row["tests"], "no actual testcase in assigned module")
            for case in row["tests"]:
                require(case["state"] in ("passed", "skipped"), "failed or nonterminal testcase")
                lane_cases[(path, path, xml_name(case["name"]), case["state"])] += 1
        lane_xml = xml_counter(directory / "junit.xml")
        require(lane_xml == lane_cases, "JUnit and actual execution testcase multiset differ")
        executed.update(lane_cases)
        junit.update(lane_xml)
    require(executed == junit, "aggregate receipt/JUnit mismatch")
    return m, executed


def verify_binding(path):
    cases = xml_counter(path)
    require(cases and all(row[0] == row[1] == "test/bindingResolutionPublicSurface.test.ts" and
                          row[-1] == "passed" for row in cases), "missing or failed separate binding invariant")
    return cases


def expected_args(run, attempt, base, head, tested, driver):
    actual_driver = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    require(actual_driver == driver == tested, "wrong aggregate tested checkout")
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip()
    parents = subprocess.check_output(["git", "show", "-s", "--format=%P", tested], text=True).split()
    event = os.environ["GITHUB_EVENT_NAME"]
    if event == "pull_request":
        require(parents == [base, head], "not the exact aggregate PR test merge")
    elif event == "push":
        require(head == tested, "push head must be aggregate tested checkout")
        subprocess.check_call(["git", "merge-base", "--is-ancestor", base, tested])
    else:
        raise ValueError("unsupported changed Node event")
    return dict(run=run, attempt=attempt, event=event, base=base, head=head, tested=tested, tree=tree,
                parents=parents, driver=driver, driverTree=tree,
                config=digest(pathlib.Path("vite.config.ts").read_bytes()),
                package=digest(pathlib.Path("package.json").read_bytes()),
                lock=digest(pathlib.Path("package-lock.json").read_bytes()),
                weights=digest(pathlib.Path("scripts/ci/full-node-shard-weights.json").read_bytes()),
                planner=digest(pathlib.Path("scripts/ci/weightedFullNodeSequencer.ts").read_bytes()))


if __name__ == "__main__":
    if sys.argv[1] == "binding":
        require(len(sys.argv) == 3, "expected one binding report")
        binding = verify_binding(sys.argv[2])
        print(json.dumps({"binding": sum(binding.values()), "multisetSha256": multiset_digest(binding)}))
        sys.exit(0)
    mode, plan, lanes, run, attempt, base, head, tested, driver = sys.argv[1:]
    expected = expected_args(run, attempt, base, head, tested, driver)
    if mode == "lanes":
        m, cases = verify_lanes(plan, lanes, expected)
        summary = {"identity": m["identity"], "specifications": len(m["selected"]),
                   "cases": sum(cases.values()), "statusCounts": dict(collections.Counter({
                       state: sum(n for row, n in cases.items() if row[-1] == state)
                       for state in {row[-1] for row in cases}})),
                   "multisetSha256": multiset_digest(cases)}
    else:
        raise ValueError("unknown verifier mode")
    print(json.dumps(summary, ensure_ascii=False))
