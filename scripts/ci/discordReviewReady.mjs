import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const COMMAND = /^\/discord-review-ready ([0-9a-f]{40})$/u;
const REPOSITORY = /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/u;
const WEBHOOK_HOSTS = new Set(["discord.com", "discordapp.com"]);
const BOT_LOGIN = "github-actions[bot]";

const eventRequest = (event, repo) => {
  const repository = event?.repository;
  const owner = repository?.owner;
  const comment = event?.comment;
  const number = event?.issue?.number;
  if (typeof repo !== "string" || !REPOSITORY.test(repo) || repository?.full_name !== repo ||
      event.action !== "created" || !event.issue?.pull_request || !Number.isSafeInteger(number) || number < 1 ||
      typeof repository.default_branch !== "string" || !repository.default_branch ||
      comment?.author_association !== "OWNER" || !Number.isSafeInteger(owner?.id) ||
      comment?.user?.id !== owner.id || comment.user.login !== owner.login ||
      comment.user.type !== "User" || typeof comment.body !== "string") return null;
  const command = COMMAND.exec(comment.body);
  return command?.[0] === comment.body ? { number, head: command[1], base: repository.default_branch } : null;
};

const marker = (head, state) => `<!-- discord-review-ready:${head}:${state} -->`;

const discordEndpoint = (secret) => {
  let url;
  try {
    url = new URL(secret?.trim());
  } catch {
    throw new Error("Discord review notification webhook is not configured");
  }
  if (url.protocol !== "https:" || !WEBHOOK_HOSTS.has(url.hostname) ||
      url.username || url.password || url.port || url.hash ||
      !/^\/api\/(?:v[0-9]+\/)?webhooks\/[0-9]+\/[A-Za-z0-9_-]+$/u.test(url.pathname)) {
    throw new Error("Discord review notification webhook is invalid");
  }
  url.searchParams.set("wait", "true");
  return url.href;
};

export const notifyDiscordReviewReady = async ({ event, environment = process.env, fetchImpl = fetch }) => {
  const repo = environment.GITHUB_REPOSITORY;
  const request = eventRequest(event, repo);
  if (!request) return "ignored";
  const token = environment.GITHUB_TOKEN;
  if (!token) throw new Error("GitHub notification token is not configured");
  const discordUrl = discordEndpoint(environment.DISCORD_WEBHOOK_URL);
  const { number, head, base } = request;

  const api = async (path, method = "GET", body) => {
    const response = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (!response.ok) throw new Error(`GitHub review notification request failed (${response.status})`);
    return response.json();
  };
  const current = async () => {
    const pr = await api(`/pulls/${number}`);
    return pr?.number === number && pr.state === "open" && pr.draft === false &&
      pr.base?.ref === base && pr.base.repo?.full_name === repo && pr.head?.sha === head;
  };
  if (!await current()) return "stale";

  const commentsPath = `/issues/${number}/comments`;
  const statuses = ["sending", "sent", "stale", "unknown"].map(state => marker(head, state));
  // No external idempotency key is guaranteed. The workflow serializes jobs
  // per PR; persist a claim before calling Discord and never replay a claim
  // whose delivery may have happened (including a cancelled runner).
  for (let page = 1; ; page++) {
    if (page > 50) throw new Error("Review notification history exceeds the checked page limit");
    const comments = await api(`${commentsPath}?per_page=100&page=${page}`);
    if (!Array.isArray(comments)) throw new Error("Invalid GitHub comments response");
    if (comments.some(comment => comment.user?.login === BOT_LOGIN &&
        comment.user.type === "Bot" && statuses.includes(comment.body))) return "duplicate";
    if (comments.length < 100) break;
  }

  const claim = await api(commentsPath, "POST", { body: marker(head, "sending") });
  if (!Number.isSafeInteger(claim?.id) || claim.id < 1 ||
      claim.user?.login !== BOT_LOGIN || claim.user.type !== "Bot") {
    throw new Error("Discord review notification claim could not be verified");
  }
  const finish = state => api(`/issues/comments/${claim.id}`, "PATCH", { body: marker(head, state) });
  if (!await current()) {
    await finish("stale");
    return "stale";
  }

  try {
    const response = await fetchImpl(discordUrl, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `🔎 レビュー待ち: PR #${number} · HEAD \`${head.slice(0, 12)}\`\nhttps://github.com/${repo}/pull/${number}`,
        allowed_mentions: { parse: [] }
      })
    });
    if (!response.ok) throw new Error("Discord rejected the notification");
    const message = await response.json();
    if (typeof message?.id !== "string" || !/^[0-9]+$/u.test(message.id)) {
      throw new Error("Discord did not confirm a message ID");
    }
  } catch {
    // Never print errors from the Discord client: they could contain the URL.
    try { await finish("unknown"); } catch { /* The existing claim still prevents replay. */ }
    throw new Error("Discord review notification unconfirmed; not safe to resend automatically");
  }
  await finish("sent");
  return "sent";
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));
    const result = await notifyDiscordReviewReady({ event });
    console.log(`Discord review notification: ${result}`);
  } catch {
    // Keep even unexpected HTTP/client details out of this secret-bearing job.
    console.error("Discord review notification failed; check the PR delivery marker before retrying");
    process.exitCode = 1;
  }
}
