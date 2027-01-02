"""Verify changed-lane receipts and the independently emitted Vitest JUnit census.

Only scheduling changes: duplicate testcase names are a multiset, not a set.
"""
import collections
import hashlib
import json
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
    require(selected == js_sorted(set(selected)) and len(m["lanes"]) <= min(len(selected), 6),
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


def comparison(plan_path, lanes_root, old_junit, old_binding, new_binding, expected, old_receipt, new_receipt):
    m, actual = verify_lanes(plan_path, lanes_root, expected)
    old = xml_counter(old_junit)
    require(old == actual, "old/new changed testcase MULTISET differs")
    require(verify_binding(old_binding) == verify_binding(new_binding), "old/new binding invariant differs")
    # Both serial and static-gate checkout receipts bind their exact cohort.
    for path in (old_receipt, new_receipt):
        row = load(path)
        require(all(row[key] == value for key, value in expected.items() if key != "driverTree") and
                row["tree"] == m["identity"]["tree"] and row["parents"] == [expected["base"], expected["head"]],
                "old/new static checkout identity differs")
    require(m["identity"]["tree"] == "11749f6b4e94b6f40c2902d17a2dd9960d15080c", "wrong historical tree")
    require(len(m["selected"]) == 40 and sum(actual.values()) == 7005 and len(actual) == 6892,
            "historical changed census differs")
    require(multiset_digest(actual) == "b44f5e1d5df67ff7428f6457d6d6af8ae68a72887d00a1784712d76eac23751a",
            "historical official changed multiset differs")
    require(multiset_digest(verify_binding(new_binding)) == "dceecb8d2cf4d667e05b2128e553095359206ce2722210125780821fe2f120f5",
            "historical official binding multiset differs")
    return {"specifications": 40, "cases": 7005, "uniqueCaseRows": 6892,
            "binding": 2, "laneCount": len(m["lanes"]), "multisetSha256": multiset_digest(actual)}



def comparison_four(plan_path, lanes_root, binding, expected, checkout):
    # Stage A2 only: Stage A attempt 1 independently matched the archived
    # official #3838 and actual old serial multiset, including duplicate counts.
    m, actual = verify_lanes(plan_path, lanes_root, expected)
    row = load(checkout)
    require(all(row[key] == value for key, value in expected.items() if key != "driverTree") and
            row["tree"] == m["identity"]["tree"] and row["parents"] == [expected["base"], expected["head"]],
            "new static checkout identity differs")
    require(m["identity"]["tree"] == "11749f6b4e94b6f40c2902d17a2dd9960d15080c" and
            expected["tested"] == "437e8ac32d003b439136eefed42ce73560ccba46" and
            expected["base"] == "1888e94a0dfa692a168281a8f95d2f61e8a2883c" and
            expected["head"] == "7134717a5a6e80c00b1f018803cff2a45859652b", "wrong historical source")
    require(len(m["lanes"]) == 4 and len(m["selected"]) == 40 and sum(actual.values()) == 7005 and len(actual) == 6892,
            "historical four-lane census differs")
    require(multiset_digest(actual) == "b44f5e1d5df67ff7428f6457d6d6af8ae68a72887d00a1784712d76eac23751a",
            "archived official and old serial changed multiset differs")
    binding_cases = verify_binding(binding)
    require(sum(binding_cases.values()) == 2 and
            multiset_digest(binding_cases) == "dceecb8d2cf4d667e05b2128e553095359206ce2722210125780821fe2f120f5",
            "archived official and old serial binding multiset differs")
    return {"specifications": 40, "cases": 7005, "uniqueCaseRows": 6892, "binding": 2,
            "laneCount": 4, "multisetSha256": multiset_digest(actual),
            "bindingMultisetSha256": multiset_digest(binding_cases),
            "archivedComparison": {"run": "53276824549", "attempt": "1", "officialRun": "53259814653"}}

def expected_args(run, attempt, base, head, tested, driver):
    actual_driver = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    require(actual_driver == driver, "wrong aggregate driver checkout")
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip()
    return dict(run=run, attempt=attempt, base=base, head=head, tested=tested, driver=driver, driverTree=tree)


if __name__ == "__main__":
    mode, plan, lanes, run, attempt, base, head, tested, driver, *rest = sys.argv[1:]
    expected = expected_args(run, attempt, base, head, tested, driver)
    if mode == "lanes":
        m, cases = verify_lanes(plan, lanes, expected)
        summary = {"identity": m["identity"], "specifications": len(m["selected"]),
                   "cases": sum(cases.values()), "statusCounts": dict(collections.Counter({
                       state: sum(n for row, n in cases.items() if row[-1] == state)
                       for state in {row[-1] for row in cases}})),
                   "multisetSha256": multiset_digest(cases)}
    elif mode == "comparison":
        summary = comparison(plan, lanes, *rest[:3], expected, *rest[3:])
    elif mode == "comparison-four":
        summary = comparison_four(plan, lanes, rest[0], expected, rest[1])
    else:
        raise ValueError("unknown verifier mode")
    print(json.dumps(summary, ensure_ascii=False))
