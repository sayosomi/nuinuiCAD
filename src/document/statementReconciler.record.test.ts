import { describe, expect, it } from "vitest";
import { parseDsl, parseDslSnapshot } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, reconcileStatements } from "@nuinuicad/nui-language/document";

const recordIndex = (source: string) => {
  const parsed = parseDsl(source);
  const index = parsed.statements.findIndex((statement) => statement.kind === "recordDefinition");
  if (index < 0) throw new Error("record definition not parsed");
  return { parsed, index };
};

describe("statement reconciler record identity", () => {
  it("inherits a record definition identity across field edits", () => {
    const oldSource = ["nui 1", "record Pair(x: number)"].join("\n");
    const newSource = ["nui 1", "record Pair(x: number, label: string)"].join("\n");
    const oldRecord = recordIndex(oldSource);
    const newRecord = recordIndex(newSource);
    const result = reconcileStatements({
      oldStatements: oldRecord.parsed.statements,
      oldLines: oldSource.split("\n"),
      oldElementIds: new Map(),
      oldStatementIds: new Map([[oldRecord.index, "record:stable"]]),
      newStatements: newRecord.parsed.statements,
      newLines: newSource.split("\n")
    }, {
      createStatementId: (kind) => `created:${kind}`
    });

    expect(result.assignedIds.get(newRecord.index)).toBe("record:stable");
    expect(result.createdIds.has(newRecord.index)).toBe(false);
  });

  it("preserves extract member IDs when insertion lands on a non-identity statement index", () => {
    const oldSource = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "style Mark {",
      "  color: foreground,",
      "}",
      "extract E[Mark](source: L, parts: [part: start..end])"
    ].join("\n");
    const newSource = oldSource.replace("line L", "record Settings(width: number)\nline L");
    const oldCompiled = compileFreshCanonicalText(oldSource).doc;
    const oldStatementIds = oldCompiled.statementMap.statementIdByStatementIndex ?? oldCompiled.statementMap.elementIdByStatementIndex;
    if (!oldStatementIds) throw new Error("old statement identities are unavailable");
    const oldElementIds = oldCompiled.statementMap.elementIdByStatementIndex ?? new Map();
    const parsed = parseDslSnapshot({ normalizedSource: newSource, sourceRevision: 1 });
    const headOldIndex = oldCompiled.statements.findIndex((statement) => statement.kind === "extract" && statement.name === "E");
    const memberOldIndex = oldCompiled.statements.findIndex((statement) => statement.kind === "element" && statement.name === "part");
    const headNewIndex = parsed.statements.findIndex((statement) => statement.kind === "extract" && statement.name === "E");
    const memberNewIndex = parsed.statements.findIndex((statement) => statement.kind === "element" && statement.name === "part");
    const result = reconcileStatements({
      oldStatements: oldCompiled.statements,
      oldLines: oldSource.split("\n"),
      oldElementIds,
      oldStatementIds,
      newStatements: parsed.statements,
      newLines: newSource.split("\n")
    }, {
      createId: (type) => `new-element:${type}`,
      createStatementId: (kind) => `new-statement:${kind}`
    });

    expect(result.assignedIds.get(headNewIndex)).toBe(oldStatementIds.get(headOldIndex));
    expect(result.assignedIds.get(memberNewIndex)).toBe(oldStatementIds.get(memberOldIndex));
    expect(parsed.statements[memberNewIndex]).toMatchObject({
      kind: "element",
      extractPart: { declarationIndex: headNewIndex, partIndex: 0, declaration: "extract" },
      enclosing: { statementIndex: headNewIndex, branch: "then" }
    });
  });

  it("does not let a record between coexisting heads become a transformCopy member owner", () => {
    const oldSource = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "extract First(source: L, parts: [part: start..end])",
      "transformCopy Second(startPoint: (20, 0), endPoint: (30, 0), parts: [part: L])"
    ].join("\n");
    const newSource = oldSource.replace("transformCopy Second", "record Between(width: number)\ntransformCopy Second");
    const oldCompiled = compileFreshCanonicalText(oldSource).doc;
    const oldStatementIds = oldCompiled.statementMap.statementIdByStatementIndex ?? oldCompiled.statementMap.elementIdByStatementIndex;
    if (!oldStatementIds) throw new Error("old statement identities are unavailable");
    const oldElementIds = oldCompiled.statementMap.elementIdByStatementIndex ?? new Map();
    const parsed = parseDslSnapshot({ normalizedSource: newSource, sourceRevision: 1 });
    const indexesFor = (statements: typeof oldCompiled.statements) => {
      const headIndex = statements.findIndex((statement) => statement.kind === "extract" && statement.name === "Second");
      const memberIndex = statements.findIndex((statement) =>
        statement.kind === "element" && statement.extractPart?.declaration === "transformCopy" && statement.name === "part"
      );
      return { headIndex, memberIndex };
    };
    const oldIndexes = indexesFor(oldCompiled.statements);
    const newIndexes = indexesFor(parsed.statements);
    const recordIndex = parsed.statements.findIndex((statement) => statement.kind === "recordDefinition" && statement.name === "Between");
    const result = reconcileStatements({
      oldStatements: oldCompiled.statements,
      oldLines: oldSource.split("\n"),
      oldElementIds,
      oldStatementIds,
      newStatements: parsed.statements,
      newLines: newSource.split("\n")
    }, {
      createId: (type) => `new-element:${type}`,
      createStatementId: (kind) => `new-statement:${kind}`
    });
    const newMember = parsed.statements[newIndexes.memberIndex];

    expect(newIndexes.headIndex).toBe(recordIndex + 1);
    expect(newMember?.kind).toBe("element");
    if (newMember?.kind !== "element" || !newMember.extractPart) throw new Error("transformCopy member not parsed");
    expect(result.assignedIds.get(newIndexes.headIndex)).toBe(oldStatementIds.get(oldIndexes.headIndex));
    expect(result.assignedIds.get(newIndexes.memberIndex)).toBe(oldStatementIds.get(oldIndexes.memberIndex));
    expect(result.assignedIds.get(newIndexes.memberIndex)).not.toBe(result.assignedIds.get(recordIndex));
    expect(result.assignedIds.get(newMember.extractPart.declarationIndex)).toBe(result.assignedIds.get(newIndexes.headIndex));
  });
});
