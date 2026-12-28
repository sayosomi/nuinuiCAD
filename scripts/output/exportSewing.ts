// Development entry point for saved, self-contained .nui files.
import { readFile, writeFile } from "node:fs/promises";
import { prepareSewingPng } from "../../src/node/sewingPng";
import { fileURLToPath } from "node:url";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { planSewingJson } from "../../src/output/sewingJson";

async function main([input, output, ...extra]: string[]) {
  if (!input?.endsWith(".nui") || !output?.endsWith(".sewing.json") || extra.length) {
    throw new Error("Usage: node --import tsx scripts/output/exportSewing.ts input.nui output.sewing.json");
  }
  const bytes = await readFile(input);
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n/g, "\n");
  const { currentCompiled: doc } = compileFreshCanonicalText(source);
  if (doc.statements.some(s => s.kind === "import" || s.kind === "example")) {
    throw new Error("この開発用コマンドは import・example を含まない単一ファイルに対応しています。");
  }
  if (!isLastGoodDslDocument(doc)) throw new Error(doc.diagnostics.map(d => d.line + ": " + d.message).join("\n"));
  const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
  const prepared = prepareRustEvaluation(doc.document.elements, options);
  if (!prepared.rustEligible) throw new Error("Rust 評価器で計算できない作図があります。");
  const binary = fileURLToPath(new URL("../../rust-evaluator/target/debug/evaluation_stdio", import.meta.url));
  const rust = new RustEvaluationProcess(process.platform === "win32" ? binary + ".exe" : binary);
  try {
    const result = await evaluatePreparedRust(prepared, input => rust.request(input) as Promise<EvaluationPayload>);
    const render = doc.sewingAssemblies?.some(a => a.textures.length)
      ? await prepareSewingPng(() => readFile(fileURLToPath(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")))) : undefined;
    const data = JSON.stringify(planSewingJson(doc, result, undefined, render), null, 2) + "\n";
    if (Buffer.byteLength(data) > 64 * 1024 * 1024) throw new Error("JSON が 64 MiB を超えました。");
    if (!bytes.equals(await readFile(input))) throw new Error("評価中にソースが変更されました。再実行してください。");
    await writeFile(output, data, { flag: "wx" });
  } finally {
    rust.dispose();
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
