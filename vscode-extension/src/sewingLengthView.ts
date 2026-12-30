import { randomBytes } from "node:crypto";
import type { SupportedLocale } from "./localization";

// Only fixed UI strings and the nonce enter HTML. All Source content
// arrives by postMessage and is rendered as text.
export function seamLengthHtml(locale: SupportedLocale) {
  const nonce = randomBytes(18).toString("base64");
  const text = locale === "ja" ? {
    title: "縫い合わせ長", start: "始点", end: "終点", longer: "が長い", diff: "差",
    dart: "外周ダーツ", left: "左脚", right: "右脚",
    match: "合印", toggle: "Canvasで強調", open: "Canvasを開く", fit: "対象に寄る", both: "両方",
    root: "根元", host: "取付先", width: "取付幅", before: "a 側の始点から", after: "終点まで",
    outside: "前後の長さには他の取付を含む場合があります。", closed: "この文書のCanvasを開いてください。",
    pending: "Canvasの更新待ち…", invalid: "対応箇所を特定できません。", arrow: "縫う向き",
    go: "宣言へ移動", empty: "縫い目がありません。", tolerance: "許容差"
  } : {
    title: "Seam Lengths", start: "Start", end: "End", longer: "longer", diff: "Difference",
    dart: "Exterior dart", left: "Left leg", right: "Right leg",
    match: "Match", toggle: "Highlight on Canvas", open: "Open Canvas", fit: "Zoom to target", both: "Both",
    root: "Root", host: "Host", width: "Width", before: "From start of a", after: "To end",
    outside: "Lengths outside this range may include other inserts.", closed: "Open the Canvas for this document.",
    pending: "Waiting for Canvas…", invalid: "Cannot locate this range.", arrow: "Direction",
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
summary,button.insert{scroll-margin-block-start:160px}
details{border-top:1px solid var(--vscode-panel-border);padding:6px 0}
summary{cursor:pointer;padding:6px 4px}
#tools,.legend{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-block:5px}
#tools select{font:inherit;color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);padding:4px}
#tools [aria-pressed=false],button.insert{color:inherit;background:transparent;border:1px solid var(--vscode-panel-border)}
button.insert{text-align:start;margin-block:4px;width:100%}
#tools button:disabled{opacity:.55;cursor:default}
main [aria-current=true]{background:var(--vscode-list-inactiveSelectionBackground);box-shadow:inset 3px 0 var(--vscode-focusBorder)}
.legend span{padding-top:2px;border-top:3px solid #008c86}
.legend span+span{border-top:3px dashed #d76a10}
summary:hover,button.insert:hover{background:var(--vscode-list-hoverBackground)}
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
<header><h1></h1>
<div id="tools">
<button id="toggle" aria-pressed="false">${text.toggle}</button>
<select id="side" aria-label="${text.toggle}" disabled><option value="both">${text.both}</option><option value="first">a</option><option value="second">b</option></select>
<button id="fit" disabled>${text.fit}</button><button id="open">${text.open}</button>
</div>
<div id="legend" class="legend"></div><div id="hint" class="note" role="status"></div>
<div id="status" role="status"></div></header>
<main></main>
<script nonce="${nonce}">
const api = acquireVsCodeApi();
const ui = ${JSON.stringify(text)};
const main = document.querySelector("main");
const statusLine = document.querySelector("#status");
let generation = -1, assembly;
let expanded = new Set();
const toggle = document.querySelector("#toggle"), side = document.querySelector("#side");
const fit = document.querySelector("#fit"), hint = document.querySelector("#hint");
const legend = document.querySelector("#legend");
let enabled = false, selected, choices = [], current;
function select(choice, zoom = false) {
  current?.node.removeAttribute("aria-current");
  current = choice;
  fit.disabled = side.disabled = !choice || choice.dart || !enabled;
  legend.replaceChildren();
  hint.textContent = "";
  if (!choice) return;
  selected = choice.name;
  if (choice.dart) {
    if (enabled) api.postMessage({type:"clear",generation});
    return;
  }
  const names = choice.insert === undefined ? ["a","b"] : [ui.root,ui.host];
  side.options[1].textContent = names[0];
  side.options[2].textContent = names[1];
  if (!enabled) return;
  choice.node.setAttribute("aria-current","true");
  for (const name of names) add(legend, "span", name);
  add(legend, "small", "○ " + ui.start + "   ■ " + ui.end + "   ▲ " + ui.match + "   → " + ui.arrow);
  const msg = {type:"highlight", generation, index:choice.index, side:side.value, fit:zoom};
  if (choice.insert !== undefined) msg.insert = choice.insert;
  api.postMessage(msg);
}
function setEnabled(value) {
  enabled = value;
  toggle.setAttribute("aria-pressed",String(value));
  if (!value) api.postMessage({type:"clear",generation});
  select(current || choices[0]);
  if (value && current) {
    if (current.insert !== undefined) current.node.closest("details").open = true;
    current.node.focus({preventScroll:true});
  }
}
toggle.onclick = () => setEnabled(!enabled);
side.onchange = () => select(current);
fit.onclick = () => select(current, true);
document.querySelector("#open").onclick = () => api.postMessage({type:"open",generation});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && enabled) { e.preventDefault(); setEnabled(false); }
});
function register(node, name, index, insert, dart = false) {
  const choice = {node, name, index, insert, dart};
  choices.push(choice);
  node.onclick = node.onfocus = () => { if (current !== choice) select(choice); };
}
function add(parent, tag, label, css) {
  const node = document.createElement(tag);
  if (css) node.className = css;
  if (label !== undefined) node.textContent = label;
  parent.append(node);
  return node;
}
const mm = n => n == null ? "—" : (n > 1e-8 && n < 0.00005 ? "<0.0001" : String(Number(n.toFixed(4)))) + " mm";
function measures(parent, pair, a, b, dart = false) {
  const grid = add(parent, "span", undefined, "measure");
  const labels = dart ? {a:ui.left, b:ui.right} : {a:"a", b:"b"};
  for (const [key, name] of [["a",a], ["b",b]]) {
    add(grid,"span",labels[key] + "  " + (name || ""));
    add(grid,"span",mm(pair[key]),"amount");
  }
  const longer = pair.longer ? " · " + labels[pair.longer] + " " + ui.longer : "";
  add(grid,"span",ui.diff + longer,pair.longer ? "difference" : "note");
  add(grid,"span",mm(pair.difference),"amount" + (pair.longer ? " difference" : ""));
}
function render(row, index, ticket) {
  const item = add(main,"details");
  const title = add(item,"summary");
  const dart = row.kind === "dart";
  register(title, JSON.stringify([row.name]), index, undefined, dart);
  item.open = expanded.has(row.name);
  item.addEventListener("toggle", () => {
    if (item.isConnected) item.open ? expanded.add(row.name) : expanded.delete(row.name);
  });
  add(title,"strong",row.name);
  add(title,"small",dart ? ui.dart : row.ease + (row.tolerance == null ? "" : " · " + ui.tolerance + " " + mm(row.tolerance)));
  measures(title,row.total,row.a,row.b,dart);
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
  (row.inserts || []).forEach((insert,i) => {
    const sub = add(parts, "button", undefined, "insert");
    register(sub, JSON.stringify([row.name,insert.name]), index, i);
    add(sub,"strong","insert  " + insert.name);
    if (insert.issue) add(sub,"div",insert.issue,"problem");
    else {
      add(sub,"div",ui.width + " " + mm(insert.width));
      add(sub,"div",ui.before + " " + mm(insert.before) + " · " + ui.after + " " + mm(insert.after));
      if (row.inserts.length > 1) add(sub,"div",ui.outside,"note");
    }
    const declaration = add(parts,"button",ui.go + " · " + insert.name);
    declaration.onclick = () => api.postMessage({type:"go",generation:ticket,index,insert:i});
  });
}
main.onkeydown = e => {
  if (e.target.tagName !== "SUMMARY" && !e.target.classList.contains("insert")) return;
  const list = choices.filter(c => enabled || c.insert === undefined || c.node.closest("details").open).map(c => c.node);
  const i = list.indexOf(e.target);
  function move(node) {
    if (!node) return;
    if (node.tagName !== "SUMMARY") node.closest("details").open = true;
    node.focus();
    if (current?.node !== node) select(choices.find(c => c.node === node));
    node.scrollIntoView?.({block:"nearest"});
  }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    const item = e.target.closest("details");
    item.open = e.key === "ArrowRight";
    if (!item.open) move(item.querySelector("summary"));
  }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") move(list[i+(e.key==="ArrowUp"?-1:1)]);
  else if (e.key === "Home" || e.key === "End") move(list[e.key==="Home"?0:list.length-1]);
  else return;
  e.preventDefault();
};
window.addEventListener("message", ({data}) => {
  if (!Number.isSafeInteger(data?.generation) || data.generation < generation) return;
  if (data.type === "highlightStatus") {
    if (data.generation === generation && enabled && !current?.dart) hint.textContent = ui[data.status] || "";
    return;
  }
  generation = data.generation;
  if (assembly !== data.assembly) {
    expanded.clear();
    selected = undefined;
    side.value = "both";
  }
  assembly = data.assembly;
  document.querySelector("h1").textContent = [data.file,assembly].filter(Boolean).join(" / ");
  statusLine.className = !data.rows ? "pending" : "";
  statusLine.textContent = data.status || (data.rows?.length === 0 ? ui.empty : "");
  const hadFocus = current && current.node === document.activeElement;
  main.replaceChildren();
  choices = [];
  data.rows?.forEach((row,i) => render(row,i,generation));
  const next = choices.find(c => c.name === selected) || (selected === undefined ? choices[0] : undefined);
  select(next);
  if (hadFocus && next) next.node.focus({preventScroll:true});
});
api.postMessage({type:"ready"});
</script></body></html>`;
}
