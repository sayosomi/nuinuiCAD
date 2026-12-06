import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { notifyDotCiCompletion } from "./dotCiCompletion.mjs";

const root = "sayosomi/nuinuiCAD";
const repo = { id: 41, full_name: root, default_branch: "main" };
const head = "a".repeat(40);
const base = "b".repeat(40);
const association = { number: 17, head: { ref: "dot/issue-17-test", sha: head, repo }, base: { ref: "main", sha: base, repo } };
const pr = { ...association, state: "open", merged: false };
const run = {
  id: 51, run_attempt: 1, workflow_id: 31, event: "pull_request", status: "completed",
  conclusion: "success", path: ".github/workflows/ci.yml", head_sha: head, head_branch: association.head.ref,
  repository: repo, head_repository: repo, pull_requests: [association]
};
const env = { GITHUB_REPOSITORY: root, GITHUB_TOKEN: "private-test-token" };
const commentPath = "/issues/17/comments";
const expectedMarker = "<!-- dot-ci-completion:51:1 -->";
const bot = { login: "github-actions[bot]", type: "Bot" };
const markerComment = { user: bot, body: expectedMarker + "\nPrevious notification." };

const harness = ({
  payload = run, responses = [payload, payload], prResponses = [pr, pr],
  listing = { total_count: 1, workflow_runs: [payload] }, finalListing = listing, pages = [[]], postError, eventPatch
} = {}) => {
  const received = [];
  const posts = [];
  let runReads = 0;
  let prReads = 0;
  let listingReads = 0;
  const fetchImpl = async (urlString, init) => {
    const url = new URL(urlString);
    assert.equal(url.origin, "https://api.github.com");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.authorization, "Bearer private-test-token");
    assert(url.pathname.startsWith("/repos/" + root));
    const path = url.pathname.slice(("/repos/" + root).length);
    received.push([init.method, path]);
    if (path === commentPath && init.method === "POST") {
      if (postError) return { ok: false, status: postError, json: () => { throw new Error("do not read error body"); } };
      posts.push(JSON.parse(init.body));
      return { ok: true };
    }
    assert.equal(init.method, "GET");
    let data;
    if (path === "/actions/runs/51") data = responses[runReads++];
    else if (path === "/pulls/17") data = prResponses[prReads++];
    else if (path === "/actions/runs") {
      assert.equal(url.searchParams.get("head_sha"), head);
      assert.equal(url.searchParams.get("event"), "pull_request");
      data = listingReads++ === 0 ? listing : finalListing;
    } else if (path === commentPath) {
      data = pages[Number(url.searchParams.get("page")) - 1];
    } else assert.fail("Unexpected API route: " + path);
    return { ok: true, json: async () => data };
  };
  return {
    received, posts,
    go: () => notifyDotCiCompletion({
      event: { action: "completed", repository: repo, workflow_run: payload, ...eventPatch },
      environment: env,
      fetchImpl
    })
  };
};

for (const conclusion of ["success", "failure", "cancelled", "timed_out", "action_required"]) {
  test("posts only bounded status for " + conclusion, async () => {
    const h = harness({ payload: { ...run, conclusion } });
    assert.equal(await h.go(), "posted");
    assert.deepEqual(h.posts, [{
      body: expectedMarker + "\nGitHub Actions CI: **" + conclusion + "** for PR #17 at " + head +
        ". [Run 51, attempt 1](https://github.com/sayosomi/nuinuiCAD/actions/runs/51/attempts/1)."
    }]);
    assert.deepEqual(h.received.slice(-4), [["GET", "/actions/runs/51"], ["GET", "/pulls/17"], ["GET", "/actions/runs"], ["POST", commentPath]]);
  });
}

const rejectEvents = {
  "nonterminal workflow": { status: "in_progress" },
  "push-triggered run": { event: "push" },
  "other workflow": { path: ".github/workflows/other.yml" },
  "missing association": { pull_requests: [] },
  "ambiguous association": { pull_requests: [association, association] },
  "unrecognized conclusion": { conclusion: "something else" },
  "fork head": { head_repository: { id: 99 } },
  "fork association": { pull_requests: [{ ...association, head: { ...association.head, repo: { id: 99 } } }] },
  "non-Dot branch": { head_branch: "other/test", pull_requests: [{ ...association, head: { ...association.head, ref: "other/test" } }] },
  "wrong SHA": { pull_requests: [{ ...association, head: { ...association.head, sha: "d".repeat(40) } }] }
};
for (const [name, patch] of Object.entries(rejectEvents)) {
  test("ignores " + name + " before API work", async () => {
    const h = harness({ payload: { ...run, ...patch } });
    assert.equal(await h.go(), "ignored");
    assert.deepEqual(h.received, []);
  });
}

for (const [name, options] of Object.entries({
  "superseded attempt": { responses: [{ ...run, run_attempt: 2 }] },
  "different repository": { responses: [{ ...run, repository: { id: 99 } }] },
  "different conclusion": { responses: [{ ...run, conclusion: "failure" }] },
  "closed PR": { prResponses: [{ ...pr, state: "closed", merged: true }] },
  "stale PR HEAD": { prResponses: [{ ...pr, head: { ...pr.head, sha: "c".repeat(40) } }] },
  "stale PR Base": { prResponses: [{ ...pr, base: { ...pr.base, sha: "c".repeat(40) } }] },
  "newer run": { listing: { total_count: 2, workflow_runs: [{ ...run, id: 52, status: "in_progress", conclusion: null }, run] } },
  "PR changed during comment enumeration": { prResponses: [pr, { ...pr, state: "closed" }] },
  "attempt changed during comment enumeration": { responses: [run, { ...run, run_attempt: 2 }] }
})) {
  test("does not post for " + name, async () => {
    const h = harness(options);
    assert.equal(await h.go(), "stale");
    assert.deepEqual(h.posts, []);
  });
}

test("deduplicates a trusted marker on a later comment page", async () => {
  const h = harness({ pages: [Array(100).fill({ body: "not a marker" }), [markerComment]] });
  assert.equal(await h.go(), "duplicate");
  assert.deepEqual(h.posts, []);
});

test("does not deduplicate a spoofed marker from a human", async () => {
  const h = harness({ pages: [[{ ...markerComment, user: { login: "person", type: "User" } }]] });
  assert.equal(await h.go(), "posted");
  assert.equal(h.posts.length, 1);
});

test("a new attempt after a failure can publish its own result", async () => {
  const h = harness({ payload: { ...run, run_attempt: 2 }, pages: [[markerComment]] });
  assert.equal(await h.go(), "posted");
  assert.match(h.posts[0].body, /^<!-- dot-ci-completion:51:2 -->/u);
});

test("does not post with an incomplete list of matching CI runs", async () => {
  const h = harness({ listing: { total_count: 101, workflow_runs: [run] } });
  assert.equal(await h.go(), "unverified");
  assert.deepEqual(h.posts, []);
});

test("sanitizes POST errors and does not retry", async () => {
  const h = harness({ postError: 503 });
  await assert.rejects(h.go(), /^Error: GitHub CI notification request failed \(post CI status, HTTP 503\)$/u);
  assert.deepEqual(h.received.filter(([method]) => method === "POST"), [["POST", commentPath]]);
});

test("does not publish a result superseded during comment enumeration", async () => {
  const newer = { ...run, id: 52, status: "in_progress", conclusion: null };
  const h = harness({ finalListing: { total_count: 2, workflow_runs: [newer, run] } });
  assert.equal(await h.go(), "stale");
  assert.deepEqual(h.posts, []);
  assert.equal(h.received.at(-1)[1], "/actions/runs");
});

test("does not post if the final authoritative run listing cannot verify this result", async () => {
  const h = harness({ finalListing: { total_count: 0, workflow_runs: [] } });
  assert.equal(await h.go(), "unverified");
  assert.deepEqual(h.posts, []);
});

test("uses actual Actions expression delimiters for run serialization, checkout and job token", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/dot-ci-completion.yml", import.meta.url), "utf8");
  const expressions = [...workflow.matchAll(/\$\{\{\s*(github\.[a-z0-9_.]+)\s*\}\}/gu)].map(match => match[1]);
  assert.deepEqual(expressions, ["github.event.workflow_run.id", "github.sha", "github.token"]);
  assert.doesNotMatch(workflow, /\$\{(?!\{)/u);
});
