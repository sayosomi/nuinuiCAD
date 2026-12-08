import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const COMMAND = /^\/discord-review-ready ([0-9a-f]{40})$/u;
const REPOSITORY = /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/u;
const WEBHOOK_HOSTS = new Set(["discord.com", "discordapp.com"]);
const BOT_LOGIN = "github-actions[bot]";

// Report only messages constructed here from static labels and numeric HTTP
// statuses. Client errors, response bodies and causes may include secrets.
class NotificationFailure extends Error {}
const httpDetail = status => Number.isInteger(status) && status >= 100 && status <= 599
  ? `HTTP ${status}` : "invalid-status";
const githubFailure = (stage, detail) =>
  new NotificationFailure(`GitHub review notification request failed (${stage}, ${detail})`);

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
  const configured = typeof secret === "string" ? secret.trim() : "";
  if (!configured) throw new NotificationFailure("Discord review notification webhook is not configured");
  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new NotificationFailure("Discord review notification webhook is invalid");
  }
  if (url.protocol !== "https:" || !WEBHOOK_HOSTS.has(url.hostname) ||
      url.username || url.password || url.port || url.hash ||
      !/^\/api\/(?:v[0-9]+\/)?webhooks\/[0-9]+\/[A-Za-z0-9_-]+$/u.test(url.pathname)) {
    throw new NotificationFailure("Discord review notification webhook is invalid");
  }
  url.searchParams.set("wait", "true");
  return url.href;
};

export const notifyDiscordReviewReady = async ({ event, environment = process.env, fetchImpl = fetch }) => {
  const repo = environment.GITHUB_REPOSITORY;
  const request = eventRequest(event, repo);
  if (!request) return "ignored";
  const token = environment.GITHUB_TOKEN;
  if (!token) throw new NotificationFailure("GitHub notification token is not configured");
  const discordUrl = discordEndpoint(environment.DISCORD_WEBHOOK_URL);
  const { number, head, base } = request;

  const api = async (stage, path, method = "GET", body) => {
    let response;
    try {
      response = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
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
    } catch {
      throw githubFailure(stage, "transport");
    }
    if (!response.ok) throw githubFailure(stage, httpDetail(response.status));
    try {
      return await response.json();
    } catch {
      throw githubFailure(stage, "invalid-json");
    }
  };
  const current = async stage => {
    const pr = await api(stage, `/pulls/${number}`);
    return pr?.number === number && pr.state === "open" && typeof pr.draft === "boolean" &&
      pr.base?.ref === base && pr.base.repo?.full_name === repo && pr.head?.sha === head;
  };
  if (!await current("pr-read")) return "stale";

  const commentsPath = `/issues/${number}/comments`;
  const statuses = ["sending", "sent", "stale", "unknown"].map(state => marker(head, state));
  // No external idempotency key is guaranteed. The workflow serializes jobs
  // per PR; persist a claim before calling Discord and never replay a claim
  // whose delivery may have happened (including a cancelled runner).
  for (let page = 1; ; page++) {
    if (page > 50) throw new NotificationFailure("Review notification history exceeds the checked page limit");
    const comments = await api("comments-read", `${commentsPath}?per_page=100&page=${page}`);
    if (!Array.isArray(comments)) throw new NotificationFailure("Invalid GitHub comments response");
    if (comments.some(comment => comment.user?.login === BOT_LOGIN &&
        comment.user.type === "Bot" && statuses.includes(comment.body))) return "duplicate";
    if (comments.length < 100) break;
  }

  const claim = await api("claim-create", commentsPath, "POST", { body: marker(head, "sending") });
  if (!Number.isSafeInteger(claim?.id) || claim.id < 1 ||
      claim.user?.login !== BOT_LOGIN || claim.user.type !== "Bot") {
    throw new NotificationFailure("Discord review notification claim could not be verified");
  }
  const finish = state => api("claim-finalize", `/issues/comments/${claim.id}`, "PATCH", { body: marker(head, state) });
  if (!await current("pr-recheck")) {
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
    if (!response.ok) throw new NotificationFailure(httpDetail(response.status));
    const message = await response.json();
    if (typeof message?.id !== "string" || !/^[0-9]+$/u.test(message.id)) {
      throw new NotificationFailure("missing-message-id");
    }
  } catch (error) {
    const detail = error instanceof NotificationFailure ? error.message : "transport-or-invalid-json";
    let receipt = "unknown";
    try { await finish("unknown"); } catch { receipt = "claim-finalize-failed"; }
    throw new NotificationFailure(
      `Discord review notification unconfirmed (discord-send, ${detail}, ${receipt}); do not resend automatically`
    );
  }
  await finish("sent");
  return "sent";
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let event;
    try {
      event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));
    } catch {
      throw new NotificationFailure("GitHub notification event could not be read");
    }
    const result = await notifyDiscordReviewReady({ event });
    console.log(`Discord review notification: ${result}`);
  } catch (error) {
    console.error(error instanceof NotificationFailure
      ? error.message
      : "Discord review notification failed unexpectedly; check the PR delivery marker before retrying");
    process.exitCode = 1;
  }
}
