import { randomBytes } from "node:crypto";
import type { SupportedLocale } from "./localization";

// Only fixed UI strings and the nonce enter HTML. All Source content
// arrives by postMessage and is rendered as text.
export function seamLengthHtml(locale: SupportedLocale) {
  const nonce = randomBytes(18).toString("base64");
  const text = locale === "ja" ? {
    title: "縫い合わせ長", start: "始点", end: "終点", longer: "が長い", diff: "差",
    go: "宣言へ移動", empty: "縫い目がありません。", tolerance: "許容差"
  } : {
    title: "Seam Lengths", start: "Start", end: "End", longer: "longer", diff: "Difference",
    go: "Go to declaration", empty: "No seams.", tolerance: "Tolerance"
  };
  return `<!doctype html>
<html lang="${locale}"><head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text.title}</title>
<style nonce="${nonce}">
body{padding:0 14px 20px;font:var(--vscode-font-size,13px) var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
header{position:sticky;top:0;background:var(--vscode-editor-background);padding:12px 0 8px;z-index:1}
h1{font-size:1.1em;margin:0 0 5px}
#status,.problem{color:var(--vscode-errorForeground)}
#status:empty{display:none}
#status.pending,small,.note{color:var(--vscode-descriptionForeground)}
details{border-top:1px solid var(--vscode-panel-border);padding:6px 0}
summary{cursor:pointer;padding:6px 4px}
summary:hover{background:var(--vscode-list-hoverBackground)}
small{font-size:.93em;margin-inline-start:8px}
.measure{display:grid;grid-template-columns:1fr auto;gap:4px 12px;margin:5px 0}
.amount{white-space:nowrap;text-align:right}
.difference{font-weight:600;color:var(--vscode-textLink-foreground)}
.intervals{padding:0 10px 8px;border-inline-start:2px solid var(--vscode-textLink-foreground)}
.interval{padding:7px 0;border-top:1px solid var(--vscode-panel-border)}
button{font:inherit;cursor:pointer;padding:4px 12px;color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:1px solid var(--vscode-contrastBorder,transparent)}
button:hover{background:var(--vscode-button-hoverBackground)}
:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
</style></head><body>
<header><h1></h1><div id="status" role="status"></div></header>
<main></main>
<script nonce="${nonce}">
const api = acquireVsCodeApi();
const ui = ${JSON.stringify(text)};
const main = document.querySelector("main");
const statusLine = document.querySelector("#status");
let generation = -1, assembly;
let expanded = new Set();
function add(parent, tag, label, css) {
  const node = document.createElement(tag);
  if (css) node.className = css;
  if (label !== undefined) node.textContent = label;
  parent.append(node);
  return node;
}
const mm = n => n == null ? "—" : (n > 1e-8 && n < 0.00005 ? "<0.0001" : String(Number(n.toFixed(4)))) + " mm";
function measures(parent, pair, a, b) {
  const grid = add(parent, "span", undefined, "measure");
  for (const [name, value] of [["a  " + (a || ""), pair.a], ["b  " + (b || ""), pair.b]]) {
    add(grid,"span",name);
    add(grid,"span",mm(value),"amount");
  }
  const longer = pair.longer ? " · " + pair.longer + " " + ui.longer : "";
  add(grid,"span",ui.diff + longer,pair.longer ? "difference" : "note");
  add(grid,"span",mm(pair.difference),"amount" + (pair.longer ? " difference" : ""));
}
function render(row, index, ticket) {
  const item = add(main,"details");
  const title = add(item,"summary");
  item.open = expanded.has(row.name);
  item.addEventListener("toggle", () => {
    if (item.isConnected) item.open ? expanded.add(row.name) : expanded.delete(row.name);
  });
  add(title,"strong",row.name);
  add(title,"small",row.ease + (row.tolerance == null ? "" : " · " + ui.tolerance + " " + mm(row.tolerance)));
  measures(title,row.total,row.a,row.b);
  if (row.issue) add(title,"span",row.issue,"problem");
  const parts = add(item,"div",undefined,"intervals");
  const marks = [ui.start,...row.marks,ui.end];
  (row.intervals || []).forEach((pair,i) => {
    const part = add(parts,"div",undefined,"interval");
    add(part,"strong",marks[i] + " → " + marks[i+1]);
    measures(part,pair);
  });
  const go = add(parts,"button",ui.go);
  go.setAttribute("aria-label",ui.go + " · " + row.name);
  go.onclick = () => api.postMessage({type:"go",generation:ticket,index});
}
main.onkeydown = e => {
  if (e.target.tagName !== "SUMMARY") return;
  const list = Array.from(main.querySelectorAll("summary"));
  const i = list.indexOf(e.target);
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") e.target.parentNode.open = e.key === "ArrowRight";
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") list[i+(e.key==="ArrowUp"?-1:1)]?.focus();
  else if (e.key === "Home" || e.key === "End") list[e.key==="Home"?0:list.length-1]?.focus();
  else return;
  e.preventDefault();
};
window.addEventListener("message", ({data}) => {
  if (!Number.isSafeInteger(data?.generation) || data.generation < generation) return;
  generation = data.generation;
  if (assembly !== data.assembly) expanded.clear();
  assembly = data.assembly;
  document.querySelector("h1").textContent = [data.file,assembly].filter(Boolean).join(" / ");
  statusLine.className = !data.rows ? "pending" : "";
  statusLine.textContent = data.status || (data.rows?.length === 0 ? ui.empty : "");
  main.replaceChildren();
  data.rows?.forEach((row,i) => render(row,i,generation));
});
api.postMessage({type:"ready"});
</script></body></html>`;
}
