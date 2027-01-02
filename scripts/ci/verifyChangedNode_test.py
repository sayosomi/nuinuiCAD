import json
import os
import subprocess
import sys
import pathlib
import tempfile
import unittest

from verifyChangedNode import compact, digest, verify_lanes, verify_binding


class ChangedVerificationTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.tmp.name)
        self.identity = dict(run="1", attempt="1", base="b", head="h", tested="t", driver="d")
        self.key = json.dumps(["", "forks", "a.test.ts"], separators=(",", ":"))
        bundle = self.root / "mcp-server.js"
        bundle.write_bytes(b"immutable bundle fixture")
        self.plan = {"schema": 1, "identity": self.identity, "selected": [self.key],
                     "mcpSha": digest(bundle.read_bytes()), "lanes": [{"index": 1, "keys": [self.key]}]}
        self.lanes = self.root / "lanes"
        self.directory = self.lanes / "changed-node-lane-1-1-1"
        self.directory.mkdir(parents=True)
        self.junit = '<testsuites><testsuite name="a.test.ts"><testcase classname="a.test.ts" name="same"/><testcase classname="a.test.ts" name="same"/></testsuite></testsuites>'
        self.binding = self.root / "binding.xml"
        self.binding.write_text('<testsuites><testsuite name="test/bindingResolutionPublicSurface.test.ts"><testcase classname="test/bindingResolutionPublicSurface.test.ts" name="invariant"/></testsuite></testsuites>')
        self.tests = [{"name": "same", "state": "passed"}, {"name": "same", "state": "passed"}]

    def tearDown(self):
        self.tmp.cleanup()

    def verify(self, mutate=lambda row: None):
        envelope = {"manifest": self.plan, "sha256": digest(compact(self.plan))}
        path = self.root / "manifest.json"
        path.write_text(json.dumps(envelope))
        junit = self.directory / "junit.xml"
        junit.write_text(self.junit)
        receipt = {"schema": 1, "identity": self.identity, "manifestSha256": envelope["sha256"],
                   "index": 1, "count": 1, "assignment": [self.key],
                   "modules": [{"key": self.key, "tests": self.tests}], "junitSha256": digest(junit.read_bytes())}
        mutate(receipt)
        (self.directory / "receipt.json").write_text(json.dumps(receipt))
        return verify_lanes(path, self.lanes, self.identity)

    def test_duplicate_names_preserved(self):
        _, cases = self.verify()
        self.assertEqual(sum(cases.values()), 2)
        self.assertEqual(len(cases), 1)

    def test_missing_duplicate_refused(self):
        self.tests.pop()
        with self.assertRaisesRegex(ValueError, "multiset"):
            self.verify()

    def test_skip_substitution_and_pending_refused(self):
        self.tests[0]["state"] = "skipped"
        with self.assertRaisesRegex(ValueError, "multiset"):
            self.verify()
        self.tests[0]["state"] = "pending"
        with self.assertRaisesRegex(ValueError, "nonterminal"):
            self.verify()

    def test_wrong_attempt_or_digest_refused(self):
        with self.assertRaisesRegex(ValueError, "foreign"):
            self.verify(lambda r: r.update(manifestSha256="invalid"))
        with self.assertRaisesRegex(ValueError, "JUnit digest"):
            self.verify(lambda r: r.update(junitSha256="invalid"))

    def test_changed_mcp_artifact_refused(self):
        (self.root / "mcp-server.js").write_bytes(b"foreign bundle")
        with self.assertRaisesRegex(ValueError, "MCP artifact"):
            self.verify()

    def test_extra_lane_artifact_refused(self):
        (self.lanes / "unexpected").mkdir()
        with self.assertRaisesRegex(ValueError, "lane artifact"):
            self.verify()

    def test_empty_plan_explicit_and_no_lane_artifacts(self):
        self.plan["selected"] = []
        self.plan["lanes"] = []
        path = self.root / "empty.json"
        path.write_text(json.dumps({"manifest": self.plan, "sha256": digest(compact(self.plan))}))
        _, cases = verify_lanes(path, self.root / "absent", self.identity)
        self.assertEqual(sum(cases.values()), 0)
        with self.assertRaisesRegex(ValueError, "lane artifact"):
            verify_lanes(path, self.lanes, self.identity)

    def test_binding_invariant_not_optional(self):
        self.assertEqual(sum(verify_binding(self.binding).values()), 1)
        self.binding.write_text("<testsuites/>")
        with self.assertRaisesRegex(ValueError, "binding"):
            verify_binding(self.binding)


class AggregateCheckoutTest(unittest.TestCase):
    def test_actual_shallow_checkout_cannot_prove_parents_or_push_ancestry(self):
        # The production verifier checks Git ancestry independently of the plan.
        # A depth-one checkout cannot establish this, even if HEAD has the right SHA.
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp) / "origin"
            root.mkdir()
            def git(*args, cwd=root):
                return subprocess.check_output(["git", *args], cwd=cwd, text=True, stderr=subprocess.PIPE).strip()
            git("init", "-b", "main")
            git("config", "user.name", "Fixture")
            git("config", "user.email", "fixture@example.invalid")
            (root / "scripts/ci").mkdir(parents=True)
            for name in ("vite.config.ts", "package.json", "package-lock.json", "scripts/ci/full-node-shard-weights.json", "scripts/ci/weightedFullNodeSequencer.ts"):
                (root / name).write_text("fixture")
            git("add", ".")
            git("commit", "-m", "base")
            base = git("rev-parse", "HEAD")
            git("checkout", "-b", "topic")
            (root / "side").write_text("fixture")
            git("add", ".")
            git("commit", "-m", "head")
            head = git("rev-parse", "HEAD")
            git("checkout", "main")
            git("merge", "--no-ff", "topic", "-m", "test merge")
            tested = git("rev-parse", "HEAD")
            clone = pathlib.Path(tmp) / "shallow"
            git("clone", "--depth", "1", root.as_uri(), str(clone))
            self.assertEqual(git("rev-parse", "HEAD", cwd=clone), tested)
            self.assertEqual(git("rev-parse", "--is-shallow-repository", cwd=clone), "true")
            module_dir = str(pathlib.Path(__file__).resolve().parent)
            code = "import sys; from verifyChangedNode import expected_args; print(expected_args(*sys.argv[1:]))"
            def verify(event):
                return subprocess.run([sys.executable, "-c", code, "1", "1", base,
                                       head if event == "pull_request" else tested, tested, tested],
                                      cwd=clone, env={**os.environ, "PYTHONPATH": module_dir,
                                                      "GITHUB_EVENT_NAME": event, "PYTHONDONTWRITEBYTECODE": "1"},
                                      text=True, capture_output=True)
            self.assertIn("not the exact aggregate PR test merge", verify("pull_request").stderr)
            self.assertNotEqual(verify("push").returncode, 0)
            git("fetch", "--unshallow", cwd=clone)
            self.assertEqual(git("rev-parse", "--is-shallow-repository", cwd=clone), "false")
            for event in ("pull_request", "push"):
                result = verify(event)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(tested, result.stdout)
