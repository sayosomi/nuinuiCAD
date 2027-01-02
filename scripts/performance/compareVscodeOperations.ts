import { readFileSync, writeFileSync } from "node:fs";
import { comparePairedVscodeOperations } from "./pairedVscodeOperations";

try {
  const [manifest, legacy, typescript, output, ...extra] = process.argv.slice(2);
  if (!manifest || !legacy || !typescript || !output || extra.length)
    throw new Error("usage: tsx scripts/performance/compareVscodeOperations.ts <manifest.json> <legacy.json> <typescript.json> <output.json>");
  const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
  const result = comparePairedVscodeOperations(read(manifest), read(legacy), read(typescript));
  // Do not overwrite any raw result/manifest, even via an existing alias.
  writeFileSync(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  process.stdout.write(`Wrote ${result.cases.length} paired case summaries; comparable=${result.comparable}\n`);
  if (!result.comparable) process.exitCode = 1;
} catch (error) {
  process.stderr.write(`paired-vscode: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
