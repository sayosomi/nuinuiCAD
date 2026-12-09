import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { notifyDiscordReviewReady } from "./discordReviewReady.mjs";

const repo = "sayosomi/nuinuiCAD";
const old = "a".repeat(40);
const next = "b".repeat(40);
const owner = { id: 21, login: "sayosomi", type: "User" };
const bot = { id: 41898282, login: "github-actions[bot]", type: "Bot" };
const environment = {
  GITHUB_REPOSITORY: repo,
  GITHUB_TOKEN: "fake-github-token",
  DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/123456789/fake-webhook-token"
};
const eventFor = head => ({
  action: "created",
  repository: { full_name: repo, owner, default_branch: "main" },
  issue: { number: 42, pull_request: { url: "ignored" } },
  comment: { author_association: "OWNER", user: owner, body: `/discord-review-ready ${head}` }
});
const marker = (head, state) => `<!-- discord-review-ready:${head}:${state} -->`;
const fixture = (options = {}) => {
  const state = { head: old, open: true, draft: false, base: "main", comments: [], sent: [], calls: [] };
  const fetchImpl = async (input, request) => {
    const url = new URL(input);
    const body = request.body ? JSON.parse(request.body) : null;
    state.calls.push({ host: url.hostname, path: url.pathname, method: request.method });
    if (url.hostname === "discord.com") {
      assert.equal(url.searchParams.get("wait"), "true");
      assert.equal(request.redirect, "error");
      assert.equal(request.headers.Authorization, undefined);
      state.sent.push(body);
      if (options.discordDrops) throw new Error(`Network failed for ${input}`);
      if (options.discordHttpError) return new Response("fake-webhook-token", { status: 429 });
      if (options.discordNoReceipt) return Response.json({});
      return Response.json({ id: "12345" });
    }
    assert.equal(url.hostname, "api.github.com");
    assert.equal(request.headers.Authorization, "Bearer fake-github-token");
    const path = url.pathname.split(`/repos/${repo}`)[1];
    const beforeClaim = state.comments.length === 0;
    const fault = options.githubFault?.({ path, method: request.method, beforeClaim });
    if (fault) return fault;
    if (path === "/pulls/42") return Response.json({
      number: 42, state: state.open ? "open" : "closed", draft: state.draft,
      head: { sha: state.head }, base: { ref: state.base, repo: { full_name: repo } }
    });
    if (path === "/issues/42/comments" && request.method === "GET") {
      const start = (Number(url.searchParams.get("page")) - 1) * 100;
      assert.equal(url.searchParams.get("per_page"), "100");
      return Response.json(state.comments.slice(start, start + 100));
    }
    if (path === "/issues/42/comments" && request.method === "POST") {
      const claim = { id: 200 + state.comments.length, body: body.body, user: bot };
      state.comments.push(claim);
      if (options.moveAfterClaim) state.head = next;
      await options.afterClaim?.();
      return Response.json(claim);
    }
    if (path?.startsWith("/issues/comments/") && request.method === "PATCH") {
      if (options.finalizeFails) return new Response(null, { status: 503 });
      const claim = state.comments.find(comment => comment.id === Number(path.split("/").at(-1)));
      assert.ok(claim);
      claim.body = body.body;
      return Response.json(claim);
    }
    throw new Error(`Unexpected mock call: ${request.method} ${path}`);
  };
  return { state, run: (event = eventFor(old), env = environment) => notifyDiscordReviewReady({ event, environment: env, fetchImpl }) };
};

test("posts only a short review-ready notice and deduplicates current and new exact heads", async () => {
  const { state, run } = fixture();
  assert.equal(await run(), "sent");
  assert.equal(await run(), "duplicate");
  assert.deepEqual(state.sent, [{
    content: "🔎 レビュー待ち: PR #42 · HEAD `aaaaaaaaaaaa`\nhttps://github.com/sayosomi/nuinuiCAD/pull/42",
    allowed_mentions: { parse: [] }
  }]);
  assert.equal(state.comments[0].body, marker(old, "sent"));
  const outbound = state.calls.findIndex(call => call.host === "discord.com");
  assert.equal(state.calls[outbound - 2].method, "POST");
  assert.equal(state.calls[outbound - 1].path, `/repos/${repo}/pulls/42`);

  state.head = next;
  assert.equal(await run(), "stale");
  assert.equal(await run(eventFor(next)), "sent");
  assert.equal(await run(eventFor(next)), "duplicate");
  assert.equal(state.sent.length, 2);
  assert.match(state.sent[1].content, /bbbbbbbbbbbb/u);
});

test("an explicit review request notifies once and leaves the PR in draft", async () => {
  const { state, run } = fixture();
  state.draft = true;
  const event = eventFor(old);
  assert.equal(await run({ ...event, comment: { ...event.comment, body: "WIP" } }), "ignored");
  assert.equal(await run({ ...event, comment: { ...event.comment, author_association: "COLLABORATOR" } }), "ignored");
  assert.deepEqual(state.calls, []);
  assert.equal(await run(event), "sent");
  assert.equal(await run(event), "duplicate");
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].content, "🔎 レビュー待ち: PR #42 · HEAD `aaaaaaaaaaaa`\nhttps://github.com/sayosomi/nuinuiCAD/pull/42");
  assert.equal(state.draft, true);
  assert.equal(state.comments[0].body, marker(old, "sent"));
  assert.ok(state.calls.filter(call => call.path.endsWith("/pulls/42")).every(call => call.method === "GET"));
});

test("unrelated or untrusted GitHub events never make any requests", async () => {
  const { state, run } = fixture();
  const event = eventFor(old);
  for (const sample of [
    { ...event, action: "edited" },
    { ...event, issue: { number: 42 } },
    { ...event, comment: { ...event.comment, author_association: "COLLABORATOR" } },
    { ...event, comment: { ...event.comment, user: { ...owner, id: 900 } } },
    { ...event, comment: { ...event.comment, user: { ...owner, type: "Bot" } } },
    ...[
      "/discord-review-ready deadbeef",
      `/discord-review-ready ${old}\n`,
      `/discord-review-ready ${old}; echo no`,
      `text /discord-review-ready ${old}`,
      `/discord-review-ready ${old.toUpperCase()}`
    ].map(body => ({ ...event, comment: { ...event.comment, body } })),
    { ...event, repository: { ...event.repository, full_name: "another/repo" } }
  ]) assert.equal(await run(sample), "ignored");
  assert.deepEqual(state.calls, []);
});

test("stale, closed, wrong-base and malformed PRs do not claim or send", async () => {
  for (const flag of [
    { draft: true, head: next }, { draft: true, open: false }, { draft: true, base: "release" },
    { draft: undefined }, { draft: "true" }, { draft: null }
  ]) {
    const { state, run } = fixture();
    Object.assign(state, flag);
    assert.equal(await run(), "stale");
    assert.deepEqual(state.comments, []);
    assert.deepEqual(state.sent, []);
  }
});

test("a head change after the claim cannot send a stale notification", async () => {
  for (const draft of [false, true]) {
    const { state, run } = fixture({ moveAfterClaim: true });
    state.draft = draft;
    assert.equal(await run(), "stale");
    assert.equal(state.comments[0].body, marker(old, "stale"));
    assert.deepEqual(state.sent, []);
  }
});

test("only a bot marker counts, including beyond the first page of comments", async () => {
  const { state, run } = fixture();
  state.comments.push({ user: owner, body: marker(old, "sent") });
  assert.equal(await run(), "sent");
  state.comments.unshift(...Array.from({ length: 100 }, () => ({ user: owner, body: "other" })));
  assert.equal(await run(), "duplicate");
  assert.equal(state.sent.length, 1);
});

test("unknown response or runner failure after claiming is never replayed", async () => {
  for (const options of [{ discordDrops: true }, { discordNoReceipt: true }, { finalizeFails: true }]) {
    const { state, run } = fixture(options);
    await assert.rejects(run(), options.finalizeFails ? /GitHub review notification request failed/u :
      error => /notification unconfirmed/u.test(error.message) && !error.message.includes("fake-webhook-token"));
    assert.equal(state.comments[0].body, marker(old, options.finalizeFails ? "sending" : "unknown"));
    assert.equal(await run(), "duplicate");
    assert.equal(state.sent.length, 1);
  }
});

test("reports safe GitHub failure stages without body or credentials", async () => {
  for (const [path, method, stage] of [
    ["/pulls/42", "GET", "pr-read"],
    ["/issues/42/comments", "GET", "comments-read"],
    ["/issues/42/comments", "POST", "claim-create"]
  ]) {
    const { state, run } = fixture({
      githubFault: call => call.path === path && call.method === method
        ? new Response("fake-github-token should never be logged", { status: 403 })
        : null
    });
    await assert.rejects(run(), { message: `GitHub review notification request failed (${stage}, HTTP 403)` });
    assert.deepEqual(state.comments, []);
    assert.deepEqual(state.sent, []);
  }
});

test("separates transport, parse, and post-claim failures", async () => {
  const { run: network } = fixture({
    githubFault: () => { throw new Error("untrusted exception containing fake-github-token"); }
  });
  await assert.rejects(network(), { message: "GitHub review notification request failed (pr-read, transport)" });
  const { run: badJson } = fixture({ githubFault: () => new Response("fake-token invalid JSON") });
  await assert.rejects(badJson(), { message: "GitHub review notification request failed (pr-read, invalid-json)" });
  const { state, run } = fixture({
    githubFault: call => call.path === "/pulls/42" && !call.beforeClaim
      ? new Response("no authority", { status: 503 })
      : null
  });
  await assert.rejects(run(), { message: "GitHub review notification request failed (pr-recheck, HTTP 503)" });
  assert.equal(state.comments[0].body, marker(old, "sending"));
  assert.deepEqual(state.sent, []);
});

test("a rejected Discord request and failed receipt still do not resend", async () => {
  const { state, run } = fixture({ discordHttpError: true, finalizeFails: true });
  await assert.rejects(run(), {
    message: "Discord review notification unconfirmed (discord-send, HTTP 429, claim-finalize-failed); do not resend automatically"
  });
  assert.equal(state.comments[0].body, marker(old, "sending"));
  assert.equal(await run(), "duplicate");
  assert.equal(state.sent.length, 1);
});

test("CLI prints only sanitized context from a secret-bearing transport error", () => {
  const directory = mkdtempSync(join(tmpdir(), "discord-review-test-"));
  try {
    const eventPath = join(directory, "event.json");
    writeFileSync(eventPath, JSON.stringify(eventFor(old)));
    const fixtureModule = "data:text/javascript," + encodeURIComponent(
      'globalThis.fetch = async () => { throw new Error("client error containing fake-github-token"); };'
    );
    const result = spawnSync(process.execPath, [
      "--import", fixtureModule, fileURLToPath(new URL("./discordReviewReady.mjs", import.meta.url))
    ], { env: { ...environment, GITHUB_EVENT_PATH: eventPath }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr.trim(), "GitHub review notification request failed (pr-read, transport)");
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("invalid or missing secrets never create a claim or make a request", async () => {
  const { state, run } = fixture();
  await assert.rejects(run(eventFor(old), { ...environment, DISCORD_WEBHOOK_URL: "https://example.com/api/webhooks/123/secret" }), /webhook is invalid/u);
  await assert.rejects(run(eventFor(old), { ...environment, DISCORD_WEBHOOK_URL: "malformed-secret" }),
    { message: "Discord review notification webhook is invalid" });
  await assert.rejects(run(eventFor(old), { ...environment, DISCORD_WEBHOOK_URL: "" }), /webhook is not configured/u);
  assert.deepEqual(state.calls, []);
});

test("workflow serializes chat review requests and uses only trusted default-branch code", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/discord-review-ready.yml", import.meta.url), "utf8");
  assert.match(workflow, /issue_comment:\s+types: \[created\]/u);
  assert.match(workflow, /group: discord-review-ready-pr-\$\{\{ github.event.issue.number \}\}/u);
  assert.match(workflow, /cancel-in-progress: false/u);
  assert.match(workflow, /ref: \$\{\{ github.sha \}\}/u);
  assert.match(workflow, /persist-credentials: false/u);
  assert.match(workflow, /secrets.DISCORD_MERGE_WEBHOOK_URL/u);
  assert.doesNotMatch(workflow, /pull_request_target|workflow_dispatch|run:.*github\.event/u);
});

test("the notifier uses PR-scoped write permission without Issues write", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/discord-review-ready.yml", import.meta.url), "utf8");
  const permissions = workflow.match(/^permissions:\n((?:  [\w-]+: [\w-]+\n)+)/mu)?.[1];
  assert.ok(permissions);
  assert.deepEqual(permissions.trim().split(/\n +/u).sort(), ["contents: read", "pull-requests: write"]);
});

test("CI runs both surviving Discord notifier tests and uploads their JUnit report", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const testStep = workflow.split(/\n      - name: /u)
    .find((step) => step.startsWith("Test Discord review-ready and out-of-date notifications\n"));
  assert.ok(testStep);
  assert.match(testStep, /node --test/u);
  assert.match(testStep, /^          scripts\/ci\/discordReviewReady\.node-test\.mjs$/mu);
  assert.match(testStep, /^          scripts\/ci\/discordPrNotification\.node-test\.mjs$/mu);
  const report = testStep.match(/--test-reporter-destination=\$\{\{ runner.temp \}\}\/([a-z-]+\.xml)/u)?.[1];
  assert.ok(report);
  const uploadStep = workflow.split(/\n      - name: /u)
    .find((step) => step.startsWith("Upload structured test results\n") && step.includes("test-results-classification-"));
  assert.ok(uploadStep);
  assert.ok(uploadStep.split("\n").some((line) => line.trim() === "${{ runner.temp }}/" + report));
});

test("an old-head rerun cannot evict the pending valid new-head event", async () => {
  const workflow = readFileSync(new URL("../../.github/workflows/discord-review-ready.yml", import.meta.url), "utf8");
  // Model the documented pending queue policy for one PR: max preserves the
  // two pending jobs; the default only preserves the most recent one.
  const preservesQueue = /^\s*queue: max\s*$/mu.test(workflow);
  const pending = [];
  const enqueue = event => {
    if (!preservesQueue) pending.length = 0;
    pending.push(event);
  };

  const claimed = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { state, run } = fixture({
    afterClaim: async () => {
      claimed.resolve();
      await release.promise;
    }
  });
  const oldRunning = run(eventFor(old));
  await claimed.promise;
  state.head = next;
  enqueue(eventFor(next));
  enqueue(eventFor(old));
  release.resolve();
  assert.equal(await oldRunning, "stale");

  const verdicts = [];
  for (const event of pending) verdicts.push(await run(event));
  assert.deepEqual(verdicts, ["sent", "stale"]);
  assert.equal(state.sent.length, 1);
  assert.match(state.sent[0].content, /bbbbbbbbbbbb/u);
  assert.equal(await run(eventFor(next)), "duplicate");
});
