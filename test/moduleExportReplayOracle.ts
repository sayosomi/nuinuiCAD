import { expect } from "vitest";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";

/** At the frozen target path, independently read the authored table and check its runtime linkage. */
export const expectedModuleReplaySlot = (
  doc: LastGoodDslDocument, receiverId: string, targetIndex: number, publicName: string
) => {
  const targetId = doc.statementMap.statementIdByStatementIndex!.get(targetIndex);
  const path: string[] = [];
  let index = targetIndex;
  let owner = doc.statements[index]?.enclosing?.statementIndex;
  while (owner !== undefined) {
    const name = doc.statements[index]?.name;
    expect(name).toBeTruthy();
    path.unshift(name!);
    if (doc.statements[owner]?.kind === "moduleDefinition") break;
    expect(doc.statements[owner]?.kind).toBe("group");
    index = owner;
    owner = doc.statements[index]?.enclosing?.statementIndex;
  }
  expect(owner).toBeDefined();
  const blockIndex = doc.statements.findIndex(statement =>
    statement.kind === "moduleExportBlock" && statement.enclosing?.statementIndex === owner);
  const block = doc.statements[blockIndex];
  if (block?.kind !== "moduleExportBlock") throw new Error(`Missing authored export table for ${path.join("::")}`);
  const entryIndex = block.entries.findIndex(entry => entry.name === publicName);
  const entry = block.entries[entryIndex];
  expect(entry).toBeDefined();
  // These independently frozen source paths use ordinary names joined by ::.
  const segments = entry?.targetPhysicalSpan?.segments;
  expect(segments).toHaveLength(1);
  const range = segments![0]!;
  expect(doc.spans.sourceMap.source.slice(range.from, range.to)).toBe(path.join("::"));
  const moduleStatementId = doc.statementMap.statementIdByStatementIndex!.get(owner!)!;
  const definition = doc.moduleSemanticAnalysis!.definitionsByStatementId.get(moduleStatementId);
  expect(doc.moduleSemanticAnalysis!.instancesByStatementId.get(receiverId)?.callee?.definitionStatementId).toBe(moduleStatementId);
  const exported = definition?.exports.find(candidate => candidate.name === publicName);
  expect(exported?.exportedStatementId).toBe(targetId);
  const statementId = doc.statementMap.statementIdByStatementIndex!.get(blockIndex)!;
  expect(exported?.sourceSlot).toMatchObject({ blockStatementId: statementId, entryIndex });
  return { kind: "moduleExportSlot", statementId, moduleStatementId, entryIndex } as const;
};
