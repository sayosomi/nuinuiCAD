"""Generate weighting hints from a previously verified full CI artifact set.

The caller must verify the actual protected test run, synthetic checkout/tree,
and six artifacts before invoking this command. This records the evidence
identity, not an alternate CI acceptance decision.
"""
import argparse
import json
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET


def generate(root: Path, discovery: Path, xml_paths: list[Path], run: int, tree: str):
    if run <= 0 or not re.fullmatch(r"[0-9a-f]{40}", tree) or len(xml_paths) != 6:
        raise ValueError("Expected verified run/tree identity and six shard XMLs")
    expected = set()
    for spec in json.loads(discovery.read_text()):
        file = Path(spec["file"]).resolve().relative_to(root.resolve()).as_posix()
        if file in expected:
            raise ValueError(f"Duplicate discovered file: {file}")
        expected.add(file)
    if not expected:
        raise ValueError("Empty discovery")
    weights = {}
    shards = set()
    for file in xml_paths:
        # The ordinary workflow produces full-node-shard-1.xml ... 6.xml.
        match = re.fullmatch(r"full-node-shard-([1-6])\.xml", file.name)
        if not match or match[1] in shards:
            raise ValueError(f"Invalid or duplicate shard XML: {file.name}")
        shards.add(match[1])
        suites = ET.parse(file).getroot().findall("testsuite")
        if not suites:
            raise ValueError(f"Empty shard: {file.name}")
        for suite in suites:
            name = suite.attrib["name"]
            cases = suite.findall("testcase")
            if name in weights or name not in expected or not cases:
                raise ValueError(f"Invalid, duplicate or unexecuted suite: {name}")
            if any(c.find("failure") is not None or c.find("error") is not None for c in cases):
                raise ValueError(f"Unsuccessful suite: {name}")
            duration = float(suite.attrib["time"])
            if not math.isfinite(duration) or duration < 0:
                raise ValueError(f"Invalid measured duration: {name}")
            weights[name] = max(1, math.ceil(duration * 1000))
    if set(weights) != expected:
        raise ValueError(f"Suite census mismatch; missing: {sorted(expected - set(weights))}")
    return {
        "schemaVersion": 1,
        "sourceRun": run,
        "sourceTree": tree,
        "durationsMs": dict(sorted(weights.items())),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--discovery", type=Path, required=True)
    parser.add_argument("--source-run", type=int, required=True)
    parser.add_argument("--source-tree", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("xml", type=Path, nargs=6)
    args = parser.parse_args()
    data = generate(args.root, args.discovery, args.xml, args.source_run, args.source_tree)
    with args.output.open("x") as dest:
        json.dump(data, dest, indent=2)
        dest.write("\n")
