import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const REPO = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/u;
const SHA = /^[a-f0-9]{40}$/u;
const CI_PATH = ".github/workflows/ci.yml";
const BOT = "github-actions[bot]";
const RESULTS = new Set(["success", "failure", "cancelled", "timed_out", "action_required", "neutral", "skipped", "stale", "startup_failure"]);
const integer = n => Number.isSafeInteger(n) && n > 0;
const dotRef = ref => typeof ref === "string" && /^dot\/[A-Za-z0-9._/-]+$/u.test(ref);
const markerFor = (id, attempt) => "<!-- dot-ci-completion:" + id + ":" + attempt + " -->";

const associatedPr = (run, repoId) => {
  const pr = Array.isArray(run?.pull_requests) && run.pull_requests.length === 1 ? run.pull_requests[0] : null;
  if (!integer(pr?.number) || pr.base?.repo?.id !== repoId || pr.head?.repo?.id !== repoId ||
      pr.base.ref !== "main" || !SHA.test(pr.base.sha ?? "") || pr.head.sha !== run.head_sha ||
      pr.head.ref !== run.head_branch || !dotRef(pr.head.ref)) return null;
  return pr;
};

const sameAssociation = (a, b) => a !== null && a.number === b.number && a.base.sha === b.base.sha && a.head.sha === b.head.sha &&
  a.base.ref === b.base.ref && a.head.ref === b.head.ref;

export const notifyDotCiCompletion = async ({ event, environment = process.env, fetchImpl = fetch }) => {
  const repo = environment.GITHUB_REPOSITORY;
  const repoId = event?.repository?.id;
  const run = event?.workflow_run;
  if (typeof repo !== "string" || !REPO.test(repo) || event?.repository?.full_name !== repo ||
      !integer(repoId) || event.repository.default_branch !== "main" || event.action !== "completed" ||
      run?.event !== "pull_request" || run.path !== CI_PATH || run.status !== "completed" ||
      !integer(run.id) || !integer(run.run_attempt) || !integer(run.workflow_id) ||
      run.head_repository?.id !== repoId || !SHA.test(run.head_sha ?? "") || !RESULTS.has(run.conclusion)) return "ignored";
  const association = associatedPr(run, repoId);
  if (!association) return "ignored";

  const token = environment.GITHUB_TOKEN;
  if (typeof token !== "string" || !token.trim()) throw new Error("GitHub CI notification token is not configured");
  const endpoint = "https://api.github.com/repos/" + repo;
  const request = async (path, stage, body) => {
    let response;
    try {
      response = await fetchImpl(endpoint + path, {
        method: body ? "POST" : "GET",
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + token,
          "content-type": "application/json"
        },
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        ...(body ? { body: JSON.stringify(body) } : {})
      });
    } catch {
      throw new Error("GitHub CI notification request failed (" + stage + ", transport)");
    }
    if (!response.ok) {
      const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : "invalid-status";
      throw new Error("GitHub CI notification request failed (" + stage + ", HTTP " + status + ")");
    }
    if (body) return null;
    try {
      return await response.json();
    } catch {
      throw new Error("GitHub CI notification response was invalid (" + stage + ")");
    }
  };

  const runPath = "/actions/runs/" + run.id;
  const prPath = "/pulls/" + association.number;
  const commentPath = "/issues/" + association.number + "/comments";
  const verifyRun = latest => latest?.id === run.id && latest.run_attempt === run.run_attempt &&
    latest.workflow_id === run.workflow_id && latest.path === CI_PATH && latest.event === "pull_request" &&
    latest.repository?.id === repoId && latest.head_repository?.id === repoId &&
    latest.status === "completed" && latest.conclusion === run.conclusion && latest.head_sha === run.head_sha &&
    sameAssociation(associatedPr(latest, repoId), association);
  const currentPr = pr => pr?.number === association.number && pr.state === "open" && pr.merged === false &&
    pr.head?.repo?.id === repoId && pr.base?.repo?.id === repoId && pr.base.ref === "main" &&
    pr.head.sha === association.head.sha && pr.base.sha === association.base.sha &&
    pr.head.ref === association.head.ref;

  const latest = await request(runPath, "current run");
  if (!verifyRun(latest) || !currentPr(await request(prPath, "current PR"))) return "stale";

  const query = new URLSearchParams({ event: "pull_request", head_sha: run.head_sha, per_page: "100" });
  const currentRunDisposition = async () => {
    const runs = await request("/actions/runs?" + query, "runs for exact head");
    if (!Array.isArray(runs?.workflow_runs) || !Number.isInteger(runs.total_count) ||
        runs.total_count < 1 || runs.total_count !== runs.workflow_runs.length ||
        !runs.workflow_runs.some(v => verifyRun(v))) return "unverified";
    if (runs.workflow_runs.some(v => v?.id > run.id && v.workflow_id === run.workflow_id &&
        v.event === "pull_request" && sameAssociation(associatedPr(v, repoId), association))) return "stale";
    return null;
  };
  const disposition = await currentRunDisposition();
  if (disposition) return disposition;

  const marker = markerFor(run.id, run.run_attempt);
  let complete = false;
  for (let page = 1; page <= 20; page += 1) {
    const comments = await request(commentPath + "?per_page=100&page=" + page, "existing comments");
    if (!Array.isArray(comments)) throw new Error("GitHub CI notification comments response was invalid");
    if (comments.some(c => c.user?.type === "Bot" && c.user.login === BOT &&
        typeof c.body === "string" && c.body.startsWith(marker + "\n"))) return "duplicate";
    if (comments.length < 100) {
      complete = true;
      break;
    }
  }
  if (!complete) return "unverified";

  // Revalidate immediately before the only write. Dot also revalidates on wake.
  if (!verifyRun(await request(runPath, "final run")) || !currentPr(await request(prPath, "final PR"))) return "stale";
  const finalDisposition = await currentRunDisposition();
  if (finalDisposition) return finalDisposition;

  const runLink = "https://github.com/" + repo + "/actions/runs/" + run.id + "/attempts/" + run.run_attempt;
  await request(commentPath, "post CI status", {
    body: marker + "\nGitHub Actions CI: **" + run.conclusion + "** for PR #" + association.number +
      " at " + run.head_sha + ". [Run " + run.id + ", attempt " + run.run_attempt + "](" + runLink + ")."
  });
  return "posted";
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));
    console.log("Dot CI completion: " + await notifyDotCiCompletion({ event }));
  } catch (error) {
    // No raw API response, event or token in workflow logs.
    const message = error instanceof Error && /^GitHub CI notification /u.test(error.message) ? error.message : "Dot CI completion failed";
    console.error(message);
    process.exitCode = 1;
  }
}
